#!/usr/bin/env bash
# Transcribe a debate recording on the local GPU, with speakers told apart, ready for
# `npm run debate -- --file <txt> --speakers <names.json>`.
#
# Usage: scripts/transcribe-debate.sh [-n SPEAKERS] [-o OUT_DIR] <audio or video file>
#   -n SPEAKERS  how many voices (leaders plus hosts) if known: much better speaker labels
#   -o OUT_DIR   where the transcript goes (default: data/transcripts)
#
# Text: KB-Whisper large (KBLab, trained on Swedish), via faster-whisper int8 on the GPU, from the
# ASR pipeline in $ASR_PIPELINE (default /mnt/d/Code/Inspelningar) with its venvs in $ASR_VENVS
# (default ~/asr-pipeline). Speakers: pyannote (scripts/asr/diarize.py) in $ASR_VENVS/pyannote,
# because the pipeline's own Sortformer model stops at four voices. Needs HF_TOKEN. Then
# scripts/asr/fill_gaps.py reads again any speech Whisper skipped.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ASR="${ASR_PIPELINE:-/mnt/d/Code/Inspelningar}"
VENVS="${ASR_VENVS:-$HOME/asr-pipeline}"

N=""; OUT="$HERE/../data/transcripts"
while getopts "n:o:h" opt; do
  case $opt in
    n) N="$OPTARG" ;;
    o) OUT="$OPTARG" ;;
    *) sed -n '2,13p' "$0"; exit 1 ;;
  esac
done
shift $((OPTIND - 1))
[ $# -eq 1 ] && [ -f "$1" ] || { sed -n '2,13p' "$0"; exit 1; }
[ -x "$VENVS/pyannote/bin/python" ] || { echo "No pyannote venv at $VENVS/pyannote (see the comment in scripts/asr/diarize.py)" >&2; exit 1; }

IN="$(realpath "$1")"
mkdir -p "$OUT"; OUT="$(realpath "$OUT")"
WORK="$OUT/.work"; mkdir -p "$WORK"

SP=$("$VENVS/fw/bin/python" -c 'import site;print(site.getsitepackages()[0])')
echo "== 1/4 text (KB-Whisper) =="
LD_LIBRARY_PATH="$SP/nvidia/cublas/lib:$SP/nvidia/cudnn/lib:/usr/lib/wsl/lib" \
  "$VENVS/fw/bin/python" "$ASR/asr/step1_asr.py" "$WORK" sv default "$IN" 2>&1 | { grep --line-buffered -v -i warning || true; }
echo "== 2/4 speakers (pyannote) =="
"$VENVS/pyannote/bin/python" "$HERE/asr/diarize.py" "$WORK" ${N:+--speakers "$N"}
echo "== 3/4 speech without words, read again =="
LD_LIBRARY_PATH="$SP/nvidia/cublas/lib:$SP/nvidia/cudnn/lib:/usr/lib/wsl/lib" \
  "$VENVS/fw/bin/python" "$HERE/asr/fill_gaps.py" "$WORK" 2>&1 | { grep --line-buffered -v -i warning || true; }
echo "== 4/4 merge =="
python3 "$ASR/asr/step3_merge.py" "$WORK" "$OUT"
b="$(basename "$IN")"
echo "Done: $OUT/${b%.*}.txt"
echo "Next: npm run debate -- --file \"$OUT/${b%.*}.txt\" --title … --date … (lists the voices to name)"
