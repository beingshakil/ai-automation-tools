document.addEventListener('DOMContentLoaded', function() {
    const csvFile = document.getElementById('csvFile');
    const uploadBtn = document.getElementById('uploadBtn');
    const resetBtn = document.getElementById('resetBtn');
    const dropZone = document.getElementById('dropZone');
    const progressSection = document.querySelector('.progress-section');
    const progressBar = document.querySelector('.progress');
    const currentCount = document.getElementById('current');
    const totalCount = document.getElementById('total');
    const statusText = document.getElementById('status');
    const urlStats = document.querySelector('.url-stats');

    let results = [];
    let isProcessing = false;
    let currentUrls = [];
    let currentIndex = 0;
    let selectedFile = null; // Track selected file globally
    
    // Disable upload button initially
    uploadBtn.disabled = true;

    // Check for existing process
    chrome.storage.local.get(['processState'], function(data) {
        if (data.processState) {
            const state = data.processState;
            if (state.isProcessing) {
                isProcessing = true;
                currentUrls = state.urls;
                currentIndex = state.currentIndex;
                results = state.results || [];

                // Restore UI state
                urlStats.style.display = 'block';
                document.getElementById('totalUrls').textContent = currentUrls.length;
                progressSection.style.display = 'block';
                totalCount.textContent = currentUrls.length;
                currentCount.textContent = currentIndex;
                const progress = (currentIndex / currentUrls.length) * 100;
                progressBar.style.width = `${progress}%`;
                document.getElementById('progressPercentage').textContent = `${Math.round(progress)}%`;
                
                // Hide drop zone and show processing state
                dropZone.style.display = 'none';
                uploadBtn.disabled = true;
                
                // Continue processing
                if (currentIndex < currentUrls.length) {
                    processUrls(currentUrls, currentIndex);
                }
            }
        }
    });

    // File Drop Zone Handling
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, preventDefaults, false);
        document.body.addEventListener(eventName, preventDefaults, false);
    });

    function preventDefaults(e) {
        e.preventDefault();
        e.stopPropagation();
    }

    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, highlight, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, unhighlight, false);
    });

    function highlight(e) {
        dropZone.classList.add('drag-over');
    }

    function unhighlight(e) {
        dropZone.classList.remove('drag-over');
    }

    dropZone.addEventListener('drop', handleDrop, false);
    dropZone.addEventListener('click', function() {
        const fileInput = document.getElementById('csvFile');
        if (fileInput) {
            fileInput.click();
        }
    });

    function handleDrop(e) {
        const dt = e.dataTransfer;
        const files = dt.files;
        handleFiles(files);
    }

    function handleFiles(files) {
        if (files.length > 0) {
            const file = files[0];
            if (file.name.toLowerCase().endsWith('.csv')) {
                handleFileSelect(file);
            } else {
                alert('Please upload a CSV file');
            }
        }
    }

    // File input change handler
    csvFile.addEventListener('change', function(e) {
        if (this.files.length > 0) {
            handleFiles(this.files);
        }
    });

    function handleFileSelect(file) {
        if (file.size > 10 * 1024 * 1024) { // 10MB limit
            alert('File size exceeds 10MB limit');
            return;
        }
        
        // Store selected file globally
        selectedFile = file;
        
        // Update UI to show selected file
        updateDropZone(file.name);
        uploadBtn.disabled = false;
        
        console.log('File selected:', file.name, 'Size:', file.size);
    }

    function updateDropZone(fileName) {
        const uploadContent = dropZone.querySelector('.upload-content');
        uploadContent.innerHTML = `
            <svg class="upload-icon" width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" stroke="#6C5CE7" stroke-width="2"/>
                <path d="M13 2v7h7" stroke="#6C5CE7" stroke-width="2"/>
            </svg>
            <p class="drop-text">${fileName}</p>
            <p class="or-text">Click to change file</p>
        `;
        
        console.log('Drop zone updated with file:', fileName);
    }

    // Reset button handling
    resetBtn.addEventListener('click', () => {
        console.log('Reset button clicked');
        
        // Clear the stored state
        chrome.storage.local.remove('processState', function() {
            isProcessing = false;
            currentUrls = [];
            currentIndex = 0;
            results = [];
            selectedFile = null;
            
            // Reset UI
            csvFile.value = '';
            uploadBtn.disabled = true;
            progressSection.style.display = 'none';
            urlStats.style.display = 'none';
            dropZone.style.display = 'block';
            
            // Hide download section if it exists
            const downloadSection = document.querySelector('.download-section');
            if (downloadSection) {
                downloadSection.style.display = 'none';
            }
            
            // Reset drop zone to original state
            const uploadContent = dropZone.querySelector('.upload-content');
            uploadContent.innerHTML = `
                <svg class="upload-icon" width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <path d="M12 17V7M7 12L12 7L17 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
                <p class="drop-text">Drop your CSV file here</p>
                <p class="or-text">or click to browse files</p>
                <p class="file-limit">Supports CSV files up to 10MB</p>
            `;
            
            console.log('Reset completed');
        });
    });

    uploadBtn.addEventListener('click', function() {
        console.log('Upload button clicked');
        console.log('Selected file:', selectedFile);
        console.log('CSV file input files:', csvFile.files.length);
        
        // Check if we have a selected file
        if (!selectedFile && (!csvFile || csvFile.files.length === 0)) {
            alert('Please select a CSV file first');
            return;
        }
        
        // Use selectedFile if available, otherwise use csvFile.files[0]
        const fileToProcess = selectedFile || csvFile.files[0];
        
        console.log('Processing file:', fileToProcess.name);

        const reader = new FileReader();
        reader.onload = function(event) {
            console.log('File read successfully');
            const csvData = event.target.result;
            
            // Handle both \r\n (Windows) and \n (Unix) line endings
            const lines = csvData.split(/\r?\n/);
            console.log('Total lines in CSV:', lines.length);
            
            // Find non-empty lines
            const nonEmptyLines = lines.filter(line => line.trim().length > 0);
            console.log('Non-empty lines:', nonEmptyLines.length);
            
            // Get URLs from the first column, skipping the header row
            const urls = nonEmptyLines.slice(1).map(line => {
                // Split by comma or tab to be more flexible
                const columns = line.split(/[,\t]/);
                return columns[0].trim().replace(/["']/g, ''); // Remove quotes
            }).filter(url => {
                const isValid = url && (url.startsWith('http://') || url.startsWith('https://'));
                if (!isValid && url) {
                    console.log('Invalid URL found:', url);
                }
                return isValid;
            });

            console.log('Valid URLs found:', urls.length);
            console.log('First few URLs:', urls.slice(0, 3));

            if (urls.length === 0) {
                alert('No valid URLs found in the CSV file. Make sure URLs start with http:// or https://');
                return;
            }

            // Show stats and progress sections
            urlStats.style.display = 'block';
            document.getElementById('totalUrls').textContent = urls.length;
            
            progressSection.style.display = 'block';
            totalCount.textContent = urls.length;
            currentCount.textContent = '0';
            document.getElementById('progressPercentage').textContent = '0%';
            progressBar.style.width = '0%';
            uploadBtn.disabled = true;
            statusText.textContent = 'Processing URLs...';
            
            // Hide drop zone during processing
            dropZone.style.display = 'none';
            
            console.log('Starting URL processing...');
            
            // Process URLs
            processUrls(urls).then(() => {
                console.log('Processing completed, results:', results.length);
                
                // Show download section and update status
                showDownloadSection();
                statusText.textContent = 'Processing complete! File will auto-download in 1 second.';
                document.getElementById('progressPercentage').textContent = '100%';
                
                // Auto-download after 1 second
                setTimeout(() => {
                    downloadResults(true); // true for auto-download
                    statusText.textContent = 'Download complete! You can download again using the button below.';
                }, 1000);
                
                // Clear process state
                chrome.storage.local.remove('processState', function() {
                    isProcessing = false;
                });
            }).catch(error => {
                console.error('Error during processing:', error);
                statusText.textContent = 'Error occurred during processing. Please try again.';
                uploadBtn.disabled = false;
            });
        };
        
        reader.onerror = function(error) {
            console.error('Error reading file:', error);
            alert('Error reading file. Please try again.');
        };
        
        reader.readAsText(fileToProcess);
    });

    function showDownloadSection() {
        // Check if download section already exists
        let downloadSection = document.querySelector('.download-section');
        
        if (!downloadSection) {
            // Create download section
            downloadSection = document.createElement('div');
            downloadSection.className = 'download-section';
            downloadSection.innerHTML = `
                <button class="download-btn" id="manualDownloadBtn">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7,10 12,15 17,10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    Download Results
                </button>
            `;
            
            // Insert after progress section
            progressSection.parentNode.insertBefore(downloadSection, progressSection.nextSibling);
            
            // Add click handler for manual download
            document.getElementById('manualDownloadBtn').addEventListener('click', () => {
                downloadResults(false); // false for manual download (shows save dialog)
            });
        }
        
        downloadSection.style.display = 'block';
    }

    function downloadResults(autoDownload = true) {
        if (results.length === 0) {
            console.error('No results to download');
            return;
        }

        console.log('Downloading results:', results.length, 'items');

        // Create CSV with BOM to ensure Excel opens it correctly
        const BOM = '\uFEFF';
        const csvContent = BOM + 'urls,index\n' + results.map(r => `"${r.url}","${r.indexed ? 'index' : 'not index'}"`).join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        
        chrome.downloads.download({
            url: url,
            filename: 'index_output.csv',
            saveAs: !autoDownload // Show save dialog only for manual download
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error('Download error:', chrome.runtime.lastError);
            } else {
                console.log('Download started with ID:', downloadId);
            }
        });
    }

    async function processUrls(urls, startIndex = 0) {
        console.log('Processing URLs starting from index:', startIndex);
        isProcessing = true;
        currentUrls = urls;
        
        if (startIndex === 0) {
            results = [];
        }

        for (let i = startIndex; i < urls.length; i++) {
            currentIndex = i;
            const url = urls[i];
            
            console.log(`Processing URL ${i + 1}/${urls.length}:`, url);
            
            try {
                const isIndexed = await checkUrlIndexed(url);
                results.push({ url, indexed: isIndexed });
                
                console.log(`URL ${url} is ${isIndexed ? 'indexed' : 'not indexed'}`);
                
                const progress = ((i + 1) / urls.length) * 100;
                currentCount.textContent = (i + 1).toString();
                progressBar.style.width = `${progress}%`;
                document.getElementById('progressPercentage').textContent = `${Math.round(progress)}%`;
                
                await chrome.storage.local.set({
                    processState: {
                        isProcessing: i + 1 < urls.length,
                        urls: urls,
                        currentIndex: i + 1,
                        results: results
                    }
                });
                
                await new Promise(resolve => setTimeout(resolve, 2000));
            } catch (error) {
                console.error(`Error checking ${url}:`, error);
                results.push({ url, indexed: false });
            }
        }
        
        isProcessing = false;
        await chrome.storage.local.remove('processState');
        console.log('All URLs processed. Total results:', results.length);
    }

    async function checkUrlIndexed(url) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ 
                action: 'checkUrlIndexed', 
                url: url 
            }, response => {
                if (chrome.runtime.lastError) {
                    console.error('Runtime error:', chrome.runtime.lastError);
                    reject(chrome.runtime.lastError);
                } else if (response) {
                    resolve(response.indexed);
                } else {
                    console.error('No response received');
                    resolve(false);
                }
            });
        });
    }
});