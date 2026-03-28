/**
 * Progress Broadcasting
 * Handles broadcasting progress updates to UI contexts
 */

import { MESSAGE_TYPES, broadcast } from '../../shared/messaging.js';
import { getStateSnapshot } from './state.js';

/**
 * Broadcast progress update to all UIs
 * @param {Object} progressData - Progress data to broadcast
 */
export function broadcastProgress(progressData) {
  broadcast({
    action: MESSAGE_TYPES.PROGRESS_UPDATE,
    ...progressData,
  });
}

/**
 * Broadcast countdown update (for cooldown between batches)
 * @param {number} batchNumber - Current batch number
 * @param {number} remainingSeconds - Seconds remaining
 */
export function broadcastCountdown(batchNumber, remainingSeconds) {
  broadcast({
    action: MESSAGE_TYPES.COUNTDOWN_UPDATE,
    batchNumber,
    remainingSeconds,
  });
}

/**
 * Broadcast processing complete
 * @param {Object} completeData - Completion data
 */
export function broadcastComplete(completeData) {
  broadcast({
    action: MESSAGE_TYPES.PROCESSING_COMPLETE,
    ...completeData,
  });
}

/**
 * Broadcast state change
 * @param {Object} stateData - State change data
 */
export function broadcastStateChange(stateData) {
  broadcast({
    action: MESSAGE_TYPES.STATE_CHANGED,
    ...stateData,
  });
}

/**
 * Create progress data object
 * @param {number} current - Current item index (0-based)
 * @param {number} total - Total items
 * @param {string} status - Status message
 * @param {number} successCount - Number of successes
 * @param {number} failedCount - Number of failures
 * @returns {Object} Progress data
 */
export function createProgressData(current, total, status, successCount = 0, failedCount = 0) {
  return {
    current,
    total,
    status,
    successCount,
    failedCount,
    percentage: total > 0 ? Math.round((current / total) * 100) : 0,
  };
}

/**
 * Broadcast simple progress update
 * @param {number} current - Current item (1-based for display)
 * @param {number} total - Total items
 * @param {string} status - Status message
 */
export function updateProgress(current, total, status) {
  const state = getStateSnapshot();
  broadcastProgress({
    current,
    total,
    status,
    successCount: state.successCount,
    failedCount: state.failedCount,
  });
}

/**
 * Broadcast error during processing
 * @param {string} errorMessage - Error message
 */
export function broadcastError(errorMessage) {
  broadcastStateChange({
    error: true,
    message: errorMessage,
  });
}
