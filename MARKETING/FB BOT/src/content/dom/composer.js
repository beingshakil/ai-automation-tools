/**
 * Post Composer DOM Helpers
 * Handles finding and interacting with Facebook's post composer
 */

import { sleep } from '../../shared/utils/delay.js';

/**
 * Find and click the "Write something..." post composer
 * @returns {Promise<Object>} Result
 */
export async function findAndClickComposer() {
  // Scroll to top before finding composer
  console.log('📜 Scrolling to top before opening composer...');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  await sleep(1500);

  const composerButtons = Array.from(
    document.querySelectorAll('div[role="button"]')
  );

  const composerTrigger = composerButtons.find(
    (el) =>
      el.innerText.includes('Write something...') && el.offsetParent !== null
  );

  if (composerTrigger) {
    try {
      console.log('✅ Found post composer. Clicking...');
      composerTrigger.click();
      await sleep(3000);
      return { success: true, message: 'Composer clicked successfully.' };
    } catch (error) {
      console.error('❌ Error clicking the composer:', error);
      return { success: false, message: 'Failed to click composer element.' };
    }
  } else {
    console.log('❌ Post composer element not found.');
    return { success: false, message: 'Composer element not found.' };
  }
}

/**
 * Check if Lexical editor is ready
 * @param {Element} editor - Editor element
 * @returns {boolean}
 */
export function isEditorReady(editor) {
  if (!editor) return false;

  const isVisible = editor.offsetParent !== null;
  const isContentEditable = editor.contentEditable === 'true';

  try {
    editor.focus();
    editor.click();
    return isVisible && isContentEditable && document.activeElement === editor;
  } catch (e) {
    return false;
  }
}

/**
 * Wait for the post editor to appear
 * Must be inside a dialog to avoid comment composers
 * @param {number} maxAttempts - Maximum attempts
 * @param {number} delayMs - Delay between attempts
 * @returns {Promise<Element|null>}
 */
