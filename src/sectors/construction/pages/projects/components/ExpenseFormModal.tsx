/**
 * Book a direct project expense — something bought straight to site without passing through the warehouse
 * (ready-mix concrete, tiles, permits, testing). Posts to the job cost and the group ledger.
 */
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { vatOnNet } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import {
  Alert,
  BilingualInput,
  Button,
  Checkbox,
  Combobox,
  DateInput,
  Field,
  Input,
  KeyValue,
  Modal,
  Money,
  MoneyInput,
  Select,
  useToast,
  type BilingualValue,
} from '@/core/ui';
import {
  costTypeLabels,
  errorMessage,
  recordProjectExpense,
  useConstruction,
  type CostType,
  type Project,
} from '@/sectors/construction/data';
import { COST_TYPES, formatPct } from '../lib';
import { m } from '../messages';

type FieldKey = 'date' | 'description' | 'reference' | 'amount';

export function ExpenseFormModal({ open, onClose, project }: { open: boolean; onClose: () => void; project: Project }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const formId = useId();
  const boqItems = useConstruction((state) => state.boqItems);
  const items = useMemo(() => boqItems.filter((item) => item.projectId === project.id).sort((a, b) => a.sort - b.sort), [boqItems, project.id]);

  const today = todayISO();
  const [date, setDate] = useState<ISODate | ''>(today);
  const [type, setType] = useState<CostType>('material');
  const [boqItemId, setBoqItemId] = useState<string | null>(null);
  const [description, setDescription] = useState<BilingualValue>({ ar: '', en: '' });
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState<Baisa | null>(null);
  const [withVat, setWithVat] = useState(vat.vatEnabled);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const touch = (key: FieldKey) => {
    setTouched((current) => (current[key] ? current : { ...current, [key]: true }));
    setFailure(null);
  };

  const errors: Partial<Record<FieldKey, string>> = {};
  if (!date || date < project.startDate || date > today) errors.date = tr(m.errExpenseDate);
  if (description.ar.trim() === '' || description.en.trim() === '') errors.description = tr(m.errBothLanguages);
  if (reference.trim() === '') errors.reference = tr(m.errReference);
  if (amount === null || amount <= 0) errors.amount = tr(m.errAmount);
  const valid = Object.keys(errors).length === 0;
  const errorOf = (key: FieldKey): ReactNode => (touched[key] ? errors[key] : undefined);

  const inputVat = withVat && vat.vatEnabled && amount !== null ? vatOnNet(amount, vat.ratePct) : 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || amount === null || !date) return;
    const result = recordProjectExpense(project.id, {
      boqItemId: boqItemId ?? undefined,
      type,
      amount,
      vat: inputVat,
      reference,
      description_ar: description.ar,
      description_en: description.en,
      date,
    });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.expenseRecorded, { ref: result.value.ref, code: project.code }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.recordExpense)}
      description={tr(m.expenseIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid}>
            {tr(m.postExpense)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr(m.expenseDate)} error={errorOf('date')} required>
            <DateInput
              value={date}
              onChange={(value) => {
                setDate(value);
                touch('date');
              }}
              min={project.startDate}
              max={today}
            />
          </Field>
          <Field label={tr(m.costType)} required>
            <Select value={type} onChange={(value) => setType(value as CostType)} options={COST_TYPES.map((value) => ({ value, label: tr(costTypeLabels[value]) }))} />
          </Field>
        </div>
        <Field label={tr(m.boqItemOptional)}>
          <Combobox
            value={boqItemId}
            onChange={setBoqItemId}
            clearable
            placeholder={tr(m.chooseBoqItem)}
            options={items.map((item) => ({ value: item.id, label: L(item, 'description'), hint: item.code }))}
          />
        </Field>
        <BilingualInput
          label={tr(m.expenseDescription)}
          value={description}
          onChange={(value) => {
            setDescription(value);
            touch('description');
          }}
          error={errorOf('description')}
          required
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr(m.supplierRef)} error={errorOf('reference')} required>
            <Input
              ltr
              value={reference}
              onChange={(event) => {
                setReference(event.target.value);
                touch('reference');
              }}
              autoComplete="off"
            />
          </Field>
          <Field label={tr(m.amountNet)} error={errorOf('amount')} required>
            <MoneyInput
              value={amount}
              onChange={(value) => {
                setAmount(value);
                touch('amount');
              }}
            />
          </Field>
        </div>
        {vat.vatEnabled ? <Checkbox checked={withVat} onChange={setWithVat} label={tr(m.vatCharged, { rate: formatPct(vat.ratePct) })} /> : null}
        <div className="rounded-lg border border-line bg-canvas px-4 py-1">
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(m.amountNet), value: <Money value={amount ?? 0} /> },
              { label: tr(m.inputVat), value: <Money value={inputVat} /> },
              { label: tr(m.totalPaid), value: <Money value={(amount ?? 0) + inputVat} strong /> },
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}
