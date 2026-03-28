/**
 * Claude platform adapter
 */

import { BasePlatformAdapter } from '@/core/base';
import { PlatformConfig, CollectionResult, DEFAULT_SETTINGS } from '@/types';
import { ClaudeSelectors } from './ClaudeSelectors';
import { ClaudeUIController } from './ClaudeUIController';
import { ClaudeResponseParser } from './ClaudeResponseParser';
import {
  CLAUDE_NO_RESPONSE_IDLE_TIME,
  CLAUDE_RESPONSE_POLL_INTERVAL,
  CLAUDE_RESPONSE_SETTLE_TIME,
  CLAUDE_RESPONSE_TIMEOUT,
} from './claude.config';
import { wait } from '@/core/utils';
import { logger } from '@/core/services';

interface ClaudeResponseSnapshot {
  signature: string;
  responseCount: number;
}

export class ClaudeAdapter extends BasePlatformAdapter {
  protected selectors: ClaudeSelectors;
  protected ui: ClaudeUIController;
  protected parser: ClaudeResponseParser;

  constructor(config: PlatformConfig) {
    super(config);
    this.selectors = new ClaudeSelectors();
    this.ui = new ClaudeUIController(this.selectors);
    this.parser = new ClaudeResponseParser(this.selectors);
  }

  async initialize(): Promise<void> {
    logger.info('Initializing Claude adapter');
    await this.waitForPageReady(10000);
  }

