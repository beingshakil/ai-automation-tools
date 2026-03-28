/**
 * ChatGPT platform configuration
 */

import { SelectorConfig } from '@/types';

export const chatgptSelectors: SelectorConfig = {
  input: [
    '#prompt-textarea',
    'div.ProseMirror[contenteditable="true"]',
    'div[contenteditable="true"]',
  ],
  submitButton: [
    'button#composer-submit-button[data-testid="send-button"]',
    'button[data-testid="send-button"]',
    'button[aria-label="Send prompt"]',
  ],
  responseContainer: [
    '[data-message-author-role="assistant"]',
    '.markdown.prose',
    '.text-message',
  ],
  loadingIndicator: [
    'button[data-testid="stop-button"]',
    'button[aria-label="Stop streaming"]',
  ],
  newChatButton: [
    'a[data-testid="create-new-chat-button"]',
    'a[href="/"]',
  ],
  stopButton: [
    'button[data-testid="stop-button"]',
    'button[aria-label="Stop streaming"]',
  ],
};

export const CHATGPT_RESPONSE_TIMEOUT = 120000; // 2 minutes
export const CHATGPT_STABILITY_DELAY = 2000;
