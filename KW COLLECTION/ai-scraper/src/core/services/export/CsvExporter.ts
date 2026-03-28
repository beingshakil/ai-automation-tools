/**
 * CSV file exporter
 */

import { CollectedEntry, ExportResult, DEFAULT_CSV_CONFIG } from '@/types';

export class CsvExporter {
  static async export(data: CollectedEntry[], filename: string): Promise<ExportResult> {
    const csv = this.generateCsv(data);
    this.downloadFile(csv, filename, 'text/csv');

    return {
      success: true,
      filename,
      rowCount: data.length,
    };
  }

  static generateCsv(data: CollectedEntry[]): string {
    const config = DEFAULT_CSV_CONFIG;
    const rows: string[] = [];

    // Header row
    const headers = this.getHeaders(data);
    rows.push(headers.map((h) => this.escapeValue(h)).join(config.delimiter));

    // Data rows (may have multiple rows per entry)
    for (const entry of data) {
      const entryRows = this.entryToRows(entry, headers);
      for (const row of entryRows) {
        rows.push(row.map((v: string) => this.escapeValue(v)).join(config.delimiter));
      }
    }

    return rows.join(config.lineEnding);
  }

  private static getHeaders(data: CollectedEntry[]): string[] {
    // Get input column headers from the first entry with inputRowData
    const inputHeaders = this.detectInputHeaders(data);

    // Base headers: Input columns first, then standard columns
    const baseHeaders = [...inputHeaders, 'Platform', 'Success', 'Timestamp'];

    // Detect actual table headers if present
    const tableHeaders = this.detectTableHeaders(data);
    if (tableHeaders.length > 0) {
      baseHeaders.push(...tableHeaders);
    } else {
      baseHeaders.push('Response');
    }

    return baseHeaders;
  }

  private static detectInputHeaders(data: CollectedEntry[]): string[] {
    // Check if this is unified batch output
    const hasBatchEntries = data.some(e => e.keyword.startsWith('[BATCH:'));
    if (hasBatchEntries) {
      return ['Batch'];
    }
    // Find the first entry with inputRowData and use its keys as headers
    for (const entry of data) {
      if (entry.inputRowData && Object.keys(entry.inputRowData).length > 0) {
        return Object.keys(entry.inputRowData);
      }
    }
    // Fallback to ID and Keyword if no inputRowData
    return ['ID', 'Keyword'];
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

  private static entryToRows(entry: CollectedEntry, headers: string[]): string[][] {
    // Find where standard columns start (Platform, Success, Timestamp)
    const platformIndex = headers.indexOf('Platform');
    const inputHeaders = platformIndex > 0 ? headers.slice(0, platformIndex) : ['ID', 'Keyword'];
    const inputColumnCount = inputHeaders.length;

    // Build base row starting with input columns data
    const baseRow: string[] = [];

    // Add input row data values (selected columns from uploaded file)
    if (entry.keyword.startsWith('[BATCH:')) {
      // Unified batch entry - use the batch label
      for (let i = 0; i < inputHeaders.length; i++) {
        baseRow.push(i === 0 ? entry.keyword : '');
      }
    } else if (entry.inputRowData && Object.keys(entry.inputRowData).length > 0) {
      for (const header of inputHeaders) {
        baseRow.push(entry.inputRowData[header] || '');
      }
    } else {
      // Fallback: fill input columns with available data
      for (let i = 0; i < inputHeaders.length; i++) {
        if (i === 0) {
          baseRow.push(entry.inputId || '');
        } else if (inputHeaders[i].toLowerCase() === 'keyword' || i === inputHeaders.length - 1) {
          baseRow.push(entry.keyword);
        } else {
          baseRow.push('');
        }
      }
    }

    // Add standard columns: Platform, Success, Timestamp
    baseRow.push(entry.platform);
    baseRow.push(entry.result.success ? 'Yes' : 'No');
    baseRow.push(entry.collectedAt);

    const tables = entry.result.data?.tables;
    // Table headers start after input columns + 3 standard columns (Platform, Success, Timestamp)
    const tableHeaders = headers.slice(inputColumnCount + 3);

    if (tables && tables.length > 0 && tableHeaders.length > 0) {
      // Multiple rows per entry if table has multiple rows
      const rows: string[][] = [];
      for (const table of tables) {
        for (const tableRow of table.rows) {
          const row = [...baseRow];
          // Use actual header names to extract values
          for (const header of tableHeaders) {
            row.push(tableRow[header] || tableRow[`col${tableHeaders.indexOf(header) + 1}`] || '');
          }
          rows.push(row);
        }
      }
      return rows;
    } else {
      // Single row for non-table data with rawText
      return [[...baseRow, entry.result.data?.rawText || '']];
    }
  }

  private static escapeValue(value: unknown): string {
    const { quoteChar, escapeChar } = DEFAULT_CSV_CONFIG;
    // Convert to string to handle non-string values (numbers, objects, null, undefined)
    const strValue = value == null ? '' : String(value);
    const escaped = strValue.replace(new RegExp(quoteChar, 'g'), escapeChar + quoteChar);
    return `${quoteChar}${escaped}${quoteChar}`;
  }

  private static downloadFile(content: string, filename: string, mimeType: string): void {
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
