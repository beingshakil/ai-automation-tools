/**
 * Content script for analyzing Facebook pages
 * v1.7 - Fixed Lexical Editor Text Pasting & Dry Run
 */

// Listen for messages from the extension
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "checkPostStatus") {
    const status = analyzePageForPost();
    sendResponse({ status: status });
  } else if (request.action === "countPosts") {
    const count = countPostsOnPage();
    sendResponse({ count: count });
  } else if (request.action === "joinGroup") {
    joinGroup().then(sendResponse);
    return true;
  } else if (request.action === "createPost") {
    findAndClickComposer().then(sendResponse);
    return true;
  } else if (request.action === "pasteContent") {
    pasteAndPostContent(request.content, request.isDryRun).then(sendResponse);
    return true;
  } else if (request.action === "deletePost") {
    deletePost(request.postIndex).then(sendResponse);
    return true;
  }
  return true;
});

/**
 * Helper: Sleep function
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Analyzes the current Facebook page
 */
function analyzePageForPost() {
  const result = {
    hasPost: false,
    postCount: 0,
    pageType: detectPageType(),
  };

  const postCount = countPostsOnPage();
  result.postCount = postCount;
  result.hasPost = postCount > 0;

  return result;
}

/**
 * Counts posts on the page
 */
function countPostsOnPage() {
  const noPostsIndicators = [
    "No posts to show",
    "No content available",
    "Nothing to show here",
    "No pending posts",
    "No published posts",
    "No declined posts",
    "Be the first to post",
    "You don't have any posts",
    "There are no posts",
  ];

  const bodyText = document.body.innerText || "";
  const hasNoPostsMessage = noPostsIndicators.some((msg) =>
    bodyText.toLowerCase().includes(msg.toLowerCase())
  );

  if (hasNoPostsMessage) {
    return 0;
  }

  let maxCount = 0;

  const articles = document.querySelectorAll('[role="article"]');
  const validArticles = Array.from(articles).filter((article) => {
    const text = article.innerText || "";
    return text.length > 30 && !text.toLowerCase().includes("write something");
  });
  maxCount = Math.max(maxCount, validArticles.length);

  const feedUnits = document.querySelectorAll('[data-pagelet*="FeedUnit"]');
  maxCount = Math.max(maxCount, feedUnits.length);

  const postContainers = document.querySelectorAll(
    ".x1yztbdb.x1n2onr6.xh8yej3"
  );
  const validContainers = Array.from(postContainers).filter((container) => {
    const hasContent = container.querySelector('img, video, [role="button"]');
    return hasContent !== null;
  });
  maxCount = Math.max(maxCount, validContainers.length);

  return maxCount;
}

/**
 * Detects page type
 */
function detectPageType() {
  const url = window.location.href;

  if (url.includes("my_pending_content")) return "pending";
  if (url.includes("my_published_content")) return "published";
  if (url.includes("my_declined_content")) return "declined";
  if (url.includes("removed_content")) return "removed";

  const pageTitle = document.title.toLowerCase();
  if (pageTitle.includes("pending")) return "pending";
  if (pageTitle.includes("published")) return "published";
  if (pageTitle.includes("declined")) return "declined";

  return "unknown";
}

/**
 * NEW: Finds and clicks the "Join Group" button.
 */
async function joinGroup() {
  await sleep(1500);

  const joinButton = document.querySelector(
    '[aria-label="Join Group"][role="button"]'
  );

  if (joinButton && joinButton.offsetParent !== null) {
    try {
      console.log("✅ Found 'Join Group' button. Clicking...");
      joinButton.click();
      await sleep(1000);
      return { status: "joined", message: "Join request sent successfully." };
    } catch (error) {
      console.error("❌ Error clicking join button:", error);
      return { status: "error", message: "Failed to click join button." };
    }
  } else {
    console.log(
      "ℹ️ 'Join Group' button not found. User is likely already a member."
    );
    return { status: "already_member", message: "User is already a member." };
  }
}

/**
 * NEW: Finds and clicks the "Write something..." post composer.
 */
async function findAndClickComposer() {
  await sleep(2000);

  const composerButtons = Array.from(
    document.querySelectorAll('div[role="button"]')
  );
  const composerTrigger = composerButtons.find(
    (el) =>
      el.innerText.includes("Write something...") && el.offsetParent !== null
  );

  if (composerTrigger) {
    try {
      console.log("✅ Found post composer. Clicking...");
      composerTrigger.click();
      await sleep(3000);
      return { success: true, message: "Composer clicked successfully." };
    } catch (error) {
      console.error("❌ Error clicking the composer:", error);
      return { success: false, message: "Skipped - Failed to click composer", skipped: true };
    }
  } else {
    console.log("⏭️ Skipping: Post composer element not found.");
    return { success: false, message: "Skipped - Composer not found", skipped: true };
  }
}

