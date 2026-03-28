// ====================================
// DEFAULT CONFIGURATION
// ====================================
const DEFAULT_CONFIG = {
  batchSize: 5,
  startRow: 0,
  endRow: null, // null means all rows
  delayMin: 2,
  delayMax: 6,
  autoDownloadInterval: 50
};

// ====================================
// STATE VARIABLES
// ====================================
let config = { ...DEFAULT_CONFIG };
let stats = {
  processingStatus: 'Idle',
  currentCountry: '-',
  currentGroup: '-',
  currentKeyword: '-',
  currentTable: '-',
  overallProgress: 0,
  totalKeywords: 0,
  processedKeywords: 0,
  rowCounts: {
    matchingTerms: 0,
    parentTopics: 0,
    clustersByTerms: 0,
    searchSuggestions: 0,
    relatedTermsKeywords: 0,
    relatedTermsParentTopics: 0,
    relatedTermsClustersByTerms: 0
  },
  startTime: null,
  elapsedTime: 0,
  isPaused: false,
  isProcessing: false
};

let timerInterval = null;

// ====================================
// DOM ELEMENTS
// ====================================
const elements = {};

// ====================================
// INITIALIZATION
// ====================================
document.addEventListener('DOMContentLoaded', function () {
  // Get all DOM elements
  cacheElements();

  // Load configuration and stats
  loadConfigAndStats();

  // Setup event listeners
  setupEventListeners();

  // Listen for messages from content script
  setupMessageListener();

  // Update UI immediately
  updateUI();
});

function cacheElements() {
  // Config inputs
  elements.batchSize = document.getElementById('batchSize');
  elements.startRow = document.getElementById('startRow');
  elements.endRow = document.getElementById('endRow');
  elements.delayMin = document.getElementById('delayMin');
  elements.delayMax = document.getElementById('delayMax');
  elements.autoDownloadInterval = document.getElementById('autoDownloadInterval');
  elements.configSaved = document.getElementById('configSaved');
  elements.configToggle = document.getElementById('configToggle');
  elements.settingsPanel = document.getElementById('settingsPanel');
  elements.resetConfigButton = document.getElementById('resetConfigButton');
  elements.applyConfigButton = document.getElementById('applyConfigButton');

  // Stats elements
  elements.processingStatus = document.getElementById('processingStatus');
  elements.currentCountry = document.getElementById('currentCountry');
  elements.currentGroup = document.getElementById('currentGroup');
  elements.currentKeyword = document.getElementById('currentKeyword');
  elements.currentTable = document.getElementById('currentTable');
  elements.overallProgress = document.getElementById('overallProgress');
  elements.progressFill = document.getElementById('progressFill');
  elements.timeElapsed = document.getElementById('timeElapsed');
  // Matching Terms Page counters
  elements.rowsMatchingKeywords = document.getElementById('rowsMatchingKeywords');
  elements.rowsMatchingParent = document.getElementById('rowsMatchingParent');
  elements.rowsMatchingClusters = document.getElementById('rowsMatchingClusters');
  // Related Terms Page counters
  elements.rowsRelatedKeywords = document.getElementById('rowsRelatedKeywords');
  elements.rowsRelatedParent = document.getElementById('rowsRelatedParent');
  elements.rowsRelatedClusters = document.getElementById('rowsRelatedClusters');
  // Suggestions Page counters
  elements.rowsSuggestions = document.getElementById('rowsSuggestions');

  // Credit elements
  elements.creditLimit = document.getElementById('creditLimit');
  elements.creditUsages = document.getElementById('creditUsages');
  elements.creditRemaining = document.getElementById('creditRemaining');
  elements.exportLimit = document.getElementById('exportLimit');
  elements.exported = document.getElementById('exported');
  elements.remainingExport = document.getElementById('remainingExport');

  // Buttons
  elements.startButton = document.getElementById('startButton');
  elements.pauseButton = document.getElementById('pauseButton');
  elements.stopButton = document.getElementById('stopButton');
  elements.downloadCurrentButton = document.getElementById('downloadCurrentButton');
  elements.clearDataButton = document.getElementById('clearDataButton');

  // Status
  elements.status = document.getElementById('status');
}

