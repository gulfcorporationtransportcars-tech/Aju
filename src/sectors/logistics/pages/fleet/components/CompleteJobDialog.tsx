/**
 * Complete an open job card with its final costs. Completion posts the net
 * cost (and input VAT) to the ledger under the job number, returns the
 * vehicle to service when it has no other open job, and a periodic service
 * restarts the service interval — so it goes through an explicit confirmation.
 */
import { useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { vatOnNet } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, ConfirmDialog, DateInput, Field, KeyValue, Modal, Money, MoneyInput, NumberInput, Switch, useToast } from '@/core/ui';
import { completeMaintenanceJob, errorMessage, terms, useLogistics, type LogisticsErrorCode, type MaintenanceJob } from '@/sectors/logistics/data';
import { m } from '../messages';
import { MaintenanceTypeBadge, Plate } from './bits';

const FORM_ID = 'job-complete-form';

export function CompleteJobDialog({ job, open, onClose }: { job: MaintenanceJob; open: boolean; onClose: () => void }) {
  const { tr, L, num, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const vehicle = useLogistics((state) => state.vehicles.find((entry) => entry.id === job.vehicleId));
  const otherOpenJobs = useLogistics((state) => state.maintenanceJobs.some((entry) => entry.id !== job.id && entry.vehicleId === job.vehicleId && entry.status === 'open'));
  const today = todayISO();

  const [labour, setLabour] = useState<Baisa | null>(job.labourCost);
  const [parts, setParts] = useState<Baisa | null>(job.partsCost);
  const [completedDate, setCompletedDate] = useState<ISODate | ''>(today);
  const [odometer, setOdometer] = useState<number | null>(Math.max(job.odometerKm, vehicle?.odometerKm ?? 0));
  const [vatable, setVatable] = useState(job.vatable);
  const [confirming, setConfirming] = useState(false);
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  const dateInvalid = completedDate === '' || completedDate < job.date || completedDate > today;
  const invalid = labour === null || parts === null || dateInvalid || odometer === null || odometer < 0;
  const net = (labour ?? 0) + (parts ?? 0);
  const inputVat = vatable ? vatOnNet(net, vat.ratePct) : 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!invalid) setConfirming(true);
  };

  const confirm = () => {
    setConfirming(false);
    if (labour === null || parts === null || completedDate === '' || odometer === null) return;
    const wasInWorkshop = vehicle?.status === 'in_workshop';
    const result = completeMaintenanceJob(job.id, { labourCost: labour, partsCost: parts, completedDate, odometerKm: odometer, vatable });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    const notes = [
      wasInWorkshop && !otherOpenJobs && vehicle ? tr(m.jobCompletedBackInService, { plate: L(vehicle, 'plate') }) : null,
      job.type === 'service' ? tr(m.jobCompletedServiceReset, { km: num(Math.max(odometer, vehicle?.lastServiceOdometerKm ?? 0)) }) : null,
    ].filter(Boolean);
    toast.success(tr(m.jobCompleted, { number: job.number }), notes.length ? { description: notes.join(' ') } : undefined);
    onClose();
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={tr(m.completeTitle, { number: job.number })}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {vehicle ? <Plate vehicle={vehicle} className="font-medium text-ink" /> : null}
            <MaintenanceTypeBadge type={job.type} size="sm" />
            <span className="min-w-0">{L(job, 'description')}</span>
          </span>
        }
        footer={
          <>
            <Button onClick={onClose}>{tr(common.cancel)}</Button>
            <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
              {tr(m.completeJob)}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(m.fFinalLabour)} required error={labour === null ? tr(common.invalidAmount) : undefined}>
              <MoneyInput
                value={labour}
                onChange={(value) => {
                  setLabour(value);
                  setRefusal(null);
                }}
              />
            </Field>
            <Field label={tr(m.fFinalParts)} required hint={tr(m.fFinalHint)} error={parts === null ? tr(common.invalidAmount) : undefined}>
              <MoneyInput
                value={parts}
                onChange={(value) => {
                  setParts(value);
                  setRefusal(null);
                }}
              />
            </Field>
            <Field label={tr(m.fCompletedDate)} required error={dateInvalid ? tr(errorMessage('invalid_date')) : undefined}>
              <DateInput
                value={completedDate}
                min={job.date}
                max={today}
                onChange={(value) => {
                  setCompletedDate(value);
                  setRefusal(null);
                }}
              />
            </Field>
            <Field label={tr(m.fCompleteOdometer)} required error={odometer === null ? tr(errorMessage('invalid_odometer')) : undefined}>
              <NumberInput
                value={odometer}
                onChange={(value) => {
                  setOdometer(value);
                  setRefusal(null);
                }}
                min={0}
                max={9_999_999}
                decimals={1}
                suffix={tr(terms.km)}
              />
            </Field>
          </div>
          <Switch checked={vatable} onChange={setVatable} label={tr(m.fJobVatable)} />
          <div className="rounded-lg border border-line bg-canvas px-4 py-1">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(m.completeNet), value: <Money value={net} /> },
                ...(vatable && vat.ratePct > 0 ? [{ label: tr(m.completeVat, { rate: vat.ratePct }), value: <Money value={inputVat} /> }] : []),
                { label: <span className="font-semibold text-ink">{tr(m.completeTotal)}</span>, value: <Money value={net + inputVat} strong /> },
              ]}
            />
          </div>
          <Alert tone="info">
            <p>{tr(m.completeLedgerNote, { number: job.number })}</p>
            {job.type === 'service' && odometer !== null ? <p className="mt-1">{tr(m.completeServiceNote, { km: num(Math.max(odometer, vehicle?.lastServiceOdometerKm ?? 0)) })}</p> : null}
          </Alert>
        </form>
      </Modal>
      <ConfirmDialog
        open={confirming}
        title={tr(m.completeConfirmTitle, { number: job.number })}
        message={tr(m.completeConfirmBody, { amount: money(net) })}
        confirmLabel={tr(m.completeJob)}
        onCancel={() => setConfirming(false)}
        onConfirm={confirm}
      />
    </>
  );
}
