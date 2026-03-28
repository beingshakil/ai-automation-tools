/**
 * Claude platform configuration
 */

import { SelectorConfig } from '@/types';

export const claudeSelectors: SelectorConfig = {
  input: [
    'div[data-testid="chat-input"]',
    'div.tiptap.ProseMirror[contenteditable="true"]',
    'div.ProseMirror[contenteditable="true"]',
    'div[contenteditable="true"][data-placeholder]',
  ],
  submitButton: [
    'div[data-state] > button[aria-label="Send message"]',
    'button[aria-label="Send message"]:not([aria-haspopup]):not([aria-expanded])',
    'button[aria-label="Send message"]:last-of-type',
  ],
  responseContainer: [
    '[data-is-streaming]',
    'div.font-claude-response',
    '.standard-markdown',
    'div[data-testid="assistant-message"]',
    '.prose',
  ],
  loadingIndicator: [
    '[data-is-streaming="true"]',
    'button[aria-label="Stop generating"]',
    'button[aria-label*="Stop"]',
    'div.animate-pulse',
  ],
  newChatButton: [
    'a[aria-label="New chat"]',
    'a[href="/new"]',
    'button[data-testid="new-chat-button"]',
  ],
  stopButton: [
    'button[aria-label="Stop generating"]',
    'button[aria-label="Stop Response"]',
    'button[aria-label*="Stop"]',
  ],
  modelSelector: [
    'button[data-testid="model-selector-dropdown"]',
    'button[data-testid="model-selector"]',
    'button[aria-haspopup="menu"]',
  ],
};

export const CLAUDE_RESPONSE_TIMEOUT = 300000; // 5 minutes
export const CLAUDE_RESPONSE_POLL_INTERVAL = 500;
export const CLAUDE_RESPONSE_SETTLE_TIME = 3000;
export const CLAUDE_NO_RESPONSE_IDLE_TIME = 15000;
