/** Logistics Command Dashboard figures in one pass-friendly call. */
import { monthKey, toOmanDate, type ExpiryStatus } from '@/core/date';
import type { LedgerEntry } from '@/core/ledger';
import type { Baisa, ISODate } from '@/core/types';
import { LEDGER } from '../ledger';
import type { LogisticsData } from '../types';
import { receivablesAging } from './finance';
import { complianceCounts, fleetFuelEfficiency, openMaintenanceJobs, vehicleServiceDue } from './fleet';
import {
  fleetUtilization,
  fleetUtilizationTrailing,
  isTripDelayed,
  onTimeDeliveryRate,
  tripStatusCounts,
  uninvoicedDeliveredTrips,
  type FleetUtilization,
  type OnTimeRate,
} from './operations';
import { lastDays, monthPeriod } from './shared';

/** Figures of the Logistics Command Dashboard (see `dashboardKpis`). */
export interface DashboardKpis {
  /** Oman calendar date the figures are for. */
  today: ISODate;
  /** `YYYY-MM` of the month-to-date money figures. */
  month: string;

  /** Trips on the road: dispatched + in transit + at a checkpoint. */
  activeTrips: number;
  booked: number;
  dispatched: number;
  inTransit: number;
  atCheckpoint: number;
  /** Waybills not yet delivered (booked + active). */
  pendingWaybills: number;
  /** Open trips past their promised delivery time. */
  delayedTrips: number;

  /** Trucks on a trip ÷ trucks in service, now. */
  fleet: FleetUtilization;
  /** Trip-days ÷ truck-days over the last 30 days. */
  utilizationTrailing30Pct: number;
  /** On-time delivery over the last 30 days. */
  onTime: OnTimeRate;

  /** Vehicle and driver documents by expiry state. */
  documents: Record<ExpiryStatus, number>;
  /** Documents needing attention: expired + critical + warning. */
  documentsToRenew: number;
  /** Vehicles overdue or due soon for service by odometer. */
  serviceDue: number;
  /** Trucks whose latest fill raised a fuel-efficiency alert. */
  efficiencyAlerts: number;
  /** Job cards still open in the workshop. */
  openJobs: number;

  /** Freight + contract revenue posted to the ledger this month (net). */
  revenueMtd: Baisa;
  freightRevenueMtd: Baisa;
  contractRevenueMtd: Baisa;
  /** Output VAT on the freight and contract invoices posted to the ledger this month. */
  outputVatMtd: Baisa;
  /** Fuel spend posted to the ledger this month (net). */
  fuelSpendMtd: Baisa;
  /** Fuel as a percentage of revenue this month; `null` with no revenue yet. */
  fuelPctOfRevenue: number | null;

  /** Delivered waybills waiting to be invoiced. */
  uninvoicedTrips: number;
  uninvoicedAmount: Baisa;
  /** Open receivables and the part past due. */
  receivables: Baisa;
  overdueReceivables: Baisa;
}

/**
 * Every figure on the Logistics Command Dashboard. Money comes from the group
 * ledger (`useLedgerEntries()`), so the tiles agree with the group P&L.
 */
export function dashboardKpis(data: LogisticsData, ledgerEntries: readonly LedgerEntry[], now: number = Date.now()): DashboardKpis {
  const today = toOmanDate(now);
  const month = monthKey(today);
  const counts = tripStatusCounts(data);
  const { from, to } = monthPeriod(month);

  let freightRevenueMtd = 0;
  let contractRevenueMtd = 0;
  let fuelSpendMtd = 0;
  let outputVatMtd = 0;
  for (const entry of ledgerEntries) {
    if (entry.sector !== 'logistics' || entry.date < from || entry.date > to) continue;
    if (entry.category === LEDGER.FREIGHT) freightRevenueMtd += entry.amount;
    else if (entry.category === LEDGER.CONTRACT) contractRevenueMtd += entry.amount;
    else if (entry.category === LEDGER.FUEL) fuelSpendMtd += entry.amount;
    if (entry.kind === 'revenue') outputVatMtd += entry.vat;
  }
  const revenueMtd = freightRevenueMtd + contractRevenueMtd;

  const documents = complianceCounts(data, today);
  const uninvoiced = uninvoicedDeliveredTrips(data);
  const aging = receivablesAging(data, today);

  return {
    today,
    month,
    activeTrips: counts.dispatched + counts.in_transit + counts.at_checkpoint,
    booked: counts.booked,
    dispatched: counts.dispatched,
    inTransit: counts.in_transit,
    atCheckpoint: counts.at_checkpoint,
    pendingWaybills: counts.booked + counts.dispatched + counts.in_transit + counts.at_checkpoint,
    delayedTrips: data.trips.reduce((n, trip) => n + (isTripDelayed(trip, now) ? 1 : 0), 0),
    fleet: fleetUtilization(data),
    utilizationTrailing30Pct: fleetUtilizationTrailing(data, 30, now).pct,
    onTime: onTimeDeliveryRate(data, lastDays(30, today)),
    documents,
    documentsToRenew: documents.expired + documents.critical + documents.warning,
    serviceDue: vehicleServiceDue(data).length,
    efficiencyAlerts: fleetFuelEfficiency(data).alertVehicleIds.length,
    openJobs: openMaintenanceJobs(data).length,
    revenueMtd,
    freightRevenueMtd,
    contractRevenueMtd,
    outputVatMtd,
    fuelSpendMtd,
    fuelPctOfRevenue: revenueMtd ? (fuelSpendMtd / revenueMtd) * 100 : null,
    uninvoicedTrips: uninvoiced.length,
    uninvoicedAmount: uninvoiced.reduce((sum, trip) => sum + trip.freightCharge, 0),
    receivables: aging.totals.total,
    overdueReceivables: aging.totals.overdue,
  };
}
