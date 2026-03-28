/**
 * Background service worker entry point
 */

import { MessageHandler } from './handlers/MessageHandler';
import { DownloadHandler } from './handlers/DownloadHandler';
import { TabHandler } from './handlers/TabHandler';
import { UsageHandler } from './handlers/UsageHandler';

class BackgroundController {
  private messageHandler: MessageHandler;
  private downloadHandler: DownloadHandler;
  private tabHandler: TabHandler;
  private usageHandler: UsageHandler;

  constructor() {
    this.messageHandler = new MessageHandler();
    this.downloadHandler = new DownloadHandler();
    this.tabHandler = new TabHandler();
    this.usageHandler = new UsageHandler();
  }

  initialize(): void {
    console.log('[AI-Scraper] Background service worker initialized');

    this.messageHandler.initialize();
    this.downloadHandler.initialize();
    this.tabHandler.initialize();
    this.usageHandler.initialize();
  }
}

// Initialize background controller
const controller = new BackgroundController();
controller.initialize();
