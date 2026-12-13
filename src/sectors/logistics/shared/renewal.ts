/**
 * Rules of renewing a vehicle or driver document, shared by every screen that
 * offers "Renew" (the compliance register, the vehicle file, the drivers
 * registry) so the form opens with the same proposal everywhere.
 */
import { addMonths } from '@/core/date';
import type { ISODate, Lang } from '@/core/types';
import type { ComplianceDocType, ComplianceItem, Driver, DriverDocumentType, Vehicle, VehicleDocument } from '@/sectors/logistics/data';

/** The document a renewal form works on: a row of the compliance register, or one built from a vehicle or driver record. */
export interface RenewalTarget {
  ownerKind: 'vehicle' | 'driver';
  ownerId: string;
  /** Fleet number or staff number. */
  ownerCode: string;
  /** Vehicle make and model, or the driver's name. */
  ownerName_ar: string;
  ownerName_en: string;
  /** Vehicle plate (empty for a driver). */
  plate_ar: string;
  plate_en: string;
  docType: ComplianceDocType;
  /** Vehicle document id; `null` for driver documents. */
  docId: string | null;
  number: string;
  /** `null` when the document is not on record yet (a driver without a port pass). */
  expiryDate: ISODate | null;
}

/** A row of the compliance register is already a renewal target. */
export const complianceRenewalTarget = (item: ComplianceItem): RenewalTarget => item;

/** One of a vehicle's documents as a renewal target. */
export function vehicleRenewalTarget(vehicle: Vehicle, document: VehicleDocument): RenewalTarget {
  return {
    ownerKind: 'vehicle',
    ownerId: vehicle.id,
    ownerCode: vehicle.code,
    ownerName_ar: vehicle.name_ar,
    ownerName_en: vehicle.name_en,
    plate_ar: vehicle.plate_ar,
    plate_en: vehicle.plate_en,
    docType: document.type,
    docId: document.id,
    number: document.number,
    expiryDate: document.expiryDate,
  };
}

/** The number and expiry a driver currently holds for a document type. */
export function driverDocumentOf(driver: Driver, type: DriverDocumentType): { number: string; expiry: ISODate | null } {
  if (type === 'driving_license') return { number: driver.licenseNo, expiry: driver.licenseExpiry };
  if (type === 'id_card') return { number: driver.idCardNo, expiry: driver.idCardExpiry };
  return { number: '', expiry: driver.portPassExpiry };
}

/** One of a driver's documents (licence, ID or resident card, port pass) as a renewal target. */
export function driverRenewalTarget(driver: Driver, type: DriverDocumentType): RenewalTarget {
  const current = driverDocumentOf(driver, type);
  return {
    ownerKind: 'driver',
    ownerId: driver.id,
    ownerCode: driver.code,
    ownerName_ar: driver.name_ar,
    ownerName_en: driver.name_en,
    plate_ar: '',
    plate_en: '',
    docType: type,
    docId: null,
    number: current.number,
    expiryDate: current.expiry,
  };
}

/** The fields of the renew form. */
export interface RenewalDraft {
  number: string;
  issueDate: ISODate | '';
  expiryDate: ISODate | '';
}

/**
 * One year after a date — the usual validity of a Mulkiya, an insurance policy
 * or a pass, which run to the same day of the following year. (29 February
 * runs to 28 February.)
 */
export function oneYearFrom(date: ISODate): ISODate {
  return addMonths(date, 12);
}

/**
 * A renewal as it usually goes: the same number, issued where the old validity
 * ends (or today, when it has lapsed or was never recorded) and valid for a year.
 */
export function defaultRenewal(item: { number: string; expiryDate: ISODate | null }, today: ISODate): RenewalDraft {
  const issueDate = item.expiryDate === null || item.expiryDate < today ? today : item.expiryDate;
  return { number: item.number, issueDate, expiryDate: oneYearFrom(issueDate) };
}

/** Does this document carry a number / an issue date in the data layer? */
export function renewalFields(item: Pick<RenewalTarget, 'ownerKind' | 'docType'>): { number: boolean; numberRequired: boolean; issueDate: boolean } {
  if (item.ownerKind === 'vehicle') return { number: true, numberRequired: true, issueDate: true };
  return { number: item.docType !== 'port_pass', numberRequired: item.docType === 'driving_license', issueDate: false };
}

export interface RenewalProblems {
  number?: 'number_required' | 'license_required';
  issueDate?: 'required';
  expiryDate?: 'required';
  dates?: 'invalid_dates';
}

/** What is wrong with a renewal before it is sent to the store (the store re-checks). */
export function renewalProblems(item: Pick<RenewalTarget, 'ownerKind' | 'docType'>, draft: RenewalDraft): RenewalProblems {
  const fields = renewalFields(item);
  const problems: RenewalProblems = {};
  if (fields.numberRequired && draft.number.trim() === '') problems.number = item.ownerKind === 'driver' ? 'license_required' : 'number_required';
  if (fields.issueDate && draft.issueDate === '') problems.issueDate = 'required';
  if (draft.expiryDate === '') problems.expiryDate = 'required';
  if (fields.issueDate && draft.issueDate !== '' && draft.expiryDate !== '' && draft.issueDate > draft.expiryDate) problems.dates = 'invalid_dates';
  return problems;
}

/** Names that keep their capital inside an English sentence: places, the Mulkiya, "ID". */
const PROPER_START = /^(Mulkiya|Sohar|Duqm|Salalah|ID)\b/;

/**
 * A document name as it reads after a verb: "Renew driving licence",
 * "Record port entry pass", but "Renew Mulkiya (vehicle registration)" and
 * "Renew Sohar Port gate pass". Arabic has no capitals and is returned as it is.
 */
export function documentInSentence(label: string, lang: Lang): string {
  if (lang !== 'en' || PROPER_START.test(label)) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}
