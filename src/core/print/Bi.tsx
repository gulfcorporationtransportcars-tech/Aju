import { isValidElement } from 'react';
import clsx from 'clsx';

/** A piece of document text in both languages. Structurally identical to `Msg`. */
export interface BiText {
  en: string;
  ar: string;
}

export function isBiText(value: unknown): value is BiText {
  return (
    typeof value === 'object' &&
    value !== null &&
    !isValidElement(value) &&
    typeof (value as BiText).en === 'string' &&
    typeof (value as BiText).ar === 'string'
  );
}

export interface BiProps {
  en: string;
  ar: string;
  className?: string;
  /** English above Arabic (table headers, narrow cells) instead of English left / Arabic right. */
  stacked?: boolean;
}

/**
 * Bilingual label primitive for printed documents. English sits on the left
 * and Arabic on the right of the available width — the convention of Omani
 * commercial paper — whatever the UI language is; if the two do not fit on one
 * line the Arabic drops to a second line, still on the right.
 *
 * `stacked` puts English above Arabic (table headers, narrow cells);
 * `className="bi--inline"` keeps the pair side by side as one inline unit
 * (a unit in a table cell, a status, a value inside a sentence).
 */
export function Bi({ en, ar, className, stacked = false }: BiProps) {
  return (
    <span className={clsx('bi', stacked && 'bi--stacked', className)}>
      {en ? (
        <span className="bi__en" lang="en" dir="ltr">
          {en}
        </span>
      ) : null}
      {en && ar ? ' ' : null}
      {ar ? (
        <span className="bi__ar" lang="ar" dir="rtl">
          {ar}
        </span>
      ) : null}
    </span>
  );
}
