/**
 * Navigation DOM Helpers
 * Handles page navigation on Facebook
 */

import { sleep } from '../../shared/utils/delay.js';

/**
 * Navigate to newsfeed by clicking the Facebook home icon
 * @returns {Promise<Object>} Result
 */
export async function goToNewsfeed() {
  console.log('🏠 Attempting to navigate to newsfeed via home icon...');

  try {
    // Find the Facebook home icon
    const homeLink = document.querySelector('a[href="/"][aria-label="Facebook"]');

    if (homeLink) {
      console.log('✅ Found Facebook home icon, clicking...');
      homeLink.click();
      await sleep(2000);
      return { success: true, message: 'Navigated to newsfeed' };
    }

    // Fallback: try to find any link to the homepage
    const altHomeLink = document.querySelector('a[href="/"]');
    if (altHomeLink) {
      console.log('✅ Found alternative home link, clicking...');
      altHomeLink.click();
      await sleep(2000);
      return { success: true, message: 'Navigated to newsfeed via alt link' };
    }

    console.log('⚠️ Home icon not found, using URL navigation...');
    window.location.href = 'https://www.facebook.com';
    return { success: true, message: 'Navigated via URL' };

  } catch (error) {
    console.error('❌ Error navigating to newsfeed:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Navigate to friend suggestions page
 * @returns {Promise<Object>} Result
 */
export async function goToFriendSuggestions() {
  console.log('👥 Attempting to navigate to friend suggestions...');

  try {
    const friendsLink = document.querySelector('a[href*="/friends"]');

    if (friendsLink) {
      console.log('✅ Found friends link, clicking...');
      friendsLink.click();
      await sleep(2000);
      return { success: true, message: 'Navigated to friends' };
    }

    console.log('⚠️ Friends link not found, using URL navigation...');
    window.location.href = 'https://www.facebook.com/friends/suggestions';
    await sleep(2000);
    return { success: true, message: 'Navigated via URL' };

  } catch (error) {
    console.error('❌ Error navigating to friend suggestions:', error);
    return { success: false, error: error.message };
  }
}
