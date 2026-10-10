import type { ReactNode } from "react";

// Must match MARK_START / MARK_END in backend/bb4/repositories/search.py.
const MARK_RE = /⟦(.*?)⟧/gs;

/** Render a search snippet with matches in <mark>. Built from React nodes
 *  (never innerHTML), so stored text can't inject markup. */
export function Highlight({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<mark key={m.index}>{m[1]}</mark>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