function setupEventListeners() {
  // Config toggle
  elements.configToggle.addEventListener('click', toggleConfig);

  // Config buttons
  elements.resetConfigButton.addEventListener('click', handleResetConfig);
  elements.applyConfigButton.addEventListener('click', handleApplyConfig);

  // Buttons
  elements.startButton.addEventListener('click', handleStart);
  elements.pauseButton.addEventListener('click', handlePause);
  elements.stopButton.addEventListener('click', handleStop);
  elements.downloadCurrentButton.addEventListener('click', handleDownloadCurrent);
  elements.clearDataButton.addEventListener('click', handleClearData);
}

// ====================================
// CONFIGURATION MANAGEMENT
// ====================================
function loadConfigAndStats() {
  chrome.storage.local.get([
    'config',
    'stats',
    'accumulatedData',
    'groupedKeywords',
    'currentCountryIndex',
    'currentGroupIndex',
    'isPaused',
    'processingInProgress',
    'creditInfo'
  ], function (data) {
    // Load config
    if (data.config) {
      config = { ...DEFAULT_CONFIG, ...data.config };
    }

    // Update config inputs
    elements.batchSize.value = config.batchSize;
    elements.startRow.value = config.startRow;
    elements.endRow.value = config.endRow || '';
    elements.delayMin.value = config.delayMin;
    elements.delayMax.value = config.delayMax;
    elements.autoDownloadInterval.value = config.autoDownloadInterval;

    // Load stats (but exclude isPaused and isProcessing as they are derived from storage flags)
    if (data.stats) {
      const { isPaused: _, isProcessing: __, ...savedStats } = data.stats;
      stats = { ...stats, ...savedStats };
    }

    // Check processing state
    if (data.processingInProgress) {
      stats.isPaused = Boolean(data.isPaused);
      stats.isProcessing = data.processingInProgress && !stats.isPaused;
    } else {
      stats.isPaused = false;
      stats.isProcessing = false;
    }

    // Load accumulated row counts
    if (data.accumulatedData) {
      stats.rowCounts = {
        matchingTerms: data.accumulatedData.matchingTerms?.length || 0,
        parentTopics: data.accumulatedData.parentTopics?.length || 0,
        clustersByTerms: data.accumulatedData.clustersByTerms?.length || 0,
        searchSuggestions: data.accumulatedData.searchSuggestions?.length || 0,
        relatedTermsKeywords: data.accumulatedData.relatedTermsKeywords?.length || 0,
        relatedTermsParentTopics: data.accumulatedData.relatedTermsParentTopics?.length || 0,
        relatedTermsClustersByTerms: data.accumulatedData.relatedTermsClustersByTerms?.length || 0
      };
    }

    // Calculate progress if processing
    if (data.groupedKeywords && data.currentCountryIndex !== undefined) {
      const countries = Object.keys(data.groupedKeywords);
      if (countries.length > 0) {
        const currentCountryIndex = data.currentCountryIndex || 0;
        const currentGroupIndex = data.currentGroupIndex || 0;
        const currentCountry = countries[currentCountryIndex];

        stats.currentCountry = currentCountry || '-';

        if (data.groupedKeywords[currentCountry]) {
          const totalGroups = data.groupedKeywords[currentCountry].length;
          stats.currentGroup = `${currentGroupIndex + 1}/${totalGroups}`;

          // Calculate total and processed keywords
          let total = 0;
          let processed = 0;
          countries.forEach((country, cIndex) => {
            const groups = data.groupedKeywords[country];
            groups.forEach((group, gIndex) => {
              total += group.length;
              // Count completed groups (before current) only
              // The current group being processed is not yet complete
              if (cIndex < currentCountryIndex || (cIndex === currentCountryIndex && gIndex < currentGroupIndex)) {
                processed += group.length;
              }
            });
          });

          stats.totalKeywords = total;
          stats.processedKeywords = processed;
          stats.overallProgress = total > 0 ? Math.round((processed / total) * 100) : 0;
        }
      }
    }

    updateUI();

    // Only start timer if actually processing
    if (stats.isProcessing && !stats.isPaused) {
      startTimer();
    }
  });
}

