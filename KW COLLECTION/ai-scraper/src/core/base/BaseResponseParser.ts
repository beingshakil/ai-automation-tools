/**
 * Base response parser for extracting AI responses
 */

import {
  CollectionResult,
  ParsedResponse,
  TableData,
  StructuredContent,
  CodeBlock,
  ExpectedOutputFormat,
} from '@/types';

export interface ParseOptions {
  extractCodeBlockOnly?: boolean;
  expectedFormat?: ExpectedOutputFormat;
}

export interface BatchResultItem {
  keyword: string;
  result: string;
}

export interface ParseAttempt {
  strategy: string;
  success: boolean;
  reason?: string;
  matchedCount?: number;
}

export interface BatchParseResult {
  success: boolean;
  results: BatchResultItem[];
  error?: string;
  parseAttempts?: ParseAttempt[];
}

export abstract class BaseResponseParser {
  // Abstract methods to implement per platform
  abstract findLatestResponse(): Element | null;
  abstract findTables(container: Element): Element[];
  abstract detectFormat(container: Element): 'table' | 'paragraph' | 'mixed';
  abstract extractCodeBlocks(container: Element): CodeBlock[];

  parseResponse(container: Element, options: ParseOptions = {}): CollectionResult {
    const { extractCodeBlockOnly = false, expectedFormat = 'auto' } = options;

    const format = this.detectFormat(container);
    const codeBlocks = this.extractCodeBlocks(container);

    // If extractCodeBlockOnly is enabled and code blocks exist, use code block content
    let rawText: string;
    if (extractCodeBlockOnly && codeBlocks.length > 0) {
      // Join all code blocks content (in case there are multiple)
      rawText = codeBlocks.map(block => block.code).join('\n\n');
    } else {
      rawText = this.extractText(container);
    }

    const response: ParsedResponse = {
      format,
      rawText,
      codeBlocks: codeBlocks.length > 0 ? codeBlocks : undefined,
    };

    // Parse tables - both HTML and markdown
    // Always attempt markdown table parsing from rawText (code blocks may contain tables
    // even when detectFormat returns 'paragraph' because code blocks aren't HTML tables)
    const htmlTables = (format === 'table' || format === 'mixed' || expectedFormat === 'table')
      ? this.parseTables(container)
      : [];
    const markdownTables = this.parseMarkdownTables(rawText);
    if (htmlTables.length > 0 || markdownTables.length > 0) {
      response.tables = [...htmlTables, ...markdownTables];
    }

    // Extract structured content including markdown lists
    response.structured = this.extractStructuredContent(container);

    // Also parse markdown lists from raw text if expected format is list
    if (expectedFormat === 'list') {
      const markdownLists = this.parseMarkdownLists(rawText);
      response.structured = {
        ...response.structured,
        bulletPoints: [...(response.structured?.bulletPoints || []), ...markdownLists.bulletPoints],
        numberedLists: [...(response.structured?.numberedLists || []), ...markdownLists.numberedLists],
      };
    }

    return {
      success: true,
      data: response,
      timestamp: Date.now(),
    };
  }

  protected parseTables(container: Element): TableData[] {
    const tables = this.findTables(container);
    return tables.map((table) => this.parseTable(table)).filter(Boolean) as TableData[];
  }

  protected parseTable(tableEl: Element): TableData | null {
    const headers = this.extractHeaders(tableEl);
    const rows = this.extractRows(tableEl, headers);

    if (rows.length === 0) return null;

    return { headers, rows };
  }

  protected extractHeaders(tableEl: Element): string[] {
    const headerRow = tableEl.querySelector('thead tr, tr:first-child');
    if (!headerRow) return [];

    const cells = headerRow.querySelectorAll('th, td');
    return Array.from(cells).map((cell) => cell.textContent?.trim() || '');
  }

  protected extractRows(
    tableEl: Element,
    headers: string[]
  ): Record<string, string>[] {
    const rows: Record<string, string>[] = [];
    const bodyRows = tableEl.querySelectorAll('tbody tr, tr:not(:first-child)');

    bodyRows.forEach((row) => {
      const cells = row.querySelectorAll('td, th');
      const rowData: Record<string, string> = {};

      cells.forEach((cell, index) => {
        const value = cell.textContent?.trim() || '';
        rowData[`col${index + 1}`] = value;
        if (headers[index]) {
          rowData[headers[index]] = value;
        }
      });

      if (Object.values(rowData).some((v) => v.length > 0)) {
        rows.push(rowData);
      }
    });

    return rows;
  }

