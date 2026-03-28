// DOM Elements
const statusEl = document.getElementById("status");
const clearBtn = document.getElementById("clearBtn");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const progressBar = document.getElementById("progressBar");
const progressCountEl = document.getElementById("progressCount");
const downloadBtn = document.getElementById("downloadBtn");
const clearScrapedBtn = document.getElementById("clearScrapedBtn");
const semrushInputCount = document.getElementById("semrushInputCount");
const semrushDoneCount = document.getElementById("semrushDoneCount");
const semrushStoredCount = document.getElementById("semrushStoredCount");
const semrushErrorCount = document.getElementById("semrushErrorCount");
const googleInputCount = document.getElementById("googleInputCount");
const googleDoneCount = document.getElementById("googleDoneCount");
const googleStoredCount = document.getElementById("googleStoredCount");
const googleErrorCount = document.getElementById("googleErrorCount");
const liveStatusHeader = document.getElementById("liveStatusHeader");
const startRowInput = document.getElementById("startRowInput");
const endRowInput = document.getElementById("endRowInput");
const loadCSVBtn = document.getElementById("loadCSVBtn");
const csvFileInput = document.getElementById("csvFileInput");
const toggleStatusBtn = document.getElementById("toggleStatusBtn");
const statusTableScroll = document.getElementById("statusTableScroll");
const statusTableHeader = document.getElementById("statusTableHeader");
const fetchGoogleBtn = document.getElementById("fetchGoogleBtn");
const startBothBtn = document.getElementById("startBothBtn");

// Segmented Progress Elements
const segmentDone = document.getElementById("segmentDone");
const segmentError = document.getElementById("segmentError");
const segmentPending = document.getElementById("segmentPending");

// Error Log Elements
const errorLogContainer = document.getElementById("errorLogContainer");
const errorLogCount = document.getElementById("errorLogCount");
const errorLogTableBody = document.getElementById("errorLogTableBody");
const errorLogScroll = document.getElementById("errorLogScroll");
const toggleErrorLogBtn = document.getElementById("toggleErrorLogBtn");
const errorLogHeader = document.getElementById("errorLogHeader");
const retryFailedBtn = document.getElementById("retryFailedBtn");

// Notification Elements
const enableNotifications = document.getElementById("enableNotifications");

// Keyword Gap Mode Elements
const scrapeMode = document.getElementById("scrapeMode");
const organicCsvRow = document.getElementById("organicCsvRow");
const keywordGapCsvRow = document.getElementById("keywordGapCsvRow");
const reloadKeywordGapBtn = document.getElementById("reloadKeywordGapBtn");
const ourWebsiteCount = document.getElementById("ourWebsiteCount");
const competitorsCount = document.getElementById("competitorsCount");

// Keyword Magic Tool Mode Elements
const keywordMagicCsvRow = document.getElementById("keywordMagicCsvRow");
const keywordMagicCsvInput = document.getElementById("keywordMagicCsvInput");
const loadKeywordMagicBtn = document.getElementById("loadKeywordMagicBtn");
const keywordMagicCount = document.getElementById("keywordMagicCount");

// Organic Research: Exact Country Elements
const organicExactCountryRow = document.getElementById("organicExactCountryRow");
const organicExactCountryToggle = document.getElementById(
  "organicExactCountryToggle"
);
const organicCountrySelectRow = document.getElementById("organicCountrySelectRow");
const organicExactCountrySelect = document.getElementById("organicExactCountrySelect");

// Organic Research: Top page mode
const organicTopPageRow = document.getElementById("organicTopPageRow");
const organicTopPageToggle = document.getElementById("organicTopPageToggle");

// Organic Research: Tab reset/rotation control
const semrushTabResetDelayRow = document.getElementById("semrushTabResetDelayRow");
const semrushTabResetDelayInput = document.getElementById("semrushTabResetDelayInput");

// Keyword Gap State
let ourWebsiteUrls = [];
let competitorUrls = [];

// Keyword Magic Tool State
let keywordMagicKeywords = [];

// Organic Research country cache (from Semrush UI)
let organicCountriesCache = [];

let siteStatusMap = {};
let semrushErrors = 0;
let semrushDone = 0;
let googleErrors = 0;
let googleDone = 0;
let isCurrentlyRunning = false;

// Error tracking for detailed error log
let errorLog = [];
let totalInputCount = 0;
let isErrorLogVisible = false;
let notificationsEnabled = false;

// Status icons
const STATUS_ICONS = {
  complete: '✅',
  error: '❌',
  running: '⏳',
  pending: '⏸️'
};

// Function to update button visual states
function setBtnState(btn, state) {
  if (!btn) return;
  btn.classList.remove("btn-active");
  btn.classList.remove("btn-inactive");
  if (state === "active") btn.classList.add("btn-active");
  if (state === "inactive") btn.classList.add("btn-inactive");
}

function updateButtonStates(isRunning, activeType = "Semrush") {
  isCurrentlyRunning = isRunning;

  if (isRunning) {
    setBtnState(stopBtn, "normal");

    const type = String(activeType || "").toLowerCase();
    const isGoogle = type.includes("google");
    const isBoth = type.includes("both");

    if (isGoogle) {
      setBtnState(fetchGoogleBtn, "active");
      setBtnState(startBothBtn, "inactive");
      setBtnState(startBtn, "inactive");
    } else if (isBoth) {
      setBtnState(startBothBtn, "active");
      setBtnState(fetchGoogleBtn, "inactive");
      setBtnState(startBtn, "inactive");
    } else {
      setBtnState(startBtn, "active");
      setBtnState(fetchGoogleBtn, "inactive");
      setBtnState(startBothBtn, "inactive");
    }
  } else {
    setBtnState(startBtn, "normal");
    setBtnState(fetchGoogleBtn, "normal");
    setBtnState(startBothBtn, "normal");
    setBtnState(stopBtn, "inactive");
  }
}

function appendLog(message) {
  console.log(message);
}

function setStatus(status) {
  if (statusEl) statusEl.textContent = status;
  chrome.storage.local.set({ status });
}