  isOnPlatformPage(): boolean {
    return window.location.href.includes('claude.ai');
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

  async waitForResponse(timeout: number = CLAUDE_RESPONSE_TIMEOUT): Promise<CollectionResult> {
    void timeout;
    const baseline = this.getResponseSnapshot();

    // Wait for streaming to start (loading indicator or response count change)
    const streamingStarted = await this.waitForStreamingStart(10000);

    // If loading indicator was never seen, check if response count changed anyway
    // (can happen after page navigation where loading state is missed)
    if (!streamingStarted) {
      const current = this.getResponseSnapshot();
      if (current.responseCount <= baseline.responseCount && current.signature === baseline.signature) {
        logger.warn('Streaming never started and no new response detected');
      }
    }

    // Wait until a new Claude response appears and stops changing.
    const settled = await this.waitForNewResponseToSettle(baseline);

    // Parse response
    const responseEl = this.parser.findLatestResponse();
    if (!settled || !responseEl) {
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

  /**
   * Check if the previous response is "OK" or contains a markdown code block
   * Based on Claude's response HTML structure from a.html
   */
  isPreviousResponseValid(): boolean {
    const responseEl = this.parser.findLatestResponse();
    if (!responseEl) {
      logger.warn('No previous response found');
      return false;
    }

    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();

    // Check 1: Any atomic response body is exactly "OK" (case-insensitive)
    const bodyTexts = Array.from(
      responseEl.querySelectorAll('.font-claude-response-body')
    )
      .map((el) => normalize(el.textContent || ''))
      .filter(Boolean);

    if (bodyTexts.some((text) => text === 'ok')) {
      logger.info('Previous response is "OK" - valid');
      return true;
    }

    // Fallback: whole container text is exactly "OK"
    const responseText = normalize(responseEl.textContent || '');
    if (responseText === 'ok') {
      logger.info('Previous response is "OK" - valid');
      return true;
    }

    // Check 2: Response contains a markdown code block
    const codeBlock = responseEl.querySelector(
      'pre code, pre.code-block__code, .code-block__code, div[class*="code-block"] code, code.language-markdown'
    );
    if (codeBlock) {
      logger.info('Previous response contains markdown code block - valid');
      return true;
    }

    // Check 3: Look for "markdown" language indicator (from a.html structure)
    const markdownIndicator = responseEl.querySelector('.text-text-500.font-small');
    if (markdownIndicator && normalize(markdownIndicator.textContent || '').includes('markdown')) {
      logger.info('Previous response contains markdown indicator - valid');
      return true;
    }

    logger.warn('Previous response is neither "OK" nor markdown code block');
    return false;
  }

  async selectModel(modelId: string): Promise<boolean> {
    try {
      logger.info(`Selecting model: ${modelId}`);
      const success = await this.ui.selectModel(modelId);
      if (success) {
        logger.info(`Model "${modelId}" selected successfully`);
      } else {
        logger.warn(`Failed to select model "${modelId}" - model not found in dropdown`);
      }
      return success;
    } catch (error) {
      logger.error('Error selecting model:', error);
      return false;
    }
  }

  async setExtendedThinking(enabled: boolean): Promise<boolean> {
    try {
      logger.info(`Setting extended thinking: ${enabled}`);
      return await this.ui.setExtendedThinking(enabled);
    } catch (error) {
      logger.error('Error setting extended thinking:', error);
      return false;
    }
  }

  async startNewChat(): Promise<void> {
    const success = await this.ui.clickNewChat();
    if (!success) {
      // Try navigating directly
      window.location.href = 'https://claude.ai/new';
      await wait(3000);
    }

    // Wait for new chat to be ready
    await this.waitForPageReady(10000);
  }

  async setSystemPrompt(prompt: string): Promise<boolean> {
    try {
      // Check if URL is exactly "https://claude.ai/new" before inserting system prompt
      if (window.location.href !== 'https://claude.ai/new') {
        logger.warn('System prompt can only be inserted on a new chat page (https://claude.ai/new)');
        return false;
      }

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

  async waitForCurrentResponseToSettle(): Promise<void> {
    const { userSettings } = await chrome.storage.local.get('userSettings');
    const autoScroll = ({ ...DEFAULT_SETTINGS, ...userSettings }).autoScrollDuringGeneration;

    let snapshot = this.getResponseSnapshot();
    let lastActivityAt = Date.now() - CLAUDE_RESPONSE_SETTLE_TIME;

    while (true) {
      const loading = this.ui.isLoading();
      const current = this.getResponseSnapshot();

      if (loading || current.signature !== snapshot.signature || current.responseCount !== snapshot.responseCount) {
        lastActivityAt = Date.now();
        snapshot = current;
      }

      const hasResponse = current.signature.length > 0 || current.responseCount > 0;
      const idleEnough = Date.now() - lastActivityAt >= CLAUDE_RESPONSE_SETTLE_TIME;
      if (!loading && (!hasResponse || idleEnough)) {
        return;
      }

      if (autoScroll) this.ui.scrollToBottom();
      await wait(CLAUDE_RESPONSE_POLL_INTERVAL);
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

  private getResponseSnapshot(): ClaudeResponseSnapshot {
    const responseEl = this.parser.findLatestResponse();
    const normalizedText = (responseEl?.textContent || '').replace(/\s+/g, ' ').trim();

    return {
      signature: normalizedText ? this.parser.getContentHash(normalizedText) : '',
      responseCount: this.selectors.findAll('responseContainer').length,
    };
  }

  private async waitForNewResponseToSettle(baseline: ClaudeResponseSnapshot): Promise<boolean> {
    const { userSettings } = await chrome.storage.local.get('userSettings');
    const autoScroll = ({ ...DEFAULT_SETTINGS, ...userSettings }).autoScrollDuringGeneration;

    let current = baseline;
    let lastActivityAt = Date.now();
    let sawNewResponse = false;

    while (true) {
      const loading = this.ui.isLoading();
      const next = this.getResponseSnapshot();
      const hasNewContainer = next.responseCount > baseline.responseCount;
      const hasChangedContent = next.signature.length > 0 && next.signature !== baseline.signature;
      const hasNewResponse = loading || hasNewContainer || hasChangedContent;
      const hasActivity =
        loading ||
        next.signature !== current.signature ||
        next.responseCount !== current.responseCount;

      if (hasActivity) {
        lastActivityAt = Date.now();
      }

      if (hasNewResponse) {
        sawNewResponse = true;
      }

      current = next;

      const idleEnough = Date.now() - lastActivityAt >= CLAUDE_RESPONSE_SETTLE_TIME;
      if (sawNewResponse && !loading && idleEnough) {
        return true;
      }

      const noResponseStarted = !sawNewResponse && !loading;
      const idleWithoutResponse = Date.now() - lastActivityAt >= CLAUDE_NO_RESPONSE_IDLE_TIME;
      if (noResponseStarted && idleWithoutResponse) {
        logger.warn('Claude response never started after prompt submission');
        return false;
      }

      if (autoScroll) this.ui.scrollToBottom();
      await wait(CLAUDE_RESPONSE_POLL_INTERVAL);
    }
  }
}
