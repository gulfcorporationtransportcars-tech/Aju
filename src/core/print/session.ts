/**
 * Print sessions — the DOM side of the print kit.
 *
 * A session is one "thing that can be printed right now": the document shown
 * in an open <PrintPreview>, or content mounted off-screen by `printNow`. While
 * a session is active:
 *  - <html> carries `print-doc-active`, and print.css hides every child of
 *    <body> except the session host (`[data-print-target]`), so only the
 *    document reaches the paper — however printing is started (our button,
 *    Ctrl+P, or the browser menu);
 *  - a `<style>` element carries the `@page` rules for the session's paper:
 *    A4 portrait, or an 80mm page exactly as tall as each receipt;
 *  - the window is held at scroll position 0 while a preview is open or a
 *    print is in progress, and put back afterwards (see `holdScroll`).
 */

export type PaperSize = 'a4' | 'receipt80';

export interface PrintOptions {
  /** Paper to print on. Defaults to the paper of the mounted preview. */
  paper?: PaperSize;
  /** Suggested PDF file name — becomes `document.title` while the print dialog is open. */
  fileName?: string;
}

export interface PrintSession {
  /** Direct child of <body> that contains the document. */
  host: HTMLElement;
  paper: () => PaperSize;
  /** Element whose unscaled height is the height of the document (sizes the receipt page). */
  content: () => HTMLElement | null;
  fileName: () => string | undefined;
  /** Called when the browser's print dialog closes. */
  onPrinted?: () => void;
  /** A full-screen preview: lock page scrolling and make everything behind it inert while it is open. */
  modal?: boolean;
}

const ACTIVE_CLASS = 'print-doc-active';
const LOCK_CLASS = 'print-preview-open';
const TARGET_ATTR = 'data-print-target';
const INERT_MARK = 'data-print-inert';
const PINNED_ATTR = 'data-print-pinned';
const PX_TO_MM = 25.4 / 96;
/** Page height used for a receipt that has not been laid out yet. */
const RECEIPT_FALLBACK_MM = 200;

const sessions: PrintSession[] = [];
let pageStyle: HTMLStyleElement | null = null;
let override: PrintOptions | null = null;
let savedTitle: string | null = null;
let heldScroll: { x: number; y: number } | null = null;
let printing = false;
let listening = false;
let beforePrintCount = 0;

function current(): PrintSession | undefined {
  return sessions[sessions.length - 1];
}

/** Millimetres of paper an element needs: rounded up, plus one so sub-pixel rounding can never push a line onto a second page. */
function slipHeightMm(element: HTMLElement | null): number {
  const px = element?.offsetHeight ?? 0;
  return px > 0 ? Math.ceil(px * PX_TO_MM) + 1 : RECEIPT_FALLBACK_MM;
}

/** The default `@page` rule for a paper. A receipt gets a page exactly as tall as its content. */
export function pageRuleFor(paper: PaperSize, content: HTMLElement | null): string {
  if (paper === 'receipt80') return `@page { size: 80mm ${slipHeightMm(content)}mm; margin: 0; }`;
  return a4PageRule(null);
}

/** A CSS string literal. */
const cssString = (text: string) => `"${text.replace(/[\\"]/g, '\\$&').replace(/[\n\r]/g, ' ')}"`;

/**
 * A4: the 7mm band under each page carries the page number ("2 / 3") at the outer edge and, for a single
 * document, its number at the other, so a continuation page always says what it belongs to. Paper is laid
 * out left to right in both languages.
 */
function a4PageRule(docNumber: string | null): string {
  const box = 'font-family: "IBM Plex Sans Arabic", system-ui, sans-serif; font-size: 7pt; color: #4b5563; vertical-align: top; padding-top: 1.2mm;';
  const number = docNumber ? `@bottom-left { content: ${cssString(docNumber)}; ${box} margin-left: 12mm; }` : '';
  return `@page { size: A4 portrait; margin: 0 0 7mm 0; ${number} @bottom-right { content: counter(page) " / " counter(pages); ${box} margin-right: 12mm; } }`;
}

/** A selector that matches exactly `element`: a chain of `:nth-child()` steps down from the session host. */
function pathSelector(host: Element, element: Element): string {
  const steps: string[] = [];
  for (let node: Element | null = element; node && node !== host; node = node.parentElement) {
    const siblings = node.parentElement ? Array.from(node.parentElement.children) : [node];
    steps.unshift(`:nth-child(${siblings.indexOf(node) + 1})`);
  }
  return [`[${TARGET_ATTR}]`, ...steps].join(' > ');
}

