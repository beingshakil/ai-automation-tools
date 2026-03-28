# Ahrefs Keyword Scraper Chrome Extension

A Chrome extension that provides quick access to Ahrefs Keywords Explorer with automated CSV processing capabilities.

## Features

- Automatic CSV file processing from extension directory
- Automatic grouping of keywords by country in sets of 5
- Automatic filling of keywords in the Ahrefs interface
- Dynamic country selection
- One-click operation

## Installation

1. Clone or download this repository to your local machine.
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Enable "Developer mode" using the toggle in the top right corner.
4. Click on "Load unpacked" and select the directory containing the extension files.
5. The extension should now appear in your extensions list and in the Chrome toolbar.

## Usage

### CSV File Format

Your input.csv file should have two columns:
- Column 1: Country name
- Column 2: Keyword

Example:
```
country,keyword
Malaysia,waktu solat
Malaysia,prayer times
Indonesia,waktu sholat
Indonesia,prayer times
```

### Processing Steps

1. Make sure your input.csv file is in the extension directory.
2. Click on the extension icon in the Chrome toolbar.
3. Click "Process CSV & Open Ahrefs".
4. The extension will:
   - Read and process the input.csv file
   - Group keywords by country in sets of 5
   - Open the Ahrefs Keywords Explorer page
   - Automatically fill in the first group of keywords
   - Select the appropriate country from the dropdown

## Files Structure

```
├── manifest.json      # Extension configuration
├── popup.html         # Extension popup interface
├── popup.js           # JavaScript functionality for popup
├── popup.css          # Styling for the popup
├── content.js         # Content script for Ahrefs page interaction
├── input.csv          # Input file with country and keyword data
├── icon.svg           # Extension icon (SVG format)
└── README.md          # This file
```

## Icon Setup

The extension references PNG icons (icon16.png, icon48.png, icon128.png) in the manifest.json file. Currently, an SVG icon is provided. To complete the setup:

1. Convert the icon.svg file to PNG format in the required sizes (16x16, 48x48, 128x128 pixels).
2. Save them as icon16.png, icon48.png, and icon128.png respectively.
3. Place these files in the extension directory.

## How It Works

1. The extension reads the input.csv file from the extension directory.
2. It groups keywords by country and splits them into groups of 5.
3. When you click "Process CSV & Open Ahrefs":
   - The extension processes the CSV file
   - It opens the Ahrefs Keywords Explorer page
   - It automatically fills the textarea with the first group of comma-separated keywords
   - It attempts to select the appropriate country from the dropdown

## Troubleshooting

- If the country selection doesn't work automatically, you may need to select it manually.
- Make sure your input.csv file is in the extension directory with the correct format.
- The extension works best on the Ahrefs Keywords Explorer page at the specified URL.
- Check the browser console for any error messages if the extension doesn't work as expected.

## License

This project is open source and available under the MIT License.
