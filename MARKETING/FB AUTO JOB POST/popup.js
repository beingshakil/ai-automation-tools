/**
 * Facebook Post Status Checker Extension
 * Version 2.5 - Auto-download on stop & complete with partial data saving
 */

// Global variables
let workbook = null;
let updatedData = null;
let isProcessing = false;
let messageListener = null;

let processingOptions = {
  runDeleteTask: true,
  runJoinTask: false,
  runPostTask: false,
  isDryRun: false,
  batchSize: 5,
  cooldownMinutes: 60,
  selectedPostKey: "python",
};

// Add these to the existing global variables section
let customPostContent = {}; // Store custom edited content
let isEditorCollapsed = false;

// DOM elements
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const statusMessage = document.getElementById("statusMessage");
const progressInfo = document.getElementById("progressInfo");
const progressText = document.getElementById("progressText");
const currentStatus = document.getElementById("currentStatus");
const deletePendingCheckbox = document.getElementById("deletePendingCheckbox");
const joinGroupCheckbox = document.getElementById("joinGroupCheckbox");
const createPostCheckbox = document.getElementById("createPostCheckbox");
const jobPostSelection = document.getElementById("jobPostSelection");
const dryRunCheckbox = document.getElementById("dryRunCheckbox");
const batchSizeInput = document.getElementById("batchSizeInput");
const cooldownInput = document.getElementById("cooldownInput");
const progressBar = document.getElementById("progressBar");
const progressCounter = document.getElementById("progressCounter");
const batchSettingsDiv = document.getElementById("batchSettings");
const jobPostSelect = document.getElementById("jobPostSelect");
const postContentEditor = document.getElementById("postContentEditor");
const postContentTextarea = document.getElementById("postContentTextarea");
const resetContentBtn = document.getElementById("resetContentBtn");
const toggleEditorBtn = document.getElementById("toggleEditorBtn");
const toggleIcon = document.getElementById("toggleIcon");
const charCounter = document.getElementById("charCounter");
const saveIndicator = document.getElementById("saveIndicator");
const editorBody = document.getElementById("editorBody");

// Range settings elements
const urlPostFromInput = document.getElementById("urlPostFromInput");
const urlPostToInput = document.getElementById("urlPostToInput");
const deleteFromInput = document.getElementById("deleteFromInput");
const deleteToInput = document.getElementById("deleteToInput");

// Statistics elements
const statisticsPanel = document.getElementById("statisticsPanel");
const statSuccess = document.getElementById("statSuccess");
const statFailed = document.getElementById("statFailed");
const statSkipped = document.getElementById("statSkipped");
const statDeleted = document.getElementById("statDeleted");
const statElapsed = document.getElementById("statElapsed");
const statETA = document.getElementById("statETA");

// Clear button
const clearAllBtn = document.getElementById("clearAllBtn");

// Statistics tracking
let statistics = {
  successCount: 0,
  failedCount: 0,
  skippedCount: 0,
  deletedCount: 0,
  startTime: null,
  currentRow: 0,
  totalRows: 0
};

let elapsedTimer = null;

// Save range settings
function saveRangeSettings() {
  const rangeSettings = {
    urlPostFrom: parseInt(urlPostFromInput.value) || 2,
    urlPostTo: parseInt(urlPostToInput.value) || 999999,
    deleteFrom: parseInt(deleteFromInput.value) || 2,
    deleteTo: parseInt(deleteToInput.value) || 999999
  };
  chrome.storage.local.set({ rangeSettings });
  return rangeSettings;
}

// Restore range settings
async function restoreRangeSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["rangeSettings"], (result) => {
      if (result.rangeSettings) {
        urlPostFromInput.value = result.rangeSettings.urlPostFrom || 2;
        urlPostToInput.value = result.rangeSettings.urlPostTo || 999999;
        deleteFromInput.value = result.rangeSettings.deleteFrom || 2;
        deleteToInput.value = result.rangeSettings.deleteTo || 999999;
      }
      resolve();
    });
  });
}

// Validate range settings
function validateRangeSettings() {
  const urlPostFrom = parseInt(urlPostFromInput.value);
  const urlPostTo = parseInt(urlPostToInput.value);
  const deleteFrom = parseInt(deleteFromInput.value);
  const deleteTo = parseInt(deleteToInput.value);

  if (urlPostFrom > urlPostTo) {
    showStatus("❌ Error: URL posting 'From Row' must be ≤ 'To Row'", "error");
    return false;
  }

  if (deleteFrom > deleteTo) {
    showStatus("❌ Error: Delete task 'From Row' must be ≤ 'To Row'", "error");
    return false;
  }

  if (urlPostFrom < 2 || deleteFrom < 2) {
    showStatus("❌ Error: 'From Row' must be at least 2 (header is row 1)", "error");
    return false;
  }

  return true;
}

// Save statistics to storage
function saveStatistics() {
  chrome.storage.local.set({ processingStatistics: statistics });
}

