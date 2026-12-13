/**
 * "New restock invoice": supplier, the supplier's invoice number, the delivery date and the items received.
 * Each line has a pack helper — packs × pack size at a cost per pack — an expiry date for perishables, and
 * shows what the delivery does to the ingredient's stock and moving-average cost. After `receiveRestock`
 * the dialog confirms the old and new average cost of every ingredient.
 */
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, CircleCheck, PackagePlus, Plus, Trash2 } from 'lucide-react';
import { addDays, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { percentOf } from '@/core/money';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import {
  Alert,
  BilingualInput,
  Button,
  Checkbox,
  Combobox,
  DateInput,
  Field,
  IconButton,
  Input,
  KeyValue,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  Select,
  useToast,
} from '@/core/ui';
import {
  RESTOCK_PAYMENT_METHODS,
  RESTOCK_PAYMENT_METHOD_LABELS,
  errorMessage,
  inventoryRows,
  receiveRestock,
  useRestaurant,
  type InventoryRow,
  type RestockError,
  type RestockInvoice,
  type RestockPaymentMethod,
} from '@/sectors/restaurant/data';
import {
  costChanges,
  displayUnitFor,
  draftKey,
  knownSuppliers,
  lastPurchase,
  packCostAt,
  rateText,
  restockLineCost,
  restockLineProblems,
  restockLineQty,
  unitRate,
  type CostChange,
  type DisplayUnit,
  type RestockDraftLine,
  type RestockLineProblem,
} from '../lib';
import { m, UNIT_LABELS } from '../messages';
import { Qty, QtyInput, qtyString } from './common';

const NEW_SUPPLIER = '__new__';

interface FormLine extends RestockDraftLine {
  /** Unit the pack size is typed in. */
  packDisplay: DisplayUnit;
}

export interface RestockFormModalProps {
  /** Lines to start with (from the reorder list): ingredient and number of packs. */
  initialLines?: readonly { ingredientId: string; packs: number }[];
  /** The user may also pay the supplier on receipt (`RESTAURANT_ROLES.inventory`); the chef only records the goods. */
  canPay?: boolean;
  onClose: () => void;
  /** Open the invoice that was just recorded. */
  onView: (invoice: RestockInvoice) => void;
}

export function RestockFormModal({ initialLines, canPay = true, onClose, onView }: RestockFormModalProps) {
  const { tr, L, lang, date: formatDay } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useRestaurant();
  const today = todayISO();
  const rows = useMemo(() => inventoryRows(data), [data]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const suppliers = useMemo(() => knownSuppliers(data.restocks, data.activeBranchId), [data.restocks, data.activeBranchId]);

  /** A line for an ingredient, prefilled with its purchase pack and the price it was last bought at. */
  const lineFor = (row: InventoryRow | undefined, packs: number | null): FormLine => {
    if (!row) return { key: draftKey(), ingredientId: null, packs, packSize: null, packCost: null, expiryDate: '', packDisplay: 'kg' };
    const last = lastPurchase(data.restocks, row.id, data.activeBranchId);
    const rate = last?.costMilli ?? row.costMilli;
    return {
      key: draftKey(),
      ingredientId: row.id,
      packs,
      packSize: row.packQty,
      packCost: packCostAt(row.packQty, rate),
      expiryDate: '',
      packDisplay: displayUnitFor(row.packQty, row.unit),
    };
  };

  const [supplierKey, setSupplierKey] = useState('');
  const [newSupplier, setNewSupplier] = useState({ ar: '', en: '' });
  const [invoiceNo, setInvoiceNo] = useState('');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [vatable, setVatable] = useState(true);
  const [paid, setPaid] = useState<RestockPaymentMethod | ''>('');
  const [lines, setLines] = useState<FormLine[]>(() =>
    initialLines && initialLines.length > 0 ? initialLines.map((line) => lineFor(byId.get(line.ingredientId), line.packs)) : [lineFor(undefined, 1)],
  );
  const [showProblems, setShowProblems] = useState(false);
  const [error, setError] = useState<RestockError | null>(null);
  const [received, setReceived] = useState<{ invoice: RestockInvoice; changes: CostChange[] } | null>(null);

  const supplier = supplierKey === NEW_SUPPLIER ? newSupplier : suppliers.find((s) => s.key === supplierKey);
  const supplierName = supplier ? ('name_en' in supplier ? { ar: supplier.name_ar, en: supplier.name_en } : supplier) : null;
  const supplierMissing = !supplierName || (supplierName.ar.trim() === '' && supplierName.en.trim() === '');
  const invoiceNoMissing = invoiceNo.trim() === '';
  const dateMissing = date === '' || date > today;
  const problems = restockLineProblems(lines, date || today);

  const complete = lines
    .filter((line) => !problems.has(line.key))
    .map((line) => ({ key: line.key, ingredientId: line.ingredientId!, qty: restockLineQty(line)!, cost: restockLineCost(line)!, expiryDate: line.expiryDate }));
  const net = complete.reduce((sum, line) => sum + line.cost, 0);
  const inputVat = vatable && vat.vatEnabled ? percentOf(net, vat.ratePct) : 0;
  const changes = costChanges(data, byId, complete);
  const changeOf = new Map(changes.map((change) => [change.ingredient.id, change]));
  const invalid = supplierMissing || invoiceNoMissing || dateMissing || lines.length === 0 || problems.size > 0;

  const patch = (key: string, change: Partial<FormLine>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
    setError(null);
  };
  const chooseIngredient = (key: string, id: string | null) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...lineFor(id ? byId.get(id) : undefined, line.packs ?? 1), key } : line)));
    setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setShowProblems(true);
    if (invalid || !supplierName || date === '') return;
    const result = receiveRestock({
      supplier: supplierName,
      supplierInvoiceNo: invoiceNo,
      date,
      lines: complete.map((line) => ({ ingredientId: line.ingredientId, qty: line.qty, packCost: line.cost, ...(line.expiryDate ? { expiryDate: line.expiryDate } : {}) })),
      vatable,
      ...(paid && canPay ? { paid } : {}),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setReceived({ invoice: result.value, changes });
    toast.success(tr(m.receivedToast, { number: result.value.number }));
  };

  const problemText = (problem: RestockLineProblem | undefined): string | undefined =>
    !showProblems || !problem
      ? undefined
      : problem === 'ingredient'
        ? tr(m.lineProblemIngredient)
        : problem === 'qty'
          ? tr(m.lineProblemQty)
          : problem === 'cost'
            ? tr(m.lineProblemCost)
            : tr(m.lineProblemExpiry);

  if (received) {
    return (
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={tr(m.receivedTitle)}
        footer={
          <>
            <Button onClick={() => onView(received.invoice)} data-testid="restock-view">
              {tr(m.viewInvoice)}
            </Button>
            <Button variant="primary" onClick={onClose} data-testid="restock-done">
              {tr(common.done)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4" data-testid="restock-received">
          <Alert tone="good" icon={CircleCheck}>
            {tr(m.receivedBody, { number: received.invoice.number })}
          </Alert>
          <div className="scrollbar-thin overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[30rem] border-separate border-spacing-0 text-sm">
              <caption className="sr-only">{tr(m.changeCaption)}</caption>
              <thead>
                <tr className="text-xs font-semibold text-ink-2 [&>th]:border-b [&>th]:border-line [&>th]:bg-canvas [&>th]:px-3 [&>th]:py-2">
                  <th scope="col" className="text-start">
                    {tr(m.colIngredient)}
                  </th>
                  <th scope="col" className="ltr:text-end rtl:text-start">
                    {tr(m.colAdded)}
                  </th>
                  <th scope="col" className="text-start">
                    {tr(m.colStockChange)}
                  </th>
                  <th scope="col" className="text-start">
                    {tr(m.colCostChange)}
                  </th>
                </tr>
              </thead>
              <tbody className="[&>tr:last-child>td]:border-b-0 [&>tr>td]:border-b [&>tr>td]:border-line [&>tr>td]:px-3 [&>tr>td]:py-2">
                {received.changes.map((change) => (
                  <tr key={change.ingredient.id}>
                    <td className="font-medium">{L(change.ingredient)}</td>
                    <td className="tabular ltr:text-end rtl:text-start">
                      <Qty value={change.qty} unit={change.ingredient.unit} signed />
                    </td>
                    <td>
                      <FromTo from={<Qty value={change.stockBefore} unit={change.ingredient.unit} />} to={<Qty value={change.stockAfter} unit={change.ingredient.unit} strong />} />
                    </td>
                    <td>
                      <FromTo
                        from={<span className="num">{unitRate(change.costBefore, change.ingredient.unit).text}</span>}
                        to={
                          <span className="font-semibold">
                            <span className="num">{unitRate(change.costAfter, change.ingredient.unit).text}</span>
                            <span className="font-normal text-ink-2">{` / ${tr(UNIT_LABELS[unitRate(change.costAfter, change.ingredient.unit).per])}`}</span>
                          </span>
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <KeyValue
            columns={1}
            dense
            className="rounded-lg border border-line bg-canvas px-4 py-1"
            items={[
              { label: tr(m.formNet), value: <Money value={received.invoice.net} /> },
              { label: tr(m.formInputVat, { rate: rateText(vat.ratePct) }), value: <Money value={received.invoice.vat} /> },
              { label: tr(m.formTotal), value: <Money value={received.invoice.total} strong /> },
            ]}
          />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={tr(m.formTitle)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button variant="primary" icon={PackagePlus} type="submit" form={formId} disabled={showProblems && invalid} data-testid="restock-submit">
            {tr(m.formSubmit)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-5" noValidate>
        {error && !['supplier_required', 'invoice_no_required', 'duplicate_invoice', 'invalid_date'].includes(error) ? <Alert tone="bad">{tr(errorMessage(error))}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field
            label={tr(m.formSupplier)}
            required
            error={error === 'supplier_required' ? tr(errorMessage(error)) : showProblems && supplierMissing && supplierKey !== NEW_SUPPLIER ? tr(m.formSupplierRequired) : undefined}
          >
            <Select
              value={supplierKey}
              onChange={(value) => {
                setSupplierKey(value);
                setError(null);
              }}
              placeholder={tr(m.formSupplierPick)}
              options={[
                ...suppliers.map((s) => ({ value: s.key, label: lang === 'ar' ? s.name_ar : s.name_en })),
                { value: NEW_SUPPLIER, label: tr(m.formNewSupplier) },
              ]}
              name="restock-supplier"
            />
          </Field>
          <Field
            label={tr(m.formInvoiceNo)}
            required
            error={
              error === 'invoice_no_required' || error === 'duplicate_invoice' ? tr(errorMessage(error)) : showProblems && invoiceNoMissing ? tr(m.formInvoiceNoRequired) : undefined
            }
          >
            <Input
              ltr
              value={invoiceNo}
              onChange={(event) => {
                setInvoiceNo(event.target.value);
                setError(null);
              }}
              maxLength={40}
              name="restock-invoice-no"
            />
          </Field>
          <Field label={tr(m.formDate)} required error={error === 'invalid_date' ? tr(errorMessage(error)) : showProblems && dateMissing ? tr(m.formDateRequired) : undefined}>
            <DateInput
              value={date}
              onChange={(value) => {
                setDate(value);
                setError(null);
              }}
              max={today}
              name="restock-date"
            />
          </Field>
        </div>
        {supplierKey === NEW_SUPPLIER ? (
          <BilingualInput
            label={tr(m.formSupplierName)}
            value={newSupplier}
            onChange={setNewSupplier}
            required
            error={showProblems && supplierMissing ? tr(m.formSupplierRequired) : undefined}
          />
        ) : null}

        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold text-ink">{tr(m.formLines)}</legend>
          <div className="flex flex-col gap-3">
            {lines.map((line, index) => {
              const row = line.ingredientId ? byId.get(line.ingredientId) : undefined;
              const n = index + 1;
              const qty = restockLineQty(line);
              const cost = restockLineCost(line);
              const change = row ? changeOf.get(row.id) : undefined;
              const problem = problems.get(line.key);
              const defaultExpiry = row?.perishable && row.shelfLifeDays && date ? addDays(date, row.shelfLifeDays) : null;
              return (
                <div key={line.key} className="rounded-lg border border-line p-3" data-testid={`restock-line-${n}`}>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <Field label={tr(m.formLineN, { n })} error={problem === 'ingredient' ? problemText(problem) : undefined}>
                      <Combobox
                        options={rows
                          .filter((r) => r.active || r.id === line.ingredientId)
                          .map((r) => ({ value: r.id, label: L(r), hint: `${L(r, 'pack')}${r.status !== 'ok' ? `, ${qtyString(r.stockQty, r.unit, lang)}` : ''}` }))}
                        value={line.ingredientId}
                        onChange={(value) => chooseIngredient(line.key, value)}
                        placeholder={tr(m.chooseIngredient)}
                      />
                    </Field>
                    <IconButton
                      icon={Trash2}
                      label={tr(m.formRemoveLine, { n })}
                      disabled={lines.length === 1}
                      onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}
                      // Level with the control, under the label row.
                      className="mt-[26px]"
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-[6.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
                    <Field label={tr(m.formPacks)}>
                      <NumberInput value={line.packs} onChange={(value) => patch(line.key, { packs: value })} min={0} decimals={2} invalid={showProblems && problem === 'qty'} />
                    </Field>
                    <Field label={tr(m.formPackSize)}>
                      <QtyInput
                        value={line.packSize}
                        onChange={(value) => patch(line.key, { packSize: value })}
                        unit={row?.unit ?? 'g'}
                        display={line.packDisplay}
                        onDisplayChange={(display) => patch(line.key, { packDisplay: display })}
                        invalid={showProblems && problem === 'qty'}
                        disabled={!row}
                      />
                    </Field>
                    <Field label={tr(m.formPackCost)}>
                      <MoneyInput value={line.packCost} onChange={(value) => patch(line.key, { packCost: value })} invalid={showProblems && problem === 'cost'} disabled={!row} />
                    </Field>
                    <Field label={tr(m.formExpiry)} error={problem === 'expiry' ? tr(m.lineProblemExpiry) : undefined}>
                      <DateInput value={line.expiryDate} onChange={(value) => patch(line.key, { expiryDate: value })} min={date || undefined} disabled={!row} />
                    </Field>
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px] text-ink-2">
                    <span className="min-w-0">
                      {problem && problem !== 'ingredient' && problem !== 'expiry' && showProblems ? (
                        <span className="font-medium text-bad">{problemText(problem)}</span>
                      ) : row && qty !== null ? (
                        <>
                          {tr(m.formReceives, { qty: qtyString(qty, row.unit, lang) })}
                          {'. '}
                          {change
                            ? change.costBefore === change.costAfter
                              ? tr(m.formAvgCostSame, { cost: unitRate(change.costAfter, row.unit).text, unit: tr(UNIT_LABELS[unitRate(change.costAfter, row.unit).per]) })
                              : tr(m.formAvgCost, {
                                  before: unitRate(change.costBefore, row.unit).text,
                                  after: unitRate(change.costAfter, row.unit).text,
                                  unit: tr(UNIT_LABELS[unitRate(change.costAfter, row.unit).per]),
                                })
                            : ''}
                          {row.perishable ? ` ${line.expiryDate ? '' : defaultExpiry ? tr(m.formDefaultExpiry, { date: formatDay(defaultExpiry, 'short') }) : ''}` : ''}
                        </>
                      ) : null}
                    </span>
                    <span className="whitespace-nowrap">
                      {tr(m.formLineTotal)} {cost !== null ? <Money value={cost} strong /> : <span className="text-ink-3">—</span>}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <Button icon={Plus} className="mt-3" onClick={() => setLines((current) => [...current, lineFor(undefined, 1)])} data-testid="restock-add-line">
            {tr(m.formAddLine)}
          </Button>
        </fieldset>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-4">
            {vat.vatEnabled ? <Checkbox checked={vatable} onChange={setVatable} label={tr(m.formVatable, { rate: rateText(vat.ratePct) })} /> : null}
            {canPay ? (
              <Field label={tr(m.formPayment)}>
                <Select
                  value={paid}
                  onChange={(value) => setPaid(value as RestockPaymentMethod | '')}
                  options={[
                    { value: '', label: tr(m.formPayLater) },
                    ...RESTOCK_PAYMENT_METHODS.map((method) => ({ value: method, label: tr(m.formPaidBy, { method: tr(RESTOCK_PAYMENT_METHOD_LABELS[method]) }) })),
                  ]}
                  name="restock-paid"
                />
              </Field>
            ) : (
              <p className="text-sm text-ink-2" data-testid="restock-pay-later">
                {tr(m.formPayByManager)}
              </p>
            )}
          </div>
          <KeyValue
            columns={1}
            dense
            className="self-start rounded-lg border border-line bg-canvas px-4 py-1"
            items={[
              { label: tr(m.formNet), value: <Money value={net} /> },
              ...(vat.vatEnabled ? [{ label: tr(m.formInputVat, { rate: rateText(vat.ratePct) }), value: <Money value={inputVat} /> }] : []),
              { label: tr(m.formTotal), value: <Money value={net + inputVat} strong /> },
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}

/** "before → after" with an arrow that mirrors in Arabic. */
function FromTo({ from, to }: { from: ReactNode; to: ReactNode }) {
  const { tr } = useI18n();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 whitespace-nowrap">
      <span className="text-ink-2">{from}</span>
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="sr-only">{tr(m.arrowTo)}</span>
      {to}
    </span>
  );
}
