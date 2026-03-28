/**
 * Content Script Entry Point
 * Handles messages from background and executes DOM actions
 */

import { sleep } from '../shared/utils/delay.js';
import { goToNewsfeed, goToFriendSuggestions } from './dom/navigation.js';
import { scrollToTop, scrollRandom, scrollPastOwnPost, scrollToElement } from './dom/scrolling.js';
import { findAndClickComposer, waitForEditor, findAndClickPostButton, waitForPostModalToClose, closePostModal } from './dom/composer.js';
import { findMainLikeButton, findNewsfeedLikeButton, findAddFriendButtons, findCommentButton, getVisiblePosts } from './dom/buttons.js';
import { startDryRunSession, markAsProcessed, getProcessedCount } from './dom/dry-run-tracker.js';

// Message listener
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  handleMessage(request).then(sendResponse);
  return true;
});

/**
 * Handle incoming messages
 */
async function handleMessage(request) {
  const { action } = request;

  switch (action) {
    case 'createPost':
      return await findAndClickComposer();

    case 'pasteContent':
      return await pasteAndPostContent(request.content, request.mediaPath, request.isDryRun);

    case 'likePosts':
      return await likePosts(request.count, request.isDryRun, request.isNewsfeed);

    case 'commentOnPosts':
      return await commentOnPosts(request.comment, request.count, request.isDryRun);

    case 'addFriends':
      return await addFriends(request.count, request.isDryRun);

    case 'scrollToTop':
      return scrollToTop();

    case 'scrollPastOwnPost':
      return await scrollPastOwnPost();

    case 'scrollRandom':
      return scrollRandom();

    case 'goToNewsfeed':
      return await goToNewsfeed();

    case 'goToFriendSuggestions':
      return await goToFriendSuggestions();

    default:
      return { success: false, error: `Unknown action: ${action}` };
  }
}

/**
 * Paste content and post
 */
async function pasteAndPostContent(content, mediaPath, isDryRun) {
  console.log(`📋 Dry Run Mode: ${isDryRun ? 'ENABLED' : 'DISABLED'}`);

  // Show indicator for dry run
  if (isDryRun) {
    setDryRunIndicator(true);
  }

  const editor = await waitForEditor();
  if (!editor) {
    if (isDryRun) setDryRunIndicator(false);
    return { success: false, message: 'Post editor not found.' };
  }

  try {
    editor.focus();
    editor.click();
    await sleep(500);

    // Clear existing content
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    await sleep(300);

    // Paste content
    const contentHtml = content.replace(/\n/g, '<br>');
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', content);
    dataTransfer.setData('text/html', contentHtml);

    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dataTransfer,
    });

    editor.dispatchEvent(pasteEvent);
    await sleep(800);

    // Attach media if provided (both dry run and real mode)
    if (mediaPath) {
      await attachMedia(mediaPath);
    }

    // Don't click Post button if dry run - everything else is the same
    if (isDryRun) {
      console.log('🧪 DRY RUN: Content and media prepared, skipping Post button click');
      highlightElementEnhanced(editor, 'post', 1);

      // Show content preview for longer
      await sleep(3000);

      // Use robust modal closing
      console.log('🔄 [Dry Run] Closing post modal...');
      const modalCloseResult = await closePostModal();

      if (!modalCloseResult.success) {
        console.warn('⚠️ [Dry Run] Could not close modal automatically');
      } else {
        console.log('✅ [Dry Run] Modal closed successfully via:', modalCloseResult.method);
      }

      // Wait extra time to ensure modal is fully closed before next action
      await sleep(2000);

      // Verify modal is actually gone - this is critical before proceeding
      // Check both existence AND visibility (FB may keep hidden elements in DOM)
      const remainingDialog = document.querySelector('div[role="dialog"]');
      const isDialogVisible = remainingDialog && remainingDialog.offsetParent !== null;
      if (isDialogVisible) {
        console.error('❌ [Dry Run] Dialog still visible - cannot proceed to next action');
        setDryRunIndicator(false);
        return {
          success: false,
          message: 'Modal failed to close - cannot proceed',
          modalClosed: false
        };
      }

      setDryRunIndicator(false);
      console.log('✅ [Dry Run] Post action complete, ready for next action');
      return {
        success: true,
        message: 'Dry run - content prepared but not posted',
        modalClosed: true
      };
    }

    // Click post button
    const postResult = await findAndClickPostButton();
    if (!postResult.success) {
      return postResult;
    }

    // Wait for modal to close
    const closeResult = await waitForPostModalToClose();
    return closeResult;

  } catch (error) {
    console.error('❌ Error posting content:', error);
    if (isDryRun) setDryRunIndicator(false);
    return { success: false, message: error.message };
  }
}

