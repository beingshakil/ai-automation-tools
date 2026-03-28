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

                const response = await fetch(chrome.runtime.getURL('data/system_prompts.json'));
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

                // Load custom prompt from data/system_prompt.txt
                try {
                    const customRes = await fetch(chrome.runtime.getURL('data/system_prompt.txt'));
                    if (customRes.ok) {
                        const customText = await customRes.text();
                        if (customText.trim()) {
                            let customTitle = 'Custom Prompt';
                            const lines = customText.split('\n');
                            if (lines[0]?.startsWith('#')) {
                                customTitle = lines[0].replace(/^#+\s*/, '').replace(/[:#]+.*$/, '').trim() || 'Custom Prompt';
                            }
                            library['custom_prompt'] = {
                                title: customTitle,
                                role: 'Custom System Prompt',
                                prompt: customText,
                                isBuiltIn: false,
                                isCustomFile: true
                            };
                            console.log('[GeminiData] Loaded custom prompt from data/system_prompt.txt');
                        }
                    }
                } catch (e) {
                    console.warn('[GeminiData] Could not load custom prompt file:', e);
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

        // Get prompt text by ID (for per-folder prompt assignment)
        async getPromptById(promptId) {
            if (!promptId) return null;

            const library = window.GeminiState.SYSTEM_PROMPTS_LIBRARY;
            if (library[promptId]) {
                return library[promptId].prompt;
            }

            // Fallback: load from storage
            const prompts = await this.loadSystemPrompts();
            if (prompts[promptId]) {
                return prompts[promptId].prompt;
            }

            console.warn('[GeminiData] Prompt not found by ID:', promptId);
            return null;
        },

        // Lifetime usage stats (persist across sessions)
        getDefaultLifetimeStats() {
            return {
                promptsSent: 0,
                foldersCompleted: 0,
                updatedAt: null
            };
        },

        normalizeLifetimeStats(stats) {
            const rawPrompts = Number(stats?.promptsSent);
            const rawFolders = Number(stats?.foldersCompleted);

            return {
                promptsSent: Number.isFinite(rawPrompts) && rawPrompts > 0 ? Math.floor(rawPrompts) : 0,
                foldersCompleted: Number.isFinite(rawFolders) && rawFolders > 0 ? Math.floor(rawFolders) : 0,
                updatedAt: stats?.updatedAt || null
            };
        },

        async getLifetimeStats() {
            const { lifetimeStats } = await chrome.storage.local.get(['lifetimeStats']);
            return this.normalizeLifetimeStats(lifetimeStats || this.getDefaultLifetimeStats());
        },

        async setLifetimeStats(stats, notify = true) {
            const normalized = this.normalizeLifetimeStats(stats);
            normalized.updatedAt = new Date().toISOString();

            await chrome.storage.local.set({ lifetimeStats: normalized });

            if (notify) {
                this.sendMessage({
                    action: 'updateLifetimeStats',
                    stats: normalized
                });
            }

            return normalized;
        },

        async incrementLifetimeStats(increment = {}) {
            const promptsIncrement = Math.max(0, parseInt(increment.promptsSent, 10) || 0);
            const foldersIncrement = Math.max(0, parseInt(increment.foldersCompleted, 10) || 0);

            if (promptsIncrement === 0 && foldersIncrement === 0) {
                return this.getLifetimeStats();
            }

            const current = await this.getLifetimeStats();
            return this.setLifetimeStats({
                promptsSent: current.promptsSent + promptsIncrement,
                foldersCompleted: current.foldersCompleted + foldersIncrement,
                updatedAt: current.updatedAt
            }, true);
        },

        async resetLifetimeStats() {
            return this.setLifetimeStats(this.getDefaultLifetimeStats(), true);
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

        // Save parsed paragraph data to storage
        async saveParagraphData(keyword, parsedParagraph, repetition = 1) {
            try {
                const { cityData = [] } = await chrome.storage.local.get(['cityData']);
                const timestamp = new Date().toISOString();

                // Create entry with preserved structure
                const entry = {
                    type: 'paragraph',
                    inputCountry: keyword,
                    timestamp: timestamp,
                    rowNumber: cityData.length + 1,
                    tabId: 1,
                    repetition: repetition,
                    col1: keyword,
                    col2: parsedParagraph.rawText,
                    headings: JSON.stringify(parsedParagraph.headings),
                    bulletPoints: JSON.stringify(parsedParagraph.bulletPoints),
                    numberedLists: JSON.stringify(parsedParagraph.numberedLists)
                };

                cityData.push(entry);
                await chrome.storage.local.set({ cityData });

                // Notify popup of updated count
                this.sendMessage({
                    action: 'updateStorageCount',
                    count: cityData.length
                });

                console.log(`[GeminiData] Saved paragraph for "${keyword}". Total: ${cityData.length}`);
                return cityData.length;
            } catch (error) {
                console.error('[GeminiData] Error saving paragraph data:', error);
                throw error;
            }
        },

        // Save parsed markdown code data (XML-tagged hadith content) to storage
        async saveMarkdownCodeData(keyword, parsedMarkdownCode, repetition = 1) {
            try {
                const { cityData = [] } = await chrome.storage.local.get(['cityData']);
                const timestamp = new Date().toISOString();

                // Create one entry per hadith found in the code block
                if (parsedMarkdownCode.hadiths && parsedMarkdownCode.hadiths.length > 0) {
                    parsedMarkdownCode.hadiths.forEach((hadithText, index) => {
                        const entry = {
                            type: 'markdown_code',
                            inputCountry: keyword,
                            timestamp: timestamp,
                            rowNumber: cityData.length + 1,
                            tabId: 1,
                            repetition: repetition,
                            col1: keyword,
                            col2: parsedMarkdownCode.ch_title || '',
                            col3: parsedMarkdownCode.sections[0] || '',
                            col4: hadithText,
                            col5: parsedMarkdownCode.notes[index] || '',
                            col6: parsedMarkdownCode.pages[index] || '',
                            ch_title: parsedMarkdownCode.ch_title || '',
                            section: parsedMarkdownCode.sections[0] || '',
                            hadith: hadithText,
                            note: parsedMarkdownCode.notes[index] || '',
                            page: parsedMarkdownCode.pages[index] || ''
                        };
                        cityData.push(entry);
                    });
                } else {
                    // Fallback: save raw text as single entry if no hadiths parsed
                    const entry = {
                        type: 'markdown_code',
                        inputCountry: keyword,
                        timestamp: timestamp,
                        rowNumber: cityData.length + 1,
                        tabId: 1,
                        repetition: repetition,
                        col1: keyword,
                        col2: parsedMarkdownCode.rawText,
                        rawText: parsedMarkdownCode.rawText,
                        ch_title: parsedMarkdownCode.ch_title || '',
                        sections: JSON.stringify(parsedMarkdownCode.sections),
                        section_prefaces: JSON.stringify(parsedMarkdownCode.section_prefaces),
                        hadiths: JSON.stringify(parsedMarkdownCode.hadiths),
                        notes: JSON.stringify(parsedMarkdownCode.notes),
                        pages: JSON.stringify(parsedMarkdownCode.pages)
                    };
                    cityData.push(entry);
                }

                await chrome.storage.local.set({ cityData });

                // Notify popup of updated count
                this.sendMessage({
                    action: 'updateStorageCount',
                    count: cityData.length
                });

                const savedCount = parsedMarkdownCode.hadiths.length || 1;
                console.log(`[GeminiData] Saved ${savedCount} markdown code entries for "${keyword}". Total: ${cityData.length}`);
                return cityData.length;
            } catch (error) {
                console.error('[GeminiData] Error saving markdown code data:', error);
                throw error;
            }
        },

        // Save collection state for resume capability
        async saveCollectionState(options = {}) {
            try {
                const state = window.GeminiState;
                const now = Date.now();
                const resumeWindowMs = Math.max(0, parseInt(options?.resumeWindowMs, 10) || 0);

                const stateToSave = {
                    currentIndex: state.currentIndex,
                    successfullyCollected: state.successfullyCollected,
                    completedKeywords: Array.from(state.completedKeywords),
                    failedKeywords: state.failedKeywords,
                    promptsInCurrentChat: state.promptsInCurrentChat,
                    systemPromptSent: state.systemPromptSent,
                    timestamp: now,
                    // PDF-specific state
                    isPdfMode: state.isPdfMode,
                    pdfFileIndex: state.pdfFileIndex,
                    pdfTotalFiles: state.pdfTotalFiles,
                    pdfCompletedFiles: state.pdfCompletedFiles,
                    // Cooldown state
                    isCooldown: state.isCooldown,
                    cooldownResumeTimestamp: state.cooldownResumeTimestamp
                };

                if (options?.resumeReason) {
                    stateToSave.resumeReason = String(options.resumeReason);
                }

                if (resumeWindowMs > 0) {
                    stateToSave.resumeExpiresAt = now + resumeWindowMs;
                }

                await chrome.storage.local.set({
                    collectionState: stateToSave
                });

                console.log('[GeminiData] Collection state saved:', state.isPdfMode ? 'PDF mode' : 'Keyword mode',
                    state.isPdfMode ? `file ${state.pdfFileIndex}/${state.pdfTotalFiles}` : `index ${state.currentIndex}`);
            } catch (error) {
                console.error('[GeminiData] Error saving state:', error);
            }
        },

        // Load collection state for resume
        async loadCollectionState() {
            try {
                const { collectionState } = await chrome.storage.local.get(['collectionState']);

                if (collectionState) {
                    const now = Date.now();
                    const resumeExpiresAt = Number(collectionState.resumeExpiresAt);
                    if (Number.isFinite(resumeExpiresAt) && resumeExpiresAt > now) {
                        console.log('[GeminiData] Found resumable collection state');
                        return collectionState;
                    }

                    const age = now - (collectionState.timestamp || 0);

                    // Extend age limit during active cooldown (cooldown duration + 5 min buffer)
                    let maxAge = 600000; // default 10 minutes
                    if (collectionState.isCooldown && collectionState.cooldownResumeTimestamp) {
                        const cooldownRemaining = collectionState.cooldownResumeTimestamp - collectionState.timestamp;
                        maxAge = Math.max(maxAge, cooldownRemaining + 300000); // cooldown duration + 5 min
                    }

                    if (age < maxAge) {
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

        // Save cooldown state to storage (persists across popup close/reopen and page refresh)
        async saveCooldownState(resumeTimestamp) {
            await chrome.storage.local.set({
                cooldownState: {
                    active: true,
                    resumeTimestamp: resumeTimestamp,
                    savedAt: Date.now()
                }
            });
            console.log('[GeminiData] Cooldown state saved, resume at:', new Date(resumeTimestamp).toISOString());
        },

        // Load cooldown state (returns null if expired or not set)
        async loadCooldownState() {
            try {
                const { cooldownState } = await chrome.storage.local.get(['cooldownState']);
                if (!cooldownState || !cooldownState.active) return null;

                // Check if cooldown has already expired
                if (Date.now() >= cooldownState.resumeTimestamp) {
                    await this.clearCooldownState();
                    return null;
                }

                return cooldownState;
            } catch (error) {
                console.error('[GeminiData] Error loading cooldown state:', error);
                return null;
            }
        },

        // Clear cooldown state
        async clearCooldownState() {
            await chrome.storage.local.remove(['cooldownState']);
            console.log('[GeminiData] Cooldown state cleared');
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
            await this.resetLifetimeStats();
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

        normalizePdfFileEntry(entry) {
            const fileName = String(entry?.name || '');
            const folderName = String(entry?.folderName || '').trim() || 'Ungrouped';
            const relativePath = String(entry?.relativePath || `${folderName}/${fileName}`).replace(/\\/g, '/');

            return {
                name: fileName,
                size: Number(entry?.size || 0),
                data: entry?.data || '',
                folderName,
                relativePath
            };
        },

        comparePdfFileEntries(a, b) {
            // 1. Sort by top-level folder name alphabetically
            const folderCmp = a.folderName.localeCompare(b.folderName, undefined, { sensitivity: 'base', numeric: true });
            if (folderCmp !== 0) return folderCmp;

            // 2. Sort by subfolder/directory path alphabetically (numeric-aware)
            const aDir = a.relativePath.replace(/\/[^/]*$/, '');
            const bDir = b.relativePath.replace(/\/[^/]*$/, '');
            const dirCmp = aDir.localeCompare(bDir, undefined, { sensitivity: 'base', numeric: true });
            if (dirCmp !== 0) return dirCmp;

            // 3. Sort by filename alphabetically (numeric-aware)
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
        },

        // Load PDF files data from storage
        async loadPdfFiles() {
            const { pdfFilesData } = await chrome.storage.local.get(['pdfFilesData']);
            if (!Array.isArray(pdfFilesData)) return [];

            return pdfFilesData
                .map((entry) => this.normalizePdfFileEntry(entry))
                .sort((a, b) => this.comparePdfFileEntries(a, b));
        },

        // Infer how many PDF files are fully complete from persisted JSON results.
        // A repetition is considered complete only when all blocks for that file/repetition are saved.
        async getCompletedPdfFileCount(repetitionCount = 1) {
            const { pdfFilesData, pdfJsonData } = await chrome.storage.local.get([
                'pdfFilesData',
                'pdfJsonData'
            ]);

            if (!Array.isArray(pdfFilesData) || pdfFilesData.length === 0 || !Array.isArray(pdfJsonData) || pdfJsonData.length === 0) {
                return 0;
            }

            const orderedFiles = pdfFilesData
                .map((entry) => this.normalizePdfFileEntry(entry))
                .sort((a, b) => this.comparePdfFileEntries(a, b));

            const completedRepsByPath = new Map();
            const blockGroups = new Map();

            for (const item of pdfJsonData) {
                const folderName = String(item?.folderName || '').trim() || 'Ungrouped';
                const relativePath = String(item?.relativePath || `${folderName}/${item?.fileName || ''}`).replace(/\\/g, '/');
                const repetition = Math.max(1, parseInt(item?.repetition, 10) || 1);
                const blockIndex = Math.max(1, parseInt(item?.blockIndex, 10) || 1);
                const blockCount = Math.max(1, parseInt(item?.blockCount, 10) || 1);
                const repKey = `${relativePath}__rep_${repetition}`;

                if (!blockGroups.has(repKey)) {
                    blockGroups.set(repKey, {
                        relativePath,
                        blockCount,
                        blocks: new Set()
                    });
                }

                const group = blockGroups.get(repKey);
                group.blockCount = Math.max(group.blockCount, blockCount);
                group.blocks.add(blockIndex);
            }

            for (const group of blockGroups.values()) {
                if (group.blocks.size < group.blockCount) {
                    continue;
                }

                completedRepsByPath.set(
                    group.relativePath,
                    (completedRepsByPath.get(group.relativePath) || 0) + 1
                );
            }

            let completedFiles = 0;
            const requiredRepetitions = Math.max(1, parseInt(repetitionCount, 10) || 1);

            for (const file of orderedFiles) {
                const completedReps = completedRepsByPath.get(file.relativePath) || 0;
                if (completedReps < requiredRepetitions) {
                    break;
                }
                completedFiles++;
            }

            return completedFiles;
        },

        // Save PDF JSON result
        async savePdfJsonResult(fileName, jsonData, repetition, validation, meta = {}) {
            const { pdfJsonData = [] } = await chrome.storage.local.get(['pdfJsonData']);

            const folderName = String(meta.folderName || '').trim() || 'Ungrouped';
            const relativePath = String(meta.relativePath || `${folderName}/${fileName}`).replace(/\\/g, '/');
            const format = String(meta.format || jsonData?.format || 'json');

            pdfJsonData.push({
                format,
                folderName,
                fileName: fileName,
                relativePath,
                repetition: repetition,
                timestamp: new Date().toISOString(),
                data: jsonData,
                blockIndex: meta.blockIndex || 1,
                blockCount: meta.blockCount || 1,
                validation: {
                    valid: validation.valid,
                    hadithCount: validation.hadithCount || 0,
                    chapterCount: validation.chapterCount || 0,
                    sectionCount: validation.sectionCount || 0,
                    errors: validation.errors || [],
                    warnings: validation.warnings || []
                }
            });

            await chrome.storage.local.set({ pdfJsonData });

            // Logical count: one PDF (per repetition) counts as one, even if it has multiple blocks
            const logicalCount = new Set(
                pdfJsonData.map(item => `${item.relativePath || item.fileName || ''}__rep_${item.repetition || 1}`)
            ).size;

            this.sendMessage({
                action: 'pdfJsonDataSaved',
                count: pdfJsonData.length,
                logicalCount
            });

            console.log(
                `[GeminiData] Saved PDF result (${format}) for "${relativePath}" `
                + `(rep ${repetition}, block ${meta.blockIndex || 1}/${meta.blockCount || 1}). Total: ${pdfJsonData.length}`
            );
            return pdfJsonData.length;
        },

        // Update PDF file processing status in popup
        notifyPdfFileStatus(fileIndex, status) {
            this.sendMessage({
                action: 'pdfProcessingUpdate',
                fileIndex: fileIndex,
                fileStatus: status
            });
        },

        // Extract a meaningful filename from JSON data
        extractFilenameFromJson(jsonData) {
            if (!jsonData || typeof jsonData !== 'object') return null;

            // Priority 1: Look for book_name or book_title at top level
            const bookFields = ['book_name', 'bookName', 'book_title', 'bookTitle', 'title', 'name'];
            for (const field of bookFields) {
                if (jsonData[field] && typeof jsonData[field] === 'string') {
                    return this.sanitizeFilename(jsonData[field]);
                }
            }

            // Priority 2: Look for first chapter's title/name
            if (Array.isArray(jsonData.chapters) && jsonData.chapters.length > 0) {
                const chapter = jsonData.chapters[0];
                for (const field of ['title', 'name', 'chapter_name', 'chapterName']) {
                    if (chapter[field] && typeof chapter[field] === 'string') {
                        return this.sanitizeFilename(chapter[field]);
                    }
                }
            }

            // Priority 3: Look for first hadith's book reference
            if (Array.isArray(jsonData.hadiths) && jsonData.hadiths.length > 0) {
                const hadith = jsonData.hadiths[0];
                for (const field of ['book', 'book_name', 'source']) {
                    if (hadith[field] && typeof hadith[field] === 'string') {
                        return this.sanitizeFilename(hadith[field]);
                    }
                }
            }

            return null;
        },

        // Sanitize a string for use as a filename
        sanitizeFilename(name) {
            if (!name) return null;
            // Remove or replace invalid filename characters
            let sanitized = String(name)
                .replace(/[<>:"/\\|?*]/g, '_')  // Replace invalid chars
                .replace(/\s+/g, '_')            // Replace spaces with underscores
                .replace(/_+/g, '_')             // Collapse multiple underscores
                .replace(/^_|_$/g, '')           // Trim leading/trailing underscores
                .substring(0, 100);              // Limit length
            return sanitized || null;
        },

        // Auto-download a single PDF result as JSON file
        async autoDownloadPdfResult(pdfResult) {
            if (!pdfResult || !pdfResult.data) {
                console.warn('[GeminiData] No data to auto-download');
                return false;
            }

            try {
                const format = String(pdfResult.format || pdfResult.data?.format || 'json');
                const normalizedData = format === 'markdown_code'
                    ? {
                        pdfName: String(pdfResult.data?.pdfName || pdfResult.fileName || ''),
                        rawText: typeof pdfResult.data === 'string'
                            ? pdfResult.data
                            : String(pdfResult.data?.rawText || '')
                    }
                    : pdfResult.data;

                // Extract filename from JSON content
                let extractedName = this.extractFilenameFromJson(normalizedData);

                // Fallback to PDF filename (without extension)
                if (!extractedName && pdfResult.fileName) {
                    extractedName = pdfResult.fileName.replace(/\.pdf$/i, '');
                }

                // Final fallback
                if (!extractedName) {
                    extractedName = `pdf_result_${Date.now()}`;
                }

                // Add repetition suffix if applicable
                const repSuffix = pdfResult.repetition > 1 ? `_rep${pdfResult.repetition}` : '';
                const filename = `${extractedName}${repSuffix}.json`;

                // Prepare JSON content
                const jsonContent = JSON.stringify(normalizedData, null, 2);

                // Send data to background script for download (using data URL instead of blob)
                await chrome.runtime.sendMessage({
                    action: 'downloadJsonFile',
                    jsonContent: jsonContent,
                    filename: filename
                });

                console.log(`[GeminiData] Auto-downloaded: ${filename}`);
                return true;
            } catch (error) {
                console.error('[GeminiData] Auto-download error:', error);
                return false;
            }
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
