# AI Web Scraper - Project Context

> Last Updated: 2026-01-25 (UI Redesign)

## Overview

A Chrome extension that automates AI web interfaces (Claude, ChatGPT, Gemini, LMArena, AI Studio) to:
1. Input prompts from uploaded files (CSV/Excel)
2. Scrape AI responses
3. Export results to CSV/Excel

## Architecture

### Design Principles
- **Manifest V3** - Chrome's current extension standard
- **Plugin/Adapter Pattern** - Each platform has isolated implementation extending a common base
- **Modular Files** - Max ~150 lines per file, single responsibility
- **TypeScript** - Full type safety throughout

### Communication Flow
```
Popup <---> Background Service Worker <---> Content Script <---> Platform Adapter
```

## Current Implementation Status

### ✅ Phase 1: Core Infrastructure (COMPLETE)
- [x] Project configuration (package.json, tsconfig.json, webpack.config.js)
- [x] Manifest V3 configuration
- [x] Type definitions (platform, collection, message, storage, export)
- [x] Base classes (BasePlatformAdapter, BaseUIController, BaseResponseParser, BaseSelectors)
- [x] Core services (Storage, MessageBus, StateManager, FileService, DataExporter)
- [x] Utility functions (wait, retry, DOM helpers)

### ✅ Phase 2: Claude Platform (COMPLETE)
- [x] ClaudeAdapter - Main platform adapter
- [x] ClaudeSelectors - DOM selector management
- [x] ClaudeUIController - UI interactions (typing, clicking, scrolling)
- [x] ClaudeResponseParser - Response extraction and parsing
- [x] Content scripts (content-loader, ContentOrchestrator, CollectionRunner)
- [x] Background script with handlers
- [x] Popup UI (HTML, CSS, controller, components)

### ✅ Phase 3: Configurable Features (COMPLETE)
- [x] Settings panel UI (minimal, compact design)
- [x] Batch size configuration
- [x] Prompts-per-chat configuration
- [x] Max retries configuration
- [x] Delay between prompts configuration
- [x] Auto-download toggle
- [x] Settings presets (save/delete custom presets)
- [x] Export format selection (CSV, XLSX, Both)
- [ ] Resume capability testing

### ⏳ Phase 4: Additional Platforms (PENDING)
- [ ] ChatGPT adapter
- [ ] Gemini adapter
- [ ] LMArena adapter
- [ ] AI Studio adapter

### ⏳ Phase 5: Polish & Testing (PENDING)
- [ ] Add extension icons
- [ ] Error handling improvements
- [ ] Platform auto-detection in popup
- [ ] Comprehensive testing

## File Structure

```
ai-scraper/
├── manifest.json              # Extension manifest (V3)
├── package.json               # Dependencies
├── tsconfig.json              # TypeScript config
├── webpack.config.js          # Build config
├── CONTEXT.md                 # This file
│
├── src/
│   ├── types/                 # TypeScript interfaces
│   │   ├── index.ts           # Re-exports all types
│   │   ├── platform/          # PlatformConfig, IPlatformAdapter, etc.
│   │   ├── collection/        # CollectionResult, CollectionState, ProgressInfo
│   │   ├── message/           # MessageAction, ExtensionMessage
│   │   ├── storage/           # StoredData, UserSettings
│   │   └── export/            # ExportOptions, ExportFormat
│   │
│   ├── core/
│   │   ├── base/              # Abstract base classes
│   │   │   ├── BasePlatformAdapter.ts
│   │   │   ├── BaseUIController.ts
│   │   │   ├── BaseResponseParser.ts
│   │   │   └── BaseSelectors.ts
│   │   │
│   │   ├── services/
│   │   │   ├── storage/       # StorageService, KeywordStorage, DataStorage, StateStorage
│   │   │   ├── messaging/     # MessageBus
│   │   │   ├── file/          # FileService, CsvParser, ExcelParser
│   │   │   ├── export/        # DataExporter, CsvExporter, ExcelExporter
│   │   │   ├── StateManager.ts
│   │   │   └── Logger.ts
│   │   │
│   │   ├── utils/             # wait, dom, retry utilities
│   │   └── registry/          # PlatformRegistry, platformConfigs
│   │
│   ├── platforms/
│   │   ├── index.ts           # Imports all platforms to register them
│   │   └── claude/            # Claude implementation
│   │       ├── claude.config.ts
│   │       ├── ClaudeSelectors.ts
│   │       ├── ClaudeUIController.ts
│   │       ├── ClaudeResponseParser.ts
│   │       ├── ClaudeAdapter.ts
│   │       └── index.ts
│   │
│   ├── content/
│   │   ├── content-loader.ts      # Entry point, detects platform
│   │   ├── ContentOrchestrator.ts # Coordinates collection
│   │   └── CollectionRunner.ts    # Handles keyword processing loop
│   │
│   ├── background/
│   │   ├── background.ts          # Service worker entry
│   │   └── handlers/
│   │       ├── MessageHandler.ts
│   │       ├── DownloadHandler.ts
│   │       └── TabHandler.ts
│   │
│   └── popup/
│       ├── popup.html
│       ├── popup.css
│       ├── popup.ts               # Entry point
│       ├── PopupController.ts     # Main controller
│       └── components/
│           ├── StatusPanel.ts
│           ├── ProgressBar.ts
│           └── FileUploader.ts
│
├── assets/
│   └── icons/                 # Need to add icon16.png, icon48.png, icon128.png
│
└── dist/                      # Build output (gitignored)
```

