/**
 * Service for fetching Claude usage data via hidden tab DOM scraping
 */

import { ClaudeUsageData, UsageLimitItem, ExtraUsageData } from '@/types';

const CACHE_DURATION_MS = 60_000; // 1 minute
const PAGE_LOAD_TIMEOUT_MS = 10_000;
const REACT_RENDER_TIMEOUT_MS = 8_000;
const REACT_POLL_INTERVAL_MS = 300;
const USAGE_URL = 'https://claude.ai/settings/usage';

export class UsageService {
  private static instance: UsageService;
  private cachedData: ClaudeUsageData | null = null;
  private lastFetchTime: number = 0;
  private fetchInProgress: Promise<ClaudeUsageData> | null = null;

  static getInstance(): UsageService {
    if (!UsageService.instance) {
      UsageService.instance = new UsageService();
    }
    return UsageService.instance;
  }

  async fetchUsageData(): Promise<ClaudeUsageData> {
    // Return cached data if still valid
    if (this.cachedData && Date.now() - this.lastFetchTime < CACHE_DURATION_MS) {
      return this.cachedData;
    }

    // Deduplicate concurrent requests
    if (this.fetchInProgress) {
      return this.fetchInProgress;
    }

    this.fetchInProgress = this.doFetch();
    try {
      const data = await this.fetchInProgress;
      this.cachedData = data;
      this.lastFetchTime = Date.now();
      return data;
    } finally {
      this.fetchInProgress = null;
    }
  }

  private async doFetch(): Promise<ClaudeUsageData> {
    let tabId: number | undefined;

    try {
      // Open hidden tab
      const tab = await chrome.tabs.create({
        url: USAGE_URL,
        active: false,
      });
      tabId = tab.id;

      if (!tabId) {
        throw new Error('Failed to create tab');
      }

      // Wait for page to finish loading
      await this.waitForTabLoad(tabId);

      // Poll until React has rendered the usage content (instead of blind 3s wait)
      await this.waitForReactRender(tabId);

      // Inject scraping script
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: scrapeUsagePage,
      });

      if (!results || results.length === 0 || !results[0].result) {
        throw new Error('Scraping returned no data');
      }

      return results[0].result as ClaudeUsageData;
    } finally {
      // Always close the hidden tab
      if (tabId) {
        try {
          await chrome.tabs.remove(tabId);
        } catch {
          // Tab may already be closed
        }
      }
    }
  }

  private waitForTabLoad(tabId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        reject(new Error('Page load timed out'));
      }, PAGE_LOAD_TIMEOUT_MS);

      const listener = (
        updatedTabId: number,
        changeInfo: chrome.tabs.TabChangeInfo
      ) => {
        if (updatedTabId === tabId && changeInfo.status === 'complete') {
          clearTimeout(timeout);
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };

      chrome.tabs.onUpdated.addListener(listener);
    });
  }

  /**
   * Polls the tab until the "Plan usage limits" heading is present in the DOM,
   * indicating React has finished rendering. Falls back to a 2s delay if polling
   * times out, so scraping still gets a chance.
   */
  private waitForReactRender(tabId: number): Promise<void> {
    return new Promise((resolve) => {
      const startTime = Date.now();

      const poll = async () => {
        if (Date.now() - startTime > REACT_RENDER_TIMEOUT_MS) {
          console.warn('[UsageService] React render poll timed out, proceeding anyway');
          resolve();
          return;
        }

        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId },
            func: () => {
              const h2s = document.querySelectorAll('h2');
              for (const h2 of h2s) {
                if (h2.textContent?.trim() === 'Plan usage limits') {
                  return true;
                }
              }
              return false;
            },
          });

          if (results?.[0]?.result === true) {
            // Content found — give a brief moment for remaining elements to render
            setTimeout(resolve, 300);
            return;
          }
        } catch {
          // Tab might not be ready yet, keep polling
        }

        setTimeout(poll, REACT_POLL_INTERVAL_MS);
      };

      poll();
    });
  }
}

/**
 * This function runs in the context of the usage page tab.
 * It scrapes the rendered DOM and returns structured usage data.
 */
