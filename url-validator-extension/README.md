# URL Validator Chrome Extension

A Chrome extension that validates URLs from an Excel file and checks which pages are working and which show "Page Not Found" errors.

## Features

- 📊 **Excel File Support**: Read URLs from .xlsx and .xls files
- 🔍 **Automatic Validation**: Visit each URL and check its validity
- ✅ **Smart Detection**: Detects 404 errors and "Page Not Found" messages
- 📈 **Real-time Progress**: Track validation progress with live statistics
- 💾 **CSV Export**: Download results as a CSV file
- ⚙️ **Customizable Settings**: Adjust delay between URLs and page load timeout

## Installation

1. Download or clone this extension folder
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top-right corner)
4. Click "Load unpacked"
5. Select the `url-validator-extension` folder
6. The extension icon will appear in your Chrome toolbar!

## Usage

1. **Click the extension icon** in your Chrome toolbar
2. **Upload your Excel file** containing URLs (URLs should be in the first column)
3. **Adjust settings** (optional):
   - Delay between URLs: How long to wait between checking each URL
   - Page load timeout: Maximum time to wait for a page to load
4. **Click "Start Validation"**
5. **Wait for completion** - Watch the progress bar and statistics
6. **Download the CSV** with validation results

## Output Format

The generated CSV will have the following columns:
- **URL**: The URL that was checked
- **Last crawled**: Date when the URL was checked (YYYY-MM-DD)
- **Validity**: Status of the URL
  - `valid`: Page loaded successfully
  - `404`: Page not found
  - `Timeout`: Page took too long to load
  - `Error`: Other errors occurred

## Requirements

- Google Chrome browser
- Excel file (.xlsx or .xls) with URLs in the first column

## Important Notes

- The extension needs the SheetJS library (xlsx.full.min.js) to read Excel files
- URLs must start with `http://` or `https://`
- The extension opens URLs in background tabs to check them
- Be patient with large lists - the extension processes URLs one at a time to avoid overwhelming your browser

## Troubleshooting

- **No URLs detected**: Make sure URLs are in the first column and start with http:// or https://
- **Extension not working**: Try reloading the extension from chrome://extensions/
- **Timeout errors**: Increase the page load timeout in settings

## Privacy

This extension only processes URLs locally in your browser. No data is sent to external servers.
