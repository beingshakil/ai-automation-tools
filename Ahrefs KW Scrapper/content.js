let processingInProgress = false;

let scriptInitialized = false;

// Track all active intervals and timeouts for cleanup
let activeIntervals = [];
let activeTimeouts = [];

// Flags to prevent duplicate downloads
let matchingTermsDownloaded = false;
let clustersByTermsDownloaded = false;
let parentTopicDownloaded = false;
let searchSuggestionsDownloaded = false;
let relatedTermsKeywordsDownloaded = false;
let relatedTermsParentTopicDownloaded = false;
let relatedTermsClustersByTermsDownloaded = false;

// Credit tracking variables
let creditInfo = {
  limit: 0,
  usages: 0,
  remaining: 0,
  exportLimit: 0,
  exported: 0,
  remainingExport: 0
};

// Variables to track accumulated data across all countries
let accumulatedData = {
  matchingTerms: [],
  clustersByTerms: [],
  parentTopics: [],
  searchSuggestions: [],
  relatedTermsKeywords: [],
  relatedTermsParentTopics: [],
  relatedTermsClustersByTerms: [],
};

// Current country being processed
let currentCountry = null;

// Configuration from popup
let config = {
  delayMin: 2,
  delayMax: 6,
  autoDownloadInterval: 50
};

// Stats tracking
let totalKeywordsProcessed = 0;
let lastAutoDownloadCount = 0;
let currentKeyword = null;
let currentTable = null;

// ====================================
// HELPER FUNCTIONS
// ====================================

// Wrapper functions to track intervals and timeouts
function trackedSetInterval(callback, delay) {
  const intervalId = setInterval(callback, delay);
  activeIntervals.push(intervalId);
  return intervalId;
}

function trackedSetTimeout(callback, delay) {
  const timeoutId = setTimeout(callback, delay);
  activeTimeouts.push(timeoutId);
  return timeoutId;
}

function trackedClearInterval(intervalId) {
  clearInterval(intervalId);
  activeIntervals = activeIntervals.filter(id => id !== intervalId);
}

function trackedClearTimeout(timeoutId) {
  clearTimeout(timeoutId);
  activeTimeouts = activeTimeouts.filter(id => id !== timeoutId);
}

// Cleanup function to cancel all active timers
function cleanupAllTimers() {
  console.log(`[Content] Cleaning up ${activeIntervals.length} intervals and ${activeTimeouts.length} timeouts`);

  // Clear all intervals
  activeIntervals.forEach(intervalId => {
    clearInterval(intervalId);
  });
  activeIntervals = [];

  // Clear all timeouts
  activeTimeouts.forEach(timeoutId => {
    clearTimeout(timeoutId);
  });
  activeTimeouts = [];

  console.log('[Content] All timers cleaned up');
}

// Extract credit information from the page
function extractCreditInfo() {
  try {
    const limitElement = document.querySelector('#limit');
    const usagesElement = document.querySelector('#usages');
    const remainingElement = document.querySelector('#remaining');
    const exportLimitElement = document.querySelector('#export_limit');
    const exportedElement = document.querySelector('#exported');
    const remainingExportElement = document.querySelector('#remaining_export');

    if (limitElement) creditInfo.limit = parseInt(limitElement.textContent) || 0;
    if (usagesElement) creditInfo.usages = parseInt(usagesElement.textContent) || 0;
    if (remainingElement) creditInfo.remaining = parseInt(remainingElement.textContent) || 0;
    if (exportLimitElement) creditInfo.exportLimit = parseInt(exportLimitElement.textContent) || 0;
    if (exportedElement) creditInfo.exported = parseInt(exportedElement.textContent) || 0;
    if (remainingExportElement) creditInfo.remainingExport = parseInt(remainingExportElement.textContent) || 0;

    console.log('[Content] Credit info extracted:', creditInfo);

    // Save to storage for popup access
    chrome.storage.local.set({ creditInfo });

    return creditInfo;
  } catch (error) {
    console.error('[Content] Error extracting credit info:', error);
    return creditInfo;
  }
}

// Check if processing is paused or stopped
async function checkPauseState() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['isPaused', 'processingInProgress', 'isStopped'], function (data) {
      // Check if explicitly stopped first (highest priority)
      if (data.isStopped) {
        console.log('[Content] Processing stopped by user');
        cleanupAllTimers();
        sendProgressUpdate({ status: 'Stopped' });
        processingInProgress = false;
        resolve('stopped'); // is stopped
      } else if (data.isPaused && data.processingInProgress) {
        // Only consider paused if processingInProgress is also true
        console.log('[Content] Processing paused by user');
        cleanupAllTimers();
        sendProgressUpdate({ status: 'Paused' });
        processingInProgress = false;
        resolve('paused'); // is paused
      } else {
        resolve(false); // not paused or stopped
      }
    });
  });
}

// Send progress update to popup
function sendProgressUpdate(data) {
  // Extract credit info whenever progress is updated
  extractCreditInfo();

  chrome.runtime.sendMessage({
    type: 'PROGRESS_UPDATE',
    data: data
  }).catch(err => {
    // Popup might be closed, that's okay
    console.log('[Content] Could not send message to popup (might be closed)');
  });
}

// Update current processing step in storage
function updateProcessingStep(step) {
  chrome.storage.local.set({ currentProcessingStep: step }, () => {
    console.log(`[Content] Processing step updated to: ${step}`);
  });
}

// Load download flags from storage
async function loadDownloadFlags() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['downloadFlags'], function (data) {
      const flags = data.downloadFlags || {
        matchingTermsDownloaded: false,
        clustersByTermsDownloaded: false,
        parentTopicDownloaded: false,
        searchSuggestionsDownloaded: false,
        relatedTermsKeywordsDownloaded: false,
        relatedTermsParentTopicDownloaded: false,
        relatedTermsClustersByTermsDownloaded: false
      };

      // Update memory variables
      matchingTermsDownloaded = flags.matchingTermsDownloaded;
      clustersByTermsDownloaded = flags.clustersByTermsDownloaded;
      parentTopicDownloaded = flags.parentTopicDownloaded;
      searchSuggestionsDownloaded = flags.searchSuggestionsDownloaded;
      relatedTermsKeywordsDownloaded = flags.relatedTermsKeywordsDownloaded;
      relatedTermsParentTopicDownloaded = flags.relatedTermsParentTopicDownloaded;
      relatedTermsClustersByTermsDownloaded = flags.relatedTermsClustersByTermsDownloaded;

      console.log('[Content] Download flags loaded:', flags);
      resolve(flags);
    });
  });
}

// Save a download flag to storage
function saveDownloadFlag(flagName, value) {
  chrome.storage.local.get(['downloadFlags'], function (data) {
    const flags = data.downloadFlags || {};
    flags[flagName] = value;
    chrome.storage.local.set({ downloadFlags: flags }, () => {
      console.log(`[Content] Download flag saved: ${flagName} = ${value}`);
    });
  });
}

// Reset all download flags
function resetDownloadFlags() {
  const flags = {
    matchingTermsDownloaded: false,
    clustersByTermsDownloaded: false,
    parentTopicDownloaded: false,
    searchSuggestionsDownloaded: false,
    relatedTermsKeywordsDownloaded: false,
    relatedTermsParentTopicDownloaded: false,
    relatedTermsClustersByTermsDownloaded: false
  };

  // Update memory variables
  matchingTermsDownloaded = false;
  clustersByTermsDownloaded = false;
  parentTopicDownloaded = false;
  searchSuggestionsDownloaded = false;
  relatedTermsKeywordsDownloaded = false;
  relatedTermsParentTopicDownloaded = false;
  relatedTermsClustersByTermsDownloaded = false;

  // Update storage
  chrome.storage.local.set({ downloadFlags: flags }, () => {
    console.log('[Content] All download flags reset');
  });
}

// Load configuration from storage
async function loadConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['config', 'totalKeywordsProcessed', 'lastAutoDownloadCount'], function (data) {
      if (data.config) {
        config = { ...config, ...data.config };
        console.log('[Content] Config loaded:', config);
      }
      if (data.totalKeywordsProcessed !== undefined) {
        totalKeywordsProcessed = data.totalKeywordsProcessed;
        console.log('[Content] Restored totalKeywordsProcessed:', totalKeywordsProcessed);
      }
      if (data.lastAutoDownloadCount !== undefined) {
        lastAutoDownloadCount = data.lastAutoDownloadCount;
        console.log('[Content] Restored lastAutoDownloadCount:', lastAutoDownloadCount);
      }
      resolve();
    });
  });
}

// Auto-download check based on keywords processed from input CSV
async function checkAutoDownload() {
  if (config.autoDownloadInterval > 0 && totalKeywordsProcessed > 0) {
    // Check if we've crossed an interval threshold
    const currentInterval = Math.floor(totalKeywordsProcessed / config.autoDownloadInterval);
    const lastInterval = Math.floor(lastAutoDownloadCount / config.autoDownloadInterval);

    if (currentInterval > lastInterval) {
      console.log(`[Content] Auto-download triggered: ${totalKeywordsProcessed} keywords processed from CSV`);
      lastAutoDownloadCount = totalKeywordsProcessed;

      // Wait for storage to complete before downloading
      await new Promise((resolve) => {
        chrome.storage.local.set({ lastAutoDownloadCount }, () => {
          console.log('[Content] Auto-download count saved to storage');
          resolve();
        });
      });

      await downloadTimestampedExcelFromContent();
      sendProgressUpdate({ status: `Auto-download complete (${totalKeywordsProcessed} keywords)` });
    }
  }
}

document.addEventListener("DOMContentLoaded", init);

if (
  document.readyState === "complete" ||
  document.readyState === "interactive"
) {
  setTimeout(init, 100);
}

