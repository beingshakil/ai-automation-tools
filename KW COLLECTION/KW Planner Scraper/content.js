// Content script for Google Ads Keyword Planner
console.log("Keyword Planner Scraper v2.0: Content script loaded");

// Helper function to parse search volume and get minimum value
function parseSearchVolume(volumeText) {
  if (!volumeText) return 0;

  // Remove spaces and convert to uppercase
  const cleanText = volumeText.replace(/\s/g, "").toUpperCase();

  // Extract the lower bound of the range
  // Examples: "1K-10K" -> 1000, "10K-100K" -> 10000, "100K-1M" -> 100000
  const match = cleanText.match(/^([\d.]+)([KM]?)/);
  if (!match) return 0;

  let value = parseFloat(match[1]);
  const unit = match[2];

  if (unit === "K") {
    value *= 1000;
  } else if (unit === "M") {
    value *= 1000000;
  }

  return value;
}

// === PERSISTENT STATUS OVERLAY (TOP-LEFT) ===

const KW_SCRAPER_STATUS_OVERLAY_ID = "kw-scraper-status-overlay";
let kwScraperStatusOverlayInitialized = false;

function ensureStatusOverlay() {
  const existing = document.getElementById(KW_SCRAPER_STATUS_OVERLAY_ID);
  if (existing) return existing;

  const overlay = document.createElement("div");
  overlay.id = KW_SCRAPER_STATUS_OVERLAY_ID;
  overlay.className = "kw-scraper-status-overlay";
  overlay.innerHTML = `
    <div class="kw-scraper-status-item">
      <div class="kw-scraper-status-label">KWs Loaded:</div>
      <div class="kw-scraper-status-value" data-kw-scraper-status="loaded">0</div>
    </div>
    <div class="kw-scraper-status-item">
      <div class="kw-scraper-status-label">Results Stored:</div>
      <div class="kw-scraper-status-value" data-kw-scraper-status="stored">0</div>
    </div>
    <div class="kw-scraper-status-item">
      <div class="kw-scraper-status-label">Progress:</div>
      <div class="kw-scraper-status-value" data-kw-scraper-status="progress">0/0</div>
    </div>
  `;

  // Body might not be ready in rare SPA transitions; retry.
  if (!document.body) {
    setTimeout(() => ensureStatusOverlay(), 250);
    return overlay;
  }

  document.body.appendChild(overlay);
  return overlay;
}

function formatStatusNumber(value) {
  const numberValue = Number(value || 0);
  if (!Number.isFinite(numberValue)) return "0";
  return numberValue.toLocaleString();
}

function updateStatusOverlay({ keywordsLoaded, resultsStored, currentProcess, totalProcess }) {
  const overlay = ensureStatusOverlay();
  if (!overlay) return;

  const loadedEl = overlay.querySelector('[data-kw-scraper-status="loaded"]');
  const storedEl = overlay.querySelector('[data-kw-scraper-status="stored"]');
  const progressEl = overlay.querySelector('[data-kw-scraper-status="progress"]');

  if (loadedEl) loadedEl.textContent = formatStatusNumber(keywordsLoaded);
  if (storedEl) storedEl.textContent = formatStatusNumber(resultsStored);
  if (progressEl) {
    progressEl.textContent = `${formatStatusNumber(currentProcess)}/${formatStatusNumber(totalProcess)}`;
  }
}

function refreshStatusOverlayFromStorage() {
  safeStorageGet(
    ["automationResults", "currentProcess", "totalProcess", "keywordsLoadedCount"],
    (result) => {
      const automationResults = result.automationResults || [];
      const currentProcess = Number(result.currentProcess || 0);
      const totalProcess = Number(result.totalProcess || 0);
      const keywordsLoaded =
        Number(result.keywordsLoadedCount || 0) || totalProcess || 0;

      updateStatusOverlay({
        keywordsLoaded,
        resultsStored: automationResults.length,
        currentProcess,
        totalProcess,
      });
    }
  );
}

function initStatusOverlay() {
  if (kwScraperStatusOverlayInitialized) return;
  kwScraperStatusOverlayInitialized = true;

  ensureStatusOverlay();
  refreshStatusOverlayFromStorage();

  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      const watchedKeys = [
        "automationResults",
        "currentProcess",
        "totalProcess",
        "keywordsLoadedCount",
      ];
      if (!watchedKeys.some((key) => Object.prototype.hasOwnProperty.call(changes, key))) {
        return;
      }
      refreshStatusOverlayFromStorage();
    });
  } catch (e) {
    // Ignore - extension context can be transient during navigation.
  }
}

// === PROGRESS INDICATOR INJECTION ===

function createProgressIndicator() {
  // Remove existing if present
  const existing = document.querySelector('.kw-scraper-progress');
  if (existing) existing.remove();

  const container = document.createElement('div');
  container.className = 'kw-scraper-progress';
  container.style.cssText = `
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 20px;
    padding: 0 28px;
    font-family: 'Google Sans', Roboto, Arial, sans-serif;
    font-size: 16px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #1a73e8;
    background: #e8f0fe;
    border-radius: 28px;
    margin: auto 20px;
    height: 48px;
    box-sizing: border-box;
    align-self: center;
  `;

  container.innerHTML = `
    <span class="kw-count" style="
      display: inline-flex;
      align-items: center;
      background: #1a73e8;
      color: white;
      padding: 8px 18px;
      border-radius: 18px;
      font-size: 16px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    ">KW: 0</span>
    <span class="batch-progress" style="
      display: inline-flex;
      align-items: center;
      color: #1967d2;
      font-size: 16px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    ">BATCH: 0/0</span>
  `;

  return container;
}

function injectProgressIndicator() {
  // Try to find the app bar container for better vertical centering
  const appMenusRight = document.querySelector('.app-menus-right');
  if (!appMenusRight) {
    console.log('App bar not found, will retry...');
    setTimeout(injectProgressIndicator, 1000);
    return null;
  }

  // Ensure parent has flex alignment for vertical centering
  if (appMenusRight.style) {
    appMenusRight.style.display = 'flex';
    appMenusRight.style.alignItems = 'center';
  }

  const indicator = createProgressIndicator();
  appMenusRight.insertBefore(indicator, appMenusRight.firstChild);
  console.log('Progress indicator injected into app bar');
  return indicator;
}

function updateProgressIndicator(keywordCount, currentBatch, totalBatches) {
  let indicator = document.querySelector('.kw-scraper-progress');
  if (!indicator) {
    indicator = injectProgressIndicator();
    if (!indicator) return;
  }

  const kwCount = indicator.querySelector('.kw-count');
  const batchProgress = indicator.querySelector('.batch-progress');

  if (kwCount) kwCount.textContent = `KW: ${keywordCount.toLocaleString()}`;
  if (batchProgress) batchProgress.textContent = `BATCH: ${currentBatch}/${totalBatches}`;
}

function removeProgressIndicator() {
  const indicator = document.querySelector('.kw-scraper-progress');
  if (indicator) indicator.remove();
}

// Helper function to check if volume is in 1K-10K range
function isInTargetRange(volumeText) {
  const cleanText = volumeText.replace(/\s/g, "").toUpperCase();
  return cleanText === "1K-10K" || cleanText === "1K–10K";
}

// Helper function to check if current page has keywords below 1K (100-1K range)
function checkForBelowThresholdKeywords() {
  const keywordTable =
    document.querySelector(".ess-table-canvas") ||
    document.querySelector('div[role="grid"]') ||
    document.querySelector(".particle-table-canvas");

  if (!keywordTable) {
    return false;
  }

  // Get all volume elements on current page
  const volumeElements = keywordTable.querySelectorAll(".value-text");

  for (const volumeElement of volumeElements) {
    const volumeText = volumeElement.textContent.trim();
    const minVolume = parseSearchVolume(volumeText);

    // Check if we found any keyword with volume < 1000 (e.g., 100-1K)
    if (minVolume > 0 && minVolume < 1000) {
      console.log(`Found keyword below 1K threshold: ${volumeText}`);
      return true;
    }
  }

  return false;
}

