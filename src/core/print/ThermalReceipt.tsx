/**
 * 80mm thermal paper: the café receipt (a simplified tax invoice) and a
 * generic report slip (shift Z-report, cash drop). 72mm printable width,
 * pure black ink, English on the left and Arabic on the right.
 */
import type { ReactNode } from 'react';
import clsx from 'clsx';
import { formatDateTime, formatNumber } from '@/core/date';
import { translate } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount, type DocumentTotals } from '@/core/money';
import type { Baisa, ISODateTime } from '@/core/types';
import { Bi, type BiText } from './Bi';
import { CompanyMark } from './CompanyMark';
import { DOC_LABELS, letterheadFor } from './letterhead';
import { QrCode } from './QrCode';

const LABELS = {
  number: { en: 'No.', ar: 'الرقم' },
  date: { en: 'Date', ar: 'التاريخ' },
  cashier: { en: 'Cashier', ar: 'الكاشير' },
  item: { en: 'Item', ar: 'الصنف' },
  amount: { en: 'Amount (OMR)', ar: 'المبلغ (ر.ع.)' },
  subtotalNet: { en: 'Subtotal excl. VAT', ar: 'المجموع قبل الضريبة' },
  total: { en: 'Total (OMR)', ar: 'الإجمالي (ر.ع.)' },
  change: { en: 'Change', ar: 'الباقي' },
  vatIncluded: { en: 'Prices include VAT {rate}%', ar: 'الأسعار تشمل ضريبة القيمة المضافة \u2066{rate}%\u2069' },
  thanks: { en: 'Thank you for your visit', ar: 'شكراً لزيارتكم' },
} as const satisfies Record<string, BiText>;

export interface ThermalMeta {
  label: BiText;
  value: ReactNode;
}

export interface ThermalReceiptModifier {
  name_ar: string;
  name_en: string;
  /** Unit price of the modifier, when it is charged. */
  price?: Baisa;
}

export interface ThermalReceiptLine {
  name_ar: string;
  name_en: string;
  qty: number;
  unitPrice: Baisa;
  /** Line total as charged (quantity × unit price, modifiers included). */
  total: Baisa;
  modifiers?: readonly ThermalReceiptModifier[];
  /** Free-text kitchen note, printed as typed. */
  note?: string;
}

export interface ThermalReceiptProps {
  /** Prints this branch's name, address and licence. Defaults to the head office. */
  branchId?: string;
  /** Defaults to Tax Invoice / فاتورة ضريبية (a simplified tax invoice). */
  title?: BiText;
  number: string;
  dateTime: ISODateTime;
  cashier?: string;
  /** Order type, table, guests, customer … */
  meta?: readonly ThermalMeta[];
  lines: readonly ThermalReceiptLine[];
  /** From `computeTotals()` in `@/core/money`. */
  totals: DocumentTotals;
  /** Cash / Card … */
  tenders?: readonly { label: BiText; amount: Baisa }[];
  change?: Baisa;
  /** Defaults to a thank-you line in both languages. */
  footer?: BiText;
  /** Text or URL for a QR code at the foot of the receipt. */
  qr?: string;
  /** Item prices on the receipt already include VAT. */
  pricesIncludeVat?: boolean;
}

const rateOf = (totals: DocumentTotals) => ({ rate: formatNumber(totals.ratePct, { maxDecimals: 2 }) });

/** English label on the left, value in the middle, Arabic label on the right. */
function Fact({ label, children }: { label: BiText; children: ReactNode }) {
  return (
    <div className="rcpt-fact">
      <dt className="rcpt-fact__en" lang="en">
        {label.en}
      </dt>
      <dt className="rcpt-fact__ar" lang="ar" dir="rtl">
        {label.ar}
      </dt>
      <dd className="rcpt-fact__value" dir="auto">
        {children}
      </dd>
    </div>
  );
}

/** Bilingual label on the left, figure on the right. */
function Row({ label, children, kind = 'plain' }: { label: BiText; children: ReactNode; kind?: 'plain' | 'strong' | 'total' }) {
  return (
    <div className={clsx('rcpt-row', kind !== 'plain' && `rcpt-row--${kind}`)}>
      <dt className="rcpt-row__label">
        <Bi en={label.en} ar={label.ar} className="bi--inline" />
      </dt>
      <dd className="rcpt-row__value" dir="auto">
        {children}
      </dd>
    </div>
  );
}