async function init() {
  if (
    !window.location.href.includes("hrefs.digitavision.com") ||
    processingInProgress ||
    scriptInitialized
  ) {
    return;
  }

  scriptInitialized = true;
  processingInProgress = true;
  console.log("[Content] Ahrefs page detected, waiting for page load...");

  // Load configuration first
  await loadConfig();

  // Load download flags from storage
  await loadDownloadFlags();

  // Extract initial credit info
  extractCreditInfo();

  // Use configurable delay
  const initialDelay = randomDelay(config.delayMin * 1000, config.delayMax * 1000);
  console.log(`[Content] Waiting ${initialDelay}ms before starting...`);

  trackedSetTimeout(async () => {
    // Check if stopped/paused before proceeding
    const pauseState = await checkPauseState();
    if (pauseState) {
      processingInProgress = false;
      scriptInitialized = false;
      return;
    }
    chrome.storage.local.get(
      [
        "groupedKeywords",
        "currentCountryIndex",
        "currentGroupIndex",
        "accumulatedData",
      ],
      function (data) {
        console.log("[Content] Storage data retrieved:", data);

        const groupedKeywords = data.groupedKeywords || {};
        const countries = Object.keys(groupedKeywords);
        const countryIndex = data.currentCountryIndex || 0;
        const groupIndex = data.currentGroupIndex || 0;

        if (countries.length === 0) {
          console.log("[Content] No keywords to process");
          processingInProgress = false;
          scriptInitialized = false;
          return;
        }

        const country = countries[countryIndex];

        // Reset flags if we're starting a new country
        if (currentCountry !== country) {
          console.log(`[Content] Starting new country: ${country}`);
          currentCountry = country;
          resetDownloadFlags();
        }

        const groups = groupedKeywords[country] || [];
        const currentGroup = groups[groupIndex];

        // Initialize accumulated data structure if not exists
        if (data.accumulatedData) {
          // Check if the old structure exists (objects with country keys)
          // and migrate to new structure (arrays)
          const oldData = data.accumulatedData;

          // Check if it's the old format (has country keys as objects)
          if (oldData.matchingTerms && typeof oldData.matchingTerms === 'object' && !Array.isArray(oldData.matchingTerms)) {
            console.log('[Content] Migrating from old data structure to new format...');

            // Migrate old structure to new structure
            accumulatedData = {
              matchingTerms: [],
              clustersByTerms: [],
              parentTopics: [],
              searchSuggestions: [],
              relatedTermsKeywords: [],
              relatedTermsParentTopics: [],
              relatedTermsClustersByTerms: []
            };

            // Merge all country data into single arrays
            Object.keys(oldData.matchingTerms || {}).forEach(country => {
              if (oldData.matchingTerms[country]) {
                accumulatedData.matchingTerms.push(...oldData.matchingTerms[country]);
              }
            });

            Object.keys(oldData.clustersByTerms || {}).forEach(country => {
              if (oldData.clustersByTerms[country]) {
                accumulatedData.clustersByTerms.push(...oldData.clustersByTerms[country]);
              }
            });

            Object.keys(oldData.parentTopics || {}).forEach(country => {
              if (oldData.parentTopics[country]) {
                accumulatedData.parentTopics.push(...oldData.parentTopics[country]);
              }
            });

            Object.keys(oldData.searchSuggestions || {}).forEach(country => {
              if (oldData.searchSuggestions[country]) {
                accumulatedData.searchSuggestions.push(...oldData.searchSuggestions[country]);
              }
            });

            console.log('[Content] Migration completed');
          } else {
            // Already in new format - ensure all properties exist
            accumulatedData = {
              matchingTerms: oldData.matchingTerms || [],
              clustersByTerms: oldData.clustersByTerms || [],
              parentTopics: oldData.parentTopics || [],
              searchSuggestions: oldData.searchSuggestions || [],
              relatedTermsKeywords: oldData.relatedTermsKeywords || [],
              relatedTermsParentTopics: oldData.relatedTermsParentTopics || [],
              relatedTermsClustersByTerms: oldData.relatedTermsClustersByTerms || []
            };
          }
        }

        // Save the accumulated data structure
        chrome.storage.local.set({ accumulatedData });

        if (!currentGroup || currentGroup.length === 0) {
          console.log("[Content] No keywords in current group");
          processingInProgress = false;
          scriptInitialized = false;
          return;
        }

        console.log(
          `[Content] Processing: ${currentCountry}, group ${groupIndex + 1}/${groups.length
          }`
        );

        // Send initial progress update
        sendProgressUpdate({
          currentCountry: currentCountry,
          currentGroup: `${groupIndex + 1}/${groups.length}`,
          status: 'Processing',
          rowCounts: {
            matchingTerms: accumulatedData.matchingTerms.length,
            parentTopics: accumulatedData.parentTopics.length,
            clustersByTerms: accumulatedData.clustersByTerms.length,
            searchSuggestions: accumulatedData.searchSuggestions.length,
            relatedTermsKeywords: accumulatedData.relatedTermsKeywords.length,
            relatedTermsParentTopics: accumulatedData.relatedTermsParentTopics.length,
            relatedTermsClustersByTerms: accumulatedData.relatedTermsClustersByTerms.length
          }
        });

        fillKeywords(currentCountry, currentGroup, () => {
          processingInProgress = false;
          scriptInitialized = false;
        });
      }
    );
  }, initialDelay);
}

async function fillKeywords(country, keywords, callback) {
  // Check if paused
  if (await checkPauseState()) {
    return;
  }

  console.log(
    `[Content] Attempting to fill keywords for ${country}:`,
    keywords
  );

  currentKeyword = keywords[0]; // Track first keyword
  sendProgressUpdate({
    currentKeyword: keywords.join(", "),
    status: 'Filling keywords...'
  });

  const selectors = [
    'textarea[placeholder*="keyword" i]',
    "textarea.css-1mp9qvn-input",
    'textarea[spellcheck="false"]',
    "textarea",
  ];

  tryWithMultipleSelectors(selectors, 30000)
    .then(async (textarea) => {
      // Check pause again before proceeding
      if (await checkPauseState()) {
        return;
      }

      console.log("[Content] Found textarea, filling keywords...");
      const keywordString = keywords.join(", ");

      textarea.focus();
      trackedSetTimeout(() => {
        textarea.click();
        trackedSetTimeout(() => {
          simulatePaste(textarea, keywordString, () => {
            trackedSetTimeout(() => {
              clickSearchButton();
              if (callback) trackedSetTimeout(callback, randomDelay(config.delayMin * 1000, config.delayMax * 1000));
            }, randomDelay(config.delayMin * 500, config.delayMax * 500));
          });
        }, randomDelay(300, 800));
      }, randomDelay(500, 1200));
    })
    .catch((error) => {
      console.error(error.message);
      processingInProgress = false;
      scriptInitialized = false;
    });
}

function randomDelay(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function simulatePaste(element, text, callback) {
  console.log('[Content] Simulating paste operation...');

  // Focus the element
  element.focus();

  // Set the value directly (simulating paste)
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    'value'
  ).set;
  nativeInputValueSetter.call(element, text);

  // Dispatch paste event
  element.dispatchEvent(
    new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer()
    })
  );

  // Dispatch input event (important for React/controlled inputs)
  element.dispatchEvent(
    new Event('input', { bubbles: true, cancelable: true, composed: true })
  );

  // Dispatch change event
  element.dispatchEvent(
    new Event('change', { bubbles: true, cancelable: true })
  );

  // Additional InputEvent for React compatibility
  element.dispatchEvent(
    new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertFromPaste',
      data: text
    })
  );

  console.log('[Content] Paste simulation complete');

  // Execute callback after a short delay
  if (callback) {
    trackedSetTimeout(callback, randomDelay(300, 600));
  }
}

function tryWithMultipleSelectors(selectors, timeout) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    let selectorIndex = 0;

    function tryNextSelector() {
      if (selectorIndex >= selectors.length) {
        reject(new Error(`None of the selectors worked within ${timeout}ms`));
        return;
      }

      const currentSelector = selectors[selectorIndex];
      console.log(`[Content] Trying selector: ${currentSelector}`);

      const element = document.querySelector(currentSelector);
      if (element) {
        console.log(
          `[Content] Found element with selector: ${currentSelector}`
        );
        resolve(element);
        return;
      }

      if (Date.now() - startTime >= timeout) {
        reject(
          new Error(`Element not found with any selector within ${timeout}ms`)
        );
        return;
      }

      trackedSetTimeout(() => {
        if (
          Date.now() - startTime >=
          (timeout / selectors.length) * (selectorIndex + 1)
        ) {
          selectorIndex++;
        }
        tryNextSelector();
      }, 1000);
    }

    tryNextSelector();
  });
}

async function clickSearchButton() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  const searchButton =
    document.querySelector(
      'button[type="button"]:has(svg path[d*="M6 11C7.01929"])'
    ) ||
    Array.from(document.querySelectorAll('button[type="button"]')).find(
      (btn) => {
        const svg = btn.querySelector("svg");
        return svg && svg.querySelector('path[d*="M6 11C7.01929"]');
      }
    );

  if (searchButton) {
    console.log("[Content] Clicking search button...");
    trackedSetTimeout(async () => {
      const pauseState = await checkPauseState();
      if (pauseState) return;

      searchButton.click();
      trackedSetTimeout(() => {
        waitForAndClickMatchingTermsButton();
      }, randomDelay(2000, 3000));
    }, randomDelay(400, 900));
  } else {
    console.warn("[Content] Search button not found");
  }
}

