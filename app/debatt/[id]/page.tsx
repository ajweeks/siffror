import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DebatePage } from "@/components/DebatePage";
import { isReadOnly } from "@/lib/mode";
import { isDebateId } from "@/lib/transcript";
import "../../siffror.css";

export const metadata: Metadata = { title: "Debatt" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isDebateId(id)) notFound();
  return <DebatePage id={id} readOnly={isReadOnly()} />;
}
