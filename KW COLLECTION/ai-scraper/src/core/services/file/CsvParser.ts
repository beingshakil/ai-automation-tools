/**
 * CSV file parser
 */

export interface CsvParseResult {
  headers: string[];
  keywords: string[];
  rowData: Record<string, string>[];
}

export class CsvParser {
  static async parse(file: File, columnIndices: number[] = [0]): Promise<string[]> {
    const text = await this.readFileAsText(file);
    return this.parseText(text, columnIndices);
  }

  static async parseWithHeaders(file: File, columnIndices: number[] = [0]): Promise<CsvParseResult> {
    const text = await this.readFileAsText(file);
    return this.parseTextWithHeaders(text, columnIndices);
  }

  static async getHeaders(file: File): Promise<string[]> {
    const text = await this.readFileAsText(file);
    // Strip BOM (Byte Order Mark) if present
    const cleanText = text.replace(/^\uFEFF/, '');
    const lines = cleanText.split(/\r?\n/);

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // Detect delimiter and parse headers
      const delimiter = this.detectDelimiter(trimmed);
      return this.parseLine(trimmed, delimiter).map(h => h.trim());
    }

    return [];
  }

  static parseText(text: string, columnIndices: number[] = [0]): string[] {
    return this.parseTextWithHeaders(text, columnIndices).keywords;
  }

  static parseTextWithHeaders(text: string, columnIndices: number[] = [0]): CsvParseResult {
    // Strip BOM (Byte Order Mark) if present - common in Excel-exported CSVs
    const cleanText = text.replace(/^\uFEFF/, '');
    const lines = cleanText.split(/\r?\n/);
    const keywords: string[] = [];
    const rowData: Record<string, string>[] = [];
    let headers: string[] = [];
    let isFirstRow = true;
    let delimiter: ',' | '\t' = ',';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Detect delimiter from first line (header row)
      if (isFirstRow) {
        delimiter = this.detectDelimiter(trimmed);
      }

      const columns = this.parseLine(trimmed, delimiter);

      if (isFirstRow) {
        headers = columns.map(h => h.trim());
        isFirstRow = false;
        continue;
      }

      // Store only selected columns in row data
      const row: Record<string, string> = {};
      columnIndices.forEach(colIndex => {
        const header = headers[colIndex] || `col${colIndex + 1}`;
        const value = columns[colIndex]?.trim() || '';
        row[header] = value;
      });

      // Combine values from all selected columns into one keyword
      const values = columnIndices
        .map(colIndex => columns[colIndex]?.trim())
        .filter(Boolean);

      if (values.length > 0) {
        keywords.push(values.join(' '));
        rowData.push(row);
      }
    }

    return { headers, keywords, rowData };
  }

  private static detectDelimiter(line: string): ',' | '\t' {
    // Count tabs and commas outside of quotes
    let tabCount = 0;
    let commaCount = 0;
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes) {
        if (char === '\t') tabCount++;
        if (char === ',') commaCount++;
      }
    }

    // If tabs are present and more than or equal to commas, use tab delimiter
    return tabCount > 0 && tabCount >= commaCount ? '\t' : ',';
  }

  private static parseLine(line: string, delimiter: ',' | '\t' = ','): string[] {
    const columns: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];

      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === delimiter && !inQuotes) {
        columns.push(current);
        current = '';
      } else {
        current += char;
      }
    }

    columns.push(current);
    return columns;
  }

  private static readFileAsText(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsText(file);
    });
  }
}
