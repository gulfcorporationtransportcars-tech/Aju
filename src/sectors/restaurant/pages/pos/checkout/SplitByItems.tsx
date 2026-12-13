/**
 * Split a bill by items: the bill and its new bills side by side. Tapping an item on bill 1 moves one unit to the
 * chosen new bill; tapping it on a new bill puts one back; "all" moves the whole quantity. Each bill shows its own
 * total, worked out the way the store will (a percentage discount carries over).
 */
import type { ReactNode } from 'react';
import { ChevronsLeft, ChevronsRight, MessageSquareText, Plus, X } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useVat } from '@/core/settings';
import { Alert, cn, IconButton, Money } from '@/core/ui';
import { errorMessage, lineAmount, type Order, type OrderLine } from '@/sectors/restaurant/data';
import { modifierSummary } from '../lib';
import { billUnits, checkSplit, keptQty, moveToBill, planLines, planTotals, returnFromBill, type SplitPlan } from './lib';
import { m } from './messages';
import { pctText } from './parts';

/** Most new bills one split makes (a table of eight). */
export const MAX_NEW_BILLS = 7;

export interface SplitByItemsProps {
  order: Order;
  lines: readonly OrderLine[];
  plan: SplitPlan;
  onPlan: (plan: SplitPlan) => void;
  /** The new bill items move to (index into the plan). */
  target: number;
  onTarget: (target: number) => void;
}

export function SplitByItems({ order, lines, plan, onPlan, target, onTarget }: SplitByItemsProps) {
  const { tr, L } = useI18n();
  const vat = useVat();
  const discount = order.discount?.kind === 'percent' ? order.discount : undefined;
  const blocked = order.discount?.kind === 'amount';
  const check = checkSplit(lines, plan);

  const addBill = () => {
    if (plan.length >= MAX_NEW_BILLS) return;
    onPlan([...plan, {}]);
    onTarget(plan.length);
  };

  const removeBill = (index: number) => {
    if (plan.length <= 1) return;
    onPlan(plan.filter((_, at) => at !== index));
    onTarget(Math.max(0, Math.min(target > index ? target - 1 : target, plan.length - 2)));
  };

  const original = planLines(lines, plan, 'original');

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="split-items">
      {blocked ? <Alert tone="bad">{tr(errorMessage('discount_blocks_split'))}</Alert> : null}
      {discount ? <Alert tone="info">{tr(m.percentCarries, { pct: pctText(discount.value) })}</Alert> : null}
      <p className="text-[15px] leading-snug text-ink-2">{tr(m.byItemsHint)}</p>

      <div className="scrollbar-thin -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2" role="group" aria-label={tr(m.splitHow)}>
        {/* Bill 1: what stays on the bill being split. */}
        <BillColumn
          title={tr(m.billN, { n: 1 })}
          subtitle={tr(m.thisBill)}
          total={planTotals(lines, plan, 'original', discount, vat).total}
          testId="split-bill-1"
        >
          {original.length === 0 ? (
            <p className="px-3 py-6 text-center text-[15px] text-warn">{tr(m.allMoved)}</p>
          ) : (
            <ul className="divide-y divide-line">
              {original.map((line) => {
                const source = lines.find((l) => l.id === line.id)!;
                const name = L(line);
                return (
                  <SplitLineRow
                    key={line.id}
                    line={line}
                    disabled={blocked}
                    onTap={() => onPlan(moveToBill(plan, source, target))}
                    tapLabel={tr(m.moveOne, { name, n: target + 2 })}
                    onAll={line.qty > 1 ? () => onPlan(moveToBill(plan, source, target, keptQty(plan, source))) : undefined}
                    allLabel={tr(m.moveAll, { name, n: target + 2 })}
                  />
                );
              })}
            </ul>
          )}
        </BillColumn>

        {plan.map((bill, index) => {
          const items = planLines(lines, plan, index);
          const selected = index === target;
          return (
            <BillColumn
              key={index}
              title={tr(m.billN, { n: index + 2 })}
              subtitle={selected ? tr(m.movingHere) : undefined}
              total={planTotals(lines, plan, index, discount, vat).total}
              selected={selected}
              onSelect={() => onTarget(index)}
              selectLabel={tr(m.chooseAsTarget, { n: index + 2 })}
              onRemove={plan.length > 1 && billUnits(bill) === 0 ? () => removeBill(index) : undefined}
              removeLabel={tr(m.removeBill, { n: index + 2 })}
              testId={`split-bill-${index + 2}`}
            >
              {items.length === 0 ? (
                <p className="px-3 py-6 text-center text-[15px] text-ink-2">{tr(m.emptyNewBill)}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {items.map((line) => {
                    const name = L(line);
                    return (
                      <SplitLineRow
                        key={line.id}
                        line={line}
                        onTap={() => onPlan(returnFromBill(plan, line.id, index))}
                        tapLabel={tr(m.returnOne, { name })}
                        onAll={line.qty > 1 ? () => onPlan(returnFromBill(plan, line.id, index, line.qty)) : undefined}
                        allLabel={tr(m.returnAll, { name })}
                        back
                      />
                    );
                  })}
                </ul>
              )}
            </BillColumn>
          );
        })}

        {plan.length < MAX_NEW_BILLS ? (
          <button
            type="button"
            onClick={addBill}
            disabled={blocked}
            className="flex min-h-40 w-28 shrink-0 snap-start flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong px-2 text-center text-[15px] font-semibold text-ink-2 transition-colors not-disabled:hover:border-accent not-disabled:hover:text-accent-ink disabled:opacity-50"
            data-testid="split-add-bill"
          >
            <Plus className="size-6" aria-hidden="true" />
            {tr(m.addBill)}
          </button>
        ) : null}
      </div>

      {check === 'nothing_left' ? <Alert tone="warn">{tr(m.nothingLeft)}</Alert> : null}
    </div>
  );
}

