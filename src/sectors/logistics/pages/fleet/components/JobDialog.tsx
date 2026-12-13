/**
 * Open a job card for a vehicle, or edit one that is still open. Costs entered
 * here are estimates: nothing reaches the ledger until the job is completed.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, BilingualInput, Button, Combobox, DateInput, Field, Modal, MoneyInput, NumberInput, Select, Switch, useToast } from '@/core/ui';
import {
  addMaintenanceJob,
  errorMessage,
  MAINTENANCE_TYPES,
  maintenanceType,
  terms,
  updateMaintenanceJob,
  useLogistics,
  vehicleStatus,
  type LogisticsErrorCode,
  type MaintenanceJob,
  type MaintenanceType,
} from '@/sectors/logistics/data';
import { m } from '../messages';

const FORM_ID = 'job-card-form';

/** Which form field a store refusal points at; anything else is shown above the form. */
const ERROR_FIELD: Partial<Record<LogisticsErrorCode, 'vehicle' | 'type' | 'description' | 'date' | 'odometer' | 'costs'>> = {
  vehicle_not_found: 'vehicle',
  invalid_type: 'type',
  description_required: 'description',
  invalid_date: 'date',
  invalid_odometer: 'odometer',
  invalid_amount: 'costs',
};

export interface JobDialogProps {
  open: boolean;
  onClose: () => void;
  /** The open job card to edit; omit to open a new one. */
  job?: MaintenanceJob;
  /** Preselect the vehicle of a new job. */
  vehicleId?: string;
  /** Preselect the job type of a new job (the "service due" list opens a periodic service). */
  initialType?: MaintenanceType;
}

