/**
 * Platform configurations
 */

import { PlatformConfig } from '@/types';

export const CLAUDE_CONFIG: PlatformConfig = {
  id: 'claude',
  name: 'Claude',
  urlPattern: /^https:\/\/claude\.ai/,
  baseUrl: 'https://claude.ai',
  selectors: {
    input: [
      'div[data-testid="chat-input"]',
      'div.tiptap.ProseMirror[contenteditable="true"]',
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-placeholder]',
    ],
    submitButton: [
      'button[aria-label="Send message"]',
      'button[aria-label="Send Message"]',
    ],
    responseContainer: [
      '[data-is-streaming]',
      '.prose',
      '[data-testid="assistant-message"]',
    ],
    loadingIndicator: [
      '[data-is-streaming="true"]',
      'button[aria-label="Stop generating"]',
    ],
    newChatButton: [
      'button[aria-label="New chat"]',
      'a[href="/new"]',
    ],
  },
  features: {
    supportsSystemPrompt: true,
    supportsNewChat: true,
    supportsModelSelection: true,
    supportsStreaming: true,
    maxInputLength: 100000,
    responseTimeout: 300000,
  },
};

export const CHATGPT_CONFIG: PlatformConfig = {
  id: 'chatgpt',
  name: 'ChatGPT',
  urlPattern: /^https:\/\/(chat\.openai\.com|chatgpt\.com)/,
  baseUrl: 'https://chatgpt.com',
  selectors: {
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
  },
  features: {
    supportsSystemPrompt: true,
    supportsNewChat: true,
    supportsModelSelection: true,
    supportsStreaming: true,
    maxInputLength: 32000,
    responseTimeout: 120000,
  },
};

export const GEMINI_CONFIG: PlatformConfig = {
  id: 'gemini',
  name: 'Gemini',
  urlPattern: /^https:\/\/gemini\.google\.com/,
  baseUrl: 'https://gemini.google.com',
  selectors: {
    input: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
    ],
    submitButton: [
      'button.send-button:not(.stop)',
      'button[aria-label="Send message"]',
    ],
    responseContainer: [
      'message-content.model-response-text',
      '.model-response-text',
    ],
    loadingIndicator: [
      'button.send-button.stop',
      '.avatar_spinner_animation',
    ],
    newChatButton: [
      'a[href="/app"]',
      'button[aria-label="New chat"]',
    ],
  },
  features: {
    supportsSystemPrompt: false,
    supportsNewChat: true,
    supportsModelSelection: true,
    supportsStreaming: true,
    maxInputLength: 30000,
    responseTimeout: 180000,
  },
};

export const LMARENA_CONFIG: PlatformConfig = {
  id: 'lmarena',
  name: 'LM Arena',
  urlPattern: /^https:\/\/(lmarena\.ai|chat\.lmsys\.org)/,
  baseUrl: 'https://lmarena.ai',
  selectors: {
    input: [
      'textarea[data-testid="textbox"]',
      'textarea',
    ],
    submitButton: [
      'button[data-testid="submit-button"]',
      'button.submit',
    ],
    responseContainer: [
      '.message-content',
      '.bot-message',
    ],
    loadingIndicator: [
      '.loading',
      'button:disabled',
    ],
    newChatButton: [
      'button[data-testid="new-chat"]',
    ],
  },
  features: {
    supportsSystemPrompt: false,
    supportsNewChat: true,
    supportsModelSelection: false,
    supportsStreaming: true,
    maxInputLength: 16000,
    responseTimeout: 180000,
  },
};

export const AISTUDIO_CONFIG: PlatformConfig = {
  id: 'aistudio',
  name: 'AI Studio',
  urlPattern: /^https:\/\/aistudio\.google\.com/,
  baseUrl: 'https://aistudio.google.com',
  selectors: {
    input: [
      'textarea.prompt-input',
      'ms-autosize-textarea textarea',
    ],
    submitButton: [
      'button.run-button',
      'button[aria-label="Run"]',
    ],
    responseContainer: [
      '.response-container',
      '.model-response',
    ],
    loadingIndicator: [
      '.loading-indicator',
      'button[aria-label="Stop"]',
    ],
    newChatButton: [
      'button[aria-label="New prompt"]',
    ],
    systemPromptInput: [
      'textarea.system-instructions',
    ],
  },
  features: {
    supportsSystemPrompt: true,
    supportsNewChat: true,
    supportsModelSelection: true,
    supportsStreaming: true,
    maxInputLength: 30000,
    responseTimeout: 180000,
  },
};

export const ALL_PLATFORM_CONFIGS = [
  CLAUDE_CONFIG,
  CHATGPT_CONFIG,
  GEMINI_CONFIG,
  LMARENA_CONFIG,
  AISTUDIO_CONFIG,
];
