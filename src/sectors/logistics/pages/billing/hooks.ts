/** Shared hooks of the billing module: the signed-in role's permissions, joined rows and small formatters. */
import { useCallback, useMemo, useState } from 'react';
import { useHasRole } from '@/core/auth';
import { arabicDays, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import type { ISODate } from '@/core/types';
import { LOGISTICS_ROLES, useLogistics, type Client, type Trip, type Vehicle } from '@/sectors/logistics/data';
import { buildInvoiceRows, type InvoiceRow } from './lib';
import { m } from './messages';

/** What the signed-in role may do on the finance screens: the same role lists the store actions enforce. */
export interface BillingPermissions {
  /** Issue and void invoices, record and reverse payments, edit contracts, set credit terms, see balances. */
  canBill: boolean;
}

export function useBillingPermissions(): BillingPermissions {
  const canBill = useHasRole(LOGISTICS_ROLES.billing);
  return useMemo(() => ({ canBill }), [canBill]);
}

/** Today's Oman calendar date. Local data and short-lived screens: read once per render, no ticking timer. */
export function useToday(): ISODate {
  return todayISO();
}

/** A day count in words: "1 day" / "12 days", with the correct Arabic plural. */
export function useDays(): (count: number) => string {
  const { tr, lang } = useI18n();
  return useCallback(
    (count) => (lang === 'ar' ? arabicDays(count) : count === 1 ? tr(m.oneDay) : tr(m.manyDays, { n: count })),
    [tr, lang],
  );
}

/** Credit terms in words: "30 days" or "Due on receipt". */
export function useTermsLabel(): (days: number) => string {
  const { tr } = useI18n();
  const days = useDays();
  return useCallback((count) => (count > 0 ? days(count) : tr(m.termsOnReceipt)), [tr, days]);
}

/** Every invoice with the figures the register shows, newest first. */
export function useInvoiceRows(): InvoiceRow[] {
  const invoices = useLogistics((state) => state.invoices);
  const clients = useLogistics((state) => state.clients);
  const today = useToday();
  return useMemo(() => buildInvoiceRows(invoices, clients, today), [invoices, clients, today]);
}

/** Lookup maps the finance screens join against (rebuilt only when the slice changes). */
export function useClientsById(): Map<string, Client> {
  const clients = useLogistics((state) => state.clients);
  return useMemo(() => new Map(clients.map((client) => [client.id, client])), [clients]);
}

export function useTripsById(): Map<string, Trip> {
  const trips = useLogistics((state) => state.trips);
  return useMemo(() => new Map(trips.map((trip) => [trip.id, trip])), [trips]);
}

export function useVehiclesById(): Map<string, Vehicle> {
  const vehicles = useLogistics((state) => state.vehicles);
  return useMemo(() => new Map(vehicles.map((vehicle) => [vehicle.id, vehicle])), [vehicles]);
}

/**
 * Which fields of a form the user has already worked on. A required field is only called out as
 * missing once it was touched; the submit button stays disabled while anything is invalid.
 */
export function useTouched<K extends string>(): { touched: (field: K) => boolean; touch: (field: K) => void } {
  const [fields, setFields] = useState<ReadonlySet<K>>(() => new Set());
  const touch = useCallback((field: K) => setFields((current) => (current.has(field) ? current : new Set(current).add(field))), []);
  const touched = useCallback((field: K) => fields.has(field), [fields]);
  return { touched, touch };
}
