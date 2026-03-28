// State management flags
let isSemrushRunning = false;
let isKeywordGapRunning = false;
let isGoogleRunning = false;
let stopRequested = false;
let lastRunType = "semrush";

// Semrush-specific state
let semrushQueue = [];
let semrushResults = [];
let semrushActiveTabId = null;
let semrushTotalCount = 0;
let semrushCompletedCount = 0;
let semrushActiveTimeout = null;
let semrushCountriesPerSite = 20;
let semrushTabRotationDue = false;
let semrushTabRotationInProgress = false;

const DIGITAVISION_LOGIN_URL = "https://member.digitavision.com/login";
const SEMRUSH_ORGANIC_POSITIONS_BOOTSTRAP_URL =
  "https://smrs.digitavision.com/analytics/organic/positions/?db=de&q=https%3A%2F%2Fcleanmethod.com%2Fnear-me%2Fmaryland%2Fellicott-city%2F&searchType=url";
const SEMRUSH_DOMAIN_OVERVIEW_BOOTSTRAP_URL =
  "https://smrs.digitavision.com/analytics/overview/?q=https%3A%2F%2Fcleanmethod.com%2Fnear-me%2Fmaryland%2Fellicott-city%2F&searchType=url";

// Google-specific state
let googleQueue = [];
let googleResults = [];
let googleActiveTabId = null;
let googleTotalCount = 0;
let googleCompletedCount = 0;
let googleActiveTimeout = null;
let googleStopRequested = false;
let googleRunStartIndex = 0;
let googleRunResolve = null;
let googleRunPromise = null;

// Keyword Gap specific state
let keywordGapQueue = [];
let keywordGapResults = [];
let keywordGapActiveTabId = null;
let keywordGapTotalCount = 0;
let keywordGapCompletedCount = 0;
let keywordGapActiveTimeout = null;

// Keyword Magic Tool specific state
let keywordMagicQueue = [];
let keywordMagicResults = [];
let keywordMagicActiveTabId = null;
let keywordMagicTotalCount = 0;
let keywordMagicCompletedCount = 0;
let keywordMagicActiveTimeout = null;
let isKeywordMagicRunning = false;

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

// Broadcast a message to both runtime (popup) AND all tabs (content scripts/HUD)
async function broadcastMessage(msg) {
  // Send to popup/extension pages
  chrome.runtime.sendMessage(msg).catch(() => { });
  // Send to all tabs with the extension's content scripts
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, msg).catch(() => { });
      }
    }
  } catch (e) {
    // Ignore errors (e.g., no tabs available)
  }
}

// Load scraped data from storage on startup
chrome.storage.local.get(
  [
    "scrapedData",
    "keywordGapData",
    "keywordMagicData",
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
    if (Array.isArray(data.keywordGapData)) {
      keywordGapResults = data.keywordGapData;
      console.log(`[Startup] Loaded ${keywordGapResults.length} Keyword Gap results`);
    }
    if (Array.isArray(data.keywordMagicData)) {
      keywordMagicResults = data.keywordMagicData;
      console.log(`[Startup] Loaded ${keywordMagicResults.length} Keyword Magic results`);
    }
    if (Array.isArray(data.googleData)) {
      googleResults = data.googleData;
      console.log(`[Startup] Loaded ${googleResults.length} Google results`);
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

    if (Array.isArray(data.googleInputs)) {
      console.log(`[Startup] Loaded ${data.googleInputs.length} keywords from googleInputs`);
    }
  }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractSemrushDbFromUrl(maybeUrl) {
  if (!maybeUrl) return "";
  try {
    const u = new URL(maybeUrl);
    const db =
      u.searchParams.get("db") ||
      u.searchParams.get("database") ||
      u.searchParams.get("db_code") ||
      "";
    return (db || "").toString().trim().toLowerCase();
  } catch (e) {
    const m = String(maybeUrl).match(/[?&](db|database)=([a-z]{2})\b/i);
    return (m?.[2] || "").toLowerCase();
  }
}

function buildOrganicPositionsUrl(originUrl, site, db) {
  try {
    const origin = new URL(originUrl).origin;
    const u = new URL(`${origin}/analytics/organic/positions/`);
    u.searchParams.set("db", (db || "us").toString().trim().toLowerCase());
    u.searchParams.set("q", site);
    u.searchParams.set("searchType", "url");
    return u.toString();
  } catch (e) {
    // Fallback to the hard-coded host if parsing fails.
    const u = new URL(SEMRUSH_ORGANIC_POSITIONS_BOOTSTRAP_URL);
    u.searchParams.set("q", site);
    u.searchParams.set("searchType", "url");
    u.searchParams.set(
      "db",
      (db || u.searchParams.get("db") || "us").toString().trim().toLowerCase()
    );
    return u.toString();
  }
}

// Helper function to wait for tab to fully load after navigation
async function waitForTabLoad(tabId, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const startTime = Date.now();

    const checkComplete = async () => {
      if (stopRequested) {
        resolve(false);
        return;
      }
      try {
        const tab = await chrome.tabs.get(tabId);
        if (tab.status === 'complete') {
          resolve(true);
          return;
        }
      } catch (e) {
        resolve(false);
        return;
      }

      if (Date.now() - startTime > timeoutMs) {
        sendLog(`[waitForTabLoad] Timeout after ${timeoutMs}ms, proceeding anyway`);
        resolve(true);
        return;
      }

      setTimeout(checkComplete, 500);
    };

    checkComplete();
  });
}

// Helper function to check if content script is ready by pinging it
async function waitForContentScriptReady(tabId, maxRetries = 10) {
  for (let i = 0; i < maxRetries; i++) {
    if (stopRequested) return false;
    try {
      // Try to send a ping message to the content script
      await chrome.tabs.sendMessage(tabId, { type: "PING" });
      sendLog(`[waitForContentScriptReady] Content script ready after ${i + 1} attempts`);
      return true;
    } catch (e) {
      // Content script not ready, wait and retry
      await sleep(500);
    }
  }
  sendLog(`[waitForContentScriptReady] Content script not responding after ${maxRetries} attempts`);
  return false;
}

// Helper function to navigate to a URL and wait for full page load
async function navigateAndWaitForLoad(tabId, targetUrl, expectedUrlPattern) {
  if (stopRequested) throw new Error("Stop requested");
  sendLog(`Navigating to: ${targetUrl}`);

  // Navigate to the target URL
  await chrome.tabs.update(tabId, { url: targetUrl });
  if (stopRequested) throw new Error("Stop requested");

  // Wait for tab to complete loading
  sendLog("Waiting for page to fully load...");
  await waitForTabLoad(tabId, 30000);
  if (stopRequested) throw new Error("Stop requested");

  // Additional wait for dynamic content to render
  await sleep(2000);
  if (stopRequested) throw new Error("Stop requested");

  // Check if we're on the correct page
  const tab = await chrome.tabs.get(tabId);
  if (expectedUrlPattern && !tab.url.includes(expectedUrlPattern)) {
    sendLog(`Warning: Expected URL to contain "${expectedUrlPattern}" but got "${tab.url}"`);
  }

  // Try to inject content script if needed and wait for it to be ready
  try {
    await waitForContentScriptReady(tabId, 5);
  } catch (e) {
    sendLog("Content script not responding to ping, will inject on first message");
  }

  sendLog("Page loaded and ready");
  return true;
}

// ========== KEYWORD MAGIC CSV LOADER ==========
// Function to load keywords from keyword_magic_input.csv
async function loadKeywordMagicFromCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("keyword_magic_input.csv"));
    const csvText = await response.text();

    const lines = csvText.split("\n").filter((line) => line.trim());
    if (lines.length === 0) {
      console.log("[KeywordMagic] CSV file is empty");
      return [];
    }

    const header = lines[0].split(",").map((h) => h.trim().toLowerCase());

    // Look for "keyword" or "keywords" column
    const keywordIdx = header.findIndex(
      (h) => h === "keyword" || h === "keywords"
    );

    // If no header found, assume first column is keywords
    const useFirstColumn = keywordIdx === -1;

    const keywords = [];
    for (let i = useFirstColumn ? 0 : 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
      const keyword = useFirstColumn ? parts[0] : parts[keywordIdx];

      if (keyword && keyword.toLowerCase() !== "keyword" && keyword.toLowerCase() !== "keywords") {
        keywords.push(keyword);
      }
    }

    console.log(`[KeywordMagic] Loaded ${keywords.length} keywords from keyword_magic_input.csv`);

    // Save to storage for consistency
    await chrome.storage.local.set({ keywordMagicKeywords: keywords });

    return keywords;
  } catch (error) {
    console.error("[KeywordMagic] Error loading keywords from CSV:", error);
    return [];
  }
}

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

function getSemrushTabResetDelayMs(settings) {
  const sec = settings?.semrushTabResetDelaySec;
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec < 0) return null;
  return Math.round(sec * 1000);
}

function isSmrsDigitavisionUrl(url) {
  if (!url || typeof url !== "string") return false;
  return /^https:\/\/smrs\d*\.digitavision\.com\//i.test(url);
}

async function waitForSmrsTabInWindow(windowId, timeoutMs = 45000, existingTabIds = null) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (stopRequested) throw new Error("Stop requested");
    const tabs = await chrome.tabs.query({ windowId });
    const preferredMatch = existingTabIds
      ? tabs.find((t) => isSmrsDigitavisionUrl(t.url) && !existingTabIds.has(t.id))
      : null;
    const match = preferredMatch || tabs.find((t) => isSmrsDigitavisionUrl(t.url));
    if (match?.id) return match;
    await sleep(500);
  }
  return null;
}

