/**
 * Shared UI Components
 * Common UI manipulation functions used by popup and options
 */

/**
 * UI Components Manager
 * Wraps DOM elements and provides UI manipulation methods
 */
export class UIComponents {
  /**
   * Create UI components manager
   * @param {Object} elements - Object containing DOM element references
   */
  constructor(elements) {
    this.elements = elements;
    this.statusTimeout = null;
  }

  /**
   * Show a status message
   * @param {string} message - Message to display
   * @param {string} type - Message type ('info', 'success', 'warning', 'error')
   * @param {number} duration - Auto-hide duration in ms (0 = no auto-hide)
   */
  showStatus(message, type = 'info', duration = 5000) {
    const { statusMessage } = this.elements;
    if (!statusMessage) return;

    // Clear existing timeout
    if (this.statusTimeout) {
      clearTimeout(this.statusTimeout);
    }

    statusMessage.textContent = message;
    statusMessage.className = `status-message ${type}`;
    statusMessage.classList.remove('hidden');

    // Auto-hide
    if (duration > 0) {
      this.statusTimeout = setTimeout(() => {
        statusMessage.classList.add('hidden');
      }, duration);
    }
  }

  /**
   * Hide status message
   */
  hideStatus() {
    const { statusMessage } = this.elements;
    if (statusMessage) {
      statusMessage.classList.add('hidden');
    }
  }

  /**
   * Update progress display
   * @param {Object} data - { current, total, status, successCount, failedCount }
   */
  updateProgress(data) {
    const { progressText, progressBar, progressCounter, currentStatus } = this.elements;

    if (progressText && data.status) {
      progressText.textContent = data.status;
    }

    if (progressBar && progressCounter && data.current !== undefined && data.total !== undefined) {
      this.updateProgressBar(data.current, data.total);
    }

    if (currentStatus && data.successCount !== undefined && data.failedCount !== undefined) {
      currentStatus.textContent = `✅ ${data.successCount} posted | ❌ ${data.failedCount} failed`;
      currentStatus.style.background = '';
    }
  }

  /**
   * Update progress bar
   * @param {number} current - Current progress
   * @param {number} total - Total items
   */
  updateProgressBar(current, total) {
    const { progressBar, progressCounter } = this.elements;

    const percentage = total > 0 ? (current / total) * 100 : 0;

    if (progressBar) {
      progressBar.style.width = `${percentage}%`;
    }

    if (progressCounter) {
      progressCounter.textContent = `${current} / ${total} groups`;
    }
  }

  /**
   * Update countdown display
   * @param {Object} data - { batchNumber, timeRemaining }
   */
  updateCountdown(data) {
    const { progressText, currentStatus } = this.elements;
    const { batchNumber, timeRemaining } = data;

    if (progressText) {
      progressText.textContent = `⏳ Cooldown after Batch ${batchNumber}`;
    }

    if (currentStatus) {
      currentStatus.textContent = `Next batch in: ${timeRemaining}`;
      currentStatus.style.background = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)';
    }

    // Update page title
    document.title = `⏳ ${timeRemaining} - Random Poster`;
  }

  /**
   * Toggle processing UI state
   * @param {boolean} isProcessing - Whether processing is active
   */
  toggleProcessingUI(isProcessing) {
    const { startBtn, stopBtn, progressInfo } = this.elements;

    if (startBtn) {
      startBtn.classList.toggle('hidden', isProcessing);
      startBtn.disabled = isProcessing;
    }

    if (stopBtn) {
      stopBtn.classList.toggle('hidden', !isProcessing);
    }

    if (progressInfo) {
      progressInfo.classList.toggle('hidden', !isProcessing);
    }

    // Disable/enable form inputs
    this.toggleInputs(isProcessing);
  }

  /**
   * Toggle input elements disabled state
   * @param {boolean} disable - Whether to disable inputs
   */
  toggleInputs(disable) {
    const inputs = document.querySelectorAll('input, select, button:not(#stopBtn):not(#openOptionsBtn)');
    inputs.forEach(input => {
      input.disabled = disable;
    });
  }

  /**
   * Show file info after Excel upload
   * @param {number} groupCount - Number of groups
   * @param {number} postCount - Number of posts
   * @param {boolean} hasComments - Whether comments exist
   */
  showFileInfo(groupCount, postCount, hasComments = false) {
    const { fileInfo } = this.elements;
    if (!fileInfo) return;

    let text = `📊 Loaded: ${groupCount} groups`;
    if (postCount > 0) {
      text += `, ${postCount} unique posts`;
      if (hasComments) {
        text += ' (with comments)';
      }
    }

    fileInfo.textContent = text;
    fileInfo.classList.remove('hidden');
  }

  /**
   * Hide file info
   */
  hideFileInfo() {
    const { fileInfo } = this.elements;
    if (fileInfo) {
      fileInfo.classList.add('hidden');
    }
  }

  /**
   * Update row range display
   * @param {Object} result - Validation result { valid, useAll, count, startRow, endRow, error }
   * @param {number} totalGroups - Total groups available
   */
  updateRowRangeDisplay(result, totalGroups) {
    const { rowRangeInfo } = this.elements;
    if (!rowRangeInfo) return;

    rowRangeInfo.classList.remove('hidden');

    if (result.valid) {
      rowRangeInfo.className = 'row-range-info success';
      rowRangeInfo.textContent = result.useAll
        ? `All ${totalGroups} groups selected`
        : `Rows ${result.startRow}-${result.endRow} (${result.count} groups)`;
    } else {
      rowRangeInfo.className = 'row-range-info error';
      rowRangeInfo.textContent = result.error;
    }
  }

  /**
   * Reset progress display
   */
  resetProgress() {
    const { progressText, progressBar, progressCounter, currentStatus } = this.elements;

    if (progressText) progressText.textContent = '';
    if (progressBar) progressBar.style.width = '0%';
    if (progressCounter) progressCounter.textContent = '0 / 0 groups';
    if (currentStatus) {
      currentStatus.textContent = '';
      currentStatus.style.background = '';
    }

    // NOTE: Don't reset document.title here - it's managed by controller
    // for BATCH_DONE signaling to AHK
  }

  /**
   * Toggle settings section visibility
   * @param {string} sectionId - Section element ID
   * @param {boolean} show - Whether to show the section
   */
  toggleSection(sectionId, show) {
    const section = document.getElementById(sectionId);
    if (section) {
      section.classList.toggle('hidden', !show);
    }
  }

  /**
   * Toggle settings panel disabled state
   * @param {string} panelId - Panel element ID
   * @param {boolean} disabled - Whether to disable
   */
  toggleSettingsPanel(panelId, disabled) {
    const panel = document.getElementById(panelId);
    if (panel) {
      panel.classList.toggle('disabled', disabled);
    }
  }
}
