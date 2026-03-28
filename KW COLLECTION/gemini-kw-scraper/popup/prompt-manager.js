// Gemini KW Scraper - Popup Prompt Manager Module
// Handles prompt editing, creation, deletion, and management

if (typeof window.PopupPromptManager === 'undefined') {
    window.PopupPromptManager = {
        // State
        systemPromptsLibrary: null,
        currentPromptKey: 'iftar_sehri_ultra_high_volume',
        originalPromptText: '',
        isBuiltInPrompt: true,
        currentPromptName: '',

        // DOM elements (set during init)
        elements: {},

        // Initialize the prompt manager
        init(elements) {
            this.elements = elements;
            this.initBuiltInSectionToggle();
            this.initUserPromptsSectionToggle();
            this.setupEventListeners();
            this.loadSystemPromptsLibrary();
            console.log('[PopupPromptManager] Prompt manager initialized');
        },

        // Initialize built-in prompts section collapse/expand
        async initBuiltInSectionToggle() {
            const toggleBtn = document.getElementById('builtinPromptsToggle');
            const builtInContainer = document.getElementById('builtinPromptsContainer');
            if (!toggleBtn || !builtInContainer) return;

            const { builtInPromptsCollapsed } = await chrome.storage.local.get(['builtInPromptsCollapsed']);
            const isCollapsed = builtInPromptsCollapsed !== undefined ? builtInPromptsCollapsed : true;
            this.setBuiltInSectionCollapsed(isCollapsed);

            toggleBtn.addEventListener('click', async () => {
                const currentlyCollapsed = toggleBtn.getAttribute('data-collapsed') === 'true';
                const nextCollapsed = !currentlyCollapsed;
                this.setBuiltInSectionCollapsed(nextCollapsed);
                await chrome.storage.local.set({ builtInPromptsCollapsed: nextCollapsed });
            });
        },

        // Set built-in prompts section collapsed state
        setBuiltInSectionCollapsed(isCollapsed) {
            const toggleBtn = document.getElementById('builtinPromptsToggle');
            const builtInContainer = document.getElementById('builtinPromptsContainer');
            if (!toggleBtn || !builtInContainer) return;

            toggleBtn.setAttribute('data-collapsed', isCollapsed ? 'true' : 'false');
            toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
            builtInContainer.classList.toggle('is-collapsed', isCollapsed);
        },

        // Initialize user prompts section collapse/expand
        async initUserPromptsSectionToggle() {
            const toggleBtn = document.getElementById('userPromptsToggle');
            const userPromptsBody = document.getElementById('userPromptsBody');
            if (!toggleBtn || !userPromptsBody) return;

            const { userPromptsCollapsed } = await chrome.storage.local.get(['userPromptsCollapsed']);
            const isCollapsed = userPromptsCollapsed !== undefined ? userPromptsCollapsed : false;
            this.setUserPromptsSectionCollapsed(isCollapsed);

            toggleBtn.addEventListener('click', async () => {
                const currentlyCollapsed = toggleBtn.getAttribute('data-collapsed') === 'true';
                const nextCollapsed = !currentlyCollapsed;
                this.setUserPromptsSectionCollapsed(nextCollapsed);
                await chrome.storage.local.set({ userPromptsCollapsed: nextCollapsed });
            });
        },

        // Set user prompts section collapsed state
        setUserPromptsSectionCollapsed(isCollapsed) {
            const toggleBtn = document.getElementById('userPromptsToggle');
            const userPromptsBody = document.getElementById('userPromptsBody');
            if (!toggleBtn || !userPromptsBody) return;

            toggleBtn.setAttribute('data-collapsed', isCollapsed ? 'true' : 'false');
            toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
            userPromptsBody.classList.toggle('is-collapsed', isCollapsed);
        },

        // Setup all event listeners
        setupEventListeners() {
            const {
                closePromptEditorBtn,
                resetPromptBtn,
                saveAsNewPromptBtn,
                deletePromptBtn,
                updatePromptBtn,
                createNewPromptBtn,
                downloadCurrentPromptBtn,
                downloadAllPromptsBtn
            } = this.elements;

            // Close editor button
            if (closePromptEditorBtn) {
                closePromptEditorBtn.addEventListener('click', () => this.hideEditor());
            }

            // Reset button
            if (resetPromptBtn) {
                resetPromptBtn.addEventListener('click', () => this.resetPrompt());
            }

            // Save as new button
            if (saveAsNewPromptBtn) {
                saveAsNewPromptBtn.addEventListener('click', () => this.saveAsNew());
            }

            // Delete button
            if (deletePromptBtn) {
                deletePromptBtn.addEventListener('click', () => this.deleteCurrentPrompt());
            }

            // Update button
            if (updatePromptBtn) {
                updatePromptBtn.addEventListener('click', () => this.updatePrompt());
            }

            // Create new button
            if (createNewPromptBtn) {
                createNewPromptBtn.addEventListener('click', () => this.startNewPrompt());
            }

            // Download current prompt
            if (downloadCurrentPromptBtn) {
                downloadCurrentPromptBtn.addEventListener('click', () => this.downloadCurrentPrompt());
            }

            // Download all prompts
            if (downloadAllPromptsBtn) {
                downloadAllPromptsBtn.addEventListener('click', () => this.downloadAllPrompts());
            }

            // Keyboard shortcuts
            document.addEventListener('keydown', (e) => this.handleKeydown(e));

            // Prompt selection change (via event delegation)
            document.addEventListener('change', async (e) => {
                if (e.target.name === 'promptSelect') {
                    const selectedPrompt = e.target.value;
                    await chrome.storage.local.set({ selectedPrompt });
                    console.log('Prompt selected:', selectedPrompt);
                }
            });

            // Prompt card action icons (edit/view/delete)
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
                    this.showEditor(promptId, promptCard);
                } else if (action === 'delete') {
                    e.preventDefault();
                    e.stopPropagation();
                    await this.deletePromptById(promptId);
                }
            });
        },

        // Handle keyboard shortcuts
        handleKeydown(e) {
            const { promptEditorSection } = this.elements;
            if (!promptEditorSection || promptEditorSection.style.display === 'none') return;

            // Esc to close editor
            if (e.key === 'Escape') {
                e.preventDefault();
                this.hideEditor();
                return;
            }

            // Ctrl+S / Cmd+S to save
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                const { updatePromptBtn, saveAsNewPromptBtn } = this.elements;
                if (updatePromptBtn && updatePromptBtn.style.display !== 'none') {
                    updatePromptBtn.click();
                } else if (saveAsNewPromptBtn && saveAsNewPromptBtn.style.display !== 'none') {
                    saveAsNewPromptBtn.click();
                }
            }
        },

        // Load system prompts library
        async loadSystemPromptsLibrary() {
            try {
                const response = await fetch(chrome.runtime.getURL('data/system_prompts.json'));
                const jsonData = await response.json();

                this.systemPromptsLibrary = {};
                jsonData.prayer_time_prompts.forEach(prompt => {
                    this.systemPromptsLibrary[prompt.id] = {
                        title: prompt.title,
                        role: prompt.role,
                        prompt: prompt.system_prompt,
                        isBuiltIn: true
                    };
                });

                // Dynamically render built-in prompts from JSON
                this.renderBuiltinPrompts(jsonData);

                // Load custom prompt from data/system_prompt.txt
                await this.loadCustomPromptFromFile();

                // Load user prompts from storage
                const { userPrompts } = await chrome.storage.local.get(['userPrompts']);
                if (userPrompts && Object.keys(userPrompts).length > 0) {
                    Object.keys(userPrompts).forEach(key => {
                        this.systemPromptsLibrary[key] = {
                            ...userPrompts[key],
                            isBuiltIn: false
                        };
                    });
                    this.refreshUserPromptsUI(userPrompts);
                    console.log(`Loaded ${Object.keys(userPrompts).length} custom prompts`);
                }

                // Restore saved selection
                await this.loadSavedPromptSelection();
            } catch (error) {
                console.error('Error loading system prompts:', error);
            }
        },

        // Load custom prompt from data/system_prompt.txt file
        async loadCustomPromptFromFile() {
            try {
                const customPromptResponse = await fetch(chrome.runtime.getURL('data/system_prompt.txt'));
                if (customPromptResponse.ok) {
                    const customPromptText = await customPromptResponse.text();
                    if (customPromptText.trim()) {
                        // Extract title from first line if it starts with #
                        let customTitle = 'Custom Prompt';
                        const lines = customPromptText.split('\n');
                        if (lines[0] && lines[0].startsWith('#')) {
                            customTitle = lines[0].replace(/^#+\s*/, '').replace(/[:#]+.*$/, '').trim() || 'Custom Prompt';
                        }

                        this.systemPromptsLibrary['custom_prompt'] = {
                            title: customTitle,
                            role: 'Custom System Prompt',
                            prompt: customPromptText,
                            isBuiltIn: false,
                            isCustomFile: true
                        };

                        // Update UI with custom prompt info
                        const customPromptTitle = document.getElementById('customPromptTitle');
                        const customPromptDesc = document.getElementById('customPromptDesc');
                        const customPromptSection = document.getElementById('customPromptSection');

                        if (customPromptTitle) customPromptTitle.textContent = customTitle;
                        if (customPromptDesc) customPromptDesc.textContent = `${customPromptText.length} chars • From system_prompt.txt`;
                        if (customPromptSection) customPromptSection.style.display = 'block';

                        console.log('[PopupPromptManager] Loaded custom prompt from data/system_prompt.txt');
                    }
                }
            } catch (error) {
                console.warn('[PopupPromptManager] Could not load custom prompt file:', error);
                // Hide custom prompt section if file not found
                const customPromptSection = document.getElementById('customPromptSection');
                if (customPromptSection) customPromptSection.style.display = 'none';
            }
        },

        // Load saved prompt selection
        async loadSavedPromptSelection() {
            const { selectedPrompt } = await chrome.storage.local.get(['selectedPrompt']);
            if (selectedPrompt) {
                this.setSelectedPromptValue(selectedPrompt);
            }
        },

        // Get selected prompt value
        getSelectedPromptValue() {
            const selected = document.querySelector('input[name="promptSelect"]:checked');
            return selected ? selected.value : 'iftar_sehri_ultra_high_volume';
        },

        // Set selected prompt by value
        setSelectedPromptValue(value) {
            const radio = document.querySelector(`input[name="promptSelect"][value="${value}"]`);
            if (radio) {
                radio.checked = true;
            }
        },

        // Refresh user prompts section UI
        refreshUserPromptsUI(userPrompts) {
            const { userPromptsContainer, userPromptsSection, userPromptCountBadge } = this.elements;
            if (!userPromptsContainer) return;

            const promptCount = userPrompts ? Object.keys(userPrompts).length : 0;

            if (userPromptsSection) {
                userPromptsSection.style.display = 'block';
            }

            if (userPromptCountBadge) {
                userPromptCountBadge.textContent = `${promptCount} saved`;
            }

            // Clear and rebuild user prompt cards
            userPromptsContainer.innerHTML = '';

            if (userPrompts && promptCount > 0) {
                Object.keys(userPrompts).forEach(key => {
                    const prompt = userPrompts[key];
                    const card = this.createPromptCard(key, prompt.title, 'Your custom prompt', false);
                    userPromptsContainer.appendChild(card);
                });
            }

            // Refresh folder prompt dropdowns so new/deleted prompts appear
            if (window.PopupPdfScrapper && typeof window.PopupPdfScrapper.displayPdfList === 'function') {
                window.PopupPdfScrapper.displayPdfList();
            }
        },

        // Create a prompt card element
        createPromptCard(promptId, title, description, isBuiltIn) {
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
        },

        // Load prompt for editing
        async loadPromptForEditing(promptKey) {
            this.currentPromptKey = promptKey;

            if (!this.systemPromptsLibrary) {
                await this.loadSystemPromptsLibrary();
            }

            const {
                promptRenameRow,
                promptEditorTitle,
                promptTextarea,
                promptReadOnlyBadge,
                deletePromptBtn,
                updatePromptBtn,
                saveAsNewPromptBtn,
                promptNameInput
            } = this.elements;

            // Hide rename row by default
            if (promptRenameRow) {
                promptRenameRow.style.display = 'none';
            }
            if (promptEditorTitle) {
                promptEditorTitle.classList.remove('unsaved');
            }

            if (this.systemPromptsLibrary[promptKey]) {
                const promptData = this.systemPromptsLibrary[promptKey];
                this.originalPromptText = promptData.prompt;
                promptTextarea.value = this.originalPromptText;
                promptEditorTitle.textContent = promptData.title;
                this.currentPromptName = promptData.title;
                this.isBuiltInPrompt = promptData.isBuiltIn;

                if (this.isBuiltInPrompt) {
                    promptTextarea.readOnly = false;
                    promptReadOnlyBadge.style.display = 'inline-block';
                    deletePromptBtn.style.display = 'none';
                    updatePromptBtn.style.display = 'none';
                    saveAsNewPromptBtn.style.display = 'inline-flex';
                } else {
                    promptTextarea.readOnly = false;
                    promptReadOnlyBadge.style.display = 'none';
                    deletePromptBtn.style.display = 'inline-flex';
                    updatePromptBtn.style.display = 'inline-flex';
                    saveAsNewPromptBtn.style.display = 'inline-flex';

                    if (promptRenameRow && promptNameInput) {
                        promptRenameRow.style.display = 'block';
                        promptNameInput.value = promptData.title;
                    }
                }
            }

        },

        // Show editor
        showEditor(promptKey, insertAfterElement) {
            this.loadPromptForEditing(promptKey);
            const { promptEditorSection } = this.elements;
            if (promptEditorSection) {
                if (insertAfterElement) {
                    insertAfterElement.insertAdjacentElement('afterend', promptEditorSection);
                }
                promptEditorSection.style.display = 'block';
            }
        },

        // Hide editor
        hideEditor() {
            const { promptEditorSection } = this.elements;
            if (promptEditorSection) {
                promptEditorSection.style.display = 'none';
            }
        },

        // Reset prompt to original
        resetPrompt() {
            const { promptTextarea } = this.elements;
            if (promptTextarea) {
                promptTextarea.value = this.originalPromptText;
            }
        },

        // Save as new prompt
        async saveAsNew() {
            const { promptTextarea, promptNameInput, promptRenameRow, promptEditorTitle } = this.elements;
            const newPromptText = promptTextarea.value.trim();

            if (!newPromptText) {
                alert('Prompt text cannot be empty.');
                return;
            }

            let promptName = '';
            if (promptNameInput && promptRenameRow.style.display !== 'none') {
                promptName = promptNameInput.value.trim();
            }

            if (!promptName) {
                promptName = prompt('Enter a name for this prompt:');
            }

            if (!promptName) return;

            const promptId = `user_${Date.now()}`;
            const { userPrompts = {} } = await chrome.storage.local.get(['userPrompts']);

            userPrompts[promptId] = {
                title: promptName,
                role: 'User-defined Role',
                prompt: newPromptText,
                isEditable: true
            };

            await chrome.storage.local.set({
                userPrompts,
                selectedPrompt: promptId
            });

            this.systemPromptsLibrary[promptId] = {
                ...userPrompts[promptId],
                isBuiltIn: false
            };

            this.refreshUserPromptsUI(userPrompts);
            this.setSelectedPromptValue(promptId);

            if (promptEditorTitle) {
                promptEditorTitle.classList.remove('unsaved');
            }

            await this.loadPromptForEditing(promptId);
            alert(`Prompt "${promptName}" saved successfully!`);
        },

        // Delete current prompt
        async deleteCurrentPrompt() {
            if (this.currentPromptKey && !this.isBuiltInPrompt) {
                await this.deletePromptById(this.currentPromptKey);
            } else {
                alert('Cannot delete built-in prompts.');
            }
        },

        // Delete prompt by ID
        async deletePromptById(promptId) {
            if (!this.systemPromptsLibrary || !this.systemPromptsLibrary[promptId]) {
                alert('Prompt not found.');
                return;
            }

            const promptData = this.systemPromptsLibrary[promptId];
            if (promptData.isBuiltIn) {
                alert('Cannot delete built-in prompts.');
                return;
            }

            if (!confirm(`Are you sure you want to delete "${promptData.title}"? This action cannot be undone.`)) {
                return;
            }

            const { userPrompts = {} } = await chrome.storage.local.get(['userPrompts']);

            if (userPrompts[promptId]) {
                delete userPrompts[promptId];
                await chrome.storage.local.set({ userPrompts });

                const { selectedPrompt } = await chrome.storage.local.get(['selectedPrompt']);
                if (selectedPrompt === promptId) {
                    await chrome.storage.local.set({ selectedPrompt: 'iftar_sehri_ultra_high_volume' });
                    this.setSelectedPromptValue('iftar_sehri_ultra_high_volume');
                }

                delete this.systemPromptsLibrary[promptId];
                this.refreshUserPromptsUI(userPrompts);

                if (this.currentPromptKey === promptId) {
                    this.hideEditor();
                }

                alert('Prompt deleted successfully!');
            }
        },

        // Update existing prompt
        async updatePrompt() {
            if (this.isBuiltInPrompt || !this.currentPromptKey) {
                alert('Cannot update built-in prompts. Use "Save as New" instead.');
                return;
            }

            const { promptTextarea, promptNameInput, promptRenameRow, promptEditorTitle } = this.elements;
            const updatedPromptText = promptTextarea.value.trim();

            if (!updatedPromptText) {
                alert('Prompt text cannot be empty.');
                return;
            }

            let updatedTitle = this.currentPromptName;
            if (promptNameInput && promptRenameRow.style.display !== 'none') {
                const newName = promptNameInput.value.trim();
                if (newName) {
                    updatedTitle = newName;
                }
            }

            const { userPrompts = {} } = await chrome.storage.local.get(['userPrompts']);

            if (userPrompts[this.currentPromptKey]) {
                userPrompts[this.currentPromptKey].prompt = updatedPromptText;
                userPrompts[this.currentPromptKey].title = updatedTitle;

                await chrome.storage.local.set({ userPrompts });

                if (this.systemPromptsLibrary[this.currentPromptKey]) {
                    this.systemPromptsLibrary[this.currentPromptKey].prompt = updatedPromptText;
                    this.systemPromptsLibrary[this.currentPromptKey].title = updatedTitle;
                }

                this.originalPromptText = updatedPromptText;
                this.currentPromptName = updatedTitle;
                promptEditorTitle.textContent = updatedTitle;

                this.refreshUserPromptsUI(userPrompts);
                alert(`Prompt "${updatedTitle}" updated successfully!`);
            } else {
                alert('Prompt not found. It may have been deleted.');
            }
        },

        // Start creating a new prompt
        startNewPrompt() {
            const {
                promptEditorSection,
                promptTextarea,
                promptEditorTitle,
                promptReadOnlyBadge,
                promptRenameRow,
                promptNameInput,
                deletePromptBtn,
                updatePromptBtn,
                saveAsNewPromptBtn,
                createNewPromptBtn
            } = this.elements;

            this.setUserPromptsSectionCollapsed(false);

            if (promptEditorSection) {
                createNewPromptBtn.insertAdjacentElement('afterend', promptEditorSection);
                promptEditorSection.style.display = 'block';
            }

            promptTextarea.value = '';
            promptEditorTitle.textContent = 'New Prompt';
            promptEditorTitle.classList.add('unsaved');
            promptReadOnlyBadge.style.display = 'none';

            if (promptRenameRow && promptNameInput) {
                promptRenameRow.style.display = 'block';
                promptNameInput.value = '';
                promptNameInput.placeholder = 'Enter prompt name...';
            }

            deletePromptBtn.style.display = 'none';
            updatePromptBtn.style.display = 'none';
            saveAsNewPromptBtn.style.display = 'inline-flex';

            this.currentPromptKey = null;
            this.originalPromptText = '';
            this.currentPromptName = '';
            this.isBuiltInPrompt = false;

            if (promptNameInput) {
                promptNameInput.focus();
            }
        },

        // Download current prompt
        downloadCurrentPrompt() {
            const { promptTextarea, promptEditorTitle } = this.elements;
            const promptText = promptTextarea.value.trim();
            const promptTitle = promptEditorTitle.textContent || 'Untitled';

            if (!promptText) {
                alert('Prompt text is empty. Nothing to download.');
                return;
            }

            const promptData = this.systemPromptsLibrary[this.currentPromptKey];
            const role = promptData?.role || 'N/A';
            const promptId = this.currentPromptKey || 'custom';

            const fileContent = `====================================
Gemini KW Scraper Prompt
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

            this.downloadFile(fileContent, 'Gemini KW Scraper Prompt.txt');
        },

        // Download all prompts
        async downloadAllPrompts() {
            if (!this.systemPromptsLibrary || Object.keys(this.systemPromptsLibrary).length === 0) {
                await this.loadSystemPromptsLibrary();
            }

            let fileContent = `====================================
Gemini KW Scraper - All Prompts
====================================

Total Prompts: ${Object.keys(this.systemPromptsLibrary).length}
Date Exported: ${new Date().toLocaleString()}

====================================

`;

            Object.entries(this.systemPromptsLibrary).forEach(([key, data], index) => {
                const isBuiltIn = data.isBuiltIn ? '(Built-in)' : '(Custom)';

                fileContent += `
\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501
PROMPT ${index + 1} ${isBuiltIn}
\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501

Title: ${data.title}
ID: ${key}
Role: ${data.role}

\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
PROMPT TEXT:
\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

${data.prompt}

`;
            });

            fileContent += `
====================================
END OF PROMPTS EXPORT
====================================
`;

            this.downloadFile(fileContent, 'Gemini KW Scraper Prompts.txt');
            alert(`Successfully downloaded ${Object.keys(this.systemPromptsLibrary).length} prompts!`);
        },

        // Dynamically render built-in prompt cards from JSON data
        // Generate a short display title from the full title
        _shortTitle(title) {
            // Extract parenthetical content as the distinguishing part
            const parenMatch = title.match(/\(([^)]+)\)/);
            if (parenMatch) {
                // Use the parenthetical content, title-cased
                return parenMatch[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
            }
            // Fallback: title case the full title
            return title.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
        },

        // Generate a short description from the prompt metadata
        _shortDesc(prompt) {
            const parts = [];
            // Extract column/row info from the system prompt text
            const colMatch = prompt.system_prompt.match(/(\d+)\s*columns?/i);
            const rowMatch = prompt.system_prompt.match(/(\d+)\s*rows?\b/i);
            if (colMatch && rowMatch) parts.push(`${colMatch[1]} columns × ${rowMatch[1]} rows`);
            else if (rowMatch) parts.push(`${rowMatch[1]} rows`);
            // Add truncated role
            if (prompt.role) {
                const role = prompt.role.length > 35 ? prompt.role.substring(0, 35) + '…' : prompt.role;
                parts.push(role);
            }
            return parts.join(' • ') || prompt.role || '';
        },

        renderBuiltinPrompts(data) {
            const container = document.getElementById('builtinPromptsContainer');
            const countBadge = document.getElementById('builtinPromptCount');
            if (container && data.prayer_time_prompts) {
                container.innerHTML = data.prayer_time_prompts.map((prompt, index) => `
                    <div class="prompt-card" data-prompt-id="${prompt.id}">
                        <label class="prompt-card-main">
                            <input type="radio" name="promptSelect" value="${prompt.id}" ${index === 0 ? 'checked' : ''}>
                            <div class="prompt-card-content">
                                <div class="prompt-card-title">${this._shortTitle(prompt.title)}</div>
                                <div class="prompt-card-desc">${this._shortDesc(prompt)}</div>
                            </div>
                        </label>
                        <div class="prompt-card-actions">
                            <button class="prompt-action-icon" data-action="view" title="View prompt">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                    <circle cx="12" cy="12" r="3"></circle>
                                </svg>
                            </button>
                        </div>
                    </div>
                `).join('');

                if (countBadge) {
                    countBadge.textContent = `${data.prayer_time_prompts.length} templates`;
                }

                // Re-attach event listeners for dynamically rendered prompt cards
                this.attachPromptSelectionListeners();
            }
        },

        // Re-attach event listeners on dynamically rendered built-in prompt cards
        attachPromptSelectionListeners() {
            const container = document.getElementById('builtinPromptsContainer');
            if (!container) return;

            // Radio button change for prompt selection
            container.querySelectorAll('input[name="promptSelect"]').forEach(radio => {
                radio.addEventListener('change', async (e) => {
                    const selectedPrompt = e.target.value;
                    await chrome.storage.local.set({ selectedPrompt });
                    console.log('Prompt selected:', selectedPrompt);
                });
            });

            // View button click for prompt cards
            container.querySelectorAll('.prompt-action-icon[data-action="view"]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const promptCard = btn.closest('.prompt-card');
                    if (promptCard) {
                        const promptId = promptCard.dataset.promptId;
                        this.showEditor(promptId, promptCard);
                    }
                });
            });
        },

        // Helper to download a file
        downloadFile(content, filename) {
            const blob = new Blob([content], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }
    };

    console.log('[PopupPromptManager] Module loaded');
}
