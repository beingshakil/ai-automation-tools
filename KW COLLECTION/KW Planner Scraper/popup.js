let keywords = [];
let currentProcess = 0;
let totalProcess = 0;
let pendingXLSXData = null;
let pendingColumnSelectionData = null; // Stores data for column selection modal
let currentFileSource = 'default';

// Helper function to inject content script if not loaded
async function ensureContentScriptLoaded(tabId) {
  return new Promise((resolve) => {
    // First, try to ping the content script
    chrome.tabs.sendMessage(tabId, { action: "ping" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        // Content script not loaded, inject it
        console.log("Content script not responding, injecting...");
        chrome.scripting.executeScript({
          target: { tabId: tabId },
          files: ["content.js"]
        }, () => {
          if (chrome.runtime.lastError) {
            console.error("Failed to inject content script:", chrome.runtime.lastError.message);
            resolve(false);
          } else {
            console.log("Content script injected successfully");
            // Wait a bit for the script to initialize
            setTimeout(() => resolve(true), 500);
          }
        });
      } else {
        // Content script already loaded
        console.log("Content script already loaded");
        resolve(true);
      }
    });
  });
}

// Default Performance Configuration (Conservative)
const DEFAULT_PERFORMANCE_CONFIG = {
  // Performance tuning (all current values - zero change)
  POLLING_INTERVAL: 500, // ms - waitForResults check speed
  SCROLL_WAIT: 200, // ms - scroll iteration wait
  BUTTON_POLL_INTERVAL: 400, // ms - button search speed
  STABILITY_CHECKS: 3, // count - consecutive stable checks

  // Typing behavior
  ENABLE_FAST_TYPING: false, // false = char-by-char (current)
  CHAR_TYPING_DELAY: 30, // ms per character

  // Page waits
  PAGE_STABILITY_WAIT: 2000, // ms - initial page wait
  POST_NAVIGATION_WAIT: 2000, // ms - after navigation
  SETTINGS_BUFFER: 500, // ms - between settings

  // Settings re-verification
  RECHECK_SETTINGS_PER_BATCH: true, // true = check every batch (current)
  RECHECK_INTERVAL: 600000, // ms - 10 minutes
  RECHECK_ON_ERROR: true, // always re-check after error

  // Cycle management
  ENABLE_CYCLES: true, // keep 10-min cycles
  CYCLE_DURATION: 600000, // ms - 10 minutes (current)
  AUTO_DOWNLOAD: true,
  PERSIST_STATE: true, // NEW - save state on reload

  // Scraping strategy
  TWO_PHASE_SCRAPE: true, // true = current behavior

  // Debug & monitoring
  ENABLE_TIMING_LOGS: false,
  ENABLE_PERFORMANCE_METRICS: false,
};

