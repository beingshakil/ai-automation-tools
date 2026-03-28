# 🚀 Quick Installation Guide

## Step 1: Load Extension in Chrome

1. Open Google Chrome
2. Type `chrome://extensions/` in the address bar and press Enter
3. **Enable "Developer mode"** using the toggle switch in the top-right corner
4. Click the **"Load unpacked"** button
5. Navigate to and select the `url-validator-extension` folder
6. The extension is now installed! You'll see the "V" icon in your toolbar

## Step 2: Use the Extension

1. **Click the extension icon** (V) in your Chrome toolbar
2. **Click "Choose Excel File"** and select your `Input.xlsx` file
   - The file should have URLs in the first column
   - URLs must start with `http://` or `https://`
3. (Optional) Adjust settings:
   - **Delay between URLs**: Recommended 3-5 seconds
   - **Page load timeout**: Recommended 10-15 seconds
4. **Click "Start Validation"**
5. Watch the progress bar as it checks each URL
6. When complete, **click "Download Results CSV"**

## What the Extension Does

The extension will:
- ✅ Open each URL in a background tab
- ✅ Check if the page loads successfully
- ✅ Detect "Page Not Found" (404) errors
- ✅ Record the validation status
- ✅ Generate a CSV file with results

## Output CSV Format

```
URL,Last crawled,Validity
https://example.com/page1,2025-12-23,valid
https://example.com/page2,2025-12-23,404
https://example.com/page3,2025-12-23,valid
```

## Troubleshooting

**Problem**: Extension won't load
- **Solution**: Make sure Developer mode is enabled

**Problem**: No URLs found in file
- **Solution**: Ensure URLs are in the first column and start with http:// or https://

**Problem**: Too many timeouts
- **Solution**: Increase the page load timeout in settings

**Problem**: Extension is slow
- **Solution**: This is normal - the extension checks each URL individually to avoid overwhelming your browser

## Tips for Best Results

- ✓ Close unnecessary tabs before starting
- ✓ Don't close the extension popup while validation is running
- ✓ For large lists (100+ URLs), consider splitting into smaller batches
- ✓ Make sure you have a stable internet connection

---

**Need Help?** Check the README.md file for more detailed information.
