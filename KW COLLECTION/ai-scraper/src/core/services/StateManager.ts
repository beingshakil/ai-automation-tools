/**
 * In-memory state manager for collection process
 */

import {
  CollectionState,
  CollectionStatus,
  INITIAL_COLLECTION_STATE,
} from '@/types';
import { storage } from './storage';

export class StateManager {
  private static instance: StateManager;
  private state: CollectionState = { ...INITIAL_COLLECTION_STATE };
  private pendingTimeouts: ReturnType<typeof setTimeout>[] = [];

  private constructor() {}

  static getInstance(): StateManager {
    if (!StateManager.instance) {
      StateManager.instance = new StateManager();
    }
    return StateManager.instance;
  }

  get<K extends keyof CollectionState>(key: K): CollectionState[K] {
    return this.state[key];
  }

  set<K extends keyof CollectionState>(key: K, value: CollectionState[K]): void {
    this.state[key] = value;
  }

  getState(): CollectionState {
    return { ...this.state };
  }

  update(updates: Partial<CollectionState>): void {
    this.state = { ...this.state, ...updates };
  }

  reset(): void {
    this.clearTimeouts();
    this.state = { ...INITIAL_COLLECTION_STATE };
  }

  async persist(): Promise<void> {
    await storage.state.save(this.state);
  }

  async restore(): Promise<boolean> {
    const saved = await storage.state.get();
    if (saved) {
      this.state = { ...INITIAL_COLLECTION_STATE, ...saved };
      return true;
    }
    return false;
  }

  isCollecting(): boolean {
    return this.state.status === 'running';
  }

  shouldStop(): boolean {
    return this.state.status === 'stopped' || this.state.status === 'paused';
  }

  setStatus(status: CollectionStatus): void {
    this.state.status = status;
  }

  incrementIndex(): number {
    this.state.currentIndex++;
    return this.state.currentIndex;
  }

  addCompleted(keyword: string): void {
    this.state.completedKeywords.push(keyword);
  }

  addFailed(keyword: string): void {
    this.state.failedKeywords.push(keyword);
  }

  addToRetryQueue(keyword: string): void {
    if (!this.state.retryQueue.includes(keyword)) {
      this.state.retryQueue.push(keyword);
    }
  }

  popFromRetryQueue(): string | undefined {
    return this.state.retryQueue.shift();
  }

  addTimeout(id: ReturnType<typeof setTimeout>): void {
    this.pendingTimeouts.push(id);
  }

  clearTimeouts(): void {
    this.pendingTimeouts.forEach((id) => clearTimeout(id));
    this.pendingTimeouts = [];
  }
}

export const stateManager = StateManager.getInstance();
