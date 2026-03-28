// Gemini KW Scraper - Content Script (Main Orchestrator)
// Coordinates modules and handles the collection workflow

(function() {
    'use strict';

    // Guard against multiple injections
    if (window.hasRunGeminiCollector) {
        console.log('[GeminiCollector] Already running, skipping initialization');
        return;
    }
    window.hasRunGeminiCollector = true;

    console.log('[GeminiCollector] Content script loaded');

    // Helper to get modules (they may load slightly after content script)
    const getModules = () => ({
        state: window.GeminiState,
        ui: window.GeminiUI,
        parser: window.GeminiParser,
        data: window.GeminiData
    });

    // Shortcuts to modules (loaded via manifest)
    let state = window.GeminiState;
    let ui = window.GeminiUI;
    let parser = window.GeminiParser;
    let data = window.GeminiData;

    // Wait for modules to be available
    async function ensureModulesLoaded(timeout = 5000) {
        const startTime = Date.now();
        while (Date.now() - startTime < timeout) {
            const mods = getModules();
            if (mods.state && mods.ui && mods.parser && mods.data) {
                state = mods.state;
                ui = mods.ui;
                parser = mods.parser;
                data = mods.data;
                console.log('[GeminiCollector] All modules loaded');
                return true;
            }
            await new Promise(r => setTimeout(r, 100));
        }
        console.error('[GeminiCollector] Modules failed to load within timeout');
        return false;
    }

    // Wait in short chunks so stop requests can interrupt long waits quickly
    async function waitWithStop(ms, step = 250) {
        let elapsed = 0;
        while (elapsed < ms) {
            if (state.shouldStop || !state.isCollecting) {
                return false;
            }
            const chunk = Math.min(step, ms - elapsed);
            await ui.simpleWait(chunk);
            elapsed += chunk;
        }
        return true;
    }

    // Count total characters in parsed response data
    function countResponseChars(format, parsedData) {
        if (format === 'table' && parsedData && parsedData.rows) {
            let total = 0;
            for (const row of parsedData.rows) {
                for (const [key, value] of Object.entries(row)) {
                    if (key.startsWith('col') && typeof value === 'string') {
                        total += value.length;
                    }
                }
            }
            return total;
        } else if (format === 'paragraph' && parsedData && parsedData.rawText) {
            return parsedData.rawText.length;
        } else if (format === 'markdown_code' && parsedData && parsedData.rawText) {
            return parsedData.rawText.length;
        }
        return 0;
    }

    function logCharLimitCheck(format, label, charCount) {
        const minChars = state.settings?.minCharLimit;
        const passed = charCount >= minChars;
        console.log(
            `[GeminiCollector] Char limit check (${format}) for ${label}: `
            + `${charCount}/${minChars} chars -> ${passed ? 'PASS' : 'FAIL'}`
        );
    }

    function buildPdfMarkdownPayload(pdfName, parsedMarkdownCode) {
        return {
            pdfName: String(pdfName || ''),
            rawText: parsedMarkdownCode?.rawText || ''
        };
    }

    function validatePdfMarkdownPayload(parsedMarkdownCode) {
        const errors = [];
        const warnings = [];
        const rawText = String(parsedMarkdownCode?.rawText || '').trim();
        const charCount = rawText.length;

        if (!rawText) {
            errors.push('Markdown code response is empty');
        }

        return {
            valid: errors.length === 0,
            errors,
            warnings,
            charCount
        };
    }

    async function getResumeBootstrap(mode) {
        const [savedState, { progressData, repetitionCount }] = await Promise.all([
            data.loadCollectionState(),
            chrome.storage.local.get(['progressData', 'repetitionCount'])
        ]);

        const storedCurrent = Number(progressData?.current);
        const storedTotal = Number(progressData?.total);
        const inferredCompletedFiles = mode === 'pdf'
            ? await data.getCompletedPdfFileCount(repetitionCount || state.REPETITION_COUNT || 1)
            : 0;

        if (!savedState) {
            return {
                savedState: null,
                current: mode === 'pdf'
                    ? inferredCompletedFiles
                    : Math.max(
                        Number.isFinite(storedCurrent) && storedCurrent >= 0 ? Math.floor(storedCurrent) : 0,
                        inferredCompletedFiles
                    ),
                total: Math.max(
                    Number.isFinite(storedTotal) && storedTotal > 0 ? Math.floor(storedTotal) : 0,
                    0
                )
            };
        }
        const fallbackCurrent = mode === 'pdf'
            ? inferredCompletedFiles
            : Number(savedState.successfullyCollected || 0);
        const fallbackTotal = mode === 'pdf'
            ? Number(savedState.pdfTotalFiles || 0)
            : 0;

        return {
            savedState,
            current: mode === 'pdf'
                ? Math.max(0, Math.floor(fallbackCurrent) || 0)
                : Math.max(
                    Number.isFinite(storedCurrent) && storedCurrent >= 0 ? Math.floor(storedCurrent) : 0,
                    Math.max(0, Math.floor(fallbackCurrent) || 0)
                ),
            total: Math.max(
                Number.isFinite(storedTotal) && storedTotal > 0 ? Math.floor(storedTotal) : 0,
                Math.max(0, Math.floor(fallbackTotal) || 0)
            )
        };
    }

    // Enter cooldown when all modes are rate-limited
    // Parses reset time from DOM; if unparseable, stops collection with error
    async function enterCooldown() {
        console.log('[GeminiCollector] Entering rate-limit cooldown...');

        // Parse reset time from DOM
        const resetInfo = await ui.parseRateLimitResetTime();
        if (!resetInfo) {
            // No parseable time - stop collection (user preference: no guessing)
            console.warn('[GeminiCollector] Could not parse reset time, stopping collection');
            state.isCollecting = false;
            state.isCooldown = false;
            state.cooldownResumeTimestamp = null;
            await data.clearCooldownState();
            await data.saveCollectionState({
                resumeReason: 'rate_limit_unparsed',
                resumeWindowMs: 24 * 60 * 60 * 1000
            });
            await chrome.storage.local.set({ isRunning: false });
            await data.updateProgress(
                state.isPdfMode ? state.pdfFileIndex : state.successfullyCollected,
                state.isPdfMode ? state.pdfTotalFiles : state.keywordList.length,
                'Error: Rate limited - could not determine reset time. Reload later and press Run to resume.'
            );
            data.notifyStopped();
            return;
        }

        const resumeTimestamp = resetInfo.resumeTimestamp;

        state.isCooldown = true;
        state.cooldownResumeTimestamp = resumeTimestamp;

        // Persist cooldown state for popup and page refresh recovery
        await data.saveCooldownState(resumeTimestamp);
        await data.saveCollectionState();

        // Notify popup of cooldown
        const remainingMs = resumeTimestamp - Date.now();
        const remainingMinutes = Math.ceil(remainingMs / 60000);

        data.sendMessage({
            action: 'cooldownStarted',
            resumeTimestamp: resumeTimestamp,
            remainingMinutes: remainingMinutes
        });

        await data.updateProgress(
            state.isPdfMode ? state.pdfFileIndex : state.successfullyCollected,
            state.isPdfMode ? state.pdfTotalFiles : state.keywordList.length,
            `Rate limited - cooldown ${remainingMinutes} min remaining...`
        );

        await chrome.storage.local.set({
            isRunning: true // keep running flag - we're paused but will resume
        });

        // Schedule auto-resume
        scheduleCooldownResume(resumeTimestamp);
    }

    async function refreshCooldownResetTimeFromUi(fallbackResumeTimestamp) {
        const parsedResetInfo = await ui.parseRateLimitResetTime();
        const fallbackTimestamp = Number(fallbackResumeTimestamp);

        if (!parsedResetInfo || !Number.isFinite(parsedResetInfo.resumeTimestamp)) {
            console.log('[GeminiCollector] Cooldown refresh check did not find a new reset time; keeping stored value');
            return fallbackTimestamp;
        }

        const parsedTimestamp = parsedResetInfo.resumeTimestamp;
        const timestampChanged =
            !Number.isFinite(fallbackTimestamp) ||
            Math.abs(parsedTimestamp - fallbackTimestamp) >= 60000;

        if (timestampChanged) {
            const previousIso = Number.isFinite(fallbackTimestamp)
                ? new Date(fallbackTimestamp).toISOString()
                : 'none';
            const parsedIso = new Date(parsedTimestamp).toISOString();
            console.log(`[GeminiCollector] Cooldown reset time refreshed from UI: ${previousIso} -> ${parsedIso}`);

            state.cooldownResumeTimestamp = parsedTimestamp;
            await data.saveCooldownState(parsedTimestamp);
            await data.saveCollectionState();

            const remainingMinutes = Math.max(0, Math.ceil((parsedTimestamp - Date.now()) / 60000));
            data.sendMessage({
                action: 'cooldownStarted',
                resumeTimestamp: parsedTimestamp,
                remainingMinutes: remainingMinutes
            });

            await data.updateProgress(
                state.isPdfMode ? state.pdfFileIndex : state.successfullyCollected,
                state.isPdfMode ? state.pdfTotalFiles : state.keywordList.length,
                `Rate limited - cooldown ${remainingMinutes} min remaining...`
            );
        } else {
            console.log('[GeminiCollector] Cooldown reset time unchanged after refresh');
        }

        return parsedTimestamp;
    }

    // Poll every 30s during cooldown; resume when expired
    function scheduleCooldownResume(resumeTimestamp) {
        if (state.cooldownTimerId) {
            clearTimeout(state.cooldownTimerId);
        }

        const checkAndResume = async () => {
            // Check if stopped during cooldown
            if (state.shouldStop || !state.isCollecting) {
                console.log('[GeminiCollector] Collection stopped during cooldown');
                state.isCooldown = false;
                state.cooldownResumeTimestamp = null;
                await data.clearCooldownState();
                return;
            }

            const remaining = resumeTimestamp - Date.now();

            if (remaining <= 0) {
                // Cooldown expired - resume collection
                console.log('[GeminiCollector] Cooldown expired, resuming collection...');
                state.isCooldown = false;
                state.cooldownResumeTimestamp = null;
                state.cooldownTimerId = null;
                await data.clearCooldownState();

                data.sendMessage({ action: 'cooldownEnded' });

                await data.updateProgress(
                    state.isPdfMode ? state.pdfFileIndex : state.successfullyCollected,
                    state.isPdfMode ? state.pdfTotalFiles : state.keywordList.length,
                    'Resuming after cooldown...'
                );

                // Re-attempt mode selection before resuming
                const modeResult = await ui.selectModeWithFallback();
                if (!modeResult) {
                    // Still rate-limited - re-enter cooldown
                    console.warn('[GeminiCollector] Still rate-limited after cooldown, re-entering...');
                    await enterCooldown();
                    return;
                }

                // Reset chat state for fresh resume
                state.systemPromptSent = false;
                state.promptsInCurrentChat = 0;

                // Resume the appropriate processing loop
                if (state.isPdfMode) {
                    await processNextPdf();
                } else {
                    await processNextBatch();
                }
            } else {
                // Not expired - update status and check again in 30 seconds
                const remainingMinutes = Math.ceil(remaining / 60000);
                await data.updateProgress(
                    state.isPdfMode ? state.pdfFileIndex : state.successfullyCollected,
                    state.isPdfMode ? state.pdfTotalFiles : state.keywordList.length,
                    `Rate limited - cooldown ${remainingMinutes} min remaining...`
                );

                data.sendMessage({
                    action: 'cooldownTick',
                    resumeTimestamp: resumeTimestamp,
                    remainingMs: remaining
                });

                // Check every 30 seconds
                state.cooldownTimerId = setTimeout(checkAndResume, 30000);
                state.addTimeout(state.cooldownTimerId);
            }
        };

        // Start immediately
        checkAndResume();
    }

    function isPdfFolderCompleted(fileList, completedFileIndex) {
        const currentFile = fileList[completedFileIndex];
        if (!currentFile) return false;

        const currentFolder = String(currentFile.folderName || 'Ungrouped').trim().toLowerCase();
        const nextFile = fileList[completedFileIndex + 1];
        if (!nextFile) return true;

        const nextFolder = String(nextFile.folderName || 'Ungrouped').trim().toLowerCase();
        return currentFolder !== nextFolder;
    }

    // Compute and send per-folder progress to popup
    function sendPdfFolderProgress() {
        if (!state.isPdfMode || !state.pdfFilesData) return;

        const folderMap = new Map();
        state.pdfFilesData.forEach((file, index) => {
            const folderName = String(file.folderName || 'Ungrouped').trim() || 'Ungrouped';
            if (!folderMap.has(folderName)) {
                folderMap.set(folderName, { name: folderName, total: 0, completed: 0, status: 'pending' });
            }
            const folder = folderMap.get(folderName);
            folder.total++;
            if (index < state.pdfFileIndex) {
                folder.completed++;
            }
        });

        // Determine status for each folder
        const currentFile = state.pdfFilesData[state.pdfFileIndex];
        const currentFolderName = currentFile
            ? String(currentFile.folderName || 'Ungrouped').trim() || 'Ungrouped'
            : null;

        folderMap.forEach((folder) => {
            if (folder.completed >= folder.total) {
                folder.status = 'done';
            } else if (folder.name === currentFolderName) {
                folder.status = 'processing';
            }
        });

        const folders = Array.from(folderMap.values());
        try {
            chrome.runtime.sendMessage({
                action: 'pdfFolderProgress',
                folders,
                currentFolderName
            }).catch(() => {});
        } catch (e) {
            // Popup may be closed
        }
    }

    // Message handler for popup communication
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        console.log('[GeminiCollector] Received message:', message.action);

        switch (message.action) {
            case 'ping':
                sendResponse({ pong: true, url: window.location.href });
                break;

            case 'startCollection':
                handleStartCollection(message);
                sendResponse({ success: true });
                break;

            case 'startPdfCollection':
                handleStartPdfCollection(message);
                sendResponse({ success: true });
                break;

            case 'stopCollection':
                handleStopCollection();
                sendResponse({ success: true });
                break;

            case 'clearProgress':
                handleClearProgress();
                sendResponse({ success: true });
                break;

            case 'updateSettings':
                handleUpdateSettings(message.settings);
                sendResponse({ success: true });
                break;

            default:
                sendResponse({ success: false, error: 'Unknown action' });
        }

        return true; // Keep channel open for async response
    });

    // Handle start collection command
    async function handleStartCollection(config) {
        console.log('[GeminiCollector] Starting collection with config:', config);

        try {
            const resumeBootstrap = await getResumeBootstrap('keyword');
            await data.updateProgress(
                resumeBootstrap.current,
                resumeBootstrap.total,
                resumeBootstrap.savedState ? 'Resuming collection...' : 'Initializing collection...'
            );

            // Reset state
            state.reset();
            state.isCollecting = true;
            state.shouldStop = false;
            state.collectionStartTimestamp = Date.now();
            if (window.GeminiFloatingStats) window.GeminiFloatingStats.show();

            // Load settings from storage
            await state.loadSettings();

            // Override with config if provided
            if (config.promptKey) {
                state.CURRENT_PROMPT_KEY = config.promptKey;
            }
            if (config.keywordBatchSize) {
                state.KEYWORD_BATCH_SIZE = parseInt(config.keywordBatchSize, 10) || 5;
            }
            if (config.rangeStartRow) {
                state.settings.startRow = parseInt(config.rangeStartRow, 10) || 1;
            }
            if (config.rangeEndRow) {
                state.settings.endRow = parseInt(config.rangeEndRow, 10) || null;
            }

            // Load system prompts
            state.SYSTEM_PROMPTS_LIBRARY = await data.loadSystemPrompts();

            // Load keywords from Excel file
            const keywords = await data.loadKeywords();
            state.keywordList = keywords;

            if (keywords.length === 0) {
                throw new Error('No keywords found in the uploaded file');
            }

            console.log(`[GeminiCollector] Loaded ${keywords.length} keywords`);

            // Check for resume state
            const savedState = resumeBootstrap.savedState || await data.loadCollectionState();
            if (savedState && savedState.currentIndex > 0) {
                console.log('[GeminiCollector] Resuming from index:', savedState.currentIndex);
                state.currentIndex = savedState.currentIndex;
                state.successfullyCollected = savedState.successfullyCollected || 0;
                state.completedKeywords = new Set(savedState.completedKeywords || []);
                // Note: Don't restore promptsInCurrentChat and systemPromptSent
                // because this is a fresh page load - the chat is new
            }

            // Update progress - show successfullyCollected (or 0 if starting fresh)
            await data.updateProgress(state.successfullyCollected, keywords.length, 'Starting collection...');

            // Wait for page to be ready
            const pageReady = await ui.waitForPageReady(15000);
            if (!pageReady) {
                throw new Error('Page not ready - input element not found');
            }

            // Select the configured Gemini mode (Fast, Thinking, or Pro)
            console.log('[GeminiCollector] Selecting Gemini mode...');
            const modeResult = await ui.selectModeWithFallback();

            if (!modeResult) {
                await enterCooldown();
                return;
            }

            await ui.simpleWait(500);

            // Reset chat state for fresh page (system prompt not sent yet)
            state.systemPromptSent = false;
            state.promptsInCurrentChat = 0;

            // Start processing
            await processNextBatch();

        } catch (error) {
            console.error('[GeminiCollector] Collection error:', error);
            state.isCollecting = false;
            await chrome.storage.local.set({ isRunning: false });
            await data.updateProgress(0, 0, 'Error: ' + error.message);
            data.notifyStopped();
        }
    }

    // Handle stop collection command
    function handleStopCollection() {
        console.log('[GeminiCollector] Stopping collection...');
        state.shouldStop = true;
        state.isCollecting = false;
        if (window.GeminiFloatingStats) window.GeminiFloatingStats.onCollectionEnd();

        // Clear cooldown state
        state.isCooldown = false;
        state.cooldownResumeTimestamp = null;
        if (state.cooldownTimerId) {
            clearTimeout(state.cooldownTimerId);
            state.cooldownTimerId = null;
        }

        state.clearTimeouts();
        chrome.storage.local.set({
            isRunning: false,
            currentStatus: 'Stopped'
        }).catch(() => {});
        chrome.storage.local.remove(['pendingCommand', 'cooldownState']).catch(() => {});
        data.sendMessage({ action: 'cooldownEnded' });
        data.notifyStopped();
    }

    // Handle clear progress command
    async function handleClearProgress() {
        console.log('[GeminiCollector] Clearing progress...');
        state.reset();
        await data.clearCollectionState();
        await data.updateProgress(0, 0, 'Ready');
    }

    // Handle settings update
    async function handleUpdateSettings(settings) {
        console.log('[GeminiCollector] Updating settings:', settings);
        if (settings.keywordBatchSize) {
            state.KEYWORD_BATCH_SIZE = parseInt(settings.keywordBatchSize, 10) || 5;
        }
        if (settings.promptsPerChat) {
            state.PROMPTS_PER_CHAT = parseInt(settings.promptsPerChat, 10) || 5;
        }
    }

    // Main processing loop - process next batch of keywords
    async function processNextBatch() {
        if (!state.isCollecting || state.shouldStop) {
            console.log('[GeminiCollector] Collection stopped or not running');
            return;
        }

        // Check if all keywords processed
        if (state.currentIndex >= state.keywordList.length) {
            console.log('[GeminiCollector] All keywords processed!');
            state.isCollecting = false;
            if (window.GeminiFloatingStats) window.GeminiFloatingStats.onCollectionEnd();
            await chrome.storage.local.set({ isRunning: false });
            await data.updateProgress(
                state.successfullyCollected,
                state.keywordList.length,
                'Collection complete!'
            );
            data.notifyComplete();
            await data.clearCollectionState();
            return;
        }

        // Check if we need to start a new chat (too many prompts in current chat)
        if (state.promptsInCurrentChat >= state.PROMPTS_PER_CHAT) {
            console.log('[GeminiCollector] Starting new chat (prompts per chat limit reached)');
            const newChatResult = await ui.startNewChat();

            if (!newChatResult) {
                await enterCooldown();
                return;
            }

            state.promptsInCurrentChat = 0;
            state.systemPromptSent = false;
            state.lastSavedTableHash = null;  // Reset hash for new chat session
            await ui.simpleWait(2000);
        }

        try {
            // Get the next batch of keywords
            const batchSize = state.KEYWORD_BATCH_SIZE;
            const batchStart = state.currentIndex;
            const batchEnd = Math.min(batchStart + batchSize, state.keywordList.length);
            const batch = state.keywordList.slice(batchStart, batchEnd);

            // Build repetition info string
            const repInfo = state.REPETITION_COUNT > 1
                ? ` (rep ${state.currentRepetition + 1}/${state.REPETITION_COUNT})`
                : '';

            console.log(`[GeminiCollector] Processing batch ${batchStart + 1}-${batchEnd} of ${state.keywordList.length}${repInfo}`);

            // Join keywords with newlines for batch input
            const batchText = batch.join('\n');

            // Build the message - include system prompt if not yet sent in this chat
            let messageToSend = batchText;
            if (!state.systemPromptSent) {
                const promptText = await data.getSelectedPrompt();
                if (promptText) {
                    // Combine system prompt with first batch of keywords
                    // Trim prompt to avoid extra empty lines from trailing newlines
                    messageToSend = promptText.trim() + '\n\n' + batchText;
                    console.log('[GeminiCollector] Sending system prompt with first batch of keywords');
                }
                state.systemPromptSent = true;

                // Update status for combined prompt (keep current progress, don't reset to 0)
                await data.updateProgress(
                    state.successfullyCollected,
                    state.keywordList.length,
                    `Sending system prompt + ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}${repInfo}`
                );
            } else {
                // Update status for regular batch (show successfullyCollected, not currentIndex)
                await data.updateProgress(
                    state.successfullyCollected,
                    state.keywordList.length,
                    `Preparing: ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}${repInfo}`
                );
            }

            // Check for rate limits before submitting
            const rateLimitCheck = await ui.checkRateLimitBeforeSubmit();
            if (!rateLimitCheck) {
                await enterCooldown();
                return;
            }

            // Input and submit the message
            await ui.typeInInput(messageToSend);
            await ui.randomDelay(500, 1000);
            const keywordPromptSubmitted = await ui.submitPrompt();
            if (keywordPromptSubmitted) {
                await data.incrementLifetimeStats({ promptsSent: 1 });
            }
            await data.updateProgress(
                state.successfullyCollected,
                state.keywordList.length,
                'Processing...'
            );

            // Wait for response
            const result = await parser.waitForResponse(state.RESPONSE_TIMEOUT);

            // Get expected format from settings
            const expectedFormat = state.settings.formatValidation || 'table';

            // For non-table formats (paragraph, markdown_code, all), treat NO_TABLE as success
            // since waitForResponse() specifically looks for tables
            if (!result.success && result.reason === 'NO_TABLE' && result.container
                && (expectedFormat === 'paragraph' || expectedFormat === 'markdown_code' || expectedFormat === 'all')) {
                result.success = true;
            }

            // Validate format if response was successful
            if (result.success && result.container) {
                const formatCheck = parser.validateFormat(result.container, expectedFormat);

                if (!formatCheck.valid) {
                    console.warn(`[GeminiCollector] Format mismatch: expected ${formatCheck.expected}, got ${formatCheck.actual}`);

                    // Handle format mismatch with retry logic (max 2 retries)
                    if (state.formatRetryCount < state.MAX_FORMAT_RETRIES) {
                        state.formatRetryCount++;
                        console.log(`[GeminiCollector] Retrying for correct format (attempt ${state.formatRetryCount}/${state.MAX_FORMAT_RETRIES})...`);

                        await data.updateProgress(
                            state.successfullyCollected,
                            state.keywordList.length,
                            `Format mismatch, retrying: ${batch[0]} (expected ${formatCheck.expected})...`
                        );

                        await ui.randomDelay(2000, 3000);
                        // Don't increment index, will retry same batch
                        await processNextBatch();
                        return;
                    } else {
                        // Max format retries reached - skip and start new chat
                        console.warn(`[GeminiCollector] Max format retries reached, skipping keyword and starting new chat...`);
                        state.formatRetryCount = 0;

                        await data.updateProgress(
                            state.successfullyCollected,
                            state.keywordList.length,
                            `Skipping: ${batch[0]} (format mismatch)...`
                        );

                        // Start new chat for next keyword
                        const newChatResult = await ui.startNewChat();

                        if (!newChatResult) {
                            await enterCooldown();
                            return;
                        }

                        state.promptsInCurrentChat = 0;
                        state.systemPromptSent = false;
                        state.lastSavedTableHash = null;
                        await ui.simpleWait(2000);

                        // Move to next batch
                        state.currentIndex += state.KEYWORD_BATCH_SIZE;
                        await data.saveCollectionState();
                        await processNextBatch();
                        return;
                    }
                }

                // Format is valid - reset format retry count
                state.formatRetryCount = 0;

                // Process based on detected format
                if (formatCheck.format === 'table' && result.table) {
                    // Parse the table
                    const tableHash = parser.getTableHash(result.table);
                    const parsedData = parser.parseTable(result.table);

                    if (parsedData && parsedData.rows.length > 0) {
                        // Minimum character limit check
                        if (state.settings.minCharLimitEnabled) {
                            const charCount = countResponseChars('table', parsedData);
                            logCharLimitCheck('table', batch[0], charCount);
                            if (charCount < state.settings.minCharLimit) {
                                console.warn(`[GeminiCollector] Response below min char limit: ${charCount} < ${state.settings.minCharLimit}`);
                                if (state.currentBatchRetryCount < state.MAX_BATCH_RETRIES) {
                                    state.currentBatchRetryCount++;
                                    console.log(`[GeminiCollector] Retrying for more content (attempt ${state.currentBatchRetryCount}/${state.MAX_BATCH_RETRIES})...`);
                                    await data.updateProgress(
                                        state.successfullyCollected,
                                        state.keywordList.length,
                                        `Too short (${charCount} chars), retrying: ${batch[0]}...`
                                    );
                                    await ui.randomDelay(2000, 3000);
                                    await processNextBatch();
                                    return;
                                } else {
                                    console.warn(`[GeminiCollector] Max retries reached for min char limit, accepting response...`);
                                }
                            }
                        }

                        // Check if duplicate (for logging only - still save)
                        const isDuplicate = (tableHash === state.lastSavedTableHash);
                        if (isDuplicate) {
                            console.log('[GeminiCollector] Note: Same content as previous response (still saving)');
                        }

                        // Always save the data - pass repetition number
                        await data.saveTableData(batch[0], parsedData, state.currentRepetition + 1);
                        state.lastSavedTableHash = tableHash;
                        state.totalProcessed += parsedData.rows.length;

                        // Increment successfully collected count (only on first repetition to count unique keywords)
                        if (state.currentRepetition === 0) {
                            state.successfullyCollected += batch.length;
                        }

                        // Update progress immediately after successful collection
                        await data.updateProgress(
                            state.successfullyCollected,
                            state.keywordList.length,
                            `Collected: ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}`
                        );

                        // Reset retry count on success
                        state.currentBatchRetryCount = 0;

                        console.log(`[GeminiCollector] Saved ${parsedData.rows.length} rows (rep ${state.currentRepetition + 1})`);
                    } else {
                        console.warn('[GeminiCollector] Table parsed but no rows found');
                        // Treat as no-table response, will retry below
                        result.success = false;
                        result.reason = 'EMPTY_TABLE';
                    }
                } else if (formatCheck.format === 'paragraph') {
                    // Parse paragraph response
                    const parsedParagraph = parser.parseParagraph(result.container);

                    if (parsedParagraph && parsedParagraph.rawText.length > 0) {
                        // Minimum character limit check
                        if (state.settings.minCharLimitEnabled) {
                            const charCount = countResponseChars('paragraph', parsedParagraph);
                            logCharLimitCheck('paragraph', batch[0], charCount);
                            if (charCount < state.settings.minCharLimit) {
                                console.warn(`[GeminiCollector] Response below min char limit: ${charCount} < ${state.settings.minCharLimit}`);
                                if (state.currentBatchRetryCount < state.MAX_BATCH_RETRIES) {
                                    state.currentBatchRetryCount++;
                                    console.log(`[GeminiCollector] Retrying for more content (attempt ${state.currentBatchRetryCount}/${state.MAX_BATCH_RETRIES})...`);
                                    await data.updateProgress(
                                        state.successfullyCollected,
                                        state.keywordList.length,
                                        `Too short (${charCount} chars), retrying: ${batch[0]}...`
                                    );
                                    await ui.randomDelay(2000, 3000);
                                    await processNextBatch();
                                    return;
                                } else {
                                    console.warn(`[GeminiCollector] Max retries reached for min char limit, accepting response...`);
                                }
                            }
                        }

                        // Save paragraph data
                        await data.saveParagraphData(batch[0], parsedParagraph, state.currentRepetition + 1);
                        state.totalProcessed += 1;

                        // Increment successfully collected count (only on first repetition)
                        if (state.currentRepetition === 0) {
                            state.successfullyCollected += batch.length;
                        }

                        // Update progress
                        await data.updateProgress(
                            state.successfullyCollected,
                            state.keywordList.length,
                            `Collected: ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}`
                        );

                        // Reset retry count on success
                        state.currentBatchRetryCount = 0;

                        console.log(`[GeminiCollector] Saved paragraph response (rep ${state.currentRepetition + 1})`);
                    } else {
                        console.warn('[GeminiCollector] Paragraph parsed but no content found');
                        result.success = false;
                        result.reason = 'EMPTY_PARAGRAPH';
                    }
                } else if (formatCheck.format === 'markdown_code') {
                    // Parse markdown code block with XML-tagged content
                    const parsedMarkdownCode = parser.parseMarkdownCode(result.container);

                    if (parsedMarkdownCode && parsedMarkdownCode.rawText.length > 0) {
                        // Minimum character limit check
                        if (state.settings.minCharLimitEnabled) {
                            const charCount = countResponseChars('markdown_code', parsedMarkdownCode);
                            logCharLimitCheck('markdown_code', batch[0], charCount);
                            if (charCount < state.settings.minCharLimit) {
                                console.warn(`[GeminiCollector] Response below min char limit: ${charCount} < ${state.settings.minCharLimit}`);
                                if (state.currentBatchRetryCount < state.MAX_BATCH_RETRIES) {
                                    state.currentBatchRetryCount++;
                                    console.log(`[GeminiCollector] Retrying for more content (attempt ${state.currentBatchRetryCount}/${state.MAX_BATCH_RETRIES})...`);
                                    await data.updateProgress(
                                        state.successfullyCollected,
                                        state.keywordList.length,
                                        `Too short (${charCount} chars), retrying: ${batch[0]}...`
                                    );
                                    await ui.randomDelay(2000, 3000);
                                    await processNextBatch();
                                    return;
                                } else {
                                    console.warn(`[GeminiCollector] Max retries reached for min char limit, accepting response...`);
                                }
                            }
                        }

                        // Save markdown code data
                        await data.saveMarkdownCodeData(batch[0], parsedMarkdownCode, state.currentRepetition + 1);
                        state.totalProcessed += 1;

                        // Increment successfully collected count (only on first repetition)
                        if (state.currentRepetition === 0) {
                            state.successfullyCollected += batch.length;
                        }

                        // Update progress
                        await data.updateProgress(
                            state.successfullyCollected,
                            state.keywordList.length,
                            `Collected: ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}`
                        );

                        // Reset retry count on success
                        state.currentBatchRetryCount = 0;

                        console.log(`[GeminiCollector] Saved markdown code response (rep ${state.currentRepetition + 1}): ${parsedMarkdownCode.hadiths.length} hadiths`);
                    } else {
                        console.warn('[GeminiCollector] Markdown code parsed but no content found');
                        result.success = false;
                        result.reason = 'EMPTY_MARKDOWN_CODE';
                    }
                }
            }

            // Handle unsuccessful responses (NO_TABLE, AI_REFUSAL, ERROR_RESPONSE, EMPTY_TABLE, EMPTY_PARAGRAPH, STOPPED_RESPONSE)
            if (!result.success) {
                console.warn('[GeminiCollector] Response unsuccessful:', result.reason);

                // For stopped responses, start a new chat before retrying
                if (result.reason === 'STOPPED_RESPONSE') {
                    console.log('[GeminiCollector] Response was stopped, starting new chat...');
                    const newChatResult = await ui.startNewChat();

                    if (!newChatResult) {
                        await enterCooldown();
                        return;
                    }

                    state.promptsInCurrentChat = 0;
                    state.systemPromptSent = false;
                    state.lastSavedTableHash = null;
                    await ui.simpleWait(2000);
                }

                // Retry if retryInvalidFormat is enabled and haven't exceeded max retries
                if (state.settings.retryInvalidFormat && state.currentBatchRetryCount < state.MAX_BATCH_RETRIES) {
                    state.currentBatchRetryCount++;
                    console.log(`[GeminiCollector] Retrying batch (attempt ${state.currentBatchRetryCount}/${state.MAX_BATCH_RETRIES})...`);

                    await data.updateProgress(
                        state.successfullyCollected,
                        state.keywordList.length,
                        `Retrying: ${batch[0]} (${result.reason || 'no response'})...`
                    );

                    await ui.randomDelay(2000, 3000);
                    // Don't increment index, will retry same batch
                    await processNextBatch();
                    return;
                } else if (state.currentBatchRetryCount >= state.MAX_BATCH_RETRIES) {
                    console.warn(`[GeminiCollector] Max retries reached for batch, skipping...`);
                    state.currentBatchRetryCount = 0; // Reset for next batch
                }
            }

            // Update repetition tracking
            state.currentRepetition++;
            state.promptsInCurrentChat++;

            // Only move to next batch if all repetitions are done
            if (state.currentRepetition >= state.REPETITION_COUNT) {
                state.currentIndex = batchEnd;
                state.currentRepetition = 0;
                batch.forEach(kw => state.completedKeywords.add(kw));
            }
            // else: keep same currentIndex, will repeat same batch

            // Save state for resume
            await data.saveCollectionState();

            // Update progress with repetition info (only show status, progress already updated on successful collection)
            const completedRepInfo = state.REPETITION_COUNT > 1
                ? (state.currentRepetition === 0
                    ? ' (all reps done)'
                    : ` (rep ${state.currentRepetition}/${state.REPETITION_COUNT})`)
                : '';
            await data.updateProgress(
                state.successfullyCollected,
                state.keywordList.length,
                `Completed: ${batch[0]}${completedRepInfo}`
            );

            // Random delay before next batch
            await ui.randomDelay(state.MIN_DELAY, state.MAX_DELAY);

            // Continue with next batch
            await processNextBatch();

        } catch (error) {
            console.error('[GeminiCollector] Error processing batch:', error);

            // Save failed keywords
            const batchSize = state.KEYWORD_BATCH_SIZE;
            const batch = state.keywordList.slice(state.currentIndex, state.currentIndex + batchSize);
            state.failedKeywords.push(...batch);

            // Move to next batch anyway
            state.currentIndex += batchSize;
            await data.saveCollectionState();

            // Update status (don't increment successfullyCollected on error)
            await data.updateProgress(
                state.successfullyCollected,
                state.keywordList.length,
                `Error: ${error.message} - Continuing...`
            );

            // Wait a bit longer after error
            await ui.simpleWait(3000);

            // Continue if not stopped
            if (state.isCollecting && !state.shouldStop) {
                await processNextBatch();
            }
        }
    }

    // ===== PDF COLLECTION =====

    // Handle start PDF collection command
    async function handleStartPdfCollection(config) {
        console.log('[GeminiCollector] Starting PDF collection with config:', config);

        try {
            const resumeBootstrap = await getResumeBootstrap('pdf');
            await data.updateProgress(
                resumeBootstrap.current,
                resumeBootstrap.total,
                resumeBootstrap.savedState ? 'Resuming PDF collection...' : 'Initializing PDF collection...'
            );

            state.reset();
            state.isCollecting = true;
            state.shouldStop = false;
            state.collectionStartTimestamp = Date.now();
            if (window.GeminiFloatingStats) window.GeminiFloatingStats.show();
            state.isPdfMode = true;

            await state.loadSettings();

            // Override with PDF-specific config
            state.pdfSettings.waitTime = config.waitTime || 30;
            state.pdfSettings.sendSystemPrompt = config.sendSystemPrompt !== false;
            if (config.promptKey) state.CURRENT_PROMPT_KEY = config.promptKey;
            if (config.repetitionCount) state.REPETITION_COUNT = parseInt(config.repetitionCount) || 1;

            // Per-folder prompt assignments
            state.pdfFolderPrompts = config.pdfFolderPrompts || {};

            // Load continuation mode toggle and reset tracking state
            const { continuationModeEnabled } = await chrome.storage.local.get(['continuationModeEnabled']);
            state.continuationModeEnabled = continuationModeEnabled || false;
            state.lastChunkEndText = '';
            state.currentFolderName = null;

            // Load system prompts
            state.SYSTEM_PROMPTS_LIBRARY = await data.loadSystemPrompts();

            // Load PDF files from storage
            state.pdfFilesData = await data.loadPdfFiles();
            state.pdfTotalFiles = state.pdfFilesData.length;

            if (state.pdfTotalFiles === 0) {
                throw new Error('No PDF files found. Upload PDF folders in Config > Multi PDF Scrapper.');
            }

            console.log(`[GeminiCollector] Loaded ${state.pdfTotalFiles} PDF files`);

            // Check for resume state (PDF mode)
            const savedState = resumeBootstrap.savedState || await data.loadCollectionState();
            const inferredCompletedFiles = await data.getCompletedPdfFileCount(state.REPETITION_COUNT);
            if (savedState && savedState.isPdfMode) {
                console.log('[GeminiCollector] Restoring PDF resume state:', {
                    savedIndex: savedState.pdfFileIndex || 0,
                    inferredCompletedFiles
                });
            }
            state.pdfFileIndex = inferredCompletedFiles;
            state.pdfCompletedFiles = inferredCompletedFiles;

            await data.updateProgress(state.pdfFileIndex, state.pdfTotalFiles, 'Starting PDF processing...');

            // Wait for page ready
            const pageReady = await ui.waitForPageReady(15000);
            if (!pageReady) throw new Error('Page not ready');

            // Select mode with fallback
            const modeResult = await ui.selectModeWithFallback();

            if (!modeResult) {
                await enterCooldown();
                return;
            }

            await ui.simpleWait(500);

            state.systemPromptSent = false;
            state.promptsInCurrentChat = 0;

            // Start processing PDFs
            await processNextPdf();

        } catch (error) {
            console.error('[GeminiCollector] PDF collection error:', error);
            state.isCollecting = false;
            state.isPdfMode = false;
            await chrome.storage.local.set({ isRunning: false });
            await data.updateProgress(0, 0, 'Error: ' + error.message);
            data.notifyStopped();
        }
    }

    // Extract plain text from a Gemini response container (used by Continuation Mode)
    function extractRawTextFromContainer(container) {
        if (!container) return '';
        return (container.innerText || container.textContent || '').trim();
    }

    // Hardcoded continuation templates
    const CONTINUATION_FIRST_CHUNK_SUFFIX =
        'CRITICAL RULE FOR THE LAST PAGE: If a sentence or paragraph is cut off at the very bottom of the final page, do not guess the rest. Transcribe exactly what is visible, close the XML tag, and add a continued attribute. Example: <text continued="true">...the last visible words here</text>';

    const CONTINUATION_TEMPLATE =
        'CONTINUATION INSTRUCTIONS: The previous chunk ended exactly with this text: "{LAST_WORDS}". ' +
        '1. Look at the first image I just uploaded. Visually locate where those exact words end. ' +
        '2. Begin your new transcription immediately AFTER those words. Do not repeat them. ' +
        '3. If you are finishing a cut-off sentence from the previous chunk, start it like this: <text continued="from_previous">...the rest of the sentence goes here.</text> ' +
        '4. Just like before, if this current chunk ends mid-sentence on the final page, use <text continued="true">...last words</text>.';

    const CONTINUATION_OVERLAP_CHARS = 100;

    // Build the final prompt text for a PDF, appending continuation instructions if enabled.
    // Resets when folder changes (each folder = independent sequence).
    function buildContinuationPrompt(basePromptText, folderName) {
        if (!state.continuationModeEnabled) return basePromptText;

        const normalizedFolder = String(folderName || 'Ungrouped').trim();

        // Folder change → reset sequence
        if (state.currentFolderName !== normalizedFolder) {
            console.log(`[GeminiCollector] Continuation: folder changed to "${normalizedFolder}", resetting sequence`);
            state.currentFolderName = normalizedFolder;
            state.lastChunkEndText = '';
        }

        if (!state.lastChunkEndText) {
            // First chunk in sequence
            console.log(`[GeminiCollector] Continuation: first chunk in "${normalizedFolder}"`);
            return basePromptText + '\n\n' + CONTINUATION_FIRST_CHUNK_SUFFIX;
        } else {
            // Continuation chunk — inject last words into template
            const suffix = CONTINUATION_TEMPLATE.split('{LAST_WORDS}').join(state.lastChunkEndText);
            console.log(`[GeminiCollector] Continuation: subsequent chunk, injecting last ${state.lastChunkEndText.length} chars`);
            return basePromptText + '\n\n' + suffix;
        }
    }

    // Process next PDF in queue
    async function processNextPdf() {
        if (!state.isCollecting || state.shouldStop) {
            console.log('[GeminiCollector] PDF collection stopped');
            return;
        }

        // Check if all PDFs processed
        if (state.pdfFileIndex >= state.pdfTotalFiles) {
            console.log('[GeminiCollector] All PDFs processed!');
            state.isCollecting = false;
            state.isPdfMode = false;
            if (window.GeminiFloatingStats) window.GeminiFloatingStats.onCollectionEnd();
            await chrome.storage.local.set({ isRunning: false });
            await data.updateProgress(
                state.pdfTotalFiles,
                state.pdfTotalFiles,
                'PDF collection complete!'
            );
            sendPdfFolderProgress();
            data.notifyComplete();
            return;
        }

        const pdfFile = state.pdfFilesData[state.pdfFileIndex];
        const pdfLabel = pdfFile.relativePath
            || (pdfFile.folderName ? `${pdfFile.folderName}/${pdfFile.name}` : pdfFile.name);
        const repInfo = state.REPETITION_COUNT > 1
            ? ` (rep ${state.pdfCurrentRepetition + 1}/${state.REPETITION_COUNT})`
            : '';

        console.log(`[GeminiCollector] Processing PDF ${state.pdfFileIndex + 1}/${state.pdfTotalFiles}: ${pdfLabel}${repInfo}`);

        try {
            // Notify popup: file is processing + folder progress
            data.notifyPdfFileStatus(state.pdfFileIndex, 'processing');
            sendPdfFolderProgress();
            await data.updateProgress(
                state.pdfFileIndex,
                state.pdfTotalFiles,
                `Preparing: ${pdfLabel}${repInfo}`
            );

            // Start new chat for each PDF (ensures clean context)
            if (state.promptsInCurrentChat > 0) {
                const newChatResult = await ui.startNewChat();

                if (!newChatResult) {
                    await enterCooldown();
                    return;
                }

                state.promptsInCurrentChat = 0;
                state.systemPromptSent = false;
                await ui.simpleWait(2000);
            }

            // Check for rate limit banner before starting PDF processing
            const pdfStartCheck = await ui.checkRateLimitBeforeSubmit();
            if (!pdfStartCheck) {
                await enterCooldown();
                return;
            }

            // Step 1: Paste the PDF file
            await ui.pastePdfFile(pdfFile.data, pdfFile.name);

            // Step 2: Wait for upload readiness using UI activity, with the configured wait as fallback
            const waitTimeMs = state.pdfSettings.waitTime * 1000;
            console.log(`[GeminiCollector] Waiting for PDF upload readiness (activity-based, ${state.pdfSettings.waitTime}s fallback)...`);
            await data.updateProgress(
                state.pdfFileIndex,
                state.pdfTotalFiles,
                `Waiting for upload readiness: ${pdfLabel} (activity + ${state.pdfSettings.waitTime}s fallback)...`
            );
            const uploadWaitResult = await ui.waitForPdfUploadReady(pdfFile.name, waitTimeMs);
            if (!uploadWaitResult?.ready) {
                console.log('[GeminiCollector] Stopped during PDF upload wait');
                return;
            }
            if (uploadWaitResult.usedFallback) {
                console.warn(`[GeminiCollector] PDF upload readiness used fallback timer for ${pdfLabel}`);
            }

            // Step 3: Type system prompt if configured (use per-folder prompt if available)
            if (state.pdfSettings.sendSystemPrompt) {
                const folderPromptId = state.pdfFolderPrompts && state.pdfFolderPrompts[pdfFile.folderName];
                const promptText = folderPromptId
                    ? await data.getPromptById(folderPromptId)
                    : await data.getSelectedPrompt();
                if (promptText) {
                    const builtPrompt = buildContinuationPrompt(promptText.trim(), pdfFile.folderName);
                    await ui.typeInInput(builtPrompt);
                    await ui.simpleWait(500);
                    console.log(`[GeminiCollector] System prompt typed with PDF (${folderPromptId ? 'folder: ' + folderPromptId : 'global'})`);
                }
            }

            // Step 4: Check rate limit and Submit
            const pdfRateLimitCheck = await ui.checkRateLimitBeforeSubmit();
            if (!pdfRateLimitCheck) {
                await enterCooldown();
                return;
            }

            const pdfPromptSubmitted = await ui.submitPrompt();
            if (pdfPromptSubmitted) {
                await data.incrementLifetimeStats({ promptsSent: 1 });
                state.promptsInCurrentChat++;
            }
            await data.updateProgress(
                state.pdfFileIndex,
                state.pdfTotalFiles,
                'Processing...'
            );

            // Step 5: Wait for JSON response
            const result = await parser.waitForPdfResponse(state.RESPONSE_TIMEOUT);
            let pdfSavedSuccessfully = false;
            let pdfFailureReason = null;

            if (result.success && result.format === 'json' && (result.jsonBlocks?.length || result.json)) {
                // Step 6: Validate and save JSON block(s)
                const jsonBlocks = (result.jsonBlocks && result.jsonBlocks.length > 0)
                    ? result.jsonBlocks
                    : [{
                        index: 1,
                        rawJson: result.rawJson,
                        json: result.json,
                        validation: result.validation || parser.validateHadithJson(result.json)
                    }];

                for (let i = 0; i < jsonBlocks.length; i++) {
                    const block = jsonBlocks[i];
                    const validation = block.validation || parser.validateHadithJson(block.json);

                    if (validation.valid) {
                        console.log(`[GeminiCollector] Valid JSON block ${i + 1}/${jsonBlocks.length}: ${validation.hadithCount} hadiths, ${validation.chapterCount} chapters`);
                    } else {
                        console.warn(`[GeminiCollector] JSON block ${i + 1}/${jsonBlocks.length} validation issues:`, validation.errors);
                    }

                    // Save each block separately (append behavior)
                    await data.savePdfJsonResult(
                        pdfFile.name,
                        block.json,
                        state.pdfCurrentRepetition + 1,
                        validation,
                        {
                            blockIndex: i + 1,
                            blockCount: jsonBlocks.length,
                            rawJson: block.rawJson || '',
                            folderName: pdfFile.folderName || 'Ungrouped',
                            relativePath: pdfLabel
                        }
                    );

                    if (validation.warnings && validation.warnings.length > 0) {
                        console.warn(`[GeminiCollector] JSON block ${i + 1} warnings:`, validation.warnings);
                    }
                }

                console.log(`[GeminiCollector] Saved ${jsonBlocks.length} JSON block(s) for ${pdfLabel}`);
                pdfSavedSuccessfully = true;
                // Capture last N chars for Continuation Mode
                if (state.continuationModeEnabled && result.container) {
                    const rawText = extractRawTextFromContainer(result.container);
                    state.lastChunkEndText = rawText.slice(-CONTINUATION_OVERLAP_CHARS).trim();
                    console.log(`[GeminiCollector] Continuation: captured last ${CONTINUATION_OVERLAP_CHARS} chars from JSON response`);
                }
                // Reset retry count on success
                state.currentBatchRetryCount = 0;
            } else if (result.success && result.format === 'markdown_code' && result.markdownCode?.rawText) {
                const markdownPayload = buildPdfMarkdownPayload(pdfFile.name, result.markdownCode);
                const validation = validatePdfMarkdownPayload(result.markdownCode);

                if (validation.valid) {
                    console.log(`[GeminiCollector] Markdown code response detected: ${validation.charCount} chars`);
                } else {
                    console.warn('[GeminiCollector] Markdown code response validation issues:', validation.errors);
                }
                if (validation.warnings.length > 0) {
                    console.warn('[GeminiCollector] Markdown code warnings:', validation.warnings);
                }

                await data.savePdfJsonResult(
                    pdfFile.name,
                    markdownPayload,
                    state.pdfCurrentRepetition + 1,
                    validation,
                    {
                        blockIndex: 1,
                        blockCount: 1,
                        folderName: pdfFile.folderName || 'Ungrouped',
                        relativePath: pdfLabel,
                        format: 'markdown_code'
                    }
                );

                console.log(`[GeminiCollector] Saved markdown code response for ${pdfLabel}`);
                pdfSavedSuccessfully = true;
                // Capture last N chars for Continuation Mode
                if (state.continuationModeEnabled) {
                    const rawText = result.markdownCode.rawText || (result.container ? extractRawTextFromContainer(result.container) : '');
                    state.lastChunkEndText = rawText.slice(-CONTINUATION_OVERLAP_CHARS).trim();
                    console.log(`[GeminiCollector] Continuation: captured last ${CONTINUATION_OVERLAP_CHARS} chars from markdown response`);
                }
                state.currentBatchRetryCount = 0;
            } else {
                console.warn(`[GeminiCollector] PDF response failed: ${result.reason}`);

                // Retry logic (max 2 retries per rep)
                if (state.currentBatchRetryCount < state.MAX_BATCH_RETRIES) {
                    state.currentBatchRetryCount++;
                    console.log(`[GeminiCollector] Retrying PDF (attempt ${state.currentBatchRetryCount})...`);
                    const retryWaitCompleted = await waitWithStop(3000);
                    if (!retryWaitCompleted) return;
                    await processNextPdf();
                    return;
                }
                state.currentBatchRetryCount = 0;
                pdfFailureReason = result.reason || 'PDF response failed';
            }

            if (!pdfSavedSuccessfully) {
                console.warn(`[GeminiCollector] Pausing on incomplete PDF: ${pdfLabel}`);
                state.isCollecting = false;
                data.notifyPdfFileStatus(state.pdfFileIndex, 'error');
                await chrome.storage.local.set({ isRunning: false });
                await data.saveCollectionState();
                await data.updateProgress(
                    state.pdfFileIndex,
                    state.pdfTotalFiles,
                    `Error: ${pdfFailureReason} - Current PDF not completed. Resume will retry this file.`
                );
                sendPdfFolderProgress();
                data.notifyStopped();
                return;
            }

            // Update repetition
            state.pdfCurrentRepetition++;

            if (state.pdfCurrentRepetition >= state.REPETITION_COUNT) {
                // All repetitions done for this PDF
                const completedFileIndex = state.pdfFileIndex;
                const completedFolderName = String(pdfFile.folderName || 'Ungrouped').trim() || 'Ungrouped';

                if (isPdfFolderCompleted(state.pdfFilesData, completedFileIndex)) {
                    await data.incrementLifetimeStats({ foldersCompleted: 1 });
                    console.log(`[GeminiCollector] Folder completed: ${completedFolderName}`);
                }

                data.notifyPdfFileStatus(state.pdfFileIndex, 'done');
                state.pdfFileIndex++;
                state.pdfCompletedFiles++;
                state.pdfCurrentRepetition = 0;
                state.currentBatchRetryCount = 0;

                // Save state for resume capability
                await data.saveCollectionState();

                await data.updateProgress(
                    state.pdfFileIndex,
                    state.pdfTotalFiles,
                    `Completed: ${pdfLabel}`
                );
                sendPdfFolderProgress();
            }

            // Delay between submissions
            const delayMs = Math.floor(Math.random() * (state.MAX_DELAY - state.MIN_DELAY + 1)) + state.MIN_DELAY;
            const delayCompleted = await waitWithStop(delayMs);
            if (!delayCompleted) return;

            // Continue to next
            await processNextPdf();

        } catch (error) {
            console.error(`[GeminiCollector] Error processing PDF ${pdfLabel}:`, error);

            if (state.shouldStop || !state.isCollecting) {
                return;
            }

            data.notifyPdfFileStatus(state.pdfFileIndex, 'error');
            state.isCollecting = false;
            state.currentBatchRetryCount = 0;

            // Save state for resume capability
            await chrome.storage.local.set({ isRunning: false });
            await data.saveCollectionState();

            await data.updateProgress(
                state.pdfFileIndex,
                state.pdfTotalFiles,
                `Error: ${error.message} - Current PDF not completed. Resume will retry this file.`
            );
            sendPdfFolderProgress();
            data.notifyStopped();
        }
    }

    // Check for pending command on page load
    async function checkPendingCommand() {
        try {
            // Ensure modules are loaded first
            const modulesReady = await ensureModulesLoaded();
            if (!modulesReady) {
                console.error('[GeminiCollector] Modules not available, cannot process pending command');
                return;
            }

            const { pendingCommand, isRunning } = await chrome.storage.local.get([
                'pendingCommand',
                'isRunning'
            ]);

            if (pendingCommand && isRunning) {
                console.log('[GeminiCollector] Found pending command:', pendingCommand);

                // Verify this is the correct tab (if targetTabId is specified)
                if (pendingCommand.targetTabId) {
                    // We can't easily get our own tab ID, so we'll proceed anyway
                    // The popup should have set this correctly
                }

                // Clear the pending command
                await chrome.storage.local.remove(['pendingCommand']);

                // Wait for page to be fully ready
                console.log('[GeminiCollector] Waiting for page ready...');
                const ready = await ui.waitForPageReady(15000);

                if (ready) {
                    // Execute the command
                    if (pendingCommand.action === 'startPdfCollection') {
                        await handleStartPdfCollection(pendingCommand);
                    } else {
                        await handleStartCollection(pendingCommand);
                    }
                } else {
                    console.error('[GeminiCollector] Page not ready after waiting');
                    await chrome.storage.local.set({ isRunning: false });
                }
            }
            // Check for active cooldown state (recovery after page refresh)
            const cooldownState = await data.loadCooldownState();
            if (cooldownState && cooldownState.active) {
                const remaining = cooldownState.resumeTimestamp - Date.now();
                if (remaining > 0) {
                    console.log('[GeminiCollector] Recovering cooldown state, remaining:', Math.ceil(remaining / 60000), 'minutes');

                    const savedState = await data.loadCollectionState();
                    if (savedState) {
                        state.isCollecting = true;
                        state.shouldStop = false;
                        state.collectionStartTimestamp = Date.now();
                        if (window.GeminiFloatingStats) window.GeminiFloatingStats.show();
                        state.isCooldown = true;
                        state.cooldownResumeTimestamp = cooldownState.resumeTimestamp;

                        await state.loadSettings();
                        state.SYSTEM_PROMPTS_LIBRARY = await data.loadSystemPrompts();

                        if (savedState.isPdfMode) {
                            state.isPdfMode = true;
                            state.pdfFileIndex = savedState.pdfFileIndex || 0;
                            state.pdfTotalFiles = savedState.pdfTotalFiles || 0;
                            state.pdfCompletedFiles = savedState.pdfCompletedFiles || 0;
                            state.pdfFilesData = await data.loadPdfFiles();
                            state.pdfTotalFiles = state.pdfFilesData.length;
                            const inferredCompletedFiles = await data.getCompletedPdfFileCount(state.REPETITION_COUNT);
                            state.pdfFileIndex = inferredCompletedFiles;
                            state.pdfCompletedFiles = inferredCompletedFiles;
                        } else {
                            state.currentIndex = savedState.currentIndex || 0;
                            state.successfullyCollected = savedState.successfullyCollected || 0;
                            state.completedKeywords = new Set(savedState.completedKeywords || []);
                            state.keywordList = await data.loadKeywords();
                        }

                        const refreshedResumeTimestamp = await refreshCooldownResetTimeFromUi(cooldownState.resumeTimestamp);
                        state.cooldownResumeTimestamp = refreshedResumeTimestamp;
                        scheduleCooldownResume(refreshedResumeTimestamp);
                    }
                } else {
                    await data.clearCooldownState();
                }
            }
        } catch (error) {
            console.error('[GeminiCollector] Error checking pending command:', error);
        }
    }

    // Initialize when DOM is ready
    async function initialize() {
        console.log('[GeminiCollector] Initializing...');

        // Ensure modules are loaded first
        const modulesReady = await ensureModulesLoaded();
        if (!modulesReady) {
            console.error('[GeminiCollector] Modules not available');
            return;
        }

        // Check if we're on the right page
        if (!ui.isOnGeminiApp()) {
            console.log('[GeminiCollector] Not on Gemini app page, waiting...');
            return;
        }

        // Small delay to let the page fully load
        setTimeout(() => {
            checkPendingCommand();
        }, 2000);
    }

    // Expose collection handlers for floating UI
    window.GeminiCollector = {
        start: (config) => handleStartCollection(config),
        startPdf: (config) => handleStartPdfCollection(config),
        stop: () => handleStopCollection()
    };

    // Start initialization
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

})();
