// Gemini KW Scraper - Popup Tabs Module
// Handles tab navigation

if (typeof window.PopupTabs === 'undefined') {
    window.PopupTabs = {
        tabBtns: null,
        tabContents: null,

        // Initialize tab navigation
        init() {
            // Only bind the top-level popup tabs (Processing / Config).
            // Other controls (e.g. PDF Folder/File toggle) also use `.tab-btn` styles.
            this.tabBtns = document.querySelectorAll('.tab-btn[data-tab]');
            this.tabContents = document.querySelectorAll('.tab-content');

            // Load saved tab state
            chrome.storage.local.get(['activeTab'], (result) => {
                const activeTab = result.activeTab || 'processing';
                this.switchTab(activeTab);
            });

            // Add click listeners
            this.tabBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const tabId = btn.dataset.tab;
                    if (!tabId) return;
                    this.switchTab(tabId);
                    chrome.storage.local.set({ activeTab: tabId });
                });
            });

            console.log('[PopupTabs] Tabs initialized');
        },

        // Switch to a specific tab
        switchTab(tabId) {
            if (!this.tabBtns || !this.tabContents) return;

            this.tabBtns.forEach(b => b.classList.remove('active'));
            this.tabContents.forEach(c => c.classList.remove('active'));

            const activeBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
            const activeContent = document.getElementById(`tab-${tabId}`);

            if (activeBtn) activeBtn.classList.add('active');
            if (activeContent) activeContent.classList.add('active');
        },

        // Get current active tab
        getActiveTab() {
            const activeBtn = document.querySelector('.tab-btn[data-tab].active');
            return activeBtn ? activeBtn.dataset.tab : 'processing';
        }
    };

    console.log('[PopupTabs] Module loaded');
}