export async function waitForEditor(maxAttempts = 30, delayMs = 300) {
  // Multiple selector strategies for finding the editor
  const editorSelectors = [
    'div[role="textbox"][contenteditable="true"][data-lexical-editor="true"]',
    'div[role="textbox"][contenteditable="true"]',
    '[contenteditable="true"][role="textbox"]',
    'div[aria-label*="post"][contenteditable="true"]',
    'div[data-contents="true"][contenteditable="true"]',
  ];

  // Placeholder patterns that indicate a POST editor (not comment)
  const postPlaceholderPatterns = [
    'public post',
    'create a',
    'write something',
    'what\'s on your mind',
    "what's on your mind",
  ];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Find the CREATE POST dialog specifically (not just any dialog)
    // Facebook may have multiple dialogs - we need the one with "Create post" aria-label
    const allDialogs = document.querySelectorAll('div[role="dialog"]');
    let dialog = null;

    // Find the correct dialog - look for "Create post" or one that contains a post editor
    for (const d of allDialogs) {
      const ariaLabel = d.getAttribute('aria-label') || '';
      // Check if this is the create post dialog
      if (ariaLabel.toLowerCase().includes('create post') ||
          ariaLabel.toLowerCase().includes('post') ||
          d.querySelector('[aria-placeholder*="post" i]') ||
          d.querySelector('[aria-placeholder*="Create a" i]')) {
        dialog = d;
        break;
      }
    }

    // Fallback: use the last dialog (usually the topmost/newest)
    if (!dialog && allDialogs.length > 0) {
      dialog = allDialogs[allDialogs.length - 1];
    }

    if (!dialog) {
      if (attempt <= 3) {
        console.log(`🔍 [Editor] Attempt ${attempt}: No dialog found yet`);
      }
      if (attempt < maxAttempts) {
        await sleep(delayMs);
      }
      continue;
    }

    if (attempt <= 3) {
      console.log(`🔍 [Editor] Attempt ${attempt}: Found dialog with aria-label="${dialog.getAttribute('aria-label')}"`);
    }

    // Try each selector strategy
    for (const selector of editorSelectors) {
      const editors = dialog.querySelectorAll(selector);

      if (editors.length > 0 && attempt <= 3) {
        console.log(`🔍 [Editor] Found ${editors.length} editor(s) with selector: ${selector}`);
      }

      for (const editor of editors) {
        const placeholder = (editor.getAttribute('aria-placeholder') || '').toLowerCase();
        const ariaLabel = (editor.getAttribute('aria-label') || '').toLowerCase();
        const combinedText = placeholder + ' ' + ariaLabel;

        // Check if this looks like a post editor
        const isPostEditor = postPlaceholderPatterns.some(pattern =>
          combinedText.includes(pattern.toLowerCase())
        );

        // If no placeholder/label, check if it's the main content area (usually larger)
        const rect = editor.getBoundingClientRect();
        const isLargeEnough = rect.width > 200 && rect.height > 50;

        if (isPostEditor || (editors.length === 1 && isLargeEnough)) {
          if (isEditorReady(editor)) {
            await sleep(500);
            editor.focus();
            editor.click();
            await sleep(300);
            console.log(`✅ Post editor found and ready after ${attempt} attempt(s).`);
            console.log(`   Selector: ${selector}, Placeholder: "${placeholder}"`);
            return editor;
          }
        }
      }
    }

    // Fallback: search the ENTIRE document for the editor (in case dialog detection fails)
    if (attempt >= 10) {
      for (const selector of editorSelectors) {
        const editors = document.querySelectorAll(selector);
        for (const editor of editors) {
          const placeholder = (editor.getAttribute('aria-placeholder') || '').toLowerCase();
          if (postPlaceholderPatterns.some(p => placeholder.includes(p.toLowerCase()))) {
            if (editor.offsetParent !== null) {
              console.log(`⚠️ [Editor] Found editor via document-wide search`);
              await sleep(500);
              editor.focus();
              editor.click();
              await sleep(300);
              return editor;
            }
          }
        }
      }
    }

    // Last resort: find ANY contenteditable in the dialog that's visible
    if (attempt >= maxAttempts - 5) {
      const anyEditor = dialog.querySelector('[contenteditable="true"]');
      if (anyEditor && anyEditor.offsetParent !== null) {
        console.log(`⚠️ [Editor] Using fallback: any contenteditable element`);
        await sleep(500);
        anyEditor.focus();
        anyEditor.click();
        await sleep(300);
        return anyEditor;
      }
    }

    if (attempt < maxAttempts) {
      await sleep(delayMs);
    }
  }

  // Debug output on failure
  console.error('❌ Timeout: Post editor not found');
  const allDialogs = document.querySelectorAll('div[role="dialog"]');
  console.error(`   Total dialogs found: ${allDialogs.length}`);
  allDialogs.forEach((d, i) => {
    const label = d.getAttribute('aria-label') || 'no label';
    const editables = d.querySelectorAll('[contenteditable="true"]');
    console.error(`   Dialog[${i}]: aria-label="${label}", contenteditable count: ${editables.length}`);
  });

  // Also check document-wide
  const allEditors = document.querySelectorAll('[contenteditable="true"][role="textbox"]');
  console.error(`   Document-wide textbox editors: ${allEditors.length}`);
  allEditors.forEach((el, i) => {
    console.error(`   [${i}] placeholder: "${el.getAttribute('aria-placeholder')}", visible: ${el.offsetParent !== null}`);
  });

  return null;
}

/**
 * Find and click the "Post" button
 * @returns {Promise<Object>} Result
 */
export async function findAndClickPostButton() {
  console.log('🔍 Searching for the "Post" button...');
  await sleep(1500);

  const postButtons = Array.from(
    document.querySelectorAll('div[role="button"]')
  );

  for (const button of postButtons) {
    const buttonText = button.innerText;
    if (
      buttonText === 'Post' &&
      button.getAttribute('aria-disabled') !== 'true'
    ) {
      const isInDialog = button.closest('div[role="dialog"]');
      if (isInDialog) {
        console.log('✅ Found "Post" button. Clicking...');
        button.click();
        return { success: true, message: 'Post button clicked.' };
      }
    }
  }

  console.error('❌ "Post" button not found.');
  return { success: false, message: '"Post" button not found.' };
}

