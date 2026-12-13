/** Add or edit a bill of quantities item: section, reference, description, quantity × rate and its cost budget. */
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useI18n, type Msg } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { lineTotal } from '@/core/money';
import type { Baisa } from '@/core/types';
import {
  Alert,
  BilingualInput,
  Button,
  Field,
  Input,
  KeyValue,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  Select,
  useToast,
  type BilingualValue,
} from '@/core/ui';
import {
  BOQ_SECTIONS,
  UNITS,
  addBoqItem,
  budgetTotal,
  errorMessage,
  unitLabels,
  updateBoqItem,
  useConstruction,
  vocab,
  type BoqItem,
  type BoqItemInput,
  type CostBudget,
  type Project,
  type Unit,
} from '@/sectors/construction/data';
import { BUDGET_TYPES } from '../lib';
import { m } from '../messages';

/** Units a bill of quantities is usually measured in come first; the rest follow in catalog order. */
const BOQ_UNITS_FIRST: readonly Unit[] = ['m3', 'm2', 'm', 'nr', 'ls', 'ton', 'kg', 'pcs', 'set', 'day'];
const UNIT_ORDER: readonly Unit[] = [...BOQ_UNITS_FIRST, ...UNITS.filter((unit) => !BOQ_UNITS_FIRST.includes(unit))];

const BUDGET_LABEL: Record<(typeof BUDGET_TYPES)[number], Msg> = {
  material: m.budgetMaterial,
  labor: m.budgetLabor,
  equipment: m.budgetEquipment,
  subcontract: m.budgetSubcontract,
};

interface FormState {
  section: BilingualValue;
  code: string;
  description: BilingualValue;
  unit: Unit;
  quantity: number | null;
  rate: Baisa | null;
  budget: Record<keyof CostBudget, Baisa | null>;
}

type FieldKey = 'section' | 'code' | 'description' | 'quantity' | 'rate';

const both = (value: BilingualValue) => value.ar.trim() !== '' && value.en.trim() !== '';

export interface BoqItemFormModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  /** Edit this item; omit to add a new one. */
  item?: BoqItem;
}

