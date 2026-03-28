/**
 * UI Controller
 * Main controller that orchestrates UI logic for popup and options
 */

import { MODES, STORAGE_KEYS } from '../../shared/constants.js';
import { sendToBackground, MESSAGE_TYPES } from '../../shared/messaging.js';
import { getFromStorage } from '../../shared/storage.js';
import { validateRowRange } from '../../shared/utils/validation.js';
import { UIComponents } from './components.js';
import { UIStateSync } from './state-sync.js';
import {
  handleFileUpload,
  handleModeSwitch,
  handleRowRangeChange,
  saveSettingsFromForm,
  restoreSettingsToForm,
} from './event-handlers.js';
import { getCurrentMode, getSettings, getCommonSettings } from '../../features/settings/index.js';
import {
  getTaskQueue,
  saveTaskQueue,
  clearTaskQueue,
  buildBatchTaskQueue,
  modeHasActions,
} from '../../features/task-queue/index.js';
import { getExcelDataAndWorkbook } from '../../features/excel/storage.js';
import { ensureRequiredColumns } from '../../features/excel/parser.js';
import { saveAndDownload } from '../../features/excel/exporter.js';
import { base64ToArrayBuffer } from '../../shared/utils/base64.js';

/**
 * UI Controller Class
 */
export class UIController {
  /**
   * Create UI controller
   * @param {Object} elements - DOM element references
   * @param {string} context - 'popup' or 'options'
   */
  constructor(elements, context = 'popup') {
    this.elements = elements;
    this.context = context;
    this.currentMode = MODES.GROUP;
    this.workbook = null;
    this.updatedData = null;
    this.isProcessing = false;

    // Create UI components manager
    this.ui = new UIComponents(elements);

    // Create state sync manager
    this.stateSync = new UIStateSync(this.ui, {
      onProcessingComplete: (data) => this.handleProcessingComplete(data),
      onStateChanged: (data) => this.handleStateChanged(data),
    });
  }

  /**
   * Initialize the controller
   */
  async initialize() {
    // Set up message listener
    await this.stateSync.initialize();

    // Restore mode
    this.currentMode = await getCurrentMode();
    this.updateModeButtons();

    // Restore settings
    if (this.context === 'options') {
      // Options page: Load both group and newsfeed settings
      await this.restoreAllSettings();
    } else {
      // Popup: Load settings for current mode only
      await restoreSettingsToForm(this.currentMode, this.elements);
    }

    // Update UI for current mode
    this.updateUIForMode();

    // Restore Excel data
    await this.restoreExcelData();

    // Set up event listeners
    this.setupEventListeners();

    // Check for pending tasks
    await this.checkPendingTasks();

    // Update row range display
    handleRowRangeChange(this.elements, this.ui);
  }

  /**
   * Restore all settings for options page (both group and newsfeed)
   */
  async restoreAllSettings() {
    const [groupSettings, newsfeedSettings, commonSettings] = await Promise.all([
      getSettings(MODES.GROUP),
      getSettings(MODES.NEWSFEED),
      getCommonSettings(),
    ]);

    // Apply group settings to group checkboxes
    const { enablePostCheckbox, enableLikeCheckbox, enableCommentCheckbox } = this.elements;
    if (enablePostCheckbox) enablePostCheckbox.checked = groupSettings.enablePost;
    if (enableLikeCheckbox) enableLikeCheckbox.checked = groupSettings.enableLike;
    if (enableCommentCheckbox) enableCommentCheckbox.checked = groupSettings.enableComment;

    // Apply newsfeed settings to newsfeed checkbox
    const { enableNewsfeedLikeCheckbox } = this.elements;
    if (enableNewsfeedLikeCheckbox) enableNewsfeedLikeCheckbox.checked = newsfeedSettings.enableLike;

    // Apply shared settings (use group settings for shared inputs)
    const {
      batchSizeInput,
      minLikesInput,
      maxLikesInput,
      minCommentsInput,
      maxCommentsInput,
      startRowInput,
      endRowInput,
      dryRunCheckbox,
      randomizeSequenceCheckbox,
    } = this.elements;

    if (batchSizeInput) batchSizeInput.value = groupSettings.batchSize;
    if (minLikesInput) minLikesInput.value = groupSettings.minLikes;
    if (maxLikesInput) maxLikesInput.value = groupSettings.maxLikes;
    if (minCommentsInput) minCommentsInput.value = groupSettings.minComments;
    if (maxCommentsInput) maxCommentsInput.value = groupSettings.maxComments;
    if (startRowInput) startRowInput.value = groupSettings.startRow || '';
    if (endRowInput) endRowInput.value = groupSettings.endRow || '';
    if (dryRunCheckbox) dryRunCheckbox.checked = commonSettings.dryRun;
    if (randomizeSequenceCheckbox) randomizeSequenceCheckbox.checked = commonSettings.randomizeSequence;
  }