// Function to scrape keyword data from the current page
function scrapeKeywordData(skipVolumeFilter = false, batchInputKeywords = null) {
  const keywordData = [];
  const providedKeywords = []; // Store provided keywords to link ideas to them

  // Debug: Log the page structure
  console.log("Page title:", document.title);
  console.log("Page URL:", window.location.href);

  // Look for the specific keyword results table
  let keywordTable = null;

  // Try to find the main results container - prioritize ess-table-canvas based on debug info
  keywordTable =
    document.querySelector(".ess-table-canvas") ||
    document.querySelector('div[role="grid"]') ||
    document.querySelector(".particle-table-canvas");

  if (!keywordTable) {
    console.error("Keyword table not found");
    return null;
  }

  console.log("Found keyword table");

  // Get the search keyword from the page - use batch input keywords if provided
  const searchKeyword = batchInputKeywords ? batchInputKeywords.join(", ") : getSearchKeyword();

  let currentSection = ""; // Track if we're in "Keywords you provided" or "Keyword ideas"
  let currentProvidedKeyword = ""; // Track which provided keyword we're processing ideas for

  // First, find all section headers to determine the current section
  const sectionHeaders = Array.from(
    keywordTable.querySelectorAll(".group-header")
  );

  // If no group headers found, try alternative approach
  if (sectionHeaders.length === 0) {
    console.log("No group headers found, trying alternative approach");

    // Look for all rows with role="row" that contain keyword data
    const allRows = Array.from(keywordTable.querySelectorAll('[role="row"]'));

    allRows.forEach((row, index) => {
      // Skip header rows
      if (row.classList.contains("particle-table-header")) {
        return;
      }

      // Try to extract keyword from the keyword-text element
      const keywordElement = row.querySelector(".keyword");
      let keyword = "";
      if (keywordElement) {
        keyword = keywordElement.textContent.trim();
      }

      // Extract search volume from the value-text element
      let searchVolume = "";
      const volumeElement = row.querySelector(".value-text");
      if (volumeElement) {
        searchVolume = volumeElement.textContent.trim();
      }

      // Only add if we have both keyword and search volume
      if (keyword && searchVolume) {
        let section = "ideas"; // Default to ideas

        // Check if this might be a provided keyword
        const ariaLabel = row
          .querySelector(".keyword-text")
          ?.getAttribute("aria-label");
        if (ariaLabel && ariaLabel.includes("keyword you provided")) {
          section = "provided";
          providedKeywords.push(keyword);
          currentProvidedKeyword = keyword;
        }

        // Apply volume filter ONLY to 'ideas', NEVER to 'provided' keywords
        const minVolume = parseSearchVolume(searchVolume);
        const shouldInclude =
          section === "provided" || skipVolumeFilter || minVolume >= volumeLimitThreshold;

        if (shouldInclude) {
          // For 'provided' section: searchKeyword = batch input keywords, keyword = actual found keyword
          // For 'ideas' section: searchKeyword = batch input keywords (not individual provided keyword)
          keywordData.push({
            searchKeyword: searchKeyword, // Always use batch input keywords
            keyword: keyword,
            searchVolume: searchVolume,
            section: section,
          });

          console.log(
            `Extracted keyword: ${keyword}, Volume: ${searchVolume}, Section: ${section}, Search Keyword: ${searchKeyword}`
          );
        }
      }
    });
  } else {
    // Process each section
    sectionHeaders.forEach((header) => {
      const headerText = header.textContent.trim();

      if (headerText.includes("Keywords you provided")) {
        currentSection = "provided";
        console.log("Found 'Keywords you provided' section");
      } else if (headerText.includes("Keyword ideas")) {
        currentSection = "ideas";
        console.log("Found 'Keyword ideas' section");
      }

      // Get all rows after this header until the next header
      let nextElement = header.nextElementSibling;
      while (nextElement && !nextElement.classList.contains("group-header")) {
        // Check if this is a keyword row
        if (
          nextElement.classList.contains("particle-table-row") &&
          nextElement.getAttribute("role") === "row"
        ) {
          // Extract keyword from the keyword-text element
          const keywordElement = nextElement.querySelector(".keyword");
          let keyword = "";
          if (keywordElement) {
            keyword = keywordElement.textContent.trim();
          }

          // Extract search volume from the value-text element
          let searchVolume = "";
          const volumeElement = nextElement.querySelector(".value-text");
          if (volumeElement) {
            searchVolume = volumeElement.textContent.trim();
          }

          // Only add if we have both keyword and search volume
          if (keyword && searchVolume) {
            // Store provided keywords for linking
            if (currentSection === "provided") {
              providedKeywords.push(keyword);
              currentProvidedKeyword = keyword;
            }

            // Apply volume filter ONLY to 'ideas', NEVER to 'provided' keywords
            const minVolume = parseSearchVolume(searchVolume);
            const shouldInclude =
              currentSection === "provided" ||
              skipVolumeFilter ||
              minVolume >= volumeLimitThreshold;

            if (shouldInclude) {
              // For 'provided' section: searchKeyword = batch input keywords, keyword = actual found keyword
              // For 'ideas' section: searchKeyword = batch input keywords (not individual provided keyword)
              keywordData.push({
                searchKeyword: searchKeyword, // Always use batch input keywords
                keyword: keyword,
                searchVolume: searchVolume,
                section: currentSection, // 'provided' or 'ideas'
              });

              console.log(
                `Extracted keyword: ${keyword}, Volume: ${searchVolume}, Section: ${currentSection}, Search Keyword: ${searchKeyword}`
              );
            }
          }
        }

        nextElement = nextElement.nextElementSibling;
      }
    });
  }

  console.log("Total keywords extracted:", keywordData.length);

  // If we still don't have data, try a more aggressive approach
  if (keywordData.length === 0) {
    console.log("Trying more aggressive approach");

    // Look for any elements that contain both text and search volume patterns
    const allElements = document.querySelectorAll("*");

    for (let i = 0; i < Math.min(allElements.length, 2000); i++) {
      const el = allElements[i];
      const text = el.textContent.trim();

      // Skip if it's too long or too short
      if (text.length < 5 || text.length > 200) continue;

      // Skip if it looks like UI text
      if (
        text.includes("edit") ||
        text.includes("translate") ||
        text.includes("manage") ||
        text.includes("calendar_today") ||
        text.includes("location_on") ||
        text.includes("arrow_drop_down") ||
        text.includes("chevron_right") ||
        text.includes("GMT") ||
        text.includes("AM") ||
        text.includes("PM")
      ) {
        continue;
      }

      // Check if it matches the pattern of keyword + search volume
      const match = text.match(/^([^\d\n]+?)\s+([\d,\-\sKM]+)$/);
      if (match) {
        const keyword = match[1].trim();
        const searchVolume = match[2].trim();

        if (keyword && searchVolume) {
          const minVolume = parseSearchVolume(searchVolume);
          // For unknown section, apply volume filter (unless skipVolumeFilter)
          if (skipVolumeFilter || minVolume >= volumeLimitThreshold) {
            keywordData.push({
              searchKeyword: searchKeyword,
              keyword: keyword,
              searchVolume: searchVolume,
              section: "unknown",
            });
          }
        }
      }
    }

    console.log("Aggressive approach extracted keywords:", keywordData.length);
  }

  return keywordData;
}

// Function to get the search keyword from the page
function getSearchKeyword() {
  // Debug: Log what we're looking for
  console.log("Looking for search keyword...");

  // Try to find the search input field
  const searchInput = document.querySelector(
    'input[placeholder*="keyword"], input[aria-label*="keyword"], input[placeholder*="Keyword"]'
  );
  if (searchInput && searchInput.value) {
    console.log("Found search input:", searchInput.value);
    return searchInput.value.trim();
  }

  // Try to find the keyword in the page title or header
  const pageTitle = document.querySelector(
    "h1, .page-title, .keyword-search-term"
  );
  if (pageTitle) {
    const titleText = pageTitle.textContent.trim();
    if (titleText && titleText !== "Keyword Planner") {
      console.log("Found page title:", titleText);
      return titleText;
    }
  }

  // Try to extract from the first keyword in the "Keywords you provided" section
  const providedSection = Array.from(
    document.querySelectorAll(".particle-table-row.group-header")
  ).find((el) => el.textContent.includes("Keywords you provided"));

  if (providedSection) {
    const nextRow = providedSection.nextElementSibling;
    if (nextRow) {
      const firstKeyword = nextRow.querySelector(".keyword");
      if (firstKeyword) {
        console.log(
          "Found first keyword in provided section:",
          firstKeyword.textContent
        );
        return firstKeyword.textContent.trim();
      }
    }
  }

  // Try to find any element that looks like a search term
  const possibleSearchTerms = document.querySelectorAll(
    '[class*="search"], [class*="keyword"], [class*="query"]'
  );
  for (let i = 0; i < possibleSearchTerms.length; i++) {
    const el = possibleSearchTerms[i];
    const text = el.textContent.trim();
    if (
      text &&
      text.length > 2 &&
      text.length < 100 &&
      !text.includes("Menu") &&
      !text.includes("Help")
    ) {
      console.log("Found possible search term:", text);
      return text;
    }
  }

  // Try to extract from URL parameters
  const urlParams = new URLSearchParams(window.location.search);
  const keywordParam =
    urlParams.get("keyword") || urlParams.get("query") || urlParams.get("term");
  if (keywordParam) {
    console.log("Found keyword in URL:", keywordParam);
    return keywordParam;
  }

  // Fallback to a default value
  console.log("Using default keyword");
  return "Unknown";
}