async function clickOverviewButton() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for Overview button...');
  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }
    // Try multiple selectors to find the Overview button
    const overviewButton =
      document.querySelector('a[title="Overview"]') ||
      Array.from(document.querySelectorAll('a')).find(
        (link) =>
          link.textContent.trim().toLowerCase() === 'overview' &&
          link.href.includes('/overview')
      );

    if (overviewButton) {
      trackedClearInterval(checkButton);
      console.log('[Content] Overview button found. Clicking...');
      trackedSetTimeout(() => {
        overviewButton.click();
        trackedSetTimeout(() => {
          // Page has navigated to overview, reset flags and reinitialize
          console.log('[Content] Navigated to Overview page, reinitializing...');
          processingInProgress = false;
          scriptInitialized = false;
          trackedSetTimeout(init, randomDelay(2000, 3000));
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error('[Content] Overview button not found, using fallback navigation');
      // Fallback to direct navigation if button not found
      const countryCode = getCountryCode(currentCountry);
      window.location.href = `https://hrefs.digitavision.com/keywords-explorer/google/${countryCode}/overview`;
    }
  }, 500);
}

async function waitForAndClickSearchSuggestionsButton() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('searchSuggestions');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const searchSuggestionsLink =
      document.querySelector('a[title="Search suggestions"]') ||
      Array.from(document.querySelectorAll("a")).find(
        (link) =>
          link.textContent.includes("Search suggestions") &&
          link.href.includes("/ideas/searchSuggestions")
      );

    if (searchSuggestionsLink) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Search suggestions button...");
      trackedSetTimeout(() => {
        searchSuggestionsLink.click();
        trackedSetTimeout(() => {
          waitForSearchSuggestionsTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error("[Content] Search suggestions button not found");
      waitForAndClickMatchingTermsButton();
    }
  }, 500);
}

async function waitForAndClickRelatedTermsButton() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('relatedTerms');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const relatedTermsLink =
      document.querySelector('a[title="Related terms"]') ||
      Array.from(document.querySelectorAll("a")).find(
        (link) =>
          link.textContent.includes("Related terms") &&
          link.href.includes("/ideas/relatedTerms")
      );

    if (relatedTermsLink) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Related terms button...");
      trackedSetTimeout(() => {
        relatedTermsLink.click();
        trackedSetTimeout(() => {
          waitForRelatedTermsKeywordsTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error("[Content] Related terms button not found");
      checkAndProcessNext();
    }
  }, 500);
}

async function waitForAndClickMatchingTermsButton() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('matchingTerms');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const matchingTermsLink =
      document.querySelector('a[title="Matching terms"]') ||
      Array.from(document.querySelectorAll("a")).find(
        (link) =>
          link.textContent.includes("Matching terms") &&
          link.href.includes("/ideas/matchingTerms")
      );

    if (matchingTermsLink) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Matching terms button...");
      trackedSetTimeout(() => {
        matchingTermsLink.click();
        trackedSetTimeout(() => {
          waitForTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error("[Content] Matching terms button not found");
      checkAndProcessNext();
    }
  }, 500);
}

async function waitForSearchSuggestionsTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for search suggestions table...');
  sendProgressUpdate({
    currentTable: 'Search Suggestions',
    status: 'Waiting for search suggestions table...'
  });

  let attempts = 0;
  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }
    const table =
      document.querySelector("table.css-18gur7r-table") ||
      Array.from(document.querySelectorAll("table")).find(
        (t) => t.querySelectorAll("thead th").length > 5
      );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log(
          "[Content] Search suggestions table still loading, waiting..."
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error("[Content] Search suggestions table loading timeout");

          waitForAndClickMatchingTermsButton();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Search suggestions table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Search suggestions table has insufficient data after timeout"
          );

          waitForAndClickMatchingTermsButton();
        }

        return;
      }

      if (searchSuggestionsDownloaded) {
        trackedClearInterval(checkTable);

        console.log(
          "[Content] Search suggestions already downloaded, proceeding..."
        );

        waitForAndClickMatchingTermsButton();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const searchSuggestionsData = parseSearchSuggestionsTableToCSV(table, country);

          if (
            !searchSuggestionsData ||
            searchSuggestionsData.trim() === "" ||
            searchSuggestionsData.split("\n").length <= 2
          ) {
            console.log(
              "[Content] Parsed search suggestions data is empty, retrying..."
            );

            attempts++;

            if (attempts >= maxAttempts) {
              console.error(
                "[Content] Search suggestions data is empty after timeout"
              );

              waitForAndClickMatchingTermsButton();
            } else {
              trackedSetTimeout(() => {
                waitForSearchSuggestionsTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          searchSuggestionsDownloaded = true;

          downloadCSV(
            searchSuggestionsData,
            `${country}_search_suggestions.csv`
          );

          trackedSetTimeout(
            waitForAndClickRelatedTermsButton,
            randomDelay(2500, 3500)
          );
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Search suggestions table not found");

      waitForAndClickMatchingTermsButton();
    }
  }, 2000);
}

async function waitForRelatedTermsKeywordsTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for related terms keywords table...');
  sendProgressUpdate({
    currentTable: 'Related Terms - Keywords',
    status: 'Waiting for related terms keywords table...'
  });

  let attempts = 0;
  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }

    // Validate we're on the Related Terms page
    if (!window.location.href.includes('/ideas/relatedTerms')) {
      console.log('[Content] Not on Related Terms page, waiting...');
      attempts++;
      if (attempts >= maxAttempts) {
        trackedClearInterval(checkTable);
        console.error('[Content] URL validation timeout - not on Related Terms page');
        waitForRelatedTermsParentTopicTab();
      }
      return;
    }

    const table =
      document.querySelector("table.css-18gur7r-table") ||
      Array.from(document.querySelectorAll("table")).find(
        (t) => t.querySelectorAll("thead th").length > 5
      );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log(
          "[Content] Related terms keywords table still loading, waiting..."
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error("[Content] Related terms keywords table loading timeout");

          waitForRelatedTermsParentTopicTab();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Related terms keywords table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Related terms keywords table has insufficient data after timeout"
          );

          waitForRelatedTermsParentTopicTab();
        }

        return;
      }

      if (relatedTermsKeywordsDownloaded) {
        trackedClearInterval(checkTable);

        console.log(
          "[Content] Related terms keywords already downloaded, proceeding..."
        );

        waitForRelatedTermsParentTopicTab();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const keywordData = parseMatchingTermsTableToCSV(table, country);

          if (
            !keywordData ||
            keywordData.trim() === "" ||
            keywordData.split("\n").length <= 2
          ) {
            console.log(
              "[Content] Parsed related terms keywords data is empty, retrying..."
            );

            attempts++;

            if (attempts >= maxAttempts) {
              console.error(
                "[Content] Related terms keywords data is empty after timeout"
              );

              waitForRelatedTermsParentTopicTab();
            } else {
              trackedSetTimeout(() => {
                waitForRelatedTermsKeywordsTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          relatedTermsKeywordsDownloaded = true;

          downloadCSV(
            keywordData,
            `${country}_related_terms_keywords.csv`
          );

          trackedSetTimeout(
            waitForRelatedTermsParentTopicTab,
            randomDelay(2500, 3500)
          );
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Related terms keywords table not found");

      waitForRelatedTermsParentTopicTab();
    }
  }, 2000);
}

async function waitForRelatedTermsParentTopicTab() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('relatedTermsParentTopic');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const parentTopicButton = Array.from(document.querySelectorAll("button")).find(
      (btn) => btn.textContent.includes("Clusters by Parent Topic")
    );

    if (parentTopicButton) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Related Terms Parent Topic tab...");
      trackedSetTimeout(() => {
        parentTopicButton.click();
        trackedSetTimeout(() => {
          waitForRelatedTermsParentTopicTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error("[Content] Related Terms Parent Topic tab not found");
      waitForRelatedTermsClustersByTermsTab();
    }
  }, 500);
}

async function waitForRelatedTermsParentTopicTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for related terms parent topic table...');
  sendProgressUpdate({
    currentTable: 'Related Terms - Parent Topics',
    status: 'Waiting for related terms parent topic table...'
  });

  let attempts = 0;

  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }

    // Validate we're on the Related Terms page
    if (!window.location.href.includes('/ideas/relatedTerms')) {
      console.log('[Content] Not on Related Terms page, waiting...');
      attempts++;
      if (attempts >= maxAttempts) {
        trackedClearInterval(checkTable);
        console.error('[Content] URL validation timeout - not on Related Terms page');
        waitForRelatedTermsClustersByTermsTab();
      }
      return;
    }

    const table =
      document.querySelector("table.css-18gur7r-table") ||
      Array.from(document.querySelectorAll("table")).find(
        (t) => t.querySelectorAll("thead th").length > 5
      );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log(
          "[Content] Related terms parent topic table still loading, waiting..."
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Related terms parent topic table loading timeout"
          );

          waitForRelatedTermsClustersByTermsTab();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Related terms parent topic table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Related terms parent topic table has insufficient data after timeout"
          );

          waitForRelatedTermsClustersByTermsTab();
        }

        return;
      }

      if (relatedTermsParentTopicDownloaded) {
        trackedClearInterval(checkTable);

        console.log(
          "[Content] Related terms parent topic already downloaded, proceeding..."
        );

        waitForRelatedTermsClustersByTermsTab();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const parentTopicData = parseParentTopicTableToCSV(table, country);

          if (
            !parentTopicData ||
            parentTopicData.trim() === "" ||
            parentTopicData.split("\n").length <= 2
          ) {
            console.log(
              "[Content] Parsed related terms parent topic data is empty, retrying..."
            );

            attempts++;

            if (attempts >= maxAttempts) {
              console.error(
                "[Content] Related terms parent topic data is empty after timeout"
              );

              waitForRelatedTermsClustersByTermsTab();
            } else {
              trackedSetTimeout(() => {
                waitForRelatedTermsParentTopicTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          relatedTermsParentTopicDownloaded = true;

          downloadCSV(
            parentTopicData,
            `${country}_related_terms_parent_topics.csv`
          );

          trackedSetTimeout(
            waitForRelatedTermsClustersByTermsTab,
            randomDelay(2500, 3500)
          );
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Related terms parent topic table not found");

      waitForRelatedTermsClustersByTermsTab();
    }
  }, 2000);
}

async function waitForRelatedTermsClustersByTermsTab() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('relatedTermsClustersByTerms');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const clustersByTermsButton = Array.from(
      document.querySelectorAll("button")
    ).find((btn) => btn.textContent.includes("Clusters by terms"));

    if (clustersByTermsButton) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Related Terms Clusters by Terms tab...");
      trackedSetTimeout(() => {
        clustersByTermsButton.click();
        trackedSetTimeout(() => {
          waitForRelatedTermsClustersByTermsTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error("[Content] Related Terms Clusters by Terms tab not found");
      checkAndProcessNext();
    }
  }, 500);
}

async function waitForRelatedTermsClustersByTermsTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for related terms clusters by terms table...');
  sendProgressUpdate({
    currentTable: 'Related Terms - Clusters by Terms',
    status: 'Waiting for related terms clusters by terms table...'
  });

  let attempts = 0;
  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }

    // Validate we're on the Related Terms page
    if (!window.location.href.includes('/ideas/relatedTerms')) {
      console.log('[Content] Not on Related Terms page, waiting...');
      attempts++;
      if (attempts >= maxAttempts) {
        trackedClearInterval(checkTable);
        console.error('[Content] URL validation timeout - not on Related Terms page');
        checkAndProcessNext();
      }
      return;
    }

    const table =
      document.querySelector("table.css-18gur7r-table") ||
      Array.from(document.querySelectorAll("table")).find(
        (t) => t.querySelectorAll("thead th").length > 5
      );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log(
          "[Content] Related terms clusters by terms table still loading, waiting..."
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Related terms clusters by terms table loading timeout"
          );

          checkAndProcessNext();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Related terms clusters by terms table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Related terms clusters by terms table has insufficient data after timeout"
          );

          checkAndProcessNext();
        }

        return;
      }

      if (relatedTermsClustersByTermsDownloaded) {
        trackedClearInterval(checkTable);

        console.log(
          "[Content] Related terms clusters by terms already downloaded, proceeding..."
        );

        checkAndProcessNext();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const clustersByTermsData = parseClustersByTermsTableToCSV(table, country);

          if (
            !clustersByTermsData ||
            clustersByTermsData.trim() === "" ||
            clustersByTermsData.split("\n").length <= 2
          ) {
            console.log(
              "[Content] Parsed related terms clusters by terms data is empty, retrying..."
            );

            attempts++;

            if (attempts >= maxAttempts) {
              console.error(
                "[Content] Related terms clusters by terms data is empty after timeout"
              );

              checkAndProcessNext();
            } else {
              trackedSetTimeout(() => {
                waitForRelatedTermsClustersByTermsTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          relatedTermsClustersByTermsDownloaded = true;

          downloadCSV(
            clustersByTermsData,
            `${country}_related_terms_clusters_by_terms.csv`
          );

          trackedSetTimeout(
            checkAndProcessNext,
            randomDelay(2500, 3500)
          );
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Related terms clusters by terms table not found");

      checkAndProcessNext();
    }
  }, 2000);
}

async function waitForTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for matching terms table...');
  sendProgressUpdate({
    currentTable: 'Matching Terms',
    status: 'Waiting for matching terms table...'
  });

  let attempts = 0;

  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }

    // Validate we're on the Matching Terms page
    if (!window.location.href.includes('/ideas/matchingTerms')) {
      console.log('[Content] Not on Matching Terms page, waiting...');
      attempts++;
      if (attempts >= maxAttempts) {
        trackedClearInterval(checkTable);
        console.error('[Content] URL validation timeout - not on Matching Terms page');
        waitForAndClickClustersByTermsTab();
      }
      return;
    }

    const table =
      document.querySelector("table.css-18gur7r-table") ||
      Array.from(document.querySelectorAll("table")).find(
        (t) => t.querySelectorAll("thead th").length > 5
      );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log("[Content] Matching terms table still loading, waiting...");

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error("[Content] Matching terms table loading timeout");

          waitForAndClickParentTopicTab();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Matching terms table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Matching terms table has insufficient data after timeout"
          );

          waitForAndClickParentTopicTab();
        }

        return;
      }

      if (matchingTermsDownloaded) {
        trackedClearInterval(checkTable);

        console.log(
          "[Content] Matching terms already downloaded, proceeding..."
        );

        waitForAndClickParentTopicTab();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const keywordData = parseMatchingTermsTableToCSV(table, country);

          if (
            !keywordData ||
            keywordData.trim() === "" ||
            keywordData.split("\n").length <= 2
          ) {
            console.log(
              "[Content] Parsed matching terms data is empty, retrying..."
            );

            attempts++;

            if (attempts >= maxAttempts) {
              console.error("[Content] Matching terms data is empty after timeout");

              waitForAndClickParentTopicTab();
            } else {
              setTimeout(() => {
                waitForTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          matchingTermsDownloaded = true;

          downloadCSV(keywordData, `${country}_matching_terms.csv`);

          trackedSetTimeout(waitForAndClickParentTopicTab, randomDelay(2500, 3500));
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Matching terms table not found");

      waitForAndClickParentTopicTab();
    }
  }, 2000);
}

async function waitForAndClickParentTopicTab() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('parentTopics');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const parentTopicButton = Array.from(
      document.querySelectorAll("button")
    ).find((btn) => btn.textContent.includes("Clusters by Parent Topic"));

    if (parentTopicButton) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Parent Topic tab...");
      trackedSetTimeout(() => {
        parentTopicButton.click();
        trackedSetTimeout(() => {
          waitForParentTopicTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error("[Content] Parent Topic tab not found");
      checkAndProcessNext();
    }
  }, 500);
}

// Add new function to handle Clusters by terms table
async function waitForAndClickClustersByTermsTab() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  // Update processing step
  updateProcessingStep('clustersByTerms');

  let attempts = 0;
  const maxAttempts = 30;

  const checkButton = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkButton);
      return;
    }

    const clustersByTermsButton = Array.from(
      document.querySelectorAll("button")
    ).find((btn) => btn.textContent.includes("Clusters by terms"));

    if (clustersByTermsButton) {
      trackedClearInterval(checkButton);
      console.log("[Content] Clicking Clusters by terms tab...");
      trackedSetTimeout(() => {
        clustersByTermsButton.click();
        trackedSetTimeout(() => {
          waitForClustersByTermsTableAndParse();
        }, randomDelay(2000, 3000));
      }, randomDelay(500, 1000));
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkButton);
      console.error(
        "[Content] Clusters by terms tab not found, proceeding to parent topic tab"
      );
      // If clusters by terms tab is not found, proceed to parent topic tab
      waitForAndClickParentTopicTab();
    }
  }, 500);
}

