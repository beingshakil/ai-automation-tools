// Gemini KW Scraper - Floating Stats Overlay Module
// Displays real-time collection stats on the Gemini page via Shadow DOM

if (typeof window.GeminiFloatingStats === 'undefined') {

    window.GeminiFloatingStats = (() => {
        // Private state
        let _host = null;
        let _shadow = null;
        let _els = {};
        let _pollInterval = null;
        let _userHidden = false;
        let _minimized = false;
        let _isDragging = false;
        let _dragOffset = { x: 0, y: 0 };
        let _position = null; // { x, y } or null for default
        let _lastStatusRead = 0;
        let _lastStatus = '';
        let _visible = false;

        // ===== CSS =====
        const CSS = `
            :host {
                all: initial;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
            }

            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }

            .overlay {
                position: fixed;
                z-index: 2147483647;
                width: 260px;
                background: #1a1b2e;
                border-radius: 14px;
                box-shadow: 0 20px 60px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.06);
                overflow: hidden;
                user-select: none;
                transition: opacity 0.25s ease, transform 0.25s ease;
                font-size: 12px;
                color: #e2e8f0;
                line-height: 1.4;
            }

            .overlay.hidden {
                opacity: 0;
                pointer-events: none;
                transform: scale(0.9) translateY(10px);
            }

            .overlay.dragging {
                opacity: 0.85;
                transition: none;
            }

            /* Header */
            .header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 10px 12px;
                background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
                cursor: grab;
            }

            .header:active { cursor: grabbing; }

            .header-left {
                display: flex;
                align-items: center;
                gap: 7px;
                min-width: 0;
            }

            .header-right {
                display: flex;
                align-items: center;
                gap: 4px;
                flex-shrink: 0;
            }

            .status-dot {
                width: 7px;
                height: 7px;
                border-radius: 50%;
                background: rgba(255,255,255,0.35);
                flex-shrink: 0;
                transition: all 0.3s;
            }

            .status-dot.active {
                background: #4ade80;
                box-shadow: 0 0 8px rgba(74, 222, 128, 0.6);
                animation: glow 2s ease-in-out infinite;
            }

            .status-dot.cooldown {
                background: #fbbf24;
                box-shadow: 0 0 8px rgba(251, 191, 36, 0.6);
                animation: glow 1.2s ease-in-out infinite;
            }

            @keyframes glow {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.4; }
            }

            .title {
                font-size: 11.5px;
                font-weight: 700;
                white-space: nowrap;
                color: #fff;
                letter-spacing: 0.2px;
            }

            .mode-badge {
                font-size: 9px;
                font-weight: 700;
                padding: 2px 5px;
                border-radius: 3px;
                background: rgba(255,255,255,0.18);
                color: #fff;
                letter-spacing: 0.5px;
            }

            .elapsed {
                font-size: 11px;
                font-weight: 600;
                font-variant-numeric: tabular-nums;
                color: rgba(255,255,255,0.85);
                margin-right: 2px;
            }

            .btn {
                width: 20px;
                height: 20px;
                border: none;
                background: rgba(255,255,255,0.1);
                color: rgba(255,255,255,0.7);
                border-radius: 5px;
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 11px;
                line-height: 1;
                transition: all 0.15s;
            }

            .btn:hover {
                background: rgba(255,255,255,0.2);
                color: #fff;
            }

            /* Body */
            .body {
                padding: 0;
                overflow: hidden;
                transition: max-height 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s ease;
                max-height: 500px;
                opacity: 1;
            }

            .body.collapsed {
                max-height: 0;
                opacity: 0;
            }

            .body-inner {
                padding: 10px 12px 10px;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            /* Progress */
            .progress-section {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .progress-header {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
            }

            .progress-count {
                font-size: 20px;
                font-weight: 700;
                color: #fff;
                font-variant-numeric: tabular-nums;
                line-height: 1;
            }

            .progress-count span {
                font-size: 13px;
                font-weight: 400;
                color: rgba(255,255,255,0.35);
            }

            .progress-pct {
                font-size: 11px;
                font-weight: 600;
                color: #818cf8;
            }

            .progress-track {
                width: 100%;
                height: 4px;
                background: rgba(255,255,255,0.08);
                border-radius: 2px;
                overflow: hidden;
            }

            .progress-fill {
                height: 100%;
                background: linear-gradient(90deg, #6366f1, #a78bfa);
                border-radius: 2px;
                width: 0%;
                transition: width 0.6s cubic-bezier(0.4, 0, 0.2, 1);
            }

            /* Stats row */
            .stats-row {
                display: flex;
                gap: 3px;
            }

            .stat {
                flex: 1;
                background: rgba(255,255,255,0.04);
                border-radius: 8px;
                padding: 7px 4px 6px;
                text-align: center;
                border: 1px solid rgba(255,255,255,0.04);
                transition: border-color 0.2s;
            }

            .stat:hover {
                border-color: rgba(255,255,255,0.08);
            }

            .stat-value {
                font-size: 15px;
                font-weight: 700;
                color: #fff;
                font-variant-numeric: tabular-nums;
                line-height: 1.1;
            }

            .stat-value.success { color: #4ade80; }
            .stat-value.danger { color: #fb7185; }
            .stat-value.warning { color: #fbbf24; }

            .stat-label {
                font-size: 9px;
                color: rgba(255,255,255,0.3);
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.5px;
                display: block;
                margin-top: 3px;
            }

            /* Divider */
            .divider {
                height: 1px;
                background: rgba(255,255,255,0.06);
                margin: 0;
            }

            /* Info rows */
            .meta-section {
                display: flex;
                flex-direction: column;
                gap: 0;
            }

            .meta-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 4px 0;
            }

            .meta-label {
                font-size: 11px;
                color: rgba(255,255,255,0.35);
                font-weight: 500;
            }

            .meta-value {
                font-size: 11px;
                font-weight: 600;
                color: rgba(255,255,255,0.75);
                font-variant-numeric: tabular-nums;
            }

            .meta-value.file-name {
                max-width: 140px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: 10px;
                color: rgba(255,255,255,0.5);
            }

            /* Cooldown */
            .cooldown-section {
                background: rgba(251, 191, 36, 0.1);
                border: 1px solid rgba(251, 191, 36, 0.2);
                border-radius: 8px;
                padding: 8px;
                text-align: center;
            }

            .cooldown-label {
                font-size: 9px;
                font-weight: 700;
                color: #fbbf24;
                text-transform: uppercase;
                letter-spacing: 1.5px;
                margin-bottom: 2px;
            }

            .cooldown-timer {
                font-size: 20px;
                font-weight: 700;
                color: #fcd34d;
                font-variant-numeric: tabular-nums;
                letter-spacing: 2px;
            }

            /* Action bar */
            .action-bar {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 5px;
                padding-top: 2px;
            }

            .action-btn {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 3px;
                padding: 7px 4px;
                border: 1px solid transparent;
                border-radius: 8px;
                cursor: pointer;
                font-family: inherit;
                font-size: 9px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.5px;
                transition: all 0.2s ease;
            }

            .action-btn svg {
                width: 14px;
                height: 14px;
                flex-shrink: 0;
            }

            .action-btn:disabled {
                opacity: 0.35;
                cursor: not-allowed;
            }

            .action-btn-run {
                background: rgba(99, 102, 241, 0.15);
                color: #a5b4fc;
                border-color: rgba(99, 102, 241, 0.25);
            }
            .action-btn-run:not(:disabled):hover {
                background: rgba(99, 102, 241, 0.3);
                color: #c7d2fe;
                border-color: rgba(99, 102, 241, 0.4);
            }

            .action-btn-stop {
                background: rgba(220, 38, 38, 0.12);
                color: #fca5a5;
                border-color: rgba(220, 38, 38, 0.2);
            }
            .action-btn-stop:not(:disabled):hover {
                background: rgba(220, 38, 38, 0.25);
                color: #fecaca;
                border-color: rgba(220, 38, 38, 0.35);
            }

            .action-btn-download {
                background: rgba(255, 255, 255, 0.05);
                color: rgba(255, 255, 255, 0.5);
                border-color: rgba(255, 255, 255, 0.08);
            }
            .action-btn-download:not(:disabled):hover {
                background: rgba(255, 255, 255, 0.1);
                color: rgba(255, 255, 255, 0.75);
                border-color: rgba(255, 255, 255, 0.15);
            }

            /* Status footer */
            .status-footer {
                padding: 6px 12px 8px;
                background: rgba(0,0,0,0.15);
            }

            .status-text {
                font-size: 10px;
                color: rgba(255,255,255,0.35);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                text-align: center;
            }
        `;

        // ===== HTML Template =====
        const HTML = `
            <div class="overlay hidden" id="overlay">
                <div class="header" id="header">
                    <div class="header-left">
                        <span class="status-dot" id="statusDot"></span>
                        <span class="title">KW Scraper</span>
                        <span class="mode-badge" id="modeBadge">KW</span>
                    </div>
                    <div class="header-right">
                        <span class="elapsed" id="elapsed">00:00</span>
                        <button class="btn" id="btnMinimize" title="Minimize">&#x2212;</button>
                        <button class="btn" id="btnClose" title="Hide">&#x2715;</button>
                    </div>
                </div>
                <div class="body" id="body">
                    <div class="body-inner">
                        <div class="progress-section">
                            <div class="progress-header">
                                <span class="progress-count" id="progressText">0 <span>/ 0</span></span>
                                <span class="progress-pct" id="progressPct">0%</span>
                            </div>
                            <div class="progress-track">
                                <div class="progress-fill" id="progressFill"></div>
                            </div>
                        </div>
                        <div class="stats-row">
                            <div class="stat">
                                <span class="stat-value success" id="statCollected">0</span>
                                <span class="stat-label">Done</span>
                            </div>
                            <div class="stat">
                                <span class="stat-value" id="statTotalRows">0</span>
                                <span class="stat-label">Rows</span>
                            </div>
                            <div class="stat">
                                <span class="stat-value danger" id="statFailed">0</span>
                                <span class="stat-label">Fail</span>
                            </div>
                            <div class="stat">
                                <span class="stat-value warning" id="statRetries">0</span>
                                <span class="stat-label">Retry</span>
                            </div>
                        </div>
                        <div class="divider"></div>
                        <div class="meta-section" id="repSection">
                            <div class="meta-row">
                                <span class="meta-label">Repetition</span>
                                <span class="meta-value" id="repText">1/1</span>
                            </div>
                            <div class="meta-row">
                                <span class="meta-label">Chat</span>
                                <span class="meta-value" id="chatText">0/5</span>
                            </div>
                        </div>
                        <div class="meta-section" id="pdfSection" style="display:none">
                            <div class="meta-row">
                                <span class="meta-label">PDF Files</span>
                                <span class="meta-value" id="pdfFilesText">0/0</span>
                            </div>
                            <div class="meta-row">
                                <span class="meta-label">File</span>
                                <span class="meta-value file-name" id="pdfCurrentFile">--</span>
                            </div>
                        </div>
                        <div class="cooldown-section" id="cooldownSection" style="display:none">
                            <div class="cooldown-label">Rate Limited</div>
                            <div class="cooldown-timer" id="cooldownTimer">--:--</div>
                        </div>
                        <div class="divider"></div>
                        <div class="action-bar">
                            <button class="action-btn action-btn-run" id="btnRun" title="Run Collection">
                                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                                <span>Run</span>
                            </button>
                            <button class="action-btn action-btn-stop" id="btnStop" title="Stop Collection" disabled>
                                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>
                                <span>Stop</span>
                            </button>
                            <button class="action-btn action-btn-download" id="btnDownload" title="Download Data">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                                <span>Data</span>
                            </button>
                        </div>
                    </div>
                </div>
                <div class="status-footer">
                    <div class="status-text" id="statusText">Ready</div>
                </div>
            </div>
        `;

        // ===== Initialization =====
        function _init() {
            // Create host element
            _host = document.createElement('div');
            _host.id = 'gemini-kw-scraper-overlay';
            _host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
            document.body.appendChild(_host);

            // Attach Shadow DOM
            _shadow = _host.attachShadow({ mode: 'closed' });

            // Inject styles
            const style = document.createElement('style');
            style.textContent = CSS;
            _shadow.appendChild(style);

            // Inject HTML
            const container = document.createElement('div');
            container.innerHTML = HTML;
            _shadow.appendChild(container);

            // Cache element refs
            const ids = [
                'overlay', 'header', 'body', 'statusDot', 'modeBadge', 'elapsed',
                'btnMinimize', 'btnClose', 'progressText', 'progressPct', 'progressFill',
                'statCollected', 'statTotalRows', 'statFailed', 'statRetries',
                'repSection', 'repText', 'chatText',
                'pdfSection', 'pdfFilesText', 'pdfCurrentFile',
                'cooldownSection', 'cooldownTimer', 'statusText',
                'btnRun', 'btnStop', 'btnDownload'
            ];
            ids.forEach(id => {
                _els[id] = _shadow.querySelector(`#${id}`);
            });

            // Setup interactions
            _setupDrag();
            _setupButtons();

            // Load saved state
            _loadSavedState();

            // Start poll loop
            _pollInterval = setInterval(_updateLoop, 1000);

            // Stop event propagation to prevent Gemini UI interference
            _els.overlay.addEventListener('mousedown', e => e.stopPropagation());
            _els.overlay.addEventListener('click', e => e.stopPropagation());
            _els.overlay.addEventListener('keydown', e => e.stopPropagation());
            _els.overlay.addEventListener('input', e => e.stopPropagation());
        }

        // ===== Position & State Persistence =====
        async function _loadSavedState() {
            try {
                const result = await chrome.storage.local.get([
                    'floatingOverlayPosition', 'floatingOverlayMinimized'
                ]);
                if (result.floatingOverlayPosition) {
                    _position = result.floatingOverlayPosition;
                }
                if (result.floatingOverlayMinimized) {
                    _minimized = true;
                    _els.body.classList.add('collapsed');
                    _els.btnMinimize.innerHTML = '&#x2b;';
                    _els.btnMinimize.title = 'Maximize';
                }
                _applyPosition();
            } catch (e) {
                console.warn('[GeminiFloatingStats] Error loading saved state:', e);
            }
        }

        function _applyPosition() {
            const overlay = _els.overlay;
            if (!overlay) return;

            if (_position) {
                // Clamp to viewport
                const maxX = window.innerWidth - 290;
                const maxY = window.innerHeight - 50;
                const x = Math.max(0, Math.min(_position.x, maxX));
                const y = Math.max(0, Math.min(_position.y, maxY));
                overlay.style.left = x + 'px';
                overlay.style.top = y + 'px';
                overlay.style.right = 'auto';
                overlay.style.bottom = 'auto';
            } else {
                // Default: bottom-right
                overlay.style.right = '20px';
                overlay.style.bottom = '20px';
                overlay.style.left = 'auto';
                overlay.style.top = 'auto';
            }
            overlay.style.pointerEvents = 'auto';
        }

        async function _savePosition() {
            try {
                await chrome.storage.local.set({ floatingOverlayPosition: _position });
            } catch (e) { /* ignore */ }
        }

        async function _saveMinimized() {
            try {
                await chrome.storage.local.set({ floatingOverlayMinimized: _minimized });
            } catch (e) { /* ignore */ }
        }

        // ===== Drag =====
        function _setupDrag() {
            const header = _els.header;
            if (!header) return;

            header.addEventListener('mousedown', (e) => {
                // Don't drag on buttons
                if (e.target.closest('.btn')) return;

                _isDragging = true;
                const overlay = _els.overlay;
                const rect = overlay.getBoundingClientRect();
                _dragOffset.x = e.clientX - rect.left;
                _dragOffset.y = e.clientY - rect.top;

                overlay.classList.add('dragging');
                e.preventDefault();
            });

            document.addEventListener('mousemove', (e) => {
                if (!_isDragging) return;

                const x = e.clientX - _dragOffset.x;
                const y = e.clientY - _dragOffset.y;

                const maxX = window.innerWidth - 290;
                const maxY = window.innerHeight - 50;

                _position = {
                    x: Math.max(0, Math.min(x, maxX)),
                    y: Math.max(0, Math.min(y, maxY))
                };

                const overlay = _els.overlay;
                overlay.style.left = _position.x + 'px';
                overlay.style.top = _position.y + 'px';
                overlay.style.right = 'auto';
                overlay.style.bottom = 'auto';
            });

            document.addEventListener('mouseup', () => {
                if (!_isDragging) return;
                _isDragging = false;
                _els.overlay.classList.remove('dragging');
                _savePosition();
            });
        }

        // ===== Buttons =====
        function _setupButtons() {
            _els.btnMinimize?.addEventListener('click', (e) => {
                e.stopPropagation();
                _minimized = !_minimized;
                _els.body.classList.toggle('collapsed', _minimized);
                _els.btnMinimize.innerHTML = _minimized ? '&#x2b;' : '&#x2212;';
                _els.btnMinimize.title = _minimized ? 'Maximize' : 'Minimize';
                _saveMinimized();
            });

            _els.btnClose?.addEventListener('click', (e) => {
                e.stopPropagation();
                _userHidden = true;
                _hideOverlay();
            });

            // Action buttons
            _els.btnRun?.addEventListener('click', (e) => {
                e.stopPropagation();
                _handleRun();
            });

            _els.btnStop?.addEventListener('click', (e) => {
                e.stopPropagation();
                _handleStop();
            });

            _els.btnDownload?.addEventListener('click', (e) => {
                e.stopPropagation();
                _handleDownload();
            });
        }

        // ===== Action Handlers =====
        async function _handleRun() {
            if (window.GeminiState?.isCollecting) return;

            try {
                const settings = await chrome.storage.local.get([
                    'selectedPrompt', 'keywordBatchSize', 'pdfModeEnabled',
                    'pdfFilesCount', 'pdfWaitTime', 'pdfAlwaysSendSystemPrompt',
                    'pdfFolderPrompts', 'repetitionCount'
                ]);

                await chrome.storage.local.set({
                    isRunning: true,
                    progressData: { current: 0, total: 0 }
                });

                if (settings.pdfModeEnabled) {
                    window.GeminiCollector?.startPdf({
                        waitTime: settings.pdfWaitTime || 30,
                        sendSystemPrompt: settings.pdfAlwaysSendSystemPrompt !== false,
                        promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                        repetitionCount: settings.repetitionCount || 1,
                        pdfFolderPrompts: settings.pdfFolderPrompts || {}
                    });
                } else {
                    window.GeminiCollector?.start({
                        promptKey: settings.selectedPrompt || 'iftar_sehri_ultra_high_volume',
                        keywordBatchSize: settings.keywordBatchSize || 1
                    });
                }

                // Notify popup
                chrome.runtime.sendMessage({ action: 'updateStatus', status: 'Starting...' }).catch(() => {});
            } catch (err) {
                console.error('[GeminiFloatingStats] Run error:', err);
            }
        }

        function _handleStop() {
            if (!window.GeminiState?.isCollecting) return;
            window.GeminiCollector?.stop();
        }

        async function _handleDownload() {
            try {
                const { pdfModeEnabled, pdfJsonData, cityData, columnHeaders = [] } =
                    await chrome.storage.local.get(['pdfModeEnabled', 'pdfJsonData', 'cityData', 'columnHeaders']);

                if (pdfModeEnabled && pdfJsonData && pdfJsonData.length > 0) {
                    _downloadPdfJson(pdfJsonData);
                    return;
                }

                if (!cityData || cityData.length === 0) {
                    console.warn('[GeminiFloatingStats] No data to download');
                    return;
                }

                _downloadCsv(cityData, columnHeaders);
            } catch (err) {
                console.error('[GeminiFloatingStats] Download error:', err);
            }
        }

        function _downloadCsv(cityData, columnHeaders) {
            const escape = (val) => {
                const str = String(val ?? '').replace(/"/g, '""');
                return `"${str}"`;
            };

            const hasTable = cityData.some(row => row.type !== 'paragraph');
            const hasParagraph = cityData.some(row => row.type === 'paragraph');

            let csvRows = [];

            if (hasParagraph && !hasTable) {
                csvRows.push(['Row_Number','Keyword','Content','Headings','Bullet_Points','Numbered_Lists','Timestamp'].join(','));
                cityData.forEach(row => {
                    csvRows.push([
                        escape(row.rowNumber || ''), escape(row.inputCountry || row.col1 || ''),
                        escape(row.col2 || ''), escape(row.headings || '[]'),
                        escape(row.bulletPoints || '[]'), escape(row.numberedLists || '[]'),
                        escape(row.timestamp || '')
                    ].join(','));
                });
            } else if (hasTable && !hasParagraph) {
                let maxCols = 0;
                cityData.forEach(row => {
                    for (let i = 10; i >= 1; i--) {
                        if (row[`col${i}`]) { maxCols = Math.max(maxCols, i); break; }
                    }
                });
                const headers = ['type', 'Row_Number', 'Tab_ID'];
                for (let i = 1; i <= maxCols; i++) headers.push(columnHeaders[i - 1] || `Column_${i}`);
                headers.push('Timestamp');
                csvRows.push(headers.join(','));
                cityData.forEach(row => {
                    const values = [escape(row.type || 'gemini'), escape(row.rowNumber || ''), escape(row.tabId || 1)];
                    for (let j = 1; j <= maxCols; j++) values.push(escape(row[`col${j}`] || ''));
                    values.push(escape(row.timestamp || ''));
                    csvRows.push(values.join(','));
                });
            } else {
                csvRows.push(['Type','Row_Number','Keyword','Content','Structured_Data','Timestamp'].join(','));
                cityData.forEach(row => {
                    if (row.type === 'paragraph') {
                        csvRows.push([
                            escape('paragraph'), escape(row.rowNumber || ''),
                            escape(row.inputCountry || row.col1 || ''), escape(row.col2 || ''),
                            escape(JSON.stringify({
                                headings: row.headings ? JSON.parse(row.headings) : [],
                                bulletPoints: row.bulletPoints ? JSON.parse(row.bulletPoints) : [],
                                numberedLists: row.numberedLists ? JSON.parse(row.numberedLists) : []
                            })),
                            escape(row.timestamp || '')
                        ].join(','));
                    } else {
                        const colValues = [];
                        for (let j = 1; j <= 10; j++) { if (row[`col${j}`]) colValues.push(row[`col${j}`]); }
                        csvRows.push([
                            escape('table'), escape(row.rowNumber || ''),
                            escape(row.inputCountry || ''), escape(colValues.join(' | ')),
                            escape(''), escape(row.timestamp || '')
                        ].join(','));
                    }
                });
            }

            _triggerDownload(
                csvRows.join('\n'),
                `gemini_kw_scraper_${new Date().toISOString().slice(0, 10)}.csv`,
                'text/csv;charset=utf-8'
            );
        }

        function _downloadPdfJson(pdfJsonData) {
            const normalized = (Array.isArray(pdfJsonData) ? pdfJsonData : []).map((item) => {
                if (!item || item.data === undefined) return item;
                const format = item.format || item.data?.format || 'json';
                if (format !== 'markdown_code') return item;

                const rawText = typeof item.data === 'string'
                    ? item.data
                    : String(item.data?.rawText || '');

                return {
                    ...item,
                    data: {
                        pdfName: String(item.data?.pdfName || item.fileName || ''),
                        rawText
                    }
                };
            });

            const content = JSON.stringify(normalized, null, 2);
            _triggerDownload(
                content,
                `gemini_pdf_results_${new Date().toISOString().slice(0, 10)}.json`,
                'application/json;charset=utf-8'
            );
        }

        function _triggerDownload(content, filename, mimeType) {
            const blob = new Blob([content], { type: mimeType });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            console.log(`[GeminiFloatingStats] Downloaded: ${filename}`);
        }

        // ===== Show / Hide =====
        function _showOverlay() {
            if (_visible) return;
            _visible = true;
            _els.overlay?.classList.remove('hidden');
            _applyPosition();
        }

        function _hideOverlay() {
            _visible = false;
            _els.overlay?.classList.add('hidden');
        }

        // ===== Update Loop =====
        function _updateLoop() {
            const state = window.GeminiState;
            if (!state) return;

            // Auto-show when collecting (unless user closed it)
            if (state.isCollecting && !_userHidden) {
                _showOverlay();
            }

            // Update action button states (even if not visible, for consistency)
            if (_els.btnRun) _els.btnRun.disabled = !!state.isCollecting;
            if (_els.btnStop) _els.btnStop.disabled = !state.isCollecting;

            // If not visible, skip updates
            if (!_visible) return;

            // Mode badge
            _els.modeBadge.textContent = state.isPdfMode ? 'PDF' : 'KW';

            // Status dot
            if (state.isCooldown) {
                _els.statusDot.className = 'status-dot cooldown';
            } else if (state.isCollecting) {
                _els.statusDot.className = 'status-dot active';
            } else {
                _els.statusDot.className = 'status-dot';
            }

            // Elapsed time
            if (state.collectionStartTimestamp && state.isCollecting) {
                _els.elapsed.textContent = _formatDuration(Date.now() - state.collectionStartTimestamp);
            } else if (!state.isCollecting) {
                // Keep showing last elapsed time (don't reset)
            }

            // Mode-specific view
            if (state.isPdfMode) {
                _updatePdfView(state);
            } else {
                _updateKeywordView(state);
            }

            // Cooldown
            if (state.isCooldown && state.cooldownResumeTimestamp) {
                _showCooldown(state.cooldownResumeTimestamp);
            } else {
                _els.cooldownSection.style.display = 'none';
            }

            // Status text (throttled)
            _refreshStatusText();
        }

        function _updateKeywordView(state) {
            const current = state.successfullyCollected || 0;
            const total = state.keywordList?.length || 0;
            const pct = total > 0 ? Math.round((current / total) * 100) : 0;

            _els.progressText.innerHTML = `${current} <span>/ ${total}</span>`;
            _els.progressPct.textContent = `${pct}%`;
            _els.progressFill.style.width = `${pct}%`;

            _els.statCollected.textContent = current;
            _els.statTotalRows.textContent = state.totalProcessed || 0;
            _els.statFailed.textContent = state.failedKeywords?.length || 0;
            _els.statRetries.textContent = state.currentBatchRetryCount || 0;

            _els.repText.textContent = `${(state.currentRepetition || 0) + 1}/${state.REPETITION_COUNT || 1}`;
            _els.chatText.textContent = `${state.promptsInCurrentChat || 0}/${state.PROMPTS_PER_CHAT || 5}`;

            _els.repSection.style.display = '';
            _els.pdfSection.style.display = 'none';
        }

        function _updatePdfView(state) {
            const current = state.pdfCompletedFiles || 0;
            const total = state.pdfTotalFiles || 0;
            const pct = total > 0 ? Math.round((current / total) * 100) : 0;

            _els.progressText.innerHTML = `${current} <span>/ ${total}</span>`;
            _els.progressPct.textContent = `${pct}%`;
            _els.progressFill.style.width = `${pct}%`;

            _els.statCollected.textContent = current;
            _els.statTotalRows.textContent = total;
            _els.statFailed.textContent = state.failedKeywords?.length || 0;
            _els.statRetries.textContent = state.currentBatchRetryCount || 0;

            _els.pdfFilesText.textContent = `${state.pdfFileIndex || 0}/${total}`;

            const currentFile = state.pdfFilesData?.[state.pdfFileIndex];
            if (currentFile) {
                const name = currentFile.name || '';
                _els.pdfCurrentFile.textContent = name.length > 28 ? name.substring(0, 25) + '...' : name;
            } else {
                _els.pdfCurrentFile.textContent = '--';
            }

            _els.repSection.style.display = 'none';
            _els.pdfSection.style.display = '';
        }

        function _showCooldown(resumeTimestamp) {
            _els.cooldownSection.style.display = '';
            const remaining = Math.max(0, resumeTimestamp - Date.now());
            _els.cooldownTimer.textContent = _formatDuration(remaining);
        }

        async function _refreshStatusText() {
            if (Date.now() - _lastStatusRead < 2000) return;
            _lastStatusRead = Date.now();
            try {
                const { currentStatus } = await chrome.storage.local.get(['currentStatus']);
                if (currentStatus && currentStatus !== _lastStatus) {
                    _lastStatus = currentStatus;
                    _els.statusText.textContent = currentStatus;
                }
            } catch (e) { /* ignore */ }
        }

        // ===== Utility =====
        function _formatDuration(ms) {
            const totalSec = Math.floor(Math.abs(ms) / 1000);
            const h = Math.floor(totalSec / 3600);
            const m = Math.floor((totalSec % 3600) / 60);
            const s = totalSec % 60;
            if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }

        // ===== Public API =====
        const api = {
            show() {
                _userHidden = false;
                _showOverlay();
            },
            hide() {
                _userHidden = true;
                _hideOverlay();
            },
            onCollectionEnd() {
                // Keep overlay visible with idle status dot
                _els.statusDot.className = 'status-dot';
            },
            destroy() {
                if (_pollInterval) clearInterval(_pollInterval);
                _host?.remove();
                _host = null;
                _shadow = null;
                _els = {};
            }
        };

        // Initialize when DOM is ready
        if (document.body) {
            _init();
        } else {
            document.addEventListener('DOMContentLoaded', _init);
        }

        return api;
    })();

    console.log('[GeminiFloatingStats] Module initialized');
}
