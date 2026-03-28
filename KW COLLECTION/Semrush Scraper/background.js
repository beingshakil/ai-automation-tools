// State management flags
let isSemrushRunning = false;
let isGoogleRunning = false;
let stopRequested = false;

// Semrush-specific state
let semrushQueue = [];
let semrushResults = [];
let semrushActiveTabId = null;
let semrushTotalCount = 0;
let semrushCompletedCount = 0;
let semrushActiveTimeout = null;

// Google-specific state
let googleQueue = [];
let googleResults = [];
let googleTotalCount = 0;
let googleCompletedCount = 0;
let googleStopRequested = false;

// Shared state
let siteStatus = {};
let siteResults = [];
let uiState = {
  urls: [],
  progress: { completed: 0, total: 0, percentage: 0 },
  status: "Idle",
};

// Row number mapping (keyword/url -> row number)
let rowNumberMap = {};

// Legacy aliases for backward compatibility (will use semrush state)
let isRunning = false;
let queue = [];
let results = [];
let activeTabId = null;
let totalCount = 0;
let completedCount = 0;
let activeTimeout = null;

// Load scraped data from storage on startup
chrome.storage.local.get(
  [
    "scrapedData",
    "googleData",
    "siteStatus",
    "uiState",
    "settings",
    "semrushInputs",
    "googleInputs",
    "rowNumberMap",
  ],
  (data) => {
    if (Array.isArray(data.scrapedData)) {
      semrushResults = data.scrapedData;
      results = semrushResults; // legacy
    }
    if (Array.isArray(data.googleData)) {
      googleResults = data.googleData;
    }
    if (data.siteStatus) {
      siteStatus = data.siteStatus;
    }
    if (data.rowNumberMap) {
      rowNumberMap = data.rowNumberMap;
    }
    if (data.uiState) {
      uiState = data.uiState;
      semrushTotalCount = uiState.progress.total || 0;
      semrushCompletedCount = uiState.progress.completed || 0;
      totalCount = semrushTotalCount; // legacy
      completedCount = semrushCompletedCount; // legacy
    }
    // Load Semrush inputs from semrushInputs storage
    if (Array.isArray(data.semrushInputs)) {
      console.log(
        `[Startup] Loaded ${data.semrushInputs.length} URLs from semrushInputs`
      );
      // Store in settings for backward compatibility
      chrome.storage.local.set({ settings: { urls: data.semrushInputs } });
    }
    // Load Google inputs from googleInputs storage
    if (Array.isArray(data.googleInputs)) {
      console.log(
        `[Startup] Loaded ${data.googleInputs.length} URLs from googleInputs`
      );
    }
  }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ========== LOGIN HELPER FUNCTIONS ==========
// Function to read credentials from credentials.json
async function getLoginCredentials() {
  try {
    const response = await fetch(chrome.runtime.getURL("credentials.json"));
    const credentials = await response.json();
    return credentials;
  } catch (error) {
    console.error("Error reading credentials:", error);
    return null;
  }
}

// Function to check if current URL is a login/access page
function isLoginPage(url) {
  return url.includes("member.digitavision.com/login") ||
    url.includes("member.digitavision.com/member") ||
    url.includes("member.digitavision.com/page/semrush2");
}


// ========== SEMRUSH SCRAPING FUNCTIONS ==========
async function startSemrushScraping(startRow = 1, endRow = 0) {
  if (isSemrushRunning) {
    sendLog("Semrush scraping is already running!");
    return;
  }

  // Auto-adjust startRow: if user enters 0 or 1, adjust to 2 (first data row in CSV)
  if (startRow <= 1) {
    startRow = 2;
  }

  // Auto-adjust endRow: if user enters 1, adjust to 2
  if (endRow === 1) {
    endRow = 2;
  }

  const { settings } = await chrome.storage.local.get("settings");
  // Slice logic:
  // - CSV row 1 = header (not in the array after parsing)
  // - CSV row 2 = array index 0 (first data row)
  // - CSV row 3 = array index 1 (second data row)
  // - CSV row N = array index N - 2
  // So: input row 2 → slice from index 0 → formula: startRow - 2
  semrushQueue = (settings?.urls || [])
    .slice(startRow - 2, endRow > 0 ? endRow - 1 : undefined)
    .map((item, index) => ({
      keyword: item.keyword || item.url || item,
      url: item.url || item.keyword || item,
      city: item.city || "Unknown",
      rowNumber: startRow + index, // CSV row number
    }));

  // Build row number map
  rowNumberMap = {};
  semrushQueue.forEach((item) => {
    const key = item.url || item.keyword;
    rowNumberMap[key] = item.rowNumber;
  });

  // Save row number map to storage
  chrome.storage.local.set({ rowNumberMap });

  semrushTotalCount = semrushQueue.length;
  semrushCompletedCount = 0;
  isSemrushRunning = true;
  stopRequested = false;

  // Update legacy references
  isRunning = true;
  queue = semrushQueue;
  results = semrushResults;
  activeTabId = semrushActiveTabId;
  totalCount = semrushTotalCount;
  completedCount = semrushCompletedCount;

  setStatus("Running Semrush");
  sendProgress();
  chrome.runtime
    .sendMessage({
      type: "SEMRUSH_STATUS_UPDATE",
      status: "Semrush Scraping...",
    })
    .catch(() => { });

  // Check if we need to login first
  const [currentTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  if (currentTab && isLoginPage(currentTab.url)) {
    sendLog("Login page detected. Initiating auto-login...");
    const credentials = await getLoginCredentials();
    if (credentials) {
      await chrome.tabs.sendMessage(currentTab.id, {
        type: "AUTO_LOGIN",
        credentials: credentials,
      });
      // Wait for login process to complete
      await sleep(5000);
    } else {
      sendLog("Error: Could not load credentials. Please check credentials.json file.");
      isSemrushRunning = false;
      isRunning = false;
      return;
    }
  }

  // REDIRECT TO SEMRUSH URL FIRST
  const targetUrl =
    "https://smrs.digitavision.com/analytics/organic/positions/?db=de&q=https%3A%2F%2Fcleanmethod.com%2Fnear-me%2Fmaryland%2Fellicott-city%2F&searchType=url";

  // Get current active tab
  let [currentActive] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  // Check if current tab is already on the target URL
  if (
    currentActive &&
    !currentActive.url.includes(
      "smrs.digitavision.com/analytics/organic/positions"
    )
  ) {
    sendLog("Redirecting to Semrush page...");
    await chrome.tabs.update(currentActive.id, { url: targetUrl });
    // Wait for page to load
    await sleep(2000);
    // Wait 2 seconds before starting scrape
    sendLog("Waiting 1 seconds before starting scrape...");
    await sleep(1000);
  } else {
    sendLog("Already on Semrush page, no redirect needed.");
  }

  // Capture the tab as the working SEMrush tab
  [currentActive] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  semrushActiveTabId = currentActive?.id || null;
  activeTabId = semrushActiveTabId;

  startNextSemrush();

  // Keep URLs in uiState when starting run
  if (!uiState.urls || uiState.urls.length === 0) {
    uiState.urls = settings?.urls || [];
  }
  uiState.progress = { completed: 0, total: semrushTotalCount, percentage: 0 };
  chrome.storage.local.set({ uiState });
}

async function startNextSemrush() {
  sendLog(
    `[startNextSemrush] isSemrushRunning=${isSemrushRunning}, queue.length=${semrushQueue.length}`
  );
  if (!isSemrushRunning || stopRequested) {
    if (stopRequested) {
      sendLog("[startNextSemrush] Stop requested by user.");
      stopRequested = false;
    }
    return;
  }
  if (semrushQueue.length === 0) {
    sendLog("[startNextSemrush] Queue empty, finishing run.");
    sendLog("All keywords processed. Preparing CSV...");
    setStatus("Semrush Completed");
    sendProgress();

    if (semrushResults.length > 0) {
      sendLog(
        `Semrush scraping completed! Found ${semrushResults.length} keyword entries.`
      );
      sendLog("CSV will be downloaded automatically...");
      await exportCSV();
    } else {
      sendLog(
        "No data was collected. Please check your keywords and try again."
      );
    }

    isSemrushRunning = false;
    isRunning = false;
    sendProgress();

    // Reset live status after completion
    setTimeout(() => {
      chrome.runtime
        .sendMessage({
          type: "SEMRUSH_STATUS_UPDATE",
          status: "Ready to start",
        })
        .catch(() => { });
    }, 1000);
    return;
  }
  const nextSiteObj = semrushQueue.shift();
  queue = semrushQueue; // sync legacy
  sendLog(
    `[startNextSemrush] Processing: ${nextSiteObj.url || nextSiteObj.keyword
    } (Keyword: ${nextSiteObj.keyword}) (City: ${nextSiteObj.city})`
  );
  sendProgress(nextSiteObj.keyword, 0, 20);

  // Update status to show Semrush is processing this URL
  const siteKey = nextSiteObj.url || nextSiteObj.keyword;
  siteStatus[siteKey] = {
    status: "running",
    countryCount: 0,
    type: "Semrush",
    rowNumber: nextSiteObj.rowNumber || rowNumberMap[siteKey] || 0,
  };
  chrome.storage.local.set({ siteStatus });
  chrome.runtime
    .sendMessage({
      type: "SITE_STATUS",
      site: siteKey,
      status: "running",
      countryCount: 0,
      statusType: "Semrush",
      rowNumber: nextSiteObj.rowNumber || rowNumberMap[siteKey] || 0,
    })
    .catch(() => { });

  await triggerScrapeInActiveTab(nextSiteObj);
}

// ========== GOOGLE SCRAPING FUNCTIONS ==========
async function startGoogleScraping(keywords) {
  if (isGoogleRunning) {
    sendLog("Google scraping is already running!");
    return;
  }

  googleQueue = keywords || [];
  googleTotalCount = googleQueue.length;
  googleCompletedCount = 0;
  isGoogleRunning = true;
  stopRequested = false;
  googleStopRequested = false;

  setStatus("Running Google");
  sendProgress();
  chrome.runtime
    .sendMessage({
      type: "SEMRUSH_STATUS_UPDATE",
      status: "Google Scraping...",
    })
    .catch(() => { });

  startNextGoogle();
}

async function startNextGoogle() {
  sendLog(
    `[startNextGoogle] isGoogleRunning=${isGoogleRunning}, queue.length=${googleQueue.length}, stopRequested=${googleStopRequested}`
  );
  if (!isGoogleRunning || googleStopRequested) {
    if (googleStopRequested) {
      sendLog(
        "[startNextGoogle] Stop requested by user. Stopping immediately."
      );
      googleStopRequested = false;
      isGoogleRunning = false;
      setStatus("Stopped");
      sendProgress(); // Update progress on stop
      chrome.runtime
        .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Live Status" })
        .catch(() => { });
    }
    return;
  }

  if (googleQueue.length === 0) {
    sendLog("[startNextGoogle] Google scraping completed!");
    setStatus("Google Completed");
    sendProgress();

    if (googleResults.length > 0) {
      sendLog(
        `Google scraping completed! Found ${googleResults.length} competitor URLs.`
      );
      await exportGoogleCompetitorsCSV(googleResults);
    } else {
      sendLog("No competitor URLs found.");
    }

    isGoogleRunning = false;

    // Reset live status after completion
    setTimeout(() => {
      chrome.runtime
        .sendMessage({
          type: "SEMRUSH_STATUS_UPDATE",
          status: "Ready to start",
        })
        .catch(() => { });
    }, 1000);
    return;
  }

  const nextKeyword = googleQueue.shift();
  sendLog(
    `[startNextGoogle] Fetching (${googleCompletedCount + 1
    }/${googleTotalCount}): ${nextKeyword.keyword} (${nextKeyword.city})`
  );

  // Update status to show Google is processing this keyword
  siteStatus[nextKeyword.keyword] = {
    status: "running",
    countryCount: 0,
    type: "Google",
  };
  chrome.storage.local.set({ siteStatus });
  chrome.runtime
    .sendMessage({
      type: "SITE_STATUS",
      site: nextKeyword.keyword,
      status: "running",
      countryCount: 0,
      statusType: "Google",
    })
    .catch(() => { });

  // Check stop flag before making expensive request
  if (googleStopRequested) {
    sendLog(
      "[startNextGoogle] Stop detected before fetch. Exiting immediately."
    );
    isGoogleRunning = false;
    setStatus("Stopped");
    chrome.runtime
      .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Live Status" })
      .catch(() => { });
    return;
  }

  const result = await performGoogleSearch(nextKeyword.keyword);

  // Check if stopped during search
  if (result && result.stopped) {
    sendLog("[startNextGoogle] Search was stopped. Exiting.");
    isGoogleRunning = false;
    setStatus("Stopped");
    chrome.runtime
      .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Live Status" })
      .catch(() => { });
    return;
  }

  if (result && result.success && result.domains) {
    for (const url of result.domains) {
      googleResults.push({
        city: nextKeyword.city,
        keyword: nextKeyword.keyword,
        url,
      });
    }
    // Save to storage and notify UI immediately
    await chrome.storage.local.set({ googleData: googleResults });
    chrome.runtime
      .sendMessage({ type: "GOOGLE_DATA_UPDATE", count: googleResults.length })
      .catch(() => { });
    sendLog(`[Google] Total collected: ${googleResults.length} URLs`);

    // Update status to complete for this keyword
    siteStatus[nextKeyword.keyword] = {
      status: "complete",
      countryCount: result.domains.length,
      type: "Google",
    };
    chrome.storage.local.set({ siteStatus });
    chrome.runtime
      .sendMessage({
        type: "SITE_STATUS",
        site: nextKeyword.keyword,
        status: "complete",
        countryCount: result.domains.length,
        statusType: "Google",
      })
      .catch(() => { });
  } else if (result && !result.stopped) {
    // Mark as error if not stopped
    siteStatus[nextKeyword.keyword] = {
      status: "error",
      countryCount: 0,
      type: "Google",
    };
    chrome.storage.local.set({ siteStatus });
    chrome.runtime
      .sendMessage({
        type: "SITE_STATUS",
        site: nextKeyword.keyword,
        status: "error",
        countryCount: 0,
        statusType: "Google",
      })
      .catch(() => { });
  }

  googleCompletedCount++;
  sendProgress(); // Update progress after each keyword

  // Check stop flag before continuing
  if (googleStopRequested) {
    sendLog(
      "[startNextGoogle] Stop detected after fetch. Exiting immediately."
    );
    isGoogleRunning = false;
    setStatus("Stopped");
    sendProgress(); // Update progress on stop
    chrome.runtime
      .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Live Status" })
      .catch(() => { });
    return;
  }

  // Only sleep if not stopped
  if (!googleStopRequested) {
    await sleep(2000);
    startNextGoogle();
  }
}

// ========== COMBINED MODE FUNCTION ==========
async function startBothModes(keywords, startRow = 1, endRow = 0) {
  sendLog("Starting BOTH modes: Google fetch + Semrush scraping");

  // First, start Google scraping (non-blocking)
  if (keywords && keywords.length > 0) {
    startGoogleScraping(keywords);
  }

  // Then start Semrush scraping
  await startSemrushScraping(startRow, endRow);
}

// ========== STOP FUNCTION ==========
function stopAllProcesses() {
  sendLog("[STOP] Stop button clicked - stopping all processes immediately");
  stopRequested = true;
  googleStopRequested = true; // Set this FIRST for immediate effect

  // Stop Google immediately
  if (isGoogleRunning) {
    isGoogleRunning = false;
    sendLog("[STOP] Google scraping stopped immediately.");
    sendProgress(); // Update progress on stop
    chrome.runtime
      .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Stopped" })
      .catch(() => { });
  }

  // Stop Semrush
  if (isSemrushRunning) {
    isSemrushRunning = false;
    isRunning = false;
    sendLog("[STOP] Semrush scraping stopped.");

    // Notify content script to stop
    if (semrushActiveTabId) {
      chrome.tabs
        .sendMessage(semrushActiveTabId, { type: "STOP_SCRAPING" })
        .catch(() => { });
    }

    // Clear active timeout
    if (semrushActiveTimeout) {
      clearTimeout(semrushActiveTimeout);
      semrushActiveTimeout = null;
      activeTimeout = null;
    }
  }

  setStatus("Stopped");
  sendProgress();

  // Reset live status after a brief delay
  setTimeout(() => {
    chrome.runtime
      .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Ready to start" })
      .catch(() => { });
  }, 500);
}

// Helper function to parse keywords from CSV
function parseKeywordsFromCsv(csvText) {
  const lines = csvText.split("\n").filter((line) => line.trim());
  const header = lines[0].split(",").map((h) => h.trim());
  const urlIdx = header.findIndex(
    (h) => h.toLowerCase() === "url" || h.toLowerCase() === "urls"
  );

  if (urlIdx === -1) {
    console.log('No "url" or "urls" column found in input.csv file.');
    return [];
  }

  const keywords = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === ",") continue;

    const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    const keyword = parts[urlIdx];

    if (keyword && keyword !== "url") {
      let city = "Unknown";
      const words = keyword.toLowerCase().split(" ");

      if (words.includes("prayer") && words.includes("times")) {
        const inIndex = words.indexOf("in");
        if (inIndex !== -1 && inIndex < words.length - 1) {
          city = words.slice(inIndex + 1).join(" ");
        }
      } else if (words.includes("prayer") && words.includes("time")) {
        const timeIndex = words.indexOf("time");
        if (timeIndex !== -1 && timeIndex < words.length - 1) {
          city = words.slice(timeIndex + 1).join(" ");
        }
      } else if (words.includes("azan") || words.includes("adhan")) {
        if (words.length > 2) {
          city = words[words.length - 1];
        }
      } else if (words.length > 1) {
        city = words[words.length - 1];
      }

      if (city !== "Unknown") {
        city = city
          .split(" ")
          .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
          .join(" ");
      }

      keywords.push({ city, keyword });
    }
  }
  return keywords;
}