async function waitForClustersByTermsTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for clusters by terms table...');
  sendProgressUpdate({
    currentTable: 'Clusters by Terms',
    status: 'Waiting for clusters by terms table...'
  });

  let attempts = 0;

  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }

    // Validate we're on the Matching Terms page
    if (!window.location.href.includes('/ideas/matchingTerms')) {
      console.log('[Content] Not on Matching Terms page, waiting...');
      attempts++;
      if (attempts >= maxAttempts) {
        trackedClearInterval(checkTable);
        console.error('[Content] URL validation timeout - not on Matching Terms page');
        waitForAndClickParentTopicTab();
      }
      return;
    }

    const table = Array.from(document.querySelectorAll("table")).find(
      (t) => t.querySelectorAll("thead th").length > 3
    );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log("[Content] Table still loading, waiting...");

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error("[Content] Clusters by terms table loading timeout");

          waitForAndClickParentTopicTab();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Clusters by terms table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Clusters by terms table has insufficient data after timeout"
          );

          waitForAndClickParentTopicTab();
        }

        return;
      }

      if (clustersByTermsDownloaded) {
        trackedClearInterval(checkTable);

        console.log(
          "[Content] Clusters by terms already downloaded, proceeding..."
        );

        waitForAndClickParentTopicTab();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const clustersByTermsData = parseClustersByTermsTableToCSV(table, country);

          if (
            !clustersByTermsData ||
            clustersByTermsData.trim() === "" ||
            clustersByTermsData.split("\n").length <= 2
          ) {
            console.log(
              "[Content] Clusters by terms parsed data is empty, retrying..."
            );

            attempts++;

            if (attempts >= maxAttempts) {
              console.error(
                "[Content] Clusters by terms data is empty after timeout"
              );

              waitForAndClickParentTopicTab();
            } else {
              trackedSetTimeout(() => {
                waitForClustersByTermsTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          clustersByTermsDownloaded = true;

          downloadCSV(clustersByTermsData, `${country}_clusters_by_terms.csv`);

          trackedSetTimeout(waitForAndClickSearchSuggestionsButton, randomDelay(2500, 3500));
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Clusters by terms table not found");

      waitForAndClickParentTopicTab();
    }
  }, 2000);
}

async function waitForParentTopicTableAndParse() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log('[Content] Waiting for parent topic table...');
  sendProgressUpdate({
    currentTable: 'Parent Topics',
    status: 'Waiting for parent topic table...'
  });

  let attempts = 0;

  const maxAttempts = 40;

  const checkTable = trackedSetInterval(async () => {
    // Check if stopped/paused
    const pauseState = await checkPauseState();
    if (pauseState) {
      trackedClearInterval(checkTable);
      return;
    }

    // Validate we're on the Matching Terms page
    if (!window.location.href.includes('/ideas/matchingTerms')) {
      console.log('[Content] Not on Matching Terms page, waiting...');
      attempts++;
      if (attempts >= maxAttempts) {
        trackedClearInterval(checkTable);
        console.error('[Content] URL validation timeout - not on Matching Terms page');
        waitForAndClickClustersByTermsTab();
      }
      return;
    }

    const table = Array.from(document.querySelectorAll("table")).find(
      (t) => t.querySelectorAll("thead th").length > 5
    );

    if (table) {
      const tbody =
        table.querySelector(".css-1lkq3hk-tbody") ||
        table.querySelector("tbody");

      const dataRows = tbody ? tbody.querySelectorAll("tr") : [];

      const loadingIndicator = document.querySelector(
        '[data-loading], .loading, [class*="loading"]'
      );

      if (loadingIndicator) {
        console.log("[Content] Parent topic table still loading, waiting...");

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error("[Content] Parent topic table loading timeout");

          waitForAndClickClustersByTermsTab();
        }

        return;
      }

      if (dataRows.length < 3) {
        console.log(
          `[Content] Parent topic table has insufficient data (${dataRows.length} rows), waiting...`
        );

        attempts++;

        if (attempts >= maxAttempts) {
          trackedClearInterval(checkTable);

          console.error(
            "[Content] Parent topic table has insufficient data after timeout"
          );

          waitForAndClickClustersByTermsTab();
        }

        return;
      }

      if (parentTopicDownloaded) {
        trackedClearInterval(checkTable);

        console.log("[Content] Parent topic already downloaded, proceeding...");

        waitForAndClickClustersByTermsTab();

        return;
      }

      trackedClearInterval(checkTable);

      chrome.storage.local.get(
        ["currentCountryIndex", "groupedKeywords"],
        (data) => {
          const countries = Object.keys(data.groupedKeywords || {});
          const country = countries[data.currentCountryIndex || 0];

          const parentTopicData = parseParentTopicTableToCSV(table, country);

          if (
            !parentTopicData ||
            parentTopicData.trim() === "" ||
            parentTopicData.split("\n").length <= 2
          ) {
            console.log("[Content] Parent topic parsed data is empty, retrying...");

            attempts++;

            if (attempts >= maxAttempts) {
              console.error("[Content] Parent topic data is empty after timeout");

              waitForAndClickClustersByTermsTab();
            } else {
              trackedSetTimeout(() => {
                waitForParentTopicTableAndParse();
              }, randomDelay(2000, 3000));
            }

            return;
          }

          parentTopicDownloaded = true;

          downloadCSV(parentTopicData, `${country}_parent_topics.csv`);

          trackedSetTimeout(
            waitForAndClickClustersByTermsTab,
            randomDelay(2500, 3500)
          );
        }
      );
    } else if (++attempts >= maxAttempts) {
      trackedClearInterval(checkTable);

      console.error("[Content] Parent topic table not found");

      waitForAndClickClustersByTermsTab();
    }
  }, 2000);
}

