/**
 * Platform adapter interface types
 */

import { CollectionResult } from '../collection/result.types';

export interface IPlatformAdapter {
  readonly platformId: string;
  readonly platformName: string;

  initialize(): Promise<void>;
  isOnPlatformPage(): boolean;
  waitForPageReady(timeout: number): Promise<boolean>;
  inputPrompt(text: string): Promise<void>;
  submitPrompt(): Promise<boolean>;
  waitForResponse(timeout: number): Promise<CollectionResult>;
  startNewChat(): Promise<void>;

  // Optional methods
  selectModel?(modelId: string): Promise<boolean>;
  setSystemPrompt?(prompt: string): Promise<boolean>;
}

export interface IUIController {
  typeInInput(text: string): Promise<void>;
  clickSubmit(): Promise<boolean>;
  clickNewChat(): Promise<boolean>;
  isLoading(): boolean;
  scrollToBottom(): void;
  waitForElement(selectorKey: string, timeout?: number): Promise<Element | null>;
  waitForNoLoading(timeout?: number): Promise<boolean>;
}

export interface IResponseParser {
  findLatestResponse(): Element | null;
  parseResponse(element: Element): CollectionResult;
  getContentHash(content: string): string;
}

export interface ISelectors {
  find(key: string): Element | null;
  findAll(key: string): Element[];
  updateSelector(key: string, selectors: string[]): void;
}
