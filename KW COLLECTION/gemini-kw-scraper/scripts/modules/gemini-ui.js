// Gemini KW Scraper - Gemini UI Module
// Handles interaction with Gemini's web interface

if (typeof window.GeminiUI === "undefined") {
  window.GeminiUI = {
    // Simple wait utility
    simpleWait(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    },

    // Random delay between min and max milliseconds
    async randomDelay(min = 800, max = 1500) {
      const delay = Math.floor(Math.random() * (max - min + 1)) + min;
      await this.simpleWait(delay);
      return delay;
    },

    // Type text into the Gemini input (contenteditable div)
    async typeInInput(text) {
      const input = await window.GeminiSelectors.findInput();
      if (!input) {
        throw new Error("Input element not found");
      }

      // Clear existing content
      input.innerHTML = "";
      await this.simpleWait(100);

      // Focus the input
      input.focus();
      await this.simpleWait(50);

      // For multi-line text, create separate paragraphs
      const lines = text.split("\n");

      if (lines.length === 1) {
        // Single line - simple paragraph
        const p = document.createElement("p");
        p.textContent = text;
        input.appendChild(p);
      } else {
        // Multiple lines - create paragraph for each
        lines.forEach((line, index) => {
          const p = document.createElement("p");
          if (line.trim()) {
            p.textContent = line;
          } else {
            p.innerHTML = "<br>";
          }
          input.appendChild(p);
        });
      }

      // Dispatch input events to notify Angular/framework
      input.dispatchEvent(
        new Event("input", { bubbles: true, cancelable: true })
      );
      input.dispatchEvent(
        new Event("change", { bubbles: true, cancelable: true })
      );

      // Also dispatch keyup to trigger any listeners
      input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));

      await this.simpleWait(200);
      console.log(
        "[GeminiUI] Text typed into input:",
        text.substring(0, 100) + "..."
      );
    },

    // Submit the prompt by clicking the send button
    async submitPrompt() {
      const input = await window.GeminiSelectors.findInput();
      if (!input) {
        throw new Error("Input element not found for submit");
      }

      // Check if input has content before submitting
      const hasContent = (input.textContent || input.innerText || "").trim().length > 0;
      if (!hasContent) {
        console.warn("[GeminiUI] Input is empty, skipping submit");
        return false;
      }

      // Try to find and click the send button directly (more reliable than Enter key)
      const sendBtn = await window.GeminiSelectors.findSubmitButton(2000);

      if (sendBtn) {
        // Click the send button
        sendBtn.click();
        console.log("[GeminiUI] Send button clicked");
      } else {
        // Fallback to Enter key if send button not found
        console.log("[GeminiUI] Send button not found, using Enter key fallback");
        input.focus();
        await this.simpleWait(100);

        const enterEvent = new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          charCode: 13,
        });

        input.dispatchEvent(enterEvent);
        console.log("[GeminiUI] Enter key dispatched");
      }

      // Wait for submission to register
      await this.simpleWait(1000);

      return true;
    },

    // Start a new chat session
    // Returns: true (success) or false (failed)
    async startNewChat() {
      console.log("[GeminiUI] Starting new chat...");

      // Try to find and click the new chat button
      const newChatBtn = await window.GeminiSelectors.findNewChatButton(2000);

      if (newChatBtn) {
        newChatBtn.click();
        console.log("[GeminiUI] New chat button clicked");
        await this.waitForPageReady(10000);
      } else {
        // Fallback: navigate directly to /app
        console.log("[GeminiUI] Navigating to /app directly");

        // Save collection state and set pending command before navigation
        if (window.GeminiData && window.GeminiState.isCollecting) {
          const state = window.GeminiState;
          await window.GeminiData.saveCollectionState();

          // Set pending command AND isRunning so the new page can resume
          await chrome.storage.local.set({
            isRunning: true,
            pendingCommand: {
              action: state.isPdfMode ? "startPdfCollection" : "startCollection",
              rangeStartRow: state.settings.startRow,
              rangeEndRow: state.settings.endRow,
              promptKey: state.CURRENT_PROMPT_KEY,
              keywordBatchSize: state.KEYWORD_BATCH_SIZE,
              timestamp: Date.now(),
              targetTabId: null,
            },
          });
          console.log("[GeminiUI] Collection state, pendingCommand and isRunning saved before navigation");
        }

        // Preserve current account index from URL, default to 0
        const match = window.location.href.match(/\/u\/(\d+)\//);
        const accountIndex = match ? match[1] : '0';
        window.location.href = `https://gemini.google.com/u/${accountIndex}/app`;
        // Wait for navigation (script will likely die before this completes)
        await this.simpleWait(3000);
      }

      // Select the configured mode with fallback
      const modeResult = await this.selectModeWithFallback();

      if (!modeResult) {
        console.warn("[GeminiUI] Failed to select mode in new chat");
        return false;
      }

      // Reset prompt state
      window.GeminiState.systemPromptSent = false;
      window.GeminiState.promptsInCurrentChat = 0;

      console.log("[GeminiUI] New chat ready");
      return true;
    },

    // Select the Gemini mode with fallback support for multiple modes
    // Returns: { success: true/false, reason?: string, mode?: string, allModesExhausted?: boolean }
    async selectConfiguredMode() {
      try {
        // Get the configured modes from storage (array in user-defined priority order)
        const result = await chrome.storage.local.get(['geminiModes', 'geminiMode']);

        // Support both new array format and legacy single mode
        // The array order IS the priority order (first checked = highest priority)
        let modes = result.geminiModes;
        if (!modes || !Array.isArray(modes) || modes.length === 0) {
          modes = result.geminiMode ? [result.geminiMode] : ['fast'];
        }

        console.log('[GeminiUI] Selecting from modes (priority order):', modes);

        // Track rate-limited modes locally for this selection attempt
        const rateLimitedModes = new Set();

        // Check for rate limit banner before proceeding
        if (this.hasRateLimitBanner()) {
          console.warn('[GeminiUI] Rate limit banner detected on page');
          const limitedModes = this.getRateLimitedModesFromBanner();
          if (limitedModes.size > 0) {
            limitedModes.forEach((m) => rateLimitedModes.add(m));
            console.log('[GeminiUI] Banner-limited modes detected:', Array.from(limitedModes));
          } else {
            console.log('[GeminiUI] Banner present but no explicit mode detected; not marking all modes limited');
          }
        }

        // Try each mode in user-defined priority order
        for (const mode of modes) {
          // Skip if already known to be rate-limited
          if (rateLimitedModes.has(mode)) {
            console.log(`[GeminiUI] Skipping ${mode} - already rate-limited`);
            continue;
          }

          const attemptResult = await this.attemptModeSelection(mode);

          if (attemptResult.success) {
            console.log(`[GeminiUI] Successfully selected mode: ${mode}`);
            return { success: true, mode: mode };
          }

          if (attemptResult.reason === 'RATE_LIMITED') {
            console.log(`[GeminiUI] Mode ${mode} is rate-limited, trying next...`);
            rateLimitedModes.add(mode);
            continue;
          }

          // If this mode entry is missing in current UI variant, try next selected mode
          if (attemptResult.reason === 'MODE_NOT_FOUND') {
            console.warn(`[GeminiUI] Mode option not found for ${mode}, trying next selected mode`);
            continue;
          }

          // Other failure (NO_MODE_BUTTON, ERROR)
          return attemptResult;
        }

        // All selected modes are rate-limited
        console.warn('[GeminiUI] All selected modes are rate-limited');
        return {
          success: false,
          reason: 'ALL_MODES_RATE_LIMITED',
          allModesExhausted: true
        };

      } catch (error) {
        console.error('[GeminiUI] Error selecting mode:', error);
        return { success: false, reason: 'ERROR', error: error };
      }
    },

    // Attempt to select a single specific mode
    // Returns: { success: true/false, reason?: string, mode?: string }
    async attemptModeSelection(mode) {
      const selectors = window.GeminiSelectors.MODE_SELECTORS;

      // Click the mode dropdown button to open the menu
      const modeButton = document.querySelector(selectors.modeButton);
      if (!modeButton) {
        console.warn('[GeminiUI] Mode button not found');
        return { success: false, reason: 'NO_MODE_BUTTON' };
      }

      modeButton.click();
      await this.simpleWait(500);

      // Select the appropriate mode option
      let optionSelector;
      if (mode === 'thinking') {
        optionSelector = selectors.thinkingOption;
      } else if (mode === 'pro') {
        optionSelector = selectors.proOption;
      } else {
        optionSelector = selectors.fastOption;
      }

      const optionButton = this.findVisibleModeOption(optionSelector, mode);

      if (!optionButton) {
        console.warn('[GeminiUI] Mode option not found:', mode);
        document.body.click();
        return { success: false, reason: 'MODE_NOT_FOUND' };
      }

      // Check if mode is disabled (rate-limited)
      const isDisabled = optionButton.disabled ||
        optionButton.getAttribute('aria-disabled') === 'true' ||
        (optionButton.textContent || '').toLowerCase().includes('limit reset');

      if (isDisabled) {
        console.warn('[GeminiUI] Mode is rate-limited:', mode);
        document.body.click();
        return { success: false, reason: 'RATE_LIMITED', mode: mode };
      }

      optionButton.click();
      console.log('[GeminiUI] Mode clicked:', mode);
      await this.simpleWait(500);

      // Verify mode was actually selected
      const updatedModeButton = document.querySelector(selectors.modeButton);
      if (updatedModeButton) {
        const buttonText = (updatedModeButton.textContent || '').toLowerCase();

        if (buttonText.includes('limit reset') || buttonText.includes('limit resets')) {
          console.warn('[GeminiUI] Mode selection failed - rate limit still showing');
          return { success: false, reason: 'RATE_LIMITED', mode: mode };
        }

        const modeInButton = buttonText.includes('thinking') ? 'thinking'
          : buttonText.includes('pro') ? 'pro'
          : buttonText.includes('fast') ? 'fast'
          : null;

        if (modeInButton && modeInButton !== mode) {
          console.warn(`[GeminiUI] Mode mismatch - wanted ${mode}, got ${modeInButton}`);
          return { success: false, reason: 'RATE_LIMITED', mode: mode };
        }
      }

      // Final check for rate-limit banner: only fail if it applies to this mode
      await this.simpleWait(300);
      if (this.hasRateLimitBanner()) {
        const limitedModes = this.getRateLimitedModesFromBanner();
        if (limitedModes.has(mode)) {
          console.warn('[GeminiUI] Rate limit banner confirms mode is limited:', mode);
          return { success: false, reason: 'RATE_LIMITED', mode: mode };
        }
        console.log('[GeminiUI] Rate-limit banner detected, but not for selected mode:', mode);
      }

      return { success: true, mode: mode };
    },

    // Find a visible mode option button from selector(s), with text fallback
    findVisibleModeOption(optionSelector, mode) {
      const modeSelectors = window.GeminiSelectors?.MODE_SELECTORS;
      const selectors = Array.isArray(optionSelector)
        ? optionSelector
        : String(optionSelector).split(",").map((s) => s.trim()).filter(Boolean);

      for (const selector of selectors) {
        const candidates = document.querySelectorAll(selector);
        for (const el of candidates) {
          if (this.isElementVisible(el)) {
            return el;
          }
        }
      }

      // Fallback: find any visible radio-menu item by data-test-id/text
      const modeToken = mode === "thinking" ? "thinking" : mode === "pro" ? "pro" : "fast";
      const allOptions = document.querySelectorAll(
        modeSelectors?.menuOptions
          || 'button[role="menuitemradio"][data-test-id^="bard-mode-option-"], button[role="menuitem"][data-test-id^="bard-mode-option-"], button.bard-mode-list-button[data-test-id^="bard-mode-option-"]'
      );

      for (const btn of allOptions) {
        if (!this.isElementVisible(btn)) continue;

        const testId = (btn.getAttribute("data-test-id") || "").toLowerCase();
        const text = (btn.textContent || "").toLowerCase();

        if (testId.includes(modeToken)) {
          return btn;
        }

        if (mode === "thinking" && text.includes("thinking")) return btn;
        if (mode === "fast" && text.includes("fast")) return btn;
        if (mode === "pro" && text.includes("pro") && !text.includes("thinking")) return btn;
      }

      return null;
    },

    // Check for rate limits before submitting a prompt
    // Returns: true (ok to proceed) or false (failed)
    async checkRateLimitBeforeSubmit() {
      console.log('[GeminiUI] Checking for rate limit banner before submit...');

      // Check for rate limit banner
      if (this.hasRateLimitBanner()) {
        console.warn('[GeminiUI] Rate limit banner detected before submit!');

        // Try to switch to another selected mode
        const modeResult = await this.selectConfiguredMode();
        if (modeResult.success) {
          console.log('[GeminiUI] Successfully switched to fallback mode:', modeResult.mode);
          return true;
        }

        console.warn('[GeminiUI] All modes exhausted or fallback failed:', modeResult.reason);
        return false;
      }

      return true;
    },

    // Check if rate limit banner is showing on the page
    hasRateLimitBanner() {
      // Check for thinking-limit-disclaimer element
      const disclaimer = document.querySelector('thinking-limit-disclaimer');
      if (disclaimer) {
        console.log('[GeminiUI] Found thinking-limit-disclaimer element');
        return true;
      }

      // Check for disclaimer container with limit text
      const disclaimerContainers = document.querySelectorAll('.disclaimer-container');
      for (const container of disclaimerContainers) {
        const text = (container.textContent || '').toLowerCase();
        if (text.includes('reached your') && text.includes('limit')) {
          console.log('[GeminiUI] Found disclaimer-container with limit text');
          return true;
        }
      }

      // Check for any element with rate limit title text
      const allElements = document.querySelectorAll('.title, span, div');
      for (const el of allElements) {
        const text = (el.textContent || '').toLowerCase();
        if (text.includes("you've reached your") && text.includes('model limit')) {
          console.log('[GeminiUI] Found rate limit text in element');
          return true;
        }
        if (text.includes('responses will use other models')) {
          console.log('[GeminiUI] Found "responses will use other models" text');
          return true;
        }
      }

      // Check by element structure (disclaimer inside thinking-limit-disclaimer)
      const disclaimers = document.querySelectorAll('disclaimer');
      for (const d of disclaimers) {
        const text = (d.textContent || '').toLowerCase();
        if (text.includes('limit') && text.includes('reset')) {
          console.log('[GeminiUI] Found disclaimer element with limit/reset text');
          return true;
        }
      }

      return false;
    },

    getCurrentModeFromButton() {
      const selectors = window.GeminiSelectors?.MODE_SELECTORS;
      const modeButtonSelector = selectors?.modeButton || 'button.input-area-switch';
      const modeButton = document.querySelector(modeButtonSelector);
      const buttonText = (modeButton?.textContent || '').toLowerCase();

      if (buttonText.includes('thinking')) return 'thinking';
      if (buttonText.includes('pro')) return 'pro';
      if (buttonText.includes('fast')) return 'fast';
      return null;
    },

    getRateLimitedModesFromBanner() {
      const limitedModes = new Set();

      // Scan only likely disclaimer containers for mode-specific text.
      const bannerNodes = document.querySelectorAll(
        'thinking-limit-disclaimer, .disclaimer-container, disclaimer, [class*="disclaimer"]'
      );

      let combinedText = '';
      bannerNodes.forEach((node) => {
        combinedText += ` ${(node.textContent || '').toLowerCase()}`;
      });

      if (!combinedText.trim()) return limitedModes;

      if (combinedText.includes('thinking model limit') || combinedText.includes('thinking mode limit')) {
        limitedModes.add('thinking');
      }

      if (combinedText.includes('pro model limit') || combinedText.includes('pro mode limit')) {
        limitedModes.add('pro');
      }

      // Generic "model limit" message with no explicit mode: attribute it to currently selected mode.
      if (
        limitedModes.size === 0 &&
        combinedText.includes('model limit') &&
        combinedText.includes('responses will use other models')
      ) {
        const currentMode = this.getCurrentModeFromButton();
        if (currentMode && currentMode !== 'fast') {
          limitedModes.add(currentMode);
        }
      }

      return limitedModes;
    },

    collectRateLimitTextSources() {
      const sources = [];
      const selectors = window.GeminiSelectors?.MODE_SELECTORS;
      const modeOptionsSelector = selectors?.menuOptions
        || 'button[role="menuitemradio"][data-test-id^="bard-mode-option-"], button[role="menuitem"][data-test-id^="bard-mode-option-"], button.bard-mode-list-button[data-test-id^="bard-mode-option-"]';

      // 1. Mode button text
      if (selectors) {
        const modeButton = document.querySelector(selectors.modeButton);
        if (modeButton) {
          sources.push(modeButton.textContent || '');
        }
      }

      // 2. Banner/disclaimer nodes
      const bannerNodes = document.querySelectorAll(
        'thinking-limit-disclaimer, .disclaimer-container, disclaimer, [class*="disclaimer"]'
      );
      bannerNodes.forEach(node => sources.push(node.textContent || ''));

      // 3. Mode option buttons (they show reset times when rate-limited)
      const modeOptions = document.querySelectorAll(modeOptionsSelector);
      modeOptions.forEach(btn => sources.push(btn.textContent || ''));

      return sources;
    },

    parseAbsoluteResetTime(combinedText) {
      const normalizedText = String(combinedText || '')
        .replace(/[\u00a0\u202f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const monthMap = {
        jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
        jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
      };
      const patterns = [
        /resets?\s+(?:on\s+)?(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?[a-z]*[,.]?\s*(\d{1,2}):(\d{2})(?:\s*([AP]\.?M\.?))?/i,
        /resets?\s+(?:on\s+)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?[a-z]*\s+(\d{1,2})[,.]?\s*(\d{1,2}):(\d{2})(?:\s*([AP]\.?M\.?))?/i
      ];

      for (const pattern of patterns) {
        const match = normalizedText.match(pattern);
        if (!match) continue;

        const isMonthFirst = /^[A-Za-z]/.test(match[1]);
        const monthStr = isMonthFirst ? match[1] : match[2];
        const day = parseInt(isMonthFirst ? match[2] : match[1], 10);
        let hour = parseInt(match[3], 10);
        const minute = parseInt(match[4], 10);
        const meridiem = (match[5] || '').replace(/\./g, '').toLowerCase();
        const month = monthMap[monthStr.toLowerCase().slice(0, 3)];

        if (!Number.isInteger(day) || !Number.isInteger(hour) || !Number.isInteger(minute) || month === undefined) {
          continue;
        }

        if (meridiem === 'pm' && hour < 12) {
          hour += 12;
        } else if (meridiem === 'am' && hour === 12) {
          hour = 0;
        }

        const now = new Date();
        let resetDate = new Date(now.getFullYear(), month, day, hour, minute, 0, 0);

        // If the parsed date is in the past, it may refer to next year.
        if (resetDate.getTime() < now.getTime() - 60000) {
          resetDate = new Date(now.getFullYear() + 1, month, day, hour, minute, 0, 0);
        }

        return resetDate;
      }

      return null;
    },

    parseResetTimeFromText(combinedText) {
      const normalizedText = String(combinedText || '')
        .replace(/[\u00a0\u202f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const lowerText = normalizedText.toLowerCase();

      // Must have rate-limit related text to proceed
      if (!lowerText.includes('limit') || !lowerText.includes('reset')) {
        return null;
      }

      // --- Strategy 1: Absolute date/time ---
      const resetDate = this.parseAbsoluteResetTime(normalizedText);
      if (resetDate) {
        // Add 2-minute buffer
        const resumeTimestamp = resetDate.getTime() + (2 * 60 * 1000);
        const totalMinutes = Math.max(1, Math.ceil((resumeTimestamp - Date.now()) / 60000));

        console.log(`[GeminiUI] Parsed absolute reset time: ${resetDate.toLocaleString()} (+2min buffer = ${totalMinutes} min from now)`);

        return { totalMinutes, resumeTimestamp };
      }

      // --- Strategy 2: Relative time ---
      // Pattern: "resets in X hours", "resets in X minutes"
      let relativeMinutes = 0;

      const hourMatch = lowerText.match(/(\d+)\s*hour/);
      if (hourMatch) {
        relativeMinutes += parseInt(hourMatch[1], 10) * 60;
      }

      const minuteMatch = lowerText.match(/(\d+)\s*minute/);
      if (minuteMatch) {
        relativeMinutes += parseInt(minuteMatch[1], 10);
      }

      if (relativeMinutes > 0) {
        relativeMinutes += 2; // buffer
        console.log(`[GeminiUI] Parsed relative reset time: ${relativeMinutes} minutes (including 2min buffer)`);
        return {
          totalMinutes: relativeMinutes,
          resumeTimestamp: Date.now() + (relativeMinutes * 60 * 1000)
        };
      }

      return null;
    },

    // Parse the rate limit reset time from DOM elements
    // Supports absolute formats like:
    // - "Limit resets on 12 Mar, 15:22"
    // - "Limit resets Mar 15, 10:25 AM"
    // And relative formats like: "resets in 3 hours", "resets in 45 minutes"
    // Returns: { totalMinutes, resumeTimestamp } or null if no parseable time found
    async parseRateLimitResetTime() {
      let combinedText = this.collectRateLimitTextSources().join(' ');
      let parsedResetInfo = this.parseResetTimeFromText(combinedText);
      if (parsedResetInfo) {
        return parsedResetInfo;
      }

      // If the reset time only appears inside the mode menu, open it briefly and try again.
      const selectors = window.GeminiSelectors?.MODE_SELECTORS;
      const modeButton = selectors ? document.querySelector(selectors.modeButton) : null;
      const hasVisibleMenuOptions = Array.from(
        document.querySelectorAll(
          selectors?.menuOptions
            || 'button[role="menuitemradio"][data-test-id^="bard-mode-option-"], button[role="menuitem"][data-test-id^="bard-mode-option-"], button.bard-mode-list-button[data-test-id^="bard-mode-option-"]'
        )
      ).some((btn) => this.isElementVisible(btn));

      if (!hasVisibleMenuOptions && modeButton) {
        modeButton.click();
        await this.simpleWait(350);
        combinedText = this.collectRateLimitTextSources().join(' ');
        parsedResetInfo = this.parseResetTimeFromText(combinedText);
        document.body.click();
        await this.simpleWait(150);

        if (parsedResetInfo) {
          return parsedResetInfo;
        }
      }

      // No parseable time found - return null (caller will stop collection)
      console.warn('[GeminiUI] Rate limit text found but no parseable reset time');
      return null;
    },

    // Select mode with fallback support for multiple modes
    // Returns: true (success) or false (failed)
    async selectModeWithFallback() {
      const result = await this.selectConfiguredMode();
      return result.success;
    },

    // Basic visibility check to avoid clicking detached/hidden menu items
    isElementVisible(el) {
      if (!el || !el.isConnected) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      if (parseFloat(style.opacity || "1") === 0) return false;
      if (el.getAttribute("aria-hidden") === "true") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    },

    // Wait for the page to be ready (input element available)
    async waitForPageReady(timeout = 10000) {
      console.log("[GeminiUI] Waiting for page ready...");
      const startTime = Date.now();

      while (Date.now() - startTime < timeout) {
        const input = await window.GeminiSelectors.findInput(500);
        if (input) {
          console.log("[GeminiUI] Page is ready");
          return true;
        }
        await this.simpleWait(200);
      }

      console.warn("[GeminiUI] Page ready timeout");
      return false;
    },

    // Clear the input field
    async clearInput() {
      const input = await window.GeminiSelectors.findInput();
      if (input) {
        input.innerHTML = "<p><br></p>";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        console.log("[GeminiUI] Input cleared");
      }
    },

    // Check if we're on the correct Gemini page (any account index)
    isOnGeminiApp() {
      const url = window.location.href;
      // Match any account index: /u/0/, /u/1/, /u/5/, etc.
      const geminiAppPattern = /https:\/\/gemini\.google\.com\/u\/\d+\/(app|$)/;
      const geminiPagePattern = /https:\/\/gemini\.google\.com\/u\/\d+\//;
      // Also match simple /app URL (without /u/X/)
      const simpleAppPattern = /https:\/\/gemini\.google\.com\/app/;
      // Match base URL (with or without trailing slash)
      const baseUrlPattern = /^https:\/\/gemini\.google\.com\/?$/;
      return (
        geminiAppPattern.test(url) ||
        simpleAppPattern.test(url) ||
        baseUrlPattern.test(url) ||
        (geminiPagePattern.test(url) && !url.includes("/faq"))
      );
    },

    // Navigate to Gemini app if not there
    async navigateToGeminiApp() {
      if (!this.isOnGeminiApp()) {
        console.log("[GeminiUI] Navigating to Gemini app...");
        // Preserve current account index from URL, default to 0
        const match = window.location.href.match(/\/u\/(\d+)\//);
        const accountIndex = match ? match[1] : '0';
        window.location.href = `https://gemini.google.com/u/${accountIndex}/app`;
        await this.simpleWait(3000);
        return true;
      }
      return false;
    },

    // Paste a PDF file into the Gemini chatbox via clipboard DataTransfer.
    // Verifies upload success by checking for the file-preview chip in the DOM.
    async pastePdfFile(base64Data, fileName) {
      console.log("[GeminiUI] Pasting PDF:", fileName);

      const input = await window.GeminiSelectors.findInput();
      if (!input) {
        throw new Error("Input element not found for PDF paste");
      }

      // Convert base64 to Uint8Array
      const binary = atob(base64Data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      // Create File object
      const file = new File([bytes], fileName, { type: "application/pdf" });

      // Focus the input
      input.focus();
      await this.simpleWait(200);

      // Try each paste method and verify via file-preview chip appearance
      const methods = [
        {
          name: "clipboard-paste",
          execute: async () => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(file);
            const pasteEvent = new ClipboardEvent("paste", {
              bubbles: true, cancelable: true, clipboardData: dataTransfer,
            });
            input.dispatchEvent(pasteEvent);
          },
        },
        {
          name: "drop-event",
          execute: async () => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(file);
            input.dispatchEvent(new DragEvent("dragenter", {
              bubbles: true, cancelable: true, dataTransfer,
            }));
            await this.simpleWait(100);
            input.dispatchEvent(new DragEvent("dragover", {
              bubbles: true, cancelable: true, dataTransfer,
            }));
            await this.simpleWait(100);
            input.dispatchEvent(new DragEvent("drop", {
              bubbles: true, cancelable: true, dataTransfer,
            }));
          },
        },
        {
          name: "file-input",
          execute: async () => {
            const fileInputs = document.querySelectorAll('input[type="file"]');
            if (fileInputs.length === 0) throw new Error("No file input found");
            const dt = new DataTransfer();
            dt.items.add(file);
            fileInputs[0].files = dt.files;
            fileInputs[0].dispatchEvent(new Event("change", { bubbles: true }));
          },
        },
      ];

      let uploadConfirmed = false;

      for (const method of methods) {
        try {
          console.log(`[GeminiUI] Trying paste method: ${method.name}`);
          await method.execute();
          console.log(`[GeminiUI] ${method.name} dispatched, checking for file preview...`);

          // Verify: wait for the uploader-file-preview chip to appear in DOM
          const previewCheck = await this._waitForPreviewAppear(fileName, 8000);
          if (previewCheck.appeared) {
            console.log(`[GeminiUI] Upload confirmed via file-preview chip (method: ${method.name})`);
            uploadConfirmed = true;
            break;
          }

          console.warn(`[GeminiUI] ${method.name}: file preview not detected, trying next method...`);
        } catch (err) {
          console.warn(`[GeminiUI] ${method.name} failed:`, err.message);
        }
      }

      if (!uploadConfirmed) {
        console.error("[GeminiUI] All paste methods failed to produce file-preview chip");
        throw new Error("Unable to paste PDF file into Gemini chatbox - no file preview appeared");
      }

      return true;
    },

    // Wait for the send button to become enabled (not disabled)
    async waitForSendButtonEnabled(timeout = 60000) {
      console.log("[GeminiUI] Waiting for send button to be enabled...");
      const startTime = Date.now();

      while (Date.now() - startTime < timeout) {
        // Check for the send button container
        const sendContainer = document.querySelector('.send-button-container');
        const sendButton = document.querySelector('.send-button');

        if (sendContainer && sendButton) {
          // Check if NOT disabled
          const containerDisabled = sendContainer.classList.contains('disabled');
          const buttonDisabled = sendButton.getAttribute('aria-disabled') === 'true';

          if (!containerDisabled && !buttonDisabled) {
            console.log("[GeminiUI] Send button is now enabled");
            return true;
          }
        }

        await this.simpleWait(500);
      }

      console.warn("[GeminiUI] Timeout waiting for send button to be enabled");
      return false;
    },

    _normalizePreviewText(text) {
      return String(text || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
    },

    _getPdfPreviewState(fileName) {
      const previewNodes = Array.from(
        document.querySelectorAll(
          "uploader-file-preview [data-test-id=\"file-preview\"], [data-test-id=\"file-preview\"]"
        )
      );

      const normalizedFileName = this._normalizePreviewText(fileName);
      const previews = previewNodes.map((node) => {
        const nameEl = node.querySelector('[data-test-id="file-name"]');
        const title = nameEl?.getAttribute("title") || node.getAttribute("title") || "";
        const visibleName = (nameEl?.textContent || "").replace(/\s+/g, " ").trim();
        const removeLabel =
          node.querySelector('[data-test-id="cancel-button"]')?.getAttribute("aria-label") || "";

        // Detect file type indicator (e.g. "PDF") and file icon image
        const fileTypeEl = node.querySelector('.file-type');
        const fileType = (fileTypeEl?.textContent || "").trim().toUpperCase();
        const hasFileIcon = !!node.querySelector('[data-test-id="file-icon-img"], .file-icon');
        const hasCancelButton = !!node.querySelector('[data-test-id="cancel-button"]');

        const combinedText = `${title} ${visibleName} ${removeLabel} ${node.textContent || ""}`;
        return {
          title,
          visibleName,
          removeLabel,
          fileType,
          hasFileIcon,
          hasCancelButton,
          normalizedText: this._normalizePreviewText(combinedText),
        };
      });

      const matchedPreview = normalizedFileName
        ? previews.find((preview) =>
            preview.normalizedText.includes(normalizedFileName) ||
            normalizedFileName.includes(this._normalizePreviewText(preview.title || preview.visibleName))
          ) || null
        : (previews[previews.length - 1] || null);

      // Upload is fully rendered when the preview has file icon and cancel button
      const isFullyRendered = matchedPreview
        ? (matchedPreview.hasFileIcon && matchedPreview.hasCancelButton)
        : false;

      const signature = previews
        .map((preview) =>
          `${preview.title || preview.visibleName}:${preview.fileType}:${preview.hasFileIcon}:${preview.normalizedText.length}`
        )
        .join("|");

      return {
        previewCount: previews.length,
        hasMatch: !!matchedPreview,
        isFullyRendered,
        fileType: matchedPreview?.fileType || "",
        signature: `${signature}|count:${previews.length}`,
      };
    },

    // Quick check: did a file preview chip appear after paste? (confirms paste method worked)
    async _waitForPreviewAppear(fileName, timeoutMs = 10000) {
      const startTime = Date.now();
      while (Date.now() - startTime < timeoutMs) {
        const state = this._getPdfPreviewState(fileName);
        if (state.previewCount > 0 && state.hasMatch) {
          console.log(
            `[GeminiUI] File preview detected after ${Date.now() - startTime}ms `
            + `(rendered=${state.isFullyRendered}, type=${state.fileType})`
          );
          return { appeared: true, state };
        }
        await this.simpleWait(300);
      }
      console.warn(`[GeminiUI] File preview not detected within ${timeoutMs}ms`);
      return { appeared: false, state: null };
    },

    _isComposerSendReady() {
      if (window.GeminiParser?.isSendButtonEnabled) {
        return window.GeminiParser.isSendButtonEnabled();
      }

      const sendContainer = document.querySelector(".send-button-container");
      const sendButton = document.querySelector(".send-button, button[data-test-id=\"send-button\"]");

      if (!sendButton) return false;

      const ariaLabel = (sendButton.getAttribute("aria-label") || "").toLowerCase();
      const isStopButton = sendButton.classList.contains("stop") || ariaLabel.includes("stop");
      const containerDisabled = sendContainer?.classList.contains("disabled") || false;
      const buttonDisabled =
        sendButton.disabled || sendButton.getAttribute("aria-disabled") === "true";

      return !isStopButton && !containerDisabled && !buttonDisabled;
    },

    async waitForPdfUploadReady(fileName, fallbackMs = 30000, stableMs = 2500) {
      const fallbackSeconds = Math.ceil(fallbackMs / 1000);
      console.log(
        `[GeminiUI] Waiting for PDF upload readiness: ${fileName} `
        + `(activity-based, fallback ${fallbackSeconds}s)`
      );

      const startTime = Date.now();
      let lastSignature = "";
      let signatureStableSince = null;
      let previewSeen = false;
      let sendReadySeen = false;
      let lastStatusLogAt = startTime;

      while (Date.now() - startTime < fallbackMs) {
        if (window.GeminiState?.shouldStop || (window.GeminiState && !window.GeminiState.isCollecting)) {
          return { ready: false, stopped: true, usedFallback: false };
        }

        const previewState = this._getPdfPreviewState(fileName);
        const sendReady = this._isComposerSendReady();
        const signature = `${previewState.signature}|sendReady:${sendReady}`;

        if (previewState.hasMatch) previewSeen = true;
        if (sendReady) sendReadySeen = true;

        if (signature !== lastSignature) {
          lastSignature = signature;
          signatureStableSince = Date.now();
        }

        const stableForMs = signatureStableSince ? (Date.now() - signatureStableSince) : 0;

        // Success: preview matches, fully rendered (icon + cancel button), send ready, stable
        if (previewState.hasMatch && sendReady && stableForMs >= stableMs) {
          const fullyRendered = previewState.isFullyRendered;
          console.log(
            `[GeminiUI] PDF upload ready after ${Math.ceil((Date.now() - startTime) / 1000)}s `
            + `(preview stable ${Math.ceil(stableForMs / 1000)}s, `
            + `fullyRendered=${fullyRendered}, fileType=${previewState.fileType})`
          );
          return {
            ready: true,
            usedFallback: false,
            fullyRendered,
            fileType: previewState.fileType,
            elapsedMs: Date.now() - startTime,
            previewSeen,
            sendReadySeen,
          };
        }

        if (Date.now() - lastStatusLogAt >= 5000) {
          console.log(
            `[GeminiUI] Upload still settling: elapsed=${Math.floor((Date.now() - startTime) / 1000)}s, `
            + `previewDetected=${previewState.hasMatch}, fullyRendered=${previewState.isFullyRendered}, `
            + `fileType=${previewState.fileType}, sendReady=${sendReady}, `
            + `stableFor=${Math.floor(stableForMs / 1000)}s`
          );
          lastStatusLogAt = Date.now();
        }

        await this.simpleWait(500);
      }

      const previewState = this._getPdfPreviewState(fileName);
      const sendReady = this._isComposerSendReady();
      console.warn(
        `[GeminiUI] PDF upload readiness fallback reached after ${fallbackSeconds}s. `
        + `Proceeding with previewDetected=${previewState.hasMatch}, sendReady=${sendReady}`
      );
      return {
        ready: true,
        usedFallback: true,
        elapsedMs: Date.now() - startTime,
        previewSeen: previewSeen || previewState.hasMatch,
        sendReadySeen: sendReadySeen || sendReady,
      };
    },

    // Scroll to bottom of response area with smooth animation
    scrollToBottom() {
      const responseArea = document.querySelector(
        ".conversation-container, .chat-container, main"
      );
      if (responseArea) {
        responseArea.scrollTo({
          top: responseArea.scrollHeight,
          behavior: 'smooth'
        });
      }
    },

    // Check if input is empty
    async isInputEmpty() {
      const input = await window.GeminiSelectors.findInput();
      if (!input) return true;

      const text = input.textContent || input.innerText || "";
      return text.trim().length === 0;
    },

    // Get current input text
    async getInputText() {
      const input = await window.GeminiSelectors.findInput();
      if (!input) return "";
      return input.textContent || input.innerText || "";
    },

    // Auto-click the "Agree" button on upload image disclaimer dialog
    autoClickUploadDisclaimer() {
      const agreeButton = document.querySelector('[data-test-id="upload-image-agree-button"]');
      if (agreeButton) {
        console.log("[GeminiUI] Upload disclaimer dialog detected, clicking Agree...");
        agreeButton.click();
        return true;
      }
      return false;
    },

    // Start watching for upload disclaimer dialog
    startDisclaimerObserver() {
      // Check immediately in case dialog is already present
      this.autoClickUploadDisclaimer();

      // Set up MutationObserver to watch for the dialog
      if (this._disclaimerObserver) {
        return; // Already observing
      }

      this._disclaimerObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.addedNodes.length > 0) {
            // Check if any added node contains the disclaimer dialog
            for (const node of mutation.addedNodes) {
              if (node.nodeType === Node.ELEMENT_NODE) {
                // Check the node itself and its descendants
                if (node.querySelector?.('[data-test-id="upload-image-agree-button"]') ||
                    node.getAttribute?.('data-test-id') === 'upload-image-agree-button') {
                  this.autoClickUploadDisclaimer();
                  return;
                }
              }
            }
          }
        }
      });

      this._disclaimerObserver.observe(document.body, {
        childList: true,
        subtree: true
      });

      console.log("[GeminiUI] Upload disclaimer observer started");
    },

    // Stop watching for upload disclaimer dialog
    stopDisclaimerObserver() {
      if (this._disclaimerObserver) {
        this._disclaimerObserver.disconnect();
        this._disclaimerObserver = null;
        console.log("[GeminiUI] Upload disclaimer observer stopped");
      }
    }
  };

  // Auto-start the disclaimer observer when module loads
  window.GeminiUI.startDisclaimerObserver();

  console.log("[GeminiUI] UI module initialized");
}
