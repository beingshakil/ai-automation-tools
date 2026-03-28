/**
 * Main popup controller
 */

import { MessageAction, UserSettings, DEFAULT_SETTINGS, SettingsPreset, SystemInstruction, SystemInstructionsData, ExpectedOutputFormat, ColumnFillConfig } from '@/types';
import { buildSystemPromptWithFormat, applyFillDown, formatDuration } from '@/core/utils';
import { storage, messageBus, fileService, dataExporter } from '@/core/services';
import { CustomSystemPrompt } from '@/core/services/storage';
import { StatusPanel } from './components/StatusPanel';
import { ProgressBar } from './components/ProgressBar';
import { FileUploader } from './components/FileUploader';
import { ColumnSelector } from './components/ColumnSelector';
import { UsageStats } from './components/UsageStats';

// Platform display names mapping
const PLATFORM_NAMES: Record<string, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  lmarena: 'LM Arena',
  aistudio: 'AI Studio',
};

export class PopupController {
  private statusPanel!: StatusPanel;
  private progressBar!: ProgressBar;
  private fileUploader!: FileUploader;
  private columnSelector!: ColumnSelector;
  private usageStats!: UsageStats;
  private settings: UserSettings = { ...DEFAULT_SETTINGS };
  private presets: SettingsPreset[] = [];
  private systemInstructions: SystemInstruction[] = [];
  private customSystemPrompts: CustomSystemPrompt[] = [];
  private isEditingPrompt: boolean = false;
  private editingPromptId: string | null = null;
  private activeTab: 'home' | 'settings' = 'home';
  private currentFile: File | null = null;
  private currentHeaders: string[] = [];
  private currentRowData: Record<string, string>[] = [];
  private currentFillConfigs: ColumnFillConfig[] = [];
  private timeTickInterval: ReturnType<typeof setInterval> | null = null;
  private lastStartedAt: number | null = null;
  private lastTotalPausedMs: number = 0;
  private lastProcessedCount: number = 0;

  async initialize(): Promise<void> {
    await this.loadSystemInstructions();
    await this.loadPresets();
    await this.loadSettings();
    this.initializeComponents();
    this.bindEvents();
    this.initializeCollapsibleSections();
    await this.refreshUI();
    this.setupMessageListener();
    await this.detectPlatform();
  }

  private initializeCollapsibleSections(): void {
    const sections = document.querySelectorAll('.config-section');

    document.querySelectorAll('.config-section-header').forEach(header => {
      header.addEventListener('click', () => {
        const section = header.closest('.config-section');
        const isOpen = section?.classList.contains('open');

        // Close all sections first (accordion behavior)
        sections.forEach(s => s.classList.remove('open'));

        // Toggle the clicked section (if it was closed, open it)
        if (!isOpen) {
          section?.classList.add('open');
        }
      });
    });
  }

  private initializeComponents(): void {
    this.statusPanel = new StatusPanel();
    this.progressBar = new ProgressBar();
    this.fileUploader = new FileUploader();
    this.columnSelector = new ColumnSelector();
    this.usageStats = new UsageStats();

    this.columnSelector.onChange((columnIndices) => this.handleColumnChange(columnIndices));
    this.columnSelector.onFillChange((fillConfigs) => this.handleFillConfigChange(fillConfigs));
  }

  private bindEvents(): void {
    // File upload
    const uploadArea = document.getElementById('uploadArea');
    const fileInput = document.getElementById('fileInput') as HTMLInputElement;

    uploadArea?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => this.handleFileUpload(fileInput));

