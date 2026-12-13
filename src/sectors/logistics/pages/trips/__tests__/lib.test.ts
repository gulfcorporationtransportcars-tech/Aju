import { afterEach, describe, expect, it } from 'vitest';
import { toOmanDate } from '@/core/date';
import { seedLogisticsData, type Trip } from '@/sectors/logistics/data';
import { clearDraft, readDraft, tripDraftKey, writeDraft } from '../draft';
import {
  activeFilterCount,
  buildTripRows,
  filterTripRows,
  formatQuantity,
  lastEnteredAt,
  lastPipelineStatus,
  NO_FILTERS,
  placeName,
  roundUpMinutes,
  shortPlaceName,
} from '../lib';

const NOW = Date.parse('2026-12-13T08:00:00.000Z');
const data = seedLogisticsData(NOW);
const rows = buildTripRows(data);

describe('places', () => {
  it('drops the bracketed qualifier of a corridor node', () => {
    expect(shortPlaceName('Muscat (Rusayl logistics)')).toBe('Muscat');
    expect(shortPlaceName('مسقط (الرسيل اللوجستية)')).toBe('مسقط');
    expect(shortPlaceName('Sohar Port & Freezone')).toBe('Sohar Port & Freezone');
    expect(shortPlaceName('(only brackets)')).toBe('(only brackets)');
  });

  it('names a node in either language and falls back to the id', () => {
    expect(placeName('sur', 'en')).toBe('Sur');
    expect(placeName('sur', 'ar')).toBe('صور');
    expect(placeName('muscat', 'en', true)).toBe('Muscat');
    expect(placeName('atlantis', 'en')).toBe('atlantis');
    expect(placeName(null, 'en')).toBe('');
  });
});

describe('times', () => {
  it('rounds an instant up to the next step', () => {
    const base = Date.parse('2026-12-13T08:01:00.000Z');
    expect(new Date(roundUpMinutes(base, 15)).toISOString()).toBe('2026-12-13T08:15:00.000Z');
    expect(new Date(roundUpMinutes(Date.parse('2026-12-13T08:15:00.000Z'), 15)).toISOString()).toBe('2026-12-13T08:15:00.000Z');
  });
});

describe('new-shipment draft', () => {
  interface Form {
    clientId: string | null;
    pickupAt: string;
  }
  const isForm = (value: unknown): value is Form => !!value && typeof value === 'object' && 'clientId' in value && typeof (value as Form).pickupAt === 'string';
  const key = tripDraftKey('usr_dispatcher');
  afterEach(() => clearDraft(key));

  it('is kept per person and comes back as it was saved', () => {
    expect(key).toBe('darwas:v1:logistics:trip-draft:usr_dispatcher');
    expect(tripDraftKey(null)).toBeNull();
    expect(readDraft(key, isForm)).toBeNull();
    writeDraft(key, { clientId: 'cli_1', pickupAt: '2026-12-13T05:00:00.000Z' }, NOW);
    expect(readDraft(key, isForm)).toEqual({ state: { clientId: 'cli_1', pickupAt: '2026-12-13T05:00:00.000Z' }, savedAt: new Date(NOW).toISOString() });
    // Another person in the same window has a draft of their own.
    expect(readDraft(tripDraftKey('usr_manager'), isForm)).toBeNull();
    clearDraft(key);
    expect(readDraft(key, isForm)).toBeNull();
  });

  it('ignores a damaged draft, one of another shape and one of an older version', () => {
    sessionStorage.setItem(key!, '{not json');
    expect(readDraft(key, isForm)).toBeNull();
    sessionStorage.setItem(key!, JSON.stringify({ v: 1, savedAt: new Date(NOW).toISOString(), state: { pickupDate: '2026-12-13' } }));
    expect(readDraft(key, isForm)).toBeNull();
    sessionStorage.setItem(key!, JSON.stringify({ v: 0, savedAt: new Date(NOW).toISOString(), state: { clientId: null, pickupAt: '' } }));
    expect(readDraft(key, isForm)).toBeNull();
  });
});

