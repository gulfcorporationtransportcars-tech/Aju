/**
 * Truck, trailer and driver pickers for a shipment — used by the assignment
 * dialog of a booked trip and by the optional "assign now" block of the new
 * shipment form. Only resources that are free are offered (unless the planner
 * asks to see the busy ones too); each option carries its capacity and any
 * document problem, and the checklist underneath is the store's own
 * pre-dispatch check for the selection.
 */
import { useEffect, useMemo } from 'react';
import { useI18n } from '@/core/i18n';
import type { Baisa } from '@/core/types';
import { Checkbox, Combobox, Field, MoneyInput, ProgressBar, type ComboOption } from '@/core/ui';
import {
  assignmentCandidates,
  assignmentIssues,
  currentTripByResource,
  defaultDriverAllowance,
  payloadCapacityTons,
  terms,
  useLogistics,
  useLogisticsQuery,
  vehicleStatus,
  type AssignmentCandidate,
  type Cargo,
  type DispatchIssue,
  type DispatchIssueCode,
  type Driver,
  type LogisticsData,
  type Vehicle,
} from '@/sectors/logistics/data';
import { formatQuantity } from '../lib';
import { issueTag, m } from '../messages';
import { IssueList } from './IssueList';

/** The part of a shipment the assignment rules look at. */
export interface AssignableShipment {
  originId: string;
  destinationId: string;
  distanceKm: number;
  cargo: Cargo;
}

export interface AssignmentValue {
  truckId: string | null;
  trailerId: string | null;
  driverId: string | null;
  /** Driver trip allowance; `null` while the field is empty or not a valid amount. */
  allowance: Baisa | null;
  /** The planner typed an allowance, so choosing another driver no longer replaces it. */
  allowanceTouched: boolean;
  /** Also offer trucks, trailers and drivers that are busy right now (planning ahead). */
  includeBusy: boolean;
}

export const EMPTY_ASSIGNMENT: AssignmentValue = {
  truckId: null,
  trailerId: null,
  driverId: null,
  allowance: null,
  allowanceTouched: false,
  includeBusy: false,
};

/** Issue codes that mean "busy right now" rather than "has a problem". */
const BUSY_CODES: ReadonlySet<DispatchIssueCode> = new Set(['truck_unavailable', 'trailer_unavailable', 'driver_busy', 'driver_unavailable']);

const isBusy = (candidate: AssignmentCandidate<unknown>) => candidate.issues.some((issue) => BUSY_CODES.has(issue.code));

/** What the selection amounts to: the records, whether it is complete, and what would stop a dispatch. */
export interface AssignmentCheck {
  truck: Vehicle | undefined;
  trailer: Vehicle | undefined;
  driver: Driver | undefined;
  needsTrailer: boolean;
  /** A truck, a driver and (for a tractor head) a trailer are chosen. */
  complete: boolean;
  /** Issues about the chosen truck, trailer and driver (nothing about what is still missing). */
  issues: DispatchIssue[];
}

export function checkAssignment(data: LogisticsData, shipment: AssignableShipment, value: AssignmentValue): AssignmentCheck {
  const truck = value.truckId ? data.vehicles.find((vehicle) => vehicle.id === value.truckId && vehicle.kind === 'truck') : undefined;
  const trailer = value.trailerId ? data.vehicles.find((vehicle) => vehicle.id === value.trailerId && vehicle.kind === 'trailer') : undefined;
  const driver = value.driverId ? data.drivers.find((candidate) => candidate.id === value.driverId) : undefined;
  const needsTrailer = truck?.type === 'tractor_head';
  const issues = assignmentIssues(data, shipment, { truckId: truck?.id ?? null, trailerId: trailer?.id ?? null, driverId: driver?.id ?? null }).filter(
    (issue) => issue.subject !== 'trip' && issue.code !== 'trailer_required',
  );
  return { truck, trailer, driver, needsTrailer, complete: Boolean(truck && driver && (!needsTrailer || trailer)), issues };
}