/**
 * Helper: Checks if the Lexical editor is ready and interactive
 */
function isEditorReady(editor) {
  if (!editor) return false;

  const isVisible = editor.offsetParent !== null;
  const isContentEditable = editor.contentEditable === "true";

  try {
    editor.focus();
    return isVisible && isContentEditable;
  } catch (e) {
    return false;
  }
}

/**
 * Waits for the post editor to appear and be ready
 */
async function waitForEditor(maxAttempts = 25, delayMs = 200) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const editors = document.querySelectorAll(
      'div[role="textbox"][contenteditable="true"][data-lexical-editor="true"]'
    );

    for (const editor of editors) {
      const placeholder = editor.getAttribute("aria-placeholder");

      if (
        placeholder &&
        (placeholder.includes("public post") ||
          placeholder.includes("Create a") ||
          placeholder.includes("What"))
      ) {
        if (isEditorReady(editor)) {
          console.log(
            `✅ Post editor found and ready after ${attempt} attempt(s).`
          );
          console.log(`   Placeholder: "${placeholder}"`);
          return editor;
        }
      }
    }

    if (attempt < maxAttempts) {
      console.log(
        `⏳ Waiting for post editor... (attempt ${attempt}/${maxAttempts})`
      );
      await sleep(delayMs);
    }
  }

  console.error("❌ Timeout: Post editor not found after maximum attempts");
  return null;
}

/**
 * NEW: Finds and clicks the final "Post" button in the dialog.
 */
async function findAndClickPostButton() {
  console.log("🔍 Searching for the final 'Post' button...");
  await sleep(1500);

  const postButtons = Array.from(
    document.querySelectorAll('div[role="button"]')
  );

  for (const button of postButtons) {
    const buttonText = button.innerText;
    if (
      buttonText === "Post" &&
      button.getAttribute("aria-disabled") !== "true"
    ) {
      const isInDialog = button.closest('div[role="dialog"]');
      if (isInDialog) {
        console.log("✅ Found active 'Post' button. Clicking...");
        button.click();
        return { success: true, message: "Post button clicked." };
      }
    }
  }

  console.error("❌ 'Post' button not found or was not active.");
  return { success: false, message: "'Post' button not found." };
}

/**
 * COMPLETELY REWRITTEN: Pastes content into Lexical editor properly
 * FIXED: Now works with Facebook's Lexical editor, preserves line breaks, and supports Dry Run.
 */
