/**
 * Message payload types for extension communication
 */

import { MessageAction } from './actions.types';
import { ProgressInfo } from '../collection/progress.types';
import { CollectionStatus } from '../collection/state.types';
import { UserSettings } from '../storage/settings.types';
import { ExportFormat } from '../export/export.types';
import { ExpectedOutputFormat } from '../collection/result.types';

export interface BaseMessage {
  action: MessageAction;
}

export interface StartCollectionPayload extends BaseMessage {
  action: MessageAction.START_COLLECTION;
  keywords: string[];
  startIndex?: number;
  endIndex?: number;
  systemPrompt?: string;
  expectedOutputFormat?: ExpectedOutputFormat;
  prependInstructionToInput?: boolean;
}

export interface StopCollectionPayload extends BaseMessage {
  action: MessageAction.STOP_COLLECTION;
}

export interface ProgressPayload extends BaseMessage {
  action: MessageAction.UPDATE_PROGRESS;
  progress: ProgressInfo;
}

export interface StatusPayload extends BaseMessage {
  action: MessageAction.UPDATE_STATUS;
  status: CollectionStatus;
  message?: string;
}

export interface ExportPayload extends BaseMessage {
  action: MessageAction.EXPORT_DATA;
  format: ExportFormat;
  filename?: string;
}

export interface SettingsPayload extends BaseMessage {
  action: MessageAction.UPDATE_SETTINGS;
  settings: Partial<UserSettings>;
}

export interface PingPayload extends BaseMessage {
  action: MessageAction.PING;
}

export interface PongPayload extends BaseMessage {
  action: MessageAction.PONG;
  platform?: string;
  ready: boolean;
}

export interface PauseCollectionPayload extends BaseMessage {
  action: MessageAction.PAUSE_COLLECTION;
}

export interface ResumeCollectionPayload extends BaseMessage {
  action: MessageAction.RESUME_COLLECTION;
}

export interface ClearProgressPayload extends BaseMessage {
  action: MessageAction.CLEAR_PROGRESS;
}

export interface GetActiveTabPayload extends BaseMessage {
  action: MessageAction.GET_ACTIVE_TAB;
}

export interface CollectionCompletePayload extends BaseMessage {
  action: MessageAction.COLLECTION_COMPLETE;
}

export interface CollectionErrorPayload extends BaseMessage {
  action: MessageAction.COLLECTION_ERROR;
  error: string;
}

export interface FetchUsagePayload extends BaseMessage {
  action: MessageAction.FETCH_USAGE;
}

export type ExtensionMessage =
  | StartCollectionPayload
  | StopCollectionPayload
  | PauseCollectionPayload
  | ResumeCollectionPayload
  | ClearProgressPayload
  | ProgressPayload
  | StatusPayload
  | ExportPayload
  | SettingsPayload
  | PingPayload
  | PongPayload
  | GetActiveTabPayload
  | CollectionCompletePayload
  | CollectionErrorPayload
  | FetchUsagePayload;