// Function to check and ensure correct location setting
async function ensureCorrectLocation() {
  // Find the location button
  const locationButton = document.querySelector(".location-button .value");

  if (!locationButton) {
    console.log("Location button not found");
    return false;
  }

  const locationText = locationButton.textContent.trim();
  console.log(`Current location: ${locationText}`);

  // If already "All locations", no need to change
  if (locationText === "All locations") {
    console.log("Location already set to 'All locations'");
    return true;
  }

  // Need to change location - click the location button
  console.log("Need to change location to 'All locations'");
  const locationButtonContainer = document.querySelector(".location-button");
  locationButtonContainer.click();

  // Wait for dialog to open
  await new Promise((resolve) => setTimeout(resolve, 400));

  // Find and click the "Remove all" button (cancel icon in header)
  const removeAllButton =
    document.querySelector('i[aria-label*="Remove all targeted locations"]') ||
    document.querySelector(
      'material-icon i[aria-label="Remove all targeted locations"]'
    ) ||
    document.querySelector('th.remove material-icon[icon="cancel"]');

  if (removeAllButton) {
    console.log("Clicking remove all locations button");
    removeAllButton.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  // Click the Save button
  const saveButton = document.querySelector(
    "material-yes-no-buttons .btn-yes.highlighted"
  );

  if (saveButton) {
    console.log("Clicking save button");
    saveButton.click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    return true;
  }

  console.error("Save button not found");
  return false;
}

// Function to check and ensure correct network setting
async function ensureCorrectNetwork() {
  // Find the network button value
  const networkButtonValue = document.querySelector(".network-button .value");

  if (!networkButtonValue) {
    console.log("Network button not found");
    return false;
  }

  const networkText = networkButtonValue.textContent.trim();
  console.log(`Current network: ${networkText}`);

  // If already "Google and search partners", no need to change
  if (networkText === "Google and search partners") {
    console.log("Network already set to 'Google and search partners'");
    return true;
  }

  // Need to change network - click the network button
  console.log("Need to change network to 'Google and search partners'");
  const networkButton = document
    .querySelector(".network-button")
    .closest('[role="button"]');

  if (!networkButton) {
    console.log("Network button container not found");
    return false;
  }

  networkButton.click();

  // Wait for dropdown to open
  await new Promise((resolve) => setTimeout(resolve, 400));

  // Find and click the "Google and search partners" option
  const googleAndPartnersOption = Array.from(
    document.querySelectorAll("material-select-dropdown-item")
  ).find((item) => item.textContent.trim() === "Google and search partners");

  if (googleAndPartnersOption) {
    console.log("Clicking 'Google and search partners' option");
    googleAndPartnersOption.click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    return true;
  }

  console.error("'Google and search partners' option not found");
  return false;
}

// Function to check and ensure correct language setting
async function ensureCorrectLanguage(targetLanguage) {
  if (!targetLanguage) {
    console.log("No target language specified, skipping language change");
    return true;
  }

  // Find the language button
  const languageButton = document.querySelector('.language-button');

  if (!languageButton) {
    console.log("Language button not found");
    return false;
  }

  const currentLanguageText = languageButton.textContent.trim();
  console.log(`Current language: ${currentLanguageText}`);

  // Check if already set to target language
  if (currentLanguageText.includes(targetLanguage)) {
    console.log(`Language already set to '${targetLanguage}'`);
    return true;
  }

  // Need to change language - click the language button
  console.log(`Changing language to '${targetLanguage}'...`);
  languageButton.click();

  // Wait for dropdown to open
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Find the search input field
  const searchInput = document.querySelector('input[aria-label="Search languages"]');

  if (!searchInput) {
    console.error("Language search input not found");
    return false;
  }

  // Clear existing value and type the target language
  searchInput.value = "";
  searchInput.focus();
  await new Promise((resolve) => setTimeout(resolve, 150));

  // Simulate typing the language name
  for (let i = 0; i < targetLanguage.length; i++) {
    searchInput.value += targetLanguage[i];
    const inputEvent = new Event("input", { bubbles: true, cancelable: true });
    searchInput.dispatchEvent(inputEvent);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  // Wait for dropdown options to populate
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Find and click the matching language option in the dropdown
  // Try multiple selectors for the dropdown items
  let languageOptions = document.querySelectorAll('material-select-dropdown-item');

  if (languageOptions.length === 0) {
    // Try alternative selector
    languageOptions = document.querySelectorAll('[role="option"]');
  }

  if (languageOptions.length === 0) {
    // Try another alternative
    languageOptions = document.querySelectorAll('.list-item, .dropdown-item');
  }

  console.log(`Found ${languageOptions.length} language options in dropdown`);

  // Find the option that matches our target language
  let matchedOption = null;
  for (const option of languageOptions) {
    const optionText = option.textContent.trim();
    console.log(`Checking option: ${optionText}`);

    if (optionText.toLowerCase().includes(targetLanguage.toLowerCase()) ||
      targetLanguage.toLowerCase().includes(optionText.toLowerCase())) {
      matchedOption = option;
      console.log(`Found matching option: ${optionText}`);
      break;
    }
  }

  if (matchedOption) {
    console.log(`Clicking language option for '${targetLanguage}'`);
    matchedOption.click();
    await new Promise((resolve) => setTimeout(resolve, 800));
    return true;
  } else {
    console.error(`Could not find language option for '${targetLanguage}' in dropdown`);
    return false;
  }
}

// Function to click keyword header (by relevance)
async function ensureKeywordSorting() {
  // Find the "Keyword (by relevance)" column header
  const keywordHeader = document.querySelector(
    '.particle-table-header-cell[essfield="text"]'
  );

  if (!keywordHeader) {
    console.log("Keyword header not found");
    return false;
  }

  console.log("Clicking Keyword (by relevance) header");
  keywordHeader.click();

  // Wait for sort to complete
  await new Promise((resolve) => setTimeout(resolve, 800));

  return true;
}

// Function to click search volume header
async function ensureSearchVolumeSorting() {
  // Find the "Avg. monthly searches" column header
  const searchVolumeHeader = document.querySelector(
    '.particle-table-header-cell[essfield="search_volume"]'
  );

  if (!searchVolumeHeader) {
    console.log("Search volume header not found");
    return false;
  }

  // Check if it's already sorted descending
  const isSortedDesc = searchVolumeHeader.classList.contains("sort-desc");

  if (!isSortedDesc) {
    console.log("Clicking to sort by Avg. monthly searches (descending)");
    searchVolumeHeader.click();

    // Wait for sort to complete
    await new Promise((resolve) => setTimeout(resolve, 600));

    // Check if we need to click again (if it sorted ascending first)
    const headerAfterClick = document.querySelector(
      '.particle-table-header-cell[essfield="search_volume"]'
    );
    if (headerAfterClick && !headerAfterClick.classList.contains("sort-desc")) {
      console.log("Clicking again to reverse sort order");
      headerAfterClick.click();
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }

  return true;
}

// Function to ensure rows are set to 500
async function ensureRowsSet500() {
  // Check if already set in this page load (only done once)
  if (rowsSet500Flag) {
    console.log("Rows already set to 500 in this page load, skipping");
    return true;
  }

  // Find the row selection dropdown button directly
  let rowSelectionButton = Array.from(
    document.querySelectorAll("dropdown-button .button")
  ).find((btn) => {
    const buttonText = btn.querySelector(".button-text");
    return buttonText && buttonText.textContent.trim().match(/^\d+$/);
  });

  // Alternative selector if first one doesn't work
  if (!rowSelectionButton) {
    rowSelectionButton = Array.from(
      document.querySelectorAll('dropdown-button[class*="_nghost"] .button')
    ).find((btn) => {
      return (
        btn.textContent.includes("10") ||
        btn.textContent.includes("30") ||
        btn.textContent.includes("50") ||
        btn.textContent.includes("100") ||
        btn.textContent.includes("200") ||
        btn.textContent.includes("500")
      );
    });
  }

  // If button not found, pagination might not be needed (less than default rows)
  if (!rowSelectionButton) {
    console.log("Row selection dropdown not found - pagination not needed");
    rowsSet500Flag = true; // Mark as handled so we don't check again
    return true;
  }

  const currentRows = rowSelectionButton
    .querySelector(".button-text")
    ?.textContent.trim();
  console.log(`Current rows setting: ${currentRows}`);

  // If already set to 500, no need to change
  if (currentRows === "500") {
    console.log("Rows already set to 500");
    rowsSet500Flag = true; // Mark as completed
    return true;
  }

  // Need to change to 500 - click the button to open dropdown
  console.log(`Setting rows from ${currentRows} to 500...`);
  rowSelectionButton.click();

  // Wait for dropdown to open
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Find and click the "500" option
  const option500 = Array.from(
    document.querySelectorAll("material-select-dropdown-item")
  ).find((item) => {
    const label = item.querySelector(".label");
    return label && label.textContent.trim() === "500";
  });

  if (option500) {
    console.log("Clicking 500 rows option");
    option500.click();
    await new Promise((resolve) => setTimeout(resolve, 600));

    console.log("Successfully set rows to 500");
    rowsSet500Flag = true; // Mark as completed (only done once)

    return true;
  }

  console.error("500 rows option not found in dropdown");
  return false;
}

// Smart wait helper - polls for a condition with early exit
async function waitForCondition(checkFn, maxWaitMs = 5000, pollIntervalMs = 50) {
  const startTime = Date.now();
  while (Date.now() - startTime < maxWaitMs) {
    const result = checkFn();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
  }
  return null;
}

// Safe message sender - prevents errors when popup is closed
function safeSendMessage(message) {
  try {
    chrome.runtime.sendMessage(message, () => {
      // Ignore errors when popup is closed
      if (chrome.runtime.lastError) {
        // Silently ignore - popup is likely closed
      }
    });
  } catch (e) {
    // Extension context may be invalid
  }
}

// Check if extension context is still valid
function isExtensionContextValid() {
  try {
    return chrome.runtime && chrome.runtime.id;
  } catch (e) {
    return false;
  }
}

// Safe storage get - prevents errors when extension context is invalidated
function safeStorageGet(keys, callback) {
  try {
    if (!isExtensionContextValid()) {
      console.warn("Extension context invalidated, skipping storage get");
      callback({});
      return;
    }
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime.lastError) {
        console.warn("Storage get error:", chrome.runtime.lastError);
        callback({});
        return;
      }
      callback(result);
    });
  } catch (e) {
    console.warn("Extension context invalidated during storage get:", e.message);
    callback({});
  }
}

// Safe storage set - prevents errors when extension context is invalidated
function safeStorageSet(data, callback) {
  try {
    if (!isExtensionContextValid()) {
      console.warn("Extension context invalidated, skipping storage set");
      if (callback) callback(false);
      return;
    }
    chrome.storage.local.set(data, () => {
      if (chrome.runtime.lastError) {
        console.warn("Storage set error:", chrome.runtime.lastError);
        if (callback) callback(false);
        return;
      }
      if (callback) callback(true);
    });
  } catch (e) {
    console.warn("Extension context invalidated during storage set:", e.message);
    if (callback) callback(false);
  }
}

// Safe storage remove - prevents errors when extension context is invalidated
function safeStorageRemove(keys, callback) {
  try {
    if (!isExtensionContextValid()) {
      console.warn("Extension context invalidated, skipping storage remove");
      if (callback) callback(false);
      return;
    }
    chrome.storage.local.remove(keys, () => {
      if (chrome.runtime.lastError) {
        console.warn("Storage remove error:", chrome.runtime.lastError);
        if (callback) callback(false);
        return;
      }
      if (callback) callback(true);
    });
  } catch (e) {
    console.warn("Extension context invalidated during storage remove:", e.message);
    if (callback) callback(false);
  }
}

// Function to check if we're on the home page and navigate to search
async function handleHomePage(useDefaultKeyword = true, initKeyword = null, config = null) {
  const perfConfig = config || getDefaultConfig();
  const currentUrl = window.location.href;

  // Check if we're on the overview page - need to navigate to Keyword Planner first
  if (currentUrl.includes('/overview')) {
    console.log("Detected overview page, navigating to Keyword Planner first...");
    const navigated = await navigateFromOverviewToKeywordPlanner();
    if (!navigated) {
      console.error("Failed to navigate from overview to Keyword Planner");
      return false;
    }
    // Smart wait for home page to load instead of fixed 2000ms
    await waitForCondition(() => {
      return document.querySelector('material-button, [role="button"]');
    }, 3000, 100);
  }

  // Check if we're on the ideas/new page (after clicking Discover new keywords)
  if (currentUrl.includes('/ideas/new')) {
    console.log("Already on keyword ideas page, waiting for page to be ready...");

    // Smart wait for search input - resolves as soon as found
    const searchInput = await waitForCondition(() => {
      return document.querySelector('.search-input[role="textbox"][aria-label="Search input"]');
    }, 5000, 50);

    if (searchInput) {
      console.log("Ideas page ready, search box found");
    }

    console.log("Ideas page loaded, ready to continue");
    return true;
  }

  if (!currentUrl.includes('/home') && !window.location.href.includes('/home')) {
    console.log("Not on home page, skipping home page handler");
    return true; // Already on the right page
  }

  console.log("Detected home page, looking for 'Discover new keywords' button");

  // Smart wait for discover button - resolves as soon as found
  const discoverButton = await waitForCondition(() => {
    // Try to find by text content
    let btn = Array.from(document.querySelectorAll('material-button, button, [role="button"]')).find(b =>
      b.textContent.toLowerCase().includes('discover new keywords')
    );
    if (btn) return btn;

    // Alternative selectors
    btn = document.querySelector('material-card material-button[aria-label*="Discover"]');
    if (btn) return btn;

    return document.querySelector('[class*="card"] material-button, [class*="card"] button');
  }, 5000, 50);

  if (!discoverButton) {
    console.error("Could not find 'Discover new keywords' button");
    return false;
  }

  console.log("Found 'Discover new keywords' button");
  discoverButton.click();

  // Smart wait for search box to appear - resolves immediately when found
  const searchInput = await waitForCondition(() => {
    return document.querySelector('.search-input[role="textbox"][aria-label="Search input"]');
  }, 5000, 50);

  if (searchInput) {
    console.log("Search box appeared on ideas page");
  }

  // If we should use default keyword to initialize the page
  // Do this BEFORE waiting for controls - controls appear AFTER results load
  if (useDefaultKeyword) {
    const keywordToUse = initKeyword || "dhaka";
    console.log(`Inputting initialization keyword '${keywordToUse}' to activate page...`);
    await inputKeywordToSearchBox([keywordToUse], perfConfig);

    // Small delay for input to register
    await new Promise(resolve => setTimeout(resolve, 100));

    // Click Get results to fully initialize the page
    try {
      await clickGetResultsButton(perfConfig);
      console.log(`Clicked Get results with initialization keyword: ${keywordToUse}`);

      // Wait for results to load - this already has smart polling
      await waitForResults(perfConfig);
      console.log("Default search completed, page fully initialized");
    } catch (error) {
      console.log("Could not complete default search, but continuing...");
    }
  }

  // NOW wait for page controls - they appear AFTER results are loaded
  console.log("Waiting for page controls...");
  const controlsReady = await waitForCondition(() => {
    const networkButton = document.querySelector(".network-button .value");
    const locationButton = document.querySelector(".location-button .value");
    return networkButton && locationButton ? true : null;
  }, 3000, 50);

  if (controlsReady) {
    console.log("Page controls are ready");
  } else {
    console.log("Warning: Page controls not found, continuing anyway...");
  }

  console.log("Ideas page fully loaded and ready");

  return true;
}