// Function to load CSV URLs from input.csv.csv
async function loadCsvUrls() {
  try {
    // This would need to be implemented to read the CSV file
    // For now, return empty array as fallback
    return [];
  } catch (error) {
    console.error("Error loading CSV URLs:", error);
    return [];
  }
}

function sendLog(message) {
  chrome.runtime.sendMessage({ type: "LOG", message }).catch(() => { });
}

function setStatus(status) {
  uiState.status = status;
  chrome.storage.local.set({ uiState });
  chrome.runtime.sendMessage({ type: "STATUS", status }).catch(() => { });
}

function sendProgress(currentSite = "", countryCount = 0, totalCountries = 0) {
  // Determine which process is running and calculate accordingly
  let completed, total, percentage;

  if (isGoogleRunning) {
    // Use Google counts when Google is running
    completed = googleCompletedCount;
    total = googleTotalCount;
    percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  } else {
    // Use Semrush counts by default
    completed = semrushCompletedCount;
    total = semrushTotalCount;
    percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  }

  uiState.progress = {
    completed: completed,
    total: total,
    percentage,
  };
  chrome.storage.local.set({ uiState });
  chrome.runtime
    .sendMessage({
      type: "PROGRESS",
      completed: completed,
      total: total,
      percentage: percentage,
    })
    .catch(() => { });

  if (isSemrushRunning || isGoogleRunning) {
    let badgeText = `${completed}/${total}`;
    if (currentSite && countryCount > 0) {
      badgeText = `${countryCount}/${totalCountries}`;
    }
    chrome.action.setBadgeText({ text: badgeText });
    chrome.action.setBadgeBackgroundColor({ color: isGoogleRunning ? "#10b981" : "#007bff" });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function triggerScrapeInActiveTab(siteObj, retryCount = 0) {
  if (!semrushActiveTabId) {
    const [currentActive] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    semrushActiveTabId = currentActive?.id || null;
    activeTabId = semrushActiveTabId; // legacy
  }
  if (!semrushActiveTabId) {
    sendLog(
      "No active tab to run scrape. Open the SEMrush Positions tab and try again."
    );
    return;
  }

  // Check if we're on a login/access page
  const tab = await chrome.tabs.get(semrushActiveTabId);
  if (isLoginPage(tab.url)) {
    sendLog("Detected login/access page. Navigating through...");
    const credentials = await getLoginCredentials();
    if (credentials) {
      await chrome.tabs.sendMessage(semrushActiveTabId, {
        type: "AUTO_LOGIN",
        credentials: credentials,
      });
      await sleep(5000); // Wait for navigation
    }
  }

  const maxRetries = 3;
  sendLog(
    `Scraping in current tab for: ${siteObj.url || siteObj.keyword} (Keyword: ${siteObj.keyword
    }) (City: ${siteObj.city}) (attempt ${retryCount + 1}/${maxRetries + 1})`
  );

  // Add safety timeout - if no response in 5 minutes, move to next
  semrushActiveTimeout = setTimeout(() => {
    sendLog(
      `[SAFETY_TIMEOUT] No response for ${siteObj.keyword} after 5 minutes. Moving to next keyword.`
    );
    semrushCompletedCount += 1;
    completedCount = semrushCompletedCount; // legacy
    sendProgress();
    siteStatus[siteObj.keyword] = {
      status: "timeout",
      countryCount: 0,
      type: "Semrush",
    };
    chrome.storage.local.set({ siteStatus });
    semrushActiveTimeout = null;
    activeTimeout = null; // legacy
    setTimeout(() => startNextSemrush(), 2000);
  }, 5 * 60 * 1000); // 5 minutes

  activeTimeout = semrushActiveTimeout; // legacy

  try {
    const { settings } = await chrome.storage.local.get("settings");
    const organicExactCountryEnabled = !!settings?.organicExactCountryEnabled;
    const organicExactCountryName = settings?.organicExactCountryName || "";

    await chrome.tabs.sendMessage(semrushActiveTabId, {
      type: "RUN_SCRAPE",
      site: siteObj.url || siteObj.keyword,
      keyword: siteObj.keyword,
      city: siteObj.city,
      organicExactCountryEnabled,
      organicExactCountryName,
    });

    // Clear timeout on successful message send
    if (semrushActiveTimeout) {
      clearTimeout(semrushActiveTimeout);
      semrushActiveTimeout = null;
      activeTimeout = null; // legacy
    }
  } catch (e) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: semrushActiveTabId },
        files: ["content.js"],
      });
      await sleep(1000);
      const { settings } = await chrome.storage.local.get("settings");
      const organicExactCountryEnabled = !!settings?.organicExactCountryEnabled;
      const organicExactCountryName = settings?.organicExactCountryName || "";
      await chrome.tabs.sendMessage(semrushActiveTabId, {
        type: "RUN_SCRAPE",
        site: siteObj.url || siteObj.keyword,
        keyword: siteObj.keyword,
        city: siteObj.city,
        organicExactCountryEnabled,
        organicExactCountryName,
      });

      // Clear timeout on successful retry
      if (semrushActiveTimeout) {
        clearTimeout(semrushActiveTimeout);
        semrushActiveTimeout = null;
        activeTimeout = null; // legacy
      }
    } catch (err) {
      if (retryCount < maxRetries) {
        sendLog(`Retrying scrape for ${siteObj.keyword} in 2 seconds...`);
        await sleep(2000);
        return triggerScrapeInActiveTab(siteObj, retryCount + 1);
      } else {
        sendLog(
          `Failed to communicate with the SEMrush tab after ${maxRetries + 1
          } attempts. Make sure the correct page is open.`
        );
        // Clear timeout since we're handling the error
        if (semrushActiveTimeout) {
          clearTimeout(semrushActiveTimeout);
          semrushActiveTimeout = null;
          activeTimeout = null; // legacy
        }
        // Still count as completed to avoid getting stuck
        semrushCompletedCount += 1;
        completedCount = semrushCompletedCount; // legacy
        sendProgress();
        // Mark as error
        siteStatus[siteObj.keyword] = {
          status: "error",
          countryCount: 0,
          type: "Semrush",
        };
        chrome.storage.local.set({ siteStatus });
        setTimeout(() => startNextSemrush(), 2000);
      }
    }
  }
}

