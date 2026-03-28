/**
 * File service for handling file uploads
 */

import { CsvParser } from './CsvParser';
import { ExcelParser } from './ExcelParser';

export interface ParsedFile {
  filename: string;
  extension: string;
  headers: string[];
  keywords: string[];
  rowData: Record<string, string>[];
  totalRows: number;
  columnsUsed: number[];
}

export interface FileHeaders {
  filename: string;
  headers: string[];
}

export class FileService {
  private static instance: FileService;

  private constructor() {}

  static getInstance(): FileService {
    if (!FileService.instance) {
      FileService.instance = new FileService();
    }
    return FileService.instance;
  }

  async getHeaders(file: File): Promise<FileHeaders> {
    const extension = this.getExtension(file.name);
    let headers: string[];

    switch (extension) {
      case 'csv':
      case 'txt':
        headers = await CsvParser.getHeaders(file);
        break;
      case 'xlsx':
      case 'xls':
        headers = await ExcelParser.getHeaders(file);
        break;
      default:
        throw new Error(`Unsupported file type: ${extension}`);
    }

    return {
      filename: file.name,
      headers,
    };
  }

  async parseFile(file: File, columnIndices: number[] = [0]): Promise<ParsedFile> {
    const extension = this.getExtension(file.name);
    let keywords: string[];
    let headers: string[];
    let rowData: Record<string, string>[];

    switch (extension) {
      case 'csv':
      case 'txt': {
        const result = await CsvParser.parseWithHeaders(file, columnIndices);
        keywords = result.keywords;
        headers = result.headers;
        rowData = result.rowData;
        break;
      }
      case 'xlsx':
      case 'xls': {
        const result = await ExcelParser.parseWithHeaders(file, columnIndices);
        keywords = result.keywords;
        headers = result.headers;
        rowData = result.rowData;
        break;
      }
      default:
        throw new Error(`Unsupported file type: ${extension}`);
    }

    return {
      filename: file.name,
      extension,
      headers,
      keywords,
      rowData,
      totalRows: keywords.length,
      columnsUsed: columnIndices,
    };
  }

  getExtension(filename: string): string {
    const parts = filename.toLowerCase().split('.');
    return parts.length > 1 ? parts.pop()! : '';
  }

  isSupported(filename: string): boolean {
    const ext = this.getExtension(filename);
    return ['csv', 'txt', 'xlsx', 'xls'].includes(ext);
  }
}

export const fileService = FileService.getInstance();
