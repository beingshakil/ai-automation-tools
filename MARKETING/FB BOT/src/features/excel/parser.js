/**
 * Excel Parser
 * Parses Excel files to extract groups, posts, and comments
 */

import { EXCEL_COLUMNS } from '../../shared/constants.js';
import { isValidFacebookUrl } from '../../shared/utils/validation.js';

/**
 * Find column index by name (case-insensitive)
 * @param {Array} headers - Array of header strings
 * @param {string} columnName - Column name to find
 * @returns {number} Column index or -1 if not found
 */
function findColumnIndex(headers, columnName) {
  return headers.findIndex(
    (h) => h?.toString().toLowerCase().trim() === columnName.toLowerCase()
  );
}

/**
 * Parse an Excel workbook and extract data
 * @param {Object} workbook - XLSX workbook object
 * @returns {Object} { groups, posts, data, columnIndices }
 */
export function parseWorkbook(workbook) {
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

  return parseSheetData(data);
}

/**
 * Parse sheet data array
 * @param {Array} data - 2D array from sheet_to_json
 * @returns {Object} { groups, posts, data, columnIndices }
 */
export function parseSheetData(data) {
  const headers = data[0] || [];

  // Find column indices
  const columnIndices = {
    groupLink: findColumnIndex(headers, EXCEL_COLUMNS.GROUP_LINK),
    postContent: findColumnIndex(headers, EXCEL_COLUMNS.POST_CONTENT),
    mediaPath: findColumnIndex(headers, EXCEL_COLUMNS.MEDIA_PATH),
    comment: findColumnIndex(headers, EXCEL_COLUMNS.COMMENT),
    assignedPost: findColumnIndex(headers, EXCEL_COLUMNS.ASSIGNED_POST),
    postStatus: findColumnIndex(headers, EXCEL_COLUMNS.POST_STATUS),
    postedAt: findColumnIndex(headers, EXCEL_COLUMNS.POSTED_AT),
  };

  // Validate required columns
  if (columnIndices.groupLink === -1) {
    throw new Error("Excel must have 'Group Link' column");
  }

  const groups = [];
  const posts = [];

  // Parse rows (skip header)
  for (let i = 1; i < data.length; i++) {
    const row = data[i] || [];

    // Extract group links
    const groupLink = row[columnIndices.groupLink]?.toString() || '';
    if (isValidFacebookUrl(groupLink)) {
      groups.push({ rowIndex: i, link: groupLink });
    }

    // Extract posts (if post content column exists)
    if (columnIndices.postContent !== -1) {
      const postContent = row[columnIndices.postContent]?.toString() || '';
      const mediaPath = columnIndices.mediaPath !== -1
        ? (row[columnIndices.mediaPath]?.toString() || '')
        : '';
      const comment = columnIndices.comment !== -1
        ? (row[columnIndices.comment]?.toString() || '')
        : '';

      if (postContent.trim() !== '') {
        // Avoid duplicates
        const postExists = posts.some((p) => p.content === postContent);
        if (!postExists) {
          posts.push({ content: postContent, mediaPath, comment });
        }
      }
    }
  }

  if (groups.length === 0) {
    throw new Error('No valid group links found in Excel');
  }

  return { groups, posts, data, columnIndices };
}

/**
 * Read and parse an Excel file
 * @param {File} file - File object from input
 * @returns {Promise<Object>} { workbook, groups, posts, data, columnIndices }
 */
export async function parseExcelFile(file) {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });

  const parsed = parseWorkbook(workbook);

  return {
    workbook,
    ...parsed,
  };
}

/**
 * Generate info text about loaded data
 * @param {number} groupCount - Number of groups
 * @param {number} postCount - Number of posts
 * @param {boolean} hasComments - Whether comments column exists
 * @returns {string} Info text
 */
export function getDataInfoText(groupCount, postCount, hasComments) {
  let text = `📊 Loaded: ${groupCount} groups`;
  if (postCount > 0) {
    text += `, ${postCount} unique posts`;
    if (hasComments) {
      text += ' (with comments)';
    }
  }
  return text;
}

/**
 * Ensure required columns exist in data, adding them if missing
 * @param {Array} data - 2D array of sheet data
 * @returns {Object} { data, assignedPostColIndex, statusColIndex, timestampColIndex }
 */
export function ensureRequiredColumns(data) {
  const headers = data[0] || [];
  let assignedPostColIndex = findColumnIndex(headers, EXCEL_COLUMNS.ASSIGNED_POST);
  let statusColIndex = findColumnIndex(headers, EXCEL_COLUMNS.POST_STATUS);
  let timestampColIndex = findColumnIndex(headers, EXCEL_COLUMNS.POSTED_AT);

  // Add missing columns
  if (assignedPostColIndex === -1) {
    assignedPostColIndex = headers.length;
    data[0].push('Assigned Post #');
  }
  if (statusColIndex === -1) {
    statusColIndex = data[0].length;
    data[0].push('Post Status');
  }
  if (timestampColIndex === -1) {
    timestampColIndex = data[0].length;
    data[0].push('Posted At');
  }

  return { data, assignedPostColIndex, statusColIndex, timestampColIndex };
}