async function sendAutoLoginWithRetry(tabId, credentials, maxRetries = 8) {
  for (let i = 0; i < maxRetries; i++) {
    if (stopRequested) return null;
    try {
      return await chrome.tabs.sendMessage(tabId, {
        type: "AUTO_LOGIN",
        credentials,
      });
    } catch (e) {
      await sleep(500);
    }
  }
  return null;
}

async function openDigitavisionLoginAndNavigate(targetUrl, expectedUrlPattern, options = {}) {
  const closeTabId = options.closeTabId ?? null;

  if (stopRequested) throw new Error("Stop requested");

  const existingTabs = await chrome.tabs.query({ currentWindow: true });
  const existingTabIds = new Set(existingTabs.map((t) => t.id));

  const loginTab = await chrome.tabs.create({
    url: DIGITAVISION_LOGIN_URL,
    active: true,
  });

  if (stopRequested) throw new Error("Stop requested");

  // If we successfully created the login tab, we can now safely close the prior working tab (if requested).
  if (closeTabId && closeTabId !== loginTab.id) {
    await chrome.tabs.remove(closeTabId).catch(() => { });
  }

  const credentials = await getLoginCredentials();
  if (stopRequested) throw new Error("Stop requested");
  if (credentials?.username && credentials?.password) {
    await waitForTabLoad(loginTab.id, 30000);
    if (stopRequested) throw new Error("Stop requested");
    await sleep(800);
    if (stopRequested) throw new Error("Stop requested");
    await sendAutoLoginWithRetry(loginTab.id, credentials, 10);
    if (stopRequested) throw new Error("Stop requested");
  } else {
    sendLog("Warning: Could not load credentials.json (auto-login may fail).");
  }

  // Digitavision sometimes opens SEMrush in a new tab. Prefer that tab if it appears.
  const maybeSmrsTab = await waitForSmrsTabInWindow(loginTab.windowId, 45000, existingTabIds);
  if (stopRequested) throw new Error("Stop requested");
  const workingTabId = maybeSmrsTab?.id || loginTab.id;

  // If SEMrush opened in a different tab, close the login tab to keep the workspace clean.
  if (maybeSmrsTab?.id && maybeSmrsTab.id !== loginTab.id) {
    await chrome.tabs.remove(loginTab.id).catch(() => { });
  }

  await navigateAndWaitForLoad(workingTabId, targetUrl, expectedUrlPattern);
  return workingTabId;
}


// ========== SEMRUSH SCRAPING FUNCTIONS ==========
async function startSemrushScraping(startRow = 1, endRow = 0) {
  if (isSemrushRunning) {
    sendLog("Semrush scraping is already running!");
    return;
  }

  lastRunType = "semrush";

  // Auto-adjust startRow: if user enters 0 or 1, adjust to 2 (first data row in CSV)
  if (startRow <= 1) {
    startRow = 2;
  }

  // Auto-adjust endRow: if user enters 1, adjust to 2
  if (endRow === 1) {
    endRow = 2;
  }

  const { settings } = await chrome.storage.local.get("settings");
  const useTopPage = !!settings?.organicTopPageEnabled;
  semrushCountriesPerSite = useTopPage
    ? 1
    : (settings?.organicExactCountryEnabled ? 1 : 20);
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

  // Always open Digitavision login and re-login before starting (session can expire).
  sendLog("Opening Digitavision login and re-authenticating...");
  try {
    const bootstrapUrl = useTopPage
      ? SEMRUSH_DOMAIN_OVERVIEW_BOOTSTRAP_URL
      : SEMRUSH_ORGANIC_POSITIONS_BOOTSTRAP_URL;
    const expectedPattern = useTopPage
      ? "analytics/overview"
      : "analytics/organic/positions";
    semrushActiveTabId = await openDigitavisionLoginAndNavigate(
      bootstrapUrl,
      expectedPattern
    );
    activeTabId = semrushActiveTabId; // legacy
  } catch (e) {
    sendLog(`Failed to prepare SEMrush tab: ${e?.message || String(e)}`);
    isSemrushRunning = false;
    isRunning = false;
    return;
  }

  startNextSemrush();

  // Keep URLs in uiState when starting run
  if (!uiState.urls || uiState.urls.length === 0) {
    uiState.urls = settings?.urls || [];
  }
  uiState.progress = { completed: 0, total: semrushTotalCount, percentage: 0 };
  chrome.storage.local.set({ uiState });
}

function scheduleStartNextSemrush(fallbackDelayMs) {
  (async () => {
    const { settings } = await chrome.storage.local.get("settings");
    const hasTabReset = getSemrushTabResetDelayMs(settings) !== null;
    const ms = hasTabReset ? 0 : fallbackDelayMs;
    setTimeout(() => startNextSemrush(), ms);
  })().catch(() => {
    setTimeout(() => startNextSemrush(), fallbackDelayMs);
  });
}

