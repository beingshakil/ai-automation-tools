# AI Studio KW Scraper Documentation

## 1) Product Overview
This Chrome extension automates prompt submission and response collection from Google AI Studio (`aistudio.google.com`) for keyword datasets.

It supports:
- Bulk keyword loading from Excel/CSV.
- Optional multi-column prompt composition.
- Prompt template management (built-in, file-based, user prompts).
- Model selection and fallback model switching.
- Rate-limit-aware account switching via `accounts.google.com`.
- Response validation in table, paragraph, or JSON mode.
- Structured storage and CSV export.

## 2) Architecture
The project is a Manifest V3 extension with three runtime layers:

- `src/popup/popup.html` + `src/popup/popup.js`:
  UI, settings persistence, start/stop/resume commands, file upload, prompt management, exports.
- `src/content/content.js`:
  Main automation engine on AI Studio and Google Accounts pages.
- `src/background/background.js`:
  Message relay to popup and auto-download after completion.

Key config/assets:
- `config/system_prompts.json`: built-in prompt library.
- `config/system_prompt.txt`: file-based custom prompt.
- `email.csv`: account credentials for auto sign-in/switch.
- `media/index.json` + `media/*`: local media library for first prompt attachment.

## 3) Reproducibility Setup
1. Load the extension as unpacked in Chrome.
2. Ensure permissions match `manifest.json`:
   `activeTab`, `storage`, `scripting`, `tabs`, `alarms`, `downloads`, `clipboardWrite`, `clipboardRead`.
3. Prepare input data:
   Use popup upload (`#excelFileInput`) for `.xlsx`, `.xls`, or `.csv`.
4. Prepare account file for switching:
   `email.csv` header must be `name,email,password`.
5. Optional prompt config:
   Update `config/system_prompts.json` and/or `config/system_prompt.txt`.
6. Open `https://aistudio.google.com/prompts/new_chat`.
7. Configure options in popup and click `Run`.

Notes for reproducibility:
- If no uploaded file exists, code attempts `input.xlsx`. Include that file if you want default auto-load.
- Media attachment requires selecting an item in `#mediaLibrarySelect`.
- Account switching requires `#emailAccountSwitchEnabled` enabled and valid `email.csv`.

## 4) End-to-End Runtime Flow
1. Popup saves current settings to `chrome.storage.local`.
2. Popup sends `startCollection` directly to content script or writes `pendingCommand` and opens `new_chat`.
3. Content script initializes model/prompt/grounding configuration.
4. Content script loads input rows, applies row range, batching, repetition.
5. For each batch:
   compose prompt, optionally attach media, submit via Run button, wait for completion, parse response, save structured rows.
6. On rate limit:
   rotate model first, then rotate account if models are exhausted.
7. Progress/state is persisted continuously for resume after navigation/refresh.
8. On completion:
   popup and background trigger CSV download (if enabled).

## 5) Feature Catalog (Selectors + Logic)

### Feature A: Data Source Upload and Parsing
Selectors:
- Popup: `#excelFileInput`, `#fileStatus`, `#fileInputLabel`, `#fileInputTitle`, `#fileInputHint`, `#fileClearBtn`
- Popup column UI: `#columnSelectionContainer`, `#columnCheckboxes`, `#selectAllColumnsBtn`, `#includeHeaderNames`

Logic:
- Upload stores file as base64 in storage (`uploadedExcelFile`, `uploadedFileName`, `uploadedFileType`).
- Header detection checks first row for keyword-like fields.
- Column metadata is stored (`fileColumnHeaders`, `selectedColumns`).
- Content script uses selected columns to build prompt rows, then applies row-range filtering before repetition.

### Feature B: Processing Control (Run/Stop/Clear/Reset)
Selectors:
- Popup controls: `#runBtn`, `#stopBtn`, `#downloadBtn`, `#clearBtn`, `#resetBtn`
- Popup status/progress: `#status`, `#progressBar`, `#progress`, `#statRowsProcessed`, `#statRowsStored`

Logic:
- `Run` resumes from saved `collectionState` if possible, otherwise starts fresh.
- `Stop` marks run as stopped, broadcasts stop to all AI Studio tabs, clears recovery states.
- `Clear` wipes collected data/progress while keeping settings.
- `Reset` clears all extension local storage.

