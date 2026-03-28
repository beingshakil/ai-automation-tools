/**
 * Base selector manager for DOM element discovery
 */

import { SelectorConfig } from '@/types';

export abstract class BaseSelectors {
  protected config: SelectorConfig;

  constructor(config: SelectorConfig) {
    this.config = config;
  }

  find(key: keyof SelectorConfig): Element | null {
    const selectors = this.config[key];
    if (!selectors) return null;

    for (const selector of selectors) {
      try {
        const element = document.querySelector(selector);
        if (element && this.isVisible(element)) {
          return element;
        }
      } catch {
        // Invalid selector, continue to next
      }
    }
    return null;
  }

  findAll(key: keyof SelectorConfig): Element[] {
    const selectors = this.config[key];
    if (!selectors) return [];

    for (const selector of selectors) {
      try {
        const elements = document.querySelectorAll(selector);
        if (elements.length > 0) {
          return Array.from(elements).filter((el) => this.isVisible(el));
        }
      } catch {
        // Invalid selector, continue to next
      }
    }
    return [];
  }

  protected isVisible(element: Element): boolean {
    const style = window.getComputedStyle(element);
    const htmlEl = element as HTMLElement;
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      htmlEl.offsetParent !== null
    );
  }

  updateSelector(key: keyof SelectorConfig, selectors: string[]): void {
    this.config[key] = selectors;
  }

  getConfig(): SelectorConfig {
    return { ...this.config };
  }
}
