/**
 * ChatGPT platform exports
 */

export { ChatgptAdapter } from './ChatgptAdapter';
export { ChatgptSelectors } from './ChatgptSelectors';
export { ChatgptUIController } from './ChatgptUIController';
export { ChatgptResponseParser } from './ChatgptResponseParser';
export * from './chatgpt.config';

// Register ChatGPT adapter
import { platformRegistry, CHATGPT_CONFIG } from '@/core/registry';
import { ChatgptAdapter } from './ChatgptAdapter';

platformRegistry.register('chatgpt', ChatgptAdapter, CHATGPT_CONFIG);