export function BoqItemFormModal({ open, onClose, project, item }: BoqItemFormModalProps) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const boqItems = useConstruction((state) => state.boqItems);
  const siblings = useMemo(() => boqItems.filter((candidate) => candidate.projectId === project.id), [boqItems, project.id]);

  const [form, setForm] = useState<FormState>(() => {
    if (item) {
      return {
        section: { ar: item.section_ar, en: item.section_en },
        code: item.code,
        description: { ar: item.description_ar, en: item.description_en },
        unit: item.unit,
        quantity: item.quantity,
        rate: item.rate,
        budget: { ...item.budget },
      };
    }
    // Items are usually keyed in section by section: start in the section of the last item.
    const last = [...siblings].sort((a, b) => a.sort - b.sort).at(-1);
    return {
      section: last ? { ar: last.section_ar, en: last.section_en } : { ar: '', en: '' },
      code: '',
      description: { ar: '', en: '' },
      unit: 'm3',
      quantity: null,
      rate: null,
      budget: { material: null, labor: null, equipment: null, subcontract: null },
    };
  });
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const patch = (change: Partial<FormState>, key?: FieldKey) => {
    setForm((current) => ({ ...current, ...change }));
    if (key) setTouched((current) => (current[key] ? current : { ...current, [key]: true }));
    setFailure(null);
  };

  // Sections already used by this project first, then the usual presets.
  const sectionOptions = useMemo(() => {
    const seen = new Map<string, { section_en: string; section_ar: string }>();
    for (const sibling of [...siblings].sort((a, b) => a.sort - b.sort)) {
      if (!seen.has(sibling.section_en)) seen.set(sibling.section_en, { section_en: sibling.section_en, section_ar: sibling.section_ar });
    }
    for (const preset of BOQ_SECTIONS) if (!seen.has(preset.section_en)) seen.set(preset.section_en, preset);
    return [...seen.values()];
  }, [siblings]);
  const selectedSection = sectionOptions.find((option) => option.section_en === form.section.en.trim() && option.section_ar === form.section.ar.trim());

  const code = form.code.trim().toUpperCase();
  const duplicate = code !== '' && siblings.some((sibling) => sibling.id !== item?.id && sibling.code.toUpperCase() === code);

  const errors: Partial<Record<FieldKey, string>> = {};
  if (!both(form.section)) errors.section = tr(m.errBothLanguages);
  if (code === '') errors.code = tr(m.errCodeRequired);
  else if (duplicate) errors.code = tr(errorMessage('duplicate_code'));
  if (!both(form.description)) errors.description = tr(m.errBothLanguages);
  if (form.quantity === null || form.quantity <= 0) errors.quantity = tr(m.errQuantity);
  if (form.rate === null) errors.rate = tr(m.errRate);
  const valid = Object.keys(errors).length === 0;
  const errorOf = (key: FieldKey): ReactNode => (item || touched[key] ? errors[key] : undefined);

  const budget: CostBudget = {
    material: form.budget.material ?? 0,
    labor: form.budget.labor ?? 0,
    equipment: form.budget.equipment ?? 0,
    subcontract: form.budget.subcontract ?? 0,
  };
  const amount = form.rate !== null && form.quantity !== null && form.quantity > 0 ? lineTotal(form.rate, form.quantity) : 0;
  const budgetSum = budgetTotal(budget);
  const margin = amount - budgetSum;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || form.quantity === null || form.rate === null) return;
    const input: BoqItemInput = {
      section_ar: form.section.ar,
      section_en: form.section.en,
      code,
      description_ar: form.description.ar,
      description_en: form.description.en,
      unit: form.unit,
      quantity: form.quantity,
      rate: form.rate,
      budget,
    };
    const result = item ? updateBoqItem(item.id, input) : addBoqItem(project.id, input);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(item ? m.boqItemUpdated : m.boqItemAdded, { code: result.value.code }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={item ? tr(m.editBoqItem, { code: item.code }) : tr(m.addBoqItem)}
      description={
        <>
          <span className="num">{project.code}</span> {L(project)}
        </>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid}>
            {item ? tr(common.saveChanges) : tr(m.saveItem)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-5" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
          <Field label={tr(m.itemCode)} error={errorOf('code')} required>
            <Input ltr value={form.code} onChange={(event) => patch({ code: event.target.value }, 'code')} placeholder="A.1" autoComplete="off" maxLength={12} />
          </Field>
          <Field label={tr(m.sectionPreset)}>
            <Select
              value={selectedSection?.section_en ?? ''}
              onChange={(value) => {
                const option = sectionOptions.find((candidate) => candidate.section_en === value);
                if (option) patch({ section: { ar: option.section_ar, en: option.section_en } }, 'section');
              }}
              options={sectionOptions.map((option) => ({ value: option.section_en, label: L(option, 'section') }))}
              placeholder={tr(m.sectionPresetPlaceholder)}
            />
          </Field>
        </div>
        <BilingualInput label={tr(m.sectionName)} value={form.section} onChange={(value) => patch({ section: value }, 'section')} error={errorOf('section')} required />
        <BilingualInput
          label={tr(m.itemDescription)}
          value={form.description}
          onChange={(value) => patch({ description: value }, 'description')}
          error={errorOf('description')}
          required
          multiline
        />

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={tr(common.unit)} required>
            <Select value={form.unit} onChange={(value) => patch({ unit: value as Unit })} options={UNIT_ORDER.map((unit) => ({ value: unit, label: tr(unitLabels[unit]) }))} />
          </Field>
          <Field label={tr(common.quantity)} error={errorOf('quantity')} required>
            <NumberInput value={form.quantity} onChange={(value) => patch({ quantity: value }, 'quantity')} min={0} decimals={3} suffix={tr(unitLabels[form.unit])} />
          </Field>
          <Field label={tr(vocab.rate)} error={errorOf('rate')} required>
            <MoneyInput value={form.rate} onChange={(value) => patch({ rate: value }, 'rate')} />
          </Field>
        </div>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">{tr(m.costBudget)}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {BUDGET_TYPES.map((type) => (
              <Field key={type} label={tr(BUDGET_LABEL[type])}>
                <MoneyInput value={form.budget[type]} onChange={(value) => patch({ budget: { ...form.budget, [type]: value } })} />
              </Field>
            ))}
          </div>
        </section>

        <div className="rounded-lg border border-line bg-canvas p-4">
          <KeyValue
            columns={3}
            dense
            items={[
              { label: tr(m.contractAmount), value: <Money value={amount} strong /> },
              { label: tr(m.costBudget), value: <Money value={budgetSum} /> },
              { label: tr(m.plannedMargin), value: <Money value={margin} /> },
            ]}
          />
        </div>
        {margin < 0 ? <Alert tone="warn">{tr(m.budgetOverAmount, { amount: money(-margin) })}</Alert> : null}
      </form>
    </Modal>
  );
}
