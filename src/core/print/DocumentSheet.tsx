/**
 * A4 document building blocks. Every sheet is bilingual on the same page —
 * English on the left, Arabic on the right — and is laid out as a fixed
 * left-to-right page that does not follow the UI language or theme.
 */
import type { CSSProperties, ReactNode } from 'react';
import clsx from 'clsx';
import { formatNumber } from '@/core/date';
import { translate } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount, type DocumentTotals } from '@/core/money';
import type { Baisa } from '@/core/types';
import { amountInWords as spellAmount } from './amountInWords';
import { Bi, isBiText, type BiText } from './Bi';
import { CompanyMark } from './CompanyMark';
import { DOC_LABELS, letterheadFor, type Letterhead } from './letterhead';
import { QrCode } from './QrCode';

const LABELS = {
  taxable: common.taxableAmount,
  exempt: { en: 'Non-taxable amount', ar: 'المبلغ غير الخاضع للضريبة' },
  total: { en: 'Total (OMR)', ar: 'الإجمالي (ر.ع.)' },
  amountInWords: { en: 'Amount in words', ar: 'المبلغ كتابةً' },
  notes: { en: 'Terms and notes', ar: 'الشروط والملاحظات' },
  generated: { en: 'This is a computer-generated document.', ar: 'هذا المستند صادر آلياً من النظام.' },
} as const satisfies Record<string, BiText>;

const cols = (count: number) => ({ '--doc-cols': count }) as CSSProperties;

/* ------------------------------ key / values ------------------------------ */

export interface DocKeyValue {
  label: BiText;
  value: ReactNode;
}

export interface DocKeyValuesProps {
  items: readonly DocKeyValue[];
  columns?: 2 | 3 | 4;
}

