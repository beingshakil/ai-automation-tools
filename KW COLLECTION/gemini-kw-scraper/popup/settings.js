// Gemini KW Scraper - Popup Settings Module
// Handles loading and saving all settings

if (typeof window.PopupSettings === 'undefined') {
    window.PopupSettings = {
        // DOM elements
        elements: {},

        // Initialize settings
        init(elements) {
            this.elements = elements;
            this.loadSettings();
            this.setupEventListeners();
            console.log('[PopupSettings] Settings initialized');
        },

        // Load all settings from storage
        async loadSettings() {
            const result = await chrome.storage.local.get([
                'repetitionCount',
                'promptsPerChat',
                'autoCopyResponse',
                'keywordBatchSize',
                'duplicateKeywordsAcrossTabs',
                'numberOfTabs',
                'startRow',
                'endRow',
                'autoRefreshEnabled',
                'refreshIntervalMinutes',
                'refreshIntervalSeconds',
                'autoDownloadOnComplete',
                'retryInvalidFormat',
                'geminiModes',
                'geminiMode',
                'formatValidation',
                'minCharLimitEnabled',
                'minCharLimit',
                'continuationModeEnabled'
            ]);

            const {
                repetitionInput,
                promptsPerChatInput,
                autoCopyResponseCheckbox,
                autoDownloadOnCompleteCheckbox,
                retryInvalidFormatCheckbox,
                continuationModeCheckbox,
                keywordBatchInput,
                duplicateKeywordsCheckbox,
                numberOfTabsInput,
                startRowInput,
                endRowInput,
                autoRefreshCheckbox,
                refreshIntervalInput,
                minCharLimitCheckbox,
                minCharLimitInput
            } = this.elements;

            if (repetitionInput) {
                repetitionInput.value = result.repetitionCount || 1;
            }
            if (promptsPerChatInput) {
                promptsPerChatInput.value = result.promptsPerChat || 1;
            }
            if (autoCopyResponseCheckbox) {
                autoCopyResponseCheckbox.checked = result.autoCopyResponse || false;
            }
            if (autoDownloadOnCompleteCheckbox) {
                autoDownloadOnCompleteCheckbox.checked = result.autoDownloadOnComplete || false;
            }
            if (retryInvalidFormatCheckbox) {
                retryInvalidFormatCheckbox.checked = result.retryInvalidFormat !== false;
            }
            if (continuationModeCheckbox) {
                continuationModeCheckbox.checked = result.continuationModeEnabled || false;
            }
            if (keywordBatchInput) {
                keywordBatchInput.value = result.keywordBatchSize || 1;
            }
            if (duplicateKeywordsCheckbox) {
                duplicateKeywordsCheckbox.checked = result.duplicateKeywordsAcrossTabs || false;
            }
            if (numberOfTabsInput) {
                numberOfTabsInput.value = result.numberOfTabs || 1;
            }
            if (startRowInput) {
                startRowInput.value = result.startRow || 1;
            }
            if (endRowInput) {
                endRowInput.value = result.endRow || '';
            }
            if (autoRefreshCheckbox) {
                autoRefreshCheckbox.checked = result.autoRefreshEnabled || false;
                this.updateAutoRefreshContainerStyle();
            }
            if (refreshIntervalInput) {
                const storedSeconds = result.refreshIntervalSeconds;
                const storedMinutes = result.refreshIntervalMinutes;
                if (storedSeconds !== undefined) {
                    refreshIntervalInput.value = storedSeconds;
                } else if (storedMinutes !== undefined) {
                    refreshIntervalInput.value = storedMinutes * 60;
                } else {
                    refreshIntervalInput.value = 600;
                }
                refreshIntervalInput.disabled = !(result.autoRefreshEnabled || false);
            }
            if (minCharLimitCheckbox) {
                minCharLimitCheckbox.checked = result.minCharLimitEnabled || false;
                this.updateMinCharLimitContainerStyle();
            }
            if (minCharLimitInput) {
                minCharLimitInput.value = result.minCharLimit || 100;
                minCharLimitInput.disabled = !(result.minCharLimitEnabled || false);
            }

            // Gemini Modes (multi-select checkboxes with dynamic priority)
            const modeCheckboxes = document.querySelectorAll('.gemini-mode-checkbox');
            if (modeCheckboxes.length > 0) {
                // Support both new array format and legacy single mode
                let selectedModes = result.geminiModes;
                if (!selectedModes && result.geminiMode) {
                    // Migration: convert single mode to array
                    selectedModes = [result.geminiMode];
                    await chrome.storage.local.set({ geminiModes: selectedModes });
                }
                selectedModes = selectedModes || ['fast']; // Default to fast

                modeCheckboxes.forEach(checkbox => {
                    checkbox.checked = selectedModes.includes(checkbox.value);
                });

                // Update priority badges
                this.updateModePriorityBadges(selectedModes);
            }

            // Format Validation
            const formatValidationSelect = this.elements.formatValidationSelect;
            if (formatValidationSelect) {
                formatValidationSelect.value = result.formatValidation || 'table';
            }

            // Notify background about auto-refresh if enabled
            const refreshSeconds = result.refreshIntervalSeconds || (result.refreshIntervalMinutes ? result.refreshIntervalMinutes * 60 : 600);
            if (result.autoRefreshEnabled && refreshSeconds) {
                chrome.runtime.sendMessage({
                    action: 'setAutoRefresh',
                    enabled: true,
                    intervalMinutes: refreshSeconds / 60
                });
            }
        },

        // Setup event listeners for all settings
        setupEventListeners() {
            const {
                repetitionInput,
                promptsPerChatInput,
                autoCopyResponseCheckbox,
                autoDownloadOnCompleteCheckbox,
                retryInvalidFormatCheckbox,
                continuationModeCheckbox,
                keywordBatchInput,
                duplicateKeywordsCheckbox,
                numberOfTabsInput,
                startRowInput,
                endRowInput,
                autoRefreshCheckbox,
                refreshIntervalInput,
                minCharLimitCheckbox,
                minCharLimitInput
            } = this.elements;

            // Repetition count
            if (repetitionInput) {
                repetitionInput.addEventListener('change', (e) => this.saveRepetitionCount(e));
            }

            // Prompts per chat
            if (promptsPerChatInput) {
                promptsPerChatInput.addEventListener('change', async (e) => {
                    const value = parseInt(e.target.value) || 5;
                    await chrome.storage.local.set({ promptsPerChat: value });
                    console.log(`Prompts per chat: ${value}`);
                });
            }

            // Auto-copy response
            if (autoCopyResponseCheckbox) {
                autoCopyResponseCheckbox.addEventListener('change', (e) => this.saveAutoCopyResponse(e));
            }

            // Auto-download on complete
            if (autoDownloadOnCompleteCheckbox) {
                autoDownloadOnCompleteCheckbox.addEventListener('change', async (e) => {
                    await chrome.storage.local.set({ autoDownloadOnComplete: e.target.checked });
                    console.log(`Auto-download on complete: ${e.target.checked}`);
                });
            }

            // Retry invalid format
            if (retryInvalidFormatCheckbox) {
                retryInvalidFormatCheckbox.addEventListener('change', async (e) => {
                    await chrome.storage.local.set({ retryInvalidFormat: e.target.checked });
                    console.log(`Retry invalid format: ${e.target.checked}`);
                });
            }

            // PDF Continuation Mode
            if (continuationModeCheckbox) {
                continuationModeCheckbox.addEventListener('change', async (e) => {
                    await chrome.storage.local.set({ continuationModeEnabled: e.target.checked });
                    console.log(`PDF Continuation Mode: ${e.target.checked}`);
                });
            }

            // Minimum character limit toggle
            if (minCharLimitCheckbox) {
                minCharLimitCheckbox.addEventListener('change', async (e) => {
                    const enabled = e.target.checked;
                    await chrome.storage.local.set({ minCharLimitEnabled: enabled });
                    this.updateMinCharLimitContainerStyle();
                    if (minCharLimitInput) {
                        minCharLimitInput.disabled = !enabled;
                    }
                    console.log(`Min char limit enabled: ${enabled}`);
                });
            }

            // Minimum character limit value
            if (minCharLimitInput) {
                minCharLimitInput.addEventListener('change', async (e) => {
                    const value = parseInt(e.target.value) || 100;
                    const validValue = Math.max(10, Math.min(100000, value));
                    e.target.value = validValue;
                    await chrome.storage.local.set({ minCharLimit: validValue });
                    console.log(`Min char limit: ${validValue}`);
                });
            }

            // Keyword batch size
            if (keywordBatchInput) {
                keywordBatchInput.addEventListener('change', (e) => this.saveKeywordBatchSize(e));
            }

            // Duplicate keywords across tabs
            if (duplicateKeywordsCheckbox) {
                duplicateKeywordsCheckbox.addEventListener('change', async (e) => {
                    await chrome.storage.local.set({ duplicateKeywordsAcrossTabs: e.target.checked });
                    console.log(`Duplicate keywords across tabs: ${e.target.checked}`);
                });
            }

            // Number of tabs
            if (numberOfTabsInput) {
                numberOfTabsInput.addEventListener('change', async (e) => {
                    const count = parseInt(e.target.value) || 1;
                    const validCount = Math.max(1, Math.min(10, count));
                    numberOfTabsInput.value = validCount;
                    await chrome.storage.local.set({ numberOfTabs: validCount });
                    console.log(`Number of tabs: ${validCount}`);
                });
            }

            // Start row
            if (startRowInput) {
                startRowInput.addEventListener('change', async (e) => {
                    const startRow = parseInt(e.target.value) || 1;
                    const validStartRow = Math.max(1, startRow);
                    startRowInput.value = validStartRow;
                    await chrome.storage.local.set({ startRow: validStartRow });
                    console.log(`Start row: ${validStartRow}`);
                });
            }

            // End row
            if (endRowInput) {
                endRowInput.addEventListener('change', async (e) => {
                    const raw = parseInt(e.target.value);
                    const endRow = isNaN(raw) ? '' : Math.max(1, raw);
                    endRowInput.value = endRow;
                    await chrome.storage.local.set({ endRow: endRow });
                    console.log(`End row: ${endRow || 'All'}`);
                });
            }

            // Auto-refresh checkbox
            if (autoRefreshCheckbox) {
                autoRefreshCheckbox.addEventListener('change', (e) => this.saveAutoRefresh(e));
            }

            // Refresh interval
            if (refreshIntervalInput) {
                refreshIntervalInput.addEventListener('change', (e) => this.saveRefreshInterval(e));
            }

            // Gemini Modes (multi-select checkboxes with dynamic priority)
            const modeCheckboxes = document.querySelectorAll('.gemini-mode-checkbox');
            modeCheckboxes.forEach(checkbox => {
                checkbox.addEventListener('change', async () => {
                    // Get current ordered modes from storage
                    const { geminiModes: currentModes } = await chrome.storage.local.get(['geminiModes']);
                    let orderedModes = currentModes || [];

                    if (checkbox.checked) {
                        // Add to end of array (lowest priority among selected)
                        if (!orderedModes.includes(checkbox.value)) {
                            orderedModes.push(checkbox.value);
                        }
                    } else {
                        // Remove from array
                        orderedModes = orderedModes.filter(m => m !== checkbox.value);

                        // Ensure at least one mode is selected
                        if (orderedModes.length === 0) {
                            checkbox.checked = true;
                            console.warn('At least one Gemini mode must be selected');
                            return;
                        }
                    }

                    await chrome.storage.local.set({ geminiModes: orderedModes });
                    this.updateModePriorityBadges(orderedModes);
                    console.log('Gemini modes (priority order):', orderedModes);
                });
            });

            // Format Validation
            const formatValidationSelect = this.elements.formatValidationSelect;
            if (formatValidationSelect) {
                formatValidationSelect.addEventListener('change', async (e) => {
                    const format = e.target.value;
                    await chrome.storage.local.set({ formatValidation: format });
                    console.log(`Format validation: ${format}`);
                });
            }

        },

        // Save repetition count
        async saveRepetitionCount(e) {
            const count = parseInt(e.target.value) || 1;
            const validCount = Math.max(1, Math.min(10, count));
            e.target.value = validCount;

            await chrome.storage.local.set({ repetitionCount: validCount });
            await this.sendToContentScript('setRepetitionCount', { count: validCount });
            console.log(`Repetition count: ${validCount}`);
        },

        // Save auto-copy response
        async saveAutoCopyResponse(e) {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ autoCopyResponse: enabled });
            await this.sendToContentScript('setAutoCopyResponse', { enabled });
            console.log(`Auto-copy response: ${enabled}`);
        },

        // Save keyword batch size
        async saveKeywordBatchSize(e) {
            let size = parseInt(e.target.value, 10) || 5;
            size = Math.max(1, Math.min(10000, size));
            e.target.value = size;

            await chrome.storage.local.set({ keywordBatchSize: size });
            await this.sendToContentScript('setKeywordBatchSize', { size });
            console.log(`Keyword batch size: ${size}`);
        },

        // Save auto-refresh setting
        async saveAutoRefresh(e) {
            const { autoRefreshCheckbox, refreshIntervalInput } = this.elements;
            const enabled = e.target.checked;

            await chrome.storage.local.set({ autoRefreshEnabled: enabled });
            this.updateAutoRefreshContainerStyle();
            console.log(`Auto-refresh enabled: ${enabled}`);

            if (refreshIntervalInput) {
                refreshIntervalInput.disabled = !enabled;
            }

            const intervalSeconds = parseInt(refreshIntervalInput?.value) || 600;
            chrome.runtime.sendMessage({
                action: 'setAutoRefresh',
                enabled: enabled,
                intervalMinutes: intervalSeconds / 60,
                forceRestart: enabled
            });

            // Notify auto-refresh module
            if (window.PopupAutoRefresh) {
                if (enabled) {
                    window.PopupAutoRefresh.startCountdown();
                } else {
                    window.PopupAutoRefresh.stopCountdown();
                }
            }
        },

        // Save refresh interval
        async saveRefreshInterval(e) {
            const { autoRefreshCheckbox } = this.elements;
            const intervalSeconds = parseInt(e.target.value) || 600;
            const validInterval = Math.min(3600, Math.max(10, intervalSeconds));
            e.target.value = validInterval;

            await chrome.storage.local.set({ refreshIntervalSeconds: validInterval });
            console.log(`Refresh interval: ${validInterval} seconds`);

            chrome.runtime.sendMessage({
                action: 'setAutoRefresh',
                enabled: autoRefreshCheckbox?.checked || false,
                intervalMinutes: validInterval / 60,
                forceRestart: true
            });
        },

        // Update auto-refresh container style
        updateAutoRefreshContainerStyle() {
            const { autoRefreshContainer, autoRefreshCheckbox } = this.elements;
            if (autoRefreshContainer && autoRefreshCheckbox) {
                if (autoRefreshCheckbox.checked) {
                    autoRefreshContainer.classList.remove('disabled');
                } else {
                    autoRefreshContainer.classList.add('disabled');
                }
            }
        },

        // Update min char limit container style
        updateMinCharLimitContainerStyle() {
            const { minCharLimitContainer, minCharLimitCheckbox } = this.elements;
            if (minCharLimitContainer && minCharLimitCheckbox) {
                if (minCharLimitCheckbox.checked) {
                    minCharLimitContainer.classList.remove('disabled');
                } else {
                    minCharLimitContainer.classList.add('disabled');
                }
            }
        },

        // Update priority badges based on mode order
        updateModePriorityBadges(orderedModes) {
            const badges = document.querySelectorAll('.priority-badge');
            badges.forEach(badge => {
                const mode = badge.dataset.mode;
                const priority = orderedModes.indexOf(mode);

                if (priority >= 0) {
                    // Mode is selected - show badge with priority number
                    badge.textContent = priority + 1;
                    badge.style.display = 'inline-flex';
                } else {
                    // Mode not selected - hide badge
                    badge.style.display = 'none';
                }
            });
        },

        // Send message to content script
        async sendToContentScript(action, data = {}) {
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tab && tab.url && tab.url.includes('gemini.google.com')) {
                    chrome.tabs.sendMessage(tab.id, { action, ...data }).catch(() => {});
                }
            } catch (error) {
                // Content script not available
            }
        }
    };

    console.log('[PopupSettings] Module loaded');
}
