// Object to hold all possible job post contents
const jobPosts = {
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
  juniorFlutter: `🚀 We’re Hiring: Jr. Flutter Developer 🚀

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

Mail Subject: ‘Jr. Flutter Developer Recruitment’
Please include your LinkedIn Profile, Facebook ID, and Mobile Number
.
🌐 Visit: www.irdfoundation.com`,
  juniorUiux: `🚀 We’re Hiring: Jr. UI/UX Designer 🚀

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

let isProcessing = false;
let processingState = {
  isActive: false,
  currentIndex: 0,
  totalUrls: 0,
  updatedData: null,
  stopRequested: false,
  countdownState: null, // Store countdown state
  successCount: 0,
  totalPosts: 0,
  statistics: {
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    deletedCount: 0
  }
};

chrome.runtime.onInstalled.addListener(() => {
  console.log("Facebook Post Status Checker installed successfully");
});

// Listen for messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "startProcessing") {
    startBackgroundProcessing(message.data);
    sendResponse({ status: "started" });
  } else if (message.action === "stopProcessing") {
    processingState.stopRequested = true;
    sendResponse({ status: "stopping" });
  } else if (message.action === "getProcessingState") {
    sendResponse({ state: processingState });
  } else if (message.action === "getImageDataURL") {
    const imageUrl = chrome.runtime.getURL(message.path);
    fetch(imageUrl)
      .then((response) => response.blob())
      .then((blob) => {
        const reader = new FileReader();
        reader.onloadend = () => sendResponse({ dataURL: reader.result });
        reader.readAsDataURL(blob);
      })
      .catch((error) => sendResponse({ error: error.message }));
    return true; // Indicates an asynchronous response
  }
  return true;
});

async function startBackgroundProcessing(data) {
  processingState.isActive = true;
  processingState.stopRequested = false;
  processingState.updatedData = data.updatedData;

  const {
    runDeleteTask,
    runJoinTask,
    runPostTask,
    urlsForDeleteTask,
    urlsForPostTask,
    stateColIndex,
    joinStatusColIndex,
    postStatusColIndex,
    selectedPostKey,
    postContent, // Receive from popup instead of using jobPosts
    isDryRun,
    batchSize,
    cooldownMinutes,
    rangeSettings, // NEW: Receive range settings
  } = data;

  // Apply range filtering if rangeSettings is provided
  let filteredDeleteUrls = urlsForDeleteTask;
  let filteredPostUrls = urlsForPostTask;

  if (rangeSettings) {
    // Filter delete task URLs based on row range (Group Link column)
    if (runDeleteTask) {
      filteredDeleteUrls = urlsForDeleteTask.filter(item => {
        const rowNum = item.rowIndex + 1; // Convert 0-based index to 1-based row number
        return rowNum >= rangeSettings.deleteFrom && rowNum <= rangeSettings.deleteTo;
      });
      console.log(`🔍 Delete task filtered: ${filteredDeleteUrls.length}/${urlsForDeleteTask.length} rows (${rangeSettings.deleteFrom}-${rangeSettings.deleteTo})`);
    }

    // Filter post task URLs based on row range (URL column)
    if (runPostTask || runJoinTask) {
      filteredPostUrls = urlsForPostTask.filter(item => {
        const rowNum = item.rowIndex + 1; // Convert 0-based index to 1-based row number
        return rowNum >= rangeSettings.urlPostFrom && rowNum <= rangeSettings.urlPostTo;
      });
      console.log(`🔍 Post task filtered: ${filteredPostUrls.length}/${urlsForPostTask.length} rows (${rangeSettings.urlPostFrom}-${rangeSettings.urlPostTo})`);
    }
  }

  // INITIALIZE POST TRACKING AND STATISTICS
  processingState.successCount = 0;
  processingState.totalPosts = runPostTask ? filteredPostUrls.length : 0;
  processingState.statistics = {
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    deletedCount: 0
  };

  // --- TASK 1: DELETE PENDING POSTS ---
  if (runDeleteTask) {
    let deleteTabId = null;
    try {
      // Create ONE tab for all delete operations (more efficient than creating/closing for each URL)
      console.log("📂 Creating tab for delete operations...");
      const deleteTab = await chrome.tabs.create({ url: "about:blank", active: false });
      deleteTabId = deleteTab.id;
      console.log(`✅ Delete tab created: ${deleteTabId}`);

      // Process each URL in the same tab using filtered array
      for (let i = 0; i < filteredDeleteUrls.length; i++) {
        if (processingState.stopRequested) break;
        const { rowIndex, url } = filteredDeleteUrls[i];
        broadcastProgress({
          current: i + 1,
          total: filteredDeleteUrls.length,
          status: `Task 1: Deleting post ${i + 1}/${filteredDeleteUrls.length}...`,
          statistics: processingState.statistics
        });
        try {
          const result = await deleteFirstPendingPost(deleteTabId, url);
          processingState.updatedData[rowIndex][stateColIndex] = result.status;

          // Update statistics
          if (result.status === "Deleted") {
            processingState.statistics.deletedCount++;
          } else if (result.status === "Skipped") {
            processingState.statistics.skippedCount++;
          } else {
            processingState.statistics.failedCount++;
          }
        } catch (error) {
          console.error(`Error processing URL ${url}:`, error);
          processingState.updatedData[rowIndex][stateColIndex] = "Error";
          processingState.statistics.failedCount++;
        }
        await delay(2000);
      }
    } catch (error) {
      console.error("Error in delete task:", error);
    } finally {
      // Close the delete tab after all operations are complete
      if (deleteTabId) {
        try {
          console.log(`🗑️ Closing delete tab: ${deleteTabId}`);
          await chrome.tabs.remove(deleteTabId);
        } catch (e) {
          console.error("Error closing delete tab:", e);
        }
      }
    }
  }

  // --- TASK 2: JOIN GROUPS ---
  if (runJoinTask && !processingState.stopRequested) {
    for (let i = 0; i < filteredPostUrls.length; i++) {
      if (processingState.stopRequested) break;
      const { rowIndex, groupLink } = filteredPostUrls[i];
      broadcastProgress({
        current: i + 1,
        total: filteredPostUrls.length,
        status: "Task 2: Checking membership...",
        statistics: processingState.statistics
      });
      try {
        const result = await joinGroupAndReport(groupLink);
        processingState.updatedData[rowIndex][joinStatusColIndex] =
          result.status === "joined" ? "Joined" : "Already a Member";
      } catch (error) {
        console.error(`Error joining group ${groupLink}:`, error);
        processingState.updatedData[rowIndex][joinStatusColIndex] = "Error";
      }
      await delay(2000);
    }
  }

  // --- TASK 3: INITIATE POSTS (WITH CONFIGURABLE BATCHING & COOLDOWN) ---
  if (runPostTask && !processingState.stopRequested && postContent) {
    const BATCH_SIZE = batchSize || 5;
    const COOLDOWN_MS = (cooldownMinutes || 60) * 60 * 1000;

    for (let i = 0; i < filteredPostUrls.length; i++) {
      if (processingState.stopRequested) break;

      const { rowIndex, groupLink } = filteredPostUrls[i];

      // NEW: Check membership status only if Join task was run
      let shouldPost = true;
      let skipReason = "";

      if (runJoinTask) {
        const joinStatus =
          processingState.updatedData[rowIndex][joinStatusColIndex];
        if (joinStatus === "Already a Member") {
          shouldPost = true;
        } else if (joinStatus === "Joined") {
          shouldPost = false;
          skipReason = "Newly Joined (needs approval)";
        } else if (joinStatus === "Error") {
          shouldPost = false;
          skipReason = "Join Error";
        } else {
          shouldPost = false;
          skipReason = "Not a Member";
        }
      } else {
        // If join task was NOT run, assume already a member and try posting
        shouldPost = true;
        console.log(
          `ℹ️ Join task not run - assuming membership for ${groupLink}`
        );
      }

      if (shouldPost) {
        const currentBatchNumber = Math.floor(i / BATCH_SIZE) + 1;
        const positionInBatch = (i % BATCH_SIZE) + 1;

        broadcastProgress({
          current: i + 1,
          total: filteredPostUrls.length,
          status: `Task 3: Posting (Batch ${currentBatchNumber}, ${positionInBatch}/${BATCH_SIZE})...`,
          statistics: processingState.statistics
        });

        try {
          const postResult = await createPostInGroup(
            groupLink,
            postContent,
            isDryRun
          );

          if (postResult.success) {
            processingState.updatedData[rowIndex][postStatusColIndex] = isDryRun
              ? "Posted (Dry Run)"
              : "Posted";
            processingState.successCount++;
            processingState.statistics.successCount++;
          } else if (postResult.skipped) {
            processingState.updatedData[rowIndex][postStatusColIndex] =
              postResult.message || "Skipped";
            processingState.statistics.skippedCount++;
          } else {
            processingState.updatedData[rowIndex][postStatusColIndex] =
              "Post Failed";
            processingState.statistics.failedCount++;
          }
        } catch (error) {
          console.error(`Error creating post in group ${groupLink}:`, error);
          processingState.updatedData[rowIndex][postStatusColIndex] =
            "Post Error";
          processingState.statistics.failedCount++;
        }

        await delay(2000);

        const isEndOfBatch = (i + 1) % BATCH_SIZE === 0;
        const hasMorePosts = i + 1 < filteredPostUrls.length;

        if (isEndOfBatch && hasMorePosts) {
          console.log(
            `✅ Batch ${currentBatchNumber} completed. Starting ${cooldownMinutes}-minute cooldown...`
          );

          const countdownSuccess = await countdownDelay(
            COOLDOWN_MS,
            currentBatchNumber
          );

          if (!countdownSuccess) {
            console.log("⛔ Cooldown interrupted by stop request");
            break;
          }

          console.log(`✅ Cooldown complete. Resuming posting...`);
          processingState.countdownState = null; // Clear countdown state
        }
      } else {
        // Post was skipped
        processingState.updatedData[rowIndex][
          postStatusColIndex
        ] = `Skipped (${skipReason})`;
        processingState.statistics.skippedCount++;
        console.log(`⏭️ Skipped ${groupLink}: ${skipReason}`);
      }
    }
  }

  processingState.isActive = false;
  processingState.countdownState = null; // Clear countdown state on completion

  // FINAL PROGRESS UPDATE
  if (runPostTask) {
    broadcastProgress({
      current: processingState.totalPosts,
      total: processingState.totalPosts,
      status: `✅ Completed: ${processingState.successCount}/${processingState.totalPosts} posts successful`,
    });
  }

  broadcastComplete({ updatedData: processingState.updatedData });
}

/**
 * Navigate to URL and delete the first post on the page
 * @param {number} tabId - ID of the tab to use (stays open between operations)
 * @param {string} url - Direct URL to navigate to
 * @returns {Promise<{status: string}>} - Returns "Deleted", "Delete Failed", or "No Posts"
 */
async function deleteFirstPendingPost(tabId, url) {
  return new Promise(async (resolve, reject) => {
    try {
      console.log(`🔗 Navigating tab ${tabId} to: ${url}`);

      // Navigate the existing tab to the URL
      await chrome.tabs.update(tabId, { url: url, active: false });

      // Wait for page to load
      await waitForTabLoad(tabId);
      await delay(3000);

      console.log(`✅ Navigation complete, attempting to delete first post...`);

      // Send message to content script to delete the first post (index 0)
      try {
        const deleteResult = await chrome.tabs.sendMessage(tabId, {
          action: "deletePost",
          postIndex: 0
        });

        console.log(`Delete result:`, deleteResult);

        if (deleteResult && deleteResult.success) {
          console.log(`✅ Post deleted successfully`);
          resolve({ status: "Deleted" });
        } else if (deleteResult && deleteResult.skipped) {
          console.log(`⏭️ Skipped: ${deleteResult?.message || 'No container found'}`);
          resolve({ status: "Skipped" });
        } else {
          console.log(`⚠️ Delete failed: ${deleteResult?.message || 'Unknown error'}`);
          resolve({ status: "Delete Failed" });
        }
      } catch (messageError) {
        console.error(`❌ Error sending delete message:`, messageError);
        resolve({ status: "Skipped" });
      }

    } catch (error) {
      console.error(`❌ Error in delete operation:`, error);
      reject(error);
    }
  });
}

function broadcastProgress(data) {
  // ADD SUCCESS COUNT TO BROADCAST
  const enrichedData = {
    ...data,
    successCount: processingState.successCount,
    totalPosts: processingState.totalPosts,
  };
  chrome.runtime
    .sendMessage({ action: "progressUpdate", data: enrichedData })
    .catch(() => {});
}

function broadcastComplete(data) {
  // **NEW: Add flag to indicate if this was a partial save (stopped mid-process)**
  const completeData = {
    ...data,
    wasPartial: processingState.stopRequested,
  };

  chrome.runtime
    .sendMessage({ action: "processingComplete", data: completeData })
    .catch(() => {});
}

function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    const listener = (id, info) => {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 30000);
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function joinGroupAndReport(url) {
  let tabId = null;
  try {
    const tab = await chrome.tabs.create({ url, active: false });
    tabId = tab.id;
    await waitForTabLoad(tabId);
    await delay(2500);
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const joinButton = document.querySelector(
          '[aria-label="Join Group"][role="button"]'
        );
        if (joinButton && joinButton.offsetParent !== null) {
          joinButton.click();
          return { status: "joined" };
        }
        return { status: "already_member" };
      },
    });
    if (tabId) await chrome.tabs.remove(tabId);
    return result.result;
  } catch (error) {
    if (tabId)
      try {
        await chrome.tabs.remove(tabId);
      } catch (e) {}
    throw error;
  }
}

// MODIFIED: This function now accepts the post content and dry run flag as arguments
async function createPostInGroup(url, postContent, isDryRun) {
  let tabId = null;
  try {
    // ADDED: Explicit logging and validation
    console.log(`🔍 Creating post in group: ${url}`);
    console.log(
      `📋 Dry Run Mode: ${isDryRun === true ? "ENABLED" : "DISABLED"}`
    );
    console.log(`📋 isDryRun value:`, isDryRun, typeof isDryRun);

    const tab = await chrome.tabs.create({ url, active: true });
    tabId = tab.id;
    await waitForTabLoad(tabId);
    await delay(3000);

    const clickResult = await chrome.tabs.sendMessage(tabId, {
      action: "createPost",
    });
    if (!clickResult || !clickResult.success) {
      if (tabId) await chrome.tabs.remove(tabId);
      const isSkipped = clickResult && clickResult.skipped;
      return {
        success: false,
        message: isSkipped ? clickResult.message : "Composer could not be opened.",
        skipped: isSkipped
      };
    }
    await delay(3000);

    // FIXED: Ensure isDryRun is explicitly a boolean
    const pasteResult = await chrome.tabs.sendMessage(tabId, {
      action: "pasteContent",
      content: postContent,
      isDryRun: isDryRun === true, // Explicitly convert to boolean
    });

    // MODIFIED: Keep tab open longer in dry run mode
    if (isDryRun === true) {
      await delay(10000); // Keep tab open longer to see the result
    } else {
      await delay(5000);
    }

    if (tabId) await chrome.tabs.remove(tabId);
    return pasteResult || { success: false };
  } catch (error) {
    console.error(`Error in createPostInGroup for ${url}:`, error);
    if (tabId)
      try {
        await chrome.tabs.remove(tabId);
      } catch (e) {}
    throw error;
  }
}

/**
 * Countdown delay with real-time updates
 * @param {number} totalMs - Total milliseconds to wait
 * @param {number} batchNumber - Current batch number for display
 * @returns {Promise<boolean>} - true if completed, false if stopped
 */
async function countdownDelay(totalMs, batchNumber) {
  const startTime = Date.now();
  const endTime = startTime + totalMs;

  // STORE COUNTDOWN STATE
  processingState.countdownState = {
    batchNumber: batchNumber,
    endTime: endTime,
    totalMs: totalMs,
  };

  while (Date.now() < endTime) {
    if (processingState.stopRequested) {
      processingState.countdownState = null;
      return false;
    }

    const remainingMs = endTime - Date.now();
    const remainingSeconds = Math.floor(remainingMs / 1000);
    const hours = Math.floor(remainingSeconds / 3600);
    const minutes = Math.floor((remainingSeconds % 3600) / 60);
    const seconds = remainingSeconds % 60;

    const timeString = `${hours.toString().padStart(2, "0")}:${minutes
      .toString()
      .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;

    broadcastCountdown({
      batchNumber: batchNumber,
      timeRemaining: timeString,
      totalSeconds: Math.floor(totalMs / 1000),
      remainingSeconds: remainingSeconds,
      endTime: endTime, // NEW: Include endTime
    });

    await delay(1000);
  }

  processingState.countdownState = null; // Clear countdown state
  return true;
}

/**
 * Broadcast countdown updates to popup
 */
function broadcastCountdown(data) {
  chrome.runtime
    .sendMessage({
      action: "countdownUpdate",
      data,
    })
    .catch(() => {});
}