/**
 * The A4 sheets of a job share one page footer when their footers are
 * identical (always true for a single document): it is then pinned to the foot
 * of every printed page. Documents with different footers keep their own
 * in-flow footers instead.
 */
function pinnedFooter(host: HTMLElement): Element | null {
  const sheets = Array.from(host.querySelectorAll('.doc-sheet'));
  const twins = sheets.map((sheet) => sheet.querySelector('.doc-footer-pinned'));
  const first = twins[0];
  if (!first || twins.some((twin) => !twin || twin.innerHTML !== first.innerHTML)) return null;
  return first;
}

/**
 * Everything the print job needs beyond print.css: the `@page` size, one page
 * per receipt when several are printed together, and which footer is pinned.
 */
export function pageStyleFor(paper: PaperSize, host: HTMLElement, content: HTMLElement | null): string {
  if (paper === 'receipt80') {
    const slips = Array.from(host.querySelectorAll<HTMLElement>('.rcpt'));
    if (slips.length < 2) return pageRuleFor(paper, content);
    // Several receipts in one job: each gets a named page of its own height, so none ends in a blank tail.
    // The default page (browsers without named page sizes) is as tall as the tallest receipt.
    const heights = slips.map(slipHeightMm);
    const rules = [`@page { size: 80mm ${Math.max(...heights)}mm; margin: 0; }`];
    slips.forEach((slip, index) => {
      const name = `print-slip-${index + 1}`;
      rules.push(`@page ${name} { size: 80mm ${heights[index]}mm; margin: 0; }`);
      rules.push(`@media print { ${pathSelector(host, slip)} { page: ${name}; } }`);
    });
    return rules.join('\n');
  }
  const pinned = pinnedFooter(host);
  const sheets = Array.from(host.querySelectorAll<HTMLElement>('.doc-sheet'));
  const docNumber = sheets.length === 1 ? (sheets[0]!.dataset.docNumber ?? null) : null;
  const rule = paper === 'a4' ? a4PageRule(docNumber) : pageRuleFor(paper, content);
  return pinned ? `${rule}\n@media print { ${pathSelector(host, pinned)} { display: block; } }` : rule;
}

function writePageRule(): void {
  const session = current();
  if (!session) {
    pageStyle?.remove();
    pageStyle = null;
    return;
  }
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.setAttribute('data-print-page', '');
  }
  // Keep it last in <head> so it wins over any other @page rule.
  if (pageStyle.parentNode !== document.head || pageStyle.nextSibling) document.head.appendChild(pageStyle);
  const paper = override?.paper ?? session.paper();
  const css = pageStyleFor(paper, session.host, session.content());
  if (pageStyle.textContent !== css) pageStyle.textContent = css;
  // print.css pins the chosen footer to every page and lets the in-flow footers just reserve its room.
  session.host.toggleAttribute(PINNED_ATTR, paper === 'a4' && pinnedFooter(session.host) !== null);
}

/**
 * Printing lays fixed-position elements out against the window's scroll
 * position: with the page scrolled down, the pinned page footer would land
 * below the paper and vanish from every page. So the window is moved to the
 * top while a preview is open (it covers the page anyway) and while a print is
 * in progress, and returned to where it was afterwards.
 */
function holdScroll(): void {
  const x = window.scrollX;
  const y = window.scrollY;
  if (!x && !y) return;
  if (heldScroll === null) heldScroll = { x, y };
  window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
}

const sameSpot = (a: number, b: number) => Math.abs(a - b) < 1;

function releaseScroll(): void {
  if (heldScroll === null) return;
  const { x, y } = heldScroll;
  heldScroll = null;
  window.scrollTo({ left: x, top: y, behavior: 'instant' });
  // Right after printing the page can still be settling (parts that re-measure themselves once print mode
  // ends), which clamps the position short of where it was. Try again over the next frames — unless a new
  // session has taken over or something else has moved the page in the meantime.
  const settle = (attempts: number, lastX: number, lastY: number): void => {
    if (attempts === 0 || typeof requestAnimationFrame !== 'function') return;
    requestAnimationFrame(() => {
      if (heldScroll !== null || !sameSpot(window.scrollX, lastX) || !sameSpot(window.scrollY, lastY)) return;
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
      if (!sameSpot(window.scrollX, x) || !sameSpot(window.scrollY, y)) settle(attempts - 1, window.scrollX, window.scrollY);
    });
  };
  if (!sameSpot(window.scrollX, x) || !sameSpot(window.scrollY, y)) settle(3, window.scrollX, window.scrollY);
}