// Function to input multiple keywords into search box
async function inputKeywordToSearchBox(keywords, config = null) {
  const perfConfig = config || getDefaultConfig();

  // keywords can be a string (single keyword) or array (multiple keywords)
  const keywordArray = Array.isArray(keywords) ? keywords : [keywords];

  // Step 1: Find and remove existing chips/keywords
  const removeButtons = document.querySelectorAll(
    '.delete-button[aria-label="Delete"]'
  );

  if (removeButtons.length > 0) {
    console.log(`Removing ${removeButtons.length} existing keyword(s)...`);
    for (const btn of removeButtons) {
      btn.click();
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  // Step 2: Find the input field
  const searchInput = document.querySelector(
    '.search-input[role="textbox"][aria-label="Search input"]'
  );

  if (!searchInput) {
    console.error("Search input not found");
    return false;
  }

  // Step 3: Input all keywords together separated by commas
  searchInput.value = "";
  searchInput.focus();
  await new Promise((resolve) => setTimeout(resolve, 50));

  // Create comma-separated keyword string
  const keywordString = keywordArray.join(", ");

  // OPTIMIZATION: Fast typing mode or character-by-character
  if (perfConfig.ENABLE_FAST_TYPING) {
    // Fast typing: Direct assignment (saves ~0.5s per keyword input)
    if (perfConfig.ENABLE_TIMING_LOGS) {
      console.log('⚡ Using FAST TYPING mode');
    }
    searchInput.value = keywordString;
    searchInput.dispatchEvent(new Event("input", { bubbles: true, cancelable: true }));
  } else {
    // Traditional: Simulate character-by-character typing
    for (let i = 0; i < keywordString.length; i++) {
      searchInput.value += keywordString[i];
      const inputEvent = new Event("input", { bubbles: true, cancelable: true });
      searchInput.dispatchEvent(inputEvent);
      await new Promise((resolve) => setTimeout(resolve, perfConfig.CHAR_TYPING_DELAY));
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 100));

  console.log(
    `Inputted ${keywordArray.length} keyword(s) as comma-separated string: ${keywordString}`
  );

  // Final cleanup - dispatch events to trigger UI updates
  const changeEvent = new Event("change", { bubbles: true, cancelable: true });
  const blurEvent = new Event("blur", { bubbles: true, cancelable: true });

  searchInput.dispatchEvent(changeEvent);
  searchInput.dispatchEvent(blurEvent);

  // Brief wait for events to process
  await new Promise((resolve) => setTimeout(resolve, 100));

  return true;
}

// Function to click "Get results" button
function clickGetResultsButton(config = null) {
  const perfConfig = config || getDefaultConfig();

  return new Promise((resolve, reject) => {
    let attempts = 0;
    const maxAttempts = 40; // Increased attempts

    const checkForButton = setInterval(() => {
      // Try multiple selectors for the button
      const getResultsButton =
        document.querySelector(
          'material-button.submit-button[aria-disabled="false"]'
        ) ||
        document.querySelector('.submit-button[aria-disabled="false"]') ||
        Array.from(document.querySelectorAll("material-button")).find(
          (btn) =>
            btn.textContent.trim().toLowerCase().includes("get results") &&
            btn.getAttribute("aria-disabled") === "false"
        );

      if (getResultsButton) {
        clearInterval(checkForButton);

        if (perfConfig.ENABLE_TIMING_LOGS) {
          console.log("Found enabled 'Get results' button");
        }

        // Click the button
        getResultsButton.click();

        if (perfConfig.ENABLE_TIMING_LOGS) {
          console.log("Clicked 'Get results' button");
        }

        resolve(true);
      } else if (attempts >= maxAttempts) {
        clearInterval(checkForButton);
        console.error(
          "Get results button not found or disabled after all attempts"
        );
        reject(false);
      }

      attempts++;
    }, perfConfig.BUTTON_POLL_INTERVAL); // Configurable poll interval
  });
}

// Function to wait for results to load
function waitForResults(config = null) {
  const perfConfig = config || getDefaultConfig();

  return new Promise((resolve) => {
    let attempts = 0;
    const maxAttempts = 50; // Wait up to 25 seconds
    let previousRowCount = 0;
    let stableCount = 0;

    const checkForResults = setInterval(() => {
      const keywordTable =
        document.querySelector(".ess-table-canvas") ||
        document.querySelector('div[role="grid"]') ||
        document.querySelector(".particle-table-canvas");

      if (!keywordTable) {
        attempts++;
        if (attempts >= maxAttempts) {
          clearInterval(checkForResults);
          console.log("Timeout waiting for results - table not found");
          resolve(false);
        }
        return;
      }

      const currentRowCount =
        keywordTable.querySelectorAll('[role="row"]').length;
      const hasRows = currentRowCount > 1;

      // Check if row count is stable (not changing)
      if (currentRowCount === previousRowCount && hasRows) {
        stableCount++;
        if (stableCount >= perfConfig.STABILITY_CHECKS) {
          // Wait for configured number of consecutive stable checks
          clearInterval(checkForResults);
          if (perfConfig.ENABLE_TIMING_LOGS) {
            console.log(`Results loaded and stable (${perfConfig.STABILITY_CHECKS} checks)`);
          }
          resolve(true);
        }
      } else {
        stableCount = 0;
        previousRowCount = currentRowCount;
      }

      if (attempts >= maxAttempts) {
        clearInterval(checkForResults);
        console.log("Timeout waiting for results");
        resolve(hasRows);
      }

      attempts++;
    }, perfConfig.POLLING_INTERVAL);
  });
}

// Function to scroll container and load all results
async function scrollAndLoadAllResults(config = null) {
  const perfConfig = config || getDefaultConfig();

  // Find the scrollable container
  const scrollContainer =
    document.querySelector(".awsm-nav-bar-and-content") ||
    document.querySelector('div[class*="awsm-nav-bar-and-content"]') ||
    document.querySelector(".awsm-sub-container > div:last-child");

  if (!scrollContainer) {
    console.log("Scroll container not found");
    return false;
  }

  if (perfConfig.ENABLE_TIMING_LOGS) {
    console.log(`Found scroll container, starting scroll (wait: ${perfConfig.SCROLL_WAIT}ms)...`);
  }

  let previousHeight = 0;
  let currentHeight = scrollContainer.scrollHeight;
  let stableCount = 0;
  let scrollAttempts = 0;
  const maxScrollAttempts = 100;

  while (stableCount < perfConfig.STABILITY_CHECKS && scrollAttempts < maxScrollAttempts) {
    // Scroll to bottom quickly
    scrollContainer.scrollTop = scrollContainer.scrollHeight;

    // Short wait for content to load (configurable)
    await new Promise((resolve) => setTimeout(resolve, perfConfig.SCROLL_WAIT));

    currentHeight = scrollContainer.scrollHeight;

    // Check if height changed (new content loaded)
    if (currentHeight === previousHeight) {
      stableCount++;
    } else {
      stableCount = 0;
      previousHeight = currentHeight;
    }

    scrollAttempts++;
  }

  if (perfConfig.ENABLE_TIMING_LOGS) {
    console.log(
      `Scrolling complete after ${scrollAttempts} attempts. Final height: ${currentHeight}`
    );
  }

  // Wait a bit for final rendering (configurable)
  await new Promise((resolve) => setTimeout(resolve, perfConfig.SETTINGS_BUFFER));

  return true;
}

// Helper function to navigate from overview page to keyword planner
async function navigateFromOverviewToKeywordPlanner() {
  console.log("Detected overview page, navigating to Keyword Planner...");

  // Step 1: Click the "Tools" sidebar button
  const toolsButton = document.querySelector('sidebar-panel[id="navigation.tools"] a[title="Tools"]');
  if (toolsButton) {
    console.log("Clicking Tools button...");
    toolsButton.click();
    await new Promise(resolve => setTimeout(resolve, 800));
  } else {
    console.error("Tools button not found");
    return false;
  }

  // Step 2: Check if Planning section is already expanded
  const planningPanel = document.querySelector('sidebar-panel[id="navigation.tools.planning"]');
  if (!planningPanel) {
    console.error("Planning panel not found");
    return false;
  }

  // Check if Planning section is already expanded by looking at aria-expanded attribute
  const planningButton = planningPanel.querySelector('a[title="Planning"]');
  if (!planningButton) {
    console.error("Planning button not found");
    return false;
  }

  const isExpanded = planningButton.getAttribute('aria-expanded') === 'true';

  console.log(`Planning section expanded state: ${isExpanded} (aria-expanded: ${planningButton.getAttribute('aria-expanded')})`);

  if (isExpanded) {
    console.log("Planning section already expanded (arrow up), skipping Planning button click");
  } else {
    console.log("Planning section collapsed (arrow down), clicking Planning button to expand...");
    planningButton.click();
    await new Promise(resolve => setTimeout(resolve, 800));
  }

  // Step 3: Click the "Keyword Planner" sidebar button
  const kwPlannerButton = document.querySelector('sidebar-panel[id="navigation.tools.planning.keywordPlanner"] a[title="Keyword Planner"]');
  if (kwPlannerButton) {
    console.log("Clicking Keyword Planner button...");
    kwPlannerButton.click();
    await new Promise(resolve => setTimeout(resolve, 2000));
    return true;
  } else {
    console.error("Keyword Planner button not found");
    return false;
  }
}

// Flag to track if rows have been set to 500 in current page load
// Automatically resets when content script reloads (page navigation/refresh)
let rowsSet500Flag = false;

// Main automation function
let automationRunning = false;
let allAutomationData = [];
let stopRequested = false;
let extractProvidedMode = true;
let extractIdeasMode = true;
let volumeLimitThreshold = 1000; // Default volume limit

// Global countdown interval - shared across all automation functions
let countdownUpdateInterval = null;
let currentCycleStartTime = null;
let currentCycleDuration = null;

// Cleanup function for intervals
function cleanupCountdownInterval() {
  if (countdownUpdateInterval) {
    clearInterval(countdownUpdateInterval);
    countdownUpdateInterval = null;
  }
}

// Save state before page unload
function saveStateBeforeUnload() {
  if (automationRunning) {
    // State is already being saved during automation, just cleanup intervals
    cleanupCountdownInterval();
    console.log("Page unloading - cleaned up intervals, state preserved in storage");
  }
}

// Page lifecycle handlers - cleanup on page unload/refresh
window.addEventListener('beforeunload', saveStateBeforeUnload);
window.addEventListener('pagehide', saveStateBeforeUnload);

// Visibility change handler - pause/resume countdown updates
document.addEventListener('visibilitychange', () => {
  if (document.hidden && countdownUpdateInterval) {
    console.log("Page hidden - pausing countdown updates");
  }
});

// Default config function
function getDefaultConfig() {
  return {
    POLLING_INTERVAL: 500,
    SCROLL_WAIT: 200,
    BUTTON_POLL_INTERVAL: 400,
    STABILITY_CHECKS: 3,
    ENABLE_FAST_TYPING: false,
    CHAR_TYPING_DELAY: 30,
    PAGE_STABILITY_WAIT: 2000,
    POST_NAVIGATION_WAIT: 2000,
    SETTINGS_BUFFER: 500,
    RECHECK_SETTINGS_PER_BATCH: true,
    RECHECK_INTERVAL: 600000,
    RECHECK_ON_ERROR: true,
    ENABLE_CYCLES: true,
    CYCLE_DURATION: 600000,
    AUTO_DOWNLOAD: true,
    PERSIST_STATE: true,
    TWO_PHASE_SCRAPE: true,
    ENABLE_TIMING_LOGS: false,
    ENABLE_PERFORMANCE_METRICS: false
  };
}

// Resume automation from a specific batch index
async function resumeAutomationFromBatch(
  keywords,
  batchSize,
  startRow,
  endRow,
  extractProvided,
  extractIdeas,
  startBatchIndex,
  targetLanguage = null,
  volumeLimit = 1000,
  config = null,
  additionalColumnsData = [], // Additional columns data from input file
  keywordObjects = null // Full keyword objects to reconstruct additionalColumnsData if needed
) {
  console.log(`Resuming automation from batch ${startBatchIndex + 1}`);

  // If additionalColumnsData is empty but keywordObjects is available, reconstruct it
  if ((!additionalColumnsData || additionalColumnsData.length === 0) && keywordObjects && keywordObjects.length > 0) {
    console.log('[Resume] Reconstructing additionalColumnsData from keywordObjects');
    additionalColumnsData = keywordObjects.map(kw => {
      if (typeof kw !== 'object') return {};
      const additionalData = {};
      Object.keys(kw).forEach(key => {
        if (key !== 'keyword' && key !== 'language') {
          additionalData[key] = kw[key];
        }
      });
      return additionalData;
    });
    console.log(`[Resume] Reconstructed ${additionalColumnsData.length} additional columns entries`);
  }

  // Use provided config or default
  const perfConfig = config || getDefaultConfig();

  automationRunning = true;
  stopRequested = false;
  extractProvidedMode = extractProvided;
  extractIdeasMode = extractIdeas;
  volumeLimitThreshold = volumeLimit; // Set the global volume limit

  // Persist basic status immediately so the on-page overlay stays accurate even if the popup is closed
  safeStorageSet(
    { isAutomationRunning: true, keywordsLoadedCount: (keywords || []).length },
    () => { }
  );

  // Get accumulated data from storage
  safeStorageGet(['automationResults'], function (result) {
    allAutomationData = result.automationResults || [];
  });

  const effectiveEndRow = endRow !== null ? Math.min(endRow, keywords.length) : keywords.length;

  // Extract just the keyword strings (keywords can be objects or strings)
  const filteredKeywords = keywords.map(kw =>
    typeof kw === 'object' && kw.keyword ? kw.keyword : kw
  );

  // Extract first keyword for page initialization
  const firstKeyword = filteredKeywords.length > 0 ? filteredKeywords[0] : "dhaka";

  if (targetLanguage) {
    console.log(`Resuming with target language: ${targetLanguage}`);
  }
  console.log(`First keyword for initialization: ${firstKeyword}`);

  // Start NEW cycle timer from this point - use global variables
  currentCycleStartTime = Date.now();
  currentCycleDuration = perfConfig.CYCLE_DURATION; // Use configured cycle duration

  // Function to send countdown updates - uses global countdownUpdateInterval
  function startCountdownUpdates() {
    // Clear any existing interval using global cleanup
    cleanupCountdownInterval();

    // Send updates every second
    countdownUpdateInterval = setInterval(() => {
      const elapsed = Date.now() - currentCycleStartTime;
      const remaining = Math.max(0, currentCycleDuration - elapsed);
      const remainingSeconds = Math.ceil(remaining / 1000);

      if (remainingSeconds > 0 && automationRunning) {
        safeSendMessage({
          action: "updateCountdown",
          seconds: remainingSeconds,
          message: "Next auto-download in"
        });
      } else {
        cleanupCountdownInterval();
      }
    }, 1000); // Update every 1 second for smoother countdown
  }

  // Navigate from home page with first keyword to initialize
  console.log("Waiting for home page to fully load before navigation...");

  // Smart wait for page to be ready instead of fixed 2000ms
  await waitForCondition(() => {
    return document.querySelector('material-button, [role="button"]');
  }, 3000, 100);

  const homeHandled = await handleHomePage(true, firstKeyword, perfConfig); // Use first filtered keyword and pass config
  if (!homeHandled) {
    console.error("Failed to handle home page navigation");
    cleanupCountdownInterval();
    automationRunning = false;
    safeStorageSet({ isAutomationRunning: false }, () => { });
    safeSendMessage({ action: "automationStopped" });
    return;
  }

  // Setup configurations with delays between each setting
  console.log("Setting up language, network, location and rows after navigation...");

  // Smart wait for page controls to be ready instead of fixed 2000ms
  await waitForCondition(() => {
    const networkButton = document.querySelector(".network-button .value");
    const locationButton = document.querySelector(".location-button .value");
    return networkButton && locationButton ? true : null;
  }, 3000, 50);

  // Set language FIRST (if specified)
  if (targetLanguage) {
    await ensureCorrectLanguage(targetLanguage);
    await new Promise(resolve => setTimeout(resolve, 150));
  }

  await ensureCorrectNetwork();
  await new Promise(resolve => setTimeout(resolve, 100));
  await ensureCorrectLocation();
  await new Promise(resolve => setTimeout(resolve, 100));
  await ensureRowsSet500();
  await new Promise(resolve => setTimeout(resolve, 150));

  // Input first batch of remaining keywords
  const firstBatchSize = Math.min(batchSize, filteredKeywords.length - (startBatchIndex * batchSize));
  const firstBatchKeywords = filteredKeywords.slice(startBatchIndex * batchSize, startBatchIndex * batchSize + firstBatchSize);

  await inputKeywordToSearchBox(firstBatchKeywords, perfConfig);

  // Smart wait for Get Results button to become enabled instead of fixed 800ms
  await waitForCondition(() => {
    const btn = document.querySelector('material-button.submit-button[aria-disabled="false"]') ||
      document.querySelector('.submit-button[aria-disabled="false"]');
    return btn ? true : null;
  }, 2000, 50);

  // Process remaining batches starting from startBatchIndex
  const totalBatches = Math.ceil(filteredKeywords.length / batchSize);

  // Persist status for overlay + popup restore
  safeStorageSet(
    {
      isAutomationRunning: true,
      keywordsLoadedCount: (keywords || []).length,
      currentProcess: startBatchIndex,
      totalProcess: totalBatches,
    },
    () => { }
  );

  // Inject progress indicator into app bar
  injectProgressIndicator();
  updateProgressIndicator(0, startBatchIndex, totalBatches);

  // Track consecutive failures for auto-recovery
  let consecutiveFailures = 0;
  const MAX_CONSECUTIVE_FAILURES = 3;

  // Helper function to trigger page recovery
  const triggerPageRecovery = (currentBatchIndex) => {
    console.log(`[Recovery] Triggering page recovery after ${consecutiveFailures} consecutive failures`);
    console.log(`[Recovery] Will resume from batch ${currentBatchIndex + 1}`);

    cleanupCountdownInterval();

    // Save state and close/reopen tab to recover
    safeSendMessage({
      action: "closeAndReopenTab",
      continueAutomation: true,
      nextBatchIndex: currentBatchIndex,  // Resume from the failed batch, not the next one
      automationConfig: {
        keywords: filteredKeywords,
        keywordObjects: keywordObjects, // Store full objects to reconstruct additionalColumnsData on resume
        batchSize: batchSize,
        startRow: startRow,
        effectiveEndRow: effectiveEndRow,
        extractProvided: extractProvidedMode,
        extractIdeas: extractIdeasMode,
        language: targetLanguage,
        volumeLimit: volumeLimitThreshold,
        additionalColumnsData: additionalColumnsData // Include additional columns for resume
      }
    });
  };

  for (let batchIndex = startBatchIndex; batchIndex < totalBatches; batchIndex++) {
    if (!automationRunning || stopRequested) {
      console.log("Automation stopped by user");
      cleanupCountdownInterval();
      automationRunning = false;
      safeStorageSet({ isAutomationRunning: false }, () => { });
      safeSendMessage({ action: "automationStopped" });
      return;
    }

    const startIdx = batchIndex * batchSize;
    const endIdx = Math.min(startIdx + batchSize, filteredKeywords.length);
    const batchKeywords = filteredKeywords.slice(startIdx, endIdx);

    // Get additional columns for this batch (use first keyword's additional data)
    const batchAdditionalColumns = additionalColumnsData[startIdx] || {};

    console.log(`Processing batch ${batchIndex + 1}/${totalBatches}: ${batchKeywords.join(", ")}`);

    // Notify popup of progress (1-indexed for user display)
    safeStorageSet(
      {
        isAutomationRunning: true,
        keywordsLoadedCount: (keywords || []).length,
        currentProcess: batchIndex + 1,
        totalProcess: totalBatches,
      },
      () => { }
    );
    safeSendMessage({
      action: "automationProgress",
      current: batchIndex + 1,  // Which keyword/batch we're processing (1-indexed)
      total: totalBatches,      // Total number of keywords/batches
      keyword: batchKeywords.join(", "),
      processedCount: allAutomationData.length,
    });

    // Re-check settings for batches after first
    if (batchIndex > startBatchIndex) {
      // Run settings checks - they return quickly if already correct
      await ensureCorrectNetwork();
      await ensureCorrectLocation();
      await ensureRowsSet500();

      const inputSuccess = await inputKeywordToSearchBox(batchKeywords, perfConfig);
      if (!inputSuccess) {
        console.error(`Failed to input batch: ${batchKeywords.join(", ")}`);
        consecutiveFailures++;
        console.log(`[Recovery] Consecutive failures: ${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}`);

        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          console.log("[Recovery] Max consecutive failures reached, triggering page recovery...");
          triggerPageRecovery(batchIndex);
          return;
        }
        continue;
      }

      // Smart wait for Get Results button instead of fixed 800ms
      await waitForCondition(() => {
        const btn = document.querySelector('material-button.submit-button[aria-disabled="false"]') ||
          document.querySelector('.submit-button[aria-disabled="false"]');
        return btn ? true : null;
      }, 2000, 50);
    }

    if (stopRequested) break;

    // Click Get results
    try {
      await clickGetResultsButton(perfConfig);
    } catch (error) {
      console.error(`Failed to click Get results for batch: ${batchKeywords.join(", ")}`);
      consecutiveFailures++;
      console.log(`[Recovery] Consecutive failures: ${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}`);

      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        console.log("[Recovery] Max consecutive failures reached, triggering page recovery...");
        triggerPageRecovery(batchIndex);
        return;
      }
      continue;
    }

    // Reset consecutive failures on success
    consecutiveFailures = 0;

    if (stopRequested) break;

    // Wait and scrape
    await waitForResults(perfConfig);
    const data = await scrapeAllPages(batchKeywords, perfConfig, batchAdditionalColumns);

    if (data && data.length > 0) {
      let filteredData = data;
      if (!extractProvidedMode || !extractIdeasMode) {
        filteredData = data.filter((kw) => {
          if (extractProvidedMode && kw.section === "provided") return true;
          if (extractIdeasMode && kw.section === "ideas") return true;
          return false;
        });
      }

      allAutomationData = allAutomationData.concat(filteredData);

      // Store immediately
      safeStorageGet(["automationResults"], function (result) {
        const existingData = result.automationResults || [];
        const mergedData = existingData.concat(filteredData);

        safeStorageSet(
          {
            automationResults: mergedData,
            isAutomationRunning: true,
            keywordsLoadedCount: (keywords || []).length,
            currentProcess: batchIndex + 1,
            totalProcess: totalBatches,
          },
          function (success) {
          if (!success) {
            console.warn("Failed to store batch results, but continuing automation");
          }
          safeSendMessage({
            action: "batchComplete",
            batchData: filteredData,
            totalStored: mergedData.length,
            currentBatch: batchIndex + 1,
            totalBatches: totalBatches,
          });

          // Update app bar progress indicator
          updateProgressIndicator(mergedData.length, batchIndex + 1, totalBatches);

          // Start sending periodic countdown updates after first batch completes
          if (batchIndex === startBatchIndex) {
            startCountdownUpdates();
          }
        });
      });
    }

    await new Promise((resolve) => setTimeout(resolve, 200));

    // Check if cycle duration has elapsed since cycle start
    const elapsedTime = Date.now() - currentCycleStartTime;
    const shouldResetCycle = elapsedTime >= currentCycleDuration && batchIndex < totalBatches - 1;

    if (shouldResetCycle) {
      console.log(`Cycle time reached (${Math.floor(elapsedTime / 1000)}s). Downloading and resetting...`);

      const remainingTime = Math.max(0, currentCycleDuration - elapsedTime);
      const remainingSeconds = Math.ceil(remainingTime / 1000);

      // Show countdown
      safeSendMessage({
        action: "startCountdown",
        seconds: remainingSeconds,
        message: "Auto-download and new page in"
      });

      if (remainingTime > 0) {
        await new Promise((resolve) => setTimeout(resolve, remainingTime));
      }

      safeSendMessage({
        action: "triggerAutoDownload"
      });

      await new Promise((resolve) => setTimeout(resolve, 2000));

      console.log("Closing current tab and opening new home page...");
      safeSendMessage({
        action: "closeAndReopenTab",
        continueAutomation: true,
        nextBatchIndex: batchIndex + 1,
        automationConfig: {
          keywords: filteredKeywords,
          keywordObjects: keywordObjects, // Store full objects to reconstruct additionalColumnsData on resume
          batchSize: batchSize,
          startRow: startRow,
          effectiveEndRow: effectiveEndRow,
          extractProvided: extractProvidedMode,
          extractIdeas: extractIdeasMode,
          language: targetLanguage,
          volumeLimit: volumeLimitThreshold,
          additionalColumnsData: additionalColumnsData // Include additional columns for resume
        }
      });

      return;
    }
  }

  // Complete
  cleanupCountdownInterval();
  automationRunning = false;
  safeStorageSet(
    { isAutomationRunning: false, currentProcess: totalBatches, totalProcess: totalBatches },
    () => { }
  );
  safeStorageGet(["automationResults"], function (result) {
    const finalData = result.automationResults || [];
    safeSendMessage({
      action: "automationComplete",
      total: effectiveEndRow - startRow,
      data: finalData,
      autoDownload: true,
    });

    // Show completion state in app bar
    updateProgressIndicator(finalData.length, totalBatches, totalBatches);
  });
}

