/**
 * Platform adapters - imports register each platform with the registry
 */

// Import all platform modules to trigger registration
import './claude';
import './chatgpt';

// Future platform imports will be added here:
// import './gemini';
// import './lmarena';
// import './aistudio';

// Re-export for direct access if needed
export * from './claude';
export * from './chatgpt';
