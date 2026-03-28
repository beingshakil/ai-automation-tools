// ============= background.js =============

let scrapingState = {
  isRunning: false,
  isPaused: false,
  currentIndex: 0,
  startIndex: 0,
  endIndex: 0,
  totalProcessed: 0,
  allData: [],
  suffix: "",
  pagesCount: 1,
  inputUrls: []
};

let pendingDownloads = [];

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "startSearch") {
    performSearch(request.keyword, request.country).then(sendResponse);
    return true;
  } else if (request.action === "getCompetitors") {
    getCompetitorsForUrl(request.url).then(sendResponse);
    return true;
  } else if (request.action === "extractSerpData") {
    extractSerpData(request.keyword, request.prefix, request.suffix, request.pagesCount).then(sendResponse);
    return true;
  } else if (request.action === "startExtraction") {
    startBackgroundExtraction(request.config).then(sendResponse);
    return true;
  } else if (request.action === "pauseExtraction") {
    pauseExtraction();
    sendResponse({ success: true });
  } else if (request.action === "getState") {
    sendResponse({ 
      state: scrapingState,
      progress: scrapingState.isRunning || scrapingState.isPaused ? {
        current: scrapingState.currentIndex - scrapingState.startIndex + 1,
        total: scrapingState.endIndex - scrapingState.startIndex
      } : null,
      pendingDownloads: pendingDownloads
    });
  } else if (request.action === "downloadPartial") {
    sendResponse({ data: scrapingState.allData });
  } else if (request.action === "clearData") {
    scrapingState = {
      isRunning: false,
      isPaused: false,
      currentIndex: 0,
      startIndex: 0,
      endIndex: 0,
      totalProcessed: 0,
      allData: [],
      suffix: "",
      pagesCount: 1,
      inputUrls: []
    };
    pendingDownloads = [];
    sendResponse({ success: true });
  } else if (request.action === "downloadAllData") {
    sendResponse({ success: true, data: scrapingState.allData });
  } else if (request.action === "clearPendingDownloads") {
    pendingDownloads = [];
    sendResponse({ success: true });
  }
});

async function performSearch(keyword, country) {
  const domains = new Set();
  const googleDomain = country.googleDomain || "google.com";
  const baseUrl = `https://www.${googleDomain}/search`;

  try {
    const tab = await chrome.tabs.create({
      url: `${baseUrl}?q=${encodeURIComponent(keyword)}`,
      active: false,
    });

    await waitForTabLoad(tab.id);
    await ensureContentScriptInjected(tab.id);

    for (let page = 0; page < 5; page++) {
      if (page > 0) {
        const nextPageUrl = `${baseUrl}?q=${encodeURIComponent(keyword)}&start=${page * 10}`;
        await chrome.tabs.update(tab.id, { url: nextPageUrl });
        await waitForTabLoad(tab.id);
        await ensureContentScriptInjected(tab.id);
      }

      try {
        const results = await sendMessageWithRetry(tab.id, { action: "extractDomains" });
        if (results && results.domains) {
          results.domains.forEach((domain) => domains.add(domain));
        }
      } catch (extractError) {
        console.log(`Domain extraction failed for page ${page + 1}:`, extractError.message);
      }
    }

    await chrome.tabs.remove(tab.id);
    return { success: true, domains: Array.from(domains) };
  } catch (error) {
    console.error("Search error:", error);
    return { success: false, error: error.message };
  }
}

async function waitForTabLoad(tabId, maxRetries = 30) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete" || i > 10) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (error) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 2000));
}

async function ensureContentScriptInjected(tabId, maxRetries = 8) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, { action: "ping" }, { frameId: 0 });
      if (response && response.ready) return;
    } catch (error) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tabId, allFrames: false },
          files: ["content.js"],
        });
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const testResponse = await chrome.tabs.sendMessage(tabId, { action: "ping" }, { frameId: 0 });
        if (testResponse && testResponse.ready) return;
      } catch (injectError) {
        console.log(`Content script injection attempt ${i + 1} failed:`, injectError.message);
      }
    }
    const delay = Math.min(1000 + i * 500, 3000);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  try {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await chrome.scripting.executeScript({
      target: { tabId: tabId, allFrames: false },
      files: ["content.js"],
    });
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const finalTest = await chrome.tabs.sendMessage(tabId, { action: "ping" }, { frameId: 0 });
    if (finalTest && finalTest.ready) return;
  } catch (finalError) {
    console.log("Final injection attempt failed:", finalError.message);
  }

  throw new Error("Failed to inject content script after multiple attempts");
}

async function sendMessageWithRetry(tabId, message, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function extractKeywordsFromUrl(url) {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const words = pathname
      .split(/[\/\-_]/)
      .filter((word) => word.length > 2)
      .filter((word) => !["www", "com", "org", "net", "countries", "country"].includes(word.toLowerCase()))
      .join(" ");
    return words.trim() || urlObj.hostname;
  } catch (e) {
    return url;
  }
}

