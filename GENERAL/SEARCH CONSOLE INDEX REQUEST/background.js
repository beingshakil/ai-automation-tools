// Background service worker
// Import database functionality
importScripts("database.js");

class BackgroundService {
  constructor() {
    this.db = new IndexingDatabase();
    this.init();
  }

  async init() {
    // Initialize database
    try {
      await this.db.init();
      console.log("Database initialized in background script");
    } catch (error) {
      console.error("Failed to initialize database:", error);
    }

    // Handle extension startup
    chrome.runtime.onStartup.addListener(() => {
      console.log("Search Console Automation extension started");
    });

    // Handle extension installation
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === "install") {
        console.log("Search Console Automation extension installed");
      }
    });

    // Handle messages from popup and content script
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender, sendResponse);
      return true; // Keep message channel open for async response
    });

    // Handle tab activation to check if we're on Search Console
    chrome.tabs.onActivated.addListener(async (activeInfo) => {
      try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        this.checkSearchConsoleTab(tab);
      } catch (error) {
        // Tab might not be accessible
      }
    });

    // Handle tab updates
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status === "complete") {
        this.checkSearchConsoleTab(tab);
      }
    });
  }

  async handleMessage(message, sender, sendResponse) {
    try {
      switch (message.action) {
        case "checkTab":
          const isSearchConsole = await this.isSearchConsoleTab();
          sendResponse({ success: true, isSearchConsole });
          break;

        case "loadUrls":
          await this.forwardToContentScript("loadUrlsFromCSV");
          sendResponse({ success: true });
          break;

        case "startAutomation":
          const result = await this.forwardToContentScript("startAutomation");
          sendResponse({ success: true, result });
          break;

        case "stopAutomation":
          await this.forwardToContentScript("stopAutomation");
          sendResponse({ success: true });
          break;

        case "getStatus":
          // Get status from content script and enhance with database data
          const contentStatus = await this.forwardToContentScript("getStatus");
          const statusUrls = await this.db.getAllUrls();
          const statusQuotaUsed = await this.db.getTodaysQuotaUsage();

          const enhancedStatus = {
            ...contentStatus,
            urls: statusUrls,
            quotaUsed: statusQuotaUsed,
            quotaLimit: 12,
          };
          sendResponse({ success: true, status: enhancedStatus });
          break;

        case "statusUpdate":
          // Forward status updates to popup
          this.notifyPopup(message);
          sendResponse({ success: true });
          break;

        // Database operations
        case "addUrl":
          const addResult = await this.db.addUrl(message.urlData);
          sendResponse({ success: true, result: addResult });
          break;

        case "updateUrlStatus":
          const updateResult = await this.db.updateUrlStatus(
            message.id,
            message.status,
            message.result,
            message.quotaUsedAt
          );
          sendResponse({ success: true, result: updateResult });
          break;

        case "getUrl":
          const url = await this.db.getUrl(message.id);
          sendResponse({ success: true, result: url });
          break;

        case "getAllUrls":
          const allUrls = await this.db.getAllUrls();
          sendResponse({ success: true, result: allUrls });
          break;

        case "getUrlsByStatus":
          const urlsByStatus = await this.db.getUrlsByStatus(message.status);
          sendResponse({ success: true, result: urlsByStatus });
          break;

        case "getTodaysQuotaUsage":
          const quotaUsage = await this.db.getTodaysQuotaUsage();
          sendResponse({ success: true, result: quotaUsage });
          break;

        case "clearAllUrls":
          await this.db.clearAllUrls();
          sendResponse({ success: true });
          break;

        case "loadCustomUrls":
          await this.db.clearAllUrls();
          for (let i = 0; i < message.urls.length; i++) {
            await this.db.addUrl({ id: i + 1, url: message.urls[i] });
          }
          sendResponse({ success: true });
          break;

        case "getSetting":
          const setting = await this.db.getSetting(message.key);
          sendResponse({ success: true, result: setting });
          break;

        case "setSetting":
          await this.db.setSetting(message.key, message.value);
          sendResponse({ success: true });
          break;

        default:
          sendResponse({ success: false, error: "Unknown action" });
      }
    } catch (error) {
      console.error("Background script error:", error);
      sendResponse({ success: false, error: error.message });
    }
  }

  async forwardToContentScript(action, data = {}) {
    // First try to get the active tab
    const activeTabs = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    let searchConsoleTab = null;

    // Check if active tab is Search Console
    if (activeTabs.length > 0) {
      const activeTab = activeTabs[0];
      if (
        activeTab.url &&
        (activeTab.url.includes("search.google.com/search-console") ||
          activeTab.url.match(/search\.google\.com\/u\/\d+\/search-console/))
      ) {
        searchConsoleTab = activeTab;
      }
    }

    // If active tab is not Search Console, look for any Search Console tab
    if (!searchConsoleTab) {
      const allSearchConsoleTabs = await chrome.tabs.query({
        url: [
          "*://search.google.com/search-console/*",
          "*://search.google.com/u/*/search-console/*",
        ],
      });

      if (allSearchConsoleTabs.length > 0) {
        searchConsoleTab = allSearchConsoleTabs[0];
        // Switch to the Search Console tab
        await chrome.tabs.update(searchConsoleTab.id, { active: true });
      }
    }

    if (!searchConsoleTab) {
      throw new Error(
        "No Search Console tab found. Please open Google Search Console first."
      );
    }

    // Ensure content script is injected
    await this.ensureContentScriptInjected(searchConsoleTab.id);

    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(
        searchConsoleTab.id,
        { action, ...data },
        (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else if (response && response.success) {
            resolve(response.result || response.status);
          } else {
            reject(new Error(response?.error || "Unknown error"));
          }
        }
      );
    });
  }

  async isSearchConsoleTab() {
    try {
      const tabs = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      if (tabs.length === 0) return false;

      const tab = tabs[0];
      return (
        tab.url &&
        (tab.url.includes("search.google.com/search-console") ||
          tab.url.match(/search\.google\.com\/u\/\d+\/search-console/))
      );
    } catch (error) {
      return false;
    }
  }

  checkSearchConsoleTab(tab) {
    if (
      tab.url &&
      (tab.url.includes("search.google.com/search-console") ||
        tab.url.match(/search\.google\.com\/u\/\d+\/search-console/))
    ) {
      // Inject content script if not already injected
      this.ensureContentScriptInjected(tab.id);
    }
  }

  async ensureContentScriptInjected(tabId) {
    try {
      // Try to ping the content script
      return new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, { action: "ping" }, (response) => {
          if (chrome.runtime.lastError || !response || !response.success) {
            // Content script not responding, inject it
            console.log("Injecting content script into tab:", tabId);
            chrome.scripting
              .executeScript({
                target: { tabId },
                files: ["lib/sizzle.min.js", "content.js"],
              })
              .then(() => {
                console.log("Content script injected successfully");
                resolve(true);
              })
              .catch((error) => {
                console.error("Failed to inject content script:", error);
                resolve(false);
              });
          } else {
            console.log("Content script already active");
            resolve(true);
          }
        });
      });
    } catch (error) {
      console.error("Error ensuring content script injection:", error);
      return false;
    }
  }

  notifyPopup(message) {
    // Try to send message to popup
    chrome.runtime.sendMessage(message).catch(() => {
      // Popup might not be open, ignore error
    });
  }
}

// Initialize background service
new BackgroundService();