function Money({ value }: { value: Baisa }) {
  return <span className="doc-num">{formatAmount(value)}</span>;
}

function ThermalHeader({ branchId }: { branchId?: string }) {
  const head = letterheadFor(branchId);
  const branchName = { en: head.branch.name_en, ar: head.branch.name_ar };
  const address = { en: head.branch.address_en, ar: head.branch.address_ar };
  return (
    <header className="rcpt-head">
      <CompanyMark mono className="rcpt-head__mark" />
      <p className="rcpt-head__name font-display" lang="ar" dir="rtl">
        {head.name.ar}
      </p>
      <p className="rcpt-head__name rcpt-head__name--en font-display" lang="en">
        {head.name.en}
      </p>
      <p lang="ar" dir="rtl">
        {branchName.ar}
      </p>
      <p lang="en">{branchName.en}</p>
      <p lang="ar" dir="rtl">
        {address.ar}
      </p>
      <p lang="en">{address.en}</p>
      <dl className="rcpt-facts rcpt-head__ids">
        <Fact label={DOC_LABELS.cr}>
          <span className="doc-num">{head.cr}</span>
        </Fact>
        <Fact label={DOC_LABELS.tin}>
          <span className="doc-num">{head.tin}</span>
        </Fact>
        {head.licence ? (
          <Fact label={DOC_LABELS.licence}>
            <span className="doc-num">{head.licence}</span>
          </Fact>
        ) : null}
        <Fact label={DOC_LABELS.tel}>
          <span className="doc-num">{head.phone}</span>
        </Fact>
      </dl>
    </header>
  );
}

function ThermalTitle({ title }: { title: BiText }) {
  return (
    <h1 className="rcpt-title">
      <Bi en={title.en} ar={title.ar} />
    </h1>
  );
}

function ThermalFooter({ footer }: { footer: BiText }) {
  return (
    <footer className="rcpt-foot">
      {footer.ar ? (
        <p lang="ar" dir="rtl">
          {footer.ar}
        </p>
      ) : null}
      {footer.en ? <p lang="en">{footer.en}</p> : null}
    </footer>
  );
}

