/**
 * Settings Manager
 * Handles saving, restoring, and validating extension settings
 */

import { STORAGE_KEYS, MODES, VALIDATION_LIMITS } from '../../shared/constants.js';
import { getFromStorage, saveToStorage, getMultipleFromStorage, saveMultipleToStorage } from '../../shared/storage.js';
import { DEFAULT_GROUP_SETTINGS, DEFAULT_NEWSFEED_SETTINGS, DEFAULT_COMMON_SETTINGS, mergeWithDefaults } from './defaults.js';

/**
 * Get the storage key for a given mode
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {string} Storage key
 */
function getStorageKeyForMode(mode) {
  return mode === MODES.GROUP ? STORAGE_KEYS.GROUP_SETTINGS : STORAGE_KEYS.NEWSFEED_SETTINGS;
}

/**
 * Get settings for a specific mode
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {Promise<Object>} Settings object with defaults applied
 */
export async function getSettings(mode) {
  const storageKey = getStorageKeyForMode(mode);
  const defaults = mode === MODES.GROUP ? DEFAULT_GROUP_SETTINGS : DEFAULT_NEWSFEED_SETTINGS;

  const savedSettings = await getFromStorage(storageKey);
  return mergeWithDefaults(savedSettings, defaults);
}

/**
 * Get common settings (shared across modes)
 * @returns {Promise<Object>} Common settings object with defaults applied
 */
export async function getCommonSettings() {
  const savedSettings = await getFromStorage(STORAGE_KEYS.COMMON_SETTINGS);
  return mergeWithDefaults(savedSettings, DEFAULT_COMMON_SETTINGS);
}

/**
 * Get all settings (mode-specific + common)
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {Promise<Object>} { modeSettings, commonSettings }
 */
export async function getAllSettings(mode) {
  const [modeSettings, commonSettings] = await Promise.all([
    getSettings(mode),
    getCommonSettings(),
  ]);

  return { modeSettings, commonSettings };
}

/**
 * Save mode-specific settings
 * @param {string} mode - 'group' or 'newsfeed'
 * @param {Object} settings - Settings object
 * @returns {Promise<void>}
 */
export async function saveSettings(mode, settings) {
  const storageKey = getStorageKeyForMode(mode);
  await saveToStorage(storageKey, settings);
}

/**
 * Save common settings
 * @param {Object} settings - Common settings object
 * @returns {Promise<void>}
 */
export async function saveCommonSettings(settings) {
  await saveToStorage(STORAGE_KEYS.COMMON_SETTINGS, settings);
}

/**
 * Save both mode-specific and common settings
 * @param {string} mode - 'group' or 'newsfeed'
 * @param {Object} modeSettings - Mode-specific settings
 * @param {Object} commonSettings - Common settings
 * @returns {Promise<void>}
 */
export async function saveAllSettings(mode, modeSettings, commonSettings) {
  const storageKey = getStorageKeyForMode(mode);
  await saveMultipleToStorage({
    [storageKey]: modeSettings,
    [STORAGE_KEYS.COMMON_SETTINGS]: commonSettings,
  });
}

/**
 * Get the current mode from storage
 * @returns {Promise<string>} Current mode ('group' or 'newsfeed')
 */
export async function getCurrentMode() {
  const mode = await getFromStorage(STORAGE_KEYS.MODE);
  return mode || MODES.GROUP;
}

/**
 * Save the current mode
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {Promise<void>}
 */
export async function saveCurrentMode(mode) {
  await saveToStorage(STORAGE_KEYS.MODE, mode);
}

/**
 * Validate settings object
 * @param {Object} settings - Settings to validate
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {Object} { valid: boolean, errors: string[] }
 */
export function validateSettings(settings, mode) {
  const errors = [];
  const limits = VALIDATION_LIMITS;

  // Batch size
  if (settings.batchSize < limits.BATCH_SIZE.min || settings.batchSize > limits.BATCH_SIZE.max) {
    errors.push(`Batch size must be between ${limits.BATCH_SIZE.min} and ${limits.BATCH_SIZE.max}`);
  }

  // Cooldown
  if (settings.cooldown < limits.COOLDOWN.min || settings.cooldown > limits.COOLDOWN.max) {
    errors.push(`Cooldown must be between ${limits.COOLDOWN.min} and ${limits.COOLDOWN.max} minutes`);
  }

  // Likes
  const likeLimits = mode === MODES.GROUP ? limits.LIKES_GROUP : limits.LIKES_NEWSFEED;
  if (settings.minLikes < likeLimits.min || settings.maxLikes > likeLimits.max) {
    errors.push(`Likes must be between ${likeLimits.min} and ${likeLimits.max}`);
  }
  if (settings.minLikes > settings.maxLikes) {
    errors.push('Min likes cannot exceed max likes');
  }

  // Comments
  if (settings.minComments < limits.COMMENTS.min || settings.maxComments > limits.COMMENTS.max) {
    errors.push(`Comments must be between ${limits.COMMENTS.min} and ${limits.COMMENTS.max}`);
  }
  if (settings.minComments > settings.maxComments) {
    errors.push('Min comments cannot exceed max comments');
  }

  // Friends
  if (settings.minFriends < limits.FRIENDS.min || settings.maxFriends > limits.FRIENDS.max) {
    errors.push(`Friends must be between ${limits.FRIENDS.min} and ${limits.FRIENDS.max}`);
  }
  if (settings.minFriends > settings.maxFriends) {
    errors.push('Min friends cannot exceed max friends');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Check if at least one action is enabled
 * @param {Object} settings - Settings object
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {boolean} True if at least one action is enabled
 */
export function hasEnabledAction(settings, mode) {
  if (mode === MODES.GROUP) {
    return settings.enablePost || settings.enableLike || settings.enableComment;
  }
  return settings.enableLike || settings.enableFriend;
}
