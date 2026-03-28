function second(s) {
  return s * 1000;
}

class SearchConsoleAutomation {
  constructor() {
    this.currentUrl = null;
    this.state = "idle";
    this.quotaLimit = 12;
    this._waits = new Set();

    this.selectors = {
      searchInput: [
        'input[type="text"][aria-label*="Inspect"]:not([disabled])',
      ],

      searchButton: ['button[aria-label="Search"]'],
      clearButton: ['button[aria-label="Clear search"]'],
      isSearchingLoading: ["div>span:contains('{{currentUrl}}')"],

      isUrlOnGoogle: [
        "c-wiz:hasStyle(visibility:visible;opacity:1) span:contains('check_circle') + div>:first-child:contains('URL is on Google')",
      ],

      isUrlNotOnGoogle: [
        "c-wiz:hasStyle(visibility:visible;opacity:1) span:contains('info') + div>:first-child:contains('URL is not on Google')",
      ],

      requestIndexButton: [
        'div[role="button"]:containsInnerText("REQUEST INDEXING")',
      ],

      isIndexingRequested: [
        "h2:has(i:contains('check_circle')):has(span:contains('Indexing requested'))",
      ],

      isQuotaExceeded: [
        "h2:has(i:contains('error_outline')):has(span:contains('Quota Exceeded'))",
      ],

      dismissButton: [
        "[aria-modal='true'][role='dialog'] button:has(span:contains('Dismiss'))",
        "[aria-modal='true'][role='alertdialog'] button:has(span:contains('Dismiss'))",
      ],

      cancelButton: [
        "[aria-modal='true'][role='dialog'] button:has(span:contains('Cancel'))",
        "[aria-modal='true'][role='alertdialog'] button:has(span:contains('Cancel'))",
      ],
    };

    this.setupSizzle();
    this.init();
  }

  setupSizzle() {
    if (window.Sizzle) {
      Sizzle.selectors.pseudos.containsInnerText =
        Sizzle.selectors.createPseudo((text) => (element) => {
          return (element.innerText || "").indexOf(text) > -1;
        });

      Sizzle.selectors.pseudos.hasStyle = Sizzle.selectors.createPseudo(
        (arg) => {
          const checks = arg.split(";").map((pair) => {
            const parts = pair.split(":");
            const property = parts[0].trim();
            const value = parts.slice(1).join(":").trim();
            return { property, value };
          });

          return function (elem) {
            const computed = window.getComputedStyle(elem, null);
            return checks.every((check) => {
              const computedValue = computed.getPropertyValue(check.property);

              const numCheck = parseFloat(check.value);
              const numComputed = parseFloat(computedValue);

              if (!isNaN(numCheck) && !isNaN(numComputed)) {
                return numCheck === numComputed;
              }

              return computedValue.trim() === check.value.trim();
            });
          };
        }
      );
    }
  }

