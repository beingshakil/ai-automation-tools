/**
 * Processing Handlers
 * Handles batch task queue processing
 *
 * Tasks are processed sequentially from the batch queue.
 * Only when the queue is empty:
 * - Close the Facebook tab
 * - Signal BATCH_DONE
 */

import { delay } from '../../shared/utils/delay.js';
import { BATCH_TASK_TYPES } from '../../shared/constants.js';
import {
  startProcessing as setProcessingStarted,
  setProcessingActive,
  setCurrentIndex,
  incrementSuccess,
  incrementFailed,
  setCountdownState,
  setActiveTabId,
  getActiveTabId,
  setUpdatedData,
  getUpdatedData,
  isStopRequested,
  getStateSnapshot,
  resetProcessingState,
} from '../../features/processing/state.js';
import {
  broadcastProgress,
  broadcastComplete,
  broadcastStateChange,
} from '../../features/processing/progress.js';
import {
  popTaskQueue,
  peekTaskQueue,
} from '../../features/task-queue/queue.js';
import { formatSeconds } from '../../shared/utils/delay.js';

/**
 * Handle start processing request
 * Begins processing the batch task queue
 * @param {Object} message - Message with processing data
 * @returns {Object} Response
 */
export async function handleStartProcessing(message) {
  const data = message.data;

  // Initialize processing state
  setProcessingStarted(data);
  broadcastStateChange({ isStarted: true, isActive: true });

  // Start processing in background
  processBatchQueue().catch((error) => {
    console.error('Processing error:', error);
    setProcessingActive(false);
    broadcastComplete({ error: error.message });
  });

  return { status: 'started' };
}

/**
 * Main batch queue processor
 * Processes tasks sequentially until queue is empty
 */
async function processBatchQueue() {
  console.log('📋 Starting batch queue processing');

  // Process tasks until queue is empty or stopped
  while (!isStopRequested()) {
    // Peek at next task (don't pop yet - pop after completion)
    const task = await peekTaskQueue();

    if (!task) {
      console.log('📋 Batch queue is empty');
      break;
    }

    console.log(`📋 Processing task: ${task.type}`);
    broadcastProgress({
      status: `Processing: ${task.type}`,
      taskType: task.type,
    });

    let taskResult = { success: false };

    try {
      switch (task.type) {
        case BATCH_TASK_TYPES.PROCESS_GROUPS:
          taskResult = await processGroupsTask(task.data);
          break;

        case BATCH_TASK_TYPES.PROCESS_NEWSFEED:
          taskResult = await processNewsfeedTask(task.data);
          break;

        case BATCH_TASK_TYPES.DOWNLOAD_FILE:
          taskResult = await processDownloadTask();
          break;

        case BATCH_TASK_TYPES.NEWSFEED_BREAK:
          taskResult = await processNewsfeedBreakTask(task.data);
          break;

        default:
          console.warn(`Unknown task type: ${task.type}`);
          taskResult = { success: true }; // Skip unknown tasks
      }
    } catch (error) {
      console.error(`Task error (${task.type}):`, error);
      taskResult = { success: false, error: error.message };
    }

    // Pop the completed task from queue
    await popTaskQueue();
    console.log(`📋 Task ${task.type} completed: ${taskResult.success ? 'success' : 'failed'}`);

    // Small delay between tasks
    await delay(1000);
  }

  // All tasks complete or stopped
  await finishBatchProcessing();
}

/**
 * Process groups task
 * Processes N groups based on batch size
 */