interface BillColumnProps {
  title: string;
  subtitle?: string;
  total: number;
  selected?: boolean;
  onSelect?: () => void;
  selectLabel?: string;
  onRemove?: () => void;
  removeLabel?: string;
  testId: string;
  children: ReactNode;
}

function BillColumn({ title, subtitle, total, selected = false, onSelect, selectLabel, onRemove, removeLabel, testId, children }: BillColumnProps) {
  const head = (
    <>
      <span className="min-w-0 flex-1 text-start leading-snug">
        <span className="block text-base font-semibold text-ink">{title}</span>
        {subtitle ? <span className={cn('block text-[15px]', selected ? 'font-medium text-accent-ink' : 'text-ink-2')}>{subtitle}</span> : null}
      </span>
      <Money value={total} strong tone="none" className="shrink-0 text-lg text-ink" />
    </>
  );
  return (
    <section
      className={cn('flex min-w-[15rem] flex-1 basis-0 snap-start flex-col overflow-hidden rounded-xl border-2 bg-surface', selected ? 'border-accent' : 'border-line')}
      aria-label={title}
      data-testid={testId}
      data-selected={selected || undefined}
    >
      <div className={cn('flex items-center gap-1 border-b border-line', selected ? 'bg-accent-soft' : 'bg-sunken/60')}>
        {onSelect ? (
          <button type="button" aria-pressed={selected} aria-label={selectLabel} onClick={onSelect} className="flex min-h-14 min-w-0 flex-1 items-center gap-2 px-3 py-2">
            {head}
          </button>
        ) : (
          <div className="flex min-h-14 min-w-0 flex-1 items-center gap-2 px-3 py-2">{head}</div>
        )}
        {onRemove && removeLabel ? <IconButton icon={X} size="lg" label={removeLabel} onClick={onRemove} className="size-12 shrink-0" /> : null}
      </div>
      <div className="min-h-32 flex-1">{children}</div>
    </section>
  );
}

interface SplitLineRowProps {
  line: OrderLine;
  onTap: () => void;
  tapLabel: string;
  onAll?: () => void;
  allLabel: string;
  /** The row sits on a new bill: tapping puts the item back. */
  back?: boolean;
  disabled?: boolean;
}

function SplitLineRow({ line, onTap, tapLabel, onAll, allLabel, back = false, disabled = false }: SplitLineRowProps) {
  const { L, lang, amount } = useI18n();
  const modifiers = modifierSummary(line, lang, amount);
  return (
    <li className="flex items-stretch">
      <button
        type="button"
        onClick={onTap}
        disabled={disabled}
        aria-label={tapLabel}
        className={cn('flex min-h-14 min-w-0 flex-1 items-start gap-2 px-2.5 py-2 text-start transition-colors not-disabled:active:bg-sunken disabled:opacity-60', back ? 'not-disabled:hover:bg-sunken/60' : 'not-disabled:hover:bg-accent-soft/40')}
        data-testid="split-line"
        data-line-id={line.id}
      >
        <span className="num mt-px grid h-7 min-w-9 shrink-0 place-items-center rounded-md border border-line px-1 text-base font-bold text-ink">{line.qty}×</span>
        <span className="min-w-0 flex-1 leading-snug">
          <span className="block text-[15px] font-semibold text-ink">
            {L(line)}
            {line.size ? <span className="font-normal text-ink-2"> ({L(line.size)})</span> : null}
          </span>
          {modifiers ? <span className="block text-[15px] text-ink-2">{modifiers}</span> : null}
          {line.note ? (
            <span className="flex items-start gap-1 text-[15px] text-warn">
              <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{line.note}</span>
            </span>
          ) : null}
        </span>
        <Money value={lineAmount(line)} plain tone="none" className="shrink-0 text-[15px] font-semibold text-ink" />
      </button>
      {onAll ? (
        <IconButton icon={back ? ChevronsLeft : ChevronsRight} flipIcon size="lg" label={allLabel} onClick={onAll} disabled={disabled} className="my-auto me-1 size-12 shrink-0" data-testid="split-line-all" />
      ) : null}
    </li>
  );
}
