// AISTUDIO COLLECTOR - CONTENT SCRIPT
// Organized and Refactored

// Prevent multiple injections
if (window.hasRunAIStudioCollector) {
  console.log(
    "AI Studio Collector content script already running - skipping duplicate injection"
  );
} else {
  window.hasRunAIStudioCollector = true;

  // ==========================================
  // STATE MANAGEMENT
  // ==========================================
  let isCollecting = false;
  let cityList = [];
  let currentIndex = 0;
  let isProcessing = false;
  let citiesInCurrentBatch = 0;
  let completedInputs = new Set();
  let failedInputs = [];
  let failedInputRetryCount = new Map(); // FIX: Track retry count per keyword
  const MAX_RETRIES_PER_KEYWORD = 3; // FIX: Maximum retries before giving up
  let isRetryingFailedInput = false;
  let inputsProcessedInThisTab = 0;
  let lastSuccessfulIndex = -1; // FIX: Track last successfully processed index for resume verification

  // Batch Settings
  const DEFAULT_KEYWORD_BATCH_SIZE = 1; // Keywords per prompt
  const DEFAULT_PROMPTS_PER_CHAT = 5; // Prompts per chat session
  let KEYWORD_BATCH_SIZE = DEFAULT_KEYWORD_BATCH_SIZE;
  let KEYWORD_BATCH_SIZE_LOCKED = false;
  let dynamicBatchSize = DEFAULT_PROMPTS_PER_CHAT;

  // Flags & Controls
  let autoCopyResponse = false;
  let retryInvalidFormat = true;
  let isVeryFirstPrompt = false; // Only true for the absolute first prompt of a new collection run (for media input)
  let rateLimitMonitorInterval = null;
  let isRateLimitSwitching = false;
  let hasTriedInitialUseAnother = false;
  let hasTriedAccountChooserUseAnother = false;
  let isLoopCollection = false;
  let loopIteration = 0;
  let incompleteCountries = [];
  let originalCityList = [];
  let currentRepetitionCount = 1;

  // Format Validation State
  let expectedOutputFormat = "table"; // 'table' | 'paragraph' | 'json'
  let formatRetryCount = 0; // Track retries for format mismatch
  const MAX_FORMAT_RETRIES = 3; // Retry 2 times (3 total attempts) before skipping

  // Row Range State
  let profileIndex = 0;
  let assignedStartIndex = 0;
  let assignedEndIndex = 0;
  let rangeStartRow = null; // FIX: Track original Excel row offset for correct row display
  let rangeEndRow = null;

  // Refresh & Status State
  let isPreparingForRefresh = false;
  let isWaitingForResponse = false;
  let isCurrentlyParsing = false;
  let isProcessNextCityRunning = false;
  let lastActivityReportTime = 0;
  let currentCompletionCheckFn = null;
  let lastSavedTableHash = null; // FIX: Track last saved table to prevent duplicates
  let permanentlySkipped = []; // Keywords AI consistently refuses to generate tables for

  // Prompt & Model State
  let CURRENT_PROMPT_KEY = "iftar_sehri_ultra_high_volume";
  let CURRENT_MODEL_NAME = "gemini-2.5-pro";
  let systemInstructionsSetupComplete = false;
  let SELECTED_MODELS_LIST = ["gemini-2.5-pro"];
  let CURRENT_MODEL_INDEX = 0;
  let SYSTEM_PROMPTS_LIBRARY = {};
  let processingErrorSkipMonitorInterval = null;

  // Rate limit tracking - tracks which email accounts have been rate-limited and when
  const RATE_LIMIT_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour cooldown for rate-limited accounts

  // Pending timeouts that need to be cleared on stop
  let pendingProcessNextCityTimeouts = [];

  // ==========================================
  // CONSTANTS
  // ==========================================
  const NEW_CHAT_URL = "https://aistudio.google.com/prompts/new_chat";
  const STATE_TTL = 600000;

  const SELECTORS = {
    groundingToggle: [
      'button[role="switch"][aria-label="Grounding with Google Search"]',
      '[data-test-id="searchAsAToolTooltip"] button[role="switch"]',
      '.search-as-a-tool-toggle button[role="switch"]',
      { selector: 'button[role="switch"]', textMatch: null },
    ],
    systemInstructionsButton: [
      "button[data-test-system-instructions-card]",
      "button.system-instructions-card",
      'button[aria-label="System instructions"]',
      { selector: "button", textMatch: "System instructions" },
    ],
    systemInstructionsTextarea: [
      'textarea[aria-label="System instructions"]',
      "ms-system-instructions textarea",
      'textarea[placeholder*="system instructions" i]',
      ".mat-mdc-dialog-surface textarea",
    ],
    chatTextarea: [
      "textarea.textarea",
      'textarea[aria-label*="Type"]',
      'textarea[placeholder*="prompt" i]',
      'textarea[placeholder*="message" i]',
      "ms-autosize-textarea textarea",
      "ms-text-chunk textarea",
    ],
    newChatButton: [
      'button[aria-label="New chat"]',
      'button[data-test-id="new-chat-button"]',
      "ms-new-prompt-button button",
      { selector: "button", textMatch: "New chat" },
    ],
    closeButton: [
      "button[data-test-close-button]",
      "button[mat-dialog-close]",
      'button[aria-label="Close panel"]',
      'button[aria-label="Close"]',
      { selector: "button", textMatch: "close" },
    ],
  };

  const EMAIL_BTN_SELS = [
    "button.user-email",
    "button.email-button",
    "button.account-button",
    'button[data-test="user-info"]',
    'button[data-test="user-menu"]',
    'button[data-test="user-avatar"]',
    'button[aria-label*="@"]',
    'button[aria-label*="account"]',
    'div[role="button"][aria-label*="@"]',
  ];

  // ==========================================
  // UTILITY FUNCTIONS
  // ==========================================
  const simpleWait = (ms) => new Promise((r) => setTimeout(r, ms));
  const randomDelay = (min = 1200, max = 2500) =>
    simpleWait((min + Math.random() * (max - min)) | 0);

  // Schedule processNextCity with tracking so it can be cancelled on stop
  function scheduleProcessNextCity(delayMs) {
    const timeoutId = setTimeout(() => {
      // Remove this timeout from tracking array
      pendingProcessNextCityTimeouts = pendingProcessNextCityTimeouts.filter(id => id !== timeoutId);
      // Only proceed if still collecting
      if (isCollecting) {
        processNextCity();
      }
    }, delayMs);
    pendingProcessNextCityTimeouts.push(timeoutId);
    return timeoutId;
  }

  // Clear all pending processNextCity timeouts
  function clearPendingTimeouts() {
    for (const timeoutId of pendingProcessNextCityTimeouts) {
      clearTimeout(timeoutId);
    }
    pendingProcessNextCityTimeouts = [];
  }

  // DOM Finders
  const findElementByText = (sels, pred) =>
    sels.reduce(
      (f, s) =>
        f ||
        [...document.querySelectorAll(s)].find((e) =>
          pred((e.textContent || "").trim(), e)
        ),
      null
    );

  async function findElementWithFallback(selectors, timeout = 0) {
    const endTime = Date.now() + timeout;
    do {
      for (const cfg of selectors) {
        const { selector, textMatch, customFinder } =
          typeof cfg === "string"
            ? { selector: cfg, textMatch: null, customFinder: null }
            : cfg;
        try {
          if (customFinder) {
            const el = customFinder();
            if (el) return el;
          } else if (textMatch) {
            for (const el of document.querySelectorAll(selector)) {
              const t = el.textContent?.trim() || "";
              if (
                textMatch instanceof RegExp
                  ? textMatch.test(t)
                  : t.includes(textMatch)
              )
                return el;
            }
          } else {
            const el = document.querySelector(selector);
            if (el) return el;
          }
        } catch {}
      }
      if (timeout > 0) await simpleWait(100);
    } while (timeout > 0 && Date.now() < endTime);
    return null;
  }

  const findGroundingToggle = (t = 3000) =>
    findElementWithFallback(SELECTORS.groundingToggle, t);
  const findSystemInstructionsButton = (t = 3000) =>
    findElementWithFallback(SELECTORS.systemInstructionsButton, t);
  const findSystemInstructionsTextarea = (t = 3000) =>
    findElementWithFallback(SELECTORS.systemInstructionsTextarea, t);
  const findChatTextarea = (t = 3000) =>
    findElementWithFallback(SELECTORS.chatTextarea, t);
  const findCloseButton = (t = 2000) =>
    findElementWithFallback(SELECTORS.closeButton, t);

  async function findRunButton(timeout = 3000) {
    return findElementWithFallback(
      [
        {
          customFinder: () =>
            document.querySelector('button[aria-label="Run"]:not([disabled])'),
        },
        {
          customFinder: () => {
            for (const c of document.querySelectorAll(".run-button-content")) {
              const l = c.querySelector(".label");
              if (l?.textContent?.trim() === "Run") {
                const btn = c.closest("button");
                if (btn && !btn.disabled && !btn.getAttribute("aria-disabled"))
                  return btn;
              }
            }
          },
        },
        "button.run-button:not([disabled])",
        {
          customFinder: () => {
            for (const btn of document.querySelectorAll(
              "button:not([disabled])"
            )) {
              const s = btn.querySelector("span.label");
              if (
                s?.textContent?.trim() === "Run" &&
                !btn.getAttribute("aria-disabled")
              )
                return btn;
            }
          },
        },
        {
          customFinder: () => {
            for (const btn of document.querySelectorAll(
              'button[type="submit"]:not([disabled])'
            ))
              if (btn.textContent?.includes("Run")) return btn;
          },
        },
      ],
      timeout
    );
  }

  async function findModelSelector(timeout = 3000) {
    console.log(`🔍 findModelSelector: Looking for model selector button...`);

    // Debug: Log what we can find
    const v3 = document.querySelector("ms-model-selector-v3");
    const v2 = document.querySelector("ms-model-selector");
    const cards = document.querySelectorAll("button.model-selector-card");
    console.log(`🔍 findModelSelector: ms-model-selector-v3 = ${!!v3}, ms-model-selector = ${!!v2}, model-selector-cards = ${cards.length}`);

    const result = await findElementWithFallback(
      [
        {
          customFinder: () =>
            document
              .querySelector("ms-model-selector-v3")
              ?.querySelector("button.model-selector-card"),
        },
        {
          customFinder: () =>
            document
              .querySelector("ms-model-selector")
              ?.querySelector("button"),
        },
        {
          customFinder: () => {
            for (const c of document.querySelectorAll(
              "button.model-selector-card"
            )) {
              if (
                !c.classList.contains("system-instructions-card") &&
                c.querySelector('[data-test-id="model-name"]')
              )
                return c;
            }
          },
        },
        {
          customFinder: () => {
            for (const btn of document.querySelectorAll(
              "button.model-selector-card"
            )) {
              const t = btn.textContent?.toLowerCase() || "";
              if (
                (t.includes("gemini") || t.includes("model")) &&
                !t.includes("system instruction") &&
                !btn.classList.contains("system-instructions-card")
              )
                return btn;
            }
          },
        },
      ],
      timeout
    );
    console.log(`🔍 findModelSelector: Result = ${result ? 'found' : 'NOT FOUND'}`);
    return result;
  }

  const waitForElement = async (sel, timeout = 10000) => {
    for (
      let start = Date.now();
      Date.now() - start < timeout;
      await simpleWait(100)
    ) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    throw new Error(`Timeout: ${sel}`);
  };

  const waitForElementByText = async (sels, pred, timeout = 10000) => {
    for (
      let start = Date.now();
      Date.now() - start < timeout;
      await simpleWait(200)
    ) {
      const el = findElementByText(sels, pred);
      if (el) return el;
    }
    throw new Error("Timeout: text element");
  };

  const wait = (ms) =>
    new Promise((resolve) => {
      let elapsed = 0;
      const id = setInterval(() => {
        elapsed += 100;
        if (!isCollecting || elapsed >= ms) {
          clearInterval(id);
          resolve();
        }
      }, 100);
    });

  // Helper to interact with elements deeply
  const simulateFullClick = async (el) => {
    el.scrollIntoView({ block: "center", inline: "center" });
    await simpleWait(300);
    if (el.tabIndex >= 0 || el.tagName === "BUTTON" || el.tagName === "A") {
      el.focus();
      await simpleWait(100);
    }
    const rect = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: rect.left + 10,
      clientY: rect.top + 10,
    };
    ["pointerdown", "pointerup"].forEach((e) =>
      el.dispatchEvent(new PointerEvent(e, opts))
    );
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    await simpleWait(50);
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    await simpleWait(50);
    el.dispatchEvent(new MouseEvent("click", opts));
    el.click();
    if (["link", "button"].includes(el.getAttribute("role"))) {
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
          code: "Enter",
          keyCode: 13,
        })
      );
      el.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: " ",
          code: "Space",
          keyCode: 32,
        })
      );
    }
  };

  const isElementInteractable = (el) =>
    !!el &&
    el.offsetParent !== null &&
    !el.disabled &&
    el.getAttribute("aria-disabled") !== "true";

  // ==========================================
  // RATE LIMIT ACCOUNT TRACKING
  // ==========================================

  /**
   * Mark an email account as rate-limited with timestamp
   * @param {number} emailIndex - The email index that was rate-limited
   */
  async function markAccountRateLimited(emailIndex) {
    const { rateLimitedAccounts = {} } = await chrome.storage.local.get(["rateLimitedAccounts"]);
    rateLimitedAccounts[emailIndex] = {
      timestamp: Date.now(),
      rateLimitedAt: new Date().toISOString()
    };
    await chrome.storage.local.set({ rateLimitedAccounts });
    console.log(`🚫 Marked account ${emailIndex} as rate-limited at ${rateLimitedAccounts[emailIndex].rateLimitedAt}`);
  }

  /**
   * Check if an email account is currently rate-limited (within cooldown period)
   * @param {number} emailIndex - The email index to check
   * @returns {boolean} - True if account is still rate-limited
   */
  async function isAccountRateLimited(emailIndex) {
    const { rateLimitedAccounts = {} } = await chrome.storage.local.get(["rateLimitedAccounts"]);
    const accountData = rateLimitedAccounts[emailIndex];
    if (!accountData) return false;

    const elapsed = Date.now() - accountData.timestamp;
    const isStillLimited = elapsed < RATE_LIMIT_COOLDOWN_MS;

    if (!isStillLimited) {
      // Cooldown expired, remove from rate-limited list
      delete rateLimitedAccounts[emailIndex];
      await chrome.storage.local.set({ rateLimitedAccounts });
      console.log(`✅ Account ${emailIndex} rate limit cooldown expired, now available`);
    }

    return isStillLimited;
  }

  /**
   * Get the next available (non-rate-limited) email account
   * @param {number} currentIndex - Current email index
   * @param {number} maxEmails - Total number of email accounts
   * @returns {number|null} - Next available email index, or null if all are rate-limited
   */
  async function getNextAvailableEmailIndex(currentIndex, maxEmails) {
    const { rateLimitedAccounts = {} } = await chrome.storage.local.get(["rateLimitedAccounts"]);

    // Clean up expired rate limits first
    const now = Date.now();
    let hasChanges = false;
    for (const [idx, data] of Object.entries(rateLimitedAccounts)) {
      if (now - data.timestamp >= RATE_LIMIT_COOLDOWN_MS) {
        delete rateLimitedAccounts[idx];
        hasChanges = true;
        console.log(`✅ Cleaned up expired rate limit for account ${idx}`);
      }
    }
    if (hasChanges) {
      await chrome.storage.local.set({ rateLimitedAccounts });
    }

    // Try to find next available account
    for (let i = 1; i <= maxEmails; i++) {
      const candidateIndex = (currentIndex + i) % maxEmails;
      if (!rateLimitedAccounts[candidateIndex]) {
        console.log(`📧 Next available account: ${candidateIndex} (checked ${i} accounts)`);
        return candidateIndex;
      }
      console.log(`⏭️ Skipping account ${candidateIndex} - still rate-limited`);
    }

    // All accounts are rate-limited, find the one with oldest rate limit (closest to expiry)
    // But exclude the current account to avoid infinite switching loop
    let oldestIndex = null;
    let oldestTimestamp = Infinity;
    for (const [idx, data] of Object.entries(rateLimitedAccounts)) {
      const accountIdx = parseInt(idx);
      // Skip current account - we don't want to switch to the same account
      if (accountIdx === currentIndex) continue;
      if (data.timestamp < oldestTimestamp) {
        oldestTimestamp = data.timestamp;
        oldestIndex = accountIdx;
      }
    }

    if (oldestIndex !== null) {
      const timeUntilExpiry = RATE_LIMIT_COOLDOWN_MS - (now - oldestTimestamp);
      console.log(`⚠️ All accounts rate-limited. Account ${oldestIndex} will be available in ${Math.round(timeUntilExpiry / 60000)} minutes`);
      return oldestIndex;
    }

    // If we get here, either there's only one account (current) or no accounts at all
    // Return null to signal that collection should stop and wait
    console.log(`⚠️ No other accounts available to switch to. Only current account ${currentIndex} exists or all others are rate-limited.`);
    return null;
  }

  /**
   * Clear all rate limit tracking (e.g., when starting fresh)
   */
  async function clearRateLimitTracking() {
    await chrome.storage.local.remove(["rateLimitedAccounts"]);
    console.log("🧹 Cleared all rate limit tracking data");
  }

  // ==========================================
  // CONFIG & PROMPT LOADING
  // ==========================================
  async function loadSystemPromptsLibrary() {
    try {
      const res = await fetch(chrome.runtime.getURL("config/system_prompts.json"));
      if (!res.ok) throw new Error(res.status);
      const { prayer_time_prompts = [] } = await res.json();
      SYSTEM_PROMPTS_LIBRARY = {};
      prayer_time_prompts.forEach(
        (p) =>
          p.id &&
          p.system_prompt &&
          (SYSTEM_PROMPTS_LIBRARY[p.id] = {
            title: p.title,
            role: p.role,
            prompt: p.system_prompt,
          })
      );

      // Load custom prompt from system_prompt.txt
      try {
        const customRes = await fetch(chrome.runtime.getURL("config/system_prompt.txt"));
        if (customRes.ok) {
          const customText = await customRes.text();
          if (customText.trim()) {
            let customTitle = "Custom Prompt";
            const lines = customText.split("\n");
            if (lines[0]?.startsWith("#")) {
              customTitle = lines[0].replace(/^#+\s*/, "").replace(/[:#]+.*$/, "").trim() || "Custom Prompt";
            }
            SYSTEM_PROMPTS_LIBRARY["custom_prompt"] = {
              title: customTitle,
              role: "Custom System Prompt",
              prompt: customText,
            };
            console.log("Loaded custom prompt from system_prompt.txt");
          }
        }
      } catch (e) {
        console.warn("Could not load custom prompt file:", e);
      }

      const { userPrompts } = await chrome.storage.local.get(["userPrompts"]);
      if (userPrompts) {
        Object.entries(userPrompts).forEach(
          ([k, v]) =>
            (SYSTEM_PROMPTS_LIBRARY[k] = {
              title: v.title,
              role: v.role,
              prompt: v.prompt,
            })
        );
      }
      console.log(
        "Prompts library loaded:",
        Object.keys(SYSTEM_PROMPTS_LIBRARY)
      );
    } catch (e) {
      console.error("Error loading prompts library:", e);
    }
    return SYSTEM_PROMPTS_LIBRARY;
  }

  async function loadPromptText(promptKey) {
    // Load prompts library if not loaded
    if (!Object.keys(SYSTEM_PROMPTS_LIBRARY).length)
      await loadSystemPromptsLibrary();

    // Check built-in prompts library first
    if (SYSTEM_PROMPTS_LIBRARY[promptKey]?.prompt) {
      return SYSTEM_PROMPTS_LIBRARY[promptKey].prompt;
    }

    // FIX: Check user-created prompts in storage (userPrompts is an object, not array)
    const { userPrompts } = await chrome.storage.local.get(["userPrompts"]);
    if (userPrompts) {
      const userPrompt = userPrompts[promptKey];
      if (userPrompt?.prompt) {
        console.log(`📝 Using user-created prompt "${userPrompt.title}"`);
        return userPrompt.prompt;
      }
    }

    // Fallback to default prompt from library
    const defaultPrompt =
      SYSTEM_PROMPTS_LIBRARY["iftar_sehri_ultra_high_volume"]?.prompt;
    console.log("📄 Using default prompt (iftar_sehri_ultra_high_volume)");
    return defaultPrompt;
  }

  const restoreStateVars = async (s, extras = {}) => {
    isCollecting = s.isCollecting || false;
    currentIndex = s.currentIndex || 0;
    // Keywords are no longer stored to avoid storage quota exceeded
    // Only restore from storage if in-memory arrays are empty (backward compatibility)
    if (!cityList.length) {
      cityList = s.cityList || [];
    }
    // FIX: Restore expectedOutputFormat from storage to prevent wrong uniqueness instruction
    const { expectedOutputFormat: storedFormat } = await chrome.storage.local.get(["expectedOutputFormat"]);
    expectedOutputFormat = storedFormat || "table";
    console.log(`📋 restoreStateVars: Restored expected output format = ${expectedOutputFormat}`);
    isLoopCollection = s.isLoopCollection || false;
    loopIteration = s.loopIteration || 0;
    incompleteCountries = s.incompleteCountries || [];
    if (!originalCityList.length) {
      originalCityList = s.originalCityList || [];
    }
    failedInputs = s.failedInputs || [];
    permanentlySkipped = s.permanentlySkipped || [];
    isRetryingFailedInput = s.isRetryingFailedInput || false;
    inputsProcessedInThisTab = s.inputsProcessedInThisTab || 0;
    CURRENT_PROMPT_KEY = s.selectedPrompt || "iftar_sehri_ultra_high_volume";
    console.log(`🔄 restoreStateVars: Restored prompt key = ${CURRENT_PROMPT_KEY} (from saved: ${s.selectedPrompt})`);
    // FIX: Always use current model selection from storage, not saved state
    const currentModelSettings = await chrome.storage.local.get(["selectedModels", "selectedModel"]);
    if (currentModelSettings.selectedModels?.length > 0) {
      SELECTED_MODELS_LIST = currentModelSettings.selectedModels;
      CURRENT_MODEL_INDEX = s.selectedModelIndex || 0;
      // Ensure index is within bounds of current model list
      if (CURRENT_MODEL_INDEX >= SELECTED_MODELS_LIST.length) {
        CURRENT_MODEL_INDEX = 0;
      }
      CURRENT_MODEL_NAME = SELECTED_MODELS_LIST[CURRENT_MODEL_INDEX];
      console.log(`🔄 restoreStateVars: Using CURRENT model selection: ${SELECTED_MODELS_LIST.join(", ")}`);
    } else if (currentModelSettings.selectedModel) {
      CURRENT_MODEL_NAME = currentModelSettings.selectedModel;
      SELECTED_MODELS_LIST = [currentModelSettings.selectedModel];
      CURRENT_MODEL_INDEX = 0;
      console.log(`🔄 restoreStateVars: Using CURRENT single model: ${CURRENT_MODEL_NAME}`);
    } else if (s.selectedModelsList?.length > 0) {
      // Fallback to saved state only if no current selection exists
      SELECTED_MODELS_LIST = s.selectedModelsList;
      CURRENT_MODEL_INDEX = s.selectedModelIndex || 0;
      if (s.selectedModel) CURRENT_MODEL_NAME = s.selectedModel;
      if (
        !CURRENT_MODEL_NAME ||
        !SELECTED_MODELS_LIST.includes(CURRENT_MODEL_NAME)
      ) {
        CURRENT_MODEL_NAME =
          SELECTED_MODELS_LIST[CURRENT_MODEL_INDEX] || SELECTED_MODELS_LIST[0];
      }
      console.log(`🔄 restoreStateVars: Using saved state models (fallback): ${SELECTED_MODELS_LIST.join(", ")}`);
    }
    // FIX: Restore batch tracking state to prevent re-processing after page navigation
    if (s.dynamicBatchSize !== undefined) dynamicBatchSize = s.dynamicBatchSize;
    if (s.citiesInCurrentBatch !== undefined) {
      citiesInCurrentBatch = s.citiesInCurrentBatch;
      // FIX: Validate that citiesInCurrentBatch is within valid range
      if (citiesInCurrentBatch >= dynamicBatchSize && dynamicBatchSize > 0) {
        console.warn(
          `⚠️ citiesInCurrentBatch (${citiesInCurrentBatch}) >= dynamicBatchSize (${dynamicBatchSize}), resetting to 0`
        );
        citiesInCurrentBatch = 0;
      }
    }

    // FIX: Restore lastSuccessfulIndex and verify currentIndex is valid
    if (s.lastSuccessfulIndex !== undefined) {
      lastSuccessfulIndex = s.lastSuccessfulIndex;
      // If currentIndex is ahead of lastSuccessfulIndex, the last batch wasn't confirmed successful
      // Roll back to the last successful position + 1 (or the batch start)
      if (
        currentIndex > 0 &&
        lastSuccessfulIndex >= 0 &&
        currentIndex > lastSuccessfulIndex
      ) {
        console.warn(
          `⚠️ Resume verification: currentIndex (${currentIndex}) > lastSuccessfulIndex (${lastSuccessfulIndex})`
        );
        console.log(
          `🔄 Rolling back to lastSuccessfulIndex + 1 = ${
            lastSuccessfulIndex + 1
          } to re-process unconfirmed batch`
        );
        currentIndex = lastSuccessfulIndex + 1;
      }
    } else {
      // For backward compatibility: if no lastSuccessfulIndex saved, assume currentIndex - 1 was successful
      lastSuccessfulIndex = currentIndex > 0 ? currentIndex - 1 : -1;
    }

    // FIX: Restore rangeStartRow for correct row number display
    if (s.rangeStartRow !== undefined) rangeStartRow = s.rangeStartRow;

    // Restore media input first-prompt flag (only true if resuming at index 0 with flag set)
    if (s.isVeryFirstPrompt !== undefined && s.currentIndex === 0) {
      isVeryFirstPrompt = s.isVeryFirstPrompt;
    } else {
      isVeryFirstPrompt = false; // Already past first prompt
    }

    Object.entries(extras).forEach(([k, v]) => {
      if (v !== undefined) {
        if (k === "profileIndex") profileIndex = v;
        if (k === "assignedStartIndex") assignedStartIndex = v;
        if (k === "assignedEndIndex") assignedEndIndex = v;
        if (k === "rangeStartRow") rangeStartRow = v;
      }
    });
  };

  const restoreBatchSettings = (data) => {
    if (data.completedInputs) completedInputs = new Set(data.completedInputs);
    if (data.keywordBatchSize !== undefined) {
      KEYWORD_BATCH_SIZE = data.keywordBatchSize;
      KEYWORD_BATCH_SIZE_LOCKED = true;
    }
  };

  // ==========================================
  // ACCOUNT MANAGEMENT
  // ==========================================
  async function findEmailAccountButton(timeout = 8000) {
    for (
      let start = Date.now();
      Date.now() - start < timeout;
      await simpleWait(200)
    ) {
      for (const sel of EMAIL_BTN_SELS) {
        const el = document.querySelector(sel);
        if (el) return el;
      }
      const fallback = [
        ...document.querySelectorAll('button, div[role="button"]'),
      ].find((el) =>
        ((el.textContent || "") + (el.getAttribute("aria-label") || ""))
          .toLowerCase()
          .includes("@")
      );
      if (fallback) return fallback;
    }
    throw new Error("Email/account button not found");
  }

  async function switchAccountViaSigninFlow() {
    console.log("🔄 Starting sign-out flow...");
    console.log("⏳ Waiting 3 seconds before sign-out...");
    await wait(3000); // Delay before starting sign-out flow

    try {
      const emailBtn = await findEmailAccountButton().catch(() => null);
      if (!emailBtn) {
        console.log("⏳ No email button found, waiting before redirect...");
        await wait(2000);
        window.location.href = NEW_CHAT_URL;
        return;
      }
      emailBtn.scrollIntoView({ block: "center" });
      emailBtn.click();
      await randomDelay();

      const signOutBtn = await waitForElementByText(
        [
          "button.signout-button",
          "button",
          'div[role="button"]',
          'span[role="button"]',
        ],
        (t, el) =>
          (t + (el.getAttribute("aria-label") || ""))
            .toLowerCase()
            .includes("sign out"),
        8000
      );
      signOutBtn.scrollIntoView({ block: "center" });
      signOutBtn.click();
      await randomDelay(1500, 2500);
      window.location.href = NEW_CHAT_URL;
    } catch (e) {
      console.error("Sign-out error:", e);
      console.log("⏳ Waiting 2 seconds before redirect after error...");
      await wait(2000);
      window.location.href = NEW_CHAT_URL;
    }
  }
  window.switchAccountViaSigninFlow = switchAccountViaSigninFlow;

  /**
   * Get the currently logged-in email address from the UI
   * @returns {string|null} - The email address or null if not found
   */
  function getCurrentLoggedInEmail() {
    // Try to find the email button/display that shows current account
    for (const sel of EMAIL_BTN_SELS) {
      const el = document.querySelector(sel);
      if (el) {
        const text = (el.textContent || "") + (el.getAttribute("aria-label") || "");
        const emailMatch = text.match(/[\w.+-]+@[\w.-]+\.\w+/);
        if (emailMatch) {
          console.log(`📧 Found logged-in email: ${emailMatch[0]}`);
          return emailMatch[0].toLowerCase();
        }
      }
    }
    // Fallback: search for any element with email
    const allButtons = document.querySelectorAll('button, div[role="button"]');
    for (const btn of allButtons) {
      const text = (btn.textContent || "") + (btn.getAttribute("aria-label") || "");
      const emailMatch = text.match(/[\w.+-]+@[\w.-]+\.\w+/);
      if (emailMatch) {
        console.log(`📧 Found logged-in email (fallback): ${emailMatch[0]}`);
        return emailMatch[0].toLowerCase();
      }
    }
    console.warn("📧 Could not detect logged-in email from UI");
    return null;
  }

  /**
   * Find the index of an email in the email accounts list
   * @param {string} email - The email to find
   * @returns {number} - The index (0-based) or -1 if not found
   */
  async function findEmailIndexInList(email) {
    if (!email) return -1;
    const accounts = await loadEmailAccountsForLogin();
    const normalizedEmail = email.toLowerCase();
    const index = accounts.findIndex(acc => acc.email?.toLowerCase() === normalizedEmail);
    console.log(`📧 Email "${email}" found at index: ${index}`);
    return index;
  }

  /**
   * Get the actual current email index by detecting the logged-in email
   * Falls back to stored currentEmailIndex if detection fails
   * @returns {number} - The email index
   */
  async function getActualCurrentEmailIndex() {
    const loggedInEmail = getCurrentLoggedInEmail();
    if (loggedInEmail) {
      const detectedIndex = await findEmailIndexInList(loggedInEmail);
      if (detectedIndex >= 0) {
        // Update storage to keep it in sync
        const { currentEmailIndex } = await chrome.storage.local.get(["currentEmailIndex"]);
        if (currentEmailIndex !== detectedIndex) {
          console.log(`📧 Syncing currentEmailIndex: stored=${currentEmailIndex}, actual=${detectedIndex}`);
          await chrome.storage.local.set({ currentEmailIndex: detectedIndex });
        }
        return detectedIndex;
      }
    }
    // Fallback to stored value
    const { currentEmailIndex = 0 } = await chrome.storage.local.get(["currentEmailIndex"]);
    console.log(`📧 Using stored currentEmailIndex: ${currentEmailIndex}`);
    return currentEmailIndex;
  }

  async function parseEmailCsvForLogin() {
    try {
      const res = await fetch(chrome.runtime.getURL("email.csv"));
      if (!res.ok) throw new Error(`Failed: ${res.status}`);
      return (await res.text())
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((line) => {
          const [name, email, password] = line.split(",").map((p) => p.trim());
          return email ? { name, email, password } : null;
        })
        .filter(Boolean);
    } catch (e) {
      console.warn("Email CSV error:", e);
      return [];
    }
  }

  const sliceEmailAccounts = (accounts, start, end) =>
    accounts.slice(
      Math.max(0, (start || 1) - 1),
      end > 0 ? Math.max(start || 1, end) : accounts.length
    );

  async function loadEmailAccountsForLogin() {
    try {
      const {
        emailAccountsCache: c,
        emailStartRow: start = 1,
        emailEndRow: end = null,
        emailCacheTtlHours: ttl = 24,
      } = await chrome.storage.local.get([
        "emailAccountsCache",
        "emailStartRow",
        "emailEndRow",
        "emailCacheTtlHours",
      ]);
      const now = Date.now();
      if (
        c?.accounts &&
        c.rangeStartRow === start &&
        (c.rangeEndRow || null) === (end || null) &&
        c.lastUpdated &&
        now - c.lastUpdated < ttl * 3600000
      )
        return c.accounts;

      const accounts = await parseEmailCsvForLogin();
      if (!accounts.length) return [];

      const sliced = sliceEmailAccounts(accounts, start, end);
      await chrome.storage.local.set({
        emailAccountsCache: {
          accounts: sliced,
          rangeStartRow: start,
          rangeEndRow: end,
          lastUpdated: now,
          ttlHours: ttl,
        },
      });
      return sliced;
    } catch (e) {
      console.warn("Email cache error:", e);
      return [];
    }
  }

  const getPreferredEmailAccount = async (idx = 0) => {
    const a = await loadEmailAccountsForLogin();
    return a?.length ? a[Math.min(a.length - 1, Math.max(0, idx))] : null;
  };

  // Login Autofill Helpers
  const getDocContexts = () => [
    document,
    ...[...document.querySelectorAll("iframe")]
      .map((f) => {
        try {
          return f.contentDocument;
        } catch {
          return null;
        }
      })
      .filter(Boolean),
  ];

  const findInputInContexts = (selectors, fallbackCheck = null) => {
    for (const ctx of getDocContexts()) {
      for (const sel of selectors) {
        const el = ctx.querySelector(sel);
        if (isElementInteractable(el)) return el;
      }
      if (fallbackCheck) {
        const match = fallbackCheck(ctx);
        if (match) return match;
      }
    }
    return null;
  };

  const findIdentifierInput = () =>
    findInputInContexts(
      [
        "#identifierId",
        'input[name="identifier"]',
        'input[type="email"]',
        'input[type="text"][autocomplete*="username"]',
        'input[aria-label*="email"]',
        'input[aria-label*="phone"]',
        'input[class*="whsOnd"]',
      ],
      (ctx) =>
        [
          ...ctx.querySelectorAll('input[type="email"], input[type="text"]'),
        ].find((el) => {
          const lbl = (
            el.getAttribute("aria-label") ||
            el.placeholder ||
            ""
          ).toLowerCase();
          return (
            isElementInteractable(el) &&
            (lbl.includes("email") ||
              lbl.includes("phone") ||
              lbl.includes("identifier"))
          );
        })
    );

  const findPasswordInput = () =>
    findInputInContexts([
      'input[name="Passwd"]',
      'input[name="password"]',
      'input[type="password"]',
      'input[aria-label*="password" i]',
      'input[autocomplete*="current-password"]',
    ]);

  const fillInputAndSubmit = async (input, value, logMsg) => {
    if (!input) return false;
    input.scrollIntoView({ block: "center", inline: "center" });
    await randomDelay(200, 400);
    input.focus();
    await randomDelay(100, 200);
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await randomDelay(300, 600);
    ["keydown", "keyup"].forEach((t) =>
      input.dispatchEvent(
        new KeyboardEvent(t, {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          bubbles: true,
        })
      )
    );
    console.log(logMsg);
    return true;
  };

  const fillPasswordAndSubmit = (password) =>
    fillInputAndSubmit(
      findPasswordInput(),
      password,
      "Simulated Enter on password input"
    );
  const fillIdentifierEmail = (email) =>
    fillInputAndSubmit(
      findIdentifierInput(),
      email,
      "Simulated Enter on email input"
    );
  const submitInputWithEnter = async (input) => {
    await randomDelay(300, 600);
    ["keydown", "keyup"].forEach((t) =>
      input.dispatchEvent(
        new KeyboardEvent(t, {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          bubbles: true,
        })
      )
    );
  };

  async function ensureLoginAutofill(timeoutMs = 30000) {
    try {
      console.log(`🔐 ensureLoginAutofill: profileIndex=${profileIndex}`);
      const account = await getPreferredEmailAccount(profileIndex);
      if (!account?.email) {
        console.warn("No email account for autofill");
        return;
      }
      const { email: targetEmail, password: targetPassword } = account;
      console.log(`🔐 Autofill email[${profileIndex}]: ${targetEmail}`);
      let emailDone = false;

      for (
        let start = Date.now();
        Date.now() - start < timeoutMs;
        await simpleWait(250)
      ) {
        const pwdInput = findPasswordInput();
        if (pwdInput) {
          console.log("🔑 Password input detected");
          await randomDelay(500, 1000);
          if (!targetPassword) {
            console.warn("No password available");
            return;
          }
          if (await fillPasswordAndSubmit(targetPassword)) {
            console.log(`Filled password row ${profileIndex + 1}`);
            return;
          }
        }
        const emailInput = findIdentifierInput();
        if (emailInput && !emailDone) {
          if (
            (emailInput.value || "").trim().toLowerCase() ===
            targetEmail.toLowerCase()
          ) {
            await submitInputWithEnter(emailInput);
            console.log("Enter on existing email");
          } else if (await fillIdentifierEmail(targetEmail)) {
            console.log(`Filled email row ${profileIndex + 1}`);
          }
          emailDone = true;
          await randomDelay(1000, 2000);
          continue;
        }
      }
      console.log("Login autofill timed out");
    } catch (e) {
      console.warn("Login autofill failed:", e);
    }
  }

  async function clickUseAnotherAccountIfVisible(timeoutMs = 6000) {
    const sels = [
      "button",
      'div[role="button"]',
      "a",
      "li",
      'li[role="link"]',
      'div[role="link"]',
    ];
    const matchesUseAnother = (txt, el) =>
      txt.toLowerCase().includes("use another account") ||
      (el.getAttribute("aria-label") || "")
        .toLowerCase()
        .includes("use another account");
    for (
      let start = Date.now();
      Date.now() - start < timeoutMs;
      await simpleWait(250)
    ) {
      let candidate =
        findElementByText(sels, matchesUseAnother) ||
        [...document.querySelectorAll("*")].find((el) =>
          (el.textContent || "")
            .trim()
            .toLowerCase()
            .includes("use another account")
        );
      if (candidate) {
        const clickable = ((el) => {
          const interactiveSel = '[role="link"], [role="button"], button, a';
          return el.matches(interactiveSel)
            ? el
            : el.querySelector(interactiveSel) ||
                el.closest(interactiveSel) ||
                el;
        })(candidate);
        console.log(
          "Found clickable:",
          clickable,
          "role:",
          clickable.getAttribute("role")
        );
        await simulateFullClick(clickable);
        console.log('Clicked "Use another account"');
        await randomDelay(500, 1200);
        return true;
      }
    }
    return false;
  }

  async function ensureAccountsChooserUseAnother(timeoutMs = 15000) {
    if (
      hasTriedAccountChooserUseAnother ||
      !window.location.hostname.includes("accounts.google.com")
    )
      return;
    console.log(
      '🔎 Account chooser detected, attempting to click "Use another account"...'
    );
    for (
      let start = Date.now();
      Date.now() - start < timeoutMs;
      await simpleWait(400)
    ) {
      if (await clickUseAnotherAccountIfVisible(1500)) {
        hasTriedAccountChooserUseAnother = true;
        console.log('✅ Clicked "Use another account"');
        return;
      }
    }
    console.log(
      '⚠️ Could not find "Use another account" on account chooser page within timeout'
    );
  }

  // ==========================================
  // PASSKEY ENROLLMENT BYPASS
  // ==========================================
  let hasTriedPasskeyBypass = false;

  function isPasskeyEnrollmentPage() {
    const url = window.location.href.toLowerCase();
    if (
      url.includes("/speedbump/passkey") ||
      url.includes("passkey") ||
      url.includes("/signinchooser") ||
      url.includes("/challenge")
    ) {
      const pageText = document.body?.textContent?.toLowerCase() || "";
      return (
        pageText.includes("sign in faster") ||
        pageText.includes("passkey") ||
        pageText.includes("use your passkey") ||
        pageText.includes("biometric")
      );
    }
    return false;
  }

  async function clickNotNowIfVisible(timeoutMs = 5000) {
    const sels = ["button", 'div[role="button"]', "a", 'span[jsname]'];
    const matchesNotNow = (txt) => {
      const lower = txt.toLowerCase().trim();
      return lower === "not now" || lower === "skip" || lower === "cancel";
    };

    for (
      let start = Date.now();
      Date.now() - start < timeoutMs;
      await simpleWait(250)
    ) {
      // Try standard button selectors
      for (const sel of sels) {
        const elements = document.querySelectorAll(sel);
        for (const el of elements) {
          const text = (el.textContent || "").trim();
          if (matchesNotNow(text) && isElementInteractable(el)) {
            console.log('🔘 Found "Not now" button:', el);
            await simulateFullClick(el);
            console.log('✅ Clicked "Not now" to bypass passkey enrollment');
            await randomDelay(500, 1000);
            return true;
          }
        }
      }

      // Fallback: search by data attributes or aria-label
      const fallbackButton = document.querySelector(
        'button[jsname="eBSUOb"], [data-secondary-action-label="Not now"] button'
      );
      if (fallbackButton && isElementInteractable(fallbackButton)) {
        await simulateFullClick(fallbackButton);
        console.log(
          '✅ Clicked secondary action button to bypass passkey enrollment'
        );
        await randomDelay(500, 1000);
        return true;
      }
    }
    return false;
  }

  async function ensurePasskeyBypass(timeoutMs = 10000) {
    if (
      hasTriedPasskeyBypass ||
      !window.location.hostname.includes("accounts.google.com")
    )
      return;

    for (
      let start = Date.now();
      Date.now() - start < timeoutMs;
      await simpleWait(500)
    ) {
      if (isPasskeyEnrollmentPage()) {
        console.log("🔑 Passkey enrollment page detected, attempting bypass...");
        if (await clickNotNowIfVisible(5000)) {
          hasTriedPasskeyBypass = true;
          console.log("✅ Successfully bypassed passkey enrollment");
          return true;
        }
      }
    }
    return false;
  }

  // ==========================================
  // SYSTEM INSTRUCTIONS & MODEL
  // ==========================================
  const isSystemInstructionsPanelOpen = () => {
    const textarea = document.querySelector(
      'ms-system-instructions-panel textarea, textarea[aria-label="System instructions"]'
    );
    if (textarea) {
      const rect = textarea.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    return !!document.querySelector(
      'ms-system-instructions-panel ms-sliding-right-panel.open, ms-sliding-right-panel[class*="open"]'
    );
  };

  async function isSystemInstructionsEmpty() {
    try {
      const panelAlreadyOpen = isSystemInstructionsPanelOpen();
      const systemButton = await findSystemInstructionsButton(3000);
      if (!systemButton) {
        console.warn("System instructions button not found");
        return true;
      }
      if (!panelAlreadyOpen) {
        systemButton.click();
        console.log("System instructions button clicked to check content");
        await wait(1000);
      }
      const textarea = await findSystemInstructionsTextarea(2000);
      if (!textarea) {
        console.warn("System instructions textarea not found");
        if (!panelAlreadyOpen) {
          ((await findCloseButton(500)) || systemButton).click();
          await wait(300);
        }
        return true;
      }
      const isEmpty = !textarea.value?.trim();
      console.log(
        `System instructions box is ${isEmpty ? "empty" : "not empty"}`
      );
      if (!panelAlreadyOpen && !isEmpty) {
        ((await findCloseButton(1000)) || systemButton).click();
        await wait(500);
      }
      return isEmpty;
    } catch (error) {
      console.error("Error checking system instructions:", error);
      return true;
    }
  }

  // Instruction to append to custom prompts to ensure AI generates fresh responses for repeated queries
  // This function returns format-specific instruction text
  function getUniquenessInstruction(format) {
    const formatOutput = {
      table: "a valid table",
      paragraph: "a complete response",
      json: "valid JSON",
    };
    const output = formatOutput[format] || "a complete response";

    return `

**CRITICAL INSTRUCTION FOR REPEATED QUERIES:**
Even if you have already answered a similar or identical query in this conversation, you MUST generate a completely new and fresh response with ${output}. Never refuse to answer or say "I already provided this". Always produce a new output regardless of previous responses.`;
  }

  async function setSystemInstructions(
    promptKey = "iftar_sehri_ultra_high_volume"
  ) {
    try {
      updateStatus("Setting up system instructions...");
      let promptText = "";
      let isUserOrCustomPrompt = false;

      // FIX: Always fetch expectedOutputFormat fresh from storage to ensure correct value on resume
      const { expectedOutputFormat: currentFormat } = await chrome.storage.local.get(["expectedOutputFormat"]);
      const formatToUse = currentFormat || "table";
      console.log(`📋 setSystemInstructions: Using format "${formatToUse}" (from storage)`);

      // Load prompts library if not loaded
      if (!Object.keys(SYSTEM_PROMPTS_LIBRARY).length)
        await loadSystemPromptsLibrary();

      // Detect user-created prompts by ID pattern (user_xxx or custom_xxx)
      if (promptKey.startsWith("user_") || promptKey.startsWith("custom_")) {
        isUserOrCustomPrompt = true;
      }

      if (SYSTEM_PROMPTS_LIBRARY[promptKey]) {
        promptText = SYSTEM_PROMPTS_LIBRARY[promptKey].prompt;
        console.log(
          `📚 Using prompt "${promptKey}" from library:`,
          SYSTEM_PROMPTS_LIBRARY[promptKey].title
        );
      } else {
        // FIX: Check user-created prompts in storage (userPrompts is an object, not array)
        isUserOrCustomPrompt = true;
        const { userPrompts } = await chrome.storage.local.get(["userPrompts"]);
        const userPrompt = userPrompts?.[promptKey];
        if (userPrompt?.prompt) {
          promptText = userPrompt.prompt;
          console.log(`📝 Using user-created prompt "${userPrompt.title}"`);
        } else {
          console.warn(
            `❌ Prompt key "${promptKey}" not found. Falling back to default.`
          );
          promptText =
            SYSTEM_PROMPTS_LIBRARY["iftar_sehri_ultra_high_volume"]?.prompt;
        }
      }

      // Append uniqueness instruction for custom/user prompts to handle repeated queries
      // Only append for table format - paragraph and JSON don't need this instruction
      if (isUserOrCustomPrompt && promptText && formatToUse === "table") {
        promptText = promptText + getUniquenessInstruction(formatToUse);
        console.log("📌 Appended uniqueness instruction for repeated queries (table format)");
      } else if (isUserOrCustomPrompt && promptText) {
        console.log(`📋 Skipping uniqueness instruction for ${formatToUse} format`);
      }

      const panelAlreadyOpen = isSystemInstructionsPanelOpen();
      const systemButton = await findSystemInstructionsButton(3000);
      if (!systemButton) {
        console.warn("System instructions button not found, skipping...");
        return;
      }

      if (!panelAlreadyOpen) {
        systemButton.click();
        console.log(
          `Opening system instructions panel to set prompt: ${promptKey}`
        );
        await wait(1000);
      }

      if (!isCollecting) return;

      const textarea = await findSystemInstructionsTextarea(2000);
      if (!textarea) {
        console.warn("System instructions textarea not found");
        return;
      }
      textarea.focus();
      textarea.value = promptText;
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
      console.log(
        `System instructions set successfully (${promptText.length} chars)`
      );
      await wait(500);

      if (!isCollecting) return;
      ((await findCloseButton(1000)) || systemButton).click();
      await wait(500);
      await updateStatus("System instructions configured");
    } catch (error) {
      console.error("Error setting system instructions:", error);
      await updateStatus("Warning: Could not set system instructions");
    }
  }

  async function setupSystemInstructionsPanel(promptText) {
    // Legacy/Wrapper function
    if (await isSystemInstructionsEmpty()) {
      await setSystemInstructions(CURRENT_PROMPT_KEY);
    }
  }

  async function selectModel(modelName) {
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));
    console.log(`🎯 selectModel: Starting selection for model "${modelName}"`);
    try {
      const modelBtn = await findModelSelector(3000);
      if (!modelBtn) {
        console.error(`🎯 selectModel: Could not find model selector button`);
        return;
      }
      console.log(`🎯 selectModel: Found model button`, modelBtn);

      const subtitle = modelBtn.querySelector(
        '[data-test-id="model-name"], .subtitle, .model-subtitle'
      );
      const modelLower = modelName.toLowerCase();
      const currentModel = subtitle?.textContent.trim().toLowerCase() || '';
      console.log(`🎯 selectModel: Current model subtitle = "${currentModel}"`);

      if (currentModel.includes(modelLower)) {
        console.log(`🎯 selectModel: Model "${modelName}" is already selected, skipping`);
        return;
      }

      for (const panel of document.querySelectorAll(
        'ms-sliding-right-panel[class*="open"], .sliding-panel.open'
      )) {
        console.log(`🎯 selectModel: Closing open panel`);
        panel
          .querySelector('button[aria-label="Close"], button.close-button')
          ?.click();
        await delay(300);
      }

      console.log(`🎯 selectModel: Clicking model button to open dialog`);
      modelBtn.focus();
      await delay(100);
      modelBtn.click();

      let modal = null;
      for (let i = 0; i < 15 && !modal; i++) {
        await delay(300);
        const d = document.querySelector(".mat-mdc-dialog-surface");
        if (
          d?.querySelector(
            'button[id^="model-carousel-row-"], .model-subtitle, input[placeholder*="Search"]'
          )
        )
          modal = d;
      }
      if (!modal) {
        console.log(`🎯 selectModel: Modal not found on first click, trying again...`);
        modelBtn.click();
        await delay(1000);
        modal = document.querySelector(".mat-mdc-dialog-surface");
      }
      if (!modal) {
        console.error(`🎯 selectModel: Could not open model dialog`);
        return;
      }
      console.log(`🎯 selectModel: Model dialog opened`);
      await delay(500);

      const allBtn = [
        ...modal.querySelectorAll('button, [role="tab"], [role="button"]'),
      ].find(
        (b) =>
          b.textContent?.trim().toLowerCase() === "all" ||
          b.getAttribute("aria-label")?.toLowerCase() === "all"
      );
      if (allBtn) {
        console.log(`🎯 selectModel: Clicking "All" tab`);
        allBtn.click();
        await delay(500);
      }

      const searchInput = modal.querySelector(
        '.input-wrapper input[type="text"], input[placeholder*="Search" i], input[type="search"]'
      );
      if (searchInput) {
        console.log(`🎯 selectModel: Found search input, searching for "${modelName}"`);
        searchInput.focus();
        searchInput.value = "";
        searchInput.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(200);
        searchInput.value = modelName;
        searchInput.dispatchEvent(new Event("input", { bubbles: true }));
        searchInput.dispatchEvent(
          new KeyboardEvent("keyup", { bubbles: true })
        );
        await wait(800);
      } else {
        console.log(`🎯 selectModel: No search input found`);
      }

      const clickModel = async (btn) => {
        console.log(`🎯 selectModel: Clicking model button`, btn);
        btn.scrollIntoView({ behavior: "instant", block: "center" });
        await wait(100);
        btn.click();
        await wait(1000);
        return true;
      };
      const rows = modal.querySelectorAll('button[id^="model-carousel-row-"]');
      console.log(`🎯 selectModel: Found ${rows.length} model rows in dialog`);

      // Helper to check if text matches model name exactly (not as a prefix of another model)
      const isExactModelMatch = (text, model) => {
        const t = text.toLowerCase().trim();
        const m = model.toLowerCase();
        // Check for exact match or match followed by non-alphanumeric (to avoid "flash" matching "flash-image")
        return t === m || t.includes(m + " ") || t.endsWith(m) ||
               (t.includes(m) && !t.includes(m + "-"));
      };

      // First: try exact match on button ID
      let found = [...rows].find((b) => {
        const id = b.id.toLowerCase();
        return id.includes(modelLower) && !id.includes(modelLower + "-");
      });
      if (found) console.log(`🎯 selectModel: Found by ID match`);

      // Second: try exact match on subtitle (avoid matching "flash" with "flash-image")
      if (!found)
        found = [...rows].find((r) => {
          const subtitle = r.querySelector(".model-subtitle")?.textContent.trim().toLowerCase();
          return subtitle && isExactModelMatch(subtitle, modelLower);
        });
      if (found && !found.foundBy) console.log(`🎯 selectModel: Found by exact subtitle match`);

      // Third: fallback to includes but be more careful
      if (!found)
        found = [...rows].find((r) =>
          r
            .querySelector(".model-subtitle")
            ?.textContent.trim()
            .toLowerCase()
            .includes(modelLower)
        );
      if (!found)
        found = [...modal.querySelectorAll("button")].find(
          (b) => b.textContent.toLowerCase().includes(modelLower) && !b.disabled
        );

      if (found) {
        console.log(`🎯 selectModel: Selecting model button`);
        await clickModel(found);
        console.log(`🎯 selectModel: Model "${modelName}" selected successfully`);
      }
      else {
        console.error(`🎯 selectModel: Could not find model "${modelName}" in dialog`);
        // Log available models for debugging
        const availableModels = [...rows].map(r => r.querySelector(".model-subtitle")?.textContent.trim()).filter(Boolean);
        console.log(`🎯 selectModel: Available models:`, availableModels);

        modal
          .querySelector(
            'button[data-test-close-button], button[mat-dialog-close], button[aria-label="Close"]'
          )
          ?.click() ||
          document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
          );
        await wait(500);
      }
    } catch (e) {
      console.error("🎯 selectModel: Error selecting model:", e);
    }
  }
  // ==========================================
  // DATA LOADING
  // ==========================================
  function processExcelData(
    jsonData,
    repetitionCount,
    keywordBatchSize,
    source,
    startRow = null,
    endRow = null,
    selectedColumns = [], // New parameter: array of column indices to include
    columnHeaders = [] // Header names for selected columns
  ) {
    // Detect headers row
    let dataStartRow = 0;
    let headers = [];

    if (jsonData.length > 0 && jsonData[0] && jsonData[0].length > 0) {
      const firstRow = jsonData[0];
      console.log(`📊 First row of data:`, firstRow);

      // Check if first row looks like headers (contains common header terms)
      const hasHeaders = firstRow.some(cell => {
        const val = cell && String(cell).trim().toLowerCase();
        return val === 'keyword' || val === 'kw' || val === 'id' ||
               val === 'category' || val === 'volume' || val === 'search';
      });

      if (hasHeaders) {
        headers = firstRow.map((h, i) => h ? String(h).trim() : `Column ${i + 1}`);
        dataStartRow = 1;
      }
    }

    console.log(`📊 Headers detected:`, headers);
    console.log(`📊 Selected columns:`, selectedColumns);

    // If no columns selected, default to first column (backward compatibility)
    const columnsToUse = selectedColumns.length > 0 ? selectedColumns : [0];

    const allItems = [];
    for (let i = dataStartRow; i < jsonData.length; i++) {
      const row = jsonData[i];
      if (!row?.length) continue;

      // Extract values from selected columns with their headers
      const valuesWithHeaders = columnsToUse.map(colIdx => {
        const val = row[colIdx];
        const headerName = columnHeaders[colIdx] || headers[colIdx] || `Column ${colIdx + 1}`;
        return {
          value: val != null ? String(val).trim() : '',
          header: headerName
        };
      }).filter(v => v.value !== '');

      if (valuesWithHeaders.length === 0) continue;

      const values = valuesWithHeaders.map(v => v.value);
      const headerNames = valuesWithHeaders.map(v => v.header);

      // Store as object with all selected column values and their headers
      // keyword is the last value for backward compatibility with inputCounts
      allItems.push({
        values: values, // Array of values in file order
        headers: headerNames, // Array of header names matching values
        keyword: values[values.length - 1] || values[0] // Last value as primary keyword
      });
    }

    console.log(`📊 Extracted ${allItems.length} items, first few:`, allItems.slice(0, 3));
    if (!allItems.length)
      throw new Error(`No valid data found in ${source}`);

    // Apply row range filter BEFORE repetition (rows are 1-based)
    const effectiveStart = Math.max(0, (startRow || 1) - 1);
    const effectiveEnd = endRow
      ? Math.min(endRow, allItems.length)
      : allItems.length;
    const items = allItems.slice(effectiveStart, effectiveEnd);

    if (!items.length)
      throw new Error(
        `No data in range ${startRow}-${endRow} from ${source}`
      );

    // Build inputCounts for filtered items (use keyword text as key)
    const inputCounts = {};
    for (const item of items) {
      const key = item.keyword;
      inputCounts[key] = (inputCounts[key] || 0) + repetitionCount;
    }

    // Per-batch repetition - each batch of items repeated together
    // With keywordBatchSize=3 and rep=2: [A,B,C,A,B,C,D,E,F,D,E,F]
    const result = [];
    for (let i = 0; i < items.length; i += keywordBatchSize) {
      const batch = items.slice(i, i + keywordBatchSize);
      for (let r = 0; r < repetitionCount; r++) {
        result.push(...batch);
      }
    }

    chrome.storage.local.set({ inputCounts });
    console.log(
      `Loaded ${items.length} items (rows ${
        effectiveStart + 1
      }-${effectiveEnd}) from ${source}, ${repetitionCount}x rep = ${
        result.length
      } total, selected columns: [${columnsToUse.join(', ')}]`
    );
    return result;
  }

  // Helper function to parse CSV text into 2D array (like XLSX.utils.sheet_to_json with header:1)
  function parseCsvToArray(csvText) {
    const lines = csvText.trim().split(/\r?\n/);
    return lines.map(line => {
      // Simple CSV parsing - handles basic comma separation
      // For more complex CSV with quoted fields, this can be enhanced
      const result = [];
      let current = '';
      let inQuotes = false;

      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result;
    });
  }

  async function loadCityList(
    repetitionCount = 1,
    keywordBatchSize = 5,
    startRow = null,
    endRow = null
  ) {
    try {
      const storage = await chrome.storage.local.get([
        "uploadedExcelFile",
        "uploadedFileName",
        "uploadedFileType",
        "selectedColumns", // Get selected columns for dynamic column input
        "fileColumnHeaders", // Get column headers for header name inclusion
      ]);

      const selectedColumns = storage.selectedColumns || [];
      const fileColumnHeaders = storage.fileColumnHeaders || [];
      let jsonData, source;

      if (storage.uploadedExcelFile) {
        console.log("Loading from uploaded file:", storage.uploadedFileName, "type:", storage.uploadedFileType);

        if (storage.uploadedFileType === 'csv') {
          // Parse CSV file
          const csvText = atob(storage.uploadedExcelFile);
          jsonData = parseCsvToArray(csvText);
          source = "uploaded CSV";
        } else {
          // Parse Excel file
          const workbook = XLSX.read(
            Uint8Array.from(atob(storage.uploadedExcelFile), (c) =>
              c.charCodeAt(0)
            ),
            { type: "array" }
          );
          if (!workbook.SheetNames?.length) throw new Error("No sheets found");
          jsonData = XLSX.utils.sheet_to_json(
            workbook.Sheets[workbook.SheetNames[0]],
            { header: 1 }
          );
          source = "uploaded Excel";
        }
      } else {
        console.log("Loading bundled Excel file: input.xlsx");
        const response = await fetch(chrome.runtime.getURL("input.xlsx"));
        if (!response.ok)
          throw new Error(`Failed to fetch: ${response.status}`);
        const arrayBuffer = await response.arrayBuffer();
        if (arrayBuffer.byteLength === 0)
          throw new Error("Excel file is empty");
        const workbook = XLSX.read(arrayBuffer, { type: "array" });
        if (!workbook.SheetNames?.length) throw new Error("No sheets found");
        jsonData = XLSX.utils.sheet_to_json(
          workbook.Sheets[workbook.SheetNames[0]],
          { header: 1 }
        );
        source = "bundled Excel";
      }

      if (!jsonData?.length) throw new Error("No data found");
      return processExcelData(
        jsonData,
        repetitionCount,
        keywordBatchSize,
        source,
        startRow,
        endRow,
        selectedColumns,
        fileColumnHeaders
      );
    } catch (error) {
      console.error("Error loading city list:", error);
      return processExcelData(
        [["default keyword"]],
        repetitionCount,
        keywordBatchSize,
        "fallback",
        startRow,
        endRow,
        [], // Empty selected columns for fallback
        [] // Empty column headers for fallback
      );
    }
  }

  // ==========================================
  // CORE COLLECTION LOGIC
  // ==========================================
  const buildCollectionConfig = (req) => ({
    selectedModels: req.selectedModels || [
      req.modelName || "gemini-2.5-pro",
    ],
    modelName: (req.selectedModels || [
      req.modelName || "gemini-2.5-pro",
    ])[0],
    selectedPrompt: req.selectedPrompt || "iftar_sehri_ultra_high_volume",
    rangeStartRow: req.rangeStartRow || null,
    rangeEndRow: req.rangeEndRow || null,
    repetitionCount: req.repetitionCount || 1,
  });

  const resetCollectionState = () => {
    isProcessing = false;
    citiesInCurrentBatch = 0;
    isLoopCollection = false;
    loopIteration = 0;
    inputsProcessedInThisTab = 0;
    lastSuccessfulIndex = -1; // FIX: Reset lastSuccessfulIndex for new collection
    permanentlySkipped = []; // FIX: Reset permanently skipped keywords for new collection
    // FIX: Reset additional state variables to prevent inconsistent behavior
    systemInstructionsSetupComplete = false;
    KEYWORD_BATCH_SIZE_LOCKED = false;
    isWaitingForResponse = false;
    isCurrentlyParsing = false;
    isProcessNextCityRunning = false;
  };

  const abortIfStopped = () => {
    if (!isCollecting) {
      isProcessing = false;
      isProcessNextCityRunning = false;
      return true;
    }
    return false;
  };

  const getBaselineCounts = () => ({
    model: document.querySelectorAll(
      '.model-prompt-container[data-turn-role="Model"]'
    ).length,
    tables: document.querySelectorAll("div.table-container table, table")
      .length,
  });

  // Helper to extract keyword text from item (supports both object and string format)
  const getKeywordText = (item) => {
    if (!item) return null;
    return typeof item === 'object' && item.keyword ? item.keyword : String(item);
  };

  const buildStateData = (extra = {}) => ({
    isCollecting,
    currentIndex,
    // cityList removed - keywords stay in memory only to avoid storage quota exceeded
    totalCities: originalCityList.length || cityList.length,
    currentCity: getKeywordText(cityList[currentIndex]),
    isLoopCollection,
    loopIteration,
    incompleteCountries,
    // originalCityList removed - keywords stay in memory only to avoid storage quota exceeded
    failedInputs,
    isRetryingFailedInput,
    inputsProcessedInThisTab,
    profileIndex,
    assignedStartIndex,
    assignedEndIndex,
    selectedPrompt: CURRENT_PROMPT_KEY,
    // FIX: Save model settings for proper restoration when resuming
    selectedModel: CURRENT_MODEL_NAME,
    selectedModelsList: SELECTED_MODELS_LIST,
    selectedModelIndex: CURRENT_MODEL_INDEX,
    // FIX: Save batch tracking state for proper restoration after page navigation
    citiesInCurrentBatch,
    dynamicBatchSize,
    // FIX: Track last successfully processed index for resume verification
    lastSuccessfulIndex,
    // FIX: Track keywords that AI permanently refuses to generate tables for
    permanentlySkipped,
    // FIX: Save rangeStartRow for correct row number display after resume
    rangeStartRow,
    // Media input: track if first prompt for media attachment
    isVeryFirstPrompt,
    ...extra,
  });

  async function saveCollectionState() {
    try {
      const stateData = buildStateData();
      await chrome.storage.local.set({
        collectionState: stateData,
        completedInputs: Array.from(completedInputs),
        currentKeywordIndex: currentIndex,
      });
    } catch (error) {
      console.error("Error saving collection state:", error);
    }
  }

  async function startCollection(startIndex = 0, endIndex = null, config = {}) {
    if (isCollecting && !config.forceRestart) {
      // FIX: If collection is running but user explicitly started a new one, stop and restart
      console.log("⚠️ Collection already running, stopping before restart...");
      isCollecting = false;
      isProcessing = false;
      isProcessNextCityRunning = false;
      await simpleWait(500); // Give time for any running process to stop
    }

    KEYWORD_BATCH_SIZE_LOCKED = false;
    isRateLimitSwitching = false;
    startRateLimitMonitor();
    startDriveNudgeMonitor();
    startDriveAuthDialogMonitor();
    startInlinePreferenceVotingMonitor();
    startAutosaveEnabledDialogMonitor();
    startProcessingErrorSkipMonitor();
    startProcessingWatchdog();
    startInternalErrorRecoveryMonitor();
    isCollecting = true;
    resetCollectionState();
    isVeryFirstPrompt = true; // Mark as very first prompt for media input feature

    // FIX: Use module-level variables for rangeStartRow/rangeEndRow so they persist across refresh
    rangeStartRow = config.rangeStartRow || null;
    rangeEndRow = config.rangeEndRow || null;
    assignedStartIndex = startIndex;
    assignedEndIndex = endIndex || 0;
    currentIndex = startIndex;

    try {
      const settings = await chrome.storage.local.get([
        "repetitionCount",
        "promptsPerChat",
        "autoCopyResponse",
        "keywordBatchSize",
        "retryInvalidFormat",
        "expectedOutputFormat",
      ]);
      const repetitionCount =
        config.repetitionCount || settings.repetitionCount || 1;
      currentRepetitionCount = repetitionCount;
      autoCopyResponse = settings.autoCopyResponse || false;
      retryInvalidFormat = settings.retryInvalidFormat !== false;
      expectedOutputFormat = settings.expectedOutputFormat || "table";
      console.log(`📋 Expected output format: ${expectedOutputFormat}`);
      dynamicBatchSize = settings.promptsPerChat || DEFAULT_PROMPTS_PER_CHAT;

      if (settings.keywordBatchSize !== undefined && !KEYWORD_BATCH_SIZE_LOCKED) {
        KEYWORD_BATCH_SIZE = settings.keywordBatchSize;
        KEYWORD_BATCH_SIZE_LOCKED = true;
      }
      console.log(
        `Batch sizes: prompts/chat=${dynamicBatchSize}, keywords/prompt=${KEYWORD_BATCH_SIZE}`
      );

      // Pass row range to loadCityList for filtering BEFORE repetition
      const startRowForRange = rangeStartRow || 1;
      rangeStartRow = startRowForRange;
      console.log(
        `Row range: ${startRowForRange}${rangeEndRow ? "-" + rangeEndRow : ""}`
      );

      // Load keywords with row filtering applied during load (before repetition)
      cityList = await loadCityList(
        repetitionCount,
        KEYWORD_BATCH_SIZE,
        startRowForRange,
        rangeEndRow
      );
      originalCityList = [...cityList];
      currentIndex = 0;
      assignedStartIndex = 0;
      assignedEndIndex = cityList.length;

      if (cityList.length === 0) {
        await updateStatus("No keywords found in input file.");
        return;
      }
      await saveCollectionState();
      await updateStatus(
        `Starting: ${cityList.length} cities (${repetitionCount}x rep, ${KEYWORD_BATCH_SIZE} kw/prompt)...`
      );

      if (!config.skipConfiguration) {
        if (config.modelName) {
          CURRENT_MODEL_NAME = config.modelName;
          await updateStatus(`Selecting model: ${config.modelName}...`);
          await selectModel(config.modelName);
        }
        await disableGoogleSearchGrounding();
        CURRENT_PROMPT_KEY =
          config.selectedPrompt || "iftar_sehri_ultra_high_volume";
        // FIX: Always apply fresh system instructions - don't check if empty
        // This ensures config changes are applied on each new collection
        if (!systemInstructionsSetupComplete) {
          await updateStatus(`Setting up system instructions...`);
          await setSystemInstructions(CURRENT_PROMPT_KEY);
          systemInstructionsSetupComplete = true;
        }
      } else {
        if (config.modelName) CURRENT_MODEL_NAME = config.modelName;
        CURRENT_PROMPT_KEY =
          config.selectedPrompt || "iftar_sehri_ultra_high_volume";
      }

      await processNextCity();
    } catch (error) {
      console.error("Error starting collection:", error);
      await updateStatus("Error: " + error.message);
      stopCollection();
    }
  }

  async function stopCollection() {
    console.log("🛑 Stopping collection...");
    isCollecting = false;
    isVeryFirstPrompt = false; // Clear media input flag
    clearPendingTimeouts(); // Clear all scheduled processNextCity timeouts
    stopRateLimitMonitor();
    stopProcessingErrorSkipMonitor();
    stopProcessingWatchdog();
    stopInternalErrorRecoveryMonitor();
    resetCollectionState();
    isProcessNextCityRunning = false;
    systemInstructionsSetupComplete = false;
    await chrome.storage.local.set({ isRunning: false });
    await chrome.storage.local.remove([
      "rateLimitCollectionState",
      "rateLimitSavedConfig",
      "refreshState",
    ]);
    try {
      await chrome.runtime.sendMessage({ action: "collectionStopped" });
    } catch {}
    await updateStatus("Collection Stopped");
  }

  async function enableGoogleSearchGrounding() {
    try {
      let toggle = await findGroundingToggle(3000);
      if (!toggle) {
        const heading = [...document.querySelectorAll("h3")].find((h) =>
          h.textContent?.toLowerCase().includes("grounding with google search")
        );
        if (heading)
          toggle = (
            heading.closest(".settings-item") ||
            heading.parentElement?.parentElement
          )?.querySelector('button[role="switch"]');
      }
      if (
        !toggle ||
        toggle.getAttribute("aria-label")?.toLowerCase().includes("thinking")
      )
        return;
      if (toggle.getAttribute("aria-checked") !== "true") {
        toggle.click();
        await wait(600);
        if (isCollecting) console.log("Grounding enabled");
      }
    } catch (e) {
      console.error("Error enabling grounding:", e);
    }
  }

  async function disableGoogleSearchGrounding() {
    try {
      const toggle = document.querySelector(
        'button[aria-label="Grounding with Google Search"], .search-as-a-tool-toggle button[role="switch"], mat-slide-toggle.search-as-a-tool-toggle button'
      );
      if (
        toggle &&
        (toggle.getAttribute("aria-checked") === "true" ||
          toggle.classList.contains("mdc-switch--checked") ||
          toggle.classList.contains("mdc-switch--selected"))
      ) {
        toggle.click();
        await simpleWait(300);
      }
    } catch {}
  }

  const ensureBatchSizeLoaded = async () => {
    if (KEYWORD_BATCH_SIZE_LOCKED) return;
    const { keywordBatchSize } = await chrome.storage.local.get([
      "keywordBatchSize",
    ]);
    if (keywordBatchSize !== undefined) {
      KEYWORD_BATCH_SIZE = keywordBatchSize;
      KEYWORD_BATCH_SIZE_LOCKED = true;
    }
  };

  async function processNextCity() {
    console.log(`🔄 processNextCity called: isProcessNextCityRunning=${isProcessNextCityRunning}, isCollecting=${isCollecting}, isPreparingForRefresh=${isPreparingForRefresh}`);
    if (isProcessNextCityRunning || !isCollecting || isPreparingForRefresh)
      return;
    isProcessNextCityRunning = true;
    console.log(`🔄 processNextCity starting, cityList.length=${cityList.length}, currentIndex=${currentIndex}`);

    try {
      await ensureBatchSizeLoaded();
      if (!isCollecting || isProcessing || currentIndex >= cityList.length) {
        if (currentIndex >= cityList.length && isCollecting) {
          console.log(`🎉 Collection complete! currentIndex=${currentIndex}, cityList.length=${cityList.length}`);
          isCollecting = false;

          // FIX: Directly set isRunning to false in storage (backup for message failure)
          await chrome.storage.local.set({ isRunning: false, shouldAutoStart: false });

          await updateStatus(
            `Complete! Processed ${originalCityList.length} keywords.`
          );
          try {
            await chrome.runtime.sendMessage({
              action: "collectionComplete",
              total: originalCityList.length,
              loopIterations: 0,
            });
            console.log(`✅ collectionComplete message sent successfully`);
          } catch (msgErr) {
            console.warn(`⚠️ Failed to send collectionComplete message:`, msgErr);
          }
          await saveCollectionState();
        } else {
          console.log(`⏸️ processNextCity early exit: isCollecting=${isCollecting}, isProcessing=${isProcessing}, currentIndex=${currentIndex}, cityList.length=${cityList.length}`);
        }
        return;
      }

      // Log batch status for debugging prompts-per-chat
      console.log(`📊 Batch status: citiesInCurrentBatch=${citiesInCurrentBatch}, dynamicBatchSize=${dynamicBatchSize}, check=${citiesInCurrentBatch >= dynamicBatchSize}`);

      if (
        citiesInCurrentBatch >= dynamicBatchSize &&
        currentIndex < cityList.length
      ) {
        console.log(
          `🔄 New chat trigger: citiesInCurrentBatch=${citiesInCurrentBatch}, dynamicBatchSize=${dynamicBatchSize}, currentIndex=${currentIndex}, cityList.length=${cityList.length}`
        );
        await updateStatus(
          `New chat session after ${dynamicBatchSize} prompts...`
        );
        // FIX: Reset batch counter and save state BEFORE starting new chat
        // This ensures correct state restoration if page navigates during new chat
        citiesInCurrentBatch = 0;
        await saveCollectionState();
        await startNewChatSession();
        await wait(2000);
        if (abortIfStopped()) return;
      }

      if (
        citiesInCurrentBatch === 0 &&
        !systemInstructionsSetupComplete &&
        (await isSystemInstructionsEmpty())
      ) {
        await setSystemInstructions(CURRENT_PROMPT_KEY);
        if (abortIfStopped()) return;
        systemInstructionsSetupComplete = true;
      }

      isProcessing = true;
      const batchOfKeywords = cityList.slice(
        currentIndex,
        currentIndex + KEYWORD_BATCH_SIZE
      );
      if (!batchOfKeywords.length) {
        isProcessing = false;
        isProcessNextCityRunning = false;
        await processNextCity();
        return;
      }

      // DEBUG: Log first few items
      console.log(`📋 First items:`, batchOfKeywords.slice(0, 3));

      // Get includeHeaderNames setting
      const { includeHeaderNames = false } = await chrome.storage.local.get(['includeHeaderNames']);

      // Format prompt text - items can have values array (new format) or keyword/id (old format)
      const promptText = batchOfKeywords.map(item => {
        // New format: item has values array from selected columns
        if (item.values && Array.isArray(item.values)) {
          // Include header names if setting is enabled and headers exist
          if (includeHeaderNames && item.headers && Array.isArray(item.headers)) {
            return item.values.map((val, idx) => {
              const header = item.headers[idx] || `col${idx + 1}`;
              return `${header}: ${val}`;
            }).join(' ');
          }
          return item.values.join(' ');
        }
        // Backward compatibility: handle old {keyword, id} format
        const keyword = getKeywordText(item);
        const id = typeof item === 'object' && item.id ? item.id : null;
        if (id) {
          return `${id} ${keyword}`;
        }
        return keyword;
      }).join("\n");

      const firstItem = batchOfKeywords[0];
      const firstKeyword = getKeywordText(firstItem);
      // FIX: Include rangeStartRow offset to show correct Excel row number
      const rowOffset = (rangeStartRow || 1) - 1; // Convert 1-based rangeStartRow to 0-based offset
      const actualRowNumber = rowOffset + currentIndex + 1;
      const displayKeyword =
        firstKeyword.length > 50
          ? firstKeyword.substring(0, 50) + "..."
          : firstKeyword;

      try {
        await updateStatus(
          `Processing ${batchOfKeywords.length} kw: "${displayKeyword}" (Row ${actualRowNumber})`
        );
        // Don't update progress count here - only update after batch is actually processed
        // The status bar already shows what's being worked on
        await clearChatInput();
        if (abortIfStopped()) return;

        // Handle media paste on first prompt of each new chat session
        console.log(`📎 Media check: citiesInCurrentBatch=${citiesInCurrentBatch}`);
        if (citiesInCurrentBatch === 0) {
          const { mediaInputEnabled, selectedMediaId, mediaLibrary = [] } =
            await chrome.storage.local.get(['mediaInputEnabled', 'selectedMediaId', 'mediaLibrary']);
          console.log(`📎 Media settings: enabled=${mediaInputEnabled}, selectedId=${selectedMediaId}`);

          if (mediaInputEnabled && selectedMediaId) {
            let mediaData = null;

            // Check if it's a local media file (from /media folder)
            if (selectedMediaId.startsWith('local:')) {
              const fileName = selectedMediaId.replace('local:', '');
              console.log(`📎 Loading local media file: ${fileName}`);
              await updateStatus(`Loading media: ${fileName}...`);

              try {
                // Load index.json to get file info
                const indexUrl = chrome.runtime.getURL('media/index.json');
                const indexResponse = await fetch(indexUrl);
                const indexData = await indexResponse.json();
                const fileInfo = indexData.files?.find(f => f.name === fileName);

                if (fileInfo) {
                  // Fetch the actual file
                  const fileUrl = chrome.runtime.getURL(`media/${fileName}`);
                  const fileResponse = await fetch(fileUrl);
                  const blob = await fileResponse.blob();

                  mediaData = {
                    name: fileName,
                    mimeType: fileInfo.mimeType || blob.type,
                    blob: blob, // Pass blob directly instead of base64
                    source: 'local'
                  };
                }
              } catch (error) {
                console.error('Error loading local media file:', error);
              }
            } else {
              // It's an uploaded media file (from chrome.storage)
              const selectedMedia = mediaLibrary.find(m => m.id === selectedMediaId);
              if (selectedMedia) {
                mediaData = {
                  ...selectedMedia,
                  source: 'uploaded'
                };
              }
            }

            if (mediaData) {
              console.log(`📎 Attaching media on first prompt of new chat: ${mediaData.name}`);
              await updateStatus(`Attaching media: ${mediaData.name}...`);

              const pasteSuccess = await pasteMediaToChat(mediaData);
              if (pasteSuccess) {
                console.log('✅ Media attached successfully');
                await wait(1000); // Extra wait for media to fully attach
              } else {
                console.warn('⚠️ Media paste may have failed, continuing with text');
              }
            }
          }
        }

        console.log(`🔤 SENDING PROMPT (first 200 chars): "${promptText.substring(0, 200)}"`);
        await typeInChatInput(promptText);
        if (abortIfStopped()) return;

        // FIX: Reset table hash for new prompt to allow fresh scraping
        lastSavedTableHash = null;
        const baseline = getBaselineCounts();
        await clickRunButton();
        if (abortIfStopped()) return;

        await simpleWait(2000);
        // FIX: Use shared rate limit handling logic
        if (await handleRateLimitDetected("processNextCity")) {
          return;
        }

        if (typeof window.notifyFirstTaskSubmitted === "function")
          await window.notifyFirstTaskSubmitted();
        if (abortIfStopped()) return;

        await updateStatus(`Waiting for AI response: "${firstKeyword}"...`);
        const scrapeResult = await waitForResponseAndScrape(
          batchOfKeywords,
          baseline.tables,
          baseline.model
        );
        if (abortIfStopped()) return;

        if (scrapeResult?.skipped) {
          console.log(
            `⏭️ Batch skipped due to invalid format: ${scrapeResult.reason}`
          );
          await updateStatus(
            `Skipped "${firstKeyword}" - invalid format, moving to next...`
          );
        } else {
          citiesInCurrentBatch++;
          // FIX: Mark this batch as successfully collected BEFORE incrementing currentIndex
          // This ensures on resume we can verify if the last batch was truly successful
          lastSuccessfulIndex = currentIndex + batchOfKeywords.length - 1;
          console.log(
            `✅ Batch successfully collected: keywords ${currentIndex} to ${lastSuccessfulIndex}`
          );
          // Only check for per-keyword downloads when using repetitions
          if (currentRepetitionCount > 1) {
            for (const kw of batchOfKeywords) {
              await checkAndDownloadForDuplicateInput(getKeywordText(kw));
              if (abortIfStopped()) return;
            }
          }
        }

        currentIndex += batchOfKeywords.length;
        inputsProcessedInThisTab += batchOfKeywords.length;
        await saveCollectionState();
        // FIX: Update progress after batch is actually processed
        await updateProgress(
          currentIndex,
          originalCityList.length,
          `Completed: ${displayKeyword}`
        );

        const testSettings = await chrome.storage.local.get([
          "testModelSwitchEnabled",
          "testModelSwitchCount",
          "testModelPromptCounter",
        ]);
        if (
          testSettings.testModelSwitchEnabled &&
          SELECTED_MODELS_LIST.length > 1 &&
          CURRENT_MODEL_INDEX < SELECTED_MODELS_LIST.length - 1
        ) {
          const switchAfterCount = testSettings.testModelSwitchCount || 1;
          const currentCounter = (testSettings.testModelPromptCounter || 0) + 1;
          if (currentCounter >= switchAfterCount) {
            await chrome.storage.local.set({
              modelSwitchCollectionState: buildStateData({
                selectedModelsList: SELECTED_MODELS_LIST,
                nextModelIndex: CURRENT_MODEL_INDEX + 1,
                timestamp: Date.now(),
              }),
              completedInputs: Array.from(completedInputs),
              currentKeywordIndex: currentIndex,
              testModelPromptCounter: 0,
            });
            await updateStatus(
              `🧪 TEST: Switching model after ${switchAfterCount} prompt(s)...`
            );
            isProcessing = false;
            window.location.href = NEW_CHAT_URL;
            return;
          } else {
            await chrome.storage.local.set({
              testModelPromptCounter: currentCounter,
            });
          }
        }

        isProcessing = false;
        isProcessNextCityRunning = false;
        if (failedInputs.length > 0 && !isRetryingFailedInput)
          await retryFailedInputs();
        else await processNextCity();
      } catch (error) {
        console.error(`Error processing batch:`, error);

        // Handle rate limit errors - trigger model/account switching
        if (error.message?.includes("RateLimitDetected") || error.message?.toLowerCase().includes("rate limit")) {
          console.log("🚦 Rate limit error caught in processNextCity");

          // Check if rate limit is already being handled by startRateLimitMonitor
          if (isRateLimitSwitching) {
            console.log("🚦 Rate limit already being handled by another process, skipping...");
            isProcessing = false;
            isProcessNextCityRunning = false;
            return;
          }

          console.log("🚦 Triggering model/account switch...");
          await updateStatus("Rate limit detected. Switching model/account...");

          // Try handleRateLimitDetected first (checks DOM for rate limit)
          if (await handleRateLimitDetected("processNextCity-error")) {
            return; // handleRateLimitDetected will handle switching
          }

          // If handleRateLimitDetected didn't switch (DOM check failed), force it
          console.log("🔄 DOM rate limit check missed it, forcing switch...");
          await forceModelOrAccountSwitch();
          return;
        }

        // FIX: For InvalidFormat errors (AI didn't produce table), skip and continue
        // Don't open new chat - just move to next keyword to preserve prompts/chat counting
        if (error.message?.includes("InvalidFormat")) {
          console.log(
            `⏭️ Skipping batch due to invalid format, continuing in same chat...`
          );
          await updateStatus(
            `Skipped "${firstKeyword}" - no valid table, moving to next...`
          );
          citiesInCurrentBatch++; // Count it as a prompt sent
          currentIndex += batchOfKeywords.length;
          inputsProcessedInThisTab += batchOfKeywords.length;
          await saveCollectionState();
          isProcessing = false;
          isProcessNextCityRunning = false;
          await wait(500);
          // FIX: Wrap recursive call to prevent unhandled errors from stopping the loop
          try {
            await processNextCity();
          } catch (recursiveErr) {
            console.error("Error in recursive processNextCity (InvalidFormat path):", recursiveErr);
            if (isCollecting) scheduleProcessNextCity(1000);
          }
          return;
        }

        // For other errors (rate limit, network, etc.), use retry logic
        // FIX: Reset rate limit switching flag before retry so new rate limits can be detected
        isRateLimitSwitching = false;
        await updateStatus(`Error: ${error.message}. Retrying...`);
        batchOfKeywords.forEach((kw) => {
          const kwText = getKeywordText(kw);
          if (!failedInputs.includes(kwText)) failedInputs.push(kwText);
        });
        currentIndex += batchOfKeywords.length;
        inputsProcessedInThisTab += batchOfKeywords.length;
        await saveCollectionState();
        isProcessing = false;
        isProcessNextCityRunning = false;
        await wait(1000);
        // FIX: Wrap recursive call to prevent unhandled errors from stopping the loop
        try {
          await retryFailedInputs();
        } catch (retryErr) {
          console.error("Error in retryFailedInputs from catch block:", retryErr);
          if (isCollecting) scheduleProcessNextCity(1000);
        }
      }
    } finally {
      isProcessNextCityRunning = false;
    }
  }

  async function retryFailedInputs() {
    // FIX: Filter out permanently skipped keywords before retrying
    failedInputs = failedInputs.filter((kw) => !permanentlySkipped.includes(kw));

    // FIX: Filter out keywords that have exceeded max retries
    failedInputs = failedInputs.filter((kw) => {
      const retryCount = failedInputRetryCount.get(kw) || 0;
      if (retryCount >= MAX_RETRIES_PER_KEYWORD) {
        console.warn(`⏭️ Skipping "${kw}" - exceeded max retries (${MAX_RETRIES_PER_KEYWORD})`);
        return false;
      }
      return true;
    });

    if (!isCollecting || !failedInputs.length || isRetryingFailedInput) {
      // FIX: Wrap call to prevent unhandled errors from stopping the loop
      if (isCollecting) {
        try {
          await processNextCity();
        } catch (err) {
          console.error("Error calling processNextCity from retryFailedInputs early exit:", err);
          if (isCollecting) scheduleProcessNextCity(1000);
        }
      }
      return;
    }
    const failedInput = failedInputs.shift();
    // FIX: Increment retry count for this keyword
    failedInputRetryCount.set(failedInput, (failedInputRetryCount.get(failedInput) || 0) + 1);
    console.log(`🔄 Retrying "${failedInput}" (attempt ${failedInputRetryCount.get(failedInput)}/${MAX_RETRIES_PER_KEYWORD})`);
    isRetryingFailedInput = true;
    // FIX: Reset rate limit switching flag so new rate limits can be detected during retry
    isRateLimitSwitching = false;
    await saveCollectionState();
    await updateStatus(`Retrying: ${failedInput}...`);
    // FIX: Wrap startNewChatSession to prevent unhandled errors from stopping the loop
    try {
      await startNewChatSession();
    } catch (chatErr) {
      console.error("Error starting new chat session in retryFailedInputs:", chatErr);
      // Continue anyway - try to process in current chat
    }
    if (!isCollecting) {
      isRetryingFailedInput = false;
      return;
    }
    citiesInCurrentBatch = 0;

    try {
      await clearChatInput();
      if (!isCollecting) {
        isRetryingFailedInput = false;
        return;
      }

      // Handle media attachment on retry (first prompt of new chat)
      const { mediaInputEnabled, selectedMediaId, mediaLibrary = [] } =
        await chrome.storage.local.get(['mediaInputEnabled', 'selectedMediaId', 'mediaLibrary']);

      if (mediaInputEnabled && selectedMediaId) {
        let mediaData = null;

        if (selectedMediaId.startsWith('local:')) {
          const fileName = selectedMediaId.replace('local:', '');
          try {
            const indexUrl = chrome.runtime.getURL('media/index.json');
            const indexResponse = await fetch(indexUrl);
            const indexData = await indexResponse.json();
            const fileInfo = indexData.files?.find(f => f.name === fileName);
            if (fileInfo) {
              const fileUrl = chrome.runtime.getURL(`media/${fileName}`);
              const fileResponse = await fetch(fileUrl);
              const blob = await fileResponse.blob();
              mediaData = { name: fileName, mimeType: fileInfo.mimeType || blob.type, blob, source: 'local' };
            }
          } catch (error) {
            console.error('Error loading local media file in retry:', error);
          }
        } else {
          const selectedMedia = mediaLibrary.find(m => m.id === selectedMediaId);
          if (selectedMedia) {
            mediaData = { ...selectedMedia, source: 'uploaded' };
          }
        }

        if (mediaData) {
          console.log(`📎 Attaching media on retry: ${mediaData.name}`);
          await pasteMediaToChat(mediaData);
          await wait(1000);
        }
      }

      await typeInChatInput(failedInput);
      if (!isCollecting) {
        isRetryingFailedInput = false;
        return;
      }
      await wait(500);
      if (!isCollecting) {
        isRetryingFailedInput = false;
        return;
      }
      const baseline = getBaselineCounts();
      await clickRunButton();
      if (!isCollecting) {
        isRetryingFailedInput = false;
        return;
      }

      // FIX: Check for rate limit error after clicking Run (same as processNextCity)
      await simpleWait(2000);
      if (await handleRateLimitDetected("retryFailedInputs")) {
        isRetryingFailedInput = false;
        return;
      }

      await updateStatus(`Waiting for response: ${failedInput} (retry)...`);
      await waitForResponseAndScrape(
        failedInput,
        baseline.tables,
        baseline.model
      );
      if (!isCollecting) {
        isRetryingFailedInput = false;
        return;
      }
      citiesInCurrentBatch++;
      await checkAndDownloadForDuplicateInput(failedInput);
      isRetryingFailedInput = false;
      await saveCollectionState();
      await wait(200);
      // FIX: Wrap recursive call to prevent unhandled errors from stopping the loop
      try {
        await retryFailedInputs();
      } catch (recursiveErr) {
        console.error("Error in recursive retryFailedInputs (success path):", recursiveErr);
        if (isCollecting) scheduleProcessNextCity(1000);
      }
    } catch (error) {
      console.error(`Retry error for ${failedInput}:`, error);
      if (!failedInputs.includes(failedInput)) failedInputs.push(failedInput);
      isRetryingFailedInput = false;
      await saveCollectionState();
      await wait(1000);
      // FIX: Wrap recursive call to prevent unhandled errors from stopping the loop
      try {
        await retryFailedInputs();
      } catch (recursiveErr) {
        console.error("Error in recursive retryFailedInputs (error path):", recursiveErr);
        if (isCollecting) scheduleProcessNextCity(1000);
      }
    }
  }

  async function startNewChatSession() {
    if (!isCollecting) {
      console.log("🛑 startNewChatSession aborted - collection stopped");
      return;
    }
    try {
      console.log("Starting new chat session within the same tab...");
      const newChatButton = document.querySelector(
        'a.nav-item[href*="/prompts/new_chat"], a[href*="/prompts/new_chat"]'
      );
      if (!newChatButton) {
        console.warn("New chat button not found, continuing in same chat");
        return;
      }
      newChatButton.click();
      console.log("Clicked new chat button - tab remains open");
      await waitForUiReady(3000);
      if (!isCollecting) {
        console.log(
          "🛑 startNewChatSession aborted after UI ready - collection stopped"
        );
        return;
      }
      console.log("New chat UI ready in the same tab");
      KEYWORD_BATCH_SIZE_LOCKED = false;
      // FIX: Reset rate limit switching flag in new chat session so new rate limits can be detected
      isRateLimitSwitching = false;
      // FIX: Reset systemInstructionsSetupComplete so custom prompts get re-applied in new chat
      systemInstructionsSetupComplete = false;
      await ensureBatchSizeLoaded();
      await disableGoogleSearchGrounding();

      if (!isCollecting) {
        console.log(
          "🛑 startNewChatSession aborted after grounding - collection stopped"
        );
        return;
      }
      // FIX: Always set system instructions when systemInstructionsSetupComplete is false (e.g., on resume)
      // This ensures the correct prompt is applied even if the box has stale instructions
      if (!systemInstructionsSetupComplete || await isSystemInstructionsEmpty()) {
        console.log(
          "System instructions box is empty or setup not complete, setting up system instructions..."
        );
        await setSystemInstructions(CURRENT_PROMPT_KEY);
        systemInstructionsSetupComplete = true;
        console.log("✅ System instructions setup complete in startNewChatSession");
      }
      console.log("✅ startNewChatSession completed");
    } catch (error) {
      console.error("Error starting new chat session:", error);
    }
  }

  async function clearChatInput() {
    if (!isCollecting) return;
    const textarea = await findChatTextarea(2000);
    if (!textarea) return;
    textarea.focus();
    await wait(100);
    textarea.value = "";
    ["input", "change"].forEach((e) =>
      textarea.dispatchEvent(new Event(e, { bubbles: true }))
    );
    await wait(200);
  }

  async function typeInChatInput(text) {
    if (!isCollecting) return;
    const textarea = await findChatTextarea(3000);
    if (!textarea) throw new Error("Chat input textarea not found");
    textarea.focus();
    await wait(200);
    textarea.value = text;
    ["input", "change", "keydown", "keyup"].forEach((e) =>
      textarea.dispatchEvent(
        e.startsWith("key")
          ? new KeyboardEvent(e, { bubbles: true, cancelable: true })
          : new Event(e, { bubbles: true })
      )
    );
    await wait(500);
  }

  /**
   * Attach media (image/file) to chat input using file input element
   * @param {Object} mediaData - The media item { name, mimeType, base64Data?, blob?, source }
   * @returns {Promise<boolean>} - Success status
   */
  async function pasteMediaToChat(mediaData) {
    if (!mediaData || (!mediaData.base64Data && !mediaData.blob)) {
      console.warn('⚠️ No media data to paste');
      return false;
    }

    try {
      console.log(`📎 Attaching media: ${mediaData.name} (${mediaData.mimeType}) [source: ${mediaData.source || 'unknown'}]`);

      let blob;

      // Check if blob is already provided (local files)
      if (mediaData.blob) {
        blob = mediaData.blob;
      } else if (mediaData.base64Data) {
        // Convert base64 to Blob (uploaded files)
        const byteCharacters = atob(mediaData.base64Data);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        blob = new Blob([byteArray], { type: mediaData.mimeType });
      }

      if (!blob) {
        console.warn('⚠️ Could not create blob from media data');
        return false;
      }

      // Create a File object from the blob
      const file = new File([blob], mediaData.name, { type: mediaData.mimeType });
      console.log(`📁 Created file object: ${file.name} (${file.size} bytes)`);

      // Find the chat textarea first
      const textarea = await findChatTextarea(3000);
      if (!textarea) {
        throw new Error('Chat input textarea not found');
      }
      textarea.focus();
      await wait(200);

      // Helper function to close menus
      const closeAnyOpenMenu = async () => {
        // Press Escape multiple times
        for (let i = 0; i < 3; i++) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
          await wait(50);
        }
        // Click backdrop if exists
        const backdrop = document.querySelector('.cdk-overlay-backdrop');
        if (backdrop) backdrop.click();
        // Click outside
        document.body.click();
        await wait(200);
      };

      // Method 1: Find existing file input (might be hidden)
      let fileInput = document.querySelector('input[type="file"]');

      // Method 2: Click "Insert assets" button and look for file input
      if (!fileInput) {
        console.log('🔍 Looking for Insert assets button...');

        const insertBtn = document.querySelector('button[data-test-add-chunk-menu-button]') ||
                         document.querySelector('button[aria-label*="Insert assets" i]');

        if (insertBtn) {
          console.log('🖱️ Found Insert assets button, clicking...');
          insertBtn.click();
          await wait(500);

          // Check for file input that might have been created
          fileInput = document.querySelector('input[type="file"]');
          console.log(`📋 File input after menu open: ${fileInput ? 'FOUND' : 'not found'}`);

          // Close the menu aggressively
          await closeAnyOpenMenu();
        }
      }

      // Method 3: If file input found, set files directly (no dialog needed!)
      if (fileInput) {
        console.log('📁 Found file input, setting files directly...');
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);

        // Set files property directly - this doesn't open the dialog!
        fileInput.files = dataTransfer.files;

        // Dispatch change event to notify Angular
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        fileInput.dispatchEvent(new Event('input', { bubbles: true }));

        await wait(1500);
        console.log('✅ Media attached via file input');
        return true;
      }

      // Method 4: Write to REAL clipboard and use execCommand('paste')
      console.log('🔄 Writing to system clipboard...');
      try {
        const clipboardItem = new ClipboardItem({
          [file.type]: blob
        });
        await navigator.clipboard.write([clipboardItem]);
        console.log('✅ Written to system clipboard');

        // Focus textarea and try execCommand paste
        textarea.focus();
        await wait(200);

        // Try execCommand('paste') - deprecated but might work
        const execResult = document.execCommand('paste');
        console.log(`📋 execCommand('paste') result: ${execResult}`);

        if (execResult) {
          console.log('✅ Media pasted successfully!');
          // Close any open menu
          await wait(300);
          await closeAnyOpenMenu();
          textarea.focus();
          console.log('✅ Closed menu, ready to continue');
          return true;
        } else {
          console.log('⚠️ execCommand paste returned false');
        }
      } catch (clipErr) {
        console.warn('⚠️ Clipboard write failed:', clipErr.message);
      }

      // Close any menu that might be open
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(300);

      await wait(1000);
      return true;
    } catch (error) {
      console.error('❌ Error attaching media:', error);
      return false;
    }
  }

  async function clickRunButton() {
    if (!isCollecting) return;
    let runButton = await findRunButton(10000);
    const isDisabled = (btn) =>
      btn?.disabled || btn?.getAttribute("aria-disabled") === "true";

    for (
      let startTime = Date.now();
      isDisabled(runButton) && Date.now() - startTime < 10000;
      await wait(500)
    ) {
      if (!isCollecting) return;
      runButton = await findRunButton(1000);
    }
    if (!runButton) {
      await wait(1000);
      runButton = await findRunButton(5000);
    }
    if (!runButton || isDisabled(runButton))
      throw new Error(
        `Run button ${runButton ? "disabled" : "not found"} after waiting`
      );

    try {
      runButton.scrollIntoView({ block: "center", inline: "center" });
    } catch {}
    runButton.focus?.({ preventScroll: true });
    await wait(50);
    const eventInit = { bubbles: true, cancelable: true, view: window };
    ["pointerdown", "mousedown", "mouseup", "click"].forEach((type) => {
      try {
        runButton.dispatchEvent(new MouseEvent(type, eventInit));
      } catch {}
    });
    await wait(1000);
    await handleSkipButtonIfPresent();
  }

  async function handleSkipButtonIfPresent() {
    if (!isCollecting) return;
    await wait(800);
    const skipButton =
      document.querySelector(
        'button[data-test-id="skip-button"], button[aria-label*="Skip preference"]'
      ) ||
      [...document.querySelectorAll("button")].find(
        (b) =>
          b.textContent?.trim().toLowerCase() === "skip" &&
          !b.disabled &&
          b.offsetParent
      );
    if (
      skipButton &&
      !skipButton.disabled &&
      !skipButton.getAttribute("aria-disabled")
    ) {
      skipButton.click();
      await wait(500);
    }
  }
  // ==========================================
  // MONITORS & BACKGROUND TASKS
  // ==========================================
  function startProcessingErrorSkipMonitor() {
    if (processingErrorSkipMonitorInterval) return;
    processingErrorSkipMonitorInterval = setInterval(() => {
      try {
        const loadingIndicator = document.querySelector(
          ".loading-indicator.generating"
        );
        const errorNode = document.querySelector(".model-error");
        const hasInternalError =
          errorNode &&
          (errorNode.textContent || "")
            .toLowerCase()
            .includes("internal error");
        const skipButton =
          document.querySelector(
            'button[data-test-id="skip-button"], button[aria-label*="Skip preference"]'
          ) ||
          [...document.querySelectorAll("button")].find(
            (b) =>
              b.textContent?.trim().toLowerCase() === "skip" &&
              !b.disabled &&
              b.offsetParent
          );
        if (
          (loadingIndicator || hasInternalError) &&
          skipButton &&
          !skipButton.disabled &&
          !skipButton.getAttribute("aria-disabled")
        ) {
          console.log(
            "⏭️ Auto-skipping due to processing/internal error state"
          );
          skipButton.click();
        }
      } catch (err) {
        console.warn("Processing error skip monitor error:", err);
      }
    }, 2000);
    console.log("✅ Processing error skip monitor started");
  }

  function stopProcessingErrorSkipMonitor() {
    if (processingErrorSkipMonitorInterval) {
      clearInterval(processingErrorSkipMonitorInterval);
      processingErrorSkipMonitorInterval = null;
      console.log("⏹️ Processing error skip monitor stopped");
    }
  }

  // ==========================================
  // INTERNAL ERROR RECOVERY
  // ==========================================
  let internalErrorRecoveryInterval = null;
  let consecutiveInternalErrors = 0;
  const MAX_INTERNAL_ERROR_RETRIES = 3;

  function checkForInternalError() {
    const errorNode = document.querySelector(".model-error");
    if (!errorNode) return false;

    const errorText = (errorNode.textContent || "").toLowerCase();
    return (
      errorText.includes("internal error") ||
      errorText.includes("an error has occurred") ||
      errorText.includes("something went wrong")
    );
  }

  async function handleInternalErrorRecovery() {
    if (!isCollecting) return false;

    if (!checkForInternalError()) {
      consecutiveInternalErrors = 0;
      return false;
    }

    consecutiveInternalErrors++;
    console.warn(
      `⚠️ Internal error detected (attempt ${consecutiveInternalErrors}/${MAX_INTERNAL_ERROR_RETRIES})`
    );

    // First, try to find and click a skip button
    const skipButton =
      document.querySelector(
        'button[data-test-id="skip-button"], button[aria-label*="Skip preference"]'
      ) ||
      [...document.querySelectorAll("button")].find(
        (b) =>
          b.textContent?.trim().toLowerCase() === "skip" &&
          !b.disabled &&
          b.offsetParent
      );

    if (
      skipButton &&
      !skipButton.disabled &&
      !skipButton.getAttribute("aria-disabled")
    ) {
      console.log("⏭️ Found skip button, clicking to skip errored response");
      skipButton.click();
      await wait(1000);
      return true;
    }

    // No skip button - need to recover
    if (consecutiveInternalErrors >= MAX_INTERNAL_ERROR_RETRIES) {
      console.error(
        "❌ Max internal error retries reached, redirecting to new_chat..."
      );
      consecutiveInternalErrors = 0;

      // Save collection state before redirect
      await chrome.storage.local.set({
        internalErrorRecoveryState: {
          currentIndex,
          timestamp: Date.now(),
          reason: "internal_error_recovery",
        },
      });

      await wait(1000);
      window.location.href = NEW_CHAT_URL;
      return true;
    }

    // Try clicking "New chat" button to start fresh
    const newChatButton = document.querySelector(
      'button[aria-label="New chat"], a[href*="new_chat"]'
    );
    if (newChatButton) {
      console.log("🔄 Clicking New chat button to recover from internal error");
      newChatButton.click();
      await wait(2000);
      return true;
    }

    // Last resort: refresh the page
    console.log("🔄 Refreshing page to recover from internal error");
    window.location.reload();
    return true;
  }

  function startInternalErrorRecoveryMonitor() {
    if (internalErrorRecoveryInterval) return;

    internalErrorRecoveryInterval = setInterval(async () => {
      try {
        if (isCollecting && !isProcessing) {
          await handleInternalErrorRecovery();
        }
      } catch (err) {
        console.warn("Internal error recovery monitor error:", err);
      }
    }, 5000);
    console.log("✅ Internal error recovery monitor started");
  }

  function stopInternalErrorRecoveryMonitor() {
    if (internalErrorRecoveryInterval) {
      clearInterval(internalErrorRecoveryInterval);
      internalErrorRecoveryInterval = null;
      consecutiveInternalErrors = 0;
      console.log("⏹️ Internal error recovery monitor stopped");
    }
  }

  // FIX: Watchdog to detect and recover from stalled processing
  let processingWatchdogInterval = null;
  let lastProcessingProgressTime = 0;
  let lastWatchdogIndex = -1;

  function startProcessingWatchdog() {
    if (processingWatchdogInterval) return;
    lastProcessingProgressTime = Date.now();
    lastWatchdogIndex = currentIndex;

    processingWatchdogInterval = setInterval(() => {
      try {
        // Check if we should be processing but aren't
        if (
          isCollecting &&
          !isProcessing &&
          !isProcessNextCityRunning &&
          !isPreparingForRefresh &&
          currentIndex < cityList.length
        ) {
          const now = Date.now();
          const stalledTime = now - lastProcessingProgressTime;

          // If no progress for 30 seconds, restart processing
          if (stalledTime > 30000) {
            console.warn(`⚠️ Watchdog: Processing appears stalled for ${Math.round(stalledTime/1000)}s. Restarting...`);
            lastProcessingProgressTime = now;
            scheduleProcessNextCity(500);
          }
        } else {
          // Processing is happening or conditions aren't right, reset timer
          if (currentIndex !== lastWatchdogIndex) {
            lastProcessingProgressTime = Date.now();
            lastWatchdogIndex = currentIndex;
          }
        }
      } catch (err) {
        console.warn("Processing watchdog error:", err);
      }
    }, 10000); // Check every 10 seconds
    console.log("✅ Processing watchdog started");
  }

  function stopProcessingWatchdog() {
    if (processingWatchdogInterval) {
      clearInterval(processingWatchdogInterval);
      processingWatchdogInterval = null;
      console.log("⏹️ Processing watchdog stopped");
    }
  }

  const dismissDrivePermissionNudge = () => {
    try {
      const nudge = document.querySelector("ms-drive-permission-nudge");
      const btn = nudge?.querySelector(
        'button[mattooltip="Dismiss"], button.ms-button-icon-borderless, button.ms-button-borderless'
      );
      if (btn) {
        btn.click();
        console.log("🚫 Drive permission nudge dismissed");
        return true;
      }
    } catch (err) {
      console.warn("Error dismissing drive nudge:", err);
    }
    return false;
  };

  const createMonitor = (name, fn, intervalMs) => {
    let id = null;
    return {
      start: () => {
        fn();
        if (!id) {
          id = setInterval(fn, intervalMs);
          console.log(`✅ ${name} monitoring started`);
        }
      },
      stop: () => {
        if (id) {
          clearInterval(id);
          id = null;
          console.log(`⏹️ ${name} monitoring stopped`);
        }
      },
    };
  };

  const driveNudgeMonitor = createMonitor(
    "Drive nudge",
    dismissDrivePermissionNudge,
    3000
  );
  const startDriveNudgeMonitor = () => driveNudgeMonitor.start();
  const stopDriveNudgeMonitor = () => driveNudgeMonitor.stop();

  // Dismiss "Save your conversations in Google Drive" auth dialog
  const dismissDriveAuthDialog = () => {
    try {
      const dialog = document.querySelector("ms-auth-request-dialog");
      if (dialog) {
        const cancelBtn = dialog.querySelector('button.ms-button-borderless');
        if (cancelBtn && cancelBtn.textContent.includes("Temporary chat")) {
          cancelBtn.click();
          console.log("🚫 Drive auth dialog dismissed - using temporary chat");
          return true;
        }
      }
    } catch (err) {
      console.warn("Error dismissing drive auth dialog:", err);
    }
    return false;
  };

  const driveAuthDialogMonitor = createMonitor(
    "Drive auth dialog",
    dismissDriveAuthDialog,
    2000
  );
  const startDriveAuthDialogMonitor = () => driveAuthDialogMonitor.start();
  const stopDriveAuthDialogMonitor = () => driveAuthDialogMonitor.stop();

  // Dismiss "Which response do you prefer?" inline preference voting dialog
  const dismissInlinePreferenceVoting = () => {
    try {
      const dialog = document.querySelector("ms-inline-preference-vote-middleware");
      if (dialog) {
        // Look for Skip button - it may have various forms
        const skipBtn = [...dialog.querySelectorAll("button")].find(
          (btn) => btn.textContent?.trim().toLowerCase() === "skip"
        );
        if (skipBtn) {
          skipBtn.click();
          console.log("🚫 Inline preference voting skipped");
          return true;
        }
      }
    } catch (err) {
      console.warn("Error dismissing inline preference voting:", err);
    }
    return false;
  };

  const inlinePreferenceVotingMonitor = createMonitor(
    "Inline preference voting",
    dismissInlinePreferenceVoting,
    2000
  );
  const startInlinePreferenceVotingMonitor = () => inlinePreferenceVotingMonitor.start();
  const stopInlinePreferenceVotingMonitor = () => inlinePreferenceVotingMonitor.stop();

  // Dismiss "Auto-save is now enabled by default" dialog
  const dismissAutosaveEnabledDialog = () => {
    try {
      const dialog = document.querySelector("ms-autosave-enabled-by-default-dialog");
      if (dialog) {
        const gotItBtn = dialog.querySelector("button.ms-button-primary");
        if (gotItBtn && gotItBtn.textContent?.trim().toLowerCase().includes("got it")) {
          gotItBtn.click();
          console.log("🚫 Autosave enabled dialog dismissed");
          return true;
        }
      }
    } catch (err) {
      console.warn("Error dismissing autosave enabled dialog:", err);
    }
    return false;
  };

  const autosaveEnabledDialogMonitor = createMonitor(
    "Autosave enabled dialog",
    dismissAutosaveEnabledDialog,
    2000
  );
  const startAutosaveEnabledDialogMonitor = () => autosaveEnabledDialogMonitor.start();
  const stopAutosaveEnabledDialogMonitor = () => autosaveEnabledDialogMonitor.stop();

  // ==========================================
  // SCRAPING & RESPONSE HANDLING
  // ==========================================

  // FIX: Helper function to save any partial/available data before tab refresh
  // This ensures we don't lose data for a running input when timeout expires
  async function savePartialDataBeforeRefresh(logIdentifier, baselineModelCount) {
    try {
      console.log(`🔄 Attempting to save partial data for ${logIdentifier} before refresh...`);

      const modelContainers = document.querySelectorAll(
        '.model-prompt-container[data-turn-role="Model"]'
      );

      // Check if there's a new model response
      if (!modelContainers.length || modelContainers.length <= baselineModelCount) {
        console.log(`⚠️ No new model response found for ${logIdentifier}, nothing to save`);
        return;
      }

      const latestContainer = modelContainers[modelContainers.length - 1];

      // FIX: Scroll container into view to force virtual scroll to render content
      latestContainer.scrollIntoView({ block: "center", behavior: "instant" });

      // FIX: Try multiple selectors for table
      let targetTable = latestContainer.querySelector(".table-container table");
      if (!targetTable) {
        const turnContent = latestContainer.querySelector(".turn-content");
        if (turnContent) {
          targetTable = turnContent.querySelector(".table-container table") ||
                        turnContent.querySelector("table");
        }
      }
      if (!targetTable) {
        targetTable = latestContainer.querySelector("table");
      }

      if (!targetTable) {
        // FIX: Try JSON parsing when no table found (for AI Studio structured output mode)
        const jsonData = parseJSONResponse(latestContainer);
        if (jsonData?.rows?.length > 0) {
          console.log(`📊 Found JSON response for ${logIdentifier} before refresh`);
          const responseHash = (latestContainer.innerText || "").trim().substring(0, 500);
          if (responseHash === lastSavedTableHash) {
            console.log(`⚠️ JSON data already saved for ${logIdentifier}, skipping duplicate`);
            return;
          }
          lastSavedTableHash = responseHash;
          await saveStructuredCityData(logIdentifier, jsonData, latestContainer.innerHTML);
          console.log(`✅ Saved ${jsonData.rows.length} rows from JSON for ${logIdentifier} before refresh`);
          return;
        }
        console.log(`⚠️ No table or JSON found in response for ${logIdentifier}, nothing to save`);
        return;
      }

      // Check if the table has any data rows
      const dataRowCount = targetTable.querySelectorAll("tr:not(.table-header)").length;
      const tableContent = (targetTable.innerText || "").trim();

      if (dataRowCount < 1 || tableContent.length < 50) {
        console.log(`⚠️ Table is empty or too small for ${logIdentifier}, nothing to save`);
        return;
      }

      // Parse and save the available data
      const structured = parseResultTable(targetTable);
      if (structured?.rows?.length > 0) {
        // Check for duplicate to avoid double-saving
        const tableHash = tableContent.substring(0, 500);
        if (tableHash === lastSavedTableHash) {
          console.log(`⚠️ Data already saved for ${logIdentifier}, skipping duplicate`);
          return;
        }

        lastSavedTableHash = tableHash;
        await saveStructuredCityData(logIdentifier, structured, targetTable.outerHTML);
        console.log(`✅ Saved ${structured.rows.length} rows for ${logIdentifier} before refresh`);
      } else {
        console.log(`⚠️ Could not parse table data for ${logIdentifier}`);
      }
    } catch (error) {
      console.error(`❌ Error saving partial data for ${logIdentifier}:`, error);
    }
  }

  async function waitForResponseAndScrape(
    keywordInfo,
    baselineTablesCount = 0,
    baselineModelCount = 0
  ) {
    // FIX: Always fetch expectedOutputFormat fresh from storage to ensure correct value on resume
    const { expectedOutputFormat: storedFormat } = await chrome.storage.local.get(["expectedOutputFormat"]);
    expectedOutputFormat = storedFormat || "table";
    console.log(`📋 waitForResponseAndScrape: Using format "${expectedOutputFormat}"`);

    const isBatch = Array.isArray(keywordInfo);
    // FIX: Use getKeywordText to handle keyword objects properly
    const logIdentifier = isBatch
      ? `batch starting with "${getKeywordText(keywordInfo[0])}"`
      : `"${getKeywordText(keywordInfo)}"`;
    const inputForCopy = isBatch ? getKeywordText(keywordInfo[0]) : getKeywordText(keywordInfo);
    console.log(`Waiting for response for ${logIdentifier}...`);
    isWaitingForResponse = true;

    return new Promise((resolve, reject) => {
      const maxWaitTime = 300000; // 5 minutes (increased from 2 minutes)
      const minWaitBeforeNoTableError = 90000; // 90 seconds minimum before "No table" error
      const startTime = Date.now();
      let timeoutId,
        observer,
        fallbackIntervalId,
        checkCount = 0;
      const cleanup = () => {
        observer?.disconnect();
        clearTimeout(timeoutId);
        clearInterval(fallbackIntervalId);
        isWaitingForResponse = false;
        currentCompletionCheckFn = null;
      };

      const checkForCompletion = async () => {
        // FIX: Guard against concurrent calls to prevent duplicate saves
        if (isCurrentlyParsing) return false;
        if (!isCollecting) {
          cleanup();
          reject(new Error("Collection stopped by user"));
          return true;
        }
        if (isPreparingForRefresh) {
          // FIX: Try to save any partial data before aborting due to refresh
          await savePartialDataBeforeRefresh(logIdentifier, baselineModelCount);
          cleanup();
          resolve({ aborted: true, partial: true, reason: "refresh" });
          return true;
        }
        reportActivity();
        // FIX: Updated log message to reflect 2s interval
        if (++checkCount % 15 === 0)
          console.log(
            `Still waiting for ${logIdentifier} response... (${
              checkCount * 2
            }s elapsed)`
          );

        // FIX: Use fallback selectors for Run button (same as waitForUiReady)
        let runBtn = document.querySelector('button[aria-label="Run"]');
        if (!runBtn) {
          const runContent = document.querySelector(".run-button-content .label");
          if (runContent && runContent.textContent?.trim() === "Run")
            runBtn = runContent.closest("button");
        }
        if (!runBtn) runBtn = document.querySelector("button.run-button");

        const isRunDisabled =
          runBtn &&
          (runBtn.hasAttribute("disabled") ||
            runBtn.getAttribute("aria-disabled") === "true" ||
            runBtn.classList.contains("disabled"));
        const isStopState =
          runBtn &&
          (runBtn.textContent?.trim().toLowerCase().includes("stop") ||
            runBtn.classList.contains("stoppable"));

        // FIX: Add loading indicator check for more reliable completion detection
        const loadingIndicator = document.querySelector(
          ".loading-indicator.generating, .loading-indicator:not(.hidden), ms-loading-indicator"
        );
        const isStillGenerating = !!loadingIndicator;

        const modelContainers = document.querySelectorAll(
          '.model-prompt-container[data-turn-role="Model"]'
        );
        if (
          !modelContainers.length ||
          modelContainers.length <= baselineModelCount
        )
          return false;

        const latestContainer = modelContainers[modelContainers.length - 1];

        // FIX: Scroll container into view to force virtual scroll to render content
        // This prevents "No table" errors when content is virtualized
        latestContainer.scrollIntoView({ block: "center", behavior: "instant" });

        // FIX: Response is complete when not in stop state and not generating
        // The disabled state of Run button is unreliable - focus on generation state instead
        // Note: This runs AFTER we confirm a new model container exists (line 2964-2968)
        // Safeguard: If Run button found, check it's not in Stop state; if not found, rely on loading indicator
        const responseComplete = runBtn
          ? (!isStopState && !isStillGenerating)
          : !isStillGenerating;

        // FIX: Try multiple selectors for table - virtual scroll may nest content differently
        let targetTable = latestContainer.querySelector(".table-container table");
        if (!targetTable) {
          // Fallback: try finding table in turn-content which may be rendered separately
          const turnContent = latestContainer.querySelector(".turn-content");
          if (turnContent) {
            targetTable = turnContent.querySelector(".table-container table") ||
                          turnContent.querySelector("table");
          }
        }
        if (!targetTable) {
          // Last resort: find any table in the container
          targetTable = latestContainer.querySelector("table");
        }

        const handleInvalidFormat = (reason) => {
          console.warn(`⚠️ ${reason} for ${logIdentifier}`);
          isCurrentlyParsing = false;
          cleanup();

          // Format-aware retry logic with retry count
          if (retryInvalidFormat) {
            formatRetryCount++;
            if (formatRetryCount >= MAX_FORMAT_RETRIES) {
              formatRetryCount = 0; // Reset for next batch
              console.log(`⏭️ Skipping ${logIdentifier} after ${MAX_FORMAT_RETRIES} format retries`);
              resolve({ skipped: true, reason: `Format mismatch after ${MAX_FORMAT_RETRIES} retries` });
            } else {
              console.log(`🔄 Format retry ${formatRetryCount}/${MAX_FORMAT_RETRIES} for ${logIdentifier}`);
              reject(new Error(`InvalidFormat: ${reason} for ${logIdentifier}`));
            }
          } else {
            console.log(
              `⏭️ Skipping ${logIdentifier} - ${reason} (retry disabled)`
            );
            resolve({ skipped: true, reason });
          }
          return true;
        };

        // FIX: Only trigger format error after minimum wait time has elapsed
        // This prevents premature errors when AI is still generating
        const elapsedTime = Date.now() - startTime;

        // Check for rate limit error in response content FIRST (before checking format)
        // This catches 429 errors that might not show up in DOM error elements
        if (responseComplete && checkResponseForRateLimitError(latestContainer)) {
          console.log("🚦 Rate limit detected in response content for", logIdentifier);
          console.log("⏳ Waiting 3 seconds before switching...");
          isCurrentlyParsing = false;
          cleanup();
          await wait(3000); // Delay before triggering switch
          reject(new Error("RateLimitDetected: Rate limit error found in response"));
          return true;
        }

        // Also check DOM elements for rate limit errors
        if (responseComplete && checkForRateLimitError()) {
          console.log("🚦 Rate limit detected in DOM elements for", logIdentifier);
          console.log("⏳ Waiting 3 seconds before switching...");
          isCurrentlyParsing = false;
          cleanup();
          await wait(3000); // Delay before triggering switch
          reject(new Error("RateLimitDetected: Rate limit error found in DOM"));
          return true;
        }

        // Check if AI explicitly refused - skip immediately without waiting
        if (responseComplete && isAIRefusalResponse(latestContainer)) {
          console.warn(`⚠️ AI refused to generate content for ${logIdentifier} - skipping permanently`);
          const keywordToSkip = logIdentifier.split(" (")[0];
          if (!permanentlySkipped.includes(keywordToSkip)) {
            permanentlySkipped.push(keywordToSkip);
          }
          formatRetryCount = 0; // Reset on permanent skip
          isCurrentlyParsing = false;
          cleanup();
          resolve({ skipped: true, reason: "AI refused - keyword not applicable", permanent: true });
          return true;
        }

        // ========== FORMAT-BASED VALIDATION ==========
        if (responseComplete) {
          isCurrentlyParsing = true;
          await waitForQuietDOM(latestContainer, 500);

          // PARAGRAPH FORMAT: Accept any non-empty text
          if (expectedOutputFormat === "paragraph") {
            const paragraphResult = validateParagraphFormat(latestContainer);
            if (paragraphResult.valid) {
              const responseHash = paragraphResult.text.substring(0, 500);
              if (responseHash === lastSavedTableHash) {
                console.warn(`⚠️ Duplicate paragraph response for ${logIdentifier}, skipping`);
                isCurrentlyParsing = false;
                cleanup();
                await wait(300);
                resolve();
                return true;
              }
              lastSavedTableHash = responseHash;
              await saveParagraphData(logIdentifier, paragraphResult.text, latestContainer.innerHTML);
              console.log(`✅ Saved paragraph response for ${logIdentifier}`);
              formatRetryCount = 0; // Reset on success
              if (autoCopyResponse) await autoCopyAIResponse(inputForCopy);
              isCurrentlyParsing = false;
              cleanup();
              await wait(300);
              resolve();
              return true;
            }
            if (elapsedTime >= minWaitBeforeNoTableError) {
              return handleInvalidFormat("No paragraph content found");
            }
            isCurrentlyParsing = false;
            return false;
          }

          // JSON FORMAT: Accept valid parseable JSON
          if (expectedOutputFormat === "json") {
            const jsonResult = validateJSONFormat(latestContainer);
            if (jsonResult.valid) {
              const responseHash = JSON.stringify(jsonResult.data).substring(0, 500);
              if (responseHash === lastSavedTableHash) {
                console.warn(`⚠️ Duplicate JSON response for ${logIdentifier}, skipping`);
                isCurrentlyParsing = false;
                cleanup();
                await wait(300);
                resolve();
                return true;
              }
              lastSavedTableHash = responseHash;
              await saveJSONData(logIdentifier, jsonResult.data, latestContainer.innerHTML, jsonResult.rawJson);
              console.log(`✅ Saved JSON response for ${logIdentifier}`);
              formatRetryCount = 0; // Reset on success
              if (autoCopyResponse) await autoCopyAIResponse(inputForCopy);
              isCurrentlyParsing = false;
              cleanup();
              await wait(300);
              resolve();
              return true;
            }
            if (elapsedTime >= minWaitBeforeNoTableError) {
              return handleInvalidFormat("No valid JSON found in response");
            }
            isCurrentlyParsing = false;
            return false;
          }

          // TABLE FORMAT (default): Original table validation logic
          isCurrentlyParsing = false; // Reset for table checks below
        }

        // ========== TABLE FORMAT VALIDATION (existing logic) ==========
        if (responseComplete && !targetTable) {
          // Try parsing JSON response as fallback when no table found
          const jsonData = parseJSONResponse(latestContainer);
          if (jsonData?.rows?.length > 0) {
            console.log(`📊 Found JSON response instead of table for ${logIdentifier}`);
            isCurrentlyParsing = true;
            const responseHash = (latestContainer.innerText || "").trim().substring(0, 500);
            if (responseHash === lastSavedTableHash) {
              console.warn(`⚠️ Duplicate JSON response detected for ${logIdentifier}, skipping save`);
              isCurrentlyParsing = false;
              cleanup();
              await wait(300);
              resolve();
              return true;
            }
            lastSavedTableHash = responseHash;
            await saveStructuredCityData(logIdentifier, jsonData, latestContainer.innerHTML);
            console.log(`✅ Scraped ${jsonData.rows.length} rows from JSON for ${logIdentifier}`);
            formatRetryCount = 0; // Reset on success
            if (autoCopyResponse) await autoCopyAIResponse(inputForCopy);
            isCurrentlyParsing = false;
            cleanup();
            await wait(300);
            resolve();
            return true;
          }

          if (elapsedTime < minWaitBeforeNoTableError) {
            // Not enough time elapsed, keep waiting
            if (checkCount % 15 === 0)
              console.log(
                `⏳ Response complete but no table/JSON yet, waiting... (${Math.round(
                  elapsedTime / 1000
                )}s / ${minWaitBeforeNoTableError / 1000}s min)`
              );
            return false;
          }
          return handleInvalidFormat("No table or JSON in response");
        }

        if (!targetTable) return false;
        const dataRowCount = targetTable.querySelectorAll(
          "tr:not(.table-header)"
        ).length;

        // FIX: Also apply minimum wait time to "Empty table" error
        if (
          responseComplete &&
          (dataRowCount < 1 || (targetTable.innerText || "").trim().length < 50)
        ) {
          if (elapsedTime < minWaitBeforeNoTableError) {
            if (checkCount % 15 === 0)
              console.log(
                `⏳ Table appears empty, waiting for content... (${Math.round(
                  elapsedTime / 1000
                )}s / ${minWaitBeforeNoTableError / 1000}s min)`
              );
            return false;
          }
          return handleInvalidFormat("Empty table");
        }
        if (dataRowCount < 1 || (targetTable.innerText || "").trim().length < 5)
          return false;

        if (responseComplete) {
          isCurrentlyParsing = true;
          await waitForQuietDOM(latestContainer, 500);
          const structured = parseResultTable(targetTable);
          if (structured?.rows.length > 0) {
            // FIX: Check for duplicate table content to prevent saving same data twice
            const tableHash = (targetTable.innerText || "")
              .trim()
              .substring(0, 500);
            if (tableHash === lastSavedTableHash) {
              console.warn(
                `⚠️ Duplicate table detected for ${logIdentifier}, skipping save`
              );
              isCurrentlyParsing = false;
              cleanup();
              await wait(300);
              resolve();
              return true;
            }
            lastSavedTableHash = tableHash;
            await saveStructuredCityData(
              logIdentifier,
              structured,
              targetTable.outerHTML
            );
            console.log(
              `✅ Scraped ${structured.rows.length} rows for ${logIdentifier}`
            );
            formatRetryCount = 0; // Reset on success
            if (autoCopyResponse) await autoCopyAIResponse(inputForCopy);
            isCurrentlyParsing = false;
            cleanup();
            await wait(300);
            resolve();
            return true;
          }
          return handleInvalidFormat("Could not parse table rows");
        }
        return false;
      };

      currentCompletionCheckFn = checkForCompletion;
      const observerTarget =
        document.querySelector("ms-chat-session, .chat-container") ||
        document.body;
      observer = new MutationObserver((mutations) => {
        if (
          mutations.some((m) =>
            ["disabled", "aria-disabled", "class"].includes(m.attributeName)
          )
        )
          checkForCompletion();
      });
      observer.observe(observerTarget, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "class"],
      });
      // FIX: Reduced fallback interval from 5000ms to 2000ms for faster response detection
      fallbackIntervalId = setInterval(async () => {
        if (isPreparingForRefresh) {
          // FIX: Try to save any partial data before aborting due to refresh
          await savePartialDataBeforeRefresh(logIdentifier, baselineModelCount);
          cleanup();
          resolve({ aborted: true, partial: true, reason: "refresh" });
          return;
        }
        await checkForCompletion();
      }, 2000);
      timeoutId = setTimeout(() => {
        cleanup();
        console.warn(`⚠️ No response for ${logIdentifier} after 5 minutes`);
        reject(new Error(`Timeout waiting for response for ${logIdentifier}`));
      }, maxWaitTime);
      checkForCompletion();
    });
  }

  async function autoCopyAIResponse(city) {
    if (!isCollecting) return;
    try {
      const optionsButton = document.querySelector(
        'ms-chat-turn-options button[aria-label="Open options"]'
      );
      if (!optionsButton) {
        console.warn("Options button not found for auto-copy");
        return;
      }
      optionsButton.click();
      await wait(500);
      const copyButton = [
        ...document.querySelectorAll("button[mat-menu-item]"),
      ].find((btn) => btn.textContent.includes("Copy as text"));
      if (!copyButton) {
        console.warn("Copy as text button not found");
        return;
      }
      copyButton.click();
      await wait(300);
      const copiedText = await navigator.clipboard.readText();
      console.log(
        `✅ Auto-copied response for ${city} (${copiedText.length} chars)`
      );
    } catch (error) {
      console.error("Error auto-copying AI response:", error);
    }
  }

  // Detect when AI refuses to generate a table (e.g., "I cannot generate a valid table for this request")
  function isAIRefusalResponse(container) {
    const responseText = (container?.innerText || "").toLowerCase();
    const refusalPatterns = [
      "cannot generate a valid table",
      "cannot fulfill this request",
      "i am programmed to",
      "do not typically generate",
      "cannot provide",
      "unable to generate",
      "cannot complete this request",
      "i'm not able to",
      "does not have",
      "no valid table",
      "therefore, i cannot",
      "cannot generate a table",
      "i cannot generate",
      "not able to generate",
      "cannot produce a table",
      "cannot create a table",
    ];
    return refusalPatterns.some((pattern) => responseText.includes(pattern));
  }

  /**
   * Validate paragraph/plain text format
   * @param {Element} container - The response container element
   * @returns {Object} - { valid: boolean, text?: string }
   */
  function validateParagraphFormat(container) {
    // Try to get just the response content, excluding the "Model" header
    // Use specific selectors that target only the actual response text, not the author label
    // Priority: ms-prompt-chunk (AI Studio's actual content), then ms-text-chunk, then ms-cmark-node
    const responseContent = container.querySelector(
      'ms-prompt-chunk, ms-text-chunk, ms-cmark-node, ' +
      '.model-response-text, .response-content, .markdown-content'
    );

    let text = "";
    if (responseContent) {
      text = (responseContent.innerText || "").trim();
    } else {
      // Fallback to container text, but try to remove the "Model" prefix
      text = (container?.innerText || "").trim();
    }

    // Always remove "Model" prefix if it appears at the start (common in AI Studio)
    // This handles cases where the author-label element's text gets included
    if (text.startsWith("Model\n") || text.startsWith("Model ")) {
      text = text.replace(/^Model[\s\n]+/, "");
    }

    // Any non-empty text is valid for paragraph format
    if (text.length > 0) {
      return { valid: true, text: text };
    }
    return { valid: false };
  }

  /**
   * Validate JSON format - look for parseable JSON in response
   * @param {Element} container - The response container element
   * @returns {Object} - { valid: boolean, data?: any }
   */
  function validateJSONFormat(container) {
    // Look for JSON in code blocks first
    const codeBlock = container.querySelector("pre code, .code-block");
    let jsonText = codeBlock?.textContent?.trim();

    if (!jsonText) {
      // Try to find JSON pattern in the full text
      const responseText = (container?.innerText || "").trim();
      const jsonMatch = responseText.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
      if (jsonMatch) jsonText = jsonMatch[1];
    }

    if (!jsonText) return { valid: false };

    try {
      const parsed = JSON.parse(jsonText);
      // Return both parsed data and raw JSON string to preserve key order
      return { valid: true, data: parsed, rawJson: jsonText };
    } catch {
      return { valid: false };
    }
  }

  function parseResultTable(tableEl) {
    try {
      const headerRow = tableEl.querySelector("tr.table-header");
      if (!headerRow) {
        console.warn("No header row found");
        return null;
      }
      const getCellText = (cell) =>
        cell?.querySelector("ms-cmark-node span")?.textContent.trim() ||
        cell?.textContent.trim() ||
        "";
      const headers = [...headerRow.querySelectorAll("td")].map(getCellText);
      if (!headers.length) {
        console.warn("No headers found");
        return null;
      }

      const allRows = [...tableEl.querySelectorAll("tr")];
      const dataRows = allRows
        .slice(allRows.indexOf(headerRow) + 1)
        .filter((r) => r.querySelectorAll("td").length > 0);
      if (!dataRows.length) {
        console.warn("No data rows found");
        return null;
      }

      // Dynamic column parsing - use actual header names from table
      const rows = dataRows
        .map((row) => {
          const cells = [...row.querySelectorAll("td")];
          if (cells.length < headers.length) return null;
          const rowData = {};
          // Map each cell to col1, col2, col3, etc. for dynamic export
          cells.forEach((cell, i) => {
            // Check if cell contains a link and extract URL if needed
            const anchor = cell.querySelector("a[href]");
            let cellValue;
            if (anchor) {
              cellValue = anchor.textContent.trim().startsWith("http")
                ? anchor.textContent.trim()
                : anchor.href;
            } else {
              cellValue = getCellText(cell);
            }
            rowData[`col${i + 1}`] = cellValue;
          });
          return rowData;
        })
        .filter(Boolean);

      console.log(
        `Parsed ${rows.length} rows from ${headers.length}-column table`
      );
      return { headers, rows };
    } catch (e) {
      console.error("Failed to parse result table:", e);
      return null;
    }
  }

  // FIX: Parse JSON response when AI Studio returns structured output (JSON mode)
  function parseJSONResponse(container) {
    try {
      // Look for JSON content in code blocks or plain text
      const codeBlock = container.querySelector("pre code, .code-block, ms-code-block");
      let jsonText = codeBlock?.textContent?.trim();

      // If no code block, try to find JSON in the response text
      if (!jsonText) {
        const responseText = container.innerText || "";
        // Look for JSON array or object patterns
        const jsonMatch = responseText.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
        if (jsonMatch) {
          jsonText = jsonMatch[1];
        }
      }

      if (!jsonText) {
        // Note: This is often called as a fallback when no table is found, so don't log errors
        // The calling code will handle the case when both table and JSON are not found
        return null;
      }

      // Clean up the JSON text (remove markdown code fences if present)
      jsonText = jsonText.replace(/^```json?\s*/i, "").replace(/\s*```$/i, "").trim();

      // Parse the JSON
      let parsed;
      try {
        parsed = JSON.parse(jsonText);
      } catch (parseErr) {
        console.warn("JSON parse error:", parseErr.message);
        return null;
      }

      // Convert to array if single object
      if (!Array.isArray(parsed)) {
        parsed = [parsed];
      }

      if (parsed.length === 0) {
        console.log("Empty JSON array");
        return null;
      }

      // Extract headers from first object keys
      const headers = Object.keys(parsed[0]);

      // Map JSON objects to row format - dynamic columns only
      const rows = parsed.map(obj => {
        const rowData = {};
        // Store all columns dynamically as col1, col2, col3, etc.
        headers.forEach((h, i) => {
          rowData[`col${i + 1}`] = String(obj[h] || "");
        });
        return rowData;
      }).filter(row => Object.values(row).some(v => v && v.trim()));

      if (rows.length === 0) {
        console.log("No valid rows in JSON data");
        return null;
      }

      console.log(`📊 Parsed ${rows.length} rows from JSON response`);
      return { headers, rows, isJSON: true };
    } catch (e) {
      console.error("Failed to parse JSON response:", e);
      return null;
    }
  }

  async function saveStructuredCityData(city, structured, rawHtml) {
    try {
      const { cityData = [] } = await chrome.storage.local.get(["cityData"]);
      const previousCount = cityData.length;
      const timestamp = new Date().toISOString();
      // FIX: Include rangeStartRow offset to show correct Excel row number
      const rowOffset = (rangeStartRow || 1) - 1;
      const actualRowNumber = rowOffset + currentIndex + 1;
      if (structured?.headers?.length)
        await chrome.storage.local.set({ columnHeaders: structured.headers });
      if (structured?.rows) {
        structured.rows.forEach((row) => {
          const dataEntry = {
            rowNumber: actualRowNumber,
            timestamp,
            format: "table-row",
          };
          // Dynamic column saving - copy all col1, col2, col3, etc. fields
          Object.keys(row).forEach((key) => {
            if (key.startsWith("col")) {
              dataEntry[key] = row[key] || "";
            }
          });
          cityData.push(dataEntry);
        });
      }
      await chrome.storage.local.set({ cityData });
      await checkStorageQuota();
      // FIX: Enhanced logging to debug duplicate save issues
      console.log(
        `💾 Saved ${
          structured?.rows?.length || 0
        } rows for "${city}" | Total: ${previousCount} → ${
          cityData.length
        } rows`
      );
    } catch (error) {
      console.error("Error saving structured city data:", error);
      if (error.message?.includes("QUOTA")) await handleQuotaExceeded();
    }
  }

  /**
   * Save paragraph/plain text format data
   * @param {string} identifier - The keyword/city identifier
   * @param {string} text - The paragraph text content
   * @param {string} rawHtml - The raw HTML of the response
   */
  async function saveParagraphData(identifier, text, rawHtml) {
    try {
      const { cityData = [] } = await chrome.storage.local.get(["cityData"]);
      const previousCount = cityData.length;
      const timestamp = new Date().toISOString();
      const rowOffset = (rangeStartRow || 1) - 1;
      const actualRowNumber = rowOffset + currentIndex + 1;

      const dataEntry = {
        rowNumber: actualRowNumber,
        timestamp,
        format: "paragraph",
        keyword: identifier.split(" (")[0], // Extract keyword from "keyword (iteration X)"
        text: text,
        rawHtml: rawHtml,
      };
      cityData.push(dataEntry);

      await chrome.storage.local.set({ cityData });
      await checkStorageQuota();
      console.log(
        `💾 Saved paragraph for "${identifier}" | Total: ${previousCount} → ${cityData.length} entries`
      );
    } catch (error) {
      console.error("Error saving paragraph data:", error);
      if (error.message?.includes("QUOTA")) await handleQuotaExceeded();
    }
  }

  /**
   * Save JSON format data
   * @param {string} identifier - The keyword/city identifier
   * @param {any} data - The parsed JSON data
   * @param {string} rawHtml - The raw HTML of the response
   */
  async function saveJSONData(identifier, data, rawHtml, rawJson) {
    try {
      const { cityData = [] } = await chrome.storage.local.get(["cityData"]);
      const previousCount = cityData.length;
      const timestamp = new Date().toISOString();
      const rowOffset = (rangeStartRow || 1) - 1;
      const actualRowNumber = rowOffset + currentIndex + 1;

      const dataEntry = {
        rowNumber: actualRowNumber,
        timestamp,
        format: "json",
        keyword: identifier.split(" (")[0], // Extract keyword from "keyword (iteration X)"
        // Store raw JSON string to preserve key order, fallback to stringified data
        data: rawJson || JSON.stringify(data),
        rawHtml: rawHtml,
      };
      cityData.push(dataEntry);

      await chrome.storage.local.set({ cityData });
      await checkStorageQuota();
      console.log(
        `💾 Saved JSON for "${identifier}" | Total: ${previousCount} → ${cityData.length} entries`
      );
    } catch (error) {
      console.error("Error saving JSON data:", error);
      if (error.message?.includes("QUOTA")) await handleQuotaExceeded();
    }
  }

  async function checkStorageQuota() {
    try {
      const { cityData = [] } = await chrome.storage.local.get(["cityData"]);
      if (JSON.stringify(cityData).length > 10 * 1024 * 1024 * 0.8) {
        console.warn("Storage approaching limit. Triggering auto-download...");
        await autoDownloadAndClear(cityData);
      }
    } catch (error) {
      console.error("Error checking storage quota:", error);
    }
  }

  async function autoDownloadAndClear(cityData) {
    try {
      chrome.runtime.sendMessage({
        action: "autoDownload",
        data: cityData,
        count: cityData.length,
      });
      await wait(2000);
      await chrome.storage.local.set({
        lastAutoDownload: {
          timestamp: new Date().toISOString(),
          count: cityData.length,
          lastCity: cityData[cityData.length - 1]?.inputCountry || "",
        },
      });
      console.log(
        `Auto-downloaded ${cityData.length} rows and cleared storage`
      );
    } catch (error) {
      console.error("Error in auto-download:", error);
    }
  }

  async function checkAndDownloadForDuplicateInput(currentCity) {
    try {
      const {
        inputCounts = {},
        processedInputs = {},
        cityData: allCityData = [],
      } = await chrome.storage.local.get([
        "inputCounts",
        "processedInputs",
        "cityData",
      ]);
      processedInputs[currentCity] = (processedInputs[currentCity] || 0) + 1;
      await chrome.storage.local.set({ processedInputs });
      if (
        inputCounts[currentCity] >= 1 &&
        processedInputs[currentCity] === inputCounts[currentCity]
      ) {
        const inputData = allCityData.filter(
          (item) =>
            item.inputCountry === currentCity || item.city === currentCity
        );
        const successfulRows = inputData.filter(
          (item) => item.format === "table-row"
        );
        if (successfulRows.length >= 1) {
          completedInputs.add(currentCity);
          await chrome.storage.local.set({
            completedInputs: Array.from(completedInputs),
          });
          if (inputData.length)
            chrome.runtime.sendMessage({
              action: "autoDownloadForInput",
              data: inputData,
              inputName: currentCity,
              count: inputData.length,
            });
          console.log(
            `Input "${currentCity}": ${successfulRows.length} rows completed`
          );
        }
      }
    } catch (error) {
      console.error("Error checking for duplicate input:", error);
    }
  }

  // ==========================================
  // UI UPDATES & ACTIVITY REPORTING
  // ==========================================
  async function updateStatus(message) {
    const { collectionState = {} } = await chrome.storage.local.get(
      "collectionState"
    );
    // Exclude cityList and originalCityList from spread to avoid quota exceeded
    const { cityList: _, originalCityList: __, ...safeState } = collectionState;
    await chrome.storage.local.set({
      lastStatus: message,
      collectionState: {
        ...safeState,
        isCollecting,
        currentStatus: message,
      },
    });
    chrome.runtime.sendMessage({ action: "updateStatus", message });
  }

  async function updateProgress(current, total, currentCity) {
    try {
      const { collectionState = {} } = await chrome.storage.local.get(
        "collectionState"
      );
      // Exclude cityList and originalCityList from spread to avoid quota exceeded
      const { cityList: _, originalCityList: __, ...safeState } = collectionState;
      await chrome.storage.local.set({
        collectionState: {
          ...safeState,
          currentCity,
          currentIndex: current,
          totalCities: total,
          isCollecting,
          isLoopCollection,
          loopIteration,
          // cityList and originalCityList removed - stay in memory only to avoid quota exceeded
          incompleteCountries,
          failedInputs,
          isRetryingFailedInput,
          inputsProcessedInThisTab,
        },
        progressData: {
          current,
          total,
          currentCity,
          isLoopCollection,
          loopIteration,
        },
      });
      console.log(`📊 Progress updated: ${current}/${total}`);
      chrome.runtime.sendMessage({
        action: "updateProgress",
        current,
        total,
        currentCity,
        isLoopCollection,
        loopIteration,
      });
    } catch (error) {
      console.error("❌ Error in updateProgress:", error);
    }
  }

  async function clearProgressData() {
    completedInputs.clear();
    await chrome.storage.local.set({
      collectionState: null,
      cityData: [],
      lastStatus: "Progress cleared",
      lastAutoDownload: null,
      inputCounts: {},
      processedInputs: {},
      completedInputs: [],
      failedInputs: [],
      isRetryingFailedInput: false,
      currentKeywordIndex: 0,
      progressData: null,
    });
    chrome.runtime.sendMessage({ action: "progressCleared" });
  }

  async function reportActivity() {
    const now = Date.now();
    if (now - lastActivityReportTime < 10000) return;
    lastActivityReportTime = now;
    try {
      await chrome.runtime.sendMessage({
        action: "tabActivity",
        isWaiting: isWaitingForResponse,
        isProcessing,
      });
    } catch {}
  }

  window.addEventListener("heartbeat-force-check", async () => {
    if (
      isWaitingForResponse &&
      isCollecting &&
      typeof currentCompletionCheckFn === "function"
    ) {
      console.log("💓 Heartbeat force-check received");
      try {
        await currentCompletionCheckFn();
      } catch (e) {
        console.warn("Force check error:", e);
      }
    }
  });

  function waitForQuietDOM(node, quietMs = 1000) {
    return new Promise((resolve) => {
      let tid;
      const done = () => {
        ob.disconnect();
        resolve(true);
      };
      const ob = new MutationObserver(() => {
        clearTimeout(tid);
        tid = setTimeout(done, quietMs);
      });
      try {
        ob.observe(node, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        tid = setTimeout(done, quietMs);
      } catch {
        resolve(true);
      }
    });
  }
  // ==========================================
  // REFRESH & ERROR HANDLING
  // ==========================================
  async function waitForUiReady(timeoutMs = 6000) {
    const start = Date.now();
    const readyNow = () => {
      const textareaSelectors = [
        "textarea.textarea",
        'textarea[aria-label*="Type"]',
        'textarea[placeholder*="prompt" i]',
        "ms-autosize-textarea textarea",
      ];
      const textarea = textareaSelectors
        .map((s) => {
          try {
            return document.querySelector(s);
          } catch {
            return null;
          }
        })
        .find(Boolean);
      let runButton = document.querySelector('button[aria-label="Run"]');
      if (!runButton) {
        const runContent = document.querySelector(".run-button-content .label");
        if (runContent && runContent.textContent?.trim() === "Run")
          runButton = runContent.closest("button");
      }
      if (!runButton) runButton = document.querySelector("button.run-button");
      return !!(textarea && runButton);
    };
    if (readyNow()) return;
    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (readyNow()) {
          observer.disconnect();
          resolve();
        }
      });
      try {
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
        });
      } catch {
        resolve();
      }
      const ticker = setInterval(() => {
        if (readyNow() || Date.now() - start > timeoutMs) {
          clearInterval(ticker);
          observer.disconnect();
          resolve();
        }
      }, 100);
    });
  }

  // FIX: Last-resort function to save any visible data before refresh timeout
  // Used when waitForSafeRefreshPoint times out but we still want to preserve any available data
  async function saveAnyVisibleDataBeforeRefresh() {
    try {
      console.log("🔄 Last-resort: Attempting to save any visible data before refresh timeout...");

      const modelContainers = document.querySelectorAll(
        '.model-prompt-container[data-turn-role="Model"]'
      );

      if (!modelContainers.length) {
        console.log("⚠️ No model responses found, nothing to save");
        return;
      }

      // Get the latest model response
      const latestContainer = modelContainers[modelContainers.length - 1];

      // FIX: Scroll container into view to force virtual scroll to render content
      latestContainer.scrollIntoView({ block: "center", behavior: "instant" });

      // FIX: Try multiple selectors for table
      let targetTable = latestContainer.querySelector(".table-container table");
      if (!targetTable) {
        const turnContent = latestContainer.querySelector(".turn-content");
        if (turnContent) {
          targetTable = turnContent.querySelector(".table-container table") ||
                        turnContent.querySelector("table");
        }
      }
      if (!targetTable) {
        targetTable = latestContainer.querySelector("table");
      }

      if (!targetTable) {
        // FIX: Try JSON parsing when no table found (for AI Studio structured output mode)
        const jsonData = parseJSONResponse(latestContainer);
        if (jsonData?.rows?.length > 0) {
          const currentCity = getKeywordText(cityList[currentIndex]) || "unknown";
          const logIdentifier = `"${currentCity}"`;
          console.log(`📊 Found JSON response for ${logIdentifier} in last-resort save`);
          const responseHash = (latestContainer.innerText || "").trim().substring(0, 500);
          if (responseHash === lastSavedTableHash) {
            console.log("⚠️ JSON data already saved, skipping duplicate");
            return;
          }
          lastSavedTableHash = responseHash;
          await saveStructuredCityData(logIdentifier, jsonData, latestContainer.innerHTML);
          console.log(`✅ Last-resort save: ${jsonData.rows.length} rows from JSON for ${logIdentifier}`);
          return;
        }
        console.log("⚠️ No table or JSON found in latest response, nothing to save");
        return;
      }

      // Check if the table has any data rows
      const dataRowCount = targetTable.querySelectorAll("tr:not(.table-header)").length;
      const tableContent = (targetTable.innerText || "").trim();

      if (dataRowCount < 1 || tableContent.length < 50) {
        console.log("⚠️ Table is empty or too small, nothing to save");
        return;
      }

      // Parse and save the available data
      const structured = parseResultTable(targetTable);
      if (structured?.rows?.length > 0) {
        // Check for duplicate to avoid double-saving
        const tableHash = tableContent.substring(0, 500);
        if (tableHash === lastSavedTableHash) {
          console.log("⚠️ Data already saved, skipping duplicate");
          return;
        }

        // Try to identify the current keyword/city being processed
        const currentCity = getKeywordText(cityList[currentIndex]) || "unknown";
        const logIdentifier = `"${currentCity}"`;

        lastSavedTableHash = tableHash;
        await saveStructuredCityData(logIdentifier, structured, targetTable.outerHTML);
        console.log(`✅ Last-resort save: ${structured.rows.length} rows for ${logIdentifier} before refresh`);
      } else {
        console.log("⚠️ Could not parse table data");
      }
    } catch (error) {
      console.error("❌ Error in last-resort save before refresh:", error);
    }
  }

  async function waitForSafeRefreshPoint() {
    console.log("Waiting for safe refresh point...");
    const MAX_TOTAL_WAIT = 30000,
      startTime = Date.now();
    const getElapsed = () => Date.now() - startTime,
      getRemainingTime = () => Math.max(0, MAX_TOTAL_WAIT - getElapsed());

    while (isProcessing && getRemainingTime() > 0) await simpleWait(100);
    if (isProcessing)
      console.warn(
        "⚠️ Force-aborting: processing still in progress after timeout"
      );

    while (isWaitingForResponse && getRemainingTime() > 0) {
      if (getElapsed() % 5000 < 100)
        console.log(
          `⏳ Waiting for AI response to abort... (${Math.floor(
            getElapsed() / 1000
          )}s elapsed, ${Math.floor(getRemainingTime() / 1000)}s remaining)`
        );
      await simpleWait(100);
    }
    if (isWaitingForResponse) {
      console.warn(
        "⚠️ Force-aborting: AI response wait still in progress after timeout"
      );
      // FIX: Last-resort attempt to save any visible data before force-abort
      await saveAnyVisibleDataBeforeRefresh();
    }

    while (isCurrentlyParsing && getRemainingTime() > 0) await simpleWait(100);
    if (isCurrentlyParsing)
      console.warn(
        "⚠️ Force-aborting: parsing still in progress after timeout"
      );
    console.log(
      `✅ Safe refresh point reached (took ${Math.floor(getElapsed() / 1000)}s)`
    );
  }

  async function saveRefreshState() {
    console.log("Saving refresh state...");
    const refreshStateData = {
      needsResumeAfterRefresh: true,
      refreshTimestamp: Date.now(),
      isCollecting,
      currentIndex,
      // cityList and originalCityList removed - stay in memory only to avoid quota exceeded
      completedInputs: Array.from(completedInputs),
      failedInputs,
      isLoopCollection,
      loopIteration,
      incompleteCountries,
      inputsProcessedInThisTab,
      profileIndex,
      assignedStartIndex,
      assignedEndIndex,
      citiesInCurrentBatch,
      dynamicBatchSize,
      KEYWORD_BATCH_SIZE,
      KEYWORD_BATCH_SIZE_LOCKED,
      keywordBatchSize: KEYWORD_BATCH_SIZE,
      selectedPrompt: CURRENT_PROMPT_KEY,
      selectedModel: CURRENT_MODEL_NAME,
      lastSuccessfulIndex, // FIX: Save lastSuccessfulIndex for resume verification
      rangeStartRow, // FIX: Save rangeStartRow for correct row number display after refresh
    };

    await chrome.storage.local.set({ refreshState: refreshStateData });
    console.log("Refresh state saved");
    isPreparingForRefresh = false;
  }

  async function checkForResumeAfterRefresh() {
    try {
      const result = await chrome.storage.local.get(["refreshState"]);
      const state = result.refreshState;

      if (state?.needsResumeAfterRefresh) {
        console.log("🔄 Resuming after refresh...");
        isCollecting = state.isCollecting;
        currentIndex = state.currentIndex;
        // Keywords no longer stored to avoid quota exceeded - only restore if in-memory is empty
        if (!cityList.length) {
          cityList = state.cityList || [];
        }
        if (!originalCityList.length) {
          originalCityList = state.originalCityList || [];
        }
        completedInputs = new Set(state.completedInputs || []);
        failedInputs = state.failedInputs || [];
        permanentlySkipped = state.permanentlySkipped || [];
        isLoopCollection = state.isLoopCollection || false;
        loopIteration = state.loopIteration || 0;
        incompleteCountries = state.incompleteCountries || [];
        inputsProcessedInThisTab = state.inputsProcessedInThisTab || 0;
        profileIndex = state.profileIndex || 0;
        assignedStartIndex = state.assignedStartIndex || 0;
        assignedEndIndex = state.assignedEndIndex || 0;
        // FIX: Restore rangeStartRow for correct row number display after refresh
        rangeStartRow = state.rangeStartRow || null;
        // FIX: Restore citiesInCurrentBatch from state instead of resetting to 0
        citiesInCurrentBatch = state.citiesInCurrentBatch || 0;
        // FIX: Restore and verify lastSuccessfulIndex to ensure we don't skip unconfirmed batches
        if (state.lastSuccessfulIndex !== undefined) {
          lastSuccessfulIndex = state.lastSuccessfulIndex;
          if (
            currentIndex > 0 &&
            lastSuccessfulIndex >= 0 &&
            currentIndex > lastSuccessfulIndex + 1
          ) {
            console.warn(
              `⚠️ Resume verification (refresh): currentIndex (${currentIndex}) > lastSuccessfulIndex+1 (${
                lastSuccessfulIndex + 1
              })`
            );
            console.log(
              `🔄 Rolling back to ${
                lastSuccessfulIndex + 1
              } to re-process unconfirmed batch`
            );
            currentIndex = lastSuccessfulIndex + 1;
          }
        } else {
          lastSuccessfulIndex = currentIndex > 0 ? currentIndex - 1 : -1;
        }
        // FIX: Always use current promptsPerChat setting, not saved state (user may have changed it)
        const currentSettings = await chrome.storage.local.get([
          "promptsPerChat",
          "keywordBatchSize",
          "expectedOutputFormat",
        ]);
        dynamicBatchSize = currentSettings.promptsPerChat || DEFAULT_PROMPTS_PER_CHAT;
        // FIX: Restore expectedOutputFormat to prevent wrong uniqueness instruction on resume
        expectedOutputFormat = currentSettings.expectedOutputFormat || "table";
        console.log(`📋 Restored expected output format: ${expectedOutputFormat}`);
        CURRENT_PROMPT_KEY =
          state.selectedPrompt || "iftar_sehri_ultra_high_volume";
        CURRENT_MODEL_NAME = state.selectedModel || "gemini-2.5-pro";

        const storedKeywordBatch = currentSettings.keywordBatchSize;
        KEYWORD_BATCH_SIZE = Math.max(
          1,
          parseInt(
            state.KEYWORD_BATCH_SIZE ??
              state.keywordBatchSize ??
              storedKeywordBatch,
            10
          ) || 5
        );
        KEYWORD_BATCH_SIZE_LOCKED = true;
        await chrome.storage.local.set({
          keywordBatchSize: KEYWORD_BATCH_SIZE,
        });

        console.log(
          `✅ State restored: currentIndex=${currentIndex}, cityList.length=${cityList.length}, isCollecting=${isCollecting}, KEYWORD_BATCH_SIZE=${KEYWORD_BATCH_SIZE}, locked=${KEYWORD_BATCH_SIZE_LOCKED}`
        );

        await chrome.storage.local.remove(["refreshState", "collectionState"]);
        console.log(`🗑️ Cleared refreshState and old collectionState`);

        if (
          isCollecting &&
          cityList.length > 0 &&
          currentIndex < cityList.length
        ) {
          console.log(
            `▶️ Resuming collection from index ${currentIndex}/${cityList.length}...`
          );
          await updateStatus("Resumed after refresh...");
          await chrome.storage.local.set({ isRunning: true });
          await waitForUiReady(6000);
          await disableGoogleSearchGrounding();
          if (CURRENT_MODEL_NAME) {
            await updateStatus(`Re-selecting model: ${CURRENT_MODEL_NAME}...`);
            await selectModel(CURRENT_MODEL_NAME);
          }
          if (await isSystemInstructionsEmpty())
            await setSystemInstructions(CURRENT_PROMPT_KEY);
          await saveCollectionState();
          console.log("🚀 Calling processNextCity() to continue...");
          await processNextCity();
        } else {
          console.log(
            "⏹️ No collection to resume (isCollecting=" +
              isCollecting +
              ", currentIndex=" +
              currentIndex +
              ", cityList.length=" +
              cityList.length +
              ")"
          );
          await chrome.storage.local.set({
            isRunning: false,
            collectionState: null,
          });
        }
      } else {
        console.log("ℹ️ No pending refresh state found");
      }
    } catch (error) {
      console.error("❌ Error checking for resume after refresh:", error);
      await chrome.storage.local.set({
        isRunning: false,
        refreshState: null,
        collectionState: null,
      });
    }
  }

  const cleanupBeforeRefresh = () => {
    console.log("🧹 Cleaning up monitors...");
    [errorPageMonitor, driveNudgeMonitor].forEach((m) => m.stop());
    stopRateLimitMonitor();
    stopProcessingErrorSkipMonitor();
    stopProcessingWatchdog();
    stopInternalErrorRecoveryMonitor();
    console.log("✅ All monitors cleaned up");
  };

  function detectErrorPage() {
    try {
      const errorElements = [
        document.querySelector("div#main-message h1 span"),
        document.querySelector("#main-frame-error"),
        document.querySelector('[jscontent="errorCode"]'),
        document.querySelector(".error-code"),
      ].filter(Boolean);
      const errorPatterns = [
        "ERR_TOO_MANY_REDIRECTS",
        "ERR_CONNECTION_REFUSED",
        "ERR_CONNECTION_RESET",
        "ERR_NETWORK_CHANGED",
        "ERR_TIMED_OUT",
        "ERR_CONNECTION_TIMED_OUT",
        "ERR_TUNNEL_CONNECTION_FAILED",
        "ERR_PROXY_CONNECTION_FAILED",
        "ERR_INTERNET_DISCONNECTED",
        "ERR_NAME_NOT_RESOLVED",
        "ERR_ADDRESS_UNREACHABLE",
        "This page isn't working",
        "redirected you too many times",
        "Try deleting the cookies",
        "HTTP ERROR",
      ];
      for (const element of errorElements) {
        const text = element.textContent || "";
        for (const pattern of errorPatterns) {
          if (text.includes(pattern)) {
            console.log(`🚨 Error page detected: ${pattern}`);
            return true;
          }
        }
      }
      const title = document.title.toLowerCase();
      if (
        title.includes("error") ||
        title.includes("redirected") ||
        title.includes("not found")
      ) {
        console.log(`🚨 Error detected in page title: ${document.title}`);
        return true;
      }
      if (
        /HTTP (ERROR )?(4\d{2}|5\d{2})/i.test(document.body?.textContent || "")
      ) {
        console.log("🚨 HTTP error status code detected in page");
        return true;
      }
    } catch (error) {
      console.error("Error in detectErrorPage:", error);
    }
    return false;
  }

  async function handleErrorPageDetection() {
    if (detectErrorPage()) {
      console.log("🔄 Error page detected, initiating automatic refresh...");
      try {
        if (isCollecting) {
          try {
            await updateStatus("Error page detected, refreshing tab...");
          } catch {}
          try {
            await saveRefreshState();
          } catch {}
        }
        await simpleWait(2000);
        console.log("🔄 Refreshing page due to error...");
        window.location.reload();
        return true;
      } catch (error) {
        console.error("Error in handleErrorPageDetection:", error);
        setTimeout(() => window.location.reload(), 2000);
        return true;
      }
    }
    return false;
  }

  const errorPageMonitor = createMonitor(
    "Error page",
    () => handleErrorPageDetection(),
    5000
  );
  const startErrorPageMonitoring = () => errorPageMonitor.start();
  const stopErrorPageMonitoring = () => errorPageMonitor.stop();

  // ==========================================
  // RATE LIMIT HANDLING
  // ==========================================
  async function tryNextModel() {
    if (SELECTED_MODELS_LIST.length <= 1) {
      console.log("🔄 Only one model selected, cannot switch");
      return false;
    }
    const nextIndex = CURRENT_MODEL_INDEX + 1;
    if (nextIndex >= SELECTED_MODELS_LIST.length) {
      console.log("🔄 All models exhausted, need to switch account");
      return false;
    }
    const nextModel = SELECTED_MODELS_LIST[nextIndex];
    console.log(
      `🔄 Switching from model ${CURRENT_MODEL_NAME} (index ${CURRENT_MODEL_INDEX}) to ${nextModel} (index ${nextIndex})`
    );
    try {
      await updateStatus(
        `Rate limit on ${CURRENT_MODEL_NAME}. Switching to ${nextModel}...`
      );
      // Update global variables (state already saved by caller)
      CURRENT_MODEL_INDEX = nextIndex;
      CURRENT_MODEL_NAME = nextModel;

      // Delay before navigating to give UI time to settle
      console.log("⏳ Waiting 3 seconds before navigating to new chat...");
      await wait(3000);

      // Navigate to new chat - state recovery will handle resumption
      window.location.href = NEW_CHAT_URL;
      return true;
    } catch (err) {
      console.error("Error switching to next model:", err);
      return false;
    }
  }

  /**
   * Shared rate limit handling logic - used by both processNextCity and retryFailedInputs
   * @param {string} context - Context for logging (e.g., "processNextCity", "retryFailedInputs")
   * @returns {boolean} - true if rate limit was handled and caller should return, false otherwise
   */
  async function handleRateLimitDetected(context = "unknown") {
    if (!checkForRateLimitError() || isRateLimitSwitching) {
      return false;
    }

    console.log(`🚦 Rate limit detected in ${context}`);
    isRateLimitSwitching = true;
    await updateStatus("Rate limit detected...");

    // Try next model FIRST before switching account
    if (CURRENT_MODEL_INDEX < SELECTED_MODELS_LIST.length - 1) {
      console.log(
        `🔄 Have more models to try (${CURRENT_MODEL_INDEX + 1}/${SELECTED_MODELS_LIST.length})`
      );
      await chrome.storage.local.set({
        modelSwitchCollectionState: buildStateData({
          selectedModelsList: SELECTED_MODELS_LIST,
          nextModelIndex: CURRENT_MODEL_INDEX + 1,
          timestamp: Date.now(),
        }),
        completedInputs: Array.from(completedInputs),
        currentKeywordIndex: currentIndex,
      });
      if (await tryNextModel()) {
        // Stop monitors before page reload for model switch
        stopRateLimitMonitor();
        stopProcessingErrorSkipMonitor();
        stopProcessingWatchdog();
        stopInternalErrorRecoveryMonitor();
        isProcessing = false;
        return true;
      }
    }

    // All models exhausted - proceed to account switching
    console.log("🚦 All selected models exhausted, switching to different account");

    const emailSettings = await chrome.storage.local.get([
      "emailStartRow",
      "emailEndRow",
    ]);
    // IMPORTANT: Detect actual logged-in account, not just stored index
    const currentEmailIndex = await getActualCurrentEmailIndex();
    const emailStartRow = emailSettings.emailStartRow || 1;
    const emailEndRow = emailSettings.emailEndRow || 114;
    const maxEmails = emailEndRow - emailStartRow + 1;

    console.log(`📧 Rate limit detected on actual account index: ${currentEmailIndex}`);

    // Mark current account as rate-limited ONLY when all models are exhausted
    await markAccountRateLimited(currentEmailIndex);

    // Get next available account (skips rate-limited ones)
    const nextEmailIndex = await getNextAvailableEmailIndex(currentEmailIndex, maxEmails);

    // Handle case where no other accounts are available
    if (nextEmailIndex === null) {
      console.log(`🛑 No other accounts available to switch to - stopping collection`);
      stopRateLimitMonitor();
      stopProcessingErrorSkipMonitor();
      stopProcessingWatchdog();
      stopInternalErrorRecoveryMonitor();
      await updateStatus(
        "Rate limited. No other accounts available - stopping collection. Please wait for cooldown."
      );
      await stopCollection();
      isProcessing = false;
      return true;
    }

    console.log(`🔄 Rate limit on account ${currentEmailIndex}, switching to account ${nextEmailIndex}`);

    await chrome.storage.local.set({
      rateLimitCollectionState: buildStateData({
        timestamp: Date.now(),
        nextEmailIndex,
        rateLimitedEmailIndex: currentEmailIndex,
        selectedModelsList: SELECTED_MODELS_LIST,
      }),
      isRunning: true,
    });
    stopRateLimitMonitor();
    stopProcessingErrorSkipMonitor();
    stopProcessingWatchdog();
    stopInternalErrorRecoveryMonitor();

    // Check if auto account switch is enabled
    const { emailAccountSwitchEnabled } =
      await chrome.storage.local.get(["emailAccountSwitchEnabled"]);
    if (emailAccountSwitchEnabled) {
      await updateStatus(`Signing out (switching to account ${nextEmailIndex})...`);
      await switchAccountViaSigninFlow();
    } else {
      await updateStatus(
        "Rate limited. Auto switch disabled - stopping collection."
      );
      await stopCollection();
    }
    isProcessing = false;
    return true;
  }

  // Check response content for rate limit messages (not just DOM elements)
  function checkResponseForRateLimitError(container) {
    if (!container) return false;
    const text = (container.textContent || container.innerText || "").toLowerCase();

    // Check for rate limit patterns in response content
    const rateLimitPatterns = [
      "rate limit",
      "reached your rate",
      "too many requests",
      "quota exceeded",
      "resource exhausted",
      "out of free generations",
      "you are out of free",
      "please try again later",
      "limit reached",
      "requests per minute",
      "requests per day"
    ];

    return rateLimitPatterns.some(pattern => text.includes(pattern));
  }

  function checkForRateLimitError() {
    try {
      // Selectors for error elements - expanded to catch more AI Studio error elements
      const errorNodes = document.querySelectorAll(
        ".model-error, .error-message, .mat-mdc-form-field-error, " +
        ".mat-mdc-snack-bar-container, .snackbar, .toast, " +
        '[role="alert"], [role="alert"][class*="error"], ' +
        ".cdk-overlay-container, .mat-snack-bar-container, " +
        '[class*="error-banner"], [class*="warning-banner"], ' +
        '[class*="snack"], [class*="toast"]'
      );
      if (!errorNodes.length) return false;
      for (const errorNode of errorNodes) {
        const text = (errorNode.textContent || "").toLowerCase();
        // Rate limit text patterns - expanded to catch more AI Studio messages
        if (
          text.includes("rate limit") ||
          text.includes("reached your rate") ||
          text.includes("too many requests") ||
          text.includes("quota exceeded") ||
          text.includes("limit reached") ||
          text.includes("resource exhausted") ||
          text.includes("requests per minute") ||
          text.includes("requests per day") ||
          text.includes("out of free generations") ||
          text.includes("you are out of free") ||
          text.includes("please try again later")
        )
          return true;
      }
      return false;
    } catch (err) {
      console.warn("Error checking for rate limit:", err);
      return false;
    }
  }

  // Force model/account switch when rate limit detected but DOM check might have missed it
  async function forceModelOrAccountSwitch() {
    console.log("🔄 Force switching model/account due to rate limit");
    console.log("⏳ Waiting 2 seconds before switching...");
    await wait(2000); // Delay before switching to let UI settle

    isRateLimitSwitching = true;
    stopRateLimitMonitor();
    stopProcessingErrorSkipMonitor();
    stopProcessingWatchdog();
    stopInternalErrorRecoveryMonitor();

    // Try next model first
    if (CURRENT_MODEL_INDEX < SELECTED_MODELS_LIST.length - 1) {
      console.log(`🔄 Switching to next model (${CURRENT_MODEL_INDEX + 1}/${SELECTED_MODELS_LIST.length})`);
      await chrome.storage.local.set({
        modelSwitchCollectionState: buildStateData({
          selectedModelsList: SELECTED_MODELS_LIST,
          nextModelIndex: CURRENT_MODEL_INDEX + 1,
          timestamp: Date.now(),
        }),
        completedInputs: Array.from(completedInputs),
        currentKeywordIndex: currentIndex,
      });
      if (await tryNextModel()) {
        isProcessing = false;
        return true;
      }
    }

    // All models exhausted - switch account
    console.log("🔄 All models exhausted, switching account");
    const { emailAccountSwitchEnabled } = await chrome.storage.local.get(["emailAccountSwitchEnabled"]);
    if (!emailAccountSwitchEnabled) {
      await updateStatus("Rate limited. Auto switch disabled - stopping.");
      await stopCollection();
      isProcessing = false;
      return false;
    }

    const emailSettings = await chrome.storage.local.get(["emailStartRow", "emailEndRow"]);
    const currentEmailIndex = await getActualCurrentEmailIndex();
    const maxEmails = (emailSettings.emailEndRow || 114) - (emailSettings.emailStartRow || 1) + 1;

    await markAccountRateLimited(currentEmailIndex);
    const nextEmailIndex = await getNextAvailableEmailIndex(currentEmailIndex, maxEmails);

    if (nextEmailIndex === null) {
      await updateStatus("All accounts rate-limited. Stopping collection.");
      await stopCollection();
      isProcessing = false;
      return false;
    }

    await chrome.storage.local.set({
      rateLimitCollectionState: buildStateData({
        nextEmailIndex,
        rateLimitedEmailIndex: currentEmailIndex,
        selectedModelsList: SELECTED_MODELS_LIST,
        timestamp: Date.now(),
      }),
      completedInputs: Array.from(completedInputs),
      currentKeywordIndex: currentIndex,
    });

    await updateStatus(`Switching to account ${nextEmailIndex}...`);
    await switchAccountViaSigninFlow();
    isProcessing = false;
    return true;
  }

  function startRateLimitMonitor() {
    if (rateLimitMonitorInterval) return;
    rateLimitMonitorInterval = setInterval(async () => {
      try {
        // Selectors for error elements - expanded to catch more AI Studio error elements
        const errorNodes = document.querySelectorAll(
          ".model-error, .error-message, .mat-mdc-form-field-error, " +
          ".mat-mdc-snack-bar-container, .snackbar, .toast, " +
          '[role="alert"], [role="alert"][class*="error"], ' +
          ".cdk-overlay-container, .mat-snack-bar-container, " +
          '[class*="error-banner"], [class*="warning-banner"], ' +
          '[class*="snack"], [class*="toast"]'
        );
        if (!errorNodes.length) return;
        let rateLimitFound = false;
        for (const errorNode of errorNodes) {
          const text = (errorNode.textContent || "").toLowerCase();
          // Rate limit text patterns - expanded to catch more AI Studio messages
          if (
            text.includes("rate limit") ||
            text.includes("reached your rate") ||
            text.includes("too many requests") ||
            text.includes("quota exceeded") ||
            text.includes("limit reached") ||
            text.includes("resource exhausted") ||
            text.includes("requests per minute") ||
            text.includes("requests per day") ||
            text.includes("out of free generations") ||
            text.includes("you are out of free") ||
            text.includes("please try again later")
          ) {
            console.log("🚦 Rate limit detected:", text.substring(0, 100));
            rateLimitFound = true;
            break;
          }
        }

        if (rateLimitFound && !isRateLimitSwitching) {
          console.log("🚦 Rate limit detected in this tab");
          isRateLimitSwitching = true;
          stopRateLimitMonitor();
          stopProcessingErrorSkipMonitor();
          stopProcessingWatchdog();
          stopInternalErrorRecoveryMonitor();

          // Delay before switching to let UI settle and avoid rapid switching
          console.log("⏳ Waiting 5 seconds before switching model/account...");
          await updateStatus("Rate limit detected. Waiting before switching...");
          await wait(5000);

          const saveRecoveryState = async (key, extras = {}) => {
            const state = buildStateData({
              selectedModelsList: SELECTED_MODELS_LIST,
              timestamp: Date.now(),
              ...extras,
            });
            await chrome.storage.local.set({
              [key]: state,
              completedInputs: Array.from(completedInputs),
              currentKeywordIndex: currentIndex,
            });
            console.log(`💾 Saved ${key} at index:`, currentIndex);
          };

          if (CURRENT_MODEL_INDEX < SELECTED_MODELS_LIST.length - 1) {
            console.log(
              `🔄 Have more models to try (${CURRENT_MODEL_INDEX + 1}/${
                SELECTED_MODELS_LIST.length
              })`
            );
            await saveRecoveryState("modelSwitchCollectionState", {
              nextModelIndex: CURRENT_MODEL_INDEX + 1,
            });
            if (await tryNextModel()) return;
          }

          console.log(
            "🚦 All selected models exhausted, switching to different account"
          );

          // Get email settings and detect actual logged-in account
          const emailSettings = await chrome.storage.local.get([
            "emailStartRow",
            "emailEndRow",
          ]);
          // IMPORTANT: Detect actual logged-in account, not just stored index
          // This handles cases where user manually switched accounts
          const currentEmailIndex = await getActualCurrentEmailIndex();
          const emailStartRow = emailSettings.emailStartRow || 1;
          const emailEndRow = emailSettings.emailEndRow || 114;
          const maxEmails = emailEndRow - emailStartRow + 1;

          console.log(`📧 Rate limit detected on actual account index: ${currentEmailIndex}`);

          // Mark current account as rate-limited ONLY when all models are exhausted
          await markAccountRateLimited(currentEmailIndex);

          // Get next available account (skips rate-limited ones)
          const nextEmailIndex = await getNextAvailableEmailIndex(currentEmailIndex, maxEmails);

          // Handle case where no other accounts are available
          if (nextEmailIndex === null) {
            console.log(`🛑 No other accounts available to switch to - stopping collection`);
            await updateStatus(
              "Rate limited. No other accounts available - stopping collection. Please wait for cooldown."
            );
            await stopCollection();
            return;
          }

          console.log(`🔄 Rate limit on account ${currentEmailIndex}, next available: ${nextEmailIndex}`);

          await saveRecoveryState("rateLimitCollectionState", {
            nextEmailIndex,
            rateLimitedEmailIndex: currentEmailIndex,
          });

          // Check if auto account switch is enabled
          const { emailAccountSwitchEnabled } =
            await chrome.storage.local.get(["emailAccountSwitchEnabled"]);
          if (emailAccountSwitchEnabled) {
            await updateStatus(`All models rate limited. Signing out (next: account ${nextEmailIndex})...`);
            await switchAccountViaSigninFlow();
          } else {
            await updateStatus(
              "Rate limited. Auto switch disabled - stopping collection."
            );
            await stopCollection();
          }
        }
      } catch (err) {
        console.warn("Rate limit monitor error:", err);
      }
    }, 4000);
    console.log("✅ Rate limit monitoring started");
  }

  function stopRateLimitMonitor() {
    if (rateLimitMonitorInterval) {
      clearInterval(rateLimitMonitorInterval);
      rateLimitMonitorInterval = null;
      console.log("⏹️ Rate limit monitoring stopped");
    }
  }
  // ==========================================
  // INITIALIZATION & MESSAGE HANDLERS
  // ==========================================
  const messageHandlers = {
    ping: (req, res) => {
      console.log("🏓 Content: Received ping, responding with pong");
      res({ pong: true, isCollecting, isProcessing });
    },
    heartbeatPing: (req, res) => {
      if (isWaitingForResponse && isCollecting) {
        console.log("💓 Heartbeat received");
        void document.body.offsetHeight;
      }
      reportActivity();
      res({ pong: true, isWaiting: isWaitingForResponse, isProcessing });
    },
    stopCollection: (req, res) => {
      stopCollection();
      res({ success: true });
    },
    clearProgress: (req, res) => {
      clearProgressData();
      res({ success: true });
    },
    checkRateLimitStatus: (req, res) =>
      res({ hasRateLimit: checkForRateLimitError() }),
    executeRefresh: (req, res) => {
      console.log("Executing refresh");
      res({ success: true });
    },
    setRepetitionCount: (req, res) => {
      chrome.storage.local.set({ repetitionCount: req.count });
      res({ success: true });
    },
    setAutoCopyResponse: (req, res) => {
      chrome.storage.local.set({ autoCopyResponse: req.enabled });
      autoCopyResponse = req.enabled;
      res({ success: true });
    },
    setExpectedOutputFormat: (req, res) => {
      expectedOutputFormat = req.format || "table";
      chrome.storage.local.set({ expectedOutputFormat: req.format });
      console.log(`📋 Expected output format set to: ${expectedOutputFormat}`);
      res({ success: true });
    },
    setKeywordBatchSize: (req, res) => {
      KEYWORD_BATCH_SIZE = req.size;
      KEYWORD_BATCH_SIZE_LOCKED = true;
      chrome.storage.local.set({ keywordBatchSize: req.size });
      res({ success: true });
    },
    performSignOut: (req, res) => {
      console.log("Performing sign-out");
      switchAccountViaSigninFlow().catch(() => {
        window.location.href = NEW_CHAT_URL;
      });
      res({ success: true });
    },
  };

  const asyncHandlers = {
    resumeCollection: async (req, res) => {
      console.log("▶️ Resume collection request received");
      const s = req.state;
      // Check for resumable state: either has keywords in state OR has progress to resume
      const hasKeywordsInState = s?.cityList?.length > 0;
      const hasProgressToResume = s?.currentIndex > 0 && s?.totalCities > 0;

      if (hasKeywordsInState || hasProgressToResume) {
        // If keywords in state, use them; otherwise reload from file
        if (hasKeywordsInState) {
          cityList = s.cityList;
          originalCityList = s.originalCityList || s.cityList;
        } else {
          // Reload keywords from uploaded file
          console.log("📂 Reloading keywords from uploaded file for resume...");
          const loadedKeywords = await loadCityList(1, KEYWORD_BATCH_SIZE, null, null);
          if (loadedKeywords.length === 0) {
            res({ success: false, error: "No keywords found in uploaded file" });
            return;
          }
          cityList = loadedKeywords;
          originalCityList = [...loadedKeywords];
          console.log(`✅ Reloaded ${cityList.length} keywords from file`);
        }
        currentIndex = s.currentIndex || 0;
        isLoopCollection = s.isLoopCollection || false;
        loopIteration = s.loopIteration || 0;
        incompleteCountries = s.incompleteCountries || [];
        failedInputs = s.failedInputs || [];
        permanentlySkipped = s.permanentlySkipped || [];
        assignedStartIndex = s.assignedStartIndex || 0;
        assignedEndIndex = s.assignedEndIndex || cityList.length;
        profileIndex = s.profileIndex || 0;
        // FIX: Restore and verify lastSuccessfulIndex
        if (s.lastSuccessfulIndex !== undefined) {
          lastSuccessfulIndex = s.lastSuccessfulIndex;
          if (
            currentIndex > 0 &&
            lastSuccessfulIndex >= 0 &&
            currentIndex > lastSuccessfulIndex + 1
          ) {
            console.warn(
              `⚠️ Resume verification: currentIndex (${currentIndex}) > lastSuccessfulIndex+1 (${
                lastSuccessfulIndex + 1
              })`
            );
            console.log(
              `🔄 Rolling back to ${
                lastSuccessfulIndex + 1
              } to re-process unconfirmed batch`
            );
            currentIndex = lastSuccessfulIndex + 1;
          }
        } else {
          lastSuccessfulIndex = currentIndex > 0 ? currentIndex - 1 : -1;
        }
        // FIX: Restore model settings from request or get current settings from storage
        if (req.selectedModels?.length > 0) {
          SELECTED_MODELS_LIST = req.selectedModels;
          CURRENT_MODEL_INDEX = 0;
          CURRENT_MODEL_NAME = SELECTED_MODELS_LIST[0];
          console.log(
            `🎯 Resume: Using models from request: ${SELECTED_MODELS_LIST.join(
              ", "
            )}`
          );
        } else {
          // Get current model settings from storage
          const settings = await chrome.storage.local.get([
            "selectedModels",
            "selectedModel",
          ]);
          if (settings.selectedModels?.length > 0) {
            SELECTED_MODELS_LIST = settings.selectedModels;
            CURRENT_MODEL_INDEX = 0;
            CURRENT_MODEL_NAME = SELECTED_MODELS_LIST[0];
            console.log(
              `🎯 Resume: Using models from storage: ${SELECTED_MODELS_LIST.join(
                ", "
              )}`
            );
          } else if (req.modelName) {
            CURRENT_MODEL_NAME = req.modelName;
            SELECTED_MODELS_LIST = [req.modelName];
            CURRENT_MODEL_INDEX = 0;
            console.log(`🎯 Resume: Using single model: ${CURRENT_MODEL_NAME}`);
          }
        }
        if (req.promptKey) CURRENT_PROMPT_KEY = req.promptKey;
        if (req.keywordBatchSize) KEYWORD_BATCH_SIZE = req.keywordBatchSize;
        isProcessing = false;
        isProcessNextCityRunning = false;
        citiesInCurrentBatch = 0;
        systemInstructionsSetupComplete = false;
        isCollecting = true;
        isVeryFirstPrompt = true; // Enable media attachment on first prompt after resume
        await chrome.storage.local.set({ isRunning: true });
        await updateStatus(
          `Resuming from keyword ${currentIndex + 1} of ${cityList.length}...`
        );
        const timeoutId = setTimeout(async () => {
          pendingProcessNextCityTimeouts = pendingProcessNextCityTimeouts.filter(id => id !== timeoutId);
          if (!isCollecting) return; // Stop was clicked
          await startNewChatSession();
          citiesInCurrentBatch = 0;
          processNextCity();
        }, 1000);
        pendingProcessNextCityTimeouts.push(timeoutId);
        res({ success: true, resumed: true, currentIndex });
      } else if (isCollecting && !isProcessing && !isProcessNextCityRunning) {
        scheduleProcessNextCity(500);
        res({ success: true, resumed: false });
      } else {
        res({ success: false, error: "No saved state" });
      }
      reportActivity();
    },

    startCollection: async (req, res) => {
      try {
        console.log("📨 Content: Received startCollection message:", req);
        SELECTED_MODELS_LIST = req.selectedModels || [
          req.modelName || "gemini-2.5-pro",
        ];
        CURRENT_MODEL_INDEX = 0;
        console.log(
          `🎯 Starting collection with models: ${SELECTED_MODELS_LIST.join(
            ", "
          )}`
        );
        startCollection(
          Math.max(1, req.startRow || 1) - 1,
          req.endIndexExclusive || null,
          buildCollectionConfig(req)
        );
        res({ success: true });
        console.log("✅ Content: startCollection initiated successfully");
      } catch (e) {
        console.error("❌ Content: Error in startCollection:", e);
        res({ success: false, error: e.message });
      }
    },
    switchAccount: async (req, res) => {
      try {
        await switchAccountViaSigninFlow();
        res({ success: true });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
    switchAccountViaSignin: async (req, res) => {
      try {
        await switchAccountViaSigninFlow();
        res({ success: true });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
    clearRateLimitTracking: async (req, res) => {
      try {
        await clearRateLimitTracking();
        res({ success: true });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
    getRateLimitedAccounts: async (req, res) => {
      try {
        const { rateLimitedAccounts = {} } = await chrome.storage.local.get(["rateLimitedAccounts"]);
        // Clean up expired entries and return current state
        const now = Date.now();
        const activeRateLimits = {};
        for (const [idx, data] of Object.entries(rateLimitedAccounts)) {
          const timeRemaining = RATE_LIMIT_COOLDOWN_MS - (now - data.timestamp);
          if (timeRemaining > 0) {
            activeRateLimits[idx] = {
              ...data,
              timeRemainingMs: timeRemaining,
              timeRemainingMinutes: Math.round(timeRemaining / 60000)
            };
          }
        }
        res({ success: true, rateLimitedAccounts: activeRateLimits });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
    checkAccountRateLimited: async (req, res) => {
      try {
        const emailIndex = req.emailIndex ?? 0;
        const isLimited = await isAccountRateLimited(emailIndex);
        res({ success: true, isRateLimited: isLimited, emailIndex });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
    preInitializeTab: async (req, res) => {
      console.log("🔄 Tab pre-initialization triggered");
      try {
        await ensureBatchSizeLoaded();
        res({
          success: true,
          systemInstructionsEmpty: await isSystemInstructionsEmpty(),
        });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
    prepareForRefresh: async (req, res) => {
      console.log("Preparing for tab refresh...");
      isPreparingForRefresh = true;
      cleanupBeforeRefresh();
      try {
        await waitForSafeRefreshPoint();
        await saveRefreshState();
        chrome.runtime.sendMessage({ action: "readyForRefresh" });
        res({ success: true });
      } catch (e) {
        res({ success: false, error: e.message });
      }
    },
  };

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    const handler =
      messageHandlers[request.action] || asyncHandlers[request.action];
    if (handler) {
      handler(request, sendResponse);
      return true;
    }
    return true;
  });

  (async function () {
    const { hostname, href } = window.location;
    if (
      !hostname.includes("aistudio.google.com") &&
      !hostname.includes("accounts.google.com")
    )
      return;

    // Handle Accounts Page (Sign-in/out logic)
    if (hostname.includes("accounts.google.com")) {
      await simpleWait(2000);
      const storageCheck = await chrome.storage.local.get([
        "isRunning",
        "rateLimitSavedConfig",
        "rateLimitCollectionState",
      ]);
      const isExtensionActive =
        storageCheck.isRunning ||
        storageCheck.rateLimitSavedConfig ||
        storageCheck.rateLimitCollectionState ||
        isCollecting;

      if (!isExtensionActive) {
        console.log(
          "🔐 On accounts.google.com but extension is not running - skipping automation"
        );
        return;
      }

      const isSignOutLandingPage =
        window.location.pathname.includes("/signout/") ||
        window.location.pathname.includes("/Logout") ||
        window.location.pathname.includes("/logout") ||
        window.location.href.includes("signout/chrome/landing") ||
        window.location.href.includes("continue=https://aistudio.google.com");
      if (isSignOutLandingPage) {
        console.log(
          "🔄 Detected sign-out/logout page - redirecting to new_chat"
        );
        window.location.href = NEW_CHAT_URL;
        return;
      }

      let nextEmailIdx = null;
      if (storageCheck.rateLimitSavedConfig?.nextEmailIndex !== undefined) {
        nextEmailIdx = storageCheck.rateLimitSavedConfig.nextEmailIndex;
        console.log(
          `🔐 Multi-tab rate limit recovery - found nextEmailIndex: ${nextEmailIdx}`
        );
      }
      if (
        nextEmailIdx === null &&
        storageCheck.rateLimitCollectionState?.nextEmailIndex !== undefined
      ) {
        nextEmailIdx = storageCheck.rateLimitCollectionState.nextEmailIndex;
        console.log(
          `🔐 Single-tab rate limit recovery - found nextEmailIndex: ${nextEmailIdx}`
        );
      }
      if (nextEmailIdx === null) {
        const emailCheck = await chrome.storage.local.get([
          "currentEmailIndex",
        ]);
        if (emailCheck.currentEmailIndex !== undefined) {
          nextEmailIdx = emailCheck.currentEmailIndex;
          console.log(
            `🔐 Fallback: using currentEmailIndex from storage: ${nextEmailIdx}`
          );
        }
      }

      if (nextEmailIdx !== null) {
        console.log(`🔐 Setting profileIndex to ${nextEmailIdx} for sign-in`);
        profileIndex = nextEmailIdx;
        await chrome.storage.local.set({ currentEmailIndex: nextEmailIdx });
      } else {
        console.log(
          `🔐 No saved email index found, using default profileIndex: ${profileIndex}`
        );
      }

      console.log(
        "🔐 On accounts.google.com - running account chooser/sign-in logic (extension is active)"
      );
      ensureAccountsChooserUseAnother().catch(() => {});
      ensureLoginAutofill().catch(() => {});
      ensurePasskeyBypass().catch(() => {});
      return;
    }

    console.log("🚀 Content script initializing for aistudio.google.com");
    const isOnWelcomePage = href.includes("/welcome"),
      isOnNewChatPage = href.includes("/prompts/new_chat");

    const storage = await chrome.storage.local.get([
      "rateLimitSavedConfig",
      "rateLimitCollectionState",
      "modelSwitchCollectionState",
      "refreshState",
      "pendingCommand",
      "collectionState",
      "completedInputs",
      "keywordBatchSize",
      "selectedModel",
      "selectedPrompt",
      "numberOfTabs",
      "repetitionCount",
      "duplicateKeywordsAcrossTabs",
      "currentEmailIndex",
      "isRunning",
    ]);
    console.log("📦 Storage loaded: isRunning=", storage.isRunning, "pendingCommand=", storage.pendingCommand ? "present" : "undefined");

    if (
      isOnWelcomePage &&
      (storage.rateLimitSavedConfig || storage.rateLimitCollectionState)
    ) {
      window.location.href = NEW_CHAT_URL;
      return;
    }
    await loadSystemPromptsLibrary();

    if (storage.rateLimitSavedConfig) {
      if (isOnWelcomePage) {
        window.location.href = NEW_CHAT_URL;
        return;
      }
      if (isOnNewChatPage) {
        try {
          await chrome.runtime.sendMessage({ action: "signInComplete" });
        } catch {}
        return;
      }
    }

    const handleStateRecovery = async (stateKey, isModelSwitch = false) => {
      const savedState = storage[stateKey];
      if (
        !savedState ||
        Date.now() - (savedState.timestamp || 0) >= STATE_TTL
      ) {
        if (savedState) await chrome.storage.local.remove(stateKey);
        return false;
      }
      await restoreStateVars(savedState, {
        profileIndex: savedState.profileIndex || 0,
      });
      // FIX: Always use current promptsPerChat setting, not saved state
      const currentPromptsPerChat = (
        await chrome.storage.local.get(["promptsPerChat"])
      ).promptsPerChat;
      if (currentPromptsPerChat !== undefined)
        dynamicBatchSize = currentPromptsPerChat;
      // FIX: Always use current model selection from storage, not saved state
      const currentModelSettings = await chrome.storage.local.get(["selectedModels", "selectedModel"]);
      if (currentModelSettings.selectedModels?.length > 0) {
        SELECTED_MODELS_LIST = currentModelSettings.selectedModels;
        CURRENT_MODEL_INDEX = isModelSwitch
          ? Math.min(savedState.nextModelIndex || 0, SELECTED_MODELS_LIST.length - 1)
          : 0;
        CURRENT_MODEL_NAME =
          SELECTED_MODELS_LIST[CURRENT_MODEL_INDEX] || "gemini-2.5-pro";
        console.log(`🎯 State recovery: Using current model selection: ${SELECTED_MODELS_LIST.join(", ")}`);
      } else if (savedState.selectedModelsList) {
        // Fallback to saved state if no current selection exists
        SELECTED_MODELS_LIST = savedState.selectedModelsList;
        CURRENT_MODEL_INDEX = isModelSwitch
          ? savedState.nextModelIndex || 0
          : 0;
        CURRENT_MODEL_NAME =
          SELECTED_MODELS_LIST[CURRENT_MODEL_INDEX] || "gemini-2.5-pro";
      }
      if (storage.currentEmailIndex !== undefined)
        profileIndex = storage.currentEmailIndex;
      restoreBatchSettings(storage);
      isRateLimitSwitching = false;
      await chrome.storage.local.remove(stateKey);
      await chrome.storage.local.set({
        collectionState: savedState,
        isRunning: true,
      });
      return true;
    };

    if (
      storage.modelSwitchCollectionState &&
      (await handleStateRecovery("modelSwitchCollectionState", true))
    ) {
      // FIX: Recover keywords from uploaded file if not in memory (keywords are no longer stored in state)
      if (cityList.length === 0) {
        console.log('🔄 Model switch recovery: Attempting to recover keywords from uploaded file...');
        const { uploadedExcelFile, uploadedFileName } = await chrome.storage.local.get(['uploadedExcelFile', 'uploadedFileName']);
        if (uploadedExcelFile && uploadedFileName) {
          try {
            const binaryString = atob(uploadedExcelFile);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            const lowerName = uploadedFileName.toLowerCase();
            let recoveredKeywords = [];
            if (lowerName.endsWith('.csv')) {
              const csvText = new TextDecoder().decode(bytes);
              const lines = csvText.split(/\r?\n/).filter(line => line.trim());
              const headerCols = lines[0]?.split(',').map(h => h.trim().toLowerCase()) || [];
              const idColIdx = headerCols.findIndex(h => h === 'id');
              const keywordColIdx = headerCols.findIndex(h => /^(keyword|city|input|name)$/i.test(h));
              const hasHeader = keywordColIdx !== -1 || idColIdx !== -1 || /^(id|keyword|city|input|name)/i.test(headerCols[0] || '');
              const startIdx = hasHeader ? 1 : 0;
              const kwColToUse = keywordColIdx !== -1 ? keywordColIdx : (headerCols[0] === 'id' ? 1 : 0);
              recoveredKeywords = lines.slice(startIdx).map(line => {
                const cols = line.split(',');
                const keyword = cols[kwColToUse]?.trim();
                if (!keyword) return null;
                if (idColIdx !== -1 && cols[idColIdx]?.trim()) {
                  return { id: cols[idColIdx].trim(), keyword };
                }
                return keyword;
              }).filter(Boolean);
            } else if (typeof XLSX !== 'undefined') {
              const workbook = XLSX.read(bytes, { type: 'array' });
              const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
              const data = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
              const headerRow = data[0]?.map(h => String(h || '').trim().toLowerCase()) || [];
              const idColIdx = headerRow.findIndex(h => h === 'id');
              const keywordColIdx = headerRow.findIndex(h => /^(keyword|city|input|name)$/i.test(h));
              const hasHeader = keywordColIdx !== -1 || idColIdx !== -1 || /^(id|keyword|city|input|name)/i.test(headerRow[0] || '');
              const startIdx = hasHeader ? 1 : 0;
              const kwColToUse = keywordColIdx !== -1 ? keywordColIdx : (headerRow[0] === 'id' ? 1 : 0);
              recoveredKeywords = data.slice(startIdx).map(row => {
                const keyword = row[kwColToUse]?.toString().trim();
                if (!keyword) return null;
                if (idColIdx !== -1 && row[idColIdx] != null) {
                  return { id: String(row[idColIdx]).trim(), keyword };
                }
                return keyword;
              }).filter(Boolean);
            }
            if (recoveredKeywords.length > 0) {
              cityList = recoveredKeywords;
              originalCityList = [...recoveredKeywords];
              console.log(`✅ Model switch recovery: Recovered ${recoveredKeywords.length} keywords from ${uploadedFileName}`);
            }
          } catch (e) {
            console.error('Failed to recover keywords for model switch:', e);
          }
        }
      }

      if (isCollecting && cityList.length > 0) {
        console.log(`🔄 Model switch recovery: Will switch to ${CURRENT_MODEL_NAME} (index ${CURRENT_MODEL_INDEX}/${SELECTED_MODELS_LIST.length})`);
        // FIX: Immediately update storage so popup shows correct button states
        await chrome.storage.local.set({
          isRunning: true,
          collectionState: {
            isCollecting: true,
            currentIndex,
            totalCities: cityList.length,
            currentCity: getKeywordText(cityList[currentIndex] || ''),
            currentStatus: 'Switching model...',
          },
        });
        setTimeout(async () => {
          try {
            await updateStatus(`Switching to ${CURRENT_MODEL_NAME}...`);
            await selectModel(CURRENT_MODEL_NAME);
            await simpleWait(2000);
            if (await isSystemInstructionsEmpty()) {
              await updateStatus("Setting up system instructions...");
              await setupSystemInstructionsPanel(
                await loadPromptText(CURRENT_PROMPT_KEY)
              );
            }
            startRateLimitMonitor();
            startDriveNudgeMonitor();
            startDriveAuthDialogMonitor();
            startInlinePreferenceVotingMonitor();
            startAutosaveEnabledDialogMonitor();
            startProcessingErrorSkipMonitor();
            startProcessingWatchdog();
            startInternalErrorRecoveryMonitor();
            await updateStatus(`Resuming with ${CURRENT_MODEL_NAME}...`);
            scheduleProcessNextCity(2000);
          } catch (err) {
            await updateStatus("Error resuming: " + err.message);
          }
        }, 3000);
        return;
      }
    }

    if (
      !storage.rateLimitSavedConfig &&
      storage.rateLimitCollectionState &&
      (await handleStateRecovery("rateLimitCollectionState"))
    ) {
      if (isOnWelcomePage) {
        window.location.href = NEW_CHAT_URL;
        return;
      }
      if (isCollecting && cityList.length > 0) {
        // FIX: After account switch, configure model and system instructions before resuming
        console.log(`🔄 Account switch recovery - Model: ${CURRENT_MODEL_NAME}, Prompt: ${CURRENT_PROMPT_KEY}`);
        // FIX: Immediately update storage so popup shows correct button states
        await chrome.storage.local.set({
          isRunning: true,
          collectionState: {
            isCollecting: true,
            currentIndex,
            totalCities: cityList.length,
            currentCity: getKeywordText(cityList[currentIndex] || ''),
            currentStatus: 'Resuming after account switch...',
          },
        });
        setTimeout(async () => {
          try {
            await updateStatus(`Configuring ${CURRENT_MODEL_NAME} after account switch...`);
            await selectModel(CURRENT_MODEL_NAME);
            await simpleWait(2000);
            if (await isSystemInstructionsEmpty()) {
              await updateStatus(`Setting up system instructions (${CURRENT_PROMPT_KEY})...`);
              console.log(`📝 Applying system instructions with prompt key: ${CURRENT_PROMPT_KEY}`);
              await setSystemInstructions(CURRENT_PROMPT_KEY);
              systemInstructionsSetupComplete = true;
            }
            startRateLimitMonitor();
            startDriveNudgeMonitor();
            startDriveAuthDialogMonitor();
            startInlinePreferenceVotingMonitor();
            startAutosaveEnabledDialogMonitor();
            startProcessingErrorSkipMonitor();
            startProcessingWatchdog();
            startInternalErrorRecoveryMonitor();
            await updateStatus(`Resuming with ${CURRENT_MODEL_NAME}...`);
            scheduleProcessNextCity(2000);
          } catch (err) {
            console.error("Error resuming after account switch:", err);
            await updateStatus("Error resuming: " + err.message);
            // Fallback: still try to resume without model/instruction setup
            startRateLimitMonitor();
            startDriveNudgeMonitor();
            startDriveAuthDialogMonitor();
            startInlinePreferenceVotingMonitor();
            startAutosaveEnabledDialogMonitor();
            startProcessingErrorSkipMonitor();
            startProcessingWatchdog();
            startInternalErrorRecoveryMonitor();
            scheduleProcessNextCity(3000);
          }
        }, 3000);
        return;
      }
    }

    // Error Detection & Refresh Resume Logic
    const isErrorPage = await handleErrorPageDetection();
    if (!isErrorPage) {
      await checkForResumeAfterRefresh();
      startErrorPageMonitoring();
      startDriveNudgeMonitor();
      startDriveAuthDialogMonitor();
      startInlinePreferenceVotingMonitor();
      startAutosaveEnabledDialogMonitor();
      if (!hasTriedInitialUseAnother) {
        hasTriedInitialUseAnother = true;
        clickUseAnotherAccountIfVisible().catch(() => {});
      }
      ensureAccountsChooserUseAnother().catch(() => {});
    }

    // Check if refreshState is stale (older than 5 minutes) and clear it
    if (storage.refreshState?.needsResumeAfterRefresh) {
      const refreshStateAge =
        Date.now() - (storage.refreshState.timestamp || 0);
      if (refreshStateAge > 300000) {
        console.log(
          "🔄 Clearing stale refreshState (age:",
          refreshStateAge,
          "ms)"
        );
        await chrome.storage.local.remove("refreshState");
      } else {
        console.log(
          "🔄 Early return: refreshState needs resume (age:",
          refreshStateAge,
          "ms)"
        );
        restoreBatchSettings(storage);
        return;
      }
    }

    console.log("🔍 Checking for pendingCommand...", storage.pendingCommand);

    // If isRunning is true but pendingCommand is missing, wait and retry
    // This handles race condition where popup sets isRunning before pendingCommand is fully saved
    let pendingCmd = storage.pendingCommand;
    if (!pendingCmd && storage.isRunning) {
      console.log("⏳ isRunning=true but pendingCommand missing, waiting for it...");
      for (let i = 0; i < 5; i++) {
        await new Promise(r => setTimeout(r, 500));
        const retry = await chrome.storage.local.get(["pendingCommand"]);
        if (retry.pendingCommand) {
          pendingCmd = retry.pendingCommand;
          console.log("✅ Found pendingCommand after retry", i + 1);
          break;
        }
      }
      if (!pendingCmd) {
        console.log("⚠️ pendingCommand still missing after retries");
      }
    }

    if (pendingCmd) {
      const cmd = pendingCmd;

      // Get current tab ID to validate we are the target tab
      let currentTabId = null;
      try {
        const response = await chrome.runtime.sendMessage({
          action: "getMyTabId",
        });
        currentTabId = response?.tabId;
        console.log(
          `📋 Current tab ID: ${currentTabId}, Target tab ID: ${cmd.targetTabId}`
        );
      } catch (e) {
        console.log("Could not get tab ID:", e);
      }

      // Only process if we are the target tab (or no target specified for backward compatibility)
      let isTargetTab = !cmd.targetTabId || cmd.targetTabId === currentTabId;

      // If targetTabId is null and command is very fresh (< 2s), wait a bit for targetTabId to be updated
      if (!cmd.targetTabId && Date.now() - cmd.timestamp < 2000) {
        console.log(
          "⏳ Pending command has no targetTabId yet, waiting 500ms for update..."
        );
        await new Promise((resolve) => setTimeout(resolve, 500));
        const updated = await chrome.storage.local.get(["pendingCommand"]);
        if (updated.pendingCommand) {
          const updatedCmd = updated.pendingCommand;
          isTargetTab =
            !updatedCmd.targetTabId || updatedCmd.targetTabId === currentTabId;
          console.log(
            `📋 Re-checked after wait: targetTabId=${updatedCmd.targetTabId}, isTargetTab=${isTargetTab}`
          );
        }
      }

      console.log(
        `🎯 isTargetTab: ${isTargetTab}, age: ${Date.now() - cmd.timestamp}ms`
      );

      if (isTargetTab && Date.now() - cmd.timestamp < 30000) {
        // Wait for UI to be ready before processing the command
        console.log(
          "⏳ Waiting for UI to be ready before processing pendingCommand..."
        );
        await waitForUiReady(5000); // Wait up to 5 seconds for UI to be ready
        console.log("✅ UI ready, processing pendingCommand");

        await chrome.storage.local.remove("pendingCommand");
        const model =
          storage.selectedModel || cmd.modelName || "gemini-2.5-pro";
        const prompt =
          storage.selectedPrompt ||
          cmd.promptKey ||
          cmd.selectedPrompt ||
          "iftar_sehri_ultra_high_volume";
        const startRow = cmd.rangeStartRow || cmd.startRow || 1,
          endRow = cmd.rangeEndRow || null;
        const tabs = cmd.numberOfTabs || storage.numberOfTabs || 1,
          reps = cmd.repetitionCount || storage.repetitionCount || 1;
        const batch = cmd.keywordBatchSize || storage.keywordBatchSize || 5;

        // FIX: Set up models list from pendingCommand (mirror direct message handler)
        const selectedModels = cmd.selectedModels || storage.selectedModels;
        if (selectedModels?.length > 0) {
          SELECTED_MODELS_LIST = selectedModels;
          CURRENT_MODEL_INDEX = 0;
          CURRENT_MODEL_NAME = SELECTED_MODELS_LIST[0];
          console.log(`🎯 Starting collection with models: ${SELECTED_MODELS_LIST.join(", ")}`);
        } else {
          SELECTED_MODELS_LIST = [model];
          CURRENT_MODEL_INDEX = 0;
          CURRENT_MODEL_NAME = model;
          console.log(`🎯 Starting collection with single model: ${model}`);
        }

        if (cmd.action === "startCollection") {
          setTimeout(
            tabs > 1
              ? async () => {
                  try {
                    // FIX: Load with row filtering to get correct row count
                    const list = await loadCityList(
                      reps,
                      batch,
                      startRow,
                      endRow
                    );
                    const total = list.length; // Already filtered and repeated
                    if (total <= 0) {
                      await updateStatus("No keywords found.");
                      return;
                    }
                    // FIX: Indices start from 0 since filtering is done in loadCityList
                    await chrome.runtime.sendMessage({
                      action: "initiateMultiTabCollection",
                      numberOfTabs: tabs,
                      totalKeywords: total,
                      repetitionCount: reps,
                      keywordsPerPrompt: batch,
                      startRow: startRow,
                      endRow: endRow,
                      keywordStartIndex: 0,
                      keywordEndIndexExclusive: total,
                      currentProfileUrl: href,
                      selectedModel: model,
                      selectedModels: SELECTED_MODELS_LIST,
                      selectedPrompt: prompt,
                      duplicateKeywordsAcrossTabs:
                        storage.duplicateKeywordsAcrossTabs || false,
                    });
                  } catch (e) {
                    await updateStatus("Error: " + e.message);
                  }
                }
              : () =>
                  startCollection(0, null, {
                    modelName: model,
                    selectedModels: SELECTED_MODELS_LIST,
                    selectedPrompt: prompt,
                    rangeStartRow: startRow,
                    rangeEndRow: endRow,
                    repetitionCount: reps,
                  }),
            500
          );
          return;
        } else if (cmd.action === "resumeCollection") {
          setTimeout(async () => {
            try {
              const s = cmd.state;
              // If keywords in state, use them; otherwise reload from file
              if (s?.cityList?.length > 0) {
                cityList = s.cityList;
                originalCityList = s.originalCityList || s.cityList;
              } else {
                // Reload keywords from uploaded file
                console.log("📂 Reloading keywords from uploaded file for resume...");
                const loadedKeywords = await loadCityList(1, batch, null, null);
                if (loadedKeywords.length === 0) {
                  console.error("❌ No keywords found in uploaded file for resume");
                  return;
                }
                cityList = loadedKeywords;
                originalCityList = [...loadedKeywords];
                console.log(`✅ Reloaded ${cityList.length} keywords from file`);
              }
              currentIndex = s.currentIndex || 0;
              isLoopCollection = s.isLoopCollection || false;
              loopIteration = s.loopIteration || 0;
              incompleteCountries = s.incompleteCountries || [];
              failedInputs = s.failedInputs || [];
              permanentlySkipped = s.permanentlySkipped || [];
              assignedStartIndex = s.assignedStartIndex || 0;
              assignedEndIndex = s.assignedEndIndex || cityList.length;
              profileIndex = s.profileIndex || 0;
              CURRENT_MODEL_NAME = model;
              CURRENT_PROMPT_KEY = prompt;
              // FIX: Restore batch size from state first, then fallback to cmd/storage
              KEYWORD_BATCH_SIZE = s.KEYWORD_BATCH_SIZE || s.keywordBatchSize || batch;
              KEYWORD_BATCH_SIZE_LOCKED = true;
              await chrome.storage.local.set({ keywordBatchSize: KEYWORD_BATCH_SIZE });
              console.log(`📦 Resume: KEYWORD_BATCH_SIZE restored to ${KEYWORD_BATCH_SIZE}`);
              // FIX: Restore dynamicBatchSize (prompts per chat) from storage
              const { promptsPerChat } = await chrome.storage.local.get(["promptsPerChat"]);
              dynamicBatchSize = promptsPerChat || s.dynamicBatchSize || DEFAULT_PROMPTS_PER_CHAT;
              // FIX: Restore citiesInCurrentBatch to prevent new chat after first prompt
              citiesInCurrentBatch = s.citiesInCurrentBatch || 0;
              console.log(`📦 Resume: dynamicBatchSize=${dynamicBatchSize}, citiesInCurrentBatch=${citiesInCurrentBatch}`);
              // FIX: Restore and verify lastSuccessfulIndex
              if (s.lastSuccessfulIndex !== undefined) {
                lastSuccessfulIndex = s.lastSuccessfulIndex;
                if (
                  currentIndex > 0 &&
                  lastSuccessfulIndex >= 0 &&
                  currentIndex > lastSuccessfulIndex + 1
                ) {
                  console.warn(
                    `⚠️ Resume verification: currentIndex (${currentIndex}) > lastSuccessfulIndex+1 (${
                      lastSuccessfulIndex + 1
                    })`
                  );
                  console.log(
                    `🔄 Rolling back to ${
                      lastSuccessfulIndex + 1
                    } to re-process unconfirmed batch`
                  );
                  currentIndex = lastSuccessfulIndex + 1;
                }
              } else {
                lastSuccessfulIndex = currentIndex > 0 ? currentIndex - 1 : -1;
              }
              isProcessing = false;
              isProcessNextCityRunning = false;
              citiesInCurrentBatch = 0;
              systemInstructionsSetupComplete = false;
              isCollecting = true;
              isVeryFirstPrompt = true; // Enable media attachment on first prompt after resume
              await chrome.storage.local.set({ isRunning: true });
              await updateStatus(
                `Resuming from keyword ${currentIndex + 1}...`
              );
              await startNewChatSession();
              // FIX: Select the model after starting new chat session
              await selectModel(CURRENT_MODEL_NAME);
              citiesInCurrentBatch = 0;
              await processNextCity();
            } catch (e) {
              console.error("Error in resumeCollection:", e);
              await updateStatus("Error resuming: " + e.message);
            }
          }, 500);
          return;
        }
      } else if (!isTargetTab) {
        // Not our command - leave it for the correct tab
        console.log(
          `Skipping pending command - targetTabId ${cmd.targetTabId} !== currentTabId ${currentTabId}`
        );
      } else {
        // Command expired
        await chrome.storage.local.remove("pendingCommand");
      }
    }

    if (storage.collectionState) {
      // Check if keywords are available (either in storage or already in memory)
      const hasKeywordsInStorage = storage.collectionState.cityList?.length > 0;
      const hasKeywordsInMemory = cityList.length > 0;
      if (!hasKeywordsInStorage && !hasKeywordsInMemory) {
        // Try to recover keywords from uploaded file
        console.log('🔄 Attempting to recover keywords from uploaded file...');
        const { uploadedExcelFile, uploadedFileName } = await chrome.storage.local.get(['uploadedExcelFile', 'uploadedFileName']);

        if (uploadedExcelFile && uploadedFileName) {
          try {
            // Decode base64 to bytes
            const binaryString = atob(uploadedExcelFile);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }

            const lowerName = uploadedFileName.toLowerCase();
            let recoveredKeywords = [];

            if (lowerName.endsWith('.csv')) {
              // Parse CSV
              const csvText = new TextDecoder().decode(bytes);
              const lines = csvText.split(/\r?\n/).filter(line => line.trim());
              // FIX: Detect keyword and ID column indices from header row
              const headerCols = lines[0]?.split(',').map(h => h.trim().toLowerCase()) || [];
              const idColIdx = headerCols.findIndex(h => h === 'id');
              const keywordColIdx = headerCols.findIndex(h => /^(keyword|city|input|name)$/i.test(h));
              const hasHeader = keywordColIdx !== -1 || idColIdx !== -1 || /^(id|keyword|city|input|name)/i.test(headerCols[0] || '');
              const startIdx = hasHeader ? 1 : 0;
              // Use keyword column if found, otherwise use second column (index 1) if first looks like ID, else first column
              const kwColToUse = keywordColIdx !== -1 ? keywordColIdx : (headerCols[0] === 'id' ? 1 : 0);
              console.log(`📄 CSV recovery: hasHeader=${hasHeader}, idColIdx=${idColIdx}, keywordColIdx=${keywordColIdx}, kwColToUse=${kwColToUse}`);
              recoveredKeywords = lines.slice(startIdx).map(line => {
                const cols = line.split(',');
                const keyword = cols[kwColToUse]?.trim();
                if (!keyword) return null;
                // Preserve ID if available (backward compatibility)
                if (idColIdx !== -1 && cols[idColIdx]?.trim()) {
                  return { id: cols[idColIdx].trim(), keyword };
                }
                return keyword;
              }).filter(Boolean);
            } else {
              // Parse Excel using XLSX if available
              if (typeof XLSX !== 'undefined') {
                const workbook = XLSX.read(bytes, { type: 'array' });
                const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
                const data = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
                // FIX: Detect keyword and ID column indices from header row
                const headerRow = data[0]?.map(h => String(h || '').trim().toLowerCase()) || [];
                const idColIdx = headerRow.findIndex(h => h === 'id');
                const keywordColIdx = headerRow.findIndex(h => /^(keyword|city|input|name)$/i.test(h));
                const hasHeader = keywordColIdx !== -1 || idColIdx !== -1 || /^(id|keyword|city|input|name)/i.test(headerRow[0] || '');
                const startIdx = hasHeader ? 1 : 0;
                // Use keyword column if found, otherwise use second column if first looks like ID, else first column
                const kwColToUse = keywordColIdx !== -1 ? keywordColIdx : (headerRow[0] === 'id' ? 1 : 0);
                console.log(`📄 Excel recovery: hasHeader=${hasHeader}, idColIdx=${idColIdx}, keywordColIdx=${keywordColIdx}, kwColToUse=${kwColToUse}`);
                recoveredKeywords = data.slice(startIdx).map(row => {
                  const keyword = row[kwColToUse]?.toString().trim();
                  if (!keyword) return null;
                  // Preserve ID if available (backward compatibility)
                  if (idColIdx !== -1 && row[idColIdx] != null) {
                    return { id: String(row[idColIdx]).trim(), keyword };
                  }
                  return keyword;
                }).filter(Boolean);
              }
            }

            if (recoveredKeywords.length > 0) {
              cityList = recoveredKeywords;
              originalCityList = [...recoveredKeywords];
              console.log(`✅ Recovered ${recoveredKeywords.length} keywords from ${uploadedFileName}`);
            }
          } catch (e) {
            console.error('Failed to recover keywords from uploaded file:', e);
          }
        }

        // Check again after recovery attempt
        if (cityList.length === 0) {
          console.warn('⚠️ Cannot resume - keywords not available. Please restart collection.');
          await chrome.storage.local.remove('collectionState');
          return;
        }
      }
      await restoreStateVars(storage.collectionState, {
        profileIndex: 0,
        assignedStartIndex: 0,
        assignedEndIndex: 0,
      });
      // FIX: Reload dynamicBatchSize from current settings instead of stale saved state
      const currentSettings = await chrome.storage.local.get([
        "promptsPerChat",
        "selectedModels",
        "selectedModel",
      ]);
      if (currentSettings.promptsPerChat !== undefined) {
        const newDynamicBatchSize = currentSettings.promptsPerChat || 5;
        if (newDynamicBatchSize !== dynamicBatchSize) {
          console.log(
            `🔄 Updating dynamicBatchSize from saved ${dynamicBatchSize} to current setting ${newDynamicBatchSize}`
          );
          dynamicBatchSize = newDynamicBatchSize;
          // Re-validate citiesInCurrentBatch against updated dynamicBatchSize
          if (
            citiesInCurrentBatch >= dynamicBatchSize &&
            dynamicBatchSize > 0
          ) {
            console.warn(
              `⚠️ citiesInCurrentBatch (${citiesInCurrentBatch}) >= updated dynamicBatchSize (${dynamicBatchSize}), resetting to 0`
            );
            citiesInCurrentBatch = 0;
          }
        }
      }
      // FIX: Also update model settings from current storage if changed
      if (currentSettings.selectedModels?.length > 0) {
        SELECTED_MODELS_LIST = currentSettings.selectedModels;
        CURRENT_MODEL_INDEX = 0;
        CURRENT_MODEL_NAME = SELECTED_MODELS_LIST[0];
        console.log(`🔄 Using current model setting: ${CURRENT_MODEL_NAME}`);
      } else if (currentSettings.selectedModel) {
        CURRENT_MODEL_NAME = currentSettings.selectedModel;
        SELECTED_MODELS_LIST = [currentSettings.selectedModel];
        CURRENT_MODEL_INDEX = 0;
        console.log(
          `🔄 Using current single model setting: ${CURRENT_MODEL_NAME}`
        );
      }
      console.log(
        `📋 State restored: currentIndex=${currentIndex}, cityList.length=${cityList.length}, citiesInCurrentBatch=${citiesInCurrentBatch}, dynamicBatchSize=${dynamicBatchSize}, isCollecting=${isCollecting}, model=${CURRENT_MODEL_NAME}`
      );

      // FIX: Resume collection if there's pending work, even if isCollecting was saved as false
      // This happens when user stops collection but doesn't clear data - they expect to resume
      const hasPendingWork =
        cityList.length > 0 && currentIndex < cityList.length;
      let resumeHandled = false;
      // Only auto-resume if isRunning was true (not explicitly stopped by user)
      // hasPendingWork alone is not enough - user may have stopped intentionally
      if (hasPendingWork && !isCollecting && storage.isRunning) {
        console.log(
          `🔄 Resuming interrupted collection: ${
            cityList.length - currentIndex
          } keywords remaining`
        );
        isCollecting = true;
        resumeHandled = true;
        // FIX: Immediately update storage with full collectionState so popup shows correct button states
        await chrome.storage.local.set({
          isRunning: true,
          collectionState: {
            isCollecting: true,
            currentIndex,
            totalCities: cityList.length,
            currentCity: getKeywordText(cityList[currentIndex] || ''),
            currentStatus: 'Resuming collection...',
          },
        });

        // FIX: Configure model and system prompt on resume
        // Wait for UI to be ready before configuring
        const resumeTimeoutId = setTimeout(async () => {
          pendingProcessNextCityTimeouts = pendingProcessNextCityTimeouts.filter(id => id !== resumeTimeoutId);
          if (!isCollecting) return; // Stop was clicked during wait
          try {
            await waitForUiReady(6000);
            if (!isCollecting) return; // Check again after wait
            console.log(
              `🔧 Configuring model: ${CURRENT_MODEL_NAME}, prompt: ${CURRENT_PROMPT_KEY}`
            );
            if (CURRENT_MODEL_NAME) {
              await updateStatus(
                `Re-selecting model: ${CURRENT_MODEL_NAME}...`
              );
              await selectModel(CURRENT_MODEL_NAME);
            }
            if (!isCollecting) return;
            await disableGoogleSearchGrounding();
            // Always set system instructions on resume (don't check if empty)
            await updateStatus(`Setting up system instructions...`);
            await setSystemInstructions(CURRENT_PROMPT_KEY);
            systemInstructionsSetupComplete = true;
            if (!isCollecting) return;
            await processNextCity();
          } catch (e) {
            console.error("Error configuring on resume:", e);
            if (isCollecting) await processNextCity();
          }
        }, 2000);
        pendingProcessNextCityTimeouts.push(resumeTimeoutId);
      }

      if (isCollecting && !originalCityList.length && cityList.length)
        originalCityList = [...cityList];
      // FIX: When isCollecting is already true (e.g., after account switch), also configure model/instructions
      if (isCollecting && cityList.length > 0 && !resumeHandled) {
        console.log(`🔄 Resuming with isCollecting=true, configuring model and instructions first...`);
        // FIX: Immediately update storage so popup shows correct button states
        await chrome.storage.local.set({
          isRunning: true,
          collectionState: {
            isCollecting: true,
            currentIndex,
            totalCities: cityList.length,
            currentCity: getKeywordText(cityList[currentIndex] || ''),
            currentStatus: 'Resuming after account switch...',
          },
        });
        const configResumeTimeoutId = setTimeout(async () => {
          pendingProcessNextCityTimeouts = pendingProcessNextCityTimeouts.filter(id => id !== configResumeTimeoutId);
          if (!isCollecting) return;
          try {
            await waitForUiReady(6000);
            if (!isCollecting) return;
            console.log(`🔧 Configuring model: ${CURRENT_MODEL_NAME}, prompt: ${CURRENT_PROMPT_KEY}`);
            if (CURRENT_MODEL_NAME) {
              await updateStatus(`Re-selecting model: ${CURRENT_MODEL_NAME}...`);
              await selectModel(CURRENT_MODEL_NAME);
            }
            if (!isCollecting) return;
            await disableGoogleSearchGrounding();
            // Always set system instructions on resume
            await updateStatus(`Setting up system instructions...`);
            await setSystemInstructions(CURRENT_PROMPT_KEY);
            systemInstructionsSetupComplete = true;
            startRateLimitMonitor();
            startDriveNudgeMonitor();
            startDriveAuthDialogMonitor();
            startInlinePreferenceVotingMonitor();
            startAutosaveEnabledDialogMonitor();
            startProcessingErrorSkipMonitor();
            startProcessingWatchdog();
            startInternalErrorRecoveryMonitor();
            if (!isCollecting) return;
            await processNextCity();
          } catch (e) {
            console.error("Error configuring on resume:", e);
            if (isCollecting) await processNextCity();
          }
        }, 2000);
        pendingProcessNextCityTimeouts.push(configResumeTimeoutId);
      }
    }
    restoreBatchSettings(storage);
    console.log("✅ Content script initialization complete");
    try {
      await chrome.runtime.sendMessage({ action: "contentScriptReady" });
    } catch {}
  })();
}
