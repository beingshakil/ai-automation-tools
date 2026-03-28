// Gemini KW Scraper - Popup Config Cards Module
// Handles accordion-style config card functionality

if (typeof window.PopupConfigCards === 'undefined') {
    window.PopupConfigCards = {
        headers: null,

        // Initialize config cards with accordion behavior
        init() {
            this.headers = document.querySelectorAll('.config-card-header');

            // Load saved open card index
            chrome.storage.local.get(['openCardIndex'], (result) => {
                const openIndex = result.openCardIndex;
                if (openIndex !== undefined && openIndex !== null && this.headers[openIndex]) {
                    const header = this.headers[openIndex];
                    const body = header.nextElementSibling;
                    header.setAttribute('data-collapsed', 'false');
                    body.classList.remove('collapsed');
                }
            });

            // Add click listeners for accordion behavior
            this.headers.forEach((header, index) => {
                header.addEventListener('click', () => {
                    this.toggleCard(header, index);
                });
            });

            console.log('[PopupConfigCards] Config cards initialized');
        },

        // Toggle a specific card (accordion style - only one open at a time)
        toggleCard(header, index) {
            const isCollapsed = header.getAttribute('data-collapsed') === 'true';
            const body = header.nextElementSibling;

            // Close all other cards first
            this.headers.forEach((otherHeader, otherIndex) => {
                if (otherIndex !== index) {
                    otherHeader.setAttribute('data-collapsed', 'true');
                    otherHeader.nextElementSibling.classList.add('collapsed');
                }
            });

            if (isCollapsed) {
                // Open this card
                header.setAttribute('data-collapsed', 'false');
                body.classList.remove('collapsed');
                chrome.storage.local.set({ openCardIndex: index });
            } else {
                // Close this card
                header.setAttribute('data-collapsed', 'true');
                body.classList.add('collapsed');
                chrome.storage.local.set({ openCardIndex: null });
            }
        },

        // Collapse all cards
        collapseAll() {
            this.headers.forEach(header => {
                header.setAttribute('data-collapsed', 'true');
                header.nextElementSibling.classList.add('collapsed');
            });
            chrome.storage.local.set({ openCardIndex: null });
        },

        // Open a specific card by index
        openCard(index) {
            if (this.headers[index]) {
                this.toggleCard(this.headers[index], index);
            }
        }
    };

    console.log('[PopupConfigCards] Module loaded');
}
