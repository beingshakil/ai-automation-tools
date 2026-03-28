/**
 * Scrolling DOM Helpers
 * Handles scrolling and element positioning on Facebook
 */

import { sleep } from '../../shared/utils/delay.js';

/**
 * Scroll to the top of the page
 * @returns {Object} Result
 */
export function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
  return { success: true };
}

/**
 * Scroll by a random amount
 * @returns {Object} Result with scroll amount
 */
export function scrollRandom() {
  const scrollAmount = window.innerHeight * (0.5 + Math.random() * 0.5);
  window.scrollBy({ top: scrollAmount, behavior: 'smooth' });
  return { success: true, scrolled: scrollAmount };
}

/**
 * Scroll past the user's own post after posting
 * @returns {Promise<Object>} Result
 */
export async function scrollPastOwnPost() {
  console.log('📜 Scrolling past own post...');

  try {
    const posts = document.querySelectorAll('[role="article"], [data-pagelet*="FeedUnit"]');

    if (posts.length > 0) {
      const firstPost = posts[0];
      const postRect = firstPost.getBoundingClientRect();

      // Scroll past the first post plus buffer
      const scrollAmount = postRect.bottom + 200;
      console.log(`📜 First post height: ${postRect.height}px, scrolling ${scrollAmount}px`);

      window.scrollBy({ top: scrollAmount, behavior: 'smooth' });
      await sleep(1500);

      // Additional scroll to be safe
      window.scrollBy({ top: window.innerHeight * 0.5, behavior: 'smooth' });
      await sleep(1000);

      console.log('✅ Scrolled past own post');
      return { success: true, scrolled: scrollAmount };
    } else {
      // Fallback
      console.log('⚠️ No posts found, using fallback scroll');
      window.scrollBy({ top: window.innerHeight * 1.5, behavior: 'smooth' });
      await sleep(1500);
      return { success: true, scrolled: window.innerHeight * 1.5 };
    }
  } catch (error) {
    console.error('❌ Error scrolling past own post:', error);
    window.scrollBy({ top: window.innerHeight * 1.5, behavior: 'smooth' });
    return { success: false, error: error.message };
  }
}

/**
 * Scroll an element into view
 * @param {Element} element - Element to scroll to
 * @param {Object} options - Scroll options
 */
export function scrollToElement(element, options = {}) {
  if (!element) return;

  const { block = 'center', behavior = 'smooth' } = options;

  element.scrollIntoView({
    behavior,
    block,
  });
}
