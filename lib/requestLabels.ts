// Labels for the request queue, safe for the browser (lib/requests.ts is server only).

import type { TextKind } from "./types";
import { TEXT_KINDS } from "./types";

export type RequestStatus = "ny" | "godkänd" | "kontrollerad" | "avböjd";
export const REQUEST_STATUSES: readonly RequestStatus[] = ["ny", "godkänd", "kontrollerad", "avböjd"];

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { ny: "Inväntar granskning", godkänd: "Godkänd, kontrolleras", kontrollerad: "Kontrollerad", avböjd: "Avböjd" };

/** Kinds a reader may ask about (not "privat"). */
export const REQUEST_KINDS: TextKind[] = TEXT_KINDS.filter((k) => k !== "privat");
