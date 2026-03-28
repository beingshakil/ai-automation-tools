document.addEventListener("DOMContentLoaded", function () {
  const urlsTextarea = document.getElementById("urls");
  const delayInput = document.getElementById("delay");
  const openButton = document.getElementById("openUrls");
  const statusDiv = document.getElementById("status");

  // Load saved data
  chrome.storage.sync.get(["savedUrls", "savedDelay"], function (data) {
    if (data.savedUrls) {
      urlsTextarea.value = data.savedUrls;
    }
    if (data.savedDelay !== undefined) {
      delayInput.value = data.savedDelay;
    }
  });

  // Save data when changed
  urlsTextarea.addEventListener("input", function () {
    chrome.storage.sync.set({ savedUrls: urlsTextarea.value });
  });

  delayInput.addEventListener("input", function () {
    chrome.storage.sync.set({ savedDelay: delayInput.value });
  });

  openButton.addEventListener("click", function () {
    const urlsText = urlsTextarea.value.trim();
    const delay = parseFloat(delayInput.value) * 1000; // Convert to milliseconds

    if (!urlsText) {
      showStatus("No URLs provided!", "error");
      return;
    }

    // Parse URLs from textarea
    const urls = urlsText
      .split("\n")
      .map((url) => url.trim())
      .filter((url) => url.length > 0);

    if (urls.length === 0) {
      showStatus("No valid URLs found!", "error");
      return;
    }

    // Validate URLs
    const invalidUrls = [];
    const validUrls = urls.filter((url) => {
      try {
        new URL(url);
        return true;
      } catch (e) {
        // Try adding https:// if no protocol is specified
        try {
          new URL("https://" + url);
          return true;
        } catch (e2) {
          invalidUrls.push(url);
          return false;
        }
      }
    });

    if (invalidUrls.length > 0) {
      showStatus(`Invalid URLs found: ${invalidUrls.join(", ")}`, "error");
      return;
    }

    // Disable button and show progress
    openButton.disabled = true;
    showStatus(`Opening ${validUrls.length} URLs...`, "info");

    // Open URLs one by one
    openUrlsSequentially(validUrls, delay)
      .then(() => {
        showStatus(`Successfully opened ${validUrls.length} URLs!`, "success");
        openButton.disabled = false;

        // Auto close popup after success (optional)
        setTimeout(() => {
          window.close();
        }, 1500);
      })
      .catch((error) => {
        showStatus(`Error: ${error.message}`, "error");
        openButton.disabled = false;
      });
  });

  function openUrlsSequentially(urls, delay) {
    return new Promise((resolve, reject) => {
      let index = 0;

      function openNext() {
        if (index >= urls.length) {
          resolve();
          return;
        }

        let url = urls[index];

        // Add protocol if missing
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
          url = "https://" + url;
        }

        // Update status with current progress
        showStatus(`Opening (${index + 1}/${urls.length}): ${url}`, "info");

        chrome.tabs.create({ url: url, active: false }, function (tab) {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }

          index++;

          if (index < urls.length) {
            setTimeout(openNext, delay);
          } else {
            resolve();
          }
        });
      }

      openNext();
    });
  }

  function showStatus(message, type = "info") {
    statusDiv.textContent = message;
    statusDiv.className = `status ${type}`;
  }

  // Add keyboard shortcut (Ctrl+Enter or Cmd+Enter)
  urlsTextarea.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      openButton.click();
    }
  });
});
