/**
 * Platform configuration types
 */

export interface SelectorConfig {
  input: string[];
  submitButton: string[];
  responseContainer: string[];
  loadingIndicator: string[];
  newChatButton: string[];
  stopButton?: string[];
  modelSelector?: string[];
  systemPromptInput?: string[];
}

export interface PlatformConfig {
  id: string;
  name: string;
  urlPattern: RegExp;
  baseUrl: string;
  selectors: SelectorConfig;
  features: PlatformFeatures;
}

export interface PlatformFeatures {
  supportsSystemPrompt: boolean;
  supportsNewChat: boolean;
  supportsModelSelection: boolean;
  supportsStreaming: boolean;
  maxInputLength: number;
  responseTimeout: number;
}
