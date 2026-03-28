/**
 * Processing State
 * Centralized state management for background processing
 */

/**
 * Default processing state
 */
const defaultState = {
  isActive: false,
  currentIndex: 0,
  totalGroups: 0,
  assignments: [],
  updatedData: null,
  stopRequested: false,
  countdownState: null,
  successCount: 0,
  failedCount: 0,
  activeTabId: null,
  keepTabOpen: false,
};

/**
 * Processing state singleton
 */
let processingState = { ...defaultState };

/**
 * Get the current processing state
 * @returns {Object} Current state object
 */
export function getProcessingState() {
  return processingState;
}

/**
 * Get a snapshot of the state (for sending to UI)
 * @returns {Object} State snapshot
 */
export function getStateSnapshot() {
  return {
    isActive: processingState.isActive,
    currentIndex: processingState.currentIndex,
    totalGroups: processingState.totalGroups,
    successCount: processingState.successCount,
    failedCount: processingState.failedCount,
    countdownState: processingState.countdownState,
    stopRequested: processingState.stopRequested,
  };
}

/**
 * Reset the processing state to defaults
 */
export function resetProcessingState() {
  processingState = { ...defaultState };
  console.log('🔄 Processing state reset');
}

/**
 * Start processing with given data
 * @param {Object} data - Processing data
 */
export function startProcessing(data) {
  processingState.isActive = true;
  processingState.stopRequested = false;
  processingState.updatedData = data.updatedData;
  processingState.assignments = data.assignments;
  processingState.successCount = 0;
  processingState.failedCount = 0;
  processingState.keepTabOpen = data.keepTabOpen || false;
  processingState.totalGroups = data.assignments?.length || 0;
  processingState.currentIndex = 0;
  processingState.countdownState = null;

  console.log('🚀 Processing started');
}

/**
 * Request processing to stop
 */
export function requestStop() {
  processingState.stopRequested = true;
  console.log('🛑 Stop requested');
}

/**
 * Check if stop was requested
 * @returns {boolean}
 */
export function isStopRequested() {
  return processingState.stopRequested;
}

/**
 * Check if processing is active
 * @returns {boolean}
 */
export function isProcessingActive() {
  return processingState.isActive;
}

/**
 * Set processing active state
 * @param {boolean} active
 */
export function setProcessingActive(active) {
  processingState.isActive = active;
}

/**
 * Update current index
 * @param {number} index
 */
export function setCurrentIndex(index) {
  processingState.currentIndex = index;
}

/**
 * Increment success count
 */
export function incrementSuccess() {
  processingState.successCount++;
}

/**
 * Increment failed count
 */
export function incrementFailed() {
  processingState.failedCount++;
}

/**
 * Set countdown state (for cooldown between batches)
 * @param {Object|null} state - { batchNumber, endTime } or null
 */
export function setCountdownState(state) {
  processingState.countdownState = state;
}

/**
 * Set the active tab ID
 * @param {number|null} tabId
 */
export function setActiveTabId(tabId) {
  processingState.activeTabId = tabId;
}

/**
 * Get the active tab ID
 * @returns {number|null}
 */
export function getActiveTabId() {
  return processingState.activeTabId;
}

/**
 * Update the data being processed
 * @param {Array} data
 */
export function setUpdatedData(data) {
  processingState.updatedData = data;
}

/**
 * Get the updated data
 * @returns {Array}
 */
export function getUpdatedData() {
  return processingState.updatedData;
}

/**
 * Get assignments
 * @returns {Array}
 */
export function getAssignments() {
  return processingState.assignments;
}

/**
 * Check if tab should be kept open
 * @returns {boolean}
 */
export function shouldKeepTabOpen() {
  return processingState.keepTabOpen;
}
