import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import { SearchPage } from "@/components/SearchPage";
import { isReadOnly } from "@/lib/mode";
import "../siffror.css";

export const metadata: Metadata = { title: "Sök" };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  return (
    <div className="sf sf--claims">
      <Nav readOnly={isReadOnly()} />
      <SearchPage q={(Array.isArray(q) ? q[0] : q ?? "").slice(0, 300)} />
    </div>
  );
}
