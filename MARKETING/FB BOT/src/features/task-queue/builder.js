/**
 * Batch Task Queue Builder
 * Builds the task queue for a batch based on enabled modes and settings
 *
 * A batch contains multiple tasks that are processed sequentially:
 * - process_groups: Process N groups (post/like/comment)
 * - process_newsfeed: Like posts on newsfeed
 * - download_file: Download updated Excel file
 * - newsfeed_break: Browse newsfeed as a break
 */

import { MODES, BATCH_TASK_TYPES } from '../../shared/constants.js';

/**
 * Build a batch task queue based on enabled actions
 * @param {Object} options - Build options
 * @param {boolean} options.groupHasActions - Whether group mode has enabled actions
 * @param {boolean} options.newsfeedHasActions - Whether newsfeed mode has enabled actions
 * @param {boolean} options.randomize - Whether to randomize the order
 * @param {boolean} options.includeDownload - Whether to include file download task
 * @param {boolean} options.includeNewsfeedBreak - Whether to include newsfeed break
 * @param {Object} options.groupData - Group processing data (assignments, settings)
 * @param {Object} options.newsfeedData - Newsfeed processing data (settings)
 * @returns {Object[]} Array of task objects { type, data }
 */
export function buildBatchTaskQueue(options) {
  const {
    groupHasActions = false,
    newsfeedHasActions = false,
    randomize = false,
    includeDownload = true,
    includeNewsfeedBreak = false,
    groupData = null,
    newsfeedData = null,
  } = options;

  console.log(`📋 [BatchBuilder] Building queue: group=${groupHasActions}, newsfeed=${newsfeedHasActions}, download=${includeDownload}`);

  const queue = [];

  // Add group processing task
  if (groupHasActions && groupData) {
    queue.push({
      type: BATCH_TASK_TYPES.PROCESS_GROUPS,
      data: groupData,
    });
  }

  // Add newsfeed processing task (liking)
  if (newsfeedHasActions && newsfeedData) {
    queue.push({
      type: BATCH_TASK_TYPES.PROCESS_NEWSFEED,
      data: newsfeedData,
    });
  }

  // Randomize order if enabled and multiple processing tasks
  const processingTasks = queue.filter(t =>
    t.type === BATCH_TASK_TYPES.PROCESS_GROUPS || t.type === BATCH_TASK_TYPES.PROCESS_NEWSFEED
  );
  if (randomize && processingTasks.length > 1 && Math.random() < 0.5) {
    console.log(`📋 [BatchBuilder] Randomizing processing task order`);
    // Reverse the processing tasks order
    const processingIndexes = [];
    queue.forEach((t, i) => {
      if (t.type === BATCH_TASK_TYPES.PROCESS_GROUPS || t.type === BATCH_TASK_TYPES.PROCESS_NEWSFEED) {
        processingIndexes.push(i);
      }
    });
    if (processingIndexes.length === 2) {
      [queue[processingIndexes[0]], queue[processingIndexes[1]]] = [queue[processingIndexes[1]], queue[processingIndexes[0]]];
    }
  }

  // Add newsfeed break if enabled (after processing)
  if (includeNewsfeedBreak) {
    queue.push({
      type: BATCH_TASK_TYPES.NEWSFEED_BREAK,
      data: { durationMinutes: 2 },
    });
  }

  // Add download task at the end if enabled
  if (includeDownload && groupHasActions) {
    queue.push({
      type: BATCH_TASK_TYPES.DOWNLOAD_FILE,
      data: {},
    });
  }

  console.log(`📋 [BatchBuilder] Result: ${queue.map(t => t.type).join(' → ')}`);
  return queue;
}

/**
 * Build a task queue for the old format (backward compatibility)
 * @param {boolean} groupHasActions - Whether group mode has enabled actions
 * @param {boolean} newsfeedHasActions - Whether newsfeed mode has enabled actions
 * @param {boolean} randomize - Whether to randomize the order
 * @returns {string[]} Array of task names ('group', 'newsfeed')
 * @deprecated Use buildBatchTaskQueue instead
 */
export function buildTaskQueue(groupHasActions, newsfeedHasActions, randomize = false) {
  console.log(`📋 [Queue] BUILD (legacy): groupHasActions=${groupHasActions}, newsfeedHasActions=${newsfeedHasActions}, randomize=${randomize}`);

  const queue = [];

  if (groupHasActions) {
    queue.push(MODES.GROUP);
  }

  if (newsfeedHasActions) {
    queue.push(MODES.NEWSFEED);
  }

  // Randomize order if enabled and both modes have actions
  if (randomize && queue.length > 1 && Math.random() < 0.5) {
    console.log(`📋 [Queue] BUILD (legacy): Randomizing order (reversing)`);
    queue.reverse();
  }

  console.log(`📋 [Queue] BUILD (legacy): Result = [${queue.join(', ')}]`);
  return queue;
}

/**
 * Determine if a mode has any enabled actions
 * @param {Object} settings - Mode settings object
 * @param {string} mode - 'group' or 'newsfeed'
 * @returns {boolean} True if mode has enabled actions
 */
export function modeHasActions(settings, mode) {
  if (mode === MODES.GROUP) {
    return settings.enablePost || settings.enableLike || settings.enableComment;
  }
  // Newsfeed mode - only supports liking
  return settings.enableLike;
}

/**
 * Build action sequence for a mode
 * @param {Object} settings - Mode settings object
 * @param {string} mode - 'group' or 'newsfeed'
 * @param {boolean} randomize - Whether to randomize the order
 * @returns {string[]} Array of action names
 */
export function buildActionSequence(settings, mode, randomize = false) {
  const actions = [];

  if (mode === MODES.GROUP) {
    if (settings.enablePost) actions.push('post');
    if (settings.enableLike) actions.push('like');
    if (settings.enableComment) actions.push('comment');
  } else {
    // Newsfeed mode - only supports liking
    if (settings.enableLike) actions.push('like');
  }

  // Randomize if enabled
  if (randomize && actions.length > 1) {
    shuffleArray(actions);
  }

  return actions;
}

/**
 * Shuffle an array in place (Fisher-Yates algorithm)
 * @param {Array} array - Array to shuffle
 */
function shuffleArray(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}