function saveConfig() {
  // Read values from inputs
  config.batchSize = parseInt(elements.batchSize.value) || 5;
  config.startRow = parseInt(elements.startRow.value) || 0;
  config.endRow = elements.endRow.value ? parseInt(elements.endRow.value) : null;
  config.delayMin = parseFloat(elements.delayMin.value) || 2;
  config.delayMax = parseFloat(elements.delayMax.value) || 6;
  config.autoDownloadInterval = parseInt(elements.autoDownloadInterval.value) || 50;

  // Validate
  if (config.delayMin > config.delayMax) {
    config.delayMax = config.delayMin;
    elements.delayMax.value = config.delayMax;
  }

  if (config.endRow !== null && config.endRow < config.startRow) {
    config.endRow = config.startRow;
    elements.endRow.value = config.endRow;
  }

  // Save to storage
  chrome.storage.local.set({ config: config }, function () {
    showConfigSaved();
  });
}

function showConfigSaved() {
  elements.configSaved.classList.add('show');
  setTimeout(() => {
    elements.configSaved.classList.remove('show');
  }, 2000);
}

function toggleConfig() {
  elements.settingsPanel.classList.toggle('collapsed');
}

function handleResetConfig() {
  // Reset inputs to default values
  elements.batchSize.value = DEFAULT_CONFIG.batchSize;
  elements.startRow.value = DEFAULT_CONFIG.startRow;
  elements.endRow.value = DEFAULT_CONFIG.endRow === null ? '' : DEFAULT_CONFIG.endRow;
  elements.delayMin.value = DEFAULT_CONFIG.delayMin;
  elements.delayMax.value = DEFAULT_CONFIG.delayMax;
  elements.autoDownloadInterval.value = DEFAULT_CONFIG.autoDownloadInterval;
}

function handleApplyConfig() {
  saveConfig();
}

// ====================================
// BUTTON HANDLERS
// ====================================
function handleStart() {
  if (stats.isPaused) {
    // Resume
    handleResume();
  } else {
    // Start fresh
    startProcessing();
  }
}

function startProcessing() {
  elements.status.textContent = 'Processing CSV file...';

  // Read the input.csv file from the extension directory
  fetch(chrome.runtime.getURL('input.csv'))
    .then(response => {
      if (!response.ok) {
        throw new Error('CSV file not found');
      }
      return response.text();
    })
    .then(csvData => {
      try {
        const groupedKeywords = processCSV(csvData);

        // Calculate total keywords
        const countries = Object.keys(groupedKeywords);
        let total = 0;
        countries.forEach(country => {
          groupedKeywords[country].forEach(group => {
            total += group.length;
          });
        });

        // Initialize stats
        stats.totalKeywords = total;
        stats.processedKeywords = 0;
        stats.overallProgress = 0;
        stats.startTime = Date.now();
        stats.isProcessing = true;
        stats.isPaused = false;
        stats.processingStatus = 'Processing';

        // Store the processed data
        chrome.storage.local.set({
          groupedKeywords: groupedKeywords,
          currentCountryIndex: 0,
          currentGroupIndex: 0,
          accumulatedData: {
            matchingTerms: [],
            clustersByTerms: [],
            parentTopics: [],
            searchSuggestions: []
          },
          config: config,
          stats: stats,
          isPaused: false,
          processingInProgress: true,
          isStopped: false,
          totalKeywordsProcessed: 0,
          lastAutoDownloadCount: 0
        }, function () {
          elements.status.textContent = 'CSV processed successfully! Opening Ahrefs page...';

          // Open Ahrefs page with the first country's URL
          const firstCountry = countries[0];
          const countryCode = getCountryCode(firstCountry);
          chrome.tabs.create({ url: `https://hrefs.digitavision.com/keywords-explorer/google/${countryCode}/overview` });

          updateUI();
          startTimer();
        });
      } catch (error) {
        elements.status.textContent = `Error processing CSV: ${error.message}`;
      }
    })
    .catch(error => {
      elements.status.textContent = `Error reading CSV file: ${error.message}`;
    });
}