/** Café / restaurant receipt on 80mm thermal paper, with C.R. and TIN as a simplified tax invoice. */
export function ThermalReceipt({
  branchId,
  title = common.taxInvoice,
  number,
  dateTime,
  cashier,
  meta = [],
  lines,
  totals,
  tenders = [],
  change,
  footer = LABELS.thanks,
  qr,
  pricesIncludeVat = false,
}: ThermalReceiptProps) {
  const hasVat = totals.ratePct > 0;
  const rate = rateOf(totals);
  return (
    <article className="print-paper rcpt font-sans" dir="ltr" lang="en" data-paper="receipt80">
      <ThermalHeader branchId={branchId} />
      <ThermalTitle title={title} />

      <dl className="rcpt-facts">
        <Fact label={LABELS.number}>
          <span className="doc-num">{number}</span>
        </Fact>
        <Fact label={LABELS.date}>
          <span className="doc-num">{formatDateTime(dateTime, 'en', 'short')}</span>
        </Fact>
        {cashier ? <Fact label={LABELS.cashier}>{cashier}</Fact> : null}
        {meta.map((item, index) => (
          <Fact key={`${item.label.en}-${index}`} label={item.label}>
            {item.value}
          </Fact>
        ))}
      </dl>

      <div className="rcpt-items">
        <div className="rcpt-items__head">
          <Bi en={LABELS.item.en} ar={LABELS.item.ar} className="bi--inline" />
          <Bi en={LABELS.amount.en} ar={LABELS.amount.ar} className="bi--inline" />
        </div>
        <ol className="rcpt-items__list">
          {lines.map((line, index) => (
            <li className="rcpt-item" key={`${line.name_en}-${index}`}>
              <Bi className="rcpt-item__name" en={line.name_en} ar={line.name_ar} />
              <div className="rcpt-item__calc">
                <span className="doc-num">
                  {formatNumber(line.qty, { maxDecimals: 3 })} × {formatAmount(line.unitPrice)}
                </span>
                <Money value={line.total} />
              </div>
              {line.modifiers?.map((modifier, modifierIndex) => (
                <div className="rcpt-item__modifier" key={`${modifier.name_en}-${modifierIndex}`}>
                  <Bi en={modifier.name_en} ar={modifier.name_ar} className="bi--inline" />
                  {modifier.price ? <span className="doc-num">+{formatAmount(modifier.price)}</span> : null}
                </div>
              ))}
              {line.note ? (
                <p className="rcpt-item__note">
                  <span dir="auto">{line.note}</span>
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </div>

      <dl className="rcpt-rows rcpt-totals">
        <Row label={pricesIncludeVat && hasVat ? LABELS.subtotalNet : common.subtotal}>
          <Money value={totals.subtotal} />
        </Row>
        {totals.discount > 0 ? (
          <Row label={common.discount}>
            <Money value={-totals.discount} />
          </Row>
        ) : null}
        {hasVat ? (
          <Row label={{ en: translate(common.vatPct, 'en', rate), ar: translate(common.vatPct, 'ar', rate) }}>
            <Money value={totals.vat} />
          </Row>
        ) : null}
        <Row label={LABELS.total} kind="total">
          <Money value={totals.total} />
        </Row>
      </dl>

      {tenders.length > 0 || change !== undefined ? (
        <dl className="rcpt-rows rcpt-tenders">
          {tenders.map((tender, index) => (
            <Row key={`${tender.label.en}-${index}`} label={tender.label}>
              <Money value={tender.amount} />
            </Row>
          ))}
          {change !== undefined ? (
            <Row label={LABELS.change} kind="strong">
              <Money value={change} />
            </Row>
          ) : null}
        </dl>
      ) : null}

      {pricesIncludeVat && hasVat ? (
        <p className="rcpt-note">
          <Bi en={translate(LABELS.vatIncluded, 'en', rate)} ar={translate(LABELS.vatIncluded, 'ar', rate)} stacked />
        </p>
      ) : null}

      {qr ? (
        <div className="rcpt-qr">
          <QrCode value={qr} size={112} title={number} />
        </div>
      ) : null}

      <ThermalFooter footer={footer} />
    </article>
  );
}

export interface ThermalReportRow {
  label: BiText;
  value: ReactNode;
  /** Bold closing figure of a section. */
  emphasis?: boolean;
}

export interface ThermalReportSection {
  heading?: BiText;
  rows: readonly ThermalReportRow[];
}

export interface ThermalReportProps {
  title: BiText;
  /** Prints this branch's name, address and licence. Defaults to the head office. */
  branchId?: string;
  /** Shift number, opened / closed times, cashier, terminal … */
  meta?: readonly ThermalMeta[];
  sections: readonly ThermalReportSection[];
  footer?: BiText;
}

/** Generic 80mm report slip: shift Z-report, cash drop slip, end-of-day summary. */
export function ThermalReport({ title, branchId, meta = [], sections, footer }: ThermalReportProps) {
  return (
    <article className="print-paper rcpt font-sans" dir="ltr" lang="en" data-paper="receipt80">
      <ThermalHeader branchId={branchId} />
      <ThermalTitle title={title} />

      {meta.length > 0 ? (
        <dl className="rcpt-facts">
          {meta.map((item, index) => (
            <Fact key={`${item.label.en}-${index}`} label={item.label}>
              {item.value}
            </Fact>
          ))}
        </dl>
      ) : null}

      {sections.map((section, index) => (
        <section className="rcpt-section" key={`${section.heading?.en ?? 'section'}-${index}`}>
          {section.heading ? (
            <h2 className="rcpt-section__heading">
              <Bi en={section.heading.en} ar={section.heading.ar} />
            </h2>
          ) : null}
          <dl className="rcpt-rows">
            {section.rows.map((row, rowIndex) => (
              <Row key={`${row.label.en}-${rowIndex}`} label={row.label} kind={row.emphasis ? 'strong' : 'plain'}>
                {row.value}
              </Row>
            ))}
          </dl>
        </section>
      ))}

      {footer ? <ThermalFooter footer={footer} /> : null}
    </article>
  );
}
