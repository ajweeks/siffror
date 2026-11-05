import type { Metadata } from "next";
import { FeedbackPage } from "@/components/FeedbackPage";
import { isReadOnly } from "@/lib/mode";
import "../siffror.css";

export const metadata: Metadata = { title: "Synpunkter · Stämmer siffrorna?", robots: { index: false } };

export const dynamic = "force-dynamic";

export default function Page() {
  return <FeedbackPage readOnly={isReadOnly()} />;
}
