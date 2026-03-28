// Gemini KW Scraper - Selectors Module
// DOM element finders with fallback strategies

if (typeof window.GeminiSelectors === 'undefined') {
    window.GeminiSelectors = {
        // Input textarea selectors (contenteditable rich-textarea)
        INPUT_SELECTORS: [
            'rich-textarea .ql-editor[contenteditable="true"]',
            'div.ql-editor[contenteditable="true"]',
            'div[role="textbox"][aria-label="Enter a prompt here"]',
            'div[role="textbox"][aria-label*="prompt"]',
            '.text-input-field_textarea .ql-editor'
        ],

        // Submit/Send button selectors (order matters - most specific first)
        // IMPORTANT: Exclude .stop class - the send button becomes stop button during generation
        SUBMIT_SELECTORS: [
            'button.send-button.submit:not(.stop)[aria-label="Send message"]',
            'button.send-button.submit:not(.stop)',
            'button.send-button:not(.stop)[aria-label="Send message"]',
            'button[aria-label="Send message"]:not(.stop)',
            'button.send-button:not(.stop)',
            'button[data-test-id="send-button"]:not(.stop)'
        ],

        // Table output selectors (ordered by reliability)
        TABLE_SELECTORS: [
            'table[data-path-to-node]',  // Most reliable - Gemini tables always have this attribute
            'table-block table',
            '.table-block table',
            '.table-content table'
        ],

        // Table cell selectors
        TABLE_CELL_SELECTORS: [
            'td span[data-path-to-node]',
            'td span',
            'td'
        ],

        // Response container selectors
        RESPONSE_SELECTORS: [
            'message-content.model-response-text',
            '.model-response-text',
            '.response-container-content',
            '[data-message-author-role="model"]'
        ],

        // Loading/thinking indicators
        LOADING_SELECTORS: [
            '.loading-indicator',
            '.thinking-indicator',
            '.loading-dots',
            '[aria-label="Loading"]',
            '[aria-label*="loading"]',
            '.loading-spinner',
            '.response-streaming',
            '.streaming',
            '[data-test-id="loading"]',
            '.animate-pulse',
            '.typing-indicator'
        ],

        // Avatar/completion indicators (for detecting response complete)
        AVATAR_SELECTORS: {
            // The avatar container
            container: '.bard-avatar, bard-avatar',
            // Animation status attribute (completed = done)
            animationStatus: '[data-test-lottie-animation-status]',
            // Spinner that's visible during loading
            spinner: '.avatar_spinner_animation'
        },

        // New chat button selectors
        NEW_CHAT_SELECTORS: [
            'a[href="/app"]',
            'button[aria-label="New chat"]',
            'button[data-test-id="new-chat-button"]',
            '.new-chat-button'
        ],

        // Mode selector (Fast/Thinking) selectors
        MODE_SELECTORS: {
            // The dropdown button that shows current mode
            modeButton: 'button.input-area-switch',
            // Menu overlay containers used by the current Material menu
            menuContainer: '.mat-mdc-menu-content, .mat-mdc-menu-panel, .cdk-overlay-pane .mat-mdc-menu-panel',
            // Generic menu option selector across old/new Gemini variants
            menuOptions: 'button[role="menuitemradio"][data-test-id^="bard-mode-option-"], button[role="menuitem"][data-test-id^="bard-mode-option-"], button.bard-mode-list-button[data-test-id^="bard-mode-option-"]',
            // Menu options by data-test-id
            fastOption: 'button[data-test-id="bard-mode-option-fast"]',
            // Gemini UI uses different IDs across variants; support both
            thinkingOption: 'button[data-test-id="bard-mode-option-thinkingwith3pro"], button[data-test-id="bard-mode-option-thinking"]',
            proOption: 'button[data-test-id="bard-mode-option-pro"]'
        },

        // Find input element with timeout
        async findInput(timeout = 5000) {
            const startTime = Date.now();

            while (Date.now() - startTime < timeout) {
                for (const selector of this.INPUT_SELECTORS) {
                    const el = document.querySelector(selector);
                    if (el && el.isConnected) {
                        return el;
                    }
                }
                await this._wait(200);
            }

            console.warn('[GeminiSelectors] Input not found after timeout');
            return null;
        },

        // Find submit button (explicitly excludes stop button)
        async findSubmitButton(timeout = 3000) {
            const startTime = Date.now();

            while (Date.now() - startTime < timeout) {
                for (const selector of this.SUBMIT_SELECTORS) {
                    const el = document.querySelector(selector);
                    if (el && el.isConnected && !el.disabled) {
                        // Double-check it's not a stop button (class or aria-label)
                        if (el.classList.contains('stop')) {
                            continue; // Skip - this is the stop button
                        }
                        const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
                        if (ariaLabel.includes('stop')) {
                            continue; // Skip stop buttons
                        }
                        return el;
                    }
                }
                await this._wait(200);
            }

            return null;
        },

        // Find all tables in the latest response
        findTables() {
            const responses = document.querySelectorAll(this.RESPONSE_SELECTORS[0]);
            if (responses.length === 0) {
                // Try fallback selectors
                for (const selector of this.RESPONSE_SELECTORS.slice(1)) {
                    const resp = document.querySelectorAll(selector);
                    if (resp.length > 0) {
                        const lastResponse = resp[resp.length - 1];
                        return this._findTablesInContainer(lastResponse);
                    }
                }
                return [];
            }

            const lastResponse = responses[responses.length - 1];
            return this._findTablesInContainer(lastResponse);
        },

        // Find tables within a container
        _findTablesInContainer(container) {
            for (const selector of this.TABLE_SELECTORS) {
                const tables = container.querySelectorAll(selector);
                if (tables.length > 0) {
                    return Array.from(tables);
                }
            }
            return [];
        },

        // Find the latest table
        findLatestTable() {
            // PRIORITY 1: Global search for tables with data-path-to-node (most reliable)
            // This is crucial for first response where response container might not be ready
            const geminiTables = document.querySelectorAll('table[data-path-to-node]');
            if (geminiTables.length > 0) {
                return geminiTables[geminiTables.length - 1];
            }

            // PRIORITY 2: Try finding tables in response containers
            const tables = this.findTables();
            if (tables.length > 0) {
                return tables[tables.length - 1];
            }

            // PRIORITY 3: Fallback global search with other selectors
            for (const selector of this.TABLE_SELECTORS.slice(1)) {
                const globalTables = document.querySelectorAll(selector);
                if (globalTables.length > 0) {
                    return globalTables[globalTables.length - 1];
                }
            }

            return null;
        },

        // Check if page is still loading/thinking
        isLoading() {
            // PRIMARY CHECK: If we already have a table in the latest response, we're DONE
            // This is the most reliable indicator - table exists = response ready
            const latestTable = this.findLatestTable();
            if (latestTable) {
                // Table exists - response is ready, don't check anything else
                return false;
            }

            // No table yet - check if Gemini is still generating

            // Check for "Stop" button presence (means Gemini is generating)
            // The send button transforms to stop button with .stop class during generation
            const stopButtons = document.querySelectorAll(
                'button.send-button.stop, button.send-button[aria-label="Stop response"], button.send-button[aria-label*="Stop"]'
            );
            for (const stopBtn of stopButtons) {
                if (this._isElementVisible(stopBtn)) {
                    console.log('[GeminiSelectors] Stop button visible, still loading');
                    return true;
                }
            }

            // Check if send button exists and is NOT the stop button (means ready to send)
            // If we can't find a non-stop send button, Gemini might still be processing
            const sendButtons = document.querySelectorAll(
                'button.send-button:not(.stop)[aria-label="Send message"], button.send-button:not(.stop), button[data-test-id="send-button"]:not(.stop)'
            );
            const hasVisibleSendBtn = Array.from(sendButtons).some(btn => this._isElementVisible(btn));

            if (!hasVisibleSendBtn) {
                // No send button available - check if stop button exists (means generating)
                const hasVisibleStopBtn = Array.from(document.querySelectorAll('button.send-button.stop'))
                    .some(btn => this._isElementVisible(btn));
                if (hasVisibleStopBtn) {
                    console.log('[GeminiSelectors] No send button (stop button active), still loading');
                    return true;
                }
            }

            // Check the LAST avatar spinner visibility only
            const avatarSpinners = document.querySelectorAll(this.AVATAR_SELECTORS.spinner);
            if (avatarSpinners.length > 0) {
                const lastSpinner = avatarSpinners[avatarSpinners.length - 1];
                const style = window.getComputedStyle(lastSpinner);
                const opacity = parseFloat(style.opacity);
                const isHidden = style.visibility === 'hidden' || style.display === 'none';
                const isVisible = opacity > 0.1 && !isHidden;

                if (isVisible) {
                    console.log('[GeminiSelectors] Last avatar spinner visible, still loading');
                    return true;
                }
            }

            // Check for .thinking class on the LAST bard-avatar only
            const allAvatars = document.querySelectorAll('.bard-avatar');
            if (allAvatars.length > 0) {
                const lastAvatar = allAvatars[allAvatars.length - 1];
                if (lastAvatar.classList.contains('thinking')) {
                    console.log('[GeminiSelectors] Last avatar has .thinking class, still loading');
                    return true;
                }
            }

            return false;
        },

        // Check if response is complete using avatar state
        isResponseComplete() {
            // Check lottie animation status - "completed" means done
            const lottieAnimation = document.querySelector(this.AVATAR_SELECTORS.animationStatus);
            if (lottieAnimation) {
                const status = lottieAnimation.getAttribute('data-test-lottie-animation-status');
                if (status === 'completed') {
                    // Also verify spinner is hidden
                    const spinner = document.querySelector(this.AVATAR_SELECTORS.spinner);
                    if (spinner) {
                        const style = window.getComputedStyle(spinner);
                        return style.opacity === '0' || style.visibility === 'hidden';
                    }
                    return true;
                }
            }
            return false;
        },

        // Find new chat button
        async findNewChatButton(timeout = 3000) {
            const startTime = Date.now();

            while (Date.now() - startTime < timeout) {
                for (const selector of this.NEW_CHAT_SELECTORS) {
                    const el = document.querySelector(selector);
                    if (el && el.isConnected) {
                        return el;
                    }
                }
                await this._wait(200);
            }

            return null;
        },

        // Get the latest response container
        getLatestResponse() {
            for (const selector of this.RESPONSE_SELECTORS) {
                const responses = document.querySelectorAll(selector);
                if (responses.length > 0) {
                    return responses[responses.length - 1];
                }
            }
            return null;
        },

        // Count current responses on page
        getResponseCount() {
            for (const selector of this.RESPONSE_SELECTORS) {
                const responses = document.querySelectorAll(selector);
                if (responses.length > 0) {
                    return responses.length;
                }
            }
            return 0;
        },

        // Check if an element is actually visible to the user
        _isElementVisible(el) {
            if (!el || !el.isConnected) return false;

            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') {
                return false;
            }

            const opacity = parseFloat(style.opacity || '1');
            if (!Number.isNaN(opacity) && opacity <= 0.1) {
                return false;
            }

            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) {
                return false;
            }

            const inViewport =
                rect.bottom > 0 &&
                rect.right > 0 &&
                rect.top < window.innerHeight &&
                rect.left < window.innerWidth;

            return inViewport;
        },

        // Helper: wait function
        _wait(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        }
    };

    console.log('[GeminiSelectors] Selectors module initialized');
}