function updateExtractionStatus() {
  const tbody = document.getElementById("extractionStatusTableBody");
  if (!tbody) return;

  tbody.innerHTML = "";

  if (Object.keys(siteStatusMap).length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML =
      '<td colspan="3" class="empty-state">No links processed yet</td>';
    tbody.appendChild(tr);
    return;
  }

  for (const [site, data] of Object.entries(siteStatusMap)) {
    const tr = document.createElement("tr");
    tr.style.borderBottom = "1px solid #1f2937";

    const typeCell = document.createElement("td");
    const type = data.type || "Semrush";
    typeCell.textContent = type;
    typeCell.style.padding = "8px";
    typeCell.style.fontWeight = "bold";
    typeCell.style.color = "#3b82f6";

    const linkCell = document.createElement("td");
    const rowNumber = data.rowNumber || 0;
    linkCell.textContent = rowNumber > 0 ? `Row ${rowNumber}` : site;
    linkCell.style.padding = "8px";
    linkCell.style.wordBreak = "break-all";
    linkCell.style.maxWidth = "250px";

    const statusCell = document.createElement("td");
    const status = data.status || "N/A";
    const countryCount = data.countryCount || 0;
    const totalCountries = data.totalCountries || (type === "KeywordMagic" ? 10 : 20);

    statusCell.textContent = `${countryCount}/${totalCountries}`;

    statusCell.style.padding = "8px";
    statusCell.style.fontWeight = "600";
    statusCell.style.textAlign = "center";

    if (status === "Complete" || status === "complete") {
      statusCell.style.color = "#22c55e";
    } else if (status === "Error" || status === "error") {
      statusCell.style.color = "#ef4444";
    } else if (status === "Running" || status === "running") {
      statusCell.style.color = "#22d3ee";
    } else {
      statusCell.style.color = "#94a3b8";
    }

    tr.appendChild(typeCell);
    tr.appendChild(linkCell);
    tr.appendChild(statusCell);
    tbody.appendChild(tr);
  }
}

function renderSiteStatusList() {
  const tbody = document.getElementById("extractionStatusTableBody");
  if (!tbody) return;

  const entries = Object.entries(siteStatusMap);
  if (entries.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="empty-state">No links processed yet</td></tr>';
    return;
  }

  tbody.innerHTML = entries
    .map(([site, data]) => {
      const status = data.status || "N/A";
      const type = data.type || "Semrush";
      const countryCount = data.countryCount || 0;
      const totalCountries = data.totalCountries || (type === "KeywordMagic" ? 10 : 20);
      const keywordCount = data.keywordCount || 0;
      const currentCountry = data.currentCountry || "";
      const rowNumber = data.rowNumber || 0;
      const color =
        status === "complete"
          ? "#22c55e"
          : status === "error"
          ? "#ef4444"
          : status === "running"
          ? "#22d3ee"
          : "#94a3b8";
      const typeColor = type === "KeywordMagic" ? "#10b981" : "#3b82f6";

      const displayText = rowNumber > 0 ? `Row ${rowNumber}` : site;

      // Get status icon
      const icon = STATUS_ICONS[status] || STATUS_ICONS.pending;
      const iconClass = `status-icon status-icon-${status}`;

      // For KeywordMagic show country progress + keyword count if complete
      let statusText;
      if (type === "KeywordMagic") {
        if (status === "complete") {
          statusText = `${countryCount}/${totalCountries} (${keywordCount} kw)`;
        } else if (status === "running" && currentCountry) {
          statusText = `${countryCount}/${totalCountries} - ${currentCountry}`;
        } else {
          statusText = `${countryCount}/${totalCountries}`;
        }
      } else {
        statusText = `${countryCount}/${totalCountries}`;
      }

      return `
      <tr style="border-bottom:1px solid #1f2937;">
        <td style="padding:8px; color:${typeColor}; font-weight:bold;"><span class="${iconClass}">${icon}</span> ${type}</td>
        <td style="padding:8px; word-break:break-all; max-width:250px;">${displayText}</td>
        <td style="padding:8px; text-align:center; color:${color}; font-weight:600;">${statusText}</td>
      </tr>
    `;
    })
    .join("");
}

function updateDataPreview(count, sample) {
  console.log(`Data updated: ${count} records`);
  if (sample && sample.length > 0) {
    console.log("Sample data:", sample);
  }
}

function updateStorageCount() {
  chrome.storage.local.get(["scrapedData", "keywordGapData", "keywordMagicData", "googleData", "settings"], (data) => {
    const currentMode = data.settings?.scrapeMode || "organic";
    let storedCount = 0;

    if (currentMode === "keywordgap") {
      storedCount = Array.isArray(data.keywordGapData) ? data.keywordGapData.length : 0;
    } else if (currentMode === "keywordmagic") {
      storedCount = Array.isArray(data.keywordMagicData) ? data.keywordMagicData.length : 0;
    } else {
      storedCount = Array.isArray(data.scrapedData) ? data.scrapedData.length : 0;
    }

    if (semrushStoredCount) semrushStoredCount.textContent = storedCount;

    const googleCount = Array.isArray(data.googleData) ? data.googleData.length : 0;
    if (googleStoredCount) googleStoredCount.textContent = googleCount;
  });
}

function updateInputCounts() {
  chrome.storage.local.get(["semrushInputs", "ourWebsiteUrls", "keywordMagicKeywords", "googleInputs", "settings"], (data) => {
    const currentMode = data.settings?.scrapeMode || "organic";
    let inputCount = 0;

    if (currentMode === "keywordgap") {
      inputCount = Array.isArray(data.ourWebsiteUrls) ? data.ourWebsiteUrls.length : 0;
    } else if (currentMode === "keywordmagic") {
      inputCount = Array.isArray(data.keywordMagicKeywords) ? data.keywordMagicKeywords.length : 0;
    } else {
      inputCount = Array.isArray(data.semrushInputs) ? data.semrushInputs.length : 0;
    }

    if (semrushInputCount) semrushInputCount.textContent = inputCount;

    const googleCount = Array.isArray(data.googleInputs) ? data.googleInputs.length : 0;
    if (googleInputCount) googleInputCount.textContent = googleCount;
  });
}

function updateErrorCounts() {
  if (semrushErrorCount) semrushErrorCount.textContent = semrushErrors;
  if (googleErrorCount) googleErrorCount.textContent = googleErrors;
}

function updateDoneCounts() {
  if (semrushDoneCount) semrushDoneCount.textContent = semrushDone;
  if (googleDoneCount) googleDoneCount.textContent = googleDone;
}

// Update the segmented progress bar
function updateSegmentedProgressBar() {
  if (!segmentDone || !segmentError || !segmentPending) return;

  const total = totalInputCount || Object.keys(siteStatusMap).length || 1;
  const done = semrushDone + googleDone;
  const errors = semrushErrors + googleErrors;
  const pending = Math.max(0, total - done - errors);

  const donePercent = (done / total) * 100;
  const errorPercent = (errors / total) * 100;
  const pendingPercent = (pending / total) * 100;

  segmentDone.style.width = `${donePercent}%`;
  segmentError.style.width = `${errorPercent}%`;
  segmentPending.style.width = `${pendingPercent}%`;
}

