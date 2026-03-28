// ============= content.js =============

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "extractDomains") {
    const domains = extractDomainsFromPage();
    sendResponse({ domains: domains });
  } else if (request.action === "ping") {
    sendResponse({ ready: true });
  } else if (request.action === "extractAllSerpData") {
    const serpData = extractAllSerpData();
    sendResponse(serpData);
  }
});

function extractDomainsFromPage() {
  const urls = new Set();

  const mainResultLinks = document.querySelectorAll('a[jsname="UWckNb"]');

  mainResultLinks.forEach((link) => {
    const href = link.getAttribute("href");
    if (href && href.startsWith("http")) {
      try {
        const url = new URL(href);
        if (!url.hostname.includes("google.") && url.hostname.length > 0) {
          urls.add(href);
        }
      } catch (e) {}
    }
  });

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
            if (!url.hostname.includes("google.") && url.hostname.length > 0) {
              urls.add(href);
            }
          } catch (e) {}
        }
      });
    });
  }

  return Array.from(urls);
}

function extractAllSerpData() {
  const data = { organicResults: [] };

  const organicEls = document.querySelectorAll('.g:not(.kno-kp), .tF2Cxc');
  organicEls.forEach(el => {
    const titleEl = el.querySelector('h3');
    const linkEl = el.querySelector('a[href]');
    const descEl = el.querySelector('.VwiC3b, [data-sncf], .lEBKkf');
    if (titleEl && linkEl) {
      data.organicResults.push({
        title: titleEl.innerText || "",
        url: linkEl.getAttribute('href') || "",
        description: descEl?.innerText || ""
      });
    }
  });

  return data;
}