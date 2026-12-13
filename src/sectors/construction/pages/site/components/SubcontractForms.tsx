/**
 * The two forms of the subcontract screen: `SubcontractorFormModal` (the directory entry of a subcontractor)
 * and `SubcontractFormModal` (a new work order — subcontractor, project, bilingual scope, BOQ item, value and
 * retention %; a subcontractor who is not in the directory yet can be added without leaving the form).
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import {
  Alert,
  BilingualInput,
  type BilingualValue,
  Button,
  Combobox,
  DateInput,
  Field,
  Input,
  KeyValue,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  Select,
  Switch,
  useToast,
} from '@/core/ui';
import {
  addSubcontractor,
  createSubcontractOrder,
  errorMessage,
  updateSubcontractor,
  useConstruction,
  vocab,
  type SubcontractOrder,
  type Subcontractor,
} from '@/sectors/construction/data';
import { freeTextInput, freeTextValue } from '@/sectors/construction/shared/bilingual';
import { formatPct, sortProjects } from '../lib';
import { m } from '../messages';

/* ------------------------------ subcontractor ----------------------------- */

export interface SubcontractorFormModalProps {
  onClose: () => void;
  /** Edit this subcontractor; omitted = a new one. */
  subcontractorId?: string;
  onSaved?: (subcontractor: Subcontractor) => void;
}

export function SubcontractorFormModal({ onClose, subcontractorId, onSaved }: SubcontractorFormModalProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const directory = useConstruction((state) => state.subcontractors);
  const editing = subcontractorId ? directory.find((candidate) => candidate.id === subcontractorId) : undefined;

  const [name, setName] = useState({ ar: editing?.name_ar ?? '', en: editing?.name_en ?? '' });
  const [trade, setTrade] = useState({ ar: editing?.trade_ar ?? '', en: editing?.trade_en ?? '' });
  const [contactName, setContactName] = useState<BilingualValue>(() => freeTextValue(editing, 'contactName'));
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [cr, setCr] = useState(editing?.cr ?? '');
  const [vatRegistered, setVatRegistered] = useState(editing?.vatRegistered ?? false);
  const [active, setActive] = useState(editing?.active ?? true);
  const [failure, setFailure] = useState<string | null>(null);

  const half = (value: { ar: string; en: string }) => (value.ar.trim() === '') !== (value.en.trim() === '');
  const filled = (value: { ar: string; en: string }) => value.ar.trim() !== '' && value.en.trim() !== '';
  const phoneError = phone.trim() !== '' && !/^\+?[\d\s-]{7,16}$/.test(phone.trim()) ? tr(m.errPhone) : undefined;
  const valid = filled(name) && filled(trade) && phone.trim() !== '' && !phoneError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    const input = { name_ar: name.ar, name_en: name.en, trade_ar: trade.ar, trade_en: trade.en, phone, ...freeTextInput('contactName', contactName), cr, vatRegistered };
    const result = editing ? updateSubcontractor(editing.id, { ...input, active }) : addSubcontractor(input);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(editing ? m.subcontractorUpdated : m.subcontractorAdded, { name: L(result.value) }));
    onClose();
    onSaved?.(result.value);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? tr(m.editSubcontractor) : tr(m.addSubcontractor)}
      description={tr(m.subcontractorFormIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="subcontractor-submit">
            {editing ? tr(common.saveChanges) : tr(m.addSubcontractor)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <BilingualInput
          label={tr(m.companyName)}
          value={name}
          onChange={(value) => {
            setName(value);
            setFailure(null);
          }}
          required
          error={half(name) ? tr(m.errBothLanguages) : undefined}
        />
        <BilingualInput
          label={tr(m.specialty)}
          value={trade}
          onChange={(value) => {
            setTrade(value);
            setFailure(null);
          }}
          required
          hint={tr(m.specialtyHint)}
          error={half(trade) ? tr(m.errBothLanguages) : undefined}
        />
        <BilingualInput label={tr(m.contactPerson)} value={contactName} onChange={setContactName} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(common.phone)} required error={phoneError}>
            <Input
              ltr
              name="phone"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                setFailure(null);
              }}
              maxLength={20}
              placeholder="+968 9XXX XXXX"
            />
          </Field>
          <Field label={tr(common.crNo)}>
            <Input ltr name="cr" inputMode="numeric" value={cr} onChange={(event) => setCr(event.target.value)} maxLength={12} />
          </Field>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-line px-3 py-3">
          <Switch checked={vatRegistered} onChange={setVatRegistered} label={tr(m.vatRegistered)} />
          <p className="text-[13px] text-ink-2">{tr(m.vatRegisteredHint)}</p>
          {editing ? <Switch checked={active} onChange={setActive} label={tr(m.activeSubcontractor)} /> : null}
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------- work order ------------------------------ */