  /**
   * Set up event listeners
   */
  setupEventListeners() {
    const {
      fileInput,
      startBtn,
      stopBtn,
      modeBtns,
      enableLikeCheckbox,
      enableCommentCheckbox,
      startRowInput,
      endRowInput,
      openOptionsBtn,
    } = this.elements;

    // File upload
    if (fileInput) {
      fileInput.addEventListener('change', (e) => this.onFileUpload(e));
    }

    // Start/Stop buttons
    if (startBtn) {
      startBtn.addEventListener('click', () => this.startProcessing());
    }
    if (stopBtn) {
      stopBtn.addEventListener('click', () => this.stopProcessing());
    }

    // Mode buttons
    const modeButtons = modeBtns || document.querySelectorAll('.mode-btn');
    modeButtons.forEach(btn => {
      btn.addEventListener('click', () => this.switchMode(btn.dataset.mode));
    });

    // Settings checkboxes - toggle settings panels
    if (enableLikeCheckbox) {
      enableLikeCheckbox.addEventListener('change', () => {
        this.toggleSettingsPanel('likingSettings', enableLikeCheckbox.checked);
        this.saveSettings();
      });
    }
    if (enableCommentCheckbox) {
      enableCommentCheckbox.addEventListener('change', () => {
        this.toggleSettingsPanel('commentingSettings', enableCommentCheckbox.checked);
        this.saveSettings();
      });
    }

    // Row range inputs
    if (startRowInput) {
      startRowInput.addEventListener('input', () => handleRowRangeChange(this.elements, this.ui));
    }
    if (endRowInput) {
      endRowInput.addEventListener('input', () => handleRowRangeChange(this.elements, this.ui));
    }

    // Open options page (popup only)
    if (openOptionsBtn) {
      openOptionsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
    }

    // Auto-save settings on any input change
    document.querySelectorAll('input, select').forEach(input => {
      input.addEventListener('change', () => this.saveSettings());
    });
  }

  /**
   * Handle file upload
   */
  async onFileUpload(event) {
    try {
      const result = await handleFileUpload(event, this.elements, this.ui);
      if (result) {
        this.workbook = result.workbook;
        handleRowRangeChange(this.elements, this.ui);
      }
    } catch (error) {
      // Error already handled in handleFileUpload
    }
  }

  /**
   * Switch mode
   */
  async switchMode(newMode) {
    if (newMode === this.currentMode) return;

    await saveSettingsFromForm(this.currentMode, this.elements);
    this.currentMode = newMode;
    await handleModeSwitch(newMode, this.elements, this.ui, () => {
      this.updateUIForMode();
      return restoreSettingsToForm(newMode, this.elements);
    });
  }

