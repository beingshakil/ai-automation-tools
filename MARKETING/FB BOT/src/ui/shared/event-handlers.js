/**
 * Shared Event Handlers
 * Common event handling logic for popup and options
 */

import { MODES } from '../../shared/constants.js';
import { validateRowRange } from '../../shared/utils/validation.js';
import { saveCurrentMode, saveAllSettings, getSettings, getCommonSettings } from '../../features/settings/index.js';
import { parseExcelFile, getDataInfoText } from '../../features/excel/index.js';
import { saveExcelDataAndWorkbook } from '../../features/excel/storage.js';

/**
 * Handle mode switch (group <-> newsfeed)
 * @param {string} newMode - New mode ('group' or 'newsfeed')
 * @param {Object} elements - DOM elements
 * @param {UIComponents} ui - UI components manager
 * @param {Function} updateUIForMode - Callback to update mode-specific UI
 * @returns {Promise<string>} The new mode
 */
export async function handleModeSwitch(newMode, elements, ui, updateUIForMode) {
  // Save current mode
  await saveCurrentMode(newMode);

  // Update mode button active states
  const modeBtns = document.querySelectorAll('.mode-btn');
  modeBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === newMode);
  });

  // Update UI for the new mode
  if (updateUIForMode) {
    await updateUIForMode(newMode);
  }

  return newMode;
}

/**
 * Handle file upload
 * @param {Event} event - File input change event
 * @param {Object} elements - DOM elements
 * @param {UIComponents} ui - UI components manager
 * @returns {Promise<Object>} { workbook, excelData } or throws error
 */
export async function handleFileUpload(event, elements, ui) {
  const file = event.target.files[0];
  if (!file) return null;

  ui.showStatus('📂 Loading Excel file...', 'info');

  try {
    const { workbook, groups, posts, data, columnIndices } = await parseExcelFile(file);

    // Create excel data object
    const excelData = { groups, posts, data };

    // Update window.excelData for compatibility
    window.excelData = excelData;

    // Update row range placeholder
    if (elements.endRowInput) {
      elements.endRowInput.placeholder = (groups.length + 1).toString();
    }

    // Show file info
    ui.showFileInfo(groups.length, posts.length, columnIndices.comment !== -1);

    // Save to storage
    await saveExcelDataAndWorkbook(excelData, workbook);

    // Enable start button
    if (elements.startBtn) {
      elements.startBtn.disabled = false;
    }

    ui.showStatus(`✅ Ready: ${groups.length} groups loaded`, 'success');
    console.log(`✅ Excel loaded: ${groups.length} groups, ${posts.length} posts`);

    return { workbook, excelData };
  } catch (error) {
    ui.showStatus(`❌ Error: ${error.message}`, 'error');
    console.error('File upload error:', error);

    if (elements.startBtn) {
      elements.startBtn.disabled = true;
    }

    throw error;
  }
}

/**
 * Handle row range input change
 * @param {Object} elements - DOM elements { startRowInput, endRowInput }
 * @param {UIComponents} ui - UI components manager
 */
export function handleRowRangeChange(elements, ui) {
  const { startRowInput, endRowInput } = elements;

  if (!window.excelData?.groups?.length) {
    return;
  }

  const totalGroups = window.excelData.groups.length;
  const result = validateRowRange(startRowInput?.value, endRowInput?.value, totalGroups);

  ui.updateRowRangeDisplay(result, totalGroups);
}

/**
 * Collect settings from form elements
 * @param {Object} elements - DOM elements
 * @returns {Object} Settings object
 */
export function collectSettingsFromForm(elements) {
  const {
    batchSizeInput,
    cooldownInput,
    enablePostCheckbox,
    enableLikeCheckbox,
    enableCommentCheckbox,
    enableFriendCheckbox,
    minLikesInput,
    maxLikesInput,
    minCommentsInput,
    maxCommentsInput,
    minFriendsInput,
    maxFriendsInput,
    startRowInput,
    endRowInput,
    dryRunCheckbox,
    randomizeSequenceCheckbox,
  } = elements;

  const modeSettings = {
    batchSize: parseInt(batchSizeInput?.value) || 5,
    cooldown: parseInt(cooldownInput?.value) || 60,
    enablePost: enablePostCheckbox?.checked ?? true,
    enableLike: enableLikeCheckbox?.checked ?? true,
    enableComment: enableCommentCheckbox?.checked ?? false,
    minLikes: parseInt(minLikesInput?.value) || 3,
    maxLikes: parseInt(maxLikesInput?.value) || 7,
    minComments: parseInt(minCommentsInput?.value) || 2,
    maxComments: parseInt(maxCommentsInput?.value) || 5,
    minFriends: parseInt(minFriendsInput?.value) || 5,
    maxFriends: parseInt(maxFriendsInput?.value) || 10,
    enableFriend: enableFriendCheckbox?.checked ?? false,
    startRow: startRowInput?.value ? parseInt(startRowInput.value) : null,
    endRow: endRowInput?.value ? parseInt(endRowInput.value) : null,
  };

  const commonSettings = {
    dryRun: dryRunCheckbox?.checked ?? false,
    randomizeSequence: randomizeSequenceCheckbox?.checked ?? true,
  };

  return { modeSettings, commonSettings };
}