/**
 * Like posts
 */
async function likePosts(targetCount, isDryRun, isNewsfeed) {
  console.log(`❤️ Liking ${targetCount} posts (isNewsfeed: ${isNewsfeed}, dryRun: ${isDryRun})`);

  // Start fresh tracking session for dry run
  if (isDryRun) {
    startDryRunSession();
    setDryRunIndicator(true);
  }

  let likedCount = 0;
  let scrollAttempts = 0;
  const maxScrollAttempts = 10;
  let consecutiveNoButtonFound = 0;
  const maxConsecutiveNoButton = 3;

  while (likedCount < targetCount && scrollAttempts < maxScrollAttempts) {
    const findButton = isNewsfeed ? findNewsfeedLikeButton : findMainLikeButton;
    // Pass excludeProcessed=true when in dry run mode
    const likeButton = findButton(isDryRun);

    if (likeButton) {
      consecutiveNoButtonFound = 0;
      scrollToElement(likeButton);
      await sleep(500);

      if (isDryRun) {
        // Mark as processed BEFORE highlighting
        markAsProcessed(likeButton);
        highlightElementEnhanced(likeButton, 'like', likedCount + 1);
        console.log(`🧪 DRY RUN: Would like post ${likedCount + 1} (tracked: ${getProcessedCount()})`);

        // Scroll past processed element to find new ones
        window.scrollBy({ top: 200, behavior: 'smooth' });
        await sleep(500);
      } else {
        likeButton.click();
        console.log(`❤️ Liked post ${likedCount + 1}`);
      }

      likedCount++;
      await sleep(1000 + Math.random() * 1000);
    } else {
      consecutiveNoButtonFound++;

      // If we can't find new buttons multiple times, scroll more aggressively
      if (consecutiveNoButtonFound >= maxConsecutiveNoButton) {
        console.log(`⚠️ No new buttons found ${consecutiveNoButtonFound}x, scrolling...`);
        window.scrollBy({ top: window.innerHeight * 0.7, behavior: 'smooth' });
        await sleep(2000);
        scrollAttempts++;
        consecutiveNoButtonFound = 0;
      } else {
        // Small scroll to find more
        window.scrollBy({ top: window.innerHeight * 0.3, behavior: 'smooth' });
        await sleep(1500);
      }
    }
  }

  // Hide indicator at end
  if (isDryRun) {
    setDryRunIndicator(false);
  }

  return { success: likedCount > 0, likedCount };
}

/**
 * Comment on posts
 */
