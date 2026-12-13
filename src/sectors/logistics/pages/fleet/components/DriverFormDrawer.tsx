/** Add a driver with his licence, permits and trip allowance rule, or edit his details. */
import { useMemo, useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, BilingualInput, Button, DateInput, Drawer, Field, Input, MoneyInput, Select, useToast } from '@/core/ui';
import {
  addDriver,
  errorMessage,
  LICENSE_CLASSES,
  licenseClass,
  nationality,
  nationalityLabel,
  updateDriver,
  type Driver,
  type LicenseClass,
  type LogisticsErrorCode,
} from '@/sectors/logistics/data';
import { m } from '../messages';
import { FormSection } from './bits';

const FORM_ID = 'driver-form';

type DriverField = 'name' | 'code' | 'licenseNo' | 'licenseExpiry' | 'allowance';

/** Which form field a store refusal points at; anything else is shown above the form. */
const ERROR_FIELD: Partial<Record<LogisticsErrorCode, DriverField>> = {
  name_required: 'name',
  duplicate_code: 'code',
  license_required: 'licenseNo',
  duplicate_license: 'licenseNo',
  invalid_amount: 'allowance',
};

export interface DriverFormDrawerProps {
  open: boolean;
  onClose: () => void;
  /** The driver to edit; omit to add one. */
  driver?: Driver;
}