async function processGroupsTask(taskData) {
  const {
    assignments,
    updatedData,
    isDryRun,
    batchSize,
    statusColIndex,
    assignedPostColIndex,
    timestampColIndex,
    enablePost,
    enableLike,
    enableComment,
    randomizeSequence,
    minLikes,
    maxLikes,
    minComments,
    maxComments,
  } = taskData;

  console.log(`🚀 Processing groups: ${assignments.length} groups, batch size: ${batchSize}`);

  // Get or create tab
  let tabId = await getOrCreateTab(assignments[0]?.groupLink || 'https://www.facebook.com');

  // Process assignments up to batch size
  const itemsToProcess = Math.min(batchSize, assignments.length);

  for (let i = 0; i < itemsToProcess; i++) {
    if (isStopRequested()) {
      console.log('⛔ Processing stopped by user');
      break;
    }

    setCurrentIndex(i);
    const assignment = assignments[i];

    // Build action sequence
    const actionSequence = buildActionSequence(enablePost, enableLike, enableComment, false, randomizeSequence);

    broadcastProgress({
      current: i + 1,
      total: itemsToProcess,
      status: `Processing group ${i + 1}/${itemsToProcess}: ${actionSequence.join(' → ')}...`,
      successCount: getStateSnapshot().successCount,
      failedCount: getStateSnapshot().failedCount,
    });

    try {
      const result = await processGroupActions(tabId, assignment, isDryRun, actionSequence, minLikes, maxLikes, minComments, maxComments);

      if (result.success) {
        incrementSuccess();
        if (updatedData) {
          updateRowStatus(updatedData, assignment.rowIndex, statusColIndex, assignedPostColIndex, timestampColIndex, isDryRun ? 'Dry Run' : 'Completed', assignment.assignedPostNumber);
        }
        console.log(`✅ Processed group ${i + 1}: ${result.actionsCompleted?.join(', ') || 'done'}`);
      } else {
        incrementFailed();
        if (updatedData) {
          updateRowStatus(updatedData, assignment.rowIndex, statusColIndex, assignedPostColIndex, timestampColIndex, 'Failed', assignment.assignedPostNumber);
        }
        console.error(`❌ Failed: ${result.error}`);
      }
    } catch (error) {
      console.error(`❌ Error:`, error);
      incrementFailed();
      if (updatedData) {
        updateRowStatus(updatedData, assignment.rowIndex, statusColIndex, assignedPostColIndex, timestampColIndex, 'Error', assignment.assignedPostNumber);
      }
    }

    await delay(2000);
  }

  // Store updated data for later download
  if (updatedData) {
    setUpdatedData(updatedData);
  }

  const state = getStateSnapshot();
  return { success: state.successCount > 0, successCount: state.successCount, failedCount: state.failedCount };
}

/**
 * Process newsfeed task
 * Like posts on newsfeed
 */
async function processNewsfeedTask(taskData) {
  const {
    isDryRun,
    enableLike,
    randomizeSequence,
    minLikes,
    maxLikes,
  } = taskData;

  console.log(`🚀 Processing newsfeed: liking posts`);

  // Get or create tab
  let tabId = await getOrCreateTab('https://www.facebook.com');

  // Build action sequence
  const actionSequence = buildActionSequence(false, enableLike, false, true, randomizeSequence);

  broadcastProgress({
    status: `Processing newsfeed: ${actionSequence.join(' → ')}...`,
    successCount: getStateSnapshot().successCount,
    failedCount: getStateSnapshot().failedCount,
  });

  const result = await processNewsfeedActions(tabId, isDryRun, actionSequence, minLikes, maxLikes);

  if (result.success) {
    incrementSuccess();
    console.log(`✅ Newsfeed processed: ${result.actionsCompleted?.join(', ') || 'done'}`);
  } else {
    incrementFailed();
    console.error(`❌ Newsfeed failed`);
  }

  return result;
}

/**
 * Process download task
 * Signals UI to download the updated Excel file
 */
async function processDownloadTask() {
  console.log(`📥 Processing download task`);

  broadcastProgress({
    status: 'Preparing file download...',
  });

  // The actual download happens in the UI
  // We just signal that it should happen
  const updatedData = getUpdatedData();

  broadcastStateChange({
    downloadRequested: true,
    updatedData,
  });

  // Give UI time to process download
  await delay(2000);

  return { success: true };
}

/**
 * Process newsfeed break task
 * Browse newsfeed for a specified duration
 */
