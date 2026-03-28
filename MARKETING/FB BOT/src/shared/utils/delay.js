/**
 * Delay/Sleep Utilities
 * For timing and pauses in async operations
 */

/**
 * Sleep for a specified number of milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Alias for sleep function
 * @param {number} ms - Milliseconds to delay
 * @returns {Promise<void>}
 */
export const delay = sleep;

/**
 * Get a random delay between min and max milliseconds
 * @param {number} minMs - Minimum delay in milliseconds
 * @param {number} maxMs - Maximum delay in milliseconds
 * @returns {number} Random delay value
 */
export function randomDelay(minMs, maxMs) {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

/**
 * Sleep for a random duration between min and max
 * @param {number} minMs - Minimum delay in milliseconds
 * @param {number} maxMs - Maximum delay in milliseconds
 * @returns {Promise<void>}
 */
export async function randomSleep(minMs, maxMs) {
  const delayMs = randomDelay(minMs, maxMs);
  return sleep(delayMs);
}

/**
 * Format milliseconds as HH:MM:SS string
 * @param {number} ms - Milliseconds
 * @returns {string} Formatted time string
 */
export function formatTime(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Format seconds as HH:MM:SS string
 * @param {number} seconds - Seconds
 * @returns {string} Formatted time string
 */
export function formatSeconds(seconds) {
  return formatTime(seconds * 1000);
}
