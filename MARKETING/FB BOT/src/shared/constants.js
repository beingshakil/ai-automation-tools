/**
 * Shared Constants
 * Single source of truth for all extension constants
 */

// Storage keys for Chrome storage API
export const STORAGE_KEYS = {
  MODE: 'fb_poster_mode',
  GROUP_SETTINGS: 'fb_poster_group_settings',
  NEWSFEED_SETTINGS: 'fb_poster_newsfeed_settings',
  COMMON_SETTINGS: 'fb_poster_common_settings',
  TASK_QUEUE: 'fb_poster_task_queue',
  EXCEL_DATA: 'fb_poster_excel_data',
  USING_CUSTOM_FILE: 'fb_poster_using_custom_file',
  SAVED_WORKBOOK: 'savedWorkbook',
  WORKBOOK_TIMESTAMP: 'workbookTimestamp',
};

// Validation limits for settings
export const VALIDATION_LIMITS = {
  BATCH_SIZE: { min: 1, max: 20 },
  COOLDOWN: { min: 1, max: 180 },
  LIKES_GROUP: { min: 0, max: 20 },
  LIKES_NEWSFEED: { min: 0, max: 50 },
  COMMENTS: { min: 0, max: 20 },
  FRIENDS: { min: 0, max: 50 },
  MIN_ROW: 2, // Row 1 is header
};

// Action types for processing
export const ACTION_TYPES = {
  POST: 'post',
  LIKE: 'like',
  COMMENT: 'comment',
  FRIEND: 'friend',
};

// Processing modes
export const MODES = {
  GROUP: 'group',
  NEWSFEED: 'newsfeed',
};

// Batch task types (tasks within a single batch)
export const BATCH_TASK_TYPES = {
  PROCESS_GROUPS: 'process_groups',      // Process N groups (post/like/comment)
  PROCESS_NEWSFEED: 'process_newsfeed',  // Like posts on newsfeed
  DOWNLOAD_FILE: 'download_file',        // Download updated Excel file
  NEWSFEED_BREAK: 'newsfeed_break',      // Browse newsfeed as a break
};

// Excel column names (for parsing)
export const EXCEL_COLUMNS = {
  GROUP_LINK: 'group link',
  POST_CONTENT: 'post content',
  MEDIA_PATH: 'media path',
  COMMENT: 'comment',
  ASSIGNED_POST: 'assigned post #',
  POST_STATUS: 'post status',
  POSTED_AT: 'posted at',
};

// Status values for Excel
export const STATUS_VALUES = {
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  ERROR: 'Error',
  DRY_RUN: 'Dry Run',
  PENDING: 'Pending',
};
