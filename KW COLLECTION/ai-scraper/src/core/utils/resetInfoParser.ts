/**
 * Parse reset info text from Claude usage page into duration values
 */

/**
 * Parse a resetInfo string like "Resets in 4 hours", "Resets in 43 min",
 * "Resets in 1 hour 30 minutes", or "Resets in 3 days" into milliseconds.
 * Adds a 60-second buffer.
 */
export function parseResetDuration(resetInfo: string): number | null {
  if (!resetInfo) return null;

  const dayMatch = resetInfo.match(/(\d+)\s*d(?:ays?)?/i);
  const hourMatch = resetInfo.match(/(\d+)\s*h(?:(?:ou)?rs?)?/i);
  const minMatch = resetInfo.match(/(\d+)\s*min(?:utes?|s)?/i);

  if (!dayMatch && !hourMatch && !minMatch) return null;

  const days = dayMatch ? parseInt(dayMatch[1], 10) : 0;
  const hours = hourMatch ? parseInt(hourMatch[1], 10) : 0;
  const minutes = minMatch ? parseInt(minMatch[1], 10) : 0;
  const durationMs = ((days * 24 + hours) * 60 + minutes) * 60 * 1000;

  return durationMs > 0 ? durationMs + 60_000 : null; // +60s buffer
}

/**
 * Format milliseconds into a human-readable countdown string (e.g., "2h 15m 30s")
 */
export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;

  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