function parseParentTopicTableToCSV(table, country) {
  // --- Step 1 & 2 (Retained for finding the table and correct header) ---

  let csv = [];

  let headerRow = null;
  const headerRows = table.querySelectorAll("thead tr");
  for (const row of headerRows) {
    const rowText = row.textContent;
    // Identify the row with the detailed headers (KD, SV columns)
    if (rowText.includes("KD") && rowText.includes("SV")) {
      headerRow = row;
      break;
    }
  }

  const headers = [];
  if (headerRow) {
    headerRow.querySelectorAll("th").forEach((th) => {
      let text =
        th.querySelector("span.css-6n7j50")?.textContent?.trim() ||
        th.textContent.trim().replace(/\s+/g, " ");

      // Standardize the headers
      if (text.includes("Keyword")) text = "Keyword";
      else if (text.includes("Intents")) text = "Intents";
      else if (text.includes("KD")) text = "KD";
      else if (text.includes("SV")) text = "SV";
      else if (text.includes("GR 12M")) text = "GR 12M";
      else if (text.includes("DD")) text = "DD";
      else if (text.includes("GSV")) text = "GSV";
      else if (text.includes("TP")) text = "TP";
      else if (text.includes("GTP")) text = "GTP";
      else if (text.includes("CPC")) text = "CPC";
      else if (text.includes("CPS")) text = "CPS";
      else if (text.includes("Parent Topic")) text = "Parent Topic";
      else if (text.includes("SF")) text = "SF";
      else if (text.includes("First seen")) text = "First seen";
      else if (text.includes("Updated")) text = "Updated";

      if (text.length > 0 && !text.includes("SVG") && text !== "Parent Topic") {
        // Keep "Parent Topic" out if it's the cluster/grouping column
        // as this is a list of keywords under a Parent Topic
        headers.push(text);
      } else if (text === "Parent Topic") {
        // Rename the main keyword column to "Keyword" for the final filter,
        // assuming it's the main entry point for the row data.
        headers.push("Keyword");
      } else if (th.querySelector(".css-1n5gqmr-checkbox")) {
        // Treat the checkbox column as an empty header to preserve index alignment for data
        headers.push("");
      } else if (text.length === 0) {
        headers.push("");
      }
    });

    // Simple filter to remove consecutive empty headers, but ensure array length is correct
    const cleanedHeaders = headers.filter((h) => h.length > 0);
    csv.push(cleanedHeaders.join(","));
  } else {
    console.error(
      "[Content] Could not find the actual data header row in <thead>."
    );
    return "[Content] Could not find the actual data header row in <thead>.";
  }

  // --- 3. Extract Data Rows (CRITICAL FIX: Preserve empty/skipped columns for correct indexing) ---
  const tbody =
    table.querySelector(".css-1lkq3hk-tbody") || table.querySelector("tbody");
  if (!tbody) {
    console.error("[Content] Could not find the data tbody element.");
    return csv.length > 0
      ? csv.join("\n")
      : "[Content] Could not find table body element.";
  }

  const dataRows = tbody.querySelectorAll("tr");

  dataRows.forEach((row) => {
    const rowData = [];
    const cells = row.querySelectorAll("td");

    cells.forEach((cell) => {
      let text = "";
      let skip = false;

      // Skip the side gap and the checkbox cell entirely
      if (cell.classList.contains("css-rc5r5o-sideGapCell")) {
        skip = true;
      } else if (cell.querySelector(".css-1n5gqmr-checkbox")) {
        skip = true;
      }

      if (skip) {
        // DO NOT push an empty string if it's a known skipped column (like side gap)
        // The data rows start with a skipped column and a checkbox column.
        // Since the header starts with "Keyword" (index 0 for data), we must ensure
        // that data columns start with Keyword data (index 0 for data).
        // Assuming the data extraction logic below correctly handles the *actual* data columns
        return;
      }

      // Logic for data cells (reverted to reliable specific selectors)
      if (cell.querySelector(".css-cyvgvv-keywordDifficultyLevel")) {
        text = cell
          .querySelector(".css-cyvgvv-keywordDifficultyLevel")
          .textContent.trim();
      } else if (cell.querySelector("a")) {
        // This is usually the keyword column
        text = cell.querySelector("a").textContent.trim();
      } else if (cell.querySelector(".css-fnleid-badge")) {
        const badges = cell.querySelectorAll(
          ".css-fnleid-badge .css-1uwmyp9-text"
        );
        badges.forEach((badge) => {
          text += badge.textContent.trim();
        });
      } else if (cell.querySelector(".css-1uwmyp9-text")) {
        text = cell
          .querySelector(".css-1uwmyp9-text")
          .textContent.trim()
          .replace(/\s+/g, " ");

        if (text === "N/A" || text.includes("N/A")) text = "";
        text = text.replace(/(\d+)\s+(days?|hours?)$/, "$1");
      } else if (cell.querySelector(".css-cjmlff-badge")) {
        text = cell
          .querySelector(".css-cjmlff-badge .css-1uwmyp9-text")
          .textContent.trim();
      } else {
        text = cell.textContent.trim().replace(/\s+/g, " ");
      }

      text = text.replace(/"/g, '""');
      if (text.includes(",") || text.includes("\n")) {
        text = `"${text}"`;
      }

      // CRITICAL FIX: Push the value, even if it's an empty string,
      // to preserve column alignment!
      rowData.push(text);
    });

    if (rowData.length > 0) {
      csv.push(rowData.join(","));
    }
  });

  // --- 4. AFTER CSV IS COMPLETE → Filter to only Keyword + SV ---
  const fullCsv = csv.join("\n");
  const lines = fullCsv.split("\n");

  if (lines.length < 1) return "";

  // Find column positions based on the extracted header row
  const headersInCsv = lines[0].split(",");
  const keywordIndex = headersInCsv.indexOf("Keyword");
  const svIndex = headersInCsv.indexOf("SV");

  if (keywordIndex === -1 || svIndex === -1) {
    console.warn(
      `[Content] Could not find required columns. Keyword Index: ${keywordIndex}, SV Index: ${svIndex}. Returning full CSV.`
    );
    return fullCsv;
  }

  const filtered = [];
  filtered.push("Country,Keyword,SV");

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    // Ensure we don't go out of bounds
    const keyword = cols[keywordIndex] !== undefined ? cols[keywordIndex] : "";
    const sv = cols[svIndex] !== undefined ? cols[svIndex] : "";
    filtered.push(`${country},${keyword},${sv}`);
  }

  return filtered.join("\n");
}

// Function to parse Search Suggestions table (Country, Keyword, SV format)
function parseSearchSuggestionsTableToCSV(table, country) {
  let csv = [];
  let headerRow = null;
  const allHeaderTRs = table.querySelectorAll("thead tr");

  for (const tr of allHeaderTRs) {
    if (
      tr.textContent.includes("KD") &&
      tr.textContent.includes("SV")
    ) {
      headerRow = tr;
      break;
    }
  }

  // If still not found, try to find any header row with multiple columns
  if (!headerRow && allHeaderTRs.length > 0) {
    for (const tr of allHeaderTRs) {
      const thCount = tr.querySelectorAll("th, td").length;
      if (thCount > 5) {
        headerRow = tr;
        break;
      }
    }
  }

  if (headerRow) {
    const headers = [];
    headerRow.querySelectorAll("th, td").forEach((cell) => {
      if (
        cell.classList.contains("css-rc5r5o-sideGapCell") ||
        cell.querySelector(".css-1n5gqmr-checkbox")
      ) {
        return;
      }

      let text =
        cell.querySelector("span.css-6n7j50")?.textContent?.trim() ||
        cell.textContent.trim().replace(/\s+/g, " ");

      if (text.includes("Keyword")) text = "Keyword";
      else if (text.includes("Intents")) text = "Intents";
      else if (text.includes("KD")) text = "KD";
      else if (text.includes("SV") && !text.includes("GSV")) text = "SV";
      else if (text.includes("GR 12M")) text = "GR 12M";
      else if (text.includes("DD")) text = "DD";
      else if (text.includes("GSV")) text = "GSV";
      else if (text.includes("TP")) text = "TP";
      else if (text.includes("GTP")) text = "GTP";
      else if (text.includes("CPC")) text = "CPC";
      else if (text.includes("CPS")) text = "CPS";
      else if (text.includes("Parent Topic")) text = "Parent Topic";
      else if (text.includes("SF")) text = "SF";
      else if (text.includes("First seen")) text = "First seen";
      else if (text.includes("Updated")) text = "Updated";

      if (text.length > 0 && !text.includes("SVG")) {
        headers.push(text);
      } else if (text.length === 0) {
        if (cell.querySelector(".css-tp9qye-volumeChart")) {
          headers.push("");
        } else {
          headers.push("");
        }
      }
    });

    const finalHeaders = headers.filter((h, index) => {
      if (h.length > 0) return true;
      return true;
    });

    csv.push(finalHeaders.join(","));
  } else {
    console.error(
      "[Content] Error: Could not find the actual data header row in <thead>."
    );
    // Return a minimal CSV with just the expected header
    return "Keyword,SV";
  }

  const tbody =
    table.querySelector(".css-1lkq3hk-tbody") || table.querySelector("tbody");

  if (!tbody) {
    console.error("[Content] Error: Could not find the data tbody element.");
    return (
      csv.join("\n") || "[Content] Error: Could not find table body element."
    );
  }

  const dataRows = tbody.querySelectorAll("tr");
  const expectedColumnCount = csv[0] ? csv[0].split(",").length : 0;

  dataRows.forEach((row) => {
    const rowData = [];
    const cells = row.querySelectorAll("td");

    cells.forEach((cell) => {
      if (
        cell.classList.contains("css-rc5r5o-sideGapCell") ||
        cell.querySelector(".css-1n5gqmr-checkbox")
      ) {
        return;
      }

      let text = "";

      if (cell.querySelector(".css-cyvgvv-keywordDifficultyLevel")) {
        text = cell
          .querySelector(".css-cyvgvv-keywordDifficultyLevel")
          .textContent.trim();
      } else if (cell.querySelector("a")) {
        text = cell.querySelector("a").textContent.trim();
      } else if (cell.querySelector(".css-fnleid-badge")) {
        const badges = cell.querySelectorAll(
          ".css-fnleid-badge .css-1uwmyp9-text"
        );
        badges.forEach((badge) => {
          text += badge.textContent.trim();
        });
      } else if (cell.querySelector(".css-cjmlff-badge")) {
        text = cell
          .querySelector(".css-cjmlff-badge .css-1uwmyp9-text")
          .textContent.trim();
      } else if (cell.querySelector(".css-1uwmyp9-text")) {
        text = cell
          .querySelector(".css-1uwmyp9-text")
          .textContent.trim()
          .replace(/\s+/g, " ");

        if (text === "N/A" || text.includes("N/A")) text = "";
        text = text.replace(/(\d+)\s+(days?|hours?)$/, "$1");
      } else {
        text = cell.textContent.trim().replace(/\s+/g, " ");
      }

      text = text.replace(/"/g, '""');
      if (text.includes(",") || text.includes("\n")) {
        text = `"${text}"`;
      }

      rowData.push(text);
    });

    if (rowData.length > 0) {
      csv.push(rowData.join(","));
    }
  });

  const fullCsv = csv.join("\n");
  const lines = fullCsv.split("\n");

  if (lines.length < 1) return "";

  const headersInCsv = lines[0].split(",");
  const keywordIndex = headersInCsv.indexOf("Keyword");
  const svIndex = headersInCsv.indexOf("SV");

  if (keywordIndex === -1 || svIndex === -1) {
    console.warn(
      `[Content] Could not find required columns (Keyword, SV). Returning full CSV.`
    );
    return fullCsv;
  }

  const filtered = [];
  filtered.push("Country,Keyword,SV");

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const keyword = cols[keywordIndex] !== undefined ? cols[keywordIndex] : "";
    const sv = cols[svIndex] !== undefined ? cols[svIndex] : "";
    filtered.push(`${country},${keyword},${sv}`);
  }

  return filtered.join("\n");
}

// Function to parse Matching Terms table (Country, Keyword, SV format)
function parseMatchingTermsTableToCSV(table, country) {
  let csv = [];
  let headerRow = null;
  const headerRows = table.querySelectorAll("thead tr");

  for (const row of headerRows) {
    const headerCells = row.querySelectorAll("th");
    if (headerCells.length > 5) {
      headerRow = row;
      break;
    }
  }

  if (!headerRow) {
    const allHeaders = table.querySelectorAll("th");
    if (allHeaders.length > 5) {
      headerRow = allHeaders[0].closest("tr");
    }
  }

  if (headerRow) {
    const headers = [];
    headerRow.querySelectorAll("th").forEach((th) => {
      let text =
        th.querySelector("span.css-6n7j50")?.textContent?.trim() ||
        th.textContent.trim().replace(/\s+/g, " ");

      const headerMap = {
        Keyword: "Keyword",
        Intents: "Intents",
        KD: "KD",
        SV: "SV",
        "GR 12M": "GR 12M",
        DD: "DD",
        GSV: "GSV",
        TP: "TP",
        GTP: "GTP",
        CPC: "CPC",
        CPS: "CPS",
        "Parent Topic": "Parent Topic",
        SF: "SF",
        "First seen": "First seen",
        Updated: "Updated",
      };

      Object.keys(headerMap).forEach((key) => {
        if (text.includes(key)) text = headerMap[key];
      });

      if (text.length > 0 && !text.includes("SVG") && text !== "") {
        headers.push(text);
      }
    });

    csv.push(headers.filter((h) => h.length > 0).join(","));
  } else {
    console.log("[Content] Using default headers for matching terms");
    csv.push("Keyword,SV");
  }

  const tbody =
    table.querySelector(".css-1lkq3hk-tbody") || table.querySelector("tbody");

  if (!tbody) {
    return csv.join("\n");
  }

  const dataRows = tbody.querySelectorAll("tr");

  dataRows.forEach((row) => {
    const rowData = [];
    const cells = row.querySelectorAll("td");

    cells.forEach((cell) => {
      if (
        cell.classList.contains("css-rc5r5o-sideGapCell") ||
        cell.querySelector(".css-1n5gqmr-checkbox")
      ) {
        return;
      }

      let text =
        cell.querySelector("a[title]")?.textContent.trim() ||
        cell
          .querySelector(".css-1uwmyp9-text")
          ?.textContent.trim()
          .replace(/\s+/g, " ") ||
        cell.textContent.trim().replace(/\s+/g, " ");

      text = text.replace(/"/g, '""');

      if (text.includes(",") || text.includes("\n")) {
        text = `"${text}"`;
      }

      if (text !== "") rowData.push(text);
    });

    if (rowData.length > 0) {
      csv.push(rowData.join(","));
    }
  });

  const fullCsv = csv.join("\n");
  const lines = fullCsv.split("\n");

  if (lines.length < 2) return fullCsv;

  const headers = lines[0].split(",");
  const keywordIndex = headers.findIndex((h) =>
    h.toLowerCase().includes("keyword")
  );
  const svIndex = headers.findIndex(
    (h) => h === "SV" || h.toLowerCase().includes("sv")
  );

  if (keywordIndex === -1 || svIndex === -1) {
    return fullCsv;
  }

  const filtered = ["Country,Keyword,SV"];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const keyword = cols[keywordIndex] || "";
    const sv = cols[svIndex] || "";
    if (keyword && sv) {
      filtered.push(`${country},${keyword},${sv}`);
    }
  }

  return filtered.join("\n");
}

