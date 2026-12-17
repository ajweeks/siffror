import { Fragment } from "react";

/**
 * Model-written text with its `**bold**` shown as bold. A `**` without a partner (a sentence cut
 * from a longer text can split a pair) is dropped rather than shown.
 */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p.replaceAll("**", "")}</Fragment>))}
    </>
  );
}
