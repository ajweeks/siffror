import type { Metadata } from "next";
import { NewDebatePage } from "@/components/NewDebatePage";
import { isReadOnly } from "@/lib/mode";
import "../../siffror.css";

export const metadata: Metadata = { title: "Ny debatt" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <NewDebatePage readOnly={isReadOnly()} />;
}