async function processNewsfeedBreakTask(taskData) {
  const { durationMinutes = 2 } = taskData;

  console.log(`☕ Taking a ${durationMinutes} minute newsfeed break`);

  // Get or create tab and navigate to newsfeed
  await getOrCreateTab('https://www.facebook.com');

  const durationMs = durationMinutes * 60 * 1000;
  const endTime = Date.now() + durationMs;

  while (Date.now() < endTime) {
    if (isStopRequested()) {
      console.log('⛔ Break stopped by user');
      break;
    }

    const remaining = Math.max(0, endTime - Date.now());
    const seconds = Math.floor(remaining / 1000);

    broadcastProgress({
      status: `Newsfeed break: ${formatSeconds(seconds)} remaining`,
    });

    await delay(1000);
  }

  return { success: true };
}

/**
 * Finish batch processing
 * Close tab and signal BATCH_DONE
 */
async function finishBatchProcessing() {
  console.log('🏁 Finishing batch processing');

  setProcessingActive(false);
  setCountdownState(null);

  const state = getStateSnapshot();
  console.log(`📊 Final stats: ${state.successCount} success, ${state.failedCount} failed`);

  // Close the Facebook tab
  const tabId = getActiveTabId();
  if (tabId) {
    try {
      await chrome.tabs.remove(tabId);
      console.log('🔒 Closed Facebook tab');
    } catch (e) {
      console.log('Tab already closed');
    }
    setActiveTabId(null);
  }

  // Broadcast completion with BATCH_DONE signal
  broadcastComplete({
    updatedData: getUpdatedData(),
    successCount: state.successCount,
    failedCount: state.failedCount,
    wasPartial: isStopRequested(),
    batchDone: true, // Signal for AHK
  });

  // Reset state for next batch
  resetProcessingState();
}

/**
 * Get or create a Facebook tab
 */
async function getOrCreateTab(url) {
  let tabId = getActiveTabId();

  // Validate that the tab still exists
  if (tabId) {
    try {
      await chrome.tabs.get(tabId);
    } catch (e) {
      console.log('⚠️ Stored tab no longer exists, will create new one');
      tabId = null;
      setActiveTabId(null);
    }
  }

  if (!tabId) {
    const tab = await chrome.tabs.create({ url, active: true });
    tabId = tab.id;
    setActiveTabId(tabId);
    await waitForTabLoad(tabId);
  }

  return tabId;
}

/**
 * Build action sequence based on settings
 */
function buildActionSequence(enablePost, enableLike, enableComment, isNewsfeed, randomize) {
  const actions = [];

  if (isNewsfeed) {
    if (enableLike) actions.push('like');
  } else {
    if (enablePost) actions.push('post');
    if (enableLike) actions.push('like');
    if (enableComment) actions.push('comment');
  }

  if (randomize && actions.length > 1) {
    for (let i = actions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [actions[i], actions[j]] = [actions[j], actions[i]];
    }
  }

  return actions;
}

/**
 * Process group actions
 */
async function processGroupActions(tabId, assignment, isDryRun, actionSequence, minLikes, maxLikes, minComments, maxComments) {
  const { groupLink, postContent, mediaPath, comment } = assignment;
  const actionsCompleted = [];

  // Get current tab URL to avoid redundant navigation
  const tab = await chrome.tabs.get(tabId);
  const currentUrl = tab.url || '';

  // Extract group identifier from URLs for comparison
  // Facebook group URLs: /groups/groupid or /groups/groupname
  const getGroupPath = (url) => {
    try {
      const urlObj = new URL(url);
      return urlObj.pathname.split('?')[0]; // Remove query params
    } catch {
      return '';
    }
  };

  const targetPath = getGroupPath(groupLink);
  const currentPath = getGroupPath(currentUrl);

  // Only navigate if not already on the target group
  if (currentPath !== targetPath) {
    await chrome.tabs.update(tabId, { url: groupLink });
    await waitForTabLoad(tabId);
    await delay(2000);
  } else {
    console.log('📍 Already on target group, skipping navigation');
    await delay(500); // Small delay for stability
  }

  for (const action of actionSequence) {
    if (isStopRequested()) break;

    switch (action) {
      case 'post':
        if (postContent) {
          const postResult = await executePostAction(tabId, postContent, mediaPath, isDryRun);
          if (postResult.success) actionsCompleted.push('post');
        }
        break;

      case 'like':
        const likeCount = Math.floor(Math.random() * (maxLikes - minLikes + 1)) + minLikes;
        if (likeCount > 0) {
          const likeResult = await executeLikeAction(tabId, likeCount, isDryRun, false);
          if (likeResult.success) actionsCompleted.push(`like(${likeResult.count})`);
        }
        break;

      case 'comment':
        if (comment) {
          const commentCount = Math.floor(Math.random() * (maxComments - minComments + 1)) + minComments;
          if (commentCount > 0) {
            const commentResult = await executeCommentAction(tabId, comment, commentCount, isDryRun);
            if (commentResult.success) actionsCompleted.push(`comment(${commentResult.count})`);
          }
        }
        break;
    }

    // Wait between actions to ensure previous action is fully complete
    // Especially important after post action to ensure modal is closed
    await delay(3000);
    console.log(`⏱️ Action "${action}" completed, waiting before next action...`);
  }

  return { success: actionsCompleted.length > 0, actionsCompleted };
}

