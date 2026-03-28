/**
 * Messaging Protocol
 * Defines message types and helpers for cross-context communication
 */

// Message types for background script commands
export const MESSAGE_TYPES = {
  // Background commands (from UI → Background)
  START_PROCESSING: 'startProcessing',
  STOP_PROCESSING: 'stopProcessing',
  GET_PROCESSING_STATE: 'getProcessingState',
  GET_MEDIA_DATA_URL: 'getMediaDataURL',

  // Background broadcasts (from Background → UI)
  PROGRESS_UPDATE: 'progressUpdate',
  COUNTDOWN_UPDATE: 'countdownUpdate',
  PROCESSING_COMPLETE: 'processingComplete',
  STATE_CHANGED: 'stateChanged',

  // Content script commands (from Background → Content)
  CREATE_POST: 'createPost',
  PASTE_CONTENT: 'pasteContent',
  LIKE_POSTS: 'likePosts',
  COMMENT_ON_POSTS: 'commentOnPosts',
  ADD_FRIENDS: 'addFriends',
  SCROLL_TO_TOP: 'scrollToTop',
  SCROLL_PAST_OWN_POST: 'scrollPastOwnPost',
  SCROLL_RANDOM: 'scrollRandom',
  GO_TO_NEWSFEED: 'goToNewsfeed',
  GO_TO_FRIEND_SUGGESTIONS: 'goToFriendSuggestions',
};

/**
 * Create a message object
 * @param {string} type - Message type from MESSAGE_TYPES
 * @param {Object} data - Message payload
 * @returns {Object} Message object
 */
export function createMessage(type, data = {}) {
  return {
    action: type,
    data,
    timestamp: Date.now(),
  };
}

/**
 * Send a message to the background script
 * @param {Object} message - Message object (with action property)
 * @returns {Promise<*>} Response from background
 */
export async function sendToBackground(message) {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch (error) {
    console.error(`[Messaging] Error sending to background:`, error);
    return null;
  }
}

/**
 * Send a message to a content script in a specific tab
 * @param {number} tabId - Tab ID
 * @param {Object} message - Message object
 * @returns {Promise<*>} Response from content script
 */
export async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    console.error(`[Messaging] Error sending to tab ${tabId}:`, error);
    return null;
  }
}

/**
 * Broadcast a message to all extension contexts (popup, options, etc.)
 * Used by background script to notify UI of state changes
 * @param {Object} message - Message object
 */
export function broadcast(message) {
  chrome.runtime.sendMessage(message).catch(() => {
    // Ignore errors when no listeners are available
  });
}

/**
 * Create a message listener setup function
 * @param {Object} handlers - Object mapping action types to handler functions
 * @returns {Function} The listener function (for removal if needed)
 */
export function createMessageListener(handlers) {
  const listener = (message, sender, sendResponse) => {
    const handler = handlers[message.action];

    if (handler) {
      try {
        const result = handler(message, sender);

        // Handle async handlers
        if (result instanceof Promise) {
          result
            .then(sendResponse)
            .catch((error) => {
              console.error(`[Messaging] Handler error for ${message.action}:`, error);
              sendResponse({ error: error.message });
            });
          return true; // Keep channel open for async response
        }

        // Sync handler
        if (result !== undefined) {
          sendResponse(result);
        }
      } catch (error) {
        console.error(`[Messaging] Handler error for ${message.action}:`, error);
        sendResponse({ error: error.message });
      }
    }

    return true; // Always return true to keep channel open
  };

  chrome.runtime.onMessage.addListener(listener);
  return listener;
}

/**
 * Remove a message listener
 * @param {Function} listener - The listener function to remove
 */
export function removeMessageListener(listener) {
  if (listener) {
    chrome.runtime.onMessage.removeListener(listener);
  }
}
