/**
 * Claude UI controller for DOM interactions
 */

import { BaseUIController } from '@/core/base';
import { ClaudeSelectors } from './ClaudeSelectors';
import { wait } from '@/core/utils';

export class ClaudeUIController extends BaseUIController {
  protected selectors: ClaudeSelectors;

  constructor(selectors: ClaudeSelectors) {
    super(selectors);
    this.selectors = selectors;
  }

  async typeInInput(text: string): Promise<void> {
    const input = this.selectors.findInputEditor();
    if (!input) {
      throw new Error('Input field not found');
    }

    const htmlInput = input as HTMLElement;

    // Focus the input first
    htmlInput.focus();
    await wait(100);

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
    await wait(100);

    // Dispatch additional events to ensure state update
    input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
    input.dispatchEvent(new Event('change', { bubbles: true }));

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
    return this.selectors.isStreaming() || this.selectors.hasStopButton() || this.selectors.hasLoadingIndicator();
  }

  scrollToBottom(): void {
    // Find the streaming or last response element
    const target = document.querySelector('[data-is-streaming="true"]')
      || (() => { const all = document.querySelectorAll('[data-is-streaming]'); return all.length ? all[all.length - 1] : null; })();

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

  /**
   * Close any open dropdown by pressing Escape, then verify it's gone.
   */
  private async closeDropdown(): Promise<void> {
    // Try pressing Escape on the active element or document
    const target = document.activeElement || document.body;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    await wait(200);

    // If menu is still open, click the model selector button to toggle it closed
    if (document.querySelector('[role="menu"]')) {
      const btn = this.selectors.findModelSelectorButton();
      if (btn) {
        (btn as HTMLElement).click();
        await wait(300);
      }
    }

    // Final check - if still open, try clicking body
    if (document.querySelector('[role="menu"]')) {
      document.body.click();
      await wait(200);
    }
  }

  /**
   * Read the current model name from the model selector button text.
   * The button contains text like "Sonnet 4.6" or "Opus 4.6".
   */
  getCurrentModel(): string | null {
    const btn = this.selectors.findModelSelectorButton();
    if (!btn) return null;
    // The first child div contains the model name in a nested whitespace-nowrap div
    const nameEl = btn.querySelector('.whitespace-nowrap');
    if (nameEl) {
      return (nameEl.textContent || '').trim();
    }
    // Fallback: get first meaningful text from the button
    const text = (btn.textContent || '').trim();
    // Remove "Extended" suffix and chevron text
    return text.replace(/Extended.*$/, '').trim() || null;
  }

  /**
   * Check if extended thinking is currently enabled by reading the button text.
   */
  isExtendedThinkingEnabled(): boolean {
    const btn = this.selectors.findModelSelectorButton();
    if (!btn) return false;
    const text = (btn.textContent || '').toLowerCase();
    return text.includes('extended');
  }

  private async openModelDropdown(): Promise<boolean> {
    // Close any existing dropdown first to get a clean state
    if (document.querySelector('[role="menu"]')) {
      await this.closeDropdown();
    }

    const selectorButton = this.selectors.findModelSelectorButton();
    if (!selectorButton) {
      return false;
    }
    (selectorButton as HTMLElement).click();

    // Poll for dropdown to appear (up to 2s)
    const startTime = Date.now();
    while (Date.now() - startTime < 2000) {
      await wait(200);
      if (document.querySelector('[role="menu"]')) {
        return true;
      }
    }
    return false;
  }

  /**
   * Wait until the model selector button reflects the expected model name.
   */
  private async verifyModelSelected(expectedModel: string, timeout: number = 5000): Promise<boolean> {
    const startTime = Date.now();
    while (Date.now() - startTime < timeout) {
      // Also wait for dropdown to close
      const menuGone = !document.querySelector('[role="menu"]');
      const current = this.getCurrentModel();
      if (menuGone && current && current === expectedModel) {
        return true;
      }
      await wait(300);
    }
    return false;
  }

  /**
   * Open the "More models" submenu by focusing the item and using keyboard navigation.
   * Returns true if the submenu appeared.
   */
  private async openMoreModelsSubmenu(moreModelsItem: HTMLElement): Promise<boolean> {
    // Method 1: Focus + ArrowRight (keyboard navigation for submenus)
    moreModelsItem.focus();
    await wait(100);
    moreModelsItem.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
    await wait(500);

    // Check if submenu appeared (there will be a second [role="menu"] in the DOM)
    const menus = document.querySelectorAll('[role="menu"]');
    if (menus.length >= 2) {
      return true;
    }

    // Method 2: Click the item (some implementations open submenu on click)
    moreModelsItem.click();
    await wait(500);
    if (document.querySelectorAll('[role="menu"]').length >= 2) {
      return true;
    }

    // Method 3: Dispatch multiple pointer/mouse events simulating real hover
    moreModelsItem.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, cancelable: true }));
    moreModelsItem.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true }));
    moreModelsItem.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    moreModelsItem.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await wait(600);
    if (document.querySelectorAll('[role="menu"]').length >= 2) {
      return true;
    }

    return false;
  }

  async selectModel(modelName: string): Promise<boolean> {
    // Step 0: Check if the desired model is already selected
    const currentModel = this.getCurrentModel();
    if (currentModel === modelName) {
      return true;
    }

    // Step 1: Open the model dropdown
    if (!await this.openModelDropdown()) {
      return false;
    }

    // Step 2: Search for model in visible menu items (main menu)
    const menu = document.querySelector('[role="menu"]');
    if (!menu) return false;

    let clicked = false;
    const menuItems = menu.querySelectorAll('[role="menuitem"]');
    for (const item of menuItems) {
      const fontUiEl = item.querySelector('.font-ui');
      const itemText = (fontUiEl?.textContent || '').trim();

      if (itemText === modelName) {
        (item as HTMLElement).click();
        clicked = true;
        break;
      }
    }

    // Step 3: Model not found in main menu -- try "More models" submenu
    if (!clicked) {
      for (const item of menuItems) {
        const itemText = (item.textContent || '').trim().toLowerCase();
        if (itemText.includes('more models')) {
          const submenuOpened = await this.openMoreModelsSubmenu(item as HTMLElement);
          if (submenuOpened) {
            // Search in the submenu (second [role="menu"] in DOM)
            const allMenus = document.querySelectorAll('[role="menu"]');
            const submenu = allMenus.length >= 2 ? allMenus[allMenus.length - 1] : null;
            const searchTarget = submenu || document;
            const allMenuItems = searchTarget.querySelectorAll('[role="menuitem"]');
            for (const subItem of allMenuItems) {
              const fontUiEl = subItem.querySelector('.font-ui');
              const subText = (fontUiEl?.textContent || '').trim();
              if (subText === modelName) {
                (subItem as HTMLElement).click();
                clicked = true;
                break;
              }
            }
          }
          break;
        }
      }
    }

    if (!clicked) {
      await this.closeDropdown();
      return false;
    }

    // Step 4: Verify the model was actually selected by polling the button text
    const verified = await this.verifyModelSelected(modelName);
    if (!verified) {
      await this.closeDropdown();
    }
    return verified;
  }

  async setExtendedThinking(enabled: boolean): Promise<boolean> {
    // Check if already in the desired state
    const currentlyEnabled = this.isExtendedThinkingEnabled();
    if (currentlyEnabled === enabled) {
      return true;
    }

    // Open the model dropdown
    if (!await this.openModelDropdown()) {
      return false;
    }

    // Find the extended thinking toggle within the menu
    const menuItems = document.querySelectorAll('[role="menuitem"]');
    for (const item of menuItems) {
      const itemText = (item.textContent || '').toLowerCase();
      if (itemText.includes('extended thinking')) {
        // The toggle is an input[role="switch"] inside a label
        const toggle = item.querySelector('input[role="switch"], input[type="checkbox"]');
        if (toggle) {
          const inputToggle = toggle as HTMLInputElement;
          const isCurrentlyOn = inputToggle.checked;

          if (isCurrentlyOn !== enabled) {
            // Click the label to toggle (direct input click may not propagate)
            const label = item.querySelector('label');
            if (label) {
              label.click();
            } else {
              inputToggle.click();
            }
            await wait(500);
          }

          // Close dropdown and verify
          await this.closeDropdown();

          // Verify the change took effect
          const nowEnabled = this.isExtendedThinkingEnabled();
          return nowEnabled === enabled;
        }
      }
    }

    // Close dropdown if toggle not found
    await this.closeDropdown();
    return false;
  }

  async waitForInputReady(timeout: number = 15000): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      const input = this.selectors.findInputEditor();
      if (input && (input as HTMLElement).isContentEditable) {
        return true;
      }
      await wait(300);
    }

    return false;
  }
}
