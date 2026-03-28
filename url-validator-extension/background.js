// Background script to handle URL checking
// This script runs independently of the popup UI

// State management - persists even when popup is closed
let validationState = {
    urlsData: [],
    validationResults: [],
    currentIndex: 0,
    isValidating: false,
    stopRequested: false,
    delay: 3,
    timeout: 30,
    collectStatusCode: false
};

// Store for capturing HTTP status codes per tab
const tabStatusCodes = new Map();

// Keep-alive alarm name
const KEEP_ALIVE_ALARM = 'keepAlive';

// Initialize state from storage
chrome.runtime.onStartup.addListener(loadStateFromStorage);
chrome.runtime.onInstalled.addListener(loadStateFromStorage);

// Load state immediately when script loads
loadStateFromStorage();

// Handle alarms for keeping service worker alive
chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === KEEP_ALIVE_ALARM) {
        console.log('Keep-alive alarm triggered');
        // If still validating, the alarm will continue
        if (!validationState.isValidating) {
            chrome.alarms.clear(KEEP_ALIVE_ALARM);
        }
    }
});

// Start keep-alive alarm when validation starts
function startKeepAlive() {
    chrome.alarms.create(KEEP_ALIVE_ALARM, { periodInMinutes: 0.33 }); // Every ~20 seconds
}

// Stop keep-alive alarm when validation stops
function stopKeepAlive() {
    chrome.alarms.clear(KEEP_ALIVE_ALARM);
}

function loadStateFromStorage() {
    chrome.storage.local.get(['validatorState'], (result) => {
        if (result.validatorState) {
            const state = result.validatorState;
            validationState.urlsData = state.urlsData || [];
            validationState.validationResults = state.validationResults || [];
            validationState.currentIndex = state.currentIndex || 0;
            validationState.collectStatusCode = state.collectStatusCode || false;
            validationState.delay = state.delay || 3;
            validationState.timeout = state.timeout || 30;

            // If was validating when closed, resume
            if (state.isValidating && !validationState.isValidating) {
                console.log('Resuming validation from background...');
                validationState.isValidating = true;
                validationState.stopRequested = false;
                startKeepAlive();
                processNextUrl();
            }
        }
    });
}

function saveState() {
    const state = {
        urlsData: validationState.urlsData,
        validationResults: validationState.validationResults,
        currentIndex: validationState.currentIndex,
        isValidating: validationState.isValidating,
        collectStatusCode: validationState.collectStatusCode,
        delay: validationState.delay,
        timeout: validationState.timeout,
        timestamp: Date.now()
    };

    chrome.storage.local.set({ validatorState: state }, () => {
        if (chrome.runtime.lastError) {
            console.error('Error saving state:', chrome.runtime.lastError);
        }
    });
}

// Notify popup of state changes
function notifyPopup(message) {
    chrome.runtime.sendMessage(message).catch(() => {
        // Popup might be closed, ignore error
    });
}

// Listen for web requests to capture actual HTTP status codes
chrome.webRequest.onHeadersReceived.addListener(
    (details) => {
        if (details.tabId !== -1 && details.type === 'main_frame') {
            tabStatusCodes.set(details.tabId, details.statusCode);
        }
    },
    { urls: ["<all_urls>"] },
    ["responseHeaders"]
);

// Clean up status code when tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
    tabStatusCodes.delete(tabId);
});

// Message handler
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.action) {
        case 'checkURL':
            checkURLValidity(message.url, message.timeout, message.collectStatusCode)
                .then(result => sendResponse(result))
                .catch(error => sendResponse({
                    validity: 'Error',
                    statusCode: 'N/A',
                    error: error.message
                }));
            return true; // Keep the message channel open for async response

        case 'startValidation':
            handleStartValidation(message);
            sendResponse({ success: true });
            return true;

        case 'stopValidation':
            handleStopValidation();
            sendResponse({ success: true });
            return true;

        case 'getState':
            sendResponse({
                ...validationState,
                success: true
            });
            return true;

        case 'clearData':
            handleClearData();
            sendResponse({ success: true });
            return true;

        case 'updateUrls':
            validationState.urlsData = message.urlsData || [];
            validationState.currentIndex = 0;
            validationState.validationResults = [];
            saveState();
            sendResponse({ success: true });
            return true;

        case 'updateSettings':
            validationState.delay = message.delay || 3;
            validationState.timeout = message.timeout || 30;
            validationState.collectStatusCode = message.collectStatusCode || false;
            saveState();
            sendResponse({ success: true });
            return true;
    }
});

function handleStartValidation(message) {
    if (validationState.isValidating) return;

    // Update settings if provided
    if (message.urlsData) {
        validationState.urlsData = message.urlsData;
    }
    if (message.delay !== undefined) {
        validationState.delay = message.delay;
    }
    if (message.timeout !== undefined) {
        validationState.timeout = message.timeout;
    }
    if (message.collectStatusCode !== undefined) {
        validationState.collectStatusCode = message.collectStatusCode;
    }

    // If starting fresh (currentIndex is 0 or resuming is not desired)
    if (message.startFresh || validationState.currentIndex === 0) {
        validationState.currentIndex = 0;
        validationState.validationResults = [];
    }

    validationState.isValidating = true;
    validationState.stopRequested = false;

    saveState();
    notifyPopup({ action: 'validationStarted' });

    // Start keep-alive alarm to prevent service worker from going inactive
    startKeepAlive();

    // Start processing
    processNextUrl();
}

