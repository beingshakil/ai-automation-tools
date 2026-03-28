/**
 * Content script orchestrator - coordinates collection workflow
 */

import {
  MessageAction,
  ExtensionMessage,
  StartCollectionPayload,
  CollectionStatus,
  ClaudeUsageData,
  DEFAULT_SETTINGS,
} from '@/types';
import { BasePlatformAdapter } from '@/core/base';
import { messageBus, stateManager, logger, storage } from '@/core/services';
import { parseResetDuration, formatDuration } from '@/core/utils';
import { CollectionRunner } from './CollectionRunner';
import { FloatingProgress } from './ui/FloatingProgress';

export class ContentOrchestrator {
  private platform: BasePlatformAdapter;
  private runner: CollectionRunner | null = null;
  private floatingProgress: FloatingProgress;
  private usageRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private cooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private cooldownIntervalTimer: ReturnType<typeof setInterval> | null = null;

  constructor(platform: BasePlatformAdapter) {
    this.platform = platform;
    this.floatingProgress = new FloatingProgress();
  }

  async initialize(): Promise<void> {
    logger.info('Initializing content orchestrator');

    await this.platform.initialize();
    this.setupMessageHandlers();
    await this.checkForResume();

    logger.info('Content orchestrator ready');
  }

  private setupMessageHandlers(): void {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message)
        .then(sendResponse)
        .catch((error) => sendResponse({ success: false, error: error.message }));
      return true;
    });
  }

  private async handleMessage(message: ExtensionMessage): Promise<any> {
    switch (message.action) {
      case MessageAction.PING:
        return {
          pong: true,
          platform: this.platform.platformId,
          ready: true,
        };

      case MessageAction.START_COLLECTION:
        return this.startCollection(message as StartCollectionPayload);

      case MessageAction.STOP_COLLECTION:
        return this.stopCollection();

      case MessageAction.PAUSE_COLLECTION:
        return this.pauseCollection();

      case MessageAction.RESUME_COLLECTION:
        return this.resumeCollection();

      case MessageAction.CLEAR_PROGRESS:
        return this.clearProgress();

      default:
        return { handled: false };
    }
  }

  private async startCollection(payload: StartCollectionPayload): Promise<any> {
    if (stateManager.isCollecting()) {
      return { success: false, error: 'Collection already in progress' };
    }

    const { keywords, systemPrompt, startIndex, endIndex, expectedOutputFormat, prependInstructionToInput } = payload;

    if (!keywords?.length) {
      return { success: false, error: 'No keywords provided' };
    }

    // Wait for page to be ready
    const ready = await this.platform.waitForPageReady(10000);
    if (!ready) {
      return { success: false, error: 'Page not ready' };
    }

    // Initialize runner
    this.runner = new CollectionRunner(this.platform, {
      keywords,
      systemPrompt,
      startIndex,
      endIndex,
      expectedOutputFormat,
      prependInstructionToInput,
      onProgress: (progress) => this.sendProgress(progress),
      onComplete: () => this.onCollectionComplete(),
      onError: (error) => this.onCollectionError(error),
    });

    // Show floating progress
    this.floatingProgress.show();
    this.floatingProgress.setStatus('running');

    // Set status early so checkUsageLimit's isCollecting() guard passes
    stateManager.setStatus('running');

    // Check usage BEFORE starting the runner to prevent race condition
    // where first batch gets processed while usage fetch is still in-flight
    // Retry once if the first fetch fails (e.g., service worker waking up)
    const usageFetched = await this.fetchAndDisplayUsageWithRetry();

    // If usage check triggered cooldown, don't start the runner yet.
    // exitCooldown() will call runner.start() when cooldown expires.
    if (stateManager.get('status') === 'cooldown') {
      return { success: true };
    }

    // If usage fetch failed entirely and usage limit is enabled, don't start blindly
    if (!usageFetched && await this.isUsageLimitEnabled()) {
      logger.warn('Cannot verify usage limit, entering precautionary cooldown');
      await this.enterCooldown(5 * 60 * 1000, 'unknown', 0);
      return { success: true };
    }

    // Start collection
    this.runner.start();
    this.startUsageRefresh();

    return { success: true };
  }

  private async stopCollection(): Promise<any> {
    this.clearCooldownTimers();

    if (this.runner) {
      this.runner.stop();
    }
    stateManager.setStatus('stopped');
    stateManager.set('cooldownEndsAt', null);
    await stateManager.persist();

    // Stop usage refresh and hide floating progress
    this.stopUsageRefresh();
    this.floatingProgress.clearCooldown();
    this.floatingProgress.hide();

    return { success: true };
  }

  private async pauseCollection(): Promise<any> {
    if (this.runner) {
      this.runner.pause();
    }
    stateManager.setStatus('paused');
    stateManager.set('pausedAt', Date.now());
    await stateManager.persist();

    // Update floating progress status
    this.floatingProgress.setStatus('paused');

    return { success: true };
  }

  private async resumeCollection(): Promise<any> {
    // Restore state from storage first
    const restored = await stateManager.restore();
    if (!restored) {
      return { success: false, error: 'No state to resume' };
    }

    const status = stateManager.get('status');

    // If runner exists and collection was only paused or in cooldown (loop still running), just unpause
    if (this.runner && (status === 'paused' || status === 'cooldown')) {
      stateManager.setStatus('running');
      const pausedAt = stateManager.get('pausedAt');
      if (pausedAt) {
        const currentPaused = stateManager.get('totalPausedMs') || 0;
        stateManager.set('totalPausedMs', currentPaused + (Date.now() - pausedAt));
        stateManager.set('pausedAt', null);
      }
      this.floatingProgress.show();
      this.sendRestoredProgress();
      this.floatingProgress.setStatus('running');

      // Check usage BEFORE resuming the runner to avoid processing while over limit
      // Retry once if the first fetch fails (e.g., service worker waking up)
      const usageFetched = await this.fetchAndDisplayUsageWithRetry();

      if (stateManager.get('status') === 'cooldown') {
        return { success: true };
      }

      // If usage fetch failed entirely and usage limit is enabled, don't resume blindly
      if (!usageFetched && await this.isUsageLimitEnabled()) {
        logger.warn('Cannot verify usage limit, entering precautionary cooldown');
        await this.enterCooldown(5 * 60 * 1000, 'unknown', 0);
        return { success: true };
      }

      this.runner.resume();
      await stateManager.persist();
      this.startUsageRefresh();
      return { success: true };
    }

    // For stopped collections, we need to create a new runner and continue from saved index
    // Get keywords from storage using the original range (if available)
    const keywordsFile = await storage.keywords.get();
    if (!keywordsFile?.keywords?.length) {
      return { success: false, error: 'No keywords found to resume' };
    }
    const rangeStart = stateManager.get('rangeStartIndex') ?? 0;
    const storedRangeEnd = stateManager.get('rangeEndIndex');
    const rangeEnd = storedRangeEnd ?? rangeStart + stateManager.get('totalKeywords');
    const resumeKeywords = keywordsFile.keywords.slice(rangeStart, rangeEnd);
    if (!resumeKeywords.length) {
      return { success: false, error: 'No keywords found in saved range' };
    }

    // Wait for page to be ready
    const ready = await this.platform.waitForPageReady(10000);
    if (!ready) {
      return { success: false, error: 'Page not ready' };
    }

    // Create new runner with the original keywords
    this.runner = new CollectionRunner(this.platform, {
      keywords: resumeKeywords,
      systemPrompt: stateManager.get('systemPrompt') || undefined,
      startIndex: rangeStart,
      endIndex: rangeEnd,
      prependInstructionToInput: stateManager.get('prependInstructionToInput') || false,
      onProgress: (progress) => this.sendProgress(progress),
      onComplete: () => this.onCollectionComplete(),
      onError: (error) => this.onCollectionError(error),
    });

    this.floatingProgress.show();
    this.sendRestoredProgress();
    this.floatingProgress.setStatus('running');

    // Ensure status is 'running' so checkUsageLimit's guard passes
    stateManager.setStatus('running');

    // Check usage BEFORE starting the runner to avoid processing while over limit
    // Retry once if the first fetch fails (e.g., service worker waking up)
    const usageFetched = await this.fetchAndDisplayUsageWithRetry();

    if (stateManager.get('status') === 'cooldown') {
      return { success: true };
    }

    // If usage fetch failed entirely and usage limit is enabled, don't resume blindly
    if (!usageFetched && await this.isUsageLimitEnabled()) {
      logger.warn('Cannot verify usage limit, entering precautionary cooldown');
      await this.enterCooldown(5 * 60 * 1000, 'unknown', 0);
      return { success: true };
    }

    // Continue from saved state (doesn't reset currentIndex)
    this.runner.continueFromState();
    this.startUsageRefresh();

    return { success: true };
  }

  private sendRestoredProgress(): void {
    const currentIndex = stateManager.get('currentIndex');
    const totalKeywords = stateManager.get('totalKeywords');
    const completedKeywords = stateManager.get('completedKeywords') || [];
    const failedKeywords = stateManager.get('failedKeywords') || [];
    const startedAt = stateManager.get('startedAt');
    const totalPausedMs = stateManager.get('totalPausedMs') || 0;
    const totalElapsedMs = startedAt ? (Date.now() - startedAt) - totalPausedMs : undefined;
    const processedCount = completedKeywords.length + failedKeywords.length;
    const avgTimePerKeywordMs = totalElapsedMs && processedCount > 0
      ? Math.round(totalElapsedMs / processedCount) : undefined;

    const progress = {
      current: currentIndex,
      total: totalKeywords,
      percentage: totalKeywords > 0 ? Math.round((currentIndex / totalKeywords) * 100) : 0,
      currentKeyword: '',
      status: 'running',
      successCount: completedKeywords.length,
      failureCount: failedKeywords.length,
      totalElapsedMs,
      avgTimePerKeywordMs,
      startedAt,
      totalPausedMs,
    };

    this.floatingProgress.updateProgress(progress);
    messageBus.send(MessageAction.UPDATE_PROGRESS, { progress });
  }

  private async clearProgress(): Promise<any> {
    stateManager.reset();
    this.runner = null;
    return { success: true };
  }

  private async checkForResume(): Promise<void> {
    const restored = await stateManager.restore();
    if (!restored) return;

    const status = stateManager.get('status');
    const currentIndex = stateManager.get('currentIndex') || 0;
    const totalKeywords = stateManager.get('totalKeywords') || 0;
    const hasPendingWork = totalKeywords > 0 && currentIndex < totalKeywords;

    if (status === 'paused' && hasPendingWork) {
      logger.info('Found paused collection, ready to resume');
      return;
    }

    // Restore cooldown state after page reload
    if (status === 'cooldown' && hasPendingWork) {
      const cooldownEndsAt = stateManager.get('cooldownEndsAt');
      if (cooldownEndsAt) {
        const remaining = cooldownEndsAt - Date.now();
        if (remaining > 0) {
          logger.info(`Restoring cooldown with ${formatDuration(remaining)} remaining`);
          this.floatingProgress.show();
          this.sendRestoredProgress();
          this.startCooldownTimers(remaining);
          this.floatingProgress.setStatus('cooldown');
          this.sendStatus('cooldown', `Cooldown: resuming in ${formatDuration(remaining)}`);
          return;
        }
        // Cooldown expired while page was unloaded — check usage now
        logger.info('Cooldown expired during page unload, checking usage');
        await this.onCooldownExpired();
      }
      return;
    }

    // If content script was reloaded mid-run, runner is lost but persisted status can remain "running".
    // Try to recover automatically so long runs continue without manual intervention.
    if (status === 'running' && hasPendingWork && !this.runner) {
      logger.warn('Detected stale running state without active runner; attempting auto-resume');
      const resumeResult = await this.resumeCollection();

      if (resumeResult?.success) {
        logger.info('Interrupted run recovered and resumed automatically');
        return;
      }

      logger.warn(
        `Auto-resume failed; switching to paused. Reason: ${resumeResult?.error || 'Unknown error'}`
      );
      stateManager.setStatus('paused');
      await stateManager.persist();
      this.sendStatus(
        'paused',
        `Recovered interrupted run but could not resume automatically: ${resumeResult?.error || 'Unknown error'}. Click Run to resume.`
      );
    }
  }

  private sendProgress(progress: any): void {
    messageBus.send(MessageAction.UPDATE_PROGRESS, { progress });

    // Update floating progress
    this.floatingProgress.updateProgress(progress);
  }

  private sendStatus(status: CollectionStatus, message?: string): void {
    messageBus.send(MessageAction.UPDATE_STATUS, { status, message });
  }

  private async onCollectionComplete(): Promise<void> {
    stateManager.setStatus('completed');
    await stateManager.persist();
    messageBus.send(MessageAction.COLLECTION_COMPLETE);

    // Update floating progress and auto-hide after delay
    this.stopUsageRefresh();
    this.floatingProgress.setStatus('completed');
    setTimeout(() => {
      this.floatingProgress.hide();
    }, 3000);

    logger.info('Collection completed');
  }

  private async onCollectionError(error: Error): Promise<void> {
    stateManager.setStatus('error');
    await stateManager.persist();
    messageBus.send(MessageAction.COLLECTION_ERROR, { error: error.message });

    // Update floating progress to show error
    this.stopUsageRefresh();
    this.floatingProgress.setStatus('error');

    logger.error('Collection error', error);
  }

  private async fetchAndDisplayUsageWithRetry(maxRetries = 2): Promise<boolean> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const success = await this.fetchAndDisplayUsage();
      if (success) return true;
      if (attempt < maxRetries) {
        logger.warn(`Usage fetch attempt ${attempt} failed, retrying in 2s...`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    logger.warn('All usage fetch attempts failed');
    return false;
  }

  private async isUsageLimitEnabled(): Promise<boolean> {
    const result = await chrome.storage.local.get('userSettings');
    const settings = { ...DEFAULT_SETTINGS, ...result.userSettings };
    return settings.usageLimitEnabled;
  }

  private async fetchAndDisplayUsage(): Promise<boolean> {
    console.log('[ContentOrchestrator] fetchAndDisplayUsage called');
    try {
      const response = await chrome.runtime.sendMessage({
        action: MessageAction.FETCH_USAGE,
      });
      console.log('[ContentOrchestrator] FETCH_USAGE response:', JSON.stringify(response));
      if (response?.data) {
        this.floatingProgress.updateUsage(response.data);
        await this.checkUsageLimit(response.data as ClaudeUsageData);
        return true;
      } else {
        console.warn('[ContentOrchestrator] FETCH_USAGE returned no data. response:', response);
        return false;
      }
    } catch (error) {
      console.error('[ContentOrchestrator] FETCH_USAGE error:', error);
      return false;
    }
  }

  private async checkUsageLimit(data: ClaudeUsageData): Promise<void> {
    if (!stateManager.isCollecting()) return;

    const result = await chrome.storage.local.get('userSettings');
    const settings = { ...DEFAULT_SETTINGS, ...result.userSettings };

    if (!settings.usageLimitEnabled) return;

    const threshold = settings.usageLimitPercent;
    const metric = settings.usageLimitMetric;

    let currentPercent: number;
    let metricLabel: string;
    let resetInfo: string;

    if (metric === 'weekly') {
      const weeklyData = data.weeklyLimits.find(
        (l) => l.label.toLowerCase().includes('all model')
      ) || data.weeklyLimits[0];
      if (!weeklyData) return;
      currentPercent = weeklyData.percentUsed;
      metricLabel = 'weekly';
      resetInfo = weeklyData.resetInfo;
    } else {
      currentPercent = data.sessionUsage.percentUsed;
      metricLabel = 'session';
      resetInfo = data.sessionUsage.resetInfo;
    }

    if (currentPercent >= threshold) {
      logger.warn(`Usage limit reached: ${metricLabel} usage at ${currentPercent}% (threshold: ${threshold}%)`);

      // Try cooldown mode if enabled
      if (settings.usageLimitCooldownEnabled) {
        const durationMs = parseResetDuration(resetInfo);
        if (durationMs) {
          await this.enterCooldown(durationMs, metricLabel, currentPercent);
          return;
        }
        // resetInfo may be empty (e.g., session just reset) — use a default cooldown
        // to avoid an immediate stop→resume→stop loop
        const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
        logger.warn(`Could not parse reset info "${resetInfo}" for cooldown, using default ${DEFAULT_COOLDOWN_MS / 60000}min cooldown`);
        await this.enterCooldown(DEFAULT_COOLDOWN_MS, metricLabel, currentPercent);
        return;
      }

      await this.stopCollection();
      this.sendStatus('stopped', `Usage limit reached: ${metricLabel} usage at ${currentPercent}% (threshold: ${threshold}%)`);
    }
  }

  private async enterCooldown(durationMs: number, metricLabel: string, currentPercent: number): Promise<void> {
    // Pause the runner (keeps it in memory, loop waits)
    if (this.runner) {
      this.runner.pause();
    }

    // Update state
    const cooldownEndsAt = Date.now() + durationMs;
    stateManager.setStatus('cooldown');
    stateManager.set('cooldownEndsAt', cooldownEndsAt);
    stateManager.set('pausedAt', Date.now());
    await stateManager.persist();

    // Stop regular usage polling during cooldown
    this.stopUsageRefresh();

    // Update UI
    const countdownText = formatDuration(durationMs);
    this.floatingProgress.setStatus('cooldown');
    this.floatingProgress.updateCooldownText(`Resumes in ${countdownText}`);
    this.sendStatus('cooldown', `Usage at ${currentPercent}% (${metricLabel}). Cooldown: resumes in ${countdownText}`);

    logger.info(`Entering cooldown for ${countdownText}`);

    // Start countdown timers
    this.startCooldownTimers(durationMs);
  }

  private startCooldownTimers(durationMs: number): void {
    this.clearCooldownTimers();

    const cooldownEndsAt = stateManager.get('cooldownEndsAt') || (Date.now() + durationMs);
    let lastUsageFetch = 0;
    const USAGE_FETCH_INTERVAL = 60_000; // Fetch usage every 60s during cooldown

    // 1-second interval to update countdown display + periodic usage refresh
    this.cooldownIntervalTimer = setInterval(() => {
      const remaining = cooldownEndsAt - Date.now();
      if (remaining <= 0) return;
      const text = formatDuration(remaining);
      this.floatingProgress.updateCooldownText(`Resumes in ${text}`);
      this.sendStatus('cooldown', `Cooldown: resumes in ${text}`);

      // Periodically fetch fresh usage data during cooldown
      const now = Date.now();
      if (now - lastUsageFetch >= USAGE_FETCH_INTERVAL) {
        lastUsageFetch = now;
        this.fetchUsageDuringCooldown();
      }
    }, 1000);

    // Timer for when cooldown expires
    this.cooldownTimer = setTimeout(() => {
      this.onCooldownExpired();
    }, Math.max(0, durationMs));
  }

  /** Fetch and display usage without triggering limit checks (cooldown already handles that) */
  private async fetchUsageDuringCooldown(): Promise<void> {
    try {
      const response = await chrome.runtime.sendMessage({
        action: MessageAction.FETCH_USAGE,
      });
      if (response?.data) {
        this.floatingProgress.updateUsage(response.data);
        // Also broadcast so popup can update
        messageBus.send(MessageAction.UPDATE_STATUS, {
          status: 'cooldown',
        });
      }
    } catch (error) {
      // Silently ignore — cooldown will check usage on expiry regardless
    }
  }

  private async onCooldownExpired(): Promise<void> {
    this.clearCooldownTimers();
    logger.info('Cooldown expired, checking usage');

    this.floatingProgress.updateCooldownText('Checking usage...');
    this.sendStatus('cooldown', 'Cooldown expired, checking usage...');

    // Fetch fresh usage data
    try {
      const response = await chrome.runtime.sendMessage({
        action: MessageAction.FETCH_USAGE,
      });

      if (!response?.data) {
        logger.warn('Could not fetch usage after cooldown, resuming anyway');
        await this.exitCooldown();
        return;
      }

      const data = response.data as ClaudeUsageData;
      this.floatingProgress.updateUsage(data);

      // Re-check against threshold
      const result = await chrome.storage.local.get('userSettings');
      const settings = { ...DEFAULT_SETTINGS, ...result.userSettings };
      const threshold = settings.usageLimitPercent;
      const metric = settings.usageLimitMetric;

      let currentPercent: number;
      let metricLabel: string;
      let resetInfo: string;

      if (metric === 'weekly') {
        const weeklyData = data.weeklyLimits.find(
          (l) => l.label.toLowerCase().includes('all model')
        ) || data.weeklyLimits[0];
        currentPercent = weeklyData?.percentUsed ?? 0;
        metricLabel = 'weekly';
        resetInfo = weeklyData?.resetInfo || '';
      } else {
        currentPercent = data.sessionUsage.percentUsed;
        metricLabel = 'session';
        resetInfo = data.sessionUsage.resetInfo;
      }

      if (currentPercent >= threshold) {
        // Still at limit — re-enter cooldown
        const newDuration = parseResetDuration(resetInfo);
        if (newDuration) {
          logger.info(`Still at ${currentPercent}%, re-entering cooldown`);
          await this.enterCooldown(newDuration, metricLabel, currentPercent);
          return;
        }
        // Can't parse reset info, stop
        logger.warn('Still at limit and cannot parse reset info, stopping');
        await this.stopCollection();
        this.sendStatus('stopped', `Usage still at ${currentPercent}% after cooldown`);
        return;
      }

      // Usage is below threshold — resume!
      await this.exitCooldown();
    } catch (error) {
      logger.error('Error checking usage after cooldown', error);
      // Resume anyway to avoid being stuck
      await this.exitCooldown();
    }
  }

  private async exitCooldown(): Promise<void> {
    this.clearCooldownTimers();

    stateManager.set('cooldownEndsAt', null);
    const pausedAt = stateManager.get('pausedAt');
    if (pausedAt) {
      const currentPaused = stateManager.get('totalPausedMs') || 0;
      stateManager.set('totalPausedMs', currentPaused + (Date.now() - pausedAt));
      stateManager.set('pausedAt', null);
    }

    if (this.runner) {
      if (this.runner.isActive) {
        // Runner loop is active (was paused mid-collection), just unpause
        this.runner.resume();
      } else {
        // Runner was created but loop never started (cooldown triggered before start)
        this.runner.start();
      }
    }

    stateManager.setStatus('running');
    await stateManager.persist();

    // Update UI
    this.floatingProgress.clearCooldown();
    this.floatingProgress.setStatus('running');
    this.sendStatus('running', 'Resumed after cooldown');

    // Restart usage refresh
    this.startUsageRefresh();

    logger.info('Exited cooldown, collection resumed');
  }

  private clearCooldownTimers(): void {
    if (this.cooldownTimer) {
      clearTimeout(this.cooldownTimer);
      this.cooldownTimer = null;
    }
    if (this.cooldownIntervalTimer) {
      clearInterval(this.cooldownIntervalTimer);
      this.cooldownIntervalTimer = null;
    }
  }

  private startUsageRefresh(): void {
    this.stopUsageRefresh();
    this.usageRefreshTimer = setInterval(() => {
      this.fetchAndDisplayUsage();
    }, 60_000);
  }

  private stopUsageRefresh(): void {
    if (this.usageRefreshTimer) {
      clearInterval(this.usageRefreshTimer);
      this.usageRefreshTimer = null;
    }
  }
}