  protected extractStructuredContent(container: Element): StructuredContent {
    return {
      headings: this.extractHeadings(container),
      bulletPoints: this.extractBulletPoints(container),
      numberedLists: this.extractNumberedLists(container),
      paragraphs: this.extractParagraphs(container),
    };
  }

  protected extractHeadings(container: Element): { level: number; text: string }[] {
    const headings: { level: number; text: string }[] = [];
    container.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
      headings.push({
        level: parseInt(h.tagName.charAt(1)),
        text: h.textContent?.trim() || '',
      });
    });
    return headings;
  }

  protected extractBulletPoints(container: Element): string[] {
    return Array.from(container.querySelectorAll('ul > li')).map(
      (li) => li.textContent?.trim() || ''
    );
  }

  protected extractNumberedLists(container: Element): { number: number; text: string }[] {
    return Array.from(container.querySelectorAll('ol > li')).map((li, idx) => ({
      number: idx + 1,
      text: li.textContent?.trim() || '',
    }));
  }

  protected extractParagraphs(container: Element): string[] {
    return Array.from(container.querySelectorAll('p'))
      .map((p) => p.textContent?.trim() || '')
      .filter((text) => text.length > 0);
  }

  protected extractText(element: Element): string {
    return element.textContent?.trim() || '';
  }

  /**
   * Parse markdown tables from raw text
   */
  protected parseMarkdownTables(text: string): TableData[] {
    const tables: TableData[] = [];
    // Regex to match markdown table pattern:
    // | Header1 | Header2 |
    // |---------|---------|
    // | Data1   | Data2   |
    // Note: [| \t]* allows trailing pipes/spaces/tabs but NOT newlines (\s would consume newlines
    // and break multi-row matching by eating into the next row's leading pipe)
    const tableRegex = /\|(.+)\|[| \t]*\r?\n\|[-:\s|]+\|[| \t]*\r?\n((?:\|.+\|[| \t]*\r?\n?)+)/g;

    let match;
    while ((match = tableRegex.exec(text)) !== null) {
      const headerLine = match[1];
      const bodyLines = match[2];

      // Parse headers
      const headers = headerLine
        .split('|')
        .map((h) => h.trim())
        .filter((h) => h.length > 0);

      // Parse rows
      const rows: Record<string, string>[] = [];
      const rowLines = bodyLines.trim().split(/\r?\n/);

      for (const line of rowLines) {
        // Filter out empty strings from split result (first and last are usually empty)
        const cleanedCells = line
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());

        const rowData: Record<string, string> = {};
        cleanedCells.forEach((cell, index) => {
          rowData[`col${index + 1}`] = cell;
          if (headers[index]) {
            rowData[headers[index]] = cell;
          }
        });

        if (Object.values(rowData).some((v) => v.length > 0)) {
          rows.push(rowData);
        }
      }

      if (rows.length > 0) {
        tables.push({ headers, rows });
      }
    }

    return tables;
  }

  /**
   * Parse markdown lists from raw text
   */
  protected parseMarkdownLists(text: string): {
    bulletPoints: string[];
    numberedLists: { number: number; text: string }[];
  } {
    const bulletPoints: string[] = [];
    const numberedLists: { number: number; text: string }[] = [];

    const lines = text.split(/\r?\n/);

    for (const line of lines) {
      // Bullet points: - or * at start of line
      const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
      if (bulletMatch) {
        bulletPoints.push(bulletMatch[1].trim());
        continue;
      }

      // Numbered lists: 1. 2. etc at start of line
      const numberedMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
      if (numberedMatch) {
        numberedLists.push({
          number: parseInt(numberedMatch[1]),
          text: numberedMatch[2].trim(),
        });
      }
    }

    return { bulletPoints, numberedLists };
  }

  getContentHash(content: string): string {
    return `${content.substring(0, 100)}:${content.length}`;
  }

  private decodeHtmlEntities(text: string): string {
    const namedEntities: Record<string, string> = {
      '&amp;': '&',
      '&lt;': '<',
      '&gt;': '>',
      '&quot;': '"',
      '&#39;': "'",
      '&apos;': "'",
      '&nbsp;': ' ',
    };

    return text
      .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (entity) => namedEntities[entity] || entity)
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) ? String.fromCharCode(code) : _;
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCharCode(code) : _;
      });
  }

  private stripCodeFence(text: string): string {
    const trimmed = text.trim();
    const fenced = trimmed.match(/^```(?:[a-zA-Z0-9_-]+)?\s*\n([\s\S]*?)\n```$/);
    if (fenced?.[1]) {
      return fenced[1].trim();
    }
    return trimmed;
  }

  private removeTrailingCommas(jsonLike: string): string {
    let result = '';
    let inString = false;
    let escaped = false;

    for (let i = 0; i < jsonLike.length; i++) {
      const ch = jsonLike[i];

      if (inString) {
        result += ch;
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        result += ch;
        continue;
      }

      if (ch === ',') {
        let j = i + 1;
        while (j < jsonLike.length && /\s/.test(jsonLike[j])) {
          j++;
        }
        if (j < jsonLike.length && (jsonLike[j] === ']' || jsonLike[j] === '}')) {
          continue;
        }
      }

      result += ch;
    }

    return result;
  }

  private extractTopLevelArrays(text: string): string[] {
    const arrays: string[] = [];
    let start = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === '[' || ch === '{') {
        if (depth === 0 && ch === '[') {
          start = i;
        }
        depth++;
        continue;
      }

      if (ch === ']' || ch === '}') {
        if (depth > 0) {
          depth--;
        }

        if (depth === 0 && start !== -1) {
          arrays.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }

    return arrays;
  }

  private getJsonCandidates(text: string): string[] {
    const cleaned = this.decodeHtmlEntities(text)
      .replace(/^\uFEFF/, '')
      .replace(/[\u200B-\u200D\u2060]/g, '')
      .trim();

    const candidates = new Set<string>();
    if (cleaned) {
      candidates.add(cleaned);
      candidates.add(this.stripCodeFence(cleaned));
    }

    const fencedRegex = /```(?:[a-zA-Z0-9_-]+)?\s*\n([\s\S]*?)```/g;
    let fencedMatch;
    while ((fencedMatch = fencedRegex.exec(cleaned)) !== null) {
      const block = fencedMatch[1]?.trim();
      if (block) {
        candidates.add(block);
      }
    }

    for (const candidate of Array.from(candidates)) {
      for (const arr of this.extractTopLevelArrays(candidate)) {
        candidates.add(arr);
      }
    }

    return Array.from(candidates).filter(Boolean);
  }

  private parseJsonArrayFromText(text: string): { parsed: any[] | null; error?: string } {
    let lastError = 'No JSON array found';

    for (const candidate of this.getJsonCandidates(text)) {
      try {
        const parsed = JSON.parse(candidate);
        if (Array.isArray(parsed)) {
          return { parsed };
        }
        lastError = 'Parsed JSON but root is not an array';
      } catch {
        // Try with trailing commas removed (common model mistake)
        try {
          const sanitized = this.removeTrailingCommas(candidate);
          const parsed = JSON.parse(sanitized);
          if (Array.isArray(parsed)) {
            return { parsed };
          }
          lastError = 'Parsed sanitized JSON but root is not an array';
        } catch (err) {
          lastError = err instanceof Error ? err.message : 'Unknown JSON parse error';
        }
      }
    }

    return { parsed: null, error: lastError };
  }

  private extractResultFromParsedItem(item: any): string {
    if (item === null || item === undefined) return '';
    if (typeof item === 'string') return item;
    if (typeof item === 'number' || typeof item === 'boolean') return String(item);

    if (typeof item === 'object') {
      const preferredKeys = ['result', 'analysis', 'output', 'content', 'text', 'response'];
      for (const key of preferredKeys) {
        const value = item[key];
        if (value === null || value === undefined) continue;
        if (typeof value === 'string') {
          if (value.trim() !== '') return value;
          continue;
        }
        try {
          const serialized = JSON.stringify(value);
          if (serialized && serialized !== 'null' && serialized !== '""') return serialized;
        } catch {
          // Ignore and continue to fallback
        }
      }
    }

    try {
      return JSON.stringify(item);
    } catch {
      return String(item);
    }
  }

  private buildBatchResultsFromParsedArray(parsed: any[], keywords: string[]): BatchResultItem[] {
    const results: BatchResultItem[] = keywords.map((keyword) => ({ keyword, result: '' }));
    const usedParsedIndices = new Set<number>();
    const assignedKeywordIndices = new Set<number>();

    const keywordIdToIndex = new Map<string, number>();
    const normalizedKeywords: string[] = [];
    for (let idx = 0; idx < keywords.length; idx++) {
      const keyword = keywords[idx];
      const idMatch = keyword.match(/^\[(\d+)\]/);
      if (idMatch) {
        // Keep first occurrence when IDs repeat (e.g., repetition mode).
        if (!keywordIdToIndex.has(idMatch[1])) {
          keywordIdToIndex.set(idMatch[1], idx);
        }
      }
      normalizedKeywords.push(keyword.replace(/^\[\d+\]\s*/, '').trim().toLowerCase());
    }

    // Pass 1: Match by ID when output objects include `id` and input includes `[id]`.
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      const itemId = item && typeof item === 'object' ? item.id : undefined;
      if (itemId === undefined || itemId === null) continue;

      const keywordIndex = keywordIdToIndex.get(String(itemId));
      if (keywordIndex === undefined || assignedKeywordIndices.has(keywordIndex)) continue;

      results[keywordIndex].result = this.extractResultFromParsedItem(item);
      usedParsedIndices.add(i);
      assignedKeywordIndices.add(keywordIndex);
    }

    // Pass 2: Match by `keyword` field if present.
    for (let i = 0; i < parsed.length; i++) {
      if (usedParsedIndices.has(i)) continue;
      const item = parsed[i];
      const itemKeyword = item && typeof item === 'object' ? item.keyword : undefined;
      if (typeof itemKeyword !== 'string' || itemKeyword.trim() === '') continue;

      const normalizedItemKeyword = itemKeyword.trim().toLowerCase();
      const keywordIndex = normalizedKeywords.findIndex(
        (k, idx) =>
          !assignedKeywordIndices.has(idx) &&
          (k === normalizedItemKeyword || k.includes(normalizedItemKeyword) || normalizedItemKeyword.includes(k))
      );

      if (keywordIndex === -1) continue;

      results[keywordIndex].result = this.extractResultFromParsedItem(item);
      usedParsedIndices.add(i);
      assignedKeywordIndices.add(keywordIndex);
    }

    // Pass 3: Fallback to sequential mapping for remaining items.
    let nextParsedIndex = 0;
    for (let keywordIndex = 0; keywordIndex < keywords.length; keywordIndex++) {
      if (assignedKeywordIndices.has(keywordIndex)) continue;

      while (nextParsedIndex < parsed.length && usedParsedIndices.has(nextParsedIndex)) {
        nextParsedIndex++;
      }
      if (nextParsedIndex >= parsed.length) break;

      results[keywordIndex].result = this.extractResultFromParsedItem(parsed[nextParsedIndex]);
      usedParsedIndices.add(nextParsedIndex);
      assignedKeywordIndices.add(keywordIndex);
      nextParsedIndex++;
    }

    return results;
  }

  /**
   * Parse a batch response that contains results for multiple keywords.
   * Tries multiple strategies in order: JSON in code blocks, JSON in text,
   * markdown lists, section markers, heading sections, blank-line sections.
   */
  parseBatchResponse(container: Element, keywords: string[]): BatchParseResult {
    const parseAttempts: ParseAttempt[] = [];
    const codeBlocks = this.extractCodeBlocks(container);
    const rawText = this.extractText(container);

    // Strategy 1: Try to find JSON array in code blocks
    if (codeBlocks.length > 0) {
      const parseErrors: string[] = [];
      for (const block of codeBlocks) {
        const parsedResult = this.parseJsonArrayFromText(block.code);
        if (!parsedResult.parsed) {
          parseErrors.push(parsedResult.error || 'Unknown JSON parse error');
          continue;
        }

        const parsed = parsedResult.parsed;
        const results = this.buildBatchResultsFromParsedArray(parsed, keywords);
        const matchedCount = results.filter((r) => r.result !== '').length;

        parseAttempts.push({
          strategy: 'json-code-block',
          success: true,
          matchedCount,
          reason: `Found JSON array with ${parsed.length} items in code block`,
        });

        console.log(`[AI-Scraper] [PARSE] Strategy 'json-code-block' succeeded: ${matchedCount}/${keywords.length} keywords matched`);
        return { success: true, results, parseAttempts };
      }
      parseAttempts.push({
        strategy: 'json-code-block',
        success: false,
        reason: `Found ${codeBlocks.length} code block(s) but none contained valid JSON array${parseErrors.length > 0 ? ` (${parseErrors[parseErrors.length - 1]})` : ''}`,
      });
    } else {
      parseAttempts.push({
        strategy: 'json-code-block',
        success: false,
        reason: 'No code blocks found in response',
      });
    }

    // Strategy 2: Try to extract from raw text (non-code block JSON)
    const parsedFromRaw = this.parseJsonArrayFromText(rawText);
    if (parsedFromRaw.parsed) {
      const parsed = parsedFromRaw.parsed;
      const results = this.buildBatchResultsFromParsedArray(parsed, keywords);
      const matchedCount = results.filter((r) => r.result !== '').length;

      parseAttempts.push({
        strategy: 'json-raw-text',
        success: true,
        matchedCount,
        reason: `Found JSON array with ${parsed.length} items in raw text`,
      });

      console.log(`[AI-Scraper] [PARSE] Strategy 'json-raw-text' succeeded: ${matchedCount}/${keywords.length} keywords matched`);
      return { success: true, results, parseAttempts };
    }
    parseAttempts.push({
      strategy: 'json-raw-text',
      success: false,
      reason: parsedFromRaw.error || 'No JSON array pattern found in raw text',
    });

    // Strategy 3: Try to parse markdown list format
    const listParseResult = this.parseMarkdownListBatchResponse(rawText, keywords);
    const listMatchedCount = listParseResult.results.filter(r => r.result !== '').length;
    parseAttempts.push({
      strategy: 'markdown-list',
      success: listParseResult.success,
      matchedCount: listMatchedCount,
      reason: listParseResult.success
        ? `Matched ${listMatchedCount}/${keywords.length} keywords to list items`
        : listParseResult.error || 'Failed to match keywords to list items',
    });

    if (listParseResult.success) {
      console.log(`[AI-Scraper] [PARSE] Strategy 'markdown-list' succeeded: ${listMatchedCount}/${keywords.length} keywords matched`);
      return { ...listParseResult, parseAttempts };
    }

    // Strategy 4: Try to parse section/paragraph format with ID markers
    const sectionParseResult = this.parseSectionBatchResponse(rawText, keywords);
    const sectionMatchedCount = sectionParseResult.results.filter(r => r.result !== '').length;
    parseAttempts.push({
      strategy: 'section-id-markers',
      success: sectionParseResult.success,
      matchedCount: sectionMatchedCount,
      reason: sectionParseResult.success
        ? `Matched ${sectionMatchedCount}/${keywords.length} keywords to ID-marked sections`
        : sectionParseResult.error || 'Failed to match keywords to sections',
    });

    if (sectionParseResult.success) {
      console.log(`[AI-Scraper] [PARSE] Strategy 'section-id-markers' succeeded: ${sectionMatchedCount}/${keywords.length} keywords matched`);
      return { ...sectionParseResult, parseAttempts };
    }

    // Strategy 5: Try heading-based sections (## Keyword, ### Keyword, etc.)
    const headingParseResult = this.parseHeadingSectionBatchResponse(rawText, keywords);
    const headingMatchedCount = headingParseResult.results.filter(r => r.result !== '').length;
    parseAttempts.push({
      strategy: 'heading-sections',
      success: headingParseResult.success,
      matchedCount: headingMatchedCount,
      reason: headingParseResult.success
        ? `Matched ${headingMatchedCount}/${keywords.length} keywords to heading sections`
        : headingParseResult.error || 'Failed to match keywords to heading sections',
    });

    if (headingParseResult.success) {
      console.log(`[AI-Scraper] [PARSE] Strategy 'heading-sections' succeeded: ${headingMatchedCount}/${keywords.length} keywords matched`);
      return { ...headingParseResult, parseAttempts };
    }

    // Strategy 6: Try blank-line separated sections
    const blankLineParseResult = this.parseBlankLineSectionBatchResponse(rawText, keywords);
    const blankLineMatchedCount = blankLineParseResult.results.filter(r => r.result !== '').length;
    parseAttempts.push({
      strategy: 'blank-line-sections',
      success: blankLineParseResult.success,
      matchedCount: blankLineMatchedCount,
      reason: blankLineParseResult.success
        ? `Matched ${blankLineMatchedCount}/${keywords.length} keywords to blank-line separated sections`
        : blankLineParseResult.error || 'Failed to match keywords to blank-line sections',
    });

    if (blankLineParseResult.success) {
      console.log(`[AI-Scraper] [PARSE] Strategy 'blank-line-sections' succeeded: ${blankLineMatchedCount}/${keywords.length} keywords matched`);
      return { ...blankLineParseResult, parseAttempts };
    }

    // Log all failed attempts
    console.warn(`[AI-Scraper] [PARSE] All parsing strategies failed for ${keywords.length} keywords:`);
    parseAttempts.forEach(attempt => {
      console.warn(`  - ${attempt.strategy}: ${attempt.reason}`);
    });

    // Return error if all parsing fails
    return {
      success: false,
      results: keywords.map(keyword => ({ keyword, result: '' })),
      error: 'All parsing strategies failed. Response may not follow expected format.',
      parseAttempts,
    };
  }

  /**
   * Parse a batch response in markdown list format.
   * Handles formats like:
   * - **Keyword**: Description
   *   - Detail 1: Value
   *   - Detail 2: Value
   */
  protected parseMarkdownListBatchResponse(text: string, keywords: string[]): BatchParseResult {
    const lines = text.split(/\r?\n/);
    const listItems: { startLine: number; endLine: number; content: string }[] = [];

    // Find all top-level list items (lines starting with "- " without leading spaces)
    let currentItemStart = -1;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Top-level item: starts with "- " (no leading whitespace)
      if (/^-\s+/.test(line)) {
        if (currentItemStart !== -1) {
          // Save previous item
          listItems.push({
            startLine: currentItemStart,
            endLine: i - 1,
            content: lines.slice(currentItemStart, i).join('\n'),
          });
        }
        currentItemStart = i;
      }
    }
    // Don't forget the last item
    if (currentItemStart !== -1) {
      listItems.push({
        startLine: currentItemStart,
        endLine: lines.length - 1,
        content: lines.slice(currentItemStart).join('\n'),
      });
    }

    if (listItems.length === 0) {
      return { success: false, results: [], error: 'No markdown list items found' };
    }

    // Match each keyword to a list item
    const results: BatchResultItem[] = [];
    const usedItemIndices = new Set<number>();

    for (const keyword of keywords) {
      // Extract the text part of the keyword (handle [ID] prefix format)
      const keywordText = keyword.replace(/^\[\d+\]\s*/, '').toLowerCase();
      // Also extract just the ID if present
      const idMatch = keyword.match(/^\[(\d+)\]/);
      const keywordId = idMatch ? idMatch[1] : null;

      let bestMatch: { index: number; content: string } | null = null;

      for (let i = 0; i < listItems.length; i++) {
        if (usedItemIndices.has(i)) continue;

        const item = listItems[i];
        const itemLower = item.content.toLowerCase();

        // Check if keyword text or ID is in this item
        const hasKeywordText = keywordText && itemLower.includes(keywordText);
        const hasKeywordId = keywordId && item.content.includes(keywordId);

        if (hasKeywordText || hasKeywordId) {
          bestMatch = { index: i, content: item.content };
          break;
        }
      }

      if (bestMatch) {
        usedItemIndices.add(bestMatch.index);
        results.push({ keyword, result: bestMatch.content });
      } else {
        results.push({ keyword, result: '' });
      }
    }

    // Check if we got at least some matches
    const matchedCount = results.filter(r => r.result !== '').length;
    if (matchedCount === 0) {
      return { success: false, results: [], error: 'Could not match any keywords to list items' };
    }

    return { success: true, results };
  }

  /**
   * Parse a batch response in section/paragraph format.
   * Handles formats where each keyword result is in a separate section marked by ID:
   * - [ID: 4511] Location Analysis — Greece's "Acharnes" Municipality
   * - [4511] Some title
   * - **[4511]** Title
   */
  protected parseSectionBatchResponse(text: string, keywords: string[]): BatchParseResult {
    // Pattern to match section headers with IDs in various formats:
    // [ID: 4511], [4511], **[4511]**, [ID:4511], etc.
    const sectionPattern = /(?:^|\n)(?:\*\*)?[\[(](?:ID[:\s]*)?(\d+)[\])]/gi;

    // Find all section markers and their positions
    const markers: { id: string; position: number }[] = [];
    let match;
    while ((match = sectionPattern.exec(text)) !== null) {
      markers.push({
        id: match[1],
        position: match.index,
      });
    }

    if (markers.length === 0) {
      return { success: false, results: [], error: 'No section markers found' };
    }

    // Extract content for each section (from marker to next marker or end)
    const sections: { id: string; content: string }[] = [];
    for (let i = 0; i < markers.length; i++) {
      const startPos = markers[i].position;
      const endPos = i < markers.length - 1 ? markers[i + 1].position : text.length;
      const content = text.substring(startPos, endPos).trim();
      sections.push({
        id: markers[i].id,
        content,
      });
    }

    // Match each keyword to its section by ID
    const results: BatchResultItem[] = [];
    const usedSectionIds = new Set<string>();

    for (const keyword of keywords) {
      // Extract ID from keyword if present (format: [ID] keyword or keyword with ID somewhere)
      const idMatch = keyword.match(/\[(\d+)\]/);
      const keywordId = idMatch ? idMatch[1] : null;

      let matchedSection: { id: string; content: string } | null = null;

      if (keywordId) {
        // Find section with matching ID
        matchedSection = sections.find(s => s.id === keywordId && !usedSectionIds.has(s.id)) || null;
      }

      if (!matchedSection) {
        // Fallback: try to match by keyword text in section content
        const keywordText = keyword.replace(/^\[\d+\]\s*/, '').toLowerCase();
        for (const section of sections) {
          if (!usedSectionIds.has(section.id) && section.content.toLowerCase().includes(keywordText)) {
            matchedSection = section;
            break;
          }
        }
      }

      if (matchedSection) {
        usedSectionIds.add(matchedSection.id);
        results.push({ keyword, result: matchedSection.content });
      } else {
        results.push({ keyword, result: '' });
      }
    }

    // Check if we got at least some matches
    const matchedCount = results.filter((r: BatchResultItem) => r.result !== '').length;
    if (matchedCount === 0) {
      return { success: false, results: [], error: 'Could not match any keywords to sections' };
    }

    return { success: true, results };
  }

  /**
   * Parse a batch response using markdown heading sections.
   * Handles formats like:
   * - ## [4511] Location Name
   * - ### Keyword: Description
   * - ## 4511 - Location Name
   * - **Keyword:** Description (bold markers)
   */
  protected parseHeadingSectionBatchResponse(text: string, keywords: string[]): BatchParseResult {
    // Pattern to match heading-based sections:
    // ## [4511] Title, ### 4511 - Title, ## Keyword: Title, **Keyword:** text
    const headingPattern = /(?:^|\n)(?:#{1,6}\s*(?:\[?(\d+)\]?\s*[-—:]?\s*)?(.+?)$|(?:\*\*([^*]+)(?:\*\*)?:?))/gim;

    const sections: { id: string | null; title: string; position: number }[] = [];
    let match;
    while ((match = headingPattern.exec(text)) !== null) {
      const id = match[1] || null;
      const title = (match[2] || match[3] || '').trim();
      if (title) {
        sections.push({
          id,
          title,
          position: match.index,
        });
      }
    }

    if (sections.length === 0) {
      return { success: false, results: [], error: 'No heading sections found' };
    }

    // Extract content for each section
    const sectionsWithContent: { id: string | null; title: string; content: string }[] = [];
    for (let i = 0; i < sections.length; i++) {
      const startPos = sections[i].position;
      const endPos = i < sections.length - 1 ? sections[i + 1].position : text.length;
      const content = text.substring(startPos, endPos).trim();
      sectionsWithContent.push({
        id: sections[i].id,
        title: sections[i].title,
        content,
      });
    }

    // Match keywords to sections
    const results: BatchResultItem[] = [];
    const usedSectionIndices = new Set<number>();

    for (const keyword of keywords) {
      const idMatch = keyword.match(/\[(\d+)\]/);
      const keywordId = idMatch ? idMatch[1] : null;
      const keywordText = keyword.replace(/^\[\d+\]\s*/, '').toLowerCase();

      let matchedIndex = -1;

      // First try to match by ID
      if (keywordId) {
        matchedIndex = sectionsWithContent.findIndex(
          (s, i) => !usedSectionIndices.has(i) && s.id === keywordId
        );
      }

      // Then try to match by keyword text in title
      if (matchedIndex === -1) {
        matchedIndex = sectionsWithContent.findIndex(
          (s, i) => !usedSectionIndices.has(i) && s.title.toLowerCase().includes(keywordText)
        );
      }

      // Then try to match by keyword text in content
      if (matchedIndex === -1) {
        matchedIndex = sectionsWithContent.findIndex(
          (s, i) => !usedSectionIndices.has(i) && s.content.toLowerCase().includes(keywordText)
        );
      }

      if (matchedIndex !== -1) {
        usedSectionIndices.add(matchedIndex);
        results.push({ keyword, result: sectionsWithContent[matchedIndex].content });
      } else {
        results.push({ keyword, result: '' });
      }
    }

    const matchedCount = results.filter((r: BatchResultItem) => r.result !== '').length;
    if (matchedCount === 0) {
      return { success: false, results: [], error: 'Could not match any keywords to heading sections' };
    }

    return { success: true, results };
  }

  /**
   * Parse a batch response using blank-line separated sections.
   * When response has paragraphs separated by blank lines, try to match
   * each section to a keyword by content or by order if counts match.
   */
  protected parseBlankLineSectionBatchResponse(text: string, keywords: string[]): BatchParseResult {
    // Split by one or more blank lines
    const sections = text
      .split(/\n\s*\n/)
      .map(s => s.trim())
      .filter(s => s.length > 0);

    if (sections.length === 0) {
      return { success: false, results: [], error: 'No blank-line separated sections found' };
    }

    // If section count matches keyword count exactly, assign by order (sequential matching)
    if (sections.length === keywords.length) {
      console.log(`[AI-Scraper] [PARSE] Using sequential matching: ${sections.length} sections match ${keywords.length} keywords`);
      const results: BatchResultItem[] = keywords.map((keyword, i) => ({
        keyword,
        result: sections[i],
      }));
      return { success: true, results };
    }

    // Otherwise try to match by content
    const results: BatchResultItem[] = [];
    const usedSectionIndices = new Set<number>();

    for (const keyword of keywords) {
      const idMatch = keyword.match(/\[(\d+)\]/);
      const keywordId = idMatch ? idMatch[1] : null;
      const keywordText = keyword.replace(/^\[\d+\]\s*/, '').toLowerCase();

      let matchedIndex = -1;

      // Try to match by ID in section content
      if (keywordId) {
        matchedIndex = sections.findIndex(
          (s, i) => !usedSectionIndices.has(i) && s.includes(keywordId)
        );
      }

      // Try to match by keyword text in section content
      if (matchedIndex === -1 && keywordText) {
        matchedIndex = sections.findIndex(
          (s, i) => !usedSectionIndices.has(i) && s.toLowerCase().includes(keywordText)
        );
      }

      if (matchedIndex !== -1) {
        usedSectionIndices.add(matchedIndex);
        results.push({ keyword, result: sections[matchedIndex] });
      } else {
        results.push({ keyword, result: '' });
      }
    }

    const matchedCount = results.filter((r: BatchResultItem) => r.result !== '').length;
    if (matchedCount === 0) {
      return { success: false, results: [], error: 'Could not match any keywords to blank-line sections' };
    }

    return { success: true, results };
  }
}
