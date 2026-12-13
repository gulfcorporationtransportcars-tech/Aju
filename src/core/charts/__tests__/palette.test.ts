/**
 * Guards the chart palette that actually ships in `charts.css`.
 *
 * The colour rules are computable, so they are computed here from the CSS
 * itself: nobody can re-step a token "by eye" and keep the build green. The
 * maths mirrors the data-viz palette validator the palette was built with
 * (OKLab distances ×100, Machado 2009 colour-vision simulation, WCAG contrast).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Read from disk: the test runner stubs CSS imports, and the point is to check the file that ships.
const read = (relative: string): string => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
const chartsCss = read('../charts.css');
const indexCss = read('../../../index.css');

/* ------------------------------ read the CSS ------------------------------ */

function block(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`no ${selector} block`);
  const out: Record<string, string> = {};
  for (const declaration of match[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[declaration[1]] = declaration[2].trim();
  return out;
}

const light = { ...block(indexCss, ':root'), ...block(chartsCss, ':root') };
const dark = { ...light, ...block(indexCss, '.dark'), ...block(chartsCss, '.dark') };
const MODES = [
  ['light', light, '#ffffff'],
  ['dark', dark, '#141d2f'],
] as const;

function token(vars: Record<string, string>, name: string): string {
  let value = vars[name];
  for (let depth = 0; depth < 8; depth += 1) {
    const reference = value?.match(/^var\((--[\w-]+)\)$/);
    if (!reference) break;
    value = vars[reference[1]];
  }
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} does not resolve to a hex colour: ${value}`);
  return value.toLowerCase();
}
const accents = (mode: 'light' | 'dark'): string[] =>
  ['logistics', 'construction', 'restaurant', 'group'].map((sector) => {
    const scope = mode === 'dark' ? '\\.dark ' : '';
    const match = indexCss.match(new RegExp(`\\n${scope}\\[data-sector='${sector}'\\]\\s*\\{[^}]*--accent:\\s*(#[0-9a-fA-F]{6})`));
    if (!match) throw new Error(`no ${mode} accent for ${sector}`);
    return match[1].toLowerCase();
  });

/* ------------------------------- colour maths ----------------------------- */

