/**
 * Tab management handler
 */

export class TabHandler {
  initialize(): void {
    // Listen for tab updates to detect platform changes
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status === 'complete' && tab.url) {
        this.onTabComplete(tabId, tab.url);
      }
    });

    // Listen for tab activation
    chrome.tabs.onActivated.addListener((activeInfo) => {
      this.onTabActivated(activeInfo.tabId);
    });
  }

  private async onTabComplete(tabId: number, url: string): Promise<void> {
    // Could be used for auto-injection or state restoration
    console.log(`[TabHandler] Tab ${tabId} loaded: ${url}`);
  }

  private async onTabActivated(tabId: number): Promise<void> {
    // Notify popup of tab change
    try {
      await chrome.runtime.sendMessage({
        action: 'tabActivated',
        tabId,
      });
    } catch {
      // Popup may be closed
    }
  }

  async getTabPlatform(tabId: number): Promise<string | null> {
    try {
      const tab = await chrome.tabs.get(tabId);
      const url = tab.url || '';

      if (url.includes('claude.ai')) return 'claude';
      if (url.includes('chatgpt.com') || url.includes('chat.openai.com')) return 'chatgpt';
      if (url.includes('gemini.google.com')) return 'gemini';
      if (url.includes('lmarena.ai') || url.includes('chat.lmsys.org')) return 'lmarena';
      if (url.includes('aistudio.google.com')) return 'aistudio';

      return null;
    } catch {
      return null;
    }
  }
}