  async init() {
    try {
      this.setupMessageListener();
      console.log("initialized on:", window.location.href);

      chrome.runtime
        .sendMessage({
          action: "contentScriptReady",
          url: window.location.href,
        })
        .catch(() => {});
    } catch (error) {
      console.error("initialization error:", error);
    }
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender, sendResponse);
      return true;
    });
  }

  async handleMessage(message, sender, sendResponse) {
    try {
      switch (message.action) {
        case "ping":
          sendResponse({ success: true, message: "Content script ready" });
          break;
        case "startAutomation":
          const result = await this.startAutomation();
          sendResponse({ success: true, result });
          break;
        case "stopAutomation":
          this.stopAutomation();
          sendResponse({ success: true });
          break;
        case "getStatus":
          const status = await this.getStatus();
          sendResponse({ success: true, status });
          break;
        case "loadUrlsFromCSV":
          await this.loadUrlsFromCSV();
          sendResponse({ success: true });
          break;
        default:
          sendResponse({ success: false, error: "Unknown action" });
      }
    } catch (error) {
      console.error("Error handling message:", error);
      sendResponse({ success: false, error: error.message });
    }
  }

  async loadUrlsFromCSV(forceReload = false) {
    try {
      if (!forceReload) {
        const existingUrls = await this.sendDbMessage("getAllUrls");
        if (existingUrls && existingUrls.length > 0) {
          console.log("URLs already exist in database, skipping CSV load");
          return;
        }
      }

      const csvUrl = chrome.runtime.getURL("urls.csv");
      const response = await fetch(csvUrl);
      const csvText = await response.text();

      const lines = csvText.trim().split("\n");
      const headers = lines[0].split(",");

      if (forceReload) {
        await this.sendDbMessage("clearAllUrls");
      }

      for (let i = 1; i < lines.length; i++) {
        const values = lines[i].split(",");
        const urlData = {};

        headers.forEach((header, index) => {
          urlData[header.trim()] = values[index]?.trim();
        });

        if (urlData.url) {
          await this.sendDbMessage("addUrl", {
            urlData: {
              id: parseInt(urlData.id) || i,
              url: urlData.url,
            },
          });
        }
      }

      console.log("URLs loaded from CSV successfully");
    } catch (error) {
      console.error("Error loading URLs from CSV:", error);
      throw error;
    }
  }

  async startAutomation() {
    if (this.state === "running") {
      throw new Error("Automation is already running");
    }

    this.state = "running";

    try {
      const urlsToProcess = await this.getUrls();
      if (urlsToProcess.length === 0) throw new Error("No URLs to process");

      for (const urlData of urlsToProcess) {
        if (this.state !== "running") break;
        await this.processUrl(urlData);
      }

      return { message: "Automation completed" };
    } finally {
      this.state = "idle";
      this.currentUrl = null;
    }
  }

  async getUrls() {
    const allUrls = await this.sendDbMessage("getAllUrls");
    const finalStates = ["fulfilled", "ignored", "rejected"];

    for (const url of allUrls) {
      if (
        !finalStates.includes(url.result) &&
        (url.status || "").toLowerCase() !== "pending"
      ) {
        await this.sendDbMessage("updateUrlStatus", {
          id: url.id,
          status: "pending",
          result: null,
          quotaUsedAt: null,
        });
      }
    }

    return await this.sendDbMessage("getUrlsByStatus", { status: "pending" });
  }

  stopAutomation() {
    this.state = "idle";
    this._flushWaits?.();
  }

  injectValue(input, values) {
    return input.replace(/{{(\w+)}}/g, (match, key) => {
      return values[key] || match;
    });
  }

  wait(ms = 1000) {
    return new Promise((resolve) => {
      if (this.state !== "running") return resolve();
      let done = false;
      const t = setTimeout(() => {
        if (done) return;
        done = true;
        this._waits.delete(cancel);
        resolve();
      }, ms);
      const cancel = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve();
      };
      this._waits.add(cancel);
    });
  }

  async processUrl(urlData) {
    try {
      this.currentUrl = urlData;

      // Step 1: Clear search input
      await this.updateStatus(urlData.id, "clearing");
      await this.wait();
      if (this.state !== "running") return;
      await this.clearSearchInput();
      await this.wait();

      // Step 2: Type URL
      await this.updateStatus(urlData.id, "typing");
      await this.wait();
      if (this.state !== "running") return;
      await this.typeUrl(urlData.url);
      await this.wait();

      // Step 3: Submit search
      await this.updateStatus(urlData.id, "searching");
      await this.wait();
      if (this.state !== "running") return;
      await this.submitSearch();
      await this.wait();

      // Wait for search results to load
      await this.updateStatus(urlData.id, "loading");
      await this.wait();
      if (this.state !== "running") return;
      const isSearching = await this.waitForElement(
        this.selectors.isSearchingLoading.map((sel) =>
          this.injectValue(sel, { currentUrl: urlData.url })
        ),
        30000
      );
      await this.wait(5000);

      if (!isSearching) {
        await this.updateStatus(urlData.id, "completed");
        await this.wait(10000);
        this.currentUrl = null;
        return;
      }

      // Step 4: Check if URL is on Google (30 second timeout)
      await this.updateStatus(urlData.id, "checking");
      await this.wait();

      const [isUrlOnGoogle, isUrlNotOnGoogle] = await this.waitForAnyElement(
        second(30),
        this.selectors.isUrlOnGoogle,
        this.selectors.isUrlNotOnGoogle
      );

      await this.wait();

      if (isUrlOnGoogle) {
        await this.updateStatus(urlData.id, "completed", "fulfilled");
        await this.wait(5000);
        this.currentUrl = null;
        return;
      }

      if (isUrlNotOnGoogle) {
        await this.updateStatus(urlData.id, "not-on-google");
      }

      // Step 5: Wait for request index button (1 minute timeout)
      await this.wait();
      await this.updateStatus(urlData.id, "waiting");
      const requestButton = await this.waitForElement(
        this.selectors.requestIndexButton,
        6000 // 6 seconds
      );

      await this.wait();

      if (!requestButton) {
        await this.updateStatus(urlData.id, "completed");
        await this.wait(10000);
        this.currentUrl = null;
        return;
      }

      // Step 6: Request indexing
      await this.wait();
      await this.updateStatus(urlData.id, "requesting");
      if (this.state !== "running") return;
      await this.clickElement(requestButton);
      await this.wait(5000);

      // Step 7: Wait for indexing confirmation (4 minute timeout)
      const [isIndexingRequested, isQuotaExceeded] =
        await this.waitForAnyElement(
          second(240),
          this.selectors.isIndexingRequested,
          this.selectors.isQuotaExceeded
        );

      await this.wait(5000);

      if (isIndexingRequested) {
        const quotaTime = new Date().toISOString();

        await this.updateStatus(urlData.id, "confirming", null, quotaTime);

        await this.wait();

        await this.updateStatus(urlData.id, "completed", "fulfilled");

        const dismissButton = await this.waitForElement(
          this.selectors.dismissButton
        );

        if (dismissButton) await this.clickElement(dismissButton);
      } else if (isQuotaExceeded) {
        await this.setQuotaEndedAt();

        await this.updateStatus(urlData.id, "quota-exceeded", null);

        const dismissButton = await this.waitForElement(
          this.selectors.dismissButton
        );

        if (dismissButton) await this.clickElement(dismissButton);

        this.currentUrl = null;
        this.state = "idle";
      } else {
        await this.updateStatus(urlData.id, "completed", "rejected");

        await this.wait(5000);

        const dismissButton = await this.waitForElement(
          this.selectors.dismissButton
        );

        if (dismissButton) {
          await this.clickElement(dismissButton);
        } else {
          const cancelButton = await this.waitForElement(
            this.selectors.cancelButton
          );

          if (cancelButton) {
            await this.clickElement(cancelButton);
          }
        }
      }
    } catch (error) {
      console.error("Error processing URL:", urlData.url, error);
      await this.updateStatus(urlData.id, "completed", "rejected");
    } finally {
      this.currentUrl = null;
    }
  }

  async clearSearchInput() {
    const clearButton = await this.findElement(this.selectors.clearButton);
    if (clearButton) {
      await this.clickElement(clearButton);
      await this.wait(500);
    }
  }

  async typeUrl(url) {
    const searchInput = await this.findElement(this.selectors.searchInput);
    if (!searchInput) throw new Error("Search input not found");

    searchInput.value = "";
    searchInput.focus();

    if (this.state !== "running") return;
    searchInput.value = url;
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async submitSearch() {
    const searchButton = await this.findElement(this.selectors.searchButton);
    if (!searchButton) throw new Error("Search button not found");
    await this.clickElement(searchButton);
  }

  async findElement(selectors) {
    for (const selector of selectors) {
      try {
        const element = window.Sizzle
          ? Sizzle(selector)[0]
          : document.querySelector(selector);
        if (element) return element;
      } catch (error) {
        console.warn("Selector failed:", selector, error);
      }
    }
    return null;
  }

  async waitForElement(selectors, timeout = 30000) {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout && this.state === "running") {
      const element = await this.findElement(selectors);
      if (element) return element;

      await this.wait(250);
    }

    return null;
  }

  async waitForAnyElement(timeout = 30000, ...selectors) {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout && this.state === "running") {
      for (let i = 0; i < selectors.length; i++) {
        const element = await this.findElement(selectors[i]);
        if (element) {
          const result = new Array(selectors.length).fill(null);
          result[i] = element;
          return result;
        }
      }

      await this.wait(250);
    }

    return new Array(selectors.length).fill(null);
  }

  async clickElement(element) {
    if (!element) throw new Error("Element not found for clicking");

    if (this.state !== "running") return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    await this.wait(500);

    if (this.state !== "running") return;
    element.click();
    await this.wait(1000);
  }

  async updateStatus(id, status, result = null, quotaUsedAt = null) {
    const normalizedStatus = status.toLowerCase().replace(/\s+/g, "-");
    await this.sendDbMessage("updateUrlStatus", {
      id,
      status: normalizedStatus,
      result,
      quotaUsedAt,
    });

    chrome.runtime.sendMessage({
      action: "statusUpdate",
      id,
      status: normalizedStatus,
      result,
      quotaUsedAt,
    });
  }

  async getStatus() {
    const allUrls = await this.sendDbMessage("getAllUrls");
    const quotaUsed = await this.sendDbMessage("getTodaysQuotaUsage");
    const quotaEndedAt = await this.getQuotaEndedAt();

    return {
      urls: allUrls,
      quotaUsed,
      quotaLimit: this.quotaLimit,
      quotaEndedAt,
      state: this.state,
      currentUrl: this.currentUrl,
    };
  }

  async setQuotaEndedAt() {
    const today = new Date().toDateString();
    await chrome.storage.local.set({ quotaEndedAt: today });
  }

  async getQuotaEndedAt() {
    const result = await chrome.storage.local.get(["quotaEndedAt"]);
    return result.quotaEndedAt;
  }

  wait(ms) {
    return new Promise((resolve) => {
      if (this.state !== "running") return resolve();
      let done = false;
      const t = setTimeout(() => {
        if (done) return;
        done = true;
        this._waits.delete(cancel);
        resolve();
      }, ms);
      const cancel = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve();
      };
      this._waits.add(cancel);
    });
  }

  async sendDbMessage(action, data = {}) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action, ...data }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (response && response.success) {
          resolve(response.result);
        } else {
          reject(new Error(response?.error || "Database operation failed"));
        }
      });
    });
  }

  _flushWaits() {
    for (const cancel of Array.from(this._waits || [])) {
      try {
        cancel();
      } catch (e) {}
      this._waits.delete(cancel);
    }
  }
}

// Initialize automation when script loads
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    new SearchConsoleAutomation();
  });
} else {
  new SearchConsoleAutomation();
}
