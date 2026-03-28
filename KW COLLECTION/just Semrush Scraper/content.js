// Runs on SEMrush Organic Positions page
(async function () {
  const __CONTENT_GUARD_FLAG__ = "__kwCollectionSemrushScraper_content_loaded_v1";
  if (window[__CONTENT_GUARD_FLAG__]) {
    // Prevent duplicate injections (e.g., background executeScript retries) which can cause
    // multiple RUN_SCRAPE listeners and repeated "search" actions without scraping.
    console.debug("[Content] Duplicate content.js injection detected; skipping.");
    return;
  }
  window[__CONTENT_GUARD_FLAG__] = true;

  // Check if we're on a login/access page and handle it
  (async function checkLoginPages() {
    const currentUrl = window.location.href;

    if (currentUrl.includes("member.digitavision.com")) {
      console.log("[Content] Detected digitavision member page, waiting for login flow...");
      // Wait for login_content.js to handle the login
      await new Promise(resolve => setTimeout(resolve, 3000));
      return; // Exit early, let login_content.js handle this
    }

    // Check if we're on the home page and redirect based on scrape mode
    if (currentUrl.includes("smrs.digitavision.com/home")) {
      console.log("[Content] Detected home page, checking background run state...");

      const [runningStatus, stopStatus] = await Promise.all([
        chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).catch(() => null),
        chrome.runtime.sendMessage({ type: "CHECK_STOP_STATUS" }).catch(() => null),
      ]);

      const isAnyRunning = !!runningStatus?.isRunning;
      const isStopRequested = !!stopStatus?.stopRequested;

      if (!isAnyRunning || isStopRequested) {
        sessionStorage.removeItem("autoStartFromHome"); // legacy cleanup
        console.log("[Content] Not running (or stop requested); staying on home page.");
        return;
      }

      // Redirect based on which process is currently running (not based on saved mode).
      if (runningStatus?.isKeywordGapRunning) {
        console.log("[Content] Redirecting to Keyword Gap page (run in progress)...");
        window.location.href =
          "https://smrs.digitavision.com/analytics/keywordgap/?rankType=common&db=us";
      } else if (runningStatus?.isKeywordMagicRunning) {
        console.log("[Content] Redirecting to Keyword Magic Tool page (run in progress)...");
        window.location.href = "https://smrs.digitavision.com/analytics/keywordmagic/start";
      } else if (runningStatus?.isSemrushRunning) {
        console.log("[Content] Redirecting to organic positions (run in progress)...");
        window.location.href =
          "https://smrs.digitavision.com/analytics/organic/positions/?db=uk&searchType=url";
      } else {
        console.log("[Content] Running status unknown; not redirecting.");
        return;
      }
      return; // Exit early, page will reload
    }
  })();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let shouldStop = false;
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "STOP_SCRAPING") {
      shouldStop = true;
      console.log("Stop signal received from background");
    }

    if (msg.type === "GET_COUNTRY_LIST") {
      (async () => {
        try {
          const opened = await clickCountrySelector();
          if (!opened) {
            sendResponse({ success: false, error: "Country selector not found" });
            return;
          }

          const scrollContainer = getCountryDropdownScrollContainer();
          const seen = new Set();
          const orderedNames = [];
          const maxScrolls = 300;

          if (scrollContainer) {
            scrollContainer.scrollTop = 0;
            scrollContainer.dispatchEvent(new Event("scroll", { bubbles: true }));
            await sleep(200);
          }

          for (let i = 0; i < maxScrolls; i++) {
            const countryElements = await getCountryElements();
            (countryElements || []).forEach((el) => {
              const n = getCountryName(el);
              if (!n || n === "Unknown") return;
              if (!seen.has(n)) {
                seen.add(n);
                orderedNames.push(n);
              }
            });

            if (!scrollContainer) break;

            const atBottom =
              scrollContainer.scrollTop + scrollContainer.clientHeight >=
              scrollContainer.scrollHeight - 5;
            if (atBottom) break;

            const before = scrollContainer.scrollTop;
            scrollContainer.scrollTop = before + scrollContainer.clientHeight;
            scrollContainer.dispatchEvent(new Event("scroll", { bubbles: true }));
            await sleep(200);

            if (scrollContainer.scrollTop === before) break;
          }

          // Best-effort close dropdown
          try {
            document.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Escape",
                code: "Escape",
                bubbles: true,
              })
            );
            document.body?.click();
          } catch (e) {
            // ignore
          }

          sendResponse({
            success: true,
            countries: orderedNames.map((name) => ({ name })),
          });
        } catch (e) {
          sendResponse({ success: false, error: e?.message || String(e) });
        }
      })();
      return true;
    }

    // Respond to PING to indicate content script is ready
    if (msg.type === "PING") {
      console.log("[Content] PING received, content script is ready");
      sendResponse({ status: "ready" });
      return true;
    }
  });

  function getSiteFromUrl() {
    try {
      const u = new URL(location.href);
      const q = u.searchParams.get("q") || "";
      return decodeURIComponent(q);
    } catch (e) {
      return location.href;
    }
  }

  function isLikelyOrganicPositionsKeywordsTable(el) {
    const root = el?.querySelector ? el : null;
    if (!root) return false;

    // Strong signals: SEMrush keyword tables often use named cells.
    if (root.querySelector('[name="keyword"], [name="phrase"]')) return true;

    // Header/text heuristics (avoid "Distribution by Country" tables).
    const headerText = normalizeText(
      (root.querySelector("thead")?.textContent || root.textContent || "").slice(0, 5000)
    );
    const hasKeyword = headerText.includes("keyword");
    const hasPosition = headerText.includes("position");
    return hasKeyword && hasPosition;
  }

  async function waitForTable(timeoutMs = 30000) {
    const start = Date.now();
    console.log(`Waiting for table to load (timeout: ${timeoutMs}ms)...`);

    while (Date.now() - start < timeoutMs) {
      // Fast-path: if the explicit "no data" banner is present, bail out immediately
      const noDataTitleFast = document.querySelector('[data-at="nf-title"]');
      if (noDataTitleFast) {
        const t = noDataTitleFast.textContent || "";
        if (
          t.includes("We couldn't find any data") ||
          t.includes("Nothing found")
        ) {
          console.log(
            "waitForTable: No data banner detected – short-circuiting"
          );
          return null;
        }
      }
      // Check for error messages first
      const errorMessages = [
        "Something went wrong",
        "We are aware of the issue",
        "Please try again later",
        "Error loading data",
        "Service temporarily unavailable",
        "Something went wrong",
      ];

      const pageText = document.body?.textContent || "";
      const hasError = errorMessages.some((msg) => pageText.includes(msg));
      if (hasError) {
        console.log("waitForTable: Error message detected on page");
        return null;
      }

      // Try multiple table detection strategies
      const tableSelectors = [
        "#cl-position-table table",
        "#cl-position-table [role=\"table\"]",
        "#cl-position-table",
        "#cl-position-changes-table",
        'table[data-testid*="table"]',
        ".sem-table",
        ".sem-table-container table",
        ".positions-table",
        ".organic-research-table",
        'table[class*="table"]',
        "table",
        '[role="table"]',
        ".table-container table",
        ".data-table",
        ".results-table",
      ];

      for (const selector of tableSelectors) {
        const table = document.querySelector(selector);
        if (table) {
          // Check if table has data rows
          const hasDataRows =
            table.querySelector('[data-at="table-row"]') ||
            table.querySelector("tbody tr") ||
            table.querySelector("tr:not(:first-child)") ||
            table.querySelector(".sem-table-row");

          if (hasDataRows && isLikelyOrganicPositionsKeywordsTable(table)) {
            console.log(`Found table with data using selector: ${selector}`);
            return table;
          }
        }
      }

      // Also check for any element containing keyword data
      const keywordElements = document.querySelectorAll("*");
      for (const el of keywordElements) {
        if (
          el.textContent &&
          (el.textContent.includes("prayer times toronto") ||
            el.textContent.includes("maghrib time mississauga") ||
            el.textContent.includes("prayer time montreal"))
        ) {
          console.log("Found element with keyword data:", el);
          const parentTable = el.closest("table");
          if (parentTable) {
            console.log("Found table containing keyword data:", parentTable);
            return parentTable;
          }
        }
      }

      // Check for any element that looks like a table structure
      const possibleTables = document.querySelectorAll(
        'div[class*="table"], div[class*="grid"], div[class*="list"]'
      );
      for (const possibleTable of possibleTables) {
        if (
          possibleTable.textContent &&
          possibleTable.textContent.includes("prayer times")
        ) {
          console.log(
            "Found div with table-like structure containing keywords:",
            possibleTable
          );
          return possibleTable;
        }
      }

      await sleep(1000); // Increased wait time
    }

    console.log("Table timeout reached");
    return null;
  }

  function findSearchBox() {
    // Primary: SEMrush search bar
    const direct = document.querySelector('input[data-test="searchbar_input"]');
    if (direct) return direct;
    // Fallback heuristic if classes change
    const candidates = Array.from(
      document.querySelectorAll('input[type="search"], input[type="text"]')
    );
    const isVisible = (el) =>
      !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    return candidates.find(isVisible) || null;
  }

  async function selectSearchTypeFromDropdown(searchTypeCandidates) {
    const candidates = Array.isArray(searchTypeCandidates) && searchTypeCandidates.length
      ? searchTypeCandidates.map((s) => normalizeText(s))
      : [];

    // Try multiple selectors for the search type button
    const searchTypeBtnSelectors = [
      'button[data-test="searchbar_searchtype_trigger"]',
      'button[data-at="searchbar_searchtype_trigger"]',
      '[data-test="searchbar_searchtype_trigger"]',
      '[data-at="searchbar-searchtype-trigger"]',
      'button[aria-haspopup="listbox"]:not([data-ui-name="Select.Trigger"])',
    ];

    let searchTypeBtn = null;
    for (const sel of searchTypeBtnSelectors) {
      searchTypeBtn = document.querySelector(sel);
      if (searchTypeBtn) {
        console.log(`Found search type button with selector: ${sel}`);
        break;
      }
    }

    if (!searchTypeBtn || candidates.length === 0) {
      console.log("Search type button not found or no candidates");
      return false;
    }

    console.log("Clicking search type dropdown...");
    searchTypeBtn.click();
    await sleep(400); // Wait for dropdown to open

    const dropdownOptions = document.querySelectorAll(
      '[data-ui-name="Select.Option"], [role="option"], div[data-at="select-option"], [class*="Option"]'
    );

    console.log(`Found ${dropdownOptions.length} dropdown options`);

    for (const candidate of candidates) {
      for (const option of dropdownOptions) {
        const text = normalizeText(option.textContent || "");
        if (!text) continue;
        if (text === candidate || text.includes(candidate)) {
          console.log(`Selecting search type option: "${option.textContent.trim()}"`);
          option.click();
          await sleep(300);
          return true;
        }
      }
    }

    console.log("No matching search type option found for candidates:", candidates);
    return false;
  }

  async function ensureSearch(site, opts = {}) {
    // Use the page search box and click the Search button; do not reload.
    const input = findSearchBox();
    if (input) {
      input.focus();
      // Clear existing value
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      // Set new value
      input.value = site;
      input.dispatchEvent(new Event("input", { bubbles: true }));


      // Default search type: Exact URL (legacy behavior)
      await sleep(300);
      const desiredTypes =
        Array.isArray(opts?.searchTypeCandidates) && opts.searchTypeCandidates.length
          ? opts.searchTypeCandidates
          : ["exact url"];
      await selectSearchTypeFromDropdown(desiredTypes);

      // Click the dedicated search submit if available
      const btn = document.querySelector(
        '[data-test="searchbar_search_submit"]'
      );
      if (btn) {
        btn.click();
      } else {
        // Enter fallback
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
          })
        );
        input.dispatchEvent(
          new KeyboardEvent("keyup", {
            key: "Enter",
            code: "Enter",
            bubbles: true,
          })
        );
      }
      await sleep(600);
      return true;
    }
    return false;
  }

  function parseAbbrevNumber(text) {
    const raw = normalizeText(text).replace(/,/g, "");
    if (!raw) return NaN;

    const m = raw.match(/^(-?\d+(\.\d+)?)([kmb])?$/i);
    if (!m) return NaN;
    const n = parseFloat(m[1]);
    if (!Number.isFinite(n)) return NaN;
    const suffix = (m[3] || "").toLowerCase();
    if (suffix === "k") return n * 1_000;
    if (suffix === "m") return n * 1_000_000;
    if (suffix === "b") return n * 1_000_000_000;
    return n;
  }

  function findDomainOverviewRoot() {
    // Prefer a nearby container that includes the Distribution table label
    const headingCandidates = Array.from(
      document.querySelectorAll("h1,h2,h3,h4,div,span")
    );
    const heading = headingCandidates.find((el) =>
      /distribution by country/i.test(el.textContent || "")
    );
    return (
      heading?.closest("section") ||
      heading?.closest("div") ||
      document.body
    );
  }

  function isNothingFoundOnOverview() {
    const root = findDomainOverviewRoot();
    const text = normalizeText(root?.textContent || "");
    if (!text) return false;

    // SEMrush "Google Search" tab can show an empty state like:
    // "Nothing found. Information for this domain cannot be found in any regional database."
    if (text.includes("nothing found")) return true;
    if (text.includes("cannot be found in any regional database")) return true;
    return false;
  }

  function findTopCountryPositionsUrlFromOverview() {
    const root = findDomainOverviewRoot();
    const anchors = Array.from(
      root.querySelectorAll('a[href*="analytics/organic/positions"]')
    );

    const candidates = anchors
      .map((a) => {
        const row =
          a.closest("tr") ||
          a.closest('[role="row"]') ||
          a.closest("li") ||
          a.closest("div");
        const rowText = normalizeText(row?.textContent || "");
        if (rowText.includes("worldwide")) return null;

        const trafficText = (a.textContent || "").trim();
        const trafficValue = parseAbbrevNumber(trafficText);
        return {
          href: a.href || a.getAttribute("href") || "",
          trafficValue,
          rowText,
        };
      })
      .filter(Boolean);

    if (candidates.length === 0) return "";

    // Choose highest traffic candidate (table is usually already sorted, but this is safer).
    candidates.sort((a, b) => {
      const av = Number.isFinite(a.trafficValue) ? a.trafficValue : -1;
      const bv = Number.isFinite(b.trafficValue) ? b.trafficValue : -1;
      return bv - av;
    });

    const best = candidates[0];
    if (!best?.href) return "";

    try {
      return new URL(best.href, window.location.href).toString();
    } catch (e) {
      return best.href;
    }
  }

  function getCountryNameFromDistributionRow(row) {
    if (!row) return "";

    const firstCell = row.querySelector("td,[role='cell']") || row;
    const imgAlt = firstCell.querySelector?.("img[alt]")?.getAttribute("alt");
    if (imgAlt && !/flag/i.test(imgAlt)) return imgAlt.trim();

    const aria = firstCell.querySelector?.("[aria-label]")?.getAttribute("aria-label");
    if (aria) return aria.trim();

    const text = (firstCell.textContent || "").trim();
    if (!text) return "";

    // Try to strip trailing numbers (traffic/keywords) from the cell text.
    const parts = text.split(/\s+/).filter(Boolean);
    const nameParts = [];
    for (const p of parts) {
      if (/^\d/.test(p)) break;
      if (/^\d+(\.\d+)?[kmb]?$/i.test(p)) break;
      nameParts.push(p);
    }
    const name = (nameParts.join(" ") || text).trim();
    if (typeof isIsoCountryCode2 === "function" && isIsoCountryCode2(name)) {
      const expanded =
        typeof isoCode2ToEnglishName === "function" ? isoCode2ToEnglishName(name) : "";
      return expanded || name;
    }
    return name;
  }

  function getCountryCode2FromDistributionRow(row) {
    if (!row) return "";

    const firstCell = row.querySelector("td,[role='cell']") || row;
    const candidates = [];

    const imgAlt = (firstCell.querySelector?.("img[alt]")?.getAttribute("alt") || "").trim();
    if (imgAlt) candidates.push(imgAlt);

    const aria = (firstCell.querySelector?.("[aria-label]")?.getAttribute("aria-label") || "").trim();
    if (aria) candidates.push(aria);

    const text = (firstCell.textContent || "").trim();
    if (text) candidates.push(text);

    for (const c of candidates) {
      const t = (c || "").toString().trim();
      if (typeof isIsoCountryCode2 === "function" && isIsoCountryCode2(t)) {
        return t.toUpperCase();
      }
      // Many SEMrush tables show ISO2 code at the start of the cell (e.g., "BD", "US").
      const m = t.match(/^\s*([A-Z]{2})\b/);
      if (m && typeof isIsoCountryCode2 === "function" && isIsoCountryCode2(m[1])) {
        return m[1].toUpperCase();
      }
    }

    return "";
  }

  function findDistributionByCountryContainer() {
    // Start from the closest section around the "Distribution by Country" label if present.
    const headingCandidates = Array.from(
      document.querySelectorAll("h1,h2,h3,h4,div,span")
    );
    const heading = headingCandidates.find((el) =>
      /distribution by country/i.test(el.textContent || "")
    );
    const scope =
      heading?.closest("section") ||
      heading?.closest("div") ||
      findDomainOverviewRoot();

    // Prefer a real table; fallback to any container that contains the column labels.
    const table =
      scope.querySelector("table") ||
      scope.querySelector('[role="table"]') ||
      scope.querySelector('[data-at*="table"]') ||
      scope;

    return table;
  }

  function getDistributionColumnIndexes(tableRoot) {
    const rows = Array.from(tableRoot.querySelectorAll("tr,[role='row']"));
    const headerRow = rows.find((r) => {
      const t = normalizeText(r.textContent || "");
      return t.includes("countries") && t.includes("traffic");
    });

    if (!headerRow) {
      return { countriesIdx: 0, trafficIdx: 1, keywordsIdx: 2 };
    }

    const cells = Array.from(
      headerRow.querySelectorAll("th,td,[role='columnheader'],[role='cell']")
    );
    let countriesIdx = 0;
    let trafficIdx = 1;
    let keywordsIdx = 2;

    cells.forEach((cell, idx) => {
      const t = normalizeText(cell.textContent || "");
      if (t.includes("countries")) countriesIdx = idx;
      if (t.includes("traffic")) trafficIdx = idx;
      if (t.includes("keywords")) keywordsIdx = idx;
    });

    return { countriesIdx, trafficIdx, keywordsIdx };
  }

  function getTopCountryRowByTraffic(tableRoot) {
    const { countriesIdx, trafficIdx } = getDistributionColumnIndexes(tableRoot);
    const rows = Array.from(tableRoot.querySelectorAll("tr,[role='row']"));

    const candidates = rows
      .map((row, domIndex) => {
        const cells = Array.from(
          row.querySelectorAll("th,td,[role='cell'],[role='columnheader']")
        );
        if (!cells || cells.length < 2) return null;

        const rowText = normalizeText(row.textContent || "");
        if (!rowText) return null;
        if (rowText.includes("worldwide")) return null;
        if (rowText.startsWith("countries")) return null; // header-ish
        if (rowText.includes("other")) return null;

        const countryCell = cells[countriesIdx] || cells[0] || row;
        const trafficCell = cells[trafficIdx] || cells[1] || row;

        const trafficText = (trafficCell.textContent || "").trim();
        const trafficValue = parseAbbrevNumber(trafficText);

        return {
          domIndex,
          row,
          countryCell,
          trafficCell,
          trafficValue: Number.isFinite(trafficValue) ? trafficValue : NaN,
        };
      })
      .filter(Boolean);

    if (candidates.length === 0) return null;

    const withTraffic = candidates.filter((c) => Number.isFinite(c.trafficValue));
    if (withTraffic.length > 0) {
      withTraffic.sort((a, b) => b.trafficValue - a.trafficValue);
      return withTraffic[0];
    }

    // If we can't parse traffic reliably, use the first visible country row (as shown in the UI).
    candidates.sort((a, b) => a.domIndex - b.domIndex);
    return candidates[0];
  }

  function getPositionsHrefFromRowOrCell(cellOrRow) {
    const el = cellOrRow || document;
    const link =
      el.querySelector?.('a[href*="analytics/organic/positions"]') ||
      el.querySelector?.('a[href*="organic/positions"]') ||
      null;
    if (!link) return "";
    const href = link.href || link.getAttribute("href") || "";
    if (!href) return "";
    try {
      return new URL(href, window.location.href).toString();
    } catch (e) {
      return href;
    }
  }

  function findElementInRowByNumericValue(row, targetValue) {
    if (!row || !Number.isFinite(targetValue)) return null;

    const els = Array.from(row.querySelectorAll("a,button,[role='button'],span,div"))
      .filter((el) => {
        const t = (el.textContent || "").trim();
        return t && /\d/.test(t) && t.length <= 20;
      });

    let best = null;
    let bestScore = Infinity;

    for (const el of els) {
      const v = parseAbbrevNumber((el.textContent || "").trim());
      if (!Number.isFinite(v)) continue;
      const score = Math.abs(v - targetValue);
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    // Require a reasonably close match (handles duplicate numbers in other columns).
    const tolerance = Math.max(1, targetValue * 0.001); // 0.1%
    if (!best || bestScore > tolerance) return null;

    // Prefer clicking a real interactive ancestor if present.
    return (
      best.closest?.("a,button,[role='button']") ||
      best
    );
  }

  function getTopCountryFromOverviewDistribution() {
    const tableRoot = findDistributionByCountryContainer();
    const rows = Array.from(
      tableRoot.querySelectorAll(
        "tr,[role='row'],[data-at='table-row'],[data-ui-name='Table.Row'],[data-ui-name*='Table.Row']"
      )
    );

    const isRowOk = (row) => {
      const t = normalizeText(row?.textContent || "");
      if (!t) return false;
      if (t.includes("countries") && t.includes("traffic")) return false; // header
      if (t.includes("worldwide")) return false;
      if (t === "other" || t.startsWith("other ")) return false;
      return true;
    };

    const worldwideIdx = rows.findIndex((r) =>
      normalizeText(r.textContent || "").includes("worldwide")
    );

    let topRow = null;
    if (worldwideIdx >= 0) {
      for (let i = worldwideIdx + 1; i < rows.length; i++) {
        if (isRowOk(rows[i])) {
          topRow = rows[i];
          break;
        }
      }
    }
    if (!topRow) {
      topRow = rows.find(isRowOk) || null;
    }

    if (!topRow) return { countryName: "", positionsUrl: "" };

    const countryName = getCountryNameFromDistributionRow(topRow);
    const countryCode2 = getCountryCode2FromDistributionRow(topRow);

    // Best-effort: some SEMrush UIs include direct links to Organic Rankings/Positions.
    const positionsUrl = getPositionsHrefFromRowOrCell(topRow) || "";

    return { countryName, countryCode2, positionsUrl };
  }

  async function clickGoogleSearchOnOverview() {
    const candidates = Array.from(
      document.querySelectorAll("button, a, [role='tab']")
    );
    const btn = candidates.find((el) =>
      /google search/i.test(el.textContent || "")
    );
    if (!btn) return false;
    btn.click();
    await sleep(500);
    return true;
  }

  async function selectTopCountry() {
    console.log("Attempting to select top country...");

    // Use the same selector as clickCountrySelector
    const selector =
      'button[data-ui-name="Select.Trigger"][aria-haspopup="listbox"]';
    const el = document.querySelector(selector);

    if (el) {
      console.log("Clicking country selector...");
      el.click();
      await sleep(900); // Wait for dropdown to appear (faster)

      // Use the same selector as getCountryElements
      const countryOptionSelector =
        'div[data-ui-name="Select.Option"][data-at="db-option"]';
      const countries = document.querySelectorAll(countryOptionSelector);

      if (countries.length > 0) {
        const firstCountry = countries[0];
        const nameEl = firstCountry.querySelector('[data-ui-name="Box"]');
        const countryName = nameEl ? nameEl.textContent.trim() : "Unknown";
        console.log(`Selecting first country: ${countryName}`);
        firstCountry.click();
        await sleep(1200); // Wait for data to load (faster)
        return countryName; // Return the country name
      }
    }

    console.log("Could not find country selector");
    return null;
  }

  function getSelectedCountryLabel() {
    const selectorCandidates = [
      'button[data-ui-name="Select.Trigger"][aria-haspopup="listbox"]',
      'button[aria-haspopup="listbox"]',
      '[data-at="country-selector"] button',
    ];

    for (const selector of selectorCandidates) {
      const btn = document.querySelector(selector);
      if (!btn) continue;
      const t = (btn.textContent || "").trim();
      if (t) return t;
    }
    return "";
  }

  async function ensurePositionsTabSelected(timeoutMs = 0) {
    const isVisible = (el) =>
      !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));

    const start = Date.now();

    const attempt = async () => {
      const tablists = Array.from(document.querySelectorAll('[role="tablist"]')).filter(
        isVisible
      );

      const roleTabs = [];
      for (const tl of tablists) {
        roleTabs.push(...Array.from(tl.querySelectorAll('[role="tab"]')));
      }

      const tabCandidates = (
        roleTabs.length ? roleTabs : Array.from(document.querySelectorAll('[role="tab"]'))
      ).filter(isVisible);

      const positionsRoleTab =
        tabCandidates.find((el) => normalizeText(el.textContent || "") === "positions") ||
        tabCandidates.find((el) =>
          normalizeText(el.textContent || "").includes("positions")
        );

      if (positionsRoleTab) {
        const ariaSelected = positionsRoleTab.getAttribute?.("aria-selected");
        if (ariaSelected === "true") return true;

        positionsRoleTab.click?.();
        await sleep(600);
        return true;
      }

      // Fallback: SEMrush sometimes renders tabs as plain links/buttons without role="tab".
      const clickables = Array.from(document.querySelectorAll("a,button")).filter(
        isVisible
      );
      const overviewEl = clickables.find(
        (el) => normalizeText(el.textContent || "") === "overview"
      );
      const scope =
        overviewEl?.closest("nav") ||
        overviewEl?.closest('[role="navigation"]') ||
        overviewEl?.parentElement ||
        document.body;

      const scopedClickables = Array.from(scope.querySelectorAll("a,button")).filter(
        isVisible
      );
      const positionsEl =
        scopedClickables.find(
          (el) => normalizeText(el.textContent || "") === "positions"
        ) ||
        scopedClickables.find((el) =>
          normalizeText(el.textContent || "").includes("positions")
        );

      if (!positionsEl) return false;

      const ariaCurrent = (positionsEl.getAttribute?.("aria-current") || "").toLowerCase();
      const isActiveClass = /\b(active|selected|current)\b/i.test(
        positionsEl.className || ""
      );
      if (ariaCurrent === "page" || isActiveClass) return true;

      positionsEl.click?.();
      await sleep(600);
      return true;
    };

    // Single attempt unless a timeout is provided (useful after SPA navigation).
    if (!timeoutMs) return attempt();

    while (Date.now() - start < timeoutMs) {
      const ok = await attempt();
      if (ok) return true;
      await sleep(250);
    }

    return false;
  }

  function checkForErrors() {
    const errorMessages = [
      "Something went wrong",
      "We are aware of the issue",
      "Please try again later",
      "Error loading data",
      "Service temporarily unavailable",
      "No data available",
      "Unable to load results",
      "We couldn't find any data related to your request in the Google top 100",
    ];

    const pageText = document.body.textContent || "";
    const detectedError = errorMessages.find((msg) => pageText.includes(msg));

    if (detectedError) {
      console.log(`Error detected: ${detectedError}`);
      // If it's the "no data" message, return special code instead of generic error
      if (
        detectedError.includes(
          "We couldn't find any data related to your request in the Google top 100"
        )
      ) {
        return "NO_DATA_INTERFACE";
      }
      return detectedError;
    }

    // Check for the specific "no data" interface using data attribute
    const noDataTitle = document.querySelector('[data-at="nf-title"]');
    if (noDataTitle) {
      const titleText = noDataTitle.textContent || "";
      if (
        titleText.includes("We couldn't find any data") ||
        titleText.includes("Nothing found") ||
        titleText.includes(
          "We couldn't find any data related to your request in the Google top 100"
        )
      ) {
        console.log("No data interface detected via data-at attribute");
        return "NO_DATA_INTERFACE";
      }
    }

    // Check for the specific "no data" interfaces including "Nothing found" and "We couldn't find"
    const noDataElements = document.querySelectorAll("*");
    for (const element of noDataElements) {
      const text = element.textContent || "";
      if (
        text.includes(
          "We couldn't find any data related to your request in the Google top 100"
        ) ||
        text.includes("Nothing found") ||
        text.includes(
          "We have no data. Try to select a different time period"
        ) ||
        text.includes("View historical data")
      ) {
        console.log(
          "No data interface detected - will handle appropriately based on context"
        );
        return "NO_DATA_INTERFACE";
      }
    }

    // Check for empty table with error indicators
    const table =
      document.querySelector("#cl-position-changes-table") ||
      document.querySelector("table");
    if (table) {
      const rows = table.querySelectorAll('[data-at="table-row"], tbody tr');
      if (rows.length === 0) {
        // Check if there's an error message within the table area
        const tableArea =
          table.closest(".sem-table-container") || table.parentElement;
        if (
          tableArea &&
          tableArea.textContent.includes("Something went wrong")
        ) {
          return "Table area shows error message";
        }
      }
    }

    return null;
  }

  function scrapeRows(countryName = "Unknown", inputValue = "") {
    const rows = [];

    // Check for errors before scraping
    const error = checkForErrors();
    if (error) {
      console.log(`Skipping scrape due to error: ${error}`);
      return rows;
    }

    // First try to find the scroll container and ensure it's visible
    const scrollContainer = document.querySelector(
      "#igc-ui-kit-rb5n-scroll-container"
    );
    if (scrollContainer) {
      // Scroll to top to ensure we capture all data
      scrollContainer.scrollTop = 0;
    }

    // Try multiple table selectors - including Positions page specific ones
    const tableSelectors = [
      "#cl-position-table table",
      "#cl-position-table [role=\"table\"]",
      "#cl-position-table",
      "#cl-position-changes-table",
      'table[data-testid*="table"]',
      ".sem-table",
      ".sem-table-container table",
      ".positions-table",
      ".organic-research-table",
      'table[class*="table"]',
      "table",
      '[role="table"]',
      ".table-container table",
      ".data-table",
      ".results-table",
    ];

    let table = null;
    for (const selector of tableSelectors) {
      const candidate = document.querySelector(selector);
      if (!candidate) continue;
      if (!isLikelyOrganicPositionsKeywordsTable(candidate)) continue;
      table = candidate;
      console.log(`Found table with selector: ${selector}`);
      break;
    }

    if (!table) {
      console.log("No table found with any selector");

      // Generic fallback: pick any table-like element that matches our keyword-table heuristics.
      const anyCandidates = Array.from(
        document.querySelectorAll("table, [role='table'], #cl-position-table")
      );
      for (const cand of anyCandidates) {
        if (isLikelyOrganicPositionsKeywordsTable(cand)) {
          table = cand;
          console.log("Found table via generic fallback candidate scan");
          break;
        }
      }

      // Try to find table by looking for specific content
      const keywordElements = document.querySelectorAll("*");
      for (const el of keywordElements) {
        if (
          el.textContent &&
          el.textContent.includes("prayer times burlington ontario")
        ) {
          console.log("Found element with keyword content:", el);
          const parentTable = el.closest("table");
          if (parentTable) {
            console.log("Found table containing keyword:", parentTable);
            table = parentTable;
            break;
          }
        }
      }

      if (!table) {
        console.log(
          "Still no table found, trying to find any element with table-like structure"
        );
        // Look for any element that might contain tabular data
        const possibleTables = document.querySelectorAll(
          'div[role="table"], div[class*="table"], div[class*="grid"]'
        );
        if (possibleTables.length > 0) {
          console.log(
            `Found ${possibleTables.length} possible table-like elements`
          );
          // Use the first one as a fallback
          table = possibleTables[0];
        }
      }
    }

    if (!table) {
      console.log("No table found at all");
      return rows;
    }

    function extractText(el) {
      return (el?.textContent || "").trim();
    }

    function extractRow(row) {
      // Keyword
      const kwEl =
        row.querySelector('a[data-at="display-keyword"] span') ||
        row.querySelector('a[data-at="display-keyword"]') ||
        row.querySelector('[name="keyword"] a span') ||
        row.querySelector('[name="keyword"] a') ||
        row.querySelector('[name="keyword"]') ||
        row.querySelector('[name="phrase"] a span') ||
        row.querySelector('[name="phrase"] a') ||
        row.querySelector('[name="phrase"]') ||
        null;
      const keyword = extractText(kwEl);

      // Skip obvious non-data rows
      const kwNorm = normalizeText(keyword);
      if (!keyword) return null;
      if (kwNorm === "keyword" || kwNorm === "keywords") return null;

      // Volume
      const volEl =
        row.querySelector('[name="volume"] [data-at="display-number"]') ||
        row.querySelector('[name="volume"] [data-testid="display-number"]') ||
        row.querySelector('[name="volume"]') ||
        null;
      const volume = extractText(volEl);

      // Traffic
      const trafEl =
        row.querySelector('[name="traffic"] [data-at="display-number"]') ||
        row.querySelector('[name="traffic"] [data-testid="display-number"]') ||
        row.querySelector('[name="traffic"]') ||
        null;
      const traffic = extractText(trafEl);

      // Position
      const posEl =
        row.querySelector('[name="position"] [data-at="display-position"]') ||
        row.querySelector('[name="position"] [data-at="display-number"]') ||
        row.querySelector('[name="position"] [data-testid="display-number"]') ||
        row.querySelector('[name="position"] [data-ui-name="Box"]') ||
        row.querySelector('[name="position"]') ||
        null;
      const position = extractText(posEl);

      // URL
      const urlEl = row.querySelector('[name="url"] a[href]');
      let url = "";
      if (urlEl) {
        url = (urlEl.getAttribute("href") || urlEl.textContent || "").trim();
      } else {
        const urlCell = row.querySelector('[name="url"]');
        url = extractText(urlCell);
      }

      return {
        type: "semrush",
        keyword,
        search_volume: volume || "N/A",
        country: countryName,
        position: position || "N/A",
        traffic: traffic || "N/A",
        url: url || "N/A",
        input: inputValue || getSiteFromUrl() || "N/A",
      };
    }

    // Custom extraction for SEMrush table structures (React + plain table fallback)
    const rowNodes = Array.from(
      table.querySelectorAll(
        '[data-at="table-row"], tbody tr, tr[role="row"], [role="row"]'
      )
    );

    rowNodes.forEach((row) => {
      const extracted = extractRow(row);
      if (extracted) rows.push(extracted);
    });
    console.log(
      `Custom extracted ${rows.length} rows from SEMrush table (page 1)`
    );
    return rows;
  }

  async function scrapeSingleCountryLikeExactMode(site, city, countryName) {
    if (!countryName) {
      chrome.runtime.sendMessage({
        type: "SCRAPE_ERROR",
        site,
        city: city || "Unknown",
        error: "No country name provided for single-country scrape",
      });
      return;
    }

    if (shouldStop) return;

    // Top-page flow can land on the "Overview" sub-tab even on the /positions route.
    // Ensure the Positions tab is active so we scrape the correct table.
    try {
      await ensurePositionsTabSelected(8000);
    } catch (e) {
      // ignore (best-effort)
    }

    if (shouldStop) return;

    console.log(`[Top Page] Attempting to select country: "${countryName}"`);
    chrome.runtime.sendMessage({
      type: "LOG",
      message: `[Top Page] Selecting country: ${countryName}`,
    });

    // Check if country is already selected (from URL navigation)
    const currentlySelectedCountry = getSelectedCountryLabel();
    const targetNormalized = normalizeText(countryName);
    const currentNormalized = normalizeText(currentlySelectedCountry);

    let selected = false;
    if (currentNormalized && (currentNormalized === targetNormalized || currentNormalized.includes(targetNormalized) || targetNormalized.includes(currentNormalized))) {
      console.log(`[Top Page] Country "${countryName}" already selected as "${currentlySelectedCountry}"`);
      chrome.runtime.sendMessage({
        type: "LOG",
        message: `[Top Page] Country already selected: ${currentlySelectedCountry}`,
      });
      selected = true;
    } else {
      selected = await selectCountryByName(countryName);
      console.log(`[Top Page] Country selection result: ${selected}`);
    }

    if (!selected) {
      // In top page mode, the URL already has the db parameter, so try to scrape anyway
      console.log(`[Top Page] Country selection failed, but proceeding with scrape (URL has db parameter)`);
      chrome.runtime.sendMessage({
        type: "LOG",
        message: `[Top Page] WARNING: Country "${countryName}" not found in dropdown, proceeding with current selection`,
      });
      // Don't return - continue to scrape with whatever country is selected
    }

    await sleep(400);
    const postCountryError = checkForErrors();
    if (postCountryError) {
      if (postCountryError === "NO_DATA_INTERFACE") {
        chrome.runtime.sendMessage({
          type: "COUNTRY_PROGRESS",
          site,
          countryCount: 1,
        });
        chrome.runtime.sendMessage({
          type: "SCRAPE_COMPLETE",
          site,
          city: city || "Unknown",
        });
        return;
      }

      chrome.runtime.sendMessage({
        type: "SCRAPE_ERROR",
        site,
        city: city || "Unknown",
        error: `Error after selecting exact country (${countryName}): ${postCountryError}`,
      });
      return;
    }

    const table = await waitForTable(25000);
    if (!table) {
      const tableError = checkForErrors();
      if (tableError && tableError !== "NO_DATA_INTERFACE") {
        chrome.runtime.sendMessage({
          type: "SCRAPE_ERROR",
          site,
          city: city || "Unknown",
          error: `Table not available after selecting exact country (${countryName}): ${tableError}`,
        });
        return;
      }

      chrome.runtime.sendMessage({
        type: "SCRAPE_COMPLETE",
        site,
        city: city || "Unknown",
      });
      return;
    }

    const sorted = await ensureTrafficSortedDesc();
    if (!sorted) {
      chrome.runtime.sendMessage({
        type: "LOG",
        message:
          "Could not confirm Traffic sorting (single-country mode). Continuing with best-effort scrape.",
      });
    }

    await sleep(600);
    await waitForTable(15000);

    const rows = scrapeRows(countryName, site);

    // Debug logging for top page mode
    console.log(`[Top Page Scrape] Country: ${countryName}, Site: ${site}, Rows found: ${rows?.length || 0}`);
    chrome.runtime.sendMessage({
      type: "LOG",
      message: `[Top Page] Scraped ${rows?.length || 0} rows for ${countryName}`,
    });

    chrome.runtime.sendMessage({
      type: "COUNTRY_PROGRESS",
      site,
      countryCount: 1,
    });

    if (rows && rows.length > 0) {
      chrome.runtime.sendMessage({
        type: "SCRAPE_RESULT",
        site,
        city: city || "Unknown",
        rows: rows,
        isPartial: true,
        countryName: countryName,
      });
    } else {
      console.log("[Top Page Scrape] No rows found - checking table state...");
      const table = document.querySelector('#cl-position-table, [role="table"], table');
      console.log("[Top Page Scrape] Table found:", !!table);
      if (table) {
        const rowCount = table.querySelectorAll('[data-at="table-row"], [role="row"]').length;
        console.log("[Top Page Scrape] Row elements in DOM:", rowCount);
      }
    }

    chrome.runtime.sendMessage({
      type: "SCRAPE_COMPLETE",
      site,
      city: city || "Unknown",
    });
  }

  async function clickNext() {
    // Try common next/pagination selectors
    const candidates = [
      "#cl-position-table > nav > button.___SNextPage_q4z02-red-team.___SButton_nfevg-red-team._size_m_nfevg-red-team._theme_primary-info_nfevg-red-team",
      'button[aria-label="Next"]',
      'a[aria-label="Next"]',
      ".sem-paginator__next",
      'button:has(svg[aria-label="Next"])',
      '[data-testid="pagination-next"]',
      ".pagination-next",
      // Removed all :contains("Next") selectors
    ];

    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (el && !el.disabled && !el.classList.contains("disabled")) {
        // Scroll to the pagination button to ensure it's clickable
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        await sleep(300);
        el.click();
        return true;
      }
    }

    // If no next button found, try scrolling within the container to load more data
    const scrollContainer = document.querySelector(
      "#igc-ui-kit-rb5n-scroll-container"
    );
    if (scrollContainer) {
      const currentScrollTop = scrollContainer.scrollTop;
      scrollContainer.scrollTop = scrollContainer.scrollHeight;
      await sleep(1000);

      // Check if new content loaded
      if (scrollContainer.scrollTop > currentScrollTop) {
        return true; // New content loaded
      }
    }

    return false;
  }

  function debugTableStructure() {
    console.log("=== DEBUGGING TABLE STRUCTURE ===");

    // Check for any tables on the page
    const allTables = document.querySelectorAll("table");
    console.log(`Found ${allTables.length} tables on page`);

    allTables.forEach((table, index) => {
      console.log(`Table ${index}:`, table);
      console.log(`Table ${index} classes:`, table.className);
      console.log(`Table ${index} id:`, table.id);

      const rows = table.querySelectorAll("tr");
      console.log(`Table ${index} has ${rows.length} rows`);

      if (rows.length > 0) {
        const firstRow = rows[0];
        const cells = firstRow.querySelectorAll("td, th");
        console.log(`Table ${index} first row has ${cells.length} cells`);

        cells.forEach((cell, cellIndex) => {
          console.log(
            `Table ${index} cell ${cellIndex}: "${cell.textContent.trim()}"`
          );
        });
      }
    });

    // Check for specific SEMrush elements
    const semrushElements = document.querySelectorAll(
      "[data-at], [data-testid], .sem-"
    );
    console.log(`Found ${semrushElements.length} SEMrush-specific elements`);

    console.log("=== END DEBUG ===");
  }

  async function run() {
    const site = getSiteFromUrl();
    console.log(`Starting scrape for site: ${site}`);

    // Debug table structure
    debugTableStructure();

    // Check for errors immediately
    const initialError = checkForErrors();
    if (initialError) {
      if (initialError === "NO_DATA_INTERFACE") {
        console.log(
          "No data interface detected after search - selecting top country..."
        );
        const countrySelected = await selectTopCountry();
        if (countrySelected) {
          // Wait for page to reload and try again
          await sleep(3000);
          // Re-check for errors after country selection
          const postCountryError = checkForErrors();
          if (postCountryError && postCountryError !== "NO_DATA_INTERFACE") {
            chrome.runtime.sendMessage({
              type: "SCRAPE_ERROR",
              site,
              error: `Error after country selection: ${postCountryError}`,
            });
            return;
          }
        } else {
          chrome.runtime.sendMessage({
            type: "SCRAPE_ERROR",
            site,
            error: "Could not select top country",
          });
          return;
        }
      } else {
        chrome.runtime.sendMessage({
          type: "SCRAPE_ERROR",
          site,
          error: `Initial error detected: ${initialError}`,
        });
        return;
      }
    }

    // ensure page is ready; trigger search if needed
    await ensureSearch(site);

    // Check for errors after search
    const postSearchError = checkForErrors();
    let firstCountryAlreadySelected = null;
    if (postSearchError) {
      if (postSearchError === "NO_DATA_INTERFACE") {
        console.log(
          'No data interface detected after search (including "We couldn\'t find any data") - selecting top country...'
        );
        const selectedCountry = await selectTopCountry();
        if (selectedCountry) {
          firstCountryAlreadySelected = selectedCountry;
          console.log(`Successfully selected country: ${selectedCountry}`);
          // Wait for table to load after country selection
          await sleep(1000);
        } else {
          chrome.runtime.sendMessage({
            type: "SCRAPE_ERROR",
            site,
            error: "Could not select top country after search",
          });
          return;
        }
      } else {
        chrome.runtime.sendMessage({
          type: "SCRAPE_ERROR",
          site,
          error: `Error after search: ${postSearchError}`,
        });
        return;
      }
    }

    let table = await waitForTable(45000);
    if (!table && !firstCountryAlreadySelected) {
      // If this is the no-data interface and we haven't already selected a country, pick the top country
      const maybeNoData = checkForErrors();
      if (maybeNoData === "NO_DATA_INTERFACE") {
        chrome.runtime.sendMessage({
          type: "LOG",
          message: "No data interface detected. Selecting top country…",
        });
        const selectedCountry = await selectTopCountry();
        if (selectedCountry) {
          firstCountryAlreadySelected = selectedCountry;
          await sleep(2000);
          table = await waitForTable(15000);
        }
      }
    }

    // If we selected a country due to "Nothing found", log and continue
    if (firstCountryAlreadySelected && table) {
      chrome.runtime.sendMessage({
        type: "LOG",
        message: `Starting scrape with auto-selected country: ${firstCountryAlreadySelected}`,
      });
    }

    let all = [];
    const scrapedCountries = new Set();
    let countryIndex = 0;
    const MAX_COUNTRIES = 20; // Only scrape top 20 countries
    let consecutiveZeroDataCountries = 0; // Track consecutive countries with 0 data
    const MAX_ZERO_DATA_COUNTRIES = 3; // Stop after 3 consecutive countries with no data

    // UPDATED COUNTRY LOOP SECTION - for automatic iteration through ALL countries
    while (countryIndex < MAX_COUNTRIES) {
      // Loop through top 20 countries only
      // CHECK FOR STOP - ADD THIS CHECK AT START OF LOOP
      if (shouldStop) {
        console.log("Scraping stopped by user");
        chrome.runtime.sendMessage({
          type: "LOG",
          message: "Scraping stopped by user.",
        });
        return;
      }

      // Check if we should stop due to too many consecutive countries with no data
      if (consecutiveZeroDataCountries >= MAX_ZERO_DATA_COUNTRIES) {
        console.log(
          `Stopping scraping for this input after ${MAX_ZERO_DATA_COUNTRIES} consecutive countries with 0 data`
        );
        chrome.runtime.sendMessage({
          type: "LOG",
          message: `Skipping to next input after ${MAX_ZERO_DATA_COUNTRIES} consecutive countries with no data`,
        });
        break;
      }

      // If we already scraped the first country, skip selector and scrape current view
      if (countryIndex === 0 && firstCountryAlreadySelected) {
        console.log(
          `Scraping already-selected country: ${firstCountryAlreadySelected}`
        );

        // Check criteria before scraping
        const criteria = await checkCountryCriteria();
        if (!criteria.meets) {
          console.log(
            `Country ${firstCountryAlreadySelected} does not meet criteria (Keywords: ${criteria.keywordsCount}, Traffic: ${criteria.trafficCount}). Skipping...`
          );
          countryIndex++;
          continue;
        }

        scrapedCountries.add(firstCountryAlreadySelected);
        chrome.runtime.sendMessage({
          type: "COUNTRY_PROGRESS",
          site,
          countryCount: scrapedCountries.size,
        });

        let pageCount = 0;
        let countryHasData = false; // Track if this country has any data
        while (true) {
          // CHECK FOR STOP - ADD THIS CHECK AT START OF PAGE LOOP
          if (shouldStop) {
            console.log("Scraping stopped by user during page scraping");
            chrome.runtime.sendMessage({
              type: "LOG",
              message: "Scraping stopped by user.",
            });
            return;
          }

          await sleep(800);
          const pageError = checkForErrors();
          if (pageError) {
            if (pageError === "NO_DATA_INTERFACE") {
              console.log(
                `No data interface for ${firstCountryAlreadySelected} - skipping to next country`
              );
              break;
            } else {
              console.log(
                `Error on page ${pageCount + 1
                } for ${firstCountryAlreadySelected}: ${pageError}`
              );
              break;
            }
          }
          let currentRows = scrapeRows(firstCountryAlreadySelected, site);
          if (currentRows.length > 0) {
            all = all.concat(currentRows);
            pageCount++;
            countryHasData = true; // Mark that this country has data

            // Check if we should continue to next page based on keyword volume
            // If this is the first page and the country doesn't have high volume keywords, stop here
            if (pageCount === 1 && !criteria.hasHighVolumeKeywords) {
              console.log(
                `Country ${firstCountryAlreadySelected} has no keywords with 5.4k+ volume. Only scraping first page.`
              );
              break;
            }

            const moved = await clickNext();
            if (!moved) {
              console.log(`No more pages for ${firstCountryAlreadySelected}`);
              break;
            }
            await sleep(1500);
            if (!(await waitForTable(10000))) {
              console.log(
                `Failed to load next page table for ${firstCountryAlreadySelected}`
              );
              break;
            }
          } else {
            break;
          }
        }

        // SEND DATA IMMEDIATELY AFTER EACH COUNTRY - ADD THIS SECTION
        if (all.length > 0 && !shouldStop) {
          console.log(
            `Sending ${all.length} rows for ${firstCountryAlreadySelected} to background`
          );
          const currentCity =
            new URLSearchParams(location.search).get("city") || "Unknown";
          chrome.runtime.sendMessage({
            type: "SCRAPE_RESULT",
            site,
            city: currentCity,
            rows: all,
            isPartial: true, // ADD THIS FLAG
            countryName: firstCountryAlreadySelected, // ADD THIS
          });
          all = []; // CLEAR THE ARRAY AFTER SENDING
          await sleep(2000); // Wait for CSV download to complete
        }

        // Update consecutive zero data counter
        if (countryHasData) {
          consecutiveZeroDataCountries = 0; // Reset counter if data found
          console.log(
            `Country ${firstCountryAlreadySelected} had data - reset zero data counter`
          );
        } else {
          consecutiveZeroDataCountries++;
          console.log(
            `Country ${firstCountryAlreadySelected} had 0 data - consecutive count: ${consecutiveZeroDataCountries}/${MAX_ZERO_DATA_COUNTRIES}`
          );
        }

        countryIndex++;
        continue; // UPDATED: Continue to next country after finishing first one
      }

      // Open country selector dropdown
      if (!(await clickCountrySelector())) {
        console.log(
          `Could not open country selector on iteration ${countryIndex}. Stopping country scrape.`
        );
        break;
      }

      console.log(
        `Country selector clicked successfully, getting country elements...`
      );
      const countryElements = await getCountryElements();
      console.log(
        `Retrieved ${countryElements.length} country elements in order`
      );

      // UPDATED: Get country at countryIndex position (top to bottom order)
      if (countryIndex >= countryElements.length) {
        console.log(
          `Reached end of country list at index ${countryIndex}. Total countries processed: ${scrapedCountries.size}`
        );
        console.log("Already scraped countries:", Array.from(scrapedCountries));
        break;
      }

      const currentCountryElement = countryElements[countryIndex];
      const countryName = getCountryName(currentCountryElement);

      console.log(
        `[Country ${countryIndex + 1}/${countryElements.length
        }] Processing country: ${countryName}`
      );

      // Click the country to change the view
      currentCountryElement.click();
      await sleep(3000); // Wait for data to reload

      // Check criteria BEFORE scraping
      const criteria = await checkCountryCriteria();
      console.log(
        `Country ${countryName} - Keywords: ${criteria.keywordsCount}, Traffic: ${criteria.trafficCount}, HasHighVolumeKeywords: ${criteria.hasHighVolumeKeywords}`
      );

      console.log(`Processing country: ${countryName}`);
      scrapedCountries.add(countryName);
      chrome.runtime.sendMessage({
        type: "COUNTRY_PROGRESS",
        site,
        countryCount: scrapedCountries.size,
      });

      let pageCount = 0;
      let countryHasData = false; // Track if this country has any data
      while (true) {
        // CHECK FOR STOP - ADD THIS CHECK AT START OF PAGE LOOP
        if (shouldStop) {
          console.log("Scraping stopped by user during page scraping");
          chrome.runtime.sendMessage({
            type: "LOG",
            message: "Scraping stopped by user.",
          });
          return;
        }

        await sleep(800);
        const pageError = checkForErrors();
        if (pageError) {
          if (pageError === "NO_DATA_INTERFACE") {
            console.log(
              `No data interface for ${countryName} - skipping to next country`
            );
            break;
          } else {
            console.log(
              `Error on page ${pageCount + 1} for ${countryName}: ${pageError}`
            );
            break;
          }
        }

        let currentRows = scrapeRows(countryName, site);
        if (currentRows.length > 0) {
          all = all.concat(currentRows);
          pageCount++;
          countryHasData = true; // Mark that this country has data

          // Check if we should continue to next page based on keyword volume
          // If this is the first page and the country doesn't have high volume keywords, stop here
          if (pageCount === 1 && !criteria.hasHighVolumeKeywords) {
            console.log(
              `Country ${countryName} has no keywords with 5.4k+ volume. Only scraping first page.`
            );
            break;
          }

          const moved = await clickNext();
          if (!moved) {
            console.log(`No more pages for ${countryName}`);
            break;
          }
          await sleep(1500);
          if (!(await waitForTable(10000))) {
            console.log(`Failed to load next page table for ${countryName}`);
            break;
          }
        } else {
          break;
        }
      }

      // SEND DATA IMMEDIATELY AFTER EACH COUNTRY - ADD THIS SECTION
      if (all.length > 0 && !shouldStop) {
        console.log(
          `Sending ${all.length} rows for ${countryName} to background`
        );
        const currentCity =
          new URLSearchParams(location.search).get("city") || "Unknown";
        chrome.runtime.sendMessage({
          type: "SCRAPE_RESULT",
          site,
          city: currentCity,
          rows: all,
          isPartial: true, // ADD THIS FLAG
          countryName: countryName, // ADD THIS
        });
        all = []; // CLEAR THE ARRAY AFTER SENDING
        await sleep(2000); // Wait for CSV download to complete
      }

      // Update consecutive zero data counter
      if (countryHasData) {
        consecutiveZeroDataCountries = 0; // Reset counter if data found
        console.log(
          `Country ${countryName} had data - reset zero data counter`
        );
      } else {
        consecutiveZeroDataCountries++;
        console.log(
          `Country ${countryName} had 0 data - consecutive count: ${consecutiveZeroDataCountries}/${MAX_ZERO_DATA_COUNTRIES}`
        );
      }

      countryIndex++;
    }

    console.log(`Total scraped: ${all.length} rows for ${site}`);
    const currentCity =
      new URLSearchParams(location.search).get("city") || "Unknown";
    chrome.runtime.sendMessage({
      type: "SCRAPE_COMPLETE",
      site,
      city: currentCity,
    });
  }

  // Listen for controlled runs from background. Also auto-run once on page load.
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "RUN_TOP_PAGE_OVERVIEW" && msg.site) {
      (async () => {
        const [runningStatus, stopStatus] = await Promise.all([
          chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).catch(() => null),
          chrome.runtime.sendMessage({ type: "CHECK_STOP_STATUS" }).catch(() => null),
        ]);

        if (!runningStatus?.isSemrushRunning || stopStatus?.stopRequested) {
          sendResponse({ success: false, error: "Not running (or stop requested)" });
          return;
        }

        shouldStop = false;
        try {
           const didSearch = await ensureSearch(msg.site, {
            searchTypeCandidates: ["exact url", "url"],
          });
          if (!didSearch) {
            sendResponse({
              success: false,
              error: "Could not find SEMrush search box on Domain Overview page.",
            });
            return;
          }

          await clickGoogleSearchOnOverview();

          // If Google Search has no data, mark this URL as error and move on.
          if (isNothingFoundOnOverview()) {
            sendResponse({
              success: false,
              error: "Nothing found in Google Search (no regional database data)",
            });
            return;
          }

          // Wait a bit for the distribution table to render after switching tabs/search.
          const waitStart = Date.now();
          while (Date.now() - waitStart < 8000) {
            if (shouldStop) {
              sendResponse({ success: false, error: "Stop requested" });
              return;
            }
            if (isNothingFoundOnOverview()) break;

            const tableRoot = findDistributionByCountryContainer();
            const top = getTopCountryRowByTraffic(tableRoot);
            if (top?.trafficValue && Number.isFinite(top.trafficValue)) break;
            await sleep(150);
          }

          if (isNothingFoundOnOverview()) {
            sendResponse({
              success: false,
              error: "Nothing found in Google Search (no regional database data)",
            });
            return;
          }

          const { positionsUrl, countryName, countryCode2 } =
            getTopCountryFromOverviewDistribution();

          if (!countryName) {
            sendResponse({
              success: false,
              error:
                "Could not detect the top country from the Distribution by Country table (Google Search tab).",
            });
            return;
          }

          chrome.runtime.sendMessage({
            type: "LOG",
            message: `[Top page] Top country detected: ${countryName}`,
          });

          sendResponse({
            success: true,
            positionsUrl: positionsUrl || "",
            countryName: countryName || "",
            countryCode2: countryCode2 || "",
          });
        } catch (e) {
          sendResponse({ success: false, error: e?.message || String(e) });
        }
      })();
      return true;
    }

    if (msg.type === "RUN_TOP_PAGE_POSITIONS" && msg.site) {
      (async () => {
        const [runningStatus, stopStatus] = await Promise.all([
          chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).catch(() => null),
          chrome.runtime.sendMessage({ type: "CHECK_STOP_STATUS" }).catch(() => null),
        ]);

        if (!runningStatus?.isSemrushRunning || stopStatus?.stopRequested) {
          sendResponse?.({ success: false, error: "Not running (or stop requested)" });
          return;
        }

        shouldStop = false;
        const scrapedCity = msg.city || "Unknown";

        try {
          const rawCountry = (msg.countryName || "").trim();
          const expanded =
            isIsoCountryCode2(rawCountry) ? isoCode2ToEnglishName(rawCountry) : "";

          console.log(`[RUN_TOP_PAGE_POSITIONS] rawCountry: "${rawCountry}", expanded: "${expanded}"`);
          chrome.runtime.sendMessage({
            type: "LOG",
            message: `[Top Page Positions] Received country: "${rawCountry}" -> "${expanded || rawCountry}"`,
          });
          const targetCountry = (expanded || rawCountry || "").trim();

          // Ensure search is set (Exact URL) and the table context matches this URL.
           const didSearch = await ensureSearch(msg.site, {
            searchTypeCandidates: ["exact url", "url"],
          });
          if (!didSearch) {
            chrome.runtime.sendMessage({
              type: "SCRAPE_ERROR",
              site: msg.site,
              city: scrapedCity,
              error:
                "Could not find SEMrush search box to run this URL. Open the Organic Research Positions page and try again.",
            });
            sendResponse?.({ success: false, error: "Search box not found" });
            return;
          }

          const resolvedCountryForSelection = targetCountry || rawCountry;
          await scrapeSingleCountryLikeExactMode(
            msg.site,
            scrapedCity,
            resolvedCountryForSelection
          );

          sendResponse?.({ success: true });
        } catch (e) {
          chrome.runtime.sendMessage({
            type: "SCRAPE_ERROR",
            site: msg.site,
            city: scrapedCity,
            error: e?.message || String(e),
          });
          sendResponse?.({ success: false, error: e?.message || String(e) });
        }
      })();
      return true;
    }

    if (msg.type === "RUN_SCRAPE" && msg.site) {
      (async () => {
        const [runningStatus, stopStatus] = await Promise.all([
          chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).catch(() => null),
          chrome.runtime.sendMessage({ type: "CHECK_STOP_STATUS" }).catch(() => null),
        ]);

        if (!runningStatus?.isSemrushRunning || stopStatus?.stopRequested) {
          console.log("[Content] Ignoring RUN_SCRAPE (not running or stop requested).");
          return;
        }

        shouldStop = false; // reset stop flag ONLY when a run is active
        const scrapedCity = msg.city || "Unknown"; // Get city from message
        try {
          const didSearch = await ensureSearch(msg.site);
          if (!didSearch) {
            chrome.runtime.sendMessage({
              type: "SCRAPE_ERROR",
              site: msg.site,
              city: scrapedCity,
              error:
                "Could not find SEMrush search box to run this URL. Open the Organic Research Positions page and try again.",
            });
            return;
          }

          // Best-effort: ensure we are on the Positions sub-tab before scraping.
          try {
            await ensurePositionsTabSelected(15000);
          } catch (e) {
            // ignore
          }
 
         console.log(`Controlled scrape for site: ${msg.site}`);

        // Organic Research: Exact Country mode (only when enabled in popup settings)
        const { settings } = await chrome.storage.local.get("settings");
        const exactCountryEnabled = !!settings?.organicExactCountryEnabled;
        const exactCountryName = (settings?.organicExactCountryName || "").trim();

        if (exactCountryEnabled && exactCountryName) {
          if (shouldStop) return;

          await scrapeSingleCountryLikeExactMode(
            msg.site,
            scrapedCity,
            exactCountryName
          );
          return;
        }

        // Check for errors after search
        const postSearchError = checkForErrors();
        let firstCountryAlreadySelected = null;
        if (postSearchError) {
          if (postSearchError === "NO_DATA_INTERFACE") {
            console.log(
              'No data interface (including "We couldn\'t find any data") in controlled run - selecting top country...'
            );
            const selectedCountry = await selectTopCountry();
            if (selectedCountry) {
              firstCountryAlreadySelected = selectedCountry;
              await sleep(2000);
            } else {
              chrome.runtime.sendMessage({
                type: "SCRAPE_ERROR",
                site: msg.site,
                city: scrapedCity,
                error: "Could not select top country",
              });
              return;
            }
          } else {
            chrome.runtime.sendMessage({
              type: "SCRAPE_ERROR",
              site: msg.site,
              city: scrapedCity,
              error: `Error after search: ${postSearchError}`,
            });
            return;
          }
        }

        await sleep(800);
        let table = await waitForTable(45000);
        if (!table && !firstCountryAlreadySelected) {
          const maybeNoData = checkForErrors();
          if (maybeNoData === "NO_DATA_INTERFACE") {
            chrome.runtime.sendMessage({
              type: "LOG",
              message:
                "No data interface in controlled run. Selecting top country…",
            });
            const selectedCountry = await selectTopCountry();
            if (selectedCountry) {
              firstCountryAlreadySelected = selectedCountry;
              await sleep(2000);
              table = await waitForTable(15000);
            }
          }
        }
        if (!table) {
          chrome.runtime.sendMessage({
            type: "LOG",
            message:
              "Proceeding to country loop without initial table (controlled run).",
          });
        }

        let all = [];
        const scrapedCountries = new Set();
        let countryIndex = 0;
        const MAX_COUNTRIES = 20; // Only scrape top 20 countries
        let consecutiveZeroDataCountries = 0; // Track consecutive countries with 0 data
        const MAX_ZERO_DATA_COUNTRIES = 3; // Stop after 3 consecutive countries with no data

        // UPDATED COUNTRY LOOP SECTION - for automatic iteration through ALL countries
        while (countryIndex < MAX_COUNTRIES) {
          // Loop through top 20 countries only
          // ADD STOP CHECK
          if (shouldStop) {
            console.log("Controlled scraping stopped by user");
            chrome.runtime.sendMessage({
              type: "LOG",
              message: "Scraping stopped by user.",
            });
            return;
          }

          // Check if we should stop due to too many consecutive countries with no data
          if (consecutiveZeroDataCountries >= MAX_ZERO_DATA_COUNTRIES) {
            console.log(
              `Controlled scrape - Stopping for this input after ${MAX_ZERO_DATA_COUNTRIES} consecutive countries with 0 data`
            );
            chrome.runtime.sendMessage({
              type: "LOG",
              message: `Skipping to next input after ${MAX_ZERO_DATA_COUNTRIES} consecutive countries with no data`,
            });
            break;
          }

          // If we already scraped the first country, skip selector and scrape current view
          if (countryIndex === 0 && firstCountryAlreadySelected) {
            console.log(
              `Controlled scrape - scraping already-selected country: ${firstCountryAlreadySelected}`
            );

            scrapedCountries.add(firstCountryAlreadySelected);
            chrome.runtime.sendMessage({
              type: "COUNTRY_PROGRESS",
              site: msg.site,
              countryCount: scrapedCountries.size,
            });

            let countryHasData = false; // Track if this country has any data

            // Sort by Traffic and scrape ONLY first page
            await sleep(800);
            await waitForTable(30000);
            await ensureTrafficSortedDesc();
            await sleep(1200);
            await waitForTable(20000);

            all = scrapeRows(firstCountryAlreadySelected, msg.site);
            countryHasData = all.length > 0;

            // SEND DATA IMMEDIATELY AFTER EACH COUNTRY
            if (all.length > 0 && !shouldStop) {
              console.log(
                `Controlled scrape - Sending ${all.length} rows for ${firstCountryAlreadySelected} to background`
              );
              chrome.runtime.sendMessage({
                type: "SCRAPE_RESULT",
                site: msg.site,
                city: scrapedCity,
                rows: all,
                isPartial: true,
                countryName: firstCountryAlreadySelected,
              });
              all = [];
              await sleep(2000);
            }

            // Update consecutive zero data counter
            if (countryHasData) {
              consecutiveZeroDataCountries = 0; // Reset counter if data found
              console.log(
                `Controlled scrape - Country ${firstCountryAlreadySelected} had data - reset zero data counter`
              );
            } else {
              consecutiveZeroDataCountries++;
              console.log(
                `Controlled scrape - Country ${firstCountryAlreadySelected} had 0 data - consecutive count: ${consecutiveZeroDataCountries}/${MAX_ZERO_DATA_COUNTRIES}`
              );
            }

            countryIndex++;
            continue; // UPDATED: Continue to next country after finishing first one
          }

          // Open country selector dropdown
          if (!(await clickCountrySelector())) {
            console.log(
              `Could not open country selector on iteration ${countryIndex}. Stopping country scrape.`
            );
            break;
          }

          console.log(
            `Controlled scrape - Country selector clicked successfully, getting country elements...`
          );
          const countryElements = await getCountryElements();
          console.log(
            `Controlled scrape - Retrieved ${countryElements.length} country elements in order`
          );

          // UPDATED: Get country at countryIndex position (top to bottom order)
          if (countryIndex >= countryElements.length) {
            console.log(
              `Reached end of country list at index ${countryIndex}. Total countries processed: ${scrapedCountries.size}`
            );
            console.log(
              "Controlled scrape - Already scraped countries:",
              Array.from(scrapedCountries)
            );
            break;
          }

          const currentCountryElement = countryElements[countryIndex];
          const countryName = getCountryName(currentCountryElement);

          console.log(
            `Controlled scrape - [Country ${countryIndex + 1}/${countryElements.length
            }] Processing country: ${countryName}`
          );

          // Click the country to change the view
          currentCountryElement.click();
          await sleep(3000); // Wait for data to reload

          console.log(`Processing country: ${countryName}`);
          scrapedCountries.add(countryName);
          chrome.runtime.sendMessage({
            type: "COUNTRY_PROGRESS",
            site: msg.site,
            countryCount: scrapedCountries.size,
          });

          let countryHasData = false; // Track if this country has any data

          // Sort by Traffic and scrape ONLY first page
          await sleep(800);
          await waitForTable(30000);
          await ensureTrafficSortedDesc();
          await sleep(1200);
          await waitForTable(20000);

          all = scrapeRows(countryName, msg.site);
          countryHasData = all.length > 0;

          // SEND DATA IMMEDIATELY AFTER EACH COUNTRY
          if (all.length > 0 && !shouldStop) {
            console.log(
              `Controlled scrape - Sending ${all.length} rows for ${countryName} to background`
            );
            chrome.runtime.sendMessage({
              type: "SCRAPE_RESULT",
              site: msg.site,
              city: scrapedCity,
              rows: all,
              isPartial: true,
              countryName: countryName,
            });
            all = [];
            await sleep(2000);
          }

          // Update consecutive zero data counter
          if (countryHasData) {
            consecutiveZeroDataCountries = 0; // Reset counter if data found
            console.log(
              `Controlled scrape - Country ${countryName} had data - reset zero data counter`
            );
          } else {
            consecutiveZeroDataCountries++;
            console.log(
              `Controlled scrape - Country ${countryName} had 0 data - consecutive count: ${consecutiveZeroDataCountries}/${MAX_ZERO_DATA_COUNTRIES}`
            );
          }

          countryIndex++;
        }

        console.log(`Controlled scrape completed for ${msg.site}`);
        chrome.runtime.sendMessage({
          type: "SCRAPE_COMPLETE",
          site: msg.site,
          city: scrapedCity,
        });
        } catch (e) {
          chrome.runtime.sendMessage({
            type: "SCRAPE_ERROR",
            site: msg.site,
            city: scrapedCity,
            error: e?.message || String(e),
          });
        }
      })();
    }
  });

  async function clickCountrySelector() {
    console.log("Attempting to click country selector...");

    const isVisible = (el) =>
      !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));

    const scoreTrigger = (btn) => {
      if (!btn) return -1;
      if (!isVisible(btn)) return -1;
      if (btn.disabled) return -1;

      const dataTest = (btn.getAttribute("data-test") || "").toLowerCase();
      if (dataTest.includes("searchbar_searchtype_trigger")) return -1;

      const text = ((btn.textContent || "") + "").replace(/\s+/g, " ").trim();
      const t = text.toLowerCase();

      let score = 0;
      if (/^[a-z]{2}$/i.test(text)) score += 100; // common country-code chips (BD/US/UK/etc.)
      if (/worldwide/i.test(text)) score += 80;
      if (/desktop|mobile|date|currency|usd|eur|gbp|aud|cad/i.test(t)) score -= 40;
      if (/exact url|subdomain|domain|root domain/i.test(t)) score -= 60;

      const dataAt = (btn.getAttribute("data-at") || "").toLowerCase();
      if (dataAt.includes("db")) score += 25;
      if (dataAt.includes("country")) score += 25;

      const hasFlag = !!btn.querySelector?.('img[alt*="flag" i], svg[aria-label*="flag" i]');
      if (hasFlag) score += 20;

      return score;
    };

    const candidates = Array.from(
      document.querySelectorAll(
        'button[aria-haspopup="listbox"], button[data-ui-name="Select.Trigger"], [data-at*="country"] button, [data-at*="db"] button'
      )
    ).filter(isVisible);

    candidates.sort((a, b) => scoreTrigger(b) - scoreTrigger(a));

    for (const btn of candidates) {
      const score = scoreTrigger(btn);
      if (score < 0) continue;

      console.log(
        `Trying country selector candidate (score=${score}): "${(btn.textContent || "")
          .replace(/\s+/g, " ")
          .trim()}"`
      );
      btn.click();
      await sleep(650);

      // Validate: db-options exist only when the country/database dropdown is open.
      const dbOption = document.querySelector('[data-at="db-option"]');
      if (dbOption) {
        console.log("Country selector clicked (db-option detected).");
        await sleep(550); // allow dropdown to stabilize
        return true;
      }

      // Close any other dropdown/popup we might have opened.
      try {
        document.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
          })
        );
        document.body?.click();
      } catch (e) {
        // ignore
      }
      await sleep(200);
    }

    console.log(
      "Country selector not found with any selector. Debugging DOM..."
    );
    const buttons = document.querySelectorAll("button");
    console.log(`Found ${buttons.length} buttons on page`);
    buttons.forEach((btn, index) => {
      if (index < 5) {
        console.log(`Button ${index}:`, btn.outerHTML.substring(0, 100));
      }
    });

    return false;
  }

  async function getCountryElements() {
    // Wait for the dropdown container to be fully visible
    await sleep(800);

    const isVisible = (el) =>
      !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));

    function findCountryDropdownRoot() {
      // Best signal: db-option elements exist only when the country dropdown is open
      const dbOption = document.querySelector('[data-at="db-option"]');
      if (dbOption) {
        const root =
          dbOption.closest('[id$="-popper"]') ||
          dbOption.closest('[role="listbox"]') ||
          dbOption.closest('[data-ui-name="Select.Content"]');
        if (root) return root;
      }

      // Fallback: find a visible Semrush "popper" container that contains db-options
      const poppers = Array.from(
        document.querySelectorAll('[id^="igc-ui-kit-"][id$="-popper"]')
      ).filter(isVisible);
      for (const p of poppers) {
        if (p.querySelector('[data-at="db-option"]')) return p;
      }

      // Last resort: any visible listbox that contains db-options
      const listboxes = Array.from(document.querySelectorAll('[role="listbox"]')).filter(
        isVisible
      );
      for (const lb of listboxes) {
        if (lb.querySelector('[data-at="db-option"]')) return lb;
      }

      return null;
    }

    const dropdownRoot = findCountryDropdownRoot();

    let countries = [];

    if (dropdownRoot) {
      console.log(
        "Found country dropdown container, extracting country options..."
      );
      // Find all country option elements within the dropdown root
      const selectors = [
        'div[data-ui-name="Select.Option"][data-at="db-option"]',
        'div[data-ui-name="Select.Option"]',
        'div[role="option"]',
        'div[data-at="select-option"]',
      ];

      for (const selector of selectors) {
        countries = Array.from(dropdownRoot.querySelectorAll(selector));
        if (countries.length > 0) {
          console.log(
            `Found ${countries.length} country elements in dropdown using selector: ${selector}`
          );
          break;
        }
      }
    }

    // Fallback: search entire document if popper approach fails
    if (countries.length === 0) {
      console.log(
        "Popper container search yielded no results, trying fallback selectors..."
      );
      const fallbackSelectors = [
        'div[data-ui-name="Select.Option"][data-at="db-option"]',
        'div[data-ui-name="Select.Option"]',
        '[role="option"]',
        'div[data-at="select-option"]',
      ];

      for (const selector of fallbackSelectors) {
        countries = Array.from(document.querySelectorAll(selector));
        if (countries.length > 0) {
          console.log(
            `Found ${countries.length} country elements in document using selector: ${selector}`
          );
          break;
        }
      }
    }

    if (countries.length === 0) {
      console.log(
        "No country elements found with any selector. Debugging DOM..."
      );
      const dropdown = document.querySelector(
        '[role="listbox"], [data-ui-name="Select.Content"], [id$="-popper"]'
      );
      if (dropdown) {
        console.log("Found dropdown container:", dropdown);
        console.log(
          "Dropdown innerHTML:",
          dropdown.innerHTML.substring(0, 500)
        );
      } else {
        console.log("No dropdown container found");
      }
    }

    return countries;
  }

  function getCountryName(countryElement) {
    const nameEl = countryElement.querySelector('[data-ui-name="Box"]');
    const t = (nameEl ? nameEl.textContent : countryElement.textContent) || "";
    return (t || "").toString().replace(/\s+/g, " ").trim() || "Unknown";
  }

  function normalizeText(text) {
    return (text || "")
      .toString()
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function isIsoCountryCode2(text) {
    const t = (text || "").toString().trim();
    return /^[a-z]{2}$/i.test(t);
  }

  function isoCode2ToEnglishName(code2) {
    if (!isIsoCountryCode2(code2)) return "";
    try {
      const dn = new Intl.DisplayNames(["en"], { type: "region" });
      return dn.of(code2.toUpperCase()) || "";
    } catch (e) {
      return "";
    }
  }

  function getCountryDropdownScrollContainer() {
    // Find the currently-open country dropdown root (IDs are dynamic in SEMrush UI)
    const dbOption = document.querySelector('[data-at="db-option"]');
    const root =
      dbOption?.closest('[id$="-popper"]') ||
      dbOption?.closest('[role="listbox"]') ||
      dbOption?.closest('[data-ui-name="Select.Content"]') ||
      document.querySelector('[role="listbox"]') ||
      document.querySelector('[data-ui-name="Select.Content"]') ||
      document.querySelector('[id^="igc-ui-kit-"][id$="-popper"]');

    if (!root) return null;
    return (
      root.querySelector?.('[role="listbox"]') ||
      root.querySelector?.('[data-ui-name="Select.Content"]') ||
      root
    );
  }

  async function selectCountryByName(targetCountryName) {
    const originalTarget = (targetCountryName || "").toString().trim();
    const target = normalizeText(originalTarget);
    if (!target) return false;

    if (!(await clickCountrySelector())) {
      return false;
    }

    const scrollContainer = getCountryDropdownScrollContainer();
    const maxScrolls = 250;

    const tryTypeaheadFilter = async () => {
      const root =
        scrollContainer?.closest?.('[id$="-popper"]') ||
        scrollContainer?.closest?.('[role="listbox"]') ||
        scrollContainer?.closest?.('[data-ui-name="Select.Content"]') ||
        document.querySelector('[id$="-popper"] [data-at="db-option"]')?.closest?.('[id$="-popper"]') ||
        null;

      const input =
        root?.querySelector?.('input[type="search"]') ||
        root?.querySelector?.('input[placeholder*="search" i]') ||
        root?.querySelector?.('input[aria-label*="search" i]') ||
        document.querySelector('[id$="-popper"] input[type="search"]') ||
        null;

      if (!input || !originalTarget) return false;

      try {
        input.focus?.();
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(120);
        input.value = originalTarget;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(250);
      } catch (e) {
        return false;
      }

      const countryElements = await getCountryElements();
      if (!countryElements || countryElements.length === 0) return false;

      const exactMatch = countryElements.find(
        (el) => normalizeText(getCountryName(el)) === target
      );
      const fuzzyMatch =
        exactMatch ||
        countryElements.find((el) => normalizeText(getCountryName(el)).includes(target));

      if (fuzzyMatch) {
        fuzzyMatch.click();
        await sleep(2500); // wait for table/data refresh
        return true;
      }

      return false;
    };

    if (await tryTypeaheadFilter()) {
      return true;
    }

    if (scrollContainer) {
      scrollContainer.scrollTop = 0;
      scrollContainer.dispatchEvent(new Event("scroll", { bubbles: true }));
      await sleep(200);
    }

    for (let i = 0; i < maxScrolls; i++) {
      const countryElements = await getCountryElements();
      if (countryElements && countryElements.length > 0) {
        const exactMatch = countryElements.find(
          (el) => normalizeText(getCountryName(el)) === target
        );
        const fuzzyMatch =
          exactMatch ||
          countryElements.find((el) =>
            normalizeText(getCountryName(el)).includes(target)
          );

        if (fuzzyMatch) {
          fuzzyMatch.click();
          await sleep(2500); // wait for table/data refresh
          return true;
        }
      }

      if (!scrollContainer) break;

      const before = scrollContainer.scrollTop;
      scrollContainer.scrollTop = before + scrollContainer.clientHeight;
      scrollContainer.dispatchEvent(new Event("scroll", { bubbles: true }));
      await sleep(250);

      const after = scrollContainer.scrollTop;
      const atBottom =
        scrollContainer.scrollTop + scrollContainer.clientHeight >=
        scrollContainer.scrollHeight - 5;

      if (after === before || atBottom) break;
    }

    // Best-effort close dropdown
    try {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
        })
      );
      document.body?.click();
    } catch (e) {
      // ignore
    }
    return false;
  }

  function findTrafficSortTrigger() {
    const selectorCandidates = [
      '[data-at="table-head-cell"][name="traffic"]',
      'th[name="traffic"]',
      'button[name="traffic"]',
      '[name="traffic"][role="button"]',
      '[name="traffic"] button',
    ];

    for (const selector of selectorCandidates) {
      const el = document.querySelector(selector);
      if (el) return el.querySelector("button") || el;
    }

    // Fallback: find header element by text
    const headerCandidates = Array.from(
      document.querySelectorAll(
        "thead th, thead [role='columnheader'], [data-at='table-head-cell']"
      )
    );
    const trafficHeader = headerCandidates.find((el) =>
      /traffic/i.test(el.textContent || "")
    );
    if (!trafficHeader) return null;

    return trafficHeader.querySelector("button") || trafficHeader;
  }

  function getAriaSort(el) {
    if (!el) return "";
    return (
      el.getAttribute("aria-sort") ||
      el.closest("[aria-sort]")?.getAttribute("aria-sort") ||
      ""
    );
  }

  async function ensureTrafficSortedDesc() {
    const trigger = findTrafficSortTrigger();
    if (!trigger) {
      console.log("Traffic sort trigger not found");
      return false;
    }

    // Click once, then (if detectable) ensure descending
    trigger.click();
    await sleep(1200);

    const sortState = normalizeText(getAriaSort(trigger));
    if (sortState.includes("ascending")) {
      trigger.click();
      await sleep(1200);
    }

    return true;
  }

  function parseVolumeToNumber(volume) {
    if (!volume || volume === "N/A") return 0;
    let v = volume.toString().replace(/,/g, "").toUpperCase();
    if (v.endsWith("K")) v = parseFloat(v) * 1000;
    else v = parseFloat(v);
    return isNaN(v) ? 0 : v;
  }

  // This function checks if current country meets the criteria
  async function checkCountryCriteria() {
    await sleep(1000); // Wait for summary to load

    // Get Keywords count
    let keywordsCount = 0;
    const keywordsSummary = document.querySelector(
      '[data-at="summary-keywords"] [data-at="summary-value"]'
    );
    if (keywordsSummary) {
      const keywordsText = keywordsSummary.textContent.trim().replace(/,/g, "");
      keywordsCount = parseInt(keywordsText) || 0;
    }

    // Get Traffic count
    let trafficCount = 0;
    const trafficSummary = document.querySelector(
      '[data-at="summary-traffic"] [data-at="summary-value"]'
    );
    if (trafficSummary) {
      const trafficText = trafficSummary.textContent.trim().replace(/,/g, "");
      trafficCount = parseInt(trafficText) || 0;
    }

    // Check if country has high volume keywords (5.4k or above)
    let hasHighVolumeKeywords = false;
    const table =
      document.querySelector("#cl-position-changes-table") ||
      document.querySelector("table");
    if (table) {
      const rowNodes = table.querySelectorAll('[data-at="table-row"]');
      for (const row of rowNodes) {
        const volEl = row.querySelector(
          '[name="volume"] [data-at="display-number"]'
        );
        if (volEl) {
          const volumeText = volEl.textContent.trim();
          const volume = parseVolumeToNumber(volumeText);
          if (volume >= 5400) {
            hasHighVolumeKeywords = true;
            break;
          }
        }
      }
    }

    console.log(
      `Country criteria check: Keywords=${keywordsCount}, Traffic=${trafficCount}, HasHighVolumeKeywords=${hasHighVolumeKeywords}`
    );

    // Check if meets criteria: Always return true to process all countries
    // We'll use volume-based filtering instead
    return {
      meets: true, // Always process all countries
      keywordsCount,
      trafficCount,
      hasHighVolumeKeywords,
    };
  }

  // Legacy cleanup: older versions used sessionStorage "autoStartFromHome" to trigger background starts.
  // This extension should only start scraping when the user presses Start in the popup.
  try {
    sessionStorage.removeItem("autoStartFromHome");
  } catch (e) {
    // ignore
  }
})();
