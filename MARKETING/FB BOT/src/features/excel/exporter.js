/**
 * Excel Exporter
 * Handles exporting and downloading Excel files
 */

/**
 * Update a workbook with new data and download it
 * @param {Object} workbook - XLSX workbook object
 * @param {Array} updatedData - Updated 2D array of data
 * @param {boolean} isPartial - Whether this is a partial save (stopped mid-process)
 * @returns {Promise<void>}
 */
export async function saveAndDownload(workbook, updatedData, isPartial = false) {
  if (!workbook || !updatedData || updatedData.length === 0) {
    throw new Error('Cannot save: data not found');
  }

  // Update the workbook with new data
  const newWorksheet = XLSX.utils.aoa_to_sheet(updatedData);
  const firstSheetName = workbook.SheetNames[0];
  workbook.Sheets[firstSheetName] = newWorksheet;

  // Generate the file
  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  // Create download link
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;

  // Generate filename with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  a.download = isPartial
    ? `fb_groups_partial_${timestamp}.xlsx`
    : `fb_groups_complete_${timestamp}.xlsx`;

  // Trigger download
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Convert workbook to base64 for storage
 * @param {Object} workbook - XLSX workbook object
 * @returns {string} Base64 encoded workbook
 */
export function workbookToBase64(workbook) {
  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  return arrayBufferToBase64(wbout);
}

/**
 * Convert base64 to workbook
 * @param {string} base64 - Base64 encoded workbook
 * @returns {Object} XLSX workbook object
 */
export function base64ToWorkbook(base64) {
  const arrayBuffer = base64ToArrayBuffer(base64);
  return XLSX.read(arrayBuffer, { type: 'array' });
}

/**
 * Helper: Convert ArrayBuffer to Base64
 * @param {ArrayBuffer} buffer
 * @returns {string}
 */
function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

/**
 * Helper: Convert Base64 to ArrayBuffer
 * @param {string} base64
 * @returns {ArrayBuffer}
 */
function base64ToArrayBuffer(base64) {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Update a specific cell in the data array
 * @param {Array} data - 2D array of data
 * @param {number} rowIndex - Row index (0-based)
 * @param {number} colIndex - Column index (0-based)
 * @param {*} value - Value to set
 * @returns {Array} Updated data array
 */
export function updateCell(data, rowIndex, colIndex, value) {
  // Ensure row exists
  if (!data[rowIndex]) {
    data[rowIndex] = [];
  }

  // Ensure columns exist up to colIndex
  while (data[rowIndex].length <= colIndex) {
    data[rowIndex].push('');
  }

  data[rowIndex][colIndex] = value;
  return data;
}

/**
 * Update row status after processing
 * @param {Array} data - 2D array of data
 * @param {number} rowIndex - Row index (0-based)
 * @param {Object} indices - { assignedPostColIndex, statusColIndex, timestampColIndex }
 * @param {Object} values - { assignedPost, status, timestamp }
 * @returns {Array} Updated data array
 */
export function updateRowStatus(data, rowIndex, indices, values) {
  const { assignedPostColIndex, statusColIndex, timestampColIndex } = indices;
  const { assignedPost, status, timestamp } = values;

  if (assignedPost !== undefined) {
    updateCell(data, rowIndex, assignedPostColIndex, assignedPost);
  }
  if (status !== undefined) {
    updateCell(data, rowIndex, statusColIndex, status);
  }
  if (timestamp !== undefined) {
    updateCell(data, rowIndex, timestampColIndex, timestamp);
  }

  return data;
}