function hasModalSession(): boolean {
  return sessions.some((session) => session.modal);
}

function handleBeforePrint(): void {
  const session = current();
  if (!session) return;
  printing = true;
  holdScroll();
  writePageRule();
  const name = override?.fileName ?? session.fileName();
  if (name && savedTitle === null) {
    savedTitle = document.title;
    document.title = name;
  }
}

function restoreTitle(): void {
  if (savedTitle !== null) {
    document.title = savedTitle;
    savedTitle = null;
  }
}

function handleAfterPrint(): void {
  const session = current();
  restoreTitle();
  override = null;
  printing = false;
  if (!hasModalSession()) releaseScroll();
  writePageRule();
  session?.onPrinted?.();
}

function onNativeBeforePrint(): void {
  beforePrintCount += 1;
  handleBeforePrint();
}

/** While a modal preview is open, nothing behind it can be focused, clicked or read by assistive technology. */
function syncInert(modal: boolean): void {
  for (const element of Array.from(document.body.children)) {
    const isHost = sessions.some((session) => session.host === element);
    if (modal && !isHost && !element.hasAttribute('inert')) {
      element.setAttribute('inert', '');
      element.setAttribute(INERT_MARK, '');
    } else if ((!modal || isHost) && element.hasAttribute(INERT_MARK)) {
      element.removeAttribute('inert');
      element.removeAttribute(INERT_MARK);
    }
  }
}

function sync(): void {
  const root = document.documentElement;
  const top = current();
  const modal = hasModalSession();
  for (const session of sessions) {
    session.host.toggleAttribute(TARGET_ATTR, session === top);
    if (session !== top) session.host.removeAttribute(PINNED_ATTR);
  }
  root.classList.toggle(ACTIVE_CLASS, sessions.length > 0);
  root.classList.toggle(LOCK_CLASS, modal);
  syncInert(modal);
  if (sessions.length > 0 && !listening) {
    window.addEventListener('beforeprint', onNativeBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    listening = true;
  } else if (sessions.length === 0 && listening) {
    window.removeEventListener('beforeprint', onNativeBeforePrint);
    window.removeEventListener('afterprint', handleAfterPrint);
    listening = false;
    restoreTitle();
    override = null;
    printing = false;
  }
  if (modal) holdScroll();
  else if (!printing) releaseScroll();
  writePageRule();
}

/** Register a printable document. Returns the function that ends the session. */
export function openPrintSession(session: PrintSession): () => void {
  sessions.push(session);
  sync();
  return () => {
    const index = sessions.indexOf(session);
    if (index === -1) return;
    sessions.splice(index, 1);
    session.host.removeAttribute(TARGET_ATTR);
    session.host.removeAttribute(PINNED_ATTR);
    sync();
  };
}

/** Re-measure the current document and rewrite its `@page` rules (call when its size changes). */
export function refreshPrintPage(): void {
  if (sessions.length > 0) writePageRule();
}

/** Whether a document is mounted and ready to print. */
export function hasPrintSession(): boolean {
  return sessions.length > 0;
}

/** Whether `host` is the preview on top — the only one that should react to Escape and Tab. */
export function isTopPreview(host: HTMLElement): boolean {
  for (let index = sessions.length - 1; index >= 0; index--) {
    const session = sessions[index]!;
    if (session.modal) return session.host === host;
  }
  return false;
}

/**
 * Open the browser's print dialog for the current session. Returns `false`
 * when nothing is mounted to print.
 */
export function printCurrentSession(opts: PrintOptions = {}): boolean {
  if (!current() || typeof window.print !== 'function') return false;
  override = opts;
  // Set the page rule, scroll position and file name ourselves too: not every browser fires `beforeprint` before it snapshots the page.
  handleBeforePrint();
  window.print();
  return true;
}

/** How many native `beforeprint` events have been seen (lets `printNow` tell a real print from a no-op). */
export function nativePrintCount(): number {
  return beforePrintCount;
}
