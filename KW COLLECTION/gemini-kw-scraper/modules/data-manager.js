// Gemini KW Scraper - Data Manager Module
// Handles storage operations, data persistence, and progress updates

if (typeof window.GeminiData === 'undefined') {
    window.GeminiData = {
        // Load keywords from stored Excel file
        async loadKeywords() {
            console.log('[GeminiData] Loading keywords from storage...');

            const { uploadedExcelFile, uploadedFileName } = await chrome.storage.local.get([
                'uploadedExcelFile',
                'uploadedFileName'
            ]);

            if (!uploadedExcelFile) {
                throw new Error('No Excel file uploaded. Please upload a file first.');
            }

            console.log('[GeminiData] Found file:', uploadedFileName);

            // Decode base64 to ArrayBuffer
            const binary = atob(uploadedExcelFile);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
            }

            // Parse with XLSX library
            const workbook = XLSX.read(bytes, { type: 'array' });
            const firstSheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[firstSheetName];
            const data = XLSX.utils.sheet_to_json(sheet, { header: 1 });

            // Get row range from settings
            const state = window.GeminiState;
            const startRow = (state.settings.startRow || 1) - 1; // Convert to 0-based
            const endRow = state.settings.endRow ? state.settings.endRow : data.length;

            // Extract keywords from first column
            const keywords = [];
            for (let i = startRow; i < Math.min(endRow, data.length); i++) {
                const row = data[i];
                if (row && row[0] !== undefined && row[0] !== null) {
                    const keyword = String(row[0]).trim();
                    if (keyword.length > 0) {
                        keywords.push(keyword);
                    }
                }
            }

            console.log(`[GeminiData] Loaded ${keywords.length} keywords (rows ${startRow + 1} to ${Math.min(endRow, data.length)})`);
            return keywords;
        },

        // Load system prompts library
        async loadSystemPrompts() {
            try {
                console.log('[GeminiData] Loading system prompts...');

                const response = await fetch(chrome.runtime.getURL('system_prompts.json'));
                const data = await response.json();

                const library = {};

                // Load built-in prompts
                if (data.prayer_time_prompts && Array.isArray(data.prayer_time_prompts)) {
                    data.prayer_time_prompts.forEach(prompt => {
                        library[prompt.id] = {
                            title: prompt.title,
                            role: prompt.role,
                            prompt: prompt.system_prompt,
                            isBuiltIn: true
                        };
                    });
                }

                // Load user-created prompts from storage
                const { userPrompts } = await chrome.storage.local.get(['userPrompts']);
                if (userPrompts && typeof userPrompts === 'object') {
                    Object.keys(userPrompts).forEach(key => {
                        library[key] = {
                            ...userPrompts[key],
                            isBuiltIn: false
                        };
                    });
                }

                console.log(`[GeminiData] Loaded ${Object.keys(library).length} prompts`);
                return library;
            } catch (error) {
                console.error('[GeminiData] Failed to load prompts:', error);
                return {};
            }
        },

        // Get the selected system prompt text
        async getSelectedPrompt() {
            const library = window.GeminiState.SYSTEM_PROMPTS_LIBRARY;
            const key = window.GeminiState.CURRENT_PROMPT_KEY;

            if (library[key]) {
                return library[key].prompt;
            }

            // Fallback: try to load from storage
            const prompts = await this.loadSystemPrompts();
            if (prompts[key]) {
                return prompts[key].prompt;
            }

            console.warn('[GeminiData] Selected prompt not found:', key);
            return null;
        },

        // Save parsed table data to storage
        async saveTableData(keyword, parsedData, repetition = 1) {
            try {
                const { cityData = [], columnHeaders = [] } = await chrome.storage.local.get(['cityData', 'columnHeaders']);
                const timestamp = new Date().toISOString();

                // Save column headers if we have new ones (and they're not empty)
                if (parsedData.headers && parsedData.headers.length > 0) {
                    const newHeaders = parsedData.headers.filter(h => h && h.trim());
                    if (newHeaders.length > columnHeaders.length) {
                        await chrome.storage.local.set({ columnHeaders: newHeaders });
                    }
                }

                // Add each row from the parsed table
                parsedData.rows.forEach((row, index) => {
                    const entry = {
                        type: 'gemini',
                        inputCountry: keyword,
                        timestamp: timestamp,
                        rowNumber: cityData.length + 1,
                        tabId: 1,
                        repetition: repetition,
                        ...row
                    };
                    cityData.push(entry);
                });

                await chrome.storage.local.set({ cityData });

                // Notify popup of updated count
                this.sendMessage({
                    action: 'updateStorageCount',
                    count: cityData.length
                });

                console.log(`[GeminiData] Saved ${parsedData.rows.length} rows for "${keyword}". Total: ${cityData.length}`);
                return cityData.length;
            } catch (error) {
                console.error('[GeminiData] Error saving table data:', error);
                throw error;
            }
        },

        // Save collection state for resume capability
        async saveCollectionState() {
            try {
                const state = window.GeminiState;

                await chrome.storage.local.set({
                    collectionState: {
                        currentIndex: state.currentIndex,
                        completedKeywords: Array.from(state.completedKeywords),
                        failedKeywords: state.failedKeywords,
                        promptsInCurrentChat: state.promptsInCurrentChat,
                        systemPromptSent: state.systemPromptSent,
                        timestamp: Date.now()
                    }
                });

                console.log('[GeminiData] Collection state saved');
            } catch (error) {
                console.error('[GeminiData] Error saving state:', error);
            }
        },

        // Load collection state for resume
        async loadCollectionState() {
            try {
                const { collectionState } = await chrome.storage.local.get(['collectionState']);

                if (collectionState) {
                    // Only use if less than 10 minutes old
                    const age = Date.now() - (collectionState.timestamp || 0);
                    if (age < 600000) { // 10 minutes
                        console.log('[GeminiData] Found recent collection state');
                        return collectionState;
                    }
                }

                return null;
            } catch (error) {
                console.error('[GeminiData] Error loading state:', error);
                return null;
            }
        },

        // Clear collection state
        async clearCollectionState() {
            await chrome.storage.local.remove(['collectionState']);
            console.log('[GeminiData] Collection state cleared');
        },

        // Update progress in popup
        async updateProgress(current, total, statusText) {
            try {
                // Save to storage (for popup refresh)
                await chrome.storage.local.set({
                    progressData: { current, total },
                    currentStatus: statusText
                });

                // Send message to popup
                this.sendMessage({
                    action: 'updateProgress',
                    current,
                    total
                });

                this.sendMessage({
                    action: 'updateStatus',
                    status: statusText
                });
            } catch (error) {
                // Ignore errors (popup may be closed)
            }
        },

        // Get current stored data count
        async getDataCount() {
            const { cityData = [] } = await chrome.storage.local.get(['cityData']);
            return cityData.length;
        },

        // Clear all collected data
        async clearData() {
            await chrome.storage.local.remove(['cityData', 'collectionState', 'progressData', 'columnHeaders']);
            console.log('[GeminiData] All data cleared');
        },

        // Send message to popup/background (with error handling)
        sendMessage(message) {
            try {
                chrome.runtime.sendMessage(message).catch(() => {
                    // Popup may be closed, ignore error
                });
            } catch (error) {
                // Extension context may be invalidated
            }
        },

        // Notify collection complete
        notifyComplete() {
            this.sendMessage({ action: 'collectionComplete' });
        },

        // Notify collection stopped
        notifyStopped() {
            this.sendMessage({ action: 'collectionStopped' });
        },

        // Check storage quota
        async checkStorageQuota() {
            try {
                const { cityData = [] } = await chrome.storage.local.get(['cityData']);
                const dataSize = JSON.stringify(cityData).length;
                const quotaUsed = dataSize / (5 * 1024 * 1024); // 5MB local storage limit

                if (quotaUsed > 0.8) {
                    console.warn('[GeminiData] Storage quota at', Math.round(quotaUsed * 100) + '%');
                    return { nearLimit: true, percentage: quotaUsed * 100, count: cityData.length };
                }

                return { nearLimit: false, percentage: quotaUsed * 100, count: cityData.length };
            } catch (error) {
                return { nearLimit: false, percentage: 0, count: 0 };
            }
        }
    };

    console.log('[GeminiData] Data manager module initialized');
}
