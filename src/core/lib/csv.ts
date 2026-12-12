/**
 * CSV export (RFC 4180) for tables and reports.
 *
 * ```ts
 * downloadCsv('freight-invoices', ['No.', 'Customer', 'Amount (OMR)'], rows.map((r) => [r.number, r.customer, formatAmount(r.total, { grouping: false })]));
 * ```
 */

export type CsvCell = string | number | null | undefined;

/** A string that is only a signed number / phone number — safe to leave as typed. */
const SIGNED_NUMERIC = /^[+-][\d\s.,()]*$/;

/**
 * Spreadsheets execute cells that start with `=`, `@`, `+` or `-` as formulas.
 * Exported text comes from user input (customer names, notes), so such cells are
 * prefixed with an apostrophe; plain signed numbers and phone numbers are left alone.
 */
function neutraliseFormula(text: string): string {
  const first = text.charAt(0);
  if (first === '=' || first === '@' || first === '\t' || first === '\r') return `'${text}`;
  if ((first === '+' || first === '-') && !SIGNED_NUMERIC.test(text)) return `'${text}`;
  return text;
}

function encodeCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = neutraliseFormula(String(value));
  return /[",\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialise a header row + data rows. Fields are quoted when needed, quotes are doubled, lines end with CRLF. */
export function toCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [headers.map(encodeCell).join(',')];
  for (const row of rows) lines.push(row.map(encodeCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** Download a CSV file. Encoded as UTF-8 with a byte-order mark so Excel renders Arabic correctly. */
export function downloadCsv(filename: string, headers: readonly string[], rows: readonly (readonly CsvCell[])[]): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob(['\uFEFF', toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = /\.csv$/i.test(filename) ? filename : `${filename}.csv`;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
