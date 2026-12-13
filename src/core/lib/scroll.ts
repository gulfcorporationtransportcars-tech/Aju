/**
 * Bring an element to the top of the page area. `element.scrollIntoView()` is
 * not used on purpose: it scrolls every ancestor it can, the document
 * included, and would push the workspace's top bar out of sight. Only the
 * scrolling area the element sits in is moved here.
 */
function scrollingParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/** Scroll the page area so `element` sits `gap` pixels under its top edge. */
export function scrollToInPage(element: HTMLElement | null, gap = 16): void {
  if (!element) return;
  const scroller = scrollingParent(element);
  if (!scroller) return;
  scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - gap;
}
