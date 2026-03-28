/**
 * Message bus for extension communication
 */

import {
  MessageAction,
  ExtensionMessage,
  StartCollectionPayload,
  StopCollectionPayload,
  PauseCollectionPayload,
  ResumeCollectionPayload,
  ClearProgressPayload,
  ProgressPayload,
  StatusPayload,
  ExportPayload,
  SettingsPayload,
  PingPayload,
  PongPayload,
  GetActiveTabPayload,
  CollectionCompletePayload,
  CollectionErrorPayload,
} from '@/types';

// Map MessageAction to its corresponding payload type
type MessagePayloadMap = {
  [MessageAction.START_COLLECTION]: StartCollectionPayload;
  [MessageAction.STOP_COLLECTION]: StopCollectionPayload;
  [MessageAction.PAUSE_COLLECTION]: PauseCollectionPayload;
  [MessageAction.RESUME_COLLECTION]: ResumeCollectionPayload;
  [MessageAction.CLEAR_PROGRESS]: ClearProgressPayload;
  [MessageAction.UPDATE_PROGRESS]: ProgressPayload;
  [MessageAction.UPDATE_STATUS]: StatusPayload;
  [MessageAction.EXPORT_DATA]: ExportPayload;
  [MessageAction.UPDATE_SETTINGS]: SettingsPayload;
  [MessageAction.PING]: PingPayload;
  [MessageAction.PONG]: PongPayload;
  [MessageAction.GET_ACTIVE_TAB]: GetActiveTabPayload;
  [MessageAction.COLLECTION_COMPLETE]: CollectionCompletePayload;
  [MessageAction.COLLECTION_ERROR]: CollectionErrorPayload;
};

type MessageHandler<T extends MessageAction = MessageAction> = (
  message: T extends keyof MessagePayloadMap ? MessagePayloadMap[T] : ExtensionMessage,
  sender?: chrome.runtime.MessageSender
) => void | Promise<any>;

export class MessageBus {
  private static instance: MessageBus;
  private handlers: Map<MessageAction, MessageHandler[]> = new Map();
  private initialized = false;

  private constructor() {}

  static getInstance(): MessageBus {
    if (!MessageBus.instance) {
      MessageBus.instance = new MessageBus();
    }
    return MessageBus.instance;
  }

  initialize(): void {
    if (this.initialized) return;

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender)
        .then(sendResponse)
        .catch((error) => sendResponse({ error: error.message }));
      return true; // Keep channel open for async
    });

    this.initialized = true;
  }

  on<T extends MessageAction>(action: T, handler: MessageHandler<T>): void {
    if (!this.handlers.has(action)) {
      this.handlers.set(action, []);
    }
    this.handlers.get(action)!.push(handler as MessageHandler);
  }

  off<T extends MessageAction>(action: T, handler: MessageHandler<T>): void {
    const handlers = this.handlers.get(action);
    if (handlers) {
      const index = handlers.indexOf(handler as MessageHandler);
      if (index > -1) handlers.splice(index, 1);
    }
  }

  async send(action: MessageAction, data: Partial<ExtensionMessage> = {}): Promise<any> {
    try {
      return await chrome.runtime.sendMessage({ action, ...data });
    } catch {
      // Extension context may be invalid
      return null;
    }
  }

  async sendToTab(tabId: number, action: MessageAction, data: any = {}): Promise<any> {
    try {
      return await chrome.tabs.sendMessage(tabId, { action, ...data });
    } catch {
      return null;
    }
  }

  private async handleMessage(
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender
  ): Promise<any> {
    const handlers = this.handlers.get(message.action);
    if (!handlers?.length) return { handled: false };

    for (const handler of handlers) {
      const result = await handler(message, sender);
      if (result !== undefined) return result;
    }

    return { handled: true };
  }
}

export const messageBus = MessageBus.getInstance();
