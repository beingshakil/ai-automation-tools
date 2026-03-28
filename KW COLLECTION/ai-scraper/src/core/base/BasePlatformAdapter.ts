/**
 * Base platform adapter that all platform implementations extend
 */

import {
  PlatformConfig,
  CollectionResult,
  IPlatformAdapter,
} from '@/types';
import { BaseUIController } from './BaseUIController';
import { BaseResponseParser, BatchParseResult } from './BaseResponseParser';
import { BaseSelectors } from './BaseSelectors';
import { wait, randomDelay } from '@/core/utils/wait';

export interface BatchProcessResult {
  success: boolean;
  batchResult: BatchParseResult;
  rawResponse: CollectionResult;
}

export abstract class BasePlatformAdapter implements IPlatformAdapter {
  protected config: PlatformConfig;
  protected ui!: BaseUIController;
  protected parser!: BaseResponseParser;
  protected selectors!: BaseSelectors;

  constructor(config: PlatformConfig) {
    this.config = config;
  }

  get platformId(): string {
    return this.config.id;
  }

  get platformName(): string {
    return this.config.name;
  }

  // Abstract methods - must be implemented by each platform
  abstract initialize(): Promise<void>;
  abstract isOnPlatformPage(): boolean;
  abstract waitForPageReady(timeout: number): Promise<boolean>;
  abstract inputPrompt(text: string): Promise<void>;
  abstract submitPrompt(): Promise<boolean>;
  abstract waitForResponse(timeout: number): Promise<CollectionResult>;
  abstract startNewChat(): Promise<void>;

  // Optional overrides with default implementations
  async selectModel?(modelId: string): Promise<boolean>;
  async setSystemPrompt?(prompt: string): Promise<boolean>;

  async processKeyword(keyword: string): Promise<CollectionResult> {
    try {
      await this.inputPrompt(keyword);
      await randomDelay(500, 1000);

      const submitted = await this.submitPrompt();
      if (!submitted) {
        return {
          success: false,
          error: 'Failed to submit prompt',
          reason: 'UNKNOWN',
          timestamp: Date.now(),
        };
      }

      return await this.waitForResponse(this.config.features.responseTimeout);
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        reason: 'UNKNOWN',
        timestamp: Date.now(),
      };
    }
  }

  /**
   * Process multiple keywords in a single prompt (batch processing).
   * Keywords are sent as newline-separated text.
   * Expects AI to return JSON array with results for each keyword.
   * @param keywords - Array of keywords to process
   * @param inputIds - Optional array of IDs corresponding to each keyword (for deterministic row matching)
   * @param systemPromptPrefix - Optional system prompt to prepend to the batch prompt
   */
  async processBatch(keywords: string[], inputIds?: string[], systemPromptPrefix?: string): Promise<BatchProcessResult> {
    // If only one keyword, use single keyword processing for backward compatibility
    if (keywords.length === 1) {
      // Prepend system prompt if provided
      let keywordText = keywords[0];
      if (systemPromptPrefix) {
        keywordText = `${systemPromptPrefix}\n\n${keywordText}`;
      }
      const result = await this.processKeyword(keywordText);
      return {
        success: result.success,
        rawResponse: result,
        batchResult: {
          success: result.success,
          results: [{
            keyword: keywords[0],
            result: result.data?.rawText || result.error || '',
          }],
        },
      };
    }

    try {
      // Format keywords with optional ID prefix for deterministic matching
      // Format: "[ID] keyword" if IDs provided, otherwise just "keyword"
      let batchPrompt = keywords.map((keyword, i) => {
        const id = inputIds?.[i];
        return id ? `[${id}] ${keyword}` : keyword;
      }).join('\n');

      // Prepend system prompt if provided
      if (systemPromptPrefix) {
        batchPrompt = `${systemPromptPrefix}\n\n${batchPrompt}`;
      }

      await this.inputPrompt(batchPrompt);
      await randomDelay(500, 1000);

      const submitted = await this.submitPrompt();
      if (!submitted) {
        return {
          success: false,
          rawResponse: {
            success: false,
            error: 'Failed to submit batch prompt',
            reason: 'UNKNOWN',
            timestamp: Date.now(),
          },
          batchResult: {
            success: false,
            results: keywords.map(k => ({ keyword: k, result: '' })),
            error: 'Failed to submit batch prompt',
          },
        };
      }

      // Wait for response
      const rawResponse = await this.waitForResponse(this.config.features.responseTimeout);

      if (!rawResponse.success) {
        return {
          success: false,
          rawResponse,
          batchResult: {
            success: false,
            results: keywords.map(k => ({ keyword: k, result: '' })),
            error: rawResponse.error,
          },
        };
      }

      // Fast path: table rows are already parsed by waitForResponse().
      // Avoid running expensive batch text strategies when table output exists.
      const hasTableRows = (rawResponse.data?.tables || []).some(
        (table) => table.rows.length > 0
      );
      if (hasTableRows) {
        return {
          success: true,
          rawResponse,
          batchResult: {
            success: true,
            results: keywords.map((keyword) => ({ keyword, result: '' })),
          },
        };
      }

      // Parse batch response - find the response element and parse JSON array
      const responseEl = this.parser.findLatestResponse();
      if (!responseEl) {
        return {
          success: false,
          rawResponse,
          batchResult: {
            success: false,
            results: keywords.map(k => ({ keyword: k, result: '' })),
            error: 'Could not find response element',
          },
        };
      }

      let batchResult = this.parser.parseBatchResponse(responseEl, keywords);

      // If JSON parsing failed but table data exists, mark as success
      // CollectionRunner will handle row-to-keyword association from rawResponse.data.tables
      if (!batchResult.success) {
        const table = rawResponse.data?.tables?.[0];
        if (table && table.rows.length > 0) {
          // Don't try to map rows to keywords here - tables can have multiple rows per keyword
          // Just return empty results and let CollectionRunner use the parsed table from rawResponse
          batchResult = {
            success: true,
            results: keywords.map((keyword) => ({
              keyword,
              result: '', // CollectionRunner will populate from table matching
            })),
          };
        }
      }

      return {
        success: batchResult.success || (rawResponse.data?.tables?.length ?? 0) > 0,
        rawResponse,
        batchResult,
      };
    } catch (error) {
      return {
        success: false,
        rawResponse: {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
          reason: 'UNKNOWN',
          timestamp: Date.now(),
        },
        batchResult: {
          success: false,
          results: keywords.map(k => ({ keyword: k, result: '' })),
          error: error instanceof Error ? error.message : 'Unknown error',
        },
      };
    }
  }

  protected async waitForStableResponse(
    timeout: number,
    stabilityDelay: number = 2000
  ): Promise<boolean> {
    const startTime = Date.now();
    let lastHash = '';

    while (Date.now() - startTime < timeout) {
      const response = this.parser.findLatestResponse();
      if (response) {
        const currentHash = this.parser.getContentHash(
          response.textContent || ''
        );

        if (currentHash === lastHash && currentHash.length > 10) {
          await wait(stabilityDelay);
          const finalResponse = this.parser.findLatestResponse();
          const finalHash = this.parser.getContentHash(
            finalResponse?.textContent || ''
          );

          if (finalHash === currentHash) {
            return true;
          }
        }

        lastHash = currentHash;
      }

      await wait(500);
    }

    return false;
  }

  protected getFeatures() {
    return this.config.features;
  }
}