function handleResume() {
  // Resume processing without downloading
  elements.status.textContent = 'Resuming processing...';

  chrome.storage.local.set({
    isPaused: false,
    processingInProgress: true,
    isStopped: false
  }, function () {
    // Update local stats AFTER storage is set to ensure consistency
    stats.isPaused = false;
    stats.isProcessing = true;
    stats.processingStatus = 'Processing';

    // Send message to content script to resume
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { type: 'RESUME' }).catch(() => {
          console.log('[Popup] Content script not ready for RESUME message');
        });
      }
    });

    updateUI();
    startTimer();
  });
}

function handlePause() {
  // Send PAUSE message directly to content script
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'PAUSE' }).catch(() => {
        console.log('[Popup] Content script not ready for PAUSE message');
      });
    }
  });

  elements.status.textContent = 'Processing paused';

  chrome.storage.local.set({
    isPaused: true,
    processingInProgress: true,
    isStopped: false
  }, function () {
    // Update local stats AFTER storage is set to ensure consistency
    stats.isPaused = true;
    stats.isProcessing = false;
    stats.processingStatus = 'Paused';

    updateUI();
    stopTimer();
  });
}

function handleStop() {
  // Send STOP message directly to content script
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'STOP' }).catch(() => {
        console.log('[Popup] Content script not ready for STOP message');
      });
    }
  });

  elements.status.textContent = 'Processing stopped. Data preserved.';

  chrome.storage.local.set({
    isPaused: false,
    processingInProgress: false,
    isStopped: true
  }, function () {
    // Update local stats AFTER storage is set to ensure consistency
    stats.isPaused = false;
    stats.isProcessing = false;
    stats.processingStatus = 'Idle';

    updateUI();
    stopTimer();
  });
}

function handleDownloadCurrent() {
  downloadTimestampedExcel('manual');
}

function handleClearData() {
  if (confirm('Are you sure you want to clear all accumulated data? This cannot be undone.')) {
    chrome.storage.local.set({
      accumulatedData: {
        matchingTerms: [],
        clustersByTerms: [],
        parentTopics: [],
        searchSuggestions: []
      },
      currentCountryIndex: 0,
      currentGroupIndex: 0,
      stats: null,
      totalKeywordsProcessed: 0,
      lastAutoDownloadCount: 0
    }, function () {
      stats.rowCounts = {
        matchingTerms: 0,
        parentTopics: 0,
        clustersByTerms: 0,
        searchSuggestions: 0
      };
      stats.processedKeywords = 0;
      stats.overallProgress = 0;
      stats.currentCountry = '-';
      stats.currentGroup = '-';
      stats.currentKeyword = '-';
      stats.currentTable = '-';

      elements.status.textContent = 'All data cleared successfully';
      updateUI();
    });
  }
}

// ====================================
// DOWNLOAD FUNCTIONS
// ====================================
function downloadTimestampedExcel(source) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(['accumulatedData'], function (data) {
      if (!data.accumulatedData) {
        elements.status.textContent = 'No data to download';
        reject('No data');
        return;
      }

      const accumulated = data.accumulatedData;
      const hasData = accumulated.matchingTerms?.length > 0 ||
        accumulated.parentTopics?.length > 0 ||
        accumulated.clustersByTerms?.length > 0 ||
        accumulated.searchSuggestions?.length > 0;

      if (!hasData) {
        elements.status.textContent = 'No data available to download';
        reject('No data');
        return;
      }

      elements.status.textContent = 'Generating Excel file...';

      loadXLSXLibraryForPopup().then(XLSX => {
        const wb = XLSX.utils.book_new();

        // Only create the merged "All Combined" sheet
        const mergedData = createMergedDataArray(accumulated);
        if (mergedData.length > 1) { // Has header + at least one data row
          const wsMerged = XLSX.utils.aoa_to_sheet(mergedData);
          XLSX.utils.book_append_sheet(wb, wsMerged, 'All Combined');
          console.log(`[Popup] Added merged sheet "All Combined" with ${mergedData.length - 1} data rows`);
        } else {
          console.log('[Popup] No data to download');
          elements.status.textContent = 'No data available to download';
          reject('No data');
          return;
        }

        // Generate binary
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'binary' });

        const buf = new ArrayBuffer(wbout.length);
        const view = new Uint8Array(buf);
        for (let i = 0; i < wbout.length; i++) {
          view[i] = wbout.charCodeAt(i) & 0xff;
        }

        const blob = new Blob([buf], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;

        // Generate timestamp
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
        a.download = `ahrefs_keywords_${timestamp}.xlsx`;

        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        if (source === 'manual') {
          elements.status.textContent = 'Excel file downloaded successfully!';
        } else if (source === 'resume') {
          elements.status.textContent = 'Data downloaded. Resuming processing...';
        } else {
          elements.status.textContent = 'Auto-download complete';
        }

        resolve();
      }).catch(error => {
        elements.status.textContent = `Error generating Excel: ${error.message}`;
        reject(error);
      });
    });
  });
}