async function startNextSemrush() {
  sendLog(
    `[startNextSemrush] isSemrushRunning=${isSemrushRunning}, queue.length=${semrushQueue.length}`
  );
  if (!isSemrushRunning || stopRequested) {
    if (stopRequested) {
      sendLog("[startNextSemrush] Stop requested by user.");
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

  // Optional: reset/rotate the Semrush working tab between inputs (user-configurable).
  if (semrushTabRotationDue && !semrushTabRotationInProgress) {
    semrushTabRotationDue = false;
    const { settings } = await chrome.storage.local.get("settings");
    const delayMs = getSemrushTabResetDelayMs(settings);

    if (delayMs !== null) {
      semrushTabRotationInProgress = true;
      const oldTabId = semrushActiveTabId;
      sendLog(
        `[Tab Reset] Reopening SEMrush tab in ${(delayMs / 1000).toFixed(0)}s...`
      );

      setTimeout(() => {
        (async () => {
          try {
            if (!isSemrushRunning || stopRequested) return;

            const newTabId = await openDigitavisionLoginAndNavigate(
              SEMRUSH_ORGANIC_POSITIONS_BOOTSTRAP_URL,
              "analytics/organic/positions",
              { closeTabId: oldTabId }
            );
            semrushActiveTabId = newTabId;
            activeTabId = semrushActiveTabId; // legacy
          } catch (e) {
            sendLog(
              `[Tab Reset] Failed to reopen SEMrush tab: ${e?.message || String(e)}`
            );
          } finally {
            semrushTabRotationInProgress = false;
            if (isSemrushRunning && !stopRequested) startNextSemrush();
          }
        })();
      }, delayMs);

      return;
    }
  }

  const nextSiteObj = semrushQueue.shift();
  queue = semrushQueue; // sync legacy
  sendLog(
    `[startNextSemrush] Processing: ${nextSiteObj.url || nextSiteObj.keyword
    } (Keyword: ${nextSiteObj.keyword}) (City: ${nextSiteObj.city})`
  );
  sendProgress(nextSiteObj.keyword, 0, semrushCountriesPerSite);

  // Update status to show Semrush is processing this URL
  const siteKey = nextSiteObj.url || nextSiteObj.keyword;
  siteStatus[siteKey] = {
    status: "running",
    countryCount: 0,
    totalCountries: semrushCountriesPerSite,
    type: "Semrush",
    rowNumber: nextSiteObj.rowNumber || rowNumberMap[siteKey] || 0,
  };
  chrome.storage.local.set({ siteStatus });
  broadcastMessage({
    type: "SITE_STATUS",
    site: siteKey,
    status: "running",
    countryCount: 0,
    totalCountries: semrushCountriesPerSite,
    statusType: "Semrush",
    rowNumber: nextSiteObj.rowNumber || rowNumberMap[siteKey] || 0,
  });

  await triggerScrapeInActiveTab(nextSiteObj);
}


// ========== KEYWORD GAP SCRAPING FUNCTIONS ==========
async function startKeywordGapScraping() {
  if (isKeywordGapRunning) {
    sendLog("Keyword Gap scraping is already running!");
    return;
  }

  lastRunType = "keywordgap";

  const { ourWebsiteUrls, competitorUrls } = await chrome.storage.local.get([
    "ourWebsiteUrls",
    "competitorUrls",
  ]);

  if (!ourWebsiteUrls || ourWebsiteUrls.length === 0) {
    sendLog("Error: No Our Website URLs loaded");
    return;
  }
  if (!competitorUrls || competitorUrls.length === 0) {
    sendLog("Error: No Competitor URLs loaded");
    return;
  }

  // Build queue - each item is a combination of 1 our URL + 4 competitor URLs
  keywordGapQueue = [];
  const competitorsPerBatch = 4;

  for (let i = 0; i < ourWebsiteUrls.length; i++) {
    const ourUrl = ourWebsiteUrls[i];
    // Get 4 competitor URLs for this batch (cycling through if needed)
    const batchCompetitors = [];
    for (let j = 0; j < competitorsPerBatch; j++) {
      const compIndex = (i * competitorsPerBatch + j) % competitorUrls.length;
      batchCompetitors.push(competitorUrls[compIndex]);
    }

    keywordGapQueue.push({
      ourUrl,
      competitors: batchCompetitors,
      rowNumber: i + 1,
    });
  }

  keywordGapTotalCount = keywordGapQueue.length;
  keywordGapCompletedCount = 0;
  isKeywordGapRunning = true;
  stopRequested = false;

  setStatus("Running Keyword Gap");
  sendKeywordGapProgress();
  chrome.runtime
    .sendMessage({
      type: "SEMRUSH_STATUS_UPDATE",
      status: "Keyword Gap Scraping...",
    })
    .catch(() => { });

  // Navigate to Keyword Gap page
  const targetUrl = "https://smrs.digitavision.com/analytics/keywordgap/?rankType=common&db=us";

  // Always re-login via Digitavision before starting (session can expire).
  sendLog("Opening Digitavision login and re-authenticating (Keyword Gap)...");
  try {
    keywordGapActiveTabId = await openDigitavisionLoginAndNavigate(
      targetUrl,
      "analytics/keywordgap"
    );
  } catch (e) {
    sendLog(`Failed to prepare Keyword Gap tab: ${e?.message || String(e)}`);
    isKeywordGapRunning = false;
    return;
  }

  startNextKeywordGap();
}

async function startNextKeywordGap() {
  sendLog(
    `[startNextKeywordGap] isKeywordGapRunning=${isKeywordGapRunning}, queue.length=${keywordGapQueue.length}`
  );

  if (!isKeywordGapRunning || stopRequested) {
    if (stopRequested) {
      sendLog("[startNextKeywordGap] Stop requested by user.");
    }
    return;
  }

  if (keywordGapQueue.length === 0) {
    sendLog("[startNextKeywordGap] Queue empty, finishing run.");
    setStatus("Keyword Gap Completed");
    sendKeywordGapProgress();

    if (keywordGapResults.length > 0) {
      sendLog(
        `Keyword Gap scraping completed! Found ${keywordGapResults.length} keyword entries.`
      );
      await exportKeywordGapCSV();
    } else {
      sendLog("No data was collected from Keyword Gap.");
    }

    isKeywordGapRunning = false;
    sendKeywordGapProgress();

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

  const nextItem = keywordGapQueue.shift();
  sendLog(
    `[startNextKeywordGap] Processing: ${nextItem.ourUrl} with ${nextItem.competitors.length} competitors`
  );
  sendKeywordGapProgress();

  // Update status
  siteStatus[nextItem.ourUrl] = {
    status: "running",
    countryCount: 0,
    type: "KeywordGap",
    rowNumber: nextItem.rowNumber,
  };
  chrome.storage.local.set({ siteStatus });
  broadcastMessage({
    type: "SITE_STATUS",
    site: nextItem.ourUrl,
    status: "running",
    countryCount: 0,
    statusType: "KeywordGap",
    rowNumber: nextItem.rowNumber,
  });

  await triggerKeywordGapScrape(nextItem);
}

async function triggerKeywordGapScrape(item, retryCount = 0) {
  if (!isKeywordGapRunning || stopRequested) {
    sendLog(
      `[triggerKeywordGapScrape] Aborted (isKeywordGapRunning=${isKeywordGapRunning}, stopRequested=${stopRequested}).`
    );
    return;
  }

  if (!keywordGapActiveTabId) {
    const [currentActive] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    keywordGapActiveTabId = currentActive?.id || null;
  }

  if (!keywordGapActiveTabId) {
    sendLog("No active tab for Keyword Gap scraping.");
    return;
  }

  const maxRetries = 3;
  sendLog(
    `Keyword Gap scrape for: ${item.ourUrl} (attempt ${retryCount + 1}/${maxRetries + 1})`
  );

  // Add safety timeout
  keywordGapActiveTimeout = setTimeout(() => {
    sendLog(
      `[SAFETY_TIMEOUT] No response for Keyword Gap after 5 minutes. Moving to next.`
    );
    keywordGapCompletedCount += 1;
    sendKeywordGapProgress();
    siteStatus[item.ourUrl] = {
      status: "timeout",
      countryCount: 0,
      type: "KeywordGap",
    };
    chrome.storage.local.set({ siteStatus });
    keywordGapActiveTimeout = null;
    setTimeout(() => startNextKeywordGap(), 2000);
  }, 5 * 60 * 1000);

  try {
    if (!isKeywordGapRunning || stopRequested) {
      if (keywordGapActiveTimeout) {
        clearTimeout(keywordGapActiveTimeout);
        keywordGapActiveTimeout = null;
      }
      sendLog("[triggerKeywordGapScrape] Aborted before sendMessage (Stop/Not running).");
      return;
    }
    await chrome.tabs.sendMessage(keywordGapActiveTabId, {
      type: "RUN_KEYWORD_GAP",
      ourUrl: item.ourUrl,
      competitors: item.competitors,
      rowNumber: item.rowNumber,
    });

    if (keywordGapActiveTimeout) {
      clearTimeout(keywordGapActiveTimeout);
      keywordGapActiveTimeout = null;
    }
  } catch (e) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: keywordGapActiveTabId },
        files: ["keywordgap_content.js"],
      });
      await sleep(1000);
      await chrome.tabs.sendMessage(keywordGapActiveTabId, {
        type: "RUN_KEYWORD_GAP",
        ourUrl: item.ourUrl,
        competitors: item.competitors,
        rowNumber: item.rowNumber,
      });

      if (keywordGapActiveTimeout) {
        clearTimeout(keywordGapActiveTimeout);
        keywordGapActiveTimeout = null;
      }
    } catch (err) {
      if (retryCount < maxRetries) {
        sendLog(`Retrying Keyword Gap scrape in 2 seconds...`);
        await sleep(2000);
        return triggerKeywordGapScrape(item, retryCount + 1);
      } else {
        sendLog(`Failed to communicate with Keyword Gap tab after ${maxRetries + 1} attempts.`);
        if (keywordGapActiveTimeout) {
          clearTimeout(keywordGapActiveTimeout);
          keywordGapActiveTimeout = null;
        }
        keywordGapCompletedCount += 1;
        sendKeywordGapProgress();
        siteStatus[item.ourUrl] = {
          status: "error",
          countryCount: 0,
          type: "KeywordGap",
        };
        chrome.storage.local.set({ siteStatus });
        setTimeout(() => startNextKeywordGap(), 2000);
      }
    }
  }
}

