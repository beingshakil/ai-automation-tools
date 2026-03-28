/**
 * Collection runner - handles the keyword processing loop
 */

import {
  CollectedEntry,
  ProgressInfo,
  calculateProgress,
  DEFAULT_SETTINGS,
  ExpectedOutputFormat,
} from '@/types';
import { BasePlatformAdapter, ParseAttempt } from '@/core/base';
import { storage, stateManager, logger } from '@/core/services';
import { wait, cancellableWait, withRetry } from '@/core/utils';

interface RunnerConfig {
  keywords: string[];
  systemPrompt?: string;
  startIndex?: number;
  endIndex?: number;
  expectedOutputFormat?: ExpectedOutputFormat;
  prependInstructionToInput?: boolean;
  onProgress: (progress: ProgressInfo) => void;
  onComplete: () => void;
  onError: (error: Error) => void;
}

export class CollectionRunner {
  private platform: BasePlatformAdapter;
  private config: RunnerConfig;
  private settings = DEFAULT_SETTINGS;
  private running = false;
  private paused = false;
  private expandedKeywords: string[] = [];

  /** Whether the collection loop is currently active */
  get isActive(): boolean {
    return this.running;
  }

  constructor(platform: BasePlatformAdapter, config: RunnerConfig) {
    this.platform = platform;
    this.config = config;
  }

