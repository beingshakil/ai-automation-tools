# CLAUDE.md

# CORE RULES
- USE MULTIPLE AGENTS TO DO THIS WORK FASTER
- ASK ME QUES TO CLARIFY IF NEEDED
- ALWAYS REPLY IN BANGLA + EMOJIS
- CREATE TODO LISTS

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

Gemini KW Scraper is a Chrome Extension (Manifest V3) that automates keyword data collection from Google Gemini. It operates by injecting content scripts into `gemini.google.com`, programmatically typing prompts, and parsing responses (tables, paragraphs, or JSON). It has two main modes:

1. **Keyword Mode** - Reads keywords from an uploaded Excel/CSV file, sends them in batches to Gemini with a system prompt, and collects structured responses (table or paragraph format).
2. **PDF Mode** - Uploads PDF files to Gemini via clipboard paste, sends a system prompt, and extracts JSON responses (designed for hadith/Islamic text extraction).

## Development

No build step. Load the extension directly in Chrome via `chrome://extensions` > "Load unpacked" pointing to this directory. After code changes, click the reload button on the extension card and refresh any open Gemini tabs.

## Architecture

### Content Scripts (injected into gemini.google.com)

Scripts are loaded in order via `manifest.json` and communicate through `window.*` globals:

- **`scripts/modules/state.js`** → `window.GeminiState` - Shared mutable state (collection progress, settings, PDF state, timeouts). All other modules read/write this.
- **`scripts/modules/selectors.js`** → `window.GeminiSelectors` - DOM selectors with fallback strategies for finding Gemini UI elements (input, send button, response containers, tables, mode selector). This is the most brittle module since it depends on Gemini's DOM structure.
- **`scripts/modules/gemini-ui.js`** → `window.GeminiUI` - Drives Gemini's web UI: typing text, submitting prompts, starting new chats, selecting modes (Fast/Thinking/Pro) with rate-limit fallback, pasting PDF files.
- **`scripts/modules/response-parser.js`** → `window.GeminiParser` - Detects response completion (via loading indicators + stop button state), parses tables/paragraphs/JSON from responses, validates hadith JSON structure.
- **`scripts/modules/data-manager.js`** → `window.GeminiData` - All `chrome.storage.local` operations: loading keywords from XLSX, saving collected data, managing collection state for resume, progress updates, lifetime stats, PDF results.
- **`scripts/content.js`** - Main orchestrator. Handles message passing with popup, runs the collection loop (`processNextBatch` / `processNextPdf`), manages retries, format validation, repetitions, and chat rotation.

### Popup (extension popup UI)

Modular popup with each concern in its own file, all initialized by `popup/popup.js`:

- `popup.js` - Module orchestrator, collects DOM elements, initializes all modules
- `collection.js` - Run/Stop/Download logic, message listener for content script updates
- `settings.js` - Persists settings to `chrome.storage.local`
- `prompt-manager.js` - System prompt CRUD (built-in, custom file, user-created)
- `file-upload.js` - Excel/CSV file upload handling
- `pdf-scrapper.js` - PDF folder/file upload and PDF mode toggle
- `ui-helpers.js`, `tabs.js`, `config-cards.js`, `auto-refresh.js` - UI utilities

### Background Service Worker

`scripts/background.js` - Minimal: handles auto-refresh timer (chrome.alarms) and file downloads via `chrome.downloads` API.

### Data Flow

1. Popup sends `startCollection` / `startPdfCollection` message to content script
2. Content script loads keywords/PDFs from `chrome.storage.local`, processes in batches
3. Responses are parsed and saved back to `chrome.storage.local` (`cityData` for keywords, `pdfJsonData` for PDFs)
4. Progress updates flow back to popup via `chrome.runtime.sendMessage`
5. Collection state is periodically saved for resume capability (valid for 10 minutes)

## Key Patterns

- **Module guard pattern**: Every content script module uses `if (typeof window.X === 'undefined')` to prevent re-initialization on multiple injections.
- **Rate limit handling**: Mode selection cascades through user-configured priority order (Thinking → Pro → Fast). If all modes are rate-limited, collection stops.
- **Chat rotation**: After N prompts per chat (`PROMPTS_PER_CHAT`), a new chat is started. On navigation fallback, collection state is saved to storage with a `pendingCommand` so the new page can resume.
- **Account-aware navigation**: URLs preserve the `/u/N/` account index from the current URL.
- **Selector fallbacks**: `GeminiSelectors` uses ordered arrays of CSS selectors with timeout-based retry loops since Gemini's DOM varies across UI versions.

## Storage Keys (chrome.storage.local)

Key data stored: `cityData` (collected keyword results), `pdfJsonData` (PDF JSON results), `pdfFilesData` (uploaded PDFs as base64), `uploadedExcelFile` (keyword source), `collectionState` (resume state), `userPrompts` (custom prompts), `lifetimeStats`, `geminiModes` (priority-ordered array).
