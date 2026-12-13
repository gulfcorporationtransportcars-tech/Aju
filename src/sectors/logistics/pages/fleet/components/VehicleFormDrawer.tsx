/**
 * Add a truck or trailer, or edit its master data. A new vehicle can carry its
 * first documents (Mulkiya, insurance, gate passes); afterwards documents are
 * added and renewed from the vehicle file.
 */
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { currentFiscalYear, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { uid } from '@/core/lib/ids';
import { scrollToInPage } from '@/core/lib/scroll';
import type { ISODate } from '@/core/types';
import { Alert, BilingualInput, Button, Combobox, DateInput, Drawer, Field, IconButton, Input, NumberInput, Select, useToast } from '@/core/ui';
import {
  addVehicle,
  documentType,
  errorMessage,
  terms,
  updateVehicle,
  useLogistics,
  VEHICLE_DOCUMENT_TYPES,
  VEHICLE_TYPE_KIND,
  VEHICLE_TYPES,
  vehicleType,
  type LogisticsErrorCode,
  type Vehicle,
  type VehicleDocumentType,
  type VehicleInput,
  type VehicleType,
} from '@/sectors/logistics/data';
import { documentProblems, oneYearFrom, vehicleProblems, type DocumentDraft, type VehicleDraft, type VehicleField } from '../lib';
import { m } from '../messages';
import { FormSection } from './bits';

const FORM_ID = 'vehicle-form';

function draftOf(vehicle: Vehicle | undefined): VehicleDraft {
  if (!vehicle) {
    return {
      type: 'tractor_head',
      code: '',
      plate: { ar: '', en: '' },
      name: { ar: '', en: '' },
      make: '',
      model: '',
      year: currentFiscalYear(),
      capacityTons: null,
      capacityCbm: 0,
      odometerKm: 0,
      serviceIntervalKm: 10_000,
      lastServiceOdometerKm: null,
      lastServiceDate: '',
      defaultDriverId: null,
      notes: { ar: '', en: '' },
      documents: [],
    };
  }
  return {
    type: vehicle.type,
    code: vehicle.code,
    plate: { ar: vehicle.plate_ar, en: vehicle.plate_en },
    name: { ar: vehicle.name_ar, en: vehicle.name_en },
    make: vehicle.make,
    model: vehicle.model,
    year: vehicle.year,
    capacityTons: vehicle.capacityTons,
    capacityCbm: vehicle.capacityCbm,
    odometerKm: vehicle.odometerKm,
    serviceIntervalKm: vehicle.serviceIntervalKm,
    lastServiceOdometerKm: vehicle.lastServiceOdometerKm,
    lastServiceDate: vehicle.lastServiceDate ?? '',
    defaultDriverId: vehicle.defaultDriverId,
    notes: { ar: vehicle.notes_ar, en: vehicle.notes_en },
    documents: [],
  };
}

/** Which form field a store refusal points at; anything else is shown above the form. */
const ERROR_FIELD: Partial<Record<LogisticsErrorCode, VehicleField | 'code'>> = {
  plate_required: 'plate',
  duplicate_plate: 'plate',
  name_required: 'name',
  duplicate_code: 'code',
  invalid_year: 'year',
  invalid_capacity: 'capacityTons',
  invalid_odometer: 'odometerKm',
  invalid_service_interval: 'serviceIntervalKm',
};

export interface VehicleFormDrawerProps {
  open: boolean;
  onClose: () => void;
  /** The vehicle to edit; omit to add one. */
  vehicle?: Vehicle;
  /** Called with the saved record (after the success toast). */
  onSaved?: (vehicle: Vehicle) => void;
}

export function VehicleFormDrawer({ open, onClose, vehicle, onSaved }: VehicleFormDrawerProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const drivers = useLogistics((state) => state.drivers);
  const editing = vehicle !== undefined;
  const [draft, setDraft] = useState<VehicleDraft>(() => draftOf(vehicle));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const kind = VEHICLE_TYPE_KIND[draft.type];
  const problems = useMemo(() => vehicleProblems(draft), [draft]);
  const invalid = Object.keys(problems).length > 0;
  const refusedField = refusal ? ERROR_FIELD[refusal] : undefined;

  const set = <K extends keyof VehicleDraft>(key: K, value: VehicleDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setTouched((current) => new Set(current).add(key));
    setRefusal(null);
  };
  /** The message under a field: its own problem once touched, or the store's refusal that points at it. */
  const errorOf = (field: VehicleField | 'code'): string | undefined => {
    if (refusedField === field && refusal) return tr(errorMessage(refusal));
    if (field === 'code') return undefined;
    const problem = problems[field];
    return problem && touched.has(field) ? tr(errorMessage(problem)) : undefined;
  };

  const typeOptions = useMemo(
    () =>
      VEHICLE_TYPES.filter((type) => !vehicle || VEHICLE_TYPE_KIND[type] === vehicle.kind).map((type) => ({ value: type, label: tr(vehicleType[type]) })),
    [vehicle, tr],
  );
  const driverOptions = useMemo(() => drivers.map((driver) => ({ value: driver.id, label: L(driver), hint: driver.code })), [drivers, L]);

  /* ------------------------------ document rows ----------------------------- */
  const usedTypes = new Set(draft.documents.map((document) => document.type));
  const nextType = VEHICLE_DOCUMENT_TYPES.find((type) => !usedTypes.has(type));
  const setDocument = (key: string, patch: Partial<DocumentDraft>) => {
    setDraft((current) => ({ ...current, documents: current.documents.map((document) => (document.key === key ? { ...document, ...patch } : document)) }));
    setRefusal(null);
  };
  const addDocument = () => {
    if (!nextType) return;
    setDraft((current) => ({ ...current, documents: [...current.documents, { key: uid('draft'), type: nextType, number: '', issueDate: '', expiryDate: '' }] }));
  };
  const removeDocument = (key: string) => setDraft((current) => ({ ...current, documents: current.documents.filter((document) => document.key !== key) }));
  const touchDocument = (key: string) => setTouched((current) => new Set(current).add(`doc:${key}`));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) {
      setTouched(new Set([...Object.keys(problems), ...draft.documents.map((document) => `doc:${document.key}`)]));
      return;
    }
    const code = draft.code.trim();
    const fallbackName = `${draft.make} ${draft.model}`.trim();
    const named = draft.name.ar.trim() !== '' || draft.name.en.trim() !== '';
    const fields = {
      type: draft.type,
      plate_ar: draft.plate.ar,
      plate_en: draft.plate.en,
      // A blank display name falls back to the make and model.
      name_ar: named ? draft.name.ar : fallbackName,
      name_en: named ? draft.name.en : fallbackName,
      make: draft.make,
      model: draft.model,
      year: draft.year ?? currentFiscalYear(),
      capacityTons: draft.capacityTons ?? 0,
      capacityCbm: draft.capacityCbm ?? 0,
      odometerKm: draft.odometerKm ?? 0,
      serviceIntervalKm: draft.serviceIntervalKm ?? 0,
      lastServiceDate: draft.lastServiceDate || null,
      defaultDriverId: kind === 'truck' ? draft.defaultDriverId : null,
      notes: draft.notes,
      // A blank fleet number keeps the current one (edit) or is generated (add).
      ...(code ? { code } : {}),
      ...(draft.lastServiceOdometerKm !== null ? { lastServiceOdometerKm: draft.lastServiceOdometerKm } : {}),
    } satisfies Partial<VehicleInput>;
    const result = editing
      ? updateVehicle(vehicle.id, fields)
      : addVehicle({
          ...fields,
          documents: draft.documents.map((document) => ({
            type: document.type,
            number: document.number.trim(),
            issueDate: document.issueDate,
            expiryDate: document.expiryDate,
          })),
        });
    if (!result.ok) {
      setRefusal(result.error);
      if (!ERROR_FIELD[result.error]) requestAnimationFrame(() => scrollToInPage(alertRef.current));
      return;
    }
    toast.success(tr(editing ? m.vehicleUpdated : m.vehicleAdded, { plate: L(result.value, 'plate') }));
    onSaved?.(result.value);
    onClose();
  };

  const today = todayISO();

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={tr(editing ? m.editVehicleTitle : m.addVehicleTitle)}
      description={editing ? <span className="num font-medium text-ink">{`${vehicle.code}  ${L(vehicle, 'plate')}`}</span> : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(editing ? common.saveChanges : m.addVehicle)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div ref={alertRef}>{refusal && !refusedField ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}</div>

        <FormSection title={tr(m.secIdentity)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(m.fType)} required hint={editing ? tr(m.fTypeEditHint) : undefined}>
              <Select value={draft.type} onChange={(value) => set('type', value as VehicleType)} options={typeOptions} />
            </Field>
            <Field label={tr(m.fCode)} hint={editing ? undefined : tr(m.fCodeHint)} error={errorOf('code')}>
              <Input ltr value={draft.code} onChange={(event) => set('code', event.target.value)} maxLength={12} placeholder={kind === 'truck' ? 'TR-11' : 'TL-06'} />
            </Field>
          </div>
          <BilingualInput label={tr(m.fPlate)} required="either" value={draft.plate} onChange={(value) => set('plate', value)} hint={tr(m.fPlateHint)} error={errorOf('plate')} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={tr(m.fMake)}>
              <Input value={draft.make} onChange={(event) => set('make', event.target.value)} maxLength={40} dir="auto" />
            </Field>
            <Field label={tr(m.fModel)}>
              <Input value={draft.model} onChange={(event) => set('model', event.target.value)} maxLength={40} dir="auto" />
            </Field>
            <Field label={tr(m.fYear)} required error={errorOf('year')}>
              <NumberInput value={draft.year} onChange={(value) => set('year', value)} min={1980} max={currentFiscalYear() + 1} />
            </Field>
          </div>
          <BilingualInput label={tr(m.fName)} value={draft.name} onChange={(value) => set('name', value)} hint={tr(m.fNameHint)} error={errorOf('name')} />
        </FormSection>

        <FormSection title={tr(m.secCapacity)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(m.fCapacityTons)} required hint={draft.type === 'tractor_head' ? tr(m.fCapacityTonsTractorHint) : undefined} error={errorOf('capacityTons')}>
              <NumberInput value={draft.capacityTons} onChange={(value) => set('capacityTons', value)} min={0} max={200} decimals={1} suffix={tr(terms.tonnes)} />
            </Field>
            <Field label={tr(m.fCapacityCbm)} hint={tr(m.fCapacityCbmHint)} error={errorOf('capacityCbm')}>
              <NumberInput value={draft.capacityCbm} onChange={(value) => set('capacityCbm', value)} min={0} max={500} decimals={1} suffix={tr(terms.cubicMetres)} />
            </Field>
          </div>
        </FormSection>

        <FormSection title={tr(m.secService)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(m.fOdometer)} required error={errorOf('odometerKm')}>
              <NumberInput value={draft.odometerKm} onChange={(value) => set('odometerKm', value)} min={0} max={9_999_999} suffix={tr(terms.km)} />
            </Field>
            <Field label={tr(m.fServiceInterval)} hint={tr(m.fServiceIntervalHint)} error={errorOf('serviceIntervalKm')}>
              <NumberInput value={draft.serviceIntervalKm} onChange={(value) => set('serviceIntervalKm', value)} min={0} max={200_000} step={1000} suffix={tr(terms.km)} />
            </Field>
            <Field label={tr(m.fLastServiceOdometer)} error={errorOf('lastServiceOdometerKm')}>
              <NumberInput
                value={draft.lastServiceOdometerKm}
                onChange={(value) => set('lastServiceOdometerKm', value)}
                min={0}
                max={9_999_999}
                suffix={tr(terms.km)}
              />
            </Field>
            <Field label={tr(m.fLastServiceDate)}>
              <DateInput value={draft.lastServiceDate} onChange={(value) => set('lastServiceDate', value)} max={today} />
            </Field>
          </div>
        </FormSection>

        {kind === 'truck' ? (
          <FormSection title={tr(m.secAssignment)}>
            <Field label={tr(m.fDriver)} hint={tr(m.fDriverHint)}>
              <Combobox
                options={driverOptions}
                value={draft.defaultDriverId}
                onChange={(value) => set('defaultDriverId', value)}
                placeholder={tr(m.fDriverPlaceholder)}
                clearable
              />
            </Field>
          </FormSection>
        ) : null}

        {editing ? null : (
          <FormSection title={tr(m.secDocuments)} hint={tr(m.docsAddHint)}>
            {draft.documents.map((document) => (
              <DocumentRow
                key={document.key}
                document={document}
                showErrors={touched.has(`doc:${document.key}`)}
                taken={usedTypes}
                onChange={(patch) => setDocument(document.key, patch)}
                onTouch={() => touchDocument(document.key)}
                onRemove={() => removeDocument(document.key)}
              />
            ))}
            <div>
              <Button icon={Plus} size="sm" onClick={addDocument} disabled={!nextType}>
                {tr(m.addDocumentRow)}
              </Button>
            </div>
          </FormSection>
        )}

        <FormSection title={tr(m.secNotes)}>
          <BilingualInput label={tr(m.fNotes)} multiline value={draft.notes} onChange={(value) => set('notes', value)} />
        </FormSection>
      </form>
    </Drawer>
  );
}

