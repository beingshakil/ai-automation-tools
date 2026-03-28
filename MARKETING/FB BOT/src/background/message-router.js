/**
 * Background Message Router
 * Routes incoming messages to appropriate handlers
 */

import { MESSAGE_TYPES, broadcast } from '../shared/messaging.js';
import {
  getProcessingState,
  getStateSnapshot,
  requestStop,
} from '../features/processing/state.js';
import { broadcastStateChange } from '../features/processing/progress.js';

/**
 * Message handlers map
 */
const handlers = {};

/**
 * Register a message handler
 * @param {string} action - Action type
 * @param {Function} handler - Handler function
 */
export function registerHandler(action, handler) {
  handlers[action] = handler;
}

/**
 * Set up the message listener
 */
export function setupMessageRouter() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const { action } = message;

    // Handle getProcessingState
    if (action === MESSAGE_TYPES.GET_PROCESSING_STATE) {
      sendResponse({ state: getStateSnapshot() });
      return true;
    }

    // Handle stopProcessing
    if (action === MESSAGE_TYPES.STOP_PROCESSING) {
      requestStop();
      broadcastStateChange({ isStopped: true, isActive: false });
      sendResponse({ status: 'stopping' });
      return true;
    }

    // Handle getMediaDataURL
    if (action === MESSAGE_TYPES.GET_MEDIA_DATA_URL || action === 'getMediaDataURL') {
      const mediaUrl = chrome.runtime.getURL(message.path);
      fetch(mediaUrl)
        .then((response) => response.blob())
        .then((blob) => {
          const reader = new FileReader();
          reader.onloadend = () => sendResponse({ dataURL: reader.result });
          reader.readAsDataURL(blob);
        })
        .catch((error) => sendResponse({ error: error.message }));
      return true;
    }

    // Check for registered handlers
    const handler = handlers[action];
    if (handler) {
      try {
        const result = handler(message, sender);

        if (result instanceof Promise) {
          result
            .then(sendResponse)
            .catch((error) => {
              console.error(`Handler error for ${action}:`, error);
              sendResponse({ error: error.message });
            });
          return true;
        }

        if (result !== undefined) {
          sendResponse(result);
        }
      } catch (error) {
        console.error(`Handler error for ${action}:`, error);
        sendResponse({ error: error.message });
      }
    }

    return true;
  });
}
