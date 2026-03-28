let urlsData = [];
let allUrlsData = []; // Store all URLs from file before filtering
let validationResults = [];
let currentIndex = 0;
let isValidating = false;

// DOM Elements
const fileInput = document.getElementById('fileInput');
const fileName = document.getElementById('fileName');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const downloadBtn = document.getElementById('downloadBtn');
const clearBtn = document.getElementById('clearBtn');
const progressSection = document.getElementById('progressSection');
const resultsSection = document.getElementById('resultsSection');
const errorMessage = document.getElementById('errorMessage');
const progressText = document.getElementById('progressText');
const progressFill = document.getElementById('progressFill');
const validCount = document.getElementById('validCount');
const invalidCount = document.getElementById('invalidCount');
const currentUrl = document.getElementById('currentUrl');
const delayInput = document.getElementById('delayInput');
const timeoutInput = document.getElementById('timeoutInput');
const downloadCount = document.getElementById('downloadCount');
const statusCodeToggle = document.getElementById('statusCodeToggle');
const startRowInput = document.getElementById('startRowInput');
const endRowInput = document.getElementById('endRowInput');
const rowInfo = document.getElementById('rowInfo');

// Event Listeners
fileInput.addEventListener('change', handleFileSelect);
startBtn.addEventListener('click', startValidation);
stopBtn.addEventListener('click', stopValidation);
downloadBtn.addEventListener('click', downloadCSV);
clearBtn.addEventListener('click', clearData);
startRowInput.addEventListener('change', updateRowRange);
endRowInput.addEventListener('change', updateRowRange);

// Initialize: Load state from background
loadStateFromBackground();

// Listen for messages from background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.action) {
        case 'validationStarted':
            isValidating = true;
            startBtn.disabled = true;
            stopBtn.classList.remove('hidden');
            progressSection.classList.remove('hidden');
            resultsSection.classList.add('hidden');
            break;

        case 'validationStopped':
            isValidating = false;
            startBtn.disabled = false;
            stopBtn.classList.add('hidden');
            currentUrl.textContent = 'Validation stopped by user.';
            resultsSection.classList.remove('hidden');
            break;

        case 'processingUrl':
            currentUrl.textContent = `Checking: ${message.url}`;
            currentIndex = message.currentIndex;
            break;

        case 'progressUpdate':
            currentIndex = message.currentIndex;
            validationResults = message.validationResults;
            updateProgress();
            break;

        case 'validationComplete':
            isValidating = false;
            validationResults = message.validationResults;
            stopBtn.classList.add('hidden');
            currentUrl.textContent = 'Validation completed!';
            resultsSection.classList.remove('hidden');
            startBtn.disabled = false;
            updateProgress();
            break;

        case 'dataCleared':
            resetUI();
            break;
    }
});

function loadStateFromBackground() {
    chrome.runtime.sendMessage({ action: 'getState' }, (response) => {
        if (chrome.runtime.lastError) {
            console.error('Error getting state:', chrome.runtime.lastError);
            return;
        }

        if (response && response.success) {
            urlsData = response.urlsData || [];
            validationResults = response.validationResults || [];
            currentIndex = response.currentIndex || 0;
            isValidating = response.isValidating || false;

            // Update toggle state
            if (response.collectStatusCode !== undefined) {
                statusCodeToggle.checked = response.collectStatusCode;
            }

            // Update delay and timeout inputs
            if (response.delay !== undefined) {
                delayInput.value = response.delay;
            }
            if (response.timeout !== undefined) {
                timeoutInput.value = response.timeout;
            }

            // Update UI based on loaded state
            if (urlsData.length > 0) {
                fileName.textContent = `Loaded (${urlsData.length} URLs)`;
                startBtn.disabled = isValidating;
            }

            if (validationResults.length > 0) {
                progressSection.classList.remove('hidden');
                updateProgress();
            }

            if (isValidating) {
                startBtn.disabled = true;
                stopBtn.classList.remove('hidden');
                progressSection.classList.remove('hidden');
                currentUrl.textContent = `Validating in background... (${currentIndex}/${urlsData.length})`;
            } else if (currentIndex > 0 && currentIndex < urlsData.length) {
                // Was validating but stopped - show resume option
                resultsSection.classList.remove('hidden');
                currentUrl.textContent = `Click "Start Validation" to resume from URL ${currentIndex + 1}/${urlsData.length}`;
            } else if (currentIndex >= urlsData.length && validationResults.length > 0) {
                // Completed
                resultsSection.classList.remove('hidden');
                currentUrl.textContent = 'Validation completed.';
            }
        }
    });
}

function handleFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;

    fileName.textContent = file.name;

    const reader = new FileReader();

    reader.onload = function (e) {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });

            // Get first sheet
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const jsonData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });

            // Extract URLs (assuming URLs are in the first column)
            allUrlsData = [];
            for (let i = 0; i < jsonData.length; i++) {
                const row = jsonData[i];
                if (row[0] && typeof row[0] === 'string') {
                    const url = row[0].trim();
                    // Check if it's a valid URL format
                    if (url.startsWith('http://') || url.startsWith('https://')) {
                        allUrlsData.push(url);
                    }
                }
            }

            if (allUrlsData.length === 0) {
                showError('No valid URLs found in the Excel file. Please ensure URLs are in the first column and start with http:// or https://');
                startBtn.disabled = true;
                rowInfo.textContent = '';
            } else {
                showError('');
                startBtn.disabled = false;
                fileName.textContent = `${file.name} (${allUrlsData.length} URLs found)`;

                // Set up row range inputs
                startRowInput.value = 1;
                startRowInput.max = allUrlsData.length;
                endRowInput.value = allUrlsData.length;
                endRowInput.max = allUrlsData.length;
                endRowInput.placeholder = allUrlsData.length;

                // Update row info and filtered URLs
                updateRowRange();
            }
        } catch (error) {
            showError('Error reading Excel file: ' + error.message);
            startBtn.disabled = true;
        }
    };

    reader.onerror = function () {
        showError('Error reading file');
        startBtn.disabled = true;
    };

    reader.readAsArrayBuffer(file);
}

