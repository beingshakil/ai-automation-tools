/**
 * Usage data types for Claude platform usage stats
 */

export interface UsageLimitItem {
  label: string;
  percentUsed: number;
  resetInfo: string;
}

export interface ExtraUsageData {
  amountSpent: string;
  monthlyLimit: string;
  percentUsed: number;
}

export interface ClaudeUsageData {
  sessionUsage: UsageLimitItem;
  weeklyLimits: UsageLimitItem[];
  extraUsage: ExtraUsageData;
  fetchedAt: number;
}
