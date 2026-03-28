/**
 * Popup entry point
 */

import { PopupController } from './PopupController';

// Initialize popup when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  const controller = new PopupController();
  controller.initialize();
});
