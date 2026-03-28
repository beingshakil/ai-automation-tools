/**
 * User settings types
 */

import { ExportFormat } from '../export/export.types';
import { ExpectedOutputFormat } from '../collection/result.types';

export interface SystemInstruction {
  id: string;
  name: string;
  description: string;
}

export interface SystemInstructionsData {
  instructions: SystemInstruction[];
}

export interface UserSettings {
  // Collection settings
  batchSize: number;
  promptsPerChat: number;
  repetition: number;

  // Retry settings
  retryEnabled: boolean;
  maxRetries: number;
  retryDelay: number;

  // Timing settings
  delayBetweenPrompts: number;
  responseTimeout: number;

  // Export settings
  autoDownload: boolean;
  exportFormat: ExportFormat;

  // Parsing settings
  extractCodeBlockOnly: boolean;
  expectedOutputFormat: ExpectedOutputFormat;
  appendFormatInstructions: boolean;

  // UI settings
  showNotifications: boolean;
  darkMode: boolean;
  autoScrollDuringGeneration: boolean;

  // System instruction
  selectedSystemInstructionId: string | null;
  prependInstructionToInput: boolean;

  // Response validation before sending user data
  validateResponseBeforeData: boolean;

  // Batch output mode
  batchOutputMode: 'per-keyword' | 'unified';

  // Column output formatting
  includeHeaderNames: boolean;
  newLineSeparatedInput: boolean;

  // AI model selection
  selectedModel: string | null;
  extendedThinkingEnabled: boolean;

  // Usage limit auto-stop
  usageLimitEnabled: boolean;
  usageLimitPercent: number;
  usageLimitMetric: 'session' | 'weekly';
  usageLimitCooldownEnabled: boolean;

  // Preset
  selectedPreset: string;
}

export interface SettingsPreset {
  name: string;
  settings: Partial<UserSettings>;
}

export const DEFAULT_SETTINGS: UserSettings = {
  batchSize: 50,
  promptsPerChat: 10,
  repetition: 1,

  retryEnabled: true,
  maxRetries: 3,
  retryDelay: 2000,

  delayBetweenPrompts: 1000,
  responseTimeout: 120000,

  autoDownload: true,
  exportFormat: 'xlsx',

  extractCodeBlockOnly: true,
  expectedOutputFormat: 'auto',
  appendFormatInstructions: true,

  showNotifications: true,
  darkMode: false,
  autoScrollDuringGeneration: true,

  selectedSystemInstructionId: null,
  prependInstructionToInput: false,

  validateResponseBeforeData: false,

  batchOutputMode: 'per-keyword',

  includeHeaderNames: false,
  newLineSeparatedInput: false,

  selectedModel: null,
  extendedThinkingEnabled: false,

  usageLimitEnabled: false,
  usageLimitPercent: 80,
  usageLimitMetric: 'session',
  usageLimitCooldownEnabled: true,

  selectedPreset: 'Default',
};