function sendKeywordGapProgress() {
  let completed = keywordGapCompletedCount;
  let total = keywordGapTotalCount;
  let percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  uiState.progress = { completed, total, percentage };
  chrome.storage.local.set({ uiState });
  chrome.runtime
    .sendMessage({
      type: "PROGRESS",
      completed,
      total,
      percentage,
    })
    .catch(() => { });

  if (isKeywordGapRunning) {
    chrome.action.setBadgeText({ text: `${completed}/${total}` });
    chrome.action.setBadgeBackgroundColor({ color: "#8b5cf6" });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function exportKeywordGapCSV() {
  try {
    if (keywordGapResults.length === 0) {
      sendLog("No Keyword Gap data to export.");
      return;
    }

    sendLog(`Exporting ${keywordGapResults.length} Keyword Gap rows to CSV...`);

    const header = ["keyword", "volume", "our_url"];
    const lines = [header.join(",")];

    keywordGapResults.forEach((row) => {
      const safe = [row.keyword, row.volume, row.ourUrl].map((v) => {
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
    const filename = `keyword_gap_export_${timestamp}.csv`;

    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
    });

    sendLog(`Keyword Gap CSV exported: ${filename}`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting Keyword Gap CSV: ${error.message}`);
  }
}

// ========== KEYWORD MAGIC TOOL SCRAPING FUNCTIONS ==========
async function startKeywordMagicScraping() {
  if (isKeywordMagicRunning) {
    sendLog("Keyword Magic Tool scraping is already running!");
    return;
  }

  lastRunType = "keywordmagic";

  // Always load fresh keywords from CSV file before starting
  sendLog("Loading keywords from keyword_magic_input.csv...");
  const csvKeywords = await loadKeywordMagicFromCsv();

  // Use CSV keywords if available, otherwise fall back to storage
  let keywordMagicKeywords = csvKeywords;
  if (!keywordMagicKeywords || keywordMagicKeywords.length === 0) {
    const stored = await chrome.storage.local.get(["keywordMagicKeywords"]);
    keywordMagicKeywords = stored.keywordMagicKeywords || [];
  }

  if (!keywordMagicKeywords || keywordMagicKeywords.length === 0) {
    sendLog("Error: No keywords found in keyword_magic_input.csv");
    return;
  }

  sendLog(`Found ${keywordMagicKeywords.length} keywords to process`);

  // Build queue - each item is a keyword
  keywordMagicQueue = keywordMagicKeywords.map((keyword, index) => ({
    keyword,
    rowNumber: index + 1,
  }));

  keywordMagicTotalCount = keywordMagicQueue.length;
  keywordMagicCompletedCount = 0;
  isKeywordMagicRunning = true;
  stopRequested = false;

  setStatus("Running Keyword Magic Tool");
  sendKeywordMagicProgress();
  chrome.runtime
    .sendMessage({
      type: "SEMRUSH_STATUS_UPDATE",
      status: "Keyword Magic Tool Scraping...",
    })
    .catch(() => { });

  // Navigate to Keyword Magic Tool page
  const targetUrl = "https://smrs.digitavision.com/analytics/keywordmagic/start";

  // Always re-login via Digitavision before starting (session can expire).
  sendLog("Opening Digitavision login and re-authenticating (Keyword Magic)...");
  try {
    keywordMagicActiveTabId = await openDigitavisionLoginAndNavigate(
      targetUrl,
      "analytics/keywordmagic"
    );
  } catch (e) {
    sendLog(`Failed to prepare Keyword Magic tab: ${e?.message || String(e)}`);
    isKeywordMagicRunning = false;
    return;
  }

  startNextKeywordMagic();
}

async function startNextKeywordMagic() {
  sendLog(
    `[startNextKeywordMagic] isKeywordMagicRunning=${isKeywordMagicRunning}, queue.length=${keywordMagicQueue.length}`
  );

  if (!isKeywordMagicRunning || stopRequested) {
    if (stopRequested) {
      sendLog("[startNextKeywordMagic] Stop requested by user.");
    }
    return;
  }

  if (keywordMagicQueue.length === 0) {
    sendLog("[startNextKeywordMagic] Queue empty, finishing run.");
    setStatus("Keyword Magic Tool Completed");
    sendKeywordMagicProgress();

    if (keywordMagicResults.length > 0) {
      sendLog(
        `Keyword Magic Tool scraping completed! Found ${keywordMagicResults.length} keyword entries.`
      );
      await exportKeywordMagicCSV();
    } else {
      sendLog("No data was collected from Keyword Magic Tool.");
    }

    isKeywordMagicRunning = false;
    sendKeywordMagicProgress();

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

  const nextItem = keywordMagicQueue.shift();
  sendLog(
    `[startNextKeywordMagic] Processing keyword: ${nextItem.keyword}`
  );
  sendKeywordMagicProgress();

  // Update status
  siteStatus[nextItem.keyword] = {
    status: "running",
    countryCount: 0,
    type: "KeywordMagic",
    rowNumber: nextItem.rowNumber,
  };
  chrome.storage.local.set({ siteStatus });
  broadcastMessage({
    type: "SITE_STATUS",
    site: nextItem.keyword,
    status: "running",
    countryCount: 0,
    statusType: "KeywordMagic",
    rowNumber: nextItem.rowNumber,
  });

  await triggerKeywordMagicScrape(nextItem);
}

async function triggerKeywordMagicScrape(item, retryCount = 0) {
  if (!isKeywordMagicRunning || stopRequested) {
    sendLog(
      `[triggerKeywordMagicScrape] Aborted (isKeywordMagicRunning=${isKeywordMagicRunning}, stopRequested=${stopRequested}).`
    );
    return;
  }

  if (!keywordMagicActiveTabId) {
    const [currentActive] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    keywordMagicActiveTabId = currentActive?.id || null;
  }

  if (!keywordMagicActiveTabId) {
    sendLog("No active tab for Keyword Magic Tool scraping.");
    return;
  }

  const maxRetries = 3;
  sendLog(
    `Keyword Magic Tool scrape for: ${item.keyword} (attempt ${retryCount + 1}/${maxRetries + 1})`
  );

  // Add safety timeout
  keywordMagicActiveTimeout = setTimeout(() => {
    sendLog(
      `[SAFETY_TIMEOUT] No response for Keyword Magic after 5 minutes. Moving to next.`
    );
    keywordMagicCompletedCount += 1;
    sendKeywordMagicProgress();
    siteStatus[item.keyword] = {
      status: "timeout",
      countryCount: 0,
      type: "KeywordMagic",
    };
    chrome.storage.local.set({ siteStatus });
    keywordMagicActiveTimeout = null;
    setTimeout(() => startNextKeywordMagic(), 500); // Reduced from 2000ms
  }, 5 * 60 * 1000);

  try {
    if (!isKeywordMagicRunning || stopRequested) {
      if (keywordMagicActiveTimeout) {
        clearTimeout(keywordMagicActiveTimeout);
        keywordMagicActiveTimeout = null;
      }
      sendLog("[triggerKeywordMagicScrape] Aborted before sendMessage (Stop/Not running).");
      return;
    }
    await chrome.tabs.sendMessage(keywordMagicActiveTabId, {
      type: "RUN_KEYWORD_MAGIC",
      keyword: item.keyword,
      rowNumber: item.rowNumber,
    });
    // Don't clear timeout here - wait for KEYWORD_MAGIC_RESULT response
  } catch (e) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: keywordMagicActiveTabId },
        files: ["keywordmagic_content.js"],
      });
      await sleep(500); // Reduced from 1000ms
      await chrome.tabs.sendMessage(keywordMagicActiveTabId, {
        type: "RUN_KEYWORD_MAGIC",
        keyword: item.keyword,
        rowNumber: item.rowNumber,
      });
      // Don't clear timeout here - wait for KEYWORD_MAGIC_RESULT response
    } catch (err) {
      if (retryCount < maxRetries) {
        sendLog(`Retrying Keyword Magic scrape in 1 second...`);
        await sleep(1000); // Reduced from 2000ms
        return triggerKeywordMagicScrape(item, retryCount + 1);
      } else {
        sendLog(`Failed to communicate with Keyword Magic tab after ${maxRetries + 1} attempts.`);
        if (keywordMagicActiveTimeout) {
          clearTimeout(keywordMagicActiveTimeout);
          keywordMagicActiveTimeout = null;
        }
        keywordMagicCompletedCount += 1;
        sendKeywordMagicProgress();
        siteStatus[item.keyword] = {
          status: "error",
          countryCount: 0,
          type: "KeywordMagic",
        };
        chrome.storage.local.set({ siteStatus });
        setTimeout(() => startNextKeywordMagic(), 500); // Reduced from 2000ms
      }
    }
  }
}

function sendKeywordMagicProgress() {
  let completed = keywordMagicCompletedCount;
  let total = keywordMagicTotalCount;
  let percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  uiState.progress = { completed, total, percentage };
  chrome.storage.local.set({ uiState });
  chrome.runtime
    .sendMessage({
      type: "PROGRESS",
      completed,
      total,
      percentage,
    })
    .catch(() => { });

  if (isKeywordMagicRunning) {
    chrome.action.setBadgeText({ text: `${completed}/${total}` });
    chrome.action.setBadgeBackgroundColor({ color: "#10b981" }); // Green for magic tool
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function exportKeywordMagicCSV() {
  try {
    if (keywordMagicResults.length === 0) {
      sendLog("No Keyword Magic data to export.");
      return;
    }

    sendLog(`Exporting ${keywordMagicResults.length} Keyword Magic rows to CSV...`);

    // Updated header to include country
    const header = ["search_keyword", "keyword", "volume", "country"];
    const lines = [header.join(",")];

    keywordMagicResults.forEach((row) => {
      const safe = [row.searchKeyword, row.keyword, row.volume, row.country || "N/A"].map((v) => {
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
    const filename = `keyword_magic_export_${timestamp}.csv`;

    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
    });

    sendLog(`Keyword Magic CSV exported: ${filename}`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting Keyword Magic CSV: ${error.message}`);
  }
}

function parseGoogleKeywordsFromCsv(csvText) {
  const lines = String(csvText || "")
    .split("\n")
    .filter((line) => line.trim());
  if (lines.length === 0) return [];

  const header = lines[0].split(",").map((h) => h.trim());
  const urlIdx = header.findIndex(
    (h) => h.toLowerCase() === "url" || h.toLowerCase() === "urls"
  );

  if (urlIdx === -1) {
    sendLog('No "url" or "urls" column found in google.csv file.');
    return [];
  }

  const keywords = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === ",") continue;

    const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    const keyword = parts[urlIdx];
    if (!keyword || keyword.toLowerCase() === "url") continue;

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

  return keywords;
}

function sendGoogleProgress() {
  const completed = googleCompletedCount;
  const total = googleTotalCount;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  uiState.progress = { completed, total, percentage };
  chrome.storage.local.set({ uiState });
  chrome.runtime
    .sendMessage({
      type: "PROGRESS",
      completed,
      total,
      percentage,
    })
    .catch(() => { });

  if (isGoogleRunning) {
    chrome.action.setBadgeText({ text: `${completed}/${total}` });
    chrome.action.setBadgeBackgroundColor({ color: "#34a853" });
  } else if (!isSemrushRunning && !isKeywordGapRunning && !isKeywordMagicRunning) {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function exportGoogleCompetitorsCSV(rows) {
  try {
    if (!Array.isArray(rows) || rows.length === 0) {
      sendLog("No Google competitor data to export.");
      return;
    }

    sendLog(`Exporting ${rows.length} Google competitor rows to CSV...`);

    const header = ["city", "keyword", "url"];
    const lines = [header.join(",")];

    rows.forEach((row) => {
      const safe = [row.city, row.keyword, row.url].map((v) => {
        const s = String(v ?? "").replace(/"/g, '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      });
      lines.push(safe.join(","));
    });

    const csvContent = lines.join("\n");
    const url = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `google_competitors_${timestamp}.csv`;

    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
    });

    sendLog(`Google competitor CSV exported: ${filename}`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    sendLog(`Error exporting Google competitor CSV: ${error.message}`);
  }
}

async function ensureGoogleContentScript(tabId, maxRetries = 5) {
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
        await sleep(1400);
        const testResp = await chrome.tabs.sendMessage(
          tabId,
          { action: "ping" },
          { frameId: 0 }
        );
        if (testResp && testResp.ready) return;
      } catch (injectError) { }
    }
    await sleep(800);
  }
  throw new Error("Failed to inject google content script");
}

async function sendGoogleMessageWithRetry(tabId, message, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    } catch (e) {
      if (i === maxRetries - 1) throw e;
      await sleep(1000);
    }
  }
}

async function performGoogleSearch(item) {
  const query = encodeURIComponent(item.keyword || "");
  const searchUrl = `https://www.google.com/search?q=${query}`;

  const tab = await chrome.tabs.create({
    url: searchUrl,
    active: false,
  });

  googleActiveTabId = tab.id;

  try {
    await waitForTabLoad(tab.id, 30000);
    await sleep(1500);

    await ensureGoogleContentScript(tab.id);
    const resp = await sendGoogleMessageWithRetry(tab.id, {
      action: "extractDomains",
    });

    const domains = Array.isArray(resp?.domains) ? resp.domains : [];
    const unique = [...new Set(domains.filter(Boolean))];
    return unique.slice(0, 10);
  } finally {
    if (googleActiveTabId) {
      await chrome.tabs.remove(googleActiveTabId).catch(() => { });
      googleActiveTabId = null;
    }
  }
}

async function startGoogleScraping(keywords) {
  if (isGoogleRunning) {
    sendLog("Google scraping is already running!");
    return googleRunPromise || Promise.resolve();
  }

  lastRunType = "google";
  googleQueue = Array.isArray(keywords) ? [...keywords] : [];
  googleTotalCount = googleQueue.length;
  googleCompletedCount = 0;
  isGoogleRunning = true;
  stopRequested = false;
  googleStopRequested = false;
  googleRunStartIndex = googleResults.length;

  googleRunPromise = new Promise((resolve) => {
    googleRunResolve = resolve;
  });

  setStatus("Running Google");
  sendGoogleProgress();
  chrome.runtime
    .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Google Scraping..." })
    .catch(() => { });

  (async () => {
    try {
      while (isGoogleRunning && !googleStopRequested && googleQueue.length > 0) {
        const nextKeyword = googleQueue.shift();
        if (!nextKeyword?.keyword) {
          googleCompletedCount += 1;
          sendGoogleProgress();
          continue;
        }

        const rowNumber = nextKeyword.rowNumber || 0;

        siteStatus[nextKeyword.keyword] = {
          status: "running",
          countryCount: 0,
          type: "Google",
          rowNumber,
        };
        chrome.storage.local.set({ siteStatus });
        broadcastMessage({
          type: "SITE_STATUS",
          site: nextKeyword.keyword,
          status: "running",
          countryCount: 0,
          statusType: "Google",
          rowNumber,
        });

        let domains = [];
        try {
          domains = await performGoogleSearch(nextKeyword);
        } catch (e) {
          domains = [];
          sendLog(`[Google] Error for "${nextKeyword.keyword}": ${e?.message || e}`);
        }

        if (domains.length > 0) {
          domains.forEach((u) => {
            googleResults.push({
              city: nextKeyword.city || "Unknown",
              keyword: nextKeyword.keyword,
              url: u,
            });
          });

          chrome.storage.local.set({ googleData: googleResults });
          broadcastMessage({
            type: "GOOGLE_DATA_UPDATE",
            count: googleResults.length,
          });

          siteStatus[nextKeyword.keyword] = {
            status: "complete",
            countryCount: domains.length,
            type: "Google",
            rowNumber,
          };
        } else {
          siteStatus[nextKeyword.keyword] = {
            status: "error",
            countryCount: 0,
            type: "Google",
            rowNumber,
          };
        }

        chrome.storage.local.set({ siteStatus });
        broadcastMessage({
          type: "SITE_STATUS",
          site: nextKeyword.keyword,
          status: siteStatus[nextKeyword.keyword].status,
          countryCount: siteStatus[nextKeyword.keyword].countryCount,
          statusType: "Google",
          rowNumber,
        });

        googleCompletedCount += 1;
        sendGoogleProgress();

        await sleep(1200);
      }

      if (googleStopRequested || !isGoogleRunning) {
        sendLog("[Google] Stopped by user.");
        setStatus("Stopped");
        sendGoogleProgress();
      } else {
        setStatus("Google Completed");
        sendGoogleProgress();

        const runRows = googleResults.slice(googleRunStartIndex);
        if (runRows.length > 0) {
          await exportGoogleCompetitorsCSV(runRows);
        } else {
          sendLog("No competitor URLs found.");
        }
      }
    } finally {
      isGoogleRunning = false;
      googleStopRequested = false;
      googleActiveTabId = null;

      chrome.runtime
        .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Ready to start" })
        .catch(() => { });

      if (typeof googleRunResolve === "function") {
        googleRunResolve();
      }
      googleRunResolve = null;
      googleRunPromise = null;
    }
  })();

  return googleRunPromise;
}

// ========== STOP FUNCTION ==========
function stopAllProcesses() {
  sendLog("[STOP] Stop button clicked - stopping all processes immediately");
  stopRequested = true;

  // Stop Semrush
  if (isSemrushRunning) {
    isSemrushRunning = false;
    isRunning = false;
    sendLog("[STOP] Semrush scraping stopped.");

    if (semrushActiveTabId) {
      chrome.tabs
        .sendMessage(semrushActiveTabId, { type: "STOP_SCRAPING" })
        .catch(() => { });
    }

    if (semrushActiveTimeout) {
      clearTimeout(semrushActiveTimeout);
      semrushActiveTimeout = null;
      activeTimeout = null;
    }
  }

  // Stop Google
  if (isGoogleRunning) {
    isGoogleRunning = false;
    googleStopRequested = true;
    sendLog("[STOP] Google scraping stopped.");

    if (googleActiveTabId) {
      chrome.tabs.remove(googleActiveTabId).catch(() => { });
      googleActiveTabId = null;
    }

    if (googleActiveTimeout) {
      clearTimeout(googleActiveTimeout);
      googleActiveTimeout = null;
    }
  }

  // Stop Keyword Gap
  if (isKeywordGapRunning) {
    isKeywordGapRunning = false;
    sendLog("[STOP] Keyword Gap scraping stopped.");

    if (keywordGapActiveTabId) {
      chrome.tabs
        .sendMessage(keywordGapActiveTabId, { type: "STOP_SCRAPING" })
        .catch(() => { });
    }

    if (keywordGapActiveTimeout) {
      clearTimeout(keywordGapActiveTimeout);
      keywordGapActiveTimeout = null;
    }
  }

  // Stop Keyword Magic Tool
  if (isKeywordMagicRunning) {
    isKeywordMagicRunning = false;
    sendLog("[STOP] Keyword Magic Tool scraping stopped.");

    if (keywordMagicActiveTabId) {
      chrome.tabs
        .sendMessage(keywordMagicActiveTabId, { type: "STOP_SCRAPING" })
        .catch(() => { });
    }

    if (keywordMagicActiveTimeout) {
      clearTimeout(keywordMagicActiveTimeout);
      keywordMagicActiveTimeout = null;
    }
  }

  setStatus("Stopped");
  if (lastRunType === "google") {
    sendGoogleProgress();
  } else if (lastRunType === "keywordgap") {
    sendKeywordGapProgress();
  } else if (lastRunType === "keywordmagic") {
    sendKeywordMagicProgress();
  } else {
    sendProgress();
  }

  // Reset live status after a brief delay
  setTimeout(() => {
    chrome.runtime
      .sendMessage({ type: "SEMRUSH_STATUS_UPDATE", status: "Ready to start" })
      .catch(() => { });
  }, 500);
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
  // Use Semrush counts
  let completed = semrushCompletedCount;
  let total = semrushTotalCount;
  let percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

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

  // Send total input count for segmented progress bar
  chrome.runtime
    .sendMessage({
      type: "TOTAL_INPUT_COUNT",
      count: total,
    })
    .catch(() => { });

  if (isSemrushRunning) {
    let badgeText = `${completed}/${total}`;
    if (currentSite && countryCount > 0) {
      badgeText = `${countryCount}/${totalCountries}`;
    }
    chrome.action.setBadgeText({ text: badgeText });
    chrome.action.setBadgeBackgroundColor({ color: "#007bff" });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function triggerScrapeInActiveTab(siteObj, retryCount = 0) {
  if (!isSemrushRunning || stopRequested) {
    sendLog(
      `[triggerScrapeInActiveTab] Aborted (isSemrushRunning=${isSemrushRunning}, stopRequested=${stopRequested}).`
    );
    return;
  }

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
  let tab = await chrome.tabs.get(semrushActiveTabId);
  if (isLoginPage(tab.url)) {
    // Check if stop was requested before proceeding with login
    if (stopRequested || !isSemrushRunning) {
      sendLog("Stop requested or scraping not running, skipping auto-login");
      return;
    }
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

  const { settings } = await chrome.storage.local.get("settings");
  const useTopPage = !!settings?.organicTopPageEnabled;

  // Guard: ensure we are on the correct Semrush page for the selected sub-mode.
  tab = await chrome.tabs.get(semrushActiveTabId);
  if (useTopPage) {
    if (!tab.url.includes("analytics/overview")) {
      sendLog(
        `[Top page Guard] Not on Domain Overview. Navigating... (${tab.url})`
      );
      await navigateAndWaitForLoad(
        semrushActiveTabId,
        SEMRUSH_DOMAIN_OVERVIEW_BOOTSTRAP_URL,
        "analytics/overview"
      );
    }
  } else {
    if (!tab.url.includes("analytics/organic/positions")) {
      sendLog(
        `[Organic Guard] Not on Positions page. Navigating to Positions... (${tab.url})`
      );
      await navigateAndWaitForLoad(
        semrushActiveTabId,
        SEMRUSH_ORGANIC_POSITIONS_BOOTSTRAP_URL,
        "analytics/organic/positions"
      );
    }
  }

  const maxRetries = 3;
  sendLog(
    `Scraping in current tab for: ${siteObj.url || siteObj.keyword} (Keyword: ${siteObj.keyword
    }) (City: ${siteObj.city}) (attempt ${retryCount + 1}/${maxRetries + 1})`
  );

  // Reduce chances of duplicate content-script injections (sendMessage can fail during SPA transitions).
  await waitForContentScriptReady(semrushActiveTabId, 6);
  if (!isSemrushRunning || stopRequested) {
    sendLog(
      `[triggerScrapeInActiveTab] Aborting before RUN_SCRAPE (isSemrushRunning=${isSemrushRunning}, stopRequested=${stopRequested}).`
    );
    return;
  }

  // Add safety timeout - if no response in 5 minutes, move to next
  semrushActiveTimeout = setTimeout(() => {
    sendLog(
      `[SAFETY_TIMEOUT] No response for ${siteObj.keyword} after 5 minutes. Moving to next keyword.`
    );
    semrushCompletedCount += 1;
    completedCount = semrushCompletedCount; // legacy
    sendProgress();
    semrushTabRotationDue = true;
    siteStatus[siteObj.keyword] = {
      status: "timeout",
      countryCount: 0,
      totalCountries: semrushCountriesPerSite,
      type: "Semrush",
    };
    chrome.storage.local.set({ siteStatus });
    semrushActiveTimeout = null;
    activeTimeout = null; // legacy
    scheduleStartNextSemrush(2000);
  }, 5 * 60 * 1000); // 5 minutes

  activeTimeout = semrushActiveTimeout; // legacy

  const siteKey = siteObj.url || siteObj.keyword;
  const city = siteObj.city || "Unknown";

  const failSemrushSite = (errorMessage) => {
    // Clear timeout since we're handling the error
    if (semrushActiveTimeout) {
      clearTimeout(semrushActiveTimeout);
      semrushActiveTimeout = null;
      activeTimeout = null; // legacy
    }

    sendLog(`ERROR for ${siteKey} (City: ${city}): ${errorMessage}`);
    sendLog(`Skipping ${siteKey} and moving to next keyword...`);

    semrushCompletedCount += 1;
    completedCount = semrushCompletedCount; // legacy
    sendProgress();
    semrushTabRotationDue = true;

    const rowNum = rowNumberMap[siteKey] || 0;
    siteStatus[siteKey] = {
      status: "error",
      countryCount: 0,
      totalCountries: semrushCountriesPerSite,
      type: "Semrush",
      rowNumber: rowNum,
      errorReason: errorMessage || "Unknown error",
    };
    chrome.storage.local.set({ siteStatus });
    broadcastMessage({
      type: "SITE_STATUS",
      site: siteKey,
      status: "error",
      countryCount: 0,
      totalCountries: semrushCountriesPerSite,
      statusType: "Semrush",
      rowNumber: rowNum,
      errorReason: errorMessage || "Unknown error",
    });

    scheduleStartNextSemrush(3000);
  };

  const sendWithOptionalInject = async (payload) => {
    try {
      return await chrome.tabs.sendMessage(semrushActiveTabId, payload);
    } catch (e) {
      await chrome.scripting.executeScript({
        target: { tabId: semrushActiveTabId },
        files: ["content.js"],
      });
      await sleep(1000);
      return await chrome.tabs.sendMessage(semrushActiveTabId, payload);
    }
  };

  try {
    if (!isSemrushRunning || stopRequested) {
      if (semrushActiveTimeout) {
        clearTimeout(semrushActiveTimeout);
        semrushActiveTimeout = null;
        activeTimeout = null; // legacy
      }
      sendLog("[triggerScrapeInActiveTab] Aborted before sendMessage (Stop/Not running).");
      return;
    }

    if (useTopPage) {
      const overviewResp = await sendWithOptionalInject({
        type: "RUN_TOP_PAGE_OVERVIEW",
        site: siteKey,
        keyword: siteObj.keyword,
        city,
      });

      if (!overviewResp?.success || !overviewResp?.countryName) {
        failSemrushSite(
          overviewResp?.error ||
            "Could not detect top country from Domain Overview"
        );
        return;
      }

      const tabAfterOverview = await chrome.tabs.get(semrushActiveTabId);

      // Always go to Organic Research -> Positions (not Domain Overview's Organic Rankings view).
      // The country will be selected in the Positions UI by the content script.
      const dbFromOverview =
        extractSemrushDbFromUrl(overviewResp.positionsUrl) ||
        String(overviewResp.countryCode2 || "")
          .trim()
          .toLowerCase();
      const targetPositionsUrl = buildOrganicPositionsUrl(
        tabAfterOverview?.url || SEMRUSH_ORGANIC_POSITIONS_BOOTSTRAP_URL,
        siteKey,
        dbFromOverview || "us"
      );

      sendLog(
        `[Top page] Detected top country "${overviewResp.countryName}". Navigating to Organic Rankings (Positions)...`
      );

      await navigateAndWaitForLoad(
        semrushActiveTabId,
        targetPositionsUrl,
        "analytics/organic/positions"
      );

      await waitForContentScriptReady(semrushActiveTabId, 6);
      if (!isSemrushRunning || stopRequested) return;

      await sendWithOptionalInject({
        type: "RUN_TOP_PAGE_POSITIONS",
        site: siteKey,
        keyword: siteObj.keyword,
        city,
        countryName: overviewResp.countryName || "",
      });
    } else {
      await sendWithOptionalInject({
        type: "RUN_SCRAPE",
        site: siteKey,
        keyword: siteObj.keyword,
        city,
      });
    }
  } catch (err) {
    if (retryCount < maxRetries) {
      sendLog(`Retrying scrape for ${siteObj.keyword} in 2 seconds...`);
      await sleep(2000);
      return triggerScrapeInActiveTab(siteObj, retryCount + 1);
    }

    sendLog(
      `Failed to communicate with the SEMrush tab after ${maxRetries + 1
      } attempts. Make sure the correct page is open.`
    );
    failSemrushSite(err?.message || String(err));
  }
}

async function startNext() {
  sendLog(`[startNext] isRunning=${isRunning}, queue.length=${queue.length}`);
  if (!isRunning || stopRequested) {
    // MODIFY THIS LINE
    if (stopRequested) {
      // ADD THESE LINES
      sendLog("[startNext] Stop requested by user.");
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

    // HEADER FORMAT: type, keyword, search_volume, country, position, traffic, url, input
    const header = [
      "type",
      "keyword",
      "search_volume",
      "country",
      "position",
      "traffic",
      "url",
      "input",
    ];
    const lines = [header.join(",")];

    results.forEach((row) => {
      if (!row?.keyword) return;

      const safe = [
        row.type || "semrush", // type
        row.keyword, // keyword
        row.search_volume || row.volume || "N/A", // search_volume
        row.country || "Unknown", // country
        row.position || "N/A", // position
        row.traffic || "N/A", // traffic
        row.url || "N/A", // url
        row.input || row.site || "N/A", // input (formerly exact_url)
      ].map((v) => {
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

    // HEADER FORMAT: type, keyword, search_volume, country, position, traffic, url, input
    const header = [
      "type",
      "keyword",
      "search_volume",
      "country",
      "position",
      "traffic",
      "url",
      "input",
    ];
    const lines = [header.join(",")];

    rows.forEach((r) => {
      if (!r?.keyword) return;
      const safe = [
        r.type || "semrush", // type
        r.keyword, // keyword
        r.search_volume || r.volume || "N/A", // search_volume
        r.country || "Unknown", // country
        r.position || "N/A", // position
        r.traffic || "N/A", // traffic
        r.url || "N/A", // url
        r.input || site || "N/A", // input (formerly exact_url)
      ].map((v) => {
        const s = String(v ?? "").replace(/"/g, '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      });
      lines.push(safe.join(","));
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


chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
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
        const { settings, googleInputs } = await chrome.storage.local.get([
          "settings",
          "googleInputs",
        ]);

        let startRow = 1;
        let endRow = 0;
        if (settings && typeof settings.startRow === "number") {
          startRow = settings.startRow;
        }
        if (settings && typeof settings.endRow === "number" && settings.endRow > 0) {
          endRow = settings.endRow;
        }

        if (startRow <= 1) startRow = 2;
        if (endRow === 1) endRow = 2;

        let keywords = Array.isArray(googleInputs) ? googleInputs : [];
        if (!keywords.length) {
          const response = await fetch(chrome.runtime.getURL("google.csv"));
          const csvText = await response.text();
          keywords = parseGoogleKeywordsFromCsv(csvText);
        }

        if (!keywords.length) {
          sendLog("No keywords found for Google scraping.");
          return;
        }

        keywords = keywords
          .slice(startRow - 2, endRow > 0 ? endRow - 1 : undefined)
          .map((k, idx) => ({ ...k, rowNumber: startRow + idx }));

        await chrome.storage.local.set({ googleInputs: keywords });

        googleCompletedCount = 0;
        googleTotalCount = keywords.length;
        sendGoogleProgress();

        await startGoogleScraping(keywords);
      } catch (error) {
        sendLog(`Error loading keywords for Google scraping: ${error.message}`);
      }
    })();
    return true;
  }

  // ========== START BOTH (GOOGLE THEN SEMRUSH) ==========
  if (msg.type === "START_BOTH") {
    (async () => {
      try {
        const { settings, googleInputs } = await chrome.storage.local.get([
          "settings",
          "googleInputs",
        ]);

        let startRow = 1;
        let endRow = 0;
        if (settings && typeof settings.startRow === "number") {
          startRow = settings.startRow;
        }
        if (settings && typeof settings.endRow === "number" && settings.endRow > 0) {
          endRow = settings.endRow;
        }

        if (startRow <= 1) startRow = 2;
        if (endRow === 1) endRow = 2;

        let keywords = Array.isArray(googleInputs) ? googleInputs : [];
        if (!keywords.length) {
          const response = await fetch(chrome.runtime.getURL("google.csv"));
          const csvText = await response.text();
          keywords = parseGoogleKeywordsFromCsv(csvText);
        }

        keywords = keywords
          .slice(startRow - 2, endRow > 0 ? endRow - 1 : undefined)
          .map((k, idx) => ({ ...k, rowNumber: startRow + idx }));

        await chrome.storage.local.set({ googleInputs: keywords });

        await startGoogleScraping(keywords);

        if (stopRequested) return;

        const mode = settings?.scrapeMode || "organic";
        if (mode === "keywordgap") {
          await startKeywordGapScraping();
        } else if (mode === "keywordmagic") {
          await startKeywordMagicScraping();
        } else {
          await startSemrushScraping(startRow, endRow);
        }
      } catch (error) {
        sendLog(`Error starting both modes: ${error.message}`);
      }
    })();
    return true;
  }

  // ========== START KEYWORD GAP ==========
  if (msg.type === "START_KEYWORD_GAP") {
    (async () => {
      await startKeywordGapScraping();
    })();
    return true;
  }

  // ========== KEYWORD GAP RESULT ==========
  if (msg.type === "KEYWORD_GAP_RESULT") {
    (async () => {
      const { ourUrl, rows, rowNumber } = msg;

      if (Array.isArray(rows)) {
        rows.forEach((r) => {
          keywordGapResults.push({
            keyword: r.keyword,
            volume: r.volume,
            ourUrl: ourUrl,
          });
        });
      }

      chrome.storage.local.set({ keywordGapData: keywordGapResults });
      broadcastMessage({
        type: "DATA_UPDATE",
        count: keywordGapResults.length,
        sample: keywordGapResults.slice(-5),
      });

      // Update status
      const status = rows && rows.length > 0 ? "complete" : "error";
      siteStatus[ourUrl] = {
        status,
        countryCount: rows ? rows.length : 0,
        type: "KeywordGap",
        rowNumber,
      };
      chrome.storage.local.set({ siteStatus });
      broadcastMessage({
        type: "SITE_STATUS",
        site: ourUrl,
        status,
        countryCount: rows ? rows.length : 0,
        statusType: "KeywordGap",
        rowNumber,
      });

      keywordGapCompletedCount += 1;
      sendKeywordGapProgress();
      sendLog(
        `[KEYWORD_GAP_RESULT] Completed for ${ourUrl}. Found ${rows ? rows.length : 0} keywords.`
      );
      setTimeout(() => startNextKeywordGap(), 1000);
    })();
    return true;
  }

  // ========== KEYWORD GAP ERROR ==========
  if (msg.type === "KEYWORD_GAP_ERROR") {
    const { ourUrl, error, rowNumber } = msg;

    if (keywordGapActiveTimeout) {
      clearTimeout(keywordGapActiveTimeout);
      keywordGapActiveTimeout = null;
    }

    sendLog(`Keyword Gap ERROR for ${ourUrl}: ${error}`);

    keywordGapCompletedCount += 1;
    sendKeywordGapProgress();

    siteStatus[ourUrl] = {
      status: "error",
      countryCount: 0,
      type: "KeywordGap",
      rowNumber,
    };
    chrome.storage.local.set({ siteStatus });
    broadcastMessage({
      type: "SITE_STATUS",
      site: ourUrl,
      status: "error",
      countryCount: 0,
      statusType: "KeywordGap",
      rowNumber,
    });

    setTimeout(() => startNextKeywordGap(), 2000);
  }

  // ========== START KEYWORD MAGIC ==========
  if (msg.type === "START_KEYWORD_MAGIC") {
    (async () => {
      await startKeywordMagicScraping();
    })();
    return true;
  }

  // ========== KEYWORD MAGIC COUNTRY PROGRESS ==========
  if (msg.type === "KEYWORD_MAGIC_COUNTRY_PROGRESS") {
    const { keyword, currentCountry, countryIndex, totalCountries, rowNumber } = msg;

    sendLog(`[KeywordMagic] Processing ${keyword} - Country ${countryIndex}/${totalCountries}: ${currentCountry}`);

    // Update site status with country progress
    siteStatus[keyword] = {
      status: "running",
      countryCount: countryIndex,
      totalCountries: totalCountries,
      currentCountry: currentCountry,
      type: "KeywordMagic",
      rowNumber,
    };
    chrome.storage.local.set({ siteStatus });
    broadcastMessage({
      type: "SITE_STATUS",
      site: keyword,
      status: "running",
      countryCount: countryIndex,
      totalCountries: totalCountries,
      currentCountry: currentCountry,
      statusType: "KeywordMagic",
      rowNumber,
    });

    // Update badge to show country progress
    chrome.action.setBadgeText({ text: `${countryIndex}/${totalCountries}` });
    chrome.action.setBadgeBackgroundColor({ color: "#10b981" });

    return true;
  }

  // ========== KEYWORD MAGIC PAGE RESULT (per-page incremental updates) ==========
  if (msg.type === "KEYWORD_MAGIC_PAGE_RESULT") {
    const { keyword, country, pageNum, rows, countryIndex, totalCountries, rowNumber } = msg;

    sendLog(`[KeywordMagic] ${keyword} - ${country} Page ${pageNum}: Found ${rows ? rows.length : 0} keywords (Country ${countryIndex}/${totalCountries})`);

    // Store results immediately for incremental display
    if (Array.isArray(rows)) {
      rows.forEach((r) => {
        keywordMagicResults.push({
          searchKeyword: keyword,
          keyword: r.keyword,
          volume: r.volume,
          country: r.country || country,
        });
      });
    }

    // Persist to storage and update UI immediately
    chrome.storage.local.set({ keywordMagicData: keywordMagicResults });
    broadcastMessage({
      type: "DATA_UPDATE",
      count: keywordMagicResults.length,
      sample: keywordMagicResults.slice(-5),
    });

    // Update site status with current progress
    siteStatus[keyword] = {
      status: "running",
      countryCount: countryIndex,
      totalCountries: totalCountries,
      currentCountry: country,
      currentPage: pageNum,
      keywordCount: keywordMagicResults.filter(r => r.searchKeyword === keyword).length,
      type: "KeywordMagic",
      rowNumber,
    };
    chrome.storage.local.set({ siteStatus });
    broadcastMessage({
      type: "SITE_STATUS",
      site: keyword,
      status: "running",
      countryCount: countryIndex,
      totalCountries: totalCountries,
      currentCountry: country,
      currentPage: pageNum,
      keywordCount: keywordMagicResults.filter(r => r.searchKeyword === keyword).length,
      statusType: "KeywordMagic",
      rowNumber,
    });

    return true;
  }

  // ========== KEYWORD MAGIC COUNTRY COMPLETE (when a country finishes) ==========
  if (msg.type === "KEYWORD_MAGIC_COUNTRY_COMPLETE") {
    const { keyword, country, totalRows, countryIndex, totalCountries, rowNumber } = msg;

    sendLog(`[KeywordMagic] ${keyword} - ${country}: Completed with ${totalRows} keywords (Country ${countryIndex}/${totalCountries})`);

    // Update site status
    siteStatus[keyword] = {
      status: "running",
      countryCount: countryIndex,
      totalCountries: totalCountries,
      currentCountry: country,
      keywordCount: keywordMagicResults.filter(r => r.searchKeyword === keyword).length,
      type: "KeywordMagic",
      rowNumber,
    };
    chrome.storage.local.set({ siteStatus });

    return true;
  }

  // ========== KEYWORD MAGIC COUNTRY RESULT (legacy - kept for compatibility) ==========
  if (msg.type === "KEYWORD_MAGIC_COUNTRY_RESULT") {
    const { keyword, country, rows, countryIndex, totalCountries, rowNumber } = msg;

    sendLog(`[KeywordMagic] ${keyword} - ${country}: Found ${rows ? rows.length : 0} keywords (Country ${countryIndex}/${totalCountries})`);

    // Store partial results with country
    if (Array.isArray(rows)) {
      rows.forEach((r) => {
        keywordMagicResults.push({
          searchKeyword: keyword,
          keyword: r.keyword,
          volume: r.volume,
          country: r.country || country,
        });
      });
    }

    chrome.storage.local.set({ keywordMagicData: keywordMagicResults });
    broadcastMessage({
      type: "DATA_UPDATE",
      count: keywordMagicResults.length,
      sample: keywordMagicResults.slice(-5),
    });

    return true;
  }

  // ========== KEYWORD MAGIC RESULT (Final) ==========
  if (msg.type === "KEYWORD_MAGIC_RESULT") {
    (async () => {
      const { keyword, rows, rowNumber, countriesProcessed } = msg;

      if (keywordMagicActiveTimeout) {
        clearTimeout(keywordMagicActiveTimeout);
        keywordMagicActiveTimeout = null;
      }

      // Note: Results are already stored via KEYWORD_MAGIC_COUNTRY_RESULT messages
      // This is the final completion signal

      chrome.storage.local.set({ keywordMagicData: keywordMagicResults });
      broadcastMessage({
        type: "DATA_UPDATE",
        count: keywordMagicResults.length,
        sample: keywordMagicResults.slice(-5),
      });

      // Update status - use countriesProcessed for count
      const status = rows && rows.length > 0 ? "complete" : "error";
      siteStatus[keyword] = {
        status,
        countryCount: countriesProcessed || 0,
        keywordCount: rows ? rows.length : 0,
        type: "KeywordMagic",
        rowNumber,
      };
      chrome.storage.local.set({ siteStatus });
      broadcastMessage({
        type: "SITE_STATUS",
        site: keyword,
        status,
        countryCount: countriesProcessed || 0,
        keywordCount: rows ? rows.length : 0,
        statusType: "KeywordMagic",
        rowNumber,
      });

      keywordMagicCompletedCount += 1;
      sendKeywordMagicProgress();
      sendLog(
        `[KEYWORD_MAGIC_RESULT] Completed for ${keyword}. Found ${rows ? rows.length : 0} keywords from ${countriesProcessed || 0} countries.`
      );
      setTimeout(() => startNextKeywordMagic(), 300); // Reduced from 1000ms for faster transition
    })();
    return true;
  }

  // ========== KEYWORD MAGIC ERROR ==========
  if (msg.type === "KEYWORD_MAGIC_ERROR") {
    const { keyword, error, rowNumber } = msg;

    if (keywordMagicActiveTimeout) {
      clearTimeout(keywordMagicActiveTimeout);
      keywordMagicActiveTimeout = null;
    }

    sendLog(`Keyword Magic ERROR for ${keyword}: ${error}`);

    keywordMagicCompletedCount += 1;
    sendKeywordMagicProgress();

    siteStatus[keyword] = {
      status: "error",
      countryCount: 0,
      type: "KeywordMagic",
      rowNumber,
    };
    chrome.storage.local.set({ siteStatus });
    broadcastMessage({
      type: "SITE_STATUS",
      site: keyword,
      status: "error",
      countryCount: 0,
      statusType: "KeywordMagic",
      rowNumber,
    });

    setTimeout(() => startNextKeywordMagic(), 500); // Reduced from 2000ms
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
      broadcastMessage({
        type: "DATA_UPDATE",
        count: semrushResults.length,
        sample: sampleData,
      });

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
          totalCountries: semrushCountriesPerSite,
          type: "Semrush",
          rowNumber: rowNum,
        };
        chrome.storage.local.set({ siteStatus });
        broadcastMessage({
          type: "SITE_STATUS",
          site,
          status: currentStatus,
          countryCount: totalCountryCount,
          totalCountries: semrushCountriesPerSite,
          statusType: "Semrush",
          rowNumber: rowNum,
        });
      }

      // Only proceed to next if not partial
      if (!isPartial) {
        semrushCompletedCount += 1;
        completedCount = semrushCompletedCount; // legacy sync
        sendProgress();
        sendLog(
          `[SCRAPE_RESULT] Completed for ${site}. Calling startNextSemrush in 1s...`
        );
        semrushTabRotationDue = true;
        siteResults = [];
        scheduleStartNextSemrush(1000);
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
      totalCountries: semrushCountriesPerSite,
      type: "Semrush",
      rowNumber: rowNum,
    };
    chrome.storage.local.set({ siteStatus });

    sendLog(
      `[SCRAPE_COMPLETE] Setting status to ${finalStatus} for ${site} with ${countryCount} countries`
    );

    broadcastMessage({
      type: "SITE_STATUS",
      site,
      status: finalStatus,
      countryCount: relevantResults.length > 0 ? countryCount : 0,
      totalCountries: semrushCountriesPerSite,
      statusType: "Semrush",
      rowNumber: rowNum,
    });

    semrushCompletedCount += 1;
    completedCount = semrushCompletedCount; // legacy
    sendProgress();
    sendLog(
      `[SCRAPE_COMPLETE] Completed ${semrushCompletedCount}/${semrushTotalCount} keywords. Calling startNextSemrush in 1s...`
    );
    semrushTabRotationDue = true;
    scheduleStartNextSemrush(1000);

    return true;
  }
  if (msg.type === "COUNTRY_PROGRESS") {
    sendProgress(msg.site, msg.countryCount, semrushCountriesPerSite);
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
    const errorReason = String(error || "Unknown error").substring(0, 50);
    siteStatus[site] = { status: "error", countryCount: 0, totalCountries: semrushCountriesPerSite, type: "Semrush", rowNumber: rowNum, errorReason };
    chrome.storage.local.set({ siteStatus });
    broadcastMessage({
      type: "SITE_STATUS",
      site,
      status: "error",
      countryCount: 0,
      totalCountries: semrushCountriesPerSite,
      statusType: "Semrush",
      rowNumber: rowNum,
      errorReason,
    });

    // Wait a bit longer before next to give SEMrush time to recover
    sendLog(
      `[SCRAPE_ERROR] Error for ${site}. Completed ${semrushCompletedCount}/${semrushTotalCount} keywords. Calling startNextSemrush in 3s...`
    );
    semrushTabRotationDue = true;
    scheduleStartNextSemrush(3000);
  }
  if (msg.type === "DOWNLOAD_CSV") {
    (async () => {
      // Download Semrush data if available
      if (semrushResults.length > 0) {
        await exportCSV();
        sendLog(`Downloaded Semrush data: ${semrushResults.length} entries`);
      } else {
        sendLog("No data available to download. Please run scraping first.");
      }
    })();
  }
  if (msg.type === "DOWNLOAD_KEYWORD_GAP_CSV") {
    (async () => {
      // Download Keyword Gap data if available
      if (keywordGapResults.length > 0) {
        await exportKeywordGapCSV();
        sendLog(`Downloaded Keyword Gap data: ${keywordGapResults.length} entries`);
      } else {
        sendLog("No Keyword Gap data available to download. Please run scraping first.");
      }
    })();
  }
  if (msg.type === "DOWNLOAD_KEYWORD_MAGIC_CSV") {
    (async () => {
      // Download Keyword Magic data if available
      if (keywordMagicResults.length > 0) {
        await exportKeywordMagicCSV();
        sendLog(`Downloaded Keyword Magic data: ${keywordMagicResults.length} entries`);
      } else {
        sendLog("No Keyword Magic data available to download. Please run scraping first.");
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
    // Clear all scraped data for all modes
    results = [];
    semrushResults = [];
    keywordGapResults = [];
    keywordMagicResults = [];
    googleResults = [];
    siteStatus = {};
    rowNumberMap = {};
    chrome.storage.local.remove([
      "scrapedData",
      "keywordGapData",
      "keywordMagicData",
      "googleData",
      "siteStatus",
      "rowNumberMap",
    ]);
    broadcastMessage({ type: "DATA_UPDATE", count: 0, sample: [] });
    broadcastMessage({ type: "GOOGLE_DATA_UPDATE", count: 0 });
    broadcastMessage({ type: "SITE_STATUS_CLEAR" });
    sendLog("All scraped data cleared.");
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

  // Check if any scraping process is running (for login control)
  if (msg.type === "CHECK_RUNNING_STATUS") {
    sendResponse({
      isRunning:
        isSemrushRunning ||
        isKeywordGapRunning ||
        isKeywordMagicRunning ||
        isGoogleRunning,
      isSemrushRunning,
      isKeywordGapRunning,
      isKeywordMagicRunning,
      isGoogleRunning,
    });
    return true;
  }

  // ========== UPDATE EXTENSION BADGE ==========
  if (msg.type === "UPDATE_BADGE") {
    const text = msg.text || "";
    const color = msg.color || "#10b981";

    chrome.action.setBadgeText({ text });
    chrome.action.setBadgeBackgroundColor({ color });
    return true;
  }

  // ========== RETRY FAILED ITEMS ==========
  if (msg.type === "RETRY_FAILED_ITEMS") {
    (async () => {
      const rows = msg.rows || [];
      if (rows.length === 0) return;

      const { settings } = await chrome.storage.local.get("settings");
      const mode = settings?.scrapeMode || "organic";

      // Clear error status for items being retried
      for (const row of rows) {
        for (const [site, data] of Object.entries(siteStatus)) {
          if (data.rowNumber === row) {
            delete siteStatus[site];
          }
        }
      }
      await chrome.storage.local.set({ siteStatus });
      broadcastMessage({ type: "SITE_STATUS_CLEAR" });

      // Re-run scraping for the failed items
      if (mode === "organic") {
        // For organic mode, we need to filter the URLs by row number
        const allUrls = settings?.urls || [];
        const filteredUrls = allUrls.filter((_, index) => {
          const rowNum = index + 2; // CSV row = array index + 2
          return rows.includes(rowNum);
        }).map((item, index) => ({
          ...item,
          rowNumber: rows[index]
        }));

        if (filteredUrls.length > 0) {
          // Temporarily override settings with just the failed items
          semrushQueue = filteredUrls;
          semrushTotalCount = filteredUrls.length;
          semrushCompletedCount = 0;
          isSemrushRunning = true;
          stopRequested = false;

          setStatus("Retrying failed items...");
          sendProgress();

          // Process the queue
          await processSemrushQueue();
        }
      }
    })();
    return true;
  }

  // ========== BROADCAST TOTAL INPUT COUNT ==========
  if (msg.type === "GET_TOTAL_INPUT_COUNT") {
    (async () => {
      const { settings, semrushInputs, googleInputs, ourWebsiteUrls, keywordMagicKeywords } =
        await chrome.storage.local.get([
          "settings", "semrushInputs", "googleInputs", "ourWebsiteUrls", "keywordMagicKeywords"
        ]);
      const mode = settings?.scrapeMode || "organic";
      let count = 0;

      if (mode === "keywordgap") {
        count = Array.isArray(ourWebsiteUrls) ? ourWebsiteUrls.length : 0;
      } else if (mode === "keywordmagic") {
        count = Array.isArray(keywordMagicKeywords) ? keywordMagicKeywords.length : 0;
      } else {
        count = Array.isArray(semrushInputs) ? semrushInputs.length : 0;
      }

      sendResponse({ count });
    })();
    return true;
  }

  // Handle auto-start after home page redirect
  if (msg.type === "HOME_REDIRECT_READY") {
    sendLog(
      "Received HOME_REDIRECT_READY (ignored). Scraping only starts when the user presses Start."
    );
    return true;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === semrushActiveTabId) {
    semrushActiveTabId = null;
    activeTabId = null; // legacy
  }
});
