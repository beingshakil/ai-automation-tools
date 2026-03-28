/**
 * ChatGPT platform adapter
 */

import { BasePlatformAdapter } from '@/core/base';
import { PlatformConfig, CollectionResult, DEFAULT_SETTINGS } from '@/types';
import { ChatgptSelectors } from './ChatgptSelectors';
import { ChatgptUIController } from './ChatgptUIController';
import { ChatgptResponseParser } from './ChatgptResponseParser';
import { CHATGPT_RESPONSE_TIMEOUT, CHATGPT_STABILITY_DELAY } from './chatgpt.config';
import { wait } from '@/core/utils';
import { logger } from '@/core/services';

export class ChatgptAdapter extends BasePlatformAdapter {
  protected selectors: ChatgptSelectors;
  protected ui: ChatgptUIController;
  protected parser: ChatgptResponseParser;

  constructor(config: PlatformConfig) {
    super(config);
    this.selectors = new ChatgptSelectors();
    this.ui = new ChatgptUIController(this.selectors);
    this.parser = new ChatgptResponseParser(this.selectors);
  }

  async initialize(): Promise<void> {
    logger.info('Initializing ChatGPT adapter');
    await this.waitForPageReady(10000);
  }

  isOnPlatformPage(): boolean {
    return /chatgpt\.com|chat\.openai\.com/.test(window.location.href);
  }

  async waitForPageReady(timeout: number): Promise<boolean> {
    return this.ui.waitForInputReady(timeout);
  }

  async inputPrompt(text: string): Promise<void> {
    await this.ui.typeInInput(text);
  }

  async submitPrompt(): Promise<boolean> {
    const success = await this.ui.clickSubmit();
    if (success) {
      await wait(500); // Wait for submission to register
    }
    return success;
  }

  async waitForResponse(timeout: number = CHATGPT_RESPONSE_TIMEOUT): Promise<CollectionResult> {
    const startTime = Date.now();
    const { userSettings } = await chrome.storage.local.get('userSettings');
    const autoScroll = ({ ...DEFAULT_SETTINGS, ...userSettings }).autoScrollDuringGeneration;

    // Wait for streaming to start
    await this.waitForStreamingStart(10000);

    // Wait for streaming to complete
    while (Date.now() - startTime < timeout) {
      if (!this.ui.isLoading()) {
        await wait(CHATGPT_STABILITY_DELAY);

        // Double-check it's really done
        if (!this.ui.isLoading()) {
          break;
        }
      }

      if (autoScroll) this.ui.scrollToBottom();
      await wait(500);
    }

    // Parse response
    const responseEl = this.parser.findLatestResponse();
    if (!responseEl) {
      return {
        success: false,
        error: 'No response found',
        reason: 'NO_RESPONSE',
        timestamp: Date.now(),
      };
    }

    // Get settings for parsing options
    const result = await chrome.storage.local.get('userSettings');
    const settings = { ...DEFAULT_SETTINGS, ...result.userSettings };
    return this.parser.parseResponse(responseEl, {
      extractCodeBlockOnly: settings.extractCodeBlockOnly,
      expectedFormat: settings.expectedOutputFormat,
    });
  }

  async startNewChat(): Promise<void> {
    // Try to click the new chat button first
    const newChatButton = document.querySelector('a[data-testid="create-new-chat-button"]') ||
                          document.querySelector('a[href="/"]');

    if (newChatButton) {
      (newChatButton as HTMLElement).click();
      await wait(2000);
    } else {
      // Fallback: Navigate directly to ChatGPT
      window.location.href = 'https://chatgpt.com';
      await wait(3000);
    }

    // Wait for new chat to be ready
    await this.waitForPageReady(10000);
  }

  async setSystemPrompt(prompt: string): Promise<boolean> {
    try {
      logger.info('Sending system prompt as first message');

      // Wait for input to be ready
      const ready = await this.waitForPageReady(5000);
      if (!ready) {
        logger.error('Input not ready for system prompt');
        return false;
      }

      // Input the system prompt
      await this.inputPrompt(prompt);

      // Submit the prompt
      const submitted = await this.submitPrompt();
      if (!submitted) {
        logger.error('Failed to submit system prompt');
        return false;
      }

      // Wait for the response to complete
      await this.waitForResponse(this.config.features.responseTimeout);

      // Wait a bit for the chat to stabilize
      await wait(1000);

      logger.info('System prompt sent successfully');
      return true;
    } catch (error) {
      logger.error('Error sending system prompt:', error);
      return false;
    }
  }

  private async waitForStreamingStart(timeout: number): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      if (this.ui.isLoading()) {
        return true;
      }
      await wait(200);
    }

    return false;
  }
}
