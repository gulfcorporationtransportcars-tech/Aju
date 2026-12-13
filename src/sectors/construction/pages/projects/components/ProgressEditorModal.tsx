/**
 * Update the cumulative progress of BOQ items with a slider or a number. Used for one item (from its row) and
 * for the whole bill (the month-end survey before a payment certificate is drafted).
 */
import { Fragment, useId, useMemo, useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { percentOf } from '@/core/money';
import { Alert, Button, Modal, Money, NumberInput, useToast } from '@/core/ui';
import { certifiedIpcs, errorMessage, setBoqProgress, useConstruction, vocab, type BoqItem, type Project } from '@/sectors/construction/data';
import { useCounted } from '../hooks';
import { formatPct, ltr } from '../lib';
import { m } from '../messages';

export interface ProgressEditorModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  /** The items to survey, in bill order. */
  items: readonly BoqItem[];
}

export function ProgressEditorModal({ open, onClose, project, items }: ProgressEditorModalProps) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const counted = useCounted();
  const ipcs = useConstruction((state) => state.ipcs);
  const [draft, setDraft] = useState<Record<string, number | null>>(() => Object.fromEntries(items.map((item) => [item.id, item.progressPct])));
  const [failure, setFailure] = useState<string | null>(null);

  // What the client has already been billed for, item by item: the snapshot of the last certified certificate.
  const certified = useMemo(() => {
    const last = certifiedIpcs({ ipcs }, project.id).at(-1);
    return new Map((last?.items ?? []).map((row) => [row.boqItemId, row.cumulativePct]));
  }, [ipcs, project.id]);

  const valueOf = (item: BoqItem): number | null => (item.id in draft ? draft[item.id]! : item.progressPct);
  const changed = items.filter((item) => {
    const value = valueOf(item);
    return value !== null && value !== item.progressPct;
  });
  const incomplete = items.some((item) => valueOf(item) === null);
  const before = items.reduce((sum, item) => sum + percentOf(item.amount, item.progressPct), 0);
  const after = items.reduce((sum, item) => sum + percentOf(item.amount, valueOf(item) ?? item.progressPct), 0);
  const single = items.length === 1;

  const set = (id: string, value: number | null) => {
    setDraft((current) => ({ ...current, [id]: value }));
    setFailure(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (changed.length === 0 || incomplete) return;
    let saved = 0;
    let last: { code: string; pct: number } | null = null;
    for (const item of changed) {
      const pct = valueOf(item)!;
      const result = setBoqProgress(item.id, pct);
      if (!result.ok) {
        setFailure(result.error);
        if (saved > 0) toast.info(counted(saved, m.progressSavedCountOne, m.progressSaved));
        return;
      }
      saved += 1;
      last = { code: item.code, pct };
    }
    toast.success(saved === 1 && last ? tr(m.progressSavedOne, { code: last.code, pct: formatPct(last.pct) }) : tr(m.progressSaved, { n: saved }));
    onClose();
  };

  let previousSection = '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size={single ? 'lg' : 'xl'}
      title={single ? tr(m.updateProgressOf, { code: items[0]!.code }) : tr(m.updateProgress)}
      description={tr(m.progressIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={changed.length === 0 || incomplete}>
            {tr(m.saveProgress)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {items.map((item) => {
            const value = valueOf(item);
            const certifiedPct = certified.get(item.id);
            const below = value !== null && certifiedPct !== undefined && value < certifiedPct;
            const showSection = !single && item.section_en !== previousSection;
            previousSection = item.section_en;
            return (
              <Fragment key={item.id}>
                {showSection ? <li className="bg-canvas px-3 py-2 text-[13px] font-semibold text-ink-2">{L(item, 'section')}</li> : null}
                <li className="grid gap-x-4 gap-y-2 px-3 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,13rem)_7rem_8.5rem] md:items-center">
                  <div className="min-w-0">
                    <p className="text-sm text-ink">
                      <span className="num font-medium">{item.code}</span>{' '}
                      <span className="ms-1">{L(item, 'description')}</span>
                    </p>
                    <p className="mt-0.5 text-[13px] text-ink-2">
                      {tr(m.currentPct)} <span className="num">{formatPct(item.progressPct)}</span>
                      {certifiedPct !== undefined ? (
                        <>
                          <span className="mx-1.5 text-ink-3" aria-hidden="true">
                            /
                          </span>
                          {tr(m.certifiedPct)} <span className="num">{formatPct(certifiedPct)}</span>
                        </>
                      ) : null}
                    </p>
                    {below ? (
                      <p className="mt-0.5 text-[13px] font-medium text-warn">{tr(m.belowCertified, { pct: formatPct(certifiedPct) })}</p>
                    ) : null}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(value ?? 0)}
                    onChange={(event) => set(item.id, Number(event.target.value))}
                    aria-label={tr(m.sliderFor, { code: item.code })}
                    className="h-6 w-full min-w-0 cursor-pointer accent-accent"
                  />
                  <NumberInput
                    value={value}
                    onChange={(next) => set(item.id, next)}
                    min={0}
                    max={100}
                    decimals={1}
                    suffix="%"
                    invalid={value === null}
                    aria-label={tr(m.newPctFor, { code: item.code })}
                  />
                  <p className="flex items-baseline justify-between gap-2 text-[13px] text-ink-2 md:flex-col md:items-end md:justify-center md:gap-0">
                    <span className="md:hidden">{tr(m.workDoneAfter)}</span>
                    <Money value={percentOf(item.amount, value ?? item.progressPct)} plain className="text-sm text-ink" />
                  </p>
                </li>
              </Fragment>
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-lg border border-line bg-canvas px-4 py-3 text-sm">
          <p className="text-ink-2">
            {tr(vocab.workDone)}
            <span className="mx-2 text-ink">
              <Money value={after} strong />
            </span>
            {after !== before ? <span className="text-[13px]">{tr(m.progressChange, { amount: ltr(`${after > before ? '+' : '−'}${money(Math.abs(after - before))}`) })}</span> : null}
          </p>
          {single ? null : <p className="text-[13px] text-ink-2">{counted(changed.length, m.changedItemsOne, m.changedItems)}</p>}
        </div>
      </form>
    </Modal>
  );
}