describe('trip rows and filters', () => {
  it('joins every trip to its client and places', () => {
    expect(rows).toHaveLength(data.trips.length);
    for (const row of rows) {
      expect(row.client?.id).toBe(row.trip.clientId);
      expect(row.origin?.id).toBe(row.trip.originId);
      expect(row.searchText).toContain(row.trip.waybillNo);
    }
  });

  it('applies no filter when none is set', () => {
    expect(filterTripRows(rows, NO_FILTERS, NOW)).toHaveLength(rows.length);
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
  });

  it('filters by status, and leaves the status to the board when asked', () => {
    const booked = filterTripRows(rows, { ...NO_FILTERS, status: 'booked' }, NOW);
    expect(booked.length).toBeGreaterThan(0);
    expect(booked.every((row) => row.trip.status === 'booked')).toBe(true);
    expect(filterTripRows(rows, { ...NO_FILTERS, status: 'booked' }, NOW, { ignoreStatus: true })).toHaveLength(rows.length);
  });

  it('filters by client, origin, destination and pickup date range', () => {
    const sample = rows[0]!.trip;
    const byClient = filterTripRows(rows, { ...NO_FILTERS, clientId: sample.clientId }, NOW);
    expect(byClient.every((row) => row.trip.clientId === sample.clientId)).toBe(true);
    const byRoute = filterTripRows(rows, { ...NO_FILTERS, originId: sample.originId, destinationId: sample.destinationId }, NOW);
    expect(byRoute.length).toBeGreaterThan(0);
    expect(byRoute.every((row) => row.trip.originId === sample.originId && row.trip.destinationId === sample.destinationId)).toBe(true);
    const day = toOmanDate(sample.pickupAt);
    const onDay = filterTripRows(rows, { ...NO_FILTERS, from: day, to: day }, NOW);
    expect(onDay.some((row) => row.trip.id === sample.id)).toBe(true);
    expect(onDay.every((row) => toOmanDate(row.trip.pickupAt) === day)).toBe(true);
    expect(activeFilterCount({ ...NO_FILTERS, clientId: 'x', from: day, delayedOnly: true })).toBe(3);
  });

  it('searches waybill numbers, plates and names in both languages', () => {
    const withTruck = rows.find((row) => row.truck && row.driver)!;
    expect(filterTripRows(rows, { ...NO_FILTERS, q: withTruck.trip.waybillNo }, NOW).map((row) => row.trip.id)).toEqual([withTruck.trip.id]);
    expect(filterTripRows(rows, { ...NO_FILTERS, q: withTruck.truck!.plate_en }, NOW).some((row) => row.trip.id === withTruck.trip.id)).toBe(true);
    expect(filterTripRows(rows, { ...NO_FILTERS, q: withTruck.driver!.name_ar }, NOW).some((row) => row.trip.id === withTruck.trip.id)).toBe(true);
    expect(filterTripRows(rows, { ...NO_FILTERS, q: 'no such waybill anywhere' }, NOW)).toHaveLength(0);
  });

  it('keeps only open trips past their promised time when asked for delayed ones', () => {
    const delayed = filterTripRows(rows, { ...NO_FILTERS, delayedOnly: true }, NOW);
    expect(delayed.every((row) => row.trip.status !== 'delivered' && row.trip.status !== 'cancelled' && Date.parse(row.trip.promisedDeliveryAt) < NOW)).toBe(true);
    const farFuture = NOW + 365 * 24 * 3600 * 1000;
    const open = rows.filter((row) => ['booked', 'dispatched', 'in_transit', 'at_checkpoint'].includes(row.trip.status));
    expect(filterTripRows(rows, { ...NO_FILTERS, delayedOnly: true }, farFuture)).toHaveLength(open.length);
  });
});

describe('status history', () => {
  const base = data.trips[0]!;
  const event = (status: Trip['status'], at: string) => ({ status, at, by: 'LG-1002', note_ar: '', note_en: '', locationId: null });
  const trip: Trip = {
    ...base,
    status: 'cancelled',
    statusHistory: [
      event('booked', '2026-12-10T05:00:00.000Z'),
      event('dispatched', '2026-12-10T06:00:00.000Z'),
      event('in_transit', '2026-12-10T07:00:00.000Z'),
      event('at_checkpoint', '2026-12-10T09:00:00.000Z'),
      event('in_transit', '2026-12-10T10:00:00.000Z'),
      event('cancelled', '2026-12-10T11:00:00.000Z'),
    ],
  };

  it('reports when each status was last entered', () => {
    expect(lastEnteredAt(trip)).toMatchObject({
      booked: '2026-12-10T05:00:00.000Z',
      in_transit: '2026-12-10T10:00:00.000Z',
      at_checkpoint: '2026-12-10T09:00:00.000Z',
    });
  });

  it('shows how far a cancelled trip got', () => {
    expect(lastPipelineStatus(trip)).toBe('in_transit');
    expect(lastPipelineStatus({ ...trip, status: 'delivered' })).toBe('delivered');
    expect(lastPipelineStatus({ ...trip, statusHistory: [event('cancelled', '2026-12-10T11:00:00.000Z')] })).toBe('booked');
  });
});

describe('formatQuantity', () => {
  it('prints up to two decimals without trailing zeros', () => {
    expect(formatQuantity(24)).toBe('24');
    expect(formatQuantity(7.5)).toBe('7.5');
    expect(formatQuantity(12.345)).toBe('12.35');
    expect(formatQuantity(1055, 1)).toBe('1,055');
  });
});