/** Grid of labelled facts (dates, references, vehicle and driver details …). */
export function DocKeyValues({ items, columns = 4 }: DocKeyValuesProps) {
  return (
    <dl className="doc-kv" style={cols(columns)}>
      {items.map((item, index) => (
        <div className="doc-kv__item" key={`${item.label.en}-${index}`}>
          <dt className="doc-kv__label">
            <Bi en={item.label.en} ar={item.label.ar} />
          </dt>
          <dd className="doc-kv__value" dir="auto">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/* --------------------------------- section -------------------------------- */

export interface DocSectionProps {
  heading?: BiText;
  children: ReactNode;
}

/** A titled block inside the document body. */
export function DocSection({ heading, children }: DocSectionProps) {
  return (
    <section className="doc-section">
      {heading ? (
        <h2 className="doc-section__heading">
          <Bi en={heading.en} ar={heading.ar} />
        </h2>
      ) : null}
      {children}
    </section>
  );
}

/* ---------------------------------- table --------------------------------- */

export interface DocTableColumn<T> {
  key: string;
  header: BiText;
  cell: (row: T, index: number) => ReactNode;
  /** `start` = left and `end` = right on the sheet (it does not mirror). Use `end` for figures. */
  align?: 'start' | 'end' | 'center';
  /** Any CSS width, e.g. `'18mm'` or `'12%'`. Columns without one share the rest. */
  width?: string;
}

export interface DocTableProps<T> {
  columns: readonly DocTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  /** Extra `<tr>` rows printed once after the last row (e.g. a quantity total). */
  footer?: ReactNode;
  /** Tighter rows for long lists. */
  dense?: boolean;
}

/**
 * Line-item table. The bilingual header row repeats at the top of every
 * printed page and a row never splits across two pages.
 */
export function DocTable<T>({ columns, rows, rowKey, footer, dense = false }: DocTableProps<T>) {
  return (
    <table className={clsx('doc-table', dense && 'doc-table--dense')}>
      <colgroup>
        {columns.map((column) => (
          <col key={column.key} style={column.width ? { width: column.width } : undefined} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.key} scope="col" data-align={column.align ?? 'start'}>
              <Bi en={column.header.en} ar={column.header.ar} stacked />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={rowKey(row, index)}>
            {columns.map((column) => (
              <td key={column.key} data-align={column.align ?? 'start'} dir="auto">
                {column.cell(row, index)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {footer ? <tfoot>{footer}</tfoot> : null}
    </table>
  );
}

/* --------------------------------- totals --------------------------------- */

export interface DocTotalsExtraRow {
  label: BiText;
  /** Positive amount in baisa. */
  value: Baisa;
  /** Bold closing figure, e.g. balance due / net receivable. */
  emphasis?: boolean;
  /** Shown as a deduction (−), e.g. retention, advance recovery, amount paid. */
  negative?: boolean;
}

export interface DocTotalsProps {
  /** From `computeTotals()` in `@/core/money`. */
  totals: DocumentTotals;
  /** Rows after the total, e.g. retention, advance recovery, paid, balance due. */
  extraRows?: readonly DocTotalsExtraRow[];
  /** Defaults to "Total (OMR) / الإجمالي (ر.ع.)". */
  totalLabel?: BiText;
  /**
   * Leave out the "Subtotal" row when it would only repeat the total (no discount and no VAT) or when the
   * document's own lines already end in it (an IPC). Default false.
   */
  hideSubtotal?: boolean;
}

interface TotalsRow {
  key: string;
  label: BiText;
  amount: Baisa;
  kind: 'plain' | 'total' | 'emphasis';
}

function totalsRows({ totals, extraRows = [], totalLabel = LABELS.total, hideSubtotal = false }: DocTotalsProps): TotalsRow[] {
  const rows: TotalsRow[] = hideSubtotal ? [] : [{ key: 'subtotal', label: common.subtotal, amount: totals.subtotal, kind: 'plain' }];
  if (totals.discount > 0) rows.push({ key: 'discount', label: common.discount, amount: -totals.discount, kind: 'plain' });
  if (totals.ratePct > 0) {
    rows.push({ key: 'taxable', label: LABELS.taxable, amount: totals.taxable, kind: 'plain' });
    if (totals.exempt > 0) rows.push({ key: 'exempt', label: LABELS.exempt, amount: totals.exempt, kind: 'plain' });
    const rate = { rate: formatNumber(totals.ratePct, { maxDecimals: 2 }) };
    rows.push({
      key: 'vat',
      label: { en: translate(common.vatPct, 'en', rate), ar: translate(common.vatPct, 'ar', rate) },
      amount: totals.vat,
      kind: 'plain',
    });
  }
  rows.push({ key: 'total', label: totalLabel, amount: totals.total, kind: 'total' });
  extraRows.forEach((row, index) => {
    rows.push({
      key: `extra-${index}`,
      label: row.label,
      amount: row.negative ? -Math.abs(row.value) : row.value,
      kind: row.emphasis ? 'emphasis' : 'plain',
    });
  });
  return rows;
}

/**
 * Totals block: Subtotal / Discount / Taxable amount / VAT x% / Total, with
 * bilingual labels and 3-decimal figures, followed by any extra rows.
 */
export function DocTotals(props: DocTotalsProps) {
  return (
    <table className="doc-totals">
      <tbody>
        {totalsRows(props).map((row) => (
          <tr key={row.key} className={clsx('doc-totals__row', row.kind !== 'plain' && `doc-totals__row--${row.kind}`)}>
            <th scope="row" className="doc-totals__label">
              <Bi en={row.label.en} ar={row.label.ar} />
            </th>
            <td className="doc-totals__amount doc-num">{formatAmount(row.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------------------------------- sheet --------------------------------- */

export interface DocParty {
  heading: BiText;
  lines: readonly ReactNode[];
}

/** One signature box of a document's closing block. */
export interface DocSignature {
  caption: BiText;
  /** Printed under the line: who signed (a `<Bi>` for a bilingual name, or plain text). */
  name?: ReactNode;
  /** A captured signature (data URL), drawn above the line. */
  image?: string | null;
}

export interface DocumentSheetProps {
  /** e.g. `{ en: 'Tax Invoice', ar: 'فاتورة ضريبية' }` */
  title: BiText;
  /** Document number, shown prominently. */
  number: string;
  /** Optional stamp such as Paid / مدفوعة, Draft / مسودة. */
  status?: BiText;
  /** Issuing branch — defaults to the head office; prints that branch's address and licence. */
  branchId?: string;
  /** Date, due date, reference, payment terms … */
  meta: readonly DocKeyValue[];
  /** e.g. Bill to / Shipper / Consignee. */
  parties?: readonly DocParty[];
  /** `DocTable`s and `DocSection`s. */
  children: ReactNode;
  /** `<DocTotals … />` */
  totals?: ReactNode;
  /** Prints this amount in words in both languages. */
  amountInWords?: Baisa;
  /** Terms and conditions / remarks. */
  notes?: BiText | ReactNode;
  /**
   * Signature boxes, e.g. Prepared by / Received by. A plain caption leaves the box empty for a pen; a
   * `DocSignature` can also print the signer's name under the line and a captured signature image above it.
   */
  signatures?: readonly (BiText | DocSignature)[];
  /** QR block (tracking / verification). */
  qr?: { value: string; caption?: BiText };
  /** Extra line in the page footer. */
  footerNote?: BiText;
}

function metaColumns(count: number): 2 | 3 | 4 {
  if (count <= 2) return 2;
  if (count <= 4) return count as 3 | 4;
  return count <= 6 ? 3 : 4;
}

/** A number with its bilingual label, e.g. "C.R. No. 1248706". */
function DocId({ label, value }: { label: string; value: string }) {
  return (
    <span className="doc-id">
      <span className="doc-id__label">{label}</span> <span className="doc-num">{value}</span>
    </span>
  );
}

function LetterheadSide({ head, lang }: { head: Letterhead; lang: 'en' | 'ar' }) {
  return (
    <div className={clsx('doc-letterhead__side', lang === 'ar' && 'doc-letterhead__side--ar')} lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <p className="doc-letterhead__name font-display">{head.name[lang]}</p>
      <p>{head.legalType[lang]}</p>
      {head.branchName ? <p className="doc-letterhead__branch">{head.branchName[lang]}</p> : null}
      <p>{head.address[lang]}</p>
      <p>{head.postal[lang]}</p>
      <p className="doc-letterhead__row">
        <DocId label={DOC_LABELS.tel[lang]} value={head.phone} />
        <span className="doc-num">{head.email}</span>
      </p>
      <p className="doc-letterhead__row doc-letterhead__ids">
        <DocId label={DOC_LABELS.cr[lang]} value={head.cr} />
        <DocId label={DOC_LABELS.tin[lang]} value={head.tin} />
        {head.licence ? <DocId label={DOC_LABELS.licence[lang]} value={head.licence} /> : null}
      </p>
    </div>
  );
}

function FooterSide({ head, lang }: { head: Letterhead; lang: 'en' | 'ar' }) {
  return (
    <span className="doc-footer__ids" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <span className="doc-footer__company">{head.name[lang]}</span>
      <DocId label={DOC_LABELS.cr[lang]} value={head.cr} />
      <DocId label={DOC_LABELS.tin[lang]} value={head.tin} />
    </span>
  );
}

/**
 * One A4 document: company letterhead, bilingual title and number, facts,
 * parties, body, totals, amount in words, notes, QR, signatures and a footer
 * that repeats on every printed page.
 */
export function DocumentSheet({
  title,
  number,
  status,
  branchId,
  meta,
  parties,
  children,
  totals,
  amountInWords,
  notes,
  signatures,
  qr,
  footerNote,
}: DocumentSheetProps) {
  const head = letterheadFor(branchId);
  const hasNotes = notes !== undefined && notes !== null && notes !== false && notes !== '';
  const hasSummary = Boolean(totals) || amountInWords !== undefined;
  // The QR sits beside the totals when the document has them, otherwise beside the notes.
  const qrBlock = qr ? (
    <figure className="doc-qr">
      <QrCode value={qr.value} size={98} title={qr.caption?.en} />
      {qr.caption ? (
        <figcaption>
          <Bi en={qr.caption.en} ar={qr.caption.ar} stacked />
        </figcaption>
      ) : null}
    </figure>
  ) : null;
  const footer = (
    <>
      {footerNote ? <Bi className="doc-footer__row doc-footer__note" en={footerNote.en} ar={footerNote.ar} /> : null}
      <div className="doc-footer__row">
        <FooterSide head={head} lang="en" />
        <FooterSide head={head} lang="ar" />
      </div>
      <Bi className="doc-footer__row" en={LABELS.generated.en} ar={LABELS.generated.ar} />
    </>
  );
  return (
    <article className="print-paper doc-sheet font-sans" dir="ltr" lang="en" data-paper="a4" data-doc-number={number}>
      {/* Layout table: its header and footer groups repeat on every printed page, giving each page its margins and footer. */}
      <table className="doc-frame" role="presentation">
        <thead>
          <tr>
            <td className="doc-frame__top" />
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="doc-frame__body">
              <header className="doc-letterhead">
                <LetterheadSide head={head} lang="en" />
                <CompanyMark className="doc-letterhead__mark" />
                <LetterheadSide head={head} lang="ar" />
              </header>

              <h1 className="doc-title">
                <span className="doc-title__text" lang="en">
                  {title.en}
                </span>
                <span className="doc-title__id">
                  <span className="doc-title__number doc-num">{number}</span>
                  {status ? (
                    <span className="doc-stamp">
                      <Bi en={status.en} ar={status.ar} className="bi--inline" />
                    </span>
                  ) : null}
                </span>
                <span className="doc-title__text doc-title__text--ar" lang="ar" dir="rtl">
                  {title.ar}
                </span>
              </h1>

              {meta.length > 0 ? <DocKeyValues items={meta} columns={metaColumns(meta.length)} /> : null}

              {parties && parties.length > 0 ? (
                <div className="doc-parties" style={cols(Math.min(parties.length, 3))}>
                  {parties.map((party, index) => (
                    <section className="doc-party" key={`${party.heading.en}-${index}`}>
                      <h2 className="doc-party__heading">
                        <Bi en={party.heading.en} ar={party.heading.ar} />
                      </h2>
                      {party.lines.map((line, lineIndex) => (
                        <div className="doc-party__line" key={lineIndex} dir="auto">
                          {line}
                        </div>
                      ))}
                    </section>
                  ))}
                </div>
              ) : null}

              <div className="doc-content">{children}</div>

              {/*
                Closing block. Totals, amount in words, notes and signatures move to the next page together, so a
                signature is never stranded on a page that does not show the amount it signs for.
              */}
              <div className="doc-tail">
                {hasSummary ? (
                  <div className="doc-summary">
                    {qrBlock}
                    {amountInWords !== undefined ? (
                      <div className="doc-words">
                        <Bi className="doc-words__label" en={LABELS.amountInWords.en} ar={LABELS.amountInWords.ar} />
                        <p className="doc-words__text" lang="en">
                          {spellAmount(amountInWords, 'en')}
                        </p>
                        <p className="doc-words__text doc-words__text--ar" lang="ar" dir="rtl">
                          {spellAmount(amountInWords, 'ar')}
                        </p>
                      </div>
                    ) : null}
                    {totals ? <div className="doc-summary__totals">{totals}</div> : null}
                  </div>
                ) : null}

                <div className="doc-end">
                  {hasNotes || (qrBlock && !hasSummary) ? (
                    <div className="doc-closing">
                      {hasNotes ? (
                        <div className="doc-notes">
                          <Bi className="doc-notes__heading" en={LABELS.notes.en} ar={LABELS.notes.ar} />
                          {isBiText(notes) ? (
                            <div className="doc-notes__columns">
                              <p lang="en">{notes.en}</p>
                              <p lang="ar" dir="rtl">
                                {notes.ar}
                              </p>
                            </div>
                          ) : (
                            <div className="doc-notes__body">{notes}</div>
                          )}
                        </div>
                      ) : null}
                      {hasSummary ? null : qrBlock}
                    </div>
                  ) : null}

                  {signatures && signatures.length > 0 ? (
                    <div className="doc-signatures" style={cols(Math.min(signatures.length, 4))}>
                      {signatures.map((entry, index) => {
                        const signature: DocSignature = 'caption' in entry ? entry : { caption: entry };
                        return (
                          <div className="doc-signature" key={`${signature.caption.en}-${index}`}>
                            {signature.image ? <img className="doc-signature__image" src={signature.image} alt="" /> : null}
                            <Bi className="doc-signature__caption" en={signature.caption.en} ar={signature.caption.ar} />
                            {signature.name != null && signature.name !== false ? <div className="doc-signature__name">{signature.name}</div> : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </div>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td className="doc-frame__foot">
              <footer className="doc-footer">{footer}</footer>
            </td>
          </tr>
        </tfoot>
      </table>
      {/*
        Print-only twin of the footer, pinned to the foot of every printed page (see print.css and session.ts).
        The footer above then only reserves the space, so the last page of a long document also ends with its footer.
      */}
      <div className="doc-footer-pinned" aria-hidden="true">
        <div className="doc-footer">{footer}</div>
      </div>
    </article>
  );
}
