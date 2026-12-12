/** Input validators shared by the business rules and the pure pricing functions (internal). */
import type { Baisa, ISODate } from '@/core/types';

/** A non-negative integer number of baisa. */
export const isMoney = (value: unknown): value is Baisa =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** A positive finite quantity. */
export const isQty = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** A percentage between 0 and 100. */
export const isPct = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;

/** A real calendar date written `YYYY-MM-DD`. */
export const isDate = (value: unknown): value is ISODate => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  // `2026-02-30` parses (as 2 March) — a real date reads back unchanged.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export const clean = (value: string | undefined | null): string => (value ?? '').trim();
