#!/usr/bin/env bash
# Build and serve the read-only site, and expose it through a Cloudflare Tunnel.
#
#   next start (127.0.0.1:3001, SIFFROR_READONLY=1)  <-  cloudflared  <-  https://siffror.ajweeks.com
#
# One-time setup:
#   cloudflared tunnel create siffror
#   cloudflared tunnel route dns siffror siffror.ajweeks.com
#
# Read-only, so no API keys are needed and nothing calls a model; the site serves the runs already
# in data/siffror.db and the speeches in data/raw/. Optional settings in .env / .env.local:
# SIFFROR_ADMIN_TOKEN (read reader reports on the live site), SIFFROR_DATA_DIR, SIFFROR_DB_PATH.
# Ctrl-C (or either process exiting) stops both.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

TUNNEL_NAME="${TUNNEL_NAME:-siffror}"
PORT="${PORT:-3001}"

for cmd in node npm cloudflared curl; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "error: $cmd is not installed" >&2; exit 1; }
done
if ! cloudflared tunnel info "$TUNNEL_NAME" >/dev/null 2>&1; then
  echo "error: no Cloudflare tunnel named '$TUNNEL_NAME'. Create it with:" >&2
  echo "  cloudflared tunnel create $TUNNEL_NAME" >&2
  echo "  cloudflared tunnel route dns $TUNNEL_NAME siffror.ajweeks.com" >&2
  exit 1
fi

set -a
for f in .env .env.local; do [[ -f "$f" ]] && source "$f"; done
set +a

db="${SIFFROR_DB_PATH:-data/siffror.db}"
[[ -f "$db" ]] || { echo "error: no database at $db; run some checks locally first" >&2; exit 1; }

# Public: every route that runs a model or writes refuses, except the rate-limited feedback route.
export SIFFROR_READONLY=1
export NODE_ENV=production

[[ -d node_modules ]] || npm ci
npm run build

pids=()
cleanup() {
  trap - EXIT INT TERM
  kill "${pids[@]}" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# Bound to loopback, so the tunnel is the only way in (and CF-Connecting-IP can be trusted).
npx --no-install next start -H 127.0.0.1 -p "$PORT" &
pids+=("$!")

healthy=""
for _ in {1..60}; do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/"; then healthy=1; break; fi
  kill -0 "${pids[0]}" 2>/dev/null || break
  sleep 0.5
done
[[ -n "$healthy" ]] || { echo "error: siffror did not start; see the output above." >&2; exit 1; }

echo "Starting Cloudflare tunnel '$TUNNEL_NAME' -> http://127.0.0.1:$PORT"
cloudflared tunnel --no-autoupdate run --url "http://127.0.0.1:$PORT" "$TUNNEL_NAME" &
pids+=("$!")

# Return as soon as either process exits; the EXIT trap then stops the other.
wait -n