  async start(): Promise<void> {
    if (this.running) return;

    this.running = true;
    this.paused = false;

    await this.loadSettings();
    this.initializeState();
    await stateManager.persist(); // Persist immediately so popup can read 'running' status

    logger.info(`Starting collection with ${this.config.keywords.length} keywords`);

    try {
      await this.runCollection();
      // Only call onComplete if collection finished naturally (not stopped)
      if (!this.isStopped()) {
        this.config.onComplete();
      }
    } catch (error) {
      this.config.onError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    this.running = false;
    this.paused = false;
    stateManager.setStatus('stopped');
  }

  private isStopped(): boolean {
    return !this.running;
  }

  pause(): void {
    this.paused = true;
    stateManager.setStatus('paused');
  }

  resume(): void {
    this.paused = false;
    stateManager.setStatus('running');
  }

  /**
   * Continue collection from saved state (for stopped collections).
   * Unlike start(), this doesn't reset state - it continues from currentIndex.
   */
  async continueFromState(): Promise<void> {
    if (this.running) return;

    this.running = true;
    this.paused = false;

    await this.loadSettings();
    // NOTE: Not calling initializeState() - using existing state from storage
    stateManager.setStatus('running');
    await stateManager.persist();

    logger.info(`Continuing collection from index ${stateManager.get('currentIndex')}`);

    try {
      await this.runCollection();
      // Only call onComplete if collection finished naturally (not stopped)
      if (!this.isStopped()) {
        this.config.onComplete();
      }
    } catch (error) {
      this.config.onError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.running = false;
    }
  }

  private async loadSettings(): Promise<void> {
    const result = await chrome.storage.local.get('userSettings');
    this.settings = { ...DEFAULT_SETTINGS, ...result.userSettings };
  }

  private initializeState(): void {
    const startIndex = this.config.startIndex || 0;
    const endIndex = this.config.endIndex ?? startIndex + this.config.keywords.length;
    const repetition = this.settings.repetition || 1;
    const totalWithRepetition = this.config.keywords.length * repetition;
    stateManager.update({
      status: 'running',
      currentIndex: 0,
      totalKeywords: totalWithRepetition,
      completedKeywords: [],
      failedKeywords: [],
      promptsInCurrentChat: 0,
      systemPromptSent: false,
      startedAt: Date.now(),
      rangeStartIndex: startIndex,
      rangeEndIndex: endIndex,
      systemPrompt: this.config.systemPrompt || null,
      prependInstructionToInput: !!this.config.prependInstructionToInput,
    });
  }

  /**
   * Get the original keyword index from an expanded index (accounting for repetition)
   */
  private getOriginalKeywordIndex(expandedIndex: number): number {
    const repetition = this.settings.repetition || 1;
    return Math.floor(expandedIndex / repetition);
  }

  private async runCollection(): Promise<void> {
    const { systemPrompt } = this.config;
    const batchSize = this.settings.batchSize || 1;
    const repetition = this.settings.repetition || 1;

    // Expand keywords based on repetition setting
    // e.g., if repetition=3, ["a", "b"] becomes ["a", "a", "a", "b", "b", "b"]
    this.expandedKeywords = repetition > 1
      ? this.config.keywords.flatMap(k => Array(repetition).fill(k))
      : this.config.keywords;

    const keywords = this.expandedKeywords;

    // Select model if configured
    if (this.settings.selectedModel && this.platform.selectModel) {
      if (this.isStopped()) return;
      const modelSelected = await this.platform.selectModel(this.settings.selectedModel);
      if (!modelSelected) {
        logger.warn(`Could not select model "${this.settings.selectedModel}", continuing with current model`);
      }
    }

    // Set extended thinking to match configured preference (enable or disable)
    if (this.isClaudePlatform()) {
      if (this.isStopped()) return;
      const claudeAdapter = this.getClaudeAdapter();
      if (claudeAdapter && typeof claudeAdapter.setExtendedThinking === 'function') {
        await claudeAdapter.setExtendedThinking(this.settings.extendedThinkingEnabled);
      }
    }

    // Send system prompt if supported and provided (only if NOT prepending to every input).
    // Claude has stricter gating and is handled by ensureClaudeSessionReadyForUserData().
    if (systemPrompt && this.platform.setSystemPrompt && !this.config.prependInstructionToInput && !this.isClaudePlatform()) {
      if (this.isStopped()) return;
      const sent = await this.platform.setSystemPrompt(systemPrompt);
      stateManager.set('systemPromptSent', !!sent);
    }

    // Process keywords in batches
    for (let i = stateManager.get('currentIndex'); i < keywords.length; i += batchSize) {
      // Check for stop/pause
      if (this.isStopped()) break;
      while (this.paused && this.running) {
        if (await cancellableWait(500, () => this.isStopped())) break;
      }
      if (this.isStopped()) break;

      // Get batch of keywords (may be smaller than batchSize for last batch)
      const batch = keywords.slice(i, Math.min(i + batchSize, keywords.length));

      // Check if we need to start a new chat
      if (this.shouldStartNewChat()) {
        if (this.isStopped()) break;
        await this.startNewChat();
        if (this.isStopped()) break;
      }

      // Claude-specific gate: ALWAYS validate previous response and URL before any user data.
      if (this.isClaudePlatform()) {
        const ready = await this.ensureClaudeSessionReadyForUserData();
        if (!ready) {
          logger.error('Claude session not ready after recovery attempts - marking batch as failed');
          batch.forEach(keyword => stateManager.addFailed(keyword));
          this.reportProgress(batch[0], i);
          continue;
        }
      }

      // Process batch with retry
      if (this.isStopped()) break;
      await this.processBatchWithRetry(batch, i);

      // Always advance currentIndex after processing (even if failed or stopped mid-batch)
      // to avoid re-processing the same batch on resume in an infinite loop
      stateManager.set('currentIndex', i + batchSize);

      // Update progress (report last keyword in batch, total processed so far)
      const lastKeyword = batch[batch.length - 1];
      this.reportProgress(lastKeyword, Math.min(i + batch.length, keywords.length));

      // Persist state after each batch to keep popup in sync
      await stateManager.persist();

      // Check if stopped after persisting (so resume picks up next batch)
      if (this.isStopped()) break;

      // Delay before next prompt (cancellable)
      if (await cancellableWait(this.settings.delayBetweenPrompts, () => this.isStopped())) break;
    }

    // Process retry queue (only if not stopped)
    if (!this.isStopped()) {
      await this.processRetryQueue();
    }
  }

  private async processKeywordWithRetry(keyword: string, keywordIndex: number): Promise<void> {
    // Prepend system instruction if flag is enabled
    let promptText = keyword;
    if (this.config.prependInstructionToInput && this.config.systemPrompt) {
      promptText = `${this.config.systemPrompt}\n\n${keyword}`;
    }

    const result = await withRetry(
      async () => {
        const response = await this.platform.processKeyword(promptText);

        if (!response.success) {
          throw new Error(response.error || 'Collection failed');
        }

        return response;
      },
      {
        maxAttempts: this.settings.retryEnabled ? this.settings.maxRetries : 1,
        delay: this.settings.retryDelay,
      }
    ).catch((error) => {
      logger.warn(`Failed to collect for "${keyword}": ${error.message}`);
      stateManager.addFailed(keyword);
      return { success: false, error: error.message, timestamp: Date.now() };
    });

    // Get input ID and row data for this keyword
    const inputId = await storage.keywords.getInputId(keywordIndex);
    const inputRowData = await storage.keywords.getRowData(keywordIndex);

    // Save result
    const entry: CollectedEntry = {
      platform: this.platform.platformId,
      keyword,
      inputId,
      inputRowData: inputRowData || undefined,
      result: result as any,
      retryCount: 0,
      collectedAt: new Date().toISOString(),
    };

    await storage.data.append(entry);

    if (result.success) {
      stateManager.addCompleted(keyword);
    }

    stateManager.set('promptsInCurrentChat', stateManager.get('promptsInCurrentChat') + 1);
  }

  private async processBatchWithRetry(keywords: string[], batchStartIndex: number): Promise<void> {
    // Get inputIds for deterministic row matching (map expanded index to original index for storage lookup)
    const keywordIndices = keywords.map((_, idx) => {
      const expandedIndex = batchStartIndex + idx;
      return (this.config.startIndex || 0) + this.getOriginalKeywordIndex(expandedIndex);
    });
    const inputIds = await storage.keywords.getInputIds(keywordIndices);
    const normalizedInputIds = inputIds.map((id, idx) => id ?? String(keywordIndices[idx] + 1));
    const inputRowDataList = await storage.keywords.getRowDataBatch(keywordIndices);

    // Get system prompt prefix if prependInstructionToInput is enabled
    const systemPromptPrefix = this.config.prependInstructionToInput && this.config.systemPrompt
      ? this.config.systemPrompt
      : undefined;

    const maxAttempts = this.isClaudePlatform()
      ? 3
      : (this.settings.retryEnabled ? this.settings.maxRetries : 1);

    let lastError = '';
    let result: any = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (this.isStopped()) break;

      if (this.isClaudePlatform()) {
        const ready = await this.ensureClaudeSessionReadyForUserData();
        if (!ready) {
          lastError = 'Claude session preflight failed';
          if (attempt < maxAttempts) {
            await this.recoverClaudeSession();
            // Extra stabilization after recovery
            await this.platform.waitForPageReady(10000);
            await wait(2000);
            continue;
          }
          break;
        }
      }

      try {
        const response = await this.platform.processBatch(
          keywords,
          normalizedInputIds,
          systemPromptPrefix
        );

        if (!response.success) {
          throw new Error(response.batchResult.error || 'Batch collection failed');
        }

        const hasTableRows = (response.rawResponse.data?.tables || []).some(
          (table) => table.rows.length > 0
        );
        const hasItemResults = response.batchResult.results.some(
          (item) => item.result && item.result.trim() !== ''
        );
        if (!hasTableRows && !hasItemResults) {
          throw new Error('Batch response had no parsable rows/results');
        }

        result = response;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        logger.warn(`Failed to collect batch (attempt ${attempt}/${maxAttempts}): ${lastError}`);

        if (attempt < maxAttempts) {
          if (this.isClaudePlatform()) {
            await this.recoverClaudeSession();
            // Extra stabilization after recovery to avoid "No response found" on next attempt
            await this.platform.waitForPageReady(10000);
            await wait(2000);
          } else {
            await wait(this.settings.retryDelay);
          }
        }
      }
    }

    if (!result) {
      logger.warn(`Failed to collect batch after ${maxAttempts} attempts: ${lastError}`);
      keywords.forEach(keyword => stateManager.addFailed(keyword));
      result = {
        success: false,
        batchResult: {
          success: false,
          results: keywords.map(k => ({ keyword: k, result: '' })),
          error: lastError || 'Batch collection failed',
        },
        rawResponse: { success: false, error: lastError || 'Batch collection failed', timestamp: Date.now() },
      };
    }

    // Log parse attempts if available
    const parseAttempts = 'parseAttempts' in result.batchResult ? result.batchResult.parseAttempts : undefined;
    if (parseAttempts) {
      const successfulStrategy = parseAttempts.find((a: ParseAttempt) => a.success);
      if (successfulStrategy) {
        logger.info(`Batch parse succeeded with strategy '${successfulStrategy.strategy}': ${successfulStrategy.reason}`);
      } else {
        logger.warn(`All batch parse strategies failed:`);
        parseAttempts.forEach((a: ParseAttempt) => {
          logger.warn(`  - ${a.strategy}: ${a.reason}`);
        });
      }
    }

    const rawResponseData = 'data' in result.rawResponse ? result.rawResponse.data : undefined;
    // Pick the table with the most rows (HTML tables may be truncated by the DOM,
    // while markdown tables from code blocks typically have all rows)
    const allTables = rawResponseData?.tables || [];
    const parsedTable = allTables.length > 0
      ? allTables.reduce((best: { headers: string[]; rows: Record<string, string>[] }, table: { headers: string[]; rows: Record<string, string>[] }) =>
        table.rows.length > best.rows.length ? table : best)
      : undefined;
    const parsedTableRows: Record<string, string>[] = parsedTable?.rows || [];
    const hasParsedTable = !!parsedTable && parsedTableRows.length > 0;
    const rowsByBatchIndex = new Map<number, Record<string, string>[]>();

    if (hasParsedTable) {
      const normalize = (value: string) => value.trim().toLowerCase();
      // Normalize for fuzzy matching: remove punctuation and extra spaces
      const normalizeForMatch = (value: string) =>
        value.trim().toLowerCase().replace(/[,.:;'"!?()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
      // Extract ID from bracket format: "[5743]" or "[5743] text" -> "5743"
      const extractId = (value: string) =>
        value.replace(/^\[([^\]]+)\].*$/, '$1').trim();

      const headerIndexByName = new Map<string, number>();
      parsedTable!.headers.forEach((header: string, index: number) => {
        headerIndexByName.set(normalize(header), index);
      });

      // Use IDs already retrieved at the start of this method
      const keywordIndexByValue = new Map<string, number>();
      const keywordIndexByFuzzy = new Map<string, number>();
      const idIndexByValue = new Map<string, number>();

      keywords.forEach((keyword, idx) => {
        keywordIndexByValue.set(normalize(keyword), idx);
        keywordIndexByFuzzy.set(normalizeForMatch(keyword), idx);
      });

      normalizedInputIds.forEach((id, idx) => {
        idIndexByValue.set(normalize(id), idx);
      });

      const getCellValue = (row: Record<string, string>, headerName: string): string | undefined => {
        const idx = headerIndexByName.get(headerName);
        if (idx === undefined) return undefined;
        const header = parsedTable!.headers[idx];
        return row[header];
      };

      // Find best matching keyword index for a given value using fuzzy matching
      const findBestMatch = (value: string): number | undefined => {
        const normalizedValue = normalizeForMatch(value);

        // Exact match first
        let idx = keywordIndexByValue.get(normalize(value));
        if (idx !== undefined) return idx;

        // Fuzzy match
        idx = keywordIndexByFuzzy.get(normalizedValue);
        if (idx !== undefined) return idx;

        // Partial match: check if the value is contained in any keyword or vice versa
        for (const [fuzzyKeyword, keywordIdx] of keywordIndexByFuzzy) {
          if (fuzzyKeyword.includes(normalizedValue) || normalizedValue.includes(fuzzyKeyword)) {
            return keywordIdx;
          }
        }

        return undefined;
      };

      const primaryHeaderCandidates = ['input', 'keyword', 'query', 'term', 'search', 'phrase'];
      const hasAnyPrimaryHeader = primaryHeaderCandidates.some((name) => headerIndexByName.has(name));

      for (const row of parsedTableRows) {
        let matchedIndex: number | undefined;

        // PRIORITY 1: Match by ID column (most reliable, deterministic)
        if (headerIndexByName.has('id')) {
          const idValue = getCellValue(row, 'id');
          if (idValue) {
            // Extract ID from bracket format if present: "[5743]" -> "5743"
            const extractedId = extractId(idValue);
            const idx = idIndexByValue.get(normalize(extractedId));
            if (idx !== undefined) {
              matchedIndex = idx;
            }
          }
        }

        // PRIORITY 2: Match by primary header columns (Input, Keyword, etc.)
        if (matchedIndex === undefined && hasAnyPrimaryHeader) {
          for (const name of primaryHeaderCandidates) {
            const value = getCellValue(row, name);
            if (value) {
              matchedIndex = findBestMatch(value);
              if (matchedIndex !== undefined) break;
            }
          }
        }

        if (matchedIndex === undefined) {
          for (const cell of Object.values(row)) {
            matchedIndex = findBestMatch(String(cell));
            if (matchedIndex !== undefined) break;
          }
        }

        // Fallback for single keyword: assign all rows to it
        if (matchedIndex === undefined && keywords.length === 1) {
          matchedIndex = 0;
        }

        if (matchedIndex !== undefined) {
          const existing = rowsByBatchIndex.get(matchedIndex) || [];
          existing.push(row);
          rowsByBatchIndex.set(matchedIndex, existing);
        }
      }

      // Log row-to-keyword mapping results
      const mappedKeywords: string[] = [];
      const unmappedKeywords: string[] = [];
      keywords.forEach((keyword, idx) => {
        const rowCount = rowsByBatchIndex.get(idx)?.length || 0;
        if (rowCount > 0) {
          mappedKeywords.push(`${keyword} (${rowCount} rows)`);
        } else {
          unmappedKeywords.push(keyword);
        }
      });

      if (mappedKeywords.length > 0) {
        logger.info(`Table row mapping: ${mappedKeywords.length}/${keywords.length} keywords matched`);
      }
      if (unmappedKeywords.length > 0) {
        logger.warn(`Table row mapping: ${unmappedKeywords.length} keywords had no matching rows: ${unmappedKeywords.join(', ')}`);
      }
    }

    // Save results for each keyword in the batch (single storage write for performance)
    const entries: CollectedEntry[] = [];
    for (let idx = 0; idx < result.batchResult.results.length; idx++) {
      const item = result.batchResult.results[idx];
      // Map expanded index to original index for storage lookup (accounting for repetition)
      const expandedIndex = batchStartIndex + idx;
      const keywordIndex = (this.config.startIndex || 0) + this.getOriginalKeywordIndex(expandedIndex);
      const tableRowsForKeyword = hasParsedTable ? rowsByBatchIndex.get(idx) || [] : [];
      const hasTableRows = tableRowsForKeyword.length > 0;
      const inputId = normalizedInputIds[idx] ?? String(keywordIndex + 1);
      const inputRowData = inputRowDataList[idx];

      const entry: CollectedEntry = {
        platform: this.platform.platformId,
        keyword: item.keyword,
        inputId,
        inputRowData: inputRowData || undefined,
        result: {
          success: hasTableRows || (result.success && item.result !== ''),
          data: hasTableRows
            ? {
              format: 'table',
              // Avoid duplicating the full batch raw text in every per-keyword entry.
              rawText: '',
              tables: [{ headers: parsedTable!.headers, rows: tableRowsForKeyword }],
            }
            : (item.result ? { format: 'paragraph', rawText: item.result } : undefined),
          error: item.result === '' && !hasTableRows ? 'No result in batch response' : undefined,
          timestamp: Date.now(),
        } as any,
        retryCount: 0,
        collectedAt: new Date().toISOString(),
      };

      entries.push(entry);

      if (hasTableRows || (result.success && item.result !== '')) {
        stateManager.addCompleted(item.keyword);
      } else if (!keywords.includes(item.keyword) || (item.result === '' && !hasTableRows)) {
        // Only mark as failed if not already marked
        const failed = stateManager.get('failedKeywords');
        if (!failed.includes(item.keyword)) {
          stateManager.addFailed(item.keyword);
        }
      }
    }
    await storage.data.appendMany(entries);

    // Increment prompts counter once for the batch (not per keyword)
    stateManager.set('promptsInCurrentChat', stateManager.get('promptsInCurrentChat') + 1);
  }

  private shouldStartNewChat(): boolean {
    const promptsInChat = stateManager.get('promptsInCurrentChat');
    return promptsInChat >= this.settings.promptsPerChat;
  }

  private async startNewChat(): Promise<void> {
    logger.info('Starting new chat');
    await this.platform.startNewChat();
    stateManager.set('promptsInCurrentChat', 0);
    stateManager.set('systemPromptSent', false);

    // Re-send system prompt if needed (only if NOT prepending to every input)
    if (this.config.systemPrompt && this.platform.setSystemPrompt && !this.config.prependInstructionToInput) {
      if (this.isStopped()) return;
      const sent = await this.platform.setSystemPrompt(this.config.systemPrompt);
      stateManager.set('systemPromptSent', !!sent);
    }

    // Re-select model after new chat (model resets to default)
    if (this.settings.selectedModel && this.platform.selectModel) {
      if (this.isStopped()) return;
      await this.platform.selectModel(this.settings.selectedModel);
    }

    // Re-set extended thinking after new chat to match configured preference
    if (this.isClaudePlatform()) {
      const claudeAdapter = this.getClaudeAdapter();
      if (claudeAdapter && typeof claudeAdapter.setExtendedThinking === 'function') {
        await claudeAdapter.setExtendedThinking(this.settings.extendedThinkingEnabled);
      }
    }

    // Wait for new chat to be ready (cancellable)
    await cancellableWait(2000, () => this.isStopped());
  }

  private async processRetryQueue(): Promise<void> {
    while (!this.isStopped()) {
      const keyword = stateManager.popFromRetryQueue();
      if (!keyword) break;

      // Find the index of this keyword in the runner's list, then add startIndex offset
      const localIndex = this.config.keywords.indexOf(keyword);
      const keywordIndex = (this.config.startIndex || 0) + (localIndex >= 0 ? localIndex : 0);
      await this.processKeywordWithRetry(keyword, keywordIndex);
      if (this.isStopped()) break;

      // Cancellable delay between retries
      if (await cancellableWait(this.settings.delayBetweenPrompts, () => this.isStopped())) break;
    }
  }

  private reportProgress(keyword: string, current: number): void {
    // Use expanded keywords length to account for repetition
    const total = this.expandedKeywords.length;
    const progress = calculateProgress(
      current,
      total,
      stateManager.get('completedKeywords').length,
      stateManager.get('failedKeywords').length,
      keyword,
      stateManager.get('startedAt'),
      stateManager.get('totalPausedMs')
    );

    this.config.onProgress(progress);
  }

  private isClaudePlatform(): boolean {
    return this.platform.platformId === 'claude';
  }

  private getClaudeAdapter(): any | null {
    if (!this.isClaudePlatform()) return null;
    return this.platform as any;
  }

  private async validatePreviousResponseWithRetries(maxAttempts: number = 3): Promise<boolean> {
    const claudeAdapter = this.getClaudeAdapter();
    if (!claudeAdapter || typeof claudeAdapter.isPreviousResponseValid !== 'function') {
      return true;
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (typeof claudeAdapter.waitForCurrentResponseToSettle === 'function') {
        await claudeAdapter.waitForCurrentResponseToSettle();
      }

      if (claudeAdapter.isPreviousResponseValid()) {
        return true;
      }

      if (attempt < maxAttempts) {
        await wait(1500);
      }
    }

    return false;
  }

  private async recoverClaudeSession(): Promise<boolean> {
    if (!this.isClaudePlatform()) return true;
    if (this.isStopped()) return false;

    await this.platform.startNewChat();
    stateManager.set('promptsInCurrentChat', 0);
    stateManager.set('systemPromptSent', false);

    // Re-select model after session recovery
    if (this.settings.selectedModel && this.platform.selectModel) {
      await this.platform.selectModel(this.settings.selectedModel);
    }

    // Re-set extended thinking after session recovery to match configured preference
    if (this.isClaudePlatform()) {
      const claudeAdapter = this.getClaudeAdapter();
      if (claudeAdapter && typeof claudeAdapter.setExtendedThinking === 'function') {
        await claudeAdapter.setExtendedThinking(this.settings.extendedThinkingEnabled);
      }
    }

    // When prepending instruction to every input, skip standalone system prompt.
    // The first keyword message will carry the instruction, which works as the first message from /new.
    if (this.config.prependInstructionToInput && this.config.systemPrompt) {
      return true;
    }

    // Must send system prompt on exact https://claude.ai/new before user data.
    if (this.config.systemPrompt && this.platform.setSystemPrompt) {
      const sent = await this.platform.setSystemPrompt(this.config.systemPrompt);
      stateManager.set('systemPromptSent', !!sent);
      if (!sent) {
        return false;
      }
    } else if (window.location.href === 'https://claude.ai/new') {
      logger.error('Cannot send user data from https://claude.ai/new without a system prompt');
      return false;
    }

    return this.validatePreviousResponseWithRetries(3);
  }

  private async ensureClaudeSessionReadyForUserData(): Promise<boolean> {
    if (!this.isClaudePlatform()) return true;
    if (this.isStopped()) return false;

    // When prepending instruction to every input, the keyword message carries the instruction,
    // so it's safe to send from /new without a standalone system prompt.
    if (this.config.prependInstructionToInput && this.config.systemPrompt) {
      return true;
    }

    // Requirement: if URL is exactly /new, do not send user data yet.
    if (window.location.href === 'https://claude.ai/new') {
      return this.recoverClaudeSession();
    }

    const valid = await this.validatePreviousResponseWithRetries(3);
    if (valid) return true;

    // Requirement: if validation fails 3 times, move to /new, send system prompt, then continue.
    return this.recoverClaudeSession();
  }
}
