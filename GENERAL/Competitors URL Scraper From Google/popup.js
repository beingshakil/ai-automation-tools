let inputUrls = [];
let batchSize = 10;
let isPaused = false;
let extractedData = [];
let currentIndex = 0;

document.addEventListener("DOMContentLoaded", () => {
  loadInputCsv();
  document.getElementById("startBtn").addEventListener("click", handleStart);
  document.getElementById("pauseBtn").addEventListener("click", handlePause);
  document
    .getElementById("downloadBtn")
    .addEventListener("click", handleDownloadPartial);
});

async function loadInputCsv() {
  try {
    const response = await fetch(chrome.runtime.getURL("input.csv"));
    const csvText = await response.text();
    inputUrls = parseCsvUrls(csvText);

    const fileInfo = document.getElementById("fileInfo");
    if (inputUrls.length > 0) {
      fileInfo.textContent = `✅ ${inputUrls.length} URLs loaded from input.csv`;
      fileInfo.style.backgroundColor = "#d4edda";
      fileInfo.style.color = "#155724";
      fileInfo.style.borderColor = "#c3e6cb";
    } else {
      fileInfo.textContent = "⚠️ No URLs found in input.csv";
      fileInfo.style.backgroundColor = "#fff3cd";
      fileInfo.style.color = "#856404";
      fileInfo.style.borderColor = "#ffeeba";
    }
  } catch (error) {
    console.error("Error loading input.csv:", error);
    document.getElementById("fileInfo").textContent =
      "❌ Error loading input.csv";
    document.getElementById("fileInfo").style.backgroundColor = "#f8d7da";
    document.getElementById("fileInfo").style.color = "#721c24";
    showStatus(
      "Error loading input.csv. Make sure the file exists in the extension folder.",
      "error"
    );
  }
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

function hideProgress() {
  document.getElementById("progressContainer").style.display = "none";
}

async function handleStart() {
  if (!inputUrls.length) {
    showStatus("No URLs loaded. Please check input.csv file.", "error");
    return;
  }

  // If resuming, keep existing data
  if (!isPaused) {
    extractedData = [];
    currentIndex = 0;
  }

  isPaused = false;
  document.getElementById("startBtn").disabled = true;
  document.getElementById("startBtn").textContent = "Processing...";
  document.getElementById("pauseBtn").style.display = "block";
  document.getElementById("pauseBtn").textContent = "Pause";
  showStatus("Extraction in progress...", "info");

  let batchNum = Math.floor(currentIndex / batchSize);

  for (let i = currentIndex; i < inputUrls.length; i++) {
    // Check if paused
    if (isPaused) {
      showStatus(
        `⏸️ Paused at ${i} of ${inputUrls.length} URLs. ${extractedData.length} URLs extracted.`,
        "info"
      );
      document.getElementById("startBtn").disabled = false;
      document.getElementById("startBtn").textContent = "Resume";
      document.getElementById("pauseBtn").textContent = "Paused";
      document.getElementById("downloadBtn").style.display = "block";
      currentIndex = i;
      return;
    }

    const url = inputUrls[i];
    updateProgress(i + 1, inputUrls.length);

    const competitors = await getCompetitorsForUrl(url);
    extractedData.push({ url, competitors });

    // Download batch when we complete a batch of 10
    if ((i + 1) % batchSize === 0 || i === inputUrls.length - 1) {
      const batchStart = Math.floor(i / batchSize) * batchSize;
      const batchResults = extractedData.slice(batchStart, i + 1);
      batchNum++;
      downloadBatchCsv(batchResults, batchNum);
      showStatus(`✅ Batch ${batchNum} completed and downloaded!`, "success");
    }

    // Small delay between requests
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  // Completed
  updateProgress(inputUrls.length, inputUrls.length);
  showStatus(
    `🎉 All ${Math.ceil(
      inputUrls.length / batchSize
    )} batches processed successfully!`,
    "success"
  );
  document.getElementById("startBtn").disabled = false;
  document.getElementById("startBtn").textContent = "Start Extraction";
  document.getElementById("pauseBtn").style.display = "none";
  document.getElementById("downloadBtn").style.display = "none";
  extractedData = [];
  currentIndex = 0;
}

function handlePause() {
  isPaused = true;
  document.getElementById("pauseBtn").disabled = true;
}

function handleDownloadPartial() {
  if (extractedData.length === 0) {
    showStatus("No data to download yet.", "error");
    return;
  }

  let csv = "urls,competitors urls\n";

  extractedData.forEach((row) => {
    if (row.competitors.length > 0) {
      csv += `${row.url},${row.competitors[0]}\n`;
      for (let i = 1; i < row.competitors.length; i++) {
        csv += `,${row.competitors[i]}\n`;
      }
    } else {
      csv += `${row.url},\n`;
    }
  });

  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);

  // Generate date-time format: YYYY-MM-DD-HH-MM-SS
  const now = new Date();
  const dateTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}-${String(
    now.getHours()
  ).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(
    now.getSeconds()
  ).padStart(2, "0")}`;

  chrome.downloads.download(
    {
      url: url,
      filename: `Competitor URLS/Urls-${dateTime}.csv`,
      saveAs: false,
      conflictAction: "uniquify",
    },
    (downloadId) => {
      if (chrome.runtime.lastError) {
        console.error("Download error:", chrome.runtime.lastError);
        showStatus(
          "Download failed: " + chrome.runtime.lastError.message,
          "error"
        );
      } else {
        showStatus(
          `📥 Downloaded ${extractedData.length} extracted URLs to Downloads/Competitor URLS folder!`,
          "success"
        );
      }
    }
  );
}

function downloadBatchCsv(results, batchNum) {
  let csv = "urls,competitors urls\n";

  results.forEach((row) => {
    if (row.competitors.length > 0) {
      csv += `${row.url},${row.competitors[0]}\n`;
      for (let i = 1; i < row.competitors.length; i++) {
        csv += `,${row.competitors[i]}\n`;
      }
    } else {
      csv += `${row.url},\n`;
    }
  });

  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);

  // Generate date-time format: YYYY-MM-DD-HH-MM-SS
  const now = new Date();
  const dateTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}-${String(
    now.getHours()
  ).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(
    now.getSeconds()
  ).padStart(2, "0")}`;

  chrome.downloads.download(
    {
      url: url,
      filename: `Competitor URLS/Urls-${dateTime}.csv`,
      saveAs: false,
      conflictAction: "uniquify",
    },
    (downloadId) => {
      if (chrome.runtime.lastError) {
        console.error("Download error:", chrome.runtime.lastError);
      }
    }
  );
}

async function getCompetitorsForUrl(url) {
  // Send message to background.js to perform search and extract competitors
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { action: "getCompetitors", url },
      (response) => {
        if (
          response &&
          response.success &&
          Array.isArray(response.competitors)
        ) {
          resolve(response.competitors.slice(0, 10));
        } else {
          resolve([]);
        }
      }
    );
  });
}
