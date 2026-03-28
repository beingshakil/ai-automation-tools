/**
 * Content script entry point - detects platform and loads adapter
 */

import { platformRegistry } from '@/core/registry';
import { ContentOrchestrator } from './ContentOrchestrator';
import { logger } from '@/core/services';

// Import platform adapters to register them
import '@/platforms';

// Prevent multiple injections
declare global {
  interface Window {
    __aiScraperLoaded?: boolean;
    __aiScraperOrchestrator?: ContentOrchestrator;
  }
}

/**
 * Initialize the platform with retry logic for SPAs
 */
async function initializePlatform(maxRetries = 5, retryDelay = 2000): Promise<void> {
  const currentUrl = window.location.href;
  let platform = platformRegistry.detectPlatform(currentUrl);

  if (!platform) {
    logger.info('No supported platform detected on this page');
    return;
  }

  logger.info(`Detected platform: ${platform.platformName}`);

  // Try to initialize with retries
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const orchestrator = new ContentOrchestrator(platform);
      await orchestrator.initialize();
      window.__aiScraperOrchestrator = orchestrator;
      logger.info('Content orchestrator initialized successfully');
      return;
    } catch (error) {
      logger.warn(`Initialization attempt ${attempt}/${maxRetries} failed:`, error);

      if (attempt < maxRetries) {
        // Wait before retrying
        await new Promise(resolve => setTimeout(resolve, retryDelay));
        // Re-detect platform in case URL changed
        platform = platformRegistry.detectPlatform(window.location.href);
        if (!platform) {
          logger.info('Platform no longer detected, stopping retries');
          return;
        }
      }
    }
  }

  logger.error('Failed to initialize after all retries');
}

/**
 * Use MutationObserver to detect when SPA content loads
 */
function setupSPAObserver(): void {
  let initialized = false;

  const tryInitialize = async () => {
    if (initialized) return;

    // Check if we're on a supported platform
    const platform = platformRegistry.detectPlatform(window.location.href);
    if (!platform) return;

    // Look for key UI elements that indicate the app is ready
    const inputSelectors = [
      'div[contenteditable="true"]',
      'div.ProseMirror',
      'textarea',
    ];

    const hasInput = inputSelectors.some(sel => document.querySelector(sel));
    if (hasInput) {
      initialized = true;
      observer.disconnect();
      await initializePlatform();
    }
  };

  const observer = new MutationObserver(() => {
    tryInitialize();
  });

  // Start observing
  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  // Also try immediately in case elements are already present
  tryInitialize();

  // Fallback: try after a delay even if no mutations detected
  setTimeout(() => {
    if (!initialized) {
      tryInitialize();
    }
  }, 3000);

  // Final fallback with longer delay
  setTimeout(() => {
    if (!initialized) {
      initialized = true;
      observer.disconnect();
      initializePlatform();
    }
  }, 10000);
}

if (!window.__aiScraperLoaded) {
  window.__aiScraperLoaded = true;

  // Wait for DOM to be ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupSPAObserver);
  } else {
    setupSPAObserver();
  }
}
