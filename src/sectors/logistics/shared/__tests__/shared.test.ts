/** What the logistics modules share: formatting, role lists and the rules of the one "Renew document" form. */
import { describe, expect, it } from 'vitest';
import { seedLogisticsData } from '@/sectors/logistics/data';
import {
  COST_ROLES,
  csvMoney,
  defaultRenewal,
  documentInSentence,
  driverDocumentOf,
  driverRenewalTarget,
  FINANCE_ROLES,
  formatQuantity,
  oneYearFrom,
  placeName,
  renewalFields,
  renewalProblems,
  shortPlaceName,
  vehicleRenewalTarget,
  wholeCode,
} from '..';

const data = seedLogisticsData(Date.parse('2026-12-13T08:00:00.000Z'));

describe('codes in plain-text messages', () => {
  it('keeps a waybill number whole and left to right, and reads back as the same number', () => {
    const code = wholeCode('WB-2026-02076');
    expect(code.startsWith('\u2066')).toBe(true);
    expect(code.endsWith('\u2069')).toBe(true);
    // No break opportunity after a hyphen: a word joiner follows each one.
    expect(code).not.toMatch(/-(?!\u2060)/);
    expect(code.replace(/[\u2060\u2066\u2069]/g, '')).toBe('WB-2026-02076');
  });
});

describe('formatting', () => {
  it('names corridor places in both languages, with and without the bracketed qualifier', () => {
    expect(placeName('muscat', 'en')).toBe('Muscat (Rusayl logistics)');
    expect(placeName('muscat', 'en', true)).toBe('Muscat');
    expect(placeName('sur', 'ar')).toBe('صور');
    expect(placeName('nowhere', 'en')).toBe('nowhere');
    expect(placeName(null, 'en')).toBe('');
    expect(shortPlaceName('Sohar Port & Freezone')).toBe('Sohar Port & Freezone');
  });

  it('writes quantities without trailing zeros and CSV money with three decimals', () => {
    expect(formatQuantity(24)).toBe('24');
    expect(formatQuantity(7.5)).toBe('7.5');
    expect(formatQuantity(12.345)).toBe('12.35');
    expect(formatQuantity(1055)).toBe('1,055');
    expect(csvMoney(1234500)).toBe('1234.500');
  });

  it('keeps revenue for the manager and the accountant, and fuel money for them and the fleet supervisor', () => {
    expect([...FINANCE_ROLES].sort()).toEqual(['logistics_accountant', 'logistics_manager']);
    expect([...COST_ROLES].sort()).toEqual(['fleet_supervisor', 'logistics_accountant', 'logistics_manager']);
  });
});

describe('renewing a document', () => {
  const truck = data.vehicles.find((vehicle) => vehicle.kind === 'truck')!;
  const driver = data.drivers.find((candidate) => candidate.portPassExpiry === null)!;

  it('builds the same target from a vehicle record as the compliance register shows', () => {
    const document = truck.documents[0]!;
    const target = vehicleRenewalTarget(truck, document);
    expect(target).toMatchObject({ ownerKind: 'vehicle', ownerId: truck.id, ownerCode: truck.code, docId: document.id, docType: document.type, number: document.number, expiryDate: document.expiryDate });
    expect(renewalFields(target)).toEqual({ number: true, numberRequired: true, issueDate: true });
  });

  it('reads a driver document, including a port pass that was never recorded', () => {
    expect(driverDocumentOf(driver, 'driving_license')).toEqual({ number: driver.licenseNo, expiry: driver.licenseExpiry });
    expect(driverDocumentOf(driver, 'port_pass')).toEqual({ number: '', expiry: null });
    const pass = driverRenewalTarget(driver, 'port_pass');
    expect(pass).toMatchObject({ ownerKind: 'driver', ownerId: driver.id, docId: null, expiryDate: null, plate_en: '' });
    expect(renewalFields(pass)).toEqual({ number: false, numberRequired: false, issueDate: false });
    // Nothing on record: the validity is proposed from today.
    expect(defaultRenewal(pass, '2026-12-13')).toEqual({ number: '', issueDate: '2026-12-13', expiryDate: '2027-12-13' });
    expect(renewalProblems(pass, { number: '', issueDate: '', expiryDate: '2027-12-13' })).toEqual({});
    expect(renewalProblems(pass, { number: '', issueDate: '', expiryDate: '' })).toEqual({ expiryDate: 'required' });
  });

  it('proposes the same one-year validity on every screen', () => {
    expect(oneYearFrom('2026-12-13')).toBe('2027-12-13');
    expect(defaultRenewal({ number: 'M-1', expiryDate: '2027-03-01' }, '2026-12-13')).toEqual({ number: 'M-1', issueDate: '2027-03-01', expiryDate: '2028-03-01' });
    expect(defaultRenewal({ number: 'M-1', expiryDate: '2026-12-01' }, '2026-12-13')).toEqual({ number: 'M-1', issueDate: '2026-12-13', expiryDate: '2027-12-13' });
    expect(renewalProblems(driverRenewalTarget(driver, 'driving_license'), { number: ' ', issueDate: '', expiryDate: '2027-01-01' })).toEqual({ number: 'license_required' });
  });

  it('writes a document name in sentence case after a verb, keeping proper names', () => {
    expect(documentInSentence('Driving licence', 'en')).toBe('driving licence');
    expect(documentInSentence('Port entry pass', 'en')).toBe('port entry pass');
    expect(documentInSentence('Mulkiya (vehicle registration)', 'en')).toBe('Mulkiya (vehicle registration)');
    expect(documentInSentence('Sohar Port gate pass', 'en')).toBe('Sohar Port gate pass');
    expect(documentInSentence('ID or resident card', 'en')).toBe('ID or resident card');
    expect(documentInSentence('رخصة السياقة', 'ar')).toBe('رخصة السياقة');
  });
});