// Restore statistics from storage
async function restoreStatistics() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["processingStatistics"], (result) => {
      if (result.processingStatistics) {
        statistics = result.processingStatistics;
        updateStatisticsDisplay();
      }
      resolve();
    });
  });
}

// Update statistics display
function updateStatisticsDisplay() {
  statSuccess.textContent = statistics.successCount;
  statFailed.textContent = statistics.failedCount;
  statSkipped.textContent = statistics.skippedCount;
  statDeleted.textContent = statistics.deletedCount;

  // Show statistics panel when processing
  if (statistics.startTime) {
    statisticsPanel.classList.remove("hidden");
  }
}

// Start elapsed timer
function startElapsedTimer() {
  if (elapsedTimer) clearInterval(elapsedTimer);
  statistics.startTime = Date.now();

  elapsedTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - statistics.startTime) / 1000);
    const hours = Math.floor(elapsed / 3600);
    const minutes = Math.floor((elapsed % 3600) / 60);
    const seconds = elapsed % 60;
    statElapsed.textContent = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }, 1000);
}

// Stop elapsed timer
function stopElapsedTimer() {
  if (elapsedTimer) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
}

// Calculate and update ETA
function updateETA() {
  if (!statistics.startTime || statistics.currentRow === 0) {
    statETA.textContent = "--:--:--";
    return;
  }

  const elapsed = Date.now() - statistics.startTime;
  const rate = statistics.currentRow / (elapsed / 1000); // rows per second
  const remaining = statistics.totalRows - statistics.currentRow;

  if (rate > 0) {
    const etaSeconds = Math.floor(remaining / rate);
    const hours = Math.floor(etaSeconds / 3600);
    const minutes = Math.floor((etaSeconds % 3600) / 60);
    const seconds = etaSeconds % 60;
    statETA.textContent = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  } else {
    statETA.textContent = "--:--:--";
  }
}

// Reset statistics
function resetStatistics() {
  statistics = {
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    deletedCount: 0,
    startTime: null,
    currentRow: 0,
    totalRows: 0
  };
  updateStatisticsDisplay();
  stopElapsedTimer();
  statElapsed.textContent = "00:00:00";
  statETA.textContent = "--:--:--";
  statisticsPanel.classList.add("hidden");
}

// Clear all data function
async function clearAllData() {
  const confirmed = confirm(
    "⚠️ This will clear all data and reset the extension.\n\n" +
    "This includes:\n" +
    "- All processing options\n" +
    "- Range settings\n" +
    "- Statistics\n" +
    "- Custom post content\n" +
    "- Workbook data\n\n" +
    "Are you sure you want to continue?"
  );

  if (!confirmed) return;

  // Stop any ongoing processing
  if (isProcessing) {
    chrome.runtime.sendMessage({ action: "stopProcessing" });
  }

  // Clear chrome storage
  await chrome.storage.local.clear();

  // Reset UI
  deletePendingCheckbox.checked = true;
  joinGroupCheckbox.checked = false;
  createPostCheckbox.checked = false;
  dryRunCheckbox.checked = false;
  batchSizeInput.value = 5;
  cooldownInput.value = 60;
  urlPostFromInput.value = 2;
  urlPostToInput.value = 999999;
  deleteFromInput.value = 2;
  deleteToInput.value = 999999;

  // Reset global variables
  workbook = null;
  updatedData = null;
  isProcessing = false;
  resetStatistics();

  // Hide elements
  jobPostSelection.classList.add("hidden");
  postContentEditor.classList.add("hidden");
  progressInfo.classList.add("hidden");
  startBtn.classList.remove("hidden");
  stopBtn.classList.add("hidden");
  statusMessage.classList.add("hidden");

  showStatus("✅ All data cleared successfully!", "success");

  setTimeout(() => {
    statusMessage.classList.add("hidden");
  }, 3000);
}

// Save current options to state
function saveCurrentOptions() {
  processingOptions = {
    runDeleteTask: deletePendingCheckbox.checked,
    runJoinTask: joinGroupCheckbox.checked,
    runPostTask: createPostCheckbox.checked,
    isDryRun: dryRunCheckbox.checked,
    batchSize: parseInt(batchSizeInput.value) || 5,
    cooldownMinutes: parseInt(cooldownInput.value) || 60,
    selectedPostKey: jobPostSelect?.value || "python",
  };
  chrome.storage.local.set({ processingOptions });
}

// Restore options from state
// Restore options from state
async function restoreOptions() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["processingOptions"], (result) => {
      if (result.processingOptions) {
        processingOptions = result.processingOptions;
        deletePendingCheckbox.checked = processingOptions.runDeleteTask;
        joinGroupCheckbox.checked = processingOptions.runJoinTask;
        createPostCheckbox.checked = processingOptions.runPostTask;
        dryRunCheckbox.checked = processingOptions.isDryRun;
        if (batchSizeInput) batchSizeInput.value = processingOptions.batchSize;
        if (cooldownInput)
          cooldownInput.value = processingOptions.cooldownMinutes;
        if (jobPostSelect)
          jobPostSelect.value = processingOptions.selectedPostKey;

        // FIX: Show editor and load content if Create Posts is checked
        if (processingOptions.runPostTask) {
          jobPostSelection.classList.remove("hidden");
          postContentEditor.classList.remove("hidden");
        }
      }
      resolve();
    });
  });
}

