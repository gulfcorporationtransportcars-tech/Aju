/** Add a machine to the equipment register, or edit one (division manager): tag, name, type, ownership and daily rate. */
import { useId, useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { Alert, BilingualInput, Button, Field, Input, Modal, MoneyInput, SegmentedControl, Select, useToast } from '@/core/ui';
import {
  EQUIPMENT_TYPES,
  addEquipment,
  equipmentOwnershipLabels,
  equipmentTypeLabels,
  errorMessage,
  updateEquipment,
  useConstruction,
  vocab,
  type Equipment,
  type EquipmentOwnership,
  type EquipmentType,
} from '@/sectors/construction/data';
import { m } from '../messages';

export interface EquipmentFormModalProps {
  onClose: () => void;
  /** Edit this machine; omitted = a new one. */
  equipmentId?: string;
  onSaved?: (equipment: Equipment) => void;
}

/** The next free asset tag after the highest `EQ-nn` in the register. */
function nextTag(equipment: readonly Equipment[]): string {
  let highest = 0;
  for (const machine of equipment) {
    const match = /^EQ-(\d+)$/i.exec(machine.code);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `EQ-${String(highest + 1).padStart(2, '0')}`;
}

export function EquipmentFormModal({ onClose, equipmentId, onSaved }: EquipmentFormModalProps) {
  const { tr } = useI18n();
  const toast = useToast();
  const formId = useId();
  const register = useConstruction((state) => state.equipment);
  const editing = equipmentId ? register.find((machine) => machine.id === equipmentId) : undefined;

  const [code, setCode] = useState(() => editing?.code ?? nextTag(register));
  const [name, setName] = useState({ ar: editing?.name_ar ?? '', en: editing?.name_en ?? '' });
  const [type, setType] = useState<EquipmentType | ''>(editing?.type ?? '');
  const [ownership, setOwnership] = useState<EquipmentOwnership>(editing?.ownership ?? 'owned');
  const [rentedFrom, setRentedFrom] = useState(editing?.rentedFrom ?? '');
  const [plate, setPlate] = useState(editing?.plate ?? '');
  const [dailyRate, setDailyRate] = useState<Baisa | null>(editing?.dailyRate ?? null);
  const [failure, setFailure] = useState<string | null>(null);

  const tag = code.trim().toUpperCase();
  const duplicate = tag !== '' && register.some((machine) => machine.id !== editing?.id && machine.code.toUpperCase() === tag);
  const codeError = duplicate ? tr(errorMessage('duplicate_code')) : undefined;
  const nameHalf = (name.ar.trim() === '') !== (name.en.trim() === '');
  const valid = tag !== '' && !duplicate && name.ar.trim() !== '' && name.en.trim() !== '' && type !== '' && dailyRate !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || type === '' || dailyRate === null) return;
    const input = { code: tag, name_ar: name.ar, name_en: name.en, type, ownership, dailyRate, plate, rentedFrom: ownership === 'rented' ? rentedFrom : '' };
    const result = editing ? updateEquipment(editing.id, input) : addEquipment(input);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(editing ? m.equipmentUpdated : m.equipmentAdded, { code: result.value.code }));
    onClose();
    onSaved?.(result.value);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editing ? tr(m.editEquipmentTitle, { code: editing.code }) : tr(m.addEquipment)}
      description={tr(m.equipmentFormIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="equipment-submit">
            {editing ? tr(common.saveChanges) : tr(m.addEquipment)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.assetTag)} required error={codeError} hint={tr(m.assetTagHint)}>
            <Input
              ltr
              name="code"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setFailure(null);
              }}
              maxLength={12}
            />
          </Field>
          <Field label={tr(common.type)} required>
            <Select
              name="type"
              value={type}
              onChange={(value) => {
                setType(value as EquipmentType);
                setFailure(null);
              }}
              placeholder={tr(m.chooseType)}
              options={EQUIPMENT_TYPES.map((value) => ({ value, label: tr(equipmentTypeLabels[value]) }))}
            />
          </Field>
        </div>
        <BilingualInput
          label={tr(m.machineName)}
          value={name}
          onChange={(value) => {
            setName(value);
            setFailure(null);
          }}
          required
          error={nameHalf ? tr(m.errBothLanguages) : undefined}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.ownership)} required>
            <SegmentedControl<EquipmentOwnership>
              label={tr(m.ownership)}
              block
              value={ownership}
              onChange={(value) => {
                setOwnership(value);
                setFailure(null);
              }}
              options={(['owned', 'rented'] as const).map((value) => ({ value, label: tr(equipmentOwnershipLabels[value]) }))}
            />
          </Field>
          <Field label={tr(vocab.dailyRate)} required hint={ownership === 'rented' ? tr(m.rateHintRented) : tr(m.rateHintOwned)}>
            <MoneyInput
              name="dailyRate"
              value={dailyRate}
              onChange={(value) => {
                setDailyRate(value);
                setFailure(null);
              }}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.plateOrSerial)}>
            <Input ltr name="plate" value={plate} onChange={(event) => setPlate(event.target.value)} maxLength={30} />
          </Field>
          {ownership === 'rented' ? (
            <Field label={tr(m.rentedFrom)}>
              <Input name="rentedFrom" value={rentedFrom} onChange={(event) => setRentedFrom(event.target.value)} maxLength={80} dir="auto" />
            </Field>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
