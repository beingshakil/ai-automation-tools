/**
 * Download handler for auto-download functionality
 */

export class DownloadHandler {
  initialize(): void {
    // Listen for download requests
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'triggerDownload') {
        this.triggerDownload(message.url, message.filename)
          .then(() => sendResponse({ success: true }))
          .catch((error) => sendResponse({ error: error.message }));
        return true;
      }
    });
  }

  async triggerDownload(url: string, filename: string): Promise<number> {
    return new Promise((resolve, reject) => {
      chrome.downloads.download(
        {
          url,
          filename,
          saveAs: false,
        },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(downloadId);
          }
        }
      );
    });
  }
}
