// Gemini KW Scraper - Popup UI Helpers Module
// Common UI helper functions

if (typeof window.PopupUI === 'undefined') {
    window.PopupUI = {
        // DOM element references (set during init)
        elements: {},

        // Initialize with DOM elements
        init(elements) {
            this.elements = elements;
            console.log('[PopupUI] UI helpers initialized');
        },

        // Set status with appropriate color indicator
        setStatus(text, state = 'ready') {
            const status = this.elements.status;
            if (!status) return;

            status.textContent = text;
            // Remove all state classes
            status.classList.remove('ready', 'running', 'processing', 'error', 'paused', 'complete');
            // Add the appropriate state class
            if (state) {
                status.classList.add(state);
            }
        },

        // Update progress bar and text
        updateProgress(current, total) {
            const { progressBar, progress } = this.elements;
            const percentage = total > 0 ? (current / total) * 100 : 0;

            if (progressBar) {
                progressBar.style.width = percentage + '%';
            }
            if (progress) {
                progress.textContent = `${current}/${total}`;
            }

            // Update stats card if exists
            const statRowsProcessed = document.getElementById('statRowsProcessed');
            if (statRowsProcessed) {
                statRowsProcessed.textContent = `${current}/${total}`;
            }
        },

        // Update storage count display
        updateStorageCount(count) {
            const statRowsStored = document.getElementById('statRowsStored');
            if (statRowsStored) {
                statRowsStored.textContent = Number(count || 0).toLocaleString();
            }
        },

        // Update lifetime stats (persist across sessions until explicit reset)
        updateLifetimeStats(stats = {}) {
            const promptsEl = document.getElementById('statPromptsSent');
            const foldersEl = document.getElementById('statFoldersCompleted');

            if (promptsEl) {
                promptsEl.textContent = Number(stats.promptsSent || 0).toLocaleString();
            }
            if (foldersEl) {
                foldersEl.textContent = Number(stats.foldersCompleted || 0).toLocaleString();
            }
        },

        // Update button states
        setButtonStates(isRunning) {
            const { runBtn, stopBtn } = this.elements;
            if (runBtn) runBtn.disabled = isRunning;
            if (stopBtn) stopBtn.disabled = !isRunning;
        },

        // Toggle Processing tab UI for PDF mode (hide CSV data-source visuals)
        setPdfModeUI(enabled) {
            const excelInput = this.elements.excelFileInput || document.getElementById('excelFileInput');
            const dataSourceCard = excelInput ? excelInput.closest('.card') : null;
            if (dataSourceCard) {
                dataSourceCard.style.display = enabled ? 'none' : '';
            }
            // Show/hide PDF-specific UI elements
            const downloadFormatSection = document.getElementById('downloadFormatSection');
            if (downloadFormatSection) {
                downloadFormatSection.style.display = enabled ? 'flex' : 'none';
            }
            const folderProgressSection = document.getElementById('folderProgressSection');
            if (folderProgressSection && !enabled) {
                folderProgressSection.style.display = 'none';
            }
        },

        // Display version from manifest
        displayVersion() {
            const versionDisplay = document.getElementById('versionDisplay');
            if (versionDisplay) {
                const manifest = chrome.runtime.getManifest();
                versionDisplay.textContent = manifest.version_name || `v${manifest.version}`;
            }
        },

        // Show file info in UI
        showFileInfo(fileName, rowCount, isCustomFile = false) {
            const { fileStatus } = this.elements;
            const fileInputLabel = document.getElementById('fileInputLabel');
            const fileInputTitle = document.getElementById('fileInputTitle');
            const fileInputHint = document.getElementById('fileInputHint');
            const fileClearBtn = document.getElementById('fileClearBtn');

            const hasFile = rowCount > 0 || (fileName && fileName !== 'No file loaded');

            if (fileStatus) {
                if (hasFile) {
                    const typeLabel = isCustomFile ? '' : ' (default)';
                    if (rowCount > 0) {
                        fileStatus.textContent = `✓ ${fileName}${typeLabel} (${rowCount} rows)`;
                    } else {
                        fileStatus.textContent = `✓ ${fileName}${typeLabel}`;
                    }
                    fileStatus.style.color = '#22c55e';
                } else {
                    fileStatus.textContent = 'No file loaded - click to import';
                    fileStatus.style.color = '#888';
                }
            }

            if (fileInputLabel && fileInputTitle && fileInputHint) {
                if (hasFile) {
                    fileInputLabel.classList.add('has-file');
                    fileInputTitle.textContent = fileName;
                    if (rowCount > 0) {
                        fileInputHint.textContent = isCustomFile ? `✓ ${rowCount} rows (custom)` : `✓ ${rowCount} rows (default)`;
                    } else {
                        fileInputHint.textContent = isCustomFile ? '✓ Custom file' : '✓ Default file';
                    }
                } else {
                    fileInputLabel.classList.remove('has-file');
                    fileInputTitle.textContent = 'Choose Excel file';
                    fileInputHint.textContent = 'Click to import or use default';
                }
            }

            // Show clear button only for custom files
            if (fileClearBtn) {
                fileClearBtn.style.display = isCustomFile ? 'flex' : 'none';
                fileClearBtn.title = 'Reset to default file';
            }
        },

        // Clear file info from UI
        clearFileInfo() {
            const { fileStatus } = this.elements;
            const fileInputLabel = document.getElementById('fileInputLabel');
            const fileInputTitle = document.getElementById('fileInputTitle');
            const fileInputHint = document.getElementById('fileInputHint');
            const fileClearBtn = document.getElementById('fileClearBtn');

            if (fileStatus) {
                fileStatus.textContent = '';
                fileStatus.style.color = '';
            }

            if (fileInputLabel && fileInputTitle && fileInputHint) {
                fileInputLabel.classList.remove('has-file');
                fileInputTitle.textContent = 'Choose Excel file';
                fileInputHint.textContent = 'Click to import or use default';
            }

            if (fileClearBtn) {
                fileClearBtn.style.display = 'none';
            }
        },

        // Reset all UI to defaults
        resetUI() {
            this.updateProgress(0, 0);
            this.updateStorageCount(0);
            this.updateLifetimeStats({ promptsSent: 0, foldersCompleted: 0 });
            this.setStatus('Ready', 'ready');
            this.setButtonStates(false);
            this.clearFileInfo();
        }
    };

    console.log('[PopupUI] Module loaded');
}
