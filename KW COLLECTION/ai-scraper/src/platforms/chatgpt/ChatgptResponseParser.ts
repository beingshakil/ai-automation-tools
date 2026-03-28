/**
 * ChatGPT response parser
 */

import { BaseResponseParser } from '@/core/base';
import { ChatgptSelectors } from './ChatgptSelectors';

export class ChatgptResponseParser extends BaseResponseParser {
  private selectors: ChatgptSelectors;

  constructor(selectors: ChatgptSelectors) {
    super();
    this.selectors = selectors;
  }

  findLatestResponse(): Element | null {
    return this.selectors.findLatestResponse();
  }

  findTables(container: Element): Element[] {
    return Array.from(container.querySelectorAll('table'));
  }

  detectFormat(container: Element): 'table' | 'paragraph' | 'mixed' {
    const tables = this.findTables(container);
    const hasText = container.textContent && container.textContent.trim().length > 0;
    const hasTables = tables.length > 0;

    if (hasTables && hasText) {
      // Check if there's significant text outside tables
      const tableText = tables.reduce((acc, t) => acc + (t.textContent || '').length, 0);
      const totalText = (container.textContent || '').length;

      if (totalText - tableText > 100) {
        return 'mixed';
      }
      return 'table';
    }

    if (hasTables) return 'table';
    return 'paragraph';
  }

  isResponseComplete(container: Element): boolean {
    // Check if still streaming by looking for the stop button
    const stopButton = document.querySelector('button[data-testid="stop-button"]');
    if (stopButton) return false;

    return true;
  }

  extractCodeBlocks(container: Element): { language: string; code: string }[] {
    const codeBlocks: { language: string; code: string }[] = [];

    // ChatGPT uses pre > code structure with language-* class
    container.querySelectorAll('pre code').forEach((code) => {
      // Try to get language from class (e.g., "language-json")
      const languageMatch = code.className.match(/language-(\w+)/);
      const language = languageMatch ? languageMatch[1] : 'text';

      codeBlocks.push({
        language,
        code: code.textContent || '',
      });
    });

    return codeBlocks;
  }
}
