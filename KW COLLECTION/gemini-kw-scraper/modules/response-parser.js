// Gemini KW Scraper - Response Parser Module
// Handles response detection, waiting, and table parsing

if (typeof window.GeminiParser === 'undefined') {
    window.GeminiParser = {
        // Simple wait for any response to complete (for system prompt)
        async waitForAnyResponse(timeout = 60000) {
            console.log('[GeminiParser] Waiting for any response...');
            const startTime = Date.now();

            // First, wait a bit for response to start
            await this._wait(3000);

            // Then wait until no loading indicators
            while (Date.now() - startTime < timeout) {
                if (window.GeminiState.shouldStop) {
                    throw new Error('Collection stopped');
                }

                const isLoading = window.GeminiSelectors.isLoading();

                if (!isLoading) {
                    // Wait a bit more to make sure it's stable
                    await this._wait(2000);

                    // Check again
                    if (!window.GeminiSelectors.isLoading()) {
                        console.log('[GeminiParser] Response complete');
                        return { success: true };
                    }
                }

                await this._wait(1000);
            }

            console.log('[GeminiParser] Response wait timeout, continuing anyway');
            return { success: true }; // Continue even on timeout
        },

        // Helper wait function
        _wait(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        },

        // Wait for Gemini to finish responding with table
        async waitForResponse(timeout = 180000) {
            console.log('[GeminiParser] Waiting for table response...');
            const startTime = Date.now();
            const initialResponseCount = window.GeminiSelectors.getResponseCount();

            return new Promise((resolve, reject) => {
                let checkInterval;
                let timeoutId;
                let lastTableHash = null;
                let stableCount = 0;

                const cleanup = () => {
                    if (checkInterval) clearInterval(checkInterval);
                    if (timeoutId) clearTimeout(timeoutId);
                };

                const checkCompletion = () => {
                    // Check if collection was stopped
                    if (window.GeminiState.shouldStop) {
                        cleanup();
                        reject(new Error('Collection stopped by user'));
                        return;
                    }

                    // PRIORITY: Check for table first (most reliable indicator)
                    // This is crucial for first response where response count may not change
                    const latestTable = window.GeminiSelectors.findLatestTable();

                    if (latestTable) {
                        const currentHash = this.getTableHash(latestTable);

                        if (currentHash === lastTableHash) {
                            stableCount++;
                            // Table has been stable for 3 checks (1.5 seconds)
                            if (stableCount >= 3) {
                                cleanup();
                                console.log('[GeminiParser] Response complete with table');
                                resolve({
                                    success: true,
                                    table: latestTable,
                                    container: window.GeminiSelectors.getLatestResponse()
                                });
                                return;
                            }
                        } else {
                            lastTableHash = currentHash;
                            stableCount = 0;
                        }
                    } else {
                        // No table found yet, check for refusal or error
                        const isLoading = window.GeminiSelectors.isLoading();
                        const latestResponse = window.GeminiSelectors.getLatestResponse();
                        if (latestResponse && !isLoading) {
                            const elapsed = Date.now() - startTime;

                            // After 30 seconds without table, check for refusal
                            if (elapsed > 30000) {
                                if (this.isRefusalResponse(latestResponse)) {
                                    cleanup();
                                    console.log('[GeminiParser] AI refusal detected');
                                    resolve({ success: false, reason: 'AI_REFUSAL', container: latestResponse });
                                    return;
                                }

                                // Check for error response
                                if (this.isErrorResponse(latestResponse)) {
                                    cleanup();
                                    console.log('[GeminiParser] Error response detected');
                                    resolve({ success: false, reason: 'ERROR_RESPONSE', container: latestResponse });
                                    return;
                                }

                                // After 60 seconds, assume no table will come
                                if (elapsed > 60000) {
                                    cleanup();
                                    console.log('[GeminiParser] No table found in response');
                                    resolve({ success: false, reason: 'NO_TABLE', container: latestResponse });
                                    return;
                                }
                            }
                        }
                    }
                };

                // Check every 500ms
                checkInterval = setInterval(() => checkCompletion.call(this), 500);

                // Timeout handler
                timeoutId = setTimeout(() => {
                    cleanup();
                    console.error('[GeminiParser] Response timeout');
                    reject(new Error('Response timeout after ' + timeout + 'ms'));
                }, timeout);

                // Initial check
                checkCompletion.call(this);
            });
        },

        // Check for AI refusal patterns
        isRefusalResponse(container) {
            if (!container) return false;

            const text = (container.innerText || container.textContent || '').toLowerCase();
            const refusalPatterns = [
                'cannot generate',
                'unable to provide',
                'i cannot create',
                'not able to generate',
                'i\'m not able to',
                'i can\'t help with',
                'i cannot assist',
                'against my guidelines'
            ];

            return refusalPatterns.some(pattern => text.includes(pattern));
        },

        // Check for error response
        isErrorResponse(container) {
            if (!container) return false;

            const text = (container.innerText || container.textContent || '').toLowerCase();
            const errorPatterns = [
                'something went wrong',
                'error occurred',
                'try again later',
                'couldn\'t process',
                'failed to generate'
            ];

            return errorPatterns.some(pattern => text.includes(pattern));
        },

        // Parse table element into structured data
        parseTable(tableEl) {
            try {
                if (!tableEl) {
                    console.warn('[GeminiParser] No table element provided');
                    return null;
                }

                const thead = tableEl.querySelector('thead');
                const tbody = tableEl.querySelector('tbody');

                if (!tbody) {
                    console.warn('[GeminiParser] Table missing tbody');
                    return null;
                }

                // Extract headers
                let headers = [];
                if (thead) {
                    const headerCells = thead.querySelectorAll('tr td, tr th');
                    headers = Array.from(headerCells).map(cell => {
                        const span = cell.querySelector('span[data-path-to-node]');
                        return (span?.textContent || cell.textContent || '').trim();
                    });
                }

                // If no headers found in thead, try first row of tbody
                if (headers.length === 0) {
                    const firstRow = tbody.querySelector('tr');
                    if (firstRow) {
                        const cells = firstRow.querySelectorAll('td, th');
                        headers = Array.from(cells).map(cell => {
                            const span = cell.querySelector('span[data-path-to-node]');
                            return (span?.textContent || cell.textContent || '').trim();
                        });
                    }
                }

                console.log('[GeminiParser] Found headers:', headers);

                // Extract data rows
                const rows = [];
                const bodyRows = tbody.querySelectorAll('tr');

                // Skip first row if it was used as headers
                const startIndex = (!thead && headers.length > 0) ? 1 : 0;

                for (let i = startIndex; i < bodyRows.length; i++) {
                    const row = bodyRows[i];
                    const cells = row.querySelectorAll('td, th');
                    const rowData = {};

                    cells.forEach((cell, index) => {
                        const span = cell.querySelector('span[data-path-to-node]');
                        const value = (span?.textContent || cell.textContent || '').trim();

                        // Store by column index
                        rowData[`col${index + 1}`] = value;

                        // Also store by header name if available
                        if (headers[index]) {
                            rowData[headers[index]] = value;
                        }
                    });

                    // Only add non-empty rows
                    if (Object.values(rowData).some(v => v && v.length > 0)) {
                        rows.push(rowData);
                    }
                }

                console.log(`[GeminiParser] Parsed ${rows.length} rows from ${headers.length} columns`);

                return {
                    headers,
                    rows,
                    columnCount: headers.length || (rows[0] ? Object.keys(rows[0]).filter(k => k.startsWith('col')).length : 0)
                };
            } catch (error) {
                console.error('[GeminiParser] Table parsing error:', error);
                return null;
            }
        },

        // Generate a hash of table content for duplicate detection
        getTableHash(tableEl) {
            if (!tableEl) return null;
            const text = (tableEl.innerText || tableEl.textContent || '').trim();
            // Simple hash: first 500 chars + length
            return text.substring(0, 500) + ':' + text.length;
        },

        // Get plain text from latest response
        getResponseText(container) {
            if (!container) {
                container = window.GeminiSelectors.getLatestResponse();
            }
            if (!container) return '';
            return (container.innerText || container.textContent || '').trim();
        },

        // Check if response contains a table
        hasTable(container) {
            if (!container) {
                container = window.GeminiSelectors.getLatestResponse();
            }
            if (!container) return false;

            const tables = container.querySelectorAll('table-block table, .table-block table');
            return tables.length > 0;
        }
    };

    console.log('[GeminiParser] Parser module initialized');
}
