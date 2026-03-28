/**
 * Message handler for background script
 */

import { MessageAction, ExtensionMessage } from '@/types';
import { usageService } from '@/core/services/usage';

export class MessageHandler {
  initialize(): void {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender)
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error.message }));
      return true;
    });
  }

  private async handleMessage(
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender
  ): Promise<any> {
    switch (message.action) {
      case MessageAction.PING:
        return { pong: true };

      case MessageAction.START_COLLECTION:
        return this.refreshThenForward(message);

      case MessageAction.STOP_COLLECTION:
        return this.forwardToActiveTab(message);

      case MessageAction.RESUME_COLLECTION:
        return this.refreshThenForward(message);

      case MessageAction.GET_ACTIVE_TAB:
        return this.getActiveTab();

      case MessageAction.FETCH_USAGE:
        return this.handleFetchUsage();

      default:
        // Forward unhandled messages to active tab
        if (sender.tab) {
          // Message from content script, forward to popup
          return this.broadcastToPopup(message);
        }
        return { handled: false };
    }
  }

  private async refreshThenForward(message: ExtensionMessage): Promise<any> {
    const tab = await this.getActiveTab();
    if (!tab?.id) {
      return { error: 'No active tab found' };
    }

    // Reload the page and wait for it to finish loading
    await chrome.tabs.reload(tab.id);
    await new Promise<void>((resolve) => {
      const listener = (
        tabId: number,
        changeInfo: chrome.tabs.TabChangeInfo
      ) => {
        if (tabId === tab.id && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
    });

    // Small delay to let the content script initialize after page load
    await new Promise((resolve) => setTimeout(resolve, 1500));

    // Now forward the message to the freshly loaded tab
    try {
      return await chrome.tabs.sendMessage(tab.id!, message);
    } catch {
      return { error: 'Failed to communicate with tab after refresh' };
    }
  }

  private async forwardToActiveTab(message: ExtensionMessage): Promise<any> {
    const tab = await this.getActiveTab();
    if (!tab?.id) {
      return { error: 'No active tab found' };
    }

    try {
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch {
      return { error: 'Failed to communicate with tab' };
    }
  }

  private async getActiveTab(): Promise<chrome.tabs.Tab | null> {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    return tab || null;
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

  private async broadcastToPopup(message: ExtensionMessage): Promise<any> {
    try {
      await chrome.runtime.sendMessage(message);
    } catch {
      // Popup may be closed
    }
    return { forwarded: true };
  }
}
