/**
 * Base UI controller for platform interactions
 */

import { BaseSelectors } from './BaseSelectors';
import { wait } from '@/core/utils/wait';

export abstract class BaseUIController {
  protected selectors: BaseSelectors;

  constructor(selectors: BaseSelectors) {
    this.selectors = selectors;
  }

  // Abstract methods to implement per platform
  abstract typeInInput(text: string): Promise<void>;
  abstract clickSubmit(): Promise<boolean>;
  abstract clickNewChat(): Promise<boolean>;
  abstract isLoading(): boolean;
  abstract scrollToBottom(): void;

  async waitForElement(
    selectorKey: string,
    timeout: number = 5000
  ): Promise<Element | null> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      const element = this.selectors.find(selectorKey as any);
      if (element) return element;
      await wait(200);
    }

    return null;
  }

  async waitForNoLoading(timeout: number = 30000): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      if (!this.isLoading()) {
        await wait(1000); // Stability check
        if (!this.isLoading()) return true;
      }
      await wait(500);
    }

    return false;
  }

  protected dispatchInputEvents(element: Element): void {
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(
      new KeyboardEvent('keyup', { bubbles: true, key: 'a' })
    );
  }

  protected async clearInput(element: Element): Promise<void> {
    const inputEl = element as HTMLInputElement | HTMLTextAreaElement;
    if ('value' in inputEl) {
      inputEl.value = '';
    } else if (element.textContent !== null) {
      element.textContent = '';
    }
    this.dispatchInputEvents(element);
  }
}
