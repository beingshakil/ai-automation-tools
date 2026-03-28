/**
 * Background handler for usage data fetching
 */

import { MessageAction } from '@/types';
import { usageService } from '@/core/services/usage';

export class UsageHandler {
  initialize(): void {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message.action === MessageAction.FETCH_USAGE) {
        this.handleFetchUsage()
          .then(sendResponse)
          .catch((error) => sendResponse({ error: error.message }));
        return true; // Keep message channel open for async response
      }
    });
  }

  private async handleFetchUsage(): Promise<any> {
    try {
      const data = await usageService.fetchUsageData();
      if (!data) {
        return { error: 'Failed to scrape usage data' };
      }
      return { data };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[AI-Scraper] Usage fetch error:', message);
      return { error: message };
    }
  }
}