async function commentOnPosts(commentText, targetCount, isDryRun) {
  console.log(`💬 Commenting on ${targetCount} posts (dryRun: ${isDryRun})`);

  // Start fresh tracking session for dry run
  if (isDryRun) {
    startDryRunSession();
    setDryRunIndicator(true);
  }

  let commentedCount = 0;
  let scrollAttempts = 0;
  const maxScrollAttempts = 10;

  while (commentedCount < targetCount && scrollAttempts < maxScrollAttempts) {
    const posts = getVisiblePosts();

    for (const post of posts) {
      if (commentedCount >= targetCount) break;

      try {
        // Find the Comment button on the post (not the input - it's hidden by default)
        const commentButton = findCommentButton(post);

        if (!commentButton) continue;

        // Skip if already processed in dry run
        if (isDryRun && post.dataset.dryRunCommented === 'true') {
          continue;
        }

        scrollToElement(commentButton);
        await sleep(500);

        if (isDryRun) {
          // Mark this post as processed
          post.dataset.dryRunCommented = 'true';
          markAsProcessed(commentButton);
          highlightElementEnhanced(commentButton, 'comment', commentedCount + 1);
          console.log(`🧪 DRY RUN: Would comment on post ${commentedCount + 1}`);
          commentedCount++;
          await sleep(2000);

          // Scroll past to find more posts
          window.scrollBy({ top: 200, behavior: 'smooth' });
          await sleep(500);
        } else {
          // Click comment button to reveal the input
          commentButton.click();
          await sleep(1000);

          // Now find the comment input that should have appeared
          const commentInput = post.querySelector('div[contenteditable="true"][role="textbox"]');

          if (commentInput) {
            commentInput.click();
            commentInput.focus();
            await sleep(300);

            document.execCommand('insertText', false, commentText);
            await sleep(500);

            // Press Enter to submit
            const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
            commentInput.dispatchEvent(enterEvent);
            console.log(`💬 Commented on post ${commentedCount + 1}`);
            commentedCount++;
            await sleep(2000);
          } else {
            console.warn('⚠️ Comment input not found after clicking button');
          }
        }
      } catch (error) {
        console.error('Error commenting:', error);
      }
    }

    // If we haven't reached target, scroll to find more posts
    if (commentedCount < targetCount) {
      window.scrollBy({ top: window.innerHeight * 0.5, behavior: 'smooth' });
      scrollAttempts++;
      await sleep(1500);
    }
  }

  // Hide indicator at end
  if (isDryRun) {
    setDryRunIndicator(false);
  }

  return { success: commentedCount > 0, commentedCount };
}

/**
 * Add friends
 */
async function addFriends(targetCount, isDryRun) {
  console.log(`👥 Adding ${targetCount} friends (dryRun: ${isDryRun})`);

  // Start fresh tracking session for dry run
  if (isDryRun) {
    startDryRunSession();
    setDryRunIndicator(true);
  }

  let addedCount = 0;
  let scrollAttempts = 0;
  const maxScrollAttempts = 10;

  while (addedCount < targetCount && scrollAttempts < maxScrollAttempts) {
    // Pass excludeProcessed=true when in dry run mode
    const buttons = findAddFriendButtons(isDryRun);

    if (buttons.length > 0) {
      const button = buttons[0];
      scrollToElement(button);
      await sleep(500);

      if (isDryRun) {
        markAsProcessed(button);
        highlightElementEnhanced(button, 'friend', addedCount + 1);
        console.log(`🧪 DRY RUN: Would add friend ${addedCount + 1} (tracked: ${getProcessedCount()})`);

        // Scroll past the processed button
        window.scrollBy({ top: 150, behavior: 'smooth' });
        await sleep(500);
      } else {
        button.click();
        console.log(`👥 Added friend ${addedCount + 1}`);
      }

      addedCount++;
      await sleep(1500);
    } else {
      // Scroll to find more
      window.scrollBy({ top: window.innerHeight * 0.5, behavior: 'smooth' });
      await sleep(2000);
      scrollAttempts++;
    }
  }

  // Hide indicator at end
  if (isDryRun) {
    setDryRunIndicator(false);
  }

  return { success: addedCount > 0, addedCount };
}

/**
 * Attach media to post
 */
async function attachMedia(mediaPath) {
  if (!mediaPath) return;

  console.log(`🖼️ Attaching media: ${mediaPath}`);

  try {
    const dialog = document.querySelector('div[role="dialog"]');
    if (!dialog) {
      console.error('❌ No dialog found for media attachment');
      return;
    }

    // Get media data from background
    console.log('📁 Fetching media data...');
    const response = await chrome.runtime.sendMessage({
      action: 'getMediaDataURL',
      path: mediaPath,
    });

    if (!response?.dataURL) {
      console.error('❌ Failed to get media data URL');
      return;
    }

    console.log('📥 Got media data, creating file...');

    const blob = await fetch(response.dataURL).then(r => r.blob());
    const fileName = mediaPath.split('/').pop() || 'media.jpg';
    const file = new File([blob], fileName, { type: blob.type });

    // Attach media via file input (programmatic - no dialog opens)
    const success = await attachMediaViaFileInput(dialog, file);

    if (success) {
      console.log('✅ Media attached successfully');
    } else {
      console.warn('⚠️ Media attachment may have failed');
    }

  } catch (error) {
    console.error('Error attaching media:', error);
  }
}

