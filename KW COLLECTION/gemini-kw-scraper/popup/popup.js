// Gemini KW Scraper - Popup Main Orchestrator
// Coordinates all popup modules

document.addEventListener('DOMContentLoaded', async function () {
    'use strict';

    console.log('[Popup] Initializing...');

    // Collect all DOM elements
    const elements = {
        // Buttons
        runBtn: document.getElementById('runBtn'),
        stopBtn: document.getElementById('stopBtn'),
        downloadBtn: document.getElementById('downloadBtn'),
        clearBtn: document.getElementById('clearBtn'),
        resetBtn: document.getElementById('resetBtn'),

        // Status & Progress
        status: document.getElementById('status'),
        progressBar: document.getElementById('progressBar'),
        progress: document.getElementById('progress'),
        storageCount: document.getElementById('storageCount'),

        // Settings inputs
        repetitionInput: document.getElementById('repetitionCount'),
        promptsPerChatInput: document.getElementById('promptsPerChat'),
        autoCopyResponseCheckbox: document.getElementById('autoCopyResponse'),
        keywordBatchInput: document.getElementById('keywordBatchSize'),
        duplicateKeywordsCheckbox: document.getElementById('duplicateKeywordsAcrossTabs'),
        numberOfTabsInput: document.getElementById('numberOfTabs'),
        startRowInput: document.getElementById('startRowInput'),
        endRowInput: document.getElementById('endRowInput'),
        autoDownloadOnCompleteCheckbox: document.getElementById('autoDownloadOnComplete'),
        retryInvalidFormatCheckbox: document.getElementById('retryInvalidFormat'),
        continuationModeCheckbox: document.getElementById('continuationModeEnabled'),
        minCharLimitCheckbox: document.getElementById('minCharLimitEnabled'),
        minCharLimitInput: document.getElementById('minCharLimitInput'),
        minCharLimitContainer: document.getElementById('minCharLimitContainer'),

        // File upload
        excelFileInput: document.getElementById('excelFileInput'),
        fileStatus: document.getElementById('fileStatus'),
        fileClearBtn: document.getElementById('fileClearBtn'),

        // Auto-refresh
        autoRefreshCheckbox: document.getElementById('autoRefreshEnabled'),
        refreshIntervalInput: document.getElementById('refreshIntervalSeconds'),
        autoRefreshContainer: document.getElementById('autoRefreshContainer'),
        refreshCountdownDiv: document.getElementById('refreshCountdown'),
        countdownTimerSpan: document.getElementById('countdownTimer'),

        // Gemini Mode
        geminiModeSelect: document.getElementById('geminiModeSelect'),

        // Format Validation
        formatValidationSelect: document.getElementById('formatValidationSelect'),

        // Prompt Editor
        promptEditorSection: document.getElementById('promptEditorSection'),
        promptTextarea: document.getElementById('promptTextarea'),
        promptEditorTitle: document.getElementById('promptEditorTitle'),
        promptReadOnlyBadge: document.getElementById('promptReadOnlyBadge'),
        resetPromptBtn: document.getElementById('resetPromptBtn'),
        saveAsNewPromptBtn: document.getElementById('saveAsNewPromptBtn'),
        updatePromptBtn: document.getElementById('updatePromptBtn'),
        deletePromptBtn: document.getElementById('deletePromptBtn'),
        closePromptEditorBtn: document.getElementById('closePromptEditor'),
        promptNameInput: document.getElementById('promptNameInput'),
        promptRenameRow: document.getElementById('promptRenameRow'),
        userPromptsSection: document.getElementById('userPromptsSection'),
        userPromptsContainer: document.getElementById('userPromptsContainer'),
        userPromptCountBadge: document.getElementById('userPromptCount'),
        createNewPromptBtn: document.getElementById('createNewPromptBtn'),
        downloadCurrentPromptBtn: document.getElementById('downloadCurrentPromptBtn'),
        downloadAllPromptsBtn: document.getElementById('downloadAllPromptsBtn'),

        // PDF Scrapper elements
        pdfFileInput: document.getElementById('pdfFileInput'),
        pdfFileClearBtn: document.getElementById('pdfFileClearBtn'),
        pdfFileList: document.getElementById('pdfFileList'),
        pdfWaitTimeInput: document.getElementById('pdfWaitTimeInput'),
        pdfAlwaysSendSystemPrompt: document.getElementById('pdfAlwaysSendSystemPrompt'),
        pdfModeEnabled: document.getElementById('pdfModeEnabled'),

    };

    // Initialize stop button as disabled
    if (elements.stopBtn) {
        elements.stopBtn.disabled = true;
    }

    // Initialize all modules
    try {
        // UI Helpers
        if (window.PopupUI) {
            window.PopupUI.init(elements);
            window.PopupUI.displayVersion();
        }

        // Tabs
        if (window.PopupTabs) {
            window.PopupTabs.init();
        }

        // Config Cards (accordion)
        if (window.PopupConfigCards) {
            window.PopupConfigCards.init();
        }

        // Prompt Manager
        if (window.PopupPromptManager) {
            window.PopupPromptManager.init(elements);
        }

        // File Upload
        if (window.PopupFileUpload) {
            window.PopupFileUpload.init(elements);
        }

        // Settings
        if (window.PopupSettings) {
            window.PopupSettings.init(elements);
        }

        // PDF Scrapper
        if (window.PopupPdfScrapper) {
            window.PopupPdfScrapper.init(elements);
        }

        // Auto Refresh
        if (window.PopupAutoRefresh) {
            window.PopupAutoRefresh.init(elements);
        }

        // Collection (includes message listener)
        if (window.PopupCollection) {
            window.PopupCollection.init(elements);
        }

        console.log('[Popup] All modules initialized successfully');

    } catch (error) {
        console.error('[Popup] Error initializing modules:', error);
    }
});
