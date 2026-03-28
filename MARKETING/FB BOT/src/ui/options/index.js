/**
 * Options Page Entry Point
 * Minimal entry point that uses shared UI controller
 */

import { UIController } from '../shared/controller.js';

// DOM element references for options page
const elements = {
  // File upload
  fileInput: document.getElementById('fileInput'),
  fileInfo: document.getElementById('fileInfo'),

  // Control buttons
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),

  // Status and progress
  statusMessage: document.getElementById('statusMessage'),
  progressInfo: document.getElementById('progressInfo'),
  progressText: document.getElementById('progressText'),
  progressBar: document.getElementById('progressBar'),
  progressCounter: document.getElementById('progressCounter'),
  currentStatus: document.getElementById('currentStatus'),

  // Mode buttons (not used in options page but kept for compatibility)
  modeBtns: document.querySelectorAll('.mode-btn'),

  // Settings inputs
  batchSizeInput: document.getElementById('batchSizeInput'),
  cooldownInput: document.getElementById('cooldownInput'),
  dryRunCheckbox: document.getElementById('dryRunCheckbox'),
  randomizeSequenceCheckbox: document.getElementById('randomizeSequenceCheckbox'),

  // Group action checkboxes
  enablePostCheckbox: document.getElementById('enablePostCheckbox'),
  enableLikeCheckbox: document.getElementById('enableLikeCheckbox'),
  enableCommentCheckbox: document.getElementById('enableCommentCheckbox'),
  enableFriendCheckbox: document.getElementById('enableFriendCheckbox'),

  // Newsfeed action checkboxes
  enableNewsfeedLikeCheckbox: document.getElementById('enableNewsfeedLikeCheckbox'),

  // Liking settings
  likingSettings: document.getElementById('likingSettings'),
  minLikesInput: document.getElementById('minLikesInput'),
  maxLikesInput: document.getElementById('maxLikesInput'),

  // Commenting settings
  commentingSettings: document.getElementById('commentingSettings'),
  minCommentsInput: document.getElementById('minCommentsInput'),
  maxCommentsInput: document.getElementById('maxCommentsInput'),

  // Friend settings
  friendSettings: document.getElementById('friendSettings'),
  minFriendsInput: document.getElementById('minFriendsInput'),
  maxFriendsInput: document.getElementById('maxFriendsInput'),

  // Row range
  startRowInput: document.getElementById('startRowInput'),
  endRowInput: document.getElementById('endRowInput'),
  rowRangeInfo: document.getElementById('rowRangeInfo'),
};

// Initialize controller when DOM is ready
let controller = null;

document.addEventListener('DOMContentLoaded', async () => {
  console.log('⚙️ Options page initialized');

  controller = new UIController(elements, 'options');
  await controller.initialize();

  // Title management for AHK is handled by the controller:
  // - Sets [BATCH_DONE] when batch completes
  // - Resets when new processing starts
});

// Cleanup on unload
window.addEventListener('unload', () => {
  if (controller) {
    controller.destroy();
  }
});
