import type { Metadata } from "next";
import { RequestPage } from "@/components/RequestPage";
import { isReadOnly } from "@/lib/mode";
import "../siffror.css";

export const metadata: Metadata = { title: "Begär granskning" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <RequestPage readOnly={isReadOnly()} />;
}