/**
 * Wait for the post modal to close after posting
 * @param {number} maxWaitMs - Maximum wait time
 * @returns {Promise<Object>} Result
 */
export async function waitForPostModalToClose(maxWaitMs = 30000) {
  console.log('⏳ Waiting for post modal to close...');
  const startTime = Date.now();
  const checkInterval = 500;

  while (Date.now() - startTime < maxWaitMs) {
    const dialog = document.querySelector('div[role="dialog"]');

    if (!dialog) {
      console.log('✅ Post modal closed successfully!');
      return { success: true, message: 'Modal closed' };
    }

    // Check for error messages
    const errorMessages = dialog.querySelectorAll('[role="alert"], [aria-live="assertive"]');
    for (const msg of errorMessages) {
      const text = msg.innerText?.toLowerCase() || '';
      if (text.includes('error') || text.includes('failed') || text.includes("couldn't")) {
        console.error('❌ Error detected in post modal:', msg.innerText);
        return { success: false, message: `Post error: ${msg.innerText}` };
      }
    }

    await sleep(checkInterval);
  }

  console.warn('⚠️ Timeout waiting for post modal to close');
  return { success: false, message: 'Timeout waiting for modal to close' };
}

/**
 * Handle "Leave site?" confirmation dialog that may appear after closing composer
 * @returns {Promise<void>}
 */
async function handleLeaveSiteDialog() {
  // Check for "Leave site?" dialog - look for dialog with Leave/Cancel buttons
  const dialogs = document.querySelectorAll('div[role="dialog"]');

  for (const dialog of dialogs) {
    if (dialog.offsetParent === null) continue;

    const dialogText = dialog.textContent?.toLowerCase() || '';

    // Check if this is a "Leave site?" confirmation
    if (dialogText.includes('leave site') || dialogText.includes('changes you made')) {
      console.log('🔄 [Modal] Found "Leave site?" confirmation dialog');

      // Find and click "Leave" button
      const leaveBtn = Array.from(dialog.querySelectorAll('div[role="button"], button')).find(
        btn => btn.textContent?.trim() === 'Leave' && btn.offsetParent !== null
      );

      if (leaveBtn) {
        console.log('🔄 [Modal] Clicking "Leave" button...');
        leaveBtn.click();
        await sleep(1000);
        return;
      }
    }
  }

  // Also check for standalone "Leave" button outside dialogs
  const standaloneLeave = Array.from(document.querySelectorAll('div[role="button"], button')).find(
    btn => {
      const text = btn.textContent?.trim();
      return text === 'Leave' && btn.offsetParent !== null;
    }
  );

  if (standaloneLeave) {
    console.log('🔄 [Modal] Found standalone "Leave" button, clicking...');
    standaloneLeave.click();
    await sleep(1000);
  }
}

/**
 * Close the post modal by clicking outside it (on the backdrop)
 * Used primarily for dry run mode
 * @param {number} maxAttempts - Maximum retry attempts
 * @returns {Promise<Object>} Result
 */