async function startNext() {
  sendLog(`[startNext] isRunning=${isRunning}, queue.length=${queue.length}`);
  if (!isRunning || stopRequested) {
    // MODIFY THIS LINE
    if (stopRequested) {
      // ADD THESE LINES
      sendLog("[startNext] Stop requested by user.");
      stopRequested = false;
    }
    return;
  }
  if (queue.length === 0) {
    sendLog("[startNext] Queue empty, finishing run.");
    sendLog("All keywords processed. Preparing CSV...");
    setStatus("Completed");
    sendProgress();

    if (results.length > 0) {
      sendLog(`Scraping completed! Found ${results.length} keyword entries.`);
      sendLog("CSV will be downloaded automatically...");
      await exportCSV();
    } else {
      sendLog(
        "No data was collected. Please check your keywords and try again."
      );
    }

    isRunning = false;
    sendProgress();
    return;
  }
  const nextSiteObj = queue.shift();
  sendLog(
    `[startNext] Processing: ${nextSiteObj.url || nextSiteObj.keyword
    } (Keyword: ${nextSiteObj.keyword}) (City: ${nextSiteObj.city})`
  );
  sendProgress(nextSiteObj.keyword, 0, 20); // Changed from 5 to 20 to show progress through all countries
  await triggerScrapeInActiveTab(nextSiteObj);
}
async function exportCSV() {
  try {
    if (results.length === 0) {
      sendLog("No data to export. Run the scraper first to collect data.");
      return;
    }

    sendLog(`Exporting ${results.length} rows to CSV...`);

    // HEADER FORMAT: type, keyword, search_volume, country, exact_url
    const header = ["type", "keyword", "search_volume", "country", "exact_url"];
    const lines = [header.join(",")];

    // Group by site, then by country (keep encounter order) and include all countries that meet criteria
    const siteToCountries = {};
    const siteOrder = [];
    results.forEach((row) => {
      if (row.country && row.city && row.site && row.keyword) {
        if (!siteToCountries[row.site]) {
          siteToCountries[row.site] = {
            countryOrder: [],
            countries: {},
            city: row.city,
          };
          siteOrder.push(row.site);
        }
        const siteEntry = siteToCountries[row.site];
        if (!siteEntry.countries[row.country]) {
          siteEntry.countries[row.country] = [];
          siteEntry.countryOrder.push(row.country);
        }
        siteEntry.countries[row.country].push({
          type: row.type || "semrush",
          keyword: row.keyword,
          search_volume: row.search_volume || row.volume || "N/A",
          volume: row.volume || "N/A",
        });
      }
    });

    // Emit rows: type, keyword, search_volume, country, exact_url
    siteOrder.forEach((site) => {
      const entry = siteToCountries[site];
      const allCountries = entry.countryOrder; // Changed from slice(0, 5) to include all countries
      allCountries.forEach((countryName) => {
        const rowsForCountry = entry.countries[countryName];
        rowsForCountry.forEach((r) => {
          const safe = [
            r.type || "semrush", // type
            r.keyword, // keyword
            r.search_volume || r.volume, // search_volume
            countryName, // country
            site, // exact_url
          ].map((v) => {
            const s = String(v ?? "").replace(/"/g, '""');
            return /[",\n]/.test(s) ? `"${s}"` : s;
          });
          lines.push(safe.join(","));
        });
      });
    });

    const csvContent = lines.join("\n");
    const url = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, 19);
    const filename = `semrush_export_${timestamp}.csv`;

    await chrome.downloads.download({
      url,
      filename,
      saveAs: false, // Auto-download, no dialog
    });

    sendLog(`CSV exported successfully: ${filename}`);
    sendLog(`Total rows exported: ${results.length}`);

    // Clean up the object URL
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting CSV: ${error.message}`);
    console.error("CSV export error:", error);
  }
}

async function exportSingleCSV(city, site, rows) {
  try {
    if (!rows || rows.length === 0) return;

    const cityFolder = city || "Unknown";
    sendLog(`Creating folder for city: ${cityFolder}`);

    // HEADER FORMAT: type, keyword, search_volume, country, exact_url
    const header = ["type", "keyword", "search_volume", "country", "exact_url"];
    const lines = [header.join(",")];

    // Group by country to show all data in new format
    const countries = {};
    const order = [];
    rows.forEach((r) => {
      if (r.country && r.keyword) {
        if (!countries[r.country]) {
          countries[r.country] = [];
          order.push(r.country);
        }
        countries[r.country].push({
          type: r.type || "semrush",
          keyword: r.keyword,
          search_volume: r.search_volume || r.volume || "N/A",
          volume: r.volume || "N/A",
        });
      }
    });

    order.forEach((countryName) => {
      // Changed from slice(0, 5) to include all countries
      countries[countryName].forEach((kw) => {
        const safe = [
          kw.type || "semrush", // type
          kw.keyword, // keyword
          kw.search_volume || kw.volume, // search_volume
          countryName, // country
          site || "N/A", // exact_url
        ].map((v) => {
          const s = String(v ?? "").replace(/"/g, '""');
          return /[",\n]/.test(s) ? `"${s}"` : s;
        });
        lines.push(safe.join(","));
      });
    });

    const csvContent = lines.join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    // Sanitize city name for folder creation - remove special chars but keep spaces initially
    let safeCity = (cityFolder || "Unknown")
      .replace(/[^a-zA-Z0-9_\s-]/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!safeCity) safeCity = "Unknown";

    let safeSite = (site || "")
      .replace(/https?:\/\//, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!safeSite) safeSite = "site";

    // Log intended folder creation under Downloads/output
    sendLog(`Creating folder: output/${safeCity}/`);
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, 19);
    // Folder structure: output/CityName/sitename_timestamp.csv
    const filename = `output/${safeCity}/${safeSite}_${timestamp}.csv`;

    sendLog(`Saving to folder: ${safeCity}/`);
    // Browser will create folder automatically in Downloads directory
    // Path will be: Downloads/CityName/sitename_timestamp.csv

    // Force auto-download without any user prompt
    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
      conflictAction: "uniquify",
    });

    sendLog(`✓ Saved to: output/${safeCity}/${safeSite}_${timestamp}.csv`);

    // Clean up the object URL
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting per-site CSV: ${error.message}`);
    console.error("Per-site CSV export error:", error);
  }
}