function updateRowRange() {
    if (allUrlsData.length === 0) return;

    let startRow = parseInt(startRowInput.value) || 1;
    let endRow = parseInt(endRowInput.value) || allUrlsData.length;

    // Validate and clamp values
    startRow = Math.max(1, Math.min(startRow, allUrlsData.length));
    endRow = Math.max(startRow, Math.min(endRow, allUrlsData.length));

    // Update input values if clamped
    startRowInput.value = startRow;
    if (endRowInput.value !== '') {
        endRowInput.value = endRow;
    }

    // Filter URLs based on row range (1-indexed for user, 0-indexed for array)
    urlsData = allUrlsData.slice(startRow - 1, endRow);

    // Update row info display
    const totalRows = allUrlsData.length;
    const selectedCount = urlsData.length;
    rowInfo.textContent = `Processing rows ${startRow} to ${endRow} (${selectedCount} of ${totalRows} URLs)`;

    // Send filtered URLs to background script
    chrome.runtime.sendMessage({
        action: 'updateUrls',
        urlsData: urlsData
    });
}

function showError(message) {
    if (message) {
        errorMessage.textContent = message;
        errorMessage.classList.remove('hidden');
    } else {
        errorMessage.classList.add('hidden');
    }
}

function startValidation() {
    if (isValidating || urlsData.length === 0) return;

    // Send start message to background script with all settings
    chrome.runtime.sendMessage({
        action: 'startValidation',
        urlsData: urlsData,
        delay: parseInt(delayInput.value),
        timeout: parseInt(timeoutInput.value),
        collectStatusCode: statusCodeToggle.checked,
        startFresh: currentIndex === 0 || currentIndex >= urlsData.length
    }, (response) => {
        if (response && response.success) {
            isValidating = true;
            startBtn.disabled = true;
            stopBtn.classList.remove('hidden');
            progressSection.classList.remove('hidden');
            resultsSection.classList.add('hidden');
        }
    });
}

function stopValidation() {
    chrome.runtime.sendMessage({ action: 'stopValidation' }, (response) => {
        if (response && response.success) {
            isValidating = false;
            startBtn.disabled = false;
            stopBtn.classList.add('hidden');
            currentUrl.textContent = 'Validation stopped by user.';
            resultsSection.classList.remove('hidden');
        }
    });
}

function updateProgress() {
    const total = urlsData.length;
    const current = currentIndex;
    const percentage = total > 0 ? (current / total) * 100 : 0;

    progressText.textContent = `${current} / ${total}`;
    progressFill.style.width = `${percentage}%`;

    // Update stats
    const valid = validationResults.filter(r => r.validity === 'valid').length;
    const invalid = validationResults.filter(r => r.validity !== 'valid').length;

    validCount.textContent = valid;
    invalidCount.textContent = invalid;

    // Update download button
    downloadCount.textContent = validationResults.length;
    downloadBtn.disabled = validationResults.length === 0;
}

function downloadCSV() {
    if (validationResults.length === 0) return;

    // Check if any result has status code (meaning toggle was on during validation)
    const hasStatusCodes = validationResults.some(r => r.statusCode !== undefined);

    // Create CSV content - include Status Code column if collected
    let csv = hasStatusCodes ? 'URL,Last crawled,Validity,Status Code\n' : 'URL,Last crawled,Validity\n';

    validationResults.forEach(result => {
        if (hasStatusCodes) {
            csv += `"${result.url}","${result.lastCrawled}","${result.validity}","${result.statusCode || 'N/A'}"\n`;
        } else {
            csv += `"${result.url}","${result.lastCrawled}","${result.validity}"\n`;
        }
    });

    // Create blob and download
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', `url_validation_results_${getCurrentDate()}.csv`);
    link.style.visibility = 'hidden';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function clearData() {
    if (isValidating) {
        if (!confirm('Validation is in progress. Are you sure you want to clear all data?')) {
            return;
        }
    } else if (validationResults.length > 0) {
        if (!confirm('Are you sure you want to clear all scraped data? This cannot be undone.')) {
            return;
        }
    }

    chrome.runtime.sendMessage({ action: 'clearData' }, () => {
        resetUI();
    });
}

function resetUI() {
    // Reset local state
    validationResults = [];
    currentIndex = 0;
    urlsData = [];
    allUrlsData = [];
    isValidating = false;

    // Reset UI
    progressSection.classList.add('hidden');
    resultsSection.classList.add('hidden');
    stopBtn.classList.add('hidden');
    startBtn.disabled = true;
    fileName.textContent = 'Choose Excel File (Input.xlsx)';
    fileInput.value = '';

    // Reset row range inputs
    startRowInput.value = 1;
    endRowInput.value = '';
    endRowInput.placeholder = 'Last';
    rowInfo.textContent = '';

    // Update display
    updateProgress();
}

function getCurrentDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