/**
 * Process newsfeed actions (only liking supported)
 */
async function processNewsfeedActions(tabId, isDryRun, actionSequence, minLikes, maxLikes) {
  const actionsCompleted = [];

  // Navigate to newsfeed
  await chrome.tabs.update(tabId, { url: 'https://www.facebook.com' });
  await waitForTabLoad(tabId);
  await delay(2000);

  for (const action of actionSequence) {
    if (isStopRequested()) break;

    if (action === 'like') {
      const likeCount = Math.floor(Math.random() * (maxLikes - minLikes + 1)) + minLikes;
      if (likeCount > 0) {
        const likeResult = await executeLikeAction(tabId, likeCount, isDryRun, true);
        if (likeResult.success) actionsCompleted.push(`like(${likeResult.count})`);
      }
    }

    await delay(1000);
  }

  return { success: actionsCompleted.length > 0, actionsCompleted };
}

/**
 * Execute post action
 */
async function executePostAction(tabId, content, mediaPath, isDryRun) {
  try {
    // Open the composer
    const composerResult = await chrome.tabs.sendMessage(tabId, { action: 'createPost' });

    if (!composerResult?.success) {
      console.error('❌ Failed to open composer:', composerResult?.message);
      return { success: false, error: 'Failed to open composer' };
    }

    // Wait for dialog to fully render (Facebook can be slow)
    await delay(3000);

    // Now paste content
    const result = await chrome.tabs.sendMessage(tabId, {
      action: 'pasteContent',
      content,
      mediaPath,
      isDryRun,
    });

    if (!result?.success) {
      console.error('❌ Failed to paste content:', result?.message);
    }

    return { success: result?.success || false };
  } catch (error) {
    console.error('Post action error:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Execute like action
 */
async function executeLikeAction(tabId, count, isDryRun, isNewsfeed) {
  try {
    const result = await chrome.tabs.sendMessage(tabId, {
      action: 'likePosts',
      count,
      isDryRun,
      isNewsfeed,
    });

    return { success: result?.success || false, count: result?.likedCount || 0 };
  } catch (error) {
    console.error('Like action error:', error);
    return { success: false, count: 0 };
  }
}

/**
 * Execute comment action
 */
async function executeCommentAction(tabId, comment, count, isDryRun) {
  try {
    const result = await chrome.tabs.sendMessage(tabId, {
      action: 'commentOnPosts',
      comment,
      count,
      isDryRun,
    });

    return { success: result?.success || false, count: result?.commentedCount || 0 };
  } catch (error) {
    console.error('Comment action error:', error);
    return { success: false, count: 0 };
  }
}

/**
 * Update row status in data
 */
function updateRowStatus(data, rowIndex, statusColIndex, assignedPostColIndex, timestampColIndex, status, assignedPost) {
  if (data && data[rowIndex]) {
    if (statusColIndex !== undefined) data[rowIndex][statusColIndex] = status;
    if (assignedPostColIndex !== undefined) data[rowIndex][assignedPostColIndex] = assignedPost;
    if (timestampColIndex !== undefined) data[rowIndex][timestampColIndex] = new Date().toLocaleString();
  }
}

/**
 * Wait for tab to finish loading
 */
function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);

    // Timeout after 30 seconds
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 30000);
  });
}
