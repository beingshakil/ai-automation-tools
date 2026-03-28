// Gemini KW Scraper - Popup File Upload Module
// Handles Excel file upload and processing

if (typeof window.PopupFileUpload === 'undefined') {
    window.PopupFileUpload = {
        // DOM elements
        elements: {},

        // Default input file paths (relative to extension root) - try in order
        DEFAULT_INPUT_FILES: ['data/input.xlsx', 'data/input.csv'],

        // Initialize file upload handlers
        init(elements) {
            this.elements = elements;
            this.setupEventListeners();
            this.loadExistingFileOrDefault();
            console.log('[PopupFileUpload] File upload initialized');
        },

        // Setup event listeners
        setupEventListeners() {
            const { excelFileInput, fileClearBtn } = this.elements;

            if (excelFileInput) {
                excelFileInput.addEventListener('change', (e) => this.handleFileUpload(e));
            }

            if (fileClearBtn) {
                fileClearBtn.addEventListener('click', (e) => this.handleFileClear(e));
            }
        },

        // Handle file upload (custom file from user)
        async handleFileUpload(e) {
            const file = e.target.files[0];
            if (!file) return;

            const { fileStatus } = this.elements;

            try {
                if (fileStatus) {
                    fileStatus.textContent = 'Reading file...';
                }

                const arrayBuffer = await file.arrayBuffer();

                // Store file data in Chrome storage as base64
                const base64Data = btoa(
                    new Uint8Array(arrayBuffer)
                        .reduce((data, byte) => data + String.fromCharCode(byte), '')
                );

                // Parse the file to count rows
                const rowCount = await this.countRows(file, arrayBuffer);

                await chrome.storage.local.set({
                    uploadedExcelFile: base64Data,
                    uploadedFileName: file.name,
                    uploadedFileTimestamp: new Date().toISOString(),
                    uploadedFileRowCount: rowCount,
                    isCustomFile: true,
                    progressData: null,
                    isRunning: false
                });

                const { pdfModeEnabled } = await chrome.storage.local.get(['pdfModeEnabled']);
                const isPdfMode = !!pdfModeEnabled;

                // Update CSV UI only when PDF mode is OFF
                if (!isPdfMode) {
                    if (rowCount > 0) {
                        window.PopupUI.updateProgress(0, rowCount);
                    }
                    window.PopupUI.showFileInfo(file.name, rowCount, true);
                }

                if (fileStatus) {
                    fileStatus.textContent = `✓ ${file.name} (${rowCount} rows)`;
                    fileStatus.style.color = 'green';
                }

                console.log(`[PopupFileUpload] Custom file uploaded: ${file.name} (${rowCount} rows)`);

            } catch (error) {
                if (fileStatus) {
                    fileStatus.textContent = `✗ Error: ${error.message}`;
                    fileStatus.style.color = 'red';
                }
                console.error('[PopupFileUpload] File upload error:', error);
            }
        },

        // Count rows in file
        async countRows(file, arrayBuffer) {
            let rowCount = 0;
            const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');

            if (isExcel && typeof XLSX !== 'undefined') {
                const workbook = XLSX.read(arrayBuffer, { type: 'array' });
                if (workbook.SheetNames && workbook.SheetNames.length > 0) {
                    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

                    for (let i = 0; i < jsonData.length; i++) {
                        const row = jsonData[i];
                        if (row && row.length > 0 && row[0] !== undefined && row[0] !== null && String(row[0]).trim() !== '') {
                            rowCount++;
                        }
                    }
                }
            } else if (file.name.endsWith('.csv')) {
                const text = await file.text();
                const lines = text.split('\n');
                for (const line of lines) {
                    if (line.trim() && !line.startsWith('#')) {
                        rowCount++;
                    }
                }
            }

            return rowCount;
        },

        // Handle file clear - resets to default file
        async handleFileClear(e) {
            e.preventDefault();
            e.stopPropagation();

            const { excelFileInput } = this.elements;

            if (excelFileInput) {
                excelFileInput.value = '';
            }

            // Clear storage
            await chrome.storage.local.remove([
                'uploadedExcelFile',
                'uploadedFileName',
                'uploadedFileTimestamp',
                'uploadedFileRowCount',
                'isCustomFile'
            ]);

            // Reload default file
            await this.loadDefaultInputFile();

            console.log('Custom file cleared, reverted to default');
        },

        // Load existing file or default file
        async loadExistingFileOrDefault() {
            const result = await chrome.storage.local.get([
                'uploadedFileName',
                'uploadedFileTimestamp',
                'uploadedFileRowCount',
                'isCustomFile',
                'pdfModeEnabled',
                'progressData'
            ]);

            if (result.uploadedFileName && result.isCustomFile) {
                // User has a custom file uploaded
                const rowCount = result.uploadedFileRowCount || 0;
                if (!result.pdfModeEnabled) {
                    window.PopupUI.showFileInfo(result.uploadedFileName, rowCount, true);
                }

                const { fileStatus } = this.elements;
                if (fileStatus) {
                    if (rowCount > 0) {
                        fileStatus.textContent = `✓ ${result.uploadedFileName} (${rowCount} rows)`;
                    } else {
                        fileStatus.textContent = `✓ ${result.uploadedFileName}`;
                    }
                    fileStatus.style.color = 'green';

                    if (result.uploadedFileTimestamp) {
                        const uploadDate = new Date(result.uploadedFileTimestamp);
                        fileStatus.title = `Uploaded on: ${uploadDate.toLocaleDateString()} ${uploadDate.toLocaleTimeString()}`;
                    }
                }

                // Update progress display - preserve existing progress if available
                if (!result.pdfModeEnabled) {
                    if (result.progressData && result.progressData.current > 0) {
                        window.PopupUI.updateProgress(result.progressData.current, result.progressData.total || rowCount);
                    } else if (rowCount > 0) {
                        window.PopupUI.updateProgress(0, rowCount);
                    }
                }
            } else {
                // Load default input file
                await this.loadDefaultInputFile();
            }
        },

        // Load default input file from extension (tries xlsx first, then csv)
        async loadDefaultInputFile() {
            // Get existing progress data to preserve it
            const { progressData, pdfModeEnabled } = await chrome.storage.local.get(['progressData', 'pdfModeEnabled']);
            const isPdfMode = !!pdfModeEnabled;

            for (const filePath of this.DEFAULT_INPUT_FILES) {
                try {
                    const fileUrl = chrome.runtime.getURL(filePath);
                    console.log('[PopupFileUpload] Trying default file:', fileUrl);

                    const response = await fetch(fileUrl);
                    if (!response.ok) {
                        console.log(`[PopupFileUpload] File not found: ${filePath}`);
                        continue;
                    }

                    const arrayBuffer = await response.arrayBuffer();
                    const fileName = filePath.split('/').pop(); // Get just the filename
                    const isCSV = fileName.endsWith('.csv');

                    // Store file data in Chrome storage as base64
                    const base64Data = btoa(
                        new Uint8Array(arrayBuffer)
                            .reduce((data, byte) => data + String.fromCharCode(byte), '')
                    );

                    // Count rows based on file type
                    let rowCount = 0;
                    if (isCSV) {
                        const text = new TextDecoder().decode(arrayBuffer);
                        rowCount = await this.countRowsFromCSVText(text);
                    } else {
                        rowCount = await this.countRowsFromArrayBuffer(arrayBuffer);
                    }

                    await chrome.storage.local.set({
                        uploadedExcelFile: base64Data,
                        uploadedFileName: fileName,
                        uploadedFileTimestamp: new Date().toISOString(),
                        uploadedFileRowCount: rowCount,
                        isCustomFile: false,
                        isCSVFile: isCSV
                    });

                    // Update CSV UI only when PDF mode is OFF
                    if (!isPdfMode) {
                        window.PopupUI.showFileInfo(fileName, rowCount, false);

                        // Preserve existing progress if available
                        if (progressData && progressData.current > 0) {
                            window.PopupUI.updateProgress(progressData.current, progressData.total || rowCount);
                        } else {
                            window.PopupUI.updateProgress(0, rowCount);
                        }
                    }

                    const { fileStatus } = this.elements;
                    if (fileStatus) {
                        fileStatus.textContent = `✓ Default file loaded (${rowCount} rows)`;
                        fileStatus.style.color = '#22c55e';
                    }

                    console.log(`[PopupFileUpload] Default file loaded: ${fileName} (${rowCount} rows)`);
                    return; // Successfully loaded, exit loop

                } catch (error) {
                    console.log(`[PopupFileUpload] Error loading ${filePath}:`, error.message);
                    continue;
                }
            }

            // No default file found
            console.log('[PopupFileUpload] No default file found, waiting for custom upload');
            if (!isPdfMode) {
                window.PopupUI.showFileInfo('No file loaded', 0, false);
                window.PopupUI.updateProgress(0, 0);
            }
        },

        // Count rows from CSV text
        async countRowsFromCSVText(text) {
            let rowCount = 0;
            const lines = text.split('\n');
            for (const line of lines) {
                if (line.trim() && !line.startsWith('#')) {
                    rowCount++;
                }
            }
            return rowCount;
        },

        // Count rows from ArrayBuffer
        async countRowsFromArrayBuffer(arrayBuffer) {
            let rowCount = 0;

            if (typeof XLSX !== 'undefined') {
                const workbook = XLSX.read(arrayBuffer, { type: 'array' });
                if (workbook.SheetNames && workbook.SheetNames.length > 0) {
                    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

                    for (let i = 0; i < jsonData.length; i++) {
                        const row = jsonData[i];
                        if (row && row.length > 0 && row[0] !== undefined && row[0] !== null && String(row[0]).trim() !== '') {
                            rowCount++;
                        }
                    }
                }
            }

            return rowCount;
        }
    };

    console.log('[PopupFileUpload] Module loaded');
}
