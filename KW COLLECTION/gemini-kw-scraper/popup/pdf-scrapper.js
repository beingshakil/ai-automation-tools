// Gemini KW Scraper - Popup PDF Scrapper Module
// Handles PDF file selection, storage, and settings for Multi PDF mode

if (typeof window.PopupPdfScrapper === 'undefined') {
    window.PopupPdfScrapper = {
        elements: {},
        pdfFiles: [],
        selectMode: 'folder', // 'folder' or 'files'

        init(elements) {
            this.elements = elements;
            this.setupEventListeners();
            this.setupModeToggle();
            this.setupDragAndDrop();
            this.loadSettings();
            console.log('[PopupPdfScrapper] PDF Scrapper initialized');
        },

        setupModeToggle() {
            const folderBtn = document.getElementById('pdfModeFolder');
            const filesBtn = document.getElementById('pdfModeFiles');
            if (!folderBtn || !filesBtn) return;

            const setMode = (mode) => {
                try {
                    this.selectMode = mode;
                    const oldInput = this.elements.pdfFileInput;
                    if (!oldInput || !oldInput.parentNode) return;

                    // Replace the input entirely — browsers ignore dynamic webkitdirectory toggling
                    const newInput = document.createElement('input');
                    newInput.type = 'file';
                    newInput.id = 'pdfFileInput';
                    newInput.multiple = true;
                    if (mode === 'folder') {
                        newInput.setAttribute('webkitdirectory', '');
                        newInput.setAttribute('directory', '');
                    } else {
                        newInput.setAttribute('accept', '.pdf');
                    }
                    oldInput.parentNode.replaceChild(newInput, oldInput);
                    this.elements.pdfFileInput = newInput;
                    newInput.addEventListener('change', (e) => this.handlePdfFileSelect(e));

                    // Toggle active button
                    if (mode === 'folder') {
                        folderBtn.classList.add('active');
                        filesBtn.classList.remove('active');
                    } else {
                        filesBtn.classList.add('active');
                        folderBtn.classList.remove('active');
                    }

                    // Update hint text only if no files selected
                    const label = document.getElementById('pdfFileInputTitle');
                    const hint = document.getElementById('pdfFileInputHint');
                    const inputLabel = document.getElementById('pdfFileInputLabel');
                    if (!inputLabel || !inputLabel.classList.contains('has-file')) {
                        if (label) label.textContent = mode === 'folder' ? 'Select PDF folders' : 'Select PDF files';
                        if (hint) hint.textContent = mode === 'folder'
                            ? 'Click or drag & drop a folder here'
                            : 'Click or drag & drop PDF files here';
                    }
                    // Switch visible list view
                    this.updatePdfListView();
                } catch (error) {
                    console.error('[PopupPdfScrapper] Error switching mode:', error);
                }
            };

            folderBtn.addEventListener('click', () => setMode('folder'));
            filesBtn.addEventListener('click', () => setMode('files'));
        },

        setupEventListeners() {
            const { pdfFileInput, pdfFileClearBtn, pdfWaitTimeInput,
                    pdfAlwaysSendSystemPrompt, pdfModeEnabled } = this.elements;

            if (pdfFileInput) {
                pdfFileInput.addEventListener('change', (e) => this.handlePdfFileSelect(e));
            }
            if (pdfFileClearBtn) {
                pdfFileClearBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.clearPdfFiles();
                });
            }
            if (pdfWaitTimeInput) {
                pdfWaitTimeInput.addEventListener('change', async (e) => {
                    const val = Math.max(5, Math.min(120, parseInt(e.target.value) || 30));
                    e.target.value = val;
                    await chrome.storage.local.set({ pdfWaitTime: val });
                });
            }
            if (pdfAlwaysSendSystemPrompt) {
                pdfAlwaysSendSystemPrompt.addEventListener('change', async (e) => {
                    await chrome.storage.local.set({ pdfAlwaysSendSystemPrompt: e.target.checked });
                });
            }
            if (pdfModeEnabled) {
                pdfModeEnabled.addEventListener('change', async (e) => {
                    await chrome.storage.local.set({ pdfModeEnabled: e.target.checked });
                    this.updatePdfModeIndicator(e.target.checked);
                    if (window.PopupUI && window.PopupUI.setPdfModeUI) {
                        window.PopupUI.setPdfModeUI(e.target.checked);
                    }
                });
            }
        },

        async loadSettings() {
            const result = await chrome.storage.local.get([
                'pdfWaitTime', 'pdfAlwaysSendSystemPrompt', 'pdfModeEnabled',
                'pdfFilesMeta', 'pdfFoldersMeta', 'progressData'
            ]);

            const { pdfWaitTimeInput, pdfAlwaysSendSystemPrompt, pdfModeEnabled } = this.elements;

            if (pdfWaitTimeInput) pdfWaitTimeInput.value = result.pdfWaitTime || 30;
            if (pdfAlwaysSendSystemPrompt) pdfAlwaysSendSystemPrompt.checked = result.pdfAlwaysSendSystemPrompt !== false;
            if (pdfModeEnabled) pdfModeEnabled.checked = result.pdfModeEnabled || false;

            // Restore PDF file list display
            if (result.pdfFilesMeta && result.pdfFilesMeta.length > 0) {
                await this.displayPdfList(result.pdfFilesMeta);
                const folderCount = Array.isArray(result.pdfFoldersMeta) && result.pdfFoldersMeta.length > 0
                    ? result.pdfFoldersMeta.length
                    : new Set(
                        result.pdfFilesMeta
                            .map((f) => this.normalizeMetaEntry(f).folderName)
                            .filter(Boolean)
                    ).size;
                this.updateSelectionUi(result.pdfFilesMeta.length, folderCount);

                this.restoreProcessedCounter(
                    result.progressData,
                    result.pdfFilesMeta.length,
                    !!result.pdfModeEnabled
                );
            }

            this.updatePdfModeIndicator(result.pdfModeEnabled || false);
            if (window.PopupUI && window.PopupUI.setPdfModeUI) {
                window.PopupUI.setPdfModeUI(result.pdfModeEnabled || false);
            }
        },

        restoreProcessedCounter(progressData, totalFiles, isPdfModeEnabled) {
            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (!statRowsProcessed) return;

            const storedCurrent = Number(progressData?.current);
            const storedTotal = Number(progressData?.total);
            const hasMatchingStoredProgress =
                isPdfModeEnabled &&
                Number.isFinite(storedTotal) &&
                storedTotal > 0 &&
                storedTotal === totalFiles;

            const total = hasMatchingStoredProgress
                ? Math.floor(storedTotal)
                : Math.max(0, Math.floor(Number(totalFiles) || 0));
            const current = hasMatchingStoredProgress && Number.isFinite(storedCurrent)
                ? Math.min(total, Math.max(0, Math.floor(storedCurrent)))
                : 0;

            statRowsProcessed.textContent = `${current}/${total}`;
        },

        async handlePdfFileSelect(e) {
            const files = Array.from(e.target.files);
            if (!files.length) return;

            const isFolder = this.selectMode === 'folder';

            try {
                const pdfFiles = files.filter((file) => /\.pdf$/i.test(file.name));
                if (pdfFiles.length === 0) {
                    alert('No PDF files found in selection.');
                    return;
                }

                if (isFolder) {
                    const filesWithPaths = pdfFiles.map((file) => ({
                        file,
                        relativePath: this.normalizePath(file.webkitRelativePath || file.name)
                    }));
                    await this.processFolderFiles(filesWithPaths);
                } else {
                    await this.processIndividualFiles(pdfFiles);
                }
            } catch (error) {
                console.error('[PopupPdfScrapper] Error handling PDF file selection:', error);
                alert('Error processing PDF files. Please try again.');
            } finally {
                if (this.elements.pdfFileInput) this.elements.pdfFileInput.value = '';
            }
        },

        // --- FOLDER MODE: accepts [{file, relativePath}] ---
        // Always groups by the top-level folder name in the path.
        async processFolderFiles(filesWithPaths) {
            const pdfFiles = filesWithPaths.filter(({ file }) => /\.pdf$/i.test(file.name));
            if (pdfFiles.length === 0) {
                alert('No PDF files found in selection.');
                return;
            }

            const getGroupFolder = ({ relativePath, file }) => {
                const normalizedPath = this.normalizePath(relativePath || file.name);
                const parts = normalizedPath.split('/').filter(Boolean);
                return parts[0] || 'Ungrouped';
            };

            const newFolderNames = Array.from(new Set(
                pdfFiles.map((item) => getGroupFolder(item)).filter(Boolean)
            ));

            if (newFolderNames.length === 0) {
                alert('Could not detect folder names from the selected files.');
                return;
            }

            const storage = await chrome.storage.local.get(['pdfFilesMeta', 'pdfFilesData', 'pdfFoldersMeta']);
            const existingData = Array.isArray(storage.pdfFilesData)
                ? storage.pdfFilesData.map((entry) => this.normalizeDataEntry(entry))
                : [];
            const existingFolderNames = new Set(
                (
                    Array.isArray(storage.pdfFoldersMeta) && storage.pdfFoldersMeta.length > 0
                        ? storage.pdfFoldersMeta
                        : existingData.map((entry) => entry.folderName)
                )
                    .map((name) => String(name || '').toLowerCase())
                    .filter(Boolean)
            );

            const duplicateFolders = newFolderNames.filter((folderName) =>
                existingFolderNames.has(folderName.toLowerCase())
            );

            if (duplicateFolders.length > 0) {
                alert(`Folder already added: ${duplicateFolders.join(', ')}`);
                return;
            }

            const newData = [];
            for (const { file, relativePath } of pdfFiles) {
                const folderName = getGroupFolder({ file, relativePath });
                const normalizedRelPath = this.normalizePath(relativePath || `${folderName}/${file.name}`);
                const base64 = await this.toBase64(file);
                newData.push({
                    name: file.name,
                    size: file.size,
                    data: base64,
                    folderName,
                    relativePath: normalizedRelPath
                });
            }

            const mergedData = [...existingData, ...newData]
                .map((entry) => this.normalizeDataEntry(entry))
                .sort((a, b) => this.comparePdfEntries(a, b));

            const pdfFilesMeta = mergedData.map((entry) => ({
                name: entry.name,
                size: entry.size,
                folderName: entry.folderName,
                relativePath: entry.relativePath
            }));

            const pdfFoldersMeta = Array.from(new Set(mergedData.map((entry) => entry.folderName)))
                .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));

            await chrome.storage.local.set({
                pdfFilesMeta,
                pdfFilesData: mergedData,
                pdfFilesCount: mergedData.length,
                pdfFoldersMeta,
                pdfFoldersCount: pdfFoldersMeta.length
            });

            await this.assignPromptsForNewFolders(newFolderNames);
            await this.displayPdfList(pdfFilesMeta);
            this.updateSelectionUi(pdfFilesMeta.length, pdfFoldersMeta.length);

            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) statRowsProcessed.textContent = `0/${pdfFilesMeta.length}`;

            console.log(`[PopupPdfScrapper] Stored ${newData.length} PDF files from ${newFolderNames.length} folder(s). Total: ${mergedData.length}`);
        },

        // --- FILES MODE: accepts File[] ---
        async processIndividualFiles(pdfFiles) {
            const storage = await chrome.storage.local.get(['pdfFilesMeta', 'pdfFilesData', 'pdfFoldersMeta']);
            const existingData = Array.isArray(storage.pdfFilesData)
                ? storage.pdfFilesData.map((entry) => this.normalizeDataEntry(entry))
                : [];
            const existingNames = new Set(existingData.map((e) => e.name.toLowerCase()));

            const newData = [];
            for (const file of pdfFiles) {
                if (existingNames.has(file.name.toLowerCase())) continue;
                const base64 = await this.toBase64(file);
                newData.push({
                    name: file.name,
                    size: file.size,
                    data: base64,
                    folderName: 'Ungrouped',
                    relativePath: `Ungrouped/${file.name}`
                });
            }

            if (newData.length === 0) {
                alert('All selected files are already added.');
                return;
            }

            const mergedData = [...existingData, ...newData]
                .map((entry) => this.normalizeDataEntry(entry))
                .sort((a, b) => this.comparePdfEntries(a, b));

            const pdfFilesMeta = mergedData.map((entry) => ({
                name: entry.name,
                size: entry.size,
                folderName: entry.folderName,
                relativePath: entry.relativePath
            }));

            const pdfFoldersMeta = Array.from(new Set(mergedData.map((entry) => entry.folderName)))
                .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));

            await chrome.storage.local.set({
                pdfFilesMeta,
                pdfFilesData: mergedData,
                pdfFilesCount: mergedData.length,
                pdfFoldersMeta,
                pdfFoldersCount: pdfFoldersMeta.length
            });

            const newFolderNames = Array.from(new Set(newData.map((d) => d.folderName)));
            await this.assignPromptsForNewFolders(newFolderNames);
            await this.displayPdfList(pdfFilesMeta);
            this.updateSelectionUi(pdfFilesMeta.length, pdfFoldersMeta.length);

            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) statRowsProcessed.textContent = `0/${pdfFilesMeta.length}`;

            console.log(`[PopupPdfScrapper] Stored ${newData.length} individual PDF files. Total: ${mergedData.length}`);
        },

        // --- DRAG AND DROP ---
        setupDragAndDrop() {
            const dropZone = document.getElementById('pdfFileInputLabel');
            if (!dropZone) return;

            ['dragenter', 'dragover'].forEach((eventName) => {
                dropZone.addEventListener(eventName, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dropZone.classList.add('drag-over');
                });
            });

            ['dragleave', 'dragend'].forEach((eventName) => {
                dropZone.addEventListener(eventName, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dropZone.classList.remove('drag-over');
                });
            });

            dropZone.addEventListener('drop', (e) => {
                e.preventDefault();
                e.stopPropagation();
                dropZone.classList.remove('drag-over');
                this.handleDrop(e).catch((err) => {
                    console.error('[PopupPdfScrapper] Drop error:', err);
                    alert('Error processing dropped files. Please try again.');
                });
            });
        },

        async handleDrop(e) {
            const items = Array.from(e.dataTransfer.items || []);
            if (items.length === 0) return;

            if (this.selectMode === 'folder') {
                // Use FileSystem API to traverse dropped directories recursively
                const entries = items.map((item) => item.webkitGetAsEntry()).filter(Boolean);
                const filesWithPaths = [];
                for (const entry of entries) {
                    await this.collectFilesFromEntry(entry, filesWithPaths);
                }
                if (filesWithPaths.length === 0) {
                    alert('No PDF files found in dropped folder(s).');
                    return;
                }
                await this.processFolderFiles(filesWithPaths);
            } else {
                // Files mode: read directly from dataTransfer.files
                const files = Array.from(e.dataTransfer.files || []).filter((f) => /\.pdf$/i.test(f.name));
                if (files.length === 0) {
                    alert('No PDF files found. Please drop PDF files.');
                    return;
                }
                await this.processIndividualFiles(files);
            }
        },

        // Recursively collect all PDF files from a FileSystemEntry
        collectFilesFromEntry(entry, results) {
            return new Promise((resolve) => {
                if (entry.isFile) {
                    if (/\.pdf$/i.test(entry.name)) {
                        entry.file((file) => {
                            // entry.fullPath = "/folderName/sub/file.pdf" → strip leading slash
                            results.push({ file, relativePath: entry.fullPath.replace(/^\//, '') });
                            resolve();
                        }, () => resolve());
                    } else {
                        resolve();
                    }
                } else if (entry.isDirectory) {
                    const reader = entry.createReader();
                    const readBatch = () => {
                        reader.readEntries(async (childEntries) => {
                            if (childEntries.length === 0) { resolve(); return; }
                            for (const childEntry of childEntries) {
                                await this.collectFilesFromEntry(childEntry, results);
                            }
                            readBatch(); // browsers cap at 100 entries per batch
                        }, () => resolve());
                    };
                    readBatch();
                } else {
                    resolve();
                }
            });
        },

        async displayPdfList(filesMeta) {
            // If called without args (e.g. from prompt refresh), load from storage
            if (!filesMeta) {
                const stored = await chrome.storage.local.get(['pdfFilesMeta']);
                filesMeta = stored.pdfFilesMeta;
            }

            const folderListEl = document.getElementById('pdfFolderList');
            const fileListEl = document.getElementById('pdfFileList');
            if (!folderListEl || !fileListEl) return;

            const sortedFiles = (Array.isArray(filesMeta) ? filesMeta : [])
                .map((entry) => this.normalizeMetaEntry(entry))
                .sort((a, b) => this.comparePdfEntries(a, b));

            if (sortedFiles.length === 0) {
                folderListEl.style.display = 'none';
                folderListEl.innerHTML = '';
                fileListEl.style.display = 'none';
                fileListEl.innerHTML = '';
                return;
            }

            // Group files by folder
            const folderGroups = new Map();
            sortedFiles.forEach((f, i) => {
                const folder = f.folderName || 'Ungrouped';
                if (!folderGroups.has(folder)) {
                    folderGroups.set(folder, []);
                }
                folderGroups.get(folder).push({ ...f, globalIndex: i });
            });

            // Get prompt options and saved assignments
            const promptOptions = this.getPromptOptions();
            const { pdfFolderPrompts } = await chrome.storage.local.get(['pdfFolderPrompts']);
            const folderPrompts = pdfFolderPrompts || {};

            // --- Folder View: card-style folders with inline prompt dropdowns + nested files ---
            let folderHtml = '';
            folderGroups.forEach((files, folderName) => {
                const assignedPromptId = folderPrompts[folderName] || '';
                const isUnassigned = !assignedPromptId;
                const headerClass = isUnassigned ? 'folder-prompt-unassigned' : '';
                const selectClass = isUnassigned ? 'unassigned' : '';

                // Build nested file items
                let nestedFilesHtml = '';
                files.forEach((f) => {
                    const subPath = f.relativePath ? f.relativePath.replace(/^[^/]+\//, '') : f.name;
                    const displayName = subPath.replace(/\.pdf$/i, '');
                    nestedFilesHtml += `<div class="pdf-file-item" data-index="${f.globalIndex}">
                        <svg class="pdf-file-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                        <span class="pdf-file-name" title="${this.escapeHtml(f.relativePath || f.name)}">${this.escapeHtml(displayName)}</span>
                        <span class="pdf-file-size">${(f.size / 1024).toFixed(0)} KB</span>
                        <span class="pdf-file-status pending" id="pdfStatus_${f.globalIndex}"></span>
                    </div>`;
                });

                folderHtml += `<div class="pdf-folder-item">
                    <div class="pdf-folder-header ${headerClass}">
                        <svg class="pdf-folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                        <span class="pdf-folder-name">${this.escapeHtml(folderName)}</span>
                        <span class="pdf-folder-count">(${files.length} PDFs)</span>
                        <div class="pdf-folder-prompt">
                            <select class="pdf-folder-prompt-select ${selectClass}" data-folder="${this.escapeHtml(folderName)}">
                                <option value="">Select prompt...</option>
                                ${promptOptions.map(opt =>
                                    `<option value="${this.escapeHtml(opt.id)}" ${opt.id === assignedPromptId ? 'selected' : ''}>${this.escapeHtml(opt.title)}</option>`
                                ).join('')}
                            </select>
                        </div>
                        <svg class="pdf-folder-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                    </div>
                    <div class="pdf-folder-files">${nestedFilesHtml}</div>
                </div>`;
            });
            folderListEl.innerHTML = folderHtml;

            // Attach expand/collapse on folder header click
            folderListEl.querySelectorAll('.pdf-folder-header').forEach((header) => {
                header.addEventListener('click', (e) => {
                    // Don't toggle when clicking the prompt dropdown
                    if (e.target.closest('.pdf-folder-prompt')) return;
                    const item = header.closest('.pdf-folder-item');
                    if (item) item.classList.toggle('open');
                });
            });

            // Attach change listeners to prompt dropdowns
            folderListEl.querySelectorAll('.pdf-folder-prompt-select').forEach((select) => {
                select.addEventListener('change', async (e) => {
                    const folder = e.target.dataset.folder;
                    const promptId = e.target.value || null;
                    await this.handleFolderPromptChange(folder, promptId);

                    const header = e.target.closest('.pdf-folder-header');
                    if (header) {
                        if (promptId) {
                            header.classList.remove('folder-prompt-unassigned');
                            e.target.classList.remove('unassigned');
                        } else {
                            header.classList.add('folder-prompt-unassigned');
                            e.target.classList.add('unassigned');
                        }
                    }
                });
            });

            // --- File View: all individual files grouped by folder ---
            let fileHtml = '';
            folderGroups.forEach((files, folderName) => {
                fileHtml += `<div class="pdf-file-group-header">${this.escapeHtml(folderName)}</div>`;
                files.forEach((f) => {
                    const subPath = f.relativePath ? f.relativePath.replace(/^[^/]+\//, '') : f.name;
                    const displayName = subPath.replace(/\.pdf$/i, '');
                    fileHtml += `<div class="pdf-file-item" data-index="${f.globalIndex}">
                        <span class="pdf-file-name" title="${this.escapeHtml(f.relativePath || f.name)}">${this.escapeHtml(displayName)}</span>
                        <span class="pdf-file-size">${(f.size / 1024).toFixed(0)} KB</span>
                        <span class="pdf-file-status pending" id="pdfStatus_${f.globalIndex}"></span>
                    </div>`;
                });
            });
            fileListEl.innerHTML = fileHtml;

            // Show the correct view based on active tab
            this.updatePdfListView();
        },

        // Show folder or file list based on active tab
        updatePdfListView() {
            const folderListEl = document.getElementById('pdfFolderList');
            const fileListEl = document.getElementById('pdfFileList');
            if (!folderListEl || !fileListEl) return;

            const hasContent = folderListEl.innerHTML || fileListEl.innerHTML;
            if (!hasContent) {
                folderListEl.style.display = 'none';
                fileListEl.style.display = 'none';
                return;
            }

            if (this.selectMode === 'folder') {
                folderListEl.style.display = 'flex';
                fileListEl.style.display = 'none';
            } else {
                folderListEl.style.display = 'none';
                fileListEl.style.display = 'flex';
            }
        },

        async clearPdfFiles() {
            await chrome.storage.local.remove([
                'pdfFilesMeta', 'pdfFilesData', 'pdfFilesCount', 'pdfJsonData',
                'pdfFoldersMeta', 'pdfFoldersCount', 'pdfFolderPrompts'
            ]);
            const folderListEl = document.getElementById('pdfFolderList');
            if (folderListEl) { folderListEl.style.display = 'none'; folderListEl.innerHTML = ''; }
            const listEl = document.getElementById('pdfFileList');
            if (listEl) { listEl.style.display = 'none'; listEl.innerHTML = ''; }

            const label = document.getElementById('pdfFileInputTitle');
            const hint = document.getElementById('pdfFileInputHint');
            const inputLabel = document.getElementById('pdfFileInputLabel');
            if (this.selectMode === 'folder') {
                if (label) label.textContent = 'Select PDF folders';
                if (hint) hint.textContent = 'Click or drag & drop a folder here';
            } else {
                if (label) label.textContent = 'Select PDF files';
                if (hint) hint.textContent = 'Click or drag & drop PDF files here';
            }
            if (inputLabel) inputLabel.classList.remove('has-file');

            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) statRowsProcessed.textContent = '0/0';
            if (window.PopupUI && window.PopupUI.updateStorageCount) {
                window.PopupUI.updateStorageCount(0);
            }

            if (this.elements.pdfFileInput) this.elements.pdfFileInput.value = '';
        },

        updateSelectionUi(pdfCount, folderCount) {
            const label = document.getElementById('pdfFileInputTitle');
            const hint = document.getElementById('pdfFileInputHint');
            const inputLabel = document.getElementById('pdfFileInputLabel');

            if (label) {
                label.textContent = `${folderCount} folder${folderCount > 1 ? 's' : ''}, ${pdfCount} PDF${pdfCount > 1 ? 's' : ''} selected`;
            }
            if (hint) {
                hint.textContent = 'Click or drag & drop to add more';
            }
            if (inputLabel) inputLabel.classList.add('has-file');
        },

        normalizePath(path) {
            return String(path || '').replace(/\\/g, '/');
        },

        getFolderNameFromFile(file) {
            const normalizedPath = this.normalizePath(file.webkitRelativePath || '');
            const parts = normalizedPath.split('/').filter(Boolean);
            if (parts.length > 0) return parts[0];
            return 'Ungrouped';
        },

        getRelativePathForFile(file, folderName) {
            const normalizedPath = this.normalizePath(file.webkitRelativePath || '');
            if (normalizedPath) return normalizedPath;
            return `${folderName}/${file.name}`;
        },

        normalizeMetaEntry(entry) {
            const fileName = String(entry?.name || '');
            const folderName = String(entry?.folderName || '').trim() || 'Ungrouped';
            const relativePath = this.normalizePath(entry?.relativePath || `${folderName}/${fileName}`);

            return {
                name: fileName,
                size: Number(entry?.size || 0),
                folderName,
                relativePath
            };
        },

        normalizeDataEntry(entry) {
            const normalizedMeta = this.normalizeMetaEntry(entry);
            return {
                ...normalizedMeta,
                data: entry?.data || ''
            };
        },

        comparePdfEntries(a, b) {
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

        async toBase64(file) {
            const arrayBuffer = await file.arrayBuffer();
            const bytes = new Uint8Array(arrayBuffer);
            let binary = '';
            for (let i = 0; i < bytes.length; i++) {
                binary += String.fromCharCode(bytes[i]);
            }
            return btoa(binary);
        },

        escapeHtml(value) {
            return String(value || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        },

        updatePdfModeIndicator(enabled) {
            let indicator = document.getElementById('pdfModeIndicator');
            if (enabled) {
                if (!indicator) {
                    indicator = document.createElement('div');
                    indicator.id = 'pdfModeIndicator';
                    indicator.className = 'pdf-mode-indicator';
                    indicator.innerHTML = `
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <polyline points="14 2 14 8 20 8"/>
                        </svg>
                        PDF Mode Active
                    `;
                    const statusSection = document.querySelector('.status-section');
                    if (statusSection) statusSection.parentNode.insertBefore(indicator, statusSection);
                }
            } else {
                if (indicator) indicator.remove();
            }
        },

        // Get all available prompts as { id, title } array
        getPromptOptions() {
            const library = window.PopupPromptManager?.systemPromptsLibrary || {};
            return Object.entries(library).map(([id, prompt]) => ({
                id,
                title: prompt.title || id
            }));
        },

        // Auto-match a folder name to a prompt by partial/exact match
        autoMatchPromptForFolder(folderName) {
            const options = this.getPromptOptions();
            if (options.length === 0) return null;

            const normalizedFolder = folderName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
            if (!normalizedFolder) return null;

            for (const opt of options) {
                const normalizedTitle = opt.title.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
                if (normalizedFolder.includes(normalizedTitle) || normalizedTitle.includes(normalizedFolder)) {
                    return opt.id;
                }
            }
            return null;
        },

        // Auto-match prompts for new folders, merge with existing assignments
        async assignPromptsForNewFolders(newFolderNames) {
            const { pdfFolderPrompts: existing } = await chrome.storage.local.get(['pdfFolderPrompts']);
            const folderPrompts = existing || {};

            for (const folder of newFolderNames) {
                if (!folderPrompts[folder]) {
                    folderPrompts[folder] = this.autoMatchPromptForFolder(folder);
                }
            }

            await chrome.storage.local.set({ pdfFolderPrompts: folderPrompts });
            return folderPrompts;
        },

        // Handle folder prompt dropdown change
        async handleFolderPromptChange(folderName, promptId) {
            const { pdfFolderPrompts: existing } = await chrome.storage.local.get(['pdfFolderPrompts']);
            const folderPrompts = existing || {};
            folderPrompts[folderName] = promptId || null;
            await chrome.storage.local.set({ pdfFolderPrompts: folderPrompts });
        },

        async isPdfMode() {
            const { pdfModeEnabled } = await chrome.storage.local.get(['pdfModeEnabled']);
            return pdfModeEnabled || false;
        }
    };

    console.log('[PopupPdfScrapper] Module loaded');
}
