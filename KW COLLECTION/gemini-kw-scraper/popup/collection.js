// Gemini KW Scraper - Popup Collection Module
// Handles start/stop collection and download functionality

if (typeof window.PopupCollection === "undefined") {
  window.PopupCollection = {
    // State
    isRunning: false,
    stopRequested: false,

    // DOM elements
    elements: {},

    // Lifetime stats defaults/normalization
    getDefaultLifetimeStats() {
      return {
        promptsSent: 0,
        foldersCompleted: 0,
      };
    },

    normalizeLifetimeStats(stats) {
      const prompts = Number(stats?.promptsSent);
      const folders = Number(stats?.foldersCompleted);
      return {
        promptsSent: Number.isFinite(prompts) && prompts > 0 ? Math.floor(prompts) : 0,
        foldersCompleted: Number.isFinite(folders) && folders > 0 ? Math.floor(folders) : 0,
      };
    },

    getActiveCooldownResumeTimestamp(result = {}) {
      const legacyResumeTimestamp = Number(result?.cooldownResumeTimestamp);
      if (
        result?.cooldownActive &&
        Number.isFinite(legacyResumeTimestamp) &&
        legacyResumeTimestamp > Date.now()
      ) {
        return legacyResumeTimestamp;
      }

      const storedResumeTimestamp = Number(result?.cooldownState?.resumeTimestamp);
      if (
        result?.cooldownState?.active &&
        Number.isFinite(storedResumeTimestamp) &&
        storedResumeTimestamp > Date.now()
      ) {
        return storedResumeTimestamp;
      }

      return null;
    },

    hasResumableCollectionState(collectionState) {
      if (!collectionState || typeof collectionState !== "object") {
        return false;
      }

      const now = Date.now();
      const resumeExpiresAt = Number(collectionState.resumeExpiresAt);
      if (Number.isFinite(resumeExpiresAt) && resumeExpiresAt > now) {
        return true;
      }

      const timestamp = Number(collectionState.timestamp);
      if (!Number.isFinite(timestamp) || timestamp <= 0) {
        return false;
      }

      let maxAge = 600000;
      const cooldownResumeTimestamp = Number(collectionState.cooldownResumeTimestamp);
      if (
        collectionState.isCooldown &&
        Number.isFinite(cooldownResumeTimestamp)
      ) {
        maxAge = Math.max(maxAge, cooldownResumeTimestamp - timestamp + 300000);
      }

      return now - timestamp < maxAge;
    },

    getResumeProgress(progressData, collectionState, expectedTotal = null) {
      if (!this.hasResumableCollectionState(collectionState)) {
        return null;
      }

      const current = Number(progressData?.current);
      const total = Number(progressData?.total);
      if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(current) || current < 0) {
        return null;
      }

      if (
        Number.isFinite(expectedTotal) &&
        expectedTotal > 0 &&
        Math.floor(total) !== Math.floor(expectedTotal)
      ) {
        return null;
      }

      const safeTotal = Math.floor(total);
      return {
        current: Math.min(safeTotal, Math.max(0, Math.floor(current))),
        total: safeTotal,
      };
    },

    // Initialize collection module
    init(elements) {
      this.elements = elements;
      this.setupEventListeners();
      this.restoreState();
      console.log("[PopupCollection] Collection initialized");
    },

    // Setup event listeners
    setupEventListeners() {
      const { runBtn, stopBtn, downloadBtn, clearBtn, resetBtn } =
        this.elements;

      if (runBtn) {
        runBtn.addEventListener("click", () => this.startCollection());
      }

      if (stopBtn) {
        stopBtn.addEventListener("click", () => this.stopCollection());
      }

      if (downloadBtn) {
        downloadBtn.addEventListener("click", () => this.downloadResults());
      }

      if (clearBtn) {
        clearBtn.addEventListener("click", () => this.clearStorage());
      }

      if (resetBtn) {
        resetBtn.addEventListener("click", () => this.resetAll());
      }

      // Download format toggle
      const downloadFormatZip = document.getElementById('downloadFormatZip');
      const downloadFormatFiles = document.getElementById('downloadFormatFiles');
      if (downloadFormatZip && downloadFormatFiles) {
        const setDownloadFormat = async (format) => {
          await chrome.storage.local.set({ pdfDownloadFormat: format });
          if (format === 'zip') {
            downloadFormatZip.classList.add('active');
            downloadFormatFiles.classList.remove('active');
          } else {
            downloadFormatFiles.classList.add('active');
            downloadFormatZip.classList.remove('active');
          }
        };
        downloadFormatZip.addEventListener('click', () => setDownloadFormat('zip'));
        downloadFormatFiles.addEventListener('click', () => setDownloadFormat('files'));

        // Restore saved preference
        chrome.storage.local.get(['pdfDownloadFormat'], (res) => {
          if (res.pdfDownloadFormat === 'files') setDownloadFormat('files');
        });
      }

      // Folder progress toggle
      const folderProgressToggle = document.getElementById('folderProgressToggle');
      const folderProgressList = document.getElementById('folderProgressList');
      const folderProgressIcon = document.getElementById('folderProgressIcon');
      if (folderProgressToggle && folderProgressList) {
        folderProgressToggle.addEventListener('click', () => {
          const isHidden = folderProgressList.style.display === 'none';
          folderProgressList.style.display = isHidden ? 'flex' : 'none';
          if (folderProgressIcon) {
            folderProgressIcon.classList.toggle('expanded', isHidden);
          }
        });
      }

      // Listen for messages from content script
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        this.handleMessage(message);
      });
    },

    // Restore state from storage
    async restoreState() {
      const result = await chrome.storage.local.get([
        "progressData",
        "currentStatus",
        "uploadedFileRowCount",
        "isRunning",
        "cityData",
        "pdfModeEnabled",
        "pdfJsonData",
        "pdfFilesMeta",
        "pdfFilesCount",
        "repetitionCount",
        "lifetimeStats",
        "cooldownActive",
        "cooldownResumeTimestamp",
        "cooldownState",
        "collectionState",
      ]);

      // Check for active cooldown first
      const cooldownResumeTimestamp = this.getActiveCooldownResumeTimestamp(result);
      if (cooldownResumeTimestamp) {
        this.startCooldownDisplay(cooldownResumeTimestamp);
        this.isRunning = true;
        window.PopupUI.setButtonStates(true);

        // Still restore progress display
        if (result.progressData && result.progressData.total > 0) {
          window.PopupUI.updateProgress(result.progressData.current, result.progressData.total);
        }
        if (result.lifetimeStats && window.PopupUI.updateLifetimeStats) {
          window.PopupUI.updateLifetimeStats(
            this.normalizeLifetimeStats(result.lifetimeStats)
          );
        }
        return;
      }

      if (result.cooldownActive || result.cooldownResumeTimestamp || result.cooldownState?.active) {
        chrome.storage.local
          .remove(["cooldownActive", "cooldownResumeTimestamp", "cooldownState"])
          .catch(() => {});
      }

      const isPdfMode = !!result.pdfModeEnabled;
      const hasResumableState = this.hasResumableCollectionState(result.collectionState);
      if (window.PopupUI.setPdfModeUI) {
        window.PopupUI.setPdfModeUI(isPdfMode);
      }
      if (window.PopupUI.updateLifetimeStats) {
        window.PopupUI.updateLifetimeStats(
          this.normalizeLifetimeStats(result.lifetimeStats)
        );
      }

      if (isPdfMode) {
        const inferredCompletedFiles = this.getCompletedPdfFileCount(
          result.pdfFilesMeta || [],
          result.pdfJsonData || [],
          result.repetitionCount || 1
        );
        const resumeProgress = this.getResumeProgress(
          result.progressData,
          result.collectionState,
          result.pdfFilesCount || 0
        );
        const processed = inferredCompletedFiles;
        const total = resumeProgress
          ? resumeProgress.total
          : (result.progressData?.total || result.pdfFilesCount || result.pdfFilesMeta?.length || 0);
        window.PopupUI.updateProgress(processed, total);
        window.PopupUI.updateStorageCount(this.getPdfLogicalCollectedCount(result.pdfJsonData || []));

        const statusText = result.currentStatus || (hasResumableState ? "Ready to resume" : "Ready To Start");
        const lower = statusText.toLowerCase();
        let running = !!result.isRunning;
        let uiState = running ? "running" : "ready";

        if (lower.includes("complete")) {
          running = false;
          uiState = "complete";
          chrome.storage.local.set({ isRunning: false }).catch(() => {});
        } else if (lower.includes("processing")) {
          // Do not infer running=true from text on restore.
          // Respect persisted isRunning state to avoid accidental resume after manual stop.
          uiState = running ? "processing" : "paused";
        } else if (!running && (processed > 0 || hasResumableState)) {
          uiState = lower.includes("error") ? "error" : "paused";
        }

        this.isRunning = running;
        window.PopupUI.setStatus(statusText, uiState);
        window.PopupUI.setButtonStates(running);
        return;
      }

      // Non-PDF mode restore
      const resumeProgress = this.getResumeProgress(
        result.progressData,
        result.collectionState
      );
      if (resumeProgress) {
        window.PopupUI.updateProgress(resumeProgress.current, resumeProgress.total);
      } else if (result.progressData && result.progressData.total > 0) {
        const { current, total } = result.progressData;
        window.PopupUI.updateProgress(current, total);
      } else if (result.uploadedFileRowCount > 0) {
        window.PopupUI.updateProgress(0, result.uploadedFileRowCount);
      }

      if (result.isRunning && result.currentStatus) {
        window.PopupUI.setStatus(result.currentStatus, "running");
      } else if (result.currentStatus && (resumeProgress || hasResumableState || result.progressData?.current > 0)) {
        const lower = result.currentStatus.toLowerCase();
        window.PopupUI.setStatus(result.currentStatus, lower.includes("error") ? "error" : "paused");
      } else if (result.progressData && result.progressData.current > 0) {
        window.PopupUI.setStatus("Collection stopped", "paused");
      } else {
        window.PopupUI.setStatus("Ready To Start", "ready");
      }

      if (result.cityData) {
        window.PopupUI.updateStorageCount(result.cityData.length);
      }

      this.isRunning = result.isRunning || false;
      window.PopupUI.setButtonStates(this.isRunning);
    },

    // In PDF mode, count unique PDF results (file+repetition), not raw block count
    getPdfLogicalCollectedCount(pdfJsonData) {
      if (!Array.isArray(pdfJsonData) || pdfJsonData.length === 0) return 0;
      return new Set(
        pdfJsonData.map((item) => {
          const fileKey = item?.relativePath
            || `${item?.folderName || "Ungrouped"}/${item?.fileName || ""}`;
          return `${fileKey}__rep_${item?.repetition || 1}`;
        })
      ).size;
    },

    normalizePdfMetaEntry(entry) {
      const fileName = String(entry?.name || entry?.fileName || "");
      const folderName = String(entry?.folderName || "").trim() || "Ungrouped";
      const relativePath = String(entry?.relativePath || `${folderName}/${fileName}`).replace(/\\/g, "/");

      return {
        name: fileName,
        folderName,
        relativePath,
      };
    },

    comparePdfMetaEntries(a, b) {
      const folderCmp = a.folderName.localeCompare(b.folderName, undefined, {
        sensitivity: "base",
        numeric: true,
      });
      if (folderCmp !== 0) return folderCmp;

      const aDir = a.relativePath.replace(/\/[^/]*$/, "");
      const bDir = b.relativePath.replace(/\/[^/]*$/, "");
      const dirCmp = aDir.localeCompare(bDir, undefined, {
        sensitivity: "base",
        numeric: true,
      });
      if (dirCmp !== 0) return dirCmp;

      return a.name.localeCompare(b.name, undefined, {
        sensitivity: "base",
        numeric: true,
      });
    },

    getCompletedPdfFileCount(pdfFilesMeta, pdfJsonData, repetitionCount = 1) {
      if (!Array.isArray(pdfFilesMeta) || pdfFilesMeta.length === 0 || !Array.isArray(pdfJsonData) || pdfJsonData.length === 0) {
        return 0;
      }

      const orderedFiles = pdfFilesMeta
        .map((entry) => this.normalizePdfMetaEntry(entry))
        .sort((a, b) => this.comparePdfMetaEntries(a, b));

      const blockGroups = new Map();
      for (const item of pdfJsonData) {
        const folderName = String(item?.folderName || "").trim() || "Ungrouped";
        const relativePath = String(item?.relativePath || `${folderName}/${item?.fileName || ""}`).replace(/\\/g, "/");
        const repetition = Math.max(1, parseInt(item?.repetition, 10) || 1);
        const blockIndex = Math.max(1, parseInt(item?.blockIndex, 10) || 1);
        const blockCount = Math.max(1, parseInt(item?.blockCount, 10) || 1);
        const repKey = `${relativePath}__rep_${repetition}`;

        if (!blockGroups.has(repKey)) {
          blockGroups.set(repKey, {
            relativePath,
            blockCount,
            blocks: new Set(),
          });
        }

        const group = blockGroups.get(repKey);
        group.blockCount = Math.max(group.blockCount, blockCount);
        group.blocks.add(blockIndex);
      }

      const completedRepsByPath = new Map();
      for (const group of blockGroups.values()) {
        if (group.blocks.size < group.blockCount) continue;
        completedRepsByPath.set(
          group.relativePath,
          (completedRepsByPath.get(group.relativePath) || 0) + 1
        );
      }

      let completedFiles = 0;
      const requiredRepetitions = Math.max(1, parseInt(repetitionCount, 10) || 1);
      for (const file of orderedFiles) {
        const completedReps = completedRepsByPath.get(file.relativePath) || 0;
        if (completedReps < requiredRepetitions) break;
        completedFiles++;
      }

      return completedFiles;
    },

    // Start collection
    async startCollection() {
      // CHECK: Is PDF mode enabled?
      const { pdfModeEnabled, pdfFilesCount, pdfWaitTime, pdfAlwaysSendSystemPrompt } =
          await chrome.storage.local.get([
              'pdfModeEnabled', 'pdfFilesCount', 'pdfWaitTime', 'pdfAlwaysSendSystemPrompt'
          ]);

      if (pdfModeEnabled) {
          return this.startPdfCollection(pdfFilesCount, pdfWaitTime, pdfAlwaysSendSystemPrompt);
      }

      const { runBtn, stopBtn, startRowInput, endRowInput } = this.elements;
      const { collectionState, progressData } = await chrome.storage.local.get([
        "collectionState",
        "progressData",
      ]);
      const resumeProgress = this.getResumeProgress(progressData, collectionState);

      // Update UI immediately
      if (runBtn) runBtn.disabled = true;
      if (stopBtn) stopBtn.disabled = false;
      window.PopupUI.setStatus(resumeProgress ? "Resuming..." : "Starting...", "running");

      if (resumeProgress) {
        window.PopupUI.updateProgress(resumeProgress.current, resumeProgress.total);
      } else {
        // Reset progress display to show we're starting fresh
        // Content script will send the actual count once keywords are loaded
        window.PopupUI.updateProgress(0, 0);
      }

      // Save running state and clear old progress data
      await chrome.storage.local.set({
        isRunning: true,
        progressData: resumeProgress || { current: 0, total: 0 },
      });
      this.isRunning = true;
      this.stopRequested = false;

      // Get row range
      let startRow = 1;
      let endRow = null;

      if (startRowInput && startRowInput.value) {
        startRow = parseInt(startRowInput.value, 10) || 1;
      }
      if (endRowInput && endRowInput.value) {
        const parsed = parseInt(endRowInput.value, 10);
        endRow = isNaN(parsed) ? null : parsed;
      }

      try {
        let [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        console.log("Current tab URL:", tab?.url);

        // If not on Gemini, navigate there
        if (!tab || !tab.url || !tab.url.includes("gemini.google.com")) {
          await this.navigateToGemini(startRow, endRow);
          return;
        }

        // Already on Gemini - send message to content script
        await this.sendStartCommand(tab.id, startRow, endRow);
      } catch (error) {
        console.error("Error starting collection:", error);
        window.PopupUI.setStatus("Error: " + error.message, "error");
        window.PopupUI.setButtonStates(false);
        await chrome.storage.local.set({ isRunning: false });
      }
    },

    // Navigate to Gemini and set up pending command
    async navigateToGemini(startRow, endRow) {
      console.log("Not on Gemini page, navigating...");

      const settings = await chrome.storage.local.get([
        "selectedPrompt",
        "numberOfTabs",
        "repetitionCount",
        "keywordBatchSize",
      ]);

      // Save pending command
      await chrome.storage.local.set({
        isRunning: true,
        pendingCommand: {
          action: "startCollection",
          rangeStartRow: startRow,
          rangeEndRow: endRow,
          promptKey: settings.selectedPrompt || "iftar_sehri_ultra_high_volume",
          numberOfTabs: settings.numberOfTabs || 1,
          repetitionCount: settings.repetitionCount || 1,
          keywordBatchSize: settings.keywordBatchSize || 1,
          timestamp: Date.now(),
          targetTabId: null,
        },
      });

      // Create new tab
      const newTab = await chrome.tabs.create({
        url: "https://gemini.google.com/u/1/app",
        active: true,
      });

      // Update pending command with tab ID
      const { pendingCommand } = await chrome.storage.local.get([
        "pendingCommand",
      ]);
      if (pendingCommand) {
        pendingCommand.targetTabId = newTab.id;
        await chrome.storage.local.set({ pendingCommand });
      }

      console.log("Created tab for collection:", newTab.id);
    },

    // Send start command to content script
    async sendStartCommand(tabId, startRow, endRow) {
      window.PopupUI.setStatus("Starting collection...", "running");

      const settings = await chrome.storage.local.get([
        "selectedPrompt",
        "keywordBatchSize",
        "promptsPerChat",
      ]);

      try {
        await chrome.tabs.sendMessage(tabId, {
          action: "startCollection",
          rangeStartRow: startRow,
          rangeEndRow: endRow,
          promptKey: settings.selectedPrompt || "iftar_sehri_ultra_high_volume",
          keywordBatchSize: settings.keywordBatchSize || 1,
        });
        console.log("Start command sent to content script");
      } catch (error) {
        console.error("Error sending to content script:", error);
        // Content script not loaded - refresh the page and set pending command
        console.log('[PopupCollection] Content script not responding, refreshing page...');
        await chrome.storage.local.set({
          isRunning: true,
          pendingCommand: {
            action: 'startCollection',
            rangeStartRow: startRow,
            rangeEndRow: endRow,
            promptKey: settings.selectedPrompt || "iftar_sehri_ultra_high_volume",
            keywordBatchSize: settings.keywordBatchSize || 1,
            timestamp: Date.now(),
            targetTabId: tabId
          }
        });
        await chrome.tabs.reload(tabId);
        window.PopupUI.setStatus('Refreshing page to load extension...', 'running');
      }
    },

    // Start PDF collection
    async startPdfCollection(fileCount, waitTime, sendSystemPrompt) {
      const { runBtn, stopBtn } = this.elements;

      if (!fileCount || fileCount === 0) {
          alert('No PDF files selected. Go to Config > Multi PDF Scrapper to add folders.');
          return;
      }

      // Validate all folders have prompts assigned
      const { pdfFoldersMeta, pdfFolderPrompts, collectionState, progressData, pdfFilesMeta, pdfJsonData, repetitionCount } = await chrome.storage.local.get([
        'pdfFoldersMeta', 'pdfFolderPrompts', 'collectionState', 'progressData', 'pdfFilesMeta', 'pdfJsonData', 'repetitionCount'
      ]);
      if (Array.isArray(pdfFoldersMeta) && pdfFoldersMeta.length > 0) {
        const prompts = pdfFolderPrompts || {};
        const unassigned = pdfFoldersMeta.filter(f => !prompts[f]);
        if (unassigned.length > 0) {
          alert(`Please assign a system prompt to all folders before running.\n\nUnassigned: ${unassigned.join(', ')}`);
          return;
        }
      }

      if (runBtn) runBtn.disabled = true;
      if (stopBtn) stopBtn.disabled = false;
      const resumeProgress = this.getResumeProgress(progressData, collectionState, fileCount);
      const inferredCompletedFiles = this.getCompletedPdfFileCount(
        pdfFilesMeta || [],
        pdfJsonData || [],
        repetitionCount || 1
      );
      const hasPdfResumeState = this.hasResumableCollectionState(collectionState) || inferredCompletedFiles > 0;
      const effectiveResumeProgress = {
        current: inferredCompletedFiles,
        total: resumeProgress?.total || fileCount,
      };
      window.PopupUI.setStatus(hasPdfResumeState ? 'Resuming PDF processing...' : 'Starting PDF processing...', 'running');
      window.PopupUI.updateProgress(
        effectiveResumeProgress ? effectiveResumeProgress.current : 0,
        effectiveResumeProgress ? effectiveResumeProgress.total : fileCount
      );
      if (window.PopupUI.setPdfModeUI) {
        window.PopupUI.setPdfModeUI(true);
      }

      await chrome.storage.local.set({
          isRunning: true,
          progressData: effectiveResumeProgress || { current: 0, total: fileCount }
      });
      this.isRunning = true;
      this.stopRequested = false;

      try {
          let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

          // Load folder prompt mapping (already validated above)
          const folderPromptMap = pdfFolderPrompts || {};

          if (!tab || !tab.url || !tab.url.includes('gemini.google.com')) {
              const settings = await chrome.storage.local.get(['selectedPrompt', 'repetitionCount']);
              await chrome.storage.local.set({
                  isRunning: true,
                  pendingCommand: {
                      action: 'startPdfCollection',
                      waitTime: waitTime || 30,
                      sendSystemPrompt: sendSystemPrompt !== false,
                      promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                      repetitionCount: settings.repetitionCount || 1,
                      pdfFolderPrompts: folderPromptMap,
                      timestamp: Date.now(),
                      targetTabId: null
                  }
              });
              const newTab = await chrome.tabs.create({ url: 'https://gemini.google.com/u/1/app', active: true });
              const { pendingCommand } = await chrome.storage.local.get(['pendingCommand']);
              if (pendingCommand) {
                  pendingCommand.targetTabId = newTab.id;
                  await chrome.storage.local.set({ pendingCommand });
              }
              return;
          }

          const settings = await chrome.storage.local.get(['selectedPrompt', 'repetitionCount']);

          try {
              await chrome.tabs.sendMessage(tab.id, {
                  action: 'startPdfCollection',
                  waitTime: waitTime || 30,
                  sendSystemPrompt: sendSystemPrompt !== false,
                  promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                  repetitionCount: settings.repetitionCount || 1,
                  pdfFolderPrompts: folderPromptMap
              });
          } catch (msgError) {
              // Content script not loaded - refresh the page and set pending command
              console.log('[PopupCollection] Content script not responding, refreshing page...');
              await chrome.storage.local.set({
                  isRunning: true,
                  pendingCommand: {
                      action: 'startPdfCollection',
                      waitTime: waitTime || 30,
                      sendSystemPrompt: sendSystemPrompt !== false,
                      promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                      repetitionCount: settings.repetitionCount || 1,
                      pdfFolderPrompts: folderPromptMap,
                      timestamp: Date.now(),
                      targetTabId: tab.id
                  }
              });
              await chrome.tabs.reload(tab.id);
              window.PopupUI.setStatus('Refreshing page to load extension...', 'running');
              return;
          }

      } catch (error) {
          console.error('Error starting PDF collection:', error);
          window.PopupUI.setStatus('Error: ' + error.message, 'error');
          window.PopupUI.setButtonStates(false);
          await chrome.storage.local.set({ isRunning: false });
      }
    },

    sanitizePdfDownloadName(name) {
      const sanitized = String(name || "")
        .replace(/\.pdf$/i, "")
        .replace(/[<>:"/\\|?*]/g, "_")
        .replace(/\s+/g, " ")
        .trim();
      return sanitized || `pdf_${Date.now()}`;
    },

    // Build a descriptive ZIP filename from folder/subfolder/file context
    buildPdfZipFileName(pdfJsonData) {
      const folders = new Set();
      const subfolders = new Set();
      const files = new Set();

      for (const item of pdfJsonData) {
        const folderName = (item.folderName || '').trim();
        if (folderName && folderName !== 'Ungrouped') folders.add(folderName);

        const relPath = (item.relativePath || '').replace(/\\/g, '/');
        const parts = relPath.split('/').filter(Boolean);
        if (parts.length > 2) {
          subfolders.add(parts.slice(1, -1).join('_'));
        }

        const fileName = (item.fileName || '').replace(/\.pdf$/i, '').trim();
        if (fileName) files.add(fileName);
      }

      const sanitize = (s) => s.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').trim();
      const date = new Date().toISOString().slice(0, 10);
      const parts = [];

      if (folders.size === 1) {
        parts.push(sanitize([...folders][0]));
        if (subfolders.size === 1) {
          parts.push(sanitize([...subfolders][0]));
        } else if (subfolders.size > 1) {
          parts.push(`${subfolders.size}_subfolders`);
        }
        if (files.size === 1) {
          parts.push(sanitize([...files][0]));
        } else if (files.size > 1) {
          parts.push(`${files.size}_files`);
        }
      } else if (folders.size > 1) {
        parts.push(`${folders.size}_folders`);
        if (files.size > 0) parts.push(`${files.size}_files`);
      } else {
        // No folder info — single or multiple files without folder
        if (files.size === 1) {
          parts.push(sanitize([...files][0]));
        } else if (files.size > 1) {
          parts.push(`${files.size}_pdf_files`);
        } else {
          parts.push('pdf_results');
        }
      }

      parts.push(date);
      return parts.join('_') + '.zip';
    },

    triggerJsonDownload(payload, filename) {
      const jsonContent = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonContent], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },

    // Prepare PDF export payload from raw storage data
    preparePdfExportPayload(pdfJsonData) {
      return pdfJsonData
        .filter((result) => result && result.data !== undefined)
        .map((result) => {
          let normalizedData = result.data;
          if (typeof result.data === 'string') {
            try {
              normalizedData = JSON.parse(result.data);
            } catch (e) {
              normalizedData = result.data;
            }
          }

          const format = result.format || normalizedData?.format || 'json';
          const fileName = result.fileName || '';
          if (format === 'markdown_code') {
            const rawText = typeof normalizedData === 'string'
              ? normalizedData
              : String(normalizedData?.rawText || '');
            normalizedData = {
              pdfName: String(normalizedData?.pdfName || fileName || ''),
              rawText
            };
          }

          const folderName = result.folderName || 'Ungrouped';
          const relativePath = result.relativePath || `${folderName}/${fileName}`;

          return {
            format,
            folderName,
            fileName,
            relativePath,
            repetition: result.repetition || 1,
            blockIndex: result.blockIndex || 1,
            blockCount: result.blockCount || 1,
            timestamp: result.timestamp || null,
            validation: result.validation || {},
            data: normalizedData
          };
        });
    },

    // Group export payload by PDF file and repetition
    groupPdfExportByFile(exportPayload) {
      const groupedByPdfAndRep = new Map();
      exportPayload.forEach((result) => {
        const fileKey = result.relativePath || `${result.folderName}/${result.fileName}`;
        const repetition = Number(result.repetition) || 1;
        const groupKey = `${fileKey}__rep_${repetition}`;
        if (!groupedByPdfAndRep.has(groupKey)) {
          groupedByPdfAndRep.set(groupKey, {
            fileName: result.fileName || "",
            folderName: result.folderName || "Ungrouped",
            relativePath: result.relativePath || `${result.folderName}/${result.fileName}`,
            repetition,
            items: [],
          });
        }
        groupedByPdfAndRep.get(groupKey).items.push(result);
      });
      return groupedByPdfAndRep;
    },

    // Build filename and payload for a grouped PDF result
    buildPdfFileEntry(group, nameCounts) {
      group.items.sort((a, b) => (a.blockIndex || 1) - (b.blockIndex || 1));

      const payload = group.items.length === 1
        ? group.items[0].data
        : group.items.map((item) => ({
            blockIndex: item.blockIndex || 1,
            blockCount: item.blockCount || group.items.length,
            data: item.data,
          }));

      const baseName = this.sanitizePdfDownloadName(group.fileName);
      const repSuffix = group.repetition > 1 ? ` [rep ${group.repetition}]` : "";
      const nameStem = `${baseName} [extracted]${repSuffix}`;

      const currentCount = (nameCounts.get(nameStem) || 0) + 1;
      nameCounts.set(nameStem, currentCount);
      const uniqueSuffix = currentCount > 1 ? ` (${currentCount})` : "";
      const filename = `${nameStem}${uniqueSuffix}.json`;

      // Extract subfolder path from relativePath (e.g., "MAWATTA MALIK/1/file.pdf" → "1")
      const relPath = group.relativePath || '';
      const pathParts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
      // Parts between folderName and fileName are subfolders
      const subfolderParts = pathParts.length > 2 ? pathParts.slice(1, -1) : [];
      const subfolderPath = subfolderParts.join('/');

      return { payload, filename, folderName: group.folderName, subfolderPath };
    },

    // Download PDF results as individual files (folder-prefixed)
    downloadPdfResultsAsFiles(pdfJsonData) {
      const exportPayload = this.preparePdfExportPayload(pdfJsonData);
      if (exportPayload.length === 0) {
        alert('No PDF JSON blocks to download.');
        return;
      }

      const grouped = this.groupPdfExportByFile(exportPayload);
      const nameCounts = new Map();
      let downloadCount = 0;

      grouped.forEach((group) => {
        const { payload, filename, folderName, subfolderPath } = this.buildPdfFileEntry(group, nameCounts);
        let prefixParts = [];
        if (folderName && folderName !== 'Ungrouped') prefixParts.push(this.sanitizePdfDownloadName(folderName));
        if (subfolderPath) prefixParts.push(this.sanitizePdfDownloadName(subfolderPath));
        const prefixedFilename = prefixParts.length > 0
          ? `${prefixParts.join(' - ')} - ${filename}`
          : filename;
        this.triggerJsonDownload(payload, prefixedFilename);
        downloadCount++;
      });

      console.log(`[PopupCollection] Downloaded ${downloadCount} PDF JSON files (individual)`);
    },

    // Download PDF results as a ZIP organized by folder
    async downloadPdfResultsAsZip(pdfJsonData) {
      if (typeof JSZip === 'undefined') {
        alert('ZIP library not loaded. Falling back to individual files.');
        return this.downloadPdfResultsAsFiles(pdfJsonData);
      }

      const exportPayload = this.preparePdfExportPayload(pdfJsonData);
      if (exportPayload.length === 0) {
        alert('No PDF JSON blocks to download.');
        return;
      }

      const grouped = this.groupPdfExportByFile(exportPayload);
      const nameCounts = new Map();
      const zip = new JSZip();

      grouped.forEach((group) => {
        const { payload, filename, folderName, subfolderPath } = this.buildPdfFileEntry(group, nameCounts);
        let targetFolder = zip;
        if (folderName && folderName !== 'Ungrouped') {
          targetFolder = targetFolder.folder(this.sanitizePdfDownloadName(folderName));
        }
        if (subfolderPath) {
          targetFolder = targetFolder.folder(this.sanitizePdfDownloadName(subfolderPath));
        }
        targetFolder.file(filename, JSON.stringify(payload, null, 2));
      });

      try {
        const blob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = this.buildPdfZipFileName(pdfJsonData);
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        console.log('[PopupCollection] Downloaded PDF results as ZIP');
      } catch (error) {
        console.error('[PopupCollection] Error creating ZIP:', error);
        alert('Error creating ZIP. Falling back to individual files.');
        this.downloadPdfResultsAsFiles(pdfJsonData);
      }
    },

    // Download PDF results - dispatches to ZIP or individual files based on preference
    async downloadPdfResults(pdfJsonData) {
      if (!Array.isArray(pdfJsonData) || pdfJsonData.length === 0) {
        alert('No PDF JSON blocks to download.');
        return;
      }

      const { pdfDownloadFormat } = await chrome.storage.local.get(['pdfDownloadFormat']);
      if (pdfDownloadFormat === 'files') {
        this.downloadPdfResultsAsFiles(pdfJsonData);
      } else {
        await this.downloadPdfResultsAsZip(pdfJsonData);
      }
    },

    // Stop collection
    async stopCollection() {
      window.PopupUI.setStatus("Stopping...", "paused");
      this.stopRequested = true;

      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (tab && tab.url && tab.url.includes("gemini.google.com")) {
          chrome.tabs
            .sendMessage(tab.id, { action: "stopCollection" })
            .catch(() => {});
        }

        this.isRunning = false;
        this.stopCooldownDisplay();
        window.PopupUI.setButtonStates(false);
        await chrome.storage.local.set({ isRunning: false, currentStatus: 'Stopped' });
        await chrome.storage.local.remove(["pendingCommand"]);

        window.PopupUI.setStatus("Collection stopped", "paused");

        if (window.PopupAutoRefresh) {
          window.PopupAutoRefresh.stopCountdown();
        }
      } catch (error) {
        console.error("Error stopping collection:", error);
        window.PopupUI.setStatus("Error stopping: " + error.message, "error");
      }
    },

    // Download results
    async downloadResults() {
      try {
        // Check if PDF mode - download JSON
        const { pdfModeEnabled, pdfJsonData } = await chrome.storage.local.get([
            'pdfModeEnabled', 'pdfJsonData'
        ]);

        if (pdfModeEnabled && pdfJsonData && pdfJsonData.length > 0) {
            return this.downloadPdfResults(pdfJsonData);
        }

        const { cityData, columnHeaders = [] } = await chrome.storage.local.get(
          ["cityData", "columnHeaders"]
        );

        if (!cityData || cityData.length === 0) {
          alert("No data to download. Start collecting data first.");
          return;
        }

        // Helper to escape CSV values (preserve newlines in content)
        const escape = (val) => {
          const str = String(val ?? "").replace(/"/g, '""');
          return `"${str}"`;
        };

        // Detect data types present
        const hasTable = cityData.some((row) => row.type !== "paragraph");
        const hasParagraph = cityData.some((row) => row.type === "paragraph");

        let csvRows = [];

        if (hasParagraph && !hasTable) {
          // Paragraph-only format
          const headers = [
            "Row_Number",
            "Keyword",
            "Content",
            "Headings",
            "Bullet_Points",
            "Numbered_Lists",
            "Timestamp",
          ];
          csvRows.push(headers.join(","));

          cityData.forEach((row) => {
            csvRows.push(
              [
                escape(row.rowNumber || ""),
                escape(row.inputCountry || row.col1 || ""),
                escape(row.col2 || ""),
                escape(row.headings || "[]"),
                escape(row.bulletPoints || "[]"),
                escape(row.numberedLists || "[]"),
                escape(row.timestamp || ""),
              ].join(",")
            );
          });
        } else if (hasTable && !hasParagraph) {
          // Table-only format (existing logic)
          let maxCols = 0;
          cityData.forEach((row) => {
            for (let i = 10; i >= 1; i--) {
              if (row[`col${i}`]) {
                maxCols = Math.max(maxCols, i);
                break;
              }
            }
          });

          const headers = ["type", "Row_Number", "Tab_ID"];
          for (let i = 1; i <= maxCols; i++) {
            const actualHeader = columnHeaders[i - 1] || `Column_${i}`;
            headers.push(actualHeader);
          }
          headers.push("Timestamp");
          csvRows.push(headers.join(","));

          cityData.forEach((row) => {
            const values = [
              escape(row.type || "gemini"),
              escape(row.rowNumber || ""),
              escape(row.tabId || 1),
            ];
            for (let j = 1; j <= maxCols; j++) {
              values.push(escape(row[`col${j}`] || ""));
            }
            values.push(escape(row.timestamp || ""));
            csvRows.push(values.join(","));
          });
        } else {
          // Mixed format - unified schema
          const headers = [
            "Type",
            "Row_Number",
            "Keyword",
            "Content",
            "Structured_Data",
            "Timestamp",
          ];
          csvRows.push(headers.join(","));

          cityData.forEach((row) => {
            if (row.type === "paragraph") {
              // Paragraph row
              csvRows.push(
                [
                  escape("paragraph"),
                  escape(row.rowNumber || ""),
                  escape(row.inputCountry || row.col1 || ""),
                  escape(row.col2 || ""),
                  escape(
                    JSON.stringify({
                      headings: row.headings ? JSON.parse(row.headings) : [],
                      bulletPoints: row.bulletPoints
                        ? JSON.parse(row.bulletPoints)
                        : [],
                      numberedLists: row.numberedLists
                        ? JSON.parse(row.numberedLists)
                        : [],
                    })
                  ),
                  escape(row.timestamp || ""),
                ].join(",")
              );
            } else {
              // Table row - combine columns into content
              const colValues = [];
              for (let j = 1; j <= 10; j++) {
                if (row[`col${j}`]) {
                  colValues.push(row[`col${j}`]);
                }
              }
              csvRows.push(
                [
                  escape("table"),
                  escape(row.rowNumber || ""),
                  escape(row.inputCountry || ""),
                  escape(colValues.join(" | ")),
                  escape(""),
                  escape(row.timestamp || ""),
                ].join(",")
              );
            }
          });
        }

        const csvContent = csvRows.join("\n");

        // Download
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `gemini_kw_scraper_${new Date()
          .toISOString()
          .slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        console.log(`Downloaded ${cityData.length} results`);
      } catch (error) {
        console.error("Error downloading:", error);
        alert("Error downloading: " + error.message);
      }
    },

    // Clear storage
    async clearStorage() {
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (tab && tab.url && tab.url.includes("gemini.google.com")) {
          chrome.tabs
            .sendMessage(tab.id, { action: "clearProgress" })
            .catch(() => {});
        }

        await chrome.storage.local.set({
          cityData: [],
          columnHeaders: [],
          collectionState: null,
          progressData: null,
          shouldAutoStart: false,
          isRunning: false,
          pdfJsonData: [],
          lifetimeStats: this.getDefaultLifetimeStats(),
        });

        window.PopupUI.updateStorageCount(0);
        window.PopupUI.updateLifetimeStats(this.getDefaultLifetimeStats());
        window.PopupUI.updateProgress(0, 0);
        window.PopupUI.setStatus("Storage cleared", "ready");
      } catch (error) {
        console.error("Error clearing:", error);
        window.PopupUI.setStatus("Error clearing storage", "error");
      }
    },

    // Reset all data and settings
    async resetAll() {
      if (
        !confirm(
          "This will reset ALL data, settings, and configurations. Are you sure?"
        )
      ) {
        return;
      }

      try {
        // Stop any running collection
        const tabs = await chrome.tabs.query({
          url: "https://gemini.google.com/u/1/*",
        });
        for (const tab of tabs) {
          chrome.tabs
            .sendMessage(tab.id, { action: "stopCollection" })
            .catch(() => {});
          chrome.tabs
            .sendMessage(tab.id, { action: "clearProgress" })
            .catch(() => {});
        }

        // Clear ALL storage
        await chrome.storage.local.clear();

        // Reset UI
        window.PopupUI.resetUI();
        window.PopupUI.setStatus("All data and settings reset", "ready");

        // Reset form inputs
        this.resetFormInputs();

        this.isRunning = false;
        console.log("Complete reset performed");
      } catch (error) {
        console.error("Error resetting:", error);
        window.PopupUI.setStatus("Error resetting: " + error.message, "error");
      }
    },

    // Reset form inputs to defaults
    resetFormInputs() {
      const {
        repetitionInput,
        keywordBatchInput,
        numberOfTabsInput,
        promptsPerChatInput,
        autoCopyResponseCheckbox,
        duplicateKeywordsCheckbox,
        autoRefreshCheckbox,
      } = this.elements;

      if (repetitionInput) repetitionInput.value = "1";
      if (keywordBatchInput) keywordBatchInput.value = "1";
      if (numberOfTabsInput) numberOfTabsInput.value = "1";
      if (promptsPerChatInput) promptsPerChatInput.value = "1";
      if (autoCopyResponseCheckbox) autoCopyResponseCheckbox.checked = false;
      if (duplicateKeywordsCheckbox) duplicateKeywordsCheckbox.checked = false;
      if (autoRefreshCheckbox) autoRefreshCheckbox.checked = false;

      // PDF settings reset
      const pdfModeEnabled = document.getElementById('pdfModeEnabled');
      const pdfWaitTimeInput = document.getElementById('pdfWaitTimeInput');
      const pdfAlwaysSendSystemPrompt = document.getElementById('pdfAlwaysSendSystemPrompt');
      if (pdfModeEnabled) pdfModeEnabled.checked = false;
      if (pdfWaitTimeInput) pdfWaitTimeInput.value = 30;
      if (pdfAlwaysSendSystemPrompt) pdfAlwaysSendSystemPrompt.checked = true;
    },

    // Handle messages from content script
    handleMessage(message) {
      switch (message.action) {
        case "updateProgress":
          window.PopupUI.updateProgress(message.current, message.total);
          // Any mid-progress update implies active run - update button states
          if (!this.stopRequested &&
              typeof message.current === "number" &&
              typeof message.total === "number" &&
              message.current < message.total) {
            this.isRunning = true;
            window.PopupUI.setButtonStates(true);
            chrome.storage.local.set({ isRunning: true }).catch(() => {});
          }
          break;

        case "updateStatus":
          {
            const statusText = message.status || "";
            const lower = statusText.toLowerCase();

            if (lower.includes("complete")) {
              this.isRunning = false;
              chrome.storage.local.set({ isRunning: false });
              window.PopupUI.setButtonStates(false);
              window.PopupUI.setStatus(statusText, "complete");
              if (window.PopupAutoRefresh) {
                window.PopupAutoRefresh.stopCountdown();
              }
              break;
            }

            if (lower.includes("processing")) {
              if (this.stopRequested) {
                window.PopupUI.setStatus(statusText, "paused");
                break;
              }
              // Processing status means collection is actively running - update state
              this.isRunning = true;
              window.PopupUI.setButtonStates(true);
              chrome.storage.local.set({ isRunning: true }).catch(() => {});
              window.PopupUI.setStatus(statusText, "processing");
            } else if (lower.includes("error")) {
              window.PopupUI.setStatus(statusText, "error");
            } else {
              if (!this.stopRequested &&
                  (lower.includes("starting") || lower.includes("preparing") || lower.includes("waiting"))) {
                this.isRunning = true;
                window.PopupUI.setButtonStates(true);
                chrome.storage.local.set({ isRunning: true }).catch(() => {});
              }
              window.PopupUI.setStatus(statusText, "running");
            }
          }
          break;

        case "updateStorageCount":
          window.PopupUI.updateStorageCount(message.count);
          break;

        case "updateLifetimeStats":
          window.PopupUI.updateLifetimeStats(
            this.normalizeLifetimeStats(message.stats)
          );
          break;

        case "collectionComplete":
          this.isRunning = false;
          this.stopRequested = false;
          chrome.storage.local.set({ isRunning: false });
          window.PopupUI.setButtonStates(false);
          window.PopupUI.setStatus("Collection complete!", "complete");
          if (window.PopupAutoRefresh) {
            window.PopupAutoRefresh.stopCountdown();
          }
          // Check for auto-download setting
          chrome.storage.local.get(["autoDownloadOnComplete"], (result) => {
            if (result.autoDownloadOnComplete) {
              console.log("[PopupCollection] Auto-downloading results...");
              this.downloadResults();
            }
          });
          break;

        case "collectionStopped":
          this.isRunning = false;
          this.stopRequested = true;
          chrome.storage.local.set({ isRunning: false });
          chrome.storage.local.remove(["pendingCommand"]);
          window.PopupUI.setButtonStates(false);
          break;

        case 'pdfProcessingUpdate':
          const statusEl = document.getElementById(`pdfStatus_${message.fileIndex}`);
          if (statusEl) {
              statusEl.className = `pdf-file-status ${message.fileStatus}`;
          }
          break;

        case 'pdfJsonDataSaved':
          if (typeof message.logicalCount === 'number') {
            window.PopupUI.updateStorageCount(message.logicalCount);
          } else {
            chrome.storage.local.get(['pdfJsonData'], (res) => {
              window.PopupUI.updateStorageCount(this.getPdfLogicalCollectedCount(res.pdfJsonData || []));
            });
          }
          break;

        case 'pdfFolderProgress':
          this.renderFolderProgress(message.folders, message.currentFolderName);
          break;

        case 'cooldownStarted':
          this.startCooldownDisplay(message.resumeTimestamp);
          break;

        case 'cooldownTick':
          this.updateCooldownDisplay(message.resumeTimestamp, message.remainingMs);
          break;

        case 'cooldownEnded':
          this.stopCooldownDisplay();
          break;
      }
    },

    // Render per-folder progress list
    renderFolderProgress(folders, currentFolderName) {
      const section = document.getElementById('folderProgressSection');
      const listEl = document.getElementById('folderProgressList');
      const labelEl = document.getElementById('folderProgressLabel');
      if (!section || !listEl) return;

      if (!Array.isArray(folders) || folders.length === 0) {
        section.style.display = 'none';
        return;
      }

      section.style.display = '';

      // Update header label
      const doneCount = folders.filter(f => f.status === 'done').length;
      if (labelEl) {
        labelEl.textContent = `Folder Progress (${doneCount}/${folders.length})`;
      }

      // Update the FLDR DONE stat
      const statFolders = document.getElementById('statFoldersCompleted');
      if (statFolders) {
        statFolders.textContent = `${doneCount}/${folders.length}`;
      }

      // Render list items
      listEl.innerHTML = folders.map((f) => {
        let statusIcon = '&#9675;'; // ○ pending
        let statusClass = 'status-pending';
        if (f.status === 'done') {
          statusIcon = '&#10003;'; // ✓
          statusClass = 'status-done';
        } else if (f.status === 'processing') {
          statusIcon = '&#10227;'; // ⟳
          statusClass = 'status-processing';
        }
        return `<div class="folder-progress-item ${statusClass}">
          <span class="folder-status-icon">${statusIcon}</span>
          <span class="folder-name" title="${this.escapeHtml(f.name)}">${this.escapeHtml(f.name)}</span>
          <span class="folder-count">${f.completed}/${f.total}</span>
        </div>`;
      }).join('');
    },

    // --- Cooldown Display Methods ---

    startCooldownDisplay(resumeTimestamp) {
      const cooldownSection = document.getElementById('cooldownSection');
      if (cooldownSection) {
        cooldownSection.style.display = '';
      }

      // Persist for popup reopen
      chrome.storage.local.set({
        cooldownActive: true,
        cooldownResumeTimestamp: resumeTimestamp
      }).catch(() => {});

      window.PopupUI.setStatus('Rate limited - waiting for cooldown...', 'cooldown');
      window.PopupUI.setButtonStates(true); // Stop button enabled

      this.startCooldownInterval(resumeTimestamp);
    },

    updateCooldownDisplay(resumeTimestamp, remainingMs) {
      this.renderCooldownTime(remainingMs);
    },

    stopCooldownDisplay() {
      const cooldownSection = document.getElementById('cooldownSection');
      if (cooldownSection) {
        cooldownSection.style.display = 'none';
      }

      if (this._cooldownInterval) {
        clearInterval(this._cooldownInterval);
        this._cooldownInterval = null;
      }

      chrome.storage.local.remove(['cooldownActive', 'cooldownResumeTimestamp']).catch(() => {});
    },

    startCooldownInterval(resumeTimestamp) {
      if (this._cooldownInterval) {
        clearInterval(this._cooldownInterval);
      }

      this._cooldownInterval = setInterval(() => {
        const remaining = resumeTimestamp - Date.now();
        if (remaining <= 0) {
          this.stopCooldownDisplay();
          window.PopupUI.setStatus('Resuming collection...', 'running');
          return;
        }
        this.renderCooldownTime(remaining);
      }, 1000);
    },

    renderCooldownTime(remainingMs) {
      const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      const timeStr = hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
        : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

      const timerEl = document.getElementById('cooldownTimer');
      if (timerEl) {
        timerEl.textContent = timeStr;
      }

      const infoEl = document.getElementById('cooldownInfo');
      if (infoEl) {
        if (hours > 0) {
          infoEl.textContent = `Auto-resuming in ~${hours}h ${minutes}m`;
        } else {
          infoEl.textContent = `Auto-resuming in ~${minutes}m ${seconds}s`;
        }
      }
    },

    escapeHtml(value) {
      return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    },
  };

  console.log("[PopupCollection] Module loaded");
}
