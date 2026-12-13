/** Rules added while the logistics screens were integrated. */
import { beforeEach, describe, expect, it } from 'vitest';
import { daysFromToday } from '@/core/date';
import { assignmentCandidates, getLogistics } from '..';
import { book, makeClient, makeDriver, makeTruck, resetAll, validDocs } from './helpers';

beforeEach(resetAll);

describe('assignmentCandidates order', () => {
  it('offers a clean pick before one that needs the manager, and the blocked ones last', () => {
    const client = makeClient();
    // Sur → Sohar ends at a port: the truck needs the Sohar gate pass, and a driver's lapsed port pass counts.
    const noPass = makeTruck();
    const withPass = makeTruck({
      documents: validDocs([{ type: 'gate_pass_sohar', number: 'SIP-1', issueDate: daysFromToday(-30), expiryDate: daysFromToday(300) }]),
    });
    const expired = makeTruck({
      documents: [
        { type: 'mulkiya', number: 'MK', issueDate: daysFromToday(-400), expiryDate: daysFromToday(-3) },
        { type: 'insurance', number: 'INS', issueDate: daysFromToday(-100), expiryDate: daysFromToday(200) },
      ],
    });
    const lapsedPass = makeDriver({ portPassExpiry: daysFromToday(-5) });
    const ready = makeDriver();
    const lapsedLicence = makeDriver({ licenseExpiry: daysFromToday(-1) });
    const trip = book(client.id, { originId: 'sur', destinationId: 'sohar' });

    const candidates = assignmentCandidates(getLogistics(), trip);
    expect(candidates.trucks.map((candidate) => candidate.record.id)).toEqual([withPass.id, noPass.id, expired.id]);
    expect(candidates.trucks.map((candidate) => candidate.issues.map((issue) => issue.code))).toEqual([[], ['gate_pass_missing'], expect.arrayContaining(['mulkiya_expired'])]);
    expect(candidates.trucks.map((candidate) => candidate.blocked)).toEqual([false, false, true]);
    expect(candidates.drivers.map((candidate) => candidate.record.id)).toEqual([ready.id, lapsedPass.id, lapsedLicence.id]);
    expect(candidates.drivers.map((candidate) => candidate.issues.map((issue) => issue.code))).toEqual([[], ['driver_port_pass_expired'], ['license_expired']]);
  });
});