export interface SubcontractFormModalProps {
  onClose: () => void;
  defaultProjectId?: string;
  defaultSubcontractorId?: string;
  onCreated?: (order: SubcontractOrder) => void;
}

export function SubcontractFormModal({ onClose, defaultProjectId, defaultSubcontractorId, onCreated }: SubcontractFormModalProps) {
  const { tr, L, lang, date: formatDay } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useConstruction();
  const today = todayISO();

  // Work orders are issued on projects being planned or already on site.
  const openProjects = useMemo(
    () => sortProjects(data.projects.filter((project) => project.status === 'active' || project.status === 'planning')),
    [data.projects],
  );
  const subcontractors = useMemo(
    () => data.subcontractors.filter((candidate) => candidate.active).sort((a, b) => L(a).localeCompare(L(b), lang)),
    [data.subcontractors, L, lang],
  );

  const [projectId, setProjectId] = useState(() => {
    if (defaultProjectId && openProjects.some((project) => project.id === defaultProjectId)) return defaultProjectId;
    return openProjects.length === 1 ? openProjects[0]!.id : '';
  });
  const [subcontractorId, setSubcontractorId] = useState<string | null>(() =>
    defaultSubcontractorId && subcontractors.some((candidate) => candidate.id === defaultSubcontractorId) ? defaultSubcontractorId : null,
  );
  const [boqItemId, setBoqItemId] = useState<string | null>(null);
  const [scope, setScope] = useState({ ar: '', en: '' });
  const [value, setValue] = useState<Baisa | null>(null);
  const [retentionPct, setRetentionPct] = useState<number | null>(10);
  const [date, setDate] = useState<ISODate | ''>(today);
  const [adding, setAdding] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const subcontractor = subcontractors.find((candidate) => candidate.id === subcontractorId);
  const boqItems = useMemo(
    () => data.boqItems.filter((item) => item.projectId === projectId).sort((a, b) => a.sort - b.sort),
    [data.boqItems, projectId],
  );
  const item = boqItems.find((candidate) => candidate.id === boqItemId);
  // What other work orders have already committed against the item's subcontract budget.
  const committed = useMemo(
    () => (boqItemId ? data.subcontractOrders.filter((order) => order.boqItemId === boqItemId).reduce((sum, order) => sum + order.value, 0) : 0),
    [data.subcontractOrders, boqItemId],
  );

  const scopeHalf = (scope.ar.trim() === '') !== (scope.en.trim() === '');
  const scopeFilled = scope.ar.trim() !== '' && scope.en.trim() !== '';
  const valueError = value !== null && value <= 0 ? tr(m.errValuePositive) : undefined;
  const dateError = !date ? tr(common.required) : date > today ? tr(errorMessage('future_date')) : undefined;
  const valid = projectId !== '' && Boolean(subcontractor) && scopeFilled && value !== null && value > 0 && retentionPct !== null && !dateError;

  const changed = () => setFailure(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !subcontractor || value === null || retentionPct === null || !date) return;
    const result = createSubcontractOrder({
      projectId,
      subcontractorId: subcontractor.id,
      ...(boqItemId ? { boqItemId } : {}),
      scope_ar: scope.ar,
      scope_en: scope.en,
      value,
      retentionPct,
      date,
    });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.orderIssued, { number: result.value.number }), { description: L(subcontractor) });
    onClose();
    onCreated?.(result.value);
  };

  if (openProjects.length === 0) {
    return (
      <Modal open onClose={onClose} size="md" title={tr(m.newWorkOrder)} footer={<Button onClick={onClose}>{tr(common.close)}</Button>}>
        <Alert tone="info" title={tr(m.noOpenProjectsTitle)}>
          {tr(m.noOpenProjectsBody)}
        </Alert>
      </Modal>
    );
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={tr(m.newWorkOrder)}
        description={tr(m.workOrderIntro)}
        footer={
          <>
            <Button onClick={onClose}>{tr(common.cancel)}</Button>
            <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="work-order-submit">
              {tr(m.issueWorkOrder)}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

          <Field
            label={tr(vocab.subcontractor)}
            required
            hint={
              subcontractor
                ? `${L(subcontractor, 'trade')}${tr(m.listSeparator)}${subcontractor.vatRegistered && vat.ratePct > 0 ? tr(m.vatOnCertificates, { pct: formatPct(vat.ratePct) }) : tr(m.noVatOnCertificates)}`
                : undefined
            }
          >
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <Combobox
                className="min-w-0 flex-1 basis-56"
                value={subcontractorId}
                onChange={(next) => {
                  setSubcontractorId(next);
                  changed();
                }}
                placeholder={tr(m.chooseSubcontractor)}
                emptyText={tr(m.noSubcontractorFound)}
                options={subcontractors.map((candidate) => ({ value: candidate.id, label: L(candidate), hint: L(candidate, 'trade') }))}
              />
              <Button className="shrink-0" icon={UserPlus} onClick={() => setAdding(true)} data-testid="add-subcontractor-inline">
                {tr(m.newSubcontractor)}
              </Button>
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(vocab.project)} required>
              <Select
                name="project"
                value={projectId}
                onChange={(next) => {
                  setProjectId(next);
                  setBoqItemId(null);
                  changed();
                }}
                placeholder={tr(m.chooseProject)}
                options={openProjects.map((project) => ({ value: project.id, label: `${project.code} ${L(project)}` }))}
              />
            </Field>
            <Field label={tr(vocab.boqItem)} hint={tr(m.orderItemHint)}>
              <Combobox
                value={boqItemId}
                onChange={(next) => {
                  setBoqItemId(next);
                  changed();
                }}
                clearable
                disabled={projectId === ''}
                placeholder={tr(m.generalSite)}
                options={boqItems.map((candidate) => ({ value: candidate.id, label: L(candidate, 'description'), hint: candidate.code }))}
              />
            </Field>
          </div>

          <BilingualInput
            label={tr(m.scopeOfWork)}
            value={scope}
            onChange={(next) => {
              setScope(next);
              changed();
            }}
            multiline
            required
            error={scopeHalf ? tr(m.errBothLanguages) : undefined}
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={tr(m.orderValue)} required error={valueError} hint={tr(m.orderValueHint)}>
              <MoneyInput
                name="value"
                value={value}
                onChange={(next) => {
                  setValue(next);
                  changed();
                }}
              />
            </Field>
            <Field label={tr(m.retentionPct)} required hint={tr(m.retentionPctHint)}>
              <NumberInput
                name="retentionPct"
                value={retentionPct}
                onChange={(next) => {
                  setRetentionPct(next);
                  changed();
                }}
                min={0}
                max={100}
                decimals={1}
                suffix="%"
              />
            </Field>
            <Field label={tr(m.orderDate)} required error={dateError}>
              <DateInput
                name="date"
                value={date}
                onChange={(next) => {
                  setDate(next);
                  changed();
                }}
                max={today}
              />
            </Field>
          </div>

          {item ? (
            <div className="rounded-lg border border-line bg-canvas px-4 py-3">
              <p className="text-sm font-semibold text-ink">{tr(m.subBudgetOf, { code: item.code })}</p>
              <KeyValue
                className="mt-1"
                columns={1}
                dense
                items={[
                  { label: tr(m.subBudget), value: <Money value={item.budget.subcontract} /> },
                  { label: tr(m.subCommitted), value: <Money value={committed} /> },
                  { label: tr(m.subBudgetLeft), value: <Money value={item.budget.subcontract - committed - (value ?? 0)} strong /> },
                ]}
              />
              {item.budget.subcontract === 0 ? (
                <p className="mt-2 text-[13px] font-medium text-warn">{tr(m.subBudgetNone, { code: item.code })}</p>
              ) : item.budget.subcontract - committed - (value ?? 0) < 0 ? (
                <p className="mt-2 text-[13px] font-medium text-warn">{tr(m.subBudgetOver, { code: item.code })}</p>
              ) : null}
            </div>
          ) : null}
          {date && date !== today ? <p className="text-[13px] text-ink-2">{tr(m.backdatedOrder, { date: formatDay(date) })}</p> : null}
        </form>
      </Modal>
      {adding ? (
        <SubcontractorFormModal
          onClose={() => setAdding(false)}
          onSaved={(created) => {
            setSubcontractorId(created.id);
            changed();
          }}
        />
      ) : null}
    </>
  );
}
