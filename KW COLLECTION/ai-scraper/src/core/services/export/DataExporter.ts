/**
 * Data exporter coordinator
 */

import { CollectedEntry, ExportFormat, ExportOptions, ExportResult } from '@/types';
import { CsvExporter } from './CsvExporter';
import { ExcelExporter } from './ExcelExporter';
import { storage } from '../storage';

export class DataExporter {
  private static instance: DataExporter;

  private constructor() {}

  static getInstance(): DataExporter {
    if (!DataExporter.instance) {
      DataExporter.instance = new DataExporter();
    }
    return DataExporter.instance;
  }

  async export(options: Partial<ExportOptions> = {}): Promise<ExportResult> {
    const data = await storage.data.getAll();

    if (data.length === 0) {
      return { success: false, error: 'No data to export' };
    }

    const format = options.format || 'csv';
    const filename = options.filename || (await this.generateFilename(format, data.length));

    try {
      switch (format) {
        case 'csv':
          return await CsvExporter.export(data, filename);
        case 'xlsx':
          return await ExcelExporter.export(data, filename);
        case 'both':
          await CsvExporter.export(data, filename.replace(/\.[^.]+$/, '.csv'));
          return await ExcelExporter.export(data, filename.replace(/\.[^.]+$/, '.xlsx'));
        default:
          return { success: false, error: `Unknown format: ${format}` };
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Export failed',
      };
    }
  }

  private async generateFilename(format: ExportFormat, totalCollected: number): Promise<string> {
    const ext = format === 'both' ? 'csv' : format;

    // Get input file info
    const uploadedFile = await storage.keywords.get();

    if (uploadedFile?.name) {
      // Extract base name without extension
      const baseName = uploadedFile.name.replace(/\.[^/.]+$/, '');
      const startRow = uploadedFile.startRow ?? 2;
      const endRow = uploadedFile.endRow ?? (uploadedFile.keywords.length + 1);

      return `${baseName}_rows_${startRow}-${endRow === uploadedFile.keywords.length + 1 ? 'end' : endRow}_${totalCollected}collected.${ext}`;
    }

    // Fallback to date-based naming
    const date = new Date().toISOString().split('T')[0];
    return `ai-scraper-${date}.${ext}`;
  }
}

export const dataExporter = DataExporter.getInstance();
