import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bilingualText } from '../messages';
import { freeTextFields, patchFreeText } from '../actions/shared';

describe('free text in one or both languages (contact names, notes)', () => {
  it('keeps the plain text and each language given', () => {
    expect(freeTextFields('contactName', undefined, ' حمد ', 'Hamad')).toEqual({ contactName: 'حمد', contactName_ar: 'حمد', contactName_en: 'Hamad' });
    expect(freeTextFields('contactName', '', '', 'Hamad')).toEqual({ contactName: 'Hamad', contactName_en: 'Hamad' });
    expect(freeTextFields('contactName', ' Hamad ')).toEqual({ contactName: 'Hamad' });
    expect(freeTextFields('contactName', '  ', '', '')).toEqual({});
  });

  it('a patch replaces the value and its twins; an untouched field stays', () => {
    const record: Record<string, unknown> = { contactName: 'حمد', contactName_ar: 'حمد', contactName_en: 'Hamad' };
    patchFreeText(record, 'contactName', { phone: '1' });
    expect(record).toMatchObject({ contactName_en: 'Hamad' });
    patchFreeText(record, 'contactName', { contactName: 'Salim' });
    expect(record).toEqual({ contactName: 'Salim' });
    patchFreeText(record, 'contactName', { contactName: '', contactName_ar: '', contactName_en: '' });
    expect(record).toEqual({});
  });

  it('reads the reader’s language, then the other, then the plain text', () => {
    const both = { contactName: 'حمد', contactName_ar: 'حمد', contactName_en: 'Hamad' };
    expect(bilingualText(both, 'contactName', 'en')).toBe('Hamad');
    expect(bilingualText(both, 'contactName', 'ar')).toBe('حمد');
    expect(bilingualText({ contactName: 'Salim' }, 'contactName', 'ar')).toBe('Salim');
  });
});

describe('demo data: contacts, notes and reasons in both languages', () => {
  beforeEach(() => localStorage.clear());

  it('seeds every contact person, equipment-request note, requisition note and reason in both languages', async () => {
    vi.resetModules();
    const construction = await import('../index');
    const data = construction.getConstruction();
    const arabic = /[؀-ۿ]/;
    const bilingual = (record: object, field: string) => {
      const ar = bilingualText(record, field, 'ar');
      const en = bilingualText(record, field, 'en');
      expect(ar, `${field} (ar)`).toMatch(arabic);
      expect(en, `${field} (en)`).not.toMatch(arabic);
    };
    for (const project of data.projects) bilingual(project, 'clientContact');
    const parties = [...data.customers.filter((c) => c.contactName), ...data.suppliers, ...data.subcontractors];
    expect(parties.length).toBeGreaterThan(15);
    for (const party of parties) bilingual(party, 'contactName');
    const noted = data.equipmentAllocations.filter((a) => a.note);
    expect(noted.length).toBeGreaterThan(0);
    for (const allocation of noted) bilingual(allocation, 'note');
    const notedRequisitions = data.requisitions.filter((r) => r.note);
    expect(notedRequisitions.length).toBeGreaterThan(0);
    for (const requisition of notedRequisitions) bilingual(requisition, 'note');
    for (const requisition of data.requisitions.filter((r) => r.rejectionReason)) bilingual(requisition, 'rejectionReason');
    for (const variation of data.variations.filter((v) => v.rejectionReason)) bilingual(variation, 'rejectionReason');
  });

  it('a retention release stores no VAT and is marked as a release; certificates store the VAT rate', async () => {
    vi.resetModules();
    const construction = await import('../index');
    const payments = construction.getConstruction().subcontractPayments;
    const releases = payments.filter((p) => p.kind === 'retention_release');
    expect(releases.length).toBeGreaterThan(0);
    for (const release of releases) expect(release).toMatchObject({ gross: 0, retention: 0, vat: 0, vatRatePct: 0 });
    for (const certificate of payments.filter((p) => p.kind !== 'retention_release')) expect(certificate.vatRatePct).toBeTypeOf('number');
  });
});