function parseCSVToArray(csvString) {
  const lines = csvString.split('\n').filter(line => line.trim());
  return lines.map(line => parseCSVRow(line));
}

// Helper function to create merged CSV data from all sheets
function createMergedDataArray(accumulated) {
  console.log('[Popup] Creating merged CSV data from all sheets...');

  const mergedRows = [];

  // Add header row (standardized columns)
  mergedRows.push(['type', 'keyword', 'search_volume', 'related_keywords', 'country']);

  // Process Search Suggestions
  if (accumulated.searchSuggestions && accumulated.searchSuggestions.length > 0) {
    accumulated.searchSuggestions.forEach(row => {
      const fields = parseCSVRow(row);
      // Keep: Country, Keyword, SV (add empty Related Keywords)
      if (fields.length >= 3) {
        mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
      }
    });
  }

  // Process Matching Terms
  if (accumulated.matchingTerms && accumulated.matchingTerms.length > 0) {
    accumulated.matchingTerms.forEach(row => {
      const fields = parseCSVRow(row);
      // Keep: Country, Keyword, SV (add empty Related Keywords)
      if (fields.length >= 3) {
        mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
      }
    });
  }

  // Process Parent Topics
  if (accumulated.parentTopics && accumulated.parentTopics.length > 0) {
    accumulated.parentTopics.forEach(row => {
      const fields = parseCSVRow(row);
      // Keep: Country, Keyword, SV (add empty Related Keywords)
      if (fields.length >= 3) {
        mergedRows.push(['Ahrefs', fields[1], fields[2], '', fields[0]]);
      }
    });
  }

  // Process Clusters by Terms
  if (accumulated.clustersByTerms && accumulated.clustersByTerms.length > 0) {
    accumulated.clustersByTerms.forEach(row => {
      const fields = parseCSVRow(row);
      // Original columns: Country, Terms, SV, GSV, GTP, Keywords, Related Keywords
      // Keep: Country (0), Terms as Keyword (1), SV (2), Related Keywords (6)
      if (fields.length >= 7) {
        mergedRows.push(['Ahrefs', fields[1], fields[2], fields[6], fields[0]]);
      }
    });
  }

  console.log(`[Popup] Merged data contains ${mergedRows.length - 1} total rows`);
  return mergedRows;
}

function parseCSVRow(row) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    const nextChar = row[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  result.push(current);
  return result;
}

