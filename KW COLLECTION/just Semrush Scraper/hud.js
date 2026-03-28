(() => {
  if (window.top !== window) return;
  if (document.getElementById("kws-hud-host")) return;

  const modeToType = {
    organic: "Semrush",
    keywordgap: "KeywordGap",
    keywordmagic: "KeywordMagic",
  };

  const host = document.createElement("div");
  host.id = "kws-hud-host";
  host.style.position = "fixed";
  host.style.top = "10px";
  host.style.right = "10px";
  host.style.zIndex = "2147483647";
  host.style.pointerEvents = "auto";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .hud {
        font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Inter, Arial, sans-serif;
        background: rgba(255,255,255,0.95);
        border: 1px solid rgba(226,232,240,0.95);
        border-radius: 8px;
        box-shadow: 0 10px 30px rgba(2,6,23,0.15);
        padding: 8px 10px;
        min-width: 240px;
        user-select: none;
        backdrop-filter: blur(6px);
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .item {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
      }
      .label {
        font-size: 9px;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        color: #64748b;
        font-weight: 700;
      }
      .value {
        font-size: 14px;
        font-weight: 800;
        color: #0f172a;
        margin-top: 2px;
      }
      .value.success { color: #10b981; }
      .value.danger { color: #ef4444; }
      .divider {
        width: 1px;
        height: 20px;
        background: rgba(226,232,240,0.95);
      }
      .hud:focus-within { outline: 2px solid rgba(59,130,246,0.35); outline-offset: 2px; }
      @media (prefers-color-scheme: dark) {
        .hud {
          background: rgba(15,23,42,0.92);
          border-color: rgba(51,65,85,0.9);
        }
        .label { color: rgba(148,163,184,0.95); }
        .value { color: rgba(226,232,240,0.98); }
        .divider { background: rgba(51,65,85,0.9); }
      }
    </style>
    <div class="hud" role="status" aria-label="SEMrush Scraper live stats">
      <div class="row">
        <div class="item">
          <div class="label">Input</div>
          <div class="value" id="kwsHudInput">0</div>
        </div>
        <div class="divider"></div>
        <div class="item">
          <div class="label">Done</div>
          <div class="value" id="kwsHudDone">0</div>
        </div>
        <div class="divider"></div>
        <div class="item">
          <div class="label">Stored</div>
          <div class="value success" id="kwsHudStored">0</div>
        </div>
        <div class="divider"></div>
        <div class="item">
          <div class="label">Errors</div>
          <div class="value danger" id="kwsHudErrors">0</div>
        </div>
      </div>
    </div>
  `;

  document.documentElement.appendChild(host);

  const els = {
    input: shadow.getElementById("kwsHudInput"),
    done: shadow.getElementById("kwsHudDone"),
    stored: shadow.getElementById("kwsHudStored"),
    errors: shadow.getElementById("kwsHudErrors"),
  };

  let currentMode = "organic";
  let siteStatus = {};
  let refreshTimer = null;

  function safeNumber(n) {
    const v = Number(n);
    return Number.isFinite(v) ? v : 0;
  }

  function computeDoneErrorsByMode(mode) {
    const type = modeToType[mode] || "Semrush";
    let done = 0;
    let errors = 0;
    for (const data of Object.values(siteStatus || {})) {
      if (!data) continue;
      if (data.type && data.type !== type) continue;
      if (data.status === "complete") done += 1;
      if (data.status === "error") errors += 1;
    }
    return { done, errors };
  }

  async function refreshFromStorage() {
    try {
      const data = await chrome.storage.local.get([
        "settings",
        "semrushInputs",
        "ourWebsiteUrls",
        "keywordMagicKeywords",
        "scrapedData",
        "keywordGapData",
        "keywordMagicData",
        "siteStatus",
      ]);

      currentMode = data.settings?.scrapeMode || "organic";
      siteStatus = data.siteStatus || siteStatus || {};

      let inputCount = 0;
      if (currentMode === "keywordgap") {
        inputCount = Array.isArray(data.ourWebsiteUrls) ? data.ourWebsiteUrls.length : 0;
      } else if (currentMode === "keywordmagic") {
        inputCount = Array.isArray(data.keywordMagicKeywords) ? data.keywordMagicKeywords.length : 0;
      } else {
        inputCount = Array.isArray(data.semrushInputs) ? data.semrushInputs.length : 0;
      }

      let storedCount = 0;
      if (currentMode === "keywordgap") {
        storedCount = Array.isArray(data.keywordGapData) ? data.keywordGapData.length : 0;
      } else if (currentMode === "keywordmagic") {
        storedCount = Array.isArray(data.keywordMagicData) ? data.keywordMagicData.length : 0;
      } else {
        storedCount = Array.isArray(data.scrapedData) ? data.scrapedData.length : 0;
      }

      const { done, errors } = computeDoneErrorsByMode(currentMode);

      els.input.textContent = String(safeNumber(inputCount));
      els.stored.textContent = String(safeNumber(storedCount));
      els.done.textContent = String(safeNumber(done));
      els.errors.textContent = String(safeNumber(errors));
    } catch {
      // Ignore: content script can run before extension APIs are ready in rare cases.
    }
  }

  function scheduleRefresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(async () => {
      refreshTimer = null;
      await refreshFromStorage();
    }, 150);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "SITE_STATUS") {
      const siteKey = msg.site;
      if (siteKey) {
        siteStatus[siteKey] = {
          ...(siteStatus[siteKey] || {}),
          status: msg.status,
          countryCount: msg.countryCount,
          totalCountries: msg.totalCountries,
          type: msg.statusType || siteStatus[siteKey]?.type,
          rowNumber: msg.rowNumber,
        };
      }
      const { done, errors } = computeDoneErrorsByMode(currentMode);
      els.done.textContent = String(safeNumber(done));
      els.errors.textContent = String(safeNumber(errors));
      return;
    }
    if (msg.type === "SITE_STATUS_CLEAR") {
      siteStatus = {};
      els.done.textContent = "0";
      els.errors.textContent = "0";
      scheduleRefresh();
      return;
    }
    if (msg.type === "DATA_UPDATE" || msg.type === "CLEAR_SCRAPED_DATA") {
      scheduleRefresh();
    }
    if (msg.type === "STATUS") {
      // Status changes often imply mode change or run reset.
      scheduleRefresh();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const keys = [
      "settings",
      "semrushInputs",
      "ourWebsiteUrls",
      "keywordMagicKeywords",
      "scrapedData",
      "keywordGapData",
      "keywordMagicData",
      "siteStatus",
    ];
    if (keys.some((k) => Object.prototype.hasOwnProperty.call(changes, k))) {
      scheduleRefresh();
    }
  });

  scheduleRefresh();
})();