// Update error log display
function updateErrorLog() {
  if (!errorLogContainer || !errorLogTableBody || !errorLogCount) return;

  // Filter error items from siteStatusMap
  const errors = Object.entries(siteStatusMap)
    .filter(([_, data]) => data.status === 'error')
    .map(([site, data]) => ({
      site,
      rowNumber: data.rowNumber || 0,
      reason: data.errorReason || 'Unknown error',
      type: data.type || 'Semrush'
    }));

  errorLog = errors;
  errorLogCount.textContent = errors.length;

  // Show/hide error log container based on whether there are errors
  if (errors.length > 0) {
    errorLogContainer.style.display = 'block';

    errorLogTableBody.innerHTML = errors.map(err => `
      <tr>
        <td style="padding:8px; text-align:center; font-weight:600;">${err.rowNumber > 0 ? err.rowNumber : '-'}</td>
        <td style="padding:8px; word-break:break-all; max-width:200px;" title="${err.site}">${err.rowNumber > 0 ? 'Row ' + err.rowNumber : err.site.substring(0, 40)}...</td>
        <td style="padding:8px; color:var(--danger); font-size:11px;">${err.reason}</td>
      </tr>
    `).join('');
  } else {
    errorLogContainer.style.display = 'none';
  }
}

// Show desktop notification
function showNotification(title, message, isError = false) {
  if (!notificationsEnabled) return;

  // Check if notifications are supported and permitted
  if (!("Notification" in window)) return;

  if (Notification.permission === "granted") {
    new Notification(title, {
      body: message,
      icon: isError ? undefined : undefined,
      silent: false
    });
  } else if (Notification.permission !== "denied") {
    Notification.requestPermission().then(permission => {
      if (permission === "granted") {
        new Notification(title, {
          body: message,
          silent: false
        });
      }
    });
  }

  // Also play a sound
  playNotificationSound(isError);
}

// Play notification sound
function playNotificationSound(isError = false) {
  if (!notificationsEnabled) return;

  try {
    // Create audio context for notification sound
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    // Different sound for error vs success
    oscillator.frequency.value = isError ? 300 : 800;
    oscillator.type = 'sine';

    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.5);

    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.5);
  } catch (e) {
    console.log('Could not play notification sound:', e);
  }
}

// Update extension badge
function updateExtensionBadge() {
  const total = totalInputCount || Object.keys(siteStatusMap).length;
  const done = semrushDone + googleDone;
  const errors = semrushErrors + googleErrors;

  if (total === 0) {
    chrome.runtime.sendMessage({ type: "UPDATE_BADGE", text: "", color: "#10b981" });
    return;
  }

  if (errors > 0 && !isCurrentlyRunning) {
    // Show error count in red when stopped with errors
    chrome.runtime.sendMessage({ type: "UPDATE_BADGE", text: String(errors), color: "#ef4444" });
  } else if (isCurrentlyRunning) {
    // Show progress while running
    chrome.runtime.sendMessage({ type: "UPDATE_BADGE", text: `${done}/${total}`, color: "#3b82f6" });
  } else if (done === total && total > 0) {
    // Show checkmark when complete
    chrome.runtime.sendMessage({ type: "UPDATE_BADGE", text: "✓", color: "#10b981" });
  } else {
    chrome.runtime.sendMessage({ type: "UPDATE_BADGE", text: "", color: "#10b981" });
  }
}

// Function to load Keyword Magic keywords from keyword_magic_input.csv
async function loadKeywordMagicFromCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("keyword_magic_input.csv"));
    const csvText = await response.text();

    const lines = csvText.split("\n").filter((line) => line.trim());
    if (lines.length === 0) {
      console.log("[KeywordMagic] CSV file is empty");
      keywordMagicKeywords = [];
      if (keywordMagicCount) keywordMagicCount.textContent = "0";
      await chrome.storage.local.set({ keywordMagicKeywords: [] });
      return;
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

    // Update state and storage
    keywordMagicKeywords = keywords;
    if (keywordMagicCount) keywordMagicCount.textContent = keywords.length;
    await chrome.storage.local.set({ keywordMagicKeywords: keywords });

    updateInputCounts();
  } catch (error) {
    console.error("[KeywordMagic] Error loading keywords from CSV:", error);
    keywordMagicKeywords = [];
    if (keywordMagicCount) keywordMagicCount.textContent = "0";
  }
}

// Function to load Keyword Gap data from Keyword Gap.csv
async function loadKeywordGapFromCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("Keyword Gap.csv"));
    const csvText = await response.text();

    const lines = csvText.split("\n").filter((line) => line.trim());
    if (lines.length === 0) {
      console.log("[KeywordGap] CSV file is empty");
      ourWebsiteUrls = [];
      competitorUrls = [];
      if (ourWebsiteCount) ourWebsiteCount.textContent = "0";
      if (competitorsCount) competitorsCount.textContent = "0";
      await chrome.storage.local.set({ ourWebsiteUrls: [], competitorUrls: [] });
      return;
    }

    const header = lines[0].split(",").map((h) => h.trim().toLowerCase());

    // Find column indices for our_url and Competitors_url
    const ourUrlIdx = header.findIndex(
      (h) => h === "our_url" || h === "our url" || h === "oururl"
    );
    const compUrlIdx = header.findIndex(
      (h) => h === "competitors_url" || h === "competitors url" || h === "competitorsurl" || h === "competitor_url" || h === "competitor url"
    );

    if (ourUrlIdx === -1 && compUrlIdx === -1) {
      console.log("[KeywordGap] No valid columns found in Keyword Gap.csv");
      return;
    }

    const ourUrls = [];
    const compUrls = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));

      // Extract our_url (only non-empty values)
      if (ourUrlIdx !== -1) {
        const ourUrl = parts[ourUrlIdx];
        if (ourUrl && ourUrl.startsWith("http") && !ourUrls.includes(ourUrl)) {
          ourUrls.push(ourUrl);
        }
      }

      // Extract Competitors_url (only non-empty values)
      if (compUrlIdx !== -1) {
        const compUrl = parts[compUrlIdx];
        if (compUrl && compUrl.startsWith("http")) {
          compUrls.push(compUrl);
        }
      }
    }

    console.log(`[KeywordGap] Loaded ${ourUrls.length} our URLs and ${compUrls.length} competitor URLs from Keyword Gap.csv`);

    // Update state and storage
    ourWebsiteUrls = ourUrls;
    competitorUrls = compUrls;
    if (ourWebsiteCount) ourWebsiteCount.textContent = ourUrls.length;
    if (competitorsCount) competitorsCount.textContent = compUrls.length;
    await chrome.storage.local.set({ ourWebsiteUrls: ourUrls, competitorUrls: compUrls });

    updateInputCounts();
  } catch (error) {
    console.error("[KeywordGap] Error loading from Keyword Gap.csv:", error);
    ourWebsiteUrls = [];
    competitorUrls = [];
    if (ourWebsiteCount) ourWebsiteCount.textContent = "0";
    if (competitorsCount) competitorsCount.textContent = "0";
  }
}

