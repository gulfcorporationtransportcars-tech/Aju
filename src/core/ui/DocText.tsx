/**
 * Free text written by a department — an audit summary, a ledger memo — shown
 * with its document numbers and dates kept whole and left to right.
 *
 * Inside Arabic text a hyphenated number is otherwise reordered by the bidi
 * algorithm ("2027-09-20" reads "20-09-2027") and a document number may be
 * split at one of its hyphens when the line wraps.
 */
import type { ReactNode } from 'react';

/**
 * ISO dates (optionally with a time), codes such as `WB-2026-02075`, `PRJ-2026-004`, `LG-1002`, and
 * percentages (`5%`, `7.5%`, `-3,5%`), whose sign otherwise lands on the wrong side at the end of an
 * Arabic clause ("%5").
 */
const TOKEN = /\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?|[A-Z][A-Z0-9]{1,7}(?:-[A-Z0-9]+)+|[-−+]?\d+(?:[.,]\d+)?%/g;

/** The pieces of `text`, with each number-like token marked. Exported for tests. */
export function splitDocText(text: string): { text: string; token: boolean }[] {
  const parts: { text: string; token: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index;
    if (start > last) parts.push({ text: text.slice(last, start), token: false });
    parts.push({ text: match[0], token: true });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), token: false });
  return parts;
}

export function DocText({ text }: { text: string }): ReactNode {
  const parts = splitDocText(text);
  if (parts.every((part) => !part.token)) return text;
  return parts.map((part, index) =>
    part.token ? (
      // `num` is left to right and nowrap: a document number never splits at one of its hyphens.
      <span key={index} className="num">
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
}
