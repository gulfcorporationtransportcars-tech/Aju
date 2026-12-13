/** Shared hooks of the fleet module: permissions, joined rows, and the report period filter. */
import { useMemo, useState } from 'react';
import { useHasRole } from '@/core/auth';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import type { ISODate } from '@/core/types';
import { LOGISTICS_ROLES, useLogisticsQuery, type Period } from '@/sectors/logistics/data';
import { buildDriverRows, buildVehicleRows, FLEET_COST_ROLES, PERIOD_KEYS, periodFor, type DriverRow, type PeriodKey, type VehicleRow } from './lib';
import { m, periodLabel } from './messages';

/** What the signed-in role may do on the fleet screens — the same role lists the store actions enforce. */
export interface FleetPermissions {
  /** Add and edit vehicles, drivers, documents, fuel logs and job cards. */
  canManage: boolean;
  /** See fuel and maintenance money (the roles that may open the fuel and workshop registers). */
  canSeeCosts: boolean;
}

export function useFleetPermissions(): FleetPermissions {
  const canManage = useHasRole(LOGISTICS_ROLES.fleet);
  const canSeeCosts = useHasRole(FLEET_COST_ROLES);
  return useMemo(() => ({ canManage, canSeeCosts }), [canManage, canSeeCosts]);
}

/** Every vehicle joined to its driver, service position, most urgent document and current trip. */
export function useVehicleRows(): VehicleRow[] {
  const today = todayISO();
  return useLogisticsQuery((data) => buildVehicleRows(data, today), [today]);
}

/** Every driver joined to his current trip, last 30 days of deliveries and usual truck. */
export function useDriverRows(): DriverRow[] {
  const today = todayISO();
  return useLogisticsQuery((data) => buildDriverRows(data, today), [today]);
}

/** State of the period filter above the fuel and workshop reports. */
export interface PeriodFilterState {
  key: PeriodKey;
  setKey: (key: PeriodKey) => void;
  from: ISODate | '';
  to: ISODate | '';
  setFrom: (date: ISODate | '') => void;
  setTo: (date: ISODate | '') => void;
  /** The resolved inclusive date range. */
  period: Period;
  /** The chosen period in words, for chart subtitles and CSV names. */
  label: string;
  options: { value: PeriodKey; label: string }[];
}

export function usePeriodFilter(initial: PeriodKey = 'last_90'): PeriodFilterState {
  const { tr, date } = useI18n();
  const [key, setKey] = useState<PeriodKey>(initial);
  const [from, setFrom] = useState<ISODate | ''>('');
  const [to, setTo] = useState<ISODate | ''>('');
  const today = todayISO();
  const period = useMemo(() => periodFor(key, today, { from, to }), [key, today, from, to]);
  const options = useMemo(() => PERIOD_KEYS.map((value) => ({ value, label: tr(periodLabel[value]) })), [tr]);
  const label =
    key === 'custom'
      ? from || to
        ? tr(m.periodRange, { from: from ? date(period.from, 'short') : tr(m.periodStart), to: date(period.to, 'short') })
        : tr(periodLabel.all)
      : tr(periodLabel[key]);
  return { key, setKey, from, to, setFrom, setTo, period, label, options };
}
