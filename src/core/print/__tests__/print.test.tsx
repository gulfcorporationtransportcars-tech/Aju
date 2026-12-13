import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { COMPANY, MUSCAT_BRANCH_ID } from '@/core/company';
import { computeTotals, formatAmount, omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  amountInWords,
  Bi,
  DocKeyValues,
  DocSection,
  DocTable,
  DocTotals,
  DocumentSheet,
  PaperFit,
  PrintPreview,
  printNow,
  QrCode,
  ThermalReceipt,
  ThermalReport,
  usePrint,
} from '@/core/print';
import { pageRuleFor, pageStyleFor } from '../session';

const MONEY = /^-?\d{1,3}(,\d{3})*\.\d{3}$/;

describe('amountInWords', () => {
  const cases: readonly [rials: number, en: string, ar: string][] = [
    [0, 'Zero Omani Rials only', 'فقط صفر ريال عُماني لا غير'],
    [0.001, 'One Baisa only', 'فقط بيسة واحدة لا غير'],
    [0.002, 'Two Baisa only', 'فقط بيستان لا غير'],
    [0.005, 'Five Baisa only', 'فقط خمس بيسات لا غير'],
    [0.008, 'Eight Baisa only', 'فقط ثماني بيسات لا غير'],
    [0.01, 'Ten Baisa only', 'فقط عشر بيسات لا غير'],
    [0.011, 'Eleven Baisa only', 'فقط إحدى عشرة بيسة لا غير'],
    [0.012, 'Twelve Baisa only', 'فقط اثنتا عشرة بيسة لا غير'],
    [0.021, 'Twenty-one Baisa only', 'فقط إحدى وعشرون بيسة لا غير'],
    [0.028, 'Twenty-eight Baisa only', 'فقط ثمانٍ وعشرون بيسة لا غير'],
    [0.1, 'One hundred Baisa only', 'فقط مئة بيسة لا غير'],
    [0.101, 'One hundred one Baisa only', 'فقط مئة بيسة وبيسة واحدة لا غير'],
    [0.108, 'One hundred eight Baisa only', 'فقط مئة وثماني بيسات لا غير'],
    [0.2, 'Two hundred Baisa only', 'فقط مئتا بيسة لا غير'],
    [0.999, 'Nine hundred ninety-nine Baisa only', 'فقط تسعمئة وتسع وتسعون بيسة لا غير'],
    [1, 'One Omani Rial only', 'فقط ريال عُماني واحد لا غير'],
    [2, 'Two Omani Rials only', 'فقط ريالان عُمانيان لا غير'],
    [3, 'Three Omani Rials only', 'فقط ثلاثة ريالات عُمانية لا غير'],
    [10, 'Ten Omani Rials only', 'فقط عشرة ريالات عُمانية لا غير'],
    [11, 'Eleven Omani Rials only', 'فقط أحد عشر ريالاً عُمانياً لا غير'],
    [11.5, 'Eleven Omani Rials and five hundred Baisa only', 'فقط أحد عشر ريالاً عُمانياً وخمسمئة بيسة لا غير'],
    [12, 'Twelve Omani Rials only', 'فقط اثنا عشر ريالاً عُمانياً لا غير'],
    [13, 'Thirteen Omani Rials only', 'فقط ثلاثة عشر ريالاً عُمانياً لا غير'],
    [20, 'Twenty Omani Rials only', 'فقط عشرون ريالاً عُمانياً لا غير'],
    [21, 'Twenty-one Omani Rials only', 'فقط واحد وعشرون ريالاً عُمانياً لا غير'],
    [22, 'Twenty-two Omani Rials only', 'فقط اثنان وعشرون ريالاً عُمانياً لا غير'],
    [99, 'Ninety-nine Omani Rials only', 'فقط تسعة وتسعون ريالاً عُمانياً لا غير'],
    [100, 'One hundred Omani Rials only', 'فقط مئة ريال عُماني لا غير'],
    [101, 'One hundred one Omani Rials only', 'فقط مئة ريال عُماني وريال واحد لا غير'],
    [102, 'One hundred two Omani Rials only', 'فقط مئة ريال عُماني وريالان لا غير'],
    [103, 'One hundred three Omani Rials only', 'فقط مئة وثلاثة ريالات عُمانية لا غير'],
    [111, 'One hundred eleven Omani Rials only', 'فقط مئة وأحد عشر ريالاً عُمانياً لا غير'],
    [200, 'Two hundred Omani Rials only', 'فقط مئتا ريال عُماني لا غير'],
    [300, 'Three hundred Omani Rials only', 'فقط ثلاثمئة ريال عُماني لا غير'],
    [1000, 'One thousand Omani Rials only', 'فقط ألف ريال عُماني لا غير'],
    [1001, 'One thousand one Omani Rials only', 'فقط ألف ريال عُماني وريال واحد لا غير'],
    [
      1234.5,
      'One thousand two hundred thirty-four Omani Rials and five hundred Baisa only',
      'فقط ألف ومئتان وأربعة وثلاثون ريالاً عُمانياً وخمسمئة بيسة لا غير',
    ],
    [
      1234.567,
      'One thousand two hundred thirty-four Omani Rials and five hundred sixty-seven Baisa only',
      'فقط ألف ومئتان وأربعة وثلاثون ريالاً عُمانياً وخمسمئة وسبع وستون بيسة لا غير',
    ],
    [2000, 'Two thousand Omani Rials only', 'فقط ألفا ريال عُماني لا غير'],
    [2500, 'Two thousand five hundred Omani Rials only', 'فقط ألفان وخمسمئة ريال عُماني لا غير'],
    [3000, 'Three thousand Omani Rials only', 'فقط ثلاثة آلاف ريال عُماني لا غير'],
    [10000, 'Ten thousand Omani Rials only', 'فقط عشرة آلاف ريال عُماني لا غير'],
    [11000, 'Eleven thousand Omani Rials only', 'فقط أحد عشر ألف ريال عُماني لا غير'],
    [11500, 'Eleven thousand five hundred Omani Rials only', 'فقط أحد عشر ألفاً وخمسمئة ريال عُماني لا غير'],
    [100000, 'One hundred thousand Omani Rials only', 'فقط مئة ألف ريال عُماني لا غير'],
    [101000, 'One hundred one thousand Omani Rials only', 'فقط مئة ألف وألف ريال عُماني لا غير'],
    [102000, 'One hundred two thousand Omani Rials only', 'فقط مئة ألف وألفا ريال عُماني لا غير'],
    [200000, 'Two hundred thousand Omani Rials only', 'فقط مئتا ألف ريال عُماني لا غير'],
    [1000000, 'One million Omani Rials only', 'فقط مليون ريال عُماني لا غير'],
    [2000000, 'Two million Omani Rials only', 'فقط مليونا ريال عُماني لا غير'],
    [3000000, 'Three million Omani Rials only', 'فقط ثلاثة ملايين ريال عُماني لا غير'],
    [11000000, 'Eleven million Omani Rials only', 'فقط أحد عشر مليون ريال عُماني لا غير'],
    [
      999999999.999,
      'Nine hundred ninety-nine million nine hundred ninety-nine thousand nine hundred ninety-nine Omani Rials and nine hundred ninety-nine Baisa only',
      'فقط تسعمئة وتسعة وتسعون مليوناً وتسعمئة وتسعة وتسعون ألفاً وتسعمئة وتسعة وتسعون ريالاً عُمانياً وتسعمئة وتسع وتسعون بيسة لا غير',
    ],
    [1000000000, 'One billion Omani Rials only', 'فقط مليار ريال عُماني لا غير'],
    // Pinned by the review (r3): every remaining number-grammar boundary.
    [0.003, 'Three Baisa only', 'فقط ثلاث بيسات لا غير'],
    [0.018, 'Eighteen Baisa only', 'فقط ثماني عشرة بيسة لا غير'],
    [0.02, 'Twenty Baisa only', 'فقط عشرون بيسة لا غير'],
    [0.022, 'Twenty-two Baisa only', 'فقط اثنتان وعشرون بيسة لا غير'],
    [0.102, 'One hundred two Baisa only', 'فقط مئة بيسة وبيستان لا غير'],
    [0.11, 'One hundred ten Baisa only', 'فقط مئة وعشر بيسات لا غير'],
    [0.111, 'One hundred eleven Baisa only', 'فقط مئة وإحدى عشرة بيسة لا غير'],
    [0.128, 'One hundred twenty-eight Baisa only', 'فقط مئة وثمانٍ وعشرون بيسة لا غير'],
    [0.202, 'Two hundred two Baisa only', 'فقط مئتا بيسة وبيستان لا غير'],
    [0.3, 'Three hundred Baisa only', 'فقط ثلاثمئة بيسة لا غير'],
    [0.803, 'Eight hundred three Baisa only', 'فقط ثمانمئة وثلاث بيسات لا غير'],
    [1.001, 'One Omani Rial and one Baisa only', 'فقط ريال عُماني واحد وبيسة واحدة لا غير'],
    [2.002, 'Two Omani Rials and two Baisa only', 'فقط ريالان عُمانيان وبيستان لا غير'],
    [8, 'Eight Omani Rials only', 'فقط ثمانية ريالات عُمانية لا غير'],
    [18, 'Eighteen Omani Rials only', 'فقط ثمانية عشر ريالاً عُمانياً لا غير'],
    [19, 'Nineteen Omani Rials only', 'فقط تسعة عشر ريالاً عُمانياً لا غير'],
    [30, 'Thirty Omani Rials only', 'فقط ثلاثون ريالاً عُمانياً لا غير'],
    [110, 'One hundred ten Omani Rials only', 'فقط مئة وعشرة ريالات عُمانية لا غير'],
    [112, 'One hundred twelve Omani Rials only', 'فقط مئة واثنا عشر ريالاً عُمانياً لا غير'],
    [121, 'One hundred twenty-one Omani Rials only', 'فقط مئة وواحد وعشرون ريالاً عُمانياً لا غير'],
    [201, 'Two hundred one Omani Rials only', 'فقط مئتا ريال عُماني وريال واحد لا غير'],
    [202, 'Two hundred two Omani Rials only', 'فقط مئتا ريال عُماني وريالان لا غير'],
    [203, 'Two hundred three Omani Rials only', 'فقط مئتان وثلاثة ريالات عُمانية لا غير'],
    [999, 'Nine hundred ninety-nine Omani Rials only', 'فقط تسعمئة وتسعة وتسعون ريالاً عُمانياً لا غير'],
    [1002, 'One thousand two Omani Rials only', 'فقط ألف ريال عُماني وريالان لا غير'],
    [1003, 'One thousand three Omani Rials only', 'فقط ألف وثلاثة ريالات عُمانية لا غير'],
    [1011, 'One thousand eleven Omani Rials only', 'فقط ألف وأحد عشر ريالاً عُمانياً لا غير'],
    [1100, 'One thousand one hundred Omani Rials only', 'فقط ألف ومئة ريال عُماني لا غير'],
    [1200, 'One thousand two hundred Omani Rials only', 'فقط ألف ومئتا ريال عُماني لا غير'],
    [2001, 'Two thousand one Omani Rials only', 'فقط ألفا ريال عُماني وريال واحد لا غير'],
    [2003, 'Two thousand three Omani Rials only', 'فقط ألفان وثلاثة ريالات عُمانية لا غير'],
    [8000, 'Eight thousand Omani Rials only', 'فقط ثمانية آلاف ريال عُماني لا غير'],
    [12000, 'Twelve thousand Omani Rials only', 'فقط اثنا عشر ألف ريال عُماني لا غير'],
    [21000, 'Twenty-one thousand Omani Rials only', 'فقط واحد وعشرون ألف ريال عُماني لا غير'],
    [99000, 'Ninety-nine thousand Omani Rials only', 'فقط تسعة وتسعون ألف ريال عُماني لا غير'],
    [100500, 'One hundred thousand five hundred Omani Rials only', 'فقط مئة ألف وخمسمئة ريال عُماني لا غير'],
    [103000, 'One hundred three thousand Omani Rials only', 'فقط مئة وثلاثة آلاف ريال عُماني لا غير'],
    [111000, 'One hundred eleven thousand Omani Rials only', 'فقط مئة وأحد عشر ألف ريال عُماني لا غير'],
    [300000, 'Three hundred thousand Omani Rials only', 'فقط ثلاثمئة ألف ريال عُماني لا غير'],
    [1000001, 'One million one Omani Rials only', 'فقط مليون ريال عُماني وريال واحد لا غير'],
    [1001000, 'One million one thousand Omani Rials only', 'فقط مليون وألف ريال عُماني لا غير'],
    [1002000, 'One million two thousand Omani Rials only', 'فقط مليون وألفا ريال عُماني لا غير'],
    [
      1250750.5,
      'One million two hundred fifty thousand seven hundred fifty Omani Rials and five hundred Baisa only',
      'فقط مليون ومئتان وخمسون ألفاً وسبعمئة وخمسون ريالاً عُمانياً وخمسمئة بيسة لا غير',
    ],
    [1500000, 'One million five hundred thousand Omani Rials only', 'فقط مليون وخمسمئة ألف ريال عُماني لا غير'],
    [2002002, 'Two million two thousand two Omani Rials only', 'فقط مليونان وألفا ريال عُماني وريالان لا غير'],
    [2250000, 'Two million two hundred fifty thousand Omani Rials only', 'فقط مليونان ومئتان وخمسون ألف ريال عُماني لا غير'],
    [10000000, 'Ten million Omani Rials only', 'فقط عشرة ملايين ريال عُماني لا غير'],
    [100000000, 'One hundred million Omani Rials only', 'فقط مئة مليون ريال عُماني لا غير'],
    [200000000, 'Two hundred million Omani Rials only', 'فقط مئتا مليون ريال عُماني لا غير'],
    [2000000000, 'Two billion Omani Rials only', 'فقط مليارا ريال عُماني لا غير'],
    [3000000000, 'Three billion Omani Rials only', 'فقط ثلاثة مليارات ريال عُماني لا غير'],
  ];

  it.each(cases)('spells %s rials in English', (rials, en) => {
    expect(amountInWords(omr(rials), 'en')).toBe(en);
  });

  it.each(cases)('spells %s rials in Arabic', (rials, _en, ar) => {
    expect(amountInWords(omr(rials), 'ar')).toBe(ar);
  });

  it('spells negative amounts (credit notes) with the same grammar', () => {
    const negatives: readonly [baisa: number, en: string, ar: string][] = [
      [-1, 'Minus one Baisa only', 'فقط سالب بيسة واحدة لا غير'],
      [-1000, 'Minus one Omani Rial only', 'فقط سالب ريال عُماني واحد لا غير'],
      [-2000, 'Minus two Omani Rials only', 'فقط سالب ريالان عُمانيان لا غير'],
      [-3500, 'Minus three Omani Rials and five hundred Baisa only', 'فقط سالب ثلاثة ريالات عُمانية وخمسمئة بيسة لا غير'],
      [-11250, 'Minus eleven Omani Rials and two hundred fifty Baisa only', 'فقط سالب أحد عشر ريالاً عُمانياً ومئتان وخمسون بيسة لا غير'],
      [
        -1234567,
        'Minus one thousand two hundred thirty-four Omani Rials and five hundred sixty-seven Baisa only',
        'فقط سالب ألف ومئتان وأربعة وثلاثون ريالاً عُمانياً وخمسمئة وسبع وستون بيسة لا غير',
      ],
    ];
    for (const [baisa, en, ar] of negatives) {
      expect(amountInWords(baisa, 'en')).toBe(en);
      expect(amountInWords(baisa, 'ar')).toBe(ar);
    }
    // A negative amount that rounds to nothing is zero, not "minus zero".
    expect(amountInWords(-0.4, 'en')).toBe('Zero Omani Rials only');
    expect(amountInWords(-0, 'ar')).toBe('فقط صفر ريال عُماني لا غير');
  });

  it('agrees with the figures for every amount: the words name the same rials and baisa', () => {
    // Re-read the English words back into a number and compare with the input, across the whole grammar range.
    const small: Record<string, number> = {
      zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
      eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
      twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    };
    const scales: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
    const read = (words: string): number => {
      let total = 0;
      let group = 0;
      for (const word of words.toLowerCase().split(/[\s-]+/).filter(Boolean)) {
        if (word in small) group += small[word]!;
        else if (word === 'hundred') group *= 100;
        else if (word in scales) {
          total += group * scales[word]!;
          group = 0;
        } else throw new Error(`unexpected word "${word}" in "${words}"`);
      }
      return total + group;
    };
    const parse = (sentence: string): number => {
      const match = /^(?:(.+?) Omani Rials?)?(?: and )?(?:(.+?) Baisa)? only$/.exec(sentence);
      if (!match) throw new Error(`unexpected sentence "${sentence}"`);
      return (match[1] ? read(match[1]) : 0) * 1000 + (match[2] ? read(match[2]) : 0);
    };
    const samples = [0, 1, 2, 9, 10, 11, 19, 20, 21, 99, 100, 101, 110, 111, 999, 1000, 1001, 1999, 2000, 10000, 10999, 11000, 99999, 100000, 100001];
    for (let baisa = 0; baisa < 3_000_000; baisa += 7919) samples.push(baisa);
    for (let exp = 3; exp <= 14; exp++) samples.push(10 ** exp, 10 ** exp - 1, 10 ** exp + 1, 2 * 10 ** exp, 3 * 10 ** exp + 2002, 11 * 10 ** exp);
    samples.push(999_999_999_999, 1_234_567_890_123);
    for (const baisa of samples) expect(parse(amountInWords(baisa, 'en'))).toBe(baisa);
  });

  it('builds every Arabic amount from the right number of counted nouns', () => {
    // Structural invariants of the tafqeet, checked over a wide sweep of amounts.
    const check = (baisa: number) => {
      const words = amountInWords(baisa, 'ar');
      const whole = Math.floor(baisa / 1000);
      const fraction = baisa % 1000;
      expect(words.startsWith('فقط ')).toBe(true);
      expect(words.endsWith(' لا غير')).toBe(true);
      // The rial noun appears when there are rials (or nothing at all); the baisa noun only with a fraction.
      expect(/ريال/.test(words)).toBe(whole > 0 || fraction === 0);
      expect(/بيس/.test(words)).toBe(fraction > 0);
      // 3–10 take the plural, 11–99 the accusative singular, round hundreds and above the plain singular.
      const tail = whole % 100;
      if (whole > 2 && tail >= 3 && tail <= 10) expect(words).toContain('ريالات عُمانية');
      if (tail >= 11) expect(words).toContain('ريالاً عُمانياً');
      if (whole > 0 && tail === 0) expect(words).toMatch(/ريال عُماني( و| لا غير)/);
      const baisaTail = fraction % 100;
      if (fraction > 2 && baisaTail >= 3 && baisaTail <= 10) expect(words).toContain('بيسات');
      if (baisaTail >= 11) expect(words).toMatch(/ بيسة لا غير$/);
      // Feminine numbers never count rials and masculine numbers never count baisa.
      expect(words).not.toMatch(/(ثلاث|أربع|خمس|ست|سبع|ثماني|تسع|عشر) ريالات/);
      expect(words).not.toMatch(/(ثلاثة|أربعة|خمسة|ستة|سبعة|ثمانية|تسعة|عشرة) بيسات/);
      expect(words).not.toMatch(/(واحد|اثنان) (ريال|بيس)/);
      expect(words).not.toMatch(/مئتان (ريال|بيسة|ألف|مليون)|ألفان ريال|مليونان ريال/);
    };
    for (let baisa = 1; baisa < 2_500_000; baisa += 1013) check(baisa);
    for (let rials = 0; rials <= 2200; rials++) check(rials * 1000);
    for (let fraction = 0; fraction < 1000; fraction++) check(5000 + fraction);
  });

  it('handles negative, fractional and non-finite input', () => {
    expect(amountInWords(-omr(100), 'en')).toBe('Minus one hundred Omani Rials only');
    expect(amountInWords(-omr(100), 'ar')).toBe('فقط سالب مئة ريال عُماني لا غير');
    expect(amountInWords(1234.4, 'en')).toBe('One Omani Rial and two hundred thirty-four Baisa only');
    expect(amountInWords(Number.NaN, 'ar')).toBe('فقط صفر ريال عُماني لا غير');
  });

  it('falls back to figures beyond the range of exact baisa', () => {
    expect(amountInWords(1e19, 'en')).toBe('OMR 10,000,000,000,000,000.000');
  });

  it('never produces doubled spaces or a dangling conjunction', () => {
    for (let baisa = 0; baisa < 250_000; baisa += 37) {
      for (const lang of ['en', 'ar'] as const) {
        const words = amountInWords(baisa, lang);
        expect(words).not.toMatch(/ {2}|^ | $| و |undefined/);
      }
    }
  });
});

