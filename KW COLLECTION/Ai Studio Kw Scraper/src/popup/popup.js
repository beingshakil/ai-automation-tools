document.addEventListener('DOMContentLoaded', async function () {
    // Display version from manifest (use version_name if available for full date info)
    const versionDisplay = document.getElementById('versionDisplay');
    if (versionDisplay) {
        const manifest = chrome.runtime.getManifest();
        versionDisplay.textContent = manifest.version_name || `v${manifest.version}`;
    }

    const runBtn = document.getElementById('runBtn');
    const stopBtn = document.getElementById('stopBtn');
    const downloadBtn = document.getElementById('downloadBtn');
    const clearBtn = document.getElementById('clearBtn');
    const resetBtn = document.getElementById('resetBtn');
    const status = document.getElementById('status');
    const progressBar = document.getElementById('progressBar');
    const progress = document.getElementById('progress');
    const storageCount = document.getElementById('storageCount');
    const repetitionInput = document.getElementById('repetitionCount');
    const promptsPerChatInput = document.getElementById('promptsPerChat');
    const autoCopyResponseCheckbox = document.getElementById('autoCopyResponse');
    const keywordBatchInput = document.getElementById('keywordBatchSize');
    const excelFileInput = document.getElementById('excelFileInput');
    const fileStatus = document.getElementById('fileStatus');
    const autoRefreshCheckbox = document.getElementById('autoRefreshEnabled');
    const refreshIntervalInput = document.getElementById('refreshIntervalSeconds');
    const autoRefreshContainer = document.getElementById('autoRefreshContainer');
    const refreshCountdownDiv = document.getElementById('refreshCountdown');
    const autoDownloadOnCompleteCheckbox = document.getElementById('autoDownloadOnComplete');
    const retryInvalidFormatCheckbox = document.getElementById('retryInvalidFormat');
    const includeHeaderNamesCheckbox = document.getElementById('includeHeaderNames');
    const countdownTimerSpan = document.getElementById('countdownTimer');
    const modelCheckboxList = document.getElementById('modelCheckboxList');

    // Media Input elements
    const mediaInputEnabledCheckbox = document.getElementById('mediaInputEnabled');
    const mediaFileInput = document.getElementById('mediaFileInput');
    const mediaLibrarySelect = document.getElementById('mediaLibrarySelect');
    const deleteSelectedMediaBtn = document.getElementById('deleteSelectedMediaBtn');
    const clearMediaLibraryBtn = document.getElementById('clearMediaLibraryBtn');
    const mediaFileInputTitle = document.getElementById('mediaFileInputTitle');
    const mediaFileInputHint = document.getElementById('mediaFileInputHint');

    // Helper function to set status with appropriate color indicator
    function setStatus(text, state = 'ready') {
        if (!status) return;
        status.textContent = text;
        // Remove all state classes
        status.classList.remove('ready', 'running', 'error', 'paused', 'complete');
        // Add the appropriate state class
        if (state) {
            status.classList.add(state);
        }
    }

    // ========== Media Library Helper Functions ==========

    // Generate unique ID for media items
    function generateMediaId() {
        return 'media_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    // Convert file to base64
    async function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                // Extract base64 data from data URL
                const base64 = reader.result.split(',')[1];
                resolve(base64);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    // Format file size for display
    function formatFileSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    // Truncate text for preview display (e.g., status area)
    function truncatePreview(text, maxLength = 200) {
        if (!text || text.length <= maxLength) return text;
        return text.substring(0, maxLength) + '...';
    }

    // ========== Column Selection Helper Functions ==========

    // Render column checkboxes based on parsed headers
    async function renderColumnCheckboxes() {
        const container = document.getElementById('columnSelectionContainer');
        const checkboxList = document.getElementById('columnCheckboxes');
        const selectAllBtn = document.getElementById('selectAllColumnsBtn');

        if (!container || !checkboxList) return;

        const { fileColumnHeaders = [], selectedColumns = [] } =
            await chrome.storage.local.get(['fileColumnHeaders', 'selectedColumns']);

        if (fileColumnHeaders.length === 0) {
            container.style.display = 'none';
            return;
        }

        container.style.display = 'block';
        checkboxList.innerHTML = '';

        fileColumnHeaders.forEach((header, index) => {
            const item = document.createElement('label');
            item.className = 'column-checkbox-item';
            if (selectedColumns.includes(index)) {
                item.classList.add('selected');
            }

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = index;
            checkbox.checked = selectedColumns.includes(index);
            checkbox.addEventListener('change', handleColumnToggle);

            const nameSpan = document.createElement('span');
            nameSpan.className = 'column-name';
            nameSpan.textContent = header;
            nameSpan.title = header; // Show full name on hover

            const indexSpan = document.createElement('span');
            indexSpan.className = 'column-index';
            indexSpan.textContent = `#${index + 1}`;

            item.appendChild(checkbox);
            item.appendChild(nameSpan);
            item.appendChild(indexSpan);
            checkboxList.appendChild(item);
        });

        // Update Select All button text
        if (selectAllBtn) {
            const allSelected = selectedColumns.length === fileColumnHeaders.length && fileColumnHeaders.length > 0;
            selectAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
        }
    }

    // Handle column checkbox toggle
    async function handleColumnToggle(e) {
        const { selectedColumns = [], fileColumnHeaders = [] } =
            await chrome.storage.local.get(['selectedColumns', 'fileColumnHeaders']);

        const index = parseInt(e.target.value);
        const item = e.target.closest('.column-checkbox-item');

        let newSelection;
        if (e.target.checked) {
            newSelection = [...selectedColumns, index].sort((a, b) => a - b);
            item?.classList.add('selected');
        } else {
            newSelection = selectedColumns.filter(i => i !== index);
            item?.classList.remove('selected');
        }

        await chrome.storage.local.set({ selectedColumns: newSelection });
        console.log(`Selected columns updated:`, newSelection.map(i => fileColumnHeaders[i]));

        // Update Select All button text
        const selectAllBtn = document.getElementById('selectAllColumnsBtn');
        if (selectAllBtn) {
            const allSelected = newSelection.length === fileColumnHeaders.length && fileColumnHeaders.length > 0;
            selectAllBtn.textContent = allSelected ? 'Deselect All' : 'Select All';
        }
    }

    // Load local media files from /media/index.json
    async function loadLocalMediaFiles() {
        try {
            const indexUrl = chrome.runtime.getURL('media/index.json');
            const response = await fetch(indexUrl);
            if (!response.ok) {
                console.warn('Could not load media/index.json:', response.status);
                return [];
            }
            const data = await response.json();
            // Add source type and generate IDs for local files
            return (data.files || []).map(file => ({
                id: `local:${file.name}`,
                name: file.name,
                label: file.label || file.name,
                mimeType: file.mimeType,
                source: 'local',
                url: chrome.runtime.getURL(`media/${file.name}`)
            }));
        } catch (error) {
            console.warn('Error loading local media files:', error);
            return [];
        }
    }

    // Refresh media library dropdown (combines local + uploaded media)
    async function refreshMediaLibrary() {
        if (!mediaLibrarySelect) return;

        // Load both sources
        const [localMedia, storageData] = await Promise.all([
            loadLocalMediaFiles(),
            chrome.storage.local.get(['mediaLibrary', 'selectedMediaId'])
        ]);

        const uploadedMedia = storageData.mediaLibrary || [];
        const selectedMediaId = storageData.selectedMediaId || null;

        // Clear existing options (except first "no selection" option)
        while (mediaLibrarySelect.options.length > 1) {
            mediaLibrarySelect.remove(1);
        }

        // Add local media files (from /media folder)
        if (localMedia.length > 0) {
            const localGroup = document.createElement('optgroup');
            localGroup.label = '📁 Local Media (extension folder)';
            localMedia.forEach(item => {
                const option = document.createElement('option');
                option.value = item.id;
                option.textContent = item.label;
                if (item.id === selectedMediaId) {
                    option.selected = true;
                }
                localGroup.appendChild(option);
            });
            mediaLibrarySelect.appendChild(localGroup);
        }

        // Add uploaded media files (from chrome.storage)
        if (uploadedMedia.length > 0) {
            const uploadedGroup = document.createElement('optgroup');
            uploadedGroup.label = '📤 Uploaded Media';
            uploadedMedia.forEach(item => {
                const option = document.createElement('option');
                option.value = item.id;
                option.textContent = `${item.name} (${formatFileSize(item.size)})`;
                if (item.id === selectedMediaId) {
                    option.selected = true;
                }
                uploadedGroup.appendChild(option);
            });
            mediaLibrarySelect.appendChild(uploadedGroup);
        }

        // Update delete button state (only enabled for uploaded media)
        if (deleteSelectedMediaBtn) {
            const isUploadedMedia = selectedMediaId && !selectedMediaId.startsWith('local:');
            deleteSelectedMediaBtn.disabled = !isUploadedMedia;
        }
    }

    // ========== End Media Library Helper Functions ==========

    let isRunning = false;
    let countdownInterval = null;
    let selectedModelsOrder = []; // Track order of selection

    // FIX: Cleanup intervals when popup closes to prevent memory leaks
    window.addEventListener('beforeunload', () => {
        if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
        }
    });

    // Tab Navigation
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    // Load saved tab state
    chrome.storage.local.get(['activeTab'], (result) => {
        const activeTab = result.activeTab || 'processing';
        switchTab(activeTab);
    });

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tab;
            switchTab(tabId);
            chrome.storage.local.set({ activeTab: tabId });
        });
    });

    function switchTab(tabId) {
        tabBtns.forEach(b => b.classList.remove('active'));
        tabContents.forEach(c => c.classList.remove('active'));

        const activeBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
        const activeContent = document.getElementById(`tab-${tabId}`);

        if (activeBtn) activeBtn.classList.add('active');
        if (activeContent) activeContent.classList.add('active');
    }

    // Config Card Accordion Functionality (only one card open at a time)
    const configCardHeaders = document.querySelectorAll('.config-card-header');

    // Load saved open card index (default: all collapsed)
    chrome.storage.local.get(['openCardIndex'], (result) => {
        const openIndex = result.openCardIndex;
        if (openIndex !== undefined && openIndex !== null && configCardHeaders[openIndex]) {
            const header = configCardHeaders[openIndex];
            const body = header.nextElementSibling;
            header.setAttribute('data-collapsed', 'false');
            body.classList.remove('collapsed');
        }
    });

    configCardHeaders.forEach((header, index) => {
        header.addEventListener('click', () => {
            const isCollapsed = header.getAttribute('data-collapsed') === 'true';
            const body = header.nextElementSibling;

            // Close all other cards first (accordion behavior)
            configCardHeaders.forEach((otherHeader, otherIndex) => {
                if (otherIndex !== index) {
                    otherHeader.setAttribute('data-collapsed', 'true');
                    otherHeader.nextElementSibling.classList.add('collapsed');
                }
            });

            if (isCollapsed) {
                // Open this card
                header.setAttribute('data-collapsed', 'false');
                body.classList.remove('collapsed');
                chrome.storage.local.set({ openCardIndex: index });
            } else {
                // Close this card
                header.setAttribute('data-collapsed', 'true');
                body.classList.add('collapsed');
                chrome.storage.local.set({ openCardIndex: null });
            }
        });
    });

    // Initialize stop button as disabled
    if (stopBtn) {
        stopBtn.disabled = true;
    }

    // Initialize model checkbox list
    if (modelCheckboxList) {
        const modelCheckboxes = modelCheckboxList.querySelectorAll('input[type="checkbox"]');

        // Function to update selected models and save to storage
        async function updateSelectedModels() {
            const checkedBoxes = modelCheckboxList.querySelectorAll('input[type="checkbox"]:checked');
            const newSelected = Array.from(checkedBoxes).map(cb => cb.value);

            // Update order: keep existing order for still-selected models, append new ones
            selectedModelsOrder = selectedModelsOrder.filter(m => newSelected.includes(m));
            newSelected.forEach(m => {
                if (!selectedModelsOrder.includes(m)) {
                    selectedModelsOrder.push(m);
                }
            });

            // Update visual order badges
            updateModelOrderBadges();

            // Save to storage (use first model as primary for backward compatibility)
            await chrome.storage.local.set({
                selectedModels: selectedModelsOrder,
                selectedModel: selectedModelsOrder[0] || 'gemini-2.5-pro' // backward compatibility
            });
            console.log('Models selected (in order):', selectedModelsOrder);
        }

        // Function to update visual order badges on checkboxes
        function updateModelOrderBadges() {
            modelCheckboxes.forEach(cb => {
                const item = cb.closest('.model-checkbox-item');
                // Remove existing order badge
                const existingBadge = item.querySelector('.order-badge');
                if (existingBadge) existingBadge.remove();

                const orderIndex = selectedModelsOrder.indexOf(cb.value);
                if (orderIndex !== -1) {
                    item.classList.add('selected');
                    // Add order badge
                    const badge = document.createElement('span');
                    badge.className = 'order-badge';
                    badge.textContent = orderIndex + 1;
                    item.insertBefore(badge, cb);
                } else {
                    item.classList.remove('selected');
                }
            });
        }

        // Add change listeners to all checkboxes
        modelCheckboxes.forEach(cb => {
            cb.addEventListener('change', updateSelectedModels);
        });

        // Load saved model selections
        chrome.storage.local.get(['selectedModels', 'selectedModel'], (result) => {
            let savedModels = result.selectedModels;

            // Backward compatibility: if no selectedModels but has selectedModel
            if (!savedModels && result.selectedModel) {
                savedModels = [result.selectedModel];
            }

            // Default to gemini-2.5-pro if nothing saved
            if (!savedModels || savedModels.length === 0) {
                savedModels = ['gemini-2.5-pro'];
            }

            selectedModelsOrder = savedModels;

            // Check the saved models
            modelCheckboxes.forEach(cb => {
                cb.checked = savedModels.includes(cb.value);
            });

            // Update visual order badges
            updateModelOrderBadges();
        });
    }

    // Test mode for model switching with custom prompt count
    const testModelSwitchCheckbox = document.getElementById('testModelSwitchEnabled');
    const testModelSwitchCountInput = document.getElementById('testModelSwitchCount');

    if (testModelSwitchCheckbox && testModelSwitchCountInput) {
        // Load saved state
        chrome.storage.local.get(['testModelSwitchEnabled', 'testModelSwitchCount'], (result) => {
            testModelSwitchCheckbox.checked = result.testModelSwitchEnabled || false;
            testModelSwitchCountInput.value = result.testModelSwitchCount || 1;
            testModelSwitchCountInput.disabled = !testModelSwitchCheckbox.checked;
        });

        // Save checkbox state on change
        testModelSwitchCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            testModelSwitchCountInput.disabled = !enabled;
            await chrome.storage.local.set({ testModelSwitchEnabled: enabled });
            console.log('Test model switch enabled:', enabled);
        });

        // Save count on change
        testModelSwitchCountInput.addEventListener('change', async (e) => {
            const count = Math.max(1, Math.min(100, parseInt(e.target.value) || 1));
            testModelSwitchCountInput.value = count;
            await chrome.storage.local.set({ testModelSwitchCount: count });
            console.log('Test model switch after prompts:', count);
        });
    }

    // Helper function to get selected prompt value
    function getSelectedPromptValue() {
        const selected = document.querySelector('input[name="promptSelect"]:checked');
        return selected ? selected.value : 'iftar_sehri_ultra_high_volume';
    }

    // Helper function to set selected prompt by value
    function setSelectedPromptValue(value) {
        const radio = document.querySelector(`input[name="promptSelect"][value="${value}"]`);
        if (radio) {
            radio.checked = true;
        }
    }

    // Save prompt selection when changed (using event delegation on document)
    document.addEventListener('change', async (e) => {
        if (e.target.name === 'promptSelect') {
            const selectedPrompt = e.target.value;
            await chrome.storage.local.set({ selectedPrompt: selectedPrompt });
            console.log('Prompt selected:', selectedPrompt);
        }
    });

    // Load saved prompt selection - will be called after loadSystemPromptsLibrary() completes
    async function loadSavedPromptSelection() {
        const { selectedPrompt } = await chrome.storage.local.get(['selectedPrompt']);
        if (selectedPrompt) {
            setSelectedPromptValue(selectedPrompt);
        }
    }

    // Prompt Editor functionality
    const promptEditorSection = document.getElementById('promptEditorSection');
    const promptTextarea = document.getElementById('promptTextarea');
    const promptEditorTitle = document.getElementById('promptEditorTitle');
    const promptReadOnlyBadge = document.getElementById('promptReadOnlyBadge');
    const resetPromptBtn = document.getElementById('resetPromptBtn');
    const saveAsNewPromptBtn = document.getElementById('saveAsNewPromptBtn');
    const updatePromptBtn = document.getElementById('updatePromptBtn');
    const deletePromptBtn = document.getElementById('deletePromptBtn');
    const closePromptEditorBtn = document.getElementById('closePromptEditor');
    const promptNameInput = document.getElementById('promptNameInput');
    const promptRenameRow = document.getElementById('promptRenameRow');
    const userPromptsSection = document.getElementById('userPromptsSection');
    const userPromptsContainer = document.getElementById('userPromptsContainer');
    const userPromptCountBadge = document.getElementById('userPromptCount');
    const builtinPromptsContainer = document.getElementById('builtinPromptsContainer');
    const builtinPromptCountBadge = document.getElementById('builtinPromptCountBadge');

    let systemPromptsLibrary = null;
    let builtinPromptIds = []; // Track built-in prompt IDs
    let currentPromptKey = null;
    let originalPromptText = '';
    let isBuiltInPrompt = true;
    let currentPromptName = '';

    // Load system prompts library
    async function loadSystemPromptsLibrary() {
        try {
            const response = await fetch(chrome.runtime.getURL('config/system_prompts.json'));
            const jsonData = await response.json();

            systemPromptsLibrary = {};
            builtinPromptIds = [];
            jsonData.prayer_time_prompts.forEach(prompt => {
                systemPromptsLibrary[prompt.id] = {
                    title: prompt.title,
                    role: prompt.role,
                    prompt: prompt.system_prompt,
                    isBuiltIn: true
                };
                builtinPromptIds.push(prompt.id);
            });

            // Render built-in prompts in UI
            renderBuiltinPrompts();

            // Load custom prompt from system_prompt.txt
            try {
                const customPromptResponse = await fetch(chrome.runtime.getURL('config/system_prompt.txt'));
                if (customPromptResponse.ok) {
                    const customPromptText = await customPromptResponse.text();
                    if (customPromptText.trim()) {
                        // Extract title from first line if it starts with #
                        let customTitle = 'Custom Prompt';
                        const lines = customPromptText.split('\n');
                        if (lines[0] && lines[0].startsWith('#')) {
                            customTitle = lines[0].replace(/^#+\s*/, '').replace(/[:#]+.*$/, '').trim() || 'Custom Prompt';
                        }

                        systemPromptsLibrary['custom_prompt'] = {
                            title: customTitle,
                            role: 'Custom System Prompt',
                            prompt: customPromptText,
                            isBuiltIn: false,
                            isCustomFile: true
                        };

                        // Update UI with custom prompt info
                        const customPromptTitle = document.getElementById('customPromptTitle');
                        const customPromptDesc = document.getElementById('customPromptDesc');
                        if (customPromptTitle) customPromptTitle.textContent = customTitle;
                        if (customPromptDesc) customPromptDesc.textContent = `${customPromptText.length} chars • From system_prompt.txt`;

                        console.log('Loaded custom prompt from system_prompt.txt');
                    }
                }
            } catch (error) {
                console.warn('Could not load custom prompt file:', error);
            }

            // Load user prompts from storage
            const { userPrompts } = await chrome.storage.local.get(['userPrompts']);
            if (userPrompts && Object.keys(userPrompts).length > 0) {
                Object.keys(userPrompts).forEach(key => {
                    systemPromptsLibrary[key] = {
                        ...userPrompts[key],
                        isBuiltIn: false
                    };
                });

                // Update dropdown with user prompts
                refreshPromptDropdown(userPrompts);
                console.log(`Loaded ${Object.keys(userPrompts).length} custom prompts from storage`);
            }

            // Now restore the saved selection (after custom prompts are in dropdown)
            await loadSavedPromptSelection();
        } catch (error) {
            console.error('Error loading system prompts:', error);
        }
    }

    // Render built-in prompts from system_prompts.json
    function renderBuiltinPrompts() {
        if (!builtinPromptsContainer) return;

        builtinPromptsContainer.innerHTML = '';
        const count = builtinPromptIds.length;

        // Update badge
        if (builtinPromptCountBadge) {
            builtinPromptCountBadge.textContent = `${count} template${count !== 1 ? 's' : ''}`;
        }

        // Create cards for each built-in prompt
        builtinPromptIds.forEach((id, index) => {
            const prompt = systemPromptsLibrary[id];
            if (!prompt) return;

            const description = prompt.role || 'Built-in system prompt';
            const card = createPromptCard(id, prompt.title, description, true);

            // Check first prompt by default if no selection exists
            if (index === 0 && !currentPromptKey) {
                const radio = card.querySelector('input[type="radio"]');
                if (radio) radio.checked = true;
                currentPromptKey = id;
            }

            builtinPromptsContainer.appendChild(card);
        });

        console.log(`Rendered ${count} built-in prompts`);
    }

    // Refresh user prompts section with card-based UI
    function refreshPromptDropdown(userPrompts) {
        if (!userPromptsContainer) return;

        const promptCount = userPrompts ? Object.keys(userPrompts).length : 0;

        // Always show user prompts section (empty state handled via CSS)
        if (userPromptsSection) {
            userPromptsSection.style.display = 'block';
        }

        // Update count badge
        if (userPromptCountBadge) {
            userPromptCountBadge.textContent = `${promptCount} saved`;
        }

        // Clear existing user prompt cards
        userPromptsContainer.innerHTML = '';

        // Add user prompts as cards (if any)
        if (userPrompts && promptCount > 0) {
            Object.keys(userPrompts).forEach(key => {
                const prompt = userPrompts[key];
                const card = createPromptCard(key, prompt.title, 'Your custom prompt', false);
                userPromptsContainer.appendChild(card);
                console.log(`Added custom prompt card: ${prompt.title} (${key})`);
            });
        }
    }

    // Create a prompt card element
    function createPromptCard(promptId, title, description, isBuiltIn) {
        const card = document.createElement('div');
        card.className = 'prompt-card';
        card.dataset.promptId = promptId;
        if (!isBuiltIn) {
            card.dataset.userPrompt = 'true';
        }

        card.innerHTML = `
            <label class="prompt-card-main">
                <input type="radio" name="promptSelect" value="${promptId}">
                <div class="prompt-card-content">
                    <div class="prompt-card-title">${title}</div>
                    <div class="prompt-card-desc">${description}</div>
                </div>
            </label>
            <div class="prompt-card-actions">
                <button class="prompt-action-icon" data-action="${isBuiltIn ? 'view' : 'edit'}" title="${isBuiltIn ? 'View' : 'Edit'} prompt">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        ${isBuiltIn
                            ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>'
                            : '<path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>'
                        }
                    </svg>
                </button>
                ${!isBuiltIn ? `
                <button class="prompt-action-icon" data-action="delete" title="Delete prompt">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                </button>
                ` : ''}
            </div>
        `;

        return card;
    }

    // Load prompt text for editing
    async function loadPromptForEditing(promptKey) {
        currentPromptKey = promptKey;

        if (!systemPromptsLibrary) {
            await loadSystemPromptsLibrary();
        }

        // Hide rename row by default and remove unsaved indicator
        if (promptRenameRow) {
            promptRenameRow.style.display = 'none';
        }
        if (promptEditorTitle) {
            promptEditorTitle.classList.remove('unsaved');
        }

        if (systemPromptsLibrary[promptKey]) {
            const promptData = systemPromptsLibrary[promptKey];
            originalPromptText = promptData.prompt;
            promptTextarea.value = originalPromptText;
            promptEditorTitle.textContent = promptData.title;
            currentPromptName = promptData.title;
            isBuiltInPrompt = promptData.isBuiltIn;
            const isCustomFile = promptData.isCustomFile;

            if (isBuiltInPrompt || isCustomFile) {
                // Built-in and custom file prompts are viewable, can be saved as new
                promptTextarea.readOnly = false;
                promptReadOnlyBadge.style.display = 'inline-block';
                promptReadOnlyBadge.textContent = isCustomFile ? 'Custom File' : 'Built-in';
                deletePromptBtn.style.display = 'none';
                updatePromptBtn.style.display = 'none';
                saveAsNewPromptBtn.style.display = 'inline-flex';
            } else {
                // User prompts are editable, can be deleted and updated
                promptTextarea.readOnly = false;
                promptReadOnlyBadge.style.display = 'none';
                deletePromptBtn.style.display = 'inline-flex';
                updatePromptBtn.style.display = 'inline-flex';
                saveAsNewPromptBtn.style.display = 'inline-flex';

                // Show rename row for user prompts
                if (promptRenameRow && promptNameInput) {
                    promptRenameRow.style.display = 'block';
                    promptNameInput.value = promptData.title;
                }
            }
        }
    }

    // Show editor for a specific prompt
    function showPromptEditor(promptKey, insertAfterElement) {
        loadPromptForEditing(promptKey);
        if (promptEditorSection) {
            // Move editor to appear right after the target element
            if (insertAfterElement) {
                insertAfterElement.insertAdjacentElement('afterend', promptEditorSection);
            }
            promptEditorSection.style.display = 'block';
        }
    }

    // Hide the prompt editor
    function hidePromptEditor() {
        if (promptEditorSection) {
            promptEditorSection.style.display = 'none';
        }
    }

    // Close prompt editor button
    if (closePromptEditorBtn) {
        closePromptEditorBtn.addEventListener('click', () => {
            hidePromptEditor();
        });
    }

    // Keyboard shortcuts for prompt editor
    document.addEventListener('keydown', (e) => {
        // Only handle if prompt editor is visible
        if (!promptEditorSection || promptEditorSection.style.display === 'none') return;

        // Esc to close editor
        if (e.key === 'Escape') {
            e.preventDefault();
            hidePromptEditor();
            return;
        }

        // Ctrl+S / Cmd+S to save
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();

            // Determine which save action to trigger based on visible button
            if (updatePromptBtn && updatePromptBtn.style.display !== 'none') {
                updatePromptBtn.click();
            } else if (saveAsNewPromptBtn && saveAsNewPromptBtn.style.display !== 'none') {
                saveAsNewPromptBtn.click();
            }
        }
    });

    // Handle click on prompt card action icons (edit/view/delete)
    document.addEventListener('click', async (e) => {
        const actionBtn = e.target.closest('.prompt-action-icon');
        if (!actionBtn) return;

        const promptCard = actionBtn.closest('.prompt-card');
        if (!promptCard) return;

        const promptId = promptCard.dataset.promptId;
        const action = actionBtn.dataset.action;

        if (action === 'edit' || action === 'view') {
            e.preventDefault();
            e.stopPropagation();
            showPromptEditor(promptId, promptCard);
        } else if (action === 'delete') {
            e.preventDefault();
            e.stopPropagation();
            await deletePromptById(promptId);
        }
    });

    // Delete prompt by ID (extracted for reuse)
    async function deletePromptById(promptId) {
        if (!systemPromptsLibrary || !systemPromptsLibrary[promptId]) {
            alert('Prompt not found.');
            return;
        }

        const promptData = systemPromptsLibrary[promptId];
        if (promptData.isBuiltIn) {
            alert('Cannot delete built-in prompts.');
            return;
        }

        const confirmDelete = confirm(`Are you sure you want to delete "${promptData.title}"? This action cannot be undone.`);
        if (!confirmDelete) return;

        // Load existing user prompts
        const { userPrompts = {} } = await chrome.storage.local.get(['userPrompts']);

        if (userPrompts[promptId]) {
            // Delete the prompt
            delete userPrompts[promptId];

            // Save to storage
            await chrome.storage.local.set({ userPrompts: userPrompts });

            // Check if this was the selected prompt
            const { selectedPrompt } = await chrome.storage.local.get(['selectedPrompt']);
            const needsSelectionChange = selectedPrompt === promptId;

            if (needsSelectionChange) {
                // Switch to default prompt
                await chrome.storage.local.set({ selectedPrompt: 'iftar_sehri_ultra_high_volume' });
                setSelectedPromptValue('iftar_sehri_ultra_high_volume');
            }

            // Remove from in-memory library
            delete systemPromptsLibrary[promptId];

            // Refresh the user prompts section
            refreshPromptDropdown(userPrompts);

            // Hide editor if it was showing the deleted prompt
            if (currentPromptKey === promptId) {
                hidePromptEditor();
            }

            alert('Prompt deleted successfully!');
        }
    }

    // Reset button - restore original text
    if (resetPromptBtn) {
        resetPromptBtn.addEventListener('click', () => {
            promptTextarea.value = originalPromptText;
        });
    }

    // Save as New button
    if (saveAsNewPromptBtn) {
        saveAsNewPromptBtn.addEventListener('click', async () => {
            const newPromptText = promptTextarea.value.trim();

            if (!newPromptText) {
                alert('Prompt text cannot be empty.');
                return;
            }

            // Get name from input field if visible, otherwise prompt user
            let promptName = '';
            if (promptNameInput && promptRenameRow.style.display !== 'none') {
                promptName = promptNameInput.value.trim();
            }

            if (!promptName) {
                promptName = prompt('Enter a name for this prompt:');
            }

            if (!promptName) return;

            const promptId = `user_${Date.now()}`;

            // Load existing user prompts
            const { userPrompts = {} } = await chrome.storage.local.get(['userPrompts']);

            // Add new prompt
            userPrompts[promptId] = {
                title: promptName,
                role: 'User-defined Role',
                prompt: newPromptText,
                isEditable: true
            };

            // Save to storage
            await chrome.storage.local.set({
                userPrompts: userPrompts,
                selectedPrompt: promptId
            });

            // Update in-memory library
            systemPromptsLibrary[promptId] = {
                ...userPrompts[promptId],
                isBuiltIn: false
            };

            // Refresh user prompts section
            refreshPromptDropdown(userPrompts);

            // Update current selection
            setSelectedPromptValue(promptId);

            // Remove unsaved indicator
            if (promptEditorTitle) {
                promptEditorTitle.classList.remove('unsaved');
            }

            // Reload editor with new prompt
            await loadPromptForEditing(promptId);

            alert(`Prompt "${promptName}" saved successfully!`);
        });
    }

    // Delete button (for user prompts only) - uses the centralized delete function
    if (deletePromptBtn) {
        deletePromptBtn.addEventListener('click', async () => {
            if (currentPromptKey && !isBuiltInPrompt) {
                await deletePromptById(currentPromptKey);
            } else {
                alert('Cannot delete built-in prompts.');
            }
        });
    }

    // Update Prompt button - Update existing custom prompt
    if (updatePromptBtn) {
        updatePromptBtn.addEventListener('click', async () => {
            if (isBuiltInPrompt || !currentPromptKey) {
                alert('Cannot update built-in prompts. Use "Save as New" instead.');
                return;
            }

            const updatedPromptText = promptTextarea.value.trim();

            if (!updatedPromptText) {
                alert('Prompt text cannot be empty.');
                return;
            }

            // Get updated name if name input is visible
            let updatedTitle = currentPromptName;
            if (promptNameInput && promptRenameRow.style.display !== 'none') {
                const newName = promptNameInput.value.trim();
                if (newName) {
                    updatedTitle = newName;
                }
            }

            // Load existing user prompts
            const { userPrompts = {} } = await chrome.storage.local.get(['userPrompts']);

            if (userPrompts[currentPromptKey]) {
                // Update the prompt text and title
                userPrompts[currentPromptKey].prompt = updatedPromptText;
                userPrompts[currentPromptKey].title = updatedTitle;

                // Save to storage
                await chrome.storage.local.set({ userPrompts: userPrompts });

                // Update in-memory library
                if (systemPromptsLibrary[currentPromptKey]) {
                    systemPromptsLibrary[currentPromptKey].prompt = updatedPromptText;
                    systemPromptsLibrary[currentPromptKey].title = updatedTitle;
                }

                // Update original text and title to reflect saved state
                originalPromptText = updatedPromptText;
                currentPromptName = updatedTitle;
                promptEditorTitle.textContent = updatedTitle;

                // Refresh user prompts section to show updated title
                refreshPromptDropdown(userPrompts);

                alert(`Prompt "${updatedTitle}" updated successfully!`);
            } else {
                alert('Prompt not found. It may have been deleted.');
            }
        });
    }

    // Create New Prompt button - Start from scratch
    const createNewPromptBtn = document.getElementById('createNewPromptBtn');
    if (createNewPromptBtn) {
        createNewPromptBtn.addEventListener('click', async () => {
            // Show editor section right after the create button
            if (promptEditorSection) {
                createNewPromptBtn.insertAdjacentElement('afterend', promptEditorSection);
                promptEditorSection.style.display = 'block';
            }

            // Clear the textarea for new prompt
            promptTextarea.value = '';
            promptEditorTitle.textContent = 'New Prompt';
            promptEditorTitle.classList.add('unsaved');
            promptReadOnlyBadge.style.display = 'none';

            // Show rename row for entering name
            if (promptRenameRow && promptNameInput) {
                promptRenameRow.style.display = 'block';
                promptNameInput.value = '';
                promptNameInput.placeholder = 'Enter prompt name...';
            }

            // Hide delete and update buttons, show save new
            deletePromptBtn.style.display = 'none';
            updatePromptBtn.style.display = 'none';
            saveAsNewPromptBtn.style.display = 'inline-flex';

            // Set flags for new prompt mode
            currentPromptKey = null;
            originalPromptText = '';
            currentPromptName = '';
            isBuiltInPrompt = false;

            // Focus on name input for immediate naming
            if (promptNameInput) {
                promptNameInput.focus();
            }
        });
    }

    // Download Current Prompt button
    const downloadCurrentPromptBtn = document.getElementById('downloadCurrentPromptBtn');
    if (downloadCurrentPromptBtn) {
        downloadCurrentPromptBtn.addEventListener('click', () => {
            const promptText = promptTextarea.value.trim();
            const promptTitle = promptEditorTitle.textContent || 'Untitled';

            if (!promptText) {
                alert('Prompt text is empty. Nothing to download.');
                return;
            }

            // Get prompt metadata
            const promptData = systemPromptsLibrary[currentPromptKey];
            const role = promptData?.role || 'N/A';
            const promptId = currentPromptKey || 'custom';

            // Format the file content
            const fileContent = `====================================
AI Studio KW Scraper Prompt
====================================

Title: ${promptTitle}
ID: ${promptId}
Role: ${role}
Date Exported: ${new Date().toLocaleString()}

====================================
PROMPT TEXT
====================================

${promptText}
`;

            // Create blob and download
            const blob = new Blob([fileContent], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'AI Studio KW Scraper Prompts.txt';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        });
    }

    // Download All Prompts button
    const downloadAllPromptsBtn = document.getElementById('downloadAllPromptsBtn');
    if (downloadAllPromptsBtn) {
        downloadAllPromptsBtn.addEventListener('click', async () => {
            // Ensure library is loaded
            if (Object.keys(systemPromptsLibrary).length === 0) {
                await loadSystemPromptsLibrary();
            }

            let fileContent = `====================================
AI Studio KW Scraper - All Prompts
====================================

Total Prompts: ${Object.keys(systemPromptsLibrary).length}
Date Exported: ${new Date().toLocaleString()}

====================================

`;

            // Add each prompt to the file
            Object.entries(systemPromptsLibrary).forEach(([key, data], index) => {
                const promptNumber = index + 1;
                const isBuiltIn = data.isBuiltIn ? '(Built-in)' : '(Custom)';

                fileContent += `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PROMPT ${promptNumber} ${isBuiltIn}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Title: ${data.title}
ID: ${key}
Role: ${data.role}

────────────────────────────────────
PROMPT TEXT:
────────────────────────────────────

${data.prompt}

`;
            });

            fileContent += `
====================================
END OF PROMPTS EXPORT
====================================
`;

            // Create blob and download
            const blob = new Blob([fileContent], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'AI Studio KW Scraper Prompts.txt';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            alert(`Successfully downloaded ${Object.keys(systemPromptsLibrary).length} prompts!`);
        });
    }

    // Initialize prompt library on load
    loadSystemPromptsLibrary();

    // Auto-load default input.xlsx file
    async function loadDefaultInputFile() {
        try {
            console.log('Popup: Auto-loading default input.xlsx');
            const response = await fetch(chrome.runtime.getURL('input.xlsx'));

            if (!response.ok) {
                console.log('Popup: No default input.xlsx found');
                return;
            }

            const arrayBuffer = await response.arrayBuffer();
            console.log('Popup: Default input.xlsx loaded, size:', arrayBuffer.byteLength, 'bytes');

            if (arrayBuffer.byteLength === 0) {
                console.log('Popup: Default input.xlsx is empty');
                return;
            }

            // Parse the Excel file to count rows
            const workbook = XLSX.read(arrayBuffer, { type: 'array' });
            if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
                console.log('Popup: No sheets found in default input.xlsx');
                return;
            }

            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

            // Count non-empty rows
            let rowCount = 0;
            for (let i = 0; i < jsonData.length; i++) {
                const row = jsonData[i];
                if (row && row.length > 0 && row[0] !== undefined && row[0] !== null && row[0] !== '') {
                    rowCount++;
                }
            }

            // Store file data in Chrome storage (same format as manual upload)
            const base64Data = btoa(
                new Uint8Array(arrayBuffer)
                    .reduce((data, byte) => data + String.fromCharCode(byte), '')
            );

            await chrome.storage.local.set({
                uploadedExcelFile: base64Data,
                uploadedFileName: 'input.xlsx (default)',
                uploadedFileTimestamp: Date.now(),
                uploadedFileRowCount: rowCount
            });

            // Update UI to show default file loaded
            const fileInputLabel = document.getElementById('fileInputLabel');
            const fileInputTitle = document.getElementById('fileInputTitle');
            const fileInputHint = document.getElementById('fileInputHint');
            if (fileInputLabel && fileInputTitle && fileInputHint) {
                fileInputLabel.classList.add('has-file');
                fileInputTitle.textContent = 'input.xlsx';
                fileInputHint.textContent = `Default • ${rowCount} rows`;
            }

            // Update progress display
            const progressBar = document.getElementById('progressBar');
            const progress = document.getElementById('progress');
            if (progressBar) progressBar.style.width = '0%';
            if (progress) progress.textContent = `0/${rowCount}`;

            console.log(`Popup: Default input.xlsx auto-loaded: ${rowCount} rows`);
        } catch (error) {
            console.log('Popup: Could not auto-load default input.xlsx:', error.message);
        }
    }

    // File upload handler
    if (excelFileInput) {
        excelFileInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            try {
                fileStatus.textContent = 'Reading file...';
                const arrayBuffer = await file.arrayBuffer();

                // Store file data in Chrome storage
                const base64Data = btoa(
                    new Uint8Array(arrayBuffer)
                        .reduce((data, byte) => data + String.fromCharCode(byte), '')
                );

                const isCsvFile = file.name.endsWith('.csv');
                await chrome.storage.local.set({
                    uploadedExcelFile: base64Data,
                    uploadedFileName: file.name,
                    uploadedFileType: isCsvFile ? 'csv' : 'excel',
                    uploadedFileTimestamp: new Date().toISOString(),
                    progressData: null, // reset stale progress totals when new file is chosen
                    isRunning: false
                });

                // Parse the file to count rows and update progress display
                let rowCount = 0;
                const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');

                // Variable to store extracted headers
                let fileColumnHeaders = [];

                if (isExcel && typeof XLSX !== 'undefined') {
                    // Parse Excel file
                    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
                    if (workbook.SheetNames && workbook.SheetNames.length > 0) {
                        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

                        // Check if first row is a header row and extract headers
                        let startIndex = 0;
                        if (jsonData.length > 0 && jsonData[0] && jsonData[0].length > 0) {
                            const firstRow = jsonData[0];
                            const hasKeywordHeader = firstRow.some(cell => {
                                const val = cell && String(cell).trim().toLowerCase();
                                return val === 'keyword' || val === 'kw';
                            });
                            const hasIdHeader = firstRow.some(cell =>
                                cell && String(cell).trim().toLowerCase() === 'id'
                            );
                            if (hasKeywordHeader || hasIdHeader) {
                                startIndex = 1; // Skip header row
                                // Extract column headers
                                fileColumnHeaders = firstRow.map((h, idx) => {
                                    const val = h ? String(h).trim() : '';
                                    return val || `Column ${idx + 1}`;
                                });
                            } else {
                                // No headers detected, use generic column names
                                fileColumnHeaders = firstRow.map((_, idx) => `Column ${idx + 1}`);
                            }
                        }

                        // Count non-empty rows in first column (or keyword column)
                        for (let i = startIndex; i < jsonData.length; i++) {
                            const row = jsonData[i];
                            if (row && row.length > 0 && row[0] !== undefined && row[0] !== null && String(row[0]).trim() !== '') {
                                rowCount++;
                            }
                        }
                    }
                } else if (file.name.endsWith('.csv')) {
                    // Parse CSV file
                    const text = await file.text();
                    const lines = text.split('\n').filter(line => line.trim() && !line.startsWith('#'));

                    // Check if first line is a header (contains "keyword", "kw", or "id")
                    let startIndex = 0;
                    if (lines.length > 0) {
                        const firstLine = lines[0].toLowerCase();
                        const columns = lines[0].split(',').map(col => col.trim());
                        const firstCol = firstLine.split(',')[0].trim();
                        // Check for common header patterns
                        const hasKeywordHeader = firstLine.includes('keyword') || firstCol === 'kw' || firstLine.split(',').some(col => col.trim() === 'kw');
                        const hasIdHeader = firstCol === 'id';
                        if (hasKeywordHeader || hasIdHeader) {
                            startIndex = 1; // Skip header row
                            // Extract column headers
                            fileColumnHeaders = columns.map((h, idx) => {
                                const val = h ? String(h).trim() : '';
                                return val || `Column ${idx + 1}`;
                            });
                        } else {
                            // No headers detected, use generic column names
                            fileColumnHeaders = columns.map((_, idx) => `Column ${idx + 1}`);
                        }
                    }

                    // Count data rows (excluding header)
                    for (let i = startIndex; i < lines.length; i++) {
                        if (lines[i].trim()) {
                            rowCount++;
                        }
                    }
                }

                // Update progress display to show total rows
                if (rowCount > 0) {
                    progressBar.style.width = '0%';
                    progress.textContent = `0/${rowCount}`;
                    // Sync stats card
                    const statRowsProcessed = document.getElementById('statRowsProcessed');
                    if (statRowsProcessed) statRowsProcessed.textContent = `0/${rowCount}`;

                    // Store the total count for reference
                    await chrome.storage.local.set({ uploadedFileRowCount: rowCount });
                }

                fileStatus.textContent = `✓ ${file.name} uploaded (${rowCount} rows)`;
                fileStatus.style.color = 'green';

                // Update custom file input UI
                const fileInputLabel = document.getElementById('fileInputLabel');
                const fileInputTitle = document.getElementById('fileInputTitle');
                const fileInputHint = document.getElementById('fileInputHint');
                if (fileInputLabel && fileInputTitle && fileInputHint) {
                    fileInputLabel.classList.add('has-file');
                    fileInputTitle.textContent = file.name;
                    fileInputHint.textContent = `✓ ${rowCount} rows uploaded`;
                }

                console.log(`Excel file uploaded and stored: ${rowCount} rows`);

                // Store column headers and reset selection
                if (fileColumnHeaders.length > 0) {
                    await chrome.storage.local.set({
                        fileColumnHeaders: fileColumnHeaders,
                        selectedColumns: [] // Reset on new file upload
                    });
                    console.log(`Column headers extracted:`, fileColumnHeaders);
                    // Render column selection UI
                    renderColumnCheckboxes();
                }
            } catch (error) {
                fileStatus.textContent = `✗ Error: ${error.message}`;
                fileStatus.style.color = 'red';
                console.error('File upload error:', error);
            }
        });
    }

    // ========== Media Input Handlers ==========

    // Media file upload handler
    if (mediaFileInput) {
        mediaFileInput.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            // Check file size (limit to 5MB before base64 encoding)
            const MAX_SIZE = 5 * 1024 * 1024;
            if (file.size > MAX_SIZE) {
                alert(`File too large. Maximum size is 5MB. Your file: ${formatFileSize(file.size)}`);
                mediaFileInput.value = '';
                return;
            }

            try {
                if (mediaFileInputTitle) mediaFileInputTitle.textContent = 'Uploading...';

                const base64Data = await fileToBase64(file);
                const mediaItem = {
                    id: generateMediaId(),
                    name: file.name,
                    mimeType: file.type || 'application/octet-stream',
                    base64Data: base64Data,
                    size: file.size,
                    uploadedAt: new Date().toISOString()
                };

                // Get existing library
                const { mediaLibrary = [] } = await chrome.storage.local.get(['mediaLibrary']);

                // Add new item
                mediaLibrary.push(mediaItem);

                // Save and select the new item
                await chrome.storage.local.set({
                    mediaLibrary: mediaLibrary,
                    selectedMediaId: mediaItem.id
                });

                // Update UI
                await refreshMediaLibrary();

                // Update file input label
                if (mediaFileInputTitle && mediaFileInputHint) {
                    mediaFileInputTitle.textContent = file.name;
                    mediaFileInputHint.textContent = `Added to library (${formatFileSize(file.size)})`;
                }

                console.log(`Media file uploaded: ${file.name} (${formatFileSize(file.size)})`);
            } catch (error) {
                console.error('Error uploading media file:', error);
                alert('Error uploading file: ' + error.message);
                if (mediaFileInputTitle) mediaFileInputTitle.textContent = 'Choose media file';
            }

            // Clear input for next upload
            mediaFileInput.value = '';
        });
    }

    // Media library selection change handler
    if (mediaLibrarySelect) {
        mediaLibrarySelect.addEventListener('change', async (e) => {
            const selectedId = e.target.value || null;
            await chrome.storage.local.set({ selectedMediaId: selectedId });
            if (deleteSelectedMediaBtn) {
                deleteSelectedMediaBtn.disabled = !selectedId;
            }
            console.log('Selected media:', selectedId);
        });
    }

    // Delete selected media handler
    if (deleteSelectedMediaBtn) {
        deleteSelectedMediaBtn.addEventListener('click', async () => {
            const { mediaLibrary = [], selectedMediaId } = await chrome.storage.local.get([
                'mediaLibrary',
                'selectedMediaId'
            ]);

            if (!selectedMediaId) return;

            const updatedLibrary = mediaLibrary.filter(item => item.id !== selectedMediaId);
            await chrome.storage.local.set({
                mediaLibrary: updatedLibrary,
                selectedMediaId: null
            });

            await refreshMediaLibrary();
            console.log('Deleted media:', selectedMediaId);
        });
    }

    // Clear entire media library handler
    if (clearMediaLibraryBtn) {
        clearMediaLibraryBtn.addEventListener('click', async () => {
            if (!confirm('Delete all media files from the library?')) return;

            await chrome.storage.local.set({
                mediaLibrary: [],
                selectedMediaId: null
            });

            await refreshMediaLibrary();

            // Reset UI
            if (mediaFileInputTitle) mediaFileInputTitle.textContent = 'Choose media file';
            if (mediaFileInputHint) mediaFileInputHint.textContent = 'Images, PDFs, etc. (max 5MB)';

            console.log('Media library cleared');
        });
    }

    // Media input toggle handler
    if (mediaInputEnabledCheckbox) {
        // Load saved state
        chrome.storage.local.get(['mediaInputEnabled'], (result) => {
            mediaInputEnabledCheckbox.checked = result.mediaInputEnabled || false;
        });

        // Handle toggle change
        mediaInputEnabledCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ mediaInputEnabled: enabled });
            console.log('Media input enabled:', enabled);
        });
    }

    // Load media library on popup open
    refreshMediaLibrary();

    // ========== End Media Input Handlers ==========

    // File clear button handler
    const fileClearBtn = document.getElementById('fileClearBtn');
    if (fileClearBtn) {
        fileClearBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();

            // Clear the file input
            if (excelFileInput) {
                excelFileInput.value = '';
            }

            // Reset the UI
            const fileInputLabel = document.getElementById('fileInputLabel');
            const fileInputTitle = document.getElementById('fileInputTitle');
            const fileInputHint = document.getElementById('fileInputHint');
            if (fileInputLabel && fileInputTitle && fileInputHint) {
                fileInputLabel.classList.remove('has-file');
                fileInputTitle.textContent = 'Choose Excel file';
                fileInputHint.textContent = 'Supports .xlsx, .xls';
            }

            // Clear file data from storage (including column headers)
            await chrome.storage.local.remove([
                'uploadedFile',
                'uploadedFileName',
                'uploadedFileTimestamp',
                'uploadedFileRowCount',
                'fileColumnHeaders',
                'selectedColumns'
            ]);

            // Hide column selection container
            const columnContainer = document.getElementById('columnSelectionContainer');
            if (columnContainer) columnContainer.style.display = 'none';

            // Reset progress display
            const progress = document.getElementById('progress');
            if (progress) progress.textContent = '0/0';
            const progressBar = document.getElementById('progressBar');
            if (progressBar) progressBar.style.width = '0%';
            // Reset stats card
            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) statRowsProcessed.textContent = '0/0';

            console.log('File cleared');
        });
    }

    // Select All Columns button handler
    const selectAllColumnsBtn = document.getElementById('selectAllColumnsBtn');
    if (selectAllColumnsBtn) {
        selectAllColumnsBtn.addEventListener('click', async () => {
            const { fileColumnHeaders = [], selectedColumns = [] } =
                await chrome.storage.local.get(['fileColumnHeaders', 'selectedColumns']);

            const allSelected = selectedColumns.length === fileColumnHeaders.length && fileColumnHeaders.length > 0;
            const newSelection = allSelected ? [] : fileColumnHeaders.map((_, i) => i);

            await chrome.storage.local.set({ selectedColumns: newSelection });
            selectAllColumnsBtn.textContent = allSelected ? 'Select All' : 'Deselect All';
            renderColumnCheckboxes();
        });
    }

    // Load column checkboxes if file was previously uploaded
    renderColumnCheckboxes();

    // Load saved repetition count, dynamic batch setting and keyword/email settings
    chrome.storage.local.get([
        'repetitionCount',
        'promptsPerChat',
        'autoCopyResponse',
        'keywordBatchSize',
        'startRow',
        'endRow',
        'emailStartRow',
        'emailEndRow',
        'emailCacheTtlHours',
        'uploadedFileName',
        'uploadedFileTimestamp',
        'uploadedFileRowCount',
        'autoRefreshEnabled',
        'refreshIntervalMinutes',
        'refreshIntervalSeconds',
        'selectedModel',
        'autoDownloadOnComplete',
        'retryInvalidFormat',
        'includeHeaderNames',
        'expectedOutputFormat'
    ], (result) => {
        if (repetitionInput) {
            repetitionInput.value = result.repetitionCount || 1;
        }
        if (promptsPerChatInput) {
            promptsPerChatInput.value = result.promptsPerChat || 5;
        }
        if (autoCopyResponseCheckbox) {
            autoCopyResponseCheckbox.checked = result.autoCopyResponse || false;
        }
        if (autoDownloadOnCompleteCheckbox) {
            autoDownloadOnCompleteCheckbox.checked = result.autoDownloadOnComplete !== false;
        }
        if (retryInvalidFormatCheckbox) {
            // Default to true (retry) if not set
            retryInvalidFormatCheckbox.checked = result.retryInvalidFormat !== false;
        }
        if (includeHeaderNamesCheckbox) {
            includeHeaderNamesCheckbox.checked = result.includeHeaderNames || false;
        }
        // Load expected output format setting
        const savedFormat = result.expectedOutputFormat || 'table';
        const formatRadio = document.querySelector(`input[name="expectedFormat"][value="${savedFormat}"]`);
        if (formatRadio) {
            formatRadio.checked = true;
        }
        if (keywordBatchInput) {
            keywordBatchInput.value = result.keywordBatchSize || 1;
        }
        if (startRowInput) {
            startRowInput.value = result.startRow || 1;
        }
        const endRowInput = document.getElementById('endRowInput');
        if (endRowInput) {
            endRowInput.value = result.endRow || '';
        }
        const emailStartRowInput = document.getElementById('emailStartRowInput');
        const emailEndRowInput = document.getElementById('emailEndRowInput');
        const emailCacheTtlInput = document.getElementById('emailCacheTtlInput');
        if (emailStartRowInput) {
            emailStartRowInput.value = result.emailStartRow || 1;
        }
        if (emailEndRowInput) {
            emailEndRowInput.value = result.emailEndRow || '';
        }
        if (emailCacheTtlInput) {
            emailCacheTtlInput.value = result.emailCacheTtlHours || 24;
        }

        // Load auto-refresh settings (now in seconds)
        if (autoRefreshCheckbox) {
            autoRefreshCheckbox.checked = result.autoRefreshEnabled || false;
            updateAutoRefreshContainerStyle();
        }
        if (refreshIntervalInput) {
            // Convert from minutes to seconds if old value exists, or use seconds directly
            const storedSeconds = result.refreshIntervalSeconds;
            const storedMinutes = result.refreshIntervalMinutes;
            if (storedSeconds !== undefined) {
                refreshIntervalInput.value = storedSeconds;
            } else if (storedMinutes !== undefined) {
                refreshIntervalInput.value = storedMinutes * 60; // Convert old minutes to seconds
            } else {
                refreshIntervalInput.value = 600; // Default 10 minutes = 600 seconds
            }
            // Disable input if checkbox is not checked
            refreshIntervalInput.disabled = !(result.autoRefreshEnabled || false);
        }

        // Display uploaded file information if available
        if (result.uploadedFileName && fileStatus) {
            const rowCount = result.uploadedFileRowCount || 0;
            if (rowCount > 0) {
                fileStatus.textContent = `✓ ${result.uploadedFileName} uploaded (${rowCount} rows)`;
                // Update progress display to show total rows from uploaded file
                progressBar.style.width = '0%';
                progress.textContent = `0/${rowCount}`;
            } else {
                fileStatus.textContent = `✓ ${result.uploadedFileName} uploaded`;
            }
            fileStatus.style.color = 'green';

            // Update custom file input UI
            const fileInputLabel = document.getElementById('fileInputLabel');
            const fileInputTitle = document.getElementById('fileInputTitle');
            const fileInputHint = document.getElementById('fileInputHint');
            if (fileInputLabel && fileInputTitle && fileInputHint) {
                fileInputLabel.classList.add('has-file');
                fileInputTitle.textContent = result.uploadedFileName;
                fileInputHint.textContent = rowCount > 0 ? `✓ ${rowCount} rows uploaded` : '✓ File uploaded';
            }

            // Add timestamp if available
            if (result.uploadedFileTimestamp) {
                const uploadDate = new Date(result.uploadedFileTimestamp);
                const formattedDate = uploadDate.toLocaleDateString() + ' ' + uploadDate.toLocaleTimeString();
                fileStatus.title = `Uploaded on: ${formattedDate}`;
            }
        } else {
            // No user-uploaded file - auto-load default input.xlsx
            loadDefaultInputFile();
        }

        // FIXED: If auto-refresh is already enabled, notify background script to start timer
        const refreshSeconds = result.refreshIntervalSeconds || (result.refreshIntervalMinutes ? result.refreshIntervalMinutes * 60 : 600);
        if (result.autoRefreshEnabled && refreshSeconds) {
            chrome.runtime.sendMessage({
                action: 'setAutoRefresh',
                enabled: true,
                intervalMinutes: refreshSeconds / 60 // Convert to minutes for background compatibility
            });
        }

        // Model selection is now handled by checkbox initialization above

        // Prime email cache based on current settings
        ensureEmailCache();
    });

    // Save repetition count when changed
    if (repetitionInput) {
        repetitionInput.addEventListener('change', async (e) => {
            const count = parseInt(e.target.value) || 1;
            const validCount = Math.max(1, count); // Ensure at least 1
            repetitionInput.value = validCount; // Update UI to show validated value

            // Save to storage
            await chrome.storage.local.set({ repetitionCount: validCount });

            // Send to content script (ignore if not available)
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tab && tab.url && tab.url.includes('aistudio.google.com')) {
                    chrome.tabs.sendMessage(tab.id, {
                        action: 'setRepetitionCount',
                        count: validCount
                    }).catch(() => {
                        // Ignore - content script not loaded yet
                    });
                    console.log(`Repetition count updated to: ${validCount}`);
                }
            } catch (error) {
                // Ignore - content script not available
            }
        });
    }

    // Save prompts per chat setting when changed (use 'input' for immediate save)
    if (promptsPerChatInput) {
        promptsPerChatInput.addEventListener('input', async (e) => {
            const value = parseInt(e.target.value) || 5;
            await chrome.storage.local.set({ promptsPerChat: value });
            console.log(`Prompts per chat updated to: ${value}`);
        });
    }

    // Save auto-copy response setting when changed
    if (autoCopyResponseCheckbox) {
        autoCopyResponseCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;

            // Save to storage
            await chrome.storage.local.set({ autoCopyResponse: enabled });

            // Send to content script (ignore if not available)
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tab && tab.url && tab.url.includes('aistudio.google.com')) {
                    chrome.tabs.sendMessage(tab.id, {
                        action: 'setAutoCopyResponse',
                        enabled: enabled
                    }).catch(() => {
                        // Ignore - content script not loaded yet
                    });
                    console.log(`Auto-copy response setting updated to: ${enabled}`);
                }
            } catch (error) {
                // Ignore - content script not available
            }
        });
    }

    // Save auto-download on complete setting when changed
    if (autoDownloadOnCompleteCheckbox) {
        autoDownloadOnCompleteCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ autoDownloadOnComplete: enabled });
            console.log(`Auto-download on complete setting updated to: ${enabled}`);
        });
    }

    // Save retry invalid format setting when changed
    if (retryInvalidFormatCheckbox) {
        retryInvalidFormatCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ retryInvalidFormat: enabled });
            console.log(`Retry invalid format setting updated to: ${enabled}`);
        });
    }

    // Save include header names setting when changed
    if (includeHeaderNamesCheckbox) {
        includeHeaderNamesCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ includeHeaderNames: enabled });
            console.log(`Include header names setting updated to: ${enabled}`);
        });
    }

    // Save expected output format setting when changed
    const formatRadios = document.querySelectorAll('input[name="expectedFormat"]');
    formatRadios.forEach(radio => {
        radio.addEventListener('change', async (e) => {
            const format = e.target.value;
            await chrome.storage.local.set({ expectedOutputFormat: format });
            console.log(`Expected output format set to: ${format}`);

            // Notify content script
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tab?.url?.includes('aistudio.google.com')) {
                    await chrome.tabs.sendMessage(tab.id, {
                        action: 'setExpectedOutputFormat',
                        format: format
                    });
                }
            } catch (err) {
                // Content script may not be available, ignore
            }
        });
    });

    // Save keyword batch size when changed
    if (keywordBatchInput) {
        keywordBatchInput.addEventListener('change', async (e) => {
            let size = parseInt(e.target.value, 10) || 1;
            size = Math.max(1, Math.min(10000, size)); // Clamp between 1 and 10000
            keywordBatchInput.value = size;

            // Save to storage
            await chrome.storage.local.set({ keywordBatchSize: size });

            // Send to content script (ignore if not available)
            try {
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                if (tab && tab.url && tab.url.includes('aistudio.google.com')) {
                    chrome.tabs.sendMessage(tab.id, { action: 'setKeywordBatchSize', size: size }).catch(() => {
                        // Ignore - content script not loaded yet
                    });
                    console.log(`Keyword batch size updated to: ${size}`);
                }
            } catch (error) {
                // Ignore - content script not available
            }
        });
    }

    // Save start row when changed
    const startRowInput = document.getElementById('startRowInput');
    if (startRowInput) {
        startRowInput.addEventListener('change', async (e) => {
            const startRow = parseInt(e.target.value) || 1;
            const validStartRow = Math.max(1, startRow); // Ensure it's at least 1
            startRowInput.value = validStartRow;

            await chrome.storage.local.set({ startRow: validStartRow });
            console.log(`Start row updated to: ${validStartRow}`);
        });
    }

    const endRowInput = document.getElementById('endRowInput');
    if (endRowInput) {
        endRowInput.addEventListener('change', async (e) => {
            const raw = parseInt(e.target.value);
            const endRow = isNaN(raw) ? '' : Math.max(1, raw);
            endRowInput.value = endRow;
            await chrome.storage.local.set({ endRow: endRow });
            console.log(`End row updated to: ${endRow || 'All'}`);
        });
    }

    const emailStartRowInput = document.getElementById('emailStartRowInput');
    const emailEndRowInput = document.getElementById('emailEndRowInput');
    const emailCacheTtlInput = document.getElementById('emailCacheTtlInput');

    if (emailStartRowInput) {
        emailStartRowInput.addEventListener('change', async (e) => {
            const raw = parseInt(e.target.value);
            const value = Math.max(1, raw || 1);
            emailStartRowInput.value = value;
            await chrome.storage.local.set({ emailStartRow: value });
            await ensureEmailCache();
            console.log(`Email start row updated to: ${value}`);
        });
    }

    if (emailEndRowInput) {
        emailEndRowInput.addEventListener('change', async (e) => {
            const raw = parseInt(e.target.value);
            const value = isNaN(raw) ? '' : Math.max(1, raw);
            emailEndRowInput.value = value;
            await chrome.storage.local.set({ emailEndRow: value });
            await ensureEmailCache();
            console.log(`Email end row updated to: ${value || 'All'}`);
        });
    }

    if (emailCacheTtlInput) {
        emailCacheTtlInput.addEventListener('change', async (e) => {
            const raw = parseInt(e.target.value);
            const value = Math.min(72, Math.max(1, raw || 24));
            emailCacheTtlInput.value = value;
            await chrome.storage.local.set({ emailCacheTtlHours: value });
            await ensureEmailCache();
            console.log(`Email cache TTL updated to: ${value}h`);
        });
    }

    // Email account switch toggle handler
    const emailAccountSwitchCheckbox = document.getElementById('emailAccountSwitchEnabled');
    const emailSwitchContainer = document.getElementById('emailSwitchContainer');

    if (emailAccountSwitchCheckbox) {
        // Load saved state
        chrome.storage.local.get(['emailAccountSwitchEnabled'], (result) => {
            emailAccountSwitchCheckbox.checked = result.emailAccountSwitchEnabled || false;
            updateEmailSwitchContainerStyle();
        });

        // Handle toggle change
        emailAccountSwitchCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ emailAccountSwitchEnabled: enabled });
            updateEmailSwitchContainerStyle();
            console.log(`Email account switch enabled: ${enabled}`);
        });
    }

    function updateEmailSwitchContainerStyle() {
        if (emailSwitchContainer && emailAccountSwitchCheckbox) {
            if (emailAccountSwitchCheckbox.checked) {
                emailSwitchContainer.classList.remove('disabled');
            } else {
                emailSwitchContainer.classList.add('disabled');
            }
        }
    }

    function updateAutoRefreshContainerStyle() {
        if (autoRefreshContainer && autoRefreshCheckbox) {
            if (autoRefreshCheckbox.checked) {
                autoRefreshContainer.classList.remove('disabled');
            } else {
                autoRefreshContainer.classList.add('disabled');
            }
        }
    }

    // Auto-refresh settings event handlers (now using seconds)
    if (autoRefreshCheckbox) {
        autoRefreshCheckbox.addEventListener('change', async (e) => {
            const enabled = e.target.checked;
            await chrome.storage.local.set({ autoRefreshEnabled: enabled });
            updateAutoRefreshContainerStyle();
            console.log(`Auto-refresh enabled: ${enabled}`);

            // Enable/disable the interval input
            if (refreshIntervalInput) {
                refreshIntervalInput.disabled = !enabled;
            }

            // Notify background script to start/stop refresh timer
            // Convert seconds to minutes for background script compatibility
            const intervalSeconds = parseInt(refreshIntervalInput.value) || 600;
            chrome.runtime.sendMessage({
                action: 'setAutoRefresh',
                enabled: enabled,
                intervalMinutes: intervalSeconds / 60, // Convert to minutes for background
                forceRestart: enabled // Only force restart when enabling
            });

            // Show/hide countdown
            if (enabled && isRunning) {
                startCountdownDisplay();
            } else {
                stopCountdownDisplay();
            }
        });
    }

    if (refreshIntervalInput) {
        refreshIntervalInput.addEventListener('change', async (e) => {
            const intervalSeconds = parseInt(e.target.value) || 600;
            // Min 10 seconds, max 3600 seconds (1 hour)
            const validInterval = Math.min(3600, Math.max(10, intervalSeconds));
            refreshIntervalInput.value = validInterval;

            await chrome.storage.local.set({ refreshIntervalSeconds: validInterval });
            console.log(`Refresh interval updated to: ${validInterval} seconds`);

            // Notify background script to update timer (convert to minutes for compatibility)
            chrome.runtime.sendMessage({
                action: 'setAutoRefresh',
                enabled: autoRefreshCheckbox.checked,
                intervalMinutes: validInterval / 60,
                forceRestart: true
            });
        });
    }

    // Countdown timer functions
    function startCountdownDisplay() {
        if (countdownInterval) {
            clearInterval(countdownInterval);
        }

        if (refreshCountdownDiv) {
            refreshCountdownDiv.style.display = 'block';
        }

        countdownInterval = setInterval(async () => {
            try {
                const response = await chrome.runtime.sendMessage({ action: 'getRefreshCountdown' });
                if (response && response.remainingSeconds !== undefined) {
                    const minutes = Math.floor(response.remainingSeconds / 60);
                    const seconds = response.remainingSeconds % 60;
                    const timeStr = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

                    if (countdownTimerSpan) {
                        countdownTimerSpan.textContent = timeStr;
                    }
                }
            } catch (error) {
                console.log('Error getting countdown:', error);
            }
        }, 1000);
    }

    function stopCountdownDisplay() {
        if (countdownInterval) {
            clearInterval(countdownInterval);
            countdownInterval = null;
        }

        if (refreshCountdownDiv) {
            refreshCountdownDiv.style.display = 'none';
        }

        if (countdownTimerSpan) {
            countdownTimerSpan.textContent = '--:--';
        }
    }

    // Restore progress data from storage (persist even when stopped, fallback to uploaded file row count)
    const result = await chrome.storage.local.get(['progressData', 'currentStatus', 'uploadedFileRowCount', 'isRunning']);

    if (result.progressData && result.progressData.total > 0) {
        // Show progress regardless of isRunning state (persist after stop)
        const { current, total } = result.progressData;
        const percentage = (current / total) * 100;
        progressBar.style.width = percentage + '%';
        progress.textContent = `${current}/${total}`;
        // Sync stats card
        const statRowsProcessed = document.getElementById('statRowsProcessed');
        if (statRowsProcessed) statRowsProcessed.textContent = `${current}/${total}`;
    } else if (result.uploadedFileRowCount > 0) {
        progressBar.style.width = '0%';
        progress.textContent = `0/${result.uploadedFileRowCount}`;
        // Sync stats card
        const statRowsProcessed = document.getElementById('statRowsProcessed');
        if (statRowsProcessed) statRowsProcessed.textContent = `0/${result.uploadedFileRowCount}`;
    }

    if (result.currentStatus) {
        // Update status display (truncate long input previews)
        status.textContent = truncatePreview(result.currentStatus);
    }

    // Check if we're on the correct page and if we should auto-start
    chrome.tabs.query({ active: true, currentWindow: true }, async function (tabs) {
        const currentTab = tabs[0];

        // Check if we should auto-start after navigation
        const autoStartData = await chrome.storage.local.get(['shouldAutoStart', 'autoStartRow']);

        if (currentTab.url.includes('aistudio.google.com') && autoStartData.shouldAutoStart) {
            // Clear the flag
            await chrome.storage.local.set({ shouldAutoStart: false });

            // Auto-start collection
            status.textContent = 'Auto-starting collection...';
            const startRow = autoStartData.autoStartRow || 1;
            const endRow = autoStartData.autoStartEndRow || null;

            // Wait a moment for UI to settle
            setTimeout(() => {
                startCollection(startRow, endRow);
            }, 500);
        } else if (!currentTab.url.includes('aistudio.google.com')) {
            status.textContent = 'Click Run to start';
            runBtn.disabled = false;
            stopBtn.disabled = true;
        } else {
            // We're on AI Studio - restore state if any
            await restoreState();
        }
    });

    // Function to restore UI state
    async function restoreState() {
        try {
            const state = await chrome.storage.local.get(['collectionState', 'cityData', 'isRunning', 'multiTabState', 'autoRefreshEnabled']);
            const collectionState = state.collectionState;
            const cityData = state.cityData || [];
            const wasRunning = state.isRunning || false;
            const multiTabState = state.multiTabState;
            const autoRefreshEnabled = state.autoRefreshEnabled || false;

            // Update storage count
            updateStorageCount(cityData.length);

            // Track if we should start countdown
            let shouldStartCountdown = false;

            // Check if we're in multi-tab mode
            if (multiTabState && multiTabState.isActive) {
                // Multi-tab mode is active
                isRunning = true;
                runBtn.style.display = 'block';
                runBtn.disabled = true;
                stopBtn.style.display = 'block';
                stopBtn.disabled = false;
                shouldStartCountdown = true;

                // Restore multi-tab progress
                const current = multiTabState.currentProgress || 0;
                const total = multiTabState.totalKeywords || 0;

                if (total > 0) {
                    const percentage = (current / total) * 100;
                    progressBar.style.width = percentage + '%';
                    progress.textContent = `${current}/${total}`;
                    status.textContent = `Processing in ${multiTabState.totalTabs} tabs...`;
                }
            } else if (collectionState && collectionState.isCollecting) {
                // Single-tab collection is running, restore running UI
                isRunning = true;
                runBtn.style.display = 'block';
                runBtn.disabled = true;
                stopBtn.style.display = 'block';
                stopBtn.disabled = false;
                shouldStartCountdown = true;

                // Restore progress
                const current = collectionState.currentIndex || 0;
                const total = collectionState.totalCities || 0;
                const city = collectionState.currentCity || '-';
                const isLoopCollection = collectionState.isLoopCollection || false;
                const loopIteration = collectionState.loopIteration || 0;

                const actualTotal = collectionState.totalCities || cityList.length || total;
                if (actualTotal > 0) {
                    const percentage = (current / actualTotal) * 100;
                    progressBar.style.width = percentage + '%';
                    progress.textContent = `${current}/${actualTotal}`;

                    let statusMessage = `Processing: ${truncatePreview(city)}`;
                    if (isLoopCollection) {
                        statusMessage = `Loop ${loopIteration} - ${statusMessage}`;
                    }
                    status.textContent = statusMessage;
                }
            } else if (wasRunning && (collectionState || multiTabState)) {
                // FIXED: Only show running state if there's actual collection/multi-tab state
                // If isRunning is true but no collection state, it means it was stopped
                isRunning = true;
                runBtn.style.display = 'block';
                runBtn.disabled = true;
                stopBtn.style.display = 'block';
                stopBtn.disabled = false;
                shouldStartCountdown = true;
                setStatus('Processing...', 'running');
            } else if (cityData.length > 0) {
                setStatus(`Ready - ${cityData.length} cities already collected`, 'ready');
                stopBtn.disabled = true;
            } else {
                setStatus('Ready To Start', 'ready');
                stopBtn.disabled = true;
            }

            // FIXED: If collection is running and auto-refresh is enabled, start countdown display
            // Use autoRefreshEnabled from storage directly (more reliable than checkbox state)
            if (shouldStartCountdown && autoRefreshEnabled) {
                console.log('Restoring countdown display - collection running with auto-refresh');
                startCountdownDisplay();
            }
        } catch (error) {
            console.error('Error restoring state:', error);
        }
    }

    // Email cache helpers (range + TTL)
    async function parseEmailCsv() {
        try {
            const response = await fetch(chrome.runtime.getURL('email.csv'));
            if (!response.ok) {
                throw new Error(`Failed to fetch email.csv: ${response.status} ${response.statusText}`);
            }
            const text = await response.text();
            const lines = text.trim().split(/\r?\n/);
            const accounts = [];
            for (let i = 1; i < lines.length; i++) { // Skip header
                const parts = lines[i].split(',');
                if (parts.length < 3) continue;
                const [name, email, password] = parts.map(p => p.trim());
                if (email && password) {
                    accounts.push({ name, email, password });
                }
            }
            return accounts;
        } catch (err) {
            console.error('Error parsing email.csv:', err);
            return [];
        }
    }

    function sliceEmailAccounts(accounts, startRow, endRow) {
        const startIdx = Math.max(0, (startRow || 1) - 1);
        const endIdx = endRow && endRow > 0 ? Math.max(startIdx + 1, endRow) : accounts.length;
        return accounts.slice(startIdx, endIdx);
    }

    async function ensureEmailCache() {
        try {
            const settings = await chrome.storage.local.get(['emailAccountsCache', 'emailStartRow', 'emailEndRow', 'emailCacheTtlHours']);
            const ttlHours = settings.emailCacheTtlHours || 24;
            const now = Date.now();
            const existing = settings.emailAccountsCache;
            const startRow = settings.emailStartRow || 1;
            const endRow = settings.emailEndRow || null;

            const isRangeSame = existing &&
                existing.rangeStartRow === startRow &&
                ((existing.rangeEndRow || null) === (endRow || null));
            const isFresh = existing && existing.lastUpdated && (now - existing.lastUpdated) < ttlHours * 3600 * 1000;

            if (existing && isRangeSame && isFresh) {
                return existing.accounts || [];
            }

            const accounts = await parseEmailCsv();
            if (!accounts.length) {
                console.warn('Email cache: no accounts parsed from email.csv');
                return [];
            }

            const sliced = sliceEmailAccounts(accounts, startRow, endRow);
            const cachePayload = {
                accounts: sliced,
                rangeStartRow: startRow,
                rangeEndRow: endRow || null,
                lastUpdated: now,
                ttlHours: ttlHours
            };
            await chrome.storage.local.set({ emailAccountsCache: cachePayload });
            console.log(`Email cache updated: ${sliced.length} accounts (rows ${startRow}${endRow ? '-' + endRow : ''}), TTL ${ttlHours}h`);
            return sliced;
        } catch (err) {
            console.error('ensureEmailCache error:', err);
            return [];
        }
    }

    // Run button click handler
    runBtn.addEventListener('click', async function () {
        // Immediately disable Run button and enable Stop button
        runBtn.disabled = true;
        stopBtn.disabled = false;

        // Check if there's a stopped collection to resume
        const { collectionState } = await chrome.storage.local.get(['collectionState']);

        // Resume if we have progress (currentIndex > 0) and know the total
        // Keywords will be reloaded from file - we no longer store them to avoid quota exceeded
        if (collectionState && collectionState.currentIndex > 0 && collectionState.totalCities > 0) {
            // RESUME from saved state
            status.textContent = 'Resuming collection...';
            console.log('▶️ Resuming collection from index', collectionState.currentIndex);

            // Set running state
            await chrome.storage.local.set({ isRunning: true });

            await ensureEmailCache();
            resumeCollection(collectionState);
        } else {
            // FRESH START
            status.textContent = 'Starting...';

            // Immediately save running state to persist across tabs/popup closes
            await chrome.storage.local.set({ isRunning: true });

            const startRowInput = document.getElementById('startRowInput');
            const endRowInput = document.getElementById('endRowInput');
            let startRow = 1;
            if (startRowInput && startRowInput.value) {
                startRow = parseInt(startRowInput.value, 10) || 1;
            }
            let endRow = null;
            if (endRowInput && endRowInput.value) {
                const parsed = parseInt(endRowInput.value, 10);
                endRow = isNaN(parsed) ? null : parsed;
            }
            await ensureEmailCache();
            startCollection(startRow, endRow);
        }
    });

    // Stop button click handler
    stopBtn.addEventListener('click', function () {
        stopCollection();
    });

    // Download button click handler
    downloadBtn.addEventListener('click', function () {
        downloadResults();
    });

    // Clear button click handler
    clearBtn.addEventListener('click', async function () {
        try {
            // Send message to content script to clear progress (ignore if not available)
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab && tab.url && tab.url.includes('aistudio.google.com')) {
                chrome.tabs.sendMessage(tab.id, { action: 'clearProgress' }).catch(() => {
                    // Ignore - content script not loaded
                });
            }

            // Clear UI and all state (full reset)
            await chrome.storage.local.set({
                cityData: [],
                collectionState: null,
                progressData: null,
                shouldAutoStart: false,
                isRunning: false
            });
            updateStorageCount(0);
            progressBar.style.width = '0%';
            progress.textContent = '0/0';

            // Instantly reset processed stats UI
            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) statRowsProcessed.textContent = '0/0';

            status.textContent = 'Storage cleared';
        } catch (e) {
            console.error('Error clearing storage:', e);
            status.textContent = 'Error clearing storage';
        }
    });

    // Reset All button click handler - clears EVERYTHING
    resetBtn.addEventListener('click', async function () {
        // Confirm with user since this is destructive
        if (!confirm('This will reset ALL data, settings, and configurations. Are you sure?')) {
            return;
        }

        try {
            // Send stop message to any running collection
            const tabs = await chrome.tabs.query({ url: 'https://aistudio.google.com/*' });
            for (const tab of tabs) {
                chrome.tabs.sendMessage(tab.id, { action: 'stopCollection' }).catch(() => { });
                chrome.tabs.sendMessage(tab.id, { action: 'clearProgress' }).catch(() => { });
            }

            // Clear ALL storage - complete reset
            await chrome.storage.local.clear();

            // Reset UI to defaults
            updateStorageCount(0);
            progressBar.style.width = '0%';
            progress.textContent = '0/0';
            status.textContent = 'All data and settings reset';

            // Reset form inputs to defaults
            if (repetitionInput) repetitionInput.value = '1';
            if (keywordBatchInput) keywordBatchInput.value = '5';
            if (promptsPerChatInput) promptsPerChatInput.value = '5';
            if (autoCopyResponseCheckbox) autoCopyResponseCheckbox.checked = false;
            if (autoRefreshCheckbox) autoRefreshCheckbox.checked = false;
            if (fileStatus) fileStatus.textContent = '';

            // Reset buttons state
            runBtn.disabled = false;
            stopBtn.disabled = true;

            console.log('🔄 Complete reset performed');
        } catch (e) {
            console.error('Error resetting:', e);
            status.textContent = 'Error resetting: ' + e.message;
        }
    });

    async function startCollection(startRow, endRow) {
        try {
            // Step 1: Always navigate to new_chat page first
            status.textContent = 'Navigating to new chat page...';

            let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            console.log('📍 Popup: Current tab URL:', tab?.url);

            // If not on new_chat, navigate there (create new tab or update existing)
            if (!tab || !tab.url || !tab.url.includes('aistudio.google.com/prompts/new_chat')) {
                console.log('📍 Popup: Not on new_chat page, navigating there...');

                // Save current input values to storage before starting (ensures UI values are used)
                const currentPromptsPerChat = parseInt(promptsPerChatInput?.value) || 5;
                await chrome.storage.local.set({ promptsPerChat: currentPromptsPerChat });
                console.log(`📝 Saved promptsPerChat=${currentPromptsPerChat} before starting`);

                // Get settings BEFORE creating tab (since popup will close)
                const settings = await chrome.storage.local.get(['selectedModels', 'selectedModel', 'selectedPrompt', 'repetitionCount', 'keywordBatchSize']);
                const selectedModels = settings.selectedModels || [settings.selectedModel || 'gemini-2.5-pro'];
                const selectedPrompt = settings.selectedPrompt || 'iftar_sehri_ultra_high_volume';
                const pendingRepetitions = settings.repetitionCount || 1;
                const pendingKeywordBatch = settings.keywordBatchSize || 1;

                // Save pending command to storage BEFORE creating tab
                // This ensures the command is ready when content script initializes
                // Also set isRunning to true so content script knows to start
                await chrome.storage.local.set({
                    isRunning: true,
                    pendingCommand: {
                        action: 'startCollection',
                        rangeStartRow: startRow,
                        rangeEndRow: endRow,
                        selectedModels: selectedModels,
                        modelName: selectedModels[0], // backward compatibility
                        promptKey: selectedPrompt,
                        repetitionCount: pendingRepetitions,
                        keywordBatchSize: pendingKeywordBatch,
                        timestamp: Date.now(),
                        targetTabId: null // Will be updated after tab creation
                    }
                });
                console.log('💾 Saved pendingCommand and isRunning=true to storage');

                // Now create tab - content script will find the pending command
                const newTab = await chrome.tabs.create({
                    url: 'https://aistudio.google.com/prompts/new_chat',
                    active: true
                });

                console.log(`✅ Created tab ${newTab.id} for collection`);

                // Update the pending command with the correct tab ID
                const { pendingCommand } = await chrome.storage.local.get(['pendingCommand']);
                if (pendingCommand) {
                    pendingCommand.targetTabId = newTab.id;
                    await chrome.storage.local.set({ pendingCommand });
                }

                console.log('💾 Saved pending command for authorized tab:', newTab.id);
                // Popup has closed - content script will check for pending command and auto-start
                return; // Exit early - don't run unreliable code after popup closes
            }

            // Already on new_chat page - popup stays open, can send message directly
            console.log('📍 Popup: Already on new_chat page, sending direct message');
            // Wait for content script to auto-inject
            await new Promise(resolve => setTimeout(resolve, 3000));

            // Wait for content script to be ready
            status.textContent = 'Waiting for content script to initialize...';
            console.log('📍 Popup: Waiting for content script to be ready...');
            let contentScriptReady = false;
            let readyAttempts = 0;
            const maxReadyAttempts = 15;

            while (!contentScriptReady && readyAttempts < maxReadyAttempts) {
                try {
                    const pingResponse = await chrome.tabs.sendMessage(tab.id, { action: 'ping' });
                    if (pingResponse && pingResponse.pong) {
                        contentScriptReady = true;
                        console.log('✅ Popup: Content script responded to ping');
                    }
                } catch (err) {
                    readyAttempts++;
                    console.log(`Popup: Content script not ready yet, attempt ${readyAttempts}/${maxReadyAttempts}`, err.message);
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            if (!contentScriptReady) {
                throw new Error('Content script failed to initialize. Please reload the page and try again.');
            }

            console.log('✅ Popup: Content script ready - starting collection...');
            status.textContent = 'Starting collection...';

            // Get settings
            const settings = await chrome.storage.local.get(['repetitionCount', 'keywordBatchSize', 'selectedModels', 'selectedModel', 'selectedPrompt']);
            const repetitionCount = settings.repetitionCount || 1;
            const keywordsPerPrompt = settings.keywordBatchSize || 1; // ADDED: Get keywordsPerPrompt from storage
            const selectedModels = settings.selectedModels || [settings.selectedModel || 'gemini-2.5-pro']; // Get selected models array
            const selectedPrompt = settings.selectedPrompt || 'iftar_sehri_ultra_high_volume'; // Get selected prompt

            // Load keywords from uploaded file first, then bundled resources
            let uniqueCities = [];
            const { uploadedExcelFile, uploadedFileName } = await chrome.storage.local.get(['uploadedExcelFile', 'uploadedFileName']);

            if (uploadedExcelFile && uploadedFileName) {
                try {
                    console.log(`Popup: Loading uploaded file: ${uploadedFileName}`);

                    // Decode base64 to bytes
                    const binaryString = atob(uploadedExcelFile);
                    const bytes = new Uint8Array(binaryString.length);
                    for (let i = 0; i < binaryString.length; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }

                    const lowerName = uploadedFileName.toLowerCase();
                    if (lowerName.endsWith('.csv')) {
                        // Parse uploaded CSV text
                        const csvText = new TextDecoder().decode(bytes);
                        const lines = csvText.split('\n');
                        for (let i = 0; i < lines.length; i++) {
                            const line = lines[i].trim();
                            if (line && !line.startsWith('#')) {
                                const city = line.replace(/^["']|["']$/g, '').trim();
                                if (city) {
                                    uniqueCities.push(city);
                                }
                            }
                        }
                    } else {
                        // Parse uploaded Excel file
                        const workbook = XLSX.read(bytes, { type: 'array' });
                        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
                            throw new Error('No sheets found in uploaded Excel file');
                        }
                        const firstSheetName = workbook.SheetNames[0];
                        const worksheet = workbook.Sheets[firstSheetName];
                        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                        if (!jsonData || jsonData.length === 0) {
                            throw new Error('No data found in uploaded Excel sheet');
                        }

                        // Extract keywords from first column (preserve duplicates/order)
                        for (let i = 0; i < jsonData.length; i++) {
                            const row = jsonData[i];
                            if (!row || row.length === 0) continue;
                            const cellValue = row[0];
                            if (cellValue !== undefined && cellValue !== null && cellValue !== '') {
                                const keyword = String(cellValue).trim();
                                if (keyword) {
                                    uniqueCities.push(keyword);
                                }
                            }
                        }
                    }

                    console.log(`Popup: Loaded ${uniqueCities.length} keywords from uploaded file`);
                } catch (uploadError) {
                    console.warn('Popup: Failed to load uploaded file, falling back to bundled resources:', uploadError);
                }
            }

            // If no uploaded file or parsing failed, fallback to bundled Excel/CSV
            if (uniqueCities.length === 0) {
                try {
                    console.log('Popup: Attempting to load Excel file: input.xlsx');
                    const response = await fetch(chrome.runtime.getURL('input.xlsx'));

                    if (!response.ok) {
                        throw new Error(`Failed to fetch Excel file: ${response.status} ${response.statusText}`);
                    }

                    const arrayBuffer = await response.arrayBuffer();
                    console.log('Popup: Excel file loaded, size:', arrayBuffer.byteLength, 'bytes');

                    if (arrayBuffer.byteLength === 0) {
                        throw new Error('Excel file is empty');
                    }

                    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
                    console.log('Popup: Excel workbook loaded, sheets:', workbook.SheetNames);

                    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
                        throw new Error('No sheets found in Excel file');
                    }

                    // Get first worksheet
                    const firstSheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[firstSheetName];
                    console.log('Popup: Using sheet:', firstSheetName);

                    // Convert to JSON
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                    console.log('Popup: Excel data converted to JSON, rows:', jsonData.length);

                    if (!jsonData || jsonData.length === 0) {
                        throw new Error('No data found in Excel sheet');
                    }

                    // Extract keywords from first column (preserve duplicates/order)
                    for (let i = 0; i < jsonData.length; i++) {
                        const row = jsonData[i];
                        if (!row || row.length === 0) continue;

                        const cellValue = row[0]; // First column
                        if (cellValue !== undefined && cellValue !== null && cellValue !== '') {
                            const keyword = String(cellValue).trim();
                            if (keyword) {
                                uniqueCities.push(keyword);
                            }
                        }
                    }

                    console.log('Popup: Extracted keywords:', uniqueCities.slice(0, 5), '... total:', uniqueCities.length);

                    if (uniqueCities.length === 0) {
                        throw new Error('No valid keywords found in Excel file');
                    }

                    console.log(`Loaded ${uniqueCities.length} keywords from Excel file`);
                } catch (excelError) {
                    console.warn('Popup: Failed to load Excel file, falling back to CSV:', excelError);

                    // Fallback to CSV if Excel loading fails
                    try {
                        const response = await fetch(chrome.runtime.getURL('input.csv'));
                        if (!response.ok) {
                            throw new Error(`Failed to fetch CSV file: ${response.status} ${response.statusText}`);
                        }
                        const csvText = await response.text();
                        const lines = csvText.split('\n');

                        for (let i = 0; i < lines.length; i++) {
                            const line = lines[i].trim();
                            if (line && !line.startsWith('#')) {
                                const city = line.replace(/^["']|["']$/g, '').trim();
                                if (city) {
                                    uniqueCities.push(city);
                                }
                            }
                        }

                        console.log(`Loaded ${uniqueCities.length} keywords from CSV file`);
                    } catch (csvError) {
                        console.warn('Popup: Failed to load CSV file:', csvError);

                        // If both Excel and CSV fail, create a default list
                        console.log('Popup: Creating default keyword list as fallback...');
                        uniqueCities = ['default keyword'];
                        console.log(`Created default list with ${uniqueCities.length} keywords`);
                    }
                }
            }

            // Apply row range (1-based inclusive). End row optional.
            const totalRows = uniqueCities.length;
            const userStartRow = Math.max(1, startRow || 1);
            const userEndRow = endRow ? Math.max(userStartRow, Math.min(endRow, totalRows)) : totalRows;
            const rangeLength = Math.max(0, userEndRow - userStartRow + 1);

            // FIX: With row filtering applied BEFORE repetition in loadCityList,
            // the filtered list starts at index 0 and has rangeLength * repetitionCount items
            const totalKeywords = rangeLength * repetitionCount;

            if (totalKeywords === 0) {
                status.textContent = 'No keywords found in input file for the selected range';
                // Clear running state if no keywords found
                await chrome.storage.local.set({ isRunning: false });
                return;
            }

            // Save current input values to storage before starting (ensures UI values are used)
            const currentPromptsPerChat = parseInt(promptsPerChatInput?.value) || 5;
            await chrome.storage.local.set({ promptsPerChat: currentPromptsPerChat });
            console.log(`📝 Saved promptsPerChat=${currentPromptsPerChat} before starting`);

            isRunning = true;
            runBtn.style.display = 'block';
            runBtn.disabled = true;
            stopBtn.style.display = 'block';
            stopBtn.disabled = false;
            status.textContent = 'Starting collection...';

            // Send message to content script with retry logic
            let response = null;
            let retries = 3;
            let lastError = null;

            while (retries > 0 && !response) {
                try {
                    console.log('📨 Popup: Sending startCollection message to content script...');
                    response = await chrome.tabs.sendMessage(tab.id, {
                        action: 'startCollection',
                        rangeStartRow: userStartRow, // 1-based row from UI (unique rows)
                        rangeEndRow: userEndRow || null,
                        selectedModels: selectedModels,
                        modelName: selectedModels[0], // backward compatibility
                        selectedPrompt: selectedPrompt,
                        repetitionCount: repetitionCount
                    });
                    console.log('✅ Popup: Received response from startCollection:', response);
                    break; // Success, exit loop
                } catch (err) {
                    lastError = err;
                    retries--;
                    console.log(`Popup: Message send failed (${retries} retries left):`, err.message);

                    if (retries > 0) {
                        // Wait and retry without re-injecting
                        await new Promise(resolve => setTimeout(resolve, 1000));
                    }
                }
            }

            if (!response) {
                throw new Error(`Could not connect to AI Studio page. Please refresh the page and try again. (${lastError?.message || 'Unknown error'})`);
            }

            if (response && response.success) {
                status.textContent = 'Collection started - processing keywords...';
            } else {
                throw new Error(response?.error || 'Failed to start collection');
            }
        } catch (error) {
            console.error('Error starting collection:', error);
            status.textContent = 'Error: ' + error.message;
            isRunning = false;
            runBtn.style.display = 'block';
            runBtn.disabled = false;
            stopBtn.style.display = 'block';
            stopBtn.disabled = true;

            // Clear running state and auto-start flag on error
            await chrome.storage.local.set({
                isRunning: false,
                shouldAutoStart: false
            });
        }
    }

    // Resume collection from saved state
    async function resumeCollection(savedState) {
        try {
            status.textContent = 'Resuming collection...';

            let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

            // If not on new_chat, navigate there first
            if (!tab || !tab.url || !tab.url.includes('aistudio.google.com/prompts/new_chat')) {
                console.log('📍 Not on new_chat page, navigating there for resume...');

                // Save current input values to storage before resuming (ensures UI values are used)
                const currentPromptsPerChat = parseInt(promptsPerChatInput?.value) || 5;
                await chrome.storage.local.set({ promptsPerChat: currentPromptsPerChat });
                console.log(`📝 Saved promptsPerChat=${currentPromptsPerChat} before resuming`);

                // Get settings for resume
                const settings = await chrome.storage.local.get(['selectedModels', 'selectedModel', 'selectedPrompt', 'keywordBatchSize']);
                const selectedModels = settings.selectedModels || [settings.selectedModel || 'gemini-2.5-pro'];

                // Create tab first
                const newTab = await chrome.tabs.create({
                    url: 'https://aistudio.google.com/prompts/new_chat',
                    active: true
                });

                console.log(`✅ Created tab ${newTab.id} for resume`);

                // Save pending resume command
                await chrome.storage.local.set({
                    pendingCommand: {
                        action: 'resumeCollection',
                        state: savedState,
                        selectedModels: selectedModels,
                        modelName: selectedModels[0], // backward compatibility
                        promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                        keywordBatchSize: settings.keywordBatchSize || 1,
                        timestamp: Date.now(),
                        targetTabId: newTab.id
                    }
                });

                console.log('💾 Saved pending resume command');
                return;
            }

            // Already on new_chat page - send resume message directly
            await new Promise(resolve => setTimeout(resolve, 3000));

            // Wait for content script to be ready
            status.textContent = 'Waiting for content script...';
            let contentScriptReady = false;
            let readyAttempts = 0;
            const maxReadyAttempts = 15;

            while (!contentScriptReady && readyAttempts < maxReadyAttempts) {
                try {
                    const pingResponse = await chrome.tabs.sendMessage(tab.id, { action: 'ping' });
                    if (pingResponse && pingResponse.pong) {
                        contentScriptReady = true;
                    }
                } catch (err) {
                    readyAttempts++;
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            if (!contentScriptReady) {
                throw new Error('Content script failed to initialize. Please reload and try again.');
            }

            // Get settings
            const settings = await chrome.storage.local.get(['selectedModels', 'selectedModel', 'selectedPrompt', 'keywordBatchSize']);
            const selectedModels = settings.selectedModels || [settings.selectedModel || 'gemini-2.5-pro'];

            console.log('▶️ Sending resume message to content script');
            status.textContent = 'Resuming from keyword ' + (savedState.currentIndex + 1) + '...';

            // Send resume message to content script
            chrome.tabs.sendMessage(tab.id, {
                action: 'resumeCollection',
                state: savedState,
                selectedModels: selectedModels,
                modelName: selectedModels[0], // backward compatibility
                promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                keywordBatchSize: settings.keywordBatchSize || 1
            });

        } catch (error) {
            console.error('Error resuming collection:', error);
            status.textContent = 'Error: ' + error.message;
            isRunning = false;
            runBtn.disabled = false;
            stopBtn.disabled = true;

            await chrome.storage.local.set({
                isRunning: false
            });
        }
    }

    async function stopCollection() {
        console.log('🛑 Stop button clicked - sending stop signal');

        // Disable stop button immediately to prevent double-clicks
        stopBtn.disabled = true;
        status.textContent = 'Stopping collection...';

        try {
            // Get current states to preserve data but mark as stopped
            const currentState = await chrome.storage.local.get(['collectionState', 'multiTabState']);

            // Update collectionState to mark as not collecting (preserve for resume)
            if (currentState.collectionState) {
                currentState.collectionState.isCollecting = false;
            }

            // Update multiTabState to mark as not active
            if (currentState.multiTabState) {
                currentState.multiTabState.isActive = false;
            }

            // Save updated states
            await chrome.storage.local.set({
                isRunning: false,
                shouldAutoStart: false, // Clear auto-start flag
                collectionState: currentState.collectionState || null,
                multiTabState: currentState.multiTabState || null
            });

            // CRITICAL: Clear all rate-limit states to prevent
            // the extension from hijacking manual sign-in attempts after stopping
            await chrome.storage.local.remove([
                'rateLimitCollectionState',
                'rateLimitSavedConfig',
                'refreshState'
            ]);
            console.log('✅ Cleared running state and recovery states from storage');

            // Send IMMEDIATE stop message to ALL tabs (not just active)
            const tabs = await chrome.tabs.query({ url: 'https://aistudio.google.com/*' });
            console.log(`📤 Sending stop signal to ${tabs.length} tabs`);

            const stopPromises = tabs.map(tab =>
                chrome.tabs.sendMessage(tab.id, { action: 'stopCollection' })
                    .catch(err => console.log(`Could not send stop to tab ${tab.id}:`, err))
            );

            await Promise.allSettled(stopPromises);
            console.log('✅ Stop signals sent to all tabs');

            // Notify background script to stop any timers
            chrome.runtime.sendMessage({ action: 'stopMultiTabCollection' })
                .catch(err => console.log('Could not notify background:', err));

            // Wait a moment for content scripts to process stop
            await new Promise(resolve => setTimeout(resolve, 500));
            await chrome.storage.local.set({
                isRunning: false
            });
            // Clear recovery states again to ensure they're removed
            await chrome.storage.local.remove([
                'rateLimitCollectionState',
                'rateLimitSavedConfig',
                'refreshState'
            ]);

            // Update UI state
            isRunning = false;
            runBtn.style.display = 'block';
            runBtn.disabled = false;
            stopBtn.style.display = 'block';
            stopBtn.disabled = true;
            setStatus('Collection stopped - click Run to resume', 'ready');

            // Stop countdown display
            stopCountdownDisplay();

            console.log('🛑 Collection stopped successfully');
        } catch (error) {
            console.error('Error stopping collection:', error);

            // Still update UI even if there's an error
            isRunning = false;
            runBtn.style.display = 'block';
            runBtn.disabled = false;
            stopBtn.style.display = 'block';
            stopBtn.disabled = true;
            setStatus('Collection stopped (with errors)', 'error');

            // Stop countdown display
            stopCountdownDisplay();
        }
    }

    async function downloadResults() {
        try {
            // Get data, column headers, and metadata from storage
            const result = await chrome.storage.local.get([
                'cityData',
                'columnHeaders',
                'uploadedFileName',
                'selectedPrompt'
            ]);
            const cityData = result.cityData || [];
            const columnHeaders = result.columnHeaders || [];

            if (cityData.length === 0) {
                status.textContent = 'No data to download';
                return;
            }

            // Convert to CSV with actual column headers
            const csv = convertToCSV(cityData, columnHeaders);

            // Build descriptive filename
            const filenameParts = [];

            // 1. Input file name (without extension, sanitized)
            if (result.uploadedFileName) {
                const inputName = result.uploadedFileName
                    .replace(/\.(xlsx|xls|csv)$/i, '')
                    .replace(/\s*\(default\)\s*/i, '')
                    .replace(/[^a-zA-Z0-9-_]/g, '_')
                    .replace(/_+/g, '_')
                    .substring(0, 30);
                filenameParts.push(inputName);
            } else {
                filenameParts.push('ai_studio');
            }

            // 2. Range - determine from actual data row numbers
            const rowNumbers = cityData
                .map(r => r.rowNumber)
                .filter(n => n !== undefined && n !== null && !isNaN(n));
            if (rowNumbers.length > 0) {
                const minRow = Math.min(...rowNumbers);
                const maxRow = Math.max(...rowNumbers);
                filenameParts.push(`rows${minRow}-${maxRow}`);
            }

            // 3. System prompt name (shortened, sanitized)
            if (result.selectedPrompt) {
                const promptName = result.selectedPrompt
                    .replace(/_/g, '-')
                    .substring(0, 25);
                filenameParts.push(promptName);
            }

            // 4. Date
            filenameParts.push(new Date().toISOString().split('T')[0]);

            const filename = filenameParts.join('_') + '.csv';

            // Download file
            const blob = new Blob([csv], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            status.textContent = `Downloaded ${cityData.length} records`;
        } catch (error) {
            console.error('Error downloading results:', error);
            status.textContent = 'Error downloading results';
        }
    }

    // Optimized convertToCSV for large datasets
    function convertToCSV(data, columnHeaders = []) {
        if (data.length === 0) return '';

        // ADDED: Sort data by rowNumber before converting to CSV
        const sortedData = [...data].sort((a, b) => {
            const rowA = a.rowNumber || 0;
            const rowB = b.rowNumber || 0;
            return rowA - rowB;
        });

        // Check for dynamic columns (col1, col2, etc.) - no limit on column count
        const hasFlexibleCols = sortedData.some(r => r.col1);

        // Detect max flexible columns used dynamically
        let maxFlexCols = 0;
        if (hasFlexibleCols) {
            sortedData.forEach(r => {
                // Find the highest column number dynamically
                Object.keys(r).forEach(key => {
                    const match = key.match(/^col(\d+)$/);
                    if (match && r[key]) {
                        maxFlexCols = Math.max(maxFlexCols, parseInt(match[1], 10));
                    }
                });
            });
        }

        const hasStructured = !hasFlexibleCols && sortedData.some(r => r.format === 'table-row' || r.format === 'table' || (r.englishKW || r.localTone || r.misspell || r.cityKW || r.popularUrl));

        // Check for paragraph format data
        const hasParagraphFormat = sortedData.some(r => r.format === 'paragraph');

        // Check for JSON format data
        const hasJSONFormat = sortedData.some(r => r.format === 'json');

        let headers;
        if (hasFlexibleCols && maxFlexCols > 0) {
            // Use actual column headers from the parsed table if available
            headers = ['type', 'Row_Number', 'Tab_ID'];
            for (let i = 1; i <= maxFlexCols; i++) {
                // Use the actual header name if available, otherwise fallback to Column_N
                const actualHeader = columnHeaders[i - 1] || `Column_${i}`;
                headers.push(actualHeader);
            }
            headers.push('Timestamp');
        } else if (hasStructured) {
            headers = ['type', 'Row_Number', 'Tab_ID', 'Input_Country', 'English KW', 'local tone', 'misspell', 'city kw', 'popular url', 'Timestamp'];
        } else if (hasParagraphFormat) {
            headers = ['type', 'Row_Number', 'Tab_ID', 'Keyword', 'Response', 'Timestamp'];
        } else if (hasJSONFormat) {
            headers = ['type', 'Row_Number', 'Tab_ID', 'Keyword', 'JSON_Data', 'Timestamp'];
        } else {
            headers = ['type', 'Row_Number', 'Tab_ID', 'City', 'Response', 'Timestamp'];
        }

        const csvRows = [headers.join(',')];
        const escape = (val) => {
            const str = String(val ?? '').replace(/"/g, '""');
            return `"${str.replace(/\r?\n/g, ' ')}"`;
        };

        const chunkSize = 1000;
        for (let i = 0; i < sortedData.length; i += chunkSize) {
            const chunk = sortedData.slice(i, i + chunkSize);
            chunk.forEach(row => {
                if (hasFlexibleCols && maxFlexCols > 0) {
                    // Flexible column export
                    const values = [
                        escape('ai_studio'),
                        escape(row.rowNumber || ''),
                        escape(row.tabId || 1)
                    ];
                    for (let j = 1; j <= maxFlexCols; j++) {
                        values.push(escape(row[`col${j}`] || ''));
                    }
                    values.push(escape(row.timestamp || ''));
                    csvRows.push(values.join(','));
                } else if (hasStructured) {
                    const values = [
                        escape('ai_studio'),
                        escape(row.rowNumber || ''),
                        escape(row.tabId || 1),
                        escape(row.inputCountry || row.city || ''),
                        escape(row.englishKW || ''),
                        escape(row.localTone || ''),
                        escape(row.misspell || ''),
                        escape(row.cityKW || ''),
                        escape(row.popularUrl || ''),
                        escape(row.timestamp || '')
                    ];
                    csvRows.push(values.join(','));
                } else if (row.format === 'paragraph') {
                    // Paragraph format - each response is its own row
                    const values = [
                        escape('ai_studio'),
                        escape(row.rowNumber || ''),
                        escape(row.tabId || 1),
                        escape(row.keyword || ''),
                        escape(row.text || ''),
                        escape(row.timestamp || '')
                    ];
                    csvRows.push(values.join(','));
                } else if (row.format === 'json') {
                    // JSON format - stringify the data
                    const values = [
                        escape('ai_studio'),
                        escape(row.rowNumber || ''),
                        escape(row.tabId || 1),
                        escape(row.keyword || ''),
                        escape(typeof row.data === 'object' ? JSON.stringify(row.data) : row.data || ''),
                        escape(row.timestamp || '')
                    ];
                    csvRows.push(values.join(','));
                } else {
                    const values = [
                        escape('ai_studio'),
                        escape(row.rowNumber || ''),
                        escape(row.tabId || 1),
                        escape(row.city || row.keyword || ''),
                        escape(row.response || row.text || ''),
                        escape(row.timestamp || '')
                    ];
                    csvRows.push(values.join(','));
                }
            });
        }
        return csvRows.join('\n');
    }

    // Listen for updates from content script
    chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
        if (request.action === 'collectionStopped') {
            // Update UI immediately when collection is stopped
            isRunning = false;
            runBtn.style.display = 'block';
            runBtn.disabled = false;
            stopBtn.style.display = 'block';
            stopBtn.disabled = true;
            setStatus('Collection stopped', 'ready');

            // Stop countdown display
            stopCountdownDisplay();

            console.log('✅ UI updated after collection stopped');
        } else if (request.action === 'updateStatus') {
            setStatus(truncatePreview(request.message), 'running');
        } else if (request.action === 'updateProgress') {
            const percentage = (request.current / request.total) * 100;
            progressBar.style.width = percentage + '%';
            progress.textContent = `${request.current}/${request.total}`;
            // Update stats card
            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) statRowsProcessed.textContent = `${request.current}/${request.total}`;
        } else if (request.action === 'collectionComplete') {
            isRunning = false;
            runBtn.style.display = 'block';
            runBtn.disabled = false;
            stopBtn.style.display = 'block';
            stopBtn.disabled = true;

            // Stop countdown display
            stopCountdownDisplay();

            // Clear running state and auto-start flag from storage
            chrome.storage.local.set({
                isRunning: false,
                shouldAutoStart: false
            });

            let completeMessage = `Collection complete! Processed ${request.total} cities`;
            if (request.loopIterations && request.loopIterations > 0) {
                completeMessage += ` (${request.loopIterations} loop iterations)`;
            }
            setStatus(completeMessage, 'complete');

            // Clear collection state
            chrome.storage.local.set({ collectionState: null });

            // Auto-download if enabled
            chrome.storage.local.get(['autoDownloadOnComplete'], async (result) => {
                if (result.autoDownloadOnComplete) {
                    console.log('Auto-download on complete triggered');
                    await downloadResults();
                }
            });
        } else if (request.action === 'autoDownload') {
            // Auto-download triggered by storage quota
            if (request.data && request.data.length > 0) {
                (async () => {
                    const { columnHeaders = [] } = await chrome.storage.local.get(['columnHeaders']);
                    const csv = convertToCSV(request.data, columnHeaders);
                    const blob = new Blob([csv], { type: 'text/csv' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
                    a.download = `ai_studio_auto_backup_${timestamp}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    status.textContent = `Auto-downloaded ${request.count} rows (storage quota management)`;
                })();
            }
        } else if (request.action === 'autoDownloadForInput') {
            // Auto-download triggered by duplicate input completion
            if (request.data && request.data.length > 0) {
                (async () => {
                    const { columnHeaders = [] } = await chrome.storage.local.get(['columnHeaders']);
                    const csv = convertToCSV(request.data, columnHeaders);
                    const blob = new Blob([csv], { type: 'text/csv' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    // Use the input name as the filename
                    a.download = `${request.inputName}.csv`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    status.textContent = `Auto-downloaded ${request.count} rows for input "${request.inputName}"`;
                })();
            }
        }
    });

    // Listen to storage changes to keep count updated live
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local') {
            if (changes.cityData) {
                const newVal = changes.cityData.newValue || [];
                updateStorageCount(newVal.length);
            }
            // FIX: Update UI when isRunning changes (e.g., collection completes)
            if (changes.isRunning && changes.isRunning.newValue === false && isRunning) {
                console.log('🔔 Storage: isRunning changed to false, updating UI');
                isRunning = false;
                runBtn.style.display = 'block';
                runBtn.disabled = false;
                stopBtn.style.display = 'block';
                stopBtn.disabled = true;
                stopCountdownDisplay();
            }
        }
    });

    // Load initial data count
    chrome.storage.local.get(['cityData'], function (result) {
        const cityData = result.cityData || [];
        if (cityData.length > 0) {
            status.textContent = `Ready - ${cityData.length} cities already collected`;
        }
        updateStorageCount(cityData.length);
    });

    function updateStorageCount(n) {
        if (storageCount) storageCount.textContent = `Stored: ${n} rows`;
        // Update stats card
        const statRowsStored = document.getElementById('statRowsStored');
        if (statRowsStored) statRowsStored.textContent = n.toLocaleString();
    }
});
