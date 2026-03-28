/**
 * Excel file exporter using xlsx library
 */

import * as XLSX from 'xlsx';
import { CollectedEntry, ExportResult } from '@/types';

export class ExcelExporter {
  private static readonly EXCEL_CELL_TEXT_LIMIT = 32767;
  private static readonly TRUNCATION_SUFFIX = '...[truncated]';

  static async export(data: CollectedEntry[], filename: string): Promise<ExportResult> {

    const worksheet = this.generateWorksheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Results');

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    this.downloadFile(buffer, filename);

    return {
      success: true,
      filename,
      rowCount: data.length,
    };
  }

  private static generateWorksheet(data: CollectedEntry[]): any {
    const rows = this.dataToRows(data).map((row) => row.map((cell) => this.normalizeCellValue(cell)));
    return XLSX.utils.aoa_to_sheet(rows);
  }

  private static dataToRows(data: CollectedEntry[]): any[][] {
    const rows: any[][] = [];

    // Header row
    const headers = this.getHeaders(data);
    rows.push(headers);

    const hasBatchEntries = data.some(e => e.keyword.startsWith('[BATCH:'));
    // Base column count differs: batch has 4 (Batch, Platform, Success, Timestamp), normal has 5
    const baseColumnCount = hasBatchEntries ? 4 : 5;
    const tableHeaders = headers.slice(baseColumnCount);

    // Data rows
    for (const entry of data) {
      const tables = entry.result.data?.tables;
      const isBatchEntry = entry.keyword.startsWith('[BATCH:');

      const buildBaseRow = (): any[] => {
        if (isBatchEntry) {
          return [
            entry.keyword,
            entry.platform,
            entry.result.success ? 'Yes' : 'No',
            entry.collectedAt,
          ];
        }
        return [
          entry.inputId || '',
          entry.platform,
          entry.keyword,
          entry.result.success ? 'Yes' : 'No',
          entry.collectedAt,
        ];
      };

      if (tables && tables.length > 0 && tableHeaders.length > 0 && tableHeaders[0] !== 'Response') {
        // Multiple rows per entry if table has multiple rows
        for (const table of tables) {
          for (const tableRow of table.rows) {
            const row = buildBaseRow();

            // Use actual header names to extract values
            for (const header of tableHeaders) {
              row.push(tableRow[header] || tableRow[`col${tableHeaders.indexOf(header) + 1}`] || '');
            }

            rows.push(row);
          }
        }
      } else {
        // Single row for non-table data
        rows.push([...buildBaseRow(), entry.result.data?.rawText || '']);
      }
    }

    return rows;
  }

  private static getHeaders(data: CollectedEntry[]): string[] {
    const hasBatchEntries = data.some(e => e.keyword.startsWith('[BATCH:'));
    const baseHeaders = hasBatchEntries
      ? ['Batch', 'Platform', 'Success', 'Timestamp']
      : ['ID', 'Platform', 'Keyword', 'Success', 'Timestamp'];

    // Detect actual table headers if present
    const tableHeaders = this.detectTableHeaders(data);
    if (tableHeaders.length > 0) {
      baseHeaders.push(...tableHeaders);
    } else {
      baseHeaders.push('Response');
    }

    return baseHeaders;
  }

  private static detectTableHeaders(data: CollectedEntry[]): string[] {
    // Find the first entry with table data and use its headers
    for (const entry of data) {
      const tables = entry.result.data?.tables;
      if (tables && tables.length > 0 && tables[0].headers.length > 0) {
        return tables[0].headers;
      }
    }
    return [];
  }

  private static downloadFile(buffer: ArrayBuffer, filename: string): void {
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  private static normalizeCellValue(value: unknown): unknown {
    if (value == null) {
      return '';
    }

    if (typeof value === 'string') {
      return this.truncateForExcel(value);
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }

    return this.truncateForExcel(String(value));
  }

  private static truncateForExcel(text: string): string {
    if (text.length <= this.EXCEL_CELL_TEXT_LIMIT) {
      return text;
    }

    const maxContentLength = Math.max(
      0,
      this.EXCEL_CELL_TEXT_LIMIT - this.TRUNCATION_SUFFIX.length
    );

    return `${text.slice(0, maxContentLength)}${this.TRUNCATION_SUFFIX}`;
  }
}
