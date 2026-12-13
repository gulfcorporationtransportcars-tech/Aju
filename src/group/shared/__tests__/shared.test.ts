import { describe, expect, it } from 'vitest';
import { splitDocText } from '../DocText';
import { formatAmount } from '@/core/money';
import { countText, POSTING_COUNT } from '../count';
import { commaJoin, formatRate, formatRatePct, formatSigned, MINUS_SIGN, ratePctInText } from '../format';
import { WORKSPACE_CHART_COLOR } from '../chartColors';

describe('document numbers and dates inside free text', () => {
  const tokens = (text: string) => splitDocText(text).filter((part) => part.token).map((part) => part.text);

  it('marks document numbers, codes and ISO dates, and nothing else', () => {
    expect(tokens('تجديد تأمين المركبة 9056 م ر حتى 2027-09-20')).toEqual(['2027-09-20']);
    expect(tokens('إلغاء 1 × بطاطس مقلية من الطلب ORD-2026-59251 (0.800 ر.ع.)')).toEqual(['ORD-2026-59251']);
    expect(tokens('Approved requisition MR-2026-00072 for project PRJ-2026-004 by LG-1002')).toEqual(['MR-2026-00072', 'PRJ-2026-004', 'LG-1002']);
    expect(tokens('Folded 12 postings dated before 2026-12-01 into 3 daily summaries')).toEqual(['2026-12-01']);
    expect(tokens('Diesel 181.1 L for 8142 LS')).toEqual([]);
    expect(tokens('Cash drop of OMR 40.000 — drop to the safe')).toEqual([]);
  });

  it('gives the text back whole, in order', () => {
    const text = 'استلام 4 أصناف (فاتورة BD-77391): 85.365 ر.ع.';
    expect(splitDocText(text).map((part) => part.text).join('')).toBe(text);
    expect(splitDocText('')).toEqual([]);
  });
});

describe('shared wording', () => {
  it('writes a VAT rate the same way everywhere', () => {
    expect(formatRate(5)).toBe('5');
    expect(formatRatePct(7.5)).toBe('7.5%');
    expect(formatRatePct(12.25)).toBe('12.25%');
    expect(formatRatePct(0)).toBe('0%');
  });

  it('keeps a rate whole and left to right inside an Arabic sentence', () => {
    expect(ratePctInText(5)).toBe('\u20665%\u2069');
    expect(ratePctInText(7.5)).toBe('\u20667.5%\u2069');
  });

  it('signs a change with the minus of the money formatter', () => {
    expect(MINUS_SIGN).toBe(formatAmount(-1_000).charAt(0));
    expect(formatSigned(15.94)).toBe('+15.9');
    expect(formatSigned(-3.46)).toBe(`${MINUS_SIGN}3.5`);
    expect(formatSigned(-0.04)).toBe('0.0');
    expect(formatSigned(0.3, 1)).toBe('+0.3');
  });

  it('counts postings with the Arabic agreement of the number', () => {
    expect(countText(1_273, POSTING_COUNT, 'en')).toBe('1,273 postings');
    expect(countText(1, POSTING_COUNT, 'en')).toBe('1 posting');
    expect(countText(1_273, POSTING_COUNT, 'ar')).toBe('1,273 قيداً');
    expect(countText(583, POSTING_COUNT, 'ar')).toBe('583 قيداً');
    expect(countText(7, POSTING_COUNT, 'ar')).toBe('7 قيود');
    expect(countText(1_203, POSTING_COUNT, 'ar')).toBe('1,203 قيود');
    expect(countText(1_200, POSTING_COUNT, 'ar')).toBe('1,200 قيد');
    expect(countText(2, POSTING_COUNT, 'ar')).toBe('قيدين');
  });

  it('joins phrases with the comma of the language', () => {
    expect(commaJoin('en', 'FY 2026', 'Group total')).toBe('FY 2026, Group total');
    expect(commaJoin('ar', 'السنة المالية 2026', 'إجمالي المجموعة')).toBe('السنة المالية 2026، إجمالي المجموعة');
    expect(commaJoin('ar', 'واحد', '')).toBe('واحد');
  });

  it('gives every workspace its own chart colour', () => {
    expect(new Set(Object.values(WORKSPACE_CHART_COLOR)).size).toBe(4);
    expect([WORKSPACE_CHART_COLOR.logistics, WORKSPACE_CHART_COLOR.construction, WORKSPACE_CHART_COLOR.restaurant]).toEqual([1, 2, 3]);
  });
});
