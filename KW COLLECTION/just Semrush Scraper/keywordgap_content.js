// Runs on SEMrush Keyword Gap page
(async function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let shouldStop = false;
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "STOP_SCRAPING") {
      shouldStop = true;
      console.log("[KeywordGap] Stop signal received from background");
    }
    // Respond to PING to indicate content script is ready
    if (msg.type === "PING") {
      console.log("[KeywordGap] PING received, content script is ready");
      sendResponse({ status: "ready" });
      return true;
    }
  });

  // Find all URL input fields on the Keyword Gap page
  function findUrlInputs() {
    // Selector: input[data-at="competitor-value"]
    const inputs = document.querySelectorAll('input[data-at="competitor-value"]');
    return Array.from(inputs);
  }

  // Click the "Add up to 3 competitors" button to show more input fields
  async function clickAddCompetitorsButton() {
    // Look for the button with text "Add up to 3 competitors"
    const buttons = document.querySelectorAll('span[data-ui-name="Button.Text"], button');
    for (const btn of buttons) {
      const text = (btn.textContent || "").trim().toLowerCase();
      if (text.includes("add up to") && text.includes("competitor")) {
        console.log("[KeywordGap] Clicking 'Add up to 3 competitors' button");
        btn.click();
        await sleep(1000);
        return true;
      }
    }

    // Alternative: click parent button if span found
    const spans = document.querySelectorAll('span');
    for (const span of spans) {
      const text = (span.textContent || "").trim().toLowerCase();
      if (text.includes("add up to") && text.includes("competitor")) {
        const parentBtn = span.closest('button') || span.parentElement;
        if (parentBtn) {
          console.log("[KeywordGap] Clicking parent of 'Add up to 3 competitors'");
          parentBtn.click();
          await sleep(1000);
          return true;
        }
      }
    }

    console.log("[KeywordGap] 'Add competitors' button not found");
    return false;
  }

  // Find and click the dropdown trigger for a specific input
  async function openDropdownForInput(inputIndex) {
    // Find all dropdown triggers (Select.Trigger buttons)
    const triggers = document.querySelectorAll(
      'button[data-ui-name="Select.Trigger"], [aria-haspopup="listbox"]'
    );

    // The triggers should correspond to the inputs - find the one for this input
    // Usually they're in the same row/container
    const inputs = findUrlInputs();
    if (inputIndex >= inputs.length) return false;

    const input = inputs[inputIndex];
    const container = input.closest('div[class*="SBox"]')?.parentElement?.parentElement?.parentElement;

    if (container) {
      const trigger = container.querySelector('button[data-ui-name="Select.Trigger"]');
      if (trigger) {
        console.log(`[KeywordGap] Opening dropdown for input ${inputIndex + 1}`);
        trigger.click();
        await sleep(500);
        return true;
      }
    }

    return false;
  }

  // Select "Exact URL" option from the currently open dropdown
  async function selectExactUrlOption() {
    // Selector: div[data-ui-name="Select.Option"][data-at="option-url"] or value="url"
    const options = document.querySelectorAll(
      '[data-ui-name="Select.Option"][data-at="option-url"], [data-ui-name="Select.Option"][value="url"], [role="option"]'
    );

    for (const option of options) {
      const text = (option.textContent || "").trim().toLowerCase();
      const value = option.getAttribute("value") || "";
      const dataAt = option.getAttribute("data-at") || "";

      if (text === "exact url" || value === "url" || dataAt === "option-url") {
        console.log('[KeywordGap] Selecting "Exact URL" option');
        option.click();
        await sleep(300);
        return true;
      }
    }

    console.log("[KeywordGap] Exact URL option not found");
    return false;
  }

  // Fill URL inputs with our URL and competitor URLs
  async function fillUrlInputs(ourUrl, competitors) {
    // First, click "Add up to 3 competitors" to show all 5 input fields
    await clickAddCompetitorsButton();
    await sleep(500);

    const inputs = findUrlInputs();
    console.log(`[KeywordGap] Found ${inputs.length} URL input fields`);

    if (inputs.length < 2) {
      console.log("[KeywordGap] Not enough input fields found");
      return false;
    }

    // First input is for "You" (our website)
    // Remaining inputs are for competitors
    const allUrls = [ourUrl, ...competitors];

    for (let i = 0; i < Math.min(allUrls.length, inputs.length); i++) {
      const input = inputs[i];
      const url = allUrls[i];

      // Clear and fill the input
      input.focus();
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(100);

      input.value = url;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await sleep(300);

      console.log(`[KeywordGap] Filled input ${i + 1} with: ${url}`);

      // Open dropdown and select "Exact URL" for this input
      const dropdownOpened = await openDropdownForInput(i);
      if (dropdownOpened) {
        await selectExactUrlOption();
      }

      await sleep(200);
    }

    return true;
  }

  // Click the Compare button
  async function clickCompareButton() {
    // Look for the Compare button
    const buttons = document.querySelectorAll("button");
    for (const btn of buttons) {
      const text = (btn.textContent || "").trim().toLowerCase();
      if (text === "compare") {
        console.log("[KeywordGap] Clicking Compare button");
        btn.click();
        return true;
      }
    }

    // Alternative: look for button with specific class or attribute
    const compareBtn = document.querySelector(
      'button[data-at="compare-button"], button[class*="primary"]'
    );
    if (compareBtn) {
      const text = (compareBtn.textContent || "").toLowerCase();
      if (text.includes("compare")) {
        console.log("[KeywordGap] Clicking Compare button (alt)");
        compareBtn.click();
        return true;
      }
    }

    console.log("[KeywordGap] Compare button not found");
    return false;
  }

  // Wait for results page to load
  async function waitForResultsPage(timeoutMs = 60000) {
    const start = Date.now();
    console.log("[KeywordGap] Waiting for results page...");

    while (Date.now() - start < timeoutMs) {
      if (shouldStop) return false;

      // Look for the Missing tab or keyword table
      const tabs = document.querySelectorAll('[data-ui-name="Ellipsis"], [data-ui-name="Box"]');
      for (const tab of tabs) {
        const text = (tab.textContent || "").trim().toLowerCase();
        if (text.includes("missing")) {
          console.log("[KeywordGap] Results page loaded - Missing tab found");
          return true;
        }
      }

      // Also check for keyword table
      const table = document.querySelector('table, [role="table"], [data-at="table"]');
      if (table) {
        const rows = table.querySelectorAll('[data-at="table-row"], tbody tr');
        if (rows.length > 0) {
          console.log("[KeywordGap] Results page loaded - table with rows found");
          return true;
        }
      }

      await sleep(1000);
    }

    console.log("[KeywordGap] Timeout waiting for results page");
    return false;
  }

  // Click the "Missing" tab
  async function clickMissingTab() {
    // Based on selector: <div data-ui-name="Ellipsis">Missing</div>
    const elements = document.querySelectorAll(
      '[data-ui-name="Ellipsis"], [data-ui-name="Box"], button, [role="tab"]'
    );

    for (const el of elements) {
      const text = (el.textContent || "").trim().toLowerCase();
      if (text === "missing" || text.startsWith("missing ")) {
        console.log("[KeywordGap] Clicking Missing tab");
        el.click();
        await sleep(3000); // Wait for data to load
        return true;
      }
    }

    console.log("[KeywordGap] Missing tab not found");
    return false;
  }

  // Scrape keywords and volumes from the table
  function scrapeKeywordsAndVolumes() {
    const results = [];

    // Based on provided selectors:
    // Keyword: <span data-ui-name="Link.Text">time in bangladesh</span>
    // Volume: <div data-ui-name="Box" aria-label="Volume: 12100">12.1K</div>

    // Try to find the table first
    const table = document.querySelector('table, [role="table"], [data-ui-name="Table"]');

    if (table) {
      // Try row-based extraction
      const rows = table.querySelectorAll('[data-at="table-row"], tbody tr, [role="row"]');
      console.log(`[KeywordGap] Found ${rows.length} rows in table`);

      rows.forEach((row) => {
        // Extract keyword
        let keyword = "";
        const keywordEl = row.querySelector(
          '[data-ui-name="Link.Text"], span[data-ui-name="Link.Text"], [data-at="display-keyword"] span'
        );
        if (keywordEl) {
          keyword = keywordEl.textContent.trim();
        }

        // Extract volume
        let volume = "";
        const volumeEl = row.querySelector(
          '[aria-label^="Volume"], [data-ui-name="Box"][aria-label^="Volume"]'
        );
        if (volumeEl) {
          // Get the aria-label for full number
          const ariaLabel = volumeEl.getAttribute("aria-label") || "";
          const match = ariaLabel.match(/Volume:\s*(\d+)/);
          if (match) {
            volume = match[1];
          } else {
            volume = volumeEl.textContent.trim();
          }
        }

        if (keyword) {
          results.push({ keyword, volume: volume || "N/A" });
        }
      });
    }

    // Fallback: scan for keyword elements directly
    if (results.length === 0) {
      console.log("[KeywordGap] Table extraction yielded 0 results, trying fallback");

      const keywordElements = document.querySelectorAll('[data-ui-name="Link.Text"]');
      keywordElements.forEach((kwEl) => {
        const keyword = kwEl.textContent.trim();
        if (keyword) {
          // Try to find volume in nearby elements
          const parent = kwEl.closest('[data-at="table-row"]') || kwEl.closest("tr") || kwEl.parentElement?.parentElement;
          let volume = "N/A";
          if (parent) {
            const volEl = parent.querySelector('[aria-label^="Volume"]');
            if (volEl) {
              const ariaLabel = volEl.getAttribute("aria-label") || "";
              const match = ariaLabel.match(/Volume:\s*(\d+)/);
              if (match) {
                volume = match[1];
              } else {
                volume = volEl.textContent.trim();
              }
            }
          }
          results.push({ keyword, volume });
        }
      });
    }

    console.log(`[KeywordGap] Scraped ${results.length} keyword-volume pairs`);
    return results;
  }

  // Main run function triggered by message from background
  async function runKeywordGapScrape(ourUrl, competitors, rowNumber) {
    console.log(`[KeywordGap] Starting scrape for: ${ourUrl}`);
    console.log(`[KeywordGap] Competitors: ${competitors.join(", ")}`);

    try {
      // Step 1: Fill URL inputs
      const filled = await fillUrlInputs(ourUrl, competitors);
      if (!filled) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_GAP_ERROR",
          ourUrl,
          rowNumber,
          error: "Could not fill URL inputs",
        });
        return;
      }

      if (shouldStop) return;
      await sleep(1000);

      // Step 2: Click Compare button
      const compared = await clickCompareButton();
      if (!compared) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_GAP_ERROR",
          ourUrl,
          rowNumber,
          error: "Could not click Compare button",
        });
        return;
      }

      if (shouldStop) return;

      // Step 3: Wait for results page
      const resultsLoaded = await waitForResultsPage(60000);
      if (!resultsLoaded) {
        chrome.runtime.sendMessage({
          type: "KEYWORD_GAP_ERROR",
          ourUrl,
          rowNumber,
          error: "Results page did not load",
        });
        return;
      }

      if (shouldStop) return;

      // Step 4: Click Missing tab
      const missingClicked = await clickMissingTab();
      if (!missingClicked) {
        console.log("[KeywordGap] Could not click Missing tab, trying to scrape anyway");
      }

      if (shouldStop) return;
      await sleep(3000); // Wait for data to load

      // Step 5: Scrape keywords and volumes
      const results = scrapeKeywordsAndVolumes();

      // Send results back to background
      chrome.runtime.sendMessage({
        type: "KEYWORD_GAP_RESULT",
        ourUrl,
        rowNumber,
        rows: results,
      });

      console.log(`[KeywordGap] Completed scrape for ${ourUrl}, found ${results.length} keywords`);
    } catch (error) {
      console.error("[KeywordGap] Error during scrape:", error);
      chrome.runtime.sendMessage({
        type: "KEYWORD_GAP_ERROR",
        ourUrl,
        rowNumber,
        error: error.message,
      });
    }
  }

  // Listen for messages from background script
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "RUN_KEYWORD_GAP") {
      (async () => {
        const [runningStatus, stopStatus] = await Promise.all([
          chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).catch(() => null),
          chrome.runtime.sendMessage({ type: "CHECK_STOP_STATUS" }).catch(() => null),
        ]);

        if (!runningStatus?.isKeywordGapRunning || stopStatus?.stopRequested) {
          console.log("[KeywordGap] Ignoring RUN_KEYWORD_GAP (not running or stop requested).");
          return;
        }

        shouldStop = false;
        const { ourUrl, competitors, rowNumber } = msg;
        runKeywordGapScrape(ourUrl, competitors, rowNumber);
      })();
    }
  });

  console.log("[KeywordGap] Content script loaded and ready");
})();
