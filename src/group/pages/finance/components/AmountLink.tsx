/** A figure that opens the group ledger filtered to the postings behind it. */
import { Link } from 'react-router-dom';
import { useI18n } from '@/core/i18n';
import type { Baisa } from '@/core/types';
import { Money, cn } from '@/core/ui';
import { fm } from '../messages';

export interface AmountLinkProps {
  value: Baisa;
  /** Destination in the ledger explorer. */
  to: string;
  strong?: boolean;
  /** What the amount is, for the link's accessible name (e.g. "Fuel, Logistics"). */
  label?: string;
  className?: string;
}

export function AmountLink({ value, to, strong = false, label, className }: AmountLinkProps) {
  const { tr, amount } = useI18n();
  const title = tr(fm.ledgerLinkTitle);
  return (
    <Link
      to={to}
      title={title}
      aria-label={label ? `${label}: ${amount(value)}. ${title}` : undefined}
      className={cn(
        '-mx-1 inline-block rounded-sm px-1 decoration-ink-3 underline-offset-[3px] transition-[color,background-color,border-color] hover:bg-accent-soft hover:underline',
        className,
      )}
    >
      <Money value={value} plain strong={strong} />
    </Link>
  );
}