### Feature C: Prompt Library and Prompt Editor
Selectors:
- Prompt list: `input[name="promptSelect"]`, `#builtinPromptsContainer`, `#userPromptsContainer`
- Prompt editor: `#promptEditorSection`, `#promptTextarea`, `#promptNameInput`, `#saveAsNewPromptBtn`, `#updatePromptBtn`, `#deletePromptBtn`, `#resetPromptBtn`
- Prompt actions: `.prompt-card`, `.prompt-action-icon`, `#downloadCurrentPromptBtn`, `#downloadAllPromptsBtn`

Logic:
- Built-in prompts load from `config/system_prompts.json`.
- File prompt loads from `config/system_prompt.txt`.
- User prompts persist in `userPrompts` storage object.
- Built-in/file prompts are view-and-clone; user prompts are editable/deletable.

### Feature D: Model Selection and Ordered Fallback
Selectors:
- Popup model list: `#modelCheckboxList input[type="checkbox"]`
- AI Studio model picker:
  `ms-model-selector-v3 button.model-selector-card`,
  `ms-model-selector button`,
  `.mat-mdc-dialog-surface`,
  `button[id^="model-carousel-row-"]`,
  `.model-subtitle`,
  `input[placeholder*="Search" i]`

Logic:
- Popup stores ordered model list in `selectedModels`.
- Content script selects target model in AI Studio dialog by exact/fallback matching.
- On rate limit, next model is used before account switching.

### Feature E: System Instructions Injection
Selectors:
- AI Studio system instructions:
  `button[data-test-system-instructions-card]`,
  `button.system-instructions-card`,
  `button[aria-label="System instructions"]`,
  `textarea[aria-label="System instructions"]`,
  `ms-system-instructions textarea`,
  `.mat-mdc-dialog-surface textarea`

Logic:
- Prompt text is loaded by selected prompt key.
- For user/custom prompts in table mode, uniqueness instruction is appended.
- Panel is opened, textarea content is replaced, then panel is closed.
- Re-applied on new chat and recovery paths to avoid stale prompt state.

### Feature F: Grounding Toggle Control
Selectors:
- `button[role="switch"][aria-label="Grounding with Google Search"]`
- `[data-test-id="searchAsAToolTooltip"] button[role="switch"]`
- `.search-as-a-tool-toggle button[role="switch"]`

Logic:
- Start flow disables Google Search grounding before processing.
- Helper exists for enabling and disabling based on current switch state.

### Feature G: Prompt Submission and Chat Rotation
Selectors:
- Chat input:
  `textarea.textarea`,
  `textarea[aria-label*="Type"]`,
  `textarea[placeholder*="prompt" i]`,
  `ms-autosize-textarea textarea`
- Run button:
  `button[aria-label="Run"]:not([disabled])`,
  `.run-button-content .label`,
  `button.run-button`
- New chat:
  `a.nav-item[href*="/prompts/new_chat"]`,
  `a[href*="/prompts/new_chat"]`

Logic:
- Processes keywords in `KEYWORD_BATCH_SIZE` batches.
- Tracks prompts per chat (`dynamicBatchSize`) and opens new chat when threshold is reached.
- Clears input, types prompt text, clicks run, waits for output, saves data, updates progress.

### Feature H: Media Attachment (First Prompt of New Chat)
Selectors:
- Popup: `#mediaInputEnabled`, `#mediaFileInput`, `#mediaLibrarySelect`, `#deleteSelectedMediaBtn`, `#clearMediaLibraryBtn`
- AI Studio:
  `input[type="file"]`,
  `button[data-test-add-chunk-menu-button]`,
  `button[aria-label*="Insert assets" i]`,
  `.cdk-overlay-backdrop`

Logic:
- On first prompt in a chat (`citiesInCurrentBatch === 0`), selected media is attached.
- Local media loads via `media/index.json`; uploaded media loads from storage.
- Attach attempts file input injection first, clipboard paste fallback second.

### Feature I: Response Validation and Parsing (Table / Paragraph / JSON)
Selectors:
- Response container:
  `.model-prompt-container[data-turn-role="Model"]`
- Table:
  `.table-container table`,
  `.turn-content table`,
  `table`,
  `tr.table-header`
- Paragraph:
  `ms-prompt-chunk`,
  `ms-text-chunk`,
  `ms-cmark-node`,
  `.model-response-text`
- JSON:
  `pre code`,
  `.code-block`,
  `ms-code-block`

Logic:
- `expectedOutputFormat` controls validation path.
- Duplicate hash checks prevent double-saving.
- Table parser maps dynamic columns to `col1..colN`.
- JSON parser converts arrays/objects to dynamic rows.
- Paragraph mode accepts any non-empty response text.

### Feature J: Invalid Format Retry and Permanent Skip
Selectors:
- Reuses response selectors above.

