/**
 * UI State Synchronization
 * Handles syncing state between UI contexts (popup, options) and background
 */

import { MESSAGE_TYPES, sendToBackground, removeMessageListener } from '../../shared/messaging.js';
import { formatSeconds } from '../../shared/utils/delay.js';

/**
 * UI State Sync Manager
 * Manages message listening and state synchronization
 */
export class UIStateSync {
  /**
   * Create state sync manager
   * @param {UIComponents} uiComponents - UI components manager
   * @param {Object} callbacks - Event callbacks
   */
  constructor(uiComponents, callbacks = {}) {
    this.ui = uiComponents;
    this.callbacks = callbacks;
    this.messageListener = null;
    this.isProcessing = false;
  }

  /**
   * Set up message listener for background updates
   */
  setupMessageListener() {
    // Remove existing listener if any
    this.removeMessageListener();

    this.messageListener = (message, sender, sendResponse) => {
      switch (message.action) {
        case MESSAGE_TYPES.PROGRESS_UPDATE:
          this.handleProgressUpdate(message.data || message);
          break;

        case MESSAGE_TYPES.PROCESSING_COMPLETE:
          this.handleProcessingComplete(message.data || message);
          break;

        case MESSAGE_TYPES.COUNTDOWN_UPDATE:
          this.handleCountdownUpdate(message.data || message);
          break;

        case MESSAGE_TYPES.STATE_CHANGED:
          this.handleStateChanged(message.data || message);
          break;
      }
      return true;
    };

    chrome.runtime.onMessage.addListener(this.messageListener);
  }

  /**
   * Remove message listener
   */
  removeMessageListener() {
    if (this.messageListener) {
      chrome.runtime.onMessage.removeListener(this.messageListener);
      this.messageListener = null;
    }
  }

  /**
   * Handle progress update from background
   * @param {Object} data - Progress data
   */
  handleProgressUpdate(data) {
    this.ui.updateProgress(data);

    if (this.callbacks.onProgressUpdate) {
      this.callbacks.onProgressUpdate(data);
    }
  }

  /**
   * Handle processing complete from background
   * @param {Object} data - Completion data
   */
  handleProcessingComplete(data) {
    console.log('📥 Processing complete:', data);

    if (this.callbacks.onProcessingComplete) {
      this.callbacks.onProcessingComplete(data);
    }
  }

  /**
   * Handle countdown update from background
   * @param {Object} data - Countdown data
   */
  handleCountdownUpdate(data) {
    this.ui.updateCountdown(data);

    if (this.callbacks.onCountdownUpdate) {
      this.callbacks.onCountdownUpdate(data);
    }
  }

  /**
   * Handle state change from background (sync between popup/options)
   * @param {Object} data - State change data
   */
  handleStateChanged(data) {
    console.log('📡 State changed:', data);

    if (data.isStopped) {
      this.isProcessing = false;
      this.ui.toggleProcessingUI(false);
      this.ui.showStatus('Processing stopped', 'info');
    } else if (data.isStarted) {
      this.isProcessing = true;
      this.ui.toggleProcessingUI(true);
      this.ui.showStatus('Processing started...', 'info');
    }

    if (this.callbacks.onStateChanged) {
      this.callbacks.onStateChanged(data);
    }
  }

  /**
   * Check current processing state from background
   * @returns {Promise<Object|null>} Processing state or null
   */
  async checkProcessingState() {
    try {
      const response = await sendToBackground({
        action: MESSAGE_TYPES.GET_PROCESSING_STATE,
      });

      if (response?.state?.isActive) {
        this.isProcessing = true;
        return response.state;
      }

      return null;
    } catch (error) {
      console.error('Error checking processing state:', error);
      return null;
    }
  }

  /**
   * Initialize state sync - check background state and set up listener
   * @returns {Promise<Object|null>} Current processing state if active
   */
  async initialize() {
    this.setupMessageListener();

    const state = await this.checkProcessingState();

    if (state) {
      // Processing is active - restore UI state
      this.ui.toggleProcessingUI(true);
      this.ui.showStatus('Processing resumed...', 'info');

      // Restore progress display
      if (state.totalGroups > 0) {
        this.ui.updateProgressBar(state.currentIndex + 1, state.totalGroups);
        this.ui.updateProgress({
          status: `Processing... (${state.currentIndex + 1}/${state.totalGroups})`,
          current: state.currentIndex + 1,
          total: state.totalGroups,
          successCount: state.successCount,
          failedCount: state.failedCount,
        });
      }

      // Restore countdown if in cooldown
      if (state.countdownState) {
        const { batchNumber, endTime } = state.countdownState;
        const remainingMs = endTime - Date.now();
        if (remainingMs > 0) {
          const timeRemaining = formatSeconds(Math.floor(remainingMs / 1000));
          this.ui.updateCountdown({ batchNumber, timeRemaining });
        }
      }
    }

    return state;
  }

  /**
   * Clean up resources
   */
  cleanup() {
    this.removeMessageListener();
  }
}
