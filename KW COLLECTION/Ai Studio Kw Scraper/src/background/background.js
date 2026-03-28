// Background service worker for AI Studio City Collector

// Helper function to send message with retry logic
async function sendMessageWithRetry(
  tabId,
  message,
  maxRetries = 3,
  retryDelay = 1000
) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, message);
      return response;
    } catch (err) {
      console.warn(
        `📨 Message to tab ${tabId} failed (attempt ${attempt}/${maxRetries}):`,
        err.message
      );
      if (attempt < maxRetries) {
        // Try to ensure content script is loaded before retry
        await ensureContentScriptLoaded(tabId);
        await new Promise((r) => setTimeout(r, retryDelay));
      }
    }
  }
  throw new Error(
    `Failed to send message to tab ${tabId} after ${maxRetries} attempts`
  );
}

// Ensure content script is loaded in a tab
async function ensureContentScriptLoaded(tabId) {
  try {
    // Try a simple ping first
    await chrome.tabs.sendMessage(tabId, { action: "ping" });
    return true;
  } catch (err) {
    console.log(
      `📦 Content script not responding in tab ${tabId}, injecting...`
    );
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["xlsx.full.min.js", "content.js"],
      });
      // Wait for injection and initialization
      await new Promise((r) => setTimeout(r, 2000));
      console.log(`✅ Content script injected into tab ${tabId}`);
      return true;
    } catch (injectionErr) {
      console.error(
        `❌ Failed to inject content script into tab ${tabId}:`,
        injectionErr
      );
      return false;
    }
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  console.log("AI Studio City Collector extension installed");
});

// Handle messages from content script and popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (
    request.action === "updateStatus" ||
    request.action === "updateProgress"
  ) {
    // Forward to popup if open, ignore error if popup is closed
    chrome.runtime.sendMessage(request).catch(() => {});
  } else if (request.action === "collectionComplete") {
    console.log("📦 Collection complete, triggering auto-download and cleanup");

    // Clear running state
    chrome.storage.local.set({ isRunning: false, shouldAutoStart: false });

    // Trigger auto-download
    autoDownloadIfEnabled().catch((err) => {
      console.error("Auto-download error:", err);
    });

    // Forward to popup if open, ignore error if popup is closed
    chrome.runtime.sendMessage(request).catch(() => {});
  } else if (request.action === "createNewChatTab") {
    console.log(
      "Received request to create a new chat tab (tab will remain open)."
    );
    sendResponse({ success: true });
  } else if (request.action === "collectionStopped") {
    console.log("Collection stopped by user");
    chrome.storage.local.set({ isRunning: false });
    // Forward to popup if open
    chrome.runtime.sendMessage(request).catch(() => {});
    sendResponse({ success: true });
  } else if (request.action === "getMyTabId") {
    sendResponse({ tabId: sender.tab?.id });
  }
  return true;
});

// Auto-download functionality for background script
async function autoDownloadIfEnabled() {
  try {
    const result = await chrome.storage.local.get([
      "autoDownloadOnComplete",
      "cityData",
      "columnHeaders",
      "uploadedFileName",
      "selectedPrompt",
    ]);

    // Default to true if not explicitly set to false (matches UI default)
    if (result.autoDownloadOnComplete === false) {
      console.log("Auto-download not enabled, skipping");
      return;
    }

    const cityData = result.cityData || [];
    if (cityData.length === 0) {
      console.log("No data to download");
      return;
    }

    const columnHeaders = result.columnHeaders || [];
    const csv = convertToCSVBackground(cityData, columnHeaders);

    // Build descriptive filename
    const filenameParts = [];

    // 1. Input file name (without extension, sanitized)
    if (result.uploadedFileName) {
      const inputName = result.uploadedFileName
        .replace(/\.(xlsx|xls|csv)$/i, "")
        .replace(/\s*\(default\)\s*/i, "")
        .replace(/[^a-zA-Z0-9-_]/g, "_")
        .replace(/_+/g, "_")
        .substring(0, 30);
      filenameParts.push(inputName);
    } else {
      filenameParts.push("ai_studio");
    }

    // 2. Range - determine from actual data row numbers
    const rowNumbers = cityData
      .map((r) => r.rowNumber)
      .filter((n) => n !== undefined && n !== null && !isNaN(n));
    if (rowNumbers.length > 0) {
      const minRow = Math.min(...rowNumbers);
      const maxRow = Math.max(...rowNumbers);
      filenameParts.push(`rows${minRow}-${maxRow}`);
    }

    // 3. System prompt name (shortened, sanitized)
    if (result.selectedPrompt) {
      const promptName = result.selectedPrompt.replace(/_/g, "-").substring(0, 25);
      filenameParts.push(promptName);
    }

    // 4. Date
    filenameParts.push(new Date().toISOString().split("T")[0]);

    const filename = filenameParts.join("_") + ".csv";

    // Create blob URL for download
    const blob = new Blob([csv], { type: "text/csv" });
    const reader = new FileReader();

    reader.onloadend = function () {
      const dataUrl = reader.result;

      chrome.downloads.download(
        {
          url: dataUrl,
          filename: filename,
          saveAs: false,
        },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            console.error("Auto-download failed:", chrome.runtime.lastError);
          } else {
            console.log("✅ Auto-download started, ID:", downloadId, "filename:", filename);
          }
        }
      );
    };

    reader.readAsDataURL(blob);
  } catch (error) {
    console.error("Error in auto-download:", error);
  }
}

