/**
 * Button Detection DOM Helpers
 * Handles finding like, comment, and friend buttons on Facebook
 */

import { isProcessed } from './dry-run-tracker.js';

/**
 * Find the main Like button for a group post
 * Must have the icon element to distinguish from reaction count area
 * @param {boolean} excludeProcessed - Skip elements marked as processed in dry run
 * @returns {Element|null}
 */
export function findMainLikeButton(excludeProcessed = false) {
  const likeButtons = document.querySelectorAll('div[aria-label="Like"][role="button"]');
  return Array.from(likeButtons).find(button =>
    button.querySelector('i[data-visualcompletion="css-img"]') &&
    button.offsetParent !== null &&
    !isAlreadyLiked(button) &&
    (!excludeProcessed || !isProcessed(button))
  ) || null;
}

/**
 * Find Like button for newsfeed posts
 * Requires icon element and checks parent post container
 * @param {boolean} excludeProcessed - Skip elements marked as processed in dry run
 * @returns {Element|null}
 */
export function findNewsfeedLikeButton(excludeProcessed = false) {
  const likeButtons = document.querySelectorAll('div[aria-label="Like"][role="button"]');

  // First try: find button with icon (most reliable)
  const mainLikeButton = Array.from(likeButtons).find(button =>
    button.querySelector('i[data-visualcompletion="css-img"]') &&
    button.offsetParent !== null &&
    !isAlreadyLiked(button) &&
    (!excludeProcessed || !isProcessed(button))
  );

  if (mainLikeButton) {
    return mainLikeButton;
  }

  // Fallback: try various selectors with parent post check
  const selectors = [
    'div[aria-label="Like"][role="button"]',
    'div[aria-label^="Like"][role="button"]',
    'span[aria-label="Like"]',
    '[aria-label="Like"]'
  ];

  for (const selector of selectors) {
    try {
      const buttons = document.querySelectorAll(selector);
      for (const button of buttons) {
        if (
          button.offsetParent !== null &&
          !isAlreadyLiked(button) &&
          (!excludeProcessed || !isProcessed(button))
        ) {
          // Must be inside a post container
          const parentPost = button.closest('[role="article"], [data-testid="story-subtitle"], [role="feed"]');
          if (parentPost) {
            return button;
          }
        }
      }
    } catch (e) {
      continue;
    }
  }

  return null;
}

/**
 * Check if a button indicates already liked state
 * @param {Element} button
 * @returns {boolean}
 */
function isAlreadyLiked(button) {
  const ariaLabel = button.getAttribute('aria-label') || '';
  const ariaPressed = button.getAttribute('aria-pressed');

  return (
    ariaLabel.toLowerCase().includes('unlike') ||
    ariaLabel.toLowerCase().includes('remove like') ||
    ariaPressed === 'true'
  );
}

/**
 * Find Add Friend buttons
 * @param {boolean} excludeProcessed - Skip elements marked as processed in dry run
 * @returns {Element[]}
 */
export function findAddFriendButtons(excludeProcessed = false) {
  const buttons = [];
  const potentialButtons = document.querySelectorAll('div[role="button"], span[role="button"]');

  for (const button of potentialButtons) {
    const text = button.innerText?.toLowerCase() || '';
    const ariaLabel = button.getAttribute('aria-label')?.toLowerCase() || '';

    if (
      (text === 'add friend' || ariaLabel.includes('add friend')) &&
      button.offsetParent !== null &&
      (!excludeProcessed || !isProcessed(button))
    ) {
      buttons.push(button);
    }
  }

  return buttons;
}

/**
 * Find Comment button on a post
 * @param {Element} postElement - The post container element
 * @returns {Element|null}
 */
export function findCommentButton(postElement) {
  if (!postElement) return null;

  const commentButtons = postElement.querySelectorAll('div[aria-label*="Comment"][role="button"], div[aria-label*="comment"][role="button"]');

  for (const button of commentButtons) {
    if (button.offsetParent !== null) {
      return button;
    }
  }

  return null;
}

/**
 * Get all visible posts on the page
 * @returns {Element[]}
 */
export function getVisiblePosts() {
  const posts = document.querySelectorAll('[role="article"], [data-pagelet*="FeedUnit"]');
  return Array.from(posts).filter(post => post.offsetParent !== null);
}
