import { beforeEach, describe, expect, it } from 'vitest';
import { useAudit } from '@/core/audit';
import { DEMO_ACCOUNTS } from '@/core/auth';
import { assignTrip, dispatchTrip } from '..';
import { auditCount, book, must, resetAll, signIn, tripById, vehicleById, world } from './helpers';

beforeEach(resetAll);

const pinOf = (employeeId: string): string => {
  const pin = DEMO_ACCOUNTS.find((account) => account.employeeId === employeeId)?.pin;
  if (!pin) throw new Error(`no approval PIN for ${employeeId}`);
  return pin;
};

/** A booked Muscat → Sohar Port trip on a truck without the Sohar gate pass: only an overridable issue remains. */
function portTrip() {
  const w = world();
  const trip = book(w.client.id, { originId: 'muscat', destinationId: 'sohar' });
  must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
  return { w, trip };
}

describe('dispatch override approved with a manager PIN', () => {
  it('lets a dispatcher dispatch when the logistics manager keys in the approval PIN, and records the manager', () => {
    const { w, trip } = portTrip();
    signIn('dispatcher');
    const before = auditCount();
    const dispatched = must(dispatchTrip(trip.id, { override: true, managerPin: pinOf('LG-1001'), note: 'Day pass arranged' }));
    expect(dispatched.status).toBe('dispatched');
    expect(dispatched.dispatchOverride).toMatchObject({ by: 'LG-1001', issues: ['gate_pass_missing'] });
    expect(dispatched.updatedBy).toBe('LG-1002');
    expect(vehicleById(w.truck.id).status).toBe('on_trip');
    expect(auditCount()).toBe(before + 1);
    const entry = useAudit.getState().entries.at(-1);
    expect(entry).toMatchObject({ action: 'approve', entityId: trip.waybillNo });
    expect(entry?.meta).toMatchObject({ override: true, approvedBy: 'LG-1001' });
  });

  it('accepts the group owner’s PIN as well', () => {
    const { trip } = portTrip();
    signIn('dispatcher');
    expect(must(dispatchTrip(trip.id, { override: true, managerPin: pinOf('DH-0001') })).dispatchOverride?.by).toBe('DH-0001');
  });

  it('refuses a wrong, malformed or missing PIN and changes nothing', () => {
    const { w, trip } = portTrip();
    signIn('dispatcher');
    const before = auditCount();
    for (const managerPin of ['0000', '12', 'abcd', '']) {
      expect(dispatchTrip(trip.id, { override: true, managerPin })).toEqual({ ok: false, error: 'override_forbidden' });
    }
    expect(dispatchTrip(trip.id, { override: true })).toEqual({ ok: false, error: 'override_forbidden' });
    expect(dispatchTrip(trip.id, { override: true, managerPin: 1313 as unknown as string })).toEqual({ ok: false, error: 'override_forbidden' });
    expect(tripById(trip.id).status).toBe('booked');
    expect(vehicleById(w.truck.id).status).toBe('available');
    expect(auditCount()).toBe(before);
  });

  it('does not take the PIN of a manager of another department', () => {
    const { trip } = portTrip();
    signIn('dispatcher');
    const other = DEMO_ACCOUNTS.find((account) => account.role === 'construction_manager')?.pin;
    expect(other).toBeTruthy();
    expect(dispatchTrip(trip.id, { override: true, managerPin: other })).toEqual({ ok: false, error: 'override_forbidden' });
  });

  it('a PIN without the override flag, or against a blocking issue, does not dispatch', () => {
    const { trip } = portTrip();
    // A second trip to the port that is also too heavy for its truck: the gate pass can be waived, the weight cannot.
    const w = world();
    const heavy = book(w.client.id, { originId: 'muscat', destinationId: 'sohar', cargo: { description_en: 'Steel', type: 'steel', weightTons: 40 } });
    must(assignTrip(heavy.id, { truckId: w.truck.id, driverId: w.driver.id }));

    signIn('dispatcher');
    expect(dispatchTrip(trip.id, { managerPin: pinOf('LG-1001') })).toEqual({ ok: false, error: 'gate_pass_missing' });
    expect(dispatchTrip(heavy.id, { override: true, managerPin: pinOf('LG-1001') })).toEqual({ ok: false, error: 'overweight' });
    expect(tripById(trip.id).status).toBe('booked');
    expect(tripById(heavy.id).status).toBe('booked');
  });

  it('a role that may not dispatch stays forbidden even with a valid PIN', () => {
    const { trip } = portTrip();
    signIn('fleet_supervisor');
    expect(dispatchTrip(trip.id, { override: true, managerPin: pinOf('LG-1001') })).toEqual({ ok: false, error: 'forbidden' });
  });

  it('the signed-in manager still overrides without a PIN and is recorded as the approver', () => {
    const { trip } = portTrip();
    expect(must(dispatchTrip(trip.id, { override: true })).dispatchOverride?.by).toBe('LG-1001');
  });
});
