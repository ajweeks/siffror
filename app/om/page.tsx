import type { Metadata } from "next";
import { AboutPage } from "@/components/AboutPage";
import { isReadOnly } from "@/lib/mode";
import "../siffror.css";

export const metadata: Metadata = { title: "Om och källor · Stämmer siffrorna?" };

// Read-only mode is decided per request, not baked in at build time.
export const dynamic = "force-dynamic";

export default function Page() {
  return <AboutPage readOnly={isReadOnly()} />;
}