// ====================================
// MESSAGE LISTENER
// ====================================
function setupMessageListener() {
  // Listen for messages from content script
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'PROGRESS_UPDATE') {
      updateStatsFromMessage(message.data);
    } else if (message.type === 'PROCESSING_COMPLETE') {
      handleProcessingComplete(message.finalRowCounts);
    }
  });

  // Listen for storage changes in real-time
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local') {
      // Reload stats when they change
      if (changes.stats) {
        const newStats = changes.stats.newValue;
        if (newStats) {
          stats = { ...stats, ...newStats };
          updateUI();
        }
      }

      // Reload accumulated data when it changes
      if (changes.accumulatedData) {
        const newData = changes.accumulatedData.newValue;
        if (newData) {
          stats.rowCounts = {
            matchingTerms: newData.matchingTerms?.length || 0,
            parentTopics: newData.parentTopics?.length || 0,
            clustersByTerms: newData.clustersByTerms?.length || 0,
            searchSuggestions: newData.searchSuggestions?.length || 0,
            relatedTermsKeywords: newData.relatedTermsKeywords?.length || 0,
            relatedTermsParentTopics: newData.relatedTermsParentTopics?.length || 0,
            relatedTermsClustersByTerms: newData.relatedTermsClustersByTerms?.length || 0
          };
          updateUI();
        }
      }

      // Update progress when country/group index changes (only update progress, not full state)
      if (changes.currentCountryIndex || changes.currentGroupIndex || changes.groupedKeywords) {
        chrome.storage.local.get(['groupedKeywords', 'currentCountryIndex', 'currentGroupIndex'], function (data) {
          if (data.groupedKeywords && data.currentCountryIndex !== undefined) {
            const countries = Object.keys(data.groupedKeywords);
            if (countries.length > 0) {
              const currentCountryIndex = data.currentCountryIndex || 0;
              const currentGroupIndex = data.currentGroupIndex || 0;
              const currentCountry = countries[currentCountryIndex];

              stats.currentCountry = currentCountry || '-';

              if (data.groupedKeywords[currentCountry]) {
                const totalGroups = data.groupedKeywords[currentCountry].length;
                stats.currentGroup = `${currentGroupIndex + 1}/${totalGroups}`;

                // Calculate total and processed keywords
                let total = 0;
                let processed = 0;
                countries.forEach((country, cIndex) => {
                  const groups = data.groupedKeywords[country];
                  groups.forEach((group, gIndex) => {
                    total += group.length;
                    if (cIndex < currentCountryIndex || (cIndex === currentCountryIndex && gIndex < currentGroupIndex)) {
                      processed += group.length;
                    }
                  });
                });

                stats.totalKeywords = total;
                stats.processedKeywords = processed;
                stats.overallProgress = total > 0 ? Math.round((processed / total) * 100) : 0;
              }

              updateUI();
            }
          }
        });
      }

      // Update credit display when credit info changes
      if (changes.creditInfo) {
        updateCreditDisplay();
      }

      // Processing state is handled by the button handler callbacks (handleResume, handlePause, handleStop)
      // to avoid race conditions with storage updates
    }
  });
}

function updateStatsFromMessage(data) {
  // Update stats
  if (data.currentCountry) stats.currentCountry = data.currentCountry;
  if (data.currentGroup !== undefined) stats.currentGroup = data.currentGroup;
  if (data.currentKeyword) stats.currentKeyword = data.currentKeyword;
  if (data.currentTable) stats.currentTable = data.currentTable;
  if (data.status) stats.processingStatus = data.status;

  if (data.rowCounts) {
    stats.rowCounts = data.rowCounts;
  }

  if (data.progress !== undefined) {
    stats.overallProgress = data.progress;
  }

  if (data.processedKeywords !== undefined) {
    stats.processedKeywords = data.processedKeywords;
  }

  if (data.totalKeywords !== undefined) {
    stats.totalKeywords = data.totalKeywords;
  }

  // Save to storage (exclude isPaused and isProcessing to prevent overriding)
  const { isPaused: _, isProcessing: __, ...statsToSave } = stats;
  chrome.storage.local.set({ stats: statsToSave });

  // Update UI
  updateUI();
}

function handleProcessingComplete(finalRowCounts) {
  // Update final row counts if provided (keep this data)
  if (finalRowCounts) {
    stats.rowCounts = finalRowCounts;
    console.log('[Popup] Final row counts:', finalRowCounts);
  }

  // Reset all stats except rowCounts
  stats.isProcessing = false;
  stats.isPaused = false;
  stats.processingStatus = 'Idle';
  stats.currentCountry = '-';
  stats.currentGroup = '-';
  stats.currentKeyword = '-';
  stats.currentTable = '-';
  stats.overallProgress = 0;
  stats.totalKeywords = 0;
  stats.processedKeywords = 0;
  stats.startTime = null;
  stats.elapsedTime = 0;

  // Save stats excluding processing flags
  const { isPaused: _, isProcessing: __, ...statsToSave } = stats;
  chrome.storage.local.set({
    stats: statsToSave,
    processingInProgress: false,
    isPaused: false
  });

  elements.status.textContent = 'Processing complete! Data ready for download.';
  updateUI();
  stopTimer();
}

