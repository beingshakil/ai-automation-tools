// Runs on SEMrush Keyword Magic Tool page
(async function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Configuration
  const MAX_COUNTRIES = 10;
  const MIN_VOLUME_THRESHOLD = 500;

  let shouldStop = false;
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "STOP_SCRAPING") {
      shouldStop = true;
      console.log("[KeywordMagic] Stop signal received from background");
    }
    // Respond to PING to indicate content script is ready
    if (msg.type === "PING") {
      console.log("[KeywordMagic] PING received, content script is ready");
      sendResponse({ status: "ready" });
      return true;
    }
  });

  // Enter keyword in the search box
  async function enterKeyword(keyword) {
    // Try multiple selectors:
    // 1. Results page search bar: input[data-test="searchbar_input"]
    // 2. Landing page input: input with "Enter keyword" placeholder or similar
    const searchbarSelectors = [
      'input[data-test="searchbar_input"]',
      'input[placeholder*="Enter keyword"]',
      'input[placeholder*="keyword"]',
      'input[data-test="kmt-input"]',
      'input[type="text"][class*="search"]'
    ];

    let input = null;

    // Wait for any searchbar input to appear (max 5 seconds)
    console.log("[KeywordMagic] Waiting for searchbar input...");

    const startTime = Date.now();
    while (Date.now() - startTime < 5000) {
      for (const selector of searchbarSelectors) {
        input = document.querySelector(selector);
        if (input) {
          console.log(`[KeywordMagic] Found input with selector: ${selector}`);
          break;
        }
      }
      if (input) break;
      await sleep(100);
    }

    if (!input) {
      console.log("[KeywordMagic] Searchbar input not found with any selector");
      return false;
    }

    console.log(`[KeywordMagic] Using input with placeholder: "${input.placeholder}"`)

    // Clear the input first
    input.focus();

    // Try clicking the clear button if it exists (on results page)
    const clearBtn = document.querySelector('button[data-test="searchbar_clear_input"], button[aria-label="Clear"]');
    if (clearBtn) {
      console.log("[KeywordMagic] Clicking clear button");
      clearBtn.click();
      await sleep(300);
    }

    // Clear and fill the input
    input.focus();
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(100);

    // Set the value character by character for better compatibility
    input.value = keyword;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));

    // Also dispatch keyboard events for React-based inputs
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    await sleep(300);

    console.log(`[KeywordMagic] Entered keyword: ${keyword}`);
    return true;
  }

  // Check if we're on the results page (has searchbar_input and keyword table)
  function isOnResultsPage() {
    const hasSearchbar = !!document.querySelector('input[data-test="searchbar_input"]');
    const hasTable = !!document.querySelector('table, [role="table"], [data-ui-name="Table"]');
    return hasSearchbar && hasTable;
  }

  // Check if we're on the landing page (/keywordmagic/start)
  function isOnLandingPage() {
    return window.location.href.includes('/keywordmagic/start') ||
           !!document.querySelector('input[placeholder*="Enter keyword"]');
  }

  // Click the search button
  async function clickSearchButton() {
    // Check if we're on the landing page first
    if (isOnLandingPage()) {
      console.log("[KeywordMagic] On landing page, looking for search button");

      // Look for the search button on landing page - try multiple selectors
      const searchBtn = document.querySelector(
        'button[data-test="searchbar_search_submit"], button[aria-label="Search"], button[data-testid="search-button"], button[type="submit"], button[data-test="kmt-search-button"]'
      );

      if (searchBtn) {
        console.log("[KeywordMagic] Clicking landing page search button");
        searchBtn.click();
        return true;
      }

      // Alternative: look for button with "Search" text
      const buttons = document.querySelectorAll("button");
      for (const btn of buttons) {
        const text = (btn.textContent || "").trim().toLowerCase();
        if (text === "search") {
          console.log("[KeywordMagic] Clicking Search button on landing page");
          btn.click();
          return true;
        }
      }

      // Try pressing Enter on the input as fallback
      const landingInput = document.querySelector('input[placeholder*="Enter keyword"], input[placeholder*="keyword"]');
      if (landingInput) {
        console.log("[KeywordMagic] Pressing Enter on landing page input");
        landingInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
        landingInput.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter", keyCode: 13, bubbles: true }));
        landingInput.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", keyCode: 13, bubbles: true }));
        return true;
      }
    }

    // On results page, find the search button
    if (isOnResultsPage()) {
      // First try the specific data-test selector for the search submit button
      const searchSubmitBtn = document.querySelector('button[data-test="searchbar_search_submit"]');
      if (searchSubmitBtn) {
        console.log("[KeywordMagic] Clicking results page search button (via data-test selector)");
        searchSubmitBtn.click();
        return true;
      }

      // Also try aria-label selector
      const ariaSearchBtn = document.querySelector('button[aria-label="Search"]');
      if (ariaSearchBtn) {
        console.log("[KeywordMagic] Clicking results page search button (via aria-label)");
        ariaSearchBtn.click();
        return true;
      }

      // Fallback: find the button containing the Search SVG icon
      const searchIcons = document.querySelectorAll('svg[data-ui-name="Search"], svg[data-name="Search"]');
      for (const icon of searchIcons) {
        // Find the parent button
        const btn = icon.closest('button');
        if (btn) {
          console.log("[KeywordMagic] Clicking results page search button (via Search icon)");
          btn.click();
          return true;
        }
      }

      // Alternative: Find button adjacent to the searchbar input
      const searchInput = document.querySelector('input[data-test="searchbar_input"]');
      if (searchInput) {
        // Look for a button in the same container
        const container = searchInput.closest('[data-ui-name="Tooltip.Trigger"]')?.parentElement ||
                         searchInput.closest('form') ||
                         searchInput.closest('div[class*="search"]');
        if (container) {
          const btn = container.querySelector('button:not([aria-label="Clear"])');
          if (btn) {
            console.log("[KeywordMagic] Clicking results page search button (via container)");
            btn.click();
            return true;
          }
        }
      }
    }

    // Generic fallback: Find and click any search button
    const searchBtn = document.querySelector(
      'button[data-test="searchbar_search_submit"], button[aria-label="Search"], button[data-testid="search-button"], button[type="submit"]'
    );

    if (searchBtn) {
      console.log("[KeywordMagic] Clicking search button (generic)");
      searchBtn.click();
      return true;
    }

    // Alternative: look for button with "Search" text
    const buttons = document.querySelectorAll("button");
    for (const btn of buttons) {
      const text = (btn.textContent || "").trim().toLowerCase();
      if (text === "search") {
        console.log("[KeywordMagic] Clicking Search button (alt)");
        btn.click();
        return true;
      }
    }

    // Last resort: Press Enter on any search input
    const searchInput = document.querySelector('input[data-test="searchbar_input"], input[placeholder*="keyword"]');
    if (searchInput) {
      console.log("[KeywordMagic] Pressing Enter on search input as fallback");
      searchInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true }));
      searchInput.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter", keyCode: 13, bubbles: true }));
      searchInput.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", keyCode: 13, bubbles: true }));
      return true;
    }

    console.log("[KeywordMagic] Search button not found");
    return false;
  }

  // Wait for results page structure to load (not data, just UI elements)
  async function waitForResultsPage(timeoutMs = 60000) {
    const start = Date.now();
    console.log("[KeywordMagic] Waiting for results page structure...");

    while (Date.now() - start < timeoutMs) {
      if (shouldStop) return false;

      // Look for the country selector - this indicates results page structure is ready
      const countrySelector = document.querySelector('button[data-testid="database-selector"]');

      // Also check for the "All Keywords" tab (indicates filter tabs are loaded)
      const allKeywordsTab = document.querySelector(
        'button[data-ui-name="Pills.Item"][value="0"], button[role="tab"]'
      );

      if (countrySelector && allKeywordsTab) {
        console.log("[KeywordMagic] Results page structure loaded - country selector and tabs found");
        return true;
      }

      await sleep(100); // Fast polling for structure detection
    }

    console.log("[KeywordMagic] Timeout waiting for results page structure");
    return false;
  }

  // Wait for data to load after country change
  // If waitForLoadingFirst is true, wait for loading indicator to appear first (for country changes)
  async function waitForDataLoad(timeoutMs = 15000, waitForLoadingFirst = false) {
    const start = Date.now();

    // Helper to check if loading is in progress
    const isLoading = () => {
      const spinner = document.querySelector('[data-ui-name="Spin"]');
      return !!spinner;
    };

    // Helper to check if data is ready
    const isDataReady = () => {
      if (isLoading()) return false;
      const table = document.querySelector('table, [role="table"], [data-ui-name="Table"]');
      if (table) {
        const rows = table.querySelectorAll('tbody tr, [role="row"]');
        return rows.length > 0;
      }
      return false;
    };

    // If switching countries, first wait for loading to START (spinner appears)
    // This ensures we don't return early with stale data
    if (waitForLoadingFirst) {
      console.log("[KeywordMagic] Waiting for loading to start...");
      const loadingWaitStart = Date.now();
      let loadingDetected = false;

      // Wait up to 3 seconds for loading to start
      while (Date.now() - loadingWaitStart < 3000) {
        if (shouldStop) return false;
        if (isLoading()) {
          loadingDetected = true;
          console.log("[KeywordMagic] Loading started (spinner detected)");
          break;
        }
        await sleep(50);
      }

      if (!loadingDetected) {
        console.log("[KeywordMagic] No loading indicator detected, continuing anyway");
      }
    } else {
      // Immediate check - skip waiting if data already visible (for pagination)
      if (isDataReady()) {
        console.log("[KeywordMagic] Data already loaded");
        return true;
      }
    }

    console.log("[KeywordMagic] Waiting for data to load...");

    while (Date.now() - start < timeoutMs) {
      if (shouldStop) return false;

      if (isDataReady()) {
        console.log("[KeywordMagic] Data loaded");
        return true;
      }

      await sleep(50); // Very fast polling
    }

    console.log("[KeywordMagic] Data load timeout");
    return true; // Continue anyway
  }

  // Click the "All Keywords" tab - always ensure it's selected
  async function clickAllKeywordsTab() {
    // Look for the All Keywords tab/pill
    const tabs = document.querySelectorAll(
      'button[data-ui-name="Pills.Item"], button[role="tab"], [role="tab"]'
    );

    for (const tab of tabs) {
      const text = (tab.textContent || "").trim().toLowerCase();
      if (text.includes("all keywords")) {
        // Check if already selected
        const isSelected = tab.getAttribute("aria-selected") === "true";
        if (isSelected) {
          console.log("[KeywordMagic] All Keywords tab already selected");
          return true;
        }
        console.log("[KeywordMagic] Clicking All Keywords tab");
        tab.click();
        await sleep(50); // Minimal delay - just enough for click to register
        return true;
      }
    }

    console.log("[KeywordMagic] All Keywords tab not found");
    return false;
  }

  // Ensure "All Keywords" is selected (call after page loads or any filter changes)
  async function ensureAllKeywordsSelected() {
    // Check if Broad Match or any other match type is selected
    const tabs = document.querySelectorAll(
      'button[data-ui-name="Pills.Item"], button[role="tab"], [role="tab"]'
    );

    let allKeywordsTab = null;
    let otherTabSelected = false;

    for (const tab of tabs) {
      const text = (tab.textContent || "").trim().toLowerCase();
      const isSelected = tab.getAttribute("aria-selected") === "true";

      if (text.includes("all keywords")) {
        allKeywordsTab = tab;
        if (isSelected) {
          console.log("[KeywordMagic] All Keywords is already selected");
          return true;
        }
      } else if (isSelected && (text.includes("broad match") || text.includes("phrase match") || text.includes("exact match") || text.includes("related"))) {
        otherTabSelected = true;
        console.log(`[KeywordMagic] Found "${text}" selected instead of All Keywords`);
      }
    }

    // If another tab is selected or All Keywords is not selected, click All Keywords
    if (allKeywordsTab && (otherTabSelected || allKeywordsTab.getAttribute("aria-selected") !== "true")) {
      console.log("[KeywordMagic] Switching to All Keywords tab");
      allKeywordsTab.click();

      // Wait for tab to actually be selected (max 800ms - tab selection is fast)
      const tabStart = Date.now();
      while (Date.now() - tabStart < 800) {
        if (allKeywordsTab.getAttribute("aria-selected") === "true") {
          console.log("[KeywordMagic] All Keywords tab now selected");
          break;
        }
        await sleep(30);
      }

      await waitForDataLoad(8000); // Reduced timeout - tab switch data loads fast
      return true;
    }

    return false;
  }

  // Wait for country selector to be ready
  async function waitForCountrySelector(timeoutMs = 10000) {
    const start = Date.now();
    console.log("[KeywordMagic] Waiting for country selector to be ready...");

    while (Date.now() - start < timeoutMs) {
      if (shouldStop) return null;

      const trigger = document.querySelector('button[data-testid="database-selector"]');
      if (trigger) {
        // Check if the button is visible and has content (text indicating it's loaded)
        const textEl = trigger.querySelector('[data-ui-name="LinkTrigger.Text"]');
        if (textEl && textEl.textContent.trim().length > 0) {
          console.log(`[KeywordMagic] Country selector ready with value: ${textEl.textContent.trim()}`);
          return trigger;
        }
      }
      await sleep(100);
    }

    console.log("[KeywordMagic] Timeout waiting for country selector");
    return null;
  }

  // Open country selector dropdown and wait for options to load
  async function openCountryDropdown() {
    // Wait for the country selector to be ready first
    const trigger = await waitForCountrySelector();
    if (!trigger) {
      console.log("[KeywordMagic] Country selector not found or not ready");
      return false;
    }

    trigger.click();
    await sleep(400);

    // Wait for dropdown options to actually appear (up to 3 seconds)
    const optionsStart = Date.now();
    while (Date.now() - optionsStart < 3000) {
      const options = document.querySelectorAll('div[data-ui-name="Select.Option"]');
      if (options.length > 0) {
        console.log(`[KeywordMagic] Country dropdown opened with ${options.length} options`);
        return true;
      }
      await sleep(100);
    }

    console.log("[KeywordMagic] Country dropdown opened but no options found");
    return false;
  }

  // Get list of available countries from dropdown
  function getCountryOptions() {
    const options = document.querySelectorAll('div[data-ui-name="Select.Option"]');
    const countries = [];

    options.forEach((opt) => {
      const value = opt.getAttribute("value");
      const nameEl = opt.querySelector(".sm-database-option__db-name");
      const name = nameEl ? nameEl.textContent.trim() : opt.textContent.trim();
      if (value && name) {
        countries.push({ value, name, element: opt });
      }
    });

    console.log(`[KeywordMagic] Found ${countries.length} countries`);
    return countries;
  }

  // Select a specific country
  async function selectCountry(countryOption) {
    console.log(`[KeywordMagic] Selecting country: ${countryOption.name}`);
    countryOption.element.click();
    await sleep(300); // Reduced delay - waitForDataLoad handles the actual waiting
    // Wait for data to load - use waitForLoadingFirst=true to ensure we wait for fresh data
    await waitForDataLoad(15000, true);
    return true;
  }

  // Get current country name
  function getCurrentCountryName() {
    const trigger = document.querySelector('button[data-testid="database-selector"]');
    if (trigger) {
      const textEl = trigger.querySelector('[data-ui-name="LinkTrigger.Text"]');
      if (textEl) {
        return textEl.textContent.trim();
      }
    }
    return "Unknown";
  }

  // Parse volume string to number (e.g., "5.4K" -> 5400, "1,234" -> 1234)
  function parseVolume(volumeStr) {
    if (!volumeStr || volumeStr === "N/A" || volumeStr === "-") return 0;

    let cleanStr = volumeStr.toString().trim().replace(/,/g, "");

    // Handle K suffix (thousands)
    if (cleanStr.toLowerCase().endsWith("k")) {
      return parseFloat(cleanStr.slice(0, -1)) * 1000;
    }

    // Handle M suffix (millions)
    if (cleanStr.toLowerCase().endsWith("m")) {
      return parseFloat(cleanStr.slice(0, -1)) * 1000000;
    }

    return parseInt(cleanStr, 10) || 0;
  }

  // Scrape keywords and volumes from the table
  function scrapeKeywordsAndVolumes() {
    const results = [];

    // Try to find the table first
    const table = document.querySelector('table, [role="table"], [data-ui-name="Table"]');

    if (table) {
      // Try row-based extraction
      const rows = table.querySelectorAll('tbody tr, [role="row"]');
      console.log(`[KeywordMagic] Found ${rows.length} rows in table`);

      rows.forEach((row) => {
        // Extract keyword using the provided selector
        let keyword = "";
        const keywordEl = row.querySelector(
          '[data-ui-name="Link.Text"], span[data-ui-name="Link.Text"]'
        );
        if (keywordEl) {
          keyword = keywordEl.textContent.trim();
        }

        // Extract volume using the provided selector
        let volume = "";
        const volumeEl = row.querySelector(
          '[data-testid="table-cell-volume"], [role="cell"][data-testid="table-cell-volume"]'
        );
        if (volumeEl) {
          // Get the text content and clean it (remove commas for numbers)
          volume = volumeEl.textContent.trim().replace(/,/g, "");
        }

        if (keyword) {
          results.push({ keyword, volume: volume || "N/A" });
        }
      });
    }

    // Fallback: scan for keyword elements directly if table extraction yielded 0 results
    if (results.length === 0) {
      console.log("[KeywordMagic] Table extraction yielded 0 results, trying fallback");

      const keywordElements = document.querySelectorAll('[data-ui-name="Link.Text"]');
      keywordElements.forEach((kwEl) => {
        const keyword = kwEl.textContent.trim();
        if (keyword) {
          // Try to find volume in nearby elements
          const parent = kwEl.closest('tr') || kwEl.closest('[role="row"]') || kwEl.parentElement?.parentElement?.parentElement;
          let volume = "N/A";
          if (parent) {
            const volEl = parent.querySelector('[data-testid="table-cell-volume"]');
            if (volEl) {
              volume = volEl.textContent.trim().replace(/,/g, "");
            }
          }
          results.push({ keyword, volume });
        }
      });
    }

    console.log(`[KeywordMagic] Scraped ${results.length} keyword-volume pairs`);
    return results;
  }

  // Check if page has keywords with volume >= threshold
  function hasKeywordsAboveThreshold(results, threshold) {
    return results.some((r) => parseVolume(r.volume) >= threshold);
  }

  // Filter keywords by minimum volume
  function filterByMinVolume(results, minVolume) {
    return results.filter((r) => parseVolume(r.volume) >= minVolume);
  }

  // Check if lowest volume on page is still above threshold
  function getLowestVolume(results) {
    if (results.length === 0) return 0;
    let lowest = Infinity;
    results.forEach((r) => {
      const vol = parseVolume(r.volume);
      if (vol > 0 && vol < lowest) {
        lowest = vol;
      }
    });
    return lowest === Infinity ? 0 : lowest;
  }

  // Click next page button
  async function clickNextPage() {
    // Find the Next button by text content
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const textEl = btn.querySelector('span[data-ui-name="Button.Text"]');
      if (textEl && textEl.textContent.trim().toLowerCase() === "next") {
        // Check if button is disabled
        if (btn.disabled || btn.getAttribute("aria-disabled") === "true") {
          console.log("[KeywordMagic] Next button is disabled");
          return false;
        }
        console.log("[KeywordMagic] Clicking Next button");
        btn.click();
        await sleep(50); // Minimal delay - waitForDataLoad handles the rest
        await waitForDataLoad();
        return true;
      }
    }

    // Fallback: look for pagination next button
    const nextBtn = document.querySelector('button[aria-label="Next page"], button[data-ui-name="Pagination.Next"]');
    if (nextBtn && !nextBtn.disabled) {
      console.log("[KeywordMagic] Clicking Next button (fallback)");
      nextBtn.click();
      await sleep(50); // Minimal delay - waitForDataLoad handles the rest
      await waitForDataLoad();
      return true;
    }

    console.log("[KeywordMagic] Next button not found");
    return false;
  }

  // Scrape all keywords from current country with pagination
  // Sends KEYWORD_MAGIC_PAGE_RESULT after each page for incremental display
  async function scrapeCountryWithPagination(countryName, keyword, rowNumber, countryIndex, totalCountries) {
    const allResults = [];
    let pageNum = 1;

    // Scrape first page
    console.log(`[KeywordMagic] Scraping ${countryName} - Page ${pageNum}`);
    let pageResults = scrapeKeywordsAndVolumes();

    // Check if first page has any keywords >= MIN_VOLUME_THRESHOLD
    const hasHighVolume = hasKeywordsAboveThreshold(pageResults, MIN_VOLUME_THRESHOLD);

    if (!hasHighVolume) {
      // No keywords >= 500, take all keywords from first page only
      console.log(`[KeywordMagic] ${countryName} has no keywords >= ${MIN_VOLUME_THRESHOLD}, taking all from page 1`);
      const pageData = pageResults.map((r) => ({ ...r, country: countryName }));
      allResults.push(...pageData);

      // Send page result immediately for display
      chrome.runtime.sendMessage({
        type: "KEYWORD_MAGIC_PAGE_RESULT",
        keyword,
        rowNumber,
        country: countryName,
        pageNum,
        rows: pageData,
        countryIndex,
        totalCountries,
      });

      return allResults;
    }

    // Has high volume keywords - collect those >= MIN_VOLUME_THRESHOLD and paginate
    while (true) {
      if (shouldStop) break;

      // Filter and add keywords >= MIN_VOLUME_THRESHOLD
      const filtered = filterByMinVolume(pageResults, MIN_VOLUME_THRESHOLD);
      const pageData = filtered.map((r) => ({ ...r, country: countryName }));
      allResults.push(...pageData);

      console.log(`[KeywordMagic] Page ${pageNum}: Found ${filtered.length} keywords >= ${MIN_VOLUME_THRESHOLD}`);

      // Send page result immediately for display
      if (pageData.length > 0) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_MAGIC_PAGE_RESULT",
          keyword,
          rowNumber,
          country: countryName,
          pageNum,
          rows: pageData,
          countryIndex,
          totalCountries,
        });
      }

      // Check if lowest volume on page is still >= threshold
      const lowestVol = getLowestVolume(pageResults);
      console.log(`[KeywordMagic] Lowest volume on page: ${lowestVol}`);

      if (lowestVol < MIN_VOLUME_THRESHOLD) {
        // No more high-volume keywords expected on next pages
        console.log(`[KeywordMagic] Lowest volume dropped below ${MIN_VOLUME_THRESHOLD}, stopping pagination`);
        break;
      }

      // Try to go to next page
      const hasNextPage = await clickNextPage();
      if (!hasNextPage) {
        console.log("[KeywordMagic] No more pages");
        break;
      }

      pageNum++;
      pageResults = scrapeKeywordsAndVolumes();

      // Safety check - if no results on page, stop
      if (pageResults.length === 0) {
        console.log("[KeywordMagic] Empty page, stopping");
        break;
      }
    }

    console.log(`[KeywordMagic] Total from ${countryName}: ${allResults.length} keywords`);
    return allResults;
  }

  // Main run function triggered by message from background
  async function runKeywordMagicScrape(keyword, rowNumber) {
    console.log(`[KeywordMagic] Starting scrape for keyword: ${keyword}`);

    try {
      // Step 1: Enter keyword in search box
      const entered = await enterKeyword(keyword);
      if (!entered) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_MAGIC_ERROR",
          keyword,
          rowNumber,
          error: "Could not enter keyword in search box",
        });
        return;
      }

      if (shouldStop) return;
      await sleep(150); // Reduced from 500ms - just enough for input to register

      // Step 2: Click Search button
      const searched = await clickSearchButton();
      if (!searched) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_MAGIC_ERROR",
          keyword,
          rowNumber,
          error: "Could not click Search button",
        });
        return;
      }

      if (shouldStop) return;

      // Step 3: Wait for results page STRUCTURE (not data - we don't want to wait for wrong country's data)
      const resultsLoaded = await waitForResultsPage(60000);
      if (!resultsLoaded) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_MAGIC_ERROR",
          keyword,
          rowNumber,
          error: "Results page did not load",
        });
        return;
      }

      if (shouldStop) return;

      // Step 4: IMMEDIATELY select the top country FIRST before any data loading
      // This prevents scraping data from the wrong pre-selected country
      const allCountryResults = [];
      let countriesProcessed = 0;
      let countriesToProcess = [];

      // Open country dropdown to get list and select top country immediately
      console.log("[KeywordMagic] Opening country dropdown to select top country first...");
      const dropdownOpened = await openCountryDropdown();

      if (!dropdownOpened) {
        // If can't open dropdown, just scrape current country
        console.log("[KeywordMagic] Could not open country dropdown, scraping current country only");

        // Wait for data to load for current country
        await waitForDataLoad(15000, true);
        await ensureAllKeywordsSelected();

        const currentCountry = getCurrentCountryName();
        const results = await scrapeCountryWithPagination(currentCountry, keyword, rowNumber, 1, 1);
        allCountryResults.push(...results);
        countriesProcessed = 1;
      } else {
        // Get available countries
        const countries = getCountryOptions();
        countriesToProcess = countries.slice(0, MAX_COUNTRIES);

        if (countriesToProcess.length > 0) {
          // Select the FIRST (top) country immediately - don't close dropdown, just click
          const topCountry = countriesToProcess[0];
          const preSelectedCountry = getCurrentCountryName();
          console.log(`[KeywordMagic] Pre-selected country: ${preSelectedCountry}, Top country: ${topCountry.name}`);
          console.log(`[KeywordMagic] Selecting top country immediately: ${topCountry.name}`);

          // Click the top country directly (dropdown is already open)
          topCountry.element.click();
          await sleep(500); // Wait for click to register

          // Verify that the top country is now selected
          let verifyAttempts = 0;
          const maxVerifyAttempts = 10;
          while (verifyAttempts < maxVerifyAttempts) {
            const currentCountry = getCurrentCountryName();
            if (currentCountry === topCountry.name) {
              console.log(`[KeywordMagic] Verified: Top country ${topCountry.name} is now selected`);
              break;
            }
            console.log(`[KeywordMagic] Waiting for country change... Current: ${currentCountry}, Expected: ${topCountry.name}`);
            await sleep(300);
            verifyAttempts++;
          }

          if (verifyAttempts >= maxVerifyAttempts) {
            console.log(`[KeywordMagic] WARNING: Could not verify top country selection, proceeding anyway`);
          }

          // Wait for data to load for the top country
          await waitForDataLoad(15000, true);

          // NOW ensure "All Keywords" tab is selected (after correct country is loaded)
          await ensureAllKeywordsSelected();

          if (shouldStop) return;

          // Send progress update for first country
          chrome.runtime.sendMessage({
            type: "KEYWORD_MAGIC_COUNTRY_PROGRESS",
            keyword,
            rowNumber,
            currentCountry: topCountry.name,
            countryIndex: 1,
            totalCountries: countriesToProcess.length,
          });

          // Scrape first country
          const firstCountryResults = await scrapeCountryWithPagination(
            topCountry.name,
            keyword,
            rowNumber,
            1,
            countriesToProcess.length
          );
          allCountryResults.push(...firstCountryResults);
          countriesProcessed = 1;

          // Send country completion notification
          chrome.runtime.sendMessage({
            type: "KEYWORD_MAGIC_COUNTRY_COMPLETE",
            keyword,
            rowNumber,
            country: topCountry.name,
            totalRows: firstCountryResults.length,
            countryIndex: 1,
            totalCountries: countriesToProcess.length,
          });
        }

        // Process remaining countries (starting from index 1)
        for (let i = 1; i < countriesToProcess.length; i++) {
          if (shouldStop) break;

          const country = countriesToProcess[i];
          countriesProcessed = i + 1;

          // Send progress update
          chrome.runtime.sendMessage({
            type: "KEYWORD_MAGIC_COUNTRY_PROGRESS",
            keyword,
            rowNumber,
            currentCountry: country.name,
            countryIndex: i + 1,
            totalCountries: countriesToProcess.length,
          });

          // Open dropdown and select country
          await openCountryDropdown();
          await sleep(200); // Reduced delay - options load quickly after dropdown opens

          // Re-fetch country options (DOM may have changed)
          const freshCountries = getCountryOptions();
          const targetCountry = freshCountries.find((c) => c.value === country.value);

          if (targetCountry) {
            await selectCountry(targetCountry);
            // No extra sleep needed - selectCountry already waits for data load

            // Ensure "All Keywords" is still selected after country change
            await ensureAllKeywordsSelected();

            // Scrape this country with pagination (sends KEYWORD_MAGIC_PAGE_RESULT for each page)
            const countryResults = await scrapeCountryWithPagination(
              targetCountry.name,
              keyword,
              rowNumber,
              i + 1,
              countriesToProcess.length
            );
            allCountryResults.push(...countryResults);

            // Send country completion notification
            chrome.runtime.sendMessage({
              type: "KEYWORD_MAGIC_COUNTRY_COMPLETE",
              keyword,
              rowNumber,
              country: targetCountry.name,
              totalRows: countryResults.length,
              countryIndex: i + 1,
              totalCountries: countriesToProcess.length,
            });
          }
        }
      }

      // Send final complete results
      chrome.runtime.sendMessage({
        type: "KEYWORD_MAGIC_RESULT",
        keyword,
        rowNumber,
        rows: allCountryResults,
        countriesProcessed,
      });

      console.log(`[KeywordMagic] Completed scrape for ${keyword}, found ${allCountryResults.length} keywords from ${countriesProcessed} countries`);
    } catch (error) {
      console.error("[KeywordMagic] Error during scrape:", error);
      chrome.runtime.sendMessage({
        type: "KEYWORD_MAGIC_ERROR",
        keyword,
        rowNumber,
        error: error.message,
      });
    }
  }

  // Listen for messages from background script
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "RUN_KEYWORD_MAGIC") {
      (async () => {
        const [runningStatus, stopStatus] = await Promise.all([
          chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).catch(() => null),
          chrome.runtime.sendMessage({ type: "CHECK_STOP_STATUS" }).catch(() => null),
        ]);

        if (!runningStatus?.isKeywordMagicRunning || stopStatus?.stopRequested) {
          console.log("[KeywordMagic] Ignoring RUN_KEYWORD_MAGIC (not running or stop requested).");
          return;
        }

        shouldStop = false;
        const { keyword, rowNumber } = msg;
        runKeywordMagicScrape(keyword, rowNumber);
      })();
    }
  });

  console.log("[KeywordMagic] Content script loaded and ready");
})();
