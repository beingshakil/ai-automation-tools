/**
 * Excel file parser using xlsx library
 */

import * as XLSX from 'xlsx';

export interface ExcelParseResult {
  headers: string[];
  keywords: string[];
  rowData: Record<string, string>[];
}

export class ExcelParser {
  static async parse(file: File, columnIndices: number[] = [0]): Promise<string[]> {
    const data = await this.readFileAsArrayBuffer(file);
    return this.parseData(data, columnIndices);
  }

  static async parseWithHeaders(file: File, columnIndices: number[] = [0]): Promise<ExcelParseResult> {
    const data = await this.readFileAsArrayBuffer(file);
    return this.parseDataWithHeaders(data, columnIndices);
  }

  static async getHeaders(file: File): Promise<string[]> {
    const data = await this.readFileAsArrayBuffer(file);
    const workbook = XLSX.read(data, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];

    const jsonData: any[][] = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: '',
    });

    if (jsonData.length > 0) {
      return jsonData[0].map((h: any) => String(h ?? '').trim());
    }

    return [];
  }

  static parseData(data: ArrayBuffer, columnIndices: number[] = [0]): string[] {
    return this.parseDataWithHeaders(data, columnIndices).keywords;
  }

  static parseDataWithHeaders(data: ArrayBuffer, columnIndices: number[] = [0]): ExcelParseResult {
    const workbook = XLSX.read(data, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];

    const jsonData: any[][] = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: '',
    });

    const keywords: string[] = [];
    const rowData: Record<string, string>[] = [];
    let headers: string[] = [];

    for (let i = 0; i < jsonData.length; i++) {
      const row = jsonData[i];

      // First row is headers
      if (i === 0) {
        headers = row.map((h: any) => String(h ?? '').trim());
        continue;
      }

      // Store only selected columns in row data
      const rowRecord: Record<string, string> = {};
      columnIndices.forEach(colIndex => {
        const header = headers[colIndex] || `col${colIndex + 1}`;
        const value = String(row[colIndex] ?? '').trim();
        rowRecord[header] = value;
      });

      // Combine values from all selected columns into one keyword
      const values = columnIndices
        .map(colIndex => String(row[colIndex] ?? '').trim())
        .filter(Boolean);

      if (values.length > 0) {
        keywords.push(values.join(' '));
        rowData.push(rowRecord);
      }
    }

    return { headers, keywords, rowData };
  }

  private static readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsArrayBuffer(file);
    });
  }
}
