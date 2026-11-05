import type { Metadata } from "next";
import { SiffrorApp } from "@/components/SiffrorApp";
import { isReadOnly } from "@/lib/mode";
import "./siffror.css";

export const metadata: Metadata = {
  title: "Stämmer siffrorna?",
  description: "Kontrollerar sifferpåståenden i riksdagsanföranden mot SCB:s statistikdatabas.",
};

// Read-only mode is decided per request, not baked in at build time.
export const dynamic = "force-dynamic";

export default function Page() {
  return <SiffrorApp readOnly={isReadOnly()} />;
}
