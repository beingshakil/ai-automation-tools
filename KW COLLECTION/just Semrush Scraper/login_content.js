(async function () {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    console.log("[Login Content] Script loaded on:", window.location.href);

    // Helper function to check if scraping is still running
    async function isScrapingStillRunning() {
        try {
            const status = await chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" });
            return status && status.isRunning;
        } catch (err) {
            console.log("[Login] Error checking running status:", err);
            return false;
        }
    }

    // Auto-detect and handle login pages
    async function handleLoginFlow(credentials) {
        // Double-check running status before starting login flow
        const stillRunning = await isScrapingStillRunning();
        if (!stillRunning) {
            console.log("[Login] Scraping stopped before login flow, aborting");
            return;
        }

        const currentUrl = window.location.href;

        // Page 1: Login page
        if (currentUrl.includes("/login")) {
            console.log("[Login] On login page, filling credentials...");
            await fillLoginForm(credentials);
            return;
        }

        // Page 2: Member page
        if (currentUrl.includes("/member") && !currentUrl.includes("/page/")) {
            console.log("[Login] On member page, clicking Semrush link...");
            await clickSemrushLink();
            return;
        }

        // Page 3: Semrush access page
        if (currentUrl.includes("/page/semrush2")) {
            console.log("[Login] On semrush2 page, clicking access button...");
            await clickSemrushAccessButton();
            return;
        }
    }

    async function fillLoginForm(credentials) {
        await sleep(1000);

        // Check if still running before proceeding
        if (!(await isScrapingStillRunning())) {
            console.log("[Login] Scraping stopped, aborting login form fill");
            return;
        }

        // Fill username
        const usernameInput = document.querySelector("#amember-login");
        if (usernameInput) {
            usernameInput.value = credentials.username;
            usernameInput.dispatchEvent(new Event("input", { bubbles: true }));
            console.log("[Login] Username filled");
        }

        // Fill password
        const passwordInput = document.querySelector("#amember-pass");
        if (passwordInput) {
            passwordInput.value = credentials.password;
            passwordInput.dispatchEvent(new Event("input", { bubbles: true }));
            console.log("[Login] Password filled");
        }

        await sleep(500);

        // Check again before clicking login
        if (!(await isScrapingStillRunning())) {
            console.log("[Login] Scraping stopped, aborting before login click");
            return;
        }

        // Click login button
        const loginButton = document.querySelector('input[type="submit"][value="Login"]');
        if (loginButton) {
            console.log("[Login] Clicking login button...");
            loginButton.click();
        } else {
            console.log("[Login] Login button not found");
        }
    }

    async function clickSemrushLink() {
        await sleep(1500);

        // Check if still running before proceeding
        if (!(await isScrapingStillRunning())) {
            console.log("[Login] Scraping stopped, aborting semrush link click");
            return;
        }

        const semrushLink = document.querySelector('a[href="/page/semrush2"]');
        if (semrushLink) {
            console.log("[Login] Clicking Semrush link...");
            semrushLink.click();
        } else {
            console.log("[Login] Semrush link not found");
        }
    }

    async function clickSemrushAccessButton() {
        await sleep(1500);

        // Check if still running before proceeding
        if (!(await isScrapingStillRunning())) {
            console.log("[Login] Scraping stopped, aborting access button click");
            return;
        }

        const accessButton = document.querySelector('button[data-cloud="smrs"]');
        if (accessButton) {
            console.log("[Login] Clicking Semrush Access button...");
            accessButton.click();

            // Wait for new tab/window to open
            await sleep(2000);
            console.log("[Login] Semrush should be opening...");
        } else {
            console.log("[Login] Semrush Access button not found");
        }
    }

    // Listen for auto-login message from background
    // This is only triggered when background explicitly sends the message during active scraping
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg.type === "AUTO_LOGIN" && msg.credentials) {
            // Double-check running status before proceeding
            chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" }).then((status) => {
                if (status && status.isRunning) {
                    console.log("[Login] Received auto-login message, scraping is active");
                    handleLoginFlow(msg.credentials);
                    sendResponse({ success: true });
                } else {
                    console.log("[Login] Received auto-login message but scraping is not running, ignoring");
                    sendResponse({ success: false, reason: "scraping_not_running" });
                }
            }).catch((err) => {
                console.log("[Login] Error checking running status:", err);
                sendResponse({ success: false, reason: "error" });
            });
            return true; // Keep message channel open for async response
        }
        return true;
    });

    // Auto-handle on page load if credentials are available AND scraping is running
    // This handles cases where user manually navigates to these pages
    // IMPORTANT: Only auto-login when Semrush/Keyword Gap/Keyword Magic is actively running
    try {
        // First check if any scraping process is running
        const runningStatus = await chrome.runtime.sendMessage({ type: "CHECK_RUNNING_STATUS" });

        if (!runningStatus || !runningStatus.isRunning) {
            console.log("[Login] Scraping is not running, skipping auto-login");
            return;
        }

        console.log("[Login] Scraping is active, checking credentials for auto-login...");

        const response = await fetch(chrome.runtime.getURL("credentials.json"));
        const credentials = await response.json();

        if (credentials && credentials.username && credentials.password) {
            console.log("[Login] Auto-handling login flow on page load...");
            await sleep(1000);
            await handleLoginFlow(credentials);
        }
    } catch (error) {
        console.log("[Login] No credentials file found or error:", error);
    }
})();
