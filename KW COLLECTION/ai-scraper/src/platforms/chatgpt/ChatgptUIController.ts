/**
 * ChatGPT UI controller for DOM interactions
 */

import { BaseUIController } from '@/core/base';
import { ChatgptSelectors } from './ChatgptSelectors';
import { wait } from '@/core/utils';

export class ChatgptUIController extends BaseUIController {
  protected selectors: ChatgptSelectors;

  constructor(selectors: ChatgptSelectors) {
    super(selectors);
    this.selectors = selectors;
  }

  async typeInInput(text: string): Promise<void> {
    // Wait for input to be truly ready (with retry)
    let input: Element | null = null;
    let attempts = 0;
    const maxAttempts = 10;

    while (attempts < maxAttempts) {
      input = this.selectors.findInputEditor();
      if (input) {
        const htmlInput = input as HTMLElement;
        // Check if the input is truly interactive
        if (htmlInput.isContentEditable || input.tagName === 'TEXTAREA') {
          // Try to focus - if it works, the input is ready
          htmlInput.focus();
          await wait(100);
          if (document.activeElement === htmlInput || htmlInput.contains(document.activeElement)) {
            break;
          }
        }
      }
      attempts++;
      await wait(300);
    }

    if (!input) {
      throw new Error('Input field not found after waiting');
    }

    const htmlInput = input as HTMLElement;

    // Ensure focus
    htmlInput.focus();
    await wait(150);

    // Check if it's a contenteditable div (ProseMirror) or textarea
    if (htmlInput.isContentEditable) {
      // Clear existing content using selection
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(input);
      selection?.removeAllRanges();
      selection?.addRange(range);
      await wait(50);

      // Delete selected content
      document.execCommand('delete', false);
      await wait(50);

      // Insert text using execCommand for proper ProseMirror event handling
      document.execCommand('insertText', false, text);
      await wait(150);

      // Dispatch additional events to ensure state update
      input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      input.dispatchEvent(new Event('change', { bubbles: true }));

      // Verify text was inserted, retry with alternative method if not
      await wait(100);
      const currentText = (input as HTMLElement).innerText || (input as HTMLElement).textContent || '';
      if (!currentText.includes(text.substring(0, Math.min(20, text.length)))) {
        // Alternative method: set innerHTML directly for ProseMirror
        (input as HTMLElement).innerHTML = `<p>${text}</p>`;
        input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      }
    } else {
      // Handle regular textarea
      const textarea = input as HTMLTextAreaElement;
      textarea.value = text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }

    await wait(200);
  }

  async clickSubmit(): Promise<boolean> {
    // Wait for button to be enabled (up to 2 seconds)
    let button: Element | null = null;
    const startTime = Date.now();

    while (Date.now() - startTime < 2000) {
      button = this.selectors.findSubmitButton();
      if (button && !(button as HTMLButtonElement).disabled) {
        break;
      }
      await wait(100);
    }

    if (!button) {
      return false;
    }

    // Final check if button is disabled
    if ((button as HTMLButtonElement).disabled) {
      return false;
    }

    (button as HTMLElement).click();
    return true;
  }

  async clickNewChat(): Promise<boolean> {
    const button = this.selectors.findNewChatButton();
    if (!button) {
      return false;
    }

    (button as HTMLElement).click();
    await wait(2000); // Wait for new chat to load
    return true;
  }

  isLoading(): boolean {
    return this.selectors.isStreaming() || this.selectors.hasStopButton();
  }

  scrollToBottom(): void {
    // Find the last assistant response element
    const target = (() => {
      const responses = document.querySelectorAll('[data-message-author-role="assistant"]');
      return responses.length ? responses[responses.length - 1] : null;
    })() || (() => {
      const proseEls = document.querySelectorAll('.markdown.prose');
      return proseEls.length ? proseEls[proseEls.length - 1] : null;
    })();

    if (target) {
      // Walk up from the target to find the nearest scrollable ancestor
      const scrollable = this.findScrollableAncestor(target);
      if (scrollable) {
        scrollable.scrollTo({ top: scrollable.scrollHeight, behavior: 'smooth' });
        return;
      }
    }

    // Last resort: scroll window to bottom
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }

  private findScrollableAncestor(el: Element): Element | null {
    let parent = el.parentElement;
    while (parent && parent !== document.documentElement) {
      const { overflowY } = window.getComputedStyle(parent);
      if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
        return parent;
      }
      parent = parent.parentElement;
    }
    return null;
  }

  async waitForInputReady(timeout: number = 15000): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      const input = this.selectors.findInputEditor();
      if (input) {
        const htmlInput = input as HTMLElement;
        // Check if contenteditable or textarea is available
        if (htmlInput.isContentEditable || input.tagName === 'TEXTAREA') {
          // Try to focus to verify it's truly interactive
          htmlInput.focus();
          await wait(50);
          if (document.activeElement === htmlInput || htmlInput.contains(document.activeElement)) {
            // Blur to restore state
            htmlInput.blur();
            return true;
          }
        }
      }
      await wait(300);
    }

    return false;
  }
}