// Function to load Semrush URLs from semrush.csv
async function loadSemrushUrlsFromCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("semrush.csv"));
    const csvText = await response.text();
    const urls = parseSemrushCsv(csvText);

    if (urls.length > 0) {
      await chrome.storage.local.set({ semrushInputs: urls });
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({ settings: { ...settings, urls } });
      console.log(`Loaded ${urls.length} URLs from semrush.csv`);
    } else {
      await chrome.storage.local.set({ semrushInputs: [] });
    }
    updateInputCounts();
  } catch (error) {
    console.error("Error loading URLs from semrush.csv:", error);
    await chrome.storage.local.set({ semrushInputs: [] });
    updateInputCounts();
  }
}

// Function to load Google keywords from google.csv
async function loadGoogleUrlsFromCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("google.csv"));
    const csvText = await response.text();
    const keywords = parseGoogleKeywordsFromCsv(csvText);

    await chrome.storage.local.set({ googleInputs: keywords });
    updateInputCounts();
  } catch (error) {
    console.error("Error loading keywords from google.csv:", error);
    await chrome.storage.local.set({ googleInputs: [] });
    updateInputCounts();
  }
}


// Extract keywords from CSV text
// Extract keywords from CSV text
function parseSemrushCsv(csvText) {
  const lines = csvText.split("\n").filter((line) => line.trim());
  const header = lines[0].split(",").map((h) => h.trim());

  // Look for "urls" column (for keyword) and "competitors urls" column (for actual URL)
  const urlsIdx = header.findIndex(
    (h) => h.toLowerCase() === "url" || h.toLowerCase() === "urls"
  );
  const competitorsIdx = header.findIndex(
    (h) =>
      h.toLowerCase() === "competitors urls" ||
      h.toLowerCase() === "competitor urls"
  );

  if (competitorsIdx === -1) {
    console.log('No "competitors urls" column found in semrush.csv file.');
    return [];
  }

  const keywords = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === ",") continue;

    const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    const keyword = urlsIdx !== -1 ? parts[urlsIdx] : "";
    const competitorUrl = parts[competitorsIdx];

    if (competitorUrl && competitorUrl !== "competitors urls") {
      let city = "Unknown";

      // Extract city from keyword if available
      if (keyword) {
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
      }

      keywords.push({
        city,
        keyword: keyword || competitorUrl,
        url: competitorUrl,
      });
    }
  }
  return keywords;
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
    console.log('No "url" or "urls" column found in google.csv file.');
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


// Message listener for background script updates
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "LOG") appendLog(msg.message);
  if (msg.type === "STATUS") {
    setStatus(msg.status);
    // Update button states based on status
    const statusText = String(msg.status || "");
    const stoppedStatuses = [
      "Stopped",
      "Completed",
      "Semrush Completed",
      "Keyword Gap Completed",
      "Keyword Magic Tool Completed",
      "Google Completed",
      "Idle",
    ];

    const isStopped = stoppedStatuses.some((s) => statusText.includes(s));
    if (isStopped) {
      updateButtonStates(false);
      updateExtensionBadge();

      // Show notification on completion
      if (statusText.includes("Completed")) {
        const totalErrors = semrushErrors + googleErrors;
        const totalDone = semrushDone + googleDone;
        if (totalErrors > 0) {
          showNotification(
            "Scraping Complete with Errors",
            `Done: ${totalDone}, Errors: ${totalErrors}`,
            true
          );
        } else {
          showNotification(
            "Scraping Complete!",
            `Successfully processed ${totalDone} items`,
            false
          );
        }
      }
    } else {
      const lower = statusText.toLowerCase();
      const isRunning =
        lower.includes("running") ||
        lower.includes("starting") ||
        lower.includes("scraping");
      if (isRunning) {
        const activeType = lower.includes("google")
          ? "Google"
          : lower.includes("both")
            ? "Both"
            : "Semrush";
        updateButtonStates(true, activeType);
      }
    }
  }
  if (msg.type === "GOOGLE_DATA_UPDATE") {
    if (googleStoredCount) googleStoredCount.textContent = msg.count || 0;
  }
  if (msg.type === "DATA_UPDATE") {
    updateDataPreview(msg.count, msg.sample);
    updateStorageCount();
  }
  if (msg.type === "SEMRUSH_STATUS_UPDATE") {
    if (liveStatusHeader)
      liveStatusHeader.textContent = msg.status || "Live Status";
  }
  if (msg.type === "PROGRESS") {
    const completed =
      typeof msg.completed === "number" && Number.isFinite(msg.completed)
        ? msg.completed
        : 0;
    const total =
      typeof msg.total === "number" && Number.isFinite(msg.total) ? msg.total : 0;

    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
    if (progressBar) {
      progressBar.style.width = pct + "%";
      progressBar.textContent = pct + "%";
    }

    if (progressCountEl) progressCountEl.textContent = `${completed}/${total}`;
  }
  if (msg.type === "DATA_UPDATE") {
    updateDataPreview(msg.count, msg.sample);
    updateStorageCount();
  }
  if (msg.type === "SITE_STATUS") {
    siteStatusMap[msg.site] = {
      status: msg.status,
      countryCount: msg.countryCount,
      totalCountries: msg.totalCountries || (msg.statusType === "KeywordMagic" ? 10 : 20),
      currentCountry: msg.currentCountry || "",
      keywordCount: msg.keywordCount || 0,
      type: msg.statusType || "Semrush",
      rowNumber: msg.rowNumber || 0,
      errorReason: msg.errorReason || "",
    };

    // Count errors and done
    semrushErrors = 0;
    googleErrors = 0;
    semrushDone = 0;
    googleDone = 0;
    Object.values(siteStatusMap).forEach((data) => {
      if (data.status === "error") {
        if (String(data.type || "").toLowerCase() === "google") {
          googleErrors++;
        } else {
          semrushErrors++;
        }
      } else if (data.status === "complete") {
        if (String(data.type || "").toLowerCase() === "google") {
          googleDone++;
        } else {
          semrushDone++;
        }
      }
    });
    updateErrorCounts();
    updateDoneCounts();
    renderSiteStatusList();
    updateSegmentedProgressBar();
    updateErrorLog();
    updateExtensionBadge();
  }
  if (msg.type === "SITE_STATUS_CLEAR") {
    siteStatusMap = {};
    semrushErrors = 0;
    googleErrors = 0;
    semrushDone = 0;
    googleDone = 0;
    errorLog = [];
    updateErrorCounts();
    updateDoneCounts();
    renderSiteStatusList();
    updateSegmentedProgressBar();
    updateErrorLog();
    updateExtensionBadge();
  }
  if (msg.type === "TOTAL_INPUT_COUNT") {
    totalInputCount = msg.count || 0;
    updateSegmentedProgressBar();
  }
  if (msg.type === "CLEAR_SCRAPED_DATA") {
    updateStorageCount();
  }
});