function handleStopValidation() {
    validationState.stopRequested = true;
    validationState.isValidating = false;
    stopKeepAlive();
    saveState();
    notifyPopup({ action: 'validationStopped' });
}

function handleClearData() {
    validationState.urlsData = [];
    validationState.validationResults = [];
    validationState.currentIndex = 0;
    validationState.isValidating = false;
    validationState.stopRequested = false;
    stopKeepAlive();
    chrome.storage.local.clear();
    notifyPopup({ action: 'dataCleared' });
}

async function processNextUrl() {
    if (validationState.stopRequested || validationState.currentIndex >= validationState.urlsData.length) {
        // Validation complete or stopped
        completeValidation();
        return;
    }

    const url = validationState.urlsData[validationState.currentIndex];

    // Notify popup of current URL
    notifyPopup({
        action: 'processingUrl',
        url: url,
        currentIndex: validationState.currentIndex,
        total: validationState.urlsData.length
    });

    try {
        const timeout = validationState.timeout * 1000;
        const result = await checkURLValidity(url, timeout, validationState.collectStatusCode);
        validationState.validationResults.push({
            url: url,
            lastCrawled: getCurrentDate(),
            validity: result.validity,
            statusCode: validationState.collectStatusCode ? result.statusCode : undefined
        });
    } catch (error) {
        validationState.validationResults.push({
            url: url,
            lastCrawled: getCurrentDate(),
            validity: 'Error',
            statusCode: validationState.collectStatusCode ? 'N/A' : undefined
        });
    }

    validationState.currentIndex++;
    saveState();

    // Notify popup of progress
    notifyPopup({
        action: 'progressUpdate',
        currentIndex: validationState.currentIndex,
        total: validationState.urlsData.length,
        validationResults: validationState.validationResults
    });

    // If not stopped, continue with next URL after delay
    if (!validationState.stopRequested && validationState.currentIndex < validationState.urlsData.length) {
        const delay = validationState.delay * 1000;
        setTimeout(processNextUrl, delay);
    } else {
        completeValidation();
    }
}

function completeValidation() {
    validationState.isValidating = false;
    stopKeepAlive();
    saveState();
    notifyPopup({
        action: 'validationComplete',
        validationResults: validationState.validationResults
    });
}

function getCurrentDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

async function checkURLValidity(url, timeout, collectStatusCode = false) {
    try {
        // Create a new tab to check the URL
        const tab = await chrome.tabs.create({ url: url, active: false });

        return new Promise((resolve) => {
            let timeoutId;
            let resolved = false;
            let capturedStatusCode = null;

            const cleanup = (result) => {
                if (resolved) return;
                resolved = true;

                if (timeoutId) clearTimeout(timeoutId);

                // Get the captured status code if we're collecting them
                if (collectStatusCode && tabStatusCodes.has(tab.id)) {
                    capturedStatusCode = tabStatusCodes.get(tab.id);
                    tabStatusCodes.delete(tab.id);
                }

                // Close the tab
                chrome.tabs.remove(tab.id).catch(() => { });

                // Add actual HTTP status code to result if collecting
                if (collectStatusCode) {
                    result.statusCode = capturedStatusCode || result.statusCode || 'N/A';
                }

                resolve(result);
            };

            // Set timeout
            timeoutId = setTimeout(() => {
                cleanup({
                    validity: 'Timeout',
                    statusCode: 'N/A'
                });
            }, timeout);

            // Listen for tab updates
            const tabUpdateListener = (tabId, changeInfo, updatedTab) => {
                if (tabId !== tab.id) return;

                if (changeInfo.status === 'complete') {
                    // Small delay to ensure status code is captured
                    setTimeout(() => {
                        // Inject content script to check page
                        chrome.tabs.sendMessage(tabId, { action: 'checkPage' }, (response) => {
                            if (chrome.runtime.lastError) {
                                // Tab might be closed or content script failed
                                cleanup({
                                    validity: 'Error',
                                    statusCode: 'N/A'
                                });
                            } else if (response) {
                                cleanup({
                                    validity: response.isValid ? 'valid' : response.statusCode,
                                    statusCode: response.statusCode
                                });
                            }
                        });
                    }, 100);
                }
            };

            // Listen for errors (like network errors, DNS issues)
            const errorListener = (details) => {
                if (details.tabId === tab.id) {
                    cleanup({
                        validity: '404',
                        statusCode: '404'
                    });
                }
            };

            chrome.tabs.onUpdated.addListener(tabUpdateListener);
            chrome.webNavigation.onErrorOccurred.addListener(errorListener);

            // Cleanup listeners after resolution
            setTimeout(() => {
                chrome.tabs.onUpdated.removeListener(tabUpdateListener);
                chrome.webNavigation.onErrorOccurred.removeListener(errorListener);
            }, timeout + 1000);
        });
    } catch (error) {
        return {
            validity: 'Error',
            statusCode: 'N/A',
            error: error.message
        };
    }
}
