/**
 * Collection state persistence
 */

import {
  STORAGE_KEYS,
  CollectionState,
  INITIAL_COLLECTION_STATE,
} from '@/types';

export class StateStorage {
  async save(state: CollectionState): Promise<void> {
    await chrome.storage.local.set({
      [STORAGE_KEYS.COLLECTION_STATE]: {
        ...state,
        savedAt: Date.now(),
      },
    });
  }

  async get(): Promise<CollectionState | null> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.COLLECTION_STATE);
    const saved = result[STORAGE_KEYS.COLLECTION_STATE];

    if (!saved) return null;

    return saved;
  }

  async getOrDefault(): Promise<CollectionState> {
    const state = await this.get();
    return state || { ...INITIAL_COLLECTION_STATE };
  }

  async update(updates: Partial<CollectionState>): Promise<CollectionState> {
    const current = await this.getOrDefault();
    const updated = { ...current, ...updates };
    await this.save(updated);
    return updated;
  }

  async clear(): Promise<void> {
    await chrome.storage.local.remove(STORAGE_KEYS.COLLECTION_STATE);
  }

  async canResume(): Promise<boolean> {
    const state = await this.get();
    return (
      state !== null &&
      state.status !== 'completed' &&
      state.status !== 'idle' &&
      state.currentIndex < state.totalKeywords
    );
  }
}