// Function to parse Clusters by Terms table (Terms, SV, GSV, etc. format)
function parseTableToCSV(table) {
  // 1. Target main table element dynamically (using a fallback)
  let csv = [];

  // --- 2. Extract Header Row (Corrected for 'Terms' table structure) ---
  // This table has only one <tr> of main headers (Terms, SV, GSV, etc.)
  const headerRow = table.querySelector("thead tr:last-child");

  if (headerRow) {
    const headers = [];
    headerRow.querySelectorAll("th, td").forEach((cell) => {
      // Include TDs in header row
      // Skip side gap and checkbox columns in header row
      if (
        cell.classList.contains("css-rc5r5o-sideGapCell") ||
        cell.querySelector(".css-1n5gqmr-checkbox")
      ) {
        return;
      }

      // The headers are now consistently inside <th> tags with css-6n7j50 span
      // OR they are inside a <td> with an explicit colspan for related terms text (which we ignore in this header row, but include actual data column)
      let text =
        cell.querySelector("span.css-6n7j50")?.textContent?.trim() ||
        cell.textContent.trim().replace(/\s+/g, " ");

      // The key is to correctly label the columns that are present in data rows
      if (text.includes("Terms")) text = "Terms";
      else if (text.includes("SV")) text = "SV";
      else if (text.includes("GSV")) text = "GSV";
      else if (text.includes("GTP")) text = "GTP";
      else if (text.includes("Keywords")) text = "Keywords";
      // This is the last column (related keywords), which has an empty header in this HTML
      else if (cell.getAttribute("colspan") === "6") return;

      // CRITICAL ADDITION: The last meaningful TH before sidegap is empty/spans.
      // The current HTML has an empty TH after Keywords that spans 6 cols. Let's rely on the final data TD count.
      // Based on the data, there are 6 data columns: Terms, SV, GSV, GTP, Keywords, Related Keywords.
      // After the last TH/TD check, let's assume the final column should be 'Related Keywords'
      // based on the structure, as the header HTML for it is complicated (colspan 6, empty header).

      if (text.length > 0 && !text.includes("SVG")) {
        headers.push(text);
      }
    });

    // Manually push a header for the last column (Related Keywords)
    if (headers.length === 5) {
      headers.push("Related Keywords");
    }

    csv.push(headers.join(","));
  } else {
    console.error(
      "[Content] Error: Could not find the main header row in <thead>."
    );
  }

  // --- 3. Extract Data Rows (CRITICAL FIX: Always push value to maintain indexing) ---
  const tbody = table.querySelector(".css-1lkq3hk-tbody");

  if (!tbody) {
    return (
      csv.join("\n") || "[Content] Error: Could not find table body element."
    );
  }

  const dataRows = tbody.querySelectorAll("tr");

  dataRows.forEach((row) => {
    const rowData = [];
    const cells = row.querySelectorAll("td");

    cells.forEach((cell) => {
      let text = "";

      // Skip the initial side gap cell (Index 0)
      if (cell.classList.contains("css-rc5r5o-sideGapCell")) {
        return;
      }
      // Skip the checkbox cell (Index 1)
      if (cell.querySelector(".css-1n5gqmr-checkbox")) {
        return;
      }

      // --- Extraction Logic (Reverted to specific selectors for reliability) ---

      // For the main 'Terms' column (Index 2)
      if (
        cell.querySelector(".css-1mu98kz-inlineRow .css-1uwmyp9-text span span")
      ) {
        text = cell
          .querySelector(".css-1mu98kz-inlineRow .css-1uwmyp9-text span span")
          .textContent.trim();
      }
      // For the Keywords count column (inside the button)
      else if (
        cell.querySelector(".css-1ocbuii-button .css-1uwmyp9-text span span")
      ) {
        text = cell
          .querySelector(".css-1ocbuii-button .css-1uwmyp9-text span span")
          .textContent.trim();
      }
      // For other metrics (SV, GSV, GTP - simple text cells)
      else if (
        cell.classList.contains("css-s2uf1z") ||
        cell.classList.contains("css-i0fvjw-cellBorderTop")
      ) {
        text = cell.textContent.trim().replace(/\s+/g, " ");
      }
      // For the final "Other/Related Keywords" list
      else if (cell.querySelector(".css-1uwmyp9-text.css-1komdtz")) {
        text = cell
          .querySelector(".css-1uwmyp9-text.css-1komdtz")
          .textContent.trim()
          .replace(/\s+/g, " ");
      }
      // Fallback for general text content
      else {
        text = cell.textContent.trim().replace(/\s+/g, " ");
      }

      // Clean up final text
      if (text === "N/A" || text.includes("N/A")) text = "";
      text = text.replace(/(\d+)\s+(days?|hours?)$/, "$1");

      // CSV escaping
      text = text.replace(/"/g, '""');
      if (text.includes(",") || text.includes("\n")) {
        text = `"${text}"`;
      }

      // CRITICAL FIX: ALWAYS PUSH non-skipped cell content, even if empty,
      // to maintain column integrity.
      rowData.push(text);
    });

    if (rowData.length > 0) {
      // Only push data rows that have the correct number of columns
      const expectedColumnCount = csv[0]
        ? csv[0].split(",").length
        : rowData.length;
      if (rowData.length === expectedColumnCount) {
        csv.push(rowData.join(","));
      } else {
        console.warn(
          `[Content] Skipping row with incorrect column count: ${rowData.length} != ${expectedColumnCount}`
        );
      }
    }
  });

  // --- 4. Return the full CSV without filtering ---
  return csv.join("\n");
}

function parseClustersByTermsTableToCSV(table, country) {
  // 1. Target main table element dynamically (using a fallback)
  let csv = [];

  // --- 2. Extract Header Row (Simplified for this single-row header structure) ---
  // This table has only one <tr> of main headers (Terms, SV, GSV, etc.)
  const headerRow = table.querySelector("thead tr:last-child");

  if (headerRow) {
    const headers = [];
    let svCount = 0; // Track SV columns to differentiate between SV and GSV

    // First, add the "Country" and "Terms" headers
    headers.push("Country");
    headers.push("Terms");

    headerRow.querySelectorAll("th").forEach((th) => {
      // Use the innermost meaningful text for header, stripping out SVG/sort icons
      let text =
        th.querySelector("span.css-6n7j50")?.textContent?.trim() ||
        th.textContent.trim().replace(/\s+/g, " ");

      // Skip checkbox column placeholder
      if (th.querySelector(".css-1n5gqmr-checkbox")) return;

      // Skip column with empty header (which spans 6 columns)
      if (th.getAttribute("colspan") === "6") return;

      // Standardize headers
      if (text.includes("Terms")) {
        // Skip the Terms header since we already added it
        return;
      } else if (text.includes("SV")) {
        // Differentiate between first SV and second SV (GSV)
        svCount++;
        text = svCount === 1 ? "SV" : "GSV";
      } else if (text.includes("GSV")) text = "GSV";
      else if (text.includes("GTP")) text = "GTP";
      else if (text.includes("Keywords")) text = "Keywords";

      if (text.length > 0 && !text.includes("SVG")) {
        headers.push(text);
      }
    });

    // Add the "Related Keywords" header to account for the 6th data column
    // (the keyword list that appears after the keyword count button)
    headers.push("Related Keywords");

    csv.push(headers.join(","));
  } else {
    console.error("[Content] Could not find main header row in <thead>.");
    // Proceed even without a perfect header, just to try and get data
  }

  // --- 3. Extract Data Rows (Collect all meaningful cells, always push a value) ---
  const tbody = table.querySelector(".css-1lkq3hk-tbody");

  if (!tbody) {
    console.error(
      "[Content] Could not find data tbody element with class '.css-1lkq3hk-tbody'."
    );
    return csv.join("\n") || "[Content] Could not find table body element.";
  }

  const dataRows = tbody.querySelectorAll("tr");

  dataRows.forEach((row) => {
    const rowData = [];
    const cells = row.querySelectorAll("td");

    cells.forEach((cell) => {
      let text = "";

      // Skip the side gap column
      if (cell.classList.contains("css-rc5r5o-sideGapCell")) {
        return;
      }
      // Skip the checkbox column
      if (cell.querySelector(".css-1n5gqmr-checkbox")) {
        return;
      }

      // --- Extraction Logic (Prioritize deepest content) ---

      // For the main 'Terms' column, grab the cluster term text
      if (
        cell.querySelector(".css-1mu98kz-inlineRow .css-1uwmyp9-text span span")
      ) {
        text = cell
          .querySelector(".css-1mu98kz-inlineRow .css-1uwmyp9-text span span")
          .textContent.trim();
      }
      // For Keywords count column (inside the button)
      else if (
        cell.querySelector(".css-1ocbuii-button .css-1uwmyp9-text span span")
      ) {
        text = cell
          .querySelector(".css-1ocbuii-button .css-1uwmyp9-text span span")
          .textContent.trim();
      }
      // For other metrics (SV, GSV, GTP)
      else if (cell.classList.contains("css-s2uf1z")) {
        text = cell.textContent.trim().replace(/\s+/g, " ");
      }
      // For the final "Other/Related Keywords" list
      else if (cell.querySelector(".css-1uwmyp9-text.css-1komdtz")) {
        text = cell
          .querySelector(".css-1uwmyp9-text.css-1komdtz")
          .textContent.trim()
          .replace(/\s+/g, " ");
      }
      // Fallback for general text content
      else {
        text = cell.textContent.trim().replace(/\s+/g, " ");
      }

      // Clean up final text
      if (text === "N/A" || text.includes("N/A")) text = ""; // Normalize N/A
      text = text.replace(/(\d+)\s+(days?|hours?)$/, "$1"); // Clean up days/hours suffix

      // CSV escaping
      text = text.replace(/"/g, '""');
      if (text.includes(",") || text.includes("\n")) {
        text = `"${text}"`;
      }

      // CRITICAL FIX: ALWAYS PUSH to maintain column integrity
      rowData.push(text);
    });

    if (rowData.length > 0) {
      csv.push(`${country},${rowData.join(",")}`);
    }
  });

  // --- 4. Return the full CSV without filtering ---
  return csv.join("\n");
}

function getCountryCode(country) {
  const countryMap = {
    malaysia: "my",
    singapore: "sg",
    indonesia: "id",
    thailand: "th",
    philippines: "ph",
    vietnam: "vn",
    brunei: "bn",
    myanmar: "mm",
    cambodia: "kh",
    laos: "la",
    india: "in",
    pakistan: "pk",
    bangladesh: "bd",
    "sri lanka": "lk",
    nepal: "np",
    bhutan: "bt",
    maldives: "mv",
    afghanistan: "af",
    australia: "au",
    "new zealand": "nz",
    "united states": "us",
    "united kingdom": "gb",
    canada: "ca",
    germany: "de",
    france: "fr",
    spain: "es",
    italy: "it",
    netherlands: "nl",
    belgium: "be",
    switzerland: "ch",
    austria: "at",
    sweden: "se",
    norway: "no",
    denmark: "dk",
    finland: "fi",
    poland: "pl",
    "czech republic": "cz",
    hungary: "hu",
    romania: "ro",
    turkey: "tr",
    "saudi arabia": "sa",
    uae: "ae",
    egypt: "eg",
    "south africa": "za",
    brazil: "br",
    mexico: "mx",
    argentina: "ar",
    chile: "cl",
    colombia: "co",
    peru: "pe",
    japan: "jp",
    "south korea": "kr",
    china: "cn",
    "hong kong": "hk",
    taiwan: "tw",
  };

  return countryMap[country.toLowerCase()] || "my";
}

async function checkAndProcessNext() {
  // Check if stopped/paused
  const pauseState = await checkPauseState();
  if (pauseState) return;

  console.log("[Content] Checking if need to process next group/country");

  // Increment keywords processed counter (one keyword group completed all 4 tables)
  totalKeywordsProcessed++;
  console.log(`[Content] Completed keyword group ${totalKeywordsProcessed} from input CSV`);

  // Save the counter to storage for persistence across page reloads
  chrome.storage.local.set({ totalKeywordsProcessed });

  // Check for auto-download after completing this keyword group
  await checkAutoDownload();

  chrome.storage.local.get(
    ["groupedKeywords", "currentCountryIndex", "currentGroupIndex"],
    function (data) {
      const groupedKeywords = data.groupedKeywords || {};
      const countries = Object.keys(groupedKeywords);
      const countryIndex = data.currentCountryIndex || 0;
      const groupIndex = data.currentGroupIndex || 0;
      const processedCountry = countries[countryIndex];
      const countryGroups = groupedKeywords[processedCountry];

      // Calculate overall progress
      let total = 0;
      let processed = 0;
      countries.forEach((country, cIndex) => {
        const groups = groupedKeywords[country];
        groups.forEach((group, gIndex) => {
          total += group.length;
          // Count completed groups + current group that just finished
          if (cIndex < countryIndex || (cIndex === countryIndex && gIndex <= groupIndex)) {
            processed += group.length;
          }
        });
      });

      const progress = total > 0 ? Math.round((processed / total) * 100) : 0;

      // Send progress update
      sendProgressUpdate({
        progress: progress,
        processedKeywords: processed,
        totalKeywords: total,
        status: `Group completed: ${processed}/${total} keywords`
      });

      // Check if there are more groups to process for the current country
      if (groupIndex < countryGroups.length - 1) {
        const nextGroupIndex = groupIndex + 1;
        console.log(
          `[Content] Moving to next group for ${processedCountry}: group ${nextGroupIndex + 1
          }/${countryGroups.length}`
        );
        console.log("[Content] Will repeat all scraping steps for the next group");

        // Reset download flags for the next group
        resetDownloadFlags();

        // Update the group index and navigate back to overview to start the process again
        chrome.storage.local.set(
          {
            currentCountryIndex: countryIndex,
            currentGroupIndex: nextGroupIndex,
            currentProcessingStep: 'idle'
          },
          () => {
            processingInProgress = false;
            scriptInitialized = false;

            // Navigate back to the overview page to start fresh with the next group
            console.log(`[Content] Navigating to overview page for ${processedCountry} to process next group`);

            trackedSetTimeout(() => {
              clickOverviewButton();
            }, randomDelay(2000, 3000));
          }
        );
        return;
      }

      // All groups for the current country have been processed
      console.log(`[Content] All groups processed for ${processedCountry}`);

      const nextCountryIndex = countryIndex + 1;

      // Check if there are more countries to process
      if (nextCountryIndex < countries.length) {
        const nextCountry = countries[nextCountryIndex];
        const countryCode = getCountryCode(nextCountry);
        console.log(
          `[Content] Moving to next country: ${nextCountry} (${countryCode})`
        );

        // Reset everything for the new country
        currentCountry = nextCountry;
        resetDownloadFlags();

        // Update storage and navigate to the new country
        chrome.storage.local.set(
          {
            currentCountryIndex: nextCountryIndex,
            currentGroupIndex: 0,
            currentProcessingStep: 'idle'
          },
          () => {
            processingInProgress = false;
            scriptInitialized = false;

            console.log(`[Content] Navigating to ${nextCountry} overview page using direct URL`);
            trackedSetTimeout(() => {
              window.location.href = `https://hrefs.digitavision.com/keywords-explorer/google/${countryCode}/overview`;
            }, randomDelay(2000, 3000));
          }
        );
      } else {
        // All countries have been processed - now consolidate all data into 4 final CSV files
        console.log(
          "[Content] ✓ All countries and groups have been processed successfully!"
        );
        console.log("[Content] Consolidating all data into 4 final CSV files...");

        consolidateAllData(() => {
          console.log("[Content] ✓ All 4 CSV files have been downloaded");
          processingInProgress = false;
          scriptInitialized = false;

          // Reset processing step to idle
          chrome.storage.local.set({ currentProcessingStep: 'idle' });
        });
      }
    }
  );
}

// Helper function to wait for an element to appear
function waitForElement(selector, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();

    function checkElement() {
      const element = document.querySelector(selector);

      if (element) {
        resolve(element);
        return;
      }

      if (Date.now() - startTime >= timeout) {
        reject(new Error(`Element ${selector} not found within ${timeout}ms`));
        return;
      }

      // Check again after a short delay
      trackedSetTimeout(checkElement, 200);
    }

    // Start checking immediately
    checkElement();
  });
}

