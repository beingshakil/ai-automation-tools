// ============= popup.js =============

let inputUrls = [];
let batchSize = 10;
let currentState = null;

document.addEventListener("DOMContentLoaded", async () => {
  await loadInputCsv();
  await loadCurrentState();
  
  document.getElementById("startBtn").addEventListener("click", handleStart);
  document.getElementById("pauseBtn").addEventListener("click", handlePause);
  document.getElementById("downloadBtn").addEventListener("click", handleDownloadPartial);
  document.getElementById("clearBtn").addEventListener("click", handleClear);

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "progress") {
      updateProgress(message.current, message.total);
      currentState = message.state;
    } else if (message.type === "paused") {
      currentState = message.state;
      updateUIForPausedState();
    } else if (message.type === "complete") {
      currentState = message.state;
      updateUIForCompleteState();
      showStatus(`🎉 Extraction completed! ${message.totalItems} items ready for download.`, "success");
      document.getElementById("downloadBtn").style.display = "block";
      setTimeout(() => { handleDownloadPartial(); }, 500);
    }
  });
});

async function loadInputCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("input.csv"));
    const csvText = await response.text();
    inputUrls = parseCsvUrls(csvText);
    const fileInfo = document.getElementById("fileInfo");
    const endRowInput = document.getElementById("endRow");
    
    if (inputUrls.length > 0) {
      fileInfo.textContent = `✅ ${inputUrls.length} URLs loaded from input.csv`;
      fileInfo.style.backgroundColor = "#d4edda";
      fileInfo.style.color = "#155724";
      fileInfo.style.borderColor = "#c3e6cb";
      endRowInput.placeholder = `End at row (max: ${inputUrls.length})`;
      endRowInput.max = inputUrls.length;
    } else {
      fileInfo.textContent = "⚠️ No URLs found in input.csv";
      fileInfo.style.backgroundColor = "#fff3cd";
      fileInfo.style.color = "#856404";
      fileInfo.style.borderColor = "#ffeeba";
    }
  } catch (error) {
    console.error("Error loading input.csv:", error);
    document.getElementById("fileInfo").textContent = "❌ Error loading input.csv";
    document.getElementById("fileInfo").style.backgroundColor = "#f8d7da";
    document.getElementById("fileInfo").style.color = "#721c24";
    showStatus("Error loading input.csv. Make sure the file exists in the extension folder.", "error");
  }
}

async function loadCurrentState() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ action: "getState" }, (response) => {
      if (response && response.state) {
        currentState = response.state;
        
        if (response.pendingDownloads && response.pendingDownloads.length > 0) {
          response.pendingDownloads.forEach(downloadData => {
            downloadCsvDirectly(downloadData.csvData, downloadData.batchNum, downloadData.dateTime);
          });
          
          const lastDownload = response.pendingDownloads[response.pendingDownloads.length - 1];
          if (lastDownload.isLastBatch) {
            setTimeout(() => {
              updateUIForCompleteState();
              showStatus(`🎉 All batches (${response.pendingDownloads.length} files) downloaded!`, "success");
              chrome.runtime.sendMessage({ action: "clearPendingDownloads" });
            }, 1000);
          } else {
            showStatus(`📥 ${response.pendingDownloads.length} batch(es) downloaded!`, "success");
          }
        }
        
        if (response.progress) {
          updateProgress(response.progress.current, response.progress.total);
        }
        updateUIBasedOnState(currentState);
      }
      resolve();
    });
  });
}

function updateUIBasedOnState(state) {
  if (!state) return;
  
  if (state.isRunning) {
    document.getElementById("startBtn").disabled = true;
    document.getElementById("startBtn").textContent = "Processing...";
    document.getElementById("pauseBtn").style.display = "block";
    document.getElementById("pauseBtn").disabled = false;
    document.getElementById("pauseBtn").textContent = "Pause";
    document.getElementById("progressContainer").style.display = "block";
    showStatus("Extraction in progress...", "info");
    const current = state.currentIndex - state.startIndex + 1;
    const total = state.endIndex - state.startIndex;
    updateProgress(current, total);
  } else if (state.isPaused) {
    updateUIForPausedState();
    const current = state.currentIndex - state.startIndex + 1;
    const total = state.endIndex - state.startIndex;
    updateProgress(current, total);
  } else if (state.totalProcessed > 0 && state.currentIndex === 0) {
    updateUIForCompleteState();
  } else {
    document.getElementById("startBtn").disabled = false;
    document.getElementById("startBtn").textContent = "Start";
    document.getElementById("pauseBtn").style.display = "none";
    document.getElementById("downloadBtn").style.display = "none";
  }
}

function updateUIForPausedState() {
  showStatus(
    `⏸️ Paused at ${currentState.currentIndex - currentState.startIndex + 1} of ${currentState.endIndex - currentState.startIndex} URLs.`,
    "info"
  );
  document.getElementById("startBtn").disabled = false;
  document.getElementById("startBtn").textContent = "Resume";
  document.getElementById("pauseBtn").textContent = "Paused";
  document.getElementById("pauseBtn").disabled = true;
  document.getElementById("downloadBtn").style.display = "block";
}

function updateUIForCompleteState() {
  const progressContainer = document.getElementById("progressContainer");
  const progressBar = document.getElementById("progressBar");
  const progressText = document.getElementById("progressText");
  
  progressContainer.style.display = "block";
  progressBar.style.width = "100%";
  progressBar.textContent = "100%";
  progressText.textContent = "✅ Process Completed Successfully!";
  
  document.getElementById("startBtn").disabled = false;
  document.getElementById("startBtn").textContent = "Start";
  document.getElementById("pauseBtn").style.display = "none";
  document.getElementById("downloadBtn").style.display = "none";
}