export function DriverFormDrawer({ open, onClose, driver }: DriverFormDrawerProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const editing = driver !== undefined;
  const today = todayISO();

  const [name, setName] = useState({ ar: driver?.name_ar ?? '', en: driver?.name_en ?? '' });
  const [code, setCode] = useState(driver?.code ?? '');
  const [nation, setNation] = useState(driver?.nationality ?? 'OM');
  const [phone, setPhone] = useState(driver?.phone ?? '');
  const [licenseNo, setLicenseNo] = useState(driver?.licenseNo ?? '');
  const [licenceClass, setLicenceClass] = useState<LicenseClass>(driver?.licenseClass ?? 'heavy');
  const [licenseExpiry, setLicenseExpiry] = useState<ISODate | ''>(driver?.licenseExpiry ?? '');
  const [idCardNo, setIdCardNo] = useState(driver?.idCardNo ?? '');
  const [idCardExpiry, setIdCardExpiry] = useState<ISODate | ''>(driver?.idCardExpiry ?? '');
  const [portPassExpiry, setPortPassExpiry] = useState<ISODate | ''>(driver?.portPassExpiry ?? '');
  const [perTrip, setPerTrip] = useState<Baisa | null>(driver?.allowance.perTrip ?? 0);
  const [perKm, setPerKm] = useState<Baisa | null>(driver?.allowance.perKm ?? 0);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  const touch = (field: string) => {
    setTouched((current) => new Set(current).add(field));
    setRefusal(null);
  };

  const problems = {
    name: name.ar.trim() === '' && name.en.trim() === '',
    licenseNo: licenseNo.trim() === '',
    licenseExpiry: licenseExpiry === '',
    allowance: perTrip === null || perKm === null,
  };
  const invalid = Object.values(problems).some(Boolean);
  const refusedField = refusal ? ERROR_FIELD[refusal] : undefined;
  const errorOf = (field: DriverField, code: LogisticsErrorCode): string | undefined => {
    if (refusedField === field && refusal) return tr(errorMessage(refusal));
    return field !== 'code' && problems[field] && touched.has(field) ? tr(errorMessage(code)) : undefined;
  };

  // The stored nationality stays selectable even when it is not one of the common ones.
  const nationalityOptions = useMemo(() => {
    const codes = Object.keys(nationality);
    if (!codes.includes(nation)) codes.push(nation);
    return codes.map((value) => ({ value, label: tr(nationalityLabel(value)) }));
  }, [nation, tr]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || licenseExpiry === '' || perTrip === null || perKm === null) return;
    const staffNo = code.trim();
    const fields = {
      name_ar: name.ar,
      name_en: name.en,
      nationality: nation,
      phone,
      licenseNo,
      licenseClass: licenceClass,
      licenseExpiry,
      idCardNo,
      idCardExpiry: idCardExpiry || null,
      portPassExpiry: portPassExpiry || null,
      allowance: { perTrip, perKm },
      // A blank staff number keeps the current one (edit) or is generated (add).
      ...(staffNo ? { code: staffNo } : {}),
    };
    const result = editing ? updateDriver(driver.id, fields) : addDriver(fields);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(editing ? m.driverUpdated : m.driverAdded, { name: L(result.value) }));
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={tr(editing ? m.editDriver : m.addDriver)}
      description={editing ? <span className="num font-medium text-ink">{driver.code}</span> : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(editing ? common.saveChanges : m.addDriver)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-5">
        {refusal && !refusedField ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        <FormSection title={tr(m.secDriverIdentity)}>
          <BilingualInput
            label={tr(m.fDriverName)}
            required="either"
            value={name}
            onChange={(value) => {
              setName(value);
              touch('name');
            }}
            error={errorOf('name', 'name_required')}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={tr(m.staffNo)} hint={editing ? undefined : tr(m.fStaffNoHint)} error={errorOf('code', 'duplicate_code')}>
              <Input
                ltr
                value={code}
                onChange={(event) => {
                  setCode(event.target.value);
                  touch('code');
                }}
                maxLength={12}
                placeholder="DRV-12"
              />
            </Field>
            <Field label={tr(m.fNationality)}>
              <Select value={nation} onChange={setNation} options={nationalityOptions} />
            </Field>
            <Field label={tr(common.phone)}>
              <Input ltr type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={20} placeholder="+968 9000 0000" />
            </Field>
          </div>
        </FormSection>

        <FormSection title={tr(m.secDriverLicence)}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={tr(m.fLicenceNo)} required error={errorOf('licenseNo', 'license_required')}>
              <Input
                ltr
                value={licenseNo}
                onChange={(event) => {
                  setLicenseNo(event.target.value);
                  touch('licenseNo');
                }}
                maxLength={30}
              />
            </Field>
            <Field label={tr(m.fLicenceClass)} required>
              <Select value={licenceClass} onChange={(value) => setLicenceClass(value as LicenseClass)} options={LICENSE_CLASSES.map((value) => ({ value, label: tr(licenseClass[value]) }))} />
            </Field>
            <Field
              label={tr(m.fLicenceExpiry)}
              required
              error={errorOf('licenseExpiry', 'invalid_dates')}
              hint={licenseExpiry && licenseExpiry < today ? tr(errorMessage('license_expired')) : undefined}
            >
              <DateInput
                value={licenseExpiry}
                onChange={(value) => {
                  setLicenseExpiry(value);
                  touch('licenseExpiry');
                }}
              />
            </Field>
            <Field label={tr(m.fIdCardNo)} className="sm:col-span-2">
              <Input ltr value={idCardNo} onChange={(event) => setIdCardNo(event.target.value)} maxLength={30} />
            </Field>
            <Field label={tr(m.fIdCardExpiry)}>
              <DateInput value={idCardExpiry} onChange={setIdCardExpiry} />
            </Field>
            <Field label={tr(m.fPortPassExpiry)} hint={tr(m.fPortPassHint)} className="sm:col-span-3">
              <DateInput value={portPassExpiry} onChange={setPortPassExpiry} className="sm:max-w-56" />
            </Field>
          </div>
        </FormSection>

        <FormSection title={tr(m.driverAllowance)} hint={tr(m.allowanceHint)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(m.allowancePerTrip)} error={perTrip === null ? tr(common.invalidAmount) : errorOf('allowance', 'invalid_amount')}>
              <MoneyInput
                value={perTrip}
                onChange={(value) => {
                  setPerTrip(value);
                  setRefusal(null);
                }}
              />
            </Field>
            <Field label={tr(m.allowancePerKm)} error={perKm === null ? tr(common.invalidAmount) : undefined}>
              <MoneyInput
                value={perKm}
                onChange={(value) => {
                  setPerKm(value);
                  setRefusal(null);
                }}
              />
            </Field>
          </div>
        </FormSection>
      </form>
    </Drawer>
  );
}
