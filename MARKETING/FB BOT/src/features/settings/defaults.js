/**
 * Settings Default Values
 * Default configurations for group and newsfeed modes
 */

// Default settings for Group mode
export const DEFAULT_GROUP_SETTINGS = {
  batchSize: 5,
  cooldown: 60,
  enablePost: true,
  enableLike: true,
  enableComment: false,
  minLikes: 3,
  maxLikes: 7,
  minComments: 2,
  maxComments: 5,
  minFriends: 5,
  maxFriends: 10,
  enableFriend: false,
  startRow: null,
  endRow: null,
};

// Default settings for Newsfeed mode
export const DEFAULT_NEWSFEED_SETTINGS = {
  batchSize: 5,
  cooldown: 60,
  enablePost: false,
  enableLike: true,
  enableComment: false,
  minLikes: 5,
  maxLikes: 15,
  minComments: 2,
  maxComments: 5,
  minFriends: 5,
  maxFriends: 10,
  enableFriend: true,
  startRow: null,
  endRow: null,
};

// Default common settings (shared across modes)
export const DEFAULT_COMMON_SETTINGS = {
  dryRun: false,
  randomizeSequence: true,
};

/**
 * Get default settings for a given mode
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {Object} Default settings object
 */
export function getDefaultSettings(mode) {
  return mode === 'group' ? { ...DEFAULT_GROUP_SETTINGS } : { ...DEFAULT_NEWSFEED_SETTINGS };
}

/**
 * Merge user settings with defaults (filling missing values)
 * @param {Object} userSettings - User's saved settings
 * @param {Object} defaults - Default settings object
 * @returns {Object} Merged settings
 */
export function mergeWithDefaults(userSettings, defaults) {
  if (!userSettings) return { ...defaults };

  const merged = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (userSettings[key] !== undefined) {
      merged[key] = userSettings[key];
    }
  }
  return merged;
}
