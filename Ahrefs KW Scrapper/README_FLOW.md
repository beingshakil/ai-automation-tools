# Ahrefs Keyword Scraper - Complete Flow

## Overview
This extension now implements a complete flow for scraping keyword data from Ahrefs, with proper data accumulation and country-level consolidation.

## How It Works

### 1. Initial Setup
- The extension reads the `input.csv` file and groups keywords by country in sets of 5
- It initializes an accumulated data structure to track all collected data

### 2. Processing Flow
For each country:
1. Navigate to the initial Ahrefs page for that country
2. Process each group of 5 keywords:
   - Paste the keywords into the search field
   - Navigate to the matching terms page
   - Extract data from matching terms, clusters by terms, and parent topic tabs
   - Navigate to the search suggestions page
   - Extract data from search suggestions
   - Append all extracted data to the accumulated data structure
3. When all groups for a country are processed:
   - Consolidate all accumulated data into comprehensive CSV files
   - Download the final CSV files for that country
   - Clear the accumulated data for that country
   - Move to the next country

### 3. Final Output
For each country, the extension generates 4 CSV files:
- `{country}_matching_terms.csv` - Data from the matching terms page
- `{country}_clusters_by_terms.csv` - Data from the clusters by terms tab
- `{country}_parent_topics.csv` - Data from the parent topics tab
- `{country}_search_suggestions.csv` - Data from the search suggestions page

## How to Use

1. **Prepare your input.csv file**
   - Format: `country,keyword` (one keyword per line)
   - Example:
     ```
     country,keyword
     Indonesia,waktu sholat
     Indonesia,prayer times
     Malaysia,waktu solat
     Malaysia,prayer times
     ```

2. **Load the extension in Chrome**
   - Open Chrome Extensions page
   - Enable Developer mode
   - Load unpacked extension from the project directory

3. **Start the scraping process**
   - Click the extension icon
   - Click "Open Ahrefs and Process CSV"
   - The extension will automatically process all countries and keyword groups

4. **Monitor progress**
   - Check the browser console for progress updates
   - The extension will log each step of the process
   - CSV files will be downloaded automatically when each country is completed

## Testing

To test the flow:
1. Open the browser console on the Ahrefs page
2. Copy and paste the contents of `test_flow.js`
3. Run the script to verify all components are working correctly

## Troubleshooting

### Common Issues

1. **Extension not loading**
   - Check if all files are in the correct directory
   - Verify the manifest.json is valid

2. **Data not being collected**
   - Check the browser console for error messages
   - Verify the selectors are still valid (Ahrefs may update their UI)

3. **CSV files not downloading**
   - Check if the browser is blocking downloads
   - Verify the accumulated data structure is properly initialized

### Debug Mode

To enable debug mode:
1. Open the browser console
2. Look for log messages prefixed with `[Content]`
3. These messages will show the current state of the scraper

## Technical Details

### Data Structure
The extension uses Chrome storage to track:
- `groupedKeywords`: Keywords grouped by country in sets of 5
- `currentCountryIndex`: Index of the current country being processed
- `currentGroupIndex`: Index of the current keyword group being processed
- `accumulatedData`: All collected data organized by country and data type

### Key Functions
- `init()`: Initializes the scraper and starts processing
- `fillKeywords()`: Fills the keyword input field with the current group
- `downloadCSV()`: Appends data to the accumulated data structure
- `appendDataToAccumulator()`: Adds new data to the accumulated data structure
- `checkAndProcessNext()`: Checks if all groups for a country are processed
- `consolidateCountryData()`: Creates final CSV files for a country
- `downloadConsolidatedCSV()`: Downloads the final CSV files

## Updates

This version includes the following improvements:
- Data accumulation instead of individual file downloads
- Country completion detection
- Automatic CSV consolidation
- Proper reset logic between countries
- Comprehensive test suite
