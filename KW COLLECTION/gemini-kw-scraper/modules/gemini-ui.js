// Gemini KW Scraper - Gemini UI Module
// Handles interaction with Gemini's web interface

if (typeof window.GeminiUI === 'undefined') {
    window.GeminiUI = {
        // Simple wait utility
        simpleWait(ms) {
            return new Promise(resolve => setTimeout(resolve, ms));
        },

        // Random delay between min and max milliseconds
        async randomDelay(min = 800, max = 1500) {
            const delay = Math.floor(Math.random() * (max - min + 1)) + min;
            await this.simpleWait(delay);
            return delay;
        },

        // Type text into the Gemini input (contenteditable div)
        async typeInInput(text) {
            const input = await window.GeminiSelectors.findInput();
            if (!input) {
                throw new Error('Input element not found');
            }

            // Clear existing content
            input.innerHTML = '';
            await this.simpleWait(100);

            // Focus the input
            input.focus();
            await this.simpleWait(50);

            // For multi-line text, create separate paragraphs
            const lines = text.split('\n');

            if (lines.length === 1) {
                // Single line - simple paragraph
                const p = document.createElement('p');
                p.textContent = text;
                input.appendChild(p);
            } else {
                // Multiple lines - create paragraph for each
                lines.forEach((line, index) => {
                    const p = document.createElement('p');
                    if (line.trim()) {
                        p.textContent = line;
                    } else {
                        p.innerHTML = '<br>';
                    }
                    input.appendChild(p);
                });
            }

            // Dispatch input events to notify Angular/framework
            input.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
            input.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

            // Also dispatch keyup to trigger any listeners
            input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));

            await this.simpleWait(200);
            console.log('[GeminiUI] Text typed into input:', text.substring(0, 100) + '...');
        },

        // Submit the prompt by simulating Enter key
        async submitPrompt() {
            const input = await window.GeminiSelectors.findInput();
            if (!input) {
                throw new Error('Input element not found for submit');
            }

            input.focus();
            await this.simpleWait(100);

            // Simulate Enter key press
            const enterEvent = new KeyboardEvent('keydown', {
                bubbles: true,
                cancelable: true,
                key: 'Enter',
                code: 'Enter',
                keyCode: 13,
                which: 13,
                charCode: 13
            });

            input.dispatchEvent(enterEvent);
            console.log('[GeminiUI] Enter key dispatched');

            await this.simpleWait(500);
        },

        // Start a new chat session
        async startNewChat() {
            console.log('[GeminiUI] Starting new chat...');

            // Try to find and click the new chat button
            const newChatBtn = await window.GeminiSelectors.findNewChatButton(2000);

            if (newChatBtn) {
                newChatBtn.click();
                console.log('[GeminiUI] New chat button clicked');
                await this.waitForPageReady(10000);
            } else {
                // Fallback: navigate directly to /app
                console.log('[GeminiUI] Navigating to /app directly');
                window.location.href = 'https://gemini.google.com/app';
                // Wait for navigation
                await this.simpleWait(3000);
            }

            // Select the configured mode (Fast or Thinking)
            await this.selectConfiguredMode();

            // Reset prompt state
            window.GeminiState.systemPromptSent = false;
            window.GeminiState.promptsInCurrentChat = 0;

            console.log('[GeminiUI] New chat ready');
        },

        // Select the Gemini mode (Fast or Thinking with 3 Pro)
        async selectConfiguredMode() {
            try {
                // Get the configured mode from storage
                const result = await chrome.storage.local.get(['geminiMode']);
                const mode = result.geminiMode || 'fast'; // Default to 'fast'

                console.log('[GeminiUI] Selecting mode:', mode);

                const selectors = window.GeminiSelectors.MODE_SELECTORS;

                // Click the mode dropdown button to open the menu
                const modeButton = document.querySelector(selectors.modeButton);
                if (!modeButton) {
                    console.warn('[GeminiUI] Mode button not found');
                    return false;
                }

                modeButton.click();
                await this.simpleWait(500);

                // Select the appropriate mode option
                const optionSelector = mode === 'thinking' ? selectors.thinkingOption : selectors.fastOption;
                const optionButton = document.querySelector(optionSelector);

                if (!optionButton) {
                    console.warn('[GeminiUI] Mode option not found:', mode);
                    // Click elsewhere to close the menu
                    document.body.click();
                    return false;
                }

                optionButton.click();
                console.log('[GeminiUI] Mode selected:', mode);
                await this.simpleWait(300);

                return true;
            } catch (error) {
                console.error('[GeminiUI] Error selecting mode:', error);
                return false;
            }
        },

        // Wait for the page to be ready (input element available)
        async waitForPageReady(timeout = 10000) {
            console.log('[GeminiUI] Waiting for page ready...');
            const startTime = Date.now();

            while (Date.now() - startTime < timeout) {
                const input = await window.GeminiSelectors.findInput(500);
                if (input) {
                    console.log('[GeminiUI] Page is ready');
                    return true;
                }
                await this.simpleWait(200);
            }

            console.warn('[GeminiUI] Page ready timeout');
            return false;
        },

        // Clear the input field
        async clearInput() {
            const input = await window.GeminiSelectors.findInput();
            if (input) {
                input.innerHTML = '<p><br></p>';
                input.dispatchEvent(new Event('input', { bubbles: true }));
                console.log('[GeminiUI] Input cleared');
            }
        },

        // Check if we're on the correct Gemini page
        isOnGeminiApp() {
            const url = window.location.href;
            return url.includes('gemini.google.com/app') ||
                   url.includes('gemini.google.com/') && !url.includes('/faq');
        },

        // Navigate to Gemini app if not there
        async navigateToGeminiApp() {
            if (!this.isOnGeminiApp()) {
                console.log('[GeminiUI] Navigating to Gemini app...');
                window.location.href = 'https://gemini.google.com/app';
                await this.simpleWait(3000);
                return true;
            }
            return false;
        },

        // Scroll to bottom of response area
        scrollToBottom() {
            const responseArea = document.querySelector('.conversation-container, .chat-container, main');
            if (responseArea) {
                responseArea.scrollTop = responseArea.scrollHeight;
            }
        },

        // Check if input is empty
        async isInputEmpty() {
            const input = await window.GeminiSelectors.findInput();
            if (!input) return true;

            const text = input.textContent || input.innerText || '';
            return text.trim().length === 0;
        },

        // Get current input text
        async getInputText() {
            const input = await window.GeminiSelectors.findInput();
            if (!input) return '';
            return input.textContent || input.innerText || '';
        }
    };

    console.log('[GeminiUI] UI module initialized');
}
