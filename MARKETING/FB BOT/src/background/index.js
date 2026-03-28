/**
 * Background Script Entry Point
 * Service worker for the extension
 */

import { MESSAGE_TYPES } from '../shared/messaging.js';
import { setupMessageRouter, registerHandler } from './message-router.js';
import { handleStartProcessing } from './handlers/processing.js';

// Extension installed
chrome.runtime.onInstalled.addListener(() => {
  console.log('✅ Random FB Group Poster installed successfully');
});

// Register message handlers
registerHandler(MESSAGE_TYPES.START_PROCESSING, handleStartProcessing);
registerHandler('startProcessing', handleStartProcessing); // Backward compatibility

// Set up message router
setupMessageRouter();

console.log('🚀 Background script initialized');