// Storage change listener
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.uiState || changes.settings)) {
    updateInputCounts();
  }
});

function setOrganicControlsVisibility(mode) {
  const isOrganic = mode === "organic";
  if (organicExactCountryRow) {
    organicExactCountryRow.style.display = isOrganic ? "flex" : "none";
  }
  if (organicTopPageRow) {
    organicTopPageRow.style.display = isOrganic ? "flex" : "none";
  }
  if (semrushTabResetDelayRow) {
    semrushTabResetDelayRow.style.display = isOrganic ? "flex" : "none";
  }
  if (!isOrganic && organicCountrySelectRow) {
    organicCountrySelectRow.style.display = "none";
  }
}

function applyOrganicTopPageUiState(isTopPageEnabled, mode) {
  const isOrganic = (mode || (scrapeMode?.value || "organic")) === "organic";
  const enabled = !!isTopPageEnabled && isOrganic;

  if (organicExactCountryToggle) {
    organicExactCountryToggle.disabled = enabled;
    if (enabled) organicExactCountryToggle.checked = false;
  }
  if (organicExactCountrySelect) {
    organicExactCountrySelect.disabled = enabled || organicExactCountrySelect.disabled;
  }
  if (enabled) {
    setOrganicCountrySelectVisibility(false);
  } else {
    // Restore visibility based on the exact-country toggle state
    setOrganicCountrySelectVisibility(!!organicExactCountryToggle?.checked && isOrganic);
  }
}

function setOrganicCountrySelectVisibility(visible) {
  if (!organicCountrySelectRow) return;
  organicCountrySelectRow.style.display = visible ? "flex" : "none";
}

function populateOrganicCountrySelect(countries, selectedName) {
  if (!organicExactCountrySelect) return;
  organicExactCountrySelect.innerHTML = "";

  if (!Array.isArray(countries) || countries.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Open Semrush tab to load countries";
    organicExactCountrySelect.appendChild(opt);
    organicExactCountrySelect.disabled = true;
    return;
  }

  organicExactCountrySelect.disabled = false;

  countries.forEach((c) => {
    const name = typeof c === "string" ? c : c?.name;
    if (!name) return;
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    organicExactCountrySelect.appendChild(opt);
  });

  if (selectedName) {
    organicExactCountrySelect.value = selectedName;
  } else if (organicExactCountrySelect.options.length > 0) {
    organicExactCountrySelect.selectedIndex = 0;
  }
}

async function loadOrganicCountriesCache(selectedName) {
  const { organicCountriesCache: cache } = await chrome.storage.local.get([
    "organicCountriesCache",
  ]);
  organicCountriesCache = Array.isArray(cache) ? cache : [];
  populateOrganicCountrySelect(organicCountriesCache, selectedName);
}

async function refreshOrganicCountriesFromActiveTab(selectedName) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return false;

    const resp = await chrome.tabs.sendMessage(tab.id, { type: "GET_COUNTRY_LIST" });
    if (!resp?.success || !Array.isArray(resp.countries) || resp.countries.length === 0) {
      return false;
    }

    const normalized = resp.countries
      .map((c) => (typeof c === "string" ? { name: c } : c))
      .filter((c) => c?.name)
      .map((c) => ({ name: c.name }));

    organicCountriesCache = normalized;
    await chrome.storage.local.set({ organicCountriesCache: normalized });
    populateOrganicCountrySelect(organicCountriesCache, selectedName);
    return true;
  } catch (e) {
    return false;
  }
}