export async function closePostModal(maxAttempts = 5) {
  console.log('🔄 [Modal] Attempting to close post modal...');

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    console.log(`🔄 [Modal] Close attempt ${attempt}/${maxAttempts}`);

    // Find the dialog first
    const dialog = document.querySelector('div[role="dialog"]');
    if (!dialog) {
      console.log('✅ [Modal] No dialog found - already closed');
      return { success: true, method: 'already_closed' };
    }

    // Method 1: Click the X button - try multiple selectors
    // IMPORTANT: Search in DOCUMENT not dialog - FB puts close button outside dialog element
    const closeButtonSelectors = [
      'div[aria-label="Close composer dialogue"][role="button"]',
      'div[aria-label="Close composer dialog"][role="button"]',
      'div[aria-label*="Close composer"][role="button"]',
      'div[aria-label*="Close"][role="button"]',
      '[aria-label*="close" i][role="button"]',
    ];

    let closeBtn = null;
    for (const selector of closeButtonSelectors) {
      // Search document-wide first (FB puts close button outside dialog)
      const buttons = document.querySelectorAll(selector);
      for (const btn of buttons) {
        if (btn.offsetParent !== null) {
          console.log(`🔄 [Modal] Found X button with selector: ${selector}`);
          closeBtn = btn;
          break;
        }
      }
      if (closeBtn) break;
    }

    if (closeBtn) {
      console.log('🔄 [Modal] Clicking X button to close...');
      closeBtn.click();
      await sleep(1500); // Longer wait for FB animation

      // Check for "Discard post?" confirmation dialog
      const discardBtn = document.querySelector('div[aria-label="Discard"][role="button"]');
      if (discardBtn && discardBtn.offsetParent !== null) {
        console.log('🔄 [Modal] Found "Discard" confirmation, clicking...');
        discardBtn.click();
        await sleep(1500);
      }

      // Check for "Leave site?" / "Leave" confirmation dialog
      const leaveBtn = Array.from(document.querySelectorAll('div[role="button"], button')).find(
        btn => btn.textContent?.trim() === 'Leave' && btn.offsetParent !== null
      );
      if (leaveBtn) {
        console.log('🔄 [Modal] Found "Leave" confirmation, clicking...');
        leaveBtn.click();
        await sleep(1500);
      }

      // Check if dialog is gone OR not visible (FB may keep hidden elements in DOM)
      const dialogCheck = document.querySelector('div[role="dialog"]');
      const isDialogVisible = dialogCheck && dialogCheck.offsetParent !== null;

      if (!dialogCheck || !isDialogVisible) {
        console.log('✅ [Modal] Closed via X button');
        // Final check: wait and handle any late-appearing "Leave site?" dialog
        await sleep(1000);
        await handleLeaveSiteDialog();
        return { success: true, method: 'x_button' };
      } else {
        console.log('⚠️ [Modal] Dialog still present after X click, trying other methods...');
      }
    } else {
      console.log('⚠️ [Modal] X button not found, trying other methods...');
    }

    // Method 2: Press Escape key
    console.log('🔄 [Modal] Trying Escape key...');
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true
    }));
    await sleep(1000);

    const dialogCheckEsc = document.querySelector('div[role="dialog"]');
    const isEscDialogVisible = dialogCheckEsc && dialogCheckEsc.offsetParent !== null;
    if (!dialogCheckEsc || !isEscDialogVisible) {
      console.log('✅ [Modal] Closed via Escape key');
      await sleep(1000);
      await handleLeaveSiteDialog();
      return { success: true, method: 'escape_key' };
    }

    // Method 3: Click outside the modal - improved positioning
    const dialogRect = dialog.getBoundingClientRect();
    // Try clicking far to the right of the screen where there's usually empty space
    const clickX = Math.min(window.innerWidth - 20, dialogRect.right + 100);
    const clickY = dialogRect.top + 100;

    if (clickX > dialogRect.right && clickY > 0) {
      console.log(`🔄 [Modal] Clicking outside modal at (${clickX}, ${clickY})...`);

      const elementAtPoint = document.elementFromPoint(clickX, clickY);
      if (elementAtPoint && !dialog.contains(elementAtPoint)) {
        elementAtPoint.click();
        await sleep(800);

        const dialogCheck = document.querySelector('div[role="dialog"]');
        if (!dialogCheck) {
          console.log('✅ [Modal] Closed by clicking outside');
          await sleep(1000);
          await handleLeaveSiteDialog();
          return { success: true, method: 'click_outside' };
        }
      }
    }

    await sleep(500);
  }

  // Final attempt: handle any remaining "Leave site?" dialog
  await handleLeaveSiteDialog();

  console.warn('⚠️ [Modal] Failed to close after all attempts');
  return { success: false, error: 'Could not close modal' };
}