async function runAutomation(
  keywords,
  batchSize = 1,
  startRow = 0,
  endRow = null,
  extractProvided = true,
  extractIdeas = true,
  targetLanguage = null,
  volumeLimit = 1000,
  config = null,
  resumeFromBatch = 0
) {
  // Use provided config or default
  const perfConfig = config || getDefaultConfig();

  if (perfConfig.ENABLE_TIMING_LOGS) {
    console.log('=== AUTOMATION STARTED WITH CONFIG ===');
    console.log('Polling Interval:', perfConfig.POLLING_INTERVAL + 'ms');
    console.log('Scroll Wait:', perfConfig.SCROLL_WAIT + 'ms');
    console.log('Stability Checks:', perfConfig.STABILITY_CHECKS);
    console.log('Fast Typing:', perfConfig.ENABLE_FAST_TYPING);
    console.log('Re-check Settings Per Batch:', perfConfig.RECHECK_SETTINGS_PER_BATCH);
  }
  automationRunning = true;
  stopRequested = false;
  extractProvidedMode = extractProvided;
  extractIdeasMode = extractIdeas;
  volumeLimitThreshold = volumeLimit; // Set the global volume limit

  // Persist basic status immediately so the on-page overlay stays accurate even if the popup is closed
  safeStorageSet(
    { isAutomationRunning: true, keywordsLoadedCount: (keywords || []).length },
    () => { }
  );

  // If resuming, load existing accumulated data from storage
  if (resumeFromBatch > 0) {
    const existingData = await new Promise(resolve => {
      safeStorageGet(['automationResults'], (result) => {
        resolve(result.automationResults || []);
      });
    });
    allAutomationData = existingData;
    console.log(`Resuming from batch ${resumeFromBatch}, loaded ${allAutomationData.length} existing results`);
  } else {
    allAutomationData = [];
  }

  // Track last settings verification time for conditional re-checks
  let lastSettingsVerificationTime = Date.now();

  // Apply row range filter and extract keyword strings from objects
  const effectiveEndRow =
    endRow !== null ? Math.min(endRow, keywords.length) : keywords.length;
  const filteredKeywordObjects = keywords.slice(startRow, effectiveEndRow);

  // Extract just the keyword strings (keywords can be objects or strings)
  const filteredKeywords = filteredKeywordObjects.map(kw =>
    typeof kw === 'object' && kw.keyword ? kw.keyword : kw
  );

  // Extract additional columns from keyword objects (excluding 'keyword' and 'language')
  const additionalColumnsData = filteredKeywordObjects.map(kw => {
    if (typeof kw !== 'object') return {};
    const additionalData = {};
    Object.keys(kw).forEach(key => {
      if (key !== 'keyword' && key !== 'language') {
        additionalData[key] = kw[key];
      }
    });
    return additionalData;
  });

  // Extract first keyword for page initialization
  const firstKeyword = filteredKeywords.length > 0 ? filteredKeywords[0] : "dhaka";

  // Convert array indices back to Excel row numbers for display
  // startRow is 0-indexed array index, so Excel row = startRow + 2
  // effectiveEndRow is slice end index (exclusive), so Excel row = effectiveEndRow + 1
  const excelStartRow = startRow + 2;
  const excelEndRow = effectiveEndRow + 1;
  console.log(
    `Processing keywords from Excel row ${excelStartRow} to ${excelEndRow} (${filteredKeywords.length
    } keywords)`
  );
  console.log(`First keyword for initialization: ${firstKeyword}`);
  console.log(
    `Extract mode: Provided=${extractProvided}, Ideas=${extractIdeas}`
  );
  if (targetLanguage) {
    console.log(`Target language: ${targetLanguage}`);
  }

  // Ensure batch size is within limits
  batchSize = Math.min(Math.max(1, batchSize), 10);

  // Start timer for configured cycle duration - use global variables
  currentCycleStartTime = Date.now();
  currentCycleDuration = perfConfig.CYCLE_DURATION; // Use configured cycle duration

  // Function to send countdown updates - uses global countdownUpdateInterval
  function startCountdownUpdates() {
    // Clear any existing interval using global cleanup
    cleanupCountdownInterval();

    // Send updates every second
    countdownUpdateInterval = setInterval(() => {
      const elapsed = Date.now() - currentCycleStartTime;
      const remaining = Math.max(0, currentCycleDuration - elapsed);
      const remainingSeconds = Math.ceil(remaining / 1000);

      if (remainingSeconds > 0 && automationRunning) {
        safeSendMessage({
          action: "updateCountdown",
          seconds: remainingSeconds,
          message: "Next auto-download in"
        });
      } else {
        cleanupCountdownInterval();
      }
    }, 1000); // Update every 1 second for smoother countdown
  }

  // First, check if we're on the home page and navigate if needed
  console.log("Checking if on home page...");

  // Navigate to ideas page WITH first keyword to initialize
  const homeHandled = await handleHomePage(true, firstKeyword, perfConfig); // Use first filtered keyword and pass config
  if (!homeHandled) {
    console.error("Failed to handle home page navigation");
    cleanupCountdownInterval();
    automationRunning = false;
    safeStorageSet({ isAutomationRunning: false }, () => { });
    safeSendMessage({ action: "automationStopped" });
    return allAutomationData;
  }

  // Ensure correct language, network, location and rows BEFORE inputting any keywords
  console.log("Setting up language, network, location and rows...");

  // Smart wait for page controls to be ready instead of fixed 2000ms
  await waitForCondition(() => {
    const networkButton = document.querySelector(".network-button .value");
    const locationButton = document.querySelector(".location-button .value");
    return networkButton && locationButton ? true : null;
  }, 3000, 50);

  // Set language FIRST (if specified)
  if (targetLanguage) {
    await ensureCorrectLanguage(targetLanguage);
    await new Promise(resolve => setTimeout(resolve, 150));
  }

  await ensureCorrectNetwork();
  await new Promise(resolve => setTimeout(resolve, 100));
  await ensureCorrectLocation();
  await new Promise(resolve => setTimeout(resolve, 100));
  await ensureRowsSet500();

  // Brief settle time after settings
  await new Promise(resolve => setTimeout(resolve, 200));

  console.log("Setup complete, now inputting first batch of keywords...");

  // NOW input the first batch of keywords AFTER all settings are configured
  // When resuming, input the resume batch's keywords instead of batch 0
  const firstBatchIndex = resumeFromBatch; // 0 for fresh start, or resumeFromBatch for resume
  const firstBatchStart = firstBatchIndex * batchSize;
  const firstBatchEnd = Math.min(firstBatchStart + batchSize, filteredKeywords.length);
  const firstBatchKeywords = filteredKeywords.slice(firstBatchStart, firstBatchEnd);

  const firstInputSuccess = await inputKeywordToSearchBox(firstBatchKeywords, perfConfig);
  if (!firstInputSuccess) {
    console.error(`Failed to input first batch: ${firstBatchKeywords.join(", ")}`);
    cleanupCountdownInterval();
    automationRunning = false;
    safeStorageSet({ isAutomationRunning: false }, () => { });
    safeSendMessage({ action: "automationStopped" });
    return allAutomationData;
  }

  // Smart wait for Get Results button to become enabled instead of fixed 800ms
  await waitForCondition(() => {
    const btn = document.querySelector('material-button.submit-button[aria-disabled="false"]') ||
      document.querySelector('.submit-button[aria-disabled="false"]');
    return btn ? true : null;
  }, 2000, 50);

  console.log("First batch inputted, starting automation...");

  // Process keywords in batches
  const totalBatches = Math.ceil(filteredKeywords.length / batchSize);

  console.log('[Resume Debug] runAutomation - resumeFromBatch:', resumeFromBatch, 'totalBatches:', totalBatches);

  // Persist status for overlay + popup restore
  safeStorageSet(
    {
      isAutomationRunning: true,
      keywordsLoadedCount: (keywords || []).length,
      currentProcess: resumeFromBatch,
      totalProcess: totalBatches,
    },
    () => { }
  );

  // Inject progress indicator into app bar
  injectProgressIndicator();
  updateProgressIndicator(0, resumeFromBatch, totalBatches);

  // Track consecutive failures for auto-recovery
  let consecutiveFailures = 0;
  const MAX_CONSECUTIVE_FAILURES = 3;

  // Helper function to trigger page recovery
  const triggerPageRecovery = (currentBatchIndex) => {
    console.log(`[Recovery] Triggering page recovery after ${consecutiveFailures} consecutive failures`);
    console.log(`[Recovery] Will resume from batch ${currentBatchIndex + 1}`);

    cleanupCountdownInterval();

    // Save state and close/reopen tab to recover
    safeSendMessage({
      action: "closeAndReopenTab",
      continueAutomation: true,
      nextBatchIndex: currentBatchIndex,  // Resume from the failed batch, not the next one
      automationConfig: {
        keywords: filteredKeywords,
        keywordObjects: filteredKeywordObjects, // Store full objects to reconstruct additionalColumnsData on resume
        batchSize: batchSize,
        startRow: startRow,
        effectiveEndRow: effectiveEndRow,
        extractProvided: extractProvidedMode,
        extractIdeas: extractIdeasMode,
        language: targetLanguage,
        volumeLimit: volumeLimitThreshold,
        additionalColumnsData: additionalColumnsData // Include additional columns for resume
      }
    });
  };

  // Start from resumeFromBatch (0 for fresh start, or batch index to resume from)
  for (let batchIndex = resumeFromBatch; batchIndex < totalBatches; batchIndex++) {
    if (!automationRunning || stopRequested) {
      console.log("Automation stopped by user");
      cleanupCountdownInterval();
      automationRunning = false;
      safeStorageSet({ isAutomationRunning: false }, () => { });
      safeSendMessage({ action: "automationStopped" });
      return allAutomationData;
    }

    const startIdx = batchIndex * batchSize;
    const endIdx = Math.min(startIdx + batchSize, filteredKeywords.length);
    const batchKeywords = filteredKeywords.slice(startIdx, endIdx);

    // Get additional columns for this batch (use first keyword's additional data)
    const batchAdditionalColumns = additionalColumnsData[startIdx] || {};

    console.log(
      `Processing batch ${batchIndex + 1}/${totalBatches}: ${batchKeywords.join(
        ", "
      )}`
    );

    // Notify popup of progress (1-indexed for user display)
    safeStorageSet(
      {
        isAutomationRunning: true,
        keywordsLoadedCount: (keywords || []).length,
        currentProcess: batchIndex + 1,
        totalProcess: totalBatches,
      },
      () => { }
    );
    safeSendMessage({
      action: "automationProgress",
      current: batchIndex + 1,  // Which keyword/batch we're processing (1-indexed)
      total: totalBatches,      // Total number of keywords/batches
      keyword: batchKeywords.join(", "),
      processedCount: allAutomationData.length,
    });

    // Conditional settings re-check based on config
    // Skip for first batch (already inputted above) - use resumeFromBatch for resume case
    if (batchIndex > resumeFromBatch) {
      // Determine if we should re-check settings for this batch
      const timeSinceLastCheck = Date.now() - lastSettingsVerificationTime;
      const shouldRecheck = perfConfig.RECHECK_SETTINGS_PER_BATCH ||
        (timeSinceLastCheck >= perfConfig.RECHECK_INTERVAL);

      if (shouldRecheck) {
        if (perfConfig.ENABLE_TIMING_LOGS) {
          console.log(`Re-checking settings for batch ${batchIndex + 1} (per-batch: ${perfConfig.RECHECK_SETTINGS_PER_BATCH}, interval: ${timeSinceLastCheck}ms)...`);
        } else {
          console.log(`Re-checking settings for batch ${batchIndex + 1}...`);
        }

        // Run settings checks - they return quickly if already correct
        await ensureCorrectNetwork();
        await ensureCorrectLocation();
        await ensureRowsSet500();

        // Update last verification time
        lastSettingsVerificationTime = Date.now();
      } else {
        if (perfConfig.ENABLE_TIMING_LOGS) {
          console.log(`Skipping settings re-check for batch ${batchIndex + 1} (last check: ${Math.floor(timeSinceLastCheck / 1000)}s ago)`);
        }
      }

      const inputSuccess = await inputKeywordToSearchBox(batchKeywords, perfConfig);
      if (!inputSuccess) {
        console.error(`Failed to input batch: ${batchKeywords.join(", ")}`);
        consecutiveFailures++;
        console.log(`[Recovery] Consecutive failures: ${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}`);

        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          console.log("[Recovery] Max consecutive failures reached, triggering page recovery...");
          triggerPageRecovery(batchIndex);
          return allAutomationData;
        }
        continue;
      }

      // Smart wait for Get Results button instead of fixed 800ms
      await waitForCondition(() => {
        const btn = document.querySelector('material-button.submit-button[aria-disabled="false"]') ||
          document.querySelector('.submit-button[aria-disabled="false"]');
        return btn ? true : null;
      }, 2000, 50);
    } else {
      console.log("First batch already inputted after setup, skipping input step");
    }

    if (stopRequested) {
      console.log("Stop requested - exiting automation");
      cleanupCountdownInterval();
      automationRunning = false;
      safeStorageSet({ isAutomationRunning: false }, () => { });
      safeSendMessage({ action: "automationStopped" });
      return allAutomationData;
    }

    // Step 2: Click "Get results" button
    try {
      await clickGetResultsButton(perfConfig);
    } catch (error) {
      console.error(
        `Failed to click Get results for batch: ${batchKeywords.join(", ")}`
      );
      consecutiveFailures++;
      console.log(`[Recovery] Consecutive failures: ${consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}`);

      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        console.log("[Recovery] Max consecutive failures reached, triggering page recovery...");
        triggerPageRecovery(batchIndex);
        return allAutomationData;
      }
      continue;
    }

    // Reset consecutive failures on success
    consecutiveFailures = 0;

    if (stopRequested) {
      console.log("Stop requested - exiting automation");
      cleanupCountdownInterval();
      automationRunning = false;
      safeStorageSet({ isAutomationRunning: false }, () => { });
      safeSendMessage({ action: "automationStopped" });
      return allAutomationData;
    }

    // Step 3: Wait for results to load
    await waitForResults(perfConfig);

    // Step 4: Scrape data by scrolling to load all, then scraping (1K+ filtering)
    const data = await scrapeAllPages(batchKeywords, perfConfig, batchAdditionalColumns); // Pass batch keywords, config and additional columns to scraping function
    if (data && data.length > 0) {
      // Filter data based on extraction options
      let filteredData = data;
      if (!extractProvidedMode || !extractIdeasMode) {
        filteredData = data.filter((kw) => {
          if (extractProvidedMode && kw.section === "provided") return true;
          if (extractIdeasMode && kw.section === "ideas") return true;
          return false;
        });
        console.log(
          `Filtered to ${filteredData.length} keywords (Provided: ${extractProvidedMode}, Ideas: ${extractIdeasMode}) from ${data.length} total`
        );
      }

      allAutomationData = allAutomationData.concat(filteredData);
      console.log(
        `Scraped ${filteredData.length
        } keywords for batch: ${batchKeywords.join(", ")}`
      );

      // IMMEDIATELY store to chrome storage after each batch
      safeStorageGet(["automationResults"], function (result) {
        const existingData = result.automationResults || [];
        const mergedData = existingData.concat(filteredData);

        safeStorageSet(
          {
            automationResults: mergedData,
            isAutomationRunning: true,
            keywordsLoadedCount: (keywords || []).length,
            currentProcess: batchIndex + 1,
            totalProcess: totalBatches,
          },
          function (success) {
            if (!success) {
              console.warn("Failed to store batch results, but continuing automation");
            }
            // Notify popup with updated count immediately
            safeSendMessage({
              action: "batchComplete",
              batchData: filteredData,
              totalStored: mergedData.length,
              currentBatch: batchIndex + 1,
              totalBatches: totalBatches,
            });

            // Update app bar progress indicator
            updateProgressIndicator(mergedData.length, batchIndex + 1, totalBatches);

            // Start sending periodic countdown updates after first batch completes
            if (batchIndex === 0) {
              startCountdownUpdates();
            }
          }
        );
      });
    }

    await new Promise((resolve) => setTimeout(resolve, 200));

    // Check if cycle duration has elapsed since cycle start
    const elapsedTime = Date.now() - currentCycleStartTime;
    const shouldResetCycle = elapsedTime >= currentCycleDuration && batchIndex < totalBatches - 1;

    if (shouldResetCycle) {
      console.log(`Cycle time reached (${Math.floor(elapsedTime / 1000)}s). Downloading and resetting...`);

      // Calculate remaining time
      const remainingTime = Math.max(0, currentCycleDuration - elapsedTime);
      const remainingSeconds = Math.ceil(remainingTime / 1000);

      // Show countdown
      safeSendMessage({
        action: "startCountdown",
        seconds: remainingSeconds,
        message: "Auto-download and new page in"
      });

      if (remainingTime > 0) {
        await new Promise((resolve) => setTimeout(resolve, remainingTime));
      }

      // Trigger download of current results
      safeSendMessage({
        action: "triggerAutoDownload"
      });

      await new Promise((resolve) => setTimeout(resolve, 2000)); // Wait for download

      // Close current tab and open new home page tab
      console.log("Closing current tab and opening new home page...");
      safeSendMessage({
        action: "closeAndReopenTab",
        continueAutomation: true,
        nextBatchIndex: batchIndex + 1,
        automationConfig: {
          keywords: filteredKeywords,
          keywordObjects: filteredKeywordObjects, // Store full objects to reconstruct additionalColumnsData on resume
          batchSize: batchSize,
          startRow: startRow,
          effectiveEndRow: effectiveEndRow,
          extractProvided: extractProvidedMode,
          extractIdeas: extractIdeasMode,
          language: targetLanguage,
          volumeLimit: volumeLimitThreshold,
          additionalColumnsData: additionalColumnsData // Include additional columns for resume
        }
      });

      // Exit current automation - it will resume in the new tab
      return allAutomationData;
    }
  }

  // Automation complete
  cleanupCountdownInterval();
  automationRunning = false;
  safeStorageSet(
    { isAutomationRunning: false, currentProcess: totalBatches, totalProcess: totalBatches },
    () => { }
  );
  console.log(
    `Automation complete. Total keywords scraped: ${allAutomationData.length}`
  );

  // Data already stored incrementally, just get final count
  safeStorageGet(["automationResults"], function (result) {
    const finalData = result.automationResults || [];

    console.log(
      `Automation complete. Total stored data: ${finalData.length} items`
    );

    safeSendMessage({
      action: "automationComplete",
      total: effectiveEndRow - startRow,
      data: finalData,
      autoDownload: true,
    });

    // Show completion state in app bar
    updateProgressIndicator(finalData.length, totalBatches, totalBatches);
  });

  return allAutomationData;
}