// Disable/enable options UI
function toggleOptionsUI(disable) {
  deletePendingCheckbox.disabled = disable;
  joinGroupCheckbox.disabled = disable;
  createPostCheckbox.disabled = disable;
  dryRunCheckbox.disabled = disable;
  if (batchSizeInput) batchSizeInput.disabled = disable;
  if (cooldownInput) cooldownInput.disabled = disable;
  if (jobPostSelect) jobPostSelect.disabled = disable;
  const optionsSection = document.querySelector(".options-section");
  if (optionsSection) optionsSection.style.opacity = disable ? "0.6" : "1";
  if (batchSettingsDiv) batchSettingsDiv.style.opacity = disable ? "0.6" : "1";
  jobPostSelection.style.opacity = disable ? "0.6" : "1";
}

// Event listeners
startBtn.addEventListener("click", startProcessing);
stopBtn.addEventListener("click", stopProcessing);
clearAllBtn.addEventListener("click", clearAllData);

// Save range settings on change
urlPostFromInput.addEventListener("change", saveRangeSettings);
urlPostToInput.addEventListener("change", saveRangeSettings);
deleteFromInput.addEventListener("change", saveRangeSettings);
deleteToInput.addEventListener("change", saveRangeSettings);

// Show/hide job post selection based on the "Initiate Posts" checkbox
// Show/hide job post selection based on the "Initiate Posts" checkbox
createPostCheckbox.addEventListener("change", () => {
  if (createPostCheckbox.checked) {
    jobPostSelection.classList.remove("hidden");
    postContentEditor.classList.remove("hidden");

    // FIX: Load content for currently selected job type
    const currentSelection = jobPostSelect.value;
    console.log(
      `✅ Create Posts enabled, loading content for: ${currentSelection}`
    );
    loadContentIntoEditor();
  } else {
    jobPostSelection.classList.add("hidden");
    postContentEditor.classList.add("hidden");
  }
});

function stopProcessing() {
  if (!isProcessing) return;
  stopBtn.disabled = true;
  stopBtn.querySelector(".btn-text").textContent = "Stopping...";
  showStatus("⛔ Stop requested - saving current progress...", "warning");
  chrome.runtime.sendMessage({ action: "stopProcessing" });
}

