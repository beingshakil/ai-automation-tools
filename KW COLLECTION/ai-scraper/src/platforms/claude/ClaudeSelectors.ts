/**
 * Claude selector manager
 */

import { BaseSelectors } from '@/core/base';
import { claudeSelectors } from './claude.config';

export class ClaudeSelectors extends BaseSelectors {
  constructor() {
    super(claudeSelectors);
  }

  findInputEditor(): Element | null {
    // Try specific selectors for Claude's input
    const selectors = [
      'div[data-testid="chat-input"]',
      'div.tiptap.ProseMirror[contenteditable="true"]',
      'div.ProseMirror[contenteditable="true"]',
    ];

    for (const selector of selectors) {
      const input = document.querySelector(selector);
      if (input && (input as HTMLElement).isContentEditable) {
        return input;
      }
    }

    // Fallback to base implementation
    return this.find('input');
  }

  findSubmitButton(): Element | null {
    // Try specific selectors for Claude's send button
    const selectors = [
      'div[data-state] > button[aria-label="Send message"]',
      'button[aria-label="Send message"]:not([aria-haspopup])',
    ];

    for (const selector of selectors) {
      const button = document.querySelector(selector);
      if (button) {
        const style = window.getComputedStyle(button);
        // Only check display and visibility, not offsetParent (fails for fixed elements)
        if (style.display !== 'none' && style.visibility !== 'hidden') {
          return button;
        }
      }
    }

    // Fallback to base implementation
    return this.find('submitButton');
  }

  findLatestResponse(): Element | null {
    const pickLast = (root: ParentNode, selector: string): Element | null => {
      const nodes = root.querySelectorAll(selector);
      return nodes.length > 0 ? nodes[nodes.length - 1] : null;
    };

    // Find all completed response containers (not streaming)
    const completedResponses = document.querySelectorAll('[data-is-streaming="false"]');
    if (completedResponses.length > 0) {
      const lastResponse = completedResponses[completedResponses.length - 1];
      // Claude messages often include a thinking block (row-start-1) and final answer (row-start-2).
      // Prefer row-start-2 and always pick the last matching content block.
      const content =
        pickLast(lastResponse, '.row-start-2 .standard-markdown') ||
        pickLast(lastResponse, '.row-start-2 .font-claude-response') ||
        pickLast(lastResponse, '.standard-markdown') ||
        pickLast(lastResponse, '.font-claude-response');
      return content || lastResponse;
    }

    // Fallback 1: If streaming markers are missing, use the latest final-answer block pattern.
    const rowStart2Content =
      pickLast(document, '.row-start-2 .standard-markdown') ||
      pickLast(document, '.row-start-2 .font-claude-response');
    if (rowStart2Content) {
      return rowStart2Content;
    }

    // Fallback to base implementation
    const responses = this.findAll('responseContainer');
    return responses.length > 0 ? responses[responses.length - 1] : null;
  }

  findNewChatButton(): Element | null {
    return this.find('newChatButton');
  }

  isStreaming(): boolean {
    const streaming = document.querySelector('[data-is-streaming="true"]');
    return streaming !== null;
  }

  hasStopButton(): boolean {
    return this.find('stopButton') !== null;
  }

  hasLoadingIndicator(): boolean {
    return this.find('loadingIndicator') !== null;
  }

  findModelSelectorButton(): Element | null {
    // Direct query bypassing isVisible (offsetParent is null for fixed-position elements)
    const selectors = [
      'button[data-testid="model-selector-dropdown"]',
      'button[data-testid="model-selector"]',
    ];

    for (const selector of selectors) {
      const button = document.querySelector(selector);
      if (button) {
        const style = window.getComputedStyle(button);
        if (style.display !== 'none' && style.visibility !== 'hidden') {
          return button;
        }
      }
    }

    // Fallback: find a button with aria-haspopup that contains a known model name
    const candidates = document.querySelectorAll('button[aria-haspopup="menu"]');
    const knownModels = ['opus', 'sonnet', 'haiku', 'claude'];
    for (const btn of candidates) {
      const text = (btn.textContent || '').toLowerCase();
      const style = window.getComputedStyle(btn);
      if (knownModels.some(m => text.includes(m)) && style.display !== 'none' && style.visibility !== 'hidden') {
        return btn;
      }
    }

    return null;
  }
}