// Initialize
(async function init() {
  await loadSemrushUrlsFromCsv();

  // Always load Keyword Magic keywords from CSV on init
  await loadKeywordMagicFromCsv();

  // Always load Keyword Gap data from CSV on init
  await loadKeywordGapFromCsv();

  // Always load Google keywords from CSV on init
  await loadGoogleUrlsFromCsv();

  // Check if scraping is currently running and update button states
  try {
    const response = await chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" });
    if (response) {
      const isRunning =
        response.isSemrushRunning ||
        response.isKeywordGapRunning ||
        response.isKeywordMagicRunning ||
        response.isGoogleRunning;
      if (!isRunning) {
        updateButtonStates(false);
      } else if (response.isGoogleRunning) {
        updateButtonStates(true, "Google");
      } else {
        updateButtonStates(true, "Semrush");
      }
    }
  } catch (e) {
    // If background script not available, default to stopped state
    updateButtonStates(false);
  }

  const { settings, scrapedData, log, status, siteStatus, ourWebsiteUrls: savedOurUrls, competitorUrls: savedCompUrls, keywordMagicKeywords: savedMagicKeywords } =
    await chrome.storage.local.get([
      "settings",
      "scrapedData",
      "log",
      "status",
      "siteStatus",
      "ourWebsiteUrls",
      "competitorUrls",
      "keywordMagicKeywords",
    ]);

  // Restore scrape mode
  if (settings?.scrapeMode && scrapeMode) {
    scrapeMode.value = settings.scrapeMode;
    if (settings.scrapeMode === "keywordgap") {
      organicCsvRow.style.display = "none";
      keywordGapCsvRow.style.display = "flex";
      keywordMagicCsvRow.style.display = "none";
    } else if (settings.scrapeMode === "keywordmagic") {
      organicCsvRow.style.display = "none";
      keywordGapCsvRow.style.display = "none";
      keywordMagicCsvRow.style.display = "flex";
    }
  }

  const currentMode = settings?.scrapeMode || "organic";
  setOrganicControlsVisibility(currentMode);

  // Restore Organic Research top-page settings
  if (organicTopPageToggle) {
    organicTopPageToggle.checked = !!settings?.organicTopPageEnabled;
  }
  applyOrganicTopPageUiState(!!settings?.organicTopPageEnabled, currentMode);

  // Restore Organic Research exact-country settings
  if (organicExactCountryToggle) {
    // If top-page is enabled, force exact-country off in the UI (top-page takes precedence)
    organicExactCountryToggle.checked =
      !settings?.organicTopPageEnabled && !!settings?.organicExactCountryEnabled;
  }
  setOrganicCountrySelectVisibility(
    !settings?.organicTopPageEnabled &&
      !!settings?.organicExactCountryEnabled &&
      currentMode === "organic"
  );
  await loadOrganicCountriesCache(settings?.organicExactCountryName);
  if (
    !settings?.organicTopPageEnabled &&
    settings?.organicExactCountryEnabled &&
    currentMode === "organic"
  ) {
    await refreshOrganicCountriesFromActiveTab(settings?.organicExactCountryName);
  }

  // Restore keyword gap URL counts
  if (savedOurUrls) {
    ourWebsiteUrls = savedOurUrls;
    if (ourWebsiteCount) ourWebsiteCount.textContent = savedOurUrls.length;
  }
  if (savedCompUrls) {
    competitorUrls = savedCompUrls;
    if (competitorsCount) competitorsCount.textContent = savedCompUrls.length;
  }

  // Restore keyword magic keywords count
  if (savedMagicKeywords) {
    keywordMagicKeywords = savedMagicKeywords;
    if (keywordMagicCount) keywordMagicCount.textContent = savedMagicKeywords.length;
  }

  // Initialize start row input
  if (startRowInput) {
    if (settings && typeof settings.startRow === "number") {
      // Auto-adjust display: if saved value is 0 or 1, show as 2
      let displayStartRow = settings.startRow <= 1 ? 2 : settings.startRow;
      startRowInput.value = displayStartRow;
    } else {
      // If no saved settings, ensure default is 2
      startRowInput.value = 2;
      // Save default to settings
      await chrome.storage.local.set({
        settings: { ...settings, startRow: 2 },
      });
    }
  }

  // Initialize end row input
  if (endRowInput) {
    if (settings && typeof settings.endRow === "number" && settings.endRow > 0) {
      // Auto-adjust display: if saved value is 1, show as 2
      let displayEndRow = settings.endRow === 1 ? 2 : settings.endRow;
      endRowInput.value = displayEndRow;
    }
    // If no saved endRow or endRow is 0, leave it empty (means "All")
  }

  // Initialize Semrush tab reset delay (Organic mode only)
  if (semrushTabResetDelayInput) {
    const v = settings?.semrushTabResetDelaySec;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      semrushTabResetDelayInput.value = String(v);
    } else {
      semrushTabResetDelayInput.value = "";
    }
  }
  if (log) {
    console.log(log);
  }
  if (status && statusEl) statusEl.textContent = status;
  if (siteStatus) {
    siteStatusMap = siteStatus;
    renderSiteStatusList();
  }

  const scrapedCountVal = Array.isArray(scrapedData) ? scrapedData.length : 0;

  // Set initial counts
  if (semrushStoredCount) semrushStoredCount.textContent = scrapedCountVal;

  // Initialize live status header
  if (liveStatusHeader) liveStatusHeader.textContent = "Ready to start";

  updateStorageCount();
  updateInputCounts();
  updateErrorCounts();
  updateDoneCounts();
})();

// Mode Selection Event Listener
scrapeMode?.addEventListener("change", async (e) => {
  const mode = e.target.value;

  // Toggle visibility of CSV load sections
  organicCsvRow.style.display = "none";
  keywordGapCsvRow.style.display = "none";
  keywordMagicCsvRow.style.display = "none";

  if (mode === "organic") {
    organicCsvRow.style.display = "flex";
  } else if (mode === "keywordgap") {
    keywordGapCsvRow.style.display = "flex";
    // Reload data from CSV when switching to Keyword Gap mode
    await loadKeywordGapFromCsv();
  } else if (mode === "keywordmagic") {
    keywordMagicCsvRow.style.display = "flex";
    // Reload keywords from CSV when switching to Keyword Magic mode
    await loadKeywordMagicFromCsv();
  }

  setOrganicControlsVisibility(mode);
  if (mode === "organic") {
    const { settings } = await chrome.storage.local.get("settings");
    applyOrganicTopPageUiState(!!settings?.organicTopPageEnabled, mode);
    setOrganicCountrySelectVisibility(
      !settings?.organicTopPageEnabled && !!settings?.organicExactCountryEnabled
    );
    if (!settings?.organicTopPageEnabled && settings?.organicExactCountryEnabled) {
      await loadOrganicCountriesCache(settings?.organicExactCountryName);
      await refreshOrganicCountriesFromActiveTab(settings?.organicExactCountryName);
    }
  }

  // Save mode to storage
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, scrapeMode: mode },
  });

  // Update counts to reflect the new mode
  updateInputCounts();
  updateStorageCount();
  updateErrorCounts();
  updateDoneCounts();
});

organicTopPageToggle?.addEventListener("change", async (e) => {
  const enabled = !!e.target.checked;
  const { settings } = await chrome.storage.local.get("settings");

  const nextSettings = {
    ...(settings || {}),
    organicTopPageEnabled: enabled,
  };

  // Top page mode takes precedence over exact-country selection
  if (enabled) {
    nextSettings.organicExactCountryEnabled = false;
    nextSettings.organicExactCountryName = "";
  }

  await chrome.storage.local.set({ settings: nextSettings });

  applyOrganicTopPageUiState(enabled, scrapeMode?.value || "organic");
});

organicExactCountryToggle?.addEventListener("change", async (e) => {
  const enabled = !!e.target.checked;
  const { settings } = await chrome.storage.local.get("settings");
  const nextSettings = {
    ...settings,
    organicExactCountryEnabled: enabled,
  };
  if (!enabled) {
    nextSettings.organicExactCountryName = "";
  }
  await chrome.storage.local.set({ settings: nextSettings });

  setOrganicCountrySelectVisibility(enabled && (scrapeMode?.value || "organic") === "organic");
  if (enabled) {
    await loadOrganicCountriesCache(nextSettings.organicExactCountryName);
    await refreshOrganicCountriesFromActiveTab(nextSettings.organicExactCountryName);
  }
});