describe('Bi and QrCode', () => {
  it('marks each language with its own direction', () => {
    render(<Bi en="Paid" ar="مدفوعة" />);
    expect(screen.getByText('Paid')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('مدفوعة')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('مدفوعة')).toHaveAttribute('lang', 'ar');
  });

  it('renders a dark-on-white SVG with a quiet zone and an accessible name', () => {
    render(<QrCode value="https://example.test/track/WB-1" title="Track WB-1" size={120} />);
    const svg = screen.getByRole('img', { name: 'Track WB-1' });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg).toHaveAttribute('width', '120');
    const paths = svg.querySelectorAll('path');
    expect(paths[0]).toHaveAttribute('fill', '#ffffff');
    expect(paths[1]).toHaveAttribute('fill', '#000000');
  });
});

describe('DocTotals', () => {
  const rowsOf = () =>
    screen.getAllByRole('row').map((row) => [
      within(row).getByRole('rowheader').textContent,
      within(row).getByRole('cell').textContent,
    ]);

  it('lists subtotal, discount, taxable amount, VAT and total from computeTotals, then the extra rows', () => {
    const totals = computeTotals([{ amount: omr(1000) }, { amount: omr(86.25) }], {
      vatEnabled: true,
      ratePct: 5,
      discount: omr(36.25),
    });
    render(
      <DocTotals
        totals={totals}
        extraRows={[
          { label: { en: 'Paid', ar: 'المدفوع' }, value: omr(500), negative: true },
          { label: { en: 'Balance due', ar: 'الرصيد المستحق' }, value: totals.total - omr(500), emphasis: true },
        ]}
      />,
    );
    expect(rowsOf()).toEqual([
      ['Subtotal المجموع الفرعي', '1,086.250'],
      ['Discount الخصم', '-36.250'],
      ['Taxable amount المبلغ الخاضع للضريبة', '1,050.000'],
      ['VAT 5% ضريبة القيمة المضافة \u20665%\u2069', '52.500'],
      ['Total (OMR) الإجمالي (ر.ع.)', '1,102.500'],
      ['Paid المدفوع', '-500.000'],
      ['Balance due الرصيد المستحق', '602.500'],
    ]);
    expect(screen.getByRole('row', { name: /Total \(OMR\)/ })).toHaveClass('doc-totals__row--total');
    expect(screen.getByRole('row', { name: /Balance due/ })).toHaveClass('doc-totals__row--emphasis');
  });

  it('leaves the tax rows out when VAT is switched off', () => {
    const totals = computeTotals([{ amount: omr(250) }], { vatEnabled: false, ratePct: 5 });
    render(<DocTotals totals={totals} totalLabel={{ en: 'Amount due', ar: 'المبلغ المستحق' }} />);
    expect(rowsOf()).toEqual([
      ['Subtotal المجموع الفرعي', '250.000'],
      ['Amount due المبلغ المستحق', '250.000'],
    ]);
  });

  it('shows the non-taxable part of a mixed document', () => {
    const totals = computeTotals([{ amount: omr(100) }, { amount: omr(40), vatable: false }], { vatEnabled: true, ratePct: 5 });
    render(<DocTotals totals={totals} />);
    expect(rowsOf()).toEqual([
      ['Subtotal المجموع الفرعي', '140.000'],
      ['Taxable amount المبلغ الخاضع للضريبة', '100.000'],
      ['Non-taxable amount المبلغ غير الخاضع للضريبة', '40.000'],
      ['VAT 5% ضريبة القيمة المضافة \u20665%\u2069', '5.000'],
      ['Total (OMR) الإجمالي (ر.ع.)', '145.000'],
    ]);
  });
});