// ====================================
// UI UPDATE
// ====================================
function updateUI() {
  // Update status indicator
  elements.processingStatus.textContent = stats.processingStatus;
  elements.processingStatus.className = 'status-badge-bottom';
  if (stats.processingStatus === 'Processing') {
    elements.processingStatus.classList.add('processing');
  } else if (stats.processingStatus === 'Paused') {
    elements.processingStatus.classList.add('paused');
  } else if (stats.processingStatus === 'Complete') {
    elements.processingStatus.classList.add('complete');
  } else if (stats.processingStatus === 'Idle') {
    elements.processingStatus.classList.add('idle');
  }

  // Update stats
  elements.currentCountry.textContent = stats.currentCountry;
  elements.currentGroup.textContent = stats.currentGroup;
  elements.currentKeyword.textContent = stats.currentKeyword;
  elements.currentTable.textContent = stats.currentTable;

  // Update progress
  const progressText = stats.totalKeywords > 0
    ? `${stats.overallProgress}% - ${stats.processedKeywords}/${stats.totalKeywords} keywords`
    : `${stats.overallProgress}%`;
  elements.overallProgress.textContent = progressText;
  elements.progressFill.style.width = stats.overallProgress + '%';

  // Update row counts
  // Matching Terms Page
  elements.rowsMatchingKeywords.textContent = stats.rowCounts.matchingTerms;
  elements.rowsMatchingParent.textContent = stats.rowCounts.parentTopics;
  elements.rowsMatchingClusters.textContent = stats.rowCounts.clustersByTerms;
  // Related Terms Page
  elements.rowsRelatedKeywords.textContent = stats.rowCounts.relatedTermsKeywords;
  elements.rowsRelatedParent.textContent = stats.rowCounts.relatedTermsParentTopics;
  elements.rowsRelatedClusters.textContent = stats.rowCounts.relatedTermsClustersByTerms;
  // Suggestions Page
  elements.rowsSuggestions.textContent = stats.rowCounts.searchSuggestions;

  // Update credit display
  updateCreditDisplay();

  // Update buttons
  updateButtons();
}

function updateButtons() {
  if (stats.isProcessing) {
    elements.startButton.textContent = 'Start';
    elements.startButton.disabled = true;
    elements.pauseButton.disabled = false;
    elements.pauseButton.classList.add('btn-pause');
    elements.stopButton.disabled = false;
    elements.stopButton.classList.add('btn-stop');
    elements.clearDataButton.disabled = true;
  } else if (stats.isPaused) {
    elements.startButton.disabled = false;
    elements.startButton.textContent = 'Resume';
    elements.pauseButton.disabled = true;
    elements.pauseButton.classList.remove('btn-pause');
    elements.stopButton.disabled = false;
    elements.stopButton.classList.add('btn-stop');
    elements.clearDataButton.disabled = false;
  } else {
    elements.startButton.disabled = false;
    elements.startButton.textContent = 'Start';
    elements.pauseButton.disabled = true;
    elements.pauseButton.classList.remove('btn-pause');
    elements.stopButton.disabled = true;
    elements.stopButton.classList.remove('btn-stop');
    elements.clearDataButton.disabled = false;
  }
}

function updateCreditDisplay() {
  chrome.storage.local.get(['creditInfo'], function (data) {
    if (data.creditInfo) {
      const credit = data.creditInfo;
      elements.creditLimit.textContent = credit.limit || '--';
      elements.creditUsages.textContent = credit.usages || '--';
      elements.creditRemaining.textContent = credit.remaining || '--';
      elements.exportLimit.textContent = credit.exportLimit ? credit.exportLimit.toLocaleString() : '--';
      elements.exported.textContent = credit.exported ? credit.exported.toLocaleString() : '--';
      elements.remainingExport.textContent = credit.remainingExport ? credit.remainingExport.toLocaleString() : '--';
    } else {
      // Set default values if no credit info available
      elements.creditLimit.textContent = '--';
      elements.creditUsages.textContent = '--';
      elements.creditRemaining.textContent = '--';
      elements.exportLimit.textContent = '--';
      elements.exported.textContent = '--';
      elements.remainingExport.textContent = '--';
    }
  });
}

