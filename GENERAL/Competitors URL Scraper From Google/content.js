chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "extractDomains") {
    const domains = extractDomainsFromPage();
    sendResponse({ domains: domains });
  } else if (request.action === "ping") {
    // Respond to ping to indicate content script is ready
    sendResponse({ ready: true });
  }
});

function extractDomainsFromPage() {
  const urls = new Set();

  // Target the main search result links with h3 tags (like in your screenshot)
  // This selector targets the actual result links from Google search
  const mainResultLinks = document.querySelectorAll('a[jsname="UWckNb"]');

  mainResultLinks.forEach((link) => {
    const href = link.getAttribute("href");
    if (href && href.startsWith("http")) {
      try {
        const url = new URL(href);
        // Only add if it's not a Google domain
        if (!url.hostname.includes("google.") && url.hostname.length > 0) {
          urls.add(href); // Add the full URL, not just the domain
        }
      } catch (e) {
        // Invalid URL, skip
      }
    }
  });

  // If no results with that selector, try alternative selectors
  if (urls.size === 0) {
    const selectors = [
      "div#search h3 a[href]",
      "div.g a[href]",
      "div[data-ved] h3 a[href]",
      ".yuRUbf a[href]",
    ];

    selectors.forEach((selector) => {
      const links = document.querySelectorAll(selector);
      links.forEach((link) => {
        const href = link.getAttribute("href");
        if (href && href.startsWith("http")) {
          try {
            const url = new URL(href);
            // Only add if it's not a Google domain
            if (!url.hostname.includes("google.") && url.hostname.length > 0) {
              urls.add(href); // Add the full URL
            }
          } catch (e) {
            // Invalid URL, skip
          }
        }
      });
    });
  }

  console.log(`Extracted ${urls.size} URLs from Google search results`);
  return Array.from(urls);
}