describe('DocumentSheet', () => {
  const lines = [
    { id: 'a', name_en: 'Freight, Sohar to Sur', name_ar: 'نقل من صحار إلى صور', amount: omr(185) },
    { id: 'b', name_en: 'Loading labour', name_ar: 'عمالة التحميل', amount: omr(56) },
  ];
  const totals = computeTotals(lines, { vatEnabled: true, ratePct: 5 });

  const renderSheet = (branchId?: string) =>
    render(
      <DocumentSheet
        title={{ en: 'Tax Invoice', ar: 'فاتورة ضريبية' }}
        number="INV-2026-00042"
        status={{ en: 'Paid', ar: 'مدفوعة' }}
        branchId={branchId}
        meta={[{ label: { en: 'Invoice date', ar: 'تاريخ الفاتورة' }, value: '12/12/2026' }]}
        parties={[{ heading: { en: 'Bill to', ar: 'الفاتورة إلى' }, lines: ['Al Maha Trading LLC', 'Muscat'] }]}
        totals={<DocTotals totals={totals} />}
        amountInWords={totals.total}
        notes={{ en: 'Payment within 30 days.', ar: 'السداد خلال 30 يوماً.' }}
        signatures={[
          { en: 'Prepared by', ar: 'أعدّها' },
          { en: 'Received by', ar: 'استلمها' },
        ]}
        qr={{ value: 'INV-2026-00042', caption: { en: 'Scan to verify', ar: 'امسح للتحقق' } }}
        footerNote={{ en: 'Thank you for your business.', ar: 'شكراً لتعاملكم معنا.' }}
      >
        <DocTable
          columns={[
            { key: 'en', header: { en: 'Description', ar: 'الوصف' }, cell: (line: (typeof lines)[number]) => line.name_en },
            { key: 'ar', header: { en: '', ar: 'الوصف' }, cell: (line) => line.name_ar, align: 'end' },
            { key: 'amount', header: { en: 'Amount (OMR)', ar: 'المبلغ (ر.ع.)' }, cell: (line) => formatAmount(line.amount), align: 'end', width: '25mm' },
          ]}
          rows={lines}
          rowKey={(line) => line.id}
          footer={
            <tr>
              <td colSpan={3}>Two lines</td>
            </tr>
          }
        />
        <DocSection heading={{ en: 'Transport details', ar: 'بيانات النقل' }}>
          <DocKeyValues columns={2} items={[{ label: { en: 'Truck', ar: 'الشاحنة' }, value: '7421 HA' }]} />
        </DocSection>
      </DocumentSheet>,
    );

  it('prints the head-office letterhead with C.R., TIN, P.O. Box, phone and email in both languages', () => {
    const { container } = renderSheet();
    const letterhead = container.querySelector('.doc-letterhead') as HTMLElement;
    const head = within(letterhead);
    expect(head.getByText(COMPANY.name_en)).toHaveClass('font-display');
    expect(head.getByText(COMPANY.name_ar)).toHaveClass('font-display');
    expect(head.getByText(COMPANY.legalType_en)).toBeInTheDocument();
    expect(head.getByText(COMPANY.legalType_ar)).toBeInTheDocument();
    expect(head.getByText(COMPANY.hq.address_en)).toBeInTheDocument();
    expect(head.getByText(COMPANY.hq.address_ar)).toBeInTheDocument();
    expect(head.getByText('P.O. Box 60, P.C. 111')).toBeInTheDocument();
    expect(head.getByText('ص.ب 60، الرمز البريدي 111')).toBeInTheDocument();
    expect(head.getByText('C.R. No.')).toBeInTheDocument();
    expect(head.getByText('س.ت')).toBeInTheDocument();
    expect(head.getByText('Tax ID (TIN)')).toBeInTheDocument();
    expect(head.getByText('الرقم الضريبي')).toBeInTheDocument();
    expect(head.getAllByText('1248706')).toHaveLength(2);
    expect(head.getAllByText('1367238')).toHaveLength(2);
    expect(head.getAllByText('+968 71209583')).toHaveLength(2);
    expect(head.getAllByText(COMPANY.email)).toHaveLength(2);
    expect(head.queryByText(/Municipal licence/)).not.toBeInTheDocument();
  });

  it('is a fixed left-to-right sheet with the bilingual title, number and status', () => {
    const { container } = renderSheet();
    const sheet = container.querySelector('.doc-sheet') as HTMLElement;
    expect(sheet).toHaveAttribute('dir', 'ltr');
    expect(sheet).toHaveClass('print-paper');
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Tax Invoice');
    expect(heading).toHaveTextContent('فاتورة ضريبية');
    expect(heading).toHaveTextContent('INV-2026-00042');
    expect(heading).toHaveTextContent('Paid');
    expect(heading).toHaveTextContent('مدفوعة');
  });

  it('DocTotals can leave out the subtotal row', () => {
    const totals = computeTotals([{ amount: omr(10) }], { vatEnabled: false, ratePct: 0 });
    const { container } = render(<DocTotals totals={totals} hideSubtotal />);
    expect(container.textContent).not.toMatch(/Subtotal/);
    expect(container.textContent).toMatch(/Total/);
  });

  it('prints a signer name and a captured signature in a signature box', () => {
    const { container } = render(
      <DocumentSheet
        title={{ en: 'Delivery Note', ar: 'إشعار تسليم' }}
        number="WB-2026-00042"
        meta={[{ label: { en: 'Date', ar: 'التاريخ' }, value: '12/12/2026' }]}
        signatures={[
          { en: 'Dispatcher', ar: 'منسّق الرحلات' },
          { caption: { en: 'Received by', ar: 'استلمها' }, name: 'Salim Al Hinai', image: 'data:image/png;base64,AAAA' },
        ]}
      >
        <p>Body</p>
      </DocumentSheet>,
    );
    const boxes = container.querySelectorAll('.doc-signature');
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.querySelector('img')).toBeNull();
    expect(boxes[0]).toHaveTextContent('Dispatcher');
    expect(boxes[1]!.querySelector('img.doc-signature__image')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    expect(boxes[1]!.querySelector('.doc-signature__name')).toHaveTextContent('Salim Al Hinai');
  });

  it('prints facts, parties, the table with a bilingual header, amount in words, notes, QR and signatures', () => {
    const { container } = renderSheet();
    expect(screen.getByText('Invoice date')).toBeInTheDocument();
    expect(screen.getByText('12/12/2026')).toBeInTheDocument();
    expect(screen.getByText('Bill to')).toBeInTheDocument();
    expect(screen.getByText('Al Maha Trading LLC')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getByRole('columnheader', { name: /Amount \(OMR\)/ })).toHaveAttribute('data-align', 'end');
    expect(screen.getByText('نقل من صحار إلى صور').closest('td')).toHaveAttribute('dir', 'auto');
    expect(container.querySelector('.doc-table tfoot')).toHaveTextContent('Two lines');
    expect(screen.getByText('Two hundred fifty-three Omani Rials and fifty Baisa only')).toBeInTheDocument();
    expect(screen.getByText('فقط مئتان وثلاثة وخمسون ريالاً عُمانياً وخمسون بيسة لا غير')).toBeInTheDocument();
    expect(screen.getByText('Payment within 30 days.')).toBeInTheDocument();
    expect(screen.getByText('السداد خلال 30 يوماً.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Scan to verify' })).toBeInTheDocument();
    expect(screen.getByText('امسح للتحقق')).toBeInTheDocument();
    expect(container.querySelectorAll('.doc-signature')).toHaveLength(2);
    expect(screen.getByText('Transport details')).toBeInTheDocument();
    expect(screen.getByText('7421 HA')).toBeInTheDocument();
  });

  it('repeats company name, C.R. and TIN in the footer with the computer-generated note', () => {
    const { container } = renderSheet();
    const footer = within(container.querySelector('.doc-footer') as HTMLElement);
    expect(footer.getByText(COMPANY.name_en)).toBeInTheDocument();
    expect(footer.getByText(COMPANY.name_ar)).toBeInTheDocument();
    expect(footer.getAllByText('1248706')).toHaveLength(2);
    expect(footer.getAllByText('1367238')).toHaveLength(2);
    expect(footer.getByText('This is a computer-generated document.')).toBeInTheDocument();
    expect(footer.getByText('هذا المستند صادر آلياً من النظام.')).toBeInTheDocument();
    expect(footer.getByText('Thank you for your business.')).toBeInTheDocument();
    // The footer sits in the repeating footer group of the page frame …
    expect(container.querySelector('.doc-frame > tfoot .doc-footer')).not.toBeNull();
    // … and has a print-only twin that is pinned to the foot of every page, hidden from assistive technology.
    const pinned = container.querySelector('.doc-footer-pinned') as HTMLElement;
    expect(pinned).toHaveAttribute('aria-hidden', 'true');
    expect(within(pinned).getByText('This is a computer-generated document.')).toBeInTheDocument();
  });

  it('prints the branch name, address and municipal licence for a branch document', () => {
    const { container } = renderSheet(MUSCAT_BRANCH_ID);
    const head = within(container.querySelector('.doc-letterhead') as HTMLElement);
    expect(head.getByText('Muscat Branch (Branch 1)')).toBeInTheDocument();
    expect(head.getByText('فرع مسقط (الفرع 1)')).toBeInTheDocument();
    expect(head.getByText('South Al Mawaleh, Al Seeb, Muscat Governorate, Sultanate of Oman')).toBeInTheDocument();
    expect(head.getByText('Municipal licence')).toBeInTheDocument();
    expect(head.getByText('ترخيص البلدية')).toBeInTheDocument();
    expect(head.getAllByText('L3326069')).toHaveLength(2);
    expect(head.getAllByText('1248706')).toHaveLength(2);
  });
});

