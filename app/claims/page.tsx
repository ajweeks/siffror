import type { Metadata } from "next";
import { ClaimsPage } from "@/components/ClaimsPage";
import { isReadOnly } from "@/lib/mode";
import "../siffror.css";

export const metadata: Metadata = { title: "Påståenden · Stämmer siffrorna?" };

// Read-only mode is decided per request, not baked in at build time.
export const dynamic = "force-dynamic";

export default function Page() {
  return <ClaimsPage readOnly={isReadOnly()} />;
}
