// Background script for Keyword Planner Scraper extension

// Listen for extension installation
chrome.runtime.onInstalled.addListener(function (details) {
  console.log("Keyword Planner Scraper v2.0 extension installed");

  // Create context menu for quick access
  chrome.contextMenus.create({
    id: "keyword-scraper",
    title: "Scrape Keywords",
    contexts: ["page"],
    documentUrlPatterns: ["https://ads.google.com/aw/keywordplanner/*"]
  });
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (info.menuItemId === "keyword-scraper") {
    // Open the extension popup
    chrome.action.openPopup();
  }
});

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  if (request.action === "contentScriptLoaded") {
    console.log("Content script loaded in tab:", sender.tab.id);
  }

  if (request.action === "dataAvailable") {
    console.log("New data available in tab:", sender.tab.id);
  }

  return true; // Keep the message channel open for async response
});

// Handle tab updates to check if we're on the right page
chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
  if (changeInfo.status === 'complete' && tab.url) {
    if (tab.url.includes('ads.google.com/aw/keywordplanner')) {
      // Page is loaded, we can enable the extension
      console.log("Keyword Planner page loaded in tab:", tabId);

      // Check if it's the home page
      if (tab.url.includes('/home')) {
        console.log("Keyword Planner home page detected");
      }

      // Check if it's the ideas/new page
      if (tab.url.includes('/ideas/new')) {
        console.log("Keyword Planner ideas page detected");
      }
    }
  }
});

// Helper function to build dynamic Keyword Planner home URL from current tab URL
function buildHomeUrlFromCurrentUrl(currentUrl) {
  try {
    const url = new URL(currentUrl);

    // Extract important parameters from current URL
    const params = new URLSearchParams(url.search);
    const importantParams = ['ocid', 'euid', '__u', 'uscid', '__c', 'authuser'];

    // Build new URL preserving user's account parameters
    const homeUrl = new URL('https://ads.google.com/aw/keywordplanner/home');

    importantParams.forEach(param => {
      const value = params.get(param);
      if (value) {
        homeUrl.searchParams.set(param, value);
      }
    });

    return homeUrl.toString();
  } catch (e) {
    console.error('Failed to parse URL, using fallback:', e);
    // Fallback to basic home URL without specific account params
    return 'https://ads.google.com/aw/keywordplanner/home';
  }
}

// NEW CODE: Handle tab management for automation
chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  if (request.action === "closeAndReopenTab") {
    if (sender.tab && sender.tab.id) {
      const tabId = sender.tab.id;
      const currentUrl = sender.tab.url || '';

      // Build home URL dynamically from current tab URL to preserve user's account
      const homeUrl = buildHomeUrlFromCurrentUrl(currentUrl);
      console.log('Dynamic home URL constructed:', homeUrl);

      // Store automation config if continuing - do this FIRST before navigation
      if (request.continueAutomation) {
        chrome.storage.local.set({
          resumeAutomation: true,
          nextBatchIndex: request.nextBatchIndex,
          automationConfig: request.automationConfig
        }, function () {
          // Only navigate AFTER storage is confirmed saved
          console.log('Automation config saved, now navigating...');
          navigateToHome();
        });
      } else {
        navigateToHome();
      }

      function navigateToHome() {
        // Update the current tab to the home URL
        chrome.tabs.update(tabId, { url: homeUrl }, function (updatedTab) {
          if (chrome.runtime.lastError) {
            console.error('Failed to update tab URL:', chrome.runtime.lastError.message);
            // Fallback: create a new tab if update fails
            chrome.tabs.create({ url: homeUrl }, function (newTab) {
              console.log('Opened new tab as fallback for Keyword Planner home');
              sendResponse({ success: true, newTabId: newTab.id });
            });
          } else {
            console.log('Updated current tab to Keyword Planner home, automation will resume there');
            sendResponse({ success: true, updatedTabId: updatedTab.id });
          }
        });
      }
    }

    return true; // Keep message channel open
  }
});
