/**
 * Dry Run Element Tracker
 * Tracks processed elements to prevent reprocessing in dry run mode
 */

// WeakSet for DOM element references (auto-cleanup when elements are removed)
let processedElements = new WeakSet();

// Set of unique identifiers for elements (fallback for serialization)
let processedIdentifiers = new Set();

// Session counter for generating unique markers
let sessionId = 0;

/**
 * Start a new dry run session (clears previous tracking)
 */
export function startDryRunSession() {
  processedElements = new WeakSet();
  processedIdentifiers = new Set();
  sessionId++;
  console.log(`🧪 [Dry Run] Started session ${sessionId}`);
}

/**
 * Mark an element as processed
 * @param {Element} element - DOM element to mark
 * @returns {string} Unique identifier assigned to element
 */
export function markAsProcessed(element) {
  if (!element) return null;

  processedElements.add(element);

  // Generate and store a unique identifier
  const identifier = generateElementIdentifier(element);
  processedIdentifiers.add(identifier);

  // Also mark in DOM for visual debugging
  element.dataset.dryRunProcessed = sessionId;

  return identifier;
}

/**
 * Check if an element was already processed
 * @param {Element} element - DOM element to check
 * @returns {boolean}
 */
export function isProcessed(element) {
  if (!element) return false;

  // Check WeakSet first (fastest)
  if (processedElements.has(element)) {
    return true;
  }

  // Check data attribute (survives minor DOM mutations)
  if (element.dataset.dryRunProcessed === String(sessionId)) {
    return true;
  }

  // Check identifier set (most robust)
  const identifier = generateElementIdentifier(element);
  return processedIdentifiers.has(identifier);
}

/**
 * Generate a unique identifier for an element based on its position and attributes
 * @param {Element} element
 * @returns {string}
 */
function generateElementIdentifier(element) {
  // Use a combination of: tag, aria-label, text content hash, and position
  const rect = element.getBoundingClientRect();
  const ariaLabel = element.getAttribute('aria-label') || '';
  const textContent = (element.textContent || '').slice(0, 50);

  return `${element.tagName}|${ariaLabel}|${Math.round(rect.top)}|${Math.round(rect.left)}|${hashString(textContent)}`;
}

/**
 * Simple string hash function
 * @param {string} str
 * @returns {string}
 */
function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return hash.toString(16);
}

/**
 * Get count of processed elements in current session
 * @returns {number}
 */
export function getProcessedCount() {
  return processedIdentifiers.size;
}

/**
 * Clear all tracking (for cleanup)
 */
export function clearTracking() {
  processedElements = new WeakSet();
  processedIdentifiers = new Set();
}
