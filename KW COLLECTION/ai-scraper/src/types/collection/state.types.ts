/**
 * Collection state types
 */

export type CollectionStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'cooldown'
  | 'completed'
  | 'error'
  | 'stopped';

export interface CollectionState {
  status: CollectionStatus;
  currentIndex: number;
  totalKeywords: number;
  completedKeywords: string[];
  failedKeywords: string[];
  promptsInCurrentChat: number;
  systemPromptSent: boolean;
  retryQueue: string[];
  startedAt: number | null;
  pausedAt: number | null;
  lastSavedHash: string | null;
  rangeStartIndex: number | null;
  rangeEndIndex: number | null;
  systemPrompt: string | null;
  prependInstructionToInput: boolean;
  cooldownEndsAt: number | null;
  totalPausedMs: number;
}

export const INITIAL_COLLECTION_STATE: CollectionState = {
  status: 'idle',
  currentIndex: 0,
  totalKeywords: 0,
  completedKeywords: [],
  failedKeywords: [],
  promptsInCurrentChat: 0,
  systemPromptSent: false,
  retryQueue: [],
  startedAt: null,
  pausedAt: null,
  lastSavedHash: null,
  rangeStartIndex: null,
  rangeEndIndex: null,
  systemPrompt: null,
  prependInstructionToInput: false,
  cooldownEndsAt: null,
  totalPausedMs: 0,
};
