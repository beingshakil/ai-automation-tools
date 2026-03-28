// Gemini KW Scraper - Background Service Worker
// This file handles background tasks like auto-refresh timer

let refreshAlarmName = 'geminiAutoRefresh';
let refreshIntervalMinutes = 10; // Default 10 minutes
let nextRefreshTime = null;

// Listen for messages from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'setAutoRefresh') {
        if (message.enabled) {
            refreshIntervalMinutes = message.intervalMinutes || 10;
            startRefreshTimer(message.forceRestart);
        } else {
            stopRefreshTimer();
        }
        sendResponse({ success: true });
    } else if (message.action === 'getRefreshCountdown') {
        if (nextRefreshTime) {
            const remainingSeconds = Math.max(0, Math.floor((nextRefreshTime - Date.now()) / 1000));
            sendResponse({ remainingSeconds });
        } else {
            sendResponse({ remainingSeconds: 0 });
        }
    }
    return true; // Keep message channel open for async response
});

// Start refresh timer
function startRefreshTimer(forceRestart = false) {
    if (forceRestart) {
        chrome.alarms.clear(refreshAlarmName);
    }

    chrome.alarms.get(refreshAlarmName, (alarm) => {
        if (!alarm) {
            chrome.alarms.create(refreshAlarmName, {
                delayInMinutes: refreshIntervalMinutes,
                periodInMinutes: refreshIntervalMinutes
            });
            nextRefreshTime = Date.now() + (refreshIntervalMinutes * 60 * 1000);
            console.log(`Auto-refresh timer started: ${refreshIntervalMinutes} minutes`);
        }
    });
}

// Stop refresh timer
function stopRefreshTimer() {
    chrome.alarms.clear(refreshAlarmName);
    nextRefreshTime = null;
    console.log('Auto-refresh timer stopped');
}

// Handle alarm
chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === refreshAlarmName) {
        // Refresh all Gemini tabs
        chrome.tabs.query({ url: 'https://gemini.google.com/*' }, (tabs) => {
            tabs.forEach(tab => {
                chrome.tabs.reload(tab.id);
            });
        });
        nextRefreshTime = Date.now() + (refreshIntervalMinutes * 60 * 1000);
        console.log('Auto-refresh triggered');
    }
});

// Initialize on install
chrome.runtime.onInstalled.addListener(() => {
    console.log('Gemini KW Scraper installed');
});
