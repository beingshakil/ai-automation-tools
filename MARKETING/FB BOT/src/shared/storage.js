/**
 * Chrome Storage Wrapper
 * Provides a clean API for Chrome storage operations
 */

/**
 * Get a value from Chrome storage
 * @param {string} key - Storage key
 * @param {*} defaultValue - Default value if key doesn't exist
 * @returns {Promise<*>} The stored value or default
 */
export async function getFromStorage(key, defaultValue = null) {
  try {
    const result = await chrome.storage.local.get([key]);
    return result[key] ?? defaultValue;
  } catch (error) {
    console.error(`[Storage] Error getting ${key}:`, error);
    return defaultValue;
  }
}

/**
 * Save a value to Chrome storage
 * @param {string} key - Storage key
 * @param {*} value - Value to store
 * @returns {Promise<void>}
 */
export async function saveToStorage(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch (error) {
    console.error(`[Storage] Error saving ${key}:`, error);
    throw error;
  }
}

/**
 * Remove a value from Chrome storage
 * @param {string} key - Storage key
 * @returns {Promise<void>}
 */
export async function removeFromStorage(key) {
  try {
    await chrome.storage.local.remove(key);
  } catch (error) {
    console.error(`[Storage] Error removing ${key}:`, error);
    throw error;
  }
}

/**
 * Get multiple values from Chrome storage
 * @param {string[]} keys - Array of storage keys
 * @returns {Promise<Object>} Object with key-value pairs
 */
export async function getMultipleFromStorage(keys) {
  try {
    return await chrome.storage.local.get(keys);
  } catch (error) {
    console.error(`[Storage] Error getting multiple keys:`, error);
    return {};
  }
}

/**
 * Save multiple values to Chrome storage
 * @param {Object} items - Object with key-value pairs to store
 * @returns {Promise<void>}
 */
export async function saveMultipleToStorage(items) {
  try {
    await chrome.storage.local.set(items);
  } catch (error) {
    console.error(`[Storage] Error saving multiple items:`, error);
    throw error;
  }
}

/**
 * Clear all extension storage
 * @returns {Promise<void>}
 */
export async function clearAllStorage() {
  try {
    await chrome.storage.local.clear();
  } catch (error) {
    console.error(`[Storage] Error clearing storage:`, error);
    throw error;
  }
}
