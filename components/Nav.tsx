"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Anföranden" },
  { href: "/claims", label: "Påståenden" },
  { href: "/om", label: "Om och källor" },
];

export function Nav({ readOnly = false }: { readOnly?: boolean }) {
  const path = usePathname();
  // The reports page is for whoever runs the tool; published readers reach the form on /om.
  const links = readOnly ? LINKS : [...LINKS, { href: "/synpunkter", label: "Synpunkter" }];
  return (
    <nav className="sf__nav">
      <Link href="/" className="sf__brand">
        <b>Stämmer siffrorna?</b>
      </Link>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={path === l.href ? "is-on" : ""}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
