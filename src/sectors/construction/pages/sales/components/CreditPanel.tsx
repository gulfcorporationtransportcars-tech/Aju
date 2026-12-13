/**
 * A customer's credit position (limit, used, available — optionally with the document being prepared)
 * and the compact customer card shown beside sales forms.
 */
import { Link } from 'react-router-dom';
import { Phone } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Alert, KeyValue, Money, ProgressBar } from '@/core/ui';
import { vocab, type CreditStatus, type Customer } from '@/sectors/construction/data';
import { creditTone, daysText } from '../lib';
import { m } from '../messages';
import { CustomerTypeBadge, TierBadge } from './badges';

export interface CreditPositionProps {
  credit: CreditStatus;
  /** Include the document being prepared (`credit.orderTotal`) and what the account would stand at with it. */
  withDocument?: boolean;
  /** Hide the warning line (the caller shows its own). */
  quiet?: boolean;
  /** What exceeding the limit means for the document being prepared; defaults to the sales-order wording. */
  exceedNote?: string;
}

export function CreditPosition({ credit, withDocument = false, quiet = false, exceedNote }: CreditPositionProps) {
  const { tr, pct } = useI18n();
  const showDocument = withDocument && credit.orderTotal > 0;
  const used = showDocument ? credit.wouldBe : credit.used;
  const usagePct = credit.limit > 0 ? (used * 100) / credit.limit : used > 0 ? 100 : 0;
  const exceeded = showDocument ? credit.wouldExceed : credit.overLimit;
  const rows = [
    { label: tr(vocab.creditLimit), value: <Money value={credit.limit} /> },
    { label: tr(m.receivablesNow), value: <Money value={credit.receivables} /> },
    { label: tr(m.openOrdersNow), value: <Money value={credit.openOrders} /> },
    { label: tr(vocab.creditUsed), value: <Money value={credit.used} strong /> },
    { label: tr(vocab.creditAvailable), value: <Money value={credit.available} strong /> },
    ...(showDocument
      ? [
          { label: tr(m.thisDocument), value: <Money value={credit.orderTotal} /> },
          { label: tr(m.afterThisDocument), value: <Money value={credit.wouldBe} strong /> },
        ]
      : []),
    ...(exceeded
      ? [
          {
            label: tr(m.overLimitBy),
            value: <Money value={showDocument ? credit.exceededBy : credit.used - credit.limit} strong className="text-bad" />,
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <ProgressBar value={usagePct} tone={creditTone(usagePct)} label={tr(m.creditUsage, { pct: ltr(pct(usagePct, 0)) })} />
      <KeyValue columns={1} dense items={rows} />
      {quiet ? null : showDocument && credit.wouldExceed ? (
        <Alert tone="warn">{exceedNote ?? tr(m.wouldExceedWarn)}</Alert>
      ) : credit.overLimit ? (
        <Alert tone="warn">{tr(m.alreadyOverLimit)}</Alert>
      ) : null}
    </div>
  );
}

export interface CustomerCardProps {
  customer: Customer;
  /** Credit position — pass it for credit accounts. */
  credit?: CreditStatus;
  withDocument?: boolean;
  /** Link the name to the customer account. */
  linked?: boolean;
  /** Leave the over-limit warning to the caller. */
  quiet?: boolean;
  exceedNote?: string;
}

/** Who the document is for: names, phone, tier, terms and — for credit accounts — the credit position. */
export function CustomerCard({ customer, credit, withDocument = false, linked = true, quiet = false, exceedNote }: CustomerCardProps) {
  const { tr, L, lang } = useI18n();
  const { path } = useWorkspace();
  const otherName = lang === 'ar' ? customer.name_en : customer.name_ar;
  const name = L(customer);
  return (
    <div className="flex flex-col gap-3">
      <div className="min-w-0">
        {linked && !customer.walkIn ? (
          <Link to={path(`customers?customer=${customer.id}`)} className="font-semibold text-accent-ink hover:underline">
            {name}
          </Link>
        ) : (
          <p className="font-semibold text-ink">{name}</p>
        )}
        {otherName && otherName !== name ? (
          <p className="text-[13px] text-ink-2">
            <bdi>{otherName}</bdi>
          </p>
        ) : null}
        {customer.phone ? (
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-ink-2">
            <Phone className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="num">{customer.phone}</span>
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <CustomerTypeBadge type={customer.type} />
        <TierBadge tier={customer.priceTier} />
        <span className="text-[13px] text-ink-2">
          {customer.type === 'credit' ? (
            <>
              {tr(vocab.paymentTerms)} <span className="font-medium text-ink">{daysText(customer.paymentTermsDays, lang)}</span>
            </>
          ) : (
            tr(m.cashTerms)
          )}
        </span>
      </div>
      {customer.type === 'credit' && credit ? (
        <CreditPosition credit={credit} withDocument={withDocument} quiet={quiet} {...(exceedNote ? { exceedNote } : {})} />
      ) : (
        <p className="text-[13px] text-ink-2">{tr(m.cashCustomerNote)}</p>
      )}
    </div>
  );
}
