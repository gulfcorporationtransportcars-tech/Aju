/** Small pieces of the menu editor: the station badge, a modifier group's rule in words, a price with its VAT twin. */
import { ChefHat, Coffee } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import type { Baisa } from '@/core/types';
import { Badge, Money } from '@/core/ui';
import { STATION_LABELS, type ModifierGroup, type Station, type VatMode } from '@/sectors/restaurant/data';
import { groupRule, priceViews } from '../lib';
import { m, menu } from '../messages';

export function StationBadge({ station, size }: { station: Station; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge icon={station === 'kitchen' ? ChefHat : Coffee} size={size}>
      {tr(STATION_LABELS[station])}
    </Badge>
  );
}

/** "Required, choose 1" / "Optional, up to 3" — as a badge with the count beside it, or as plain text. */
export function GroupRule({ group, plain = false }: { group: Pick<ModifierGroup, 'min' | 'max'>; plain?: boolean }) {
  const { tr, lang } = useI18n();
  const rule = groupRule(group);
  const count = rule.required
    ? rule.exact
      ? rule.min === 1
        ? tr(menu.ruleExactOne)
        : tr(menu.ruleExact, { n: rule.min })
      : tr(menu.ruleRange, { min: rule.min, max: rule.max })
    : tr(menu.ruleUpTo, { max: rule.max });
  const kind = tr(rule.required ? menu.required : menu.optionalGroup);
  if (plain) return <>{`${kind}${lang === 'ar' ? '، ' : ', '}${count.charAt(0).toLowerCase()}${count.slice(1)}`}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge tone={rule.required ? 'accent' : 'neutral'}>{kind}</Badge>
      <span className="text-[13px] text-ink-2">{count}</span>
    </span>
  );
}

/** A listed price with the other side of the VAT setting under it ("1.714 excl. VAT"), or "No VAT". */
export function PriceCell({ price, vatable, vat, prefix }: { price: Baisa; vatable: boolean; vat: VatMode; prefix?: string }) {
  const { tr, amount } = useI18n();
  const views = priceViews(price, vatable, vat);
  return (
    <span className="flex flex-col items-end leading-tight">
      <span className="inline-flex items-baseline gap-1.5">
        {prefix ? <span className="text-[13px] font-normal text-ink-2">{prefix}</span> : null}
        <Money value={views.listed} plain strong />
      </span>
      <span className="text-xs text-ink-2">
        {views.other === null ? (
          vat.vatEnabled ? (
            tr(m.noVat)
          ) : null
        ) : (
          <>
            <span className="num">{amount(views.other)}</span> {tr(views.otherKind === 'excl' ? m.exclVat : m.inclVat)}
          </>
        )}
      </span>
    </span>
  );
}