Logic:
- `retryInvalidFormat` and `MAX_FORMAT_RETRIES` manage repeated attempts.
- Invalid format can skip batch without stopping entire run.
- AI refusal phrase detection marks keywords as permanently skipped.

### Feature K: Rate Limit Detection and Recovery
Selectors:
- Error surfaces:
  `.model-error`,
  `.error-message`,
  `.mat-mdc-snack-bar-container`,
  `[role="alert"]`,
  `.cdk-overlay-container`,
  `[class*="error-banner"]`

Logic:
- Detects rate-limit patterns in both response text and UI error nodes.
- Recovery priority:
  next model -> next available non-cooled-down account.
- Rate-limited accounts are tracked with 1-hour cooldown.
- Recovery state saved in storage for after-navigation continuation.

### Feature L: Account Switching and Sign-In Autofill
Selectors:
- Account button:
  `button.user-email`,
  `button[data-test="user-menu"]`,
  `button[aria-label*="@"]`,
  `div[role="button"][aria-label*="@"]`
- Sign-out candidate:
  `button.signout-button`, `button`, `div[role="button"]`, `span[role="button"]`
- Google sign-in inputs:
  `#identifierId`,
  `input[name="identifier"]`,
  `input[type="email"]`,
  `input[name="Passwd"]`,
  `input[type="password"]`
- Account chooser/passkey:
  generic `button`, `a`, `div[role="button"]`; fallback `button[jsname="eBSUOb"]`

Logic:
- Email credentials load from `email.csv`, with cached row-sliced account window.
- Content script auto-clicks "Use another account", autofills email/password, handles passkey bypass ("Not now"/"Skip"/"Cancel").

### Feature M: Auto Refresh and Refresh Resume
Selectors:
- Popup: `#autoRefreshEnabled`, `#refreshIntervalSeconds`, `#refreshCountdown`, `#countdownTimer`

Logic:
- Popup stores auto-refresh settings and asks background for countdown.
- Content script supports prepare-for-refresh, safe checkpoints, refresh state save, and resume.

### Feature N: Watchdogs and Dialog Suppression
Selectors:
- Processing skip: `button[data-test-id="skip-button"]`
- Drive nudge: `ms-drive-permission-nudge`
- Drive auth dialog: `ms-auth-request-dialog`
- Preference vote: `ms-inline-preference-vote-middleware`
- Autosave dialog: `ms-autosave-enabled-by-default-dialog`

Logic:
- Multiple monitors auto-dismiss blocking dialogs.
- Watchdog restarts stalled processing.
- Internal error recovery tries skip, then new chat, then reload.

### Feature O: Export and Auto-Download
Selectors:
- Popup manual export: `#downloadBtn`

Logic:
- CSV export supports dynamic columns, paragraph rows, and JSON rows.
- Filename includes input file stem, row range, prompt key, and date.
- Background triggers auto-download after `collectionComplete`.
- Storage-quota protection triggers auto-download backup flow.

## 6) Runtime Message Contracts
Popup -> Content:
- `startCollection`
- `resumeCollection`
- `stopCollection`
- `clearProgress`
- `setRepetitionCount`
- `setAutoCopyResponse`
- `setExpectedOutputFormat`
- `setKeywordBatchSize`

Content -> Popup/Background:
- `updateStatus`
- `updateProgress`
- `collectionStopped`
- `collectionComplete`
- `autoDownload`
- `autoDownloadForInput`
- `readyForRefresh`
- `contentScriptReady`

Background -> Popup:
- Forwards status/progress/completion messages.

## 7) Data Contracts
Input row object (dynamic columns mode):
- `values: string[]`
- `headers: string[]`
- `keyword: string`

Stored output row variants:
- Table row: `format: "table-row"`, `rowNumber`, `col1..colN`, `timestamp`
- Paragraph row: `format: "paragraph"`, `keyword`, `text`, `timestamp`
- JSON row: `format: "json"`, `keyword`, `data`, `timestamp`

## 8) Known Gaps in Current Snapshot
- Popup sends background actions like `setAutoRefresh`, `getRefreshCountdown`, `stopMultiTabCollection`, but `src/background/background.js` currently only handles status forwarding/completion and auto-download.
- `ensureContentScriptLoaded()` in background injects `["xlsx.full.min.js", "content.js"]`; actual files are under `lib/` and `src/content/`.
- Default `input.xlsx` is referenced by code and manifest, but it is not present in the current workspace file list.

These should be reconciled if full feature parity is required in reproduction.
