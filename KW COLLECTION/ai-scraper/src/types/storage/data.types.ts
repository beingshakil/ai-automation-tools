/**
 * Storage data types
 */

import { CollectedEntry } from '../collection/result.types';
import { CollectionState } from '../collection/state.types';
import { UserSettings } from './settings.types';

export interface StorageKeys {
  COLLECTED_DATA: 'collectedData';
  COLLECTION_STATE: 'collectionState';
  USER_SETTINGS: 'userSettings';
  UPLOADED_KEYWORDS: 'uploadedKeywords';
  SYSTEM_PROMPTS: 'systemPrompts';
}

export const STORAGE_KEYS: StorageKeys = {
  COLLECTED_DATA: 'collectedData',
  COLLECTION_STATE: 'collectionState',
  USER_SETTINGS: 'userSettings',
  UPLOADED_KEYWORDS: 'uploadedKeywords',
  SYSTEM_PROMPTS: 'systemPrompts',
};

export interface StoredData {
  collectedData: CollectedEntry[];
  collectionState: CollectionState;
  userSettings: UserSettings;
  uploadedKeywords: string[];
  systemPrompts: Record<string, string>;
}

export type FillMode = 'none' | 'fill-down' | 'fill-by-group';

export interface ColumnFillConfig {
  columnIndex: number;
  fillMode: FillMode;
  groupByColumnIndex?: number;
}

export interface UploadedFile {
  name: string;
  keywords: string[];
  headers: string[];
  uploadedAt: string;
  columnIndices: number[];
  idColumnIndex?: number;
  rowData?: Record<string, string>[];
  fullRowData?: Record<string, string>[];
  fillConfigs?: ColumnFillConfig[];
  startRow?: number;
  endRow?: number;
}