async function pasteAndPostContent(content, isDryRun) {
  // FIXED: Explicit logging and defensive check
  const dryRunEnabled = isDryRun === true;
  console.log("🔍 Searching for post editor...");
  console.log(`📋 Dry Run Mode: ${dryRunEnabled ? "ENABLED" : "DISABLED"}`);
  console.log(`📋 isDryRun received:`, isDryRun, typeof isDryRun);

  const editor = await waitForEditor();

  if (!editor) {
    console.log("⏭️ Skipping: Post editor not found or not ready within timeout.");
    return { success: false, message: "Skipped - Post editor not found", skipped: true };
  }

  try {
    console.log(
      "✅ Editor is ready. Pasting content using rich text ClipboardEvent method..."
    );

    // 1. Focus the editor and clear any existing content
    editor.focus();
    await sleep(300);
    document.execCommand("selectAll", false, null);
    document.execCommand("delete", false, null);
    await sleep(200);

    // 2. Convert plain text newlines (\n) to HTML line breaks (<br>)
    const contentHtml = content.replace(/\n/g, "<br>");

    // 3. Create a ClipboardEvent to simulate a rich text paste
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", content);
    dataTransfer.setData("text/html", contentHtml);

    const pasteEvent = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    });

    // 4. Dispatch the event to the editor
    editor.dispatchEvent(pasteEvent);
    await sleep(500);

    // 5. Final verification
    const editorContent = editor.innerText || "";
    console.log(`📄 Editor content length: ${editorContent.length} characters`);
    console.log(`📄 Expected content length: ${content.length} characters`);

    if (editorContent.length < content.length * 0.9) {
      console.log(
        "⏭️ Skipping: Paste verification failed. Content might be missing or incorrect."
      );
      return {
        success: false,
        message: "Skipped - Content paste verification failed",
        skipped: true
      };
    } else {
      console.log("✅ Content pasted successfully with formatting intact!");
    }

    // Attach the image
    console.log("📎 Attempting to attach image...");
    const imageAttached = await attachImageViaFileInput();
    if (!imageAttached) {
      console.warn("⚠️ Image attachment failed, but proceeding with text.");
    } else {
      console.log("✅ Image attached successfully.");
      await sleep(2000);
    }

    // --- DRY RUN CHECK (FIXED) ---
    console.log(
      `🔍 Final dry run check: ${dryRunEnabled ? "SKIP POST" : "WILL POST"}`
    );

    if (dryRunEnabled) {
      console.log("🚫 DRY RUN MODE: Skipping final 'Post' button click.");
      console.log("✅ Dry run completed - content prepared but not posted.");

      // ADDED: Visual indicator in the page
      const dryRunBanner = document.createElement("div");
      dryRunBanner.style.cssText = `
        position: fixed;
        top: 20px;
        left: 50%;
        transform: translateX(-50%);
        background: linear-gradient(135deg, #f59e0b, #d97706);
        color: white;
        padding: 15px 30px;
        border-radius: 10px;
        font-size: 16px;
        font-weight: bold;
        z-index: 999999;
        box-shadow: 0 4px 20px rgba(0,0,0,0.3);
      `;
      dryRunBanner.textContent = "🚫 DRY RUN - Post NOT submitted";
      document.body.appendChild(dryRunBanner);

      return {
        success: true,
        message: "✅ Dry Run Complete: Content prepared (not posted)",
      };
    }

    // --- ACTUAL POST SUBMISSION ---
    console.log("📤 Proceeding to click 'Post' button...");
    const postResult = await findAndClickPostButton();

    if (postResult.success) {
      console.log("✅ Post submitted successfully!");
      return {
        success: true,
        message: "✅ Content posted and submitted successfully.",
      };
    } else {
      console.log("⏭️ Skipping: Failed to click Post button");
      return {
        success: false,
        message: "Skipped - Post button not found",
        skipped: true
      };
    }
  } catch (error) {
    console.error("❌ Error during content posting:", error);
    return { success: false, message: `Skipped - Exception: ${error.message}`, skipped: true };
  }
}

/**
 * Converts a base64 data URL into a File object.
 */
async function dataURLtoFile(dataUrl, filename) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type });
}

/**
 * Attaches image via file input (proper method for Facebook)
 */
async function attachImageViaFileInput() {
  try {
    console.log("🔍 Looking for Photo/Video button or file input...");

    const photoVideoButton = await findPhotoVideoButton();

    if (photoVideoButton) {
      console.log("✅ Found Photo/Video button, clicking...");
      photoVideoButton.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(300);
      photoVideoButton.click();
      await sleep(1500);
    } else {
      console.log(
        "ℹ️ Photo/Video button not found, looking directly for file input..."
      );
    }

    console.log("🔍 Looking for file input element...");
    let fileInput = await findFileInput();

    if (!fileInput) {
      console.error("❌ Could not find file input element.");
      return false;
    }

    console.log("✅ File input found!");

    console.log("📥 Requesting image from background script...");
    const response = await chrome.runtime.sendMessage({
      action: "getImageDataURL",
      path: "JOB POST.png",
    });

    if (response.error || !response.dataURL) {
      console.error(
        "❌ Failed to fetch image from background:",
        response.error
      );
      return false;
    }
    console.log(`✅ Image data received from background.`);

    const imageFile = await dataURLtoFile(response.dataURL, "JOB POST.png");
    console.log(`✅ File object created: ${imageFile.name}`);

    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(imageFile);
    fileInput.files = dataTransfer.files;

    console.log("✅ File attached to input element.");

    const changeEvent = new Event("change", { bubbles: true });
    fileInput.dispatchEvent(changeEvent);

    const inputEvent = new Event("input", { bubbles: true });
    fileInput.dispatchEvent(inputEvent);

    console.log("✅ Change event dispatched.");

    await sleep(3000);

    const imagePreview =
      document.querySelector('img[src*="blob:"]') ||
      document.querySelector('[aria-label*="Remove photo"]') ||
      document.querySelector('[aria-label*="Remove image"]') ||
      document.querySelector('[data-visualcompletion="media-vc-image"]') ||
      document.querySelector('div[role="dialog"] img[src^="blob:"]');

    if (imagePreview) {
      console.log("✅ Image preview detected - attachment successful!");
      return true;
    } else {
      console.warn("⚠️ No image preview detected after attachment.");
      return false;
    }
  } catch (error) {
    console.error("❌ Error attaching image:", error);
    console.error("Error stack:", error.stack);
    return false;
  }
}