async function appendDataToAccumulator(data, dataType) {
  // Parse the CSV data to extract rows (skip header)
  const lines = data.split("\n").filter((line) => line.trim());
  if (lines.length <= 1) {
    console.log(`[Content] No data rows to append for ${dataType}`);
    return;
  }

  // Skip header row and add data rows to accumulator (all countries together)
  const dataRows = lines.slice(1);
  accumulatedData[dataType].push(...dataRows);

  // Save the updated accumulated data to storage
  chrome.storage.local.set({ accumulatedData }, () => {
    console.log(
      `[Content] Appended ${dataRows.length} rows to ${dataType} (total: ${accumulatedData[dataType].length})`
    );
  });

  // Send progress update
  sendProgressUpdate({
    rowCounts: {
      matchingTerms: accumulatedData.matchingTerms.length,
      parentTopics: accumulatedData.parentTopics.length,
      clustersByTerms: accumulatedData.clustersByTerms.length,
      searchSuggestions: accumulatedData.searchSuggestions.length,
      relatedTermsKeywords: accumulatedData.relatedTermsKeywords.length,
      relatedTermsParentTopics: accumulatedData.relatedTermsParentTopics.length,
      relatedTermsClustersByTerms: accumulatedData.relatedTermsClustersByTerms.length
    },
    status: `Scraped ${dataRows.length} rows from ${dataType}`
  });

  // Check for auto-download
  await checkAutoDownload();
}

function downloadCSV(data, filename) {
  // Instead of downloading, append to accumulated data
  // IMPORTANT: Check more specific patterns (related_terms_*) BEFORE general patterns
  const dataType = filename.includes("related_terms_keywords")
    ? "relatedTermsKeywords"
    : filename.includes("related_terms_parent_topics")
      ? "relatedTermsParentTopics"
      : filename.includes("related_terms_clusters_by_terms")
        ? "relatedTermsClustersByTerms"
        : filename.includes("matching_terms")
          ? "matchingTerms"
          : filename.includes("parent_topics")
            ? "parentTopics"
            : filename.includes("clusters_by_terms")
              ? "clustersByTerms"
              : filename.includes("search_suggestions")
                ? "searchSuggestions"
                : null;

  if (dataType) {
    appendDataToAccumulator(data, dataType);

    // Save download flag to storage
    const flagName = dataType + 'Downloaded';
    saveDownloadFlag(flagName, true);

    // Also update memory variable
    if (flagName === 'matchingTermsDownloaded') matchingTermsDownloaded = true;
    else if (flagName === 'clustersByTermsDownloaded') clustersByTermsDownloaded = true;
    else if (flagName === 'parentTopicDownloaded') parentTopicDownloaded = true;
    else if (flagName === 'searchSuggestionsDownloaded') searchSuggestionsDownloaded = true;
    else if (flagName === 'relatedTermsKeywordsDownloaded') relatedTermsKeywordsDownloaded = true;
    else if (flagName === 'relatedTermsParentTopicDownloaded') relatedTermsParentTopicDownloaded = true;
    else if (flagName === 'relatedTermsClustersByTermsDownloaded') relatedTermsClustersByTermsDownloaded = true;
  } else {
    // Fallback to original download for unknown file types
    const blob = new Blob([data], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}

// Download timestamped Excel (for auto-downloads and manual downloads from content script)
async function downloadTimestampedExcelFromContent() {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get("accumulatedData", (data) => {
      const accData = data.accumulatedData || accumulatedData;

      const hasData = Object.keys(accData).some(
        (key) => accData[key] && accData[key].length > 0
      );

      if (!hasData) {
        console.log('[Content] No data to download');
        resolve();
        return;
      }

      const headers = {
        matchingTerms: "Country,Keyword,SV",
        clustersByTerms: "Country,Terms,SV,GSV,GTP,Keywords,Related Keywords",
        parentTopics: "Country,Keyword,SV",
        searchSuggestions: "Country,Keyword,SV",
        relatedTermsKeywords: "Country,Keyword,SV",
        relatedTermsParentTopics: "Country,Keyword,SV",
        relatedTermsClustersByTerms: "Country,Terms,SV,GSV,GTP,Keywords,Related Keywords",
      };

      const csvDataMap = {
        searchSuggestions: '',
        matchingTerms: '',
        parentTopics: '',
        clustersByTerms: '',
        relatedTermsKeywords: '',
        relatedTermsParentTopics: '',
        relatedTermsClustersByTerms: ''
      };

      Object.keys(headers).forEach((dataType) => {
        const allData = accData[dataType] || [];
        if (allData.length > 0) {
          csvDataMap[dataType] = [headers[dataType], ...allData].join("\n");
        }
      });

      // Generate timestamp
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
      const filename = `ahrefs_keywords_${timestamp}.xlsx`;

      downloadConsolidatedExcel(csvDataMap, filename)
        .then(() => {
          console.log(`[Content] Timestamped Excel file created: ${filename}`);
          resolve();
        })
        .catch((error) => {
          console.error('[Content] Failed to create timestamped Excel file', error);
          reject(error);
        });
    });
  });
}

