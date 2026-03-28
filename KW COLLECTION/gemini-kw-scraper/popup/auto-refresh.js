// Gemini KW Scraper - Popup Auto Refresh Module
// Handles countdown timer display for auto-refresh

if (typeof window.PopupAutoRefresh === 'undefined') {
    window.PopupAutoRefresh = {
        // State
        countdownInterval: null,

        // DOM elements
        elements: {},

        // Initialize auto-refresh module
        init(elements) {
            this.elements = elements;

            // Cleanup on popup close
            window.addEventListener('beforeunload', () => {
                this.stopCountdown();
            });

            console.log('[PopupAutoRefresh] Auto-refresh initialized');
        },

        // Start countdown display
        startCountdown() {
            this.stopCountdown(); // Clear any existing interval

            const { refreshCountdownDiv } = this.elements;
            if (refreshCountdownDiv) {
                refreshCountdownDiv.style.display = 'block';
            }

            this.countdownInterval = setInterval(async () => {
                await this.updateCountdown();
            }, 1000);
        },

        // Stop countdown display
        stopCountdown() {
            if (this.countdownInterval) {
                clearInterval(this.countdownInterval);
                this.countdownInterval = null;
            }

            const { refreshCountdownDiv, countdownTimerSpan } = this.elements;

            if (refreshCountdownDiv) {
                refreshCountdownDiv.style.display = 'none';
            }

            if (countdownTimerSpan) {
                countdownTimerSpan.textContent = '--:--';
            }
        },

        // Update countdown display
        async updateCountdown() {
            try {
                const response = await chrome.runtime.sendMessage({ action: 'getRefreshCountdown' });

                if (response && response.remainingSeconds !== undefined) {
                    const minutes = Math.floor(response.remainingSeconds / 60);
                    const seconds = response.remainingSeconds % 60;
                    const timeStr = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

                    const { countdownTimerSpan } = this.elements;
                    if (countdownTimerSpan) {
                        countdownTimerSpan.textContent = timeStr;
                    }
                }
            } catch (error) {
                console.log('Error getting countdown:', error);
            }
        },

        // Check if countdown is running
        isCountdownRunning() {
            return this.countdownInterval !== null;
        }
    };

    console.log('[PopupAutoRefresh] Module loaded');
}
