document.addEventListener('DOMContentLoaded', async () => {
  const startBtn = document.getElementById('start-btn');
  const stopBtn = document.getElementById('stop-btn');
  const downloadBtn = document.getElementById('download-btn');
  const clearBtn = document.getElementById('clear-btn');
  const reloadBtn = document.getElementById('reload-btn');
  const statusEl = document.getElementById('status-text');
  const progressBar = document.getElementById('item-progress');
  const statsTotal = document.getElementById('stats-total');
  const statsCompleted = document.getElementById('stats-completed');
  const statsErrors = document.getElementById('stats-errors');
  const statsPending = document.getElementById('stats-pending');
  const jsonParseToggle = document.getElementById('json-parse-toggle');
  const startRowInput = document.getElementById('start-row');
  const endRowInput = document.getElementById('end-row');
  const timerSection = document.getElementById('timer-section');
  const timerCountdown = document.getElementById('timer-countdown');
  let timerInterval = null;

  // Load saved JSON parse setting
  const savedJsonParseSetting = localStorage.getItem('jsonParseEnabled');
  jsonParseToggle.checked = savedJsonParseSetting === 'true';

  // Load saved row range settings
  const savedStartRow = localStorage.getItem('startRow');
  const savedEndRow = localStorage.getItem('endRow');
  if (savedStartRow) startRowInput.value = savedStartRow;
  if (savedEndRow) endRowInput.value = savedEndRow;

  // Save JSON parse setting when changed
  jsonParseToggle.addEventListener('change', () => {
    localStorage.setItem('jsonParseEnabled', jsonParseToggle.checked);
    console.log('JSON parse setting:', jsonParseToggle.checked ? 'enabled' : 'disabled');
  });

  // Save row range settings when changed
  startRowInput.addEventListener('change', () => {
    localStorage.setItem('startRow', startRowInput.value);
    console.log('Start row:', startRowInput.value || 'default (1)');
  });

  endRowInput.addEventListener('change', () => {
    localStorage.setItem('endRow', endRowInput.value);
    console.log('End row:', endRowInput.value || 'default (all)');
  });

  // Initialize UI state
  updateUI({ isRunning: false, totalItems: 0, completedItems: 0, errorItems: 0 });

  // Track if we were processing (to detect completion)
  let wasProcessing = false;
  let lastCompletedCount = 0;
  let pollInterval = null;

  // Get initial state and refresh stats from database
  // Note: We no longer auto-refresh from XLSX to preserve collected data
  // Users can manually reload using the "Reload from XLSX" button
  refreshStats(); // This also calls refreshTotalXlsxRows() after updateUI

  // Listen for updates
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'STATE_UPDATE') {
      handleStateUpdate(message.payload);
    }
  });

  function handleStateUpdate(state) {
    const { isRunning, totalItems, completedItems, errorItems } = state;
    const pendingItems = Math.max(0, totalItems - completedItems - errorItems);

    console.log('State update:', { isRunning, totalItems, completedItems, errorItems, pendingItems });

    // Auto-download when processing completes (was running, now stopped, no pending items)
    if (wasProcessing && !isRunning && pendingItems === 0 && totalItems > 0) {
      console.log('Processing complete! Auto-downloading results...');
      stopPolling();
      setTimeout(() => {
        autoDownloadResults();
      }, 1000);
    }

    // Start/stop polling based on running state
    if (isRunning && !pollInterval) {
      startPolling();
    } else if (!isRunning && pollInterval) {
      stopPolling();
    }

    // Update tracking
    wasProcessing = isRunning;
    lastCompletedCount = completedItems;

    updateUI(state);
    // Update total xlsx rows after updateUI
    refreshTotalXlsxRows();
  }

  function startPolling() {
    if (pollInterval) return;
    console.log('Starting polling for updates...');
    pollInterval = setInterval(() => {
      refreshStats();
    }, 2000); // Poll every 2 seconds
  }

  function stopPolling() {
    if (pollInterval) {
      console.log('Stopping polling...');
      clearInterval(pollInterval);
      pollInterval = null;
    }
  }

  function autoDownloadResults() {
    // Direct download from IndexedDB instead of using message
    const dbName = 'ai-detector-db';
    const request = indexedDB.open(dbName);

    request.onsuccess = (event) => {
      const db = event.target.result;
      const transaction = db.transaction(['responses'], 'readonly');
      const store = transaction.objectStore('responses');
      const getAllRequest = store.getAll();

      getAllRequest.onsuccess = () => {
        const data = getAllRequest.result;
        if (!data || data.length === 0) {
          console.log('No data to download');
          return;
        }

        // Create CSV content
        const csvRows = [];
        csvRows.push(['id', 'response', 'status', 'ai_detection_percentage'].join(','));

        for (const item of data) {
          // Use originalId if available (for duplicate ID support), fallback to id
          const id = escapeCSV(item.originalId || item.id || '');
          const response = escapeCSV(item.response || '');
          const status = escapeCSV(item.status || '');
          const aiPercentage = item.aiDetectionPercentage !== undefined && item.aiDetectionPercentage !== null
            ? item.aiDetectionPercentage
            : '';
          csvRows.push([id, response, status, aiPercentage].join(','));
        }

        const csvContent = csvRows.join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);

        const startRow = startRowInput.value || '1';
        const endRow = endRowInput.value || 'end';
        const rangeStr = `${startRow}-${endRow}`;
        const dateStr = new Date().toISOString().slice(0, 10);
        link.setAttribute('download', `ai_detection_results_${rangeStr}_${dateStr}.csv`);

        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        console.log('Auto-download completed!');
      };

      getAllRequest.onerror = () => {
        console.error('Failed to get data for auto-download');
      };

      transaction.oncomplete = () => db.close();
    };

    request.onerror = () => {
      console.error('Failed to open database for auto-download');
    };
  }

  startBtn.addEventListener('click', () => {
    const startRow = parseInt(startRowInput.value) || null;
    const endRow = parseInt(endRowInput.value) || null;

    // Validate row range
    if (startRow && endRow && startRow > endRow) {
      alert('Start row cannot be greater than end row');
      return;
    }

    chrome.runtime.sendMessage({
      type: 'START_PROCESSING',
      startRow: startRow,
      endRow: endRow
    }, (response) => {
        if (!response.success && response.error) {
            alert('Error: ' + response.error);
        }
    });
  });

  stopBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'STOP_PROCESSING' });
  });

  downloadBtn.addEventListener('click', () => {
    downloadResultsCSV();
  });

  clearBtn.addEventListener('click', () => {
    clearAllData();
  });

  reloadBtn.addEventListener('click', () => {
    reloadFromXlsx();
  });

  function refreshStats() {
    chrome.runtime.sendMessage({ type: 'GET_STATE' }, (response) => {
      if (response && response.success) {
        handleStateUpdate(response.data);
      }
    });
  }

  async function refreshTotalXlsxRows() {
    try {
      if (typeof XlsxLoader !== 'undefined') {
        const totalRows = await XlsxLoader.getTotalRowCount();
        statsTotal.textContent = totalRows;
        console.log('Total xlsx rows:', totalRows);
      }
    } catch (error) {
      console.error('Error getting total xlsx rows:', error);
    }
  }

  function updateUI(state) {
    const { isRunning, totalItems, completedItems, errorItems, tabOpenedTime } = state;
    const pendingItems = Math.max(0, totalItems - completedItems - errorItems);

    // Update buttons
    startBtn.disabled = isRunning;
    stopBtn.disabled = !isRunning;

    statusEl.textContent = isRunning ? 'Processing running...' : 'Idle';
    statusEl.className = isRunning ? 'status-running' : 'status-idle';

    // Update stats (Total shows xlsx total rows, Pending shows "completed/rangeTotal" progress)
    // statsTotal is updated by refreshTotalXlsxRows(), not here
    statsCompleted.textContent = completedItems;
    statsErrors.textContent = errorItems;

    // Show progress as "completed/total" format (0/5 → 1/5 → 2/5 → ... → 5/5)
    statsPending.textContent = `${completedItems}/${totalItems}`;

    // Update progress bar
    const processed = completedItems + errorItems;
    const progress = totalItems > 0 ? (processed / totalItems) * 100 : 0;
    progressBar.style.width = `${progress}%`;

    // Update timer
    updateTimer(isRunning, tabOpenedTime);
  }

  function updateTimer(isRunning, tabOpenedTime) {
    if (!isRunning || !tabOpenedTime) {
      timerSection.style.display = 'none';
      if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
      return;
    }

    timerSection.style.display = 'flex';

    // Clear existing interval
    if (timerInterval) {
      clearInterval(timerInterval);
    }

    // Update countdown every second
    const updateCountdown = () => {
      const elapsed = Date.now() - tabOpenedTime;
      const remaining = Math.max(0, 300000 - elapsed); // 5 minutes = 300000ms

      const minutes = Math.floor(remaining / 60000);
      const seconds = Math.floor((remaining % 60000) / 1000);

      timerCountdown.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;

      if (remaining <= 0) {
        timerCountdown.textContent = 'Refreshing...';
      }
    };

    updateCountdown();
    timerInterval = setInterval(updateCountdown, 1000);
  }

  function downloadResultsCSV() {
    chrome.runtime.sendMessage({ type: 'GET_DATA' }, (response) => {
      if (!response || !response.success) {
        alert('Error fetching data: ' + (response?.error || 'Unknown error'));
        return;
      }

      const data = response.data;
      if (!data || data.length === 0) {
        alert('No data available to download');
        return;
      }

      // Create CSV content with id, response, status, and ai_detection_percentage
      const csvRows = [];

      // Header row
      csvRows.push(['id', 'response', 'status', 'ai_detection_percentage'].join(','));

      // Data rows
      for (const item of data) {
        // Use originalId if available (for duplicate ID support), fallback to id
        const id = escapeCSV(item.originalId || item.id || '');
        const response = escapeCSV(item.response || '');
        const status = escapeCSV(item.status || '');
        const aiPercentage = item.aiDetectionPercentage !== undefined && item.aiDetectionPercentage !== null
          ? item.aiDetectionPercentage
          : '';

        csvRows.push([id, response, status, aiPercentage].join(','));
      }

      const csvContent = csvRows.join('\n');

      // Create and download the file
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);

      // Build filename with row range
      const startRow = startRowInput.value || '1';
      const endRow = endRowInput.value || 'end';
      const rangeStr = `${startRow}-${endRow}`;
      const dateStr = new Date().toISOString().slice(0, 10);
      link.setAttribute('download', `ai_detection_results_${rangeStr}_${dateStr}.csv`);

      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    });
  }

  function escapeCSV(str) {
    if (str === null || str === undefined) return '';
    str = String(str);
    // If the string contains comma, newline, or double quote, wrap it in quotes
    if (str.includes(',') || str.includes('\n') || str.includes('\r') || str.includes('"')) {
      // Escape double quotes by doubling them
      str = str.replace(/"/g, '""');
      return `"${str}"`;
    }
    return str;
  }

  function clearAllData() {
    if (!confirm('Are you sure you want to clear completed and error items? Pending items will be kept.')) {
      return;
    }

    // Open IndexedDB and delete only completed and error items
    const dbName = 'ai-detector-db';
    const request = indexedDB.open(dbName);

    request.onsuccess = (event) => {
      const db = event.target.result;
      const transaction = db.transaction(['responses'], 'readwrite');
      const store = transaction.objectStore('responses');

      // Get all items and delete those with 'completed' or 'error' status
      const getAllRequest = store.getAll();

      getAllRequest.onsuccess = () => {
        const items = getAllRequest.result;
        let deletedCount = 0;

        items.forEach(item => {
          if (item.status === 'completed' || item.status === 'error') {
            store.delete(item.id);
            deletedCount++;
          }
        });

        transaction.oncomplete = () => {
          alert(`Cleared ${deletedCount} completed/error items. Pending items have been kept.`);
          // Refresh stats
          refreshStats();
        };
      };

      transaction.onerror = (event) => {
        alert('Error clearing data: ' + event.target.error);
      };
    };

    request.onerror = (event) => {
      alert('Error opening database: ' + event.target.error);
    };
  }

  async function autoRefreshFromXlsx() {
    try {
      // Check if XlsxLoader is available
      if (typeof XlsxLoader === 'undefined') {
        console.warn('XlsxLoader not available');
        return;
      }

      // Get JSON parse setting
      const parseJson = localStorage.getItem('jsonParseEnabled') === 'true';

      // Load fresh data from XLSX
      const result = await XlsxLoader.reloadData(parseJson);

      if (result.success) {
        console.log(`Auto-loaded ${result.count} items from data.xlsx (JSON parse: ${parseJson})`);
      } else {
        console.warn('Failed to auto-load from XLSX:', result.error);
      }
    } catch (error) {
      console.error('Error during auto-refresh:', error);
    }
  }

  async function reloadFromXlsx() {
    // Check if XlsxLoader is available
    if (typeof XlsxLoader === 'undefined') {
      alert('XLSX loader not available. Please refresh the extension.');
      return;
    }

    reloadBtn.disabled = true;
    reloadBtn.textContent = 'Loading...';

    // Get JSON parse setting
    const parseJson = jsonParseToggle.checked;

    // Get row range settings
    const startRow = parseInt(startRowInput.value) || null;
    const endRow = parseInt(endRowInput.value) || null;

    // Validate row range
    if (startRow && endRow && startRow > endRow) {
      alert('Start row cannot be greater than end row');
      reloadBtn.disabled = false;
      reloadBtn.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="23 4 23 10 17 10"></polyline>
          <polyline points="1 20 1 14 7 14"></polyline>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
        </svg>
        Reload from XLSX
      `;
      return;
    }

    try {
      const result = await XlsxLoader.reloadData(parseJson, startRow, endRow);

      if (result.success) {
        const rangeInfo = startRow || endRow
          ? ` (rows ${startRow || 1}-${endRow || 'end'})`
          : '';
        alert(`Successfully loaded ${result.count} items from data.xlsx${rangeInfo}${parseJson ? ' (JSON parsed)' : ''}`);
        // Refresh the stats display (this also updates total xlsx rows)
        refreshStats();
      } else {
        alert('Error loading data: ' + result.error);
      }
    } catch (error) {
      alert('Error loading data: ' + error.message);
    } finally {
      reloadBtn.disabled = false;
      reloadBtn.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="23 4 23 10 17 10"></polyline>
          <polyline points="1 20 1 14 7 14"></polyline>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
        </svg>
        Reload from XLSX
      `;
    }
  }
});
