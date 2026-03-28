/**
 * Batch Task Queue
 * Manages the queue of tasks within a single batch
 *
 * Each task is an object: { type: string, data?: object }
 * The batch is complete only when the queue is empty
 */

import { STORAGE_KEYS } from '../../shared/constants.js';
import { getFromStorage, saveToStorage, removeFromStorage } from '../../shared/storage.js';

/**
 * Get the current batch task queue
 * @returns {Promise<Object[]>} Array of task objects { type, data? }
 */
export async function getTaskQueue() {
  const queue = await getFromStorage(STORAGE_KEYS.TASK_QUEUE, []);
  console.log(`📋 [BatchQueue] GET: ${queue.length} task(s)`);
  if (queue.length > 0) {
    console.log(`📋 [BatchQueue] Tasks:`, queue.map(t => t.type).join(' → '));
  }
  return queue;
}

/**
 * Save the batch task queue
 * @param {Object[]} queue - Array of task objects
 * @returns {Promise<void>}
 */
export async function saveTaskQueue(queue) {
  console.log(`📋 [BatchQueue] SAVE: ${queue.length} task(s)`);
  await saveToStorage(STORAGE_KEYS.TASK_QUEUE, queue);
}

/**
 * Clear the batch task queue
 * @returns {Promise<void>}
 */
export async function clearTaskQueue() {
  console.log(`📋 [BatchQueue] CLEAR: Removing all tasks`);
  await removeFromStorage(STORAGE_KEYS.TASK_QUEUE);
}

/**
 * Pop the first task from the queue
 * @returns {Promise<Object|null>} The popped task or null if empty
 */
export async function popTaskQueue() {
  const queue = await getTaskQueue();
  if (queue.length === 0) {
    console.log(`📋 [BatchQueue] POP: Queue is empty`);
    return null;
  }

  const task = queue.shift();
  await saveTaskQueue(queue);
  console.log(`📋 [BatchQueue] POP: Removed "${task.type}", remaining: ${queue.length}`);
  return task;
}

/**
 * Peek at the first task without removing it
 * @returns {Promise<Object|null>} The first task or null if empty
 */
export async function peekTaskQueue() {
  const queue = await getTaskQueue();
  const task = queue[0] || null;
  console.log(`📋 [BatchQueue] PEEK: ${task ? task.type : 'empty'}`);
  return task;
}

/**
 * Check if the batch task queue is empty
 * @returns {Promise<boolean>} True if empty
 */
export async function isTaskQueueEmpty() {
  const queue = await getTaskQueue();
  return queue.length === 0;
}

/**
 * Get the length of the batch task queue
 * @returns {Promise<number>} Queue length
 */
export async function getTaskQueueLength() {
  const queue = await getTaskQueue();
  return queue.length;
}

/**
 * Add a task to the end of the queue
 * @param {Object} task - Task object { type, data? }
 * @returns {Promise<void>}
 */
export async function pushTaskQueue(task) {
  const queue = await getTaskQueue();
  queue.push(task);
  await saveTaskQueue(queue);
  console.log(`📋 [BatchQueue] PUSH: Added "${task.type}", total: ${queue.length}`);
}

/**
 * Add multiple tasks to the queue
 * @param {Object[]} tasks - Array of task objects
 * @returns {Promise<void>}
 */
export async function pushTasksToQueue(tasks) {
  const queue = await getTaskQueue();
  queue.push(...tasks);
  await saveTaskQueue(queue);
  console.log(`📋 [BatchQueue] PUSH_MANY: Added ${tasks.length} tasks, total: ${queue.length}`);
}