async function startProcessing() {
  const runDeleteTask = deletePendingCheckbox.checked;
  const runJoinTask = joinGroupCheckbox.checked;
  const runPostTask = createPostCheckbox.checked;
  const isDryRun = dryRunCheckbox.checked === true;

  // READ BATCH SETTINGS
  const batchSize =
    parseInt(document.getElementById("batchSizeInput").value) || 5;
  const cooldownMinutes =
    parseInt(document.getElementById("cooldownInput").value) || 60;

  // Validate range settings
  if (!validateRangeSettings()) {
    return;
  }

  // Get and save range settings
  const rangeSettings = saveRangeSettings();

  if (!runDeleteTask && !runJoinTask && !runPostTask) {
    showStatus("Please select at least one task to perform.", "warning");
    return;
  }

  // Join Groups is now optional - posts will attempt on all groups if not checked

  // Validation for batch settings
  if (batchSize < 1 || batchSize > 20) {
    showStatus("Batch size must be between 1 and 20.", "warning");
    return;
  }

  if (cooldownMinutes < 1 || cooldownMinutes > 180) {
    showStatus("Cooldown must be between 1 and 180 minutes.", "warning");
    return;
  }

  let selectedPostKey = null;
  let postContent = null;
  if (runPostTask) {
    selectedPostKey = jobPostSelect?.value || "python";
    if (!selectedPostKey) {
      showStatus("Please select a job post to continue.", "warning");
      return;
    }
    // Get current content (custom or default)
    postContent = getCurrentPostContent(selectedPostKey);

    if (!postContent || postContent.trim() === "") {
      showStatus("Post content is empty. Please add content.", "warning");
      return;
    }

    console.log(`📋 Selected job post: ${selectedPostKey}`);
    console.log(`📋 Content length: ${postContent.length} characters`);
  }

  if (isProcessing) {
    showStatus("Processing is already in progress.", "warning");
    return;
  }
  // SAVE OPTIONS AND DISABLE UI
  saveCurrentOptions();
  toggleOptionsUI(true);

  isProcessing = true;
  startBtn.classList.add("hidden");
  stopBtn.classList.remove("hidden");
  stopBtn.disabled = false;
  stopBtn.querySelector(".btn-text").textContent = "Stop";
  progressInfo.classList.remove("hidden");

  if (isDryRun) {
    showStatus(
      "🚫 DRY RUN MODE - Posts will be prepared but not submitted",
      "warning"
    );
  } else {
    showStatus("Loading data file...", "info");
  }

  try {
    const fileUrl = chrome.runtime.getURL("Fb Content URLS.xlsx");
    const response = await fetch(fileUrl);
    if (!response.ok) throw new Error("Could not load 'Fb Content URLS.xlsx'.");

    const arrayBuffer = await response.arrayBuffer();
    workbook = XLSX.read(arrayBuffer, { type: "array" });

    // **NEW: Save workbook to storage for persistence**
    const wbout = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const base64Workbook = arrayBufferToBase64(wbout);
    await chrome.storage.local.set({
      savedWorkbook: base64Workbook,
      workbookTimestamp: Date.now(),
    });
    console.log("✅ Workbook saved to storage for persistence");

    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const originalData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
    updatedData = JSON.parse(JSON.stringify(originalData));
    const headers = updatedData[0] || [];

    const urlColIndex = headers.findIndex(
      (h) => h?.toString().toLowerCase().trim() === "url"
    );
    const groupLinkColIndex = headers.findIndex(
      (h) => h?.toString().toLowerCase().trim() === "group link"
    );
    let stateColIndex = headers.findIndex((h) =>
      h?.toString().toLowerCase().includes("post state")
    );
    if (runDeleteTask && stateColIndex === -1) {
      headers.push("Post State");
      stateColIndex = headers.length - 1;
    }
    let countColIndex = headers.findIndex((h) =>
      h?.toString().toLowerCase().includes("post count")
    );
    if (runDeleteTask && countColIndex === -1) {
      headers.push("Post Count");
      countColIndex = headers.length - 1;
    }
    let joinStatusColIndex = headers.findIndex(
      (h) => h?.toString().toLowerCase().trim() === "join status"
    );
    if (runJoinTask && joinStatusColIndex === -1) {
      const insertIndex =
        groupLinkColIndex !== -1 ? groupLinkColIndex + 1 : headers.length;
      headers.splice(insertIndex, 0, "Join Status");
      updatedData.forEach((row, i) => i > 0 && row.splice(insertIndex, 0, ""));
    }
    joinStatusColIndex = headers.findIndex(
      (h) => h?.toString().toLowerCase().trim() === "join status"
    );
    let postStatusColIndex = headers.findIndex(
      (h) => h?.toString().toLowerCase().trim() === "post status"
    );
    if (runPostTask && postStatusColIndex === -1) {
      const insertIndex =
        joinStatusColIndex !== -1 ? joinStatusColIndex + 1 : headers.length;
      headers.splice(insertIndex, 0, "Post Status");
      updatedData.forEach((row, i) => i > 0 && row.splice(insertIndex, 0, ""));
    }
    postStatusColIndex = headers.findIndex(
      (h) => h?.toString().toLowerCase().trim() === "post status"
    );

    const urlsForDeleteTask = [];
    const urlsForPostTask = [];
    for (let i = 1; i < updatedData.length; i++) {
      const row = updatedData[i] || [];
      if (
        runDeleteTask &&
        urlColIndex !== -1 &&
        row[urlColIndex]?.toString().includes("facebook.com")
      ) {
        urlsForDeleteTask.push({
          rowIndex: i,
          url: row[urlColIndex].toString(),
        });
      }
      if (
        (runJoinTask || runPostTask) &&
        groupLinkColIndex !== -1 &&
        row[groupLinkColIndex]?.toString().includes("facebook.com")
      ) {
        urlsForPostTask.push({
          rowIndex: i,
          groupLink: row[groupLinkColIndex].toString(),
        });
      }
    }

    if (runDeleteTask && urlsForDeleteTask.length === 0)
      throw new Error(
        "Delete task selected, but no valid URLs found in 'URL' column."
      );
    if ((runJoinTask || runPostTask) && urlsForPostTask.length === 0)
      throw new Error(
        "Join/Post task selected, but no valid URLs found in 'Group Link' column."
      );

    const taskSummary = `Tasks queued: ${urlsForDeleteTask.length} delete, ${
      urlsForPostTask.length
    } join/post. Batch: ${batchSize}, Cooldown: ${cooldownMinutes}m. ${
      isDryRun ? "🚫 DRY RUN MODE" : "Starting..."
    }`;
    showStatus(taskSummary, isDryRun ? "warning" : "info");

    console.log(`📤 Sending to background script:`);
    console.log(`   - isDryRun: ${isDryRun} (type: ${typeof isDryRun})`);
    console.log(`   - selectedPostKey: ${selectedPostKey}`);
    console.log(`   - batchSize: ${batchSize}`);
    console.log(`   - cooldownMinutes: ${cooldownMinutes}`);

    // Initialize statistics
    resetStatistics();
    statistics.totalRows = (runDeleteTask ? urlsForDeleteTask.length : 0) +
                          (runPostTask ? urlsForPostTask.length : 0);
    startElapsedTimer();
    statisticsPanel.classList.remove("hidden");
    saveStatistics();

    setupMessageListener();
    chrome.runtime.sendMessage({
      action: "startProcessing",
      data: {
        updatedData,
        runDeleteTask,
        runJoinTask,
        runPostTask,
        urlsForDeleteTask,
        urlsForPostTask,
        stateColIndex,
        countColIndex,
        joinStatusColIndex,
        postStatusColIndex,
        autoDeletePending: deletePendingCheckbox.checked,
        selectedPostKey: selectedPostKey,
        postContent: postContent, // NEW: Send custom content
        isDryRun: isDryRun,
        batchSize: batchSize,
        cooldownMinutes: cooldownMinutes,
        rangeSettings: rangeSettings, // NEW: Send range settings
      },
    });
  } catch (error) {
    showStatus(`Error: ${error.message}`, "error");
    console.error("Processing error:", error);
    cleanupProcessing();
  }
}

