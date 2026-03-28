(async function () {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    console.log("[Login Content] Script loaded on:", window.location.href);

    // Auto-detect and handle login pages
    async function handleLoginFlow(credentials) {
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
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg.type === "AUTO_LOGIN" && msg.credentials) {
            console.log("[Login] Received auto-login message");
            handleLoginFlow(msg.credentials);
            sendResponse({ success: true });
        }
        return true;
    });

    // Auto-handle on page load if credentials are available
    // This handles cases where user manually navigates to these pages
    try {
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
