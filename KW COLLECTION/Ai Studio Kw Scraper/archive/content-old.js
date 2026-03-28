// Content script for AI Studio automation
// Prevent multiple injections
if (window.hasRunAIStudioCollector) {
    console.log('AI Studio Collector content script already running - skipping duplicate injection');
} else {
    window.hasRunAIStudioCollector = true;

    let isCollecting = false, cityList = [], currentIndex = 0, isProcessing = false, citiesInCurrentBatch = 0;
    let completedInputs = new Set(), failedInputs = [], isRetryingFailedInput = false, inputsProcessedInThisTab = 0;
    const DEFAULT_BATCH_SIZE = 5;
    let KEYWORD_BATCH_SIZE = 5, KEYWORD_BATCH_SIZE_LOCKED = false, dynamicBatchSize = DEFAULT_BATCH_SIZE;
    let autoCopyResponse = false, retryInvalidFormat = true, rateLimitMonitorInterval = null;
    let isRateLimitSwitching = false, hasTriedInitialUseAnother = false, hasTriedAccountChooserUseAnother = false;
    let isLoopCollection = false, loopIteration = 0, incompleteCountries = [], originalCityList = [];
    let profileIndex = 0, isMultiTabMode = false, isSerialMode = false, assignedStartIndex = 0, assignedEndIndex = 0;
    let isParallelMode = false, tabNumber = 0, currentBarrierId = 0, awaitingBarrierRelease = false;
    let isPreparingForRefresh = false, isWaitingForResponse = false, isCurrentlyParsing = false;
    let isProcessNextCityRunning = false, lastActivityReportTime = 0, currentCompletionCheckFn = null;
    let SYSTEM_INSTRUCTION_PROMPT = "", CURRENT_PROMPT_KEY = 'CUSTOM', CURRENT_MODEL_NAME = 'gemini-2.5-pro';
    let systemInstructionsSetupComplete = false, SELECTED_MODELS_LIST = ['gemini-2.5-pro'], CURRENT_MODEL_INDEX = 0;
    let SYSTEM_PROMPTS_LIBRARY = {}, processingErrorSkipMonitorInterval = null;

    const NEW_CHAT_URL = 'https://aistudio.google.com/prompts/new_chat';
    const STATE_TTL = 600000;
    const simpleWait = ms => new Promise(r => setTimeout(r, ms));
    const randomDelay = (min = 1200, max = 2500) => simpleWait(min + Math.random() * (max - min) | 0);
    const findElementByText = (sels, pred) => sels.reduce((f, s) => f || [...document.querySelectorAll(s)].find(e => pred((e.textContent || '').trim(), e)), null);

    async function reportActivity() {
        const now = Date.now();
        if (now - lastActivityReportTime < 10000) return;
        lastActivityReportTime = now;
        try { await chrome.runtime.sendMessage({ action: 'tabActivity', isWaiting: isWaitingForResponse, isProcessing }); } catch { }
    }

    window.addEventListener('heartbeat-force-check', async () => {
        if (isWaitingForResponse && isCollecting && typeof currentCompletionCheckFn === 'function') {
            console.log('💓 Heartbeat force-check received');
            try { await currentCompletionCheckFn(); } catch (e) { console.warn('Force check error:', e); }
        }
    });

    const SELECTORS = {
        groundingToggle: ['button[role="switch"][aria-label="Grounding with Google Search"]', '[data-test-id="searchAsAToolTooltip"] button[role="switch"]', '.search-as-a-tool-toggle button[role="switch"]', { selector: 'button[role="switch"]', textMatch: null }],
        systemInstructionsButton: ['button[data-test-system-instructions-card]', 'button.system-instructions-card', 'button[aria-label="System instructions"]', { selector: 'button', textMatch: 'System instructions' }],
        systemInstructionsTextarea: ['textarea[aria-label="System instructions"]', 'ms-system-instructions textarea', 'textarea[placeholder*="system instructions" i]', '.mat-mdc-dialog-surface textarea'],
        chatTextarea: ['textarea.textarea', 'textarea[aria-label*="Type"]', 'textarea[placeholder*="prompt" i]', 'textarea[placeholder*="message" i]', 'ms-autosize-textarea textarea', 'ms-text-chunk textarea'],
        newChatButton: ['button[aria-label="New chat"]', 'button[data-test-id="new-chat-button"]', 'ms-new-prompt-button button', { selector: 'button', textMatch: 'New chat' }],
        closeButton: ['button[data-test-close-button]', 'button[mat-dialog-close]', 'button[aria-label="Close panel"]', 'button[aria-label="Close"]', { selector: 'button', textMatch: 'close' }]
    };

    async function findElementWithFallback(selectors, timeout = 0) {
        const endTime = Date.now() + timeout;
        do {
            for (const cfg of selectors) {
                const { selector, textMatch, customFinder } = typeof cfg === 'string' ? { selector: cfg, textMatch: null, customFinder: null } : cfg;
                try {
                    if (customFinder) { const el = customFinder(); if (el) return el; }
                    else if (textMatch) { for (const el of document.querySelectorAll(selector)) { const t = el.textContent?.trim() || ''; if (textMatch instanceof RegExp ? textMatch.test(t) : t.includes(textMatch)) return el; } }
                    else { const el = document.querySelector(selector); if (el) return el; }
                } catch { }
            }
            if (timeout > 0) await simpleWait(100);
        } while (timeout > 0 && Date.now() < endTime);
        return null;
    }

    const findGroundingToggle = (t = 3000) => findElementWithFallback(SELECTORS.groundingToggle, t);
    const findSystemInstructionsButton = (t = 3000) => findElementWithFallback(SELECTORS.systemInstructionsButton, t);
    const findSystemInstructionsTextarea = (t = 3000) => findElementWithFallback(SELECTORS.systemInstructionsTextarea, t);
    const findChatTextarea = (t = 3000) => findElementWithFallback(SELECTORS.chatTextarea, t);
    const findCloseButton = (t = 2000) => findElementWithFallback(SELECTORS.closeButton, t);

    async function findRunButton(timeout = 3000) {
        return findElementWithFallback([
            { customFinder: () => document.querySelector('button[aria-label="Run"]:not([disabled])') },
            { customFinder: () => { for (const c of document.querySelectorAll('.run-button-content')) { const l = c.querySelector('.label'); if (l?.textContent?.trim() === 'Run') { const btn = c.closest('button'); if (btn && !btn.disabled && !btn.getAttribute('aria-disabled')) return btn; } } } },
            'button.run-button:not([disabled])',
            { customFinder: () => { for (const btn of document.querySelectorAll('button:not([disabled])')) { const s = btn.querySelector('span.label'); if (s?.textContent?.trim() === 'Run' && !btn.getAttribute('aria-disabled')) return btn; } } },
            { customFinder: () => { for (const btn of document.querySelectorAll('button[type="submit"]:not([disabled])')) if (btn.textContent?.includes('Run')) return btn; } }
        ], timeout);
    }

    async function findModelSelector(timeout = 3000) {
        return findElementWithFallback([
            { customFinder: () => document.querySelector('ms-model-selector-v3')?.querySelector('button.model-selector-card') },
            { customFinder: () => document.querySelector('ms-model-selector')?.querySelector('button') },
            { customFinder: () => { for (const c of document.querySelectorAll('button.model-selector-card')) { if (!c.classList.contains('system-instructions-card') && c.querySelector('[data-test-id="model-name"]')) return c; } } },
            { customFinder: () => { for (const btn of document.querySelectorAll('button.model-selector-card')) { const t = btn.textContent?.toLowerCase() || ''; if ((t.includes('gemini') || t.includes('model')) && !t.includes('system instruction') && !btn.classList.contains('system-instructions-card')) return btn; } } }
        ], timeout);
    }

    const FALLBACK_PROMPT = `You are a data processing assistant. For each given keyword, extract and format information into a markdown table with the following columns: keyword, label, language_id, country, and city.
**Instructions:**
1. **keyword column:** Convert to lowercase, replace spaces with hyphens.
2. **label column:** Capitalize first letter of each word. Prepositions (in, at, for, of, on, to, with) stay lowercase unless first/last word.
3. **country and city columns:** Infer country from city (e.g., "Dhaka" → "Bangladesh"). Infer capital from country (e.g., "uk" → "London"). Leave blank if neither identifiable.
4. **language_id column:** Always use en.
**Output Format:**
**keyword** | **label** | **language_id** | **country** | **city**
---|---|---|---|---
{processed_keyword} | {processed_label} | en | {country} | {city}
dont give extra text, give only exact table column output`;

    async function loadSystemPrompt() {
        try { const res = await fetch(chrome.runtime.getURL('system_prompt.txt')); if (!res.ok) throw new Error(res.status); SYSTEM_INSTRUCTION_PROMPT = await res.text(); console.log('System prompt loaded from file'); }
        catch (e) { console.error('Error loading system prompt:', e); SYSTEM_INSTRUCTION_PROMPT = FALLBACK_PROMPT; }
        return SYSTEM_INSTRUCTION_PROMPT;
    }

    async function loadSystemPromptsLibrary() {
        try {
            const res = await fetch(chrome.runtime.getURL('system_prompts.json'));
            if (!res.ok) throw new Error(res.status);
            const { prayer_time_prompts = [] } = await res.json();
            SYSTEM_PROMPTS_LIBRARY = {};
            prayer_time_prompts.forEach(p => p.id && p.system_prompt && (SYSTEM_PROMPTS_LIBRARY[p.id] = { title: p.title, role: p.role, prompt: p.system_prompt }));
            const { userPrompts } = await chrome.storage.local.get(['userPrompts']);
            userPrompts && Object.entries(userPrompts).forEach(([k, v]) => SYSTEM_PROMPTS_LIBRARY[k] = { title: v.title, role: v.role, prompt: v.prompt });
            console.log('Prompts library loaded:', Object.keys(SYSTEM_PROMPTS_LIBRARY));
        } catch (e) { console.error('Error loading prompts library:', e); }
        return SYSTEM_PROMPTS_LIBRARY;
    }

    const restoreStateVars = (s, extras = {}) => {
        isCollecting = s.isCollecting || false; currentIndex = s.currentIndex || 0; cityList = s.cityList || [];
        isLoopCollection = s.isLoopCollection || false; loopIteration = s.loopIteration || 0;
        incompleteCountries = s.incompleteCountries || []; originalCityList = s.originalCityList || [];
        failedInputs = s.failedInputs || []; isRetryingFailedInput = s.isRetryingFailedInput || false;
        inputsProcessedInThisTab = s.inputsProcessedInThisTab || 0; isSerialMode = s.isSerialMode || false;
        CURRENT_PROMPT_KEY = s.selectedPrompt || 'CUSTOM';
        Object.entries(extras).forEach(([k, v]) => v !== undefined && (({ isMultiTabMode: () => isMultiTabMode = v, isParallelMode: () => isParallelMode = v, profileIndex: () => profileIndex = v, assignedStartIndex: () => assignedStartIndex = v, assignedEndIndex: () => assignedEndIndex = v })[k]?.()));
    };

    const restoreBatchSettings = data => {
        if (data.completedInputs) completedInputs = new Set(data.completedInputs);
        if (data.keywordBatchSize !== undefined) { KEYWORD_BATCH_SIZE = data.keywordBatchSize; KEYWORD_BATCH_SIZE_LOCKED = true; }
    };

    (async function () {
        const { hostname, href } = window.location;
        if (!hostname.includes('aistudio.google.com') && !hostname.includes('accounts.google.com')) return;
        if (hostname.includes('accounts.google.com')) return;

        console.log('🚀 Content script initializing for aistudio.google.com');
        const isOnWelcomePage = href.includes('/welcome'), isOnNewChatPage = href.includes('/prompts/new_chat');

        const storage = await chrome.storage.local.get(['rateLimitSavedConfig', 'rateLimitCollectionState', 'modelSwitchCollectionState', 'refreshState', 'pendingCommand', 'collectionState', 'completedInputs', 'keywordBatchSize', 'selectedModel', 'selectedPrompt', 'numberOfTabs', 'repetitionCount', 'duplicateKeywordsAcrossTabs', 'currentEmailIndex']);

        if (isOnWelcomePage && (storage.rateLimitSavedConfig || storage.rateLimitCollectionState)) { window.location.href = NEW_CHAT_URL; return; }
        await Promise.all([loadSystemPrompt(), loadSystemPromptsLibrary()]);

        if (storage.rateLimitSavedConfig) {
            if (isOnWelcomePage) { window.location.href = NEW_CHAT_URL; return; }
            if (isOnNewChatPage) { try { await chrome.runtime.sendMessage({ action: 'signInComplete' }); } catch { } return; }
        }

        const handleStateRecovery = async (stateKey, isModelSwitch = false) => {
            const savedState = storage[stateKey];
            if (!savedState || Date.now() - (savedState.timestamp || 0) >= STATE_TTL) { if (savedState) await chrome.storage.local.remove(stateKey); return false; }
            restoreStateVars(savedState, { isMultiTabMode: savedState.isMultiTabMode || false, isParallelMode: false, profileIndex: savedState.profileIndex || 0 });
            if (savedState.selectedModelsList) { SELECTED_MODELS_LIST = savedState.selectedModelsList; CURRENT_MODEL_INDEX = isModelSwitch ? (savedState.nextModelIndex || 0) : 0; CURRENT_MODEL_NAME = SELECTED_MODELS_LIST[CURRENT_MODEL_INDEX] || 'gemini-2.5-pro'; }
            if (storage.currentEmailIndex !== undefined) profileIndex = storage.currentEmailIndex;
            restoreBatchSettings(storage);
            isRateLimitSwitching = false;
            await chrome.storage.local.remove(stateKey);
            await chrome.storage.local.set({ collectionState: savedState, isRunning: true });
            return true;
        };

        if (storage.modelSwitchCollectionState && await handleStateRecovery('modelSwitchCollectionState', true)) {
            if (isCollecting && cityList.length > 0) {
                setTimeout(async () => {
                    try {
                        await updateStatus(`Switching to ${CURRENT_MODEL_NAME}...`);
                        await selectModel(CURRENT_MODEL_NAME); await simpleWait(2000);
                        if (await isSystemInstructionsEmpty()) { await updateStatus('Setting up system instructions...'); await setupSystemInstructionsPanel(await loadPromptText(CURRENT_PROMPT_KEY)); }
                        startRateLimitMonitor(); startDriveNudgeMonitor(); startProcessingErrorSkipMonitor();
                        await updateStatus(`Resuming with ${CURRENT_MODEL_NAME}...`);
                        setTimeout(processNextCity, 2000);
                    } catch (err) { await updateStatus('Error resuming: ' + err.message); }
                }, 3000);
                return;
            }
        }

        if (!storage.rateLimitSavedConfig && storage.rateLimitCollectionState && await handleStateRecovery('rateLimitCollectionState')) {
            if (isOnWelcomePage) { window.location.href = NEW_CHAT_URL; return; }
            if (isCollecting && cityList.length > 0) { startRateLimitMonitor(); startDriveNudgeMonitor(); startProcessingErrorSkipMonitor(); setTimeout(processNextCity, 3000); return; }
        }

        if (storage.refreshState?.needsResumeAfterRefresh) { restoreBatchSettings(storage); return; }

        if (storage.pendingCommand) {
            const cmd = storage.pendingCommand;
            if (Date.now() - cmd.timestamp < 30000) {
                await chrome.storage.local.remove('pendingCommand');
                const model = storage.selectedModel || cmd.modelName || 'gemini-2.5-pro';
                const prompt = storage.selectedPrompt || cmd.promptKey || cmd.selectedPrompt || 'CUSTOM';
                const startRow = cmd.rangeStartRow || cmd.startRow || 1, endRow = cmd.rangeEndRow || null;
                const tabs = cmd.numberOfTabs || storage.numberOfTabs || 1, reps = cmd.repetitionCount || storage.repetitionCount || 1;
                const batch = cmd.keywordBatchSize || storage.keywordBatchSize || 5;

                if (cmd.action === 'startCollection') {
                    setTimeout(tabs > 1 ? async () => {
                        try {
                            const list = await loadCityList(reps, batch);
                            const totalRows = list.length > 0 ? Math.ceil(list.length / reps) : 0;
                            const sRow = Math.max(1, startRow), eRow = endRow ? Math.min(endRow, totalRows) : totalRows;
                            const total = Math.max(0, eRow - sRow + 1) * reps;
                            if (total <= 0) { await updateStatus('No keywords found.'); return; }
                            await chrome.runtime.sendMessage({ action: 'initiateMultiTabCollection', numberOfTabs: tabs, totalKeywords: total, repetitionCount: reps, keywordsPerPrompt: batch, startRow: sRow, endRow: eRow, keywordStartIndex: (sRow - 1) * reps, keywordEndIndexExclusive: (sRow - 1) * reps + total, currentProfileUrl: href, selectedModel: model, selectedPrompt: prompt, duplicateKeywordsAcrossTabs: storage.duplicateKeywordsAcrossTabs || false });
                        } catch (e) { await updateStatus('Error: ' + e.message); }
                    } : () => startCollection(0, cmd.endIndexExclusive || null, { modelName: model, selectedPrompt: prompt, rangeStartRow: startRow, rangeEndRow: endRow, repetitionCount: reps }), 2000);
                    return;
                } else if (cmd.action === 'resumeCollection') {
                    setTimeout(async () => {
                        try {
                            const s = cmd.state;
                            cityList = s.cityList; currentIndex = s.currentIndex || 0; originalCityList = s.originalCityList || s.cityList;
                            isLoopCollection = s.isLoopCollection || false; loopIteration = s.loopIteration || 0;
                            incompleteCountries = s.incompleteCountries || []; failedInputs = s.failedInputs || [];
                            isMultiTabMode = s.isMultiTabMode || false; isSerialMode = s.isSerialMode || false;
                            assignedStartIndex = s.assignedStartIndex || 0; assignedEndIndex = s.assignedEndIndex || cityList.length;
                            profileIndex = s.profileIndex || 0; CURRENT_MODEL_NAME = model; CURRENT_PROMPT_KEY = prompt; KEYWORD_BATCH_SIZE = batch;
                            isProcessing = false; isProcessNextCityRunning = false; citiesInCurrentBatch = 0;
                            systemInstructionsSetupComplete = false; isCollecting = true;
                            await chrome.storage.local.set({ isRunning: true });
                            await updateStatus(`Resuming from keyword ${currentIndex + 1}...`);
                            await startNewChatSession(); citiesInCurrentBatch = 0; processNextCity();
                        } catch (e) { await updateStatus('Error resuming: ' + e.message); }
                    }, 2000);
                    return;
                }
            } else { await chrome.storage.local.remove('pendingCommand'); }
        }

        if (storage.collectionState) {
            if (storage.collectionState.isMultiTabMode) return;
            restoreStateVars(storage.collectionState, { isMultiTabMode: false, profileIndex: 0, assignedStartIndex: 0, assignedEndIndex: 0 });
            if (isCollecting && !originalCityList.length && cityList.length) originalCityList = [...cityList];
            if (isCollecting && cityList.length > 0) setTimeout(processNextCity, 2000);
        }
        restoreBatchSettings(storage);
        try { await chrome.runtime.sendMessage({ action: 'contentScriptReady' }); } catch { }
    })();

    const waitForElement = async (sel, timeout = 10000) => { for (let start = Date.now(); Date.now() - start < timeout; await simpleWait(100)) { const el = document.querySelector(sel); if (el) return el; } throw new Error(`Timeout: ${sel}`); };
    const waitForElementByText = async (sels, pred, timeout = 10000) => { for (let start = Date.now(); Date.now() - start < timeout; await simpleWait(200)) { const el = findElementByText(sels, pred); if (el) return el; } throw new Error('Timeout: text element'); };

    const EMAIL_BTN_SELS = ['button.user-email', 'button.email-button', 'button.account-button', 'button[data-test="user-info"]', 'button[data-test="user-menu"]', 'button[data-test="user-avatar"]', 'button[aria-label*="@"]', 'button[aria-label*="account"]', 'div[role="button"][aria-label*="@"]'];

    async function findEmailAccountButton(timeout = 8000) {
        for (let start = Date.now(); Date.now() - start < timeout; await simpleWait(200)) {
            for (const sel of EMAIL_BTN_SELS) { const el = document.querySelector(sel); if (el) return el; }
            const fallback = [...document.querySelectorAll('button, div[role="button"]')].find(el => ((el.textContent || '') + (el.getAttribute('aria-label') || '')).toLowerCase().includes('@'));
            if (fallback) return fallback;
        }
        throw new Error('Email/account button not found');
    }

    async function switchAccountViaSigninFlow() {
        console.log('🔄 Starting sign-out flow...');
        try {
            const emailBtn = await findEmailAccountButton().catch(() => null);
            if (!emailBtn) { window.location.href = NEW_CHAT_URL; return; }
            emailBtn.scrollIntoView({ block: 'center' }); emailBtn.click();
            await randomDelay();
            const signOutBtn = await waitForElementByText(['button.signout-button', 'button', 'div[role="button"]', 'span[role="button"]'], (t, el) => (t + (el.getAttribute('aria-label') || '')).toLowerCase().includes('sign out'), 8000);
            signOutBtn.scrollIntoView({ block: 'center' }); signOutBtn.click();
            await randomDelay(1500, 2500);
            window.location.href = NEW_CHAT_URL;
        } catch (e) { console.error('Sign-out error:', e); window.location.href = NEW_CHAT_URL; }
    }
    window.switchAccountViaSigninFlow = switchAccountViaSigninFlow;

    const getMyTabId = () => new Promise(r => chrome.runtime.sendMessage({ action: 'getMyTabId' }, res => r(res?.tabId)));

    async function parseEmailCsvForLogin() {
        try {
            const res = await fetch(chrome.runtime.getURL('email.csv'));
            if (!res.ok) throw new Error(`Failed: ${res.status}`);
            return (await res.text()).trim().split(/\r?\n/).slice(1).map(line => { const [name, email, password] = line.split(',').map(p => p.trim()); return email ? { name, email, password } : null; }).filter(Boolean);
        } catch (e) { console.warn('Email CSV error:', e); return []; }
    }

    const sliceEmailAccounts = (accounts, start, end) => accounts.slice(Math.max(0, (start || 1) - 1), end > 0 ? Math.max((start || 1), end) : accounts.length);

    async function loadEmailAccountsForLogin() {
        try {
            const { emailAccountsCache: c, emailStartRow: start = 1, emailEndRow: end = null, emailCacheTtlHours: ttl = 24 } = await chrome.storage.local.get(['emailAccountsCache', 'emailStartRow', 'emailEndRow', 'emailCacheTtlHours']);
            const now = Date.now();
            if (c?.accounts && c.rangeStartRow === start && (c.rangeEndRow || null) === (end || null) && c.lastUpdated && (now - c.lastUpdated) < ttl * 3600000) return c.accounts;
            const accounts = await parseEmailCsvForLogin();
            if (!accounts.length) return [];
            const sliced = sliceEmailAccounts(accounts, start, end);
            await chrome.storage.local.set({ emailAccountsCache: { accounts: sliced, rangeStartRow: start, rangeEndRow: end, lastUpdated: now, ttlHours: ttl } });
            return sliced;
        } catch (e) { console.warn('Email cache error:', e); return []; }
    }

    const getPreferredEmailAccount = async (idx = 0) => { const a = await loadEmailAccountsForLogin(); return a?.length ? a[Math.min(a.length - 1, Math.max(0, idx))] : null; };
    const isElementInteractable = el => !!el && el.offsetParent !== null && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
    const getDocContexts = () => [document, ...[...document.querySelectorAll('iframe')].map(f => { try { return f.contentDocument; } catch { return null; } }).filter(Boolean)];

    const findInputInContexts = (selectors, fallbackCheck = null) => {
        for (const ctx of getDocContexts()) {
            for (const sel of selectors) { const el = ctx.querySelector(sel); if (isElementInteractable(el)) return el; }
            if (fallbackCheck) { const match = fallbackCheck(ctx); if (match) return match; }
        }
        return null;
    };

    const findIdentifierInput = () => findInputInContexts(['#identifierId', 'input[name="identifier"]', 'input[type="email"]', 'input[type="text"][autocomplete*="username"]', 'input[aria-label*="email"]', 'input[aria-label*="phone"]', 'input[class*="whsOnd"]'], ctx => [...ctx.querySelectorAll('input[type="email"], input[type="text"]')].find(el => { const lbl = (el.getAttribute('aria-label') || el.placeholder || '').toLowerCase(); return isElementInteractable(el) && (lbl.includes('email') || lbl.includes('phone') || lbl.includes('identifier')); }));
    const findPasswordInput = () => findInputInContexts(['input[name="Passwd"]', 'input[name="password"]', 'input[type="password"]', 'input[aria-label*="password" i]', 'input[autocomplete*="current-password"]']);

    function findIdentifierNextButton() {
        for (const sel of ['#identifierNext button', '#identifierNext', 'button[type="submit"]', 'button', 'div[role="button"]', 'span[role="button"]']) {
            for (const el of document.querySelectorAll(sel)) {
                const target = ['DIV', 'SPAN'].includes(el.tagName) ? (el.querySelector('button') || el) : el;
                const txt = (target.textContent || '').toLowerCase(), aria = (target.getAttribute('aria-label') || '').toLowerCase();
                if (isElementInteractable(target) && (txt.includes('next') || aria.includes('next'))) return target;
            }
        }
        return null;
    }

    const fillInputAndSubmit = async (input, value, logMsg) => {
        if (!input) return false;
        input.scrollIntoView({ block: 'center', inline: 'center' }); await randomDelay(200, 400);
        input.focus(); await randomDelay(100, 200);
        input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));
        input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
        await randomDelay(300, 600);
        ['keydown', 'keyup'].forEach(t => input.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })));
        console.log(logMsg); return true;
    };

    const fillPasswordAndSubmit = password => fillInputAndSubmit(findPasswordInput(), password, 'Simulated Enter on password input');
    const fillIdentifierEmail = email => fillInputAndSubmit(findIdentifierInput(), email, 'Simulated Enter on email input');
    const submitInputWithEnter = async input => { await randomDelay(300, 600);['keydown', 'keyup'].forEach(t => input.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }))); };

    async function ensureLoginAutofill(timeoutMs = 30000) {
        try {
            console.log(`🔐 ensureLoginAutofill: profileIndex=${profileIndex}`);
            const account = await getPreferredEmailAccount(profileIndex);
            if (!account?.email) { console.warn('No email account for autofill'); return; }
            const { email: targetEmail, password: targetPassword } = account;
            console.log(`🔐 Autofill email[${profileIndex}]: ${targetEmail}`);
            let emailDone = false;

            for (let start = Date.now(); Date.now() - start < timeoutMs; await simpleWait(250)) {
                const pwdInput = findPasswordInput();
                if (pwdInput) {
                    console.log('🔑 Password input detected');
                    await randomDelay(500, 1000);
                    if (!targetPassword) { console.warn('No password available'); return; }
                    if (await fillPasswordAndSubmit(targetPassword)) { console.log(`Filled password row ${profileIndex + 1}`); return; }
                }
                const emailInput = findIdentifierInput();
                if (emailInput && !emailDone) {
                    if ((emailInput.value || '').trim().toLowerCase() === targetEmail.toLowerCase()) { await submitInputWithEnter(emailInput); console.log('Enter on existing email'); }
                    else if (await fillIdentifierEmail(targetEmail)) { console.log(`Filled email row ${profileIndex + 1}`); }
                    emailDone = true; await randomDelay(1000, 2000); continue;
                }
            }
            console.log('Login autofill timed out');
        } catch (e) { console.warn('Login autofill failed:', e); }
    }

    async function loadPromptText(promptKey) {
        if (promptKey === 'CUSTOM') {
            const { customPromptOverride } = await chrome.storage.local.get(['customPromptOverride']);
            if (customPromptOverride) return customPromptOverride;
            if (!SYSTEM_INSTRUCTION_PROMPT) await loadSystemPrompt();
            return SYSTEM_INSTRUCTION_PROMPT;
        }
        if (!Object.keys(SYSTEM_PROMPTS_LIBRARY).length) await loadSystemPromptsLibrary();
        return SYSTEM_PROMPTS_LIBRARY[promptKey]?.prompt || (SYSTEM_INSTRUCTION_PROMPT || await loadSystemPrompt());
    }

    async function setupSystemInstructionsPanel(promptText) {
        const systemButton = await findSystemInstructionsButton(3000);
        if (!systemButton) { console.warn(`⚙️ Tab ${tabNumber}: System instructions button not found`); return; }
        systemButton.click(); await simpleWait(1000);
        const textarea = await findSystemInstructionsTextarea(3000);
        if (textarea) {
            textarea.focus(); textarea.value = promptText;
            textarea.dispatchEvent(new Event('input', { bubbles: true })); textarea.dispatchEvent(new Event('change', { bubbles: true }));
            console.log(`⚙️ Tab ${tabNumber}: System instructions set (${promptText.length} chars)`);
            await simpleWait(500);
            (await findCloseButton(1000) || systemButton).click(); await simpleWait(500);
        } else { console.warn(`⚙️ Tab ${tabNumber}: System instructions textarea not found`); systemButton.click(); await simpleWait(300); }
    }

    const buildCollectionConfig = (req, isMulti) => isMulti ? { isMultiTabMode: true, profileIndex: req.profileIndex || 0, repetitionCount: req.repetitionCount || 1, keywordsPerPrompt: req.keywordsPerPrompt, tabNumber: req.tabNumber || 1, totalTabs: req.totalTabs || 1, isSerialMode: req.isSerialMode || false, selectedModels: req.selectedModels || [req.modelName || 'gemini-2.5-pro'], modelName: (req.selectedModels || [req.modelName || 'gemini-2.5-pro'])[0], selectedPrompt: req.selectedPrompt || 'CUSTOM', skipConfiguration: req.skipConfiguration || false } : { selectedModels: req.selectedModels || [req.modelName || 'gemini-2.5-pro'], modelName: (req.selectedModels || [req.modelName || 'gemini-2.5-pro'])[0], selectedPrompt: req.selectedPrompt || 'CUSTOM', rangeStartRow: req.rangeStartRow || Math.max(1, req.startRow || 1), rangeEndRow: req.rangeEndRow || null, repetitionCount: req.repetitionCount || 1 };

    const messageHandlers = {
        ping: (req, res) => res({ pong: true, isCollecting, isProcessing }),
        heartbeatPing: (req, res) => { if (isWaitingForResponse && isCollecting) { console.log('💓 Heartbeat received'); void document.body.offsetHeight; } reportActivity(); res({ pong: true, isWaiting: isWaitingForResponse, isProcessing }); },
        stopCollection: (req, res) => { stopCollection(); res({ success: true }); },
        clearProgress: (req, res) => { clearProgressData(); res({ success: true }); },
        checkRateLimitStatus: (req, res) => res({ hasRateLimit: checkForRateLimitError() }),
        executeRefresh: (req, res) => { console.log('Executing refresh'); res({ success: true }); },
        setRepetitionCount: (req, res) => { chrome.storage.local.set({ repetitionCount: req.count }); res({ success: true }); },
        setAutoCopyResponse: (req, res) => { chrome.storage.local.set({ autoCopyResponse: req.enabled }); autoCopyResponse = req.enabled; res({ success: true }); },
        setKeywordBatchSize: (req, res) => { KEYWORD_BATCH_SIZE = req.size; KEYWORD_BATCH_SIZE_LOCKED = true; chrome.storage.local.set({ keywordBatchSize: req.size }); res({ success: true }); },
        barrierReleased: (req, res) => { console.log(`Barrier released. Proceeding to batch ${req.nextBatchIndex + 1}`); awaitingBarrierRelease = false; currentBarrierId = req.barrierId; if (isCollecting && isParallelMode) processNextCity(); res({ success: true }); },
        parallelCollectionComplete: (req, res) => { console.log('Parallel collection complete'); isCollecting = false; isParallelMode = false; awaitingBarrierRelease = false; res({ success: true }); },
        performSignOut: (req, res) => { console.log('Performing sign-out'); switchAccountViaSigninFlow().catch(() => { window.location.href = NEW_CHAT_URL; }); res({ success: true }); }
    };

    const asyncHandlers = {
        resumeCollection: async (req, res) => {
            console.log('▶️ Resume collection request received');
            const s = req.state;
            if (s?.cityList?.length > 0) {
                cityList = s.cityList; currentIndex = s.currentIndex || 0; originalCityList = s.originalCityList || s.cityList;
                isLoopCollection = s.isLoopCollection || false; loopIteration = s.loopIteration || 0;
                incompleteCountries = s.incompleteCountries || []; failedInputs = s.failedInputs || [];
                isMultiTabMode = s.isMultiTabMode || false; isSerialMode = s.isSerialMode || false;
                assignedStartIndex = s.assignedStartIndex || 0; assignedEndIndex = s.assignedEndIndex || cityList.length;
                profileIndex = s.profileIndex || 0;
                if (req.modelName) CURRENT_MODEL_NAME = req.modelName;
                if (req.promptKey) CURRENT_PROMPT_KEY = req.promptKey;
                if (req.keywordBatchSize) KEYWORD_BATCH_SIZE = req.keywordBatchSize;
                isProcessing = false; isProcessNextCityRunning = false; citiesInCurrentBatch = 0;
                systemInstructionsSetupComplete = false; isCollecting = true;
                await chrome.storage.local.set({ isRunning: true });
                await updateStatus(`Resuming from keyword ${currentIndex + 1} of ${cityList.length}...`);
                setTimeout(async () => { await startNewChatSession(); citiesInCurrentBatch = 0; processNextCity(); }, 1000);
                res({ success: true, resumed: true, currentIndex });
            } else if (isCollecting && !isProcessing && !isProcessNextCityRunning) { setTimeout(processNextCity, 500); res({ success: true, resumed: false }); }
            else { res({ success: false, error: 'No saved state' }); }
            reportActivity();
        },
        startCollection: async (req, res) => {
            try {
                SELECTED_MODELS_LIST = req.selectedModels || [req.modelName || 'gemini-2.5-pro']; CURRENT_MODEL_INDEX = 0;
                console.log(`🎯 Starting collection with models: ${SELECTED_MODELS_LIST.join(', ')}`);
                startCollection(req.isMultiTabMode ? (req.startIndex || 0) : Math.max(1, req.startRow || 1) - 1, req.isMultiTabMode ? req.endIndex : (req.endIndexExclusive || null), buildCollectionConfig(req, req.isMultiTabMode));
                res({ success: true });
            } catch (e) { console.error('Error in startCollection:', e); res({ success: false, error: e.message }); }
        },
        switchAccount: async (req, res) => { try { await switchAccountViaSigninFlow(); res({ success: true }); } catch (e) { res({ success: false, error: e.message }); } },
        switchAccountViaSignin: async (req, res) => { try { await switchAccountViaSigninFlow(); res({ success: true }); } catch (e) { res({ success: false, error: e.message }); } },
        preInitializeTab: async (req, res) => { console.log('🔄 Tab pre-initialization triggered'); try { await ensureBatchSizeLoaded(); res({ success: true, systemInstructionsEmpty: await isSystemInstructionsEmpty() }); } catch (e) { res({ success: false, error: e.message }); } },
        prepareForRefresh: async (req, res) => { console.log('Preparing for tab refresh...'); isPreparingForRefresh = true; cleanupBeforeRefresh(); try { await waitForSafeRefreshPoint(); await saveRefreshState(); chrome.runtime.sendMessage({ action: 'readyForRefresh' }); res({ success: true }); } catch (e) { res({ success: false, error: e.message }); } },
        startParallelCollection: async (req, res) => {
            console.log(`Starting parallel collection on Tab ${req.tabNumber}`);
            try {
                isParallelMode = true; isSerialMode = false; tabNumber = req.tabNumber; currentBarrierId = req.barrierId; awaitingBarrierRelease = false;
                await waitForUiReady(15000);
                await startCollection(req.startIndex || 0, req.endIndex, { isMultiTabMode: true, isParallelMode: true, tabNumber: req.tabNumber, totalTabs: req.totalTabs, repetitionCount: req.repetitionCount || 1, keywordsPerPrompt: req.keywordsPerPrompt || 5, modelName: req.modelName || 'gemini-2.5-pro', selectedPrompt: req.promptKey || 'CUSTOM' });
                res({ success: true });
            } catch (e) { console.error(`Tab ${req.tabNumber}: Failed:`, e); res({ success: false, error: e.message }); }
        },
        resumeParallelCollection: async (req, res) => {
            console.log(`Resuming parallel collection on Tab ${req.tabNumber}`);
            isParallelMode = true; isSerialMode = false; tabNumber = req.tabNumber; currentBarrierId = req.barrierId; awaitingBarrierRelease = false;
            const c = req.config;
            startCollection(c.baseStartIndex || 0, (c.baseStartIndex || 0) + c.rangeLength, { isMultiTabMode: true, isParallelMode: true, tabNumber: req.tabNumber, repetitionCount: c.repetitionCount || 1, keywordsPerPrompt: c.keywordsPerPrompt || 5, modelName: c.selectedModel || 'gemini-2.5-pro', selectedPrompt: c.selectedPrompt || 'CUSTOM' });
            res({ success: true });
        },
        waitForLoad: async (req, res) => { console.log(`📂 Tab ${req.tabNumber}: Received waitForLoad`); try { await waitForUiReady(15000); await chrome.runtime.sendMessage({ action: 'tabLoaded' }); res({ success: true }); } catch (e) { res({ success: false, error: e.message }); } },
        configureTab: async (req, res) => {
            console.log(`⚙️ Tab ${req.tabNumber}: Received configureTab`);
            try {
                tabNumber = req.tabNumber; await waitForUiReady(10000);
                if (req.selectedModels?.length > 0) { SELECTED_MODELS_LIST = req.selectedModels; CURRENT_MODEL_INDEX = 0; }
                if (req.modelName) { CURRENT_MODEL_NAME = req.modelName; await selectModel(req.modelName); await simpleWait(1000); }
                await disableGoogleSearchGrounding(); await simpleWait(500);
                CURRENT_PROMPT_KEY = req.promptKey || 'CUSTOM';
                if (!systemInstructionsSetupComplete) { await setupSystemInstructionsPanel(await loadPromptText(CURRENT_PROMPT_KEY)); systemInstructionsSetupComplete = true; }
                console.log(`⚙️ Tab ${tabNumber}: Configuration complete`);
                await chrome.runtime.sendMessage({ action: 'tabConfigured' }); res({ success: true });
            } catch (e) { console.error(`⚙️ Tab ${req.tabNumber}: Config error:`, e); await chrome.runtime.sendMessage({ action: 'tabConfigured' }); res({ success: false, error: e.message }); }
        }
    };

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        const handler = messageHandlers[request.action] || asyncHandlers[request.action];
        if (handler) { handler(request, sendResponse); return true; }
        return true;
    });

    const resetCollectionState = () => { isProcessing = false; citiesInCurrentBatch = 0; isLoopCollection = false; loopIteration = 0; inputsProcessedInThisTab = 0; };
    const abortIfStopped = () => { if (!isCollecting) { isProcessing = false; isProcessNextCityRunning = false; return true; } return false; };
    const getBaselineCounts = () => ({ model: document.querySelectorAll('.model-prompt-container[data-turn-role="Model"]').length, tables: document.querySelectorAll('div.table-container table, table').length });
    const buildStateData = (extra = {}) => ({ isCollecting, currentIndex, cityList, totalCities: originalCityList.length || cityList.length, currentCity: cityList[currentIndex] || null, isLoopCollection, loopIteration, incompleteCountries, originalCityList, failedInputs, isRetryingFailedInput, inputsProcessedInThisTab, isMultiTabMode, isSerialMode, profileIndex, assignedStartIndex, assignedEndIndex, selectedPrompt: CURRENT_PROMPT_KEY, ...extra });

    async function startCollection(startIndex = 0, endIndex = null, config = {}) {
        if (config.isMultiTabMode) { console.log(`Multi-tab mode initialization - resetting state for tab ${config.tabNumber}`); isCollecting = false; }
        else if (isCollecting) return;
        KEYWORD_BATCH_SIZE_LOCKED = false; isRateLimitSwitching = false;
        startRateLimitMonitor(); startDriveNudgeMonitor(); startProcessingErrorSkipMonitor();
        isCollecting = true; resetCollectionState();

        let isFirstTaskInMultiTab = false, firstTaskSubmitted = false;
        tabNumber = 1; let totalTabs = 1, rangeStartRow = config.rangeStartRow || null, rangeEndRow = config.rangeEndRow || null;

        if (config.isMultiTabMode) {
            isMultiTabMode = true; isSerialMode = config.isSerialMode || false; isParallelMode = config.isParallelMode || false;
            profileIndex = config.profileIndex || 0; assignedStartIndex = startIndex; assignedEndIndex = endIndex || 0;
            tabNumber = config.tabNumber || 1; totalTabs = config.totalTabs || 1; isFirstTaskInMultiTab = true;
            if (isParallelMode) { awaitingBarrierRelease = false; console.log(`Parallel mode: Tab ${tabNumber} initialized`); }
        } else { isMultiTabMode = false; isParallelMode = false; assignedStartIndex = startIndex; assignedEndIndex = endIndex || 0; }
        currentIndex = startIndex;

        try {
            const settings = await chrome.storage.local.get(['repetitionCount', 'promptsPerChat', 'autoCopyResponse', 'keywordBatchSize', 'retryInvalidFormat']);
            const repetitionCount = config.repetitionCount || settings.repetitionCount || 1;
            autoCopyResponse = settings.autoCopyResponse || false;
            retryInvalidFormat = settings.retryInvalidFormat !== false;
            dynamicBatchSize = settings.promptsPerChat || DEFAULT_BATCH_SIZE;

            if (config.isMultiTabMode && config.keywordsPerPrompt !== undefined) { KEYWORD_BATCH_SIZE = config.keywordsPerPrompt; KEYWORD_BATCH_SIZE_LOCKED = true; }
            else if (!config.isMultiTabMode && settings.keywordBatchSize !== undefined && !KEYWORD_BATCH_SIZE_LOCKED) { KEYWORD_BATCH_SIZE = settings.keywordBatchSize; KEYWORD_BATCH_SIZE_LOCKED = true; }
            console.log(`Batch sizes: prompts/chat=${dynamicBatchSize}, keywords/prompt=${KEYWORD_BATCH_SIZE}`);

            if (!isMultiTabMode) {
                const startRowForRange = rangeStartRow || (startIndex + 1);
                rangeStartRow = startRowForRange;
                assignedStartIndex = Math.max(0, (startRowForRange - 1) * repetitionCount);
                assignedEndIndex = endIndex || (rangeEndRow ? Math.max(assignedStartIndex, rangeEndRow * repetitionCount) : 0);
                currentIndex = assignedStartIndex;
                console.log(`Single-tab range: rows ${startRowForRange}${rangeEndRow ? '-' + rangeEndRow : ''}, indices ${assignedStartIndex}-${assignedEndIndex || 'end'}`);
            }

            cityList = await loadCityList(repetitionCount, KEYWORD_BATCH_SIZE);
            if (assignedEndIndex > 0) {
                const originalLength = cityList.length;
                cityList = cityList.slice(assignedStartIndex, assignedEndIndex); currentIndex = 0; originalCityList = [...cityList];
                console.log(`Filtered: ${cityList.length}/${originalLength} keywords`);
                if (cityList.length === 0) { cityList = originalCityList = await loadCityList(repetitionCount, KEYWORD_BATCH_SIZE); currentIndex = assignedStartIndex; }
            } else { originalCityList = [...cityList]; }

            if (cityList.length === 0) { await updateStatus('No keywords found in input file.'); return; }
            await saveCollectionState();
            await updateStatus(`Starting: ${cityList.length} cities (${repetitionCount}x rep, ${KEYWORD_BATCH_SIZE} kw/prompt)...`);

            if (!config.skipConfiguration) {
                if (config.modelName) { CURRENT_MODEL_NAME = config.modelName; await updateStatus(`Selecting model: ${config.modelName}...`); await selectModel(config.modelName); }
                await disableGoogleSearchGrounding();
                CURRENT_PROMPT_KEY = config.selectedPrompt || 'CUSTOM';
                if (!systemInstructionsSetupComplete && await isSystemInstructionsEmpty()) { await setSystemInstructions(CURRENT_PROMPT_KEY); systemInstructionsSetupComplete = true; }
            } else { if (config.modelName) CURRENT_MODEL_NAME = config.modelName; CURRENT_PROMPT_KEY = config.selectedPrompt || 'CUSTOM'; }

            window.notifyFirstTaskSubmitted = async () => {
                if (isMultiTabMode && isFirstTaskInMultiTab && !firstTaskSubmitted) {
                    firstTaskSubmitted = true; isFirstTaskInMultiTab = false;
                    try { await chrome.runtime.sendMessage({ action: 'firstTaskSubmitted', tabNumber }); } catch { }
                }
            };
            await processNextCity();
        } catch (error) { console.error('Error starting collection:', error); await updateStatus('Error: ' + error.message); stopCollection(); }
    }

    async function stopCollection() {
        console.log('🛑 Stopping collection...');
        isCollecting = false; stopRateLimitMonitor(); stopProcessingErrorSkipMonitor(); resetCollectionState();
        isProcessNextCityRunning = false; systemInstructionsSetupComplete = false;
        await chrome.storage.local.set({ isRunning: false });
        await chrome.storage.local.remove(['rateLimitCollectionState', 'rateLimitSavedConfig', 'refreshState']);
        if (isMultiTabMode) { try { await chrome.runtime.sendMessage({ action: 'stopMultiTabCollection' }); } catch { } }
        try { await chrome.runtime.sendMessage({ action: 'collectionStopped' }); } catch { }
        await updateStatus('Collection Stopped');
    }

    async function saveCollectionState() {
        try {
            const storageKey = isMultiTabMode ? `collectionState_tab_${Date.now()}` : 'collectionState';
            const stateData = buildStateData();
            await chrome.storage.local.set({ [storageKey]: stateData, completedInputs: Array.from(completedInputs), currentKeywordIndex: currentIndex });
            if (!isMultiTabMode) await chrome.storage.local.set({ collectionState: stateData });
        } catch (error) { console.error('Error saving collection state:', error); }
    }

    function processExcelData(jsonData, repetitionCount, keywordBatchSize, source) {
        const keywords = [], inputCounts = {};
        for (const row of jsonData) {
            if (!row?.length) continue;
            const cellValue = row[0];
            if (cellValue != null && cellValue !== '') {
                const keyword = String(cellValue).trim();
                if (keyword) { keywords.push(keyword); inputCounts[keyword] = (inputCounts[keyword] || 0) + repetitionCount; }
            }
        }
        if (!keywords.length) throw new Error(`No valid keywords found in ${source}`);
        const result = [];
        for (let i = 0; i < keywords.length; i += keywordBatchSize) {
            const batch = keywords.slice(i, Math.min(i + keywordBatchSize, keywords.length));
            for (let r = 0; r < repetitionCount; r++) result.push(...batch);
        }
        chrome.storage.local.set({ inputCounts });
        console.log(`Loaded ${keywords.length} keywords from ${source}, ${repetitionCount}x rep = ${result.length} total`);
        return result;
    }

    async function loadCityList(repetitionCount = 1, keywordBatchSize = 5) {
        try {
            const storage = await chrome.storage.local.get(['uploadedExcelFile', 'uploadedFileName']);
            let workbook, source;
            if (storage.uploadedExcelFile) {
                console.log('Loading from uploaded file:', storage.uploadedFileName);
                workbook = XLSX.read(Uint8Array.from(atob(storage.uploadedExcelFile), c => c.charCodeAt(0)), { type: 'array' }); source = 'uploaded Excel';
            } else {
                console.log('Loading bundled Excel file: input (1).xlsx');
                const response = await fetch(chrome.runtime.getURL('input (1).xlsx'));
                if (!response.ok) throw new Error(`Failed to fetch: ${response.status}`);
                const arrayBuffer = await response.arrayBuffer();
                if (arrayBuffer.byteLength === 0) throw new Error('Excel file is empty');
                workbook = XLSX.read(arrayBuffer, { type: 'array' }); source = 'bundled Excel';
            }
            if (!workbook.SheetNames?.length) throw new Error('No sheets found');
            const jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
            if (!jsonData?.length) throw new Error('No data found');
            return processExcelData(jsonData, repetitionCount, keywordBatchSize, source);
        } catch (error) { console.error('Error loading city list:', error); return processExcelData([['default keyword']], repetitionCount, keywordBatchSize, 'fallback'); }
    }

    async function enableGoogleSearchGrounding() {
        try {
            let toggle = await findGroundingToggle(3000);
            if (!toggle) { const heading = [...document.querySelectorAll('h3')].find(h => h.textContent?.toLowerCase().includes('grounding with google search')); if (heading) toggle = (heading.closest('.settings-item') || heading.parentElement?.parentElement)?.querySelector('button[role="switch"]'); }
            if (!toggle || toggle.getAttribute('aria-label')?.toLowerCase().includes('thinking')) return;
            if (toggle.getAttribute('aria-checked') !== 'true') { toggle.click(); await wait(600); if (isCollecting) console.log('Grounding enabled'); }
        } catch (e) { console.error('Error enabling grounding:', e); }
    }

    const ensureBatchSizeLoaded = async () => { if (KEYWORD_BATCH_SIZE_LOCKED) return; const { keywordBatchSize } = await chrome.storage.local.get(['keywordBatchSize']); if (keywordBatchSize !== undefined) { KEYWORD_BATCH_SIZE = keywordBatchSize; KEYWORD_BATCH_SIZE_LOCKED = true; } };

    async function processNextCity() {
        if (isProcessNextCityRunning || !isCollecting || isPreparingForRefresh) return;
        isProcessNextCityRunning = true;

        try {
            await ensureBatchSizeLoaded();
            if (!isCollecting || isProcessing || currentIndex >= cityList.length) {
                if (currentIndex >= cityList.length && isCollecting) {
                    isCollecting = false;
                    await updateStatus(`Complete! Processed ${originalCityList.length} keywords.`);
                    try { await chrome.runtime.sendMessage({ action: isSerialMode ? 'tabProcessingComplete' : 'collectionComplete', total: originalCityList.length, loopIterations: 0 }); } catch { }
                    await saveCollectionState();
                }
                return;
            }

            if (citiesInCurrentBatch >= dynamicBatchSize && currentIndex < cityList.length) {
                await updateStatus(`New chat session after ${dynamicBatchSize} prompts...`);
                await startNewChatSession(); citiesInCurrentBatch = 0; await wait(2000);
                if (abortIfStopped()) return;
            }

            if (citiesInCurrentBatch === 0 && !systemInstructionsSetupComplete && await isSystemInstructionsEmpty()) { await setSystemInstructions(CURRENT_PROMPT_KEY); if (abortIfStopped()) return; systemInstructionsSetupComplete = true; }

            isProcessing = true;
            const batchOfKeywords = cityList.slice(currentIndex, currentIndex + KEYWORD_BATCH_SIZE);
            if (!batchOfKeywords.length) { isProcessing = false; isProcessNextCityRunning = false; await processNextCity(); return; }

            const promptText = batchOfKeywords.join('\n'), firstKeyword = batchOfKeywords[0];
            const actualRowNumber = isMultiTabMode ? assignedStartIndex + currentIndex + 1 : currentIndex + 1;
            const displayKeyword = firstKeyword.length > 50 ? firstKeyword.substring(0, 50) + "..." : firstKeyword;

            try {
                await updateStatus(`Processing ${batchOfKeywords.length} kw: "${displayKeyword}" (Row ${actualRowNumber})`);
                await updateProgress(currentIndex + batchOfKeywords.length, originalCityList.length, `Batch: ${displayKeyword}...`);
                await clearChatInput(); if (abortIfStopped()) return;
                await typeInChatInput(promptText); if (abortIfStopped()) return;

                const baseline = getBaselineCounts();
                await clickRunButton(); if (abortIfStopped()) return;
                if (isMultiTabMode) { try { await chrome.runtime.sendMessage({ action: 'promptSubmitted' }); } catch { } }

                await simpleWait(2000);
                if (checkForRateLimitError() && !isRateLimitSwitching) {
                    isRateLimitSwitching = true;
                    await updateStatus('Rate limit detected...');
                    const emailSettings = await chrome.storage.local.get(['currentEmailIndex', 'emailStartRow', 'emailEndRow']);
                    const nextEmailIndex = ((emailSettings.currentEmailIndex || 0) + 1) % ((emailSettings.emailEndRow || 114) - (emailSettings.emailStartRow || 1) + 1);
                    await chrome.storage.local.set({ rateLimitCollectionState: buildStateData({ tabNumber, timestamp: Date.now(), nextEmailIndex }), isRunning: true });
                    stopRateLimitMonitor(); stopProcessingErrorSkipMonitor();
                    if (isMultiTabMode) { await updateStatus('Background will coordinate recovery...'); }
                    else { await updateStatus('Signing out...'); await switchAccountViaSigninFlow(); }
                    isProcessing = false; return;
                }

                if (typeof window.notifyFirstTaskSubmitted === 'function') await window.notifyFirstTaskSubmitted();
                if (abortIfStopped()) return;

                await updateStatus(`Waiting for AI response: "${firstKeyword}"...`);
                const scrapeResult = await waitForResponseAndScrape(batchOfKeywords, baseline.tables, baseline.model);
                if (abortIfStopped()) return;

                if (scrapeResult?.skipped) { console.log(`⏭️ Batch skipped due to invalid format: ${scrapeResult.reason}`); await updateStatus(`Skipped "${firstKeyword}" - invalid format, moving to next...`); }
                else { citiesInCurrentBatch++; for (const kw of batchOfKeywords) { await checkAndDownloadForDuplicateInput(kw); if (abortIfStopped()) return; } }

                currentIndex += batchOfKeywords.length;
                inputsProcessedInThisTab += batchOfKeywords.length;
                await saveCollectionState();

                const testSettings = await chrome.storage.local.get(['testModelSwitchEnabled', 'testModelSwitchCount', 'testModelPromptCounter']);
                if (testSettings.testModelSwitchEnabled && SELECTED_MODELS_LIST.length > 1 && CURRENT_MODEL_INDEX < SELECTED_MODELS_LIST.length - 1) {
                    const switchAfterCount = testSettings.testModelSwitchCount || 1;
                    const currentCounter = (testSettings.testModelPromptCounter || 0) + 1;
                    if (currentCounter >= switchAfterCount) {
                        await chrome.storage.local.set({ modelSwitchCollectionState: buildStateData({ selectedModelsList: SELECTED_MODELS_LIST, nextModelIndex: CURRENT_MODEL_INDEX + 1, timestamp: Date.now() }), completedInputs: Array.from(completedInputs), currentKeywordIndex: currentIndex, testModelPromptCounter: 0 });
                        await updateStatus(`🧪 TEST: Switching model after ${switchAfterCount} prompt(s)...`);
                        isProcessing = false; window.location.href = NEW_CHAT_URL; return;
                    } else { await chrome.storage.local.set({ testModelPromptCounter: currentCounter }); }
                }

                if (isMultiTabMode) { try { await chrome.runtime.sendMessage({ action: 'taskCompleted' }); } catch { } }
                if (isParallelMode) { await updateStatus(`Tab ${tabNumber}: Batch done. Waiting...`); try { await chrome.runtime.sendMessage({ action: 'batchCompleted', barrierId: currentBarrierId, tabNumber, batchIndex: currentIndex }); } catch { } awaitingBarrierRelease = true; isProcessing = false; return; }

                isProcessing = false; isProcessNextCityRunning = false;
                if (failedInputs.length > 0 && !isRetryingFailedInput) await retryFailedInputs();
                else await processNextCity();
            } catch (error) {
                console.error(`Error processing batch:`, error);
                await updateStatus(`Error: ${error.message}. Retrying...`);
                batchOfKeywords.forEach(kw => { if (!failedInputs.includes(kw)) failedInputs.push(kw); });
                await saveCollectionState();
                isProcessing = false; isProcessNextCityRunning = false;
                await wait(1000); await retryFailedInputs();
            }
        } finally { isProcessNextCityRunning = false; }
    }

    async function retryFailedInputs() {
        if (!isCollecting || !failedInputs.length || isRetryingFailedInput) { if (isCollecting) await processNextCity(); return; }
        const failedInput = failedInputs.shift();
        isRetryingFailedInput = true;
        await saveCollectionState();
        await updateStatus(`Retrying: ${failedInput}...`);
        await startNewChatSession();
        if (!isCollecting) { isRetryingFailedInput = false; return; }
        citiesInCurrentBatch = 0;

        try {
            await clearChatInput(); if (!isCollecting) { isRetryingFailedInput = false; return; }
            await typeInChatInput(failedInput); if (!isCollecting) { isRetryingFailedInput = false; return; }
            await wait(500); if (!isCollecting) { isRetryingFailedInput = false; return; }
            const baseline = getBaselineCounts();
            await clickRunButton(); if (!isCollecting) { isRetryingFailedInput = false; return; }
            await updateStatus(`Waiting for response: ${failedInput} (retry)...`);
            await waitForResponseAndScrape(failedInput, baseline.tables, baseline.model);
            if (!isCollecting) { isRetryingFailedInput = false; return; }
            citiesInCurrentBatch++;
            await checkAndDownloadForDuplicateInput(failedInput);
            isRetryingFailedInput = false;
            await saveCollectionState(); await wait(200); await retryFailedInputs();
        } catch (error) {
            console.error(`Retry error for ${failedInput}:`, error);
            if (!failedInputs.includes(failedInput)) failedInputs.push(failedInput);
            isRetryingFailedInput = false;
            await saveCollectionState(); await wait(1000); await retryFailedInputs();
        }
    }

    async function clearChatInput() {
        if (!isCollecting) return;
        const textarea = await findChatTextarea(2000);
        if (!textarea) return;
        textarea.focus(); await wait(100);
        textarea.value = '';
        ['input', 'change'].forEach(e => textarea.dispatchEvent(new Event(e, { bubbles: true })));
        await wait(200);
    }

    async function typeInChatInput(text) {
        if (!isCollecting) return;
        const textarea = await findChatTextarea(3000);
        if (!textarea) throw new Error('Chat input textarea not found');
        textarea.focus(); await wait(200);
        textarea.value = text;
        ['input', 'change', 'keydown', 'keyup'].forEach(e => textarea.dispatchEvent(e.startsWith('key') ? new KeyboardEvent(e, { bubbles: true, cancelable: true }) : new Event(e, { bubbles: true })));
        await wait(500);
    }

    async function clickRunButton() {
        if (!isCollecting) return;
        let runButton = await findRunButton(10000);
        const isDisabled = btn => btn?.disabled || btn?.getAttribute('aria-disabled') === 'true';

        for (let startTime = Date.now(); isDisabled(runButton) && Date.now() - startTime < 10000; await wait(500)) { if (!isCollecting) return; runButton = await findRunButton(1000); }
        if (!runButton) { await wait(1000); runButton = await findRunButton(5000); }
        if (!runButton || isDisabled(runButton)) throw new Error(`Run button ${runButton ? 'disabled' : 'not found'} after waiting`);

        try { runButton.scrollIntoView({ block: 'center', inline: 'center' }); } catch { }
        runButton.focus?.({ preventScroll: true }); await wait(50);
        const eventInit = { bubbles: true, cancelable: true, view: window };
        ['pointerdown', 'mousedown', 'mouseup', 'click'].forEach(type => { try { runButton.dispatchEvent(new MouseEvent(type, eventInit)); } catch { } });
        await wait(1000);
        await handleSkipButtonIfPresent();
    }

    async function handleSkipButtonIfPresent() {
        if (!isCollecting) return;
        await wait(800);
        const skipButton = document.querySelector('button[data-test-id="skip-button"], button[aria-label*="Skip preference"]') || [...document.querySelectorAll('button')].find(b => b.textContent?.trim().toLowerCase() === 'skip' && !b.disabled && b.offsetParent);
        if (skipButton && !skipButton.disabled && !skipButton.getAttribute('aria-disabled')) { skipButton.click(); await wait(500); }
    }

    function startProcessingErrorSkipMonitor() {
        if (processingErrorSkipMonitorInterval) return;
        processingErrorSkipMonitorInterval = setInterval(() => {
            try {
                const loadingIndicator = document.querySelector('.loading-indicator.generating');
                const errorNode = document.querySelector('.model-error');
                const hasInternalError = errorNode && (errorNode.textContent || '').toLowerCase().includes('internal error');
                const skipButton = document.querySelector('button[data-test-id="skip-button"], button[aria-label*="Skip preference"]') || [...document.querySelectorAll('button')].find(b => b.textContent?.trim().toLowerCase() === 'skip' && !b.disabled && b.offsetParent);
                if ((loadingIndicator || hasInternalError) && skipButton && !skipButton.disabled && !skipButton.getAttribute('aria-disabled')) { console.log('⏭️ Auto-skipping due to processing/internal error state'); skipButton.click(); }
            } catch (err) { console.warn('Processing error skip monitor error:', err); }
        }, 2000);
        console.log('✅ Processing error skip monitor started');
    }

    function stopProcessingErrorSkipMonitor() { if (processingErrorSkipMonitorInterval) { clearInterval(processingErrorSkipMonitorInterval); processingErrorSkipMonitorInterval = null; console.log('⏹️ Processing error skip monitor stopped'); } }

    async function waitForResponseAndScrape(keywordInfo, baselineTablesCount = 0, baselineModelCount = 0) {
        const isBatch = Array.isArray(keywordInfo);
        const logIdentifier = isBatch ? `batch starting with "${keywordInfo[0]}"` : `"${keywordInfo}"`;
        const inputForCopy = isBatch ? keywordInfo[0] : keywordInfo;
        console.log(`Waiting for response for ${logIdentifier}...`);
        isWaitingForResponse = true;

        return new Promise((resolve, reject) => {
            const maxWaitTime = 120000;
            let timeoutId, observer, fallbackIntervalId, checkCount = 0;
            const cleanup = () => { observer?.disconnect(); clearTimeout(timeoutId); clearInterval(fallbackIntervalId); isWaitingForResponse = false; currentCompletionCheckFn = null; };

            const checkForCompletion = async () => {
                if (!isCollecting) { cleanup(); reject(new Error('Collection stopped by user')); return true; }
                if (isPreparingForRefresh) { cleanup(); resolve({ aborted: true, partial: true, reason: 'refresh' }); return true; }
                reportActivity();
                if (++checkCount % 10 === 0) console.log(`Still waiting for ${logIdentifier} response... (${checkCount * 5}s elapsed)`);

                const runBtn = document.querySelector('button[aria-label="Run"]');
                const isRunDisabled = runBtn && (runBtn.hasAttribute('disabled') || runBtn.getAttribute('aria-disabled') === 'true' || runBtn.classList.contains('disabled'));
                const isStopState = runBtn && (runBtn.textContent?.trim().toLowerCase().includes('stop') || runBtn.classList.contains('stoppable'));

                const modelContainers = document.querySelectorAll('.model-prompt-container[data-turn-role="Model"]');
                if (!modelContainers.length || modelContainers.length <= baselineModelCount) return false;

                const latestContainer = modelContainers[modelContainers.length - 1];
                const responseComplete = isRunDisabled && !isStopState;
                const targetTable = latestContainer.querySelector('.table-container table');

                const handleInvalidFormat = (reason) => { console.warn(`⚠️ ${reason} for ${logIdentifier}`); isCurrentlyParsing = false; cleanup(); if (retryInvalidFormat) reject(new Error(`InvalidFormat: ${reason} for ${logIdentifier}`)); else { console.log(`⏭️ Skipping ${logIdentifier} - ${reason} (retry disabled)`); resolve({ skipped: true, reason }); } return true; };

                if (responseComplete && !targetTable) return handleInvalidFormat('No table in response');

                if (!targetTable) return false;
                const dataRowCount = targetTable.querySelectorAll('tr:not(.table-header)').length;

                if (responseComplete && (dataRowCount < 1 || (targetTable.innerText || '').trim().length < 50)) return handleInvalidFormat('Empty table');
                if (dataRowCount < 1 || (targetTable.innerText || '').trim().length < 5) return false;

                if (responseComplete) {
                    isCurrentlyParsing = true;
                    await waitForQuietDOM(latestContainer, 500);
                    const structured = parseResultTable(targetTable);
                    if (structured?.rows.length > 0) {
                        await saveStructuredCityData(logIdentifier, structured, targetTable.outerHTML);
                        console.log(`✅ Scraped ${structured.rows.length} rows for ${logIdentifier}`);
                        if (autoCopyResponse) await autoCopyAIResponse(inputForCopy);
                        isCurrentlyParsing = false; cleanup(); await wait(300); resolve(); return true;
                    }
                    return handleInvalidFormat('Could not parse table rows');
                }
                return false;
            };

            currentCompletionCheckFn = checkForCompletion;
            const observerTarget = document.querySelector('ms-chat-session, .chat-container') || document.body;
            observer = new MutationObserver(mutations => { if (mutations.some(m => ['disabled', 'aria-disabled', 'class'].includes(m.attributeName))) checkForCompletion(); });
            observer.observe(observerTarget, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'class'] });
            fallbackIntervalId = setInterval(async () => { if (isPreparingForRefresh) { cleanup(); resolve({ aborted: true, partial: true, reason: 'refresh' }); return; } await checkForCompletion(); }, 5000);
            timeoutId = setTimeout(() => { cleanup(); console.warn(`⚠️ No response for ${logIdentifier} after 120s`); reject(new Error(`Timeout waiting for response for ${logIdentifier}`)); }, maxWaitTime);
            checkForCompletion();
        });
    }

    async function autoCopyAIResponse(city) {
        if (!isCollecting) return;
        try {
            const optionsButton = document.querySelector('ms-chat-turn-options button[aria-label="Open options"]');
            if (!optionsButton) { console.warn('Options button not found for auto-copy'); return; }
            optionsButton.click(); await wait(500);
            const copyButton = [...document.querySelectorAll('button[mat-menu-item]')].find(btn => btn.textContent.includes('Copy as text'));
            if (!copyButton) { console.warn('Copy as text button not found'); return; }
            copyButton.click(); await wait(300);
            const copiedText = await navigator.clipboard.readText();
            console.log(`✅ Auto-copied response for ${city} (${copiedText.length} chars)`);
        } catch (error) { console.error('Error auto-copying AI response:', error); }
    }

    function parseResultTable(tableEl) {
        try {
            const headerRow = tableEl.querySelector('tr.table-header');
            if (!headerRow) { console.warn('No header row found'); return null; }
            const getCellText = cell => cell?.querySelector('ms-cmark-node span')?.textContent.trim() || cell?.textContent.trim() || '';
            const headers = [...headerRow.querySelectorAll('td')].map(getCellText);
            if (!headers.length) { console.warn('No headers found'); return null; }

            const allRows = [...tableEl.querySelectorAll('tr')];
            const dataRows = allRows.slice(allRows.indexOf(headerRow) + 1).filter(r => r.querySelectorAll('td').length > 0);
            if (!dataRows.length) { console.warn('No data rows found'); return null; }

            const findCol = names => names.reduce((found, name) => found >= 0 ? found : headers.findIndex(h => h.toLowerCase().includes(name.toLowerCase())), -1);
            const colMap = { inputCountry: findCol(['input', 'country', 'target city', 'city']), englishKW: findCol(['english', 'city-specific', 'kw_col_1']), localTone: findCol(['local tone', 'local', 'kw_col_2']), misspell: findCol(['misspell', 'misspelled', 'kw_col_3']), cityKW: findCol(['city kw', 'kw_col_4']), popularUrl: findCol(['popular url', 'url']), language: findCol(['language']) };

            const rows = dataRows.map(row => {
                const cells = [...row.querySelectorAll('td')];
                if (cells.length < headers.length) return null;
                let urlText = '';
                if (colMap.popularUrl >= 0 && cells[colMap.popularUrl]) { const anchor = cells[colMap.popularUrl].querySelector('a[href]'); urlText = anchor ? (anchor.textContent.trim().startsWith('http') ? anchor.textContent.trim() : anchor.href) : getCellText(cells[colMap.popularUrl]); }
                const rowData = Object.fromEntries(Object.entries(colMap).map(([key, idx]) => [key, key === 'popularUrl' ? urlText : (idx >= 0 ? getCellText(cells[idx]) : '')]));
                if (headers.length <= 5) cells.forEach((cell, i) => rowData[`col${i + 1}`] = getCellText(cell));
                return rowData;
            }).filter(Boolean);

            console.log(`Parsed ${rows.length} rows from ${headers.length}-column table`);
            return { headers, rows };
        } catch (e) { console.error('Failed to parse result table:', e); return null; }
    }

    async function saveStructuredCityData(city, structured, rawHtml) {
        try {
            const { cityData = [] } = await chrome.storage.local.get(['cityData']);
            const timestamp = new Date().toISOString();
            const actualRowNumber = isMultiTabMode ? assignedStartIndex + currentIndex + 1 : currentIndex + 1;
            if (structured?.headers?.length) await chrome.storage.local.set({ columnHeaders: structured.headers });
            if (structured?.rows) {
                structured.rows.forEach(row => {
                    const dataEntry = { rowNumber: actualRowNumber, tabId: tabNumber || 1, timestamp, format: 'table-row', inputCountry: row.inputCountry || '', englishKW: row.englishKW || '', localTone: row.localTone || '', misspell: row.misspell || '', cityKW: row.cityKW || '', popularUrl: row.popularUrl || '', language: row.language || '' };
                    for (let i = 1; i <= 5; i++) if (row[`col${i}`]) dataEntry[`col${i}`] = row[`col${i}`];
                    cityData.push(dataEntry);
                });
            }
            await chrome.storage.local.set({ cityData });
            await checkStorageQuota();
            console.log(`Saved ${structured?.rows?.length || 0} rows for ${city} at row ${actualRowNumber}`);
        } catch (error) { console.error('Error saving structured city data:', error); if (error.message?.includes('QUOTA')) await handleQuotaExceeded(); }
    }

    async function checkStorageQuota() {
        try { const { cityData = [] } = await chrome.storage.local.get(['cityData']); if (JSON.stringify(cityData).length > 10 * 1024 * 1024 * 0.8) { console.warn('Storage approaching limit. Triggering auto-download...'); await autoDownloadAndClear(cityData); } }
        catch (error) { console.error('Error checking storage quota:', error); }
    }

    async function autoDownloadAndClear(cityData) {
        try {
            chrome.runtime.sendMessage({ action: 'autoDownload', data: cityData, count: cityData.length });
            await wait(2000);
            await chrome.storage.local.set({ lastAutoDownload: { timestamp: new Date().toISOString(), count: cityData.length, lastCity: cityData[cityData.length - 1]?.inputCountry || '' } });
            console.log(`Auto-downloaded ${cityData.length} rows and cleared storage`);
        } catch (error) { console.error('Error in auto-download:', error); }
    }

    async function checkAndDownloadForDuplicateInput(currentCity) {
        try {
            const { inputCounts = {}, processedInputs = {}, cityData: allCityData = [] } = await chrome.storage.local.get(['inputCounts', 'processedInputs', 'cityData']);
            processedInputs[currentCity] = (processedInputs[currentCity] || 0) + 1;
            await chrome.storage.local.set({ processedInputs });
            if (inputCounts[currentCity] > 1 && processedInputs[currentCity] === inputCounts[currentCity]) {
                const inputData = allCityData.filter(item => item.inputCountry === currentCity || item.city === currentCity);
                const successfulRows = inputData.filter(item => item.format === 'table-row');
                if (successfulRows.length > 1) {
                    completedInputs.add(currentCity);
                    await chrome.storage.local.set({ completedInputs: Array.from(completedInputs) });
                    if (inputData.length) chrome.runtime.sendMessage({ action: 'autoDownloadForInput', data: inputData, inputName: currentCity, count: inputData.length });
                    console.log(`Input "${currentCity}": ${successfulRows.length} rows completed`);
                } else console.log(`Input "${currentCity}": only ${successfulRows.length} rows, will retry`);
            }
        } catch (error) { console.error('Error checking for duplicate input:', error); }
    }

    async function updateStatus(message) {
        const { collectionState = {} } = await chrome.storage.local.get('collectionState');
        await chrome.storage.local.set({ lastStatus: message, collectionState: { ...collectionState, isCollecting, currentStatus: message } });
        chrome.runtime.sendMessage({ action: 'updateStatus', message });
    }

    async function updateProgress(current, total, currentCity) {
        const { collectionState = {} } = await chrome.storage.local.get('collectionState');
        await chrome.storage.local.set({ collectionState: { ...collectionState, currentCity, currentIndex: current, totalCities: total, isCollecting, isLoopCollection, loopIteration, cityList, originalCityList, incompleteCountries, failedInputs, isRetryingFailedInput, inputsProcessedInThisTab, isMultiTabMode, isSerialMode }, progressData: { current, total, currentCity, isLoopCollection, loopIteration } });
        chrome.runtime.sendMessage({ action: 'updateProgress', current, total, currentCity, isLoopCollection, loopIteration });
    }

    async function clearProgressData() {
        completedInputs.clear();
        await chrome.storage.local.set({ collectionState: null, cityData: [], lastStatus: 'Progress cleared', lastAutoDownload: null, inputCounts: {}, processedInputs: {}, completedInputs: [], failedInputs: [], isRetryingFailedInput: false, currentKeywordIndex: 0, progressData: null });
        chrome.runtime.sendMessage({ action: 'progressCleared' });
    }

    const isolatedClick = el => { if (!el) return false; try { el.dispatchEvent(new MouseEvent('click', { bubbles: false, cancelable: true, view: window })); } catch { el.click(); } return true; };

    async function selectModel(modelName) {
        const delay = ms => new Promise(r => setTimeout(r, ms));
        try {
            const modelBtn = await findModelSelector(3000);
            if (!modelBtn) return;
            const subtitle = modelBtn.querySelector('[data-test-id="model-name"], .subtitle, .model-subtitle');
            const modelLower = modelName.toLowerCase();
            if (subtitle?.textContent.trim().toLowerCase().includes(modelLower)) return;

            for (const panel of document.querySelectorAll('ms-sliding-right-panel[class*="open"], .sliding-panel.open')) { panel.querySelector('button[aria-label="Close"], button.close-button')?.click(); await delay(300); }

            modelBtn.focus(); await delay(100); modelBtn.click();

            let modal = null;
            for (let i = 0; i < 15 && !modal; i++) { await delay(300); const d = document.querySelector('.mat-mdc-dialog-surface'); if (d?.querySelector('button[id^="model-carousel-row-"], .model-subtitle, input[placeholder*="Search"]')) modal = d; }
            if (!modal) { modelBtn.click(); await delay(1000); modal = document.querySelector('.mat-mdc-dialog-surface'); }
            if (!modal) return;
            await delay(500);

            const allBtn = [...modal.querySelectorAll('button, [role="tab"], [role="button"]')].find(b => b.textContent?.trim().toLowerCase() === 'all' || b.getAttribute('aria-label')?.toLowerCase() === 'all');
            if (allBtn) { allBtn.click(); await delay(500); }

            const searchInput = modal.querySelector('.input-wrapper input[type="text"], input[placeholder*="Search" i], input[type="search"]');
            if (searchInput) { searchInput.focus(); searchInput.value = ''; searchInput.dispatchEvent(new Event('input', { bubbles: true })); await wait(200); searchInput.value = modelName; searchInput.dispatchEvent(new Event('input', { bubbles: true })); searchInput.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })); await wait(800); }

            const clickModel = async btn => { btn.scrollIntoView({ behavior: 'instant', block: 'center' }); await wait(100); btn.click(); await wait(1000); return true; };
            const rows = modal.querySelectorAll('button[id^="model-carousel-row-"]');

            let found = [...rows].find(b => b.id.toLowerCase().includes(modelLower));
            if (!found) found = [...rows].find(r => r.querySelector('.model-subtitle')?.textContent.trim().toLowerCase().includes(modelLower));
            if (!found) found = [...modal.querySelectorAll('button')].find(b => b.textContent.toLowerCase().includes(modelLower) && !b.disabled);

            if (found) await clickModel(found);
            else { (modal.querySelector('button[data-test-close-button], button[mat-dialog-close], button[aria-label="Close"]')?.click() || document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))); await wait(500); }
        } catch (e) { console.error('Error selecting model:', e); }
    }

    async function disableGoogleSearchGrounding() {
        try {
            const toggle = document.querySelector('button[aria-label="Grounding with Google Search"], .search-as-a-tool-toggle button[role="switch"], mat-slide-toggle.search-as-a-tool-toggle button');
            if (toggle && (toggle.getAttribute('aria-checked') === 'true' || toggle.classList.contains('mdc-switch--checked') || toggle.classList.contains('mdc-switch--selected'))) { toggle.click(); await simpleWait(300); }
        } catch { }
    }

    function wait(ms) { return new Promise(resolve => { let elapsed = 0; const id = setInterval(() => { elapsed += 100; if (!isCollecting || elapsed >= ms) { clearInterval(id); resolve(); } }, 100); }); }

    function waitForQuietDOM(node, quietMs = 1000) {
        return new Promise(resolve => {
            let tid;
            const done = () => { ob.disconnect(); resolve(true); };
            const ob = new MutationObserver(() => { clearTimeout(tid); tid = setTimeout(done, quietMs); });
            try { ob.observe(node, { childList: true, subtree: true, characterData: true }); tid = setTimeout(done, quietMs); } catch { resolve(true); }
        });
    }

    const isSystemInstructionsPanelOpen = () => { const textarea = document.querySelector('ms-system-instructions-panel textarea, textarea[aria-label="System instructions"]'); if (textarea) { const rect = textarea.getBoundingClientRect(); return rect.width > 0 && rect.height > 0; } return !!document.querySelector('ms-system-instructions-panel ms-sliding-right-panel.open, ms-sliding-right-panel[class*="open"]'); };

    async function isSystemInstructionsEmpty() {
        try {
            const panelAlreadyOpen = isSystemInstructionsPanelOpen();
            const systemButton = await findSystemInstructionsButton(3000);
            if (!systemButton) { console.warn('System instructions button not found'); return true; }
            if (!panelAlreadyOpen) { systemButton.click(); console.log('System instructions button clicked to check content'); await wait(1000); } else { console.log('System instructions panel already open, checking content...'); }
            const textarea = await findSystemInstructionsTextarea(2000);
            if (!textarea) { console.warn('System instructions textarea not found'); if (!panelAlreadyOpen) { (await findCloseButton(500) || systemButton).click(); await wait(300); } return true; }
            const isEmpty = !textarea.value?.trim();
            console.log(`System instructions box is ${isEmpty ? 'empty' : 'not empty'}`);
            if (!panelAlreadyOpen && !isEmpty) { (await findCloseButton(1000) || systemButton).click(); await wait(500); }
            return isEmpty;
        } catch (error) { console.error('Error checking system instructions:', error); return true; }
    }

    async function setSystemInstructions(promptKey = 'CUSTOM') {
        try {
            updateStatus('Setting up system instructions...');
            let promptText = '';
            if (promptKey === 'CUSTOM') {
                const { customPromptOverride } = await chrome.storage.local.get(['customPromptOverride']);
                if (customPromptOverride) { promptText = customPromptOverride; console.log('📝 Using CUSTOM prompt override from storage'); }
                else { if (!SYSTEM_INSTRUCTION_PROMPT) await loadSystemPrompt(); promptText = SYSTEM_INSTRUCTION_PROMPT; console.log('📄 Using CUSTOM prompt from system_prompt.txt'); }
            } else {
                if (!Object.keys(SYSTEM_PROMPTS_LIBRARY).length) await loadSystemPromptsLibrary();
                if (SYSTEM_PROMPTS_LIBRARY[promptKey]) { promptText = SYSTEM_PROMPTS_LIBRARY[promptKey].prompt; console.log(`📚 Using prompt "${promptKey}" from library:`, SYSTEM_PROMPTS_LIBRARY[promptKey].title); }
                else { console.warn(`❌ Prompt key "${promptKey}" not found. Available:`, Object.keys(SYSTEM_PROMPTS_LIBRARY)); if (!SYSTEM_INSTRUCTION_PROMPT) await loadSystemPrompt(); promptText = SYSTEM_INSTRUCTION_PROMPT; }
            }

            const panelAlreadyOpen = isSystemInstructionsPanelOpen();
            const systemButton = await findSystemInstructionsButton(3000);
            if (!systemButton) { console.warn('System instructions button not found, skipping...'); return; }

            if (!panelAlreadyOpen) { systemButton.click(); console.log(`Opening system instructions panel to set prompt: ${promptKey}`); await wait(1000); }
            else { console.log(`System instructions panel already open, setting prompt: ${promptKey}`); }
            if (!isCollecting) { console.log('🛑 setSystemInstructions aborted - collection stopped'); return; }

            const textarea = await findSystemInstructionsTextarea(2000);
            if (!textarea) { console.warn('System instructions textarea not found'); return; }
            textarea.focus(); textarea.value = promptText;
            textarea.dispatchEvent(new Event('input', { bubbles: true })); textarea.dispatchEvent(new Event('change', { bubbles: true }));
            console.log(`System instructions set successfully (${promptText.length} chars)`);
            await wait(500);
            if (!isCollecting) { console.log('🛑 setSystemInstructions aborted after setting - collection stopped'); return; }
            (await findCloseButton(1000) || systemButton).click(); await wait(500);
            console.log(`System instructions panel closed with ${await findCloseButton(100) ? 'X button' : 'system button toggle'}`);
            await updateStatus('System instructions configured');
        } catch (error) { console.error('Error setting system instructions:', error); await updateStatus('Warning: Could not set system instructions'); }
    }

    async function startNewChatSession() {
        if (!isCollecting) { console.log('🛑 startNewChatSession aborted - collection stopped'); return; }
        try {
            console.log('Starting new chat session within the same tab...');
            const newChatButton = document.querySelector('a.nav-item[href*="/prompts/new_chat"], a[href*="/prompts/new_chat"]');
            if (!newChatButton) { console.warn('New chat button not found, continuing in same chat'); return; }
            newChatButton.click(); console.log('Clicked new chat button - tab remains open');
            await waitForUiReady(6000);
            if (!isCollecting) { console.log('🛑 startNewChatSession aborted after UI ready - collection stopped'); return; }
            console.log('New chat UI ready in the same tab');
            KEYWORD_BATCH_SIZE_LOCKED = false; await ensureBatchSizeLoaded(); await disableGoogleSearchGrounding();
            if (!isCollecting) { console.log('🛑 startNewChatSession aborted after grounding - collection stopped'); return; }
            if (await isSystemInstructionsEmpty()) { console.log('System instructions box is empty, setting up system instructions...'); await setSystemInstructions(CURRENT_PROMPT_KEY); }
        } catch (error) { console.error('Error starting new chat session:', error); }
    }

    async function waitForUiReady(timeoutMs = 6000) {
        const start = Date.now();
        const readyNow = () => {
            const textareaSelectors = ['textarea.textarea', 'textarea[aria-label*="Type"]', 'textarea[placeholder*="prompt" i]', 'ms-autosize-textarea textarea'];
            const textarea = textareaSelectors.map(s => { try { return document.querySelector(s); } catch { return null; } }).find(Boolean);
            let runButton = document.querySelector('button[aria-label="Run"]');
            if (!runButton) { const runContent = document.querySelector('.run-button-content .label'); if (runContent && runContent.textContent?.trim() === 'Run') runButton = runContent.closest('button'); }
            if (!runButton) runButton = document.querySelector('button.run-button');
            return !!(textarea && runButton);
        };
        if (readyNow()) return;
        return new Promise(resolve => {
            const observer = new MutationObserver(() => { if (readyNow()) { observer.disconnect(); resolve(); } });
            try { observer.observe(document.documentElement, { childList: true, subtree: true }); } catch { resolve(); }
            const ticker = setInterval(() => { if (readyNow() || Date.now() - start > timeoutMs) { clearInterval(ticker); observer.disconnect(); resolve(); } }, 100);
        });
    }

    async function waitForSafeRefreshPoint() {
        console.log('Waiting for safe refresh point...');
        const MAX_TOTAL_WAIT = 30000, startTime = Date.now();
        const getElapsed = () => Date.now() - startTime, getRemainingTime = () => Math.max(0, MAX_TOTAL_WAIT - getElapsed());

        while (isProcessing && getRemainingTime() > 0) await simpleWait(100);
        if (isProcessing) console.warn('⚠️ Force-aborting: processing still in progress after timeout');

        while (isWaitingForResponse && getRemainingTime() > 0) { if (getElapsed() % 5000 < 100) console.log(`⏳ Waiting for AI response to abort... (${Math.floor(getElapsed() / 1000)}s elapsed, ${Math.floor(getRemainingTime() / 1000)}s remaining)`); await simpleWait(100); }
        if (isWaitingForResponse) console.warn('⚠️ Force-aborting: AI response wait still in progress after timeout');

        while (isCurrentlyParsing && getRemainingTime() > 0) await simpleWait(100);
        if (isCurrentlyParsing) console.warn('⚠️ Force-aborting: parsing still in progress after timeout');
        console.log(`✅ Safe refresh point reached (took ${Math.floor(getElapsed() / 1000)}s)`);
    }

    async function saveRefreshState() {
        console.log('Saving refresh state...');
        const refreshStateData = { needsResumeAfterRefresh: true, refreshTimestamp: Date.now(), isCollecting, currentIndex, cityList, originalCityList, completedInputs: Array.from(completedInputs), failedInputs, isLoopCollection, loopIteration, incompleteCountries, inputsProcessedInThisTab, isMultiTabMode, isSerialMode, isParallelMode, profileIndex, tabNumber, assignedStartIndex, assignedEndIndex, citiesInCurrentBatch, dynamicBatchSize, KEYWORD_BATCH_SIZE, KEYWORD_BATCH_SIZE_LOCKED, keywordBatchSize: KEYWORD_BATCH_SIZE, selectedPrompt: CURRENT_PROMPT_KEY, selectedModel: CURRENT_MODEL_NAME };

        if (isMultiTabMode && tabNumber > 0) {
            const storageKey = `refreshState_tab${tabNumber}`;
            await chrome.storage.local.set({ [storageKey]: refreshStateData });
            const { refreshStateTabKeys = [] } = await chrome.storage.local.get(['refreshStateTabKeys']);
            if (!refreshStateTabKeys.includes(storageKey)) { refreshStateTabKeys.push(storageKey); await chrome.storage.local.set({ refreshStateTabKeys }); }
            console.log(`Refresh state saved to ${storageKey}`);
        } else { await chrome.storage.local.set({ refreshState: refreshStateData }); console.log('Refresh state saved'); }
        isPreparingForRefresh = false;
    }

    async function checkForResumeAfterRefresh() {
        try {
            const result = await chrome.storage.local.get(['refreshState', 'refreshStateTabKeys']);
            let state = null, storageKeyToRemove = 'refreshState';

            if (result.refreshState?.needsResumeAfterRefresh) { state = result.refreshState; storageKeyToRemove = 'refreshState'; }
            else if (result.refreshStateTabKeys?.length > 0) {
                for (const key of result.refreshStateTabKeys) {
                    const tabStateResult = await chrome.storage.local.get([key]);
                    if (tabStateResult[key]?.needsResumeAfterRefresh) { state = tabStateResult[key]; storageKeyToRemove = key; console.log(`🔄 Found multi-tab refresh state: ${key}`); break; }
                }
            }

            if (state?.needsResumeAfterRefresh) {
                console.log('🔄 Resuming after refresh...');
                isCollecting = state.isCollecting; currentIndex = state.currentIndex; cityList = state.cityList || [];
                originalCityList = state.originalCityList || []; completedInputs = new Set(state.completedInputs || []);
                failedInputs = state.failedInputs || []; isLoopCollection = state.isLoopCollection || false;
                loopIteration = state.loopIteration || 0; incompleteCountries = state.incompleteCountries || [];
                inputsProcessedInThisTab = state.inputsProcessedInThisTab || 0; isMultiTabMode = state.isMultiTabMode || false;
                isSerialMode = state.isSerialMode || false; isParallelMode = state.isParallelMode || false;
                profileIndex = state.profileIndex || 0; tabNumber = state.tabNumber || 0;
                assignedStartIndex = state.assignedStartIndex || 0; assignedEndIndex = state.assignedEndIndex || 0;
                citiesInCurrentBatch = 0; dynamicBatchSize = state.dynamicBatchSize || DEFAULT_BATCH_SIZE;
                CURRENT_PROMPT_KEY = state.selectedPrompt || 'CUSTOM'; CURRENT_MODEL_NAME = state.selectedModel || 'gemini-2.5-pro';

                const storedKeywordBatch = (await chrome.storage.local.get(['keywordBatchSize'])).keywordBatchSize;
                KEYWORD_BATCH_SIZE = Math.max(1, parseInt(state.KEYWORD_BATCH_SIZE ?? state.keywordBatchSize ?? storedKeywordBatch, 10) || 5);
                KEYWORD_BATCH_SIZE_LOCKED = true;
                await chrome.storage.local.set({ keywordBatchSize: KEYWORD_BATCH_SIZE });

                console.log(`✅ State restored: currentIndex=${currentIndex}, cityList.length=${cityList.length}, isCollecting=${isCollecting}, KEYWORD_BATCH_SIZE=${KEYWORD_BATCH_SIZE}, locked=${KEYWORD_BATCH_SIZE_LOCKED}, tabNumber=${tabNumber}`);

                await chrome.storage.local.remove([storageKeyToRemove, 'collectionState']);
                if (storageKeyToRemove !== 'refreshState' && result.refreshStateTabKeys) {
                    const updatedKeys = result.refreshStateTabKeys.filter(k => k !== storageKeyToRemove);
                    if (updatedKeys.length > 0) await chrome.storage.local.set({ refreshStateTabKeys: updatedKeys });
                    else await chrome.storage.local.remove(['refreshStateTabKeys']);
                }
                console.log(`🗑️ Cleared ${storageKeyToRemove} and old collectionState`);

                if (isCollecting && cityList.length > 0 && currentIndex < cityList.length) {
                    console.log(`▶️ Resuming collection from index ${currentIndex}/${cityList.length}...`);
                    await updateStatus('Resumed after refresh...');
                    await chrome.storage.local.set({ isRunning: true });
                    await waitForUiReady(6000); await disableGoogleSearchGrounding();
                    if (CURRENT_MODEL_NAME) { await updateStatus(`Re-selecting model: ${CURRENT_MODEL_NAME}...`); await selectModel(CURRENT_MODEL_NAME); }
                    if (await isSystemInstructionsEmpty()) await setSystemInstructions(CURRENT_PROMPT_KEY);
                    await saveCollectionState();
                    console.log('🚀 Calling processNextCity() to continue...');
                    await processNextCity();
                } else { console.log('⏹️ No collection to resume (isCollecting=' + isCollecting + ', currentIndex=' + currentIndex + ', cityList.length=' + cityList.length + ')'); await chrome.storage.local.set({ isRunning: false, collectionState: null }); }
            } else { console.log('ℹ️ No pending refresh state found'); }
        } catch (error) { console.error('❌ Error checking for resume after refresh:', error); await chrome.storage.local.set({ isRunning: false, refreshState: null, collectionState: null }); }
    }

    function detectErrorPage() {
        try {
            const errorElements = [document.querySelector('div#main-message h1 span'), document.querySelector('#main-frame-error'), document.querySelector('[jscontent="errorCode"]'), document.querySelector('.error-code')].filter(Boolean);
            const errorPatterns = ['ERR_TOO_MANY_REDIRECTS', 'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_NETWORK_CHANGED', 'ERR_TIMED_OUT', 'ERR_CONNECTION_TIMED_OUT', 'ERR_TUNNEL_CONNECTION_FAILED', 'ERR_PROXY_CONNECTION_FAILED', 'ERR_INTERNET_DISCONNECTED', 'ERR_NAME_NOT_RESOLVED', 'ERR_ADDRESS_UNREACHABLE', "This page isn't working", 'redirected you too many times', 'Try deleting the cookies', 'HTTP ERROR'];
            for (const element of errorElements) { const text = element.textContent || ''; for (const pattern of errorPatterns) { if (text.includes(pattern)) { console.log(`🚨 Error page detected: ${pattern}`); return true; } } }
            const title = document.title.toLowerCase();
            if (title.includes('error') || title.includes('redirected') || title.includes('not found')) { console.log(`🚨 Error detected in page title: ${document.title}`); return true; }
            if (/HTTP (ERROR )?(4\d{2}|5\d{2})/i.test(document.body?.textContent || '')) { console.log('🚨 HTTP error status code detected in page'); return true; }
        } catch (error) { console.error('Error in detectErrorPage:', error); }
        return false;
    }

    async function handleErrorPageDetection() {
        if (detectErrorPage()) {
            console.log('🔄 Error page detected, initiating automatic refresh...');
            try {
                if (isCollecting) { try { await updateStatus('Error page detected, refreshing tab...'); } catch { } try { await saveRefreshState(); } catch { } }
                await simpleWait(2000);
                console.log('🔄 Refreshing page due to error...');
                window.location.reload();
                return true;
            } catch (error) { console.error('Error in handleErrorPageDetection:', error); setTimeout(() => window.location.reload(), 2000); return true; }
        }
        return false;
    }

    const createMonitor = (name, fn, intervalMs) => { let id = null; return { start: () => { fn(); if (!id) { id = setInterval(fn, intervalMs); console.log(`✅ ${name} monitoring started`); } }, stop: () => { if (id) { clearInterval(id); id = null; console.log(`⏹️ ${name} monitoring stopped`); } } }; };
    const errorPageMonitor = createMonitor('Error page', () => handleErrorPageDetection(), 5000);
    const startErrorPageMonitoring = () => errorPageMonitor.start();
    const stopErrorPageMonitoring = () => errorPageMonitor.stop();

    async function tryNextModel() {
        if (SELECTED_MODELS_LIST.length <= 1) { console.log('🔄 Only one model selected, cannot switch'); return false; }
        const nextIndex = CURRENT_MODEL_INDEX + 1;
        if (nextIndex >= SELECTED_MODELS_LIST.length) { console.log('🔄 All models exhausted, need to switch account'); return false; }
        const nextModel = SELECTED_MODELS_LIST[nextIndex];
        console.log(`🔄 Switching from model ${CURRENT_MODEL_NAME} (index ${CURRENT_MODEL_INDEX}) to ${nextModel} (index ${nextIndex})`);
        try {
            await updateStatus(`Rate limit on ${CURRENT_MODEL_NAME}. Switching to ${nextModel}...`);
            window.location.href = NEW_CHAT_URL;
            await chrome.storage.local.set({ pendingModelSwitch: { nextModelIndex: nextIndex, selectedModelsList: SELECTED_MODELS_LIST, timestamp: Date.now() } });
            CURRENT_MODEL_INDEX = nextIndex; CURRENT_MODEL_NAME = nextModel;
            return true;
        } catch (err) { console.error('Error switching to next model:', err); return false; }
    }

    function startRateLimitMonitor() {
        if (rateLimitMonitorInterval) return;
        rateLimitMonitorInterval = setInterval(async () => {
            try {
                const errorNodes = document.querySelectorAll('.model-error, .error, .mat-mdc-form-field-error');
                if (!errorNodes.length) return;
                let rateLimitFound = false;
                for (const errorNode of errorNodes) { const text = (errorNode.textContent || '').toLowerCase(); if (text.includes('rate limit') || text.includes('reached your rate')) { console.log('🚦 Rate limit detected:', text.substring(0, 100)); rateLimitFound = true; break; } }

                if (rateLimitFound && !isRateLimitSwitching) {
                    console.log('🚦 Rate limit detected in this tab');
                    isRateLimitSwitching = true;
                    stopRateLimitMonitor(); stopProcessingErrorSkipMonitor();

                    const saveRecoveryState = async (key, extras = {}) => {
                        const state = buildStateData({ selectedModelsList: SELECTED_MODELS_LIST, timestamp: Date.now(), ...extras });
                        await chrome.storage.local.set({ [key]: state, completedInputs: Array.from(completedInputs), currentKeywordIndex: currentIndex });
                        console.log(`💾 Saved ${key} at index:`, currentIndex);
                    };

                    if (CURRENT_MODEL_INDEX < SELECTED_MODELS_LIST.length - 1) {
                        console.log(`🔄 Have more models to try (${CURRENT_MODEL_INDEX + 1}/${SELECTED_MODELS_LIST.length})`);
                        await saveRecoveryState('modelSwitchCollectionState', { nextModelIndex: CURRENT_MODEL_INDEX + 1 });
                        if (await tryNextModel()) return;
                    }

                    console.log('🚦 All selected models exhausted, switching to different account');
                    await saveRecoveryState('rateLimitCollectionState');

                    if (isMultiTabMode || isParallelMode) {
                        await updateStatus('All models rate limited. Waiting for other tabs...');
                        console.log('🚦 Waiting 15 seconds for other tabs to also encounter rate limit...');
                        await simpleWait(15000);
                        try {
                            console.log('🚦 Checking all tabs for rate limit...');
                            const response = await chrome.runtime.sendMessage({ action: 'checkAllTabsForRateLimit' });
                            console.log(`🚦 Rate limit check result: ${response?.tabsWithRateLimit}/${response?.totalTabs} tabs have rate limit`);
                            if (response?.allTabsHaveRateLimit) { console.log('🚦 All tabs have rate limit - background will coordinate sign-out'); await updateStatus('All tabs hit rate limit. Initiating sign-out...'); }
                            else {
                                console.log('🚦 Not all tabs have rate limit yet - waiting more and retrying...');
                                await updateStatus('Some tabs still working. Waiting...');
                                await simpleWait(15000);
                                const retryResponse = await chrome.runtime.sendMessage({ action: 'checkAllTabsForRateLimit' });
                                console.log(`🚦 Retry check result: ${retryResponse?.tabsWithRateLimit}/${retryResponse?.totalTabs} tabs have rate limit`);
                                if (retryResponse?.allTabsHaveRateLimit) { console.log('🚦 All tabs now have rate limit - background will coordinate sign-out'); await updateStatus('All tabs hit rate limit. Initiating sign-out...'); }
                                else { console.log('🚦 Still not all tabs have rate limit - resuming monitor'); await updateStatus('Rate limit in some tabs only. Continuing...'); setTimeout(startRateLimitMonitor, 10000); }
                            }
                        } catch (err) { console.error('Could not check all tabs for rate limit:', err); await switchAccountViaSigninFlow(); }
                    } else { await updateStatus('All models rate limited. Signing out...'); await switchAccountViaSigninFlow(); }
                }
            } catch (err) { console.warn('Rate limit monitor error:', err); }
        }, 4000);
        console.log('✅ Rate limit monitoring started');
    }

    function stopRateLimitMonitor() { if (rateLimitMonitorInterval) { clearInterval(rateLimitMonitorInterval); rateLimitMonitorInterval = null; console.log('⏹️ Rate limit monitoring stopped'); } }

    function checkForRateLimitError() {
        try {
            const errorNodes = document.querySelectorAll('.model-error, .error, .mat-mdc-form-field-error');
            if (!errorNodes.length) return false;
            for (const errorNode of errorNodes) { const text = (errorNode.textContent || '').toLowerCase(); if (text.includes('rate limit') || text.includes('reached your rate')) return true; }
            return false;
        } catch (err) { console.warn('Error checking for rate limit:', err); return false; }
    }

    const dismissDrivePermissionNudge = () => { try { const nudge = document.querySelector('ms-drive-permission-nudge'); const btn = nudge?.querySelector('button[mattooltip="Dismiss"], button.ms-button-icon-borderless, button.ms-button-borderless'); if (btn) { btn.click(); console.log('🚫 Drive permission nudge dismissed'); return true; } } catch (err) { console.warn('Error dismissing drive nudge:', err); } return false; };
    const driveNudgeMonitor = createMonitor('Drive nudge', dismissDrivePermissionNudge, 3000);
    const startDriveNudgeMonitor = () => driveNudgeMonitor.start();
    const stopDriveNudgeMonitor = () => driveNudgeMonitor.stop();

    const cleanupBeforeRefresh = () => { console.log('🧹 Cleaning up monitors...');[errorPageMonitor, driveNudgeMonitor].forEach(m => m.stop()); stopRateLimitMonitor(); stopProcessingErrorSkipMonitor(); console.log('✅ All monitors cleaned up'); };

    const simulateFullClick = async el => {
        el.scrollIntoView({ block: 'center', inline: 'center' }); await simpleWait(300);
        if (el.tabIndex >= 0 || el.tagName === 'BUTTON' || el.tagName === 'A') { el.focus(); await simpleWait(100); }
        const rect = el.getBoundingClientRect();
        const opts = { bubbles: true, cancelable: true, view: window, clientX: rect.left + 10, clientY: rect.top + 10 };
        ['pointerdown', 'pointerup'].forEach(e => el.dispatchEvent(new PointerEvent(e, opts)));
        el.dispatchEvent(new MouseEvent('mousedown', opts)); await simpleWait(50);
        el.dispatchEvent(new MouseEvent('mouseup', opts)); await simpleWait(50);
        el.dispatchEvent(new MouseEvent('click', opts));
        el.click();
        if (['link', 'button'].includes(el.getAttribute('role'))) {
            el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13 }));
            el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ', code: 'Space', keyCode: 32 }));
        }
    };

    const findClickableFromCandidate = el => { const interactiveSel = '[role="link"], [role="button"], button, a'; return el.matches(interactiveSel) ? el : (el.querySelector(interactiveSel) || el.closest(interactiveSel) || el); };

    async function clickUseAnotherAccountIfVisible(timeoutMs = 6000) {
        const sels = ['button', 'div[role="button"]', 'a', 'li', 'li[role="link"]', 'div[role="link"]'];
        const matchesUseAnother = (txt, el) => txt.toLowerCase().includes('use another account') || (el.getAttribute('aria-label') || '').toLowerCase().includes('use another account');
        for (let start = Date.now(); Date.now() - start < timeoutMs; await simpleWait(250)) {
            let candidate = findElementByText(sels, matchesUseAnother) || [...document.querySelectorAll('*')].find(el => (el.textContent || '').trim().toLowerCase().includes('use another account'));
            if (candidate) { const clickable = findClickableFromCandidate(candidate); console.log('Found clickable:', clickable, 'role:', clickable.getAttribute('role')); await simulateFullClick(clickable); console.log('Clicked "Use another account"'); await randomDelay(500, 1200); return true; }
        }
        return false;
    }

    async function ensureAccountsChooserUseAnother(timeoutMs = 15000) {
        if (hasTriedAccountChooserUseAnother || !window.location.hostname.includes('accounts.google.com')) return;
        console.log('🔎 Account chooser detected, attempting to click "Use another account"...');
        for (let start = Date.now(); Date.now() - start < timeoutMs; await simpleWait(400)) { if (await clickUseAnotherAccountIfVisible(1500)) { hasTriedAccountChooserUseAnother = true; console.log('✅ Clicked "Use another account"'); return; } }
        console.log('⚠️ Could not find "Use another account" on account chooser page within timeout');
    }

    (async function () {
        await simpleWait(2000);
        const isAIStudio = window.location.hostname.includes('aistudio.google.com');
        const isAccountsPage = window.location.hostname.includes('accounts.google.com');

        if (isAccountsPage) {
            const storageCheck = await chrome.storage.local.get(['isRunning', 'rateLimitSavedConfig', 'rateLimitCollectionState']);
            const isExtensionActive = storageCheck.isRunning || storageCheck.rateLimitSavedConfig || storageCheck.rateLimitCollectionState || isCollecting;
            if (!isExtensionActive) { console.log('🔐 On accounts.google.com but extension is not running - skipping automation'); return; }

            const isSignOutLandingPage = window.location.pathname.includes('/signout/') || window.location.pathname.includes('/Logout') || window.location.pathname.includes('/logout') || window.location.href.includes('signout/chrome/landing') || window.location.href.includes('continue=https://aistudio.google.com');
            if (isSignOutLandingPage) { console.log('🔄 Detected sign-out/logout page - redirecting to new_chat'); window.location.href = NEW_CHAT_URL; return; }

            let nextEmailIdx = null;
            if (storageCheck.rateLimitSavedConfig?.nextEmailIndex !== undefined) { nextEmailIdx = storageCheck.rateLimitSavedConfig.nextEmailIndex; console.log(`🔐 Multi-tab rate limit recovery - found nextEmailIndex: ${nextEmailIdx}`); }
            if (nextEmailIdx === null && storageCheck.rateLimitCollectionState?.nextEmailIndex !== undefined) { nextEmailIdx = storageCheck.rateLimitCollectionState.nextEmailIndex; console.log(`🔐 Single-tab rate limit recovery - found nextEmailIndex: ${nextEmailIdx}`); }
            if (nextEmailIdx === null) { const emailCheck = await chrome.storage.local.get(['currentEmailIndex']); if (emailCheck.currentEmailIndex !== undefined) { nextEmailIdx = emailCheck.currentEmailIndex; console.log(`🔐 Fallback: using currentEmailIndex from storage: ${nextEmailIdx}`); } }

            if (nextEmailIdx !== null) { console.log(`🔐 Setting profileIndex to ${nextEmailIdx} for sign-in`); profileIndex = nextEmailIdx; await chrome.storage.local.set({ currentEmailIndex: nextEmailIdx }); }
            else { console.log(`🔐 No saved email index found, using default profileIndex: ${profileIndex}`); }

            console.log('🔐 On accounts.google.com - running account chooser/sign-in logic (extension is active)');
            ensureAccountsChooserUseAnother().catch(() => { });
            ensureLoginAutofill().catch(() => { });
            return;
        }

        if (!isAIStudio) { console.log('Not on AI Studio or accounts page, skipping resume logic'); return; }

        const isErrorPage = await handleErrorPageDetection();
        if (!isErrorPage) {
            await checkForResumeAfterRefresh();
            startErrorPageMonitoring();
            startDriveNudgeMonitor();
            if (!hasTriedInitialUseAnother) { hasTriedInitialUseAnother = true; clickUseAnotherAccountIfVisible().catch(() => { }); }
            ensureAccountsChooserUseAnother().catch(() => { });
        }
    })();
}