organicExactCountrySelect?.addEventListener("change", async (e) => {
  const selectedName = e.target.value || "";
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, organicExactCountryName: selectedName },
  });
});

semrushTabResetDelayInput?.addEventListener("blur", async () => {
  const raw = (semrushTabResetDelayInput.value || "").trim();
  const { settings } = await chrome.storage.local.get("settings");
  const nextSettings = { ...(settings || {}) };

  if (!raw) {
    delete nextSettings.semrushTabResetDelaySec;
    semrushTabResetDelayInput.value = "";
  } else {
    let v = parseFloat(raw);
    if (!Number.isFinite(v) || v < 0) v = 0;
    v = Math.round(v); // seconds
    nextSettings.semrushTabResetDelaySec = v;
    semrushTabResetDelayInput.value = String(v);
  }

  await chrome.storage.local.set({ settings: nextSettings });
});

// Parse URL-only CSV (for Keyword Gap mode)
function parseUrlCsv(csvText) {
  const lines = csvText.split("\n").filter((line) => line.trim());
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());

  // Look for "url" or "urls" column
  const urlIdx = header.findIndex(
    (h) => h === "url" || h === "urls" || h === "competitors urls" || h === "competitor urls"
  );

  if (urlIdx === -1) {
    console.log('No URL column found in CSV');
    return [];
  }

  const urls = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const parts = line.split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    const url = parts[urlIdx];

    if (url && url.startsWith("http")) {
      urls.push(url);
    }
  }
  return urls;
}

// Keyword Gap CSV Reload Button Event Listener
reloadKeywordGapBtn?.addEventListener("click", async () => {
  await loadKeywordGapFromCsv();
  console.log("[KeywordGap] Reloaded Keyword Gap.csv");
});

// Keyword Magic Tool CSV Loading Event Listeners
loadKeywordMagicBtn?.addEventListener("click", () => {
  keywordMagicCsvInput?.click();
});

// Parse keywords CSV for Keyword Magic Tool
function parseKeywordsCsv(csvText) {
  const lines = csvText.split("\n").filter((line) => line.trim());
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
  return keywords;
}

keywordMagicCsvInput?.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (event) => {
    const csvText = event.target.result;
    keywordMagicKeywords = parseKeywordsCsv(csvText);
    keywordMagicCount.textContent = keywordMagicKeywords.length;

    // Save to storage
    await chrome.storage.local.set({ keywordMagicKeywords });
    console.log(`Loaded ${keywordMagicKeywords.length} keywords for Magic Tool`);
  };
  reader.readAsText(file);
});

// Event Listeners
// Start Semrush Only
startBtn?.addEventListener("click", async () => {
  const { settings } = await chrome.storage.local.get("settings");
  const mode = settings?.scrapeMode || "organic";

  // Update button states to show running
  updateButtonStates(true);

  if (mode === "keywordgap") {
    // Keyword Gap mode
    setStatus("Loading Keyword Gap.csv...");

    // Always reload fresh data from CSV before starting
    await loadKeywordGapFromCsv();

    // Validate we have URLs
    if (!ourWebsiteUrls || ourWebsiteUrls.length === 0) {
      setStatus("Error: No our_url found in Keyword Gap.csv");
      updateButtonStates(false);
      return;
    }
    if (!competitorUrls || competitorUrls.length === 0) {
      setStatus("Error: No Competitors_url found in Keyword Gap.csv");
      updateButtonStates(false);
      return;
    }

    setStatus("Starting Keyword Gap...");
    await chrome.runtime.sendMessage({ type: "START_KEYWORD_GAP" });
  } else if (mode === "keywordmagic") {
    // Keyword Magic Tool mode
    setStatus("Loading keywords from CSV...");

    // Always reload fresh keywords from CSV before starting
    await loadKeywordMagicFromCsv();

    // Validate we have keywords
    if (!keywordMagicKeywords || keywordMagicKeywords.length === 0) {
      setStatus("Error: No keywords found in keyword_magic_input.csv");
      updateButtonStates(false);
      return;
    }

    setStatus("Starting Keyword Magic Tool...");
    await chrome.runtime.sendMessage({ type: "START_KEYWORD_MAGIC" });
  } else {
    // Organic Research mode (existing behavior)
    const topPageEnabled = !!settings?.organicTopPageEnabled;
    const exactEnabled = !!settings?.organicExactCountryEnabled;
    const exactName = (settings?.organicExactCountryName || "").trim();
    if (!topPageEnabled && exactEnabled && !exactName) {
      setStatus("Error: Select an Exact Country");
      updateButtonStates(false);
      return;
    }

    setStatus("Starting Semrush...");
    let startRow = 1;
    let endRow = 0;
    if (startRowInput) {
      startRow = parseInt(startRowInput.value, 10) || 1;
      // Auto-adjust: row 0 or 1 becomes row 2 (first data row after header)
      if (startRow <= 1) {
        startRow = 2;
        startRowInput.value = 2;
      }
    }
    if (endRowInput) {
      endRow = parseInt(endRowInput.value, 10) || 0;
      // Auto-adjust: row 1 becomes row 2
      if (endRow === 1) {
        endRow = 2;
        endRowInput.value = 2;
      }
    }
    await chrome.storage.local.set({
      settings: { ...settings, startRow, endRow },
    });
    await chrome.runtime.sendMessage({ type: "START_SEMRUSH" });
  }
});

// Start Google Only
fetchGoogleBtn?.addEventListener("click", async () => {
  setStatus("Starting Google...");
  updateButtonStates(true, "Google");

  let startRow = 1;
  let endRow = 0;
  if (startRowInput) {
    startRow = parseInt(startRowInput.value, 10) || 1;
    if (startRow <= 1) {
      startRow = 2;
      startRowInput.value = 2;
    }
  }
  if (endRowInput) {
    endRow = parseInt(endRowInput.value, 10) || 0;
    if (endRow === 1) {
      endRow = 2;
      endRowInput.value = 2;
    }
  }

  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, startRow, endRow },
  });

  try {
    await chrome.runtime.sendMessage({ type: "START_GOOGLE" });
  } catch (error) {
    console.error("Error starting Google scraping:", error);
    setStatus("Error");
    updateButtonStates(false);
  }
});