function parseCsvUrls(csvText) {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) return [];

  const header = lines[0].split(",");
  const urlIdx = header.findIndex((h) => h.trim().toLowerCase() === "url");

  if (urlIdx === -1) {
    console.error('No "url" column found in CSV');
    return [];
  }

  return lines
    .slice(1)
    .map((line) => line.split(",")[urlIdx].trim())
    .filter((url) => url && url.length > 0);
}

function showStatus(message, type) {
  const status = document.getElementById("status");
  status.textContent = message;
  status.className = type;
  status.style.display = "block";
}

function updateProgress(current, total) {
  const percentage = Math.round((current / total) * 100);
  const progressBar = document.getElementById("progressBar");
  const progressText = document.getElementById("progressText");
  const progressContainer = document.getElementById("progressContainer");

  progressContainer.style.display = "block";
  progressBar.style.width = percentage + "%";
  progressBar.textContent = percentage + "%";
  progressText.textContent = `Processing ${current} of ${total} URLs (${percentage}%)`;
}

async function handleStart() {
  if (!inputUrls.length) {
    showStatus("No URLs loaded. Please check input.csv file.", "error");
    return;
  }

  const startRow = parseInt(document.getElementById("startRow").value) || 1;
  const endRow = parseInt(document.getElementById("endRow").value) || inputUrls.length;
  const pagesCount = parseInt(document.getElementById("pagesInput").value) || 1;
  
  const startIndex = Math.max(0, startRow - 1);
  const endIndex = Math.min(inputUrls.length, endRow);

  document.getElementById("startBtn").disabled = true;
  document.getElementById("startBtn").textContent = "Processing...";
  document.getElementById("pauseBtn").style.display = "block";
  document.getElementById("pauseBtn").disabled = false;
  document.getElementById("downloadBtn").style.display = "none";
  showStatus("Extraction in progress...", "info");

  chrome.runtime.sendMessage({
    action: "startExtraction",
    config: {
      startIndex,
      endIndex,
      suffix: "",
      pagesCount,
      batchSize,
      inputUrls
    }
  }, (response) => {
    if (!response.success) {
      showStatus(response.message, "error");
      document.getElementById("startBtn").disabled = false;
      document.getElementById("startBtn").textContent = "Start";
    }
  });
}

function handlePause() {
  chrome.runtime.sendMessage({ action: "pauseExtraction" }, () => {
    document.getElementById("pauseBtn").disabled = true;
    document.getElementById("downloadBtn").style.display = "block";
  });
}

function handleDownloadPartial() {
  chrome.runtime.sendMessage({ action: "downloadAllData" }, (response) => {
    if (response && response.success && response.data) {
      const csvData = generateCsvDataInPopup(response.data);
      const now = new Date();
      const dateTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(now.getSeconds()).padStart(2, "0")}`;
      
      const blob = new Blob([csvData], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      
      chrome.downloads.download({
        url: url,
        filename: `SERP_Data/All_Data_${dateTime}.csv`,
        saveAs: false,
        conflictAction: "uniquify",
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          console.error("Download error:", chrome.runtime.lastError);
          showStatus("❌ Download failed!", "error");
        } else {
          showStatus("📥 All data downloaded successfully!", "success");
          chrome.runtime.sendMessage({ action: "clearData" });
          setTimeout(() => {
            document.getElementById("progressContainer").style.display = "none";
            document.getElementById("status").style.display = "none";
          }, 3000);
        }
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      });
    } else {
      showStatus("❌ No data available to download!", "error");
    }
  });
}

function handleClear() {
  chrome.runtime.sendMessage({ action: "clearData" }, (response) => {
    if (response.success) {
      currentState = null;
      document.getElementById("progressContainer").style.display = "none";
      document.getElementById("startBtn").disabled = false;
      document.getElementById("startBtn").textContent = "Start";
      document.getElementById("pauseBtn").style.display = "none";
      document.getElementById("downloadBtn").style.display = "none";
      document.getElementById("status").style.display = "none";
      document.getElementById("startRow").value = "1";
      document.getElementById("endRow").value = "";
      document.getElementById("pagesInput").value = "1";
      showStatus("✨ Data cleared successfully!", "success");
      setTimeout(() => { document.getElementById("status").style.display = "none"; }, 2000);
    }
  });
}

function downloadCsvDirectly(csvData, batchNum, dateTime) {
  const blob = new Blob([csvData], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({
    url: url,
    filename: `SERP_Data/Batch_${batchNum}_${dateTime}.csv`,
    saveAs: false,
    conflictAction: "uniquify",
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.error("Download error:", chrome.runtime.lastError);
    }
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

function generateCsvDataInPopup(results) {
  let csv = "Keyword,Result_URL\n";
  results.forEach(d => d.organicResults.forEach((r, i) => 
    csv += `${i === 0 ? `"${d.keyword}"` : ''},"${r.url}"\n`));
  return csv;
}

async function getSerpData(keyword, prefix, suffix, pagesCount) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { action: "extractSerpData", keyword, prefix, suffix, pagesCount },
      (response) => {
        if (response && response.success) {
          resolve(response.data);
        } else {
          resolve({
            keyword,
            searchQuery: `${prefix} ${keyword} ${suffix}`.trim(),
            organicResults: []
          });
        }
      }
    );
  });
}