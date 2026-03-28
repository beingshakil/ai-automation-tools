# How to Update Your Extension

## Quick Update Steps

### If Extension is Already Installed:

1. **Open Chrome Extensions Page**
   - Click the puzzle piece icon (Extensions) in Chrome toolbar
   - Click "Manage Extensions"
   - OR go to: `chrome://extensions/`

2. **Enable Developer Mode**
   - Toggle "Developer mode" switch (top right)

3. **Update the Extension**
   - Click the circular refresh icon ↻ on your extension card
   - OR click "Update" button if available

4. **Alternative: Reload**
   - Find "URL Validator" in the extensions list
   - Click the refresh/reload icon ↻
   - This will reload the extension with new code

### If Installing Fresh:

1. **Open Chrome Extensions Page**
   - Go to `chrome://extensions/`

2. **Enable Developer Mode**
   - Toggle "Developer mode" switch (top right)

3. **Load Extension**
   - Click "Load unpacked"
   - Navigate to: `d:\Valid page\url-validator-extension`
   - Click "Select Folder"

4. **Pin the Extension**
   - Click puzzle piece icon in Chrome toolbar
   - Find "URL Validator"
   - Click the pin icon 📌

## Verify New Features

After updating/installing, click the extension icon and verify:

✅ **Two button rows:**
   - Row 1: [Start Validation] [Stop]
   - Row 2: [Download Data (0 URLs)] [Clear Data]

✅ **Download button is visible** even before starting

✅ **Download counter** shows (0 URLs) initially

✅ **Stop button** appears only when validation starts

## Test the New Features

### Test 1: Download Button
1. Upload `Input.xlsx`
2. Start validation
3. Let a few URLs validate
4. Click "Download Data" (should download partial results)
✅ Pass if CSV file downloads with validated URLs

### Test 2: Stop Button
1. Upload `Input.xlsx`
2. Start validation
3. Watch a few URLs get validated
4. Click "Stop" button
5. Verify validation stops immediately
✅ Pass if validation stops and data is preserved

### Test 3: Persistent State
1. Upload `Input.xlsx` and start validation
2. Close the extension popup
3. Wait a few seconds
4. Reopen the extension popup
5. Should see "Previous session interrupted..." message
6. Click "Start Validation" to resume
✅ Pass if state was restored and can resume

### Test 4: Clear Data
1. Have some validated URLs
2. Click "Clear Data"
3. Confirm the dialog
4. Verify all data is cleared
✅ Pass if everything resets

## Troubleshooting

### Issue: Changes not appearing
**Solution:** 
- Go to `chrome://extensions/`
- Find "URL Validator"
- Click the refresh icon ↻
- Close and reopen the extension popup

### Issue: Console errors
**Solution:**
- Right-click extension icon → "Inspect popup"
- Check Console tab for errors
- Verify all files are in the extension folder

### Issue: Buttons not working
**Solution:**
- Refresh the extension
- Close all Chrome windows
- Reopen Chrome
- Try again

### Issue: State not persisting
**Solution:**
- Verify "storage" permission in manifest.json
- Check Chrome storage: `chrome://inspect/#service-workers`
- Clear and reinstall extension

## File Checklist

Make sure these files exist in `url-validator-extension` folder:

- ✅ popup.html (updated)
- ✅ popup.js (updated)
- ✅ popup.css (updated)
- ✅ manifest.json (unchanged)
- ✅ background.js (unchanged)
- ✅ content.js (unchanged)
- ✅ icon16.png
- ✅ icon48.png
- ✅ icon128.png
- ✅ libs/xlsx.full.min.js

## Need Help?

If you encounter any issues:

1. **Check Extension Console:**
   - Right-click extension icon
   - Select "Inspect popup"
   - Look for errors in Console tab

2. **Check Background Service Worker:**
   - Go to `chrome://extensions/`
   - Find "URL Validator"
   - Click "service worker" to inspect logs

3. **Verify Permissions:**
   - Extension should have:
     - Storage ✓
     - Tabs ✓
     - Active Tab ✓
     - All URLs ✓

## Success!

If all tests pass, your extension is successfully updated! 🎉

You now have:
- ✅ Download button (always available)
- ✅ Stop button (immediate control)
- ✅ Persistent state (survives popup closure)
- ✅ Clear data button (fresh start)

Enjoy your enhanced URL Validator extension!

---

**Last Updated:** 2025-12-23
