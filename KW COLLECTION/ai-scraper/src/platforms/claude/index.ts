/**
 * Claude platform exports
 */

export { ClaudeAdapter } from './ClaudeAdapter';
export { ClaudeSelectors } from './ClaudeSelectors';
export { ClaudeUIController } from './ClaudeUIController';
export { ClaudeResponseParser } from './ClaudeResponseParser';
export * from './claude.config';

// Register Claude adapter
import { platformRegistry, CLAUDE_CONFIG } from '@/core/registry';
import { ClaudeAdapter } from './ClaudeAdapter';

platformRegistry.register('claude', ClaudeAdapter, CLAUDE_CONFIG);