/**
 * Apply settings to form elements
 * @param {Object} settings - Settings object
 * @param {Object} elements - DOM elements
 */
export function applySettingsToForm(settings, elements) {
  const { modeSettings, commonSettings } = settings;
  const {
    batchSizeInput,
    cooldownInput,
    enablePostCheckbox,
    enableLikeCheckbox,
    enableCommentCheckbox,
    enableFriendCheckbox,
    minLikesInput,
    maxLikesInput,
    minCommentsInput,
    maxCommentsInput,
    minFriendsInput,
    maxFriendsInput,
    startRowInput,
    endRowInput,
    dryRunCheckbox,
    randomizeSequenceCheckbox,
    likingSettings,
    commentingSettings,
    friendSettings,
  } = elements;

  // Apply mode settings
  if (batchSizeInput) batchSizeInput.value = modeSettings.batchSize;
  if (cooldownInput) cooldownInput.value = modeSettings.cooldown;
  if (enablePostCheckbox) enablePostCheckbox.checked = modeSettings.enablePost;
  if (enableLikeCheckbox) enableLikeCheckbox.checked = modeSettings.enableLike;
  if (enableCommentCheckbox) enableCommentCheckbox.checked = modeSettings.enableComment;
  if (enableFriendCheckbox) enableFriendCheckbox.checked = modeSettings.enableFriend;
  if (minLikesInput) minLikesInput.value = modeSettings.minLikes;
  if (maxLikesInput) maxLikesInput.value = modeSettings.maxLikes;
  if (minCommentsInput) minCommentsInput.value = modeSettings.minComments;
  if (maxCommentsInput) maxCommentsInput.value = modeSettings.maxComments;
  if (minFriendsInput) minFriendsInput.value = modeSettings.minFriends;
  if (maxFriendsInput) maxFriendsInput.value = modeSettings.maxFriends;
  if (startRowInput) startRowInput.value = modeSettings.startRow || '';
  if (endRowInput) endRowInput.value = modeSettings.endRow || '';

  // Apply common settings
  if (dryRunCheckbox) dryRunCheckbox.checked = commonSettings.dryRun;
  if (randomizeSequenceCheckbox) randomizeSequenceCheckbox.checked = commonSettings.randomizeSequence;

  // Update settings panel states
  if (likingSettings) likingSettings.classList.toggle('disabled', !modeSettings.enableLike);
  if (commentingSettings) commentingSettings.classList.toggle('disabled', !modeSettings.enableComment);
  if (friendSettings) friendSettings.classList.toggle('disabled', !modeSettings.enableFriend);
}

/**
 * Save current settings from form
 * @param {string} mode - Current mode
 * @param {Object} elements - DOM elements
 * @returns {Promise<void>}
 */
export async function saveSettingsFromForm(mode, elements) {
  const { modeSettings, commonSettings } = collectSettingsFromForm(elements);
  await saveAllSettings(mode, modeSettings, commonSettings);
}

/**
 * Restore settings to form
 * @param {string} mode - Current mode
 * @param {Object} elements - DOM elements
 * @returns {Promise<void>}
 */
export async function restoreSettingsToForm(mode, elements) {
  const [modeSettings, commonSettings] = await Promise.all([
    getSettings(mode),
    getCommonSettings(),
  ]);

  applySettingsToForm({ modeSettings, commonSettings }, elements);
}

/**
 * Check if at least one action is selected
 * @param {Object} elements - DOM elements
 * @param {string} mode - Current mode
 * @returns {boolean}
 */
export function hasSelectedAction(elements, mode) {
  const { enablePostCheckbox, enableLikeCheckbox, enableCommentCheckbox } = elements;

  if (mode === MODES.GROUP) {
    return enablePostCheckbox?.checked || enableLikeCheckbox?.checked || enableCommentCheckbox?.checked;
  }

  // Newsfeed mode only supports liking
  return enableLikeCheckbox?.checked;
}
