/**
 * Export types
 */

export type ExportFormat = 'csv' | 'xlsx' | 'both';

export interface ExportOptions {
  format: ExportFormat;
  filename?: string;
  includeHeaders: boolean;
  includeTimestamp: boolean;
  columnOrder?: string[];
}

export interface ExportResult {
  success: boolean;
  filename?: string;
  error?: string;
  rowCount?: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: 'csv',
  includeHeaders: true,
  includeTimestamp: true,
};

export interface CsvExportConfig {
  delimiter: string;
  lineEnding: string;
  quoteChar: string;
  escapeChar: string;
}

export const DEFAULT_CSV_CONFIG: CsvExportConfig = {
  delimiter: ',',
  lineEnding: '\n',
  quoteChar: '"',
  escapeChar: '"',
};
