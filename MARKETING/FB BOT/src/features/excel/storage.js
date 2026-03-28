/**
 * Excel Storage
 * Handles persisting Excel data to Chrome storage
 */

import { STORAGE_KEYS } from '../../shared/constants.js';
import { getFromStorage, saveToStorage, getMultipleFromStorage, saveMultipleToStorage } from '../../shared/storage.js';
import { arrayBufferToBase64, base64ToArrayBuffer } from '../../shared/utils/base64.js';

/**
 * Save Excel data to storage
 * @param {Object} excelData - { groups, posts, data }
 * @returns {Promise<void>}
 */
export async function saveExcelData(excelData) {
  await saveToStorage(STORAGE_KEYS.EXCEL_DATA, excelData);
  console.log('📂 Excel data saved to storage');
}

/**
 * Get Excel data from storage
 * @returns {Promise<Object|null>} Excel data or null
 */
export async function getExcelData() {
  const data = await getFromStorage(STORAGE_KEYS.EXCEL_DATA);
  if (data) {
    console.log('📂 Excel data restored from storage');
  }
  return data;
}

/**
 * Save workbook to storage (as base64)
 * @param {Object} workbook - XLSX workbook object
 * @returns {Promise<void>}
 */
export async function saveWorkbook(workbook) {
  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const base64Workbook = arrayBufferToBase64(wbout);

  await saveMultipleToStorage({
    [STORAGE_KEYS.SAVED_WORKBOOK]: base64Workbook,
    [STORAGE_KEYS.WORKBOOK_TIMESTAMP]: Date.now(),
  });

  console.log('📂 Workbook saved to storage');
}

/**
 * Get workbook from storage
 * @returns {Promise<Object|null>} XLSX workbook object or null
 */
export async function getWorkbook() {
  const base64 = await getFromStorage(STORAGE_KEYS.SAVED_WORKBOOK);
  if (!base64) return null;

  const arrayBuffer = base64ToArrayBuffer(base64);
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });

  console.log('📂 Workbook restored from storage');
  return workbook;
}

/**
 * Save both Excel data and workbook
 * @param {Object} excelData - { groups, posts, data }
 * @param {Object} workbook - XLSX workbook object
 * @returns {Promise<void>}
 */
export async function saveExcelDataAndWorkbook(excelData, workbook) {
  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const base64Workbook = arrayBufferToBase64(wbout);

  await saveMultipleToStorage({
    [STORAGE_KEYS.EXCEL_DATA]: excelData,
    [STORAGE_KEYS.SAVED_WORKBOOK]: base64Workbook,
    [STORAGE_KEYS.WORKBOOK_TIMESTAMP]: Date.now(),
  });

  console.log('📂 Excel data and workbook saved to storage');
}

/**
 * Get both Excel data and workbook from storage
 * @returns {Promise<Object>} { excelData, workbook } (either can be null)
 */
export async function getExcelDataAndWorkbook() {
  const result = await getMultipleFromStorage([
    STORAGE_KEYS.EXCEL_DATA,
    STORAGE_KEYS.SAVED_WORKBOOK,
  ]);

  const excelData = result[STORAGE_KEYS.EXCEL_DATA] || null;
  let workbook = null;

  if (result[STORAGE_KEYS.SAVED_WORKBOOK]) {
    const arrayBuffer = base64ToArrayBuffer(result[STORAGE_KEYS.SAVED_WORKBOOK]);
    workbook = XLSX.read(arrayBuffer, { type: 'array' });
  }

  return { excelData, workbook };
}

/**
 * Mark that user is using a custom (uploaded) file
 * @param {boolean} isCustom - Whether using custom file
 * @returns {Promise<void>}
 */
export async function setUsingCustomFile(isCustom) {
  await saveToStorage(STORAGE_KEYS.USING_CUSTOM_FILE, isCustom);
}

/**
 * Check if using a custom file
 * @returns {Promise<boolean>}
 */
export async function isUsingCustomFile() {
  return await getFromStorage(STORAGE_KEYS.USING_CUSTOM_FILE, false);
}

/**
 * Clear all Excel-related storage
 * @returns {Promise<void>}
 */
export async function clearExcelStorage() {
  await chrome.storage.local.remove([
    STORAGE_KEYS.EXCEL_DATA,
    STORAGE_KEYS.SAVED_WORKBOOK,
    STORAGE_KEYS.WORKBOOK_TIMESTAMP,
    STORAGE_KEYS.USING_CUSTOM_FILE,
  ]);
  console.log('📂 Excel storage cleared');
}