/**
 * Find Photo/Video button in the composer dialog
 */
async function findPhotoVideoButton() {
  const selectors = [
    'div[role="dialog"] div[aria-label*="Photo/video"]',
    'div[role="dialog"] div[aria-label*="Photo/Video"]',
    'div[role="dialog"] div[aria-label*="Add photos/videos"]',
    'div[aria-label*="Photo/video"][role="button"]',
    'div[role="dialog"] div[aria-label*="Add photo"]',
    'div[role="dialog"] div[aria-label*="Add a photo"]',
  ];

  for (const selector of selectors) {
    const elements = document.querySelectorAll(selector);
    for (const elem of elements) {
      const style = window.getComputedStyle(elem);
      const isVisible =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        elem.offsetParent !== null;
      const hasDimensions = elem.offsetWidth > 0 && elem.offsetHeight > 0;

      if (isVisible && hasDimensions) {
        return elem;
      }
    }
  }

  const buttons = document.querySelectorAll('div[role="button"], span');
  for (const button of buttons) {
    const text = button.textContent.trim();
    if (text.match(/Photo\/video|Add photo/i)) {
      const style = window.getComputedStyle(button);
      const isVisible =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        button.offsetParent !== null;

      if (isVisible) {
        return button;
      }
    }
  }

  return null;
}

/**
 * Find file input element
 */
async function findFileInput(maxAttempts = 10) {
  const fileInputSelectors = [
    'div[role="dialog"] input[type="file"]',
    'input[type="file"][accept*="image"]',
    'input[type="file"][accept*="video"]',
    'input[type="file"]',
  ];

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    for (const selector of fileInputSelectors) {
      const fileInput = document.querySelector(selector);
      if (fileInput) {
        console.log(`Found file input with selector: ${selector}`);
        return fileInput;
      }
    }

    if (attempt < maxAttempts - 1) {
      console.log(
        `File input not found, retrying... (${attempt + 1}/${maxAttempts})`
      );
      await sleep(500);
    }
  }

  return null;
}

/**
 * DELETE POST FUNCTIONALITY
 * Deletes a Facebook job post by finding the container, clicking delete, and confirming
 */

/**
 * Find post container by position/index
 * @param {number} postIndex - Index of the post to delete (0-based, or null for first post)
 * @returns {Element|null} - The post container element
 */
function findPostContainer(postIndex = 0) {
  console.log(`🔍 Searching for post container at index ${postIndex}...`);

  // Try to find posts using aria-posinset attribute
  const positionedPosts = document.querySelectorAll('div[aria-posinset]');

  if (positionedPosts.length > 0) {
    console.log(`✅ Found ${positionedPosts.length} positioned posts`);

    // If postIndex is null or 0, return the first post
    if (postIndex === null || postIndex === 0) {
      console.log(`✅ Returning first post (aria-posinset="${positionedPosts[0].getAttribute('aria-posinset')}")`);
      return positionedPosts[0];
    }

    // Otherwise, find by specific index
    if (postIndex < positionedPosts.length) {
      console.log(`✅ Returning post at index ${postIndex}`);
      return positionedPosts[postIndex];
    }
  }

  // Fallback: try to find by role="article"
  console.log("⚠️ Positioned posts not found, trying role='article'...");
  const articles = document.querySelectorAll('[role="article"]');

  if (articles.length > 0) {
    const validIndex = Math.min(postIndex || 0, articles.length - 1);
    console.log(`✅ Found ${articles.length} articles, returning index ${validIndex}`);
    return articles[validIndex];
  }

  console.log("⏭️ No post containers found");
  return null;
}

/**
 * Find and click the delete button within a post container
 * @param {Element} container - The post container element
 * @returns {Promise<boolean>} - True if delete button was clicked
 */