function consolidateAllData(callback) {
  console.log(`[Content] Consolidating all data into a single Excel file with multiple sheets`);

  // Send progress update
  sendProgressUpdate({
    status: 'Consolidating final data...'
  });

  // Get the accumulated data from storage
  chrome.storage.local.get("accumulatedData", (data) => {
    const accData = data.accumulatedData || accumulatedData;

    // Check if there's any data to consolidate
    const hasData = Object.keys(accData).some(
      (key) => accData[key] && accData[key].length > 0
    );

    if (!hasData) {
      console.log('[Content] No data to consolidate');
      if (callback) callback();
      return;
    }

    // Define headers for each data type
    const headers = {
      matchingTerms: "Country,Keyword,SV",
      clustersByTerms: "Country,Terms,SV,GSV,GTP,Keywords,Related Keywords",
      parentTopics: "Country,Keyword,SV",
      searchSuggestions: "Country,Keyword,SV",
    };

    // Build CSV strings for each data type
    const csvDataMap = {
      searchSuggestions: '',
      matchingTerms: '',
      parentTopics: '',
      clustersByTerms: ''
    };

    // Create CSV content for each type
    Object.keys(headers).forEach((dataType) => {
      const allData = accData[dataType] || [];
      if (allData.length > 0) {
        csvDataMap[dataType] = [headers[dataType], ...allData].join("\n");
        console.log(`[Content] Prepared ${dataType} CSV with ${allData.length} rows`);
      }
    });

    // Try to download as Excel
    downloadConsolidatedExcel(csvDataMap, 'ahrefs_keywords_consolidated.xlsx')
      .then(() => {
        console.log('[Content] Excel file created successfully');

        // Send final stats
        const finalRowCounts = {
          matchingTerms: accData.matchingTerms.length,
          parentTopics: accData.parentTopics.length,
          clustersByTerms: accData.clustersByTerms.length,
          searchSuggestions: accData.searchSuggestions.length,
          relatedTermsKeywords: accData.relatedTermsKeywords.length,
          relatedTermsParentTopics: accData.relatedTermsParentTopics.length,
          relatedTermsClustersByTerms: accData.relatedTermsClustersByTerms.length
        };

        // DO NOT clear data - keep it available for future downloads
        // Data should only be cleared when user explicitly clicks "Clear Data" button
        console.log(`[Content] Excel file consolidation completed. Data preserved for future downloads.`);

        // Send completion message to popup with final stats
        sendProgressUpdate({ status: 'Complete! Data saved for download.' });
        chrome.runtime.sendMessage({
          type: 'PROCESSING_COMPLETE',
          finalRowCounts: finalRowCounts
        }).catch(err => {
          console.log('[Content] Could not send completion message to popup');
        });

        if (callback) callback();
      })
      .catch((error) => {
        console.error('[Content] Failed to create Excel file, falling back to CSV downloads', error);

        // Fallback to CSV downloads
        const filenames = {
          matchingTerms: "matching_terms.csv",
          clustersByTerms: "clusters_by_terms.csv",
          parentTopics: "parent_topics.csv",
          searchSuggestions: "search_suggestions.csv",
        };

        Object.keys(headers).forEach((dataType) => {
          if (csvDataMap[dataType]) {
            downloadConsolidatedCSV(csvDataMap[dataType], filenames[dataType]);
            console.log(`[Content] Downloaded ${filenames[dataType]}`);
          }
        });

        // Send final stats
        const finalRowCounts = {
          matchingTerms: accData.matchingTerms.length,
          parentTopics: accData.parentTopics.length,
          clustersByTerms: accData.clustersByTerms.length,
          searchSuggestions: accData.searchSuggestions.length,
          relatedTermsKeywords: accData.relatedTermsKeywords.length,
          relatedTermsParentTopics: accData.relatedTermsParentTopics.length,
          relatedTermsClustersByTerms: accData.relatedTermsClustersByTerms.length
        };

        // DO NOT clear data - keep it available for future downloads
        // Data should only be cleared when user explicitly clicks "Clear Data" button
        console.log(`[Content] CSV fallback consolidation completed. Data preserved for future downloads.`);

        // Send completion message to popup with final stats
        sendProgressUpdate({ status: 'Complete! Data saved for download.' });
        chrome.runtime.sendMessage({
          type: 'PROCESSING_COMPLETE',
          finalRowCounts: finalRowCounts
        }).catch(err => {
          console.log('[Content] Could not send completion message to popup');
        });

        if (callback) callback();
      });
  });
}

function downloadConsolidatedCSV(data, filename) {
  const blob = new Blob([data], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Helper function to properly parse CSV rows respecting quoted fields
function parseCSVRow(row) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    const nextChar = row[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        // Handle escaped quotes ("")
        current += '"';
        i++; // Skip next quote
      } else {
        // Toggle quote state
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      // Found delimiter outside quotes - end of field
      result.push(current.trim());
      current = '';
    } else {
      // Regular character
      current += char;
    }
  }

  // Push the last field
  result.push(current.trim());

  return result;
}

// Helper function to create merged CSV data from all sheets
function createMergedCSVData(csvDataMap) {
  console.log('[Content] Creating merged CSV data from all sheets...');

  const mergedRows = [];

  // Add header row (standardized columns)
  mergedRows.push(['type', 'keyword', 'search_volume', 'related_keywords', 'country']);

  // Process Search Suggestions
  if (csvDataMap.searchSuggestions && csvDataMap.searchSuggestions.trim().length > 0) {
    const rows = csvDataMap.searchSuggestions.split('\n');
    // Skip header row (index 0), process data rows
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Keep: Country, Keyword, SV (add empty Related Keywords)
        if (fields.length >= 3) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
        }
      }
    }
  }

  // Process Matching Terms
  if (csvDataMap.matchingTerms && csvDataMap.matchingTerms.trim().length > 0) {
    const rows = csvDataMap.matchingTerms.split('\n');
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Keep: Country, Keyword, SV (add empty Related Keywords)
        if (fields.length >= 3) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
        }
      }
    }
  }

  // Process Parent Topics
  if (csvDataMap.parentTopics && csvDataMap.parentTopics.trim().length > 0) {
    const rows = csvDataMap.parentTopics.split('\n');
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Keep: Country, Keyword, SV (add empty Related Keywords)
        if (fields.length >= 3) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
        }
      }
    }
  }

  // Process Clusters by Terms
  if (csvDataMap.clustersByTerms && csvDataMap.clustersByTerms.trim().length > 0) {
    const rows = csvDataMap.clustersByTerms.split('\n');
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Original columns: Country, Terms, SV, GSV, GTP, Keywords, Related Keywords
        // Keep: Country (0), Terms as Keyword (1), SV (2), Related Keywords (6)
        if (fields.length >= 7) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], fields[6], fields[0]]);
        }
      }
    }
  }

  // Process Related Terms Keywords
  if (csvDataMap.relatedTermsKeywords && csvDataMap.relatedTermsKeywords.trim().length > 0) {
    const rows = csvDataMap.relatedTermsKeywords.split('\n');
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Keep: Country, Keyword, SV (add empty Related Keywords)
        if (fields.length >= 3) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
        }
      }
    }
  }

  // Process Related Terms Parent Topics
  if (csvDataMap.relatedTermsParentTopics && csvDataMap.relatedTermsParentTopics.trim().length > 0) {
    const rows = csvDataMap.relatedTermsParentTopics.split('\n');
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Keep: Country, Keyword, SV (add empty Related Keywords)
        if (fields.length >= 3) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
        }
      }
    }
  }

  // Process Related Terms Clusters by Terms
  if (csvDataMap.relatedTermsClustersByTerms && csvDataMap.relatedTermsClustersByTerms.trim().length > 0) {
    const rows = csvDataMap.relatedTermsClustersByTerms.split('\n');
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].trim().length > 0) {
        const fields = parseCSVRow(rows[i]);
        // Original columns: Country, Terms, SV, GSV, GTP, Keywords, Related Keywords
        // Keep: Country (0), Terms as Keyword (1), SV (2), Related Keywords (6)
        if (fields.length >= 7) {
          mergedRows.push(['Ahrefs', fields[1], fields[2], fields[6], fields[0]]);
        }
      }
    }
  }

  console.log(`[Content] Merged data contains ${mergedRows.length - 1} total rows`);
  return mergedRows;
}

// Download all consolidated data as a single Excel file with multiple sheets
function downloadConsolidatedExcel(csvDataMap, filename = 'ahrefs_keywords_consolidated.xlsx') {
  return new Promise((resolve, reject) => {
    try {
      console.log('[Content] Creating Excel workbook with multiple sheets...');

      // Check if XLSX is available
      if (typeof XLSX === 'undefined') {
        throw new Error('XLSX library not loaded');
      }

      // Create a new workbook
      const wb = XLSX.utils.book_new();

      // Only create the merged "All Combined" sheet
      const mergedData = createMergedCSVData(csvDataMap);
      if (mergedData.length > 1) { // Has header + at least one data row
        const wsMerged = XLSX.utils.aoa_to_sheet(mergedData);
        XLSX.utils.book_append_sheet(wb, wsMerged, 'All Combined');
        console.log(`[Content] Added merged sheet "All Combined" with ${mergedData.length - 1} data rows`);
      } else {
        console.log('[Content] No data to download');
        reject(new Error('No data available'));
        return;
      }

      // Generate Excel file as array buffer
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      // Create blob and download
      const blob = new Blob([wbout], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      console.log(`[Content] Excel file "${filename}" downloaded successfully`);
      resolve();
    } catch (error) {
      console.error('[Content] Error creating Excel file:', error);
      reject(error);
    }
  });
}

// ====================================
// MESSAGE LISTENER FOR RESUME/PAUSE/STOP
// ====================================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'RESUME') {
    console.log('[Content] Resume message received from popup');

    // Check if we should resume (not stopped)
    chrome.storage.local.get(['isStopped'], function (data) {
      if (data.isStopped) {
        console.log('[Content] Cannot resume - process was stopped, not paused');
        return;
      }

      console.log('[Content] Resuming from start of current group');

      // Reset download flags for clean group restart
      resetDownloadFlags();

      // Update storage to resume state
      chrome.storage.local.set({
        currentProcessingStep: 'idle',
        isPaused: false,
        processingInProgress: false
      }, function () {
        // Reset local flags
        processingInProgress = false;
        scriptInitialized = false;

        // Reinitialize - will start current group from beginning
        const timeoutId = setTimeout(() => {
          init();
        }, 1000);
        activeTimeouts.push(timeoutId);
      });
    });
  } else if (message.type === 'PAUSE') {
    console.log('[Content] Pause message received from popup');

    // Stop processing immediately
    processingInProgress = false;

    // Cleanup all active timers
    cleanupAllTimers();

    sendProgressUpdate({ status: 'Paused' });
  } else if (message.type === 'STOP') {
    console.log('[Content] Stop message received from popup');

    // Stop processing immediately
    processingInProgress = false;
    scriptInitialized = false;

    // Cleanup all active timers
    cleanupAllTimers();

    sendProgressUpdate({ status: 'Stopped' });
  }
  return true;
});