describe('ThermalReceipt and ThermalReport', () => {
  const lines = [
    {
      name_en: 'Karak tea',
      name_ar: 'شاي كرك',
      qty: 2,
      unitPrice: omr(0.3),
      total: omr(0.7),
      modifiers: [{ name_en: 'Extra cardamom', name_ar: 'هيل إضافي', price: omr(0.05) }],
    },
    {
      name_en: 'Chicken shawarma plate',
      name_ar: 'صحن شاورما دجاج',
      qty: 1,
      unitPrice: omr(2.4),
      total: omr(2.4),
      modifiers: [{ name_en: 'Extra garlic sauce', name_ar: 'ثومية إضافية' }],
      note: 'بدون بصل',
    },
  ];
  const totals = computeTotals(
    lines.map((line) => ({ amount: line.total })),
    { vatEnabled: true, ratePct: 5, discount: omr(0.1), pricesIncludeVat: true },
  );

  const renderReceipt = () =>
    render(
      <ThermalReceipt
        branchId={MUSCAT_BRANCH_ID}
        number="RC-2026-00917"
        dateTime="2026-12-12T09:42:00.000Z"
        cashier="Maryam"
        meta={[{ label: { en: 'Table', ar: 'الطاولة' }, value: '7' }]}
        lines={lines}
        totals={totals}
        tenders={[
          { label: { en: 'Card', ar: 'بطاقة' }, amount: omr(2) },
          { label: { en: 'Cash', ar: 'نقداً' }, amount: omr(5) },
        ]}
        change={omr(7) - totals.total}
        qr="RC-2026-00917"
        pricesIncludeVat
      />,
    );

  it('shows the company in both languages with C.R., TIN, branch licence and phone', () => {
    const { container } = renderReceipt();
    const head = within(container.querySelector('.rcpt-head') as HTMLElement);
    expect(head.getByText(COMPANY.name_ar)).toBeInTheDocument();
    expect(head.getByText(COMPANY.name_en)).toBeInTheDocument();
    expect(head.getByText('C.R. No.')).toBeInTheDocument();
    expect(head.getByText('س.ت')).toBeInTheDocument();
    expect(head.getByText('1248706')).toBeInTheDocument();
    expect(head.getByText('Tax ID (TIN)')).toBeInTheDocument();
    expect(head.getByText('الرقم الضريبي')).toBeInTheDocument();
    expect(head.getByText('1367238')).toBeInTheDocument();
    expect(head.getByText('L3326069')).toBeInTheDocument();
    expect(head.getByText('+968 71209583')).toBeInTheDocument();
    expect(head.getByText('Muscat Branch (Branch 1)')).toBeInTheDocument();
    expect(head.getByText('الموالح الجنوبية، ولاية السيب، محافظة مسقط')).toBeInTheDocument();
  });

  it('defaults to a bilingual tax-invoice title and thank-you line, with the Oman-time date', () => {
    const { container } = renderReceipt();
    const title = screen.getByRole('heading', { level: 1 });
    expect(title).toHaveTextContent('Tax Invoice');
    expect(title).toHaveTextContent('فاتورة ضريبية');
    expect(screen.getByText('RC-2026-00917', { selector: '.doc-num' })).toBeInTheDocument();
    expect(screen.getByText('12/12/2026 13:42')).toBeInTheDocument();
    expect(screen.getByText('Maryam')).toBeInTheDocument();
    expect(screen.getByText('Thank you for your visit')).toBeInTheDocument();
    expect(screen.getByText('شكراً لزيارتكم')).toBeInTheDocument();
    expect(container.querySelector('.rcpt')).toHaveAttribute('data-paper', 'receipt80');
    expect(screen.getByRole('img', { name: 'RC-2026-00917' })).toBeInTheDocument();
  });

  it('prints every amount with exactly three decimals', () => {
    const { container } = renderReceipt();
    const figures = Array.from(container.querySelectorAll('.rcpt-row__value .doc-num, .rcpt-item__calc > .doc-num:last-child')).map(
      (node) => node.textContent ?? '',
    );
    expect(figures).toHaveLength(9);
    for (const figure of figures) expect(figure).toMatch(MONEY);
    expect(screen.getByText('2 × 0.300')).toBeInTheDocument();
    expect(screen.getByText('+0.050')).toBeInTheDocument();
    expect(screen.getByText('بدون بصل')).toBeInTheDocument();

    const row = (name: RegExp) => (screen.getByText(name).closest('.rcpt-row') as HTMLElement).querySelector('.rcpt-row__value')?.textContent;
    expect(row(/^Subtotal excl\. VAT$/)).toBe('2.952');
    expect(row(/^Discount$/)).toBe('-0.095');
    expect(row(/^VAT 5%$/)).toBe('0.143');
    expect(row(/^Total \(OMR\)$/)).toBe('3.000');
    expect(row(/^Card$/)).toBe('2.000');
    expect(row(/^Cash$/)).toBe('5.000');
    expect(row(/^Change$/)).toBe('4.000');
    expect(screen.getByText('Prices include VAT 5%')).toBeInTheDocument();
    expect(screen.getByText('الأسعار تشمل ضريبة القيمة المضافة \u20665%\u2069')).toBeInTheDocument();
  });

  it('renders a generic report slip with sections and emphasised rows', () => {
    const { container } = render(
      <ThermalReport
        title={{ en: 'Shift Z-report', ar: 'تقرير إغلاق الوردية' }}
        meta={[{ label: { en: 'Cashier', ar: 'الكاشير' }, value: 'Maryam' }]}
        sections={[
          {
            heading: { en: 'Sales', ar: 'المبيعات' },
            rows: [
              { label: { en: 'Gross sales', ar: 'إجمالي المبيعات' }, value: '412.350' },
              { label: { en: 'Total collected', ar: 'إجمالي المتحصلات' }, value: '393.750', emphasis: true },
            ],
          },
        ]}
        footer={{ en: 'End of report', ar: 'نهاية التقرير' }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Shift Z-report');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('المبيعات');
    expect(screen.getByText('1248706')).toBeInTheDocument();
    expect(screen.getByText('1367238')).toBeInTheDocument();
    expect(screen.getByText('Head Office')).toBeInTheDocument();
    expect(screen.getByText('Total collected').closest('.rcpt-row')).toHaveClass('rcpt-row--strong');
    expect(screen.getByText('End of report')).toBeInTheDocument();
    expect(container.querySelectorAll('.rcpt-row')).toHaveLength(2);
  });
});

describe('PrintPreview', () => {
  let errorSpy: MockInstance<typeof console.error>;
  let printMock = vi.fn<() => void>();

  beforeEach(() => {
    act(() => useSettings.setState({ lang: 'en' }));
    errorSpy = vi.spyOn(console, 'error');
    printMock = vi.fn<() => void>();
    window.print = printMock;
    document.title = 'Darwas';
  });

  afterEach(() => {
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  function Harness({ paper, onPrinted }: { paper?: 'a4' | 'receipt80'; onPrinted?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <div data-sector="logistics">
        <button type="button" onClick={() => setOpen(true)}>
          Open preview
        </button>
        <PrintPreview open={open} onClose={() => setOpen(false)} title="Tax invoice INV-1" paper={paper} fileName="INV-1" onPrinted={onPrinted}>
          <p>Document body</p>
        </PrintPreview>
      </div>
    );
  }

  const pageRule = () => document.querySelector('style[data-print-page]')?.textContent ?? null;

  it('renders nothing while closed', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass('print-doc-active');
    expect(pageRule()).toBeNull();
  });

  it('opens as a modal dialog on <body>, isolates the document for printing and locks scrolling', async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open preview' }));

    const dialog = screen.getByRole('dialog', { name: 'Tax invoice INV-1' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.parentElement).toBe(document.body);
    expect(container).not.toContainElement(dialog);
    expect(dialog).toHaveAttribute('data-print-target');
    expect(dialog).toHaveAttribute('data-sector', 'logistics');
    expect(within(dialog).getByText('Document body')).toBeInTheDocument();
    expect(document.documentElement).toHaveClass('print-doc-active', 'print-preview-open');
    // Everything behind the preview is inert while it is open.
    expect(container).toHaveAttribute('inert');
    expect(dialog).not.toHaveAttribute('inert');
    // A4 pages keep a 7mm band at the foot for the page number (and, for a single document, its number).
    expect(pageRule()).toMatch(/^@page \{ size: A4 portrait; margin: 0 0 7mm 0;.*@bottom-right \{ content: counter\(page\) " \/ " counter\(pages\);/);
    // The toolbar and zoom controls never print.
    expect(within(dialog).getByRole('button', { name: 'Print / Save PDF' }).closest('.print-host__bar')).not.toBeNull();
    expect(within(dialog).getByRole('group', { name: 'Zoom 100%' })).toHaveClass('print-host__zoom');
  });

  it('moves focus in, closes on Escape and gives focus back', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open preview' });
    await user.click(trigger);
    expect(screen.getByRole('button', { name: 'Print / Save PDF' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.documentElement).not.toHaveClass('print-doc-active');
    expect(document.documentElement).not.toHaveClass('print-preview-open');
    expect(pageRule()).toBeNull();
  });

  it('closes from the close button and keeps Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open preview' }));
    const printButton = screen.getByRole('button', { name: 'Print / Save PDF' });
    // The last control: zoom buttons at their limit stay focusable (aria-disabled), so focus is never dropped.
    const fit = screen.getByRole('button', { name: 'Fit to width' });

    await user.tab({ shift: true });
    expect(fit).toHaveFocus();
    await user.tab();
    expect(printButton).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not let Escape reach a listener underneath', async () => {
    const user = userEvent.setup();
    const underneath = vi.fn();
    document.addEventListener('keydown', underneath);
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open preview' }));
    await user.keyboard('{Escape}');
    expect(underneath).not.toHaveBeenCalled();
    document.removeEventListener('keydown', underneath);
  });

  it('prints with the file name as the page title, then restores it and reports back', async () => {
    const user = userEvent.setup();
    const onPrinted = vi.fn();
    let titleWhilePrinting = '';
    printMock.mockImplementation(() => {
      titleWhilePrinting = document.title;
    });
    render(<Harness onPrinted={onPrinted} />);
    await user.click(screen.getByRole('button', { name: 'Open preview' }));
    await user.click(screen.getByRole('button', { name: 'Print / Save PDF' }));

    expect(printMock).toHaveBeenCalledTimes(1);
    expect(titleWhilePrinting).toBe('INV-1');
    expect(onPrinted).not.toHaveBeenCalled();

    act(() => {
      fireEvent(window, new Event('afterprint'));
    });
    expect(document.title).toBe('Darwas');
    expect(onPrinted).toHaveBeenCalledTimes(1);
  });

  it('sets the file name for a browser-initiated print (Ctrl+P) as well', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open preview' }));
    act(() => {
      fireEvent(window, new Event('beforeprint'));
    });
    expect(document.title).toBe('INV-1');
    act(() => {
      fireEvent(window, new Event('afterprint'));
    });
    expect(document.title).toBe('Darwas');
  });

  it('uses an 80mm page for receipts', async () => {
    const user = userEvent.setup();
    render(<Harness paper="receipt80" />);
    await user.click(screen.getByRole('button', { name: 'Open preview' }));
    expect(screen.getByRole('dialog')).toHaveAttribute('data-paper', 'receipt80');
    expect(pageRule()).toMatch(/^@page \{ size: 80mm \d+mm; margin: 0; \}$/);
  });

  it('sizes the receipt page to the height of its content', () => {
    const content = document.createElement('div');
    Object.defineProperty(content, 'offsetHeight', { value: 1113 });
    // 1113px = 294.5mm → rounded up, plus one millimetre of safety.
    expect(pageRuleFor('receipt80', content)).toBe('@page { size: 80mm 296mm; margin: 0; }');
    expect(pageRuleFor('receipt80', null)).toBe('@page { size: 80mm 200mm; margin: 0; }');
    expect(pageRuleFor('a4', content)).toMatch(/^@page \{ size: A4 portrait; margin: 0 0 7mm 0;/);
    expect(pageRuleFor('a4', content)).not.toContain('@bottom-left');
  });

  it('pins one shared footer to every page, and keeps in-flow footers when documents differ', () => {
    const sheet = (number: string, footerNote?: { en: string; ar: string }) => (
      <DocumentSheet key={number} title={{ en: 'Delivery note', ar: 'إشعار تسليم' }} number={number} meta={[]} footerNote={footerNote}>
        <p>Goods</p>
      </DocumentSheet>
    );
    const pinnedRule = () => /@media print \{ (\[data-print-target\][^{]+) \{ display: block; \} \}/.exec(pageRule() ?? '')?.[1];
    const { rerender } = render(
      <PrintPreview open onClose={() => {}} title="One">
        {sheet('DN-1')}
      </PrintPreview>,
    );
    act(() => {
      fireEvent(window, new Event('beforeprint'));
    });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('data-print-pinned');
    expect(pageRule()).toMatch(/^@page \{ size: A4 portrait; margin: 0 0 7mm 0;[^\n]*\}\n/);
    expect(document.querySelector(pinnedRule()!)).toBe(dialog.querySelector('.doc-footer-pinned'));

    // A batch of documents with the same footer shares it: exactly one twin is shown, the first.
    rerender(
      <PrintPreview open onClose={() => {}} title="Two">
        {[sheet('DN-1'), sheet('DN-2'), sheet('DN-3')]}
      </PrintPreview>,
    );
    act(() => {
      fireEvent(window, new Event('beforeprint'));
    });
    expect(dialog).toHaveAttribute('data-print-pinned');
    const twins = dialog.querySelectorAll('.doc-footer-pinned');
    expect(twins).toHaveLength(3);
    expect(document.querySelectorAll(pinnedRule()!)).toHaveLength(1);
    expect(document.querySelector(pinnedRule()!)).toBe(twins[0]);

    // Different footers: each document keeps its own in-flow footer and nothing is pinned.
    rerender(
      <PrintPreview open onClose={() => {}} title="Mixed">
        {[sheet('DN-1'), sheet('DN-2', { en: 'Goods remain our property until paid.', ar: 'تبقى البضاعة ملكاً لنا حتى السداد.' })]}
      </PrintPreview>,
    );
    act(() => {
      fireEvent(window, new Event('beforeprint'));
    });
    expect(dialog).not.toHaveAttribute('data-print-pinned');
    // Several documents in one job: page numbers only, no single document number at the foot.
    expect(pageRule()).toMatch(/^@page \{ size: A4 portrait; margin: 0 0 7mm 0;/);
    expect(pageRule()).not.toContain('@bottom-left');
    act(() => {
      fireEvent(window, new Event('afterprint'));
    });
  });

  it('gives every receipt of a batch a page of its own height', () => {
    const host = document.createElement('div');
    host.setAttribute('data-print-target', '');
    host.innerHTML = '<div class="inner"><article class="rcpt"></article><article class="rcpt"></article><p>between</p><article class="rcpt"></article></div>';
    document.body.appendChild(host);
    const slips = Array.from(host.querySelectorAll<HTMLElement>('.rcpt'));
    [400, 1113, 620].forEach((px, index) => Object.defineProperty(slips[index], 'offsetHeight', { value: px }));
    const css = pageStyleFor('receipt80', host, host.querySelector<HTMLElement>('.inner'));
    const lines = css.split('\n');
    // Default page: as tall as the tallest receipt (296mm), for browsers without named page sizes.
    expect(lines[0]).toBe('@page { size: 80mm 296mm; margin: 0; }');
    expect(lines).toContain('@page print-slip-1 { size: 80mm 107mm; margin: 0; }');
    expect(lines).toContain('@page print-slip-2 { size: 80mm 296mm; margin: 0; }');
    expect(lines).toContain('@page print-slip-3 { size: 80mm 166mm; margin: 0; }');
    const selectors = [...css.matchAll(/@media print \{ (.+?) \{ page: (print-slip-\d); \} \}/g)].map((match) => [match[1]!, match[2]!]);
    expect(selectors.map(([, name]) => name)).toEqual(['print-slip-1', 'print-slip-2', 'print-slip-3']);
    selectors.forEach(([selector], index) => {
      expect(document.querySelectorAll(selector!)).toHaveLength(1);
      expect(document.querySelector(selector!)).toBe(slips[index]);
    });
    // A single receipt keeps the simple rule, sized to everything in the preview.
    host.innerHTML = '<div class="inner"><article class="rcpt"></article></div>';
    const inner = host.querySelector<HTMLElement>('.inner')!;
    Object.defineProperty(inner, 'offsetHeight', { value: 842 });
    expect(pageStyleFor('receipt80', host, inner)).toBe('@page { size: 80mm 224mm; margin: 0; }');
    host.remove();
  });

  it('lets usePrint() print the mounted preview with overrides', async () => {
    const user = userEvent.setup();
    let ruleWhilePrinting: string | null = null;
    let titleWhilePrinting = '';
    printMock.mockImplementation(() => {
      ruleWhilePrinting = pageRule();
      titleWhilePrinting = document.title;
    });
    function CustomPrintButton() {
      const { print } = usePrint();
      return (
        <button type="button" onClick={() => print({ paper: 'receipt80', fileName: 'RC-7' })}>
          Print slip
        </button>
      );
    }
    render(
      <PrintPreview open onClose={() => {}} title="Preview">
        <CustomPrintButton />
      </PrintPreview>,
    );
    await user.click(screen.getByRole('button', { name: 'Print slip' }));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(titleWhilePrinting).toBe('RC-7');
    expect(ruleWhilePrinting).toMatch(/size: 80mm/);
    act(() => {
      fireEvent(window, new Event('afterprint'));
    });
    expect(pageRule()).toMatch(/^@page \{ size: A4 portrait; margin: 0 0 7mm 0;/);
    expect(document.title).toBe('Darwas');
  });

  it('can print as soon as it opens', () => {
    function AutoPrint() {
      const { print } = usePrint();
      useEffect(() => print(), [print]);
      return <p>Receipt</p>;
    }
    render(
      <PrintPreview open onClose={() => {}} title="Receipt" paper="receipt80">
        <AutoPrint />
      </PrintPreview>,
    );
    expect(printMock).toHaveBeenCalledTimes(1);
  });

  it('cleans up when unmounted while open', () => {
    const { unmount } = render(
      <PrintPreview open onClose={() => {}} title="Preview" fileName="DOC-1">
        <p>Body</p>
      </PrintPreview>,
    );
    act(() => {
      fireEvent(window, new Event('beforeprint'));
    });
    expect(document.title).toBe('DOC-1');
    unmount();
    expect(document.documentElement).not.toHaveClass('print-doc-active');
    expect(document.querySelector('.print-host')).toBeNull();
    expect(pageRule()).toBeNull();
    expect(document.title).toBe('Darwas');
  });

  it('labels its controls in Arabic when the UI is Arabic', () => {
    act(() => useSettings.setState({ lang: 'ar' }));
    render(
      <PrintPreview open onClose={() => {}} title="فاتورة ضريبية">
        <p>Body</p>
      </PrintPreview>,
    );
    expect(screen.getByRole('button', { name: 'طباعة / حفظ PDF' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إغلاق' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تكبير' })).toBeInTheDocument();
  });

  it('scales paper with PaperFit without changing the document', () => {
    render(
      <PaperFit zoom={0.5}>
        <p>Sheet</p>
      </PaperFit>,
    );
    expect(screen.getByText('Sheet').closest('.print-fit__inner')).not.toBeNull();
  });
});

describe('printNow', () => {
  const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let previous: boolean | undefined;

  beforeEach(() => {
    // printNow drives its own React root outside the test renderer.
    previous = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    document.title = 'Darwas';
  });

  afterEach(() => {
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = previous;
  });

  it('mounts the document off-screen, prints it on the right paper and removes it', async () => {
    const seen = { hosts: 0, target: false, text: '', rule: '', title: '', active: false };
    window.print = vi.fn<() => void>(() => {
      window.dispatchEvent(new Event('beforeprint'));
      const host = document.querySelector('.print-host--detached');
      seen.hosts = document.querySelectorAll('.print-host').length;
      seen.target = host?.hasAttribute('data-print-target') ?? false;
      seen.text = host?.textContent ?? '';
      seen.rule = document.querySelector('style[data-print-page]')?.textContent ?? '';
      seen.title = document.title;
      seen.active = document.documentElement.classList.contains('print-doc-active');
      window.dispatchEvent(new Event('afterprint'));
    });
    const onPrinted = vi.fn();

    await printNow(
      <ThermalReport title={{ en: 'Cash drop slip', ar: 'إيصال إيداع نقدي' }} sections={[{ rows: [{ label: { en: 'Amount', ar: 'المبلغ' }, value: '120.000' }] }]} />,
      { paper: 'receipt80', fileName: 'DROP-0042', onPrinted },
    );

    expect(window.print).toHaveBeenCalledTimes(1);
    expect(seen).toMatchObject({ hosts: 1, target: true, title: 'DROP-0042', active: true });
    expect(seen.text).toContain('Cash drop slip');
    expect(seen.text).toContain('1248706');
    expect(seen.rule).toMatch(/^@page \{ size: 80mm \d+mm; margin: 0; \}$/);
    expect(onPrinted).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.print-host')).toBeNull();
    expect(document.documentElement).not.toHaveClass('print-doc-active');
    expect(document.querySelector('style[data-print-page]')).toBeNull();
    expect(document.title).toBe('Darwas');
  });
});

/* ------------------------------------------------------------------------------------------------
   Regressions found by the print review (r3). Each of these was a real defect in printed output or
   in the preview's behaviour.
   ------------------------------------------------------------------------------------------------ */

describe('print review regressions', () => {
  let errorSpy: MockInstance<typeof console.error>;

  beforeEach(() => {
    act(() => useSettings.setState({ lang: 'en' }));
    errorSpy = vi.spyOn(console, 'error');
    window.print = vi.fn<() => void>();
    document.title = 'Darwas';
  });

  afterEach(() => {
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    vi.restoreAllMocks();
  });

  /** A window that really scrolls, as far as the kit can tell (jsdom has no layout). */
  function scrollableWindow(x: number, y: number, limitY = Number.POSITIVE_INFINITY) {
    const position = { x, y };
    const state = { limitY };
    const original = window.scrollTo;
    const scrollTo = vi.fn((options?: ScrollToOptions | number) => {
      if (typeof options !== 'object') throw new Error('the kit scrolls with an options object');
      expect(options.behavior).toBe('instant');
      position.x = options.left ?? position.x;
      position.y = Math.min(options.top ?? position.y, state.limitY);
    });
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    Object.defineProperty(window, 'scrollX', { configurable: true, get: () => position.x });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => position.y });
    return {
      position,
      state,
      scrollTo,
      restore: () => {
        window.scrollTo = original;
        Object.defineProperty(window, 'scrollX', { configurable: true, writable: true, value: 0 });
        Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });
      },
    };
  }

  function Opener({ children, title = 'Preview' }: { children?: React.ReactNode; title?: string }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open {title}
        </button>
        <PrintPreview open={open} onClose={() => setOpen(false)} title={title} fileName="DOC-1">
          {children ?? <p>Body</p>}
        </PrintPreview>
      </>
    );
  }

  // Printing lays fixed elements out against the window scroll: with the page scrolled, the pinned page footer
  // (company, C.R., TIN) vanished from every printed page.
  it('holds the window at the top while a preview is open and puts it back on close', async () => {
    const user = userEvent.setup();
    const win = scrollableWindow(0, 640);
    render(<Opener />);
    await user.click(screen.getByRole('button', { name: 'Open Preview' }));
    expect(win.position).toEqual({ x: 0, y: 0 });
    expect(win.scrollTo).toHaveBeenCalledTimes(1);

    // Printing while it is open neither moves the page again nor releases it.
    act(() => {
      fireEvent(window, new Event('beforeprint'));
      fireEvent(window, new Event('afterprint'));
    });
    expect(win.position).toEqual({ x: 0, y: 0 });
    expect(win.scrollTo).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(win.position).toEqual({ x: 0, y: 640 });
    expect(win.scrollTo).toHaveBeenCalledTimes(2);
    win.restore();
  });

  it('leaves an unscrolled window alone', async () => {
    const user = userEvent.setup();
    const win = scrollableWindow(0, 0);
    render(<Opener />);
    await user.click(screen.getByRole('button', { name: 'Open Preview' }));
    await user.keyboard('{Escape}');
    expect(win.scrollTo).not.toHaveBeenCalled();
    win.restore();
  });

  describe('printNow', () => {
    const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    let previous: boolean | undefined;
    beforeEach(() => {
      previous = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    });
    afterEach(() => {
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = previous;
    });

    it('moves a scrolled page to the top only while it prints', async () => {
      const win = scrollableWindow(12, 900);
      const seen = { during: { x: -1, y: -1 }, pinned: false };
      window.print = vi.fn<() => void>(() => {
        window.dispatchEvent(new Event('beforeprint'));
        seen.during = { ...win.position };
        seen.pinned = document.querySelector('.print-host--detached')?.hasAttribute('data-print-pinned') ?? false;
        window.dispatchEvent(new Event('afterprint'));
      });
      await printNow(
        <DocumentSheet title={{ en: 'Delivery note', ar: 'إشعار تسليم' }} number="DN-9" meta={[]}>
          <p>Goods</p>
        </DocumentSheet>,
        { fileName: 'DN-9' },
      );
      expect(seen.during).toEqual({ x: 0, y: 0 });
      expect(seen.pinned).toBe(true);
      expect(win.position).toEqual({ x: 12, y: 900 });
      win.restore();
    });

    it('still returns the page when the browser never reports the end of printing', async () => {
      const win = scrollableWindow(0, 300);
      // A print() that does nothing at all: no beforeprint, no afterprint.
      window.print = vi.fn<() => void>();
      await printNow(<p>Slip</p>, { paper: 'receipt80' });
      expect(win.position).toEqual({ x: 0, y: 300 });
      expect(document.querySelector('.print-host')).toBeNull();
      win.restore();
    }, 10_000);
  });

  it('returns to the saved position once the page has settled, unless the user moved it', async () => {
    const user = userEvent.setup();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    const flush = () => frames.splice(0).forEach((callback) => callback(0));

    // The page is momentarily shorter when the preview closes: the first attempt is clamped.
    const win = scrollableWindow(0, 640, 500);
    const { unmount } = render(<Opener />);
    await user.click(screen.getByRole('button', { name: 'Open Preview' }));
    await user.keyboard('{Escape}');
    expect(win.position.y).toBe(500);
    win.state.limitY = Number.POSITIVE_INFINITY;
    act(flush);
    expect(win.position.y).toBe(640);
    act(flush);
    expect(frames).toHaveLength(0);
    unmount();

    // Same, but the user scrolls before the retry: their position wins.
    win.position.y = 640;
    win.state.limitY = 500;
    render(<Opener />);
    await user.click(screen.getByRole('button', { name: 'Open Preview' }));
    await user.keyboard('{Escape}');
    expect(win.position.y).toBe(500);
    win.state.limitY = Number.POSITIVE_INFINITY;
    win.position.y = 120;
    act(flush);
    expect(win.position.y).toBe(120);
    win.restore();
  });

  // A UI-kit Modal underneath cancels Tab when it finds nothing focusable in its (now inert) panel.
  it('keeps Tab away from a focus trap underneath', async () => {
    const user = userEvent.setup();
    // What the Modal's document-level handler does when its own panel has nothing focusable left.
    const tabsSeen = vi.fn();
    const underneath = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      tabsSeen();
      event.preventDefault();
    };
    document.addEventListener('keydown', underneath);
    try {
      render(<Opener />);
      await user.click(screen.getByRole('button', { name: 'Open Preview' }));
      const print = screen.getByRole('button', { name: 'Print / Save PDF' });
      expect(print).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('region', { name: 'Document preview' })).toHaveFocus();
      await user.tab({ shift: true });
      await user.tab({ shift: true });
      expect(print).toHaveFocus();
      expect(tabsSeen).not.toHaveBeenCalled();
      await user.keyboard('{Escape}');
    } finally {
      document.removeEventListener('keydown', underneath);
    }
  });

  it('gives focus back without scrolling the page', async () => {
    const user = userEvent.setup();
    render(<Opener />);
    const trigger = screen.getByRole('button', { name: 'Open Preview' });
    await user.click(trigger);
    const focus = vi.spyOn(trigger, 'focus');
    await user.keyboard('{Escape}');
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(trigger).toHaveFocus();
  });

  // A zoom button that disabled itself while focused dropped the focus out of the dialog, onto <body>.
  it('keeps focus on a zoom control that reaches its limit', async () => {
    const user = userEvent.setup();
    // Give PaperFit something to measure, so the zoom steps take effect.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(794);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1123);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    render(<Opener />);
    await user.click(screen.getByRole('button', { name: 'Open Preview' }));

    const fit = screen.getByRole('button', { name: 'Fit to width' });
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
    expect(fit).toHaveAttribute('aria-disabled', 'true');
    expect(fit).not.toBeDisabled();

    zoomOut.focus();
    for (let step = 0; step < 5; step++) await user.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: 'Zoom 25%' })).toBeInTheDocument();
    expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
    expect(zoomOut).not.toBeDisabled();
    expect(zoomOut).toHaveFocus();
    expect(fit).not.toHaveAttribute('aria-disabled');

    zoomIn.focus();
    for (let step = 0; step < 9; step++) await user.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: 'Zoom 200%' })).toBeInTheDocument();
    expect(zoomIn).toHaveAttribute('aria-disabled', 'true');
    expect(zoomIn).toHaveFocus();
    expect(zoomOut).not.toHaveAttribute('aria-disabled');

    fit.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('group', { name: 'Zoom 100%' })).toBeInTheDocument();
    expect(fit).toHaveAttribute('aria-disabled', 'true');
    expect(fit).toHaveFocus();
    await user.keyboard('{Escape}');
  });

  it('closes only the preview on top when Escape is pressed', async () => {
    const user = userEvent.setup();
    const onCloseOuter = vi.fn();
    const onCloseInner = vi.fn();
    const { rerender } = render(
      <>
        <PrintPreview open onClose={onCloseOuter} title="Outer">
          <p>Outer body</p>
        </PrintPreview>
        <PrintPreview open onClose={onCloseInner} title="Inner">
          <p>Inner body</p>
        </PrintPreview>
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Inner' })).toHaveAttribute('data-print-target');
    expect(screen.getByRole('dialog', { name: 'Outer' })).not.toHaveAttribute('data-print-target');
    await user.keyboard('{Escape}');
    expect(onCloseInner).toHaveBeenCalledTimes(1);
    expect(onCloseOuter).not.toHaveBeenCalled();

    rerender(
      <>
        <PrintPreview open onClose={onCloseOuter} title="Outer">
          <p>Outer body</p>
        </PrintPreview>
        <PrintPreview open={false} onClose={onCloseInner} title="Inner">
          <p>Inner body</p>
        </PrintPreview>
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Outer' })).toHaveAttribute('data-print-target');
    await user.keyboard('{Escape}');
    expect(onCloseOuter).toHaveBeenCalledTimes(1);
    expect(onCloseInner).toHaveBeenCalledTimes(1);
  });

  describe('print.css', () => {
    const css = readFileSync(resolve(__dirname, '../print.css'), 'utf8');
    /** The declarations of the first rule whose selector is exactly `selector`. */
    const rule = (selector: string) => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = new RegExp(`(?:^|[},])\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css);
      if (!match) throw new Error(`no rule for ${selector}`);
      return match[1]!;
    };
    const value = (declarations: string, property: string) => new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+);`).exec(declarations)?.[1]?.trim();

    it('prints every ink, hairlines included, darker than mid-grey so 1-bit black and white keeps it', () => {
      const paper = rule('.print-paper');
      const luminance = (hex: string) => {
        const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      for (const token of ['--ink', '--ink-2', '--ink-3', '--line', '--line-strong']) {
        const hex = value(paper, token);
        expect(hex, token).toMatch(/^#[0-9a-f]{6}$/);
        expect(luminance(hex!), token).toBeLessThan(128);
      }
      // Paper is always white and never follows the theme.
      expect(value(paper, 'background')).toBe('#ffffff');
      expect(value(paper, 'color-scheme')).toBe('light');
      expect(value(paper, 'print-color-adjust')).toBe('exact');
      // Thermal paper is pure black.
      const thermal = rule('.print-paper.rcpt');
      for (const token of ['--ink', '--ink-2', '--ink-3', '--line']) expect(value(thermal, token), token).toBe('#000000');
    });

    it('keeps rows, the totals block and the closing block whole across pages', () => {
      for (const selector of ['.doc-table tr', '.doc-summary', '.doc-tail', '.doc-end', '.rcpt-item']) {
        expect(value(rule(selector), 'break-inside'), selector).toBe('avoid');
      }
      expect(value(rule('.doc-table thead'), 'display')).toBe('table-header-group');
    });

    it('uses the same hooks as session.ts', () => {
      // session.ts sets these on <html> and on the session host; the print rules must be written against them.
      for (const hook of ['html.print-doc-active', 'html.print-preview-open', '[data-print-target]', '.print-host[data-print-pinned]']) {
        expect(css, hook).toContain(hook);
      }
      expect(css).not.toContain('data-print-single');
      expect(css).toMatch(/@media print \{\s*\.no-print \{\s*display: none !important;/);
      expect(css).toMatch(/@media not print \{\s*\.print-only \{\s*display: none !important;/);
    });
  });

  // Totals on one page and the signatures alone on the next: a signature page that names no amount.
  it('keeps totals, amount in words, notes and signatures in one unbreakable closing block', () => {
    const totals = computeTotals([{ amount: omr(120) }], { vatEnabled: true, ratePct: 5 });
    const { container } = render(
      <DocumentSheet
        title={{ en: 'Tax Invoice', ar: 'فاتورة ضريبية' }}
        number="INV-1"
        meta={[]}
        totals={<DocTotals totals={totals} />}
        amountInWords={totals.total}
        notes={
          <ul>
            <li>Custom note</li>
            <li>ملاحظة مخصصة.</li>
          </ul>
        }
        signatures={[{ en: 'Received by', ar: 'استلمها' }]}
        qr={{ value: 'INV-1' }}
      >
        <p>Lines</p>
      </DocumentSheet>,
    );
    const tail = container.querySelector('.doc-tail') as HTMLElement;
    expect(tail).not.toBeNull();
    for (const part of ['.doc-summary', '.doc-totals', '.doc-words', '.doc-qr', '.doc-notes', '.doc-signatures']) {
      expect(tail.querySelector(part)).not.toBeNull();
    }
    expect(container.querySelectorAll('.doc-tail')).toHaveLength(1);
    // The table body is not part of it: rows still flow across pages.
    expect(tail).not.toContainElement(screen.getByText('Lines'));
    // Custom notes get their own container, where each paragraph takes the direction of its text.
    expect(screen.getByText('ملاحظة مخصصة.').closest('.doc-notes__body')).not.toBeNull();
  });
});

describe('A4 page foot', () => {
  it('prints the page number on every page and, for a single document, its number with a safe CSS string', async () => {
    const { pageStyleFor } = await import('../session');
    const host = document.createElement('div');
    host.innerHTML = '<article class="doc-sheet" data-doc-number=\'INV-2026-"7"\'></article>';
    const rule = pageStyleFor('a4', host, null);
    expect(rule).toContain('@bottom-left { content: "INV-2026-\\"7\\""');
    expect(rule).toContain('@bottom-right { content: counter(page) " / " counter(pages);');
    host.innerHTML += '<article class="doc-sheet" data-doc-number="INV-2026-8"></article>';
    expect(pageStyleFor('a4', host, null)).not.toContain('@bottom-left');
  });
});

describe('branches a department opens in the app', () => {
  it('print with their own name, address and licence once the department registers them', async () => {
    const { registerBranchLookup } = await import('@/core/company');
    const { letterheadFor } = await import('../letterhead');
    expect(letterheadFor('BR2-QURUM').isHeadOffice).toBe(true);
    const remove = registerBranchLookup((id) =>
      id === 'BR2-QURUM'
        ? { id, name_en: 'Qurum Branch (Branch 2)', name_ar: 'فرع القرم (الفرع 2)', place_en: 'Qurum', place_ar: 'القرم', address_en: 'Qurum, Muscat', address_ar: 'القرم، مسقط', license: 'L4400001' }
        : undefined,
    );
    try {
      const head = letterheadFor('BR2-QURUM');
      expect(head.isHeadOffice).toBe(false);
      expect(head.branchName).toEqual({ en: 'Qurum Branch (Branch 2)', ar: 'فرع القرم (الفرع 2)' });
      expect(head.licence).toBe('L4400001');
      expect(head.address.en).toContain('Qurum, Muscat');
    } finally {
      remove();
    }
    expect(letterheadFor('BR2-QURUM').isHeadOffice).toBe(true);
  });
});