// Function to observe page changes and auto-scrape when new data loads
function setupPageObserver() {
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.addedNodes.length) {
        // Check if new keyword data has been loaded
        const keywordTable =
          document.querySelector('div[role="grid"]') ||
          document.querySelector(".ess-table-canvas") ||
          document.querySelector(".particle-table-canvas");

        if (keywordTable) {
          // Notify the popup that new data is available
          safeSendMessage({
            action: "dataAvailable",
            hasData: true,
          });
        }
      }
    });
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

// Function to scrape in two phases: provided keywords first, then ideas
async function scrapeAllPages(batchInputKeywords = null, config = null, batchAdditionalColumns = {}) {
  const perfConfig = config || getDefaultConfig();
  const allKeywordData = [];

  // PHASE 1: Click Keyword header and scrape PROVIDED keywords (all volumes)
  // Only run this phase if extractProvidedMode is enabled
  if (extractProvidedMode) {
    if (perfConfig.ENABLE_TIMING_LOGS) {
      console.log("Phase 1: Scraping provided keywords (all volumes)...");
    }
    await ensureKeywordSorting();
    await new Promise((resolve) => setTimeout(resolve, perfConfig.SETTINGS_BUFFER));

    // Scroll and load all results
    await scrollAndLoadAllResults(perfConfig);

    // Scrape provided keywords WITHOUT volume filter
    const providedKeywords = scrapeKeywordData(true, batchInputKeywords); // true = skip volume filter, pass batch keywords

    if (providedKeywords && providedKeywords.length > 0) {
      // Filter to only include 'provided' section
      const onlyProvided = providedKeywords.filter(
        (kw) => kw.section === "provided"
      );
      if (perfConfig.ENABLE_TIMING_LOGS) {
        console.log(
          `Phase 1: Collected ${onlyProvided.length} provided keywords (all volumes)`
        );
      }
      allKeywordData.push(...onlyProvided);
    }
  } else {
    console.log("Phase 1: Skipping provided keywords (extractProvidedMode is disabled)");
  }

  // PHASE 2: Click Search Volume header and scrape KEYWORD IDEAS (>= 1K only)
  // Only run this phase if extractIdeasMode is enabled
  if (extractIdeasMode) {
    if (perfConfig.ENABLE_TIMING_LOGS) {
      console.log("Phase 2: Scraping keyword ideas (>= 1K volume only)...");
    }
    await ensureSearchVolumeSorting();
    await new Promise((resolve) => setTimeout(resolve, perfConfig.SETTINGS_BUFFER));

    // Scroll and load all results again
    await scrollAndLoadAllResults(perfConfig);

    // Scrape keyword ideas WITH volume filter (>= 1K)
    // Note: Provided keywords are also collected here but already filtered by section
    const allKeywordsPhase2 = scrapeKeywordData(false, batchInputKeywords); // false = apply >= 1K filter to ideas only, pass batch keywords

    if (allKeywordsPhase2 && allKeywordsPhase2.length > 0) {
      // Only collect keyword ideas (provided keywords already collected in Phase 1)
      const onlyIdeas = allKeywordsPhase2.filter((kw) => kw.section === "ideas");
      console.log(`Phase 2: Collected ${onlyIdeas.length} keyword ideas (>= 1K)`);
      allKeywordData.push(...onlyIdeas);
    }
  } else {
    console.log("Phase 2: Skipping keyword ideas (extractIdeasMode is disabled)");
  }

  const providedCount = allKeywordData.filter(
    (kw) => kw.section === "provided"
  ).length;
  const ideasCount = allKeywordData.filter(
    (kw) => kw.section === "ideas"
  ).length;
  console.log(
    `Total scraped: ${allKeywordData.length} keywords (${providedCount} provided, ${ideasCount} ideas)`
  );

  // Add additional columns from input to each scraped result
  if (Object.keys(batchAdditionalColumns).length > 0) {
    allKeywordData.forEach(item => {
      Object.keys(batchAdditionalColumns).forEach(key => {
        item[key] = batchAdditionalColumns[key];
      });
    });
    console.log(`Added additional columns to results:`, Object.keys(batchAdditionalColumns));
  }

  return allKeywordData;
}

