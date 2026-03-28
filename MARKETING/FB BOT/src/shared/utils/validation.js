/**
 * Validation Utilities
 * For validating user inputs and settings
 */

import { VALIDATION_LIMITS } from '../constants.js';

/**
 * Validate row range inputs
 * @param {number|string} startRow - Start row input value
 * @param {number|string} endRow - End row input value
 * @param {number} totalGroups - Total number of groups in Excel
 * @returns {Object} { valid: boolean, startRow: number, endRow: number, count?: number, useAll?: boolean, error?: string }
 */
export function validateRowRange(startRow, endRow, totalGroups) {
  let start = startRow === '' || startRow == null ? null : parseInt(startRow, 10);
  let end = endRow === '' || endRow == null ? null : parseInt(endRow, 10);

  // Default: all rows
  if (start === null && end === null) {
    return { valid: true, startRow: 2, endRow: totalGroups + 1, useAll: true };
  }

  // Validate numeric
  if (start !== null && isNaN(start)) {
    return { valid: false, error: 'Start must be a number' };
  }
  if (end !== null && isNaN(end)) {
    return { valid: false, error: 'End must be a number' };
  }

  // Floor decimals
  if (start !== null) start = Math.floor(start);
  if (end !== null) end = Math.floor(end);

  // Minimum row 2 (row 1 is header)
  const minRow = VALIDATION_LIMITS.MIN_ROW;
  if (start !== null && start < minRow) start = minRow;
  if (end !== null && end < minRow) {
    return { valid: false, error: `End row must be at least ${minRow}` };
  }

  // Defaults
  if (start === null) start = minRow;
  if (end === null) end = totalGroups + 1;

  // Cap at max
  const maxRow = totalGroups + 1;
  if (end > maxRow) end = maxRow;
  if (start > maxRow) {
    return { valid: false, error: `Start row exceeds data (max: ${maxRow})` };
  }

  // Start <= End
  if (start > end) {
    return { valid: false, error: 'Start cannot exceed end row' };
  }

  return { valid: true, startRow: start, endRow: end, count: end - start + 1 };
}

/**
 * Validate batch size
 * @param {number} value - Batch size value
 * @returns {Object} { valid: boolean, value: number, error?: string }
 */
export function validateBatchSize(value) {
  const num = parseInt(value, 10);
  const { min, max } = VALIDATION_LIMITS.BATCH_SIZE;

  if (isNaN(num)) {
    return { valid: false, error: 'Batch size must be a number' };
  }
  if (num < min || num > max) {
    return { valid: false, error: `Batch size must be between ${min} and ${max}` };
  }

  return { valid: true, value: num };
}

/**
 * Validate cooldown duration
 * @param {number} value - Cooldown value in minutes
 * @returns {Object} { valid: boolean, value: number, error?: string }
 */
export function validateCooldown(value) {
  const num = parseInt(value, 10);
  const { min, max } = VALIDATION_LIMITS.COOLDOWN;

  if (isNaN(num)) {
    return { valid: false, error: 'Cooldown must be a number' };
  }
  if (num < min || num > max) {
    return { valid: false, error: `Cooldown must be between ${min} and ${max} minutes` };
  }

  return { valid: true, value: num };
}

/**
 * Validate min/max range (for likes, comments, friends)
 * @param {number} min - Minimum value
 * @param {number} max - Maximum value
 * @param {Object} limits - { min, max } limits object
 * @returns {Object} { valid: boolean, min: number, max: number, error?: string }
 */
export function validateMinMaxRange(min, max, limits) {
  const minNum = parseInt(min, 10);
  const maxNum = parseInt(max, 10);

  if (isNaN(minNum) || isNaN(maxNum)) {
    return { valid: false, error: 'Values must be numbers' };
  }
  if (minNum < limits.min || maxNum > limits.max) {
    return { valid: false, error: `Values must be between ${limits.min} and ${limits.max}` };
  }
  if (minNum > maxNum) {
    return { valid: false, error: 'Minimum cannot exceed maximum' };
  }

  return { valid: true, min: minNum, max: maxNum };
}

/**
 * Validate a Facebook group URL
 * @param {string} url - URL to validate
 * @returns {boolean} True if valid Facebook URL
 */
export function isValidFacebookUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.includes('facebook.com') || trimmed.includes('fb.com');
}

/**
 * Clamp a value between min and max
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum value
 * @param {number} max - Maximum value
 * @returns {number} Clamped value
 */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
