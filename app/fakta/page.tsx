import type { Metadata } from "next";
import { FactsPage } from "@/components/FactsPage";
import { isReadOnly } from "@/lib/mode";
import "../siffror.css";

export const metadata: Metadata = { title: "Fakta och API" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <FactsPage readOnly={isReadOnly()} />;
}