// Listen for messages from the popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Ping handler for checking if content script is loaded
  if (request.action === "ping") {
    sendResponse({ success: true, loaded: true });
    return true;
  }

  if (request.action === "scrapeData") {
    if (request.scrapeAllPages) {
      scrapeAllPages().then((data) => {
        safeStorageGet(["automationResults"], function (result) {
          const existingData = result.automationResults || [];
          const mergedData = existingData.concat(data);

          safeStorageSet(
            { automationResults: mergedData },
            function (success) {
              if (!success) {
                console.warn("Failed to store scrape results");
              }
              safeSendMessage({
                action: "scrapingComplete",
                data: mergedData,
                autoDownload: true, // Signal to trigger auto-download
              });
            }
          );
        });

        sendResponse({ data: data });
      });
      return true;
    } else {
      const data = scrapeKeywordData();
      sendResponse({ data: data });
    }
  } else if (request.action === "debugPage") {
    // Collect debugging information about the page
    const debugInfo = {
      title: document.title,
      url: window.location.href,
      hasGrid: !!document.querySelector('div[role="grid"]'),
      hasTable: !!document.querySelector("table"),
      hasEssTable: !!document.querySelector(".ess-table-canvas"),
      hasParticleTable: !!document.querySelector(".particle-table-canvas"),
      totalDivs: document.querySelectorAll("div").length,
      possibleTables: document.querySelectorAll(
        '[class*="table"], [class*="grid"]'
      ).length,
      pageTextSample: document.body.textContent.substring(0, 500),
      // Additional debug info
      hasGroupHeaders: !!document.querySelector(".group-header"),
      groupHeaderCount: document.querySelectorAll(".group-header").length,
      hasKeywordElements: !!document.querySelector(".keyword"),
      keywordElementCount: document.querySelectorAll(".keyword").length,
      hasValueTextElements: !!document.querySelector(".value-text"),
      valueTextElementCount: document.querySelectorAll(".value-text").length,
      hasParticleTableRow: !!document.querySelector(".particle-table-row"),
      particleTableRowCount: document.querySelectorAll(".particle-table-row")
        .length,
      hasRoleRow: !!document.querySelector('[role="row"]'),
      roleRowCount: document.querySelectorAll('[role="row"]').length,
      // Sample elements for inspection
      sampleKeywordElements: Array.from(document.querySelectorAll(".keyword"))
        .slice(0, 3)
        .map((el) => el.textContent),
      sampleValueTextElements: Array.from(
        document.querySelectorAll(".value-text")
      )
        .slice(0, 3)
        .map((el) => el.textContent),
      sampleGroupHeaders: Array.from(document.querySelectorAll(".group-header"))
        .slice(0, 3)
        .map((el) => el.textContent),
    };
    sendResponse({ debugInfo: debugInfo });
  } else if (request.action === "startAutomation") {
    const config = request.config || getDefaultConfig();
    const resumeFromBatch = request.resumeFromBatch || 0;
    console.log('Content script received config:', config, 'resumeFromBatch:', resumeFromBatch);

    runAutomation(
      request.keywords,
      request.batchSize || 1,
      typeof request.startRow === "number" ? request.startRow : 0,
      request.endRow !== undefined ? request.endRow : null,
      request.extractProvided !== undefined ? request.extractProvided : true,
      request.extractIdeas !== undefined ? request.extractIdeas : true,
      request.language || null,
      request.volumeLimit !== undefined ? request.volumeLimit : 1000,
      config,
      resumeFromBatch  // Pass resumeFromBatch to runAutomation
    ).then((data) => {
      sendResponse({ success: true, data: data });
    });
    return true;
  } else if (request.action === "stopAutomation") {
    stopRequested = true;
    cleanupCountdownInterval();
    automationRunning = false;
    safeStorageSet({ isAutomationRunning: false }, () => { });
    console.log("Stop requested - stopping automation immediately");
    sendResponse({ success: true, stopped: true });
  } else if (request.action === "getAutomationResults") {
    safeStorageGet(["automationResults"], function (result) {
      sendResponse({ data: result.automationResults || [] });
    });
    return true;
  }
});

