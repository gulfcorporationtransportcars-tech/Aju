/**
 * Letterhead content shared by the A4 sheet and the thermal receipt — always
 * read from `@/core/company`, never typed into a document.
 */
import { BRANCHES, COMPANY, HQ_BRANCH_ID, getBranch, type Branch } from '@/core/company';
import { common } from '@/core/i18n/common';
import type { BiText } from './Bi';

/** Bilingual labels printed on every document. */
export const DOC_LABELS = {
  cr: common.crNo,
  tin: common.tinNo,
  licence: { en: 'Municipal licence', ar: 'ترخيص البلدية' },
  tel: { en: 'Tel', ar: 'هاتف' },
} as const satisfies Record<string, BiText>;

export interface Letterhead {
  branch: Branch;
  isHeadOffice: boolean;
  name: BiText;
  legalType: BiText;
  /** Branch name — only for documents issued by a branch other than the head office. */
  branchName?: BiText;
  /** Street address of the issuing branch, country included. */
  address: BiText;
  /** Company postal address: P.O. Box and postal code. */
  postal: BiText;
  cr: string;
  tin: string;
  /** Municipal licence of the issuing branch, when it holds one. */
  licence?: string;
  phone: string;
  email: string;
}

/** The branch a document is issued from; unknown ids fall back to the head office. */
export function resolveBranch(branchId?: string): Branch {
  return (branchId ? getBranch(branchId) : undefined) ?? getBranch(HQ_BRANCH_ID) ?? BRANCHES[0]!;
}

export function letterheadFor(branchId?: string): Letterhead {
  const branch = resolveBranch(branchId);
  const isHeadOffice = branch.isHeadOffice === true;
  const { hq } = COMPANY;
  return {
    branch,
    isHeadOffice,
    name: { en: COMPANY.name_en, ar: COMPANY.name_ar },
    legalType: { en: COMPANY.legalType_en, ar: COMPANY.legalType_ar },
    branchName: isHeadOffice ? undefined : { en: branch.name_en, ar: branch.name_ar },
    address: isHeadOffice
      ? { en: hq.address_en, ar: hq.address_ar }
      : { en: `${branch.address_en}, ${COMPANY.country_en}`, ar: `${branch.address_ar}، ${COMPANY.country_ar}` },
    postal: {
      en: `P.O. Box ${hq.poBox}, P.C. ${hq.postalCode}`,
      ar: `ص.ب ${hq.poBox}، الرمز البريدي ${hq.postalCode}`,
    },
    cr: COMPANY.cr,
    tin: COMPANY.tin,
    licence: branch.license,
    phone: COMPANY.phone,
    email: COMPANY.email,
  };
}