function scrapeUsagePage(): ClaudeUsageData | null {
  try {
    console.log('[AI-Scraper] Starting usage page scrape');

    // Find the plan section by looking for h2 with "Plan usage limits"
    let planSection: Element | null = null;
    const sections = document.querySelectorAll('section');

    for (const section of sections) {
      const headings = section.querySelectorAll('h2');
      for (const h of headings) {
        if (h.textContent?.trim() === 'Plan usage limits') {
          planSection = section;
          break;
        }
      }
      if (planSection) break;
    }

    // Fallback: search all h2 elements if no section found
    if (!planSection) {
      const allH2s = document.querySelectorAll('h2');
      for (const h2 of allH2s) {
        if (h2.textContent?.trim() === 'Plan usage limits') {
          planSection =
            h2.closest('section') || h2.parentElement?.parentElement || null;
          break;
        }
      }
    }

    console.log('[AI-Scraper] Plan section found:', !!planSection);

    // Parse a single usage row - extracts label, percent, and reset info
    function parseUsageRow(row: Element): UsageLimitItem | null {
      // Get label from .font-base.text-text-100
      const labelEl = row.querySelector(
        '.font-base.text-text-100, p.text-text-100'
      );
      if (!labelEl) return null;
      const label = labelEl.textContent?.trim() || '';

      // Get reset info - iterate all matching elements and pick the one starting with "Resets"
      const resetEls = row.querySelectorAll(
        '.font-base.text-text-400.whitespace-nowrap'
      );
      let resetInfo = '';
      for (const el of resetEls) {
        const text = el.textContent?.trim() || '';
        if (text.startsWith('Resets')) {
          resetInfo = text;
          break;
        }
      }

      // Get percentage - prefer text like "37% used" as it's most reliable
      let percentUsed = 0;
      const allTextEls = row.querySelectorAll('p, span');
      for (const el of allTextEls) {
        const text = el.textContent?.trim() || '';
        const match = text.match(/(\d+)%\s*used/);
        if (match) {
          percentUsed = parseInt(match[1], 10);
          break;
        }
      }

      // Fallback: extract from progress bar style width
      if (percentUsed === 0) {
        const progressBar = row.querySelector(
          '[style*="width"]'
        ) as HTMLElement;
        if (progressBar) {
          const styleWidth = progressBar.getAttribute('style') || '';
          const widthMatch = styleWidth.match(/width:\s*(\d+)%/);
          if (widthMatch) {
            percentUsed = parseInt(widthMatch[1], 10);
          }
        }
      }

      console.log(
        `[AI-Scraper] Parsed row: ${label} = ${percentUsed}%, reset: ${resetInfo}`
      );
      return { label, percentUsed, resetInfo };
    }

    // Parse session usage and weekly limits
    let sessionUsage: UsageLimitItem = {
      label: 'Current session',
      percentUsed: 0,
      resetInfo: '',
    };
    const weeklyLimits: UsageLimitItem[] = [];

    if (planSection) {
      // Find all usage rows - they have this specific flex class pattern
      const rows = planSection.querySelectorAll(
        '.w-full.flex.flex-row.gap-x-8.gap-y-3.justify-between.items-center.flex-wrap'
      );

      console.log('[AI-Scraper] Found usage rows:', rows.length);

      // First row outside .space-y-6 is session usage
      // Rows inside .space-y-6 are weekly limits
      const weeklyContainer = planSection.querySelector('.space-y-6');

      for (const row of rows) {
        const parsed = parseUsageRow(row);
        if (!parsed) continue;

        if (weeklyContainer && weeklyContainer.contains(row)) {
          weeklyLimits.push(parsed);
        } else {
          sessionUsage = parsed;
        }
      }

      // Fallback: if no weekly container found, first row is session, rest are weekly
      if (!weeklyContainer && rows.length > 0) {
        const allParsed: UsageLimitItem[] = [];
        for (const row of rows) {
          const parsed = parseUsageRow(row);
          if (parsed) allParsed.push(parsed);
        }
        if (allParsed.length > 0) {
          sessionUsage = allParsed[0];
          weeklyLimits.push(...allParsed.slice(1));
        }
      }
    }

    // Parse extra usage
    const extraUsage: ExtraUsageData = {
      amountSpent: '$0.00',
      monthlyLimit: '$0',
      percentUsed: 0,
    };

    let extraSection: Element | null = document.querySelector(
      '[data-testid="extra-usage-section"]'
    );
    if (!extraSection) {
      for (const section of sections) {
        const h = section.querySelector('h2');
        if (h?.textContent?.trim() === 'Extra usage') {
          extraSection = section;
          break;
        }
      }
    }

    if (extraSection) {
      const textEls = extraSection.querySelectorAll('.font-base.text-text-100');
      for (const el of textEls) {
        const text = el.textContent?.trim() || '';
        if (text.startsWith('$') && text.includes('spent')) {
          extraUsage.amountSpent = text.replace(' spent', '');
        } else if (text.startsWith('$')) {
          const parent = el.closest('.flex.flex-col');
          const desc = parent?.querySelector('.font-base.text-text-400');
          const descText = desc?.textContent?.trim() || '';
          if (descText.includes('Monthly spend limit')) {
            extraUsage.monthlyLimit = text;
          }
        }
      }

      const extraBar = extraSection.querySelector(
        '[style*="width"]'
      ) as HTMLElement;
      if (extraBar) {
        const styleWidth = extraBar.getAttribute('style') || '';
        const widthMatch = styleWidth.match(/width:\s*(\d+)%/);
        if (widthMatch) {
          extraUsage.percentUsed = parseInt(widthMatch[1], 10);
        }
      }
    }

    const result = {
      sessionUsage,
      weeklyLimits,
      extraUsage,
      fetchedAt: Date.now(),
    };

    console.log('[AI-Scraper] Scrape result:', JSON.stringify(result));
    return result;
  } catch (error) {
    console.error('[AI-Scraper] Failed to scrape usage page:', error);
    return null;
  }
}

export const usageService = UsageService.getInstance();
