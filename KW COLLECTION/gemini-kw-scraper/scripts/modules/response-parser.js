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
            const initialTableCount = document.querySelectorAll('table[data-path-to-node]').length;

            // CRITICAL: First wait for the response to START (loading indicator or new response)
            let responseStarted = false;
            const waitForStart = async () => {
                const maxWaitForStart = 10000; // 10 seconds to detect response start
                const startWait = Date.now();

                while (Date.now() - startWait < maxWaitForStart) {
                    // Check if loading started (stop button appeared)
                    const isLoading = window.GeminiSelectors.isLoading();
                    // Check if response count increased
                    const currentResponseCount = window.GeminiSelectors.getResponseCount();

                    if (isLoading || currentResponseCount > initialResponseCount) {
                        console.log('[GeminiParser] Response started (loading detected or new response)');
                        responseStarted = true;
                        return true;
                    }
                    await this._wait(200);
                }
                console.warn('[GeminiParser] Response start not detected within timeout');
                return false;
            };

            await waitForStart();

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

                    // First check if still loading - if so, don't check for table yet
                    const isCurrentlyLoading = window.GeminiSelectors.isLoading();
                    if (isCurrentlyLoading) {
                        // Still loading, reset stable count and wait
                        stableCount = 0;
                        return;
                    }

                    // PRIORITY: Check for NEW table (count increased from initial)
                    const currentTables = document.querySelectorAll('table[data-path-to-node]');
                    const latestTable = currentTables.length > initialTableCount
                        ? currentTables[currentTables.length - 1]
                        : null;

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
                        // No NEW table found yet, check for refusal or error
                        // (isCurrentlyLoading was already checked above and is false here)
                        const latestResponse = window.GeminiSelectors.getLatestResponse();
                        if (latestResponse) {
                            const elapsed = Date.now() - startTime;

                            // Check for stopped response immediately (can happen anytime)
                            if (this.isStoppedResponse(latestResponse)) {
                                cleanup();
                                console.log('[GeminiParser] Stopped response detected early');
                                resolve({ success: false, reason: 'STOPPED_RESPONSE', container: latestResponse });
                                return;
                            }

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

                                // Check for stopped response
                                if (this.isStoppedResponse(latestResponse)) {
                                    cleanup();
                                    console.log('[GeminiParser] Stopped response detected');
                                    resolve({ success: false, reason: 'STOPPED_RESPONSE', container: latestResponse });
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
                checkInterval = setInterval(() => {
                    checkCompletion.call(this);
                    // Smooth scroll to keep up with output generation
                    if (window.GeminiUI) {
                        window.GeminiUI.scrollToBottom();
                    }
                }, 500);

                // Only fail on timeout once Gemini has actually stopped generating.
                const scheduleTimeoutCheck = () => {
                    timeoutId = setTimeout(() => {
                        if (window.GeminiState.shouldStop) {
                            cleanup();
                            reject(new Error('Collection stopped by user'));
                            return;
                        }

                        if (window.GeminiSelectors.isLoading()) {
                            console.warn(`[GeminiParser] Response still generating after ${timeout}ms, extending wait...`);
                            scheduleTimeoutCheck();
                            return;
                        }

                        cleanup();
                        console.error('[GeminiParser] Response timeout');
                        reject(new Error('Response timeout after ' + timeout + 'ms'));
                    }, timeout);
                };

                scheduleTimeoutCheck();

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

        // Check if response was stopped/interrupted
        isStoppedResponse(container) {
            if (!container) return false;

            const text = (container.innerText || container.textContent || '').toLowerCase();
            const stoppedPatterns = [
                'you stopped this response',
                'response was stopped',
                'stopped generating'
            ];

            return stoppedPatterns.some(pattern => text.includes(pattern));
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
        },

        // Detect response format (table, paragraph, or markdown_code)
        detectResponseFormat(container) {
            if (!container) return null;

            // Check for table first
            const tables = container.querySelectorAll('table[data-path-to-node]');
            if (tables.length > 0) return 'table';

            // Check for markdown code block with XML-tagged content
            if (this._hasMarkdownCodeBlock(container)) return 'markdown_code';

            // Check for paragraph/structured text
            const text = (container.innerText || container.textContent || '').trim();
            if (text.length > 0) return 'paragraph';

            return null;
        },

        // Check if container has a code block with XML-tagged content
        _hasMarkdownCodeBlock(container) {
            if (!container) return false;

            const codeBlocks = container.querySelectorAll(
                'code-block code, pre code, .code-block code, .code-container code, code[data-test-id="code-content"]'
            );

            for (const block of codeBlocks) {
                const text = (block.textContent || '').trim();
                // Check for XML-like tags commonly used in hadith/Islamic text data
                if (text.length > 50 && /<(hadith|ch_title|section|note|page|section_preface)>/i.test(text)) {
                    return true;
                }
            }

            // Fallback: check markdown code fences in full text
            const fullText = (container.textContent || '').trim();
            const fenceRegex = /```[^\n]*\n([\s\S]*?)```/g;
            let match;
            while ((match = fenceRegex.exec(fullText)) !== null) {
                const blockText = (match[1] || '').trim();
                if (blockText.length > 50 && /<(hadith|ch_title|section|note|page|section_preface)>/i.test(blockText)) {
                    return true;
                }
            }

            return false;
        },

        // Validate format matches expected
        validateFormat(container, expectedFormat) {
            const detected = this.detectResponseFormat(container);

            if (expectedFormat === 'all') {
                return { valid: true, format: detected };
            }

            // For markdown_code, also accept if we detect it even when paragraph is detected
            if (expectedFormat === 'markdown_code') {
                const hasCodeBlock = this._hasMarkdownCodeBlock(container);
                return {
                    valid: hasCodeBlock,
                    expected: expectedFormat,
                    actual: detected,
                    format: hasCodeBlock ? 'markdown_code' : detected
                };
            }

            return {
                valid: (expectedFormat === detected),
                expected: expectedFormat,
                actual: detected,
                format: detected
            };
        },

        // Parse paragraph content preserving structure
        parseParagraph(container) {
            if (!container) return null;

            try {
                const result = {
                    type: 'paragraph',
                    rawText: '',
                    headings: [],
                    bulletPoints: [],
                    numberedLists: [],
                    paragraphs: []
                };

                // Get the response content container
                const contentEl = container.querySelector('[data-message-id]') || container;

                // Extract raw text with preserved newlines
                result.rawText = this._extractStructuredText(contentEl);

                // Parse headings (h1-h6)
                contentEl.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(h => {
                    result.headings.push({
                        level: parseInt(h.tagName.charAt(1)),
                        text: h.textContent.trim()
                    });
                });

                // Parse bullet points (ul > li)
                contentEl.querySelectorAll('ul > li').forEach(li => {
                    result.bulletPoints.push(li.textContent.trim());
                });

                // Parse numbered lists (ol > li)
                contentEl.querySelectorAll('ol > li').forEach((li, idx) => {
                    result.numberedLists.push({
                        number: idx + 1,
                        text: li.textContent.trim()
                    });
                });

                // Parse plain paragraphs
                contentEl.querySelectorAll('p').forEach(p => {
                    const text = p.textContent.trim();
                    if (text) result.paragraphs.push(text);
                });

                console.log(`[GeminiParser] Parsed paragraph: ${result.headings.length} headings, ${result.bulletPoints.length} bullets, ${result.numberedLists.length} numbered items`);

                return result;
            } catch (error) {
                console.error('[GeminiParser] Paragraph parsing error:', error);
                return null;
            }
        },

        // Parse XML-tagged markdown code blocks
        parseMarkdownCode(container, options = {}) {
            if (!container) return null;

            try {
                const quiet = !!options.quiet;
                const rawOnly = !!options.rawOnly;
                let codeText = '';

                // Try to find code block content from DOM elements
                const codeBlocks = container.querySelectorAll(
                    'code-block code, pre code, .code-block code, .code-container code, code[data-test-id="code-content"]'
                );

                // Detect any XML-like content — no hardcoded tags
                const _isXmlBlock = (text) => /<[a-zA-Z][a-zA-Z0-9_-]*[\s/>]/.test(text);

                for (const block of codeBlocks) {
                    const text = (block.textContent || '').trim();
                    if (text.length > 50 && _isXmlBlock(text)) {
                        codeText = text;
                        break;
                    }
                }

                // Fallback: extract from markdown code fences
                if (!codeText) {
                    const fullText = (container.textContent || '').trim();
                    const fenceRegex = /```[^\n]*\n([\s\S]*?)```/g;
                    let match;
                    while ((match = fenceRegex.exec(fullText)) !== null) {
                        const blockText = (match[1] || '').trim();
                        if (blockText.length > 50 && _isXmlBlock(blockText)) {
                            codeText = blockText;
                            break;
                        }
                    }
                }

                if (!codeText) {
                    if (!quiet) {
                        console.warn('[GeminiParser] No XML-tagged code block found');
                    }
                    return null;
                }

                const result = rawOnly
                    ? {
                        type: 'markdown_code',
                        rawText: codeText
                    }
                    : (() => {
                        const allTags = this._extractAllTagsDynamic(codeText);
                        return {
                            type: 'markdown_code',
                            rawText: codeText,
                            tags: allTags,
                            // backward-compat fields — populated from dynamic data if present
                            ch_title: allTags.ch_title?.[0] || '',
                            sections: allTags.section || [],
                            section_prefaces: allTags.section_preface || [],
                            pages: allTags.page || [],
                            hadiths: allTags.hadith || [],
                            notes: allTags.note || []
                        };
                    })();

                if (!quiet) {
                    if (rawOnly) {
                        console.log(`[GeminiParser] Captured markdown code: ${result.rawText.length} chars`);
                    } else {
                        console.log(
                            `[GeminiParser] Parsed markdown code: ch_title="${result.ch_title}", `
                            + `${result.hadiths.length} hadiths, ${result.sections.length} sections, `
                            + `${result.notes.length} notes, ${result.pages.length} pages`
                        );
                    }
                }

                return result;
            } catch (error) {
                if (!options?.quiet) {
                    console.error('[GeminiParser] Markdown code parsing error:', error);
                }
                return null;
            }
        },

        // Extract single tag content
        _extractTag(text, tagName) {
            const regex = new RegExp(`<${tagName}>\\s*([\\s\\S]*?)\\s*</${tagName}>`, 'i');
            const match = text.match(regex);
            return match ? match[1].trim() : '';
        },

        // Extract all occurrences of a tag
        _extractAllTags(text, tagName) {
            const regex = new RegExp(`<${tagName}>\\s*([\\s\\S]*?)\\s*</${tagName}>`, 'gi');
            const results = [];
            let match;
            while ((match = regex.exec(text)) !== null) {
                results.push(match[1].trim());
            }
            return results;
        },

        // Dynamically extract all unique tags and their content from XML text
        _extractAllTagsDynamic(text) {
            const result = {};
            const tagNameRegex = /<([a-zA-Z][a-zA-Z0-9_-]*)[\s>]/g;
            let match;
            const seen = new Set();
            while ((match = tagNameRegex.exec(text)) !== null) {
                seen.add(match[1].toLowerCase());
            }
            seen.forEach(tagName => {
                result[tagName] = this._extractAllTags(text, tagName);
            });
            return result;
        },

        // Helper: extract text preserving structure
        _extractStructuredText(element) {
            let text = '';
            const walk = (node) => {
                if (node.nodeType === Node.TEXT_NODE) {
                    text += node.textContent;
                } else if (node.nodeType === Node.ELEMENT_NODE) {
                    const tag = node.tagName.toLowerCase();
                    if (['br', 'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) {
                        text += '\n';
                    }
                    node.childNodes.forEach(child => walk(child));
                    if (['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) {
                        text += '\n';
                    }
                }
            };
            walk(element);
            return text.replace(/\n{3,}/g, '\n\n').trim();
        },

        _buildMarkdownCodeSignature(parsedMarkdownCode) {
            const rawText = String(parsedMarkdownCode?.rawText || '').trim();
            if (!rawText) return '';
            return `${rawText.length}:${rawText.slice(0, 120)}:${rawText.slice(-120)}`;
        },

        _buildPdfMarkdownSuccess(parsedMarkdownCode, container) {
            return {
                success: true,
                format: 'markdown_code',
                markdownCode: parsedMarkdownCode,
                rawText: parsedMarkdownCode?.rawText || '',
                container
            };
        },

        _extractBalancedJsonCandidates(text) {
            const source = String(text || '').trim();
            if (!source) return [];

            const candidates = [];
            const openers = new Set(['{', '[']);
            const matchingOpeners = {
                '}': '{',
                ']': '['
            };

            for (let i = 0; i < source.length; i++) {
                const startChar = source[i];
                if (!openers.has(startChar)) continue;

                const stack = [startChar];
                let inString = false;
                let escaped = false;
                let foundCandidate = false;

                for (let j = i + 1; j < source.length; j++) {
                    const current = source[j];

                    if (inString) {
                        if (escaped) {
                            escaped = false;
                            continue;
                        }
                        if (current === '\\') {
                            escaped = true;
                            continue;
                        }
                        if (current === '"') {
                            inString = false;
                        }
                        continue;
                    }

                    if (current === '"') {
                        inString = true;
                        continue;
                    }

                    if (openers.has(current)) {
                        stack.push(current);
                        continue;
                    }

                    if (current === '}' || current === ']') {
                        const expectedOpener = matchingOpeners[current];
                        if (stack.length === 0 || stack[stack.length - 1] !== expectedOpener) {
                            break;
                        }

                        stack.pop();
                        if (stack.length === 0) {
                            candidates.push(source.slice(i, j + 1));
                            i = j;
                            foundCandidate = true;
                            break;
                        }
                    }
                }

                if (!foundCandidate) {
                    continue;
                }
            }

            return candidates;
        },

        // Extract all JSON blocks from Gemini response code blocks
        extractAllJsonFromResponse(container) {
            if (!container) {
                container = window.GeminiSelectors.getLatestResponse();
            }
            if (!container) return [];

            const results = [];
            const seenRaw = new Set();

            const addParsed = (rawText, parsed) => {
                if (!rawText || !parsed || typeof parsed !== 'object') return;
                const normalized = rawText.trim();
                if (!normalized || seenRaw.has(normalized)) return;
                seenRaw.add(normalized);
                results.push({ raw: normalized, parsed });
            };

            const tryParseJsonText = (text) => {
                const cleaned = String(text || '')
                    .replace(/\u200b/g, '')
                    .trim()
                    .replace(/^(json|javascript|js)\s*\n/i, '');
                if (!cleaned) return null;
                try {
                    return { raw: cleaned, parsed: JSON.parse(cleaned) };
                } catch (e) {
                    const jsonMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
                    if (jsonMatch) {
                        try {
                            return { raw: jsonMatch[0], parsed: JSON.parse(jsonMatch[0]) };
                        } catch (e2) { /* not valid */ }
                    }
                }
                return null;
            };

            const collectJsonFromText = (text) => {
                const cleaned = String(text || '').trim();
                if (!cleaned) return;

                const directParsed = tryParseJsonText(cleaned);
                if (directParsed && directParsed.parsed && typeof directParsed.parsed === 'object') {
                    addParsed(directParsed.raw, directParsed.parsed);
                }

                const balancedCandidates = this._extractBalancedJsonCandidates(cleaned);
                for (const candidate of balancedCandidates) {
                    const parsedResult = tryParseJsonText(candidate);
                    if (parsedResult && parsedResult.parsed && typeof parsedResult.parsed === 'object') {
                        addParsed(parsedResult.raw, parsedResult.parsed);
                    }
                }
            };

            // Gemini wraps code in <code-block> or <pre><code> elements
            const codeBlocks = container.querySelectorAll(
                'code-block code, pre code, .code-block code, .code-container code, code[data-test-id="code-content"]'
            );

            for (const block of codeBlocks) {
                const text = (block.textContent || '').trim();
                if (!text) continue;

                collectJsonFromText(text);
            }

            // Fallback: parse markdown code fences in full response text (supports multiple blocks)
            const fullText = (container.textContent || '').trim();
            const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
            let match;
            while ((match = fenceRegex.exec(fullText)) !== null) {
                const blockText = (match[1] || '').trim();
                collectJsonFromText(blockText);
            }

            // Fallback for responses where Gemini renders JSON directly inside markdown headings
            // or other wrapper text without code fences.
            if (results.length === 0) {
                collectJsonFromText(this.getResponseText(container));
                collectJsonFromText(container.textContent || '');
            }

            return results;
        },

        // Backward-compatible helper: returns first JSON block if available
        extractJsonFromResponse(container) {
            const all = this.extractAllJsonFromResponse(container);
            return all.length > 0 ? all[0] : null;
        },

        // Validate hadith JSON structure
        validateHadithJson(data) {
            const errors = [];
            const warnings = [];

            if (!data || typeof data !== 'object') {
                return { valid: false, errors: ['Response is not a valid JSON object'], warnings: [], hadithCount: 0, chapterCount: 0, sectionCount: 0 };
            }

            const requiredTopKeys = ['chapters', 'sections', 'hadiths'];
            for (const key of requiredTopKeys) {
                if (!Array.isArray(data[key])) {
                    errors.push(`Missing or invalid top-level array: "${key}"`);
                }
            }

            const hadiths = data.hadiths || [];
            const requiredHadithKeys = [
                'hadith_id', 'display_number', 'chapter_id', 'section_id',
                'narrator', 'content', 'ar', 'note', 'grade',
                'tahkik', 'takhrij', 'fikh'
            ];

            if (hadiths.length > 0) {
                const firstHadith = hadiths[0];
                for (const key of requiredHadithKeys) {
                    if (!(key in firstHadith)) {
                        warnings.push(`Hadith missing key: "${key}"`);
                    }
                }
                const arrayFields = ['tahkik', 'takhrij', 'fikh'];
                for (const field of arrayFields) {
                    if (firstHadith[field] !== undefined && !Array.isArray(firstHadith[field])) {
                        warnings.push(`Hadith field "${field}" should be an array`);
                    }
                }
            }

            return {
                valid: errors.length === 0,
                errors,
                warnings,
                hadithCount: hadiths.length,
                chapterCount: (data.chapters || []).length,
                sectionCount: (data.sections || []).length
            };
        },

        // Get the latest visible send button in the composer area
        _getLatestVisibleSendButton() {
            const buttons = Array.from(document.querySelectorAll('button.send-button, button[data-test-id="send-button"]'));
            if (buttons.length === 0) return null;

            const visibleButtons = buttons.filter((btn) => {
                if (!btn || !btn.isConnected) return false;
                const style = window.getComputedStyle(btn);
                if (style.display === 'none' || style.visibility === 'hidden') return false;

                const opacity = parseFloat(style.opacity || '1');
                if (!Number.isNaN(opacity) && opacity <= 0.1) return false;

                const rect = btn.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return false;
                return rect.bottom > 0 && rect.top < window.innerHeight;
            });

            if (visibleButtons.length === 0) return null;

            // Use the lowest visible button because Gemini composer is anchored at the bottom.
            visibleButtons.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
            return visibleButtons[visibleButtons.length - 1];
        },

        // Check if send button is enabled (ready to send, not stop state)
        isSendButtonEnabled() {
            const sendButton = this._getLatestVisibleSendButton();
            if (!sendButton) return false;

            const ariaLabel = (sendButton.getAttribute('aria-label') || '').toLowerCase();
            const isStopButton = sendButton.classList.contains('stop') || ariaLabel.includes('stop');
            if (isStopButton) return false;

            const sendContainer = sendButton.closest('.send-button-container');
            const containerDisabled = sendContainer?.classList.contains('disabled') || false;
            const buttonDisabled = sendButton.disabled || sendButton.getAttribute('aria-disabled') === 'true';

            return !containerDisabled && !buttonDisabled;
        },

        // Build a compact signature for comparing JSON stability across polls
        _buildJsonSignature(jsonResults) {
            if (!Array.isArray(jsonResults) || jsonResults.length === 0) return '';
            return jsonResults.map((item) => {
                const raw = String(item?.raw || '').trim();
                return `${raw.length}:${raw.slice(0, 120)}:${raw.slice(-120)}`;
            }).join('|');
        },

        _buildResponseTextSignature(container) {
            const text = this.getResponseText(container);
            if (!text) return '';
            return `${text.length}:${text.slice(0, 120)}:${text.slice(-120)}`;
        },

        // Convert parsed JSON results into the PDF success payload format
        _buildPdfJsonSuccess(jsonResults, container) {
            const jsonBlocks = jsonResults.map((item, index) => ({
                index: index + 1,
                rawJson: item.raw,
                json: item.parsed,
                validation: this.validateHadithJson(item.parsed)
            }));

            // Keep legacy fields for existing callers
            const first = jsonBlocks[0];
            return {
                success: true,
                format: 'json',
                jsonBlocks,
                json: first.json,
                rawJson: first.rawJson,
                validation: first.validation,
                container: container
            };
        },

        // Wait for response for PDF mode (JSON or XML-tagged markdown code)
        async waitForPdfResponse(timeout = 180000) {
            console.log('[GeminiParser] Waiting for PDF structured response...');
            const startTime = Date.now();
            const initialResponseCount = window.GeminiSelectors.getResponseCount();
            const initialResponseSignature = this._buildResponseTextSignature(window.GeminiSelectors.getLatestResponse());
            const statusLogIntervalMs = 15000;

            // Wait for response to start (send button becomes disabled)
            let started = false;
            let sawFreshResponse = false;
            let lastStatusLogAt = startTime;
            while (!started) {
                if (window.GeminiState.shouldStop) throw new Error('Collection stopped');
                const currentCount = window.GeminiSelectors.getResponseCount();
                const sendEnabled = this.isSendButtonEnabled();
                const isLoading = window.GeminiSelectors.isLoading();
                const responseSignature = this._buildResponseTextSignature(window.GeminiSelectors.getLatestResponse());
                const hasFreshResponseContent =
                    currentCount > initialResponseCount
                    || (!!responseSignature && responseSignature !== initialResponseSignature);

                // Response started if: loading indicator, new response, or send button disabled
                if (hasFreshResponseContent) {
                    sawFreshResponse = true;
                }
                if (isLoading || currentCount > initialResponseCount || !sendEnabled || hasFreshResponseContent) {
                    started = true;
                    console.log('[GeminiParser] Response started (send button disabled, loading, or visible output detected)');
                    break;
                }

                if (Date.now() - lastStatusLogAt >= statusLogIntervalMs) {
                    console.log(`[GeminiParser] Still waiting for PDF response to start (${Math.floor((Date.now() - startTime) / 1000)}s elapsed)`);
                    lastStatusLogAt = Date.now();
                }
                await this._wait(300);
            }

            let lastJsonSignature = '';
            let stableJsonChecks = 0;
            let lastMarkdownSignature = '';
            let stableMarkdownChecks = 0;
            let completionCandidateSince = null;
            let legacyTimeoutLogged = false;

            // Wait for response to complete and structured output to stabilize
            while (true) {
                if (window.GeminiState.shouldStop) throw new Error('Collection stopped');

                const elapsed = Date.now() - startTime;
                const currentCount = window.GeminiSelectors.getResponseCount();
                const sendEnabled = this.isSendButtonEnabled();
                const isLoading = window.GeminiSelectors.isLoading();
                const container = window.GeminiSelectors.getLatestResponse();
                const responseSignature = this._buildResponseTextSignature(container);
                const hasFreshResponseContent =
                    currentCount > initialResponseCount
                    || (!!responseSignature && responseSignature !== initialResponseSignature);
                const responseTextLength = this.getResponseText(container).length;
                const jsonResults = this.extractAllJsonFromResponse(container);
                const parsedMarkdownCode = jsonResults.length === 0
                    ? this.parseMarkdownCode(container, { quiet: true, rawOnly: true })
                    : null;

                if (hasFreshResponseContent) {
                    sawFreshResponse = true;
                    started = true;
                }

                // Primary success path: JSON exists and content is stable across polls.
                // This avoids getting stuck if Gemini keeps stale loading indicators in DOM.
                if (jsonResults.length > 0 && hasFreshResponseContent) {
                    const signature = this._buildJsonSignature(jsonResults);
                    if (signature && signature === lastJsonSignature) {
                        stableJsonChecks++;
                    } else {
                        lastJsonSignature = signature;
                        stableJsonChecks = 0;
                    }

                    if (stableJsonChecks >= 2 || (!isLoading && stableJsonChecks >= 1) || (!isLoading && sendEnabled)) {
                        console.log(`[GeminiParser] Response complete with JSON (${jsonResults.length} block(s))`);
                        return this._buildPdfJsonSuccess(jsonResults, container);
                    }

                    completionCandidateSince = null;
                    if (window.GeminiUI) window.GeminiUI.scrollToBottom();
                    await this._wait(500);
                    continue;
                }

                // Secondary success path: XML-tagged markdown code block exists and is stable.
                if (parsedMarkdownCode?.rawText && hasFreshResponseContent) {
                    const signature = this._buildMarkdownCodeSignature(parsedMarkdownCode);
                    if (signature && signature === lastMarkdownSignature) {
                        stableMarkdownChecks++;
                    } else {
                        lastMarkdownSignature = signature;
                        stableMarkdownChecks = 0;
                    }

                    if (stableMarkdownChecks >= 2 || (!isLoading && stableMarkdownChecks >= 1) || (!isLoading && sendEnabled)) {
                        console.log('[GeminiParser] Response complete with markdown code');
                        return this._buildPdfMarkdownSuccess(parsedMarkdownCode, container);
                    }

                    completionCandidateSince = null;
                    if (window.GeminiUI) window.GeminiUI.scrollToBottom();
                    await this._wait(500);
                    continue;
                }

                // If Gemini appears finished and still no JSON, wait a short grace period
                // so we don't fail on transient rendering delays.
                if ((started || sawFreshResponse) && !isLoading) {
                    if (!completionCandidateSince) {
                        console.log('[GeminiParser] PDF response appears finished, verifying structured output...');
                        completionCandidateSince = Date.now();
                    }

                    if (Date.now() - completionCandidateSince >= 2500) {
                        if (this.isStoppedResponse(container)) {
                            return { success: false, reason: 'STOPPED_RESPONSE', container: container };
                        }
                        if (this.isRefusalResponse(container)) {
                            return { success: false, reason: 'AI_REFUSAL', container: container };
                        }
                        if (this.isErrorResponse(container)) {
                            return { success: false, reason: 'ERROR_RESPONSE', container: container };
                        }
                        console.warn('[GeminiParser] Response finished without detectable structured output');
                        return { success: false, reason: 'NO_STRUCTURED_OUTPUT', container: container };
                    }
                } else {
                    completionCandidateSince = null;
                }

                if (!legacyTimeoutLogged && elapsed >= timeout) {
                    console.warn(`[GeminiParser] Legacy PDF timeout (${timeout}ms) reached, but output is still generating. Continuing to wait...`);
                    legacyTimeoutLogged = true;
                }

                if (Date.now() - lastStatusLogAt >= statusLogIntervalMs) {
                    console.log(
                        `[GeminiParser] Still waiting for PDF structured output: elapsed=${Math.floor(elapsed / 1000)}s, `
                        + `loading=${isLoading}, sendEnabled=${sendEnabled}, responses=${currentCount}, `
                        + `visibleChars=${responseTextLength}, jsonBlocks=${jsonResults.length}, `
                        + `markdownCode=${!!parsedMarkdownCode?.rawText}`
                    );
                    lastStatusLogAt = Date.now();
                }

                if (window.GeminiUI) window.GeminiUI.scrollToBottom();
                await this._wait(500);
            }
        }
    };

    console.log('[GeminiParser] Parser module initialized');
}
