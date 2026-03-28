/**
 * Retry logic utilities
 */

import { wait } from './wait';

export interface RetryOptions {
  maxAttempts: number;
  delay: number;
  backoffMultiplier?: number;
  maxDelay?: number;
  shouldRetry?: (error: Error, attempt: number) => boolean;
}

export const DEFAULT_RETRY_OPTIONS: RetryOptions = {
  maxAttempts: 3,
  delay: 2000,
  backoffMultiplier: 1.5,
  maxDelay: 10000,
};

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {}
): Promise<T> {
  const opts = { ...DEFAULT_RETRY_OPTIONS, ...options };
  let lastError: Error | null = null;
  let currentDelay = opts.delay;

  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (attempt === opts.maxAttempts) {
        break;
      }

      if (opts.shouldRetry && !opts.shouldRetry(lastError, attempt)) {
        break;
      }

      await wait(currentDelay);

      if (opts.backoffMultiplier) {
        currentDelay = Math.min(
          currentDelay * opts.backoffMultiplier,
          opts.maxDelay || Infinity
        );
      }
    }
  }

  throw lastError || new Error('Retry failed');
}

export function isRetryableError(error: Error): boolean {
  const retryableMessages = [
    'timeout',
    'network',
    'rate limit',
    'too many requests',
    'temporarily unavailable',
  ];

  const message = error.message.toLowerCase();
  return retryableMessages.some((msg) => message.includes(msg));
}