/**
 * Attach media by programmatically setting file input (no dialog opens)
 * This clicks the Photo/Video button to create a file input, then sets files directly
 */
async function attachMediaViaFileInput(dialog, file) {
  try {
    // Step 1: Find and click Photo/Video button to create file input
    const photoButtonSelectors = [
      'div[aria-label="Photo/video"][role="button"]',
      'div[aria-label*="Photo/video"]',
      'div[aria-label*="Photo/Video"]',
      'div[aria-label*="Add photos/videos"]',
      'div[aria-label*="Add photo"]',
      '[aria-label*="Photo"][role="button"]',
    ];

    let photoButton = null;
    for (const selector of photoButtonSelectors) {
      photoButton = dialog?.querySelector(selector) || document.querySelector(selector);
      if (photoButton && photoButton.offsetParent !== null) {
        console.log(`📷 Found Photo/Video button: ${selector}`);
        break;
      }
    }

    if (photoButton) {
      console.log('📷 Clicking Photo/Video button...');
      photoButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await sleep(300);
      photoButton.click();
      await sleep(1500);
    } else {
      console.log('ℹ️ Photo/Video button not found, looking for file input directly...');
    }

    // Step 2: Find file input element (Facebook creates this after button click)
    let fileInput = null;
    const fileInputSelectors = [
      'div[role="dialog"] input[type="file"]',
      'input[type="file"][accept*="image"]',
      'input[type="file"][accept*="video"]',
      'input[type="file"]',
    ];

    for (let attempt = 0; attempt < 10; attempt++) {
      for (const selector of fileInputSelectors) {
        const inputs = document.querySelectorAll(selector);
        for (const input of inputs) {
          const accept = input.getAttribute('accept') || '';
          if (accept.includes('image') || accept.includes('video') || accept === '*' || inputs.length === 1) {
            fileInput = input;
            break;
          }
        }
        if (fileInput) break;
      }
      if (fileInput) break;
      await sleep(200);
    }

    if (!fileInput) {
      console.error('❌ Could not find file input element');
      return false;
    }

    console.log('✅ File input found, setting file programmatically...');

    // Step 3: Set files directly on input (bypasses file dialog)
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    fileInput.files = dataTransfer.files;

    // Step 4: Dispatch events to notify Facebook
    fileInput.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    fileInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

    console.log('✅ File set on input element');
    return true;

  } catch (error) {
    console.error('❌ Error in file input method:', error);
    return false;
  }
}

/**
 * Enhanced highlight for dry run visualization
 * Creates a persistent, noticeable indicator
 * @param {Element} element - Element to highlight
 * @param {string} actionType - Type of action: 'like', 'comment', 'friend', 'post'
 * @param {number} sequenceNumber - The sequence number for this action
 */