document.addEventListener("DOMContentLoaded", function () {
  // Get element references
  const keywordsLoadedBtn = document.getElementById("keywordsLoadedBtn");
  const scrapedResultsBtn = document.getElementById("scrapedResultsBtn");
  const processStatusBtn = document.getElementById("processStatusBtn");
  const startRowInput = document.getElementById("startRow");
  const endRowInput = document.getElementById("endRow");
  const keywordsPerSearchInput = document.getElementById("keywordsPerSearch");
  const extractProvidedCheckbox = document.getElementById(
    "extractProvidedKeywords"
  );
  const extractIdeasCheckbox = document.getElementById("extractKeywordIdeas");

  // Advanced settings elements
  const useCustomLanguageCheckbox =
    document.getElementById("useCustomLanguage");
  const customLanguageInput = document.getElementById("customLanguage");
  const volumeLimitInput = document.getElementById("volumeLimit");
  const applySettingsBtn = document.getElementById("applySettingsBtn");
  const resetSettingsBtn = document.getElementById("resetSettingsBtn");

  // Helper to keep the popup height in sync with current content (prevents blank space after collapse)
  const normalizePopupHeight = () => {
    // Allow layout to settle, then size the popup to the current content
    requestAnimationFrame(() => {
      document.body.style.height = "auto";
      document.documentElement.style.height = "auto";
      requestAnimationFrame(() => {
        const container = document.querySelector(".container");
        const targetHeight = container
          ? Math.ceil(container.getBoundingClientRect().height)
          : document.documentElement.scrollHeight;
        const minHeight = 200;
        const maxHeight = 600; // Matches body max-height in CSS
        const clampedHeight = Math.min(
          Math.max(targetHeight, minHeight),
          maxHeight
        );
        document.body.style.height = `${clampedHeight}px`;
        document.documentElement.style.height = `${clampedHeight}px`;
      });
    });
  };

  // Restore all saved UI states first
  restoreUIState();

  // ============================================================================
  // Tab Navigation System
  // ============================================================================
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  // Restore active tab from storage
  chrome.storage.local.get(['activeTab'], function(result) {
    const activeTab = result.activeTab || 'processing';
    switchTab(activeTab);
  });

  // Add click listeners to tab buttons
  tabButtons.forEach(button => {
    button.addEventListener('click', function() {
      const targetTab = this.dataset.tab;
      switchTab(targetTab);
    });
  });

  function switchTab(tabName) {
    // Update tab buttons
    tabButtons.forEach(btn => {
      const isActive = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive);
    });

    // Update tab content
    tabContents.forEach(content => {
      const isTargetTab = content.id === tabName + 'Tab';
      content.classList.toggle('active', isTargetTab);
      content.style.display = isTargetTab ? 'block' : 'none';
    });

    normalizePopupHeight();

    // Save active tab to storage
    chrome.storage.local.set({ activeTab: tabName });
  }

  // ============================================================================
  // Config Section Accordion System
  // ============================================================================
  const sectionHeaders = document.querySelectorAll('.collapsible .section-header');

  // Ensure collapsed panels start fully hidden (prevents stray whitespace on load)
  document.querySelectorAll('.section-content.collapsed').forEach((panel) => {
    panel.style.display = 'none';
  });
  normalizePopupHeight();

  // Restore expanded sections from storage
  chrome.storage.local.get(['expandedSections'], function(result) {
    const expandedSections = result.expandedSections || [];
    expandedSections.forEach(sectionId => {
      const section = document.querySelector(`[data-section="${sectionId}"]`);
      if (section) {
        expandSection(section);
      }
    });
  });

  // Add click listeners to section headers
  sectionHeaders.forEach(header => {
    header.addEventListener('click', function() {
      toggleSection(this);
    });
  });

  function toggleSection(header) {
    const configSection = header.closest('.config-section');
    const content = configSection.querySelector('.section-content');
    const sectionId = header.dataset.section;
    const isExpanded = configSection.classList.contains('expanded');

    if (isExpanded) {
      collapseSection(header);
    } else {
      expandSection(header);
    }
  }

  function expandSection(header) {
    const configSection = header.closest('.config-section');
    const content = configSection.querySelector('.section-content');
    const sectionId = header.dataset.section;

    // Make sure the panel is measurable before animating open
    content.style.display = 'block';
    // Force reflow so the transition starts from the collapsed state
    void content.offsetHeight;

    configSection.classList.add('expanded');
    content.classList.remove('collapsed');
    content.classList.add('expanded');
    header.setAttribute('aria-expanded', 'true');
    normalizePopupHeight();

    // Save to storage
    chrome.storage.local.get(['expandedSections'], function(result) {
      const expandedSections = result.expandedSections || [];
      if (!expandedSections.includes(sectionId)) {
        expandedSections.push(sectionId);
        chrome.storage.local.set({ expandedSections });
      }
    });
  }

  function collapseSection(header) {
    const configSection = header.closest('.config-section');
    const content = configSection.querySelector('.section-content');
    const sectionId = header.dataset.section;

    configSection.classList.remove('expanded');
    content.classList.remove('expanded');
    content.classList.add('collapsed');
    header.setAttribute('aria-expanded', 'false');

    // Hide after the collapse animation to prevent lingering blank space
    setTimeout(() => {
      if (content.classList.contains('collapsed')) {
        content.style.display = 'none';
      }

      // Reset scroll position of parent tab-content after transition to prevent blank space
      const tabContent = configSection.closest('.tab-content');
      if (tabContent) {
        const maxScroll = tabContent.scrollHeight - tabContent.clientHeight;
        if (tabContent.scrollTop > maxScroll) {
          tabContent.scrollTop = Math.max(0, maxScroll);
        }
      }
      normalizePopupHeight();
    }, 320); // Slightly after transition duration (300ms)

    // Update storage
    chrome.storage.local.get(['expandedSections'], function(result) {
      const expandedSections = (result.expandedSections || [])
        .filter(id => id !== sectionId);
      chrome.storage.local.set({ expandedSections });
    });
  }

  // ============================================================================
  // Existing Code Below
  // ============================================================================

  // Function to update preset button visual states (defined early for use in event handlers)
  function updatePresetButtonStates(activePreset) {
    const presetButtons = {
      conservative: document.getElementById("presetConservative"),
      balanced: document.getElementById("presetBalanced"),
      fast: document.getElementById("presetFast"),
    };

    // Remove active class from all buttons
    Object.values(presetButtons).forEach((btn) => {
      if (btn) btn.classList.remove("active");
    });

    // Add active class to selected button
    if (presetButtons[activePreset]) {
      presetButtons[activePreset].classList.add("active");
    }
  }

  // Custom language checkbox functionality
  if (useCustomLanguageCheckbox && customLanguageInput) {
    useCustomLanguageCheckbox.addEventListener("change", function () {
      customLanguageInput.disabled = !useCustomLanguageCheckbox.checked;
    });
  }

  // Clear active preset when user manually changes any performance setting
  function clearActivePreset() {
    chrome.storage.local.set({ activePreset: null });
    updatePresetButtonStates(null);
  }

  // Add change listeners to all performance-related inputs
  const performanceInputs = [
    "pollingSpeed",
    "scrollSpeed",
    "stabilityChecks",
    "enableFastTyping",
    "recheckPerBatch",
    "recheckInterval",
    "cycleDuration",
    "autoDownload",
    "persistState",
    "enableTimingLogs",
    "enableMetrics",
  ];

  performanceInputs.forEach((inputId) => {
    const element = document.getElementById(inputId);
    if (element) {
      element.addEventListener("change", clearActivePreset);
    }
  });

  // Apply settings button
  if (applySettingsBtn) {
    applySettingsBtn.addEventListener("click", async function () {
      await saveAllAdvancedSettings();

      // Note: We don't clear the active preset here anymore
      // The preset stays active unless manually changed via input listeners

      // Show feedback with animation
      applySettingsBtn.textContent = "✓ Applied!";
      applySettingsBtn.style.background = "#059669";

      updateStatus("✓ All settings applied successfully");

      setTimeout(() => {
        applySettingsBtn.textContent = "Apply Settings";
        applySettingsBtn.style.background = "";
        updateStatus("Ready to process keywords");
      }, 2000);
    });
  }

  // Reset settings button
  if (resetSettingsBtn) {
    resetSettingsBtn.addEventListener("click", async function () {
      await resetAllAdvancedSettings();

      // Clear active preset when resetting to defaults
      chrome.storage.local.set({ activePreset: null });
      updatePresetButtonStates(null);

      updateStatus("✓ Settings reset to default");
      setTimeout(() => {
        updateStatus("Ready to process keywords");
      }, 2000);
    });
  }

  // Automatically load keywords (custom or default)
  loadKeywords();

  // Check and display stored data count (will be called again after keywords load)
  // This ensures the count shows immediately if popup reopens

  async function loadKeywords() {
    try {
      // Check for custom keywords in storage first
      const stored = await new Promise(resolve => {
        chrome.storage.local.get(['customKeywords', 'customFileInfo'], resolve);
      });

      if (stored.customKeywords && stored.customKeywords.length > 0) {
        // Use custom imported keywords
        keywords = stored.customKeywords;
        currentFileSource = 'custom';
        updateFileSourceDisplay(stored.customFileInfo);
      } else {
        // Fall back to bundled CSV
        await loadBundledCSV();
        currentFileSource = 'default';
        updateFileSourceDisplay(null);
      }

      totalProcess = keywords.length;
      restoreProgressState();
    } catch (error) {
      console.error("Error loading keywords:", error);
      updateStatusButtons(0, 0, 0, 0);
      updateStatus("Error loading keywords");
    }
  }

  async function loadBundledCSV() {
    const csvUrl = chrome.runtime.getURL("input.csv");
    const response = await fetch(csvUrl);
    const csvText = await response.text();
    keywords = parseCSV(csvText);
  }

  function restoreProgressState() {
    chrome.storage.local.get(
      ["currentProcess", "totalProcess", "statusMessage", "isAutomationRunning", "startRow", "endRow", "keywordsPerSearch"],
      function (result) {
        currentProcess = result.currentProcess || 0;
        // Restore totalProcess from storage, or calculate from row range
        if (result.totalProcess !== undefined && result.totalProcess > 0) {
          totalProcess = result.totalProcess;
        } else {
          // Calculate totalProcess as total keywords in range
          const userStartRow = result.startRow ? parseInt(result.startRow) : 2;
          const userEndRow = result.endRow ? parseInt(result.endRow) : null;

          const startRow = Math.max(0, userStartRow - 2);
          const endRow = userEndRow !== null ? userEndRow - 1 : null;
          const keywordsInRange = endRow !== null
            ? endRow - startRow
            : keywords.length - startRow;

          if (keywordsInRange > 0) {
            totalProcess = keywordsInRange;
          }
        }
        const savedStatus =
          result.statusMessage ||
          `Ready to process ${keywords.length} keywords`;
        updateStatus(savedStatus);
        updateStoredDataCount();

        // Restore button states based on automation status
        const isRunning = result.isAutomationRunning || false;
        setButtonStates(!isRunning, isRunning);
      }
    );
  }

  function restoreUIState() {
    // Restore all input fields and checkboxes from storage
    chrome.storage.local.get(
      [
        "startRow",
        "endRow",
        "keywordsPerSearch",
        "extractProvidedKeywords",
        "extractKeywordIdeas",
        "useCustomLanguage",
        "customLanguage",
        "volumeLimit",
      ],
      function (result) {
        if (result.startRow !== undefined && startRowInput) {
          startRowInput.value = result.startRow;
        }
        if (result.endRow !== undefined && endRowInput) {
          endRowInput.value = result.endRow;
        }
        if (result.keywordsPerSearch !== undefined && keywordsPerSearchInput) {
          keywordsPerSearchInput.value = result.keywordsPerSearch;
        } else if (keywordsPerSearchInput && !keywordsPerSearchInput.value) {
          keywordsPerSearchInput.value = 1; // Default value
        }
        if (
          result.extractProvidedKeywords !== undefined &&
          extractProvidedCheckbox
        ) {
          extractProvidedCheckbox.checked = result.extractProvidedKeywords;
        }
        if (result.extractKeywordIdeas !== undefined && extractIdeasCheckbox) {
          extractIdeasCheckbox.checked = result.extractKeywordIdeas;
        }

        // Restore advanced settings
        if (
          result.useCustomLanguage !== undefined &&
          useCustomLanguageCheckbox
        ) {
          useCustomLanguageCheckbox.checked = result.useCustomLanguage;
        }
        if (result.customLanguage !== undefined && customLanguageInput) {
          customLanguageInput.value = result.customLanguage;
        }
        if (result.volumeLimit !== undefined && volumeLimitInput) {
          volumeLimitInput.value = result.volumeLimit;
        } else if (volumeLimitInput && !volumeLimitInput.value) {
          volumeLimitInput.value = 1000; // Default value
        }

        // Update custom language input disabled state
        if (useCustomLanguageCheckbox && customLanguageInput) {
          customLanguageInput.disabled = !useCustomLanguageCheckbox.checked;
        }
      }
    );
  }

  function saveUIState() {
    // Save basic input fields and checkboxes to storage (not advanced settings)
    chrome.storage.local.set({
      startRow: startRowInput.value,
      endRow: endRowInput.value,
      keywordsPerSearch: keywordsPerSearchInput.value,
      extractProvidedKeywords: extractProvidedCheckbox.checked,
      extractKeywordIdeas: extractIdeasCheckbox.checked,
    });
  }

  async function saveAllAdvancedSettings() {
    // Save language & filtering settings (individual keys)
    chrome.storage.local.set({
      useCustomLanguage: useCustomLanguageCheckbox.checked,
      customLanguage: customLanguageInput.value,
      volumeLimit: volumeLimitInput.value,
    });

    // Save performance configuration (single object)
    const perfConfig = getUIConfigValues();
    await savePerformanceConfig(perfConfig);
  }

  async function resetAllAdvancedSettings() {
    // Reset language & filtering to defaults
    useCustomLanguageCheckbox.checked = false;
    customLanguageInput.value = "";
    customLanguageInput.disabled = true;
    volumeLimitInput.value = 1000;

    // Save defaults to storage
    chrome.storage.local.set({
      useCustomLanguage: false,
      customLanguage: "",
      volumeLimit: 1000,
    });

    // Reset performance config to conservative preset
    await applyPreset("conservative");
  }

  // ===== PERFORMANCE CONFIGURATION MANAGEMENT =====

  function getPerformanceConfig() {
    return new Promise((resolve) => {
      chrome.storage.local.get(["performanceConfig"], function (result) {
        resolve(result.performanceConfig || DEFAULT_PERFORMANCE_CONFIG);
      });
    });
  }

  function savePerformanceConfig(config) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ performanceConfig: config }, function () {
        console.log("Performance config saved:", config);
        resolve();
      });
    });
  }

  function getUIConfigValues() {
    const pollingSpeed = document.getElementById("pollingSpeed").value;
    const scrollSpeed = document.getElementById("scrollSpeed").value;
    const stabilityChecks = parseInt(
      document.getElementById("stabilityChecks").value
    );
    const enableFastTyping =
      document.getElementById("enableFastTyping").checked;
    const recheckPerBatch = document.getElementById("recheckPerBatch").checked;
    const recheckInterval = parseInt(
      document.getElementById("recheckInterval").value
    );
    const cycleDuration = parseInt(
      document.getElementById("cycleDuration").value
    );
    const autoDownload = document.getElementById("autoDownload").checked;
    const persistState = document.getElementById("persistState").checked;
    const enableTimingLogs =
      document.getElementById("enableTimingLogs").checked;
    const enableMetrics = document.getElementById("enableMetrics").checked;

    // Map UI values to actual millisecond values
    const pollingIntervalMap = { slow: 500, normal: 400, fast: 300 };
    const scrollWaitMap = { slow: 200, normal: 150, fast: 100 };

    const config = {
      POLLING_INTERVAL: pollingIntervalMap[pollingSpeed],
      SCROLL_WAIT: scrollWaitMap[scrollSpeed],
      BUTTON_POLL_INTERVAL: pollingIntervalMap[pollingSpeed], // Use same as polling
      STABILITY_CHECKS: stabilityChecks,
      ENABLE_FAST_TYPING: enableFastTyping,
      CHAR_TYPING_DELAY: 30,
      PAGE_STABILITY_WAIT: 2000,
      POST_NAVIGATION_WAIT: 2000,
      SETTINGS_BUFFER: 500,
      RECHECK_SETTINGS_PER_BATCH: recheckPerBatch,
      RECHECK_INTERVAL: recheckInterval,
      RECHECK_ON_ERROR: true,
      ENABLE_CYCLES: true,
      CYCLE_DURATION: cycleDuration,
      AUTO_DOWNLOAD: autoDownload,
      PERSIST_STATE: persistState,
      TWO_PHASE_SCRAPE: true,
      ENABLE_TIMING_LOGS: enableTimingLogs,
      ENABLE_PERFORMANCE_METRICS: enableMetrics,
    };

    return config;
  }

  function setUIConfigValues(config) {
    // Map millisecond values back to UI select values
    const pollingSpeedMap = { 500: "slow", 400: "normal", 300: "fast" };
    const scrollSpeedMap = { 200: "slow", 150: "normal", 100: "fast" };

    document.getElementById("pollingSpeed").value =
      pollingSpeedMap[config.POLLING_INTERVAL] || "slow";
    document.getElementById("scrollSpeed").value =
      scrollSpeedMap[config.SCROLL_WAIT] || "slow";
    document.getElementById("stabilityChecks").value = config.STABILITY_CHECKS;
    document.getElementById("enableFastTyping").checked =
      config.ENABLE_FAST_TYPING;
    document.getElementById("recheckPerBatch").checked =
      config.RECHECK_SETTINGS_PER_BATCH;
    document.getElementById("recheckInterval").value = config.RECHECK_INTERVAL;
    document.getElementById("cycleDuration").value = config.CYCLE_DURATION;
    document.getElementById("autoDownload").checked = config.AUTO_DOWNLOAD;
    document.getElementById("persistState").checked = config.PERSIST_STATE;
    document.getElementById("enableTimingLogs").checked =
      config.ENABLE_TIMING_LOGS;
    document.getElementById("enableMetrics").checked =
      config.ENABLE_PERFORMANCE_METRICS;

    // Toggle metrics display
    toggleMetricsDisplay(config.ENABLE_PERFORMANCE_METRICS);
  }

  function toggleMetricsDisplay(show) {
    const metricsDisplay = document.getElementById("metricsDisplay");
    if (metricsDisplay) {
      metricsDisplay.style.display = show ? "block" : "none";
    }
  }

  async function applyPreset(presetName) {
    let config;

    switch (presetName) {
      case "conservative":
        config = { ...DEFAULT_PERFORMANCE_CONFIG };
        break;

      case "balanced":
        config = {
          POLLING_INTERVAL: 400, // Normal speed
          SCROLL_WAIT: 150, // Normal speed
          BUTTON_POLL_INTERVAL: 400,
          STABILITY_CHECKS: 2, // Reduced from 3
          ENABLE_FAST_TYPING: false, // Keep safe
          CHAR_TYPING_DELAY: 30,
          PAGE_STABILITY_WAIT: 2000,
          POST_NAVIGATION_WAIT: 2000,
          SETTINGS_BUFFER: 500,
          RECHECK_SETTINGS_PER_BATCH: false, // Skip re-check
          RECHECK_INTERVAL: 600000,
          RECHECK_ON_ERROR: true,
          ENABLE_CYCLES: true,
          CYCLE_DURATION: 600000,
          AUTO_DOWNLOAD: true,
          PERSIST_STATE: true,
          TWO_PHASE_SCRAPE: true,
          ENABLE_TIMING_LOGS: false,
          ENABLE_PERFORMANCE_METRICS: false,
        };
        break;

      case "fast":
        config = {
          POLLING_INTERVAL: 300, // Fast speed
          SCROLL_WAIT: 100, // Fast speed
          BUTTON_POLL_INTERVAL: 300,
          STABILITY_CHECKS: 2, // Reduced
          ENABLE_FAST_TYPING: true, // Enable fast typing
          CHAR_TYPING_DELAY: 30,
          PAGE_STABILITY_WAIT: 2000,
          POST_NAVIGATION_WAIT: 2000,
          SETTINGS_BUFFER: 500,
          RECHECK_SETTINGS_PER_BATCH: false, // Skip re-check
          RECHECK_INTERVAL: 600000,
          RECHECK_ON_ERROR: true,
          ENABLE_CYCLES: true,
          CYCLE_DURATION: 600000,
          AUTO_DOWNLOAD: true,
          PERSIST_STATE: true,
          TWO_PHASE_SCRAPE: true,
          ENABLE_TIMING_LOGS: false,
          ENABLE_PERFORMANCE_METRICS: true, // Enable metrics
        };
        break;

      default:
        config = { ...DEFAULT_PERFORMANCE_CONFIG };
    }

    await savePerformanceConfig(config);
    setUIConfigValues(config);

    // Save active preset to storage
    chrome.storage.local.set({ activePreset: presetName });

    // Update button visual states
    updatePresetButtonStates(presetName);

    // Show feedback message
    updateStatus(
      `✓ ${
        presetName.charAt(0).toUpperCase() + presetName.slice(1)
      } preset applied`
    );

    // Clear status after 2 seconds
    setTimeout(() => {
      updateStatus("Settings applied successfully");
    }, 2000);
  }

  // Restore performance config on load
  async function restorePerformanceConfig() {
    const config = await getPerformanceConfig();
    setUIConfigValues(config);

    // Restore active preset button state
    chrome.storage.local.get(["activePreset"], function (result) {
      if (result.activePreset) {
        updatePresetButtonStates(result.activePreset);
      }
    });
  }

  // ===== EVENT LISTENERS FOR PERFORMANCE CONFIG =====

  // Preset buttons
  document
    .getElementById("presetConservative")
    ?.addEventListener("click", function () {
      applyPreset("conservative");
    });

  document
    .getElementById("presetBalanced")
    ?.addEventListener("click", function () {
      applyPreset("balanced");
    });

  document.getElementById("presetFast")?.addEventListener("click", function () {
    applyPreset("fast");
  });

  // Enable metrics checkbox toggle
  document
    .getElementById("enableMetrics")
    ?.addEventListener("change", function () {
      toggleMetricsDisplay(this.checked);
    });

  // Initialize: Restore performance config
  restorePerformanceConfig();

  function parseCSV(csv, kwColumnIndex = null, selectedColumns = []) {
    const lines = csv.split("\n");
    const keywords = [];
    const lastSeenValues = {}; // fill-down for selected columns (e.g., merged/blank city cells)

    // Parse header line
    const headerLine = lines[0] ? lines[0].trim() : '';
    const originalHeaders = headerLine.split(",").map(h => h.trim());
    const headers = originalHeaders.map(h => h.toLowerCase());

    // Find KW column (try common variations or use provided index)
    let kwIndex = kwColumnIndex !== null ? kwColumnIndex : headers.findIndex(h => h === 'kw' || h === 'keyword' || h === 'keywords');
    let langIndex = headers.findIndex(h => h === 'language' || h === 'lang');

    // If no KW header found, assume first column is keywords
    if (kwIndex === -1) {
      kwIndex = 0;
    }

    for (let i = 1; i < lines.length; i++) {
      // Skip header
      const line = lines[i].trim();
      if (line) {
        // Split by comma to get keyword and other columns
        const parts = line.split(",").map(p => p.trim());
        if (parts.length >= 1 && parts[kwIndex]) {
          const keyword = parts[kwIndex];
          const language = langIndex !== -1 && parts[langIndex] ? parts[langIndex] : null;

          const entry = { keyword: keyword, language: language };

          // Add selected additional columns
          selectedColumns.forEach(colIndex => {
            if (colIndex === kwIndex) return;
            const headerName = originalHeaders[colIndex];
            if (!headerName) return;

            const rawValue = (parts[colIndex] ?? "").trim();
            if (rawValue) {
              entry[headerName] = rawValue;
              lastSeenValues[headerName] = rawValue;
              return;
            }

            // If cell is blank/missing, carry-forward last non-empty value for this column
            if (Object.prototype.hasOwnProperty.call(lastSeenValues, headerName)) {
              entry[headerName] = lastSeenValues[headerName];
            }
          });

          keywords.push(entry);
        }
      }
    }
    return keywords;
  }

  // Parse CSV to extract headers only (for column selection)
  function extractCSVHeaders(csv) {
    const lines = csv.split("\n");
    if (!lines[0]) return [];
    const headerLine = lines[0].trim();
    return headerLine.split(",").map((h, index) => ({
      index: index,
      name: h.trim(),
      nameLower: h.toLowerCase().trim()
    }));
  }

  // ===== FILE IMPORT FUNCTIONS =====

  function updateFileSourceDisplay(fileInfo) {
    const currentFileName = document.getElementById("currentFileName");
    const resetToDefaultBtn = document.getElementById("resetToDefaultBtn");

    if (fileInfo && fileInfo.name) {
      currentFileName.textContent = `Using: ${fileInfo.name}`;
      currentFileName.classList.add('custom-file');
      if (fileInfo.sheet) {
        currentFileName.textContent += ` (Sheet: ${fileInfo.sheet})`;
      }
      resetToDefaultBtn.style.display = 'inline-flex';
    } else {
      currentFileName.textContent = 'Using: Default (input.csv)';
      currentFileName.classList.remove('custom-file');
      resetToDefaultBtn.style.display = 'none';
    }
  }

  async function handleFileImport(file) {
    if (!file) return;

    const fileName = file.name.toLowerCase();
    const fileExtension = fileName.split('.').pop();

    try {
      if (fileExtension === 'csv') {
        await importCSVFile(file);
      } else if (fileExtension === 'xlsx' || fileExtension === 'xls') {
        await importXLSXFile(file);
      } else {
        showFileError('Unsupported file format. Please use CSV or XLSX files.');
      }
    } catch (error) {
      console.error('File import error:', error);
      showFileError(`Error importing file: ${error.message}`);
    }
  }

  async function importCSVFile(file) {
    const text = await file.text();
    const headers = extractCSVHeaders(text);

    if (headers.length === 0) {
      showFileError('Invalid CSV format. File must have a header row.');
      return;
    }

    // Store pending data for column selection
    pendingColumnSelectionData = {
      type: 'csv',
      fileName: file.name,
      csvText: text,
      headers: headers
    };

    // Show column selection modal
    showColumnSelectionModal(headers);
  }

  async function importXLSXFile(file) {
    if (typeof XLSX === 'undefined') {
      showFileError('XLSX library not loaded. Please refresh the extension.');
      return;
    }

    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
    const sheetNames = workbook.SheetNames;

    if (sheetNames.length === 0) {
      showFileError('The Excel file contains no sheets.');
      return;
    }

    if (sheetNames.length === 1) {
      // Single sheet - import directly
      processXLSXSheet(workbook, sheetNames[0], file.name);
    } else {
      // Multiple sheets - show selection modal
      pendingXLSXData = { workbook, fileName: file.name };
      showSheetSelectionModal(sheetNames);
    }
  }

  function processXLSXSheet(workbook, sheetName, fileName) {
    const worksheet = workbook.Sheets[sheetName];
    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

    if (jsonData.length === 0) {
      showFileError('The selected sheet is empty.');
      return;
    }

    const headers = extractXLSXHeaders(jsonData);

    if (headers.length === 0) {
      showFileError('Invalid format. Sheet must have a header row.');
      return;
    }

    // Store pending data for column selection
    pendingColumnSelectionData = {
      type: 'xlsx',
      fileName: fileName,
      sheetName: sheetName,
      jsonData: jsonData,
      headers: headers
    };

    // Show column selection modal
    showColumnSelectionModal(headers);
  }

  function parseXLSXData(jsonData, kwColumnIndex = null, selectedColumns = []) {
    const keywordsList = [];
    const originalHeaders = jsonData[0] ? jsonData[0].map(h => String(h).trim()) : [];
    const headers = originalHeaders.map(h => h.toLowerCase());
    const lastSeenValues = {}; // fill-down for selected columns (e.g., merged/blank city cells)

    // Find KW column (try common variations or use provided index)
    let kwIndex = kwColumnIndex !== null ? kwColumnIndex : headers.findIndex(h => h === 'kw' || h === 'keyword' || h === 'keywords');
    let langIndex = headers.findIndex(h => h === 'language' || h === 'lang');

    // If no KW header found, assume first column is keywords
    if (kwIndex === -1) {
      kwIndex = 0;
    }

    for (let i = 1; i < jsonData.length; i++) {
      const row = jsonData[i];
      if (row && row[kwIndex] !== undefined && row[kwIndex] !== null) {
        const keyword = String(row[kwIndex]).trim();
        const language = langIndex !== -1 && row[langIndex] ? String(row[langIndex]).trim() : null;

        if (keyword) {
          const entry = { keyword, language };

          // Add selected additional columns
          selectedColumns.forEach(colIndex => {
            if (colIndex === kwIndex) return;
            const headerName = originalHeaders[colIndex];
            if (!headerName) return;

            const cellValue = row ? row[colIndex] : undefined;
            const rawValue =
              cellValue === undefined || cellValue === null
                ? ""
                : String(cellValue).trim();

            if (rawValue) {
              entry[headerName] = rawValue;
              lastSeenValues[headerName] = rawValue;
              return;
            }

            // If cell is blank/missing (common with merged cells), carry-forward last non-empty value
            if (Object.prototype.hasOwnProperty.call(lastSeenValues, headerName)) {
              entry[headerName] = lastSeenValues[headerName];
            }
          });

          keywordsList.push(entry);
        }
      }
    }

    return keywordsList;
  }

  // Parse XLSX data to extract headers only (for column selection)
  function extractXLSXHeaders(jsonData) {
    if (!jsonData || !jsonData[0]) return [];
    return jsonData[0].map((h, index) => ({
      index: index,
      name: String(h).trim(),
      nameLower: String(h).toLowerCase().trim()
    }));
  }

  function validateKeywords(keywordsList) {
    if (!Array.isArray(keywordsList) || keywordsList.length === 0) {
      return false;
    }

    // Check that at least some entries have valid keywords
    const validCount = keywordsList.filter(k => k.keyword && k.keyword.trim().length > 0).length;
    return validCount > 0;
  }

  async function saveCustomKeywords(keywordsList, fileInfo) {
    // Check storage quota
    const estimatedSize = JSON.stringify(keywordsList).length;
    const MAX_STORAGE_SIZE = 5 * 1024 * 1024; // 5MB limit for chrome.storage.local

    if (estimatedSize > MAX_STORAGE_SIZE) {
      showFileError(`File too large. Maximum ${Math.floor(MAX_STORAGE_SIZE / 1024 / 1024)}MB of keyword data allowed.`);
      return;
    }

    try {
      await new Promise((resolve, reject) => {
        chrome.storage.local.set({
          customKeywords: keywordsList,
          customFileInfo: fileInfo
        }, () => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      });

      // Update global state
      keywords = keywordsList;
      currentFileSource = 'custom';
      totalProcess = keywords.length;

      // Reset progress when new file is imported
      currentProcess = 0;
      chrome.storage.local.set({
        currentProcess: 0,
        totalProcess: keywords.length
      });

      // Update UI
      updateFileSourceDisplay(fileInfo);
      updateStatusButtons(keywords.length, 0, 0, totalProcess);
      updateStatus(`Imported ${keywords.length} keywords from ${fileInfo.name}`);

      // Hide any error messages
      hideFileError();

    } catch (error) {
      showFileError(`Failed to save keywords: ${error.message}`);
    }
  }

  async function resetToDefaultKeywords() {
    try {
      // Remove custom keywords from storage
      await new Promise(resolve => {
        chrome.storage.local.remove(['customKeywords', 'customFileInfo'], resolve);
      });

      // Reload bundled CSV
      await loadBundledCSV();
      currentFileSource = 'default';
      totalProcess = keywords.length;

      // Reset progress
      currentProcess = 0;
      chrome.storage.local.set({
        currentProcess: 0,
        totalProcess: keywords.length
      });

      // Update UI
      updateFileSourceDisplay(null);
      updateStatusButtons(keywords.length, 0, 0, totalProcess);
      updateStatus(`Reset to default. Loaded ${keywords.length} keywords`);

    } catch (error) {
      console.error('Error resetting to default:', error);
      updateStatus('Error resetting to default keywords');
    }
  }

  // Sheet Selection Modal Functions
  function showSheetSelectionModal(sheetNames) {
    const sheetSelector = document.getElementById("sheetSelector");
    const modal = document.getElementById("sheetSelectionModal");

    // Populate dropdown
    sheetSelector.innerHTML = '';
    sheetNames.forEach((name, index) => {
      const option = document.createElement('option');
      option.value = index;
      option.textContent = name;
      sheetSelector.appendChild(option);
    });

    // Show modal
    modal.style.display = 'flex';
  }

  function hideSheetSelectionModal() {
    const modal = document.getElementById("sheetSelectionModal");
    modal.style.display = 'none';
    pendingXLSXData = null;
  }

  function confirmSheetSelection() {
    if (!pendingXLSXData) return;

    const sheetSelector = document.getElementById("sheetSelector");
    const selectedIndex = parseInt(sheetSelector.value);
    const sheetName = pendingXLSXData.workbook.SheetNames[selectedIndex];

    processXLSXSheet(pendingXLSXData.workbook, sheetName, pendingXLSXData.fileName);
    hideSheetSelectionModal();
  }

  // Column Selection Modal Functions
  function showColumnSelectionModal(headers) {
    const keywordColumnSelector = document.getElementById("keywordColumnSelector");
    const additionalColumnsContainer = document.getElementById("additionalColumnsContainer");
    const modal = document.getElementById("columnSelectionModal");

    // Populate keyword column dropdown
    keywordColumnSelector.innerHTML = '';
    headers.forEach((header, index) => {
      const option = document.createElement('option');
      option.value = header.index;
      option.textContent = header.name;
      // Pre-select if it matches common keyword column names
      if (header.nameLower === 'kw' || header.nameLower === 'keyword' || header.nameLower === 'keywords') {
        option.selected = true;
      }
      keywordColumnSelector.appendChild(option);
    });

    // Populate additional columns checkboxes
    additionalColumnsContainer.innerHTML = '';
    headers.forEach((header) => {
      // Skip common keyword/language columns from additional selection
      if (header.nameLower === 'kw' || header.nameLower === 'keyword' || header.nameLower === 'keywords' ||
          header.nameLower === 'language' || header.nameLower === 'lang') {
        return;
      }

      const label = document.createElement('label');
      label.className = 'checkbox-container';
      label.innerHTML = `
        <input type="checkbox" data-column-index="${header.index}" data-column-name="${header.name}" />
        <span class="checkmark"></span>
        <span class="checkbox-text">${header.name}</span>
      `;
      additionalColumnsContainer.appendChild(label);
    });

    // Show message if no additional columns available
    if (additionalColumnsContainer.children.length === 0) {
      additionalColumnsContainer.innerHTML = '<div class="text-muted text-small">No additional columns available</div>';
    }

    // Show modal
    modal.style.display = 'flex';
  }

  function hideColumnSelectionModal() {
    const modal = document.getElementById("columnSelectionModal");
    modal.style.display = 'none';
    pendingColumnSelectionData = null;
  }

  function confirmColumnSelection() {
    if (!pendingColumnSelectionData) return;

    const keywordColumnSelector = document.getElementById("keywordColumnSelector");
    const additionalColumnsContainer = document.getElementById("additionalColumnsContainer");

    // Get selected keyword column index
    const kwColumnIndex = parseInt(keywordColumnSelector.value);

    // Get selected additional columns
    const selectedColumns = [];
    const selectedColumnNames = [];
    additionalColumnsContainer.querySelectorAll('input[type="checkbox"]:checked').forEach(checkbox => {
      selectedColumns.push(parseInt(checkbox.dataset.columnIndex));
      selectedColumnNames.push(checkbox.dataset.columnName);
    });

    let parsedKeywords;

    if (pendingColumnSelectionData.type === 'csv') {
      parsedKeywords = parseCSV(pendingColumnSelectionData.csvText, kwColumnIndex, selectedColumns);
    } else {
      parsedKeywords = parseXLSXData(pendingColumnSelectionData.jsonData, kwColumnIndex, selectedColumns);
    }

    if (!validateKeywords(parsedKeywords)) {
      showFileError('Invalid format. Selected column must have valid keywords.');
      return;
    }

    const fileInfo = {
      name: pendingColumnSelectionData.fileName,
      type: pendingColumnSelectionData.type,
      rowCount: parsedKeywords.length,
      importedAt: new Date().toISOString(),
      selectedColumns: selectedColumnNames // Store selected column names
    };

    if (pendingColumnSelectionData.type === 'xlsx') {
      fileInfo.sheet = pendingColumnSelectionData.sheetName;
    }

    saveCustomKeywords(parsedKeywords, fileInfo);
    hideColumnSelectionModal();
  }

  // Error Display Functions
  function showFileError(message) {
    let errorEl = document.querySelector('.file-error');
    if (!errorEl) {
      errorEl = document.createElement('div');
      errorEl.className = 'file-error';
      const importSection = document.querySelector('.file-import-section');
      if (importSection) {
        importSection.appendChild(errorEl);
      }
    }
    errorEl.textContent = message;
    errorEl.style.display = 'block';
  }

  function hideFileError() {
    const errorEl = document.querySelector('.file-error');
    if (errorEl) {
      errorEl.style.display = 'none';
    }
  }

  function updateStatusButtons(
    keywordsCount,
    scrapedCount,
    currentProc,
    totalProc
  ) {
    const keywordsLoadedBtn = document.getElementById("keywordsLoadedBtn");
    const scrapedResultsBtn = document.getElementById("scrapedResultsBtn");
    const processStatusBtn = document.getElementById("processStatusBtn");

    if (keywordsLoadedBtn) {
      keywordsLoadedBtn.textContent = keywordsCount || "0";
    }
    if (scrapedResultsBtn) {
      scrapedResultsBtn.textContent = scrapedCount || "0";
    }
    if (processStatusBtn) {
      processStatusBtn.textContent = `${currentProc}/${totalProc}`;
    }
  }

  function updateStoredDataCount() {
    chrome.storage.local.get(["automationResults"], function (result) {
      const storedData = result.automationResults || [];
      const count = storedData.length;

      // Progress shows current row / total keywords in range
      updateStatusButtons(keywords.length, count, currentProcess, totalProcess);
    });
  }

  document
    .getElementById("startBtn")
    .addEventListener("click", async function () {
      if (keywords.length === 0) {
        updateStatus("Please upload a CSV file first");
        return;
      }

      // Save UI state before starting
      saveUIState();

      // Get performance config
      const performanceConfig = await getPerformanceConfig();
      console.log("Starting automation with config:", performanceConfig);

      chrome.tabs.query({ active: true, currentWindow: true }, async function (tabs) {
        const batchSize = parseInt(keywordsPerSearchInput.value) || 1;

        // Read row numbers as user sees them in Excel (1-indexed, row 1 = header)
        // Auto-correct values less than 2 to 2 (first data row)
        let userStartRow =
          startRowInput && startRowInput.value
            ? parseInt(startRowInput.value)
            : 2; // Default to row 2 (first data row)
        let userEndRow =
          endRowInput && endRowInput.value ? parseInt(endRowInput.value) : null; // null means process all rows

        // Auto-correct invalid start row (0 or 1) to 2
        if (userStartRow < 2) {
          userStartRow = 2;
          if (startRowInput) startRowInput.value = 2;
        }

        // Auto-correct invalid end row to 2
        if (userEndRow !== null && userEndRow < 2) {
          userEndRow = 2;
          if (endRowInput) endRowInput.value = 2;
        }

        if (userEndRow !== null && userStartRow > userEndRow) {
          alert("End row must be greater than or equal to start row");
          return;
        }

        // Convert Excel row numbers to array indices
        // Excel row 1 = header (not in array)
        // Excel row 2 = array index 0
        // Excel row 3 = array index 1, etc.
        const startRow = userStartRow - 2; // Convert to 0-indexed array index
        const endRow = userEndRow !== null ? userEndRow - 1 : null; // Convert to slice end index (exclusive)

        const extractProvided =
          extractProvidedCheckbox && extractProvidedCheckbox.checked;
        const extractIdeas =
          extractIdeasCheckbox && extractIdeasCheckbox.checked;

        if (!extractProvided && !extractIdeas) {
          alert(
            "Please select at least one extraction option (Provided Keywords or Keyword Ideas)"
          );
          return;
        }

        // Determine language to use: custom language if enabled, otherwise from CSV
        let targetLanguage = null;
        if (
          useCustomLanguageCheckbox &&
          useCustomLanguageCheckbox.checked &&
          customLanguageInput.value.trim()
        ) {
          targetLanguage = customLanguageInput.value.trim();
        } else if (keywords.length > 0 && keywords[0].language) {
          targetLanguage = keywords[0].language;
        }

        // Get volume limit from settings
        const volumeLimit =
          volumeLimitInput && volumeLimitInput.value
            ? parseInt(volumeLimitInput.value)
            : 1000;

        // Check for existing progress to potentially resume
        const savedProgress = await new Promise(resolve => {
          chrome.storage.local.get(['currentProcess', 'totalProcess'], resolve);
        });

        const existingProgress = savedProgress.currentProcess || 0;
        const existingTotal = savedProgress.totalProcess || 0;
        let resumeFromBatch = 0;

        console.log('[Resume Debug] existingProgress:', existingProgress, 'existingTotal:', existingTotal);

        // Offer to resume if there's incomplete progress
        if (existingProgress > 0 && existingProgress < existingTotal) {
          const shouldResume = confirm(
            `Previous progress: ${existingProgress}/${existingTotal} batches completed.\n\n` +
            `Click OK to RESUME from batch ${existingProgress + 1}\n` +
            `Click Cancel to START FRESH from the beginning`
          );

          if (shouldResume) {
            resumeFromBatch = existingProgress;
            console.log('[Resume Debug] User chose to resume, resumeFromBatch:', resumeFromBatch);
          } else {
            console.log('[Resume Debug] User chose to start fresh');
          }
        }

        // Calculate totalProcess as total keywords in range (not batches)
        const keywordsInRange = endRow !== null
          ? endRow - startRow  // endRow is exclusive slice index
          : keywords.length - startRow;

        // Only reset if starting fresh (not resuming)
        if (resumeFromBatch === 0) {
          totalProcess = keywordsInRange;
          currentProcess = 0;
          chrome.storage.local.set({
            isAutomationRunning: true,
            totalProcess: totalProcess,
            currentProcess: 0
          });
        } else {
          // Resuming - keep existing progress
          currentProcess = resumeFromBatch;
          totalProcess = existingTotal;
          chrome.storage.local.set({
            isAutomationRunning: true
          });
        }

        // IMMEDIATELY disable Start button and enable Stop button for instant feedback
        updateStatus(resumeFromBatch > 0 ? `Resuming from batch ${resumeFromBatch + 1}...` : "Automation starting...");
        setButtonStates(false, true); // Start disabled, Stop enabled

        console.log('[Resume Debug] Sending to content script - resumeFromBatch:', resumeFromBatch, 'startRow:', startRow, 'endRow:', endRow);

        // Ensure content script is loaded before sending message
        const tabId = tabs[0].id;
        ensureContentScriptLoaded(tabId).then((loaded) => {
          if (!loaded) {
            updateStatus("Error: Could not load content script. Please refresh the page.");
            setButtonStates(true, false);
            chrome.storage.local.set({ isAutomationRunning: false });
            return;
          }

          chrome.tabs.sendMessage(
            tabId,
            {
              action: "startAutomation",
              keywords: keywords,
              batchSize: batchSize,
              startRow: startRow,
              endRow: endRow,
              extractProvided: extractProvided,
              extractIdeas: extractIdeas,
              language: targetLanguage,
              volumeLimit: volumeLimit,
              config: performanceConfig,
              resumeFromBatch: resumeFromBatch, // Batch index to resume from (0 = fresh start)
            },
            function (response) {
              if (chrome.runtime.lastError) {
                // Content script not ready or not on correct page
                updateStatus("Error: Please refresh the page and try again");
                setButtonStates(true, false); // Start enabled, Stop disabled
                chrome.storage.local.set({ isAutomationRunning: false });
                return;
              }
              if (response && response.success) {
                updateStatus("Automation started...");
              } else {
                // If automation failed to start, re-enable the start button
                updateStatus("Failed to start automation");
                setButtonStates(true, false); // Start enabled, Stop disabled
                chrome.storage.local.set({ isAutomationRunning: false });
              }
            }
          );
        });
      });
    });

  document.getElementById("stopBtn").addEventListener("click", function () {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      chrome.tabs.sendMessage(
        tabs[0].id,
        { action: "stopAutomation" },
        function (response) {
          if (chrome.runtime.lastError) {
            // Content script not available
            console.log("Content script not available:", chrome.runtime.lastError.message);
            setButtonStates(true, false); // Start enabled, Stop disabled
            chrome.storage.local.set({ isAutomationRunning: false });
            return;
          }
          if (response && response.stopped) {
            console.log("Automation stopped");
            setButtonStates(true, false); // Start enabled, Stop disabled
            updateStatus("Automation stopped by user");
            // Mark automation as stopped
            chrome.storage.local.set({ isAutomationRunning: false });
          }
        }
      );
    });
  });

  document.getElementById("downloadBtn").addEventListener("click", function () {
    chrome.storage.local.get(["automationResults"], function (result) {
      if (result.automationResults && result.automationResults.length > 0) {
        downloadCSV(result.automationResults);
      } else {
        updateStatus("No results to download");
      }
    });
  });

  document.getElementById("clearBtn").addEventListener("click", function () {
    if (confirm("Are you sure you want to clear all stored scraped data?")) {
      chrome.storage.local.remove(
        [
          "automationResults",
          "scrapedKeywords",
          "currentProcess",
          "totalProcess",
          "statusMessage",
          "isAutomationRunning",
        ],
        function () {
          currentProcess = 0;
          // Recalculate totalProcess as total keywords in range
          const userStartRow = startRowInput && startRowInput.value
            ? parseInt(startRowInput.value)
            : 2;
          const userEndRow = endRowInput && endRowInput.value
            ? parseInt(endRowInput.value)
            : null;

          const startRow = Math.max(0, userStartRow - 2);
          const endRow = userEndRow !== null ? userEndRow - 1 : null;
          const keywordsInRange = endRow !== null
            ? endRow - startRow
            : keywords.length - startRow;

          totalProcess = keywordsInRange > 0 ? keywordsInRange : keywords.length;

          updateStatusButtons(keywords.length, 0, 0, totalProcess);
          updateStatus("✓ Stored data cleared successfully");
          setButtonStates(true, false); // Reset buttons to initial state
          setTimeout(() => {
            updateStatus(`Ready to process ${keywords.length} keywords`);
          }, 2000);
        }
      );
    }
  });

  // ===== FILE IMPORT EVENT LISTENERS =====

  // Import button click
  const importFileBtn = document.getElementById("importFileBtn");
  const fileInput = document.getElementById("fileInput");
  const resetToDefaultBtn = document.getElementById("resetToDefaultBtn");
  const sheetSelectionModal = document.getElementById("sheetSelectionModal");
  const confirmSheetBtn = document.getElementById("confirmSheetBtn");
  const cancelSheetBtn = document.getElementById("cancelSheetBtn");
  const closeSheetModal = document.getElementById("closeSheetModal");

  // Column selection modal elements
  const columnSelectionModal = document.getElementById("columnSelectionModal");
  const confirmColumnBtn = document.getElementById("confirmColumnBtn");
  const cancelColumnBtn = document.getElementById("cancelColumnBtn");
  const closeColumnModal = document.getElementById("closeColumnModal");

  if (importFileBtn) {
    importFileBtn.addEventListener('click', function() {
      fileInput.click();
    });
  }

  // File input change
  if (fileInput) {
    fileInput.addEventListener('change', function(event) {
      const file = event.target.files[0];
      if (file) {
        handleFileImport(file);
      }
      // Reset input so same file can be re-selected
      event.target.value = '';
    });
  }

  // Reset to default button
  if (resetToDefaultBtn) {
    resetToDefaultBtn.addEventListener('click', function() {
      if (confirm('Reset to default keywords? Your imported file will be removed.')) {
        resetToDefaultKeywords();
      }
    });
  }

  // Sheet selection modal buttons
  if (confirmSheetBtn) {
    confirmSheetBtn.addEventListener('click', confirmSheetSelection);
  }

  if (cancelSheetBtn) {
    cancelSheetBtn.addEventListener('click', hideSheetSelectionModal);
  }

  if (closeSheetModal) {
    closeSheetModal.addEventListener('click', hideSheetSelectionModal);
  }

  // Close modal on outside click
  if (sheetSelectionModal) {
    sheetSelectionModal.addEventListener('click', function(event) {
      if (event.target === sheetSelectionModal) {
        hideSheetSelectionModal();
      }
    });
  }

  // Column selection modal buttons
  if (confirmColumnBtn) {
    confirmColumnBtn.addEventListener('click', confirmColumnSelection);
  }

  if (cancelColumnBtn) {
    cancelColumnBtn.addEventListener('click', hideColumnSelectionModal);
  }

  if (closeColumnModal) {
    closeColumnModal.addEventListener('click', hideColumnSelectionModal);
  }

  // Close column selection modal on outside click
  if (columnSelectionModal) {
    columnSelectionModal.addEventListener('click', function(event) {
      if (event.target === columnSelectionModal) {
        hideColumnSelectionModal();
      }
    });
  }

  // Function to recalculate and update progress display based on row range
  function updateProgressFromRowRange() {
    // Read row numbers as user sees them in Excel (1-indexed, row 1 = header)
    const userStartRow = startRowInput && startRowInput.value
      ? parseInt(startRowInput.value)
      : 2; // Default to row 2 (first data row)
    const userEndRow = endRowInput && endRowInput.value
      ? parseInt(endRowInput.value)
      : null; // null means process all rows

    // Validate and calculate (same logic as start button)
    if (userStartRow < 2) return; // Invalid start row
    if (userEndRow !== null && userEndRow < 2) return; // Invalid end row
    if (userEndRow !== null && userStartRow > userEndRow) return; // Invalid range

    // Convert to array indices
    const startRow = userStartRow - 2;
    const endRow = userEndRow !== null ? userEndRow - 1 : null;

    // Calculate total keywords in range
    const keywordsInRange = endRow !== null
      ? endRow - startRow
      : keywords.length - startRow;

    if (keywordsInRange > 0) {
      totalProcess = keywordsInRange;
      // Update the display (keep current progress, update total)
      updateStoredDataCount();
    }
  }

  // Add event listeners to save UI state when inputs change
  if (startRowInput) {
    startRowInput.addEventListener("change", function() {
      saveUIState();
      updateProgressFromRowRange();
    });
  }
  if (endRowInput) {
    endRowInput.addEventListener("change", function() {
      saveUIState();
      updateProgressFromRowRange();
    });
  }
  if (keywordsPerSearchInput) {
    keywordsPerSearchInput.addEventListener("change", saveUIState);
  }
  if (extractProvidedCheckbox) {
    extractProvidedCheckbox.addEventListener("change", saveUIState);
  }
  if (extractIdeasCheckbox) {
    extractIdeasCheckbox.addEventListener("change", saveUIState);
  }

  function downloadCSV(data) {
    // Check which sections should be exported
    const exportProvided =
      extractProvidedCheckbox && extractProvidedCheckbox.checked;
    const exportIdeas = extractIdeasCheckbox && extractIdeasCheckbox.checked;

    // Get selected columns from storage
    chrome.storage.local.get(['customFileInfo'], function(result) {
      const fileInfo = result.customFileInfo || {};
      const selectedColumns = fileInfo.selectedColumns || [];

      // Build CSV header with selected columns
      let headers = ["type", "keyword", "search_volume", "input_type"];
      selectedColumns.forEach(colName => {
        headers.push(colName);
      });

      let csv = headers.map(h => `"${h}"`).join(",") + "\n";

      data.forEach((row) => {
        // Include row if it matches the selected extraction options
        const shouldInclude =
          (exportProvided && row.section === "provided") ||
          (exportIdeas && row.section === "ideas");

        if (shouldInclude) {
          const keyword = row.keyword || "";
          const searchVolume = row.searchVolume || "";

          let rowValues = [
            "kp_keyword",
            keyword,
            searchVolume,
            row.section
          ];

          // Add selected column values
          selectedColumns.forEach(colName => {
            const value = row[colName] || "";
            rowValues.push(value);
          });

          csv += rowValues.map(v => `"${v}"`).join(",") + "\n";
        }
      });

      const blob = new Blob([csv], { type: "text/csv" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "keyword_results.csv";
      a.click();
    });
  }

  function updateStatus(message) {
    document.getElementById("status").textContent = message;
    // Save status message to storage for persistence
    chrome.storage.local.set({ statusMessage: message });
  }

  function setButtonStates(startEnabled, stopEnabled) {
    const startButton = document.getElementById("startBtn");
    const stopButtonEl = document.getElementById("stopBtn");

    if (startButton) {
      startButton.disabled = !startEnabled;
      console.log(`Start button ${startEnabled ? "enabled" : "disabled"}`);
    }
    if (stopButtonEl) {
      stopButtonEl.disabled = !stopEnabled;
      console.log(`Stop button ${stopEnabled ? "enabled" : "disabled"}`);
    }
  }

  // Store countdown interval globally to clear if needed
  let countdownInterval = null;

  chrome.runtime.onMessage.addListener(function (
    request,
    sender,
    sendResponse
  ) {
    // Handle continuous countdown updates
    if (request.action === "updateCountdown") {
      const countdownSection = document.getElementById("countdownSection");
      const countdownTimer = document.getElementById("countdownTimer");

      if (countdownSection && countdownTimer) {
        countdownSection.style.display = "flex";
        countdownTimer.textContent = `${request.seconds}s`;
      }
    }

    // Handle countdown with automatic interval
    else if (request.action === "startCountdown") {
      // Clear any existing countdown
      if (countdownInterval) {
        clearInterval(countdownInterval);
      }

      let remainingSeconds = request.seconds;

      // Show initial countdown immediately
      updateStatus(`⏱️ ${request.message} ${remainingSeconds}s...`);

      countdownInterval = setInterval(() => {
        remainingSeconds--;
        if (remainingSeconds > 0) {
          updateStatus(`⏱️ ${request.message} ${remainingSeconds}s...`);
        } else {
          clearInterval(countdownInterval);
          countdownInterval = null;
          updateStatus("⬇️ Downloading results and opening new page...");
        }
      }, 1000);
    }

    // NEW CODE: Handle auto-download trigger
    else if (request.action === "triggerAutoDownload") {
      chrome.storage.local.get(["automationResults"], function (result) {
        if (result.automationResults && result.automationResults.length > 0) {
          downloadCSV(result.automationResults);
          updateStatus(
            `Auto-downloaded ${result.automationResults.length} keywords`
          );

          // DO NOT clear the data - keep accumulating
          updateStoredDataCount();
        }
      });
    }

    // EXISTING CODE CONTINUES BELOW
    else if (request.action === "batchComplete") {
      currentProcess = request.currentBatch;
      totalProcess = request.totalBatches || totalProcess;
      // Save current and total process to storage
      chrome.storage.local.set({
        currentProcess: currentProcess,
        totalProcess: totalProcess
      });
      updateStoredDataCount();
      setButtonStates(false, true); // Keep Start disabled, Stop enabled during automation
    } else if (request.action === "automationProgress") {
      updateStatus(
        `Processing batch ${request.current}/${request.total}: ${request.keyword}`
      );
      // Update progress based on stored results count
      updateStoredDataCount();
      setButtonStates(false, true); // Keep Start disabled, Stop enabled during automation
    } else if (request.action === "automationComplete") {
      // Hide countdown section
      const countdownSection = document.getElementById("countdownSection");
      if (countdownSection) {
        countdownSection.style.display = "none";
      }

      // Mark as complete - show totalProcess/totalProcess (don't reset to 0)
      currentProcess = totalProcess;
      chrome.storage.local.set({
        currentProcess: currentProcess,
        isAutomationRunning: false,
      });
      updateStatus(`Complete! Scraped ${request.data.length} total keywords`);
      setButtonStates(true, false); // Start enabled, Stop disabled when complete
      updateStoredDataCount(); // Update the stored count when automation completes

      // Auto-download if signal is present
      if (request.autoDownload && request.data && request.data.length > 0) {
        setTimeout(() => {
          downloadCSV(request.data);
          updateStatus(`Downloaded ${request.data.length} keywords to CSV`);
        }, 500);
      }
    } else if (request.action === "automationStopped") {
      // Hide countdown section
      const countdownSection = document.getElementById("countdownSection");
      if (countdownSection) {
        countdownSection.style.display = "none";
      }

      // Keep currentProcess at where user stopped - DON'T reset to 0
      chrome.storage.local.set({
        isAutomationRunning: false,
      });
      updateStatus(`Stopped at ${currentProcess}/${totalProcess}`);
      setButtonStates(true, false); // Start enabled, Stop disabled when stopped
      updateStoredDataCount();
    } else if (request.action === "scrapingComplete") {
      updateStoredDataCount();

      // Auto-download if signal is present
      if (request.autoDownload && request.data && request.data.length > 0) {
        setTimeout(() => {
          downloadCSV(request.data);
          updateStatus(`Downloaded ${request.data.length} keywords to CSV`);
        }, 500);
      }
    }
  });
});