  /**
   * Update mode buttons active state
   */
  updateModeButtons() {
    const modeButtons = this.elements.modeBtns || document.querySelectorAll('.mode-btn');
    modeButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === this.currentMode);
    });
  }

  /**
   * Update UI elements based on current mode
   * Options page: All actions always visible (no mode switching)
   * Popup: Hide/show settings based on mode
   */
  updateUIForMode() {
    if (this.context === 'options') {
      // Options page: Both action sections always visible, no mode-dependent UI
      return;
    }

    // Popup: Update UI based on current mode
    const isGroup = this.currentMode === MODES.GROUP;

    // Update titles
    const actionTitle = document.getElementById('actionSectionTitle');
    if (actionTitle) {
      actionTitle.textContent = isGroup ? 'Group Actions' : 'Newsfeed Actions';
    }

    const likingTitle = document.getElementById('likingSettingsTitle');
    if (likingTitle) {
      likingTitle.textContent = isGroup ? 'Liking Settings' : 'Liking Settings (Newsfeed)';
    }

    // Get mode-specific elements (Group-only: post, comment, row range)
    const postItem = document.getElementById('postActionItem');
    const commentItem = document.getElementById('commentActionItem');
    const rowRangeSection = document.getElementById('rowRangeSection');

    // Popup: Hide/show based on mode
    if (postItem) postItem.classList.toggle('hidden', !isGroup);
    if (commentItem) commentItem.classList.toggle('hidden', !isGroup);
    if (rowRangeSection) rowRangeSection.classList.toggle('hidden', !isGroup);
  }

  /**
   * Toggle settings panel disabled state
   */
  toggleSettingsPanel(panelId, enabled) {
    const panel = document.getElementById(panelId);
    if (panel) {
      panel.classList.toggle('disabled', !enabled);
    }
  }

  /**
   * Save current settings
   */
  async saveSettings() {
    if (this.context === 'options') {
      // Options page: Save both group and newsfeed settings
      await this.saveAllSettings();
    } else {
      // Popup: Save settings for current mode only
      await saveSettingsFromForm(this.currentMode, this.elements);
    }
  }

  /**
   * Save all settings from options page (both group and newsfeed)
   */
  async saveAllSettings() {
    const {
      batchSizeInput,
      enablePostCheckbox,
      enableLikeCheckbox,
      enableCommentCheckbox,
      enableNewsfeedLikeCheckbox,
      minLikesInput,
      maxLikesInput,
      minCommentsInput,
      maxCommentsInput,
      startRowInput,
      endRowInput,
      dryRunCheckbox,
      randomizeSequenceCheckbox,
    } = this.elements;

    // Collect group settings
    const groupSettings = {
      batchSize: parseInt(batchSizeInput?.value) || 5,
      enablePost: enablePostCheckbox?.checked ?? true,
      enableLike: enableLikeCheckbox?.checked ?? true,
      enableComment: enableCommentCheckbox?.checked ?? false,
      minLikes: parseInt(minLikesInput?.value) || 3,
      maxLikes: parseInt(maxLikesInput?.value) || 7,
      minComments: parseInt(minCommentsInput?.value) || 2,
      maxComments: parseInt(maxCommentsInput?.value) || 5,
      startRow: startRowInput?.value ? parseInt(startRowInput.value) : null,
      endRow: endRowInput?.value ? parseInt(endRowInput.value) : null,
    };

    // Collect newsfeed settings
    const newsfeedSettings = {
      enableLike: enableNewsfeedLikeCheckbox?.checked ?? true,
      minLikes: parseInt(minLikesInput?.value) || 3,
      maxLikes: parseInt(maxLikesInput?.value) || 7,
    };

    // Collect common settings
    const commonSettings = {
      dryRun: dryRunCheckbox?.checked ?? false,
      randomizeSequence: randomizeSequenceCheckbox?.checked ?? true,
    };

    // Save both modes
    const { saveAllSettings: saveAll } = await import('../../features/settings/index.js');
    await Promise.all([
      saveAll(MODES.GROUP, groupSettings, commonSettings),
      saveAll(MODES.NEWSFEED, newsfeedSettings, commonSettings),
    ]);
  }

  /**
   * Restore Excel data from storage
   */
  async restoreExcelData() {
    const { excelData, workbook } = await getExcelDataAndWorkbook();

    if (excelData) {
      window.excelData = excelData;
      this.workbook = workbook;

      if (excelData.groups?.length > 0) {
        this.ui.showFileInfo(
          excelData.groups.length,
          excelData.posts?.length || 0,
          false
        );

        if (this.elements.startBtn) {
          this.elements.startBtn.disabled = false;
        }
        if (this.elements.endRowInput) {
          this.elements.endRowInput.placeholder = (excelData.groups.length + 1).toString();
        }
      }
    }
  }

  /**
   * Check for pending tasks in queue
   */
  async checkPendingTasks() {
    if (this.stateSync.isProcessing) return;

    const taskQueue = await getTaskQueue();
    if (taskQueue.length > 0) {
      const nextTask = taskQueue[0];
      console.log(`📋 Found ${taskQueue.length} pending task(s): ${nextTask?.type || 'unknown'}`);
      this.ui.showStatus(`Resuming: ${nextTask?.type || 'task'} pending...`, 'info');
      setTimeout(() => this.resumeProcessing(), 2000);
    }
  }

  /**
   * Resume processing existing queue
   */
  async resumeProcessing() {
    if (this.isProcessing) return;

    // Reset window title (clear BATCH_DONE)
    this.resetWindowTitle();

    this.isProcessing = true;
    this.ui.toggleProcessingUI(true);
    this.ui.showStatus('Resuming batch processing...', 'info');

    await sendToBackground({
      action: MESSAGE_TYPES.START_PROCESSING,
      data: {},
    });
  }

  /**
   * Reset window title to normal (clears BATCH_DONE signal)
   */
  resetWindowTitle() {
    if (this.context === 'options') {
      document.title = 'FB Group Poster - Settings';
      console.log('📢 Reset window title (cleared BATCH_DONE)');
    }
  }

  /**
   * Start processing
   * Builds the batch task queue and triggers background processing
   */
  async startProcessing() {
    console.log('🚀 startProcessing called');

    if (this.isProcessing) {
      this.ui.showStatus('⚠️ Processing is already in progress.', 'warning');
      return;
    }

    // Reset window title (clear BATCH_DONE)
    this.resetWindowTitle();

    // Check if there's an existing queue to resume
    const existingQueue = await getTaskQueue();
    if (existingQueue.length > 0) {
      console.log('📋 Resuming existing queue');
      return this.resumeProcessing();
    }

    // Ensure Excel data exists (for group mode)
    if (!window.excelData) {
      await this.restoreExcelData();
    }

    // Get settings for both modes
    const [groupSettings, newsfeedSettings, commonSettings] = await Promise.all([
      getSettings(MODES.GROUP),
      getSettings(MODES.NEWSFEED),
      getCommonSettings(),
    ]);

    // Determine which modes have actions
    const groupHasActions = modeHasActions(groupSettings, MODES.GROUP);
    const newsfeedHasActions = modeHasActions(newsfeedSettings, MODES.NEWSFEED);

    if (!groupHasActions && !newsfeedHasActions) {
      this.ui.showStatus('⚠️ No actions selected in either mode.', 'warning');
      return;
    }

    // Build group task data if group mode has actions
    let groupData = null;
    if (groupHasActions) {
      if (!window.excelData) {
        this.ui.showStatus('⚠️ Please upload an Excel file for group mode.', 'warning');
        return;
      }

      const { groups, posts, data } = window.excelData;

      // Validate row range
      const rowResult = validateRowRange(groupSettings.startRow, groupSettings.endRow, groups.length);
      if (!rowResult.valid) {
        this.ui.showStatus(`⚠️ ${rowResult.error}`, 'warning');
        return;
      }

      // Ensure required columns exist
      const { data: dataWithCols, assignedPostColIndex, statusColIndex, timestampColIndex } = ensureRequiredColumns([...data]);

      // Filter groups by row range
      const filteredGroups = groups.filter(g => {
        const excelRow = g.rowIndex + 1;
        return excelRow >= rowResult.startRow && excelRow <= rowResult.endRow;
      });

      if (filteredGroups.length === 0) {
        this.ui.showStatus('⚠️ No groups in selected range.', 'warning');
        return;
      }

      // Create assignments
      const assignments = filteredGroups.map(group => {
        const post = posts[Math.floor(Math.random() * posts.length)] || { content: '', mediaPath: '', comment: '' };
        return {
          rowIndex: group.rowIndex,
          groupLink: group.link,
          postContent: post.content,
          mediaPath: post.mediaPath,
          comment: post.comment,
          assignedPostNumber: posts.indexOf(post) + 1,
        };
      });

      groupData = {
        assignments,
        updatedData: dataWithCols,
        isDryRun: commonSettings.dryRun,
        batchSize: groupSettings.batchSize,
        statusColIndex,
        assignedPostColIndex,
        timestampColIndex,
        enablePost: groupSettings.enablePost,
        enableLike: groupSettings.enableLike,
        enableComment: groupSettings.enableComment,
        randomizeSequence: commonSettings.randomizeSequence,
        minLikes: groupSettings.minLikes,
        maxLikes: groupSettings.maxLikes,
        minComments: groupSettings.minComments,
        maxComments: groupSettings.maxComments,
      };

      this.updatedData = dataWithCols;
    }

    // Build newsfeed task data if newsfeed mode has actions
    let newsfeedData = null;
    if (newsfeedHasActions) {
      newsfeedData = {
        isDryRun: commonSettings.dryRun,
        enableLike: newsfeedSettings.enableLike,
        randomizeSequence: commonSettings.randomizeSequence,
        minLikes: newsfeedSettings.minLikes,
        maxLikes: newsfeedSettings.maxLikes,
      };
    }

    // Build the batch task queue
    const taskQueue = buildBatchTaskQueue({
      groupHasActions,
      newsfeedHasActions,
      randomize: commonSettings.randomizeSequence,
      includeDownload: groupHasActions, // Download if we processed groups
      includeNewsfeedBreak: false, // Can be enabled later
      groupData,
      newsfeedData,
    });

    if (taskQueue.length === 0) {
      this.ui.showStatus('⚠️ No tasks to process.', 'warning');
      return;
    }

    // Save the task queue
    await saveTaskQueue(taskQueue);
    console.log(`📋 Created batch queue with ${taskQueue.length} tasks`);

    // Update UI
    this.isProcessing = true;
    this.ui.toggleProcessingUI(true);
    this.ui.showStatus(`Starting batch processing (${taskQueue.length} tasks)...`, 'info');

    // Trigger background processing
    await sendToBackground({
      action: MESSAGE_TYPES.START_PROCESSING,
      data: {},
    });
  }

  /**
   * Stop processing
   */
  async stopProcessing() {
    console.log('⛔ stopProcessing called');

    this.isProcessing = false;
    await clearTaskQueue();

    this.ui.toggleProcessingUI(false);
    this.ui.showStatus('Processing stopped', 'info');

    await sendToBackground({ action: MESSAGE_TYPES.STOP_PROCESSING });
  }

  /**
   * Handle processing complete
   * Called when the entire batch queue is done
   */
  async handleProcessingComplete(data) {
    console.log('📥 Batch processing complete:', data);

    // Store updated data
    if (data.updatedData?.length > 0) {
      this.updatedData = data.updatedData;
    }

    const wasPartial = data.wasPartial || false;
    const batchDone = data.batchDone || false;

    // All tasks complete or stopped
    await clearTaskQueue();
    this.ui.toggleProcessingUI(false);

    // Download results if we have data
    if (this.updatedData?.length > 0) {
      // Restore workbook if needed
      if (!this.workbook) {
        const base64 = await getFromStorage(STORAGE_KEYS.SAVED_WORKBOOK);
        if (base64) {
          const arrayBuffer = base64ToArrayBuffer(base64);
          this.workbook = XLSX.read(arrayBuffer, { type: 'array' });
        }
      }

      // Download results
      const statusMsg = wasPartial
        ? '⚠️ Process stopped - saving partial progress...'
        : '✅ Batch complete! Preparing download...';

      this.ui.showStatus(statusMsg, wasPartial ? 'warning' : 'success');

      if (this.workbook) {
        await saveAndDownload(this.workbook, this.updatedData, wasPartial);
      }
    } else {
      this.ui.showStatus(wasPartial ? '⚠️ Process stopped' : '✅ Batch complete!', wasPartial ? 'warning' : 'success');
    }

    // Signal BATCH_DONE for AHK by setting window title
    if (batchDone && this.context === 'options') {
      document.title = '[BATCH_DONE] FB Group Poster - Settings';
      console.log('📢 Set window title to [BATCH_DONE] for AHK');
    }

    this.cleanup();
  }

  /**
   * Handle state changed (sync from other UI context)
   */
  async handleStateChanged(data) {
    if (data.isStopped) {
      this.isProcessing = false;
    } else if (data.isStarted) {
      this.isProcessing = true;
    }

    // Handle download request from background (for download_file task)
    if (data.downloadRequested && data.updatedData?.length > 0) {
      console.log('📥 Download requested from background');
      this.updatedData = data.updatedData;

      // Restore workbook if needed
      if (!this.workbook) {
        const base64 = await getFromStorage(STORAGE_KEYS.SAVED_WORKBOOK);
        if (base64) {
          const arrayBuffer = base64ToArrayBuffer(base64);
          this.workbook = XLSX.read(arrayBuffer, { type: 'array' });
        }
      }

      if (this.workbook) {
        await saveAndDownload(this.workbook, this.updatedData, false);
        this.ui.showStatus('📥 File downloaded', 'success');
      }
    }
  }

  /**
   * Clean up after processing
   */
  cleanup() {
    this.isProcessing = false;
    this.updatedData = null;
    this.ui.resetProgress();
  }

  /**
   * Destroy controller (cleanup)
   */
  destroy() {
    this.stateSync.cleanup();
  }
}
