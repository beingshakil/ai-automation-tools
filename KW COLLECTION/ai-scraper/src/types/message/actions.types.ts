/**
 * Message action types for extension communication
 */

export enum MessageAction {
  // Lifecycle
  PING = 'ping',
  PONG = 'pong',

  // Collection control
  START_COLLECTION = 'startCollection',
  STOP_COLLECTION = 'stopCollection',
  PAUSE_COLLECTION = 'pauseCollection',
  RESUME_COLLECTION = 'resumeCollection',
  CLEAR_PROGRESS = 'clearProgress',

  // Status updates
  UPDATE_PROGRESS = 'updateProgress',
  UPDATE_STATUS = 'updateStatus',
  COLLECTION_COMPLETE = 'collectionComplete',
  COLLECTION_ERROR = 'collectionError',

  // Data operations
  SAVE_DATA = 'saveData',
  GET_DATA = 'getData',
  CLEAR_DATA = 'clearData',
  EXPORT_DATA = 'exportData',

  // Settings
  GET_SETTINGS = 'getSettings',
  UPDATE_SETTINGS = 'updateSettings',

  // Tab operations
  GET_ACTIVE_TAB = 'getActiveTab',
  INJECT_SCRIPT = 'injectScript',

  // Usage
  FETCH_USAGE = 'fetchUsage',
}