// Check if we're on the home page when the content script loads
if (window.location.href.includes('/home')) {
  console.log("Loaded on home page - extension ready to navigate to search");

  // Check if we need to resume automation
  safeStorageGet(['resumeAutomation', 'nextBatchIndex', 'automationConfig'], function (result) {
    if (result.resumeAutomation && result.automationConfig) {
      console.log(`Resuming automation from batch ${result.nextBatchIndex + 1}`);

      // Wait for page to be ready, then resume
      setTimeout(async () => {
        const config = result.automationConfig;
        const startBatchIndex = result.nextBatchIndex;

        // Clear resume flag NOW - right before starting (not before the timeout)
        // This ensures the flag survives if user navigates during the wait
        safeStorageRemove(['resumeAutomation']);

        console.log("Page ready, resuming automation...");

        // Re-inject progress indicator after page reload
        injectProgressIndicator();

        // Resume automation from the next batch
        await resumeAutomationFromBatch(
          config.keywords,
          config.batchSize,
          config.startRow,
          config.effectiveEndRow,
          config.extractProvided,
          config.extractIdeas,
          startBatchIndex,
          config.language,
          config.volumeLimit,
          null, // config
          config.additionalColumnsData || [], // additional columns data
          config.keywordObjects || null // full keyword objects to reconstruct additionalColumnsData if needed
        );
      }, 3000);
    }
  });
} else if (window.location.href.includes('/overview')) {
  console.log("Loaded on overview page - will navigate to Keyword Planner");

  // Check if we need to resume automation
  safeStorageGet(['resumeAutomation', 'nextBatchIndex', 'automationConfig'], function (result) {
    if (result.resumeAutomation && result.automationConfig) {
      console.log("Need to navigate to Keyword Planner first, then resume automation");

      // Wait for page to be ready, navigate to keyword planner, then resume
      setTimeout(async () => {
        const config = result.automationConfig;
        const startBatchIndex = result.nextBatchIndex;

        // Navigate to keyword planner
        const navigated = await navigateFromOverviewToKeywordPlanner();

        if (navigated) {
          console.log("Successfully navigated to Keyword Planner, waiting for page to load...");

          // Wait for keyword planner page to load
          await new Promise(resolve => setTimeout(resolve, 3000));

          // Clear resume flag NOW - right before starting (not before the timeout)
          safeStorageRemove(['resumeAutomation']);

          console.log("Page ready, resuming automation...");

          // Re-inject progress indicator after page reload
          injectProgressIndicator();

          // Resume automation from the next batch
          await resumeAutomationFromBatch(
            config.keywords,
            config.batchSize,
            config.startRow,
            config.effectiveEndRow,
            config.extractProvided,
            config.extractIdeas,
            startBatchIndex,
            config.language,
            config.volumeLimit,
            null, // config
            config.additionalColumnsData || [], // additional columns data
            config.keywordObjects || null // full keyword objects to reconstruct additionalColumnsData if needed
          );
        } else {
          console.error("Failed to navigate to Keyword Planner");
          // Clear the resume flag on failure too
          safeStorageRemove(['resumeAutomation']);
          // Notify user of failure
          safeStorageSet({ isAutomationRunning: false }, () => { });
          safeSendMessage({
            action: "automationStopped",
            data: []
          });
        }
      }, 3000);
    }
  });
}

// Initialize the page observer
setupPageObserver();

// Always show status overlay (even when popup is closed)
initStatusOverlay();

// Notify the popup that the content script is loaded
safeSendMessage({
  action: "contentScriptLoaded",
});