// ====================================
// TIMER FUNCTIONS
// ====================================
function startTimer() {
  if (timerInterval) return;

  if (!stats.startTime) {
    stats.startTime = Date.now();
  }

  timerInterval = setInterval(() => {
    if (stats.startTime) {
      stats.elapsedTime = Date.now() - stats.startTime;
      updateTimeDisplay();
    }
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function updateTimeDisplay() {
  const seconds = Math.floor(stats.elapsedTime / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);

  let timeString;
  if (hours > 0) {
    timeString = `${hours}h ${minutes % 60}m`;
  } else if (minutes > 0) {
    timeString = `${minutes}m`;
  } else {
    timeString = `${seconds}s`;
  }

  elements.timeElapsed.textContent = timeString;
}

// ====================================
// CSV PROCESSING
// ====================================
function processCSV(csvData) {
  const lines = csvData.split('\n').filter(line => line.trim());
  const headers = lines[0].split(',').map(h => h.trim());

  // Apply start and end row filters
  let dataLines = lines.slice(1);

  if (config.startRow > 0) {
    dataLines = dataLines.slice(config.startRow);
  }

  if (config.endRow !== null && config.endRow > config.startRow) {
    const count = config.endRow - config.startRow;
    dataLines = dataLines.slice(0, count);
  }

  // Parse data
  const data = dataLines.map(line => {
    const values = line.split(',').map(v => v.trim());
    return {
      country: values[0],
      keyword: values[1]
    };
  }).filter(item => item.country && item.keyword);

  // Group by country
  const groupedByCountry = {};
  data.forEach(item => {
    if (!groupedByCountry[item.country]) {
      groupedByCountry[item.country] = [];
    }
    groupedByCountry[item.country].push(item.keyword);
  });

  // Split each country's keywords into groups based on batchSize
  const result = {};
  Object.keys(groupedByCountry).forEach(country => {
    const keywords = groupedByCountry[country];
    const groups = [];

    for (let i = 0; i < keywords.length; i += config.batchSize) {
      groups.push(keywords.slice(i, i + config.batchSize));
    }

    result[country] = groups;
  });

  console.log('Grouped Keywords:', JSON.stringify(result, null, 2));
  return result;
}

function getCountryCode(country) {
  const countryMap = {
    'malaysia': 'my', 'singapore': 'sg', 'indonesia': 'id', 'thailand': 'th',
    'philippines': 'ph', 'vietnam': 'vn', 'brunei': 'bn', 'myanmar': 'mm',
    'cambodia': 'kh', 'laos': 'la', 'india': 'in', 'pakistan': 'pk',
    'bangladesh': 'bd', 'sri lanka': 'lk', 'nepal': 'np', 'bhutan': 'bt',
    'maldives': 'mv', 'afghanistan': 'af', 'australia': 'au', 'new zealand': 'nz',
    'united states': 'us', 'united kingdom': 'gb', 'canada': 'ca', 'germany': 'de',
    'france': 'fr', 'spain': 'es', 'italy': 'it', 'netherlands': 'nl',
    'belgium': 'be', 'switzerland': 'ch', 'austria': 'at', 'sweden': 'se',
    'norway': 'no', 'denmark': 'dk', 'finland': 'fi', 'poland': 'pl',
    'czech republic': 'cz', 'hungary': 'hu', 'romania': 'ro', 'turkey': 'tr',
    'saudi arabia': 'sa', 'uae': 'ae', 'egypt': 'eg', 'south africa': 'za',
    'brazil': 'br', 'mexico': 'mx', 'argentina': 'ar', 'chile': 'cl',
    'colombia': 'co', 'peru': 'pe', 'japan': 'jp', 'south korea': 'kr',
    'china': 'cn', 'hong kong': 'hk', 'taiwan': 'tw'
  };
  return countryMap[country.toLowerCase()] || 'my';
}

function loadXLSXLibraryForPopup() {
  if (window.XLSX) {
    return Promise.resolve(window.XLSX);
  }
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('xlsx.full.min.js');
  document.head.appendChild(script);
  return new Promise((resolve) => {
    script.onload = () => {
      resolve(window.XLSX);
    };
  });
}