## Popup UI Structure

### Design
- **Minimal & Compact** - 320px width, muted gray color scheme
- **System fonts** - Uses native OS fonts for consistency
- **Two tabs** - Home (collection controls) and Settings (configuration)

### Home Tab
- **Status Panel** - Dark header showing status and progress with percentage bar
- **File Upload** - Drag-and-drop style area for CSV/TXT/XLSX files
- **Row Range** - Start/end row inputs (shown after file upload)
- **Controls** - Start/Stop/Resume buttons
- **Export** - Format dropdown + Export button with entry count

### Settings Tab
- **Presets** - Dropdown to select preset, Save/Delete buttons below
- **Configuration** - Batch size, prompts per chat, max retries, delay, auto-download toggle
- **Save Settings** - Persists current configuration

### Footer
- Clear Data and Factory Reset buttons

## Key Interfaces

### PlatformConfig
```typescript
interface PlatformConfig {
  id: string;
  name: string;
  urlPattern: RegExp;
  baseUrl: string;
  selectors: SelectorConfig;
  features: {
    supportsSystemPrompt: boolean;
    supportsNewChat: boolean;
    supportsModelSelection: boolean;
    maxInputLength: number;
    responseTimeout: number;
  };
}
```

### IPlatformAdapter (what each platform must implement)
```typescript
interface IPlatformAdapter {
  initialize(): Promise<void>;
  isOnPlatformPage(): boolean;
  waitForPageReady(timeout: number): Promise<boolean>;
  inputPrompt(text: string): Promise<void>;
  submitPrompt(): Promise<boolean>;
  waitForResponse(timeout: number): Promise<CollectionResult>;
  startNewChat(): Promise<void>;
}
```

### UserSettings (configurable options)
```typescript
interface UserSettings {
  batchSize: number;              // Keywords per session (default: 50)
  promptsPerChat: number;         // Before starting new chat (default: 10)
  retryEnabled: boolean;          // Enable auto-retry (default: true)
  maxRetries: number;             // Retry attempts (default: 3)
  retryDelay: number;             // Delay between retries (default: 2000)
  delayBetweenPrompts: number;    // Min delay (default: 1000)
  responseTimeout: number;        // Max wait (default: 120000)
  autoDownload: boolean;          // Auto-download on complete (default: true)
  exportFormat: 'csv' | 'xlsx' | 'both';
}
```

## How to Add a New Platform
![1769324514606](image/CONTEXT/1769324514606.png)![1769324515813](image/CONTEXT/1769324515813.png)![1769325167270](image/CONTEXT/1769325167270.png)![1769326006504](image/CONTEXT/1769326006504.png)
1. Create folder: `src/platforms/{platformName}/`

2. Create files following Claude pattern:
   - `{platform}.config.ts` - Selectors and config
   - `{Platform}Selectors.ts` - Extends BaseSelectors
   - `{Platform}UIController.ts` - Extends BaseUIController
   - `{Platform}ResponseParser.ts` - Extends BaseResponseParser
   - `{Platform}Adapter.ts` - Extends BasePlatformAdapter
   - `index.ts` - Exports and registers with platformRegistry

3. Add config to `src/core/registry/platformConfigs.ts`

4. Import in `src/platforms/index.ts`

5. Add URL pattern to manifest.json host_permissions and content_scripts

## Build & Test

```bash
# Install dependencies
npm install

# Development build with watch
npm run dev

# Production build
npm run build

# Type check without building
npm run type-check
```

### Load in Chrome
1. Go to `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select the `dist` folder

## Known Issues / TODOs

1. **Icons Missing** - Need to add icon16.png, icon48.png, icon128.png to assets/icons/
2. **XLSX Library** - Need to include xlsx.full.min.js in assets/lib/ for Excel support
3. **Claude Selectors** - May need updating if Claude UI changes
4. **System Prompt** - Claude's system prompt is prepended to first message (no direct API)

## Dependencies

```json
{
  "devDependencies": {
    "@types/chrome": "^0.0.268",
    "typescript": "^5.4.5",
    "webpack": "^5.91.0",
    "ts-loader": "^9.5.1",
    ...
  },
  "dependencies": {
    "xlsx": "^0.18.5"
  }
}
```
