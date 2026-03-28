/**
 * Platform feature flags and capabilities
 */

export type PlatformId =
  | 'claude'
  | 'chatgpt'
  | 'gemini'
  | 'lmarena'
  | 'aistudio';

export interface PlatformCapabilities {
  canSendSystemPrompt: boolean;
  canStartNewChat: boolean;
  canSelectModel: boolean;
  canStopGeneration: boolean;
  hasStreamingResponse: boolean;
}

export interface PlatformLimits {
  maxPromptLength: number;
  maxResponseWaitTime: number;
  minDelayBetweenPrompts: number;
  recommendedPromptsPerChat: number;
}

export const DEFAULT_PLATFORM_LIMITS: PlatformLimits = {
  maxPromptLength: 10000,
  maxResponseWaitTime: 120000,
  minDelayBetweenPrompts: 1000,
  recommendedPromptsPerChat: 10,
};
