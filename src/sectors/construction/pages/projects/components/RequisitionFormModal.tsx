/**
 * New site material requisition: project (on site only), optional BOQ item, needed-by date and the materials —
 * each with the warehouse stock on hand, a warning when the request exceeds it, the estimated cost at average
 * cost and the remaining material budget of the BOQ item.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { CircleCheck, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { addDays, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  DateInput,
  EmptyState,
  Field,
  IconButton,
  KeyValue,
  Modal,
  Money,
  NumberInput,
  Select,
  Textarea,
  useToast,
} from '@/core/ui';
import {
  createRequisition,
  errorMessage,
  fromBaseQty,
  previewRequisition,
  unitLabels,
  unitsOf,
  useConstruction,
  vocab,
  type Requisition,
  type RequisitionLineInput,
  type Unit,
} from '@/sectors/construction/data';
import { formatQty, ltr } from '../lib';
import { m } from '../messages';

interface LineDraft {
  key: number;
  skuId: string | null;
  unit: Unit | null;
  qty: number | null;
}

export interface RequisitionFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Preselect this project when it is on site. */
  defaultProjectId?: string;
  onCreated?: (requisition: Requisition) => void;
}

export function RequisitionFormModal({ open, onClose, defaultProjectId, onCreated }: RequisitionFormModalProps) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const data = useConstruction();
  const today = todayISO();

  const activeProjects = useMemo(() => data.projects.filter((project) => project.status === 'active'), [data.projects]);
  const [projectId, setProjectId] = useState(() => {
    if (defaultProjectId && activeProjects.some((project) => project.id === defaultProjectId)) return defaultProjectId;
    return activeProjects.length === 1 ? activeProjects[0]!.id : '';
  });
  const [boqItemId, setBoqItemId] = useState<string | null>(null);
  const [neededBy, setNeededBy] = useState<ISODate | ''>(() => addDays(today, 2));
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ key: 1, skuId: null, unit: null, qty: null }]);
  const [nextKey, setNextKey] = useState(2);
  const [failure, setFailure] = useState<string | null>(null);

  const boqItems = useMemo(
    () => data.boqItems.filter((item) => item.projectId === projectId).sort((a, b) => a.sort - b.sort),
    [data.boqItems, projectId],
  );
  const skus = useMemo(() => data.skus.filter((sku) => sku.active).sort((a, b) => a.code.localeCompare(b.code)), [data.skus]);

  const patchLine = (key: number, change: Partial<LineDraft>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
    setFailure(null);
  };
  const addLine = () => {
    setLines((current) => [...current, { key: nextKey, skuId: null, unit: null, qty: null }]);
    setNextKey((key) => key + 1);
  };
  const removeLine = (key: number) => setLines((current) => (current.length > 1 ? current.filter((line) => line.key !== key) : [{ key, skuId: null, unit: null, qty: null }]));

  // A line counts once it names a material and a quantity; a half-filled line blocks the form instead of being dropped silently.
  const isComplete = (line: LineDraft) => line.skuId !== null && line.qty !== null && line.qty > 0;
  const isBlank = (line: LineDraft) => line.skuId === null && line.qty === null;
  const complete = lines.filter(isComplete);
  const inputs: RequisitionLineInput[] = complete.map((line) => ({ skuId: line.skuId!, qty: line.qty!, ...(line.unit ? { unit: line.unit } : {}) }));
  // The data layer's own preview: base quantities, stock cover, cost at average cost and the budget position.
  const preview = previewRequisition(data, { ...(boqItemId ? { boqItemId } : {}), lines: inputs });
  const previewOf = (line: LineDraft) => {
    const index = complete.indexOf(line);
    return index >= 0 ? preview.lines[index] : undefined;
  };

  const dateError = !neededBy || neededBy < today ? tr(m.errNeededBy) : undefined;
  const halfFilled = lines.some((line) => !isComplete(line) && !isBlank(line));
  const valid = projectId !== '' && !dateError && complete.length > 0 && !halfFilled && !preview.lineError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !neededBy) return;
    const result = createRequisition({ projectId, ...(boqItemId ? { boqItemId } : {}), neededBy, lines: inputs, note });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.requisitionCreated, { number: result.value.number }));
    onClose();
    onCreated?.(result.value);
  };

  const footer = (
    <>
      <Button onClick={onClose}>{tr(common.cancel)}</Button>
      <Button type="submit" form={formId} variant="primary" disabled={!valid}>
        {tr(m.submitRequisition)}
      </Button>
    </>
  );

  if (activeProjects.length === 0) {
    return (
      <Modal open={open} onClose={onClose} size="md" title={tr(m.newRequisition)} footer={<Button onClick={onClose}>{tr(common.close)}</Button>}>
        <EmptyState title={tr(m.noActiveProjectsTitle)} description={tr(m.noActiveProjectsBody)} />
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} size="xl" title={tr(m.newRequisition)} description={tr(m.requisitionFormIntro)} footer={footer}>
      <form id={formId} onSubmit={submit} className="flex flex-col gap-5" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr(vocab.project)} required>
            <Select
              value={projectId}
              onChange={(value) => {
                setProjectId(value);
                setBoqItemId(null);
                setFailure(null);
              }}
              placeholder={tr(m.chooseProject)}
              options={activeProjects.map((project) => ({ value: project.id, label: `${project.code} ${L(project)}` }))}
            />
          </Field>
          <Field label={tr(vocab.neededBy)} error={dateError} required>
            <DateInput
              value={neededBy}
              onChange={(value) => {
                setNeededBy(value);
                setFailure(null);
              }}
              min={today}
            />
          </Field>
        </div>
        <Field label={tr(m.boqItemFor)} hint={tr(m.boqItemForHint)}>
          <Combobox
            value={boqItemId}
            onChange={(value) => {
              setBoqItemId(value);
              setFailure(null);
            }}
            clearable
            disabled={projectId === ''}
            placeholder={tr(m.chooseBoqItem)}
            options={boqItems.map((item) => ({ value: item.id, label: L(item, 'description'), hint: item.code }))}
          />
        </Field>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">{tr(m.materials)}</h3>
          <ul className="flex flex-col gap-2">
            {lines.map((line, index) => {
              const sku = line.skuId ? skus.find((candidate) => candidate.id === line.skuId) : undefined;
              const row = previewOf(line);
              const number = index + 1;
              const incomplete = !isComplete(line) && !isBlank(line);
              const unit = line.unit ?? sku?.baseUnit ?? null;
              const taken = new Set(lines.filter((other) => other.key !== line.key && other.skuId).map((other) => other.skuId));
              return (
                <li key={line.key} className="rounded-lg border border-line bg-surface p-3">
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_8rem_auto] sm:items-start">
                    <Combobox
                      aria-label={tr(m.materialN, { n: number })}
                      value={line.skuId}
                      onChange={(value) => {
                        const next = value ? skus.find((candidate) => candidate.id === value) : undefined;
                        patchLine(line.key, { skuId: value, unit: next?.baseUnit ?? null });
                      }}
                      clearable
                      placeholder={tr(m.chooseMaterial)}
                      invalid={incomplete && line.skuId === null}
                      options={skus.map((candidate) => ({
                        value: candidate.id,
                        label: L(candidate),
                        hint: tr(m.skuHint, { code: candidate.code, qty: formatQty(candidate.stockQty), unit: tr(unitLabels[candidate.baseUnit]) }),
                        disabled: taken.has(candidate.id),
                      }))}
                    />
                    <Select
                      aria-label={tr(m.unitOfLine, { n: number })}
                      value={unit ?? ''}
                      onChange={(value) => patchLine(line.key, { unit: value as Unit })}
                      disabled={!sku}
                      placeholder={tr(common.unit)}
                      options={sku ? unitsOf(sku).map((option) => ({ value: option.unit, label: tr(unitLabels[option.unit]) })) : []}
                    />
                    <NumberInput
                      aria-label={tr(m.qtyOfLine, { n: number })}
                      value={line.qty}
                      onChange={(value) => patchLine(line.key, { qty: value })}
                      min={0}
                      decimals={3}
                      placeholder={tr(common.quantity)}
                      invalid={incomplete && (line.qty === null || line.qty <= 0)}
                    />
                    <IconButton icon={Trash2} label={tr(m.removeLine, { n: number })} onClick={() => removeLine(line.key)} className="justify-self-end" />
                  </div>
                  {sku ? (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
                      <span className="num">{sku.code}</span>
                      <span>{tr(m.onHandHint, { qty: ltr(formatQty(sku.stockQty)), unit: tr(unitLabels[sku.baseUnit]) })}</span>
                      {unit && unit !== sku.baseUnit ? (
                        <span>
                          {tr(m.onHandHint, { qty: ltr(formatQty(fromBaseQty(sku, sku.stockQty, unit))), unit: tr(unitLabels[unit]) })}
                        </span>
                      ) : null}
                      {row && unit && unit !== sku.baseUnit ? (
                        <span>{tr(m.inBaseUnit, { qty: ltr(formatQty(row.qty)), unit: tr(unitLabels[sku.baseUnit]) })}</span>
                      ) : null}
                      {row ? (
                        <span className="ms-auto">
                          {tr(m.estimatedCost)} <Money value={row.estimatedCost} className="font-medium text-ink" />
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {incomplete ? <p className="mt-2 text-[13px] font-medium text-bad">{tr(m.lineIncomplete)}</p> : null}
                  {row?.error ? <p className="mt-2 text-[13px] font-medium text-bad">{tr(errorMessage(row.error))}</p> : null}
                  {row && sku && row.shortBy > 0 ? (
                    <p className="mt-2 flex items-start gap-1.5 text-[13px] font-medium text-warn">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr(m.exceedsStock, { qty: ltr(formatQty(row.shortBy)), unit: tr(unitLabels[sku.baseUnit]) })}</span>
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div>
            <Button size="sm" icon={Plus} onClick={addLine}>
              {tr(m.addLine)}
            </Button>
          </div>
        </section>

        <Field label={tr(m.noteToStore)}>
          <Textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} dir="auto" />
        </Field>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-canvas p-4">
            <p className="text-[13px] text-ink-2">{tr(m.estimatedCost)}</p>
            <p className="mt-0.5 text-xl font-semibold text-ink">
              <Money value={preview.estimatedCost} />
            </p>
            <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.estimatedCostHint)}</p>
            {complete.length > 0 ? (
              <div className="mt-3">
                {preview.inStock ? (
                  <Badge tone="good" icon={CircleCheck}>
                    {tr(m.stockCovers)}
                  </Badge>
                ) : (
                  <Badge tone="warn">{tr(m.stockShort)}</Badge>
                )}
              </div>
            ) : null}
          </div>
          {preview.budget ? (
            <div className="rounded-lg border border-line bg-canvas px-4 py-3">
              <p className="text-sm font-semibold text-ink">{tr(m.materialBudget, { code: preview.budget.item.code })}</p>
              <KeyValue
                className="mt-1"
                columns={1}
                dense
                items={[
                  { label: tr(m.budgetMaterialLabel), value: <Money value={preview.budget.materialBudget} /> },
                  { label: tr(m.materialSpent), value: <Money value={preview.budget.materialActual} /> },
                  { label: tr(m.budgetRemaining), value: <Money value={preview.budget.remaining} /> },
                  { label: tr(m.budgetAfter), value: <Money value={preview.budget.remainingAfter} strong /> },
                ]}
              />
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-line px-4 py-3 text-[13px] text-ink-2">{tr(m.noBoqLinked)}</div>
          )}
        </div>
        {preview.budget && preview.budget.remainingAfter < 0 ? (
          <Alert tone="warn">{tr(m.budgetOverrun, { code: preview.budget.item.code, amount: money(-preview.budget.remainingAfter) })}</Alert>
        ) : null}
      </form>
    </Modal>
  );
}
