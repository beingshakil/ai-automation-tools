/**
 * Keyword storage operations
 */

import { STORAGE_KEYS, UploadedFile, ColumnFillConfig } from '@/types';

export interface KeywordSaveOptions {
  keywords: string[];
  filename: string;
  columnIndices?: number[];
  headers?: string[];
  idColumnIndex?: number;
  rowData?: Record<string, string>[];
  fullRowData?: Record<string, string>[];
  fillConfigs?: ColumnFillConfig[];
  startRow?: number;
  endRow?: number;
}

export class KeywordStorage {
  async save(options: KeywordSaveOptions): Promise<void> {
    const {
      keywords,
      filename,
      columnIndices = [0],
      headers = [],
      idColumnIndex,
      rowData,
      fullRowData,
      fillConfigs,
      startRow,
      endRow,
    } = options;

    const uploadedFile: UploadedFile = {
      name: filename,
      keywords,
      headers,
      uploadedAt: new Date().toISOString(),
      columnIndices,
      idColumnIndex,
      rowData,
      fullRowData,
      fillConfigs,
      startRow,
      endRow,
    };

    await chrome.storage.local.set({
      [STORAGE_KEYS.UPLOADED_KEYWORDS]: uploadedFile,
    });
  }

  /** @deprecated Use save(options) instead */
  async saveLegacy(keywords: string[], filename: string, columnIndices: number[] = [0], headers: string[] = []): Promise<void> {
    await this.save({ keywords, filename, columnIndices, headers });
  }

  async get(): Promise<UploadedFile | null> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.UPLOADED_KEYWORDS);
    return result[STORAGE_KEYS.UPLOADED_KEYWORDS] || null;
  }

  async getKeywords(): Promise<string[]> {
    const file = await this.get();
    return file?.keywords || [];
  }

  async getRange(start: number, end?: number): Promise<string[]> {
    const keywords = await this.getKeywords();
    return keywords.slice(start, end);
  }

  async updateRange(startRow: number, endRow?: number): Promise<void> {
    const file = await this.get();
    if (file) {
      file.startRow = startRow;
      file.endRow = endRow; // undefined means "all rows"
      await chrome.storage.local.set({
        [STORAGE_KEYS.UPLOADED_KEYWORDS]: file,
      });
    }
  }

  async clear(): Promise<void> {
    await chrome.storage.local.remove(STORAGE_KEYS.UPLOADED_KEYWORDS);
  }

  async count(): Promise<number> {
    const keywords = await this.getKeywords();
    return keywords.length;
  }

  async getRowData(index: number): Promise<Record<string, string> | null> {
    const file = await this.get();
    return file?.rowData?.[index] || null;
  }

  async getRowDataBatch(indices: number[]): Promise<(Record<string, string> | null)[]> {
    const file = await this.get();
    return indices.map((index) => file?.rowData?.[index] || null);
  }

  async getIdColumnIndex(): Promise<number | undefined> {
    const file = await this.get();
    return file?.idColumnIndex;
  }

  async getInputId(index: number): Promise<string | undefined> {
    const file = await this.get();
    return this.resolveInputIdFromFile(file, index);
  }

  async getInputIds(indices: number[]): Promise<(string | undefined)[]> {
    const file = await this.get();
    return indices.map((index) => this.resolveInputIdFromFile(file, index));
  }

  private resolveInputIdFromFile(file: UploadedFile | null, index: number): string | undefined {
    // No rowData means no ID
    if (!file?.rowData?.[index] || !file?.headers?.length) {
      return String(index + 1);
    }

    // Helper to strip BOM and normalize header for comparison
    const normalizeHeader = (h: string) => h.replace(/^\uFEFF/, '').trim().toLowerCase();
    const isIdLike = (value: string): boolean => {
      const trimmed = value.trim();
      return trimmed.length > 0 && trimmed.length <= 50 && !/\s/.test(trimmed) && /^[A-Za-z0-9_-]+$/.test(trimmed);
    };

    // Priority 1: Use explicitly set idColumnIndex
    if (file.idColumnIndex !== undefined && file.idColumnIndex >= 0) {
      const idHeader = file.headers[file.idColumnIndex];
      if (idHeader) {
        const idValue = file.rowData[index][idHeader];
        if (idValue !== undefined && idValue !== null && idValue !== '') {
          return String(idValue);
        }
      }
    }

    // Priority 2: Find column named exactly "id" (case-insensitive, BOM-tolerant)
    const exactIdHeader = file.headers.find(h => normalizeHeader(h) === 'id');
    if (exactIdHeader) {
      const idValue = file.rowData[index][exactIdHeader];
      if (idValue !== undefined && idValue !== null && idValue !== '') {
        return String(idValue);
      }
    }

    // Priority 3: Find first column containing "id" in name (case-insensitive)
    const partialIdHeader = file.headers.find(h => normalizeHeader(h).includes('id'));
    if (partialIdHeader) {
      const idValue = file.rowData[index][partialIdHeader];
      if (idValue !== undefined && idValue !== null && idValue !== '') {
        return String(idValue);
      }
    }

    // Priority 4: Use selected column value if it looks like an ID
    if (file.columnIndices?.length) {
      for (const colIndex of file.columnIndices) {
        const header = file.headers[colIndex];
        if (!header) continue;
        const value = file.rowData[index][header];
        if (value && isIdLike(value)) {
          return String(value);
        }
      }
    }

    // Priority 5: Use first column value if it looks like an ID
    const firstHeader = file.headers[0];
    if (firstHeader) {
      const firstValue = file.rowData[index][firstHeader];
      if (firstValue && isIdLike(firstValue)) {
        return String(firstValue);
      }
    }

    return String(index + 1);
  }
}
