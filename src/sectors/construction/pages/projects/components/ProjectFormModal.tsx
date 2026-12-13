/**
 * Register a project, or edit one: every contract field including the terms that drive progress billing
 * (advance, advance recovery, retention and its cap, defects liability period) and the site team.
 */
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '@/core/auth';
import { addDays, todayISO } from '@/core/date';
import { useI18n, type Msg } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import {
  Alert,
  BilingualInput,
  Button,
  DateInput,
  Field,
  Input,
  Modal,
  MoneyInput,
  NumberInput,
  SegmentedControl,
  Select,
  useToast,
  type BilingualValue,
} from '@/core/ui';
import {
  createProject,
  errorMessage,
  isCertified,
  percentOfContract,
  projectTypeLabels,
  updateProject,
  useConstruction,
  vocab,
  type Project,
  type ProjectInput,
  type ProjectType,
} from '@/sectors/construction/data';
import { m } from '../messages';
import { freeTextInput, freeTextValue } from '@/sectors/construction/shared/bilingual';

interface FormState {
  name: BilingualValue;
  clientName: BilingualValue;
  location: BilingualValue;
  wilayat: BilingualValue;
  type: ProjectType;
  clientContact: BilingualValue;
  clientPhone: string;
  contractValue: Baisa | null;
  startDate: ISODate | '';
  handoverDate: ISODate | '';
  advancePct: number | null;
  advanceRecoveryPct: number | null;
  retentionPct: number | null;
  retentionCapPct: number | null;
  dlpMonths: number | null;
  paymentTermsDays: number | null;
  siteEngineerId: string;
  qsId: string;
  status: 'planning' | 'active';
}

type FieldKey = keyof FormState;
type Errors = Partial<Record<FieldKey, { message: Msg; vars?: Record<string, string | number> }>>;

const PROJECT_TYPES: readonly ProjectType[] = ['villa', 'commercial', 'infrastructure', 'fit_out'];
const both = (value: BilingualValue) => value.ar.trim() !== '' && value.en.trim() !== '';

function initialState(project: Project | undefined, defaults: { siteEngineerId: string; qsId: string }): FormState {
  if (project) {
    return {
      name: { ar: project.name_ar, en: project.name_en },
      clientName: { ar: project.clientName_ar, en: project.clientName_en },
      location: { ar: project.location_ar, en: project.location_en },
      wilayat: { ar: project.wilayat_ar, en: project.wilayat_en },
      type: project.type,
      clientContact: freeTextValue(project, 'clientContact'),
      clientPhone: project.clientPhone,
      contractValue: project.contractValue,
      startDate: project.startDate,
      handoverDate: project.handoverDate,
      advancePct: project.advancePct,
      advanceRecoveryPct: project.advanceRecoveryPct,
      retentionPct: project.retentionPct,
      retentionCapPct: project.retentionCapPct ?? null,
      dlpMonths: project.dlpMonths,
      paymentTermsDays: project.paymentTermsDays,
      siteEngineerId: project.siteEngineerId,
      qsId: project.qsId,
      status: 'planning',
    };
  }
  const today = todayISO();
  return {
    name: { ar: '', en: '' },
    clientName: { ar: '', en: '' },
    location: { ar: '', en: '' },
    wilayat: { ar: '', en: '' },
    type: 'villa',
    clientContact: { ar: '', en: '' },
    clientPhone: '',
    contractValue: null,
    startDate: today,
    handoverDate: addDays(today, 365),
    advancePct: 10,
    advanceRecoveryPct: 10,
    retentionPct: 10,
    retentionCapPct: 5,
    dlpMonths: 12,
    paymentTermsDays: 30,
    siteEngineerId: defaults.siteEngineerId,
    qsId: defaults.qsId,
    status: 'planning',
  };
}

export interface ProjectFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Edit this project; omit to register a new one. */
  project?: Project;
  /** Called with the saved project after the modal has closed. */
  onSaved?: (project: Project) => void;
}