    // Drag-and-drop file upload (workaround for popup closing on file picker)
    uploadArea?.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      uploadArea.classList.add('drag-over');
    });
    uploadArea?.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      uploadArea.classList.remove('drag-over');
    });
    uploadArea?.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      uploadArea.classList.remove('drag-over');
      const file = e.dataTransfer?.files[0];
      if (file) {
        this.processFile(file);
      }
    });

    // Remove file button
    document.getElementById('removeFileBtn')?.addEventListener('click', () => this.removeFile());

    // Select all columns button
    document.getElementById('selectAllBtn')?.addEventListener('click', () => this.toggleSelectAllColumns());

    // Include header names checkbox
    document.getElementById('includeHeaderNames')?.addEventListener('change', (e) => {
      const checkbox = e.target as HTMLInputElement;
      this.settings.includeHeaderNames = checkbox.checked;
      chrome.storage.local.set({ userSettings: this.settings });
      // Re-process columns with new setting
      const selectedColumns = this.columnSelector.getSelectedColumns();
      if (selectedColumns.length > 0) {
        this.handleColumnChange(selectedColumns);
      }
    });

    // New line separated input checkbox
    document.getElementById('newLineSeparatedInput')?.addEventListener('change', (e) => {
      const checkbox = e.target as HTMLInputElement;
      this.settings.newLineSeparatedInput = checkbox.checked;
      chrome.storage.local.set({ userSettings: this.settings });
      // Re-process columns with new setting
      const selectedColumns = this.columnSelector.getSelectedColumns();
      if (selectedColumns.length > 0) {
        this.handleColumnChange(selectedColumns);
      }
    });

    // Control buttons
    document.getElementById('startBtn')?.addEventListener('click', () => this.startCollection());
    document.getElementById('stopBtn')?.addEventListener('click', () => this.stopCollection());

    // Export
    document.getElementById('exportBtn')?.addEventListener('click', () => this.exportData());

    // Download failed rows
    document.getElementById('downloadFailedBtn')?.addEventListener('click', () => this.downloadFailedRows());

    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.switchTab((btn as HTMLElement).dataset.tab as 'home' | 'settings');
      });
    });

    // Settings
    document.getElementById('saveSettings')?.addEventListener('click', () => this.saveSettings());

    // Presets
    document.getElementById('presetSelect')?.addEventListener('change', (e) => this.onPresetChange(e));
    document.getElementById('savePresetBtn')?.addEventListener('click', () => this.saveAsPreset());
    document.getElementById('deletePresetBtn')?.addEventListener('click', () => this.deletePreset());

    // System instruction
    document.getElementById('systemInstructionSelect')?.addEventListener('change', (e) => {
      const select = e.target as HTMLSelectElement;
      this.settings.selectedSystemInstructionId = select.value || null;
      this.updatePromptActionButtons();
    });

    // Custom prompt CRUD buttons
    document.getElementById('addPromptBtn')?.addEventListener('click', () => this.showPromptForm('create'));
    document.getElementById('editPromptBtn')?.addEventListener('click', () => this.showPromptForm('edit'));
    document.getElementById('deletePromptBtn')?.addEventListener('click', () => this.deleteCustomPrompt());
    document.getElementById('savePromptBtn')?.addEventListener('click', () => this.saveCustomPrompt());
    document.getElementById('cancelPromptBtn')?.addEventListener('click', () => this.hidePromptForm());

    // Expected output format
    document.getElementById('expectedOutputFormat')?.addEventListener('change', (e) => {
      const select = e.target as HTMLSelectElement;
      this.settings.expectedOutputFormat = select.value as ExpectedOutputFormat;
    });

    // Append format instructions toggle
    document.getElementById('appendFormatInstructions')?.addEventListener('change', (e) => {
      const checkbox = e.target as HTMLInputElement;
      this.settings.appendFormatInstructions = checkbox.checked;
    });

    // Prepend instruction to input
    document.getElementById('prependInstructionCheckbox')?.addEventListener('change', (e) => {
      const checkbox = e.target as HTMLInputElement;
      this.settings.prependInstructionToInput = checkbox.checked;
    });

    // Clear
    document.getElementById('clearBtn')?.addEventListener('click', () => this.clearAll());
    document.getElementById('resetAllBtn')?.addEventListener('click', () => this.factoryReset());

    // Range inputs - update total when range changes
    document.getElementById('startRow')?.addEventListener('input', () => this.updateTotalFromRange());
    document.getElementById('endRow')?.addEventListener('input', () => this.updateTotalFromRange());
  }

  private async handleFileUpload(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    if (!file) return;
    await this.processFile(file);
  }

  private async processFile(file: File): Promise<void> {

    try {
      // Store file reference for re-parsing when column changes
      this.currentFile = file;

      // Get headers first
      const headerResult = await fileService.getHeaders(file);
      this.currentHeaders = headerResult.headers;

      // Parse with ALL columns to store complete row data for column recalculation
      const allColumnIndices = this.currentHeaders.map((_, i) => i);
      const fullResult = await fileService.parseFile(file, allColumnIndices);

      // Derive keywords and selected rowData for default column [0]
      this.currentFillConfigs = [];
      const { keywords, rowData } = this.deriveFromFullRowData(fullResult.rowData, [0], this.settings.includeHeaderNames, this.currentFillConfigs);
      this.currentRowData = rowData;

      // Save to storage BEFORE showing column selector to prevent race condition
      await storage.keywords.save({
        keywords,
        filename: file.name,
        columnIndices: [0],
        headers: this.currentHeaders,
        rowData,
        fullRowData: fullResult.rowData,
      });

      // Clear previous collection state and data when new file is uploaded
      // This ensures clicking Start will begin fresh with new file data
      await storage.state.clear();
      await storage.data.clear();

      // Show column selector AFTER save completes so handleColumnChange can access fullRowData
      if (this.currentHeaders.length > 1) {
        this.columnSelector.show(this.currentHeaders, [0]);
      }

      this.fileUploader.showFileInfo(file.name, keywords.length);
      this.enableStartButton(keywords.length > 0);
      this.updateRangeInputs(keywords.length);
    } catch (error) {
      alert(`Error parsing file: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Derive keywords and selected-column rowData from full row data
   */
  private deriveFromFullRowData(
    fullRowData: Record<string, string>[],
    columnIndices: number[],
    includeHeaderNames: boolean = false,
    fillConfigs: ColumnFillConfig[] = []
  ): { keywords: string[]; rowData: Record<string, string>[] } {
    const filledData = applyFillDown(fullRowData, this.currentHeaders, fillConfigs);
    const keywords: string[] = [];
    const rowData: Record<string, string>[] = [];

    for (const fullRow of filledData) {
      const values = columnIndices
        .map(idx => {
          const header = this.currentHeaders[idx];
          const value = header ? (fullRow[header] || '').trim() : '';
          if (!value) return '';

          // Include header name with value if option is enabled
          if (includeHeaderNames && header) {
            return `${header}: ${value}`;
          }
          return value;
        })
        .filter(Boolean);

      if (values.length > 0) {
        const separator = this.settings.newLineSeparatedInput ? '\n' : ' ';
        keywords.push(values.join(separator));
        const row: Record<string, string> = {};
        columnIndices.forEach(idx => {
          const header = this.currentHeaders[idx];
          if (header) row[header] = (fullRow[header] || '').trim();
        });
        rowData.push(row);
      }
    }

    return { keywords, rowData };
  }

  private async removeFile(): Promise<void> {
    this.currentFile = null;
    this.currentHeaders = [];
    this.currentRowData = [];

    await storage.keywords.clear();

    // Reset file input
    const fileInput = document.getElementById('fileInput') as HTMLInputElement;
    if (fileInput) fileInput.value = '';

    // Show upload area, hide file info card
    document.getElementById('uploadArea')?.classList.remove('hidden');
    document.getElementById('fileInfoCard')?.classList.add('hidden');

    // Hide column selector and range section
    document.getElementById('columnConfig')?.classList.add('hidden');
    document.getElementById('rangeSection')?.classList.add('hidden');

    // Reset stats
    this.updateStats(0, 0, 0, 0);

    // Disable start button
    this.enableStartButton(false);
  }

  private toggleSelectAllColumns(): void {
    const checkboxes = document.querySelectorAll('#columnCheckboxList input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    const allChecked = Array.from(checkboxes).every(cb => cb.checked);

    checkboxes.forEach(cb => {
      cb.checked = !allChecked;
      const colIndex = cb.value;
      const tableRow = document.querySelector<HTMLElement>(`.col-table-row[data-col="${colIndex}"]`);
      const fillSelect = document.querySelector<HTMLSelectElement>(`.fill-mode-select[data-col="${colIndex}"]`);
      if (tableRow) {
        tableRow.classList.toggle('selected', cb.checked);
      }
      if (fillSelect) {
        fillSelect.style.visibility = cb.checked ? 'visible' : 'hidden';
      }
      if (!cb.checked) {
        const groupRow = document.querySelector<HTMLElement>(`.col-table-group-row[data-col="${colIndex}"]`);
        if (groupRow) groupRow.style.display = 'none';
      }
    });

    // Trigger column change with all or none selected
    const indices = Array.from(checkboxes)
      .map((cb, i) => cb.checked ? i : -1)
      .filter(i => i >= 0);

    if (indices.length > 0) {
      this.handleColumnChange(indices);
    }
  }

  private updateStats(
    processed: number, collected: number, total: number, failed: number,
    totalElapsedMs?: number, avgTimePerKeywordMs?: number,
    startedAt?: number | null, totalPausedMs?: number
  ): void {
    const processedEl = document.getElementById('processedCount');
    const collectedEl = document.getElementById('collectedCount');
    const totalEl = document.getElementById('totalCount');
    const failedEl = document.getElementById('failedCount');
    const downloadFailedBtn = document.getElementById('downloadFailedBtn');
    const timeSection = document.getElementById('timeStatsSection');
    const totalTimeEl = document.getElementById('totalTime');
    const avgTimeEl = document.getElementById('avgTime');

    if (processedEl) processedEl.textContent = String(processed);
    if (collectedEl) collectedEl.textContent = String(collected);
    if (totalEl) totalEl.textContent = String(total);
    if (failedEl) failedEl.textContent = String(failed);

    // Show/hide download failed button based on failed count
    if (downloadFailedBtn) {
      downloadFailedBtn.classList.toggle('hidden', failed === 0);
    }

    // Update time stats
    if (startedAt) {
      this.lastStartedAt = startedAt;
      this.lastTotalPausedMs = totalPausedMs || 0;
      this.lastProcessedCount = processed;
    }
    if (timeSection) {
      if (totalElapsedMs !== undefined && totalElapsedMs > 0) {
        timeSection.style.display = 'flex';
        if (totalTimeEl) totalTimeEl.textContent = formatDuration(Math.max(0, totalElapsedMs));
        if (avgTimeEl) avgTimeEl.textContent = avgTimePerKeywordMs
          ? formatDuration(avgTimePerKeywordMs) : '--';
      } else if (!this.lastStartedAt) {
        timeSection.style.display = 'none';
      }
    }
  }

  private startLiveTimer(): void {
    this.stopLiveTimer();
    this.timeTickInterval = setInterval(() => {
      if (!this.lastStartedAt) return;
      const elapsed = (Date.now() - this.lastStartedAt) - this.lastTotalPausedMs;
      const totalTimeEl = document.getElementById('totalTime');
      const avgTimeEl = document.getElementById('avgTime');
      const timeSection = document.getElementById('timeStatsSection');
      if (timeSection) timeSection.style.display = 'flex';
      if (totalTimeEl) totalTimeEl.textContent = formatDuration(Math.max(0, elapsed));
      if (avgTimeEl && this.lastProcessedCount > 0) {
        avgTimeEl.textContent = formatDuration(Math.round(elapsed / this.lastProcessedCount));
      }
    }, 1000);
  }

  private stopLiveTimer(): void {
    if (this.timeTickInterval) {
      clearInterval(this.timeTickInterval);
      this.timeTickInterval = null;
    }
  }

  private updateTotalFromRange(saveToStorage: boolean = true): void {
    const startRowInput = document.getElementById('startRow') as HTMLInputElement;
    const endRowInput = document.getElementById('endRow') as HTMLInputElement;
    const totalEl = document.getElementById('totalCount');

    if (!startRowInput || !endRowInput || !totalEl) return;

    const startRow = Math.max(2, parseInt(startRowInput.value) || 2);
    // Empty endRow means "all rows" - use max attribute as the total row count
    const endRowValue = endRowInput.value.trim();
    const endRow = endRowValue ? parseInt(endRowValue) : parseInt(endRowInput.max) || undefined;

    // Calculate total from range (both inclusive, row 2 is first data row)
    const total = endRow ? Math.max(0, endRow - startRow + 1) : Math.max(0, (parseInt(endRowInput.max) || startRow) - startRow + 1);
    totalEl.textContent = String(total);

    // Persist range settings to storage (only when triggered by user input)
    if (saveToStorage) {
      storage.keywords.updateRange(startRow, endRow);
    }
  }

  private async handleColumnChange(columnIndices: number[]): Promise<void> {
    try {
      const storedFile = await storage.keywords.get();
      if (!storedFile) return;

      let keywords: string[];
      let rowData: Record<string, string>[];
      let fullRowData = storedFile.fullRowData;

      if (fullRowData) {
        // fullRowData available - recalculate from stored data (works with or without File)
        const derived = this.deriveFromFullRowData(fullRowData, columnIndices, this.settings.includeHeaderNames, this.currentFillConfigs);
        keywords = derived.keywords;
        rowData = derived.rowData;
      } else if (this.currentFile) {
        // No fullRowData but File available - parse from file and build fullRowData
        const allColumnIndices = this.currentHeaders.map((_, i) => i);
        const fullResult = await fileService.parseFile(this.currentFile, allColumnIndices);
        fullRowData = fullResult.rowData;

        const derived = this.deriveFromFullRowData(fullRowData, columnIndices, this.settings.includeHeaderNames, this.currentFillConfigs);
        keywords = derived.keywords;
        rowData = derived.rowData;
      } else {
        // No fullRowData and no File - user needs to re-upload
        alert('Please re-upload the file to change column selection.');
        return;
      }

      this.currentRowData = rowData;
      await storage.keywords.save({
        keywords,
        filename: storedFile.name,
        columnIndices,
        headers: this.currentHeaders,
        rowData,
        fullRowData,
        fillConfigs: this.currentFillConfigs,
        startRow: storedFile.startRow,
        endRow: storedFile.endRow,
      });

      this.fileUploader.showFileInfo(storedFile.name, keywords.length);
      this.enableStartButton(keywords.length > 0);
      this.updateRangeInputs(keywords.length);
    } catch (error) {
      alert(`Error parsing column: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private async handleFillConfigChange(fillConfigs: ColumnFillConfig[]): Promise<void> {
    this.currentFillConfigs = fillConfigs;
    const selectedColumns = this.columnSelector.getSelectedColumns();
    if (selectedColumns.length > 0) {
      await this.handleColumnChange(selectedColumns);
    }
  }

  private async startCollection(): Promise<void> {
    // Check if we should auto-resume from previous state
    const shouldResume = await storage.state.canResume();
    if (shouldResume) {
      await messageBus.send(MessageAction.RESUME_COLLECTION);
      this.statusPanel.setStatus('running', 'Resuming collection...');
      this.toggleControlButtons('running');
      return;
    }

    // Fresh start: Ensure start row is at least 2 (skip header), then convert to 0-based index
    const startRowInput = Math.max(2, parseInt((document.getElementById('startRow') as HTMLInputElement).value));
    const startRow = startRowInput - 2; // Convert to 0-based index (row 2 = index 0)
    const endRowRaw = (document.getElementById('endRow') as HTMLInputElement).value.trim();
    const endRow = endRowRaw ? parseInt(endRowRaw) - 1 : undefined; // Empty means all rows
    const keywords = await storage.keywords.getRange(startRow, endRow);

    if (keywords.length === 0) {
      alert('No keywords to process');
      return;
    }

    // Get selected system instruction description
    let systemPrompt: string | undefined;
    if (this.settings.selectedSystemInstructionId) {
      const selectedId = this.settings.selectedSystemInstructionId;

      // Check custom prompts first
      if (selectedId.startsWith('custom_')) {
        const customPrompt = this.customSystemPrompts.find(p => p.id === selectedId);
        if (customPrompt) {
          systemPrompt = customPrompt.description;
        }
      } else {
        // Check predefined prompts
        const instruction = this.systemInstructions.find(i => i.id === selectedId);
        if (instruction) {
          systemPrompt = instruction.description;
        }
      }
    }

    // Apply output format instructions to system prompt (if toggle is enabled)
    const expectedOutputFormat = this.settings.expectedOutputFormat || 'auto';
    if (systemPrompt && expectedOutputFormat !== 'auto' && (this.settings.appendFormatInstructions ?? true)) {
      systemPrompt = buildSystemPromptWithFormat(systemPrompt, expectedOutputFormat, this.settings.batchOutputMode);
    }

    await messageBus.send(MessageAction.START_COLLECTION, {
      keywords,
      systemPrompt,
      startIndex: startRow,
      endIndex: endRow,
      expectedOutputFormat,
      prependInstructionToInput: this.settings.prependInstructionToInput,
    });
    this.statusPanel.setStatus('running', 'Starting collection...');
    this.toggleControlButtons('running');
  }

  private async stopCollection(): Promise<void> {
    await messageBus.send(MessageAction.STOP_COLLECTION);
    this.statusPanel.setStatus('stopped', 'Collection stopped');
    this.toggleControlButtons('stopped');
  }

  private async exportData(): Promise<void> {
    const format = (document.getElementById('exportFormat') as HTMLSelectElement).value as any;
    const result = await dataExporter.export({ format });

    if (!result.success) {
      alert(`Export failed: ${result.error}`);
    }
  }

  private async downloadFailedRows(): Promise<void> {
    const savedState = await storage.state.get();
    const failedKeywords = savedState?.failedKeywords || [];

    if (failedKeywords.length === 0) {
      alert('No failed rows to download');
      return;
    }

    const uploadedFile = await storage.keywords.get();
    if (!uploadedFile) {
      alert('No uploaded file data found');
      return;
    }

    // Build CSV content with original row data for failed keywords
    const headers = uploadedFile.headers || [];
    const rowData = uploadedFile.rowData || [];
    const keywords = uploadedFile.keywords || [];

    // Find indices of failed keywords
    const failedIndices: number[] = [];
    failedKeywords.forEach(failedKw => {
      const index = keywords.indexOf(failedKw);
      if (index !== -1) {
        failedIndices.push(index);
      }
    });

    // Build CSV rows
    const csvRows: string[] = [];

    // Add header row
    if (headers.length > 0) {
      csvRows.push(headers.map(h => `"${h.replace(/"/g, '""')}"`).join(','));
    }

    // Add failed rows data
    failedIndices.forEach(index => {
      const row = rowData[index];
      if (row) {
        const values = headers.map(h => {
          const val = row[h] || '';
          return `"${String(val).replace(/"/g, '""')}"`;
        });
        csvRows.push(values.join(','));
      }
    });

    // Create and download file
    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;

    // Generate filename
    const baseName = uploadedFile.name?.replace(/\.[^/.]+$/, '') || 'failed';
    link.download = `${baseName}_failed_${failedKeywords.length}rows.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  private switchTab(tabName: 'home' | 'settings'): void {
    this.activeTab = tabName;

    // Update tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', (btn as HTMLElement).dataset.tab === tabName);
    });

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.toggle('active', (content as HTMLElement).dataset.tab === tabName);
    });
  }

  private async loadSettings(): Promise<void> {
    const result = await chrome.storage.local.get('userSettings');
    this.settings = { ...DEFAULT_SETTINGS, ...result.userSettings };
    this.applySettingsToUI();
  }

  private applySettingsToUI(): void {
    (document.getElementById('batchSize') as HTMLInputElement).value = String(this.settings.batchSize);
    (document.getElementById('promptsPerChat') as HTMLInputElement).value = String(this.settings.promptsPerChat);
    (document.getElementById('maxRetries') as HTMLInputElement).value = String(this.settings.maxRetries);
    (document.getElementById('delayBetweenPrompts') as HTMLInputElement).value = String(this.settings.delayBetweenPrompts);
    (document.getElementById('repetition') as HTMLInputElement).value = String(this.settings.repetition);
    (document.getElementById('autoDownload') as HTMLInputElement).checked = this.settings.autoDownload;

    const systemInstructionSelect = document.getElementById('systemInstructionSelect') as HTMLSelectElement;
    if (systemInstructionSelect) {
      systemInstructionSelect.value = this.settings.selectedSystemInstructionId || '';
      this.updatePromptActionButtons();
    }

    const expectedOutputFormatSelect = document.getElementById('expectedOutputFormat') as HTMLSelectElement;
    if (expectedOutputFormatSelect) {
      expectedOutputFormatSelect.value = this.settings.expectedOutputFormat || 'auto';
    }

    const appendFormatCheckbox = document.getElementById('appendFormatInstructions') as HTMLInputElement;
    if (appendFormatCheckbox) {
      appendFormatCheckbox.checked = this.settings.appendFormatInstructions ?? true;
    }

    const prependInstructionCheckbox = document.getElementById('prependInstructionCheckbox') as HTMLInputElement;
    if (prependInstructionCheckbox) {
      prependInstructionCheckbox.checked = this.settings.prependInstructionToInput || false;
    }

    const batchOutputModeSelect = document.getElementById('batchOutputMode') as HTMLSelectElement;
    if (batchOutputModeSelect) {
      batchOutputModeSelect.value = this.settings.batchOutputMode || 'per-keyword';
    }

    const includeHeaderNamesCheckbox = document.getElementById('includeHeaderNames') as HTMLInputElement;
    if (includeHeaderNamesCheckbox) {
      includeHeaderNamesCheckbox.checked = this.settings.includeHeaderNames || false;
    }

    const newLineSeparatedInputCheckbox = document.getElementById('newLineSeparatedInput') as HTMLInputElement;
    if (newLineSeparatedInputCheckbox) {
      newLineSeparatedInputCheckbox.checked = this.settings.newLineSeparatedInput || false;
    }

    const exportFormatSelect = document.getElementById('exportFormat') as HTMLSelectElement;
    if (exportFormatSelect) {
      exportFormatSelect.value = this.settings.exportFormat || 'xlsx';
    }

    const autoScrollCheckbox = document.getElementById('autoScrollDuringGeneration') as HTMLInputElement;
    if (autoScrollCheckbox) {
      autoScrollCheckbox.checked = this.settings.autoScrollDuringGeneration ?? true;
    }

    const validateResponseCheckbox = document.getElementById('validateResponseBeforeData') as HTMLInputElement;
    if (validateResponseCheckbox) {
      validateResponseCheckbox.checked = this.settings.validateResponseBeforeData || false;
    }

    const selectedModelSelect = document.getElementById('selectedModel') as HTMLSelectElement;
    if (selectedModelSelect) {
      selectedModelSelect.value = this.settings.selectedModel || '';
    }

    const extendedThinkingCheckbox = document.getElementById('extendedThinkingEnabled') as HTMLInputElement;
    if (extendedThinkingCheckbox) {
      extendedThinkingCheckbox.checked = this.settings.extendedThinkingEnabled || false;
    }

    // Usage limit settings
    const usageLimitEnabledCheckbox = document.getElementById('usageLimitEnabled') as HTMLInputElement;
    const usageLimitSettingsDiv = document.getElementById('usageLimitSettings');
    if (usageLimitEnabledCheckbox) {
      usageLimitEnabledCheckbox.checked = this.settings.usageLimitEnabled || false;
      if (usageLimitSettingsDiv) {
        usageLimitSettingsDiv.classList.toggle('hidden', !this.settings.usageLimitEnabled);
      }
      usageLimitEnabledCheckbox.addEventListener('change', () => {
        usageLimitSettingsDiv?.classList.toggle('hidden', !usageLimitEnabledCheckbox.checked);
      });
    }
    const usageLimitPercentInput = document.getElementById('usageLimitPercent') as HTMLInputElement;
    if (usageLimitPercentInput) {
      usageLimitPercentInput.value = String(this.settings.usageLimitPercent ?? 80);
    }
    const usageLimitMetricSelect = document.getElementById('usageLimitMetric') as HTMLSelectElement;
    if (usageLimitMetricSelect) {
      usageLimitMetricSelect.value = this.settings.usageLimitMetric || 'session';
    }
    const cooldownCheckbox = document.getElementById('usageLimitCooldownEnabled') as HTMLInputElement;
    if (cooldownCheckbox) {
      cooldownCheckbox.checked = this.settings.usageLimitCooldownEnabled ?? true;
    }

    // Restore selected preset
    const presetSelect = document.getElementById('presetSelect') as HTMLSelectElement;
    if (presetSelect && this.settings.selectedPreset) {
      presetSelect.value = this.settings.selectedPreset;
      this.updateDeleteButton();
    }
  }

  private async saveSettings(): Promise<void> {
    const systemInstructionSelect = document.getElementById('systemInstructionSelect') as HTMLSelectElement;
    const expectedOutputFormatSelect = document.getElementById('expectedOutputFormat') as HTMLSelectElement;
    const prependInstructionCheckbox = document.getElementById('prependInstructionCheckbox') as HTMLInputElement;

    this.settings = {
      ...this.settings,
      batchSize: parseInt((document.getElementById('batchSize') as HTMLInputElement).value),
      promptsPerChat: parseInt((document.getElementById('promptsPerChat') as HTMLInputElement).value),
      maxRetries: parseInt((document.getElementById('maxRetries') as HTMLInputElement).value),
      delayBetweenPrompts: parseInt((document.getElementById('delayBetweenPrompts') as HTMLInputElement).value),
      repetition: parseInt((document.getElementById('repetition') as HTMLInputElement).value) || 1,
      autoDownload: (document.getElementById('autoDownload') as HTMLInputElement).checked,
      autoScrollDuringGeneration: (document.getElementById('autoScrollDuringGeneration') as HTMLInputElement)?.checked ?? true,
      exportFormat: (document.getElementById('exportFormat') as HTMLSelectElement)?.value as any || 'xlsx',
      selectedSystemInstructionId: systemInstructionSelect?.value || null,
      expectedOutputFormat: (expectedOutputFormatSelect?.value as ExpectedOutputFormat) || 'auto',
      appendFormatInstructions: (document.getElementById('appendFormatInstructions') as HTMLInputElement)?.checked ?? true,
      prependInstructionToInput: prependInstructionCheckbox?.checked || false,
      validateResponseBeforeData: (document.getElementById('validateResponseBeforeData') as HTMLInputElement)?.checked || false,
      batchOutputMode: (document.getElementById('batchOutputMode') as HTMLSelectElement)?.value as 'per-keyword' | 'unified' || 'per-keyword',
      includeHeaderNames: (document.getElementById('includeHeaderNames') as HTMLInputElement)?.checked || false,
      newLineSeparatedInput: (document.getElementById('newLineSeparatedInput') as HTMLInputElement)?.checked || false,
      selectedModel: (document.getElementById('selectedModel') as HTMLSelectElement)?.value || null,
      extendedThinkingEnabled: (document.getElementById('extendedThinkingEnabled') as HTMLInputElement)?.checked || false,
      usageLimitEnabled: (document.getElementById('usageLimitEnabled') as HTMLInputElement)?.checked || false,
      usageLimitPercent: parseInt((document.getElementById('usageLimitPercent') as HTMLInputElement)?.value) || 80,
      usageLimitMetric: ((document.getElementById('usageLimitMetric') as HTMLSelectElement)?.value as 'session' | 'weekly') || 'session',
      usageLimitCooldownEnabled: (document.getElementById('usageLimitCooldownEnabled') as HTMLInputElement)?.checked ?? true,
    };

    await chrome.storage.local.set({ userSettings: this.settings });
    alert('Settings saved!');
  }

  private async loadPresets(): Promise<void> {
    const result = await chrome.storage.local.get('settingsPresets');
    this.presets = result.settingsPresets || [
      { name: 'Default', settings: { ...DEFAULT_SETTINGS } }
    ];
    this.renderPresetOptions();
  }

  private async loadSystemInstructions(): Promise<void> {
    try {
      const url = chrome.runtime.getURL('data/system_instructions.json');
      // Add cache-busting to prevent stale instruction data
      const response = await fetch(url, { cache: 'no-store' });
      const data: SystemInstructionsData = await response.json();
      this.systemInstructions = data.instructions;
    } catch (error) {
      console.error('Failed to load system instructions:', error);
      this.systemInstructions = [];
    }

    // Load custom prompts from storage
    await this.loadCustomPrompts();
    this.renderSystemInstructionOptions();
    this.updatePromptActionButtons();
  }

  private async loadCustomPrompts(): Promise<void> {
    try {
      this.customSystemPrompts = await storage.systemPrompts.getAll();
    } catch (error) {
      console.error('Failed to load custom prompts:', error);
      this.customSystemPrompts = [];
    }
  }

  private renderSystemInstructionOptions(): void {
    const select = document.getElementById('systemInstructionSelect') as HTMLSelectElement;
    if (!select) return;

    let html = '<option value="">None</option>';

    // Custom prompts group (if any exist)
    if (this.customSystemPrompts.length > 0) {
      html += '<optgroup label="My Prompts">';
      html += this.customSystemPrompts.map(p =>
        `<option value="${this.escapeHtml(p.id)}">${this.escapeHtml(p.name)}</option>`
      ).join('');
      html += '</optgroup>';
    }

    // Predefined prompts group
    if (this.systemInstructions.length > 0) {
      html += '<optgroup label="Predefined">';
      html += this.systemInstructions.map(inst =>
        `<option value="${this.escapeHtml(inst.id)}">${this.escapeHtml(inst.name)}</option>`
      ).join('');
      html += '</optgroup>';
    }

    select.innerHTML = html;

    // Restore selected value if it exists
    if (this.settings.selectedSystemInstructionId) {
      select.value = this.settings.selectedSystemInstructionId;
    }
  }

  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  private updatePromptActionButtons(): void {
    const select = document.getElementById('systemInstructionSelect') as HTMLSelectElement;
    const editBtn = document.getElementById('editPromptBtn') as HTMLButtonElement;
    const deleteBtn = document.getElementById('deletePromptBtn') as HTMLButtonElement;

    const selectedId = select?.value || '';
    const isCustom = selectedId.startsWith('custom_');

    // Edit and delete only enabled for custom prompts
    if (editBtn) editBtn.disabled = !isCustom;
    if (deleteBtn) deleteBtn.disabled = !isCustom;
  }

  private showPromptForm(mode: 'create' | 'edit'): void {
    const formContainer = document.getElementById('promptFormContainer');
    const nameInput = document.getElementById('promptNameInput') as HTMLInputElement;
    const descriptionInput = document.getElementById('promptDescriptionInput') as HTMLTextAreaElement;

    if (!formContainer || !nameInput || !descriptionInput) return;

    this.isEditingPrompt = mode === 'edit';

    if (mode === 'edit') {
      const selectedId = (document.getElementById('systemInstructionSelect') as HTMLSelectElement)?.value;
      if (!selectedId?.startsWith('custom_')) return;

      const prompt = this.customSystemPrompts.find(p => p.id === selectedId);
      if (!prompt) return;

      this.editingPromptId = selectedId;
      nameInput.value = prompt.name;
      descriptionInput.value = prompt.description;
    } else {
      this.editingPromptId = null;
      nameInput.value = '';
      descriptionInput.value = '';
    }

    formContainer.classList.remove('hidden');
    nameInput.focus();
  }

  private hidePromptForm(): void {
    const formContainer = document.getElementById('promptFormContainer');
    if (formContainer) {
      formContainer.classList.add('hidden');
    }
    this.isEditingPrompt = false;
    this.editingPromptId = null;
  }

  private async saveCustomPrompt(): Promise<void> {
    const nameInput = document.getElementById('promptNameInput') as HTMLInputElement;
    const descriptionInput = document.getElementById('promptDescriptionInput') as HTMLTextAreaElement;

    const name = nameInput?.value.trim();
    const description = descriptionInput?.value.trim();

    if (!name) {
      alert('Please enter a name for the prompt');
      nameInput?.focus();
      return;
    }

    if (!description) {
      alert('Please enter the prompt text');
      descriptionInput?.focus();
      return;
    }

    try {
      if (this.isEditingPrompt && this.editingPromptId) {
        await storage.systemPrompts.update(this.editingPromptId, { name, description });
      } else {
        const newPrompt = await storage.systemPrompts.add({ name, description });
        this.settings.selectedSystemInstructionId = newPrompt.id;
      }

      await this.loadCustomPrompts();
      this.renderSystemInstructionOptions();
      this.updatePromptActionButtons();
      this.hidePromptForm();
    } catch (error) {
      alert('Failed to save prompt: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  }

  private async deleteCustomPrompt(): Promise<void> {
    const select = document.getElementById('systemInstructionSelect') as HTMLSelectElement;
    const selectedId = select?.value;

    if (!selectedId?.startsWith('custom_')) return;

    const prompt = this.customSystemPrompts.find(p => p.id === selectedId);
    if (!prompt) return;

    if (!confirm(`Delete prompt "${prompt.name}"?`)) return;

    try {
      await storage.systemPrompts.delete(selectedId);
      this.settings.selectedSystemInstructionId = null;

      await this.loadCustomPrompts();
      this.renderSystemInstructionOptions();
      this.updatePromptActionButtons();
    } catch (error) {
      alert('Failed to delete prompt: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  }

  private renderPresetOptions(): void {
    const select = document.getElementById('presetSelect') as HTMLSelectElement;
    if (!select) return;

    select.innerHTML = this.presets.map(p =>
      `<option value="${p.name}">${p.name}</option>`
    ).join('');
  }

  private async onPresetChange(e: Event): Promise<void> {
    const select = e.target as HTMLSelectElement;
    const preset = this.presets.find(p => p.name === select.value);
    if (preset) {
      this.settings = { ...DEFAULT_SETTINGS, ...preset.settings, selectedPreset: preset.name };
      this.applySettingsToUI();
      // Persist the selected preset
      await chrome.storage.local.set({ userSettings: this.settings });
    }
    this.updateDeleteButton();
  }

  private updateDeleteButton(): void {
    const select = document.getElementById('presetSelect') as HTMLSelectElement;
    const deleteBtn = document.getElementById('deletePresetBtn') as HTMLButtonElement;
    if (select && deleteBtn) {
      deleteBtn.disabled = select.value === 'Default';
    }
  }

  private async saveAsPreset(): Promise<void> {
    const name = prompt('Enter preset name:');
    if (!name || name.trim() === '') return;

    const trimmedName = name.trim();
    if (trimmedName.toLowerCase() === 'default') {
      alert('Cannot use "Default" as preset name');
      return;
    }

    const systemInstructionSelect = document.getElementById('systemInstructionSelect') as HTMLSelectElement;
    const currentSettings = {
      batchSize: parseInt((document.getElementById('batchSize') as HTMLInputElement).value),
      promptsPerChat: parseInt((document.getElementById('promptsPerChat') as HTMLInputElement).value),
      maxRetries: parseInt((document.getElementById('maxRetries') as HTMLInputElement).value),
      delayBetweenPrompts: parseInt((document.getElementById('delayBetweenPrompts') as HTMLInputElement).value),
      repetition: parseInt((document.getElementById('repetition') as HTMLInputElement).value) || 1,
      autoDownload: (document.getElementById('autoDownload') as HTMLInputElement).checked,
      autoScrollDuringGeneration: (document.getElementById('autoScrollDuringGeneration') as HTMLInputElement)?.checked ?? true,
      selectedSystemInstructionId: systemInstructionSelect?.value || null,
      batchOutputMode: (document.getElementById('batchOutputMode') as HTMLSelectElement)?.value as 'per-keyword' | 'unified' || 'per-keyword',
    };

    const existingIndex = this.presets.findIndex(p => p.name === trimmedName);
    if (existingIndex >= 0) {
      this.presets[existingIndex].settings = currentSettings;
    } else {
      this.presets.push({ name: trimmedName, settings: currentSettings });
    }

    await chrome.storage.local.set({ settingsPresets: this.presets });
    this.renderPresetOptions();

    const select = document.getElementById('presetSelect') as HTMLSelectElement;
    select.value = trimmedName;
    this.settings.selectedPreset = trimmedName;
    await chrome.storage.local.set({ userSettings: this.settings });
    this.updateDeleteButton();
  }

  private async deletePreset(): Promise<void> {
    const select = document.getElementById('presetSelect') as HTMLSelectElement;
    const presetName = select.value;

    if (presetName === 'Default') return;

    if (!confirm(`Delete preset "${presetName}"?`)) return;

    this.presets = this.presets.filter(p => p.name !== presetName);
    await chrome.storage.local.set({ settingsPresets: this.presets });
    this.renderPresetOptions();
    this.updateDeleteButton();

    // Load default preset and persist selection
    const defaultPreset = this.presets.find(p => p.name === 'Default');
    if (defaultPreset) {
      this.settings = { ...DEFAULT_SETTINGS, ...defaultPreset.settings, selectedPreset: 'Default' };
      this.applySettingsToUI();
      await chrome.storage.local.set({ userSettings: this.settings });
    }
  }

  private async clearAll(): Promise<void> {
    if (confirm('Clear all collected data and progress? This cannot be undone.')) {
      await storage.data.clear();
      await storage.state.clear();

      // Reset progress display
      this.progressBar.reset();
      this.statusPanel.setProgress(0, 0);
      this.statusPanel.setStatus('idle');
      this.toggleControlButtons('idle');

      await this.refreshUI();
    }
  }

  private async factoryReset(): Promise<void> {
    if (!confirm('Factory reset will delete ALL data, settings, and presets. This cannot be undone. Continue?')) {
      return;
    }

    // Clear all chrome storage
    await chrome.storage.local.clear();

    // Reset to defaults
    this.settings = { ...DEFAULT_SETTINGS };
    this.presets = [{ name: 'Default', settings: { ...DEFAULT_SETTINGS } }];

    // Update UI
    this.applySettingsToUI();
    this.renderPresetOptions();
    this.updateDeleteButton();

    // Reset file uploader and column selector display
    this.fileUploader.reset();
    this.columnSelector.reset();
    this.currentFile = null;
    this.currentHeaders = [];
    this.currentRowData = [];
    document.getElementById('startBtn')!.toggleAttribute('disabled', true);

    // Reset range inputs to defaults (start at 2 to skip header)
    document.getElementById('rangeSection')?.classList.add('hidden');
    (document.getElementById('startRow') as HTMLInputElement).value = '2';
    (document.getElementById('endRow') as HTMLInputElement).value = '100';

    await this.refreshUI();
    alert('Factory reset complete');
  }

  private async refreshUI(): Promise<void> {
    const dataCount = await storage.data.count();
    const keywordsFile = await storage.keywords.get();
    const savedState = await storage.state.get();

    // Update export button state
    document.getElementById('exportBtn')!.toggleAttribute('disabled', dataCount === 0);

    // Get processed count from saved state
    const processedCount = savedState?.completedKeywords?.length || 0;
    const failedCount = savedState?.failedKeywords?.length || 0;

    // Calculate total from range inputs (will be updated properly when range inputs are set)
    const startRowInput = document.getElementById('startRow') as HTMLInputElement;
    const endRowInput = document.getElementById('endRow') as HTMLInputElement;
    let rangeTotal = 0;
    if (startRowInput && endRowInput) {
      const startRow = Math.max(2, parseInt(startRowInput.value) || 2);
      const endRow = parseInt(endRowInput.value) || 0;
      rangeTotal = Math.max(0, endRow - startRow + 1);
    }

    // Compute time stats from saved state (only for active collections)
    const status = savedState?.status;
    const isActive = status === 'running' || status === 'paused' || status === 'cooldown';
    const startedAt = savedState?.startedAt || null;
    const totalPausedMs = savedState?.totalPausedMs || 0;
    const pausedAt = savedState?.pausedAt || null;
    let totalElapsedMs: number | undefined;
    let avgTimePerKeywordMs: number | undefined;
    const totalProcessed = processedCount + failedCount;

    if (isActive && startedAt) {
      // Account for current pause/cooldown period not yet accumulated
      const currentPauseDuration = pausedAt ? Date.now() - pausedAt : 0;
      totalElapsedMs = (Date.now() - startedAt) - totalPausedMs - currentPauseDuration;
      avgTimePerKeywordMs = totalElapsedMs && totalProcessed > 0
        ? Math.round(totalElapsedMs / totalProcessed) : undefined;
    }

    // Update stats with range-based total
    this.updateStats(processedCount, dataCount, rangeTotal, failedCount,
      totalElapsedMs, avgTimePerKeywordMs, startedAt, totalPausedMs);

    // Start live timer only if collection is running
    if (status === 'running' && startedAt) {
      this.lastStartedAt = startedAt;
      this.lastTotalPausedMs = totalPausedMs;
      this.lastProcessedCount = totalProcessed;
      this.startLiveTimer();
    }

    if (keywordsFile) {
      this.fileUploader.showFileInfo(keywordsFile.name, keywordsFile.keywords.length);
      this.enableStartButton(true);
      this.updateRangeInputs(keywordsFile.keywords.length);

      // Restore saved range settings if available
      if (keywordsFile.startRow !== undefined) {
        (document.getElementById('startRow') as HTMLInputElement).value = String(keywordsFile.startRow);
        // endRow undefined means "all rows" - leave input empty
        (document.getElementById('endRow') as HTMLInputElement).value = keywordsFile.endRow !== undefined ? String(keywordsFile.endRow) : '';
        this.updateTotalFromRange(false); // Don't save - we're restoring from storage
      }

      // Restore column selector state if headers are available
      if (keywordsFile.headers && keywordsFile.headers.length > 1) {
        this.currentHeaders = keywordsFile.headers;
        this.currentFillConfigs = keywordsFile.fillConfigs || [];
        this.columnSelector.show(keywordsFile.headers, keywordsFile.columnIndices, this.currentFillConfigs);
      }

      // Restore row data
      if (keywordsFile.rowData) {
        this.currentRowData = keywordsFile.rowData;
      }
    }

    // Restore progress and status from saved state
    if (savedState && savedState.totalKeywords > 0) {
      // Use completedKeywords length for accurate progress count
      const completedCount = savedState.completedKeywords?.length || 0;
      const percentage = (completedCount / savedState.totalKeywords) * 100;
      this.progressBar.setPercentage(percentage);
      this.statusPanel.setProgress(completedCount, savedState.totalKeywords);
      this.statusPanel.setStatus(savedState.status);

      // Sync button state based on saved status
      if (savedState.status === 'running' || savedState.status === 'cooldown') {
        this.toggleControlButtons('running');
      } else if (savedState.status === 'stopped' || savedState.status === 'paused') {
        this.toggleControlButtons('stopped');
      } else if (savedState.status === 'completed') {
        this.toggleControlButtons('idle');
      }
    }
  }

  private enableStartButton(enabled: boolean): void {
    document.getElementById('startBtn')!.toggleAttribute('disabled', !enabled);
  }

  private updateRangeInputs(total: number): void {
    document.getElementById('rangeSection')?.classList.remove('hidden');
    // End row max = total + 1 (accounting for header row)
    const maxEndRow = total + 1;
    const endRowInput = document.getElementById('endRow') as HTMLInputElement;
    endRowInput.value = ''; // Empty means "all rows"
    endRowInput.max = String(maxEndRow);
    // Update total display based on range (don't save - we'll restore saved range after this)
    this.updateTotalFromRange(false);
  }

  private toggleControlButtons(state: 'idle' | 'running' | 'stopped'): void {
    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');

    switch (state) {
      case 'running':
        startBtn?.setAttribute('disabled', '');
        stopBtn?.removeAttribute('disabled');
        break;
      case 'stopped':
        startBtn?.removeAttribute('disabled');
        stopBtn?.setAttribute('disabled', '');
        break;
      default:
        // idle - only start can be enabled (if file loaded)
        stopBtn?.setAttribute('disabled', '');
    }
  }

  private async detectPlatform(): Promise<void> {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url) {
        this.updatePlatformBadge(null);
        return;
      }

      // First, try to detect by URL pattern (instant, no content script needed)
      const platformId = this.detectPlatformByUrl(tab.url);
      if (platformId) {
        this.updatePlatformBadge(platformId);
        // Show and fetch usage stats for Claude
        if (platformId === 'claude') {
          this.usageStats.show();
          this.usageStats.refresh();
        } else {
          this.usageStats.hide();
        }
      } else {
        this.updatePlatformBadge(null);
        this.usageStats.hide();
        return;
      }

      // Then try to ping content script for confirmation (with retry)
      await this.pingContentScript(tab.id);
    } catch {
      // URL-based detection already done, just log error
      console.warn('Failed to ping content script');
    }
  }

  private detectPlatformByUrl(url: string): string | null {
    const patterns: Record<string, RegExp> = {
      claude: /^https:\/\/claude\.ai/,
      chatgpt: /^https:\/\/(chat\.openai\.com|chatgpt\.com)/,
      gemini: /^https:\/\/gemini\.google\.com/,
      lmarena: /^https:\/\/(lmarena\.ai|chat\.lmsys\.org)/,
      aistudio: /^https:\/\/aistudio\.google\.com/,
    };

    for (const [id, pattern] of Object.entries(patterns)) {
      if (pattern.test(url)) {
        return id;
      }
    }
    return null;
  }

  private async pingContentScript(tabId: number): Promise<void> {
    // Retry a few times in case content script is still loading
    for (let i = 0; i < 3; i++) {
      try {
        const response = await chrome.tabs.sendMessage(tabId, { action: MessageAction.PING });
        if (response?.pong && response.platform) {
          this.updatePlatformBadge(response.platform);
          return;
        }
      } catch {
        // Content script not ready, wait and retry
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    // Keep URL-based detection if content script ping fails
  }

  private updatePlatformBadge(platformId: string | null): void {
    const badge = document.getElementById('platformBadge');
    if (!badge) return;

    if (platformId && PLATFORM_NAMES[platformId]) {
      badge.textContent = PLATFORM_NAMES[platformId];
      badge.className = 'platform-badge detected';
    } else {
      badge.textContent = 'Not detected';
      badge.className = 'platform-badge not-detected';
    }
  }

  private setupMessageListener(): void {
    messageBus.initialize();

    messageBus.on(MessageAction.UPDATE_PROGRESS, (msg) => {
      this.progressBar.update(msg.progress);
      this.statusPanel.setProgress(msg.progress.current, msg.progress.total);

      // Update stats grid
      const processed = msg.progress.current;
      const collected = msg.progress.successCount || 0;
      const total = msg.progress.total;
      const failed = msg.progress.failureCount || 0;
      this.updateStats(processed, collected, total, failed,
        msg.progress.totalElapsedMs, msg.progress.avgTimePerKeywordMs,
        msg.progress.startedAt, msg.progress.totalPausedMs);
    });

    messageBus.on(MessageAction.UPDATE_STATUS, (msg) => {
      this.statusPanel.setStatus(msg.status, msg.message);

      // Sync button state based on status update
      if (msg.status === 'running' || msg.status === 'cooldown') {
        this.toggleControlButtons('running');
      } else if (msg.status === 'stopped' || msg.status === 'paused') {
        this.toggleControlButtons('stopped');
      }

      // Control live timer based on status
      if (msg.status === 'running') {
        this.startLiveTimer();
      } else {
        this.stopLiveTimer();
      }
    });

    messageBus.on(MessageAction.COLLECTION_COMPLETE, async () => {
      this.statusPanel.setStatus('completed', 'Collection complete!');
      this.toggleControlButtons('idle');
      await this.refreshUI();

      if (this.settings.autoDownload) {
        await this.exportData();
      }
    });
  }
}
