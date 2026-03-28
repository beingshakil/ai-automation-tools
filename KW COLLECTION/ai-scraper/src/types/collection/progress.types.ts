/**
 * Progress tracking types
 */

export interface ProgressInfo {
  current: number;
  total: number;
  percentage: number;
  currentKeyword: string;
  status: string;
  successCount: number;
  failureCount: number;
  estimatedTimeRemaining?: number;
  totalElapsedMs?: number;
  avgTimePerKeywordMs?: number;
  startedAt?: number | null;
  totalPausedMs?: number;
}

export interface ProgressUpdate {
  type: 'progress' | 'status' | 'complete' | 'error';
  progress?: ProgressInfo;
  message?: string;
  error?: string;
}

export function calculateProgress(
  current: number,
  total: number,
  successCount: number,
  failureCount: number,
  currentKeyword: string,
  startedAt?: number | null,
  totalPausedMs?: number
): ProgressInfo {
  const effectiveElapsed = startedAt ? (Date.now() - startedAt) - (totalPausedMs || 0) : undefined;
  const processedCount = successCount + failureCount;
  return {
    current,
    total,
    percentage: total > 0 ? Math.round((current / total) * 100) : 0,
    currentKeyword,
    status: `Processing ${current}/${total}`,
    successCount,
    failureCount,
    totalElapsedMs: effectiveElapsed,
    avgTimePerKeywordMs: effectiveElapsed && processedCount > 0
      ? Math.round(effectiveElapsed / processedCount) : undefined,
    startedAt,
    totalPausedMs,
  };
}