async function clickDeleteButton(container) {
  console.log("🔍 Searching for delete button in container...");

  if (!container) {
    console.error("❌ Container is null");
    return false;
  }

  // Find delete button with specific attributes
  const deleteButton = container.querySelector(
    'div[aria-label="Delete"][role="button"][tabindex="0"]'
  );

  if (deleteButton) {
    console.log("✅ Found delete button, clicking...");
    try {
      deleteButton.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(300);
      deleteButton.click();
      console.log("✅ Delete button clicked successfully");
      return true;
    } catch (error) {
      console.error("❌ Error clicking delete button:", error);
      return false;
    }
  }

  console.error("❌ Delete button not found in container");
  return false;
}

/**
 * Wait for the confirmation modal to appear
 * @param {number} maxAttempts - Maximum number of attempts to find the modal
 * @param {number} delayMs - Delay between attempts in milliseconds
 * @returns {Promise<Element|null>} - The modal element or null
 */
async function waitForDeleteModal(maxAttempts = 15, delayMs = 200) {
  console.log("🔍 Waiting for delete confirmation modal...");

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const modal = document.querySelector('div[role="dialog"][aria-label="Delete post?"]');

    if (modal && modal.offsetParent !== null) {
      console.log(`✅ Modal found after ${attempt} attempt(s)`);
      return modal;
    }

    if (attempt < maxAttempts) {
      console.log(`⏳ Waiting for modal... (attempt ${attempt}/${maxAttempts})`);
      await sleep(delayMs);
    }
  }

  console.error("❌ Timeout: Modal not found after maximum attempts");
  return null;
}

/**
 * Click the confirmation delete button inside the modal
 * @param {Element} modal - The modal element
 * @returns {Promise<boolean>} - True if confirmation button was clicked
 */
async function clickConfirmDelete(modal) {
  console.log("🔍 Searching for confirmation delete button in modal...");

  if (!modal) {
    console.error("❌ Modal is null");
    return false;
  }

  // Find the delete button inside the modal
  const confirmButton = modal.querySelector(
    'div[aria-label="Delete"][role="button"][tabindex="0"]'
  );

  if (confirmButton) {
    console.log("✅ Found confirmation delete button, clicking...");
    try {
      await sleep(300);
      confirmButton.click();
      console.log("✅ Confirmation delete button clicked successfully");
      return true;
    } catch (error) {
      console.error("❌ Error clicking confirmation button:", error);
      return false;
    }
  }

  console.error("❌ Confirmation delete button not found in modal");
  return false;
}

/**
 * Main function to delete a post
 * @param {number} postIndex - Index of the post to delete (0-based, or null for first)
 * @returns {Promise<Object>} - Result object with success status and message
 */
async function deletePost(postIndex = 0) {
  console.log(`🗑️ Starting delete process for post index ${postIndex}...`);

  try {
    // Step 1: Find the post container
    const container = findPostContainer(postIndex);
    if (!container) {
      console.log("⏭️ Skipping: Post container not found");
      return {
        success: false,
        message: "Skipped - No post container found",
        skipped: true
      };
    }
    console.log("✅ Step 1/4: Post container found");

    // Step 2: Click the delete button
    const deleteClicked = await clickDeleteButton(container);
    if (!deleteClicked) {
      console.log("⏭️ Skipping: Delete button not found");
      return {
        success: false,
        message: "Skipped - Delete button not found",
        skipped: true
      };
    }
    console.log("✅ Step 2/4: Delete button clicked");

    // Step 3: Wait for confirmation modal
    const modal = await waitForDeleteModal();
    if (!modal) {
      console.log("⏭️ Skipping: Confirmation modal did not appear");
      return {
        success: false,
        message: "Skipped - Modal not found",
        skipped: true
      };
    }
    console.log("✅ Step 3/4: Confirmation modal appeared");

    // Step 4: Click the confirmation delete button
    const confirmClicked = await clickConfirmDelete(modal);
    if (!confirmClicked) {
      console.log("⏭️ Skipping: Confirmation button not found");
      return {
        success: false,
        message: "Skipped - Confirm button not found",
        skipped: true
      };
    }
    console.log("✅ Step 4/4: Confirmation delete button clicked");

    // Wait a bit for the deletion to complete
    await sleep(1500);

    console.log("🎉 Post deleted successfully!");
    return {
      success: true,
      message: "Post deleted successfully"
    };

  } catch (error) {
    console.error("❌ Error during delete process:", error);
    return {
      success: false,
      message: `Skipped - Error: ${error.message}`,
      skipped: true
    };
  }
}

console.log(
  "✅ Facebook Post Status Checker content script loaded (v1.8 - Added Delete Functionality)"
);
