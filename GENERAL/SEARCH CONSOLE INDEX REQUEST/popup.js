class PopupManager {
  constructor() {
    this.state = "idle";
    this.status = null;
    this.urls = [];
    this._progressInit = false;
    this.currentStepText = null;
    this._lastStateChange = 0;
    this._stateChangeDelay = 1000;
    this.todayQuotaEnded = false;
    this.parsedHeaders = [];
    this.parsedRows = [];
    this.selectedColIndex = 0;
    this.history = [];
    this.addedToHistoryIds = new Set();
    this.init();
  }

  async init() {
    this.setupEventListeners();
    await this.checkSearchConsoleTab();
    this.setupMessageListener();
    await this.loadHistory();
    await this.autoLoadUrls();
    await this.updateStatus();
    setInterval(() => this.updateStatus(), 2000);
  }

  setupEventListeners() {
    document.getElementById("toggle-btn").addEventListener("click", () => {
      this.state === "running" ? this.stopAutomation() : this.startAutomation();
    });

    document.addEventListener("click", (e) => {
      if (e.target.classList.contains("clickable")) {
        const url = e.target.getAttribute("data-url");
        if (url) navigator.clipboard.writeText(url).catch(() => {});
      }
    });

    this.setupDataSourceListeners();
    this.setupMainTabListeners();
  }

  setupMainTabListeners() {
    document.querySelectorAll(".main-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => this.switchMainTab(btn.dataset.mainTab));
    });

    document.getElementById("history-dl-csv").addEventListener("click", () => {
      this.downloadHistoryCSV();
    });

    document.getElementById("history-dl-xlsx").addEventListener("click", () => {
      this.downloadHistoryXLSX();
    });

    document.getElementById("history-clear-btn").addEventListener("click", () => {
      this.clearHistory();
    });
  }

  switchMainTab(tab) {
    document.querySelectorAll(".main-tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mainTab === tab);
    });
    document.getElementById("processing-panel").classList.toggle("active", tab === "processing");
    document.getElementById("history-panel").classList.toggle("active", tab === "history");
  }

  setupDataSourceListeners() {
    // Tab switcher
    document.querySelectorAll(".ds-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => this.switchTab(btn.dataset.tab));
    });

    // File upload button triggers hidden input
    document.getElementById("ds-upload-btn").addEventListener("click", () => {
      document.getElementById("ds-file-input").click();
    });

    // File selected
    document.getElementById("ds-file-input").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (file) this.handleFileSelected(file);
      e.target.value = ""; // reset so same file can be re-selected
    });

    // Load from file
    document.getElementById("ds-file-load-btn").addEventListener("click", () => {
      this.commitFileUrls();
    });

    // Load manual input
    document.getElementById("ds-manual-load-btn").addEventListener("click", () => {
      this.commitManualUrls();
    });

    // Clear data buttons (both panels)
    document.querySelectorAll(".ds-clear-trigger").forEach((btn) => {
      btn.addEventListener("click", () => this.clearData());
    });
  }

  switchTab(tab) {
    document.querySelectorAll(".ds-tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    document.querySelectorAll(".ds-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `ds-${tab}-panel`);
    });
  }

  handleFileSelected(file) {
    const infoEl = document.getElementById("ds-file-info");
    infoEl.style.display = "block";
    infoEl.textContent = `Loading ${file.name}…`;
    document.getElementById("ds-column-section").style.display = "none";

    if (file.name.toLowerCase().endsWith(".xlsx")) {
      this.parseXLSX(file);
    } else {
      this.parseCSV(file);
    }
  }

  parseCSV(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result;
      const lines = text.trim().split(/\r?\n/);
      if (lines.length < 2) {
        this.showMessage("CSV file appears to be empty or has no data rows.", "error");
        return;
      }
      const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
      const rows = lines.slice(1).map((line) =>
        line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""))
      );
      this.showColumnSelection(headers, rows, file.name);
    };
    reader.onerror = () => this.showMessage("Failed to read file.", "error");
    reader.readAsText(file);
  }

  parseXLSX(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const all = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
        if (all.length < 2) {
          this.showMessage("XLSX file appears to be empty.", "error");
          return;
        }
        const headers = all[0].map((h) => String(h).trim());
        const rows = all.slice(1).map((row) => row.map((v) => String(v).trim()));
        this.showColumnSelection(headers, rows, file.name);
      } catch (err) {
        this.showMessage("Failed to parse XLSX: " + err.message, "error");
      }
    };
    reader.onerror = () => this.showMessage("Failed to read file.", "error");
    reader.readAsArrayBuffer(file);
  }

  showColumnSelection(headers, rows, filename) {
    this.parsedHeaders = headers;
    this.parsedRows = rows;

    // Auto-select best column (prefer one with "url" in its name)
    const autoIndex = headers.findIndex((h) =>
      h.toLowerCase().includes("url")
    );
    this.selectedColIndex = autoIndex !== -1 ? autoIndex : 0;

    // Render radio buttons
    const listEl = document.getElementById("column-list");
    listEl.innerHTML = headers
      .map(
        (h, i) => `
        <label>
          <input type="radio" name="ds-col" value="${i}" ${
            i === this.selectedColIndex ? "checked" : ""
          }>
          ${h}
        </label>`
      )
      .join("");

    listEl.querySelectorAll("input[type=radio]").forEach((radio) => {
      radio.addEventListener("change", () => {
        this.selectedColIndex = parseInt(radio.value, 10);
      });
    });

    // Show file info
    const infoEl = document.getElementById("ds-file-info");
    infoEl.style.display = "block";
    infoEl.textContent = `${filename} — ${rows.length} rows`;

    // Reveal column section
    document.getElementById("ds-column-section").style.display = "block";
  }

  commitFileUrls() {
    if (!this.parsedRows.length) {
      this.showMessage("No file loaded yet.", "error");
      return;
    }
    const urls = this.parsedRows
      .map((row) => (row[this.selectedColIndex] || "").toString().trim())
      .filter(Boolean);

    if (!urls.length) {
      this.showMessage("Selected column has no data.", "error");
      return;
    }
    this.loadUrlsToDatabase(urls);
  }

  commitManualUrls() {
    const raw = document.getElementById("ds-manual-textarea").value;
    const urls = raw
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    if (!urls.length) {
      this.showMessage("Please enter at least one URL.", "error");
      return;
    }
    this.loadUrlsToDatabase(urls);
  }

  async loadUrlsToDatabase(urls) {
    try {
      const response = await this.sendMessage("loadCustomUrls", { urls });
      if (!response.success) throw new Error(response.error);
      await this.updateStatus();
      this.showMessage(`${urls.length} URL${urls.length !== 1 ? "s" : ""} loaded.`, "success");
    } catch (err) {
      this.showMessage(`Error loading URLs: ${err.message}`, "error");
    }
  }

  async clearData() {
    try {
      // Stop automation first if running
      if (this.state === "running") {
        await this.sendMessage("stopAutomation").catch(() => {});
        this.state = "idle";
      }

      await this.sendMessage("clearAllUrls");

      // Reset parsed file state
      this.parsedHeaders = [];
      this.parsedRows = [];
      this.selectedColIndex = 0;

      // Reset file UI
      document.getElementById("ds-file-info").style.display = "none";
      document.getElementById("ds-file-info").textContent = "";
      document.getElementById("ds-column-section").style.display = "none";
      document.getElementById("column-list").innerHTML = "";

      // Reset manual textarea
      document.getElementById("ds-manual-textarea").value = "";

      // Reset internal state
      this.urls = [];
      this.status = null;
      this._progressInit = false;

      this.updateUI();
      this.showMessage("All data cleared.", "success");
    } catch (err) {
      this.showMessage(`Error clearing data: ${err.message}`, "error");
    }
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === "statusUpdate") {
        this.handleStatusUpdate(message);
      }
    });
  }

  async checkSearchConsoleTab() {
    try {
      const response = await this.sendMessage("checkTab");
      if (response.success && response.isSearchConsole) {
        document.getElementById("not-search-console").style.display = "none";
        document.getElementById("main-content").style.display = "flex";
      } else {
        document.getElementById("not-search-console").style.display = "block";
        document.getElementById("main-content").style.display = "none";
      }
    } catch (error) {
      document.getElementById("not-search-console").style.display = "block";
      document.getElementById("main-content").style.display = "none";
    }
  }

  async autoLoadUrls() {
    try {
      const response = await this.sendMessage("getStatus");
      if (response.success && response.status?.urls?.length > 0) {
        return;
      }

      const loadResponse = await this.sendMessage("loadUrls");
      if (loadResponse.success) {
        await this.updateStatus();
      }
    } catch (error) {
      this.showMessage(`Error loading URLs: ${error.message}`, "error");
    }
  }

  async startAutomation() {
    try {
      this.state = "running";
      this._lastStateChange = Date.now();
      this.updateUI();
      const response = await this.sendMessage("startAutomation");

      if (response.success) {
        // keep running
      } else {
        throw new Error(response.error);
      }
    } catch (error) {
      this.state = "idle";
      this._lastStateChange = Date.now();
      this.updateUI();
      this.showMessage(`Error starting automation: ${error.message}`, "error");
    }
  }

  async stopAutomation() {
    try {
      this.state = "idle";
      this._lastStateChange = Date.now();
      this.updateUI();

      const response = await this.sendMessage("stopAutomation");
      if (!response.success) throw new Error(response.error);
    } catch (error) {
      this.showMessage(`Error stopping automation: ${error.message}`, "error");
      this.state = "running";
      this._lastStateChange = Date.now();
      this.updateUI();
    }
  }

  async updateStatus() {
    try {
      const response = await this.sendMessage("getStatus");
      if (!response.success || !response.status) return;

      this.status = response.status;
      this.urls = response.status.urls || [];

      const serverRunning = response.status.state === "running";
      const currentUrl = response.status.currentUrl;

      const quotaEndedAt = response.status.quotaEndedAt;
      let isToday = false;

      if (quotaEndedAt) {
        const endedDate = new Date(quotaEndedAt);
        const now = new Date();
        isToday =
          endedDate.getFullYear() === now.getFullYear() &&
          endedDate.getMonth() === now.getMonth() &&
          endedDate.getDate() === now.getDate();
      }

      this.todayQuotaEnded = isToday;

      const timeSinceStateChange = Date.now() - this._lastStateChange;
      const isRecentStateChange = timeSinceStateChange < this._stateChangeDelay;

      if (
        !isRecentStateChange ||
        this.state === (serverRunning ? "running" : "idle")
      ) {
        this.state = serverRunning ? "running" : "idle";
      }

      this.checkAndAddToHistory(this.urls.filter((u) => u.result));
      this.updateUI();
    } catch (error) {
      console.error("Error updating status:", error);
    }
  }

  updateUI() {
    this.updateProcessingCard();
    this.updateUrlList();
    this.updateButton();
  }

  cleanUrl(url) {
    try {
      const { pathname } = new URL(url);
      return pathname.replace(/\/+$/, "") || "/";
    } catch {
      return url;
    }
  }

  updateProcessingCard() {
    const card = document.getElementById("processing-card");
    const currentUrl = this.status?.currentUrl;
    const quotaUsed = this.status?.quotaUsed || 0;
    const quotaLimit = this.status?.quotaLimit || 12;

    document.getElementById(
      "quota-text"
    ).textContent = `${quotaUsed}/${quotaLimit}`;

    const isActive = this.state === "running" && currentUrl;
    const isQuotaEnded = quotaUsed >= quotaLimit || this.todayQuotaEnded;
    const timeSinceStateChange = Date.now() - this._lastStateChange;
    const isOptimistic = timeSinceStateChange < this._stateChangeDelay;

    card.className = `processing-card ${isActive ? "active" : ""} ${
      isQuotaEnded ? "quota-ended" : ""
    } ${isOptimistic ? "optimistic" : ""}`;

    if (currentUrl) {
      document.getElementById("current-url").textContent = currentUrl.url
        ? this.cleanUrl(currentUrl.url)
        : "Processing...";
      document.getElementById("current-step").textContent =
        (this.currentStepText ?? currentUrl.status) || "Initializing";
    } else {
      document.getElementById("current-url").textContent =
        this.state === "running" ? "Preparing next URL..." : "Ready to start";
      document.getElementById("current-step").textContent =
        this.state === "running"
          ? "Waiting"
          : isQuotaEnded
          ? "QUOTA EXCEEDED"
          : "Idle";
      this.currentStepText = null;
    }

    this.updateOverallProgress();
  }

  updateOverallProgress() {
    const totalUrls = this.urls.length;
    const completedUrls = this.urls.filter((url) =>
      ["fulfilled", "rejected", "ignored"].includes(url.result)
    ).length;

    const progress =
      totalUrls > 0 ? Math.round((completedUrls / totalUrls) * 100) : 0;
    const fill = document.getElementById("progress-fill");
    const percent = document.getElementById("progress-percent");

    if (!this._progressInit) fill.style.transition = "none";
    fill.style.width = `${progress}%`;
    percent.textContent = `${progress}%`;
    if (!this._progressInit) {
      requestAnimationFrame(() => {
        fill.style.transition = "width 0.6s cubic-bezier(0.4,0,0.2,1)";
        this._progressInit = true;
      });
    }

    if (progress === 100) {
      const fulfilledCount = this.urls.filter(
        (url) => url.result === "fulfilled"
      ).length;
      fill.style.background =
        fulfilledCount > 0
          ? "linear-gradient(90deg, #34a853, #4caf50)"
          : "linear-gradient(90deg, #ea4335, #f44336)";
    } else {
      fill.style.background = "linear-gradient(90deg, #1a73e8, #4285f4)";
    }
  }

  updateUrlList() {
    const tbody = document.getElementById("url-table-body");
    const label = document.getElementById("url-table-toggle-label");

    if (this.urls.length === 0) {
      if (label) label.textContent = "URLs";
      tbody.innerHTML = `<tr><td colspan="2" class="loading">No URLs loaded. Please check your CSV file.</td></tr>`;
      return;
    }

    if (label) {
      const completed = this.urls.filter((u) =>
        ["fulfilled", "rejected", "ignored"].includes(u.result)
      ).length;
      label.textContent = `URLs — ${completed}/${this.urls.length} done`;
    }

    let currentIndex = 0;
    if (this.status?.currentUrl?.id) {
      currentIndex = this.urls.findIndex(
        (url) => url.id === this.status.currentUrl.id
      );
    } else {
      console.log(this.urls);
      const lastProcessed = this.urls.findIndex((url) => url.result === null);
      console.log(lastProcessed);
      if (lastProcessed !== -1) currentIndex = Math.max(0, lastProcessed - 1);
    }

    console.log(currentIndex);

    const windowSize = this.status?.quotaLimit || 12;
    const start = Math.max(
      0,
      Math.min(currentIndex - 2, this.urls.length - windowSize)
    );
    const visibleUrls = this.urls.slice(
      start,
      Math.min(start + windowSize, this.urls.length)
    );

    tbody.innerHTML = visibleUrls
      .map((url) => {
        const isCurrent =
          this.status?.currentUrl?.id === url.id && this.state !== "idle";

        const validStatuses = [
          "pending",
          "clearing",
          "typing",
          "searching",
          "loading",
          "checking",
          "not-on-google",
          "waiting",
          "requesting",
          "confirming",
          "quota-exceeded",
          "completed",
        ];

        const normalizedStatus =
          url.status?.toLowerCase().replace(/\s+/g, "-") || "pending";
        const isValidStatus = validStatuses.includes(normalizedStatus);
        const statusClass = `status-${
          isValidStatus ? normalizedStatus : "default"
        } ${url.result ? `result-${url.result.toLowerCase()}` : ""}`;

        console.log(statusClass);

        let resultText = "Pending";
        let resultDotHtml = `<span class="result-dot" style="background:#9e9e9e;"></span>`;

        if (url.result) {
          if (url.result === "fulfilled") {
            resultText = "Indexed";
            resultDotHtml = `<span class="result-dot" style="background:#4caf50;"></span>`;
          } else if (url.result === "rejected") {
            resultText = "Not Indexed";
            resultDotHtml = `<span class="result-dot" style="background:#f44336;"></span>`;
          } else if (url.result === "ignored") {
            resultText = "Ignored";
            resultDotHtml = `<span class="result-dot" style="background:#ff9800;"></span>`;
          } else {
            resultText = url.result.charAt(0).toUpperCase() + url.result.slice(1);
          }
        }

        const cleanUrl = (() => {
          try {
            const u = new URL(url.url);
            return u.pathname.replace(/\/$/, "") || "/";
          } catch {
            return url.url;
          }
        })();

        return `
          <tr ${isCurrent ? 'class="current"' : ""}>
            <td class="url-cell clickable" title="Click to copy" data-url="${
              url.url
            }">${cleanUrl}</td>
            <td class="status-cell">${resultDotHtml}${resultText}</td>
          </tr>
        `;
      })
      .join("");
  }

  updateButton() {
    const btn = document.getElementById("toggle-btn");
    const hasUrls = this.urls.length > 0;

    if (this.state === "running") {
      btn.textContent = "Stop";
      btn.className = "btn btn-danger";
      btn.disabled = false;
    } else {
      btn.className = "btn btn-primary";
      btn.disabled = !hasUrls;
      btn.textContent = "Start";
    }
  }

  handleStatusUpdate(message) {
    const urlIndex = this.urls.findIndex((url) => url.id === message.id);
    if (urlIndex === -1) return;

    this.urls[urlIndex] = { ...this.urls[urlIndex], status: message.status };
    this.currentStepText = message.status;
    if (message.result !== null) {
      this.urls[urlIndex].result = message.result;
      this.checkAndAddToHistory([this.urls[urlIndex]]);
    }
    if (message.quotaUsedAt !== null)
      this.urls[urlIndex].quotaUsedAt = message.quotaUsedAt;

    if (this.status?.currentUrl?.id === message.id) {
      this.status.currentUrl = this.urls[urlIndex];
    }

    this.updateUI();
  }

  // ── History ──────────────────────────────────────────────

  async loadHistory() {
    return new Promise((resolve) => {
      chrome.storage.local.get("indexingHistory", (data) => {
        this.history = data.indexingHistory || [];
        this.history.forEach((h) => this.addedToHistoryIds.add(h.id));
        this.renderHistoryTable();
        resolve();
      });
    });
  }

  saveHistory() {
    chrome.storage.local.set({ indexingHistory: this.history });
  }

  checkAndAddToHistory(urls) {
    const finalResults = ["fulfilled", "rejected", "ignored"];
    let added = false;
    for (const url of urls) {
      if (finalResults.includes(url.result) && !this.addedToHistoryIds.has(url.id)) {
        this.addedToHistoryIds.add(url.id);
        this.history.push({
          id: url.id,
          url: url.url,
          result: url.result,
          timestamp: Date.now(),
        });
        added = true;
      }
    }
    if (added) {
      this.saveHistory();
      this.renderHistoryTable();
    }
  }

  clearHistory() {
    this.history = [];
    this.addedToHistoryIds.clear();
    // Re-populate with currently completed URLs so they don't get re-added
    this.urls.filter((u) => u.result).forEach((u) => this.addedToHistoryIds.add(u.id));
    chrome.storage.local.remove("indexingHistory");
    this.renderHistoryTable();
  }

  resultLabel(result) {
    if (result === "fulfilled") return "Indexed";
    if (result === "rejected") return "Not Indexed";
    if (result === "ignored") return "Ignored";
    return result ? result.charAt(0).toUpperCase() + result.slice(1) : "Unknown";
  }

  renderHistoryTable() {
    const tbody = document.getElementById("history-table-body");
    const summary = document.getElementById("history-summary");
    const dlCsv = document.getElementById("history-dl-csv");
    const dlXlsx = document.getElementById("history-dl-xlsx");
    if (!tbody || !summary) return;

    const isEmpty = this.history.length === 0;
    if (dlCsv) dlCsv.disabled = isEmpty;
    if (dlXlsx) dlXlsx.disabled = isEmpty;

    if (isEmpty) {
      summary.style.display = "none";
      tbody.innerHTML = `<tr><td colspan="3" class="loading">No history yet.</td></tr>`;
      return;
    }

    const indexed = this.history.filter((h) => h.result === "fulfilled").length;
    const notIndexed = this.history.filter((h) => h.result === "rejected").length;
    const ignored = this.history.filter((h) => h.result === "ignored").length;

    summary.style.display = "flex";
    summary.innerHTML = `
      <span><span class="result-dot" style="background:#4caf50;"></span>${indexed} Indexed</span>
      <span><span class="result-dot" style="background:#f44336;"></span>${notIndexed} Not Indexed</span>
      <span><span class="result-dot" style="background:#ff9800;"></span>${ignored} Ignored</span>
      <span style="color:#9e9e9e;margin-left:auto;">${this.history.length} total</span>
    `;

    tbody.innerHTML = [...this.history]
      .reverse()
      .map((h) => {
        const cleanUrl = (() => {
          try {
            return new URL(h.url).pathname.replace(/\/$/, "") || "/";
          } catch {
            return h.url;
          }
        })();
        const dotColor =
          h.result === "fulfilled"
            ? "#4caf50"
            : h.result === "rejected"
            ? "#f44336"
            : "#ff9800";
        const date = new Date(h.timestamp).toLocaleDateString();
        return `
          <tr>
            <td class="url-cell clickable" title="${h.url}" data-url="${h.url}">${cleanUrl}</td>
            <td class="status-cell"><span class="result-dot" style="background:${dotColor};"></span>${this.resultLabel(h.result)}</td>
            <td style="font-size:11px;color:#9e9e9e;white-space:nowrap;">${date}</td>
          </tr>`;
      })
      .join("");
  }

  downloadHistoryCSV() {
    if (!this.history.length) return;
    const rows = [
      ["URL", "Result", "Date", "Timestamp"],
      ...this.history.map((h) => [
        h.url,
        this.resultLabel(h.result),
        new Date(h.timestamp).toLocaleDateString(),
        new Date(h.timestamp).toISOString(),
      ]),
    ];
    const csv = rows
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `indexing_history_${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  downloadHistoryXLSX() {
    if (!this.history.length) return;
    const data = [
      ["URL", "Result", "Date", "Timestamp"],
      ...this.history.map((h) => [
        h.url,
        this.resultLabel(h.result),
        new Date(h.timestamp).toLocaleDateString(),
        new Date(h.timestamp).toISOString(),
      ]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "History");
    XLSX.writeFile(wb, `indexing_history_${new Date().toISOString().split("T")[0]}.xlsx`);
  }

  // ── Messaging ─────────────────────────────────────────────

  showMessage(text, type = "info") {
    const messageArea = document.getElementById("message-area");
    const messageEl = document.createElement("div");
    messageEl.className = type;
    messageEl.textContent = text;

    messageArea.innerHTML = "";
    messageArea.appendChild(messageEl);

    if (type === "success" || type === "info") {
      setTimeout(() => messageEl.remove?.(), 5000);
    }
  }

  sendMessage(action, data = {}) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action, ...data }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => new PopupManager());
} else {
  new PopupManager();
}