export interface AssignmentFieldsProps {
  shipment: AssignableShipment;
  value: AssignmentValue;
  onChange: (value: AssignmentValue) => void;
  /** Show "choose a truck / driver / trailer" under the empty pickers (after a submit attempt). */
  showMissing?: boolean;
  disabled?: boolean;
}

export function AssignmentFields({ shipment, value, onChange, showMissing = false, disabled = false }: AssignmentFieldsProps) {
  const { tr, L, lang, amount } = useI18n();
  const { originId, destinationId, distanceKm, cargo } = shipment;
  const data = useLogistics();
  const candidates = useLogisticsQuery(
    (store) => assignmentCandidates(store, { originId, destinationId, cargo }),
    [originId, destinationId, cargo.weightTons],
  );
  const busyOn = useLogisticsQuery((store) => currentTripByResource(store));
  const check = useMemo(() => checkAssignment(data, shipment, value), [data, shipment, value]);
  const { truck, trailer, driver, needsTrailer } = check;

  const separator = lang === 'ar' ? '، ' : ', ';
  /** Why a candidate is not a clean pick: the waybill it is out on, its workshop / out-of-service status, or the document problem. */
  const tagsOf = (candidate: AssignmentCandidate<{ id: string; status?: string }>): string[] =>
    candidate.issues.map((issue) => {
      if (!BUSY_CODES.has(issue.code)) return tr(issueTag[issue.code]);
      const trip = busyOn.get(candidate.record.id);
      // Word joiners keep the waybill number on one line when the option wraps.
      if (trip) return tr(m.busyOnWaybill, { waybill: trip.waybillNo.replace(/-/g, '-\u2060') });
      const status = candidate.record.status;
      return status === 'in_workshop' || status === 'out_of_service' ? tr(vehicleStatus[status]) : tr(issueTag[issue.code]);
    });

  const offered = <T extends { id: string }>(list: AssignmentCandidate<T>[], selectedId: string | null) =>
    list.filter((candidate) => value.includeBusy || !isBusy(candidate) || candidate.record.id === selectedId);

  const truckChoices = offered(candidates.trucks, value.truckId);
  const trailerChoices = offered(candidates.trailers, value.trailerId);
  const driverChoices = offered(candidates.drivers, value.driverId);

  // The pick-list keeps its hint column short (the capacity); problems go into the label, which is free to wrap.
  const withProblems = (label: string, tags: string[]) => (tags.length ? `${label} (${tags.join(separator)})` : label);
  const vehicleOption = (candidate: AssignmentCandidate<Vehicle>): ComboOption => {
    const vehicle = candidate.record;
    return {
      value: vehicle.id,
      label: withProblems(`${vehicle.code}  ${L(vehicle, 'plate')}  ${L(vehicle)}`, tagsOf(candidate)),
      hint:
        vehicle.type === 'tractor_head'
          ? tr(m.towsTons, { n: formatQuantity(vehicle.capacityTons) })
          : tr(m.weightTons, { n: formatQuantity(vehicle.capacityTons) }),
    };
  };
  const driverOption = (candidate: AssignmentCandidate<Driver>): ComboOption => ({
    value: candidate.record.id,
    label: withProblems(`${candidate.record.code}  ${L(candidate.record)}`, tagsOf(candidate)),
  });

  const allowanceFor = (driverId: string | null): Baisa | null => {
    const record = driverId ? data.drivers.find((candidate) => candidate.id === driverId) : undefined;
    return record ? defaultDriverAllowance(record, distanceKm) : null;
  };

  const pickTruck = (truckId: string | null) => {
    const picked = truckId ? data.vehicles.find((vehicle) => vehicle.id === truckId) : undefined;
    const next: AssignmentValue = { ...value, truckId, trailerId: picked?.type === 'tractor_head' ? value.trailerId : null };
    // Offer the truck's regular driver when no driver is chosen yet and he can take the trip.
    if (picked?.defaultDriverId && !value.driverId) {
      const regular = candidates.drivers.find((candidate) => candidate.record.id === picked.defaultDriverId);
      if (regular && !regular.blocked) {
        next.driverId = regular.record.id;
        if (!value.allowanceTouched) next.allowance = allowanceFor(regular.record.id);
      }
    }
    onChange(next);
  };

  const pickDriver = (driverId: string | null) =>
    onChange({ ...value, driverId, allowance: value.allowanceTouched ? value.allowance : allowanceFor(driverId) });

  // Keep an untouched allowance in step with the driver's rule when the distance changes underneath it.
  const ruleAllowance = driver ? defaultDriverAllowance(driver, distanceKm) : null;
  useEffect(() => {
    if (value.allowanceTouched || value.allowance === ruleAllowance) return;
    onChange({ ...value, allowance: ruleAllowance });
  }, [ruleAllowance, value, onChange]);

  const capacityTons = truck && (!needsTrailer || trailer) ? payloadCapacityTons(truck, trailer) : null;
  const overweight = capacityTons !== null && cargo.weightTons > capacityTons;
  const noneFree = (count: number, emptyText: string) => (count === 0 && !value.includeBusy ? emptyText : undefined);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        <Field
          label={tr(terms.truck)}
          required
          hint={noneFree(truckChoices.length, tr(m.noTruckFree))}
          error={showMissing && !truck ? tr(m.chooseTruck) : undefined}
        >
          <Combobox
            options={truckChoices.map(vehicleOption)}
            value={value.truckId}
            onChange={pickTruck}
            placeholder={tr(m.chooseTruck)}
            emptyText={tr(m.noTruckFree)}
            clearable
            disabled={disabled}
          />
        </Field>
        {needsTrailer ? (
          <Field
            label={tr(terms.trailer)}
            required
            hint={noneFree(trailerChoices.length, tr(m.noTrailerFree)) ?? tr(m.trailerNeeded)}
            error={showMissing && !trailer ? tr(m.chooseTrailer) : undefined}
          >
            <Combobox
              options={trailerChoices.map(vehicleOption)}
              value={value.trailerId}
              onChange={(trailerId) => onChange({ ...value, trailerId })}
              placeholder={tr(m.chooseTrailer)}
              emptyText={tr(m.noTrailerFree)}
              clearable
              disabled={disabled}
            />
          </Field>
        ) : null}
        <Field
          label={tr(terms.driver)}
          required
          hint={noneFree(driverChoices.length, tr(m.noDriverFree))}
          error={showMissing && !driver ? tr(m.chooseDriver) : undefined}
        >
          <Combobox
            options={driverChoices.map(driverOption)}
            value={value.driverId}
            onChange={pickDriver}
            placeholder={tr(m.chooseDriver)}
            emptyText={tr(m.noDriverFree)}
            clearable
            disabled={disabled}
          />
        </Field>
        <Field
          label={tr(terms.driverAllowance)}
          hint={
            driver
              ? tr(m.allowanceRule, { perTrip: amount(driver.allowance.perTrip), perKm: amount(driver.allowance.perKm), km: formatQuantity(distanceKm, 1) })
              : tr(m.allowanceNeedsDriver)
          }
        >
          <MoneyInput
            value={value.allowance}
            onChange={(allowance) => onChange({ ...value, allowance, allowanceTouched: true })}
            disabled={disabled || !driver}
          />
        </Field>
      </div>

      {capacityTons !== null ? (
        <ProgressBar
          value={cargo.weightTons}
          max={Math.max(capacityTons, cargo.weightTons)}
          tone={overweight ? 'bad' : cargo.weightTons > capacityTons * 0.9 ? 'warn' : 'good'}
          label={tr(m.payloadUse, { weight: formatQuantity(cargo.weightTons), capacity: formatQuantity(capacityTons) })}
          showValue={!overweight}
        />
      ) : null}

      <Checkbox
        checked={value.includeBusy}
        onChange={(includeBusy) => onChange({ ...value, includeBusy })}
        label={tr(m.includeBusy)}
        disabled={disabled}
      />

      <IssueList issues={check.issues} />
    </div>
  );
}