function DocumentRow({
  document,
  showErrors,
  taken,
  onChange,
  onTouch,
  onRemove,
}: {
  document: DocumentDraft;
  showErrors: boolean;
  taken: ReadonlySet<VehicleDocumentType>;
  onChange: (patch: Partial<DocumentDraft>) => void;
  onTouch: () => void;
  onRemove: () => void;
}) {
  const { tr } = useI18n();
  const problems = documentProblems(document);
  const options = VEHICLE_DOCUMENT_TYPES.filter((type) => type === document.type || !taken.has(type)).map((type) => ({
    value: type,
    label: tr(documentType[type]),
  }));
  const setIssue = (issueDate: ISODate | '') => onChange({ issueDate, ...(issueDate && !document.expiryDate ? { expiryDate: oneYearFrom(issueDate) } : {}) });
  return (
    <div className="rounded-lg border border-line bg-canvas p-3" onBlur={onTouch}>
      <div className="flex items-end gap-2">
        <Field label={tr(m.docType)} className="flex-1">
          <Select value={document.type} onChange={(value) => onChange({ type: value as VehicleDocumentType })} options={options} />
        </Field>
        <IconButton icon={Trash2} label={tr(m.removeDocumentRow, { document: tr(documentType[document.type]) })} onClick={onRemove} />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label={tr(m.docNumber)} required error={showErrors && problems.number ? tr(errorMessage(problems.number)) : undefined}>
          <Input ltr value={document.number} onChange={(event) => onChange({ number: event.target.value })} maxLength={40} />
        </Field>
        <Field label={tr(m.docIssue)} required>
          <DateInput value={document.issueDate} onChange={setIssue} invalid={showErrors && Boolean(problems.dates)} />
        </Field>
        <Field label={tr(m.docExpiry)} required>
          <DateInput value={document.expiryDate} onChange={(expiryDate) => onChange({ expiryDate })} invalid={showErrors && Boolean(problems.dates)} />
        </Field>
      </div>
      {showErrors && problems.dates ? <p className="mt-2 text-[13px] font-medium text-bad">{tr(errorMessage(problems.dates))}</p> : null}
    </div>
  );
}
