/**
 * Collected data storage operations
 */

import { STORAGE_KEYS, CollectedEntry } from '@/types';

export class DataStorage {
  async append(entry: CollectedEntry): Promise<number> {
    return this.appendMany([entry]);
  }

  async appendMany(entries: CollectedEntry[]): Promise<number> {
    if (entries.length === 0) {
      return this.count();
    }

    const data = await this.getAll();
    data.push(...entries);
    await chrome.storage.local.set({
      [STORAGE_KEYS.COLLECTED_DATA]: data,
    });
    return data.length;
  }

  async getAll(): Promise<CollectedEntry[]> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.COLLECTED_DATA);
    return result[STORAGE_KEYS.COLLECTED_DATA] || [];
  }

  async getByPlatform(platformId: string): Promise<CollectedEntry[]> {
    const data = await this.getAll();
    return data.filter((entry) => entry.platform === platformId);
  }

  async getSuccessful(): Promise<CollectedEntry[]> {
    const data = await this.getAll();
    return data.filter((entry) => entry.result.success);
  }

  async getFailed(): Promise<CollectedEntry[]> {
    const data = await this.getAll();
    return data.filter((entry) => !entry.result.success);
  }

  async clear(): Promise<void> {
    await chrome.storage.local.set({
      [STORAGE_KEYS.COLLECTED_DATA]: [],
    });
  }

  async count(): Promise<number> {
    const data = await this.getAll();
    return data.length;
  }

  async removeLast(): Promise<CollectedEntry | null> {
    const data = await this.getAll();
    const removed = data.pop();
    if (removed) {
      await chrome.storage.local.set({
        [STORAGE_KEYS.COLLECTED_DATA]: data,
      });
    }
    return removed || null;
  }
}
