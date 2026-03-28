/**
 * Timing and delay utilities
 */

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Cancellable wait that checks a stop condition periodically
 * Returns true if stopped early, false if completed normally
 */
export async function cancellableWait(
  ms: number,
  shouldStop: () => boolean,
  checkInterval: number = 100
): Promise<boolean> {
  const endTime = Date.now() + ms;

  while (Date.now() < endTime) {
    if (shouldStop()) return true;
    await wait(Math.min(checkInterval, endTime - Date.now()));
  }

  return shouldStop();
}

export function randomDelay(min: number, max: number): Promise<void> {
  const delay = Math.floor(Math.random() * (max - min + 1)) + min;
  return wait(delay);
}

export async function waitUntil(
  condition: () => boolean | Promise<boolean>,
  timeout: number = 10000,
  interval: number = 100
): Promise<boolean> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    const result = await condition();
    if (result) return true;
    await wait(interval);
  }

  return false;
}

export function debounce<T extends (...args: any[]) => any>(
  fn: T,
  delay: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;

  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}
