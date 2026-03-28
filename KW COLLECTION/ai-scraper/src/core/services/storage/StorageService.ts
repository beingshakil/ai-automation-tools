/**
 * Main storage service - coordinates all storage operations
 */

import { STORAGE_KEYS } from '@/types';
import { KeywordStorage } from './KeywordStorage';
import { DataStorage } from './DataStorage';
import { StateStorage } from './StateStorage';
import { SystemPromptStorage } from './SystemPromptStorage';

export class StorageService {
  private static instance: StorageService;

  readonly keywords = new KeywordStorage();
  readonly data = new DataStorage();
  readonly state = new StateStorage();
  readonly systemPrompts = new SystemPromptStorage();

  private constructor() {}

  static getInstance(): StorageService {
    if (!StorageService.instance) {
      StorageService.instance = new StorageService();
    }
    return StorageService.instance;
  }

  async clearAll(): Promise<void> {
    await chrome.storage.local.clear();
  }

  async getStorageInfo(): Promise<{ bytesUsed: number; quota: number }> {
    return new Promise((resolve) => {
      chrome.storage.local.getBytesInUse(null, (bytesUsed) => {
        resolve({
          bytesUsed,
          quota: chrome.storage.local.QUOTA_BYTES,
        });
      });
    });
  }

  async exportAllData(): Promise<Record<string, any>> {
    return chrome.storage.local.get(null);
  }

  async importData(data: Record<string, any>): Promise<void> {
    await chrome.storage.local.set(data);
  }
}

// Export singleton instance
export const storage = StorageService.getInstance();