function convertToCSVBackground(data, columnHeaders = []) {
  if (data.length === 0) return "";

  const sortedData = [...data].sort((a, b) => {
    const rowA = a.rowNumber || 0;
    const rowB = b.rowNumber || 0;
    return rowA - rowB;
  });

  // Check for dynamic columns (col1, col2, etc.) - no limit on column count
  const hasFlexibleCols = sortedData.some((r) => r.col1);

  let maxFlexCols = 0;
  if (hasFlexibleCols) {
    sortedData.forEach((r) => {
      // Find the highest column number dynamically
      Object.keys(r).forEach((key) => {
        const match = key.match(/^col(\d+)$/);
        if (match && r[key]) {
          maxFlexCols = Math.max(maxFlexCols, parseInt(match[1], 10));
        }
      });
    });
  }

  const hasStructured = !hasFlexibleCols && sortedData.some(
    (r) =>
      r.format === "table-row" ||
      r.format === "table" ||
      r.englishKW ||
      r.localTone ||
      r.misspell ||
      r.cityKW ||
      r.popularUrl
  );

  let headers;
  if (hasFlexibleCols && maxFlexCols > 0) {
    headers = ["type", "Row_Number"];
    for (let i = 1; i <= maxFlexCols; i++) {
      const actualHeader = columnHeaders[i - 1] || `Column_${i}`;
      headers.push(actualHeader);
    }
    headers.push("Timestamp");
  } else if (hasStructured) {
    headers = [
      "type",
      "Row_Number",
      "Input_Country",
      "English KW",
      "local tone",
      "misspell",
      "city kw",
      "popular url",
      "Timestamp",
    ];
  } else {
    headers = ["type", "Row_Number", "City", "Response", "Timestamp"];
  }

  const csvRows = [headers.join(",")];
  const escape = (val) => {
    const str = String(val ?? "").replace(/"/g, '""');
    return `"${str.replace(/\r?\n/g, " ")}"`;
  };

  sortedData.forEach((row) => {
    if (hasFlexibleCols && maxFlexCols > 0) {
      const values = [
        escape("ai_studio"),
        escape(row.rowNumber || ""),
      ];
      for (let j = 1; j <= maxFlexCols; j++) {
        values.push(escape(row[`col${j}`] || ""));
      }
      values.push(escape(row.timestamp || ""));
      csvRows.push(values.join(","));
    } else if (hasStructured) {
      const values = [
        escape("ai_studio"),
        escape(row.rowNumber || ""),
        escape(row.inputCountry || row.city || ""),
        escape(row.englishKW || ""),
        escape(row.localTone || ""),
        escape(row.misspell || ""),
        escape(row.cityKW || ""),
        escape(row.popularUrl || ""),
        escape(row.timestamp || ""),
      ];
      csvRows.push(values.join(","));
    } else {
      const values = [
        escape("ai_studio"),
        escape(row.rowNumber || ""),
        escape(row.city),
        escape(row.response || ""),
        escape(row.timestamp || ""),
      ];
      csvRows.push(values.join(","));
    }
  });

  return csvRows.join("\n");
}
