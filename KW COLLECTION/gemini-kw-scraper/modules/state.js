// Gemini KW Scraper - State Module
// Shared state variables and constants

// Prevent multiple injections
if (typeof window.GeminiState === 'undefined') {
    window.GeminiState = {
        // Collection state
        isCollecting: false,
        isProcessing: false,
        shouldStop: false,
        currentIndex: 0,
        keywordList: [],

        // Batch settings (will be loaded from storage)
        KEYWORD_BATCH_SIZE: 5,
        PROMPTS_PER_CHAT: 5,
        REPETITION_COUNT: 1,
        promptsInCurrentChat: 0,
        currentRepetition: 0,

        // Tracking
        completedKeywords: new Set(),
        failedKeywords: [],
        lastSavedTableHash: null,
        totalProcessed: 0,
        currentBatchRetryCount: 0,
        MAX_BATCH_RETRIES: 2,

        // Prompt state
        CURRENT_PROMPT_KEY: 'iftar_sehri_ultra_high_volume',
        SYSTEM_PROMPTS_LIBRARY: {},
        systemPromptSent: false,

        // Timing and delays
        pendingTimeouts: [],
        isWaitingForResponse: false,
        MIN_DELAY: 1000,
        MAX_DELAY: 2000,
        RESPONSE_TIMEOUT: 180000, // 3 minutes

        // Settings (loaded from storage)
        settings: {
            startRow: 1,
            endRow: null,
            keywordBatchSize: 5,
            promptsPerChat: 5,
            autoDownloadOnComplete: false,
            retryInvalidFormat: true
        },

        // Reset state for new collection
        reset() {
            this.isCollecting = false;
            this.isProcessing = false;
            this.shouldStop = false;
            this.currentIndex = 0;
            this.keywordList = [];
            this.promptsInCurrentChat = 0;
            this.currentRepetition = 0;
            this.completedKeywords.clear();
            this.failedKeywords = [];
            this.lastSavedTableHash = null;
            this.totalProcessed = 0;
            this.currentBatchRetryCount = 0;
            this.systemPromptSent = false;
            this.isWaitingForResponse = false;
            this.clearTimeouts();
        },

        // Clear all pending timeouts
        clearTimeouts() {
            this.pendingTimeouts.forEach(id => clearTimeout(id));
            this.pendingTimeouts = [];
        },

        // Add a timeout to tracking
        addTimeout(id) {
            this.pendingTimeouts.push(id);
            return id;
        },

        // Load settings from storage
        async loadSettings() {
            try {
                const result = await chrome.storage.local.get([
                    'selectedPrompt',
                    'keywordBatchSize',
                    'promptsPerChat',
                    'repetitionCount',
                    'startRow',
                    'endRow',
                    'autoDownloadOnComplete',
                    'retryInvalidFormat'
                ]);

                if (result.selectedPrompt) {
                    this.CURRENT_PROMPT_KEY = result.selectedPrompt;
                }
                if (result.keywordBatchSize) {
                    this.KEYWORD_BATCH_SIZE = parseInt(result.keywordBatchSize, 10) || 5;
                    this.settings.keywordBatchSize = this.KEYWORD_BATCH_SIZE;
                }
                if (result.promptsPerChat) {
                    this.PROMPTS_PER_CHAT = parseInt(result.promptsPerChat, 10) || 5;
                    this.settings.promptsPerChat = this.PROMPTS_PER_CHAT;
                }
                if (result.repetitionCount) {
                    this.REPETITION_COUNT = parseInt(result.repetitionCount, 10) || 1;
                }
                if (result.startRow) {
                    this.settings.startRow = parseInt(result.startRow, 10) || 1;
                }
                if (result.endRow) {
                    this.settings.endRow = parseInt(result.endRow, 10) || null;
                }
                this.settings.autoDownloadOnComplete = !!result.autoDownloadOnComplete;
                this.settings.retryInvalidFormat = result.retryInvalidFormat !== false;

                console.log('[GeminiState] Settings loaded:', this.settings);
            } catch (error) {
                console.error('[GeminiState] Error loading settings:', error);
            }
        }
    };

    console.log('[GeminiState] State module initialized');
}
