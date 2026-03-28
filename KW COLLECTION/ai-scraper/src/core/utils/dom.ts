/**
 * DOM utility functions
 */

export function isVisible(element: Element): boolean {
  const style = window.getComputedStyle(element);
  const htmlEl = element as HTMLElement;

  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.opacity !== '0' &&
    htmlEl.offsetParent !== null
  );
}

export function getTextContent(element: Element | null): string {
  return element?.textContent?.trim() || '';
}

export function setTextContent(element: Element, text: string): void {
  if ('value' in element) {
    (element as HTMLInputElement).value = text;
  } else {
    element.textContent = text;
  }
}

export function scrollIntoView(element: Element): void {
  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export function findByText(
  selector: string,
  text: string,
  parent: Element = document.body
): Element | null {
  const elements = parent.querySelectorAll(selector);
  return Array.from(elements).find((el) =>
    el.textContent?.toLowerCase().includes(text.toLowerCase())
  ) || null;
}

export function dispatchClick(element: Element): void {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}