function highlightElementEnhanced(element, actionType, sequenceNumber) {
  if (!element) return;

  // Color mapping for different actions
  const colors = {
    like: { bg: 'rgba(255, 0, 100, 0.3)', border: '#ff0064' },
    comment: { bg: 'rgba(0, 132, 255, 0.3)', border: '#0084ff' },
    friend: { bg: 'rgba(66, 183, 42, 0.3)', border: '#42b72a' },
    post: { bg: 'rgba(255, 193, 7, 0.3)', border: '#ffc107' },
    media: { bg: 'rgba(156, 39, 176, 0.3)', border: '#9c27b0' },  // Purple for media
  };

  const color = colors[actionType] || colors.like;

  // Store original styles
  const originalOutline = element.style.outline;
  const originalBoxShadow = element.style.boxShadow;

  // Apply enhanced highlight
  element.style.outline = `3px solid ${color.border}`;
  element.style.boxShadow = `0 0 15px ${color.border}, inset 0 0 30px ${color.bg}`;

  // Inject animation CSS if not present
  if (!document.getElementById('fb-bot-dry-run-styles')) {
    const styleSheet = document.createElement('style');
    styleSheet.id = 'fb-bot-dry-run-styles';
    styleSheet.textContent = `
      @keyframes fbBotPulse {
        0% { transform: scale(0.8); opacity: 0; }
        50% { transform: scale(1.1); }
        100% { transform: scale(1); opacity: 1; }
      }
      .fb-bot-dry-run-badge {
        pointer-events: none;
        animation: fbBotPulse 0.4s ease-out;
      }
    `;
    document.head.appendChild(styleSheet);
  }

  // Create badge overlay
  const badge = document.createElement('div');
  badge.className = 'fb-bot-dry-run-badge';
  badge.innerHTML = `<span style="font-weight: bold;">#${sequenceNumber}</span> <span style="font-size: 10px; text-transform: uppercase;">${actionType}</span>`;
  badge.style.cssText = `
    position: fixed;
    background: ${color.border};
    color: white;
    padding: 6px 12px;
    border-radius: 16px;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 13px;
    z-index: 999999;
    box-shadow: 0 2px 10px rgba(0,0,0,0.3);
    display: flex;
    gap: 6px;
    align-items: center;
  `;

  // Position badge near the element
  const rect = element.getBoundingClientRect();
  badge.style.top = `${Math.max(10, rect.top - 35)}px`;
  badge.style.left = `${rect.left}px`;

  document.body.appendChild(badge);

  // Keep highlight for 4 seconds, then fade
  setTimeout(() => {
    element.style.outline = originalOutline;
    element.style.boxShadow = originalBoxShadow;

    // Fade out badge
    if (badge.parentElement) {
      badge.style.transition = 'opacity 0.5s';
      badge.style.opacity = '0';
      setTimeout(() => badge.remove(), 500);
    }
  }, 4000);
}

/**
 * Global dry run indicator state
 */
let dryRunIndicator = null;

/**
 * Show or hide the global dry run indicator
 * @param {boolean} show - Whether to show the indicator
 */
function setDryRunIndicator(show) {
  if (show && !dryRunIndicator) {
    dryRunIndicator = document.createElement('div');
    dryRunIndicator.id = 'fb-bot-dry-run-indicator';
    dryRunIndicator.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px;">
        <span style="font-size: 20px;">&#x1F9EA;</span>
        <div>
          <div style="font-weight: bold; font-size: 14px;">DRY RUN MODE</div>
          <div style="font-size: 11px; opacity: 0.9;">No actions will be executed</div>
        </div>
      </div>
    `;
    dryRunIndicator.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, #ff9800 0%, #f57c00 100%);
      color: white;
      padding: 14px 20px;
      border-radius: 12px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      z-index: 999999;
      box-shadow: 0 4px 20px rgba(255, 152, 0, 0.5);
      animation: fbBotSlideIn 0.3s ease-out;
    `;

    // Add slide-in animation if not present
    if (!document.getElementById('fb-bot-indicator-styles')) {
      const style = document.createElement('style');
      style.id = 'fb-bot-indicator-styles';
      style.textContent = `
        @keyframes fbBotSlideIn {
          from { transform: translateX(120px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      `;
      document.head.appendChild(style);
    }

    document.body.appendChild(dryRunIndicator);
  } else if (!show && dryRunIndicator) {
    dryRunIndicator.style.transition = 'opacity 0.3s, transform 0.3s';
    dryRunIndicator.style.opacity = '0';
    dryRunIndicator.style.transform = 'translateX(120px)';
    setTimeout(() => {
      if (dryRunIndicator && dryRunIndicator.parentElement) {
        dryRunIndicator.remove();
      }
      dryRunIndicator = null;
    }, 300);
  }
}

/**
 * Legacy highlight function for backward compatibility
 */
function highlightElement(element, color = 'rgba(255, 193, 7, 0.3)') {
  const originalBg = element.style.backgroundColor;
  element.style.backgroundColor = color;

  setTimeout(() => {
    element.style.backgroundColor = originalBg;
  }, 2000);
}

console.log('📄 Content script loaded');