type Rgb = [number, number, number];
const toLinear = (hex: string): Rgb =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const MACHADO: Record<'protan' | 'deutan', number[][]> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
};
function simulate(hex: string, kind: 'protan' | 'deutan'): Rgb {
  const [r, g, b] = toLinear(hex);
  return MACHADO[kind].map((row) => Math.max(0, Math.min(1, row[0] * r + row[1] * g + row[2] * b))) as Rgb;
}
function deltaE(a: string, b: string, kind?: 'protan' | 'deutan'): number {
  const x = oklab(kind ? simulate(a, kind) : toLinear(a));
  const y = oklab(kind ? simulate(b, kind) : toLinear(b));
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
const cvdDeltaE = (a: string, b: string) => Math.min(deltaE(a, b, 'protan'), deltaE(a, b, 'deutan'));
const lightness = (hex: string) => oklab(toLinear(hex))[0];
const chroma = (hex: string) => Math.hypot(oklab(toLinear(hex))[1], oklab(toLinear(hex))[2]);
const hue = (hex: string) => ((Math.atan2(oklab(toLinear(hex))[2], oklab(toLinear(hex))[1]) * 180) / Math.PI + 360) % 360;
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = toLinear(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/* --------------------------------- checks --------------------------------- */

describe('the colour maths agrees with the validator the palette was built with', () => {
  it('reproduces the reference numbers of the documented palette', () => {
    // worst adjacent pairs reported by validate_palette.js for the light column
    expect(cvdDeltaE('#f2a600', '#00b894')).toBeCloseTo(11.8, 1);
    expect(deltaE('#ee7fac', '#f2a600')).toBeCloseTo(20.5, 1);
    expect(contrast('#f2a600', '#ffffff')).toBeCloseTo(2.05, 2);
    // …and for the dark column on our dark surface
    expect(cvdDeltaE('#0aac23', '#e24d8b')).toBeCloseTo(10.1, 1);
    expect(deltaE('#d28e05', '#00a888')).toBeCloseTo(21.1, 1);
  });
});

describe.each(MODES)('chart palette — %s', (mode, vars, surface) => {
  const categorical = Array.from({ length: 8 }, (_, i) => token(vars, `--chart-${i + 1}`));

  it('renders on the surface the palette was validated against', () => {
    expect(token(vars, '--chart-surface')).toBe(surface);
  });

  it('ships the documented categorical slots, in the fixed order', () => {
    expect(categorical).toEqual(
      mode === 'light'
        ? ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
        : ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    );
  });

  it('passes the six checks: lightness band, chroma floor, adjacent CVD and normal-vision separation', () => {
    const [lo, hi] = mode === 'light' ? [0.43, 0.78] : [0.48, 0.7];
    for (const colour of categorical) {
      expect(lightness(colour)).toBeGreaterThanOrEqual(lo);
      expect(lightness(colour)).toBeLessThanOrEqual(hi);
      expect(chroma(colour)).toBeGreaterThanOrEqual(0.1);
    }
    for (let i = 1; i < categorical.length; i += 1) {
      expect(cvdDeltaE(categorical[i - 1], categorical[i])).toBeGreaterThanOrEqual(8);
      expect(deltaE(categorical[i - 1], categorical[i])).toBeGreaterThanOrEqual(15);
    }
    // dark steps all clear 3:1; four light slots do not, which is why every chart has a legend and a table view
    const below = categorical.filter((colour) => contrast(colour, surface) < 3);
    expect(below).toEqual(mode === 'light' ? ['#f47230', '#00b894', '#f2a600', '#ee7fac'] : []);
  });

  it('keeps the neutral "Other" grey apart from every slot and every department accent', () => {
    const neutral = token(vars, '--chart-neutral');
    expect(chroma(neutral)).toBeLessThan(0.05); // reads as grey, not as a ninth hue
    expect(contrast(neutral, surface)).toBeGreaterThanOrEqual(3);
    for (const other of [...categorical, ...accents(mode)]) {
      expect(deltaE(neutral, other)).toBeGreaterThanOrEqual(15);
      // the 6–8 band is legal because "Other" always carries a gap, a legend entry and a label
      expect(cvdDeltaE(neutral, other)).toBeGreaterThanOrEqual(6);
    }
  });

  it('reserves status colours: they come from the status tokens and are never a categorical slot', () => {
    for (const name of ['good', 'warn', 'bad']) {
      expect(vars[`--chart-${name}`]).toMatch(/^var\(--(good|warn-fill|bad)\)$/);
      expect(categorical).not.toContain(token(vars, `--chart-${name}`));
    }
    const [good, warn, bad] = ['good', 'warn', 'bad'].map((name) => token(vars, `--chart-${name}`));
    expect(deltaE(good, warn)).toBeGreaterThanOrEqual(15);
    expect(deltaE(warn, bad)).toBeGreaterThanOrEqual(15);
    expect(deltaE(good, bad)).toBeGreaterThanOrEqual(15);
  });

  it('uses one hue for the sequential ramp, in even monotone steps towards "more"', () => {
    const ramp = Array.from({ length: 7 }, (_, i) => token(vars, `--chart-seq-${i + 1}`));
    const steps = ramp.map(lightness);
    for (let i = 1; i < steps.length; i += 1) {
      // more is darker on a light surface and lighter on a dark one
      const gap = mode === 'light' ? steps[i - 1] - steps[i] : steps[i] - steps[i - 1];
      expect(gap).toBeGreaterThanOrEqual(0.06);
    }
    const hues = ramp.map(hue);
    expect(Math.max(...hues) - Math.min(...hues)).toBeLessThanOrEqual(40);
    // the "most" end must read clearly; the "least" end is allowed to recede into the surface
    expect(contrast(ramp[6], surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(ramp[0], surface)).toBeLessThan(contrast(ramp[6], surface));
  });

  it('centres the diverging scale on a true grey, equally far from a warm arm and a cool arm', () => {
    const scale = ['neg-3', 'neg-2', 'neg-1', 'mid', 'pos-1', 'pos-2', 'pos-3'].map((step) => token(vars, `--chart-div-${step}`));
    const mid = scale[3];
    expect(chroma(mid)).toBeLessThanOrEqual(0.03); // no hue at the midpoint
    expect(Math.abs(deltaE(mid, scale[2]) - deltaE(mid, scale[4]))).toBeLessThanOrEqual(5); // leans to neither arm
    expect(cvdDeltaE(mid, scale[2])).toBeGreaterThanOrEqual(8);
    expect(cvdDeltaE(mid, scale[4])).toBeGreaterThanOrEqual(8);
    const isWarm = (colour: string) => hue(colour) < 110 || hue(colour) > 320;
    expect(scale.slice(0, 3).every(isWarm)).toBe(true);
    expect(scale.slice(4).some(isWarm)).toBe(false);
    // each arm steps steadily away from the midpoint, and the two arms mirror each other
    const away = scale.map((colour) => Math.abs(lightness(colour) - lightness(mid)));
    expect(away[2]).toBeLessThan(away[1]);
    expect(away[1]).toBeLessThan(away[0]);
    expect(away[4]).toBeLessThan(away[5]);
    expect(away[5]).toBeLessThan(away[6]);
    for (const k of [1, 2, 3]) expect(Math.abs(away[3 - k] - away[3 + k])).toBeLessThanOrEqual(0.02);
    // the two poles stay apart for colour-blind readers too
    expect(cvdDeltaE(scale[0], scale[6])).toBeGreaterThanOrEqual(8);
  });

  it('sets chart text in inks that clear 4.5:1 and keeps the grid a recessive hairline', () => {
    for (const ink of ['--chart-ink', '--chart-ink-2', '--chart-ink-3']) {
      expect(contrast(token(vars, ink), surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(vars, ink), token(vars, '--raised'))).toBeGreaterThanOrEqual(4.5); // tooltip surface
    }
    const grid = contrast(token(vars, '--chart-grid'), surface);
    const axis = contrast(token(vars, '--chart-axis'), surface);
    expect(grid).toBeGreaterThanOrEqual(1.1);
    expect(grid).toBeLessThanOrEqual(1.6);
    expect(axis).toBeGreaterThan(grid);
    expect(axis).toBeLessThan(3);
    // the outline of a no-value heatmap cell is visible, and is not a step of either scale
    expect(contrast(token(vars, '--chart-empty'), surface)).toBeGreaterThanOrEqual(1.5);
  });

  it('prints labels inside a fill in white or near-black only', () => {
    for (const slot of ['1', '2', '3', '4', '5', '6', '7', '8', 'neutral', 'good', 'warn', 'bad']) {
      expect(['#ffffff', '#0b0b0b']).toContain(token(vars, `--chart-on-${slot}`));
    }
    // the neutral fill changed lightness between modes — its label must still be the readable one
    const neutral = token(vars, '--chart-neutral');
    const on = token(vars, '--chart-on-neutral');
    expect(contrast(on, neutral)).toBeGreaterThanOrEqual(3);
  });
});

describe('labels printed inside a fill are readable', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('reach 4.5:1 on every series and neutral fill in %s mode', (_, vars) => {
    for (const slot of ['1', '2', '3', '4', '5', '6', '7', '8', 'neutral']) {
      const fill = token(vars, `--chart-${slot}`);
      const on = token(vars, `--chart-on-${slot}`);
      expect(contrast(on, fill), `--chart-on-${slot} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('texture stays opt-in', () => {
  it('is hidden by default and only switched on by print, forced colours or the data attribute', () => {
    const base = chartsCss.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    expect(base).toMatch(/\.chart-texture\s*\{\s*display:\s*none;/);
    // outside a media query, texture rules are always scoped to the opt-in attribute
    for (const rule of base.matchAll(/([^{}]*)\{[^{}]*(repeating-linear-gradient|display:\s*inline)[^{}]*\}/g)) {
      expect(rule[1]).toContain("[data-chart-texture='on']");
    }
    expect(chartsCss).toMatch(/@media print, \(forced-colors: active\)\s*\{\s*\.chart-texture\s*\{\s*display:\s*inline;/);
    // only the two sanctioned angles
    const angles = [...chartsCss.matchAll(/repeating-linear-gradient\((\d+)deg/g)].map((m) => m[1]);
    expect(new Set(angles)).toEqual(new Set(['45', '135']));
  });
});
