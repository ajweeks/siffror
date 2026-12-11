"use client";
// The search field: a plain GET form to /sok, so it works without JavaScript. "/" focuses it
// from anywhere on the page, unless the reader is typing in another field.

import { useEffect, useRef } from "react";

export function SearchBox({ defaultValue = "", autoFocus = false, large = false }: { defaultValue?: string; autoFocus?: boolean; large?: boolean }) {
  const placeholder = large ? "Sök person, parti, ämne eller datum" : "Sök";
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      ref.current?.focus();
      ref.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form role="search" action="/sok" method="get" className={`search ${large ? "search--large" : ""}`}>
      <label htmlFor={large ? "q-large" : "q"} className="visually-hidden">
        Sök
      </label>
      <input
        ref={ref}
        id={large ? "q-large" : "q"}
        name="q"
        type="search"
        defaultValue={defaultValue}
        autoFocus={autoFocus}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-keyshortcuts="/"
      />
      <kbd aria-hidden="true">/</kbd>
    </form>
  );
}