async function exportReport() {
  try {
    sendLog("Generating report...");

    // Get all input links from settings
    const { settings } = await chrome.storage.local.get("settings");
    const allSites = Array.isArray(settings?.urls) ? settings.urls : [];

    // Use siteStatus for processed links
    const statusMap = siteStatus || {};
    const header = ["Links", "Status", "Country"];
    const lines = [header.join(",")];

    for (const site of allSites) {
      let status = "Not Started";
      let countryCount = 0;
      let totalCountries = 20; // Changed from 5 to 20 to reflect actual maximum countries processed
      if (statusMap[site]) {
        status = statusMap[site].status === "complete" ? "Complete" : "Error";
        countryCount = statusMap[site].countryCount || 0;
      }
      const countryInfo = `${countryCount}/${totalCountries}`;
      const safe = [site, status, countryInfo].map((v) => {
        const s = String(v ?? "").replace(/"/g, '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      });
      lines.push(safe.join(","));
    }

    const csvContent = lines.join("\n");
    const url = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, 19);
    const filename = `semrush_report_${timestamp}.csv`;

    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
    });

    sendLog(`Report exported successfully: ${filename}`);
    sendLog(`Total sites in report: ${allSites.length}`);

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting report: ${error.message}`);
    console.error("Report export error:", error);
  }
}

async function exportGoogleCompetitorsCSV(competitors) {
  try {
    if (competitors.length === 0) {
      sendLog("No Google Competitors data to export.");
      return;
    }
    sendLog(`Exporting ${competitors.length} Google Competitors to CSV...`);
    const header = ["input", "Competitor URL"];
    const lines = [header.join(",")];
    competitors.forEach((comp) => {
      const safe = [comp.keyword || "Unknown", comp.url || ""].map((v) => {
        const s = String(v ?? "").replace(/"/g, '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      });
      lines.push(safe.join(","));
    });
    const csvContent = lines.join("\n");
    const url = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, 19);
    const filename = `google_competitors_${timestamp}.csv`;
    await chrome.downloads.download({ url, filename, saveAs: false });
    sendLog(`✓ Google Competitors CSV downloaded: ${filename}`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting Google Competitors CSV: ${error.message}`);
  }
}