// Start Both (Google then Semrush)
startBothBtn?.addEventListener("click", async () => {
  setStatus("Starting Both...");
  updateButtonStates(true, "Both");

  let startRow = 1;
  let endRow = 0;
  if (startRowInput) {
    startRow = parseInt(startRowInput.value, 10) || 1;
    if (startRow <= 1) {
      startRow = 2;
      startRowInput.value = 2;
    }
  }
  if (endRowInput) {
    endRow = parseInt(endRowInput.value, 10) || 0;
    if (endRow === 1) {
      endRow = 2;
      endRowInput.value = 2;
    }
  }

  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, startRow, endRow },
  });

  try {
    await chrome.runtime.sendMessage({ type: "START_BOTH" });
  } catch (error) {
    console.error("Error starting both modes:", error);
    setStatus("Error");
    updateButtonStates(false);
  }
});

stopBtn?.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "STOP_RUN" });
  setStatus("Stopped");
  // Update button states to show stopped
  updateButtonStates(false);
});

downloadBtn?.addEventListener("click", async () => {
  try {
    const { settings } = await chrome.storage.local.get("settings");
    const mode = settings?.scrapeMode || "organic";

    if (mode === "keywordgap") {
      await chrome.runtime.sendMessage({ type: "DOWNLOAD_KEYWORD_GAP_CSV" });
    } else if (mode === "keywordmagic") {
      await chrome.runtime.sendMessage({ type: "DOWNLOAD_KEYWORD_MAGIC_CSV" });
    } else {
      await chrome.runtime.sendMessage({ type: "DOWNLOAD_CSV" });
    }
  } catch (error) {
    console.error("Download error:", error);
  }
});

clearScrapedBtn?.addEventListener("click", async () => {
  try {
    await chrome.runtime.sendMessage({ type: "CLEAR_SCRAPED_DATA" });
    updateInputCounts();
    updateStorageCount();
    semrushErrors = 0;
    semrushDone = 0;
    googleErrors = 0;
    googleDone = 0;
    updateErrorCounts();
    updateDoneCounts();
    if (progressBar) progressBar.style.width = "0%";
    if (progressBar) progressBar.textContent = "0%";
    if (progressCountEl) progressCountEl.textContent = "0/0";
    if (statusEl) statusEl.textContent = "Idle";
    siteStatusMap = {};
    renderSiteStatusList();
    // Reset button states to stopped
    updateButtonStates(false);
  } catch (e) {
    console.error("Clear error:", e);
  }
});

loadCSVBtn?.addEventListener("click", () => {
  csvFileInput?.click();
});

csvFileInput?.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (event) => {
    const csvText = event.target.result;
    const response = await chrome.runtime.sendMessage({
      type: "PARSE_INPUT_CSV",
      csvText,
    });
    if (response && response.success) {
      updateInputCounts();
    }
  };
  reader.readAsText(file);
});

// Toggle Status Table
let isStatusTableVisible = false;

toggleStatusBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  isStatusTableVisible = !isStatusTableVisible;

  if (isStatusTableVisible) {
    statusTableScroll.style.display = "block";
    toggleStatusBtn.querySelector(".chevron-icon").classList.remove("rotated");
  } else {
    statusTableScroll.style.display = "none";
    toggleStatusBtn.querySelector(".chevron-icon").classList.add("rotated");
  }
});

// Also toggle when clicking the header (except the button)
statusTableHeader?.addEventListener("click", (e) => {
  if (e.target !== toggleStatusBtn && !toggleStatusBtn.contains(e.target)) {
    toggleStatusBtn.click();
  }
});

// Save startRow/endRow inputs on change
startRowInput?.addEventListener("input", async () => {
  let startRow = parseInt(startRowInput.value, 10) || 1;
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, startRow },
  });
});

// Auto-adjust on blur (when user leaves the field)
startRowInput?.addEventListener("blur", async () => {
  let startRow = parseInt(startRowInput.value, 10) || 1;
  if (startRow <= 1) {
    startRow = 2;
    startRowInput.value = 2;
    // Save the adjusted value to settings
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, startRow },
    });
  }
});

endRowInput?.addEventListener("input", async () => {
  let endRow = parseInt(endRowInput.value, 10) || 0;
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, endRow },
  });
});

// Auto-adjust on blur (when user leaves the field)
endRowInput?.addEventListener("blur", async () => {
  let endRow = parseInt(endRowInput.value, 10);
  if (endRow === 1) {
    endRow = 2;
    endRowInput.value = 2;
    // Save the adjusted value to settings
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, endRow },
    });
  }
});

// ========== ERROR LOG TOGGLE ==========
toggleErrorLogBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  isErrorLogVisible = !isErrorLogVisible;

  if (isErrorLogVisible) {
    errorLogScroll.style.display = "block";
    toggleErrorLogBtn.querySelector(".chevron-icon")?.classList.remove("rotated");
  } else {
    errorLogScroll.style.display = "none";
    toggleErrorLogBtn.querySelector(".chevron-icon")?.classList.add("rotated");
  }
});

errorLogHeader?.addEventListener("click", (e) => {
  if (e.target !== toggleErrorLogBtn && !toggleErrorLogBtn?.contains(e.target) &&
      e.target !== retryFailedBtn && !retryFailedBtn?.contains(e.target)) {
    toggleErrorLogBtn?.click();
  }
});

// ========== RETRY FAILED BUTTON ==========
retryFailedBtn?.addEventListener("click", async () => {
  if (errorLog.length === 0) {
    console.log("No failed items to retry");
    return;
  }

  // Get the failed row numbers
  const failedRows = errorLog
    .filter(err => err.rowNumber > 0)
    .map(err => err.rowNumber);

  if (failedRows.length === 0) {
    console.log("No valid row numbers to retry");
    return;
  }

  // Sort and get the range
  failedRows.sort((a, b) => a - b);

  // For now, just send a message to retry these specific items
  // This will trigger a new scrape with just the failed items
  try {
    await chrome.runtime.sendMessage({
      type: "RETRY_FAILED_ITEMS",
      rows: failedRows
    });
    setStatus("Retrying failed items...");
  } catch (error) {
    console.error("Error retrying failed items:", error);
  }
});

// ========== NOTIFICATION TOGGLE ==========
enableNotifications?.addEventListener("change", async (e) => {
  notificationsEnabled = e.target.checked;

  // Save preference
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, notificationsEnabled }
  });

  // Request notification permission if enabling
  if (notificationsEnabled && "Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
});

// Load notification preference on init
(async function loadNotificationPreference() {
  const { settings } = await chrome.storage.local.get("settings");
  notificationsEnabled = !!settings?.notificationsEnabled;
  if (enableNotifications) {
    enableNotifications.checked = notificationsEnabled;
  }
})();