async function getCompetitorsForUrl(targetUrl) {
  const competitors = new Set();
  const googleDomain = "google.com";
  const baseUrl = `https://www.${googleDomain}/search`;

  try {
    const searchQuery = extractKeywordsFromUrl(targetUrl);
    const tab = await chrome.tabs.create({
      url: `${baseUrl}?q=${encodeURIComponent(searchQuery)}`,
      active: false,
    });

    await waitForTabLoad(tab.id);
    await ensureContentScriptInjected(tab.id);

    try {
      const results = await sendMessageWithRetry(tab.id, { action: "extractDomains" });
      if (results && results.domains) {
        results.domains.forEach((domain) => {
          try {
            const inputDomain = new URL(targetUrl).hostname;
            const competitorDomain = new URL(domain).hostname;
            if (competitorDomain !== inputDomain) {
              competitors.add(domain);
            }
          } catch (e) {
            competitors.add(domain);
          }
        });
      }
    } catch (extractError) {
      console.log(`Domain extraction failed:`, extractError.message);
    }

    await chrome.tabs.remove(tab.id);
    return { success: true, competitors: Array.from(competitors).slice(0, 10) };
  } catch (error) {
    console.error("Competitor search error:", error);
    return { success: false, error: error.message, competitors: [] };
  }
}

async function extractSerpData(keyword, prefix, suffix, pagesCount = 1) {
  const googleDomain = "google.com";
  const baseUrl = `https://www.${googleDomain}/search`;
  const searchQuery = `${prefix} ${keyword} ${suffix}`.trim();
  
  const allData = { keyword, searchQuery, organicResults: [] };

  try {
    const tab = await chrome.tabs.create({
      url: `${baseUrl}?q=${encodeURIComponent(searchQuery)}`,
      active: false,
    });

    for (let page = 0; page < pagesCount; page++) {
      if (page > 0) {
        const nextPageUrl = `${baseUrl}?q=${encodeURIComponent(searchQuery)}&start=${page * 10}`;
        await chrome.tabs.update(tab.id, { url: nextPageUrl });
        await waitForTabLoad(tab.id);
        await ensureContentScriptInjected(tab.id);
      } else {
        await waitForTabLoad(tab.id);
        await ensureContentScriptInjected(tab.id);
      }

      const results = await sendMessageWithRetry(tab.id, { action: "extractAllSerpData" });
      allData.organicResults.push(...(results.organicResults || []));
    }

    await chrome.tabs.remove(tab.id);
    return { success: true, data: allData };
  } catch (error) {
    console.error("SERP extraction error:", error);
    return { success: false, data: allData };
  }
}

async function startBackgroundExtraction(config) {
  if (scrapingState.isRunning && !scrapingState.isPaused) {
    return { success: false, message: "Already running" };
  }

  if (!scrapingState.isPaused) {
    scrapingState = {
      isRunning: true,
      isPaused: false,
      currentIndex: config.startIndex,
      startIndex: config.startIndex,
      endIndex: config.endIndex,
      totalProcessed: 0,
      allData: config.resumeData || [],
      suffix: config.suffix,
      pagesCount: config.pagesCount,
      inputUrls: config.inputUrls
    };
  } else {
    scrapingState.isRunning = true;
    scrapingState.isPaused = false;
  }

  runExtraction();
  return { success: true };
}

function pauseExtraction() {
  scrapingState.isPaused = true;
  scrapingState.isRunning = false;
}

async function runExtraction() {
  for (let i = scrapingState.currentIndex; i < scrapingState.endIndex; i++) {
    if (scrapingState.isPaused) {
      notifyPopup({ type: "paused", state: scrapingState });
      return;
    }

    const keyword = scrapingState.inputUrls[i];
    scrapingState.currentIndex = i;
    
    notifyPopup({ 
      type: "progress", 
      current: i - scrapingState.startIndex + 1, 
      total: scrapingState.endIndex - scrapingState.startIndex,
      state: scrapingState
    });

    const serpData = await extractSerpData(keyword, "", scrapingState.suffix, scrapingState.pagesCount);
    scrapingState.allData.push(serpData.data || serpData);
    scrapingState.totalProcessed++;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  
  scrapingState.isRunning = false;
  scrapingState.isPaused = false;
  
  notifyPopup({ 
    type: "complete", 
    state: scrapingState,
    totalItems: scrapingState.totalProcessed
  });
}

function generateCsvData(results) {
  let csv = "Keyword,Search Query,Result_Title,Result_URL,Result_Description\n";
  results.forEach((data) => {
      const rows = data.organicResults.length || 1;
      for (let i = 0; i < rows; i++) {
        const row = [
          i === 0 ? `"${data.keyword}"` : '',
          i === 0 ? `"${data.searchQuery}"` : '',
          data.organicResults[i] ? `"${data.organicResults[i].title.replace(/"/g, '""')}"` : '',
          data.organicResults[i] ? `"${data.organicResults[i].url}"` : '',
          data.organicResults[i] ? `"${data.organicResults[i].description.replace(/"/g, '""')}"` : ''
        ];
        csv += row.join(',') + '\n';
      }
  });
  return csv;
}

function performDownload(downloadData) {
  const blob = new Blob([downloadData.csvData], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({
    url: url,
    filename: `SERP_Data/Batch_${downloadData.batchNum}_${downloadData.dateTime}.csv`,
    saveAs: false,
    conflictAction: "uniquify",
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.error("Download error:", chrome.runtime.lastError);
    } else {
      console.log(`Batch ${downloadData.batchNum} downloaded successfully`);
      setTimeout(() => {
        pendingDownloads = pendingDownloads.filter(d => d.batchNum !== downloadData.batchNum);
      }, 2000);
    }
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
}

function notifyPopup(message) {
  chrome.runtime.sendMessage(message).catch(() => {});
}