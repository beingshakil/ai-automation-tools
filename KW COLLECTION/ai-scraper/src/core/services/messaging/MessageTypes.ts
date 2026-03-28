/**
 * Message type constants and helpers
 */

import { MessageAction } from '@/types';

export const COLLECTION_ACTIONS = [
  MessageAction.START_COLLECTION,
  MessageAction.STOP_COLLECTION,
  MessageAction.PAUSE_COLLECTION,
  MessageAction.RESUME_COLLECTION,
  MessageAction.CLEAR_PROGRESS,
] as const;

export const STATUS_ACTIONS = [
  MessageAction.UPDATE_PROGRESS,
  MessageAction.UPDATE_STATUS,
  MessageAction.COLLECTION_COMPLETE,
  MessageAction.COLLECTION_ERROR,
] as const;

export const DATA_ACTIONS = [
  MessageAction.SAVE_DATA,
  MessageAction.GET_DATA,
  MessageAction.CLEAR_DATA,
  MessageAction.EXPORT_DATA,
] as const;

export function isCollectionAction(action: MessageAction): boolean {
  return (COLLECTION_ACTIONS as readonly MessageAction[]).includes(action);
}

export function isStatusAction(action: MessageAction): boolean {
  return (STATUS_ACTIONS as readonly MessageAction[]).includes(action);
}

export function isDataAction(action: MessageAction): boolean {
  return (DATA_ACTIONS as readonly MessageAction[]).includes(action);
}
