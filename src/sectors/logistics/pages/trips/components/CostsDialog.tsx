/**
 * Edit a trip's freight charge and its direct costs. The charge is frozen
 * once the waybill is invoiced (and a contract trip carries none); costs stay
 * correctable, and a correction after delivery is posted to the ledger today.
 */
import { useState, type FormEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { computeTotals } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import { Alert, Button, Field, Modal, Money, MoneyInput, useToast } from '@/core/ui';
import { errorMessage, terms, tripMargin, updateTripCosts, useLogisticsQuery, type Trip, type TripCostsPatch } from '@/sectors/logistics/data';
import { wholeCode } from '../lib';
import { m } from '../messages';
import { AmountRows } from './AmountRows';

const FORM_ID = 'trip-costs-form';

export function CostsDialog({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const { tr, pct } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const [freight, setFreight] = useState<Baisa | null>(trip.freightCharge);
  const [allowance, setAllowance] = useState<Baisa | null>(trip.costs.driverAllowance);
  const [gateFees, setGateFees] = useState<Baisa | null>(trip.costs.gateFees);
  const [otherCosts, setOtherCosts] = useState<Baisa | null>(trip.costs.otherCosts);
  const [error, setError] = useState<string | null>(null);

  const freightLocked = Boolean(trip.invoiceId) || Boolean(trip.contractId);
  const invalid = freight === null || allowance === null || gateFees === null || otherCosts === null;
  const patch: TripCostsPatch = {
    ...(freight !== null && freight !== trip.freightCharge ? { freightCharge: freight } : {}),
    ...(allowance !== null && allowance !== trip.costs.driverAllowance ? { driverAllowance: allowance } : {}),
    ...(gateFees !== null && gateFees !== trip.costs.gateFees ? { gateFees } : {}),
    ...(otherCosts !== null && otherCosts !== trip.costs.otherCosts ? { otherCosts } : {}),
  };
  const changed = Object.keys(patch).length > 0;

  const preview = useLogisticsQuery(
    (data) =>
      tripMargin(
        {
          ...trip,
          freightCharge: freight ?? 0,
          costs: { driverAllowance: allowance ?? 0, gateFees: gateFees ?? 0, otherCosts: otherCosts ?? 0 },
        },
        data,
      ),
    [trip, freight, allowance, gateFees, otherCosts],
  );
  const totals = computeTotals([{ amount: freight ?? 0 }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || !changed) return;
    const result = updateTripCosts(trip.id, patch);
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.costsSaved, { waybill: wholeCode(trip.waybillNo) }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.editCostsTitle)}
      description={<span className="num font-medium text-ink">{trip.waybillNo}</span>}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid || !changed}>
            {tr(common.saveChanges)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        {trip.status === 'delivered' ? <Alert tone="info">{tr(m.costsAfterDeliveryNote)}</Alert> : null}
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
          <Field
            label={tr(m.freightChargeNet)}
            hint={trip.contractId ? tr(errorMessage('trip_under_contract')) : trip.invoiceId ? tr(errorMessage('trip_invoiced')) : undefined}
            error={freight === null ? tr(common.invalidAmount) : undefined}
          >
            <MoneyInput value={freight} onChange={setFreight} disabled={freightLocked} />
          </Field>
          <Field label={tr(terms.driverAllowance)} error={allowance === null ? tr(common.invalidAmount) : undefined}>
            <MoneyInput value={allowance} onChange={setAllowance} />
          </Field>
          <Field label={tr(terms.gateFees)} error={gateFees === null ? tr(common.invalidAmount) : undefined}>
            <MoneyInput value={gateFees} onChange={setGateFees} />
          </Field>
          <Field label={tr(terms.otherCosts)} error={otherCosts === null ? tr(common.invalidAmount) : undefined}>
            <MoneyInput value={otherCosts} onChange={setOtherCosts} />
          </Field>
        </div>
        <div className="rounded-lg border border-line bg-canvas px-4 py-1">
          <AmountRows
            rows={[
              ...(trip.contractId
                ? []
                : [
                    { label: tr(common.vatPct, { rate: totals.ratePct }), value: <Money value={totals.vat} /> },
                    { label: tr(common.totalInclVat), value: <Money value={totals.total} /> },
                  ]),
              { label: tr(terms.totalCost), value: <Money value={preview.totalCost} /> },
              {
                label: (
                  <span className="inline-flex flex-wrap items-baseline gap-2">
                    {tr(terms.margin)}
                    {preview.marginPct !== null ? <span className="num font-normal text-ink-2">{pct(preview.marginPct)}</span> : null}
                  </span>
                ),
                value: <Money value={preview.margin} />,
                strong: true,
              },
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}
