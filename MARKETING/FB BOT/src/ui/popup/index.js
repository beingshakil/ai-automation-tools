/**
 * Popup Entry Point
 * Minimal entry point that uses shared UI controller
 */

import { UIController } from '../shared/controller.js';

// DOM element references for popup
const elements = {
  // File upload
  fileInput: document.getElementById('fileInput'),
  fileInfo: document.getElementById('fileInfo'),

  // Control buttons
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  openOptionsBtn: document.getElementById('openOptionsBtn'),

  // Status and progress
  statusMessage: document.getElementById('statusMessage'),
  progressInfo: document.getElementById('progressInfo'),
  progressText: document.getElementById('progressText'),
  progressBar: document.getElementById('progressBar'),
  progressCounter: document.getElementById('progressCounter'),
  currentStatus: document.getElementById('currentStatus'),

  // Mode buttons
  modeBtns: document.querySelectorAll('.mode-btn'),

  // Settings inputs
  batchSizeInput: document.getElementById('batchSizeInput'),
  cooldownInput: document.getElementById('cooldownInput'),
  dryRunCheckbox: document.getElementById('dryRunCheckbox'),
  randomizeSequenceCheckbox: document.getElementById('randomizeSequenceCheckbox'),

  // Action checkboxes
  enablePostCheckbox: document.getElementById('enablePostCheckbox'),
  enableLikeCheckbox: document.getElementById('enableLikeCheckbox'),
  enableCommentCheckbox: document.getElementById('enableCommentCheckbox'),
  enableFriendCheckbox: document.getElementById('enableFriendCheckbox'),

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
  console.log('📱 Popup initialized');

  controller = new UIController(elements, 'popup');
  await controller.initialize();
});

// Cleanup on unload
window.addEventListener('unload', () => {
  if (controller) {
    controller.destroy();
  }
});