export function ProjectFormModal({ open, onClose, project, onSaved }: ProjectFormModalProps) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const users = useAuth((state) => state.users);
  const ipcs = useConstruction((state) => state.ipcs);
  const editing = Boolean(project);

  const engineers = useMemo(
    () => users.filter((user) => user.active && (user.role === 'site_engineer' || user.employeeId === project?.siteEngineerId)),
    [users, project],
  );
  const surveyors = useMemo(
    () => users.filter((user) => user.active && (user.role === 'quantity_surveyor' || user.employeeId === project?.qsId)),
    [users, project],
  );

  const [form, setForm] = useState<FormState>(() =>
    initialState(project, {
      siteEngineerId: engineers.length === 1 ? engineers[0]!.employeeId : '',
      qsId: surveyors.length === 1 ? surveyors[0]!.employeeId : '',
    }),
  );
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  // A new project opens its file: the dialog stays up, busy, until that page shows, so the second click of a
  // double-click cannot create a second project or land on the register underneath.
  const [opening, setOpening] = useState(false);

  const set = <K extends FieldKey>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setTouched((current) => (current[key] ? current : { ...current, [key]: true }));
    setFailure(null);
  };

  // Contract value, advance and retention terms freeze once a certificate has been certified.
  const termsFrozen = Boolean(project) && ipcs.some((ipc) => ipc.projectId === project!.id && isCertified(ipc));

  const errors = useMemo<Errors>(() => {
    const found: Errors = {};
    if (!both(form.name)) found.name = { message: m.errBothLanguages };
    if (!both(form.clientName)) found.clientName = { message: m.errBothLanguages };
    if (!both(form.location)) found.location = { message: m.errBothLanguages };
    if (form.contractValue === null || form.contractValue <= 0) found.contractValue = { message: m.errContractValue };
    if (!form.startDate) found.startDate = { message: m.errStartDate };
    if (!form.handoverDate || (form.startDate && form.handoverDate <= form.startDate)) found.handoverDate = { message: m.errHandoverDate };
    if (form.advancePct === null) found.advancePct = { message: m.errPct };
    if (form.advanceRecoveryPct === null) found.advanceRecoveryPct = { message: m.errPct };
    if (form.retentionPct === null) found.retentionPct = { message: m.errPct };
    if (form.dlpMonths === null) found.dlpMonths = { message: m.errDlp };
    if (form.paymentTermsDays === null) found.paymentTermsDays = { message: m.errTerms };
    if (!form.siteEngineerId) found.siteEngineerId = { message: m.errChoose };
    if (!form.qsId) found.qsId = { message: m.errChoose };
    if (
      project &&
      !found.advancePct &&
      form.contractValue !== null &&
      form.advancePct !== null &&
      project.advanceReceived > percentOfContract({ contractValue: form.contractValue, advancePct: form.advancePct })
    ) {
      found.advancePct = { message: m.errAdvanceReceived, vars: { amount: money(project.advanceReceived) } };
    }
    return found;
  }, [form, project, money]);

  const valid = Object.keys(errors).length === 0;
  const errorOf = (key: FieldKey): ReactNode => {
    const error = errors[key];
    return error && (editing || touched[key]) ? tr(error.message, error.vars) : undefined;
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || opening || form.contractValue === null) return;
    const input: ProjectInput = {
      name_ar: form.name.ar,
      name_en: form.name.en,
      clientName_ar: form.clientName.ar,
      clientName_en: form.clientName.en,
      location_ar: form.location.ar,
      location_en: form.location.en,
      wilayat_ar: form.wilayat.ar,
      wilayat_en: form.wilayat.en,
      type: form.type,
      ...freeTextInput('clientContact', form.clientContact),
      clientPhone: form.clientPhone,
      contractValue: form.contractValue,
      startDate: form.startDate,
      handoverDate: form.handoverDate,
      advancePct: form.advancePct ?? 0,
      advanceRecoveryPct: form.advanceRecoveryPct ?? 0,
      retentionPct: form.retentionPct ?? 0,
      retentionCapPct: form.retentionCapPct ?? undefined,
      dlpMonths: form.dlpMonths ?? 0,
      paymentTermsDays: form.paymentTermsDays ?? 30,
      siteEngineerId: form.siteEngineerId,
      qsId: form.qsId,
    };
    const result = project ? updateProject(project.id, input) : createProject({ ...input, status: form.status });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(project ? m.projectUpdated : m.projectCreated, { code: result.value.code }));
    if (!project && onSaved) {
      setOpening(true);
      onSaved(result.value);
      return;
    }
    onClose();
    onSaved?.(result.value);
  };

  const userOptions = (list: typeof users) => list.map((user) => ({ value: user.employeeId, label: `${L(user)} (${user.employeeId})` }));
  const heading = (text: string) => <h3 className="text-sm font-semibold text-ink">{text}</h3>;
  const pct = (key: 'advancePct' | 'advanceRecoveryPct' | 'retentionPct' | 'retentionCapPct', label: Msg, hint: Msg, required = true) => (
    <Field label={tr(label)} hint={tr(hint)} error={errorOf(key)} required={required}>
      <NumberInput value={form[key]} onChange={(value) => set(key, value)} min={0} max={100} decimals={2} suffix="%" disabled={termsFrozen} />
    </Field>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={project ? tr(m.editProject) : tr(m.newProject)}
      description={project ? <span className="num">{project.code}</span> : tr(m.projectFormIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid || opening} loading={opening}>
            {project ? tr(common.saveChanges) : tr(m.createProject)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-6" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        <section className="flex flex-col gap-3">
          {heading(tr(m.sectionProject))}
          <BilingualInput label={tr(m.projectName)} value={form.name} onChange={(value) => set('name', value)} error={errorOf('name')} required />
          <BilingualInput
            label={tr(vocab.siteLocation)}
            value={form.location}
            onChange={(value) => set('location', value)}
            error={errorOf('location')}
            required
          />
          <BilingualInput label={tr(m.wilayat)} value={form.wilayat} onChange={(value) => set('wilayat', value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr(m.projectType)} required>
              <Select
                value={form.type}
                onChange={(value) => set('type', value as ProjectType)}
                options={PROJECT_TYPES.map((type) => ({ value: type, label: tr(projectTypeLabels[type]) }))}
              />
            </Field>
            {project ? null : (
              <Field label={tr(m.startStatus)} hint={tr(m.startStatusHint)}>
                <SegmentedControl
                  label={tr(m.startStatus)}
                  value={form.status}
                  onChange={(value) => set('status', value)}
                  options={[
                    { value: 'planning', label: tr(m.startPlanning) },
                    { value: 'active', label: tr(m.startActive) },
                  ]}
                />
              </Field>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          {heading(tr(m.sectionClient))}
          <BilingualInput
            label={tr(m.clientName)}
            value={form.clientName}
            onChange={(value) => set('clientName', value)}
            error={errorOf('clientName')}
            required
          />
          <BilingualInput label={tr(m.clientContact)} value={form.clientContact} onChange={(value) => set('clientContact', value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr(m.clientPhone)}>
              <Input ltr type="tel" value={form.clientPhone} onChange={(event) => set('clientPhone', event.target.value)} placeholder="+968 9000 0000" autoComplete="off" />
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          {heading(tr(m.sectionContract))}
          {termsFrozen ? <Alert tone="info">{tr(m.termsFrozen)}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={tr(m.contractValueNet)} error={errorOf('contractValue')} required>
              <MoneyInput value={form.contractValue} onChange={(value) => set('contractValue', value)} disabled={termsFrozen} />
            </Field>
            <Field label={tr(vocab.startDate)} error={errorOf('startDate')} required>
              <DateInput value={form.startDate} onChange={(value) => set('startDate', value)} />
            </Field>
            <Field label={tr(vocab.handoverDate)} error={errorOf('handoverDate')} required>
              <DateInput value={form.handoverDate} onChange={(value) => set('handoverDate', value)} min={form.startDate || undefined} />
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          {heading(tr(m.sectionTerms))}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {pct('advancePct', m.advancePct, m.advancePctHint)}
            {pct('advanceRecoveryPct', m.advanceRecoveryPct, m.advanceRecoveryHint)}
            {pct('retentionPct', m.retentionPct, m.retentionHint)}
            {pct('retentionCapPct', m.retentionCapPct, m.retentionCapHint, false)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={tr(m.dlpMonths)} error={errorOf('dlpMonths')} required>
              <NumberInput value={form.dlpMonths} onChange={(value) => set('dlpMonths', value)} min={0} max={120} suffix={tr(m.months)} />
            </Field>
            <Field label={tr(m.paymentTermsDays)} error={errorOf('paymentTermsDays')} required>
              <NumberInput value={form.paymentTermsDays} onChange={(value) => set('paymentTermsDays', value)} min={0} max={365} suffix={tr(m.days)} />
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          {heading(tr(m.sectionTeam))}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr(m.siteEngineer)} error={errorOf('siteEngineerId')} required>
              <Select
                value={form.siteEngineerId}
                onChange={(value) => set('siteEngineerId', value)}
                options={userOptions(engineers)}
                placeholder={tr(m.chooseEngineer)}
              />
            </Field>
            <Field label={tr(m.quantitySurveyor)} error={errorOf('qsId')} required>
              <Select value={form.qsId} onChange={(value) => set('qsId', value)} options={userOptions(surveyors)} placeholder={tr(m.chooseSurveyor)} />
            </Field>
          </div>
        </section>
      </form>
    </Modal>
  );
}