export function JobDialog({ open, onClose, job, vehicleId: initialVehicleId, initialType }: JobDialogProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const vehicles = useLogistics((state) => state.vehicles);
  const editing = job !== undefined;
  const today = todayISO();

  const [vehicleId, setVehicleId] = useState<string | null>(job?.vehicleId ?? initialVehicleId ?? null);
  const vehicle = vehicles.find((entry) => entry.id === vehicleId);
  const [type, setType] = useState<MaintenanceType>(job?.type ?? initialType ?? 'repair');
  const [description, setDescription] = useState(() =>
    job
      ? { ar: job.description_ar, en: job.description_en }
      : initialType === 'service'
        ? { ar: maintenanceType.service.ar, en: maintenanceType.service.en }
        : { ar: '', en: '' },
  );
  const [vendor, setVendor] = useState({ ar: job?.vendor_ar ?? '', en: job?.vendor_en ?? '' });
  const [date, setDate] = useState<ISODate | ''>(job?.date ?? today);
  const [odometer, setOdometer] = useState<number | null>(job?.odometerKm ?? vehicles.find((entry) => entry.id === initialVehicleId)?.odometerKm ?? null);
  const [labour, setLabour] = useState<Baisa | null>(job?.labourCost ?? 0);
  const [parts, setParts] = useState<Baisa | null>(job?.partsCost ?? 0);
  const [vatable, setVatable] = useState(job?.vatable ?? true);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  const touch = (field: string) => {
    setTouched((current) => new Set(current).add(field));
    setRefusal(null);
  };
  const chooseVehicle = (id: string | null) => {
    setVehicleId(id);
    // A new job starts from the vehicle's current reading.
    setOdometer(vehicles.find((entry) => entry.id === id)?.odometerKm ?? null);
    touch('vehicle');
  };

  const problems = {
    vehicle: vehicleId === null,
    description: description.ar.trim() === '' && description.en.trim() === '',
    date: date === '' || date > today,
    odometer: odometer === null || odometer < 0,
    costs: labour === null || parts === null,
  };
  const invalid = Object.values(problems).some(Boolean);
  const refusedField = refusal ? ERROR_FIELD[refusal] : undefined;
  const errorOf = (field: keyof typeof problems | 'type', code: LogisticsErrorCode): string | undefined => {
    if (refusedField === field && refusal) return tr(errorMessage(refusal));
    return field !== 'type' && problems[field] && touched.has(field) ? tr(errorMessage(code)) : undefined;
  };

  const vehicleOptions = useMemo(
    () => vehicles.map((entry) => ({ value: entry.id, label: `${L(entry, 'plate')}  ${L(entry)}`, hint: `${entry.code}, ${tr(vehicleStatus[entry.status])}` })),
    [vehicles, L, tr],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || vehicleId === null || date === '' || odometer === null || labour === null || parts === null) return;
    const fields = {
      type,
      description_ar: description.ar,
      description_en: description.en,
      vendor_ar: vendor.ar,
      vendor_en: vendor.en,
      date,
      odometerKm: odometer,
      labourCost: labour,
      partsCost: parts,
      vatable,
    };
    const result = editing ? updateMaintenanceJob(job.id, fields) : addMaintenanceJob({ vehicleId, ...fields });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(editing ? m.jobUpdated : m.jobOpened, { number: result.value.number }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? tr(m.jobEditTitle, { number: job.number }) : tr(m.jobFormTitle)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(editing ? common.saveChanges : m.jobOpen)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal && !refusedField ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.fJobVehicle)} required error={errorOf('vehicle', 'vehicle_not_found')}>
            <Combobox options={vehicleOptions} value={vehicleId} onChange={chooseVehicle} placeholder={tr(m.fJobVehiclePlaceholder)} disabled={editing} />
          </Field>
          <Field label={tr(m.fJobType)} required error={errorOf('type', 'invalid_type')}>
            <Select
              value={type}
              onChange={(value) => {
                setType(value as MaintenanceType);
                touch('type');
              }}
              options={MAINTENANCE_TYPES.map((value) => ({ value, label: tr(maintenanceType[value]) }))}
            />
          </Field>
        </div>
        {!editing && vehicle ? (
          <Alert tone={vehicle.status === 'on_trip' ? 'warn' : 'info'}>
            {tr(vehicle.status === 'on_trip' ? m.jobOnTripNote : vehicle.status === 'in_workshop' ? m.jobAlreadyInWorkshop : m.jobMovesToWorkshop)}
          </Alert>
        ) : null}
        <BilingualInput
          label={tr(m.fJobDescription)}
          required="either"
          value={description}
          onChange={(value) => {
            setDescription(value);
            touch('description');
          }}
          error={errorOf('description', 'description_required')}
        />
        <BilingualInput label={tr(m.fJobVendor)} value={vendor} onChange={setVendor} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.fJobDate)} required error={errorOf('date', 'invalid_date')}>
            <DateInput
              value={date}
              max={today}
              onChange={(value) => {
                setDate(value);
                touch('date');
              }}
            />
          </Field>
          <Field label={tr(m.fJobOdometer)} required error={errorOf('odometer', 'invalid_odometer')}>
            <NumberInput
              value={odometer}
              onChange={(value) => {
                setOdometer(value);
                touch('odometer');
              }}
              min={0}
              max={9_999_999}
              decimals={1}
              suffix={tr(terms.km)}
            />
          </Field>
          <Field label={tr(m.fJobLabour)} error={labour === null ? tr(common.invalidAmount) : refusedField === 'costs' && refusal ? tr(errorMessage(refusal)) : undefined}>
            <MoneyInput
              value={labour}
              onChange={(value) => {
                setLabour(value);
                setRefusal(null);
              }}
            />
          </Field>
          <Field label={tr(m.fJobParts)} hint={tr(m.fJobEstimateHint)} error={parts === null ? tr(common.invalidAmount) : undefined}>
            <MoneyInput
              value={parts}
              onChange={(value) => {
                setParts(value);
                setRefusal(null);
              }}
            />
          </Field>
        </div>
        <div>
          <Switch checked={vatable} onChange={setVatable} label={tr(m.fJobVatable)} />
          <p className="mt-1 ps-[3.25rem] text-[13px] text-ink-2">{tr(m.fJobVatableHint)}</p>
        </div>
      </form>
    </Modal>
  );
}
