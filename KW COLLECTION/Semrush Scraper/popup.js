// DOM Elements
const statusEl = document.getElementById("status");
const clearBtn = document.getElementById("clearBtn");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const progressBar = document.getElementById("progressBar");
const downloadBtn = document.getElementById("downloadBtn");
const clearScrapedBtn = document.getElementById("clearScrapedBtn");
const fetchAndStartBtn = document.getElementById("fetchAndStartBtn");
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
const fetchGoogleBtn = document.getElementById("fetchGoogleBtn");
const loadCSVBtn = document.getElementById("loadCSVBtn");
const csvFileInput = document.getElementById("csvFileInput");
const toggleStatusBtn = document.getElementById("toggleStatusBtn");
const statusTableScroll = document.getElementById("statusTableScroll");
const statusTableHeader = document.getElementById("statusTableHeader");
const exactCountryEnabledEl = document.getElementById("exactCountryEnabled");
const exactCountryControlsEl = document.getElementById("exactCountryControls");
const exactCountrySelectEl = document.getElementById("exactCountrySelect");
const refreshCountryListBtn = document.getElementById("refreshCountryListBtn");

let siteStatusMap = {};
let semrushErrors = 0;
let googleErrors = 0;
let semrushDone = 0;
let googleDone = 0;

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
    typeCell.style.color = type === "Google" ? "#10b981" : "#3b82f6";

    const linkCell = document.createElement("td");
    const rowNumber = data.rowNumber || 0;
    // For Semrush, show row number; for Google, show the keyword/site
    linkCell.textContent = type === "Semrush" && rowNumber > 0 ? `Row ${rowNumber}` : site;
    linkCell.style.padding = "8px";
    linkCell.style.wordBreak = "break-all";
    linkCell.style.maxWidth = "250px";

    const statusCell = document.createElement("td");
    const status = data.status || "N/A";
    const countryCount = data.countryCount || 0;

    // For Semrush show country count, for Google show status
    if (type === "Semrush") {
      statusCell.textContent = `${countryCount}/20`;
    } else {
      statusCell.textContent = status.charAt(0).toUpperCase() + status.slice(1);
    }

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
      const type = data.type || "Semrush"; // Default to Semrush if not specified
      const countryCount = data.countryCount || 0;
      const rowNumber = data.rowNumber || 0;
      const color =
        status === "complete"
          ? "#22c55e"
          : status === "error"
          ? "#ef4444"
          : status === "running"
          ? "#22d3ee"
          : "#94a3b8";
      const label = status.charAt(0).toUpperCase() + status.slice(1);
      const typeColor = type === "Google" ? "#10b981" : "#3b82f6";

      // For Semrush, show row number; for Google, show the keyword/site
      const displayText = type === "Semrush" && rowNumber > 0 ? `Row ${rowNumber}` : site;

      // For Semrush, show country count; for Google, show status only
      const statusText = type === "Semrush" ? `${countryCount}/20` : label;

      return `
      <tr style="border-bottom:1px solid #1f2937;">
        <td style="padding:8px; color:${typeColor}; font-weight:bold;">${type}</td>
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
  chrome.storage.local.get(["scrapedData", "googleData"], (data) => {
    const semrushCount = Array.isArray(data.scrapedData)
      ? data.scrapedData.length
      : 0;
    const googleCount = Array.isArray(data.googleData)
      ? data.googleData.length
      : 0;
    if (semrushStoredCount) semrushStoredCount.textContent = semrushCount;
    if (googleStoredCount) googleStoredCount.textContent = googleCount;
  });
}

function updateInputCounts() {
  chrome.storage.local.get(["semrushInputs", "googleInputs"], (data) => {
    const semrushCount = Array.isArray(data.semrushInputs)
      ? data.semrushInputs.length
      : 0;
    const googleCount = Array.isArray(data.googleInputs)
      ? data.googleInputs.length
      : 0;
    if (semrushInputCount) semrushInputCount.textContent = semrushCount;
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

// Function to load Google URLs from google.csv
async function loadGoogleUrlsFromCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("google.csv"));
    const csvText = await response.text();
    const urls = parseKeywordsFromCsv(csvText);

    if (urls.length > 0) {
      await chrome.storage.local.set({ googleInputs: urls });
      console.log(`Loaded ${urls.length} URLs from google.csv`);
    } else {
      await chrome.storage.local.set({ googleInputs: [] });
    }
    updateInputCounts();
  } catch (error) {
    console.error("Error loading URLs from google.csv:", error);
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

function parseKeywordsFromCsv(csvText) {
  const lines = csvText.split("\n").filter((line) => line.trim());
  const header = lines[0].split(",").map((h) => h.trim());
  const urlIdx = header.findIndex(
    (h) => h.toLowerCase() === "url" || h.toLowerCase() === "urls"
  );

  if (urlIdx === -1) {
    console.log('No "url" or "urls" column found in CSV file.');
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

function setExactCountryControlsVisible(isVisible) {
  if (!exactCountryControlsEl) return;
  exactCountryControlsEl.style.display = isVisible ? "flex" : "none";
}

function populateExactCountrySelect(countries = [], selectedName = "") {
  if (!exactCountrySelectEl) return;
  exactCountrySelectEl.innerHTML = "";

  if (!Array.isArray(countries) || countries.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Open Semrush to load...";
    exactCountrySelectEl.appendChild(opt);
    exactCountrySelectEl.value = "";
    return;
  }

  countries.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    exactCountrySelectEl.appendChild(opt);
  });

  if (selectedName && countries.includes(selectedName)) {
    exactCountrySelectEl.value = selectedName;
  } else {
    exactCountrySelectEl.value = countries[0] || "";
  }
}

async function refreshCountryList() {
  if (!refreshCountryListBtn) return;
  refreshCountryListBtn.disabled = true;
  const originalText = refreshCountryListBtn.textContent;
  refreshCountryListBtn.textContent = "Loading...";

  try {
    const resp = await chrome.runtime.sendMessage({ type: "FETCH_COUNTRY_LIST" });
    if (resp && resp.success && Array.isArray(resp.countries) && resp.countries.length > 0) {
      await chrome.storage.local.set({ semrushCountryList: resp.countries });
      const { settings } = await chrome.storage.local.get("settings");
      populateExactCountrySelect(resp.countries, settings?.organicExactCountryName || "");

      // If we didn't have a selected country yet, persist the default selection
      const chosen = exactCountrySelectEl?.value || "";
      if (chosen) {
        await chrome.storage.local.set({
          settings: { ...settings, organicExactCountryName: chosen },
        });
      }
    }
  } catch (e) {
    console.error("Failed to refresh country list:", e);
  } finally {
    refreshCountryListBtn.disabled = false;
    refreshCountryListBtn.textContent = originalText;
  }
}

// Message listener for background script updates
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "LOG") appendLog(msg.message);
  if (msg.type === "STATUS") setStatus(msg.status);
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
    const { completed, total } = msg;
    const pct = total
      ? Math.min(100, Math.round((completed / total) * 100))
      : 0;
    if (progressBar) {
      progressBar.style.width = pct + "%";
      progressBar.textContent = pct + "%";
    }

    if (completeCount) completeCount.textContent = completed;
  }
  if (msg.type === "DATA_UPDATE") {
    updateDataPreview(msg.count, msg.sample);
    updateStorageCount();
  }
  if (msg.type === "SITE_STATUS") {
    siteStatusMap[msg.site] = {
      status: msg.status,
      countryCount: msg.countryCount,
      type: msg.statusType || "Semrush",
      rowNumber: msg.rowNumber || 0,
    };

    // Count errors and done
    semrushErrors = 0;
    googleErrors = 0;
    semrushDone = 0;
    googleDone = 0;
    Object.values(siteStatusMap).forEach((data) => {
      if (data.status === "error") {
        if (data.type === "Google") {
          googleErrors++;
        } else {
          semrushErrors++;
        }
      } else if (data.status === "complete") {
        if (data.type === "Google") {
          googleDone++;
        } else {
          semrushDone++;
        }
      }
    });
    updateErrorCounts();
    updateDoneCounts();
    renderSiteStatusList();
  }
  if (msg.type === "SITE_STATUS_CLEAR") {
    siteStatusMap = {};
    semrushErrors = 0;
    googleErrors = 0;
    semrushDone = 0;
    googleDone = 0;
    updateErrorCounts();
    updateDoneCounts();
    renderSiteStatusList();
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

// Initialize
(async function init() {
  await loadSemrushUrlsFromCsv();
  await loadGoogleUrlsFromCsv();

  const { settings, scrapedData, googleData, log, status, siteStatus, semrushCountryList } =
    await chrome.storage.local.get([
      "settings",
      "scrapedData",
      "googleData",
      "log",
      "status",
      "siteStatus",
      "semrushCountryList",
    ]);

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
  if (log) {
    console.log(log);
  }
  if (status && statusEl) statusEl.textContent = status;
  if (siteStatus) {
    siteStatusMap = siteStatus;
    renderSiteStatusList();
  }

  const scrapedCountVal = Array.isArray(scrapedData) ? scrapedData.length : 0;
  const googleCountVal = Array.isArray(googleData) ? googleData.length : 0;

  // Set initial counts
  if (semrushStoredCount) semrushStoredCount.textContent = scrapedCountVal;
  if (googleStoredCount) googleStoredCount.textContent = googleCountVal;

  // Initialize live status header
  if (liveStatusHeader) liveStatusHeader.textContent = "Ready to start";

  // Organic Research: Exact country UI
  const exactEnabled = !!settings?.organicExactCountryEnabled;
  if (exactCountryEnabledEl) exactCountryEnabledEl.checked = exactEnabled;
  setExactCountryControlsVisible(exactEnabled);
  populateExactCountrySelect(semrushCountryList || [], settings?.organicExactCountryName || "");
  if (exactEnabled && (!Array.isArray(semrushCountryList) || semrushCountryList.length === 0)) {
    // Best-effort: try to fetch from current Semrush tab
    await refreshCountryList();
  }

  updateStorageCount();
  updateInputCounts();
  updateErrorCounts();
  updateDoneCounts();
})();

refreshCountryListBtn?.addEventListener("click", async () => {
  await refreshCountryList();
});

exactCountryEnabledEl?.addEventListener("change", async () => {
  const enabled = !!exactCountryEnabledEl.checked;
  setExactCountryControlsVisible(enabled);
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, organicExactCountryEnabled: enabled },
  });

  if (enabled) {
    const { semrushCountryList: list } = await chrome.storage.local.get("semrushCountryList");
    if (!Array.isArray(list) || list.length === 0) {
      await refreshCountryList();
    }
  }
});

exactCountrySelectEl?.addEventListener("change", async () => {
  const selected = exactCountrySelectEl.value || "";
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, organicExactCountryName: selected },
  });
});

// Event Listeners
// Start Semrush Only
startBtn?.addEventListener("click", async () => {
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
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: {
      ...settings,
      startRow,
      endRow,
      organicExactCountryEnabled: !!exactCountryEnabledEl?.checked,
      organicExactCountryName: exactCountrySelectEl?.value || settings?.organicExactCountryName || "",
    },
  });
  await chrome.runtime.sendMessage({ type: "START_SEMRUSH" });
});

// Start Google Only
fetchGoogleBtn?.addEventListener("click", async () => {
  setStatus("Starting Google...");
  fetchGoogleBtn.disabled = true;
  fetchGoogleBtn.textContent = "Fetching...";

  // Save startRow/endRow to settings before starting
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
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, startRow, endRow },
  });

  try {
    await chrome.runtime.sendMessage({ type: "START_GOOGLE" });
  } catch (error) {
    console.error("Error starting Google scraping:", error);
    setStatus("Error");
  } finally {
    setTimeout(() => {
      fetchGoogleBtn.disabled = false;
      fetchGoogleBtn.textContent = "Google";
    }, 2000);
  }
});

// Start Both (Google + Semrush)
fetchAndStartBtn?.addEventListener("click", async () => {
  setStatus("Starting Both...");
  fetchAndStartBtn.disabled = true;
  fetchAndStartBtn.textContent = "Starting...";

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
  const { settings } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({
    settings: { ...settings, startRow, endRow },
  });

  try {
    await chrome.runtime.sendMessage({ type: "START_BOTH" });
  } catch (error) {
    console.error("Error starting both modes:", error);
    setStatus("Error");
  } finally {
    setTimeout(() => {
      fetchAndStartBtn.disabled = false;
      fetchAndStartBtn.textContent = "Both";
    }, 2000);
  }
});

stopBtn?.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "STOP_RUN" });
  setStatus("Stopped");
});

downloadBtn?.addEventListener("click", async () => {
  try {
    await chrome.runtime.sendMessage({ type: "DOWNLOAD_CSV" });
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
    googleErrors = 0;
    semrushDone = 0;
    googleDone = 0;
    updateErrorCounts();
    updateDoneCounts();
    if (progressBar) progressBar.style.width = "0%";
    if (statusEl) statusEl.textContent = "Idle";
    siteStatusMap = {};
    renderSiteStatusList();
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
