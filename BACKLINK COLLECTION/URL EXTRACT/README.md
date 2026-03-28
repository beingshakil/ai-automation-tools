# Competitor URL Extractor - Chrome Extension

## Features

- ✅ Automatically loads URLs from `input.csv` file
- ✅ Processes URLs in batches of 10
- ✅ Extracts top 10 competitor URLs for each input URL
- ✅ Professional UI with progress bar showing percentage
- ✅ Downloads CSV file after each batch is completed
- ✅ Modern gradient design with smooth animations

## How It Works

1. **Place your CSV file**: Put `input.csv` in the extension folder with a column named `url`
2. **Load Extension**: The extension automatically loads URLs from `input.csv` on startup
3. **Start Extraction**: Click "Start Extraction" button
4. **Watch Progress**: See real-time progress with percentage (e.g., "Processing 5 of 50 URLs (10%)")
5. **Download Results**: CSV files are automatically downloaded after each batch of 10 URLs

## Output CSV Format

```csv
urls,competitors urls
https://example.com/page1,https://competitor1.com/
,https://competitor2.com/
,https://competitor3.com/
,https://competitor4.com/
https://example.com/page2,https://competitor5.com/
,https://competitor6.com/
```

## Files Modified

- ✅ `popup.html` - Modern, professional UI with progress bar
- ✅ `popup.js` - Auto-loads input.csv, batch processing with percentage progress
- ✅ `background.js` - Added `getCompetitors` action to search and extract competitor URLs
- ✅ `manifest.json` - Updated to include input.csv as web accessible resource
- ✅ `content.js` - (No changes needed, already extracts domains)

## Installation

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" in the top right
3. Click "Load unpacked"
4. Select the extension folder containing all the files
5. The extension icon will appear in your toolbar

## Usage

1. Make sure `input.csv` is in the extension folder with URLs in a column named `url`
2. Click the extension icon
3. The file info will show how many URLs were loaded
4. Click "Start Extraction"
5. Watch the progress bar fill up with percentage
6. CSV files will be downloaded automatically for each batch

## Notes

- Batch size: 10 URLs per batch
- Each batch generates a separate CSV file
- Progress bar shows real-time percentage completion
- All previous features (country selection, keyword search) have been removed for simplicity