/**
 * NEW: Convert ArrayBuffer to Base64
 */
function arrayBufferToBase64(buffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

/**
 * ===================================================================
 * POST CONTENT EDITOR FUNCTIONALITY
 * ===================================================================
 */

// Default job post templates (moved from background.js)
const defaultJobPosts = {
  python: `🚀 We're Hiring: Python Dev (Intern) 🚀
We are looking for a passionate Python Dev (Intern) to join our team!
If you love coding and want hands-on experience, this is your chance!
.
🎓 Requirements:
- Basic knowledge of Python programming
- Familiarity with libraries like pandas, openpyxl, python-docx (plus point)
- Good communication & teamwork skills
.
🛠️ Responsibilities:
- ✅ Write and maintain Python scripts for automating tasks with Excel and Word documents
- ✅ Collaborate with the team to identify and implement automation solutions

📍 Location: Rampura, Dhaka (Office-based, no remote work)

🕘 Working Hours:
- 9:00 AM – 6:00 PM
- Weekly 5 days (Sunday to Thursday)
- Holidays: Friday & Saturday

💰 Salary: BDT 10,000 – 12,000 (Based on skills & experience)
.
💼 Perks & Benefits:
- 3-month paid internship
- Opportunity for a full-time role (based on performance)
- Supportive and Islamic work environment
.
✍️ To Apply:
👉 Apply Here: https://career.irdfoundation.com/jobs/2`,

  internFlutter: `🚀 We're Hiring: Flutter Developer (Fresher)🚀 
We are looking for a passionate Flutter Developer (Fresher) to join our team! If you love coding and want hands-on experience, this is your chance!
.
✅ What We're Looking For:
- Good at Flutter UI (personal or academic projects count!).
- Basic understanding of Clean Architecture.
- Familiarity with state management, specifically GetX.
.
📍 Location:
- Rampura, Dhaka (Office-based, no remote work)
.
🕘 Working Hours:
- 9:00 AM – 6:00 PM
- Weekly 5 days (Sunday to Thursday)
- Holidays: Friday & Saturday
💰 Salary: BDT 10,000 – 12,000 (Based on skills & experience)
.
💼 Perks & Benefits:
- 3-month paid internship
- Opportunity for a full-time role (based on performance)
- Supportive and Islamic work environment
.
✍️ To Apply:
👉 Apply Here: https://career.irdfoundation.com/jobs/4`,

  juniorFlutter: `🚀 We're Hiring: Jr. Flutter Developer 🚀

Are you a passionate Flutter developer ready to take the next step in your career? Join IRD Foundation, a growing organization working on impactful digital products, and help us build beautiful, high-performance cross-platform apps!
.
💡 What You'll Do:
✅ Develop and maintain mobile applications using Flutter for both iOS and Android
✅ Translate UI/UX designs into responsive and visually appealing code
✅ Collaborate with the team to define, design, and ship new features
✅ Write clean, maintainable code following best practices like Clean Architecture
.
🎓 Requirements:
✅ Good at Flutter UI
✅ Strong understanding of Clean Architecture
✅ Proficiency with GetX state management
✅ Good communication and teamwork skills
.
⭐ Nice to Have:
✨ Portfolio of personal projects on GitHub
✨ Familiarity with RESTful APIs and integrating third-party libraries
.
📍 Location:
Rampura, Dhaka (Office-based, no remote work)
.
🕘 Working Hours:
9:00 AM – 6:00 PM
Weekly 5 days (Sunday to Thursday)
Holidays: Friday & Saturday
.
💰 Salary:
BDT 25,000 – 35,000 (Based on skills & experience)
.
💼 Perks & Benefits:
✨ Full-time position
✨ Special performance bonus
✨ Supportive and Islamic work environment
.
📩 How to Apply:
Mail your CV to: hr.irdfoundation@gmail.com

Mail Subject: 'Jr. Flutter Developer Recruitment'
Please include your LinkedIn Profile, Facebook ID, and Mobile Number
.
🌐 Visit: www.irdfoundation.com`,

  juniorUiux: `🚀 We're Hiring: Jr. UI/UX Designer 🚀

Are you passionate about crafting beautiful and intuitive user experiences? IRD Foundation is looking for a creative Jr. UI/UX Designer to help us shape the look and feel of our innovative digital products!
.
💡 What You'll Do:
Design user-centric interfaces for our web and mobile applications.
.
🎓 Requirements:
✅ A strong portfolio showcasing your design skills (Dribbble/Behance is a must)
✅ Proficiency in Figma
.
⭐ Nice to Have:
Knowledge of Adobe Photoshop & Illustrator
Basic understanding of front-end development principles
.
📍 Location:
Remote (Work from home)
.
🕘 Working Hours:
8:45 AM – 6:00 PM
Weekly 5 days (Sunday to Thursday)
.
💰 Salary:
BDT 25,000 – 30,000 (Based on skills & experience)
.
💼 Perks & Benefits:
✨ Full-time position
✨ Special performance bonus
✨ Supportive and Islamic work environment
.
📩 How to Apply:
Apply Here: [https://career.irdfoundation.com/jobs/3](https://career.irdfoundation.com/jobs/3)`,
};

/**
 * Load custom post content from storage
 */
async function loadCustomPostContent() {
  const result = await chrome.storage.local.get(["customPostContent"]);
  if (result.customPostContent) {
    customPostContent = result.customPostContent;
    console.log("✅ Custom post content loaded from storage");
  }
}

/**
 * Save custom post content to storage
 */
async function saveCustomPostContent() {
  await chrome.storage.local.set({ customPostContent });
  showSaveIndicator();
  console.log("✅ Custom post content saved to storage");
}

/**
 * Get current post content (custom or default)
 */
function getCurrentPostContent(postKey) {
  return customPostContent[postKey] || defaultJobPosts[postKey] || "";
}

/**
 * Update character counter
 */
function updateCharCounter() {
  const length = postContentTextarea.value.length;
  charCounter.textContent = `${length} character${length !== 1 ? "s" : ""}`;
}

/**
 * Show save indicator briefly
 */
function showSaveIndicator() {
  saveIndicator.classList.remove("hidden");
  setTimeout(() => {
    saveIndicator.classList.add("hidden");
  }, 2000);
}

/**
 * Load content into editor when job type changes
 */
function loadContentIntoEditor() {
  const selectedPost = jobPostSelect.value;

  console.log(`📄 Loading content for job type: ${selectedPost}`);

  if (!selectedPost) {
    console.log("⚠️ No job type selected");
    postContentTextarea.value = "";
    updateCharCounter();
    return;
  }

  const content = getCurrentPostContent(selectedPost);
  console.log(`✅ Loaded ${content.length} characters for ${selectedPost}`);

  postContentTextarea.value = content;
  updateCharCounter();
}

/**
 * Reset content to default
 */
function resetToDefaultContent() {
  const selectedPost = jobPostSelect.value;
  if (!selectedPost) return;

  if (confirm("Reset to default content? Any custom changes will be lost.")) {
    // Remove custom content for this post type
    delete customPostContent[selectedPost];
    saveCustomPostContent();

    // Reload default content
    loadContentIntoEditor();

    showStatus("✅ Content reset to default", "success");
    setTimeout(() => {
      statusMessage.classList.add("hidden");
    }, 2000);
  }
}

/**
 * Toggle editor collapse/expand
 */
function toggleEditor() {
  isEditorCollapsed = !isEditorCollapsed;

  if (isEditorCollapsed) {
    editorBody.classList.add("collapsed");
    toggleIcon.textContent = "▶";
  } else {
    editorBody.classList.remove("collapsed");
    toggleIcon.textContent = "▼";
  }

  // Save state
  chrome.storage.local.set({ isEditorCollapsed });
}

/**
 * Restore editor collapsed state
 */
async function restoreEditorState() {
  const result = await chrome.storage.local.get(["isEditorCollapsed"]);
  if (result.isEditorCollapsed) {
    isEditorCollapsed = result.isEditorCollapsed;
    if (isEditorCollapsed) {
      editorBody.classList.add("collapsed");
      toggleIcon.textContent = "▶";
    }
  }
}

// Event Listeners for Editor
jobPostSelect.addEventListener("change", loadContentIntoEditor);

postContentTextarea.addEventListener("input", () => {
  updateCharCounter();

  // Auto-save after 1 second of no typing
  clearTimeout(window.contentSaveTimeout);
  window.contentSaveTimeout = setTimeout(() => {
    const selectedPost = jobPostSelect.value;
    if (selectedPost) {
      customPostContent[selectedPost] = postContentTextarea.value;
      saveCustomPostContent();
    }
  }, 1000);
});

resetContentBtn.addEventListener("click", resetToDefaultContent);
toggleEditorBtn.addEventListener("click", toggleEditor);

/**
 * ===================================================================
 * END POST CONTENT EDITOR FUNCTIONALITY
 * ===================================================================
 */

/**
 * NEW: Convert Base64 to ArrayBuffer
 */
function base64ToArrayBuffer(base64) {
  const binary_string = window.atob(base64);
  const len = binary_string.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary_string.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Restore countdown display from saved state
 */
function restoreCountdown(countdownState) {
  if (!countdownState || !countdownState.endTime) return;

  const now = Date.now();
  const endTime = countdownState.endTime;

  if (now >= endTime) {
    return;
  }

  const remainingMs = endTime - now;
  const remainingSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(remainingSeconds / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = remainingSeconds % 60;

  const timeString = `${hours.toString().padStart(2, "0")}:${minutes
    .toString()
    .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;

  progressText.textContent = `⏳ Cooldown after Batch ${countdownState.batchNumber}`;
  currentStatus.textContent = `Next batch in: ${timeString}`;
  currentStatus.style.background =
    "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)";
  currentStatus.style.animation = "countdownPulse 1s ease-in-out infinite";

  document.title = `⏳ ${timeString} - FB Auto Post`;

  const interval = setInterval(() => {
    const now = Date.now();
    if (now >= endTime) {
      clearInterval(interval);
      return;
    }

    const remainingMs = endTime - now;
    const remainingSeconds = Math.floor(remainingMs / 1000);
    const hours = Math.floor(remainingSeconds / 3600);
    const minutes = Math.floor((remainingSeconds % 3600) / 60);
    const seconds = remainingSeconds % 60;

    const timeString = `${hours.toString().padStart(2, "0")}:${minutes
      .toString()
      .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;

    currentStatus.textContent = `Next batch in: ${timeString}`;
    document.title = `⏳ ${timeString} - FB Auto Post`;
  }, 1000);

  window.countdownInterval = interval;
}

// Update progress bar
function updateProgressBar(current, total) {
  const percentage = total > 0 ? (current / total) * 100 : 0;
  if (progressBar) {
    progressBar.style.width = `${percentage}%`;
  }
  if (progressCounter) {
    progressCounter.textContent = `${current} / ${total} groups posted`;
  }
}

function setupMessageListener() {
  if (messageListener) {
    chrome.runtime.onMessage.removeListener(messageListener);
  }
  messageListener = (message, sender, sendResponse) => {
    if (message.action === "progressUpdate") {
      updateProgress(message.data);
    } else if (message.action === "processingComplete") {
      handleProcessingComplete(message.data);
    } else if (message.action === "countdownUpdate") {
      updateCountdown(message.data);
    }
    return true;
  };
  chrome.runtime.onMessage.addListener(messageListener);
}

function updateProgress(data) {
  progressText.textContent = `Processing URL ${data.current} of ${data.total}`;
  currentStatus.textContent = data.status;

  if (data.successCount !== undefined && data.totalPosts !== undefined) {
    updateProgressBar(data.successCount, data.totalPosts);
  }

  // Update statistics if provided
  if (data.statistics) {
    statistics.successCount = data.statistics.successCount || 0;
    statistics.failedCount = data.statistics.failedCount || 0;
    statistics.skippedCount = data.statistics.skippedCount || 0;
    statistics.deletedCount = data.statistics.deletedCount || 0;
    statistics.currentRow = data.current || 0;

    updateStatisticsDisplay();
    updateETA();
    saveStatistics();
  }
}

/**
 * Update countdown display
 */
function updateCountdown(data) {
  const { batchNumber, timeRemaining, remainingSeconds, totalSeconds } = data;

  progressText.textContent = `⏳ Cooldown after Batch ${batchNumber}`;
  currentStatus.textContent = `Next batch in: ${timeRemaining}`;
  currentStatus.style.background =
    "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)";
  currentStatus.style.animation = "countdownPulse 1s ease-in-out infinite";

  document.title = `⏳ ${timeRemaining} - FB Auto Post`;
}

/**
 * IMPROVED: Handle processing complete with guaranteed download
 */
async function handleProcessingComplete(data) {
  console.log("📥 Processing complete received:", data);

  updatedData = data.updatedData;
  progressInfo.classList.add("hidden");

  // Check if we have any data to save
  if (!updatedData || updatedData.length === 0) {
    showStatus("⚠️ No data available to save.", "warning");
    cleanupProcessing();
    return;
  }

  // **NEW: Restore workbook from storage if needed**
  if (!workbook) {
    console.log("📂 Workbook not in memory, restoring from storage...");
    const result = await chrome.storage.local.get(["savedWorkbook"]);
    if (result.savedWorkbook) {
      const arrayBuffer = base64ToArrayBuffer(result.savedWorkbook);
      workbook = XLSX.read(arrayBuffer, { type: "array" });
      console.log("✅ Workbook restored from storage");
    }
  }

  // Determine if it was a partial or complete save
  const wasPartial = data.wasPartial || false;
  const statusMsg = wasPartial
    ? "⚠️ Process stopped - saving partial progress..."
    : "✅ Process completed! Preparing download...";

  showStatus(statusMsg, wasPartial ? "warning" : "success");

  // Always attempt to download if we have data
  await autoSaveAndDownload(wasPartial);
  cleanupProcessing();
}

function cleanupProcessing() {
  isProcessing = false;
  stopBtn.classList.add("hidden");
  startBtn.classList.remove("hidden");
  startBtn.disabled = false;
  startBtn.querySelector(".btn-text").textContent = "Start Processing";

  toggleOptionsUI(false);

  if (messageListener) {
    chrome.runtime.onMessage.removeListener(messageListener);
    messageListener = null;
  }

  if (window.countdownInterval) {
    clearInterval(window.countdownInterval);
    window.countdownInterval = null;
  }

  document.title = "Facebook Auto Job Post";
}

/**
 * IMPROVED: Auto save and download with better error handling
 */
async function autoSaveAndDownload(isPartial = false) {
  try {
    console.log("💾 Starting save process...");

    // **NEW: Restore workbook from storage if not available**
    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
      console.log(
        "📂 Workbook not available, attempting to restore from storage..."
      );
      const result = await chrome.storage.local.get(["savedWorkbook"]);

      if (result.savedWorkbook) {
        const arrayBuffer = base64ToArrayBuffer(result.savedWorkbook);
        workbook = XLSX.read(arrayBuffer, { type: "array" });
        console.log("✅ Workbook restored from storage");
      } else {
        showStatus("❌ Cannot save: workbook data not found.", "error");
        return;
      }
    }

    if (!updatedData || updatedData.length === 0) {
      showStatus("⚠️ No data to save.", "warning");
      return;
    }

    console.log(`📊 Saving ${updatedData.length} rows...`);

    const newWorksheet = XLSX.utils.aoa_to_sheet(updatedData);
    const firstSheetName = workbook.SheetNames[0];
    workbook.Sheets[firstSheetName] = newWorksheet;
    const wbout = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    const blob = new Blob([wbout], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;

    // Different filename for partial saves
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, -5);
    a.download = isPartial
      ? `facebook_posts_partial_${timestamp}.xlsx`
      : `facebook_posts_complete_${timestamp}.xlsx`;

    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    const successMsg = isPartial
      ? "✅ Partial data downloaded successfully!"
      : "✅ Complete data downloaded successfully!";

    showStatus(successMsg, "success");
    console.log("✅ File downloaded successfully");

    // **NEW: Clean up storage after successful download**
    await chrome.storage.local.remove(["savedWorkbook", "workbookTimestamp"]);

    // Don't auto-close on partial saves
    if (!isPartial) {
      setTimeout(() => {
        // Only close if user hasn't started new processing
        if (!isProcessing) {
          window.close();
        }
      }, 3000);
    }
  } catch (error) {
    console.error("❌ Download error:", error);
    showStatus(`Download failed: ${error.message}`, "error");
  }
}

function showStatus(message, type) {
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${type}`;
  statusMessage.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", async () => {
  console.log("🔄 Popup loaded, initializing...");

  // Step 1: Load custom content and editor state first
  await loadCustomPostContent();
  await restoreEditorState();

  // Step 2: Restore all options (this sets checkbox states and dropdown value)
  await restoreOptions();

  // Step 2.5: Restore range settings and statistics
  await restoreRangeSettings();
  await restoreStatistics();

  // Step 3: NOW load the content into editor based on current selection
  // This happens AFTER restoreOptions so jobPostSelect.value is already set
  if (createPostCheckbox.checked) {
    console.log(
      `📝 Create Posts is checked, loading content for: ${jobPostSelect.value}`
    );
    loadContentIntoEditor(); // This will now use the correct jobPostSelect.value
  }

  // Step 4: Check for background processing state
  chrome.runtime.sendMessage(
    { action: "getProcessingState" },
    async (response) => {
      if (response?.state?.isActive) {
        console.log("♻️ Processing is active, restoring UI state...");
        isProcessing = true;
        toggleOptionsUI(true);
        startBtn.classList.add("hidden");
        stopBtn.classList.remove("hidden");
        progressInfo.classList.remove("hidden");
        statisticsPanel.classList.remove("hidden");
        showStatus("Processing resumed in background.", "info");
        setupMessageListener();

        // Restore elapsed timer
        if (statistics.startTime) {
          startElapsedTimer();
        }

        if (response.state.countdownState) {
          restoreCountdown(response.state.countdownState);
        }

        if (
          response.state.successCount !== undefined &&
          response.state.totalPosts !== undefined
        ) {
          updateProgressBar(
            response.state.successCount,
            response.state.totalPosts
          );
        }

        // Restore workbook from storage when resuming
        const result = await chrome.storage.local.get(["savedWorkbook"]);
        if (result.savedWorkbook) {
          const arrayBuffer = base64ToArrayBuffer(result.savedWorkbook);
          workbook = XLSX.read(arrayBuffer, { type: "array" });
          console.log("✅ Workbook restored for resumed session");
        }
      }
    }
  );

  console.log("✅ Popup initialization complete");
});
