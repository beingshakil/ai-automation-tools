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

    // Shortcuts to modules (loaded via manifest)
    const state = window.GeminiState;
    const ui = window.GeminiUI;
    const parser = window.GeminiParser;
    const data = window.GeminiData;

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
            // Reset state
            state.reset();
            state.isCollecting = true;
            state.shouldStop = false;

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
            const savedState = await data.loadCollectionState();
            if (savedState && savedState.currentIndex > 0) {
                console.log('[GeminiCollector] Resuming from index:', savedState.currentIndex);
                state.currentIndex = savedState.currentIndex;
                state.completedKeywords = new Set(savedState.completedKeywords || []);
                // Note: Don't restore promptsInCurrentChat and systemPromptSent
                // because this is a fresh page load - the chat is new
            }

            // Update progress - show 0 during startup, actual progress updates after processing starts
            await data.updateProgress(0, keywords.length, 'Starting collection...');

            // Wait for page to be ready
            const pageReady = await ui.waitForPageReady(15000);
            if (!pageReady) {
                throw new Error('Page not ready - input element not found');
            }

            // Select the configured Gemini mode (Fast or Thinking)
            console.log('[GeminiCollector] Selecting Gemini mode...');
            await ui.selectConfiguredMode();
            await ui.simpleWait(500);

            // Reset chat state for fresh page (system prompt not sent yet)
            state.systemPromptSent = false;
            state.promptsInCurrentChat = 0;

            // Start processing
            await processNextBatch();

        } catch (error) {
            console.error('[GeminiCollector] Collection error:', error);
            state.isCollecting = false;
            await data.updateProgress(0, 0, 'Error: ' + error.message);
            data.notifyStopped();
        }
    }

    // Handle stop collection command
    function handleStopCollection() {
        console.log('[GeminiCollector] Stopping collection...');
        state.shouldStop = true;
        state.isCollecting = false;
        state.clearTimeouts();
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
            await data.updateProgress(
                state.keywordList.length,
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
            await ui.startNewChat();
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
                    messageToSend = promptText + '\n\n' + batchText;
                    console.log('[GeminiCollector] Sending system prompt with first batch of keywords');
                }
                state.systemPromptSent = true;

                // Update status for combined prompt
                await data.updateProgress(
                    0,  // Show 0 during system prompt phase
                    state.keywordList.length,
                    `Sending system prompt + ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}${repInfo}`
                );
            } else {
                // Update status for regular batch
                await data.updateProgress(
                    state.currentIndex,
                    state.keywordList.length,
                    `Processing: ${batch[0]}${batch.length > 1 ? ' +' + (batch.length - 1) + ' more' : ''}${repInfo}`
                );
            }

            // Input and submit the message
            await ui.typeInInput(messageToSend);
            await ui.randomDelay(500, 1000);
            await ui.submitPrompt();

            // Wait for response
            const result = await parser.waitForResponse(state.RESPONSE_TIMEOUT);

            if (result.success && result.table) {
                // Parse the table
                const tableHash = parser.getTableHash(result.table);
                const parsedData = parser.parseTable(result.table);

                if (parsedData && parsedData.rows.length > 0) {
                    // Check if duplicate (for logging only - still save)
                    const isDuplicate = (tableHash === state.lastSavedTableHash);
                    if (isDuplicate) {
                        console.log('[GeminiCollector] Note: Same content as previous response (still saving)');
                    }

                    // Always save the data - pass repetition number
                    await data.saveTableData(batch[0], parsedData, state.currentRepetition + 1);
                    state.lastSavedTableHash = tableHash;
                    state.totalProcessed += parsedData.rows.length;

                    // Reset retry count on success
                    state.currentBatchRetryCount = 0;

                    console.log(`[GeminiCollector] Saved ${parsedData.rows.length} rows (rep ${state.currentRepetition + 1})`);
                } else {
                    console.warn('[GeminiCollector] Table parsed but no rows found');
                    // Treat as no-table response, will retry below
                    result.success = false;
                    result.reason = 'EMPTY_TABLE';
                }
            }

            // Handle non-table responses (NO_TABLE, AI_REFUSAL, ERROR_RESPONSE, EMPTY_TABLE)
            if (!result.success || !result.table) {
                console.warn('[GeminiCollector] Response unsuccessful:', result.reason);

                // Retry if retryInvalidFormat is enabled and haven't exceeded max retries
                if (state.settings.retryInvalidFormat && state.currentBatchRetryCount < state.MAX_BATCH_RETRIES) {
                    state.currentBatchRetryCount++;
                    console.log(`[GeminiCollector] Retrying batch (attempt ${state.currentBatchRetryCount}/${state.MAX_BATCH_RETRIES})...`);

                    await data.updateProgress(
                        state.currentIndex,
                        state.keywordList.length,
                        `Retrying: ${batch[0]} (${result.reason || 'no table'})...`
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

            // Update progress with repetition info
            const completedRepInfo = state.REPETITION_COUNT > 1
                ? (state.currentRepetition === 0
                    ? ' (all reps done)'
                    : ` (rep ${state.currentRepetition}/${state.REPETITION_COUNT})`)
                : '';
            await data.updateProgress(
                state.currentIndex,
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

            // Update status
            await data.updateProgress(
                state.currentIndex,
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

    // Check for pending command on page load
    async function checkPendingCommand() {
        try {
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
                    await handleStartCollection(pendingCommand);
                } else {
                    console.error('[GeminiCollector] Page not ready after waiting');
                    await chrome.storage.local.set({ isRunning: false });
                }
            }
        } catch (error) {
            console.error('[GeminiCollector] Error checking pending command:', error);
        }
    }

    // Initialize when DOM is ready
    function initialize() {
        console.log('[GeminiCollector] Initializing...');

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

    // Start initialization
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

})();
