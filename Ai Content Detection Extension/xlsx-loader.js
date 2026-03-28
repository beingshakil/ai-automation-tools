// XLSX Data Loader - Loads data from data.xlsx and stores in IndexedDB
const XlsxLoader = {
  dbName: "ai-detector-db",
  storeName: "responses",

  // Strip HTML tags from text (same as convert_json.py)
  stripHtmlTags(text) {
    if (!text) return "";
    // Remove HTML tags
    let clean = text.replace(/<[^>]+>/g, "");
    // Replace multiple spaces/newlines with single space
    clean = clean.replace(/\s+/g, " ");
    return clean.trim();
  },

  // Convert JSON string to normal text (supports both old and new JSON formats)
  jsonToNormalText(jsonStr) {
    try {
      const data = JSON.parse(jsonStr);
      const parts = [];

      // ============ NEW FORMAT SUPPORT ============
      // Note: taglines, meta_title, meta_description are excluded from AI detection input

      // Benefits section (object or array of objects with title, subtitle, content)
      if (data.benefits) {
        const benefitsArr = Array.isArray(data.benefits)
          ? data.benefits
          : [data.benefits];
        for (const benefit of benefitsArr) {
          if (benefit.title) parts.push(this.stripHtmlTags(benefit.title));
          if (benefit.subtitle)
            parts.push(this.stripHtmlTags(benefit.subtitle));
          if (benefit.content && Array.isArray(benefit.content)) {
            for (const item of benefit.content) {
              parts.push(this.stripHtmlTags(item));
            }
          }
        }
      }

      // When to recite section (object or array of objects with title, subtitle, content)
      if (data.when_to_recite) {
        const whenToReciteArr = Array.isArray(data.when_to_recite)
          ? data.when_to_recite
          : [data.when_to_recite];
        for (const section of whenToReciteArr) {
          if (section.title) parts.push(this.stripHtmlTags(section.title));
          if (section.subtitle)
            parts.push(this.stripHtmlTags(section.subtitle));
          if (section.content && Array.isArray(section.content)) {
            for (const item of section.content) {
              parts.push(this.stripHtmlTags(item));
            }
          }
        }
      }

      // How to perform section (object or array of objects with title, subtitle, content)
      if (data.how_to_perform) {
        const howToPerformArr = Array.isArray(data.how_to_perform)
          ? data.how_to_perform
          : [data.how_to_perform];
        for (const section of howToPerformArr) {
          if (section.title) parts.push(this.stripHtmlTags(section.title));
          if (section.subtitle)
            parts.push(this.stripHtmlTags(section.subtitle));
          if (section.content && Array.isArray(section.content)) {
            for (const item of section.content) {
              parts.push(this.stripHtmlTags(item));
            }
          }
        }
      }

      // Summary (array of strings)
      if (data.summary && Array.isArray(data.summary)) {
        for (const item of data.summary) {
          parts.push(this.stripHtmlTags(item));
        }
      }

      // FAQs - New format (array with question/answer)
      if (data.faqs && Array.isArray(data.faqs)) {
        parts.push("Frequently Asked Questions");
        for (const faq of data.faqs) {
          const question = faq.question || "";
          const answer = faq.answer || "";
          if (question) parts.push(this.stripHtmlTags(question));
          if (answer) parts.push(this.stripHtmlTags(answer));
        }
      }

      // ============ OLD FORMAT SUPPORT (Backward Compatibility) ============

      // Meta data (title and description) - OLD FORMAT
      if (data.meta_data) {
        const metaTitle = data.meta_data.title || "";
        const metaDesc = data.meta_data.desc || "";
        if (metaTitle) parts.push(this.stripHtmlTags(metaTitle));
        if (metaDesc) parts.push(this.stripHtmlTags(metaDesc));
      }

      // Today's content - OLD FORMAT
      if (data.todays_content) {
        const todaysTitle = data.todays_content.title || "";
        const todaysContent = data.todays_content.content || "";
        if (todaysTitle) parts.push(this.stripHtmlTags(todaysTitle));
        if (todaysContent) parts.push(this.stripHtmlTags(todaysContent));
      }

      // City article - OLD FORMAT
      if (data.city_article) {
        const cityTitle = data.city_article.title || "";
        const cityContent = data.city_article.content || "";
        if (cityTitle) parts.push(this.stripHtmlTags(cityTitle));
        if (cityContent) parts.push(this.stripHtmlTags(cityContent));
      }

      // FAQ section - OLD FORMAT
      if (data.faq_section && Array.isArray(data.faq_section)) {
        parts.push("Frequently Asked Questions");
        for (const faq of data.faq_section) {
          const question = faq.question || "";
          const answer = faq.answer || "";
          if (question) parts.push(this.stripHtmlTags(question));
          if (answer) parts.push(this.stripHtmlTags(answer));
        }
      }

      // Join all parts with double newlines
      return parts.join("\n\n");
    } catch (e) {
      // If JSON parsing fails, return empty string
      console.warn("Failed to parse JSON:", e);
      return "";
    }
  },

  async openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: "id" });
        }
      };
    });
  },

  async clearAllData() {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.storeName, "readwrite");
      const store = transaction.objectStore(this.storeName);
      const request = store.clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);

      transaction.oncomplete = () => db.close();
    });
  },

  async saveResponses(responses) {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.storeName, "readwrite");
      const store = transaction.objectStore(this.storeName);

      responses.forEach((item) => {
        store.put(item);
      });

      transaction.oncomplete = () => {
        db.close();
        resolve();
      };
      transaction.onerror = () => {
        db.close();
        reject(transaction.error);
      };
    });
  },

  async getStats() {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.storeName, "readonly");
      const store = transaction.objectStore(this.storeName);
      const request = store.getAll();

      request.onsuccess = () => {
        const data = request.result;
        resolve({
          total: data.length,
          pending: data.filter((i) => i.status === "pending").length,
          completed: data.filter((i) => i.status === "completed").length,
          error: data.filter((i) => i.status === "error").length,
        });
      };
      request.onerror = () => reject(request.error);

      transaction.oncomplete = () => db.close();
    });
  },

  async getTotalRowCount() {
    try {
      const xlsxUrl = chrome.runtime.getURL("/data.xlsx");
      const response = await fetch(xlsxUrl);

      if (!response.ok) {
        throw new Error(`Failed to fetch data.xlsx: ${response.status}`);
      }

      const arrayBuffer = await response.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

      return jsonData.length;
    } catch (error) {
      console.error("Error getting total row count:", error);
      return 0;
    }
  },

  async loadFromXlsx(parseJson = false, startRow = null, endRow = null) {
    try {
      // Fetch the xlsx file
      const xlsxUrl = chrome.runtime.getURL("/data.xlsx");
      const response = await fetch(xlsxUrl);

      if (!response.ok) {
        throw new Error(`Failed to fetch data.xlsx: ${response.status}`);
      }

      const arrayBuffer = await response.arrayBuffer();

      // Parse with SheetJS
      const workbook = XLSX.read(arrayBuffer, { type: "array" });

      // Get the first sheet
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];

      // Convert to JSON
      let jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

      // Apply row range filter (1-indexed, includes header row in XLSX so row 1 = first data row)
      if (startRow !== null || endRow !== null) {
        const start = startRow ? startRow - 1 : 0; // Convert to 0-indexed
        const end = endRow ? endRow : jsonData.length; // End is exclusive in slice
        jsonData = jsonData.slice(start, end);
        console.log(
          `Filtering rows ${startRow || 1} to ${endRow || "end"}: ${
            jsonData.length
          } rows`
        );
      }

      // Transform to expected format
      // Use row index to generate unique internal IDs (allows duplicate original IDs)
      const responses = jsonData
        .map((row, index) => {
          const originalId = String(row.id || row.ID || row.Id || "");
          let responseText = String(
            row.response || row.Response || row.RESPONSE || ""
          );

          // If JSON parsing is enabled, convert JSON to normal text
          if (parseJson && responseText) {
            const parsedText = this.jsonToNormalText(responseText);
            // Only use parsed text if it's not empty (i.e., valid JSON was parsed)
            if (parsedText) {
              responseText = parsedText;
            }
          }

          // Generate unique internal ID by combining original ID with row index
          // This allows multiple rows with the same original ID to be stored separately
          const uniqueId = `${originalId}_row${index + 1}`;

          return {
            id: uniqueId,
            originalId: originalId,
            response: responseText,
            status: "pending",
          };
        })
        .filter((item) => item.originalId && item.response);

      return responses;
    } catch (error) {
      console.error("Error loading XLSX:", error);
      throw error;
    }
  },

  async reloadData(parseJson = false, startRow = null, endRow = null) {
    try {
      // Load data from xlsx (with optional JSON parsing and row range)
      const responses = await this.loadFromXlsx(parseJson, startRow, endRow);

      if (responses.length === 0) {
        throw new Error(
          "No valid data found in data.xlsx for the specified row range"
        );
      }

      // Clear existing data
      await this.clearAllData();

      // Save new data
      await this.saveResponses(responses);

      const rangeInfo =
        startRow || endRow ? ` (rows ${startRow || 1}-${endRow || "end"})` : "";
      console.log(
        `Loaded ${responses.length} items from data.xlsx${rangeInfo} (JSON parse: ${parseJson})`
      );

      return {
        success: true,
        count: responses.length,
      };
    } catch (error) {
      console.error("Error reloading data:", error);
      return {
        success: false,
        error: error.message,
      };
    }
  },
};
