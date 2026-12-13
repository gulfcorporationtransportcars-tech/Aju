/**
 * Whether the menu prices include VAT, with what each choice does to a bill and a receipt. The VAT rate and the
 * VAT switch itself belong to the group owner (group portal); this screen only decides how menu prices are read.
 * A change is confirmed, takes effect on every till of the device at once (open bills are recalculated; issued
 * receipts keep their frozen totals) and is written to the audit trail like the group's tax settings.
 */
import { useState } from 'react';
import { CircleCheck, Info } from 'lucide-react';
import { audit } from '@/core/audit';
import { ltr, useI18n } from '@/core/i18n';
import { computeTotals, omr } from '@/core/money';
import { useSettings, useVat } from '@/core/settings';
import { Badge, ConfirmDialog, Money, Panel, Switch, cn, useToast } from '@/core/ui';
import { COUNTS, br } from '../messages';
import { countText } from './shared';

/** Entity of tax-settings entries in the audit trail (the group portal reads the same entries). */
const VAT_SETTINGS_ENTITY = 'vat_settings';
/** The worked example: an item listed at this price. */
const EXAMPLE_PRICE = omr(1.8);

export interface TaxDisplayPanelProps {
  /** Open bills of the device's branch, recalculated by a change. */
  openBills: number;
  className?: string;
}

export function TaxDisplayPanel({ openBills, className }: TaxDisplayPanelProps) {
  const { tr, lang, pct, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const vatEnabled = useSettings((state) => state.vatEnabled);
  const vatRatePct = useSettings((state) => state.vatRatePct);
  const inclusive = useSettings((state) => state.menuPricesIncludeVat);
  const [proposed, setProposed] = useState<boolean | null>(null);

  const rateText = ltr(pct(vatRatePct, Number.isInteger(vatRatePct) ? 0 : 1));
  const example = (pricesIncludeVat: boolean) => computeTotals([{ amount: EXAMPLE_PRICE }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, pricesIncludeVat });
  const columns = [
    { key: 'on', include: true, label: tr(br.whenOn), totals: example(true) },
    { key: 'off', include: false, label: tr(br.whenOff), totals: example(false) },
  ];

  const apply = () => {
    if (proposed === null || proposed === inclusive) return setProposed(null);
    const previous = { vatEnabled, vatRatePct, menuPricesIncludeVat: inclusive };
    useSettings.getState().setVat({ menuPricesIncludeVat: proposed });
    audit({
      action: 'settings',
      entity: VAT_SETTINGS_ENTITY,
      entityId: 'VAT',
      summary: proposed
        ? { en: 'Tax settings changed: restaurant menu prices now include VAT', ar: 'تغيير إعدادات الضريبة: أسعار قائمة المطعم أصبحت شاملة للضريبة' }
        : { en: 'Tax settings changed: restaurant menu prices now exclude VAT', ar: 'تغيير إعدادات الضريبة: أسعار قائمة المطعم أصبحت غير شاملة للضريبة' },
      meta: {
        vatEnabled,
        vatRatePct,
        menuPricesIncludeVat: proposed,
        previousVatEnabled: previous.vatEnabled,
        previousVatRatePct: previous.vatRatePct,
        previousMenuPricesIncludeVat: previous.menuPricesIncludeVat,
      },
    });
    toast.success(tr(proposed ? br.taxNowOn : br.taxNowOff));
    setProposed(null);
  };

  return (
    <Panel id="tax" title={tr(br.taxTitle)} subtitle={tr(br.taxSubtitle)} className={className}>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          <div>
            <Switch checked={inclusive} onChange={(next) => setProposed(next)} label={<span className="font-medium">{tr(br.taxSwitch)}</span>} />
          </div>
          <p className="text-sm text-ink" data-testid="tax-explain">
            {inclusive ? tr(br.taxOnExplain) : tr(br.taxOffExplain, { rate: rateText })}
          </p>
          <p className="flex items-start gap-2 text-[13px] text-ink-2">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{vatEnabled ? tr(br.rateNote, { rate: rateText }) : tr(br.vatOffNote)}</span>
          </p>
          <p className="text-[13px] text-ink-2">{tr(br.issuedKeep)}</p>
        </div>

        <div className="@container min-w-0">
          <p className="mb-2 text-[13px] font-medium text-ink-2">{tr(br.example, { price: money(EXAMPLE_PRICE) })}</p>
          <div className="grid gap-3 @md:grid-cols-2" data-testid="tax-example">
            {columns.map((column) => {
              const current = column.include === inclusive;
              return (
                <div key={column.key} className={cn('rounded-lg border p-3', current ? 'border-accent bg-accent-soft/40' : 'border-line')}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{column.label}</span>
                    {current ? (
                      <Badge size="sm" tone="accent" icon={CircleCheck}>
                        {tr(br.current)}
                      </Badge>
                    ) : null}
                  </div>
                  <dl className="flex flex-col gap-1 text-[13px]">
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-ink-2">{tr(br.exampleNet)}</dt>
                      <dd>
                        <Money value={column.totals.taxable + column.totals.exempt} />
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-ink-2">{tr(br.exampleVat, { rate: ltr(pct(column.totals.ratePct, Number.isInteger(column.totals.ratePct) ? 0 : 1)) })}</dt>
                      <dd>
                        <Money value={column.totals.vat} />
                      </dd>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-line pt-1.5">
                      <dt className="font-medium text-ink">{tr(br.exampleTotal)}</dt>
                      <dd>
                        <Money value={column.totals.total} strong />
                      </dd>
                    </div>
                  </dl>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={proposed !== null}
        title={tr(proposed ? br.taxConfirmTitleOn : br.taxConfirmTitleOff)}
        message={
          <>
            <span className="block">{tr(proposed ? br.taxConfirmOn : br.taxConfirmOff)}</span>
            {openBills > 0 ? <span className="mt-2 block">{tr(br.openBillsNote, { orders: countText(openBills, COUNTS.orders, lang) })}</span> : null}
          </>
        }
        confirmLabel={tr(br.taxConfirm)}
        onCancel={() => setProposed(null)}
        onConfirm={apply}
      />
    </Panel>
  );
}
