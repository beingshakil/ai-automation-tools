// Database operations for IndexedDB
class IndexingDatabase {
  constructor() {
    this.dbName = "SearchConsoleIndexing";
    this.version = 1;
    this.db = null;
  }

  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Create URLs object store
        if (!db.objectStoreNames.contains("urls")) {
          const urlStore = db.createObjectStore("urls", { keyPath: "id" });
          urlStore.createIndex("status", "status", { unique: false });
          urlStore.createIndex("result", "result", { unique: false });
          urlStore.createIndex("quotaUsedAt", "quotaUsedAt", { unique: false });
        }

        // Create settings object store
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
      };
    });
  }

  async addUrl(urlData) {
    const transaction = this.db.transaction(["urls"], "readwrite");
    const store = transaction.objectStore("urls");

    const urlEntry = {
      id: urlData.id,
      url: urlData.url,
      status: "pending",
      result: null,
      quotaUsedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    return store.add(urlEntry);
  }

  async updateUrlStatus(id, status, result = null, quotaUsedAt = null) {
    const transaction = this.db.transaction(["urls"], "readwrite");
    const store = transaction.objectStore("urls");

    const getRequest = store.get(id);

    return new Promise((resolve, reject) => {
      getRequest.onsuccess = () => {
        const urlData = getRequest.result;
        if (urlData) {
          urlData.status = status;
          if (result !== null) urlData.result = result;
          if (quotaUsedAt !== null) urlData.quotaUsedAt = quotaUsedAt;
          urlData.updatedAt = new Date().toISOString();

          const putRequest = store.put(urlData);
          putRequest.onsuccess = () => resolve(urlData);
          putRequest.onerror = () => reject(putRequest.error);
        } else {
          reject(new Error("URL not found"));
        }
      };
      getRequest.onerror = () => reject(getRequest.error);
    });
  }

  async getUrl(id) {
    const transaction = this.db.transaction(["urls"], "readonly");
    const store = transaction.objectStore("urls");

    return new Promise((resolve, reject) => {
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getAllUrls() {
    const transaction = this.db.transaction(["urls"], "readonly");
    const store = transaction.objectStore("urls");

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getUrlsByStatus(status) {
    const transaction = this.db.transaction(["urls"], "readonly");
    const store = transaction.objectStore("urls");
    const index = store.index("status");

    return new Promise((resolve, reject) => {
      const request = index.getAll(status);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async getTodaysQuotaUsage() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const transaction = this.db.transaction(["urls"], "readonly");
    const store = transaction.objectStore("urls");

    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => {
        const allUrls = request.result;
        const todaysRequests = allUrls.filter((url) => {
          if (!url.quotaUsedAt) return false;
          const usedDate = new Date(url.quotaUsedAt);
          return usedDate >= today && usedDate < tomorrow;
        });
        resolve(todaysRequests.length);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async clearAllUrls() {
    const transaction = this.db.transaction(["urls"], "readwrite");
    const store = transaction.objectStore("urls");

    return new Promise((resolve, reject) => {
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async getSetting(key) {
    const transaction = this.db.transaction(["settings"], "readonly");
    const store = transaction.objectStore("settings");

    return new Promise((resolve, reject) => {
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result?.value);
      request.onerror = () => reject(request.error);
    });
  }

  async setSetting(key, value) {
    const transaction = this.db.transaction(["settings"], "readwrite");
    const store = transaction.objectStore("settings");

    return new Promise((resolve, reject) => {
      const request = store.put({ key, value });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
}

// Make it available globally
if (typeof window !== "undefined") {
  window.IndexingDatabase = IndexingDatabase;
} else if (typeof module !== "undefined") {
  module.exports = IndexingDatabase;
}
