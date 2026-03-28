/**
 * ChatGPT selector manager
 */

import { BaseSelectors } from '@/core/base';
import { chatgptSelectors } from './chatgpt.config';

export class ChatgptSelectors extends BaseSelectors {
  constructor() {
    super(chatgptSelectors);
  }

  findInputEditor(): Element | null {
    // Try specific selectors for ChatGPT's input
    const selectors = [
      '#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"]',
    ];

    for (const selector of selectors) {
      const input = document.querySelector(selector);
      if (input) {
        // Check if it's contenteditable or a textarea
        if ((input as HTMLElement).isContentEditable || input.tagName === 'TEXTAREA') {
          return input;
        }
      }
    }

    // Fallback to base implementation
    return this.find('input');
  }

  findSubmitButton(): Element | null {
    // Try specific selectors for ChatGPT's send button
    // Important: Must have data-testid="send-button", not "stop-button"
    const selectors = [
      'button#composer-submit-button[data-testid="send-button"]',
      'button[data-testid="send-button"]',
      'button[aria-label="Send prompt"]',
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

    // Fallback to base implementation
    return this.find('submitButton');
  }

  findLatestResponse(): Element | null {
    // Find all assistant response containers
    const responses = document.querySelectorAll('[data-message-author-role="assistant"]');
    if (responses.length > 0) {
      const lastResponse = responses[responses.length - 1];
      // Try to find the content container inside
      const content = lastResponse.querySelector('.markdown.prose, .markdown');
      return content || lastResponse;
    }

    // Fallback to base implementation
    const baseResponses = this.findAll('responseContainer');
    return baseResponses.length > 0 ? baseResponses[baseResponses.length - 1] : null;
  }

  findNewChatButton(): Element | null {
    // Try specific selectors for ChatGPT's new chat button
    const selectors = [
      'a[data-testid="create-new-chat-button"]',
      'a[href="/"]',
    ];

    for (const selector of selectors) {
      const button = document.querySelector(selector);
      if (button) {
        return button;
      }
    }

    return this.find('newChatButton');
  }

  isStreaming(): boolean {
    // Check if the stop button is present (indicates streaming)
    const stopButton = document.querySelector('button[data-testid="stop-button"]');
    return stopButton !== null;
  }

  hasStopButton(): boolean {
    return this.isStreaming();
  }
}
