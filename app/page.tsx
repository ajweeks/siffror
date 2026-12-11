import { redirect } from "next/navigation";
import { HomePage } from "@/components/HomePage";
import { isReadOnly } from "@/lib/mode";
import "./siffror.css";


// Read-only mode is decided per request, not baked in at build time.
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = await searchParams;
  // Old links to a speech (/?id=…) open it in the text view.
  if (typeof p.id === "string") redirect(`/texter?id=${encodeURIComponent(p.id)}${typeof p.claim === "string" ? `&claim=${encodeURIComponent(p.claim)}` : ""}`);
  return <HomePage readOnly={isReadOnly()} />;
}
