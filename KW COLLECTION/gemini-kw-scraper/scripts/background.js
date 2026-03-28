// Gemini KW Scraper - Background Service Worker
// This file handles background tasks like auto-refresh timer

let refreshAlarmName = "geminiAutoRefresh";
let refreshIntervalMinutes = 10; // Default 10 minutes
let nextRefreshTime = null;

// Listen for messages from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "setAutoRefresh") {
    if (message.enabled) {
      refreshIntervalMinutes = message.intervalMinutes || 10;
      startRefreshTimer(message.forceRestart);
    } else {
      stopRefreshTimer();
    }
    sendResponse({ success: true });
  } else if (message.action === "getRefreshCountdown") {
    if (nextRefreshTime) {
      const remainingSeconds = Math.max(
        0,
        Math.floor((nextRefreshTime - Date.now()) / 1000)
      );
      sendResponse({ remainingSeconds });
    } else {
      sendResponse({ remainingSeconds: 0 });
    }
  } else if (message.action === "downloadFile") {
    // Handle file download request from content script (legacy - using URL)
    handleFileDownload(message.url, message.filename)
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Keep channel open for async
  } else if (message.action === "downloadJsonFile") {
    // Handle JSON file download with content passed directly
    handleJsonDownload(message.jsonContent, message.filename)
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Keep channel open for async
  }
  return true; // Keep message channel open for async response
});

// Handle file download (using URL)
async function handleFileDownload(blobUrl, filename) {
  try {
    // Use chrome.downloads API to save the file
    await chrome.downloads.download({
      url: blobUrl,
      filename: filename,
      saveAs: false
    });
    console.log(`[Background] Downloaded: ${filename}`);
  } catch (error) {
    console.error('[Background] Download error:', error);
    throw error;
  }
}

// Handle JSON file download (content passed as string)
async function handleJsonDownload(jsonContent, filename) {
  try {
    // Create a data URL from the JSON content
    const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(jsonContent);

    // Use chrome.downloads API to save the file
    await chrome.downloads.download({
      url: dataUrl,
      filename: filename,
      saveAs: false
    });
    console.log(`[Background] Downloaded JSON: ${filename}`);
  } catch (error) {
    console.error('[Background] JSON Download error:', error);
    throw error;
  }
}

// Start refresh timer
function startRefreshTimer(forceRestart = false) {
  if (forceRestart) {
    chrome.alarms.clear(refreshAlarmName);
  }

  chrome.alarms.get(refreshAlarmName, (alarm) => {
    if (!alarm) {
      chrome.alarms.create(refreshAlarmName, {
        delayInMinutes: refreshIntervalMinutes,
        periodInMinutes: refreshIntervalMinutes,
      });
      nextRefreshTime = Date.now() + refreshIntervalMinutes * 60 * 1000;
      console.log(
        `Auto-refresh timer started: ${refreshIntervalMinutes} minutes`
      );
    }
  });
}

// Stop refresh timer
function stopRefreshTimer() {
  chrome.alarms.clear(refreshAlarmName);
  nextRefreshTime = null;
  console.log("Auto-refresh timer stopped");
}

// Handle alarm
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === refreshAlarmName) {
    // Refresh all Gemini tabs (any account index)
    chrome.tabs.query(
      { url: "https://gemini.google.com/*" },
      (tabs) => {
        tabs.forEach((tab) => {
          // Only refresh app pages, not settings/faq etc
          if (tab.url && tab.url.match(/\/u\/\d+\/(app|$)/)) {
            chrome.tabs.reload(tab.id);
          }
        });
      }
    );
    nextRefreshTime = Date.now() + refreshIntervalMinutes * 60 * 1000;
    console.log("Auto-refresh triggered");
  }
});

// Initialize on install
chrome.runtime.onInstalled.addListener(() => {
  console.log("Gemini KW Scraper installed");
});
