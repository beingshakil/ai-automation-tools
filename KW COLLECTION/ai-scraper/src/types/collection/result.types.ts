/**
 * Collection result types
 */

export type ResponseFormat = 'table' | 'paragraph' | 'json' | 'mixed';

export type ExpectedOutputFormat = 'table' | 'json' | 'list' | 'paragraph' | 'auto';

export type FailureReason =
  | 'NO_RESPONSE'
  | 'TIMEOUT'
  | 'PARSE_ERROR'
  | 'AI_REFUSAL'
  | 'RATE_LIMIT'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export interface TableData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface StructuredContent {
  headings: { level: number; text: string }[];
  bulletPoints: string[];
  numberedLists: { number: number; text: string }[];
  paragraphs: string[];
}

export interface CodeBlock {
  language: string;
  code: string;
}

export interface ParsedResponse {
  format: ResponseFormat;
  rawText: string;
  tables?: TableData[];
  structured?: StructuredContent;
  codeBlocks?: CodeBlock[];
}

export interface CollectionResult {
  success: boolean;
  data?: ParsedResponse;
  error?: string;
  reason?: FailureReason;
  timestamp: number;
}

export interface CollectedEntry {
  platform: string;
  keyword: string;
  inputId?: string;
  inputRowData?: Record<string, string>;
  result: CollectionResult;
  retryCount: number;
  collectedAt: string;
}
