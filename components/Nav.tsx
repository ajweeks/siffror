"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SITE_NAME } from "@/lib/site";
import { SearchBox } from "./SearchBox";
import { ThemeToggle } from "./ThemeToggle";

const LINKS = [
  { href: "/claims", label: "Påståenden" },
  { href: "/texter", label: "Texter" },
  { href: "/partier", label: "Partier" },
  { href: "/fakta", label: "Fakta och API" },
  { href: "/granska", label: "Begär granskning" },
  { href: "/om", label: "Om" },
];

export function Nav({ readOnly = false }: { readOnly?: boolean }) {
  const path = usePathname();
  // The reports page is for whoever runs the tool; published readers reach the form on /om.
  const links = readOnly ? LINKS : [...LINKS, { href: "/debatt/ny", label: "Ny debatt" }, { href: "/synpunkter", label: "Synpunkter" }];
  const on = (href: string) => path === href || path.startsWith(`${href}/`) || (href === "/partier" && path.startsWith("/personer/"));
  return (
    <>
      <a href="#main" className="skip">
        Till innehållet
      </a>
      <header className="sf__nav">
        <Link href="/" className="sf__brand" aria-current={path === "/" ? "page" : undefined}>
          {SITE_NAME}
        </Link>
        <nav aria-label="Huvudmeny">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={on(l.href) ? "is-on" : ""} aria-current={on(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        {path !== "/" && path !== "/sok" && <SearchBox />}
        <ThemeToggle />
      </header>
    </>
  );
}
