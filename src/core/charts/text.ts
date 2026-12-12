/**
 * Text measurement for SVG labels. SVG has no `text-overflow`, so labels are
 * measured (canvas) and truncated with an ellipsis before they are drawn —
 * a label is never clipped by, or allowed to overflow, its slot.
 */
import { useSyncExternalStore } from 'react';

export type TextDirection = 'rtl' | 'ltr';

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
const LTR_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

/**
 * Base direction of a label from its first strong character, so an Arabic
 * name reads right-to-left and a number, plate or document code stays
 * left-to-right whatever the page direction is.
 */
export function textDirection(text: string): TextDirection {
  for (const char of text) {
    if (RTL_CHAR.test(char)) return 'rtl';
    if (LTR_CHAR.test(char)) return 'ltr';
  }
  return 'ltr';
}

/**
 * Wrap caller-formatted text (a number, an amount) in a first-strong isolate so
 * it keeps its own direction inside a kit sentence: "الهدف 85%" stays 85%.
 */
export const isolate = (text: string): string => `\u2068${text}\u2069`;

export interface TextStyle {
  /** Font size in px. Default 12. */
  size?: number;
  /** Font weight. Default 400. */
  weight?: number;
}

let context: CanvasRenderingContext2D | null | undefined;
let family: string | undefined;
const cache = new Map<string, number>();

function measuringContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  context = null;
  // jsdom (unit tests) has no 2D canvas — fall back to the estimate below.
  if (typeof document === 'undefined' || typeof CanvasRenderingContext2D === 'undefined') return context;
  try {
    context = document.createElement('canvas').getContext('2d');
  } catch {
    context = null;
  }
  return context;
}

function fontFamily(): string {
  if (family === undefined) {
    family = (typeof document !== 'undefined' && getComputedStyle(document.documentElement).fontFamily) || 'sans-serif';
  }
  return family;
}

/** Rough advance widths (em) used only where a canvas is unavailable. */
function estimateWidth(text: string, size: number): number {
  let em = 0;
  for (const char of text) {
    if (char === ' ') em += 0.26;
    else if (/[0-9]/.test(char)) em += 0.6;
    else if (/[.,:;'|!()[\]/-]/.test(char)) em += 0.32;
    else if (/[A-Z%]/.test(char)) em += 0.66;
    else if (RTL_CHAR.test(char)) em += 0.52;
    else em += 0.55;
  }
  return em * size;
}

/** Rendered width of `text` in px in the UI typeface. */
export function measureText(text: string, style: TextStyle = {}): number {
  if (!text) return 0;
  const { size = 12, weight = 400 } = style;
  const ctx = measuringContext();
  if (!ctx) return estimateWidth(text, size);
  const font = `${weight} ${size}px ${fontFamily()}`;
  const key = `${font}|${text}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  ctx.font = font;
  const width = ctx.measureText(text).width;
  if (cache.size > 4000) cache.clear();
  cache.set(key, width);
  return width;
}

/** Widest of a list of labels. */
export function maxTextWidth(labels: Iterable<string>, style?: TextStyle): number {
  let widest = 0;
  for (const label of labels) widest = Math.max(widest, measureText(label, style));
  return widest;
}

export interface FittedText {
  text: string;
  truncated: boolean;
  width: number;
}

/** Shorten `text` with an ellipsis so it fits `maxWidth`. The full label stays available to the tooltip. */
export function fitText(text: string, maxWidth: number, style?: TextStyle): FittedText {
  const full = measureText(text, style);
  if (full <= maxWidth) return { text, truncated: false, width: full };
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length - 1;
  let best = '';
  let bestWidth = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = `${chars.slice(0, mid).join('').trimEnd()}…`;
    const width = measureText(candidate, style);
    if (width <= maxWidth) {
      best = candidate;
      bestWidth = width;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { text: best, truncated: true, width: bestWidth };
}

/* Web fonts load after first paint; measurements taken before that are stale. */
let fontEpoch = 0;
const listeners = new Set<() => void>();
let listening = false;

function subscribeFonts(listener: () => void): () => void {
  listeners.add(listener);
  if (!listening && typeof document !== 'undefined' && document.fonts?.addEventListener) {
    listening = true;
    document.fonts.addEventListener('loadingdone', () => {
      fontEpoch += 1;
      cache.clear();
      family = undefined;
      listeners.forEach((notify) => notify());
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Re-render (and re-measure) when web fonts finish loading. Returns a counter to use as a memo dependency. */
export function useFontEpoch(): number {
  return useSyncExternalStore(
    subscribeFonts,
    () => fontEpoch,
    () => 0,
  );
}