// Google Competitor Scraping Logic (MERGED)
async function performGoogleSearch(keyword) {
  const domains = new Set();
  const googleDomain = "google.com";
  const baseUrl = `https://www.${googleDomain}/search`;
  let tab;
  try {
    // Check stop flag before creating tab
    if (googleStopRequested) {
      sendLog("[performGoogleSearch] Stop requested, aborting.");
      return { success: false, stopped: true };
    }

    tab = await chrome.tabs.create({
      url: `${baseUrl}?q=${encodeURIComponent(keyword)}`,
      active: false,
    });

    // Check again after tab creation
    if (googleStopRequested) {
      await chrome.tabs.remove(tab.id).catch(() => { });
      return { success: false, stopped: true };
    }

    await waitForTabLoad(tab.id);

    // Check after loading
    if (googleStopRequested) {
      await chrome.tabs.remove(tab.id).catch(() => { });
      return { success: false, stopped: true };
    }

    await ensureGoogleContentScriptInjected(tab.id);

    // Check before extraction
    if (googleStopRequested) {
      await chrome.tabs.remove(tab.id).catch(() => { });
      return { success: false, stopped: true };
    }

    // Get domains from the first page only (top 10)
    try {
      const results = await sendMessageWithRetry(tab.id, {
        action: "extractDomains",
      });
      if (results && results.domains) {
        results.domains.forEach((domain) => domains.add(domain));
      }
    } catch (extractError) { }
    await chrome.tabs.remove(tab.id);
    return { success: true, domains: Array.from(domains).slice(0, 10) };
  } catch (error) {
    try {
      if (tab && tab.id) await chrome.tabs.remove(tab.id);
    } catch (e) { }
    return { success: false, error: error.message };
  }
}
async function waitForTabLoad(tabId, maxRetries = 30) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") {
        await new Promise((r) => setTimeout(r, 1200));
        return;
      }
      await new Promise((r) => setTimeout(r, 350));
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}
async function ensureGoogleContentScriptInjected(tabId, maxRetries = 5) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await chrome.tabs.sendMessage(
        tabId,
        { action: "ping" },
        { frameId: 0 }
      );
      if (response && response.ready) return;
    } catch (error) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tabId, allFrames: false },
          files: ["google_content.js"],
        });
        await new Promise((resolve) => setTimeout(resolve, 1400));
        const testResp = await chrome.tabs.sendMessage(
          tabId,
          { action: "ping" },
          { frameId: 0 }
        );
        if (testResp && testResp.ready) return;
      } catch (injectError) { }
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error("Failed to inject google content script");
}
async function sendMessageWithRetry(tabId, message, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    } catch (e) {
      if (i === maxRetries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // ========== FETCH SEMRUSH COUNTRY LIST (for popup dropdown) ==========
  if (msg.type === "FETCH_COUNTRY_LIST") {
    (async () => {
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (!tab || !tab.id) {
          sendResponse({ success: false, error: "No active tab found" });
          return;
        }

        // Ask the content script to open the db selector and extract all countries
        const resp = await chrome.tabs.sendMessage(tab.id, {
          type: "GET_COUNTRY_LIST",
        });
        const countries = Array.isArray(resp?.countries) ? resp.countries : [];
        sendResponse({ success: true, countries });
      } catch (e) {
        sendResponse({ success: false, error: e?.message || String(e) });
      }
    })();
    return true;
  }

  // ========== START SEMRUSH ONLY ==========
  if (msg.type === "START_SEMRUSH") {
    (async () => {
      const { settings } = await chrome.storage.local.get("settings");
      let startRow = 1;
      let endRow = 0;
      if (
        settings &&
        typeof settings.startRow === "number"
      ) {
        startRow = settings.startRow;
      }
      if (
        settings &&
        typeof settings.endRow === "number" &&
        settings.endRow > 0
      ) {
        endRow = settings.endRow;
      }
      // Note: Auto-adjustment of startRow/endRow happens inside startSemrushScraping
      await startSemrushScraping(startRow, endRow);
    })();
    return true;
  }

  // ========== START GOOGLE ONLY ==========
  if (msg.type === "START_GOOGLE") {
    (async () => {
      try {
        const response = await fetch(chrome.runtime.getURL("google.csv"));
        const csvText = await response.text();
        let keywords = parseKeywordsFromCsv(csvText);

        if (!keywords.length) {
          sendLog("No keywords found in google.csv file.");
          return;
        }

        // Apply startRow/endRow from settings
        const { settings } = await chrome.storage.local.get("settings");
        let startRow = 1;
        let endRow = 0;
        if (settings && typeof settings.startRow === "number") {
          startRow = settings.startRow;
        }
        if (settings && typeof settings.endRow === "number" && settings.endRow > 0) {
          endRow = settings.endRow;
        }

        // Auto-adjust startRow: if user enters 0 or 1, adjust to 2 (first data row in CSV)
        if (startRow <= 1) {
          startRow = 2;
        }

        // Auto-adjust endRow: if user enters 1, adjust to 2
        if (endRow === 1) {
          endRow = 2;
        }

        // Slice keywords based on startRow/endRow
        // CSV row 1 = header (removed during parsing)
        // CSV row 2 = array index 0, CSV row N = array index N-2
        keywords = keywords.slice(startRow - 2, endRow > 0 ? endRow - 1 : undefined);
        const endRowDisplay = endRow > 0 ? endRow : (keywords.length + startRow - 1);
        sendLog(`Google scraping: Processing CSV rows ${startRow} to ${endRowDisplay}`);

        // Store in googleInputs
        await chrome.storage.local.set({ googleInputs: keywords });

        // Reset Google counts before starting
        googleCompletedCount = 0;
        googleTotalCount = keywords.length;
        sendProgress(); // Send initial progress

        await startGoogleScraping(keywords);
      } catch (error) {
        sendLog(`Error loading keywords for Google scraping: ${error.message}`);
      }
    })();
    return true;
  }

  // ========== START BOTH ==========
  if (msg.type === "START_BOTH") {
    (async () => {
      try {
        const response = await fetch(chrome.runtime.getURL("google.csv"));
        const csvText = await response.text();
        let keywords = parseKeywordsFromCsv(csvText);

        const { settings } = await chrome.storage.local.get("settings");
        let startRow = 1;
        let endRow = 0;
        if (
          settings &&
          typeof settings.startRow === "number"
        ) {
          startRow = settings.startRow;
        }
        if (
          settings &&
          typeof settings.endRow === "number" &&
          settings.endRow > 0
        ) {
          endRow = settings.endRow;
        }

        // Auto-adjust startRow: if user enters 0 or 1, adjust to 2 (first data row in CSV)
        if (startRow <= 1) {
          startRow = 2;
        }

        // Auto-adjust endRow: if user enters 1, adjust to 2
        if (endRow === 1) {
          endRow = 2;
        }

        // Slice keywords for Google based on startRow/endRow
        // CSV row 1 = header (removed during parsing)
        // CSV row 2 = array index 0, CSV row N = array index N-2
        keywords = keywords.slice(startRow - 2, endRow > 0 ? endRow - 1 : undefined);

        // Store in googleInputs
        await chrome.storage.local.set({ googleInputs: keywords });

        // Note: startRow/endRow are already adjusted, will be used by both Google and Semrush
        await startBothModes(keywords, startRow, endRow);
      } catch (error) {
        sendLog(`Error starting both modes: ${error.message}`);
      }
    })();
    return true;
  }

  // ========== STOP ALL ==========
  if (msg.type === "STOP_RUN") {
    stopAllProcesses();
  }

  // ========== LEGACY START_RUN (maps to START_SEMRUSH) ==========
  if (msg.type === "START_RUN") {
    (async () => {
      const { settings } = await chrome.storage.local.get("settings");
      let startRow = 1;
      let endRow = 0;
      if (
        settings &&
        typeof settings.startRow === "number"
      ) {
        startRow = settings.startRow;
      }
      if (
        settings &&
        typeof settings.endRow === "number" &&
        settings.endRow > 0
      ) {
        endRow = settings.endRow;
      }
      // Note: Auto-adjustment of startRow/endRow happens inside startSemrushScraping
      await startSemrushScraping(startRow, endRow);
    })();
    return true;
  }
  if (msg.type === "SCRAPE_RESULT") {
    (async () => {
      const site = msg.site;
      const city = msg.city || "Unknown";
      const isPartial = msg.isPartial || false;
      const countryName = msg.countryName || "Unknown";

      // Don't clear siteResults for partial updates
      if (!isPartial) {
        siteResults = [];
      }

      if (Array.isArray(msg.rows)) {
        msg.rows.forEach((r) => {
          const rowWithSite = { site, city, ...r };
          semrushResults.push(rowWithSite);
          results = semrushResults; // legacy sync
          siteResults.push(rowWithSite);
        });
      }
      chrome.storage.local.set({ scrapedData: semrushResults });
      const sampleData = semrushResults.slice(-5);
      chrome.runtime
        .sendMessage({
          type: "DATA_UPDATE",
          count: semrushResults.length,
          sample: sampleData,
        })
        .catch(() => { });

      // Export per-country CSV immediately
      if (siteResults.length > 0) {
        sendLog(
          `Downloading CSV for ${site} - ${countryName} (City: ${city})...`
        );
        await exportSingleCSV(city, site, siteResults);
        sendLog(`CSV download complete for ${site} - ${countryName}`);

        // Calculate total countries processed so far for this site
        const allSiteResults = semrushResults.filter((r) => r.site === site);
        const totalCountryCount = new Set(allSiteResults.map((r) => r.country)).size;

        // Update status for both partial and final updates
        const currentStatus = isPartial ? "running" : (siteResults.length > 0 ? "complete" : "error");
        const rowNum = rowNumberMap[site] || 0;

        siteStatus[site] = {
          status: currentStatus,
          countryCount: totalCountryCount,
          type: "Semrush",
          rowNumber: rowNum,
        };
        chrome.storage.local.set({ siteStatus });
        chrome.runtime
          .sendMessage({
            type: "SITE_STATUS",
            site,
            status: currentStatus,
            countryCount: totalCountryCount,
            statusType: "Semrush",
            rowNumber: rowNum,
          })
          .catch(() => { });
      }

      // Only proceed to next if not partial
      if (!isPartial) {
        semrushCompletedCount += 1;
        completedCount = semrushCompletedCount; // legacy sync
        sendProgress();
        sendLog(
          `[SCRAPE_RESULT] Completed for ${site}. Calling startNextSemrush in 1s...`
        );
        siteResults = [];
        setTimeout(() => startNextSemrush(), 1000);
      } else {
        // For partial updates, clear siteResults after export
        siteResults = [];
      }
    })();
    return true;
  }
  if (msg.type === "SCRAPE_COMPLETE") {
    const site = msg.site;
    const city = msg.city || "Unknown";

    // Clear any active timeout since we got completion
    if (semrushActiveTimeout) {
      clearTimeout(semrushActiveTimeout);
      semrushActiveTimeout = null;
      activeTimeout = null; // legacy
    }

    sendLog(`[SCRAPE_COMPLETE] All countries processed for ${site}`);

    // Update final status
    const relevantResults = semrushResults.filter((r) => r.site === site);
    const countryCount = new Set(relevantResults.map((r) => r.country)).size;

    const finalStatus = relevantResults.length > 0 ? "complete" : "error";

    const rowNum = rowNumberMap[site] || 0;
    siteStatus[site] = {
      status: finalStatus,
      countryCount: relevantResults.length > 0 ? countryCount : 0,
      type: "Semrush",
      rowNumber: rowNum,
    };
    chrome.storage.local.set({ siteStatus });

    sendLog(
      `[SCRAPE_COMPLETE] Setting status to ${finalStatus} for ${site} with ${countryCount} countries`
    );

    chrome.runtime
      .sendMessage({
        type: "SITE_STATUS",
        site,
        status: finalStatus,
        countryCount: relevantResults.length > 0 ? countryCount : 0,
        statusType: "Semrush",
        rowNumber: rowNum,
      })
      .catch(() => { });

    semrushCompletedCount += 1;
    completedCount = semrushCompletedCount; // legacy
    sendProgress();
    sendLog(
      `[SCRAPE_COMPLETE] Completed ${semrushCompletedCount}/${semrushTotalCount} keywords. Calling startNextSemrush in 1s...`
    );
    setTimeout(() => startNextSemrush(), 1000);

    return true;
  }
  if (msg.type === "COUNTRY_PROGRESS") {
    sendProgress(msg.site, msg.countryCount, 20);
  }
  if (msg.type === "SCRAPE_ERROR") {
    // Handle scraping errors gracefully
    const site = msg.site;
    const city = msg.city || "Unknown";
    const error = msg.error;

    // Clear any active timeout since we got an error response
    if (semrushActiveTimeout) {
      clearTimeout(semrushActiveTimeout);
      semrushActiveTimeout = null;
      activeTimeout = null; // legacy
    }

    sendLog(`ERROR for ${site} (City: ${city}): ${error}`);
    sendLog(`Skipping ${site} and moving to next keyword...`);

    // Still count as completed to avoid getting stuck
    semrushCompletedCount += 1;
    completedCount = semrushCompletedCount; // legacy
    sendProgress();

    // Mark as error and notify UI
    const rowNum = rowNumberMap[site] || 0;
    siteStatus[site] = { status: "error", countryCount: 0, type: "Semrush", rowNumber: rowNum };
    chrome.storage.local.set({ siteStatus });
    chrome.runtime
      .sendMessage({
        type: "SITE_STATUS",
        site,
        status: "error",
        countryCount: 0,
        statusType: "Semrush",
        rowNumber: rowNum,
      })
      .catch(() => { });

    // Wait a bit longer before next to give SEMrush time to recover
    sendLog(
      `[SCRAPE_ERROR] Error for ${site}. Completed ${semrushCompletedCount}/${semrushTotalCount} keywords. Calling startNextSemrush in 3s...`
    );
    setTimeout(() => startNextSemrush(), 3000);
  }
  if (msg.type === "DOWNLOAD_CSV") {
    (async () => {
      // Download Semrush data if available
      if (semrushResults.length > 0) {
        await exportCSV();
        sendLog(`Downloaded Semrush data: ${semrushResults.length} entries`);
      } else {
        sendLog("No Semrush data to download.");
      }

      // Download Google data if available
      if (googleResults.length > 0) {
        await exportGoogleCompetitorsCSV(googleResults);
        sendLog(`Downloaded Google data: ${googleResults.length} entries`);
      } else {
        sendLog("No Google data to download.");
      }

      // Show message if both are empty
      if (semrushResults.length === 0 && googleResults.length === 0) {
        sendLog("No data available to download. Please run scraping first.");
      }
    })();
  }
  if (msg.type === "DOWNLOAD_REPORT") {
    exportReport();
  }
  if (msg.type === "CLEAR_FETCHED_URLS_ONLY") {
    (async () => {
      try {
        // Get current URLs and settings
        const { settings, uiState: currentUiState } =
          await chrome.storage.local.get(["settings", "uiState"]);
        const currentUrls = currentUiState?.urls || settings?.urls || [];

        // Load CSV URLs to preserve them
        const csvUrls = await loadCsvUrls();

        // Update UI state with only CSV URLs
        uiState.urls = csvUrls;
        uiState.progress = {
          completed: 0,
          total: csvUrls.length,
          percentage: 0,
        };
        uiState.status = "Idle";
        totalCount = csvUrls.length;
        completedCount = 0;

        // Update settings with only CSV URLs
        const updatedSettings = { ...settings, urls: csvUrls };
        await chrome.storage.local.set({ settings: updatedSettings });
        await chrome.storage.local.set({ uiState });

        chrome.runtime
          .sendMessage({
            type: "PROGRESS",
            completed: 0,
            total: csvUrls.length,
            percentage: 0,
          })
          .catch(() => { });
        chrome.action.setBadgeText({ text: "" });
        sendLog(`Cleared fetched URLs. Preserved ${csvUrls.length} CSV URLs.`);

        sendResponse({ success: true, csvUrlCount: csvUrls.length });
      } catch (error) {
        sendLog(`Error clearing fetched URLs: ${error.message}`);
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  }
  if (msg.type === "CLEAR_SCRAPED_DATA") {
    results = [];
    semrushResults = [];
    googleResults = [];
    siteStatus = {};
    rowNumberMap = {};
    chrome.storage.local.remove(["scrapedData", "googleData", "siteStatus", "rowNumberMap"]);
    chrome.runtime
      .sendMessage({ type: "DATA_UPDATE", count: 0, sample: [] })
      .catch(() => { });
    chrome.runtime
      .sendMessage({ type: "GOOGLE_DATA_UPDATE", count: 0 })
      .catch(() => { });
    chrome.runtime.sendMessage({ type: "SITE_STATUS_CLEAR" }).catch(() => { });
    sendLog("Scraped data cleared.");
  }
  if (msg.type === "FETCH_GOOGLE_COMPETITORS") {
    (async () => {
      const { keywords } = msg;
      const all = [];
      // ADDED: Get existing URLs to append to them
      const { settings, uiState: currentUiState } =
        await chrome.storage.local.get(["settings", "uiState"]);
      const existingUrls = currentUiState?.urls || settings?.urls || [];

      sendLog(
        `Starting Google Competitors fetch for ${keywords.length} keywords...`
      );
      for (let i = 0; i < keywords.length; i++) {
        const { city, keyword } = keywords[i];
        sendLog(`[${i + 1}/${keywords.length}] Fetching: ${keyword} (${city})`);
        const result = await performGoogleSearch(keyword);
        if (result && result.success && result.domains) {
          for (const url of result.domains) {
            all.push({ city, keyword, url }); // MODIFIED: Include keyword field
          }
        }
        await sleep(2000);
      }
      sendLog(`Fetch complete. Found ${all.length} competitors.`);

      // Combine and deduplicate URLs (based on keyword + city + url combination)
      const existingUrlsMap = new Map();
      existingUrls.forEach((item) => {
        const key = `${item.city}_${item.keyword}_${item.url || ""}`;
        existingUrlsMap.set(key, item);
      });

      all.forEach((item) => {
        const key = `${item.city}_${item.keyword}_${item.url || ""}`;
        if (!existingUrlsMap.has(key)) {
          existingUrlsMap.set(key, item);
        }
      });

      const allUrls = Array.from(existingUrlsMap.values());
      uiState.urls = allUrls;
      await chrome.storage.local.set({ uiState });

      // Also save to settings for consistency
      const updatedSettings = { ...settings, urls: allUrls };
      await chrome.storage.local.set({ settings: updatedSettings });

      uiState.progress.total = allUrls.length; // ADD THIS LINE
      totalCount = allUrls.length; // ADD THIS LINE
      console.log(
        `[FETCH_GOOGLE_COMPETITORS] Updated totalCount to ${totalCount}`
      ); // ADD THIS LINE

      sendLog(
        `Total URLs loaded: ${allUrls.length} (${existingUrls.length} existing + ${all.length} new)`
      );
      await exportGoogleCompetitorsCSV(all); // AUTO-DOWNLOAD CSV
      sendResponse(allUrls); // Return all URLs instead of just new ones
    })();
    return true;
  }
  if (msg.type === "GET_UI_STATE") {
    // ADD: Ensure URL count is accurate
    if (uiState.urls && Array.isArray(uiState.urls)) {
      uiState.progress.total = uiState.urls.length;
      console.log(`[GET_UI_STATE] Returning ${uiState.urls.length} URLs`);
    }
    sendResponse(uiState);
    return true;
  }
  if (msg.type === "PARSE_INPUT_CSV") {
    (async () => {
      try {
        const { csvText } = msg;
        const lines = csvText.split("\n").filter((line) => line.trim());
        const header = lines[0].split(",").map((h) => h.trim());
        const urlIdx = header.findIndex(
          (h) => h.toLowerCase() === "url" || h.toLowerCase() === "urls"
        );
        const competitorUrlIdx = header.findIndex(
          (h) =>
            h.toLowerCase() === "competitors urls" ||
            h.toLowerCase() === "competitor urls"
        );

        if (urlIdx === -1) {
          sendResponse({
            success: false,
            error: 'No "url" or "urls" column found in CSV',
          });
          return;
        }

        const urls = [];
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          const parts = line
            .split(",")
            .map((p) => p.trim().replace(/^"|"$/g, ""));
          if (parts.length >= 1) {
            const keyword = parts[urlIdx];
            const competitorUrl =
              competitorUrlIdx !== -1 && parts[competitorUrlIdx]
                ? parts[competitorUrlIdx]
                : "";
            let city = "Unknown";

            // Extract city from keyword (handle various formats)
            if (keyword) {
              const words = keyword.toLowerCase().split(" ");

              // Handle format "prayer times in cityname"
              if (words.includes("prayer") && words.includes("times")) {
                const inIndex = words.indexOf("in");
                if (inIndex !== -1 && inIndex < words.length - 1) {
                  city = words.slice(inIndex + 1).join(" ");
                }
              }
              // Handle format "prayer time cityname"
              else if (words.includes("prayer") && words.includes("time")) {
                const timeIndex = words.indexOf("time");
                if (timeIndex !== -1 && timeIndex < words.length - 1) {
                  city = words.slice(timeIndex + 1).join(" ");
                }
              }
              // Handle format "fajr azan cityname" or similar
              else if (words.includes("azan") || words.includes("adhan")) {
                // Find the last word which is likely the city name
                if (words.length > 2) {
                  city = words[words.length - 1];
                }
              }
              // Default: use the last word as city if we can't determine the pattern
              else if (words.length > 1) {
                city = words[words.length - 1];
              }

              // Capitalize first letter of each word
              if (city !== "Unknown") {
                city = city
                  .split(" ")
                  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
                  .join(" ");
              }
            }

            if (keyword)
              urls.push({ city, keyword, url: competitorUrl || keyword }); // Use competitorUrl as url if available, otherwise use keyword
          }
        }
        sendLog(`Parsed ${urls.length} keywords/cities from CSV`);
        // Get existing URLs to append to them
        const { settings, uiState: currentUiState } =
          await chrome.storage.local.get(["settings", "uiState"]);
        const existingUrls = currentUiState?.urls || settings?.urls || [];

        // Combine and deduplicate URLs (based on keyword + city + url combination)
        const existingUrlsMap = new Map();
        existingUrls.forEach((item) => {
          const key = `${item.city}_${item.keyword}_${item.url || ""}`;
          existingUrlsMap.set(key, item);
        });

        urls.forEach((item) => {
          const key = `${item.city}_${item.keyword}_${item.url || ""}`;
          if (!existingUrlsMap.has(key)) {
            existingUrlsMap.set(key, item);
          }
        });

        const allUrls = Array.from(existingUrlsMap.values());
        const updatedSettings = { ...settings, urls: allUrls };
        await chrome.storage.local.set({ settings: updatedSettings });
        uiState.urls = allUrls;
        await chrome.storage.local.set({ uiState });

        sendLog(
          `Total URLs loaded: ${allUrls.length} (${existingUrls.length} existing + ${urls.length} new from CSV)`
        );

        // ADD THESE LINES BEFORE sendResponse:
        uiState.progress.total = allUrls.length;
        totalCount = allUrls.length;
        chrome.storage.local.set({ uiState });
        console.log(`[PARSE_INPUT_CSV] Updated totalCount to ${totalCount}`);

        sendResponse({ success: true, count: allUrls.length, urls: allUrls });
      } catch (error) {
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  }
  if (msg.type === "CHECK_STOP_STATUS") {
    sendResponse({ stopRequested: stopRequested });
    return true;
  }

  // Handle auto-start after home page redirect
  if (msg.type === "HOME_REDIRECT_READY") {
    sendLog("Received HOME_REDIRECT_READY - starting Semrush scraping...");
    (async () => {
      const { settings } = await chrome.storage.local.get("settings");
      let startRow = 1;
      let endRow = 0;
      if (settings && typeof settings.startRow === "number") {
        startRow = settings.startRow;
      }
      if (settings && typeof settings.endRow === "number" && settings.endRow > 0) {
        endRow = settings.endRow;
      }
      await startSemrushScraping(startRow, endRow);
    })();
    return true;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === semrushActiveTabId) {
    semrushActiveTabId = null;
    activeTabId = null; // legacy
  }
});
