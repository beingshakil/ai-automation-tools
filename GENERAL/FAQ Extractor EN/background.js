// Background script for batch processing topics
let topics = [];
let currentIndex = 0;
let allData = { faq: [], relatedSearches: [] };
let isProcessing = false;
let isPaused = false;
let batchOptions = null;
let batchTabId = null;

// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "startBatchProcess") {
    if (isProcessing) return;

    // Store the batch options
    batchOptions = request.batchOptions || {};

    // Set up the batch process
    topics = batchOptions.topics || [];
    currentIndex = 0;
    allData = {
      topic: "Batch FAQs",
      faq: [],
      relatedSearches: [],
    };
    isProcessing = true;
    isPaused = false;

    // Start processing the first topic
    processNextTopic();
  } else if (request.action === "pauseBatchProcess") {
    isPaused = true;
    // Send a progress update with the paused state
    if (isProcessing) {
      chrome.runtime.sendMessage({
        action: "batchProgress",
        completed: currentIndex,
        total: topics.length,
        currentTopic:
          currentIndex < topics.length ? topics[currentIndex] : "Unknown",
        currentFAQs: 0,
        totalFAQs: allData.faq.length,
        isPaused: true,
      });
    }
  } else if (request.action === "resumeBatchProcess") {
    if (isProcessing && isPaused) {
      isPaused = false;
      processNextTopic();
    }
  }
  return true;
});

// Process the next topic in the queue
async function processNextTopic() {
  // Check if processing is paused
  if (isPaused) {
    console.log("Process is paused. Waiting for resume...");
    return;
  }

  // Check if we've processed all topics
  if (currentIndex >= topics.length) {
    // Close the batch tab if we're using a single tab
    if (batchTabId) {
      try {
        await chrome.tabs.remove(batchTabId);
      } catch (error) {
        console.error("Error closing batch tab:", error);
      }
      batchTabId = null;
    }

    // Save all the collected data
    await chrome.storage.local.set({ faqData: allData });

    // Notify about completion
    chrome.runtime.sendMessage({
      action: "batchProgress",
      completed: topics.length,
      total: topics.length,
      currentTopic: "Complete",
      currentFAQs: 0,
      totalFAQs: allData.faq.length,
    });

    isProcessing = false;
    isPaused = false;
    return;
  }

  const topic = topics[currentIndex];
  try {
    // Always add 'FAQ' to the search query
    const searchQuery = `${topic} FAQ`;

    // Determine if we should use a single tab for all topics
    const useSingleTab = batchOptions.useSingleTab === true;

    let tab;

    if (useSingleTab && batchTabId) {
      // Reuse the existing tab
      try {
        // Navigate the existing tab to the new search query
        await chrome.tabs.update(batchTabId, {
          url: `https://www.google.com/search?q=${encodeURIComponent(
            searchQuery
          )}`,
          active: false,
        });

        // Get the updated tab info
        tab = await chrome.tabs.get(batchTabId);
      } catch (error) {
        console.error("Error updating tab, creating new one:", error);
        // If there was an error, create a new tab instead
        tab = await chrome.tabs.create({
          url: `https://www.google.com/search?q=${encodeURIComponent(
            searchQuery
          )}`,
          active: false,
        });
        batchTabId = tab.id;
      }
    } else {
      // Create a new tab
      tab = await chrome.tabs.create({
        url: `https://www.google.com/search?q=${encodeURIComponent(
          searchQuery
        )}`,
        active: false,
      });

      // If we're using a single tab for all topics, store the tab ID
      if (useSingleTab) {
        batchTabId = tab.id;
      }
    }

    // Wait for the page to load
    await new Promise((resolve) => setTimeout(resolve, 3000));

    // Check if processing is paused
    if (isPaused) {
      console.log("Process was paused during page load. Stopping.");
      return;
    }

    // Inject the content script
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      });
    } catch (error) {
      console.error(
        `Error injecting content script for topic "${topic}":`,
        error
      );
      // Mark as "Not Found" and continue to the next topic
      addNotFoundTopic(topic, "Script injection failed");
      moveToNextTopic();
      return;
    }

    // Wait for the content script to be ready
    await new Promise((resolve) => setTimeout(resolve, 3000));

    // Check if processing is paused again after waiting
    if (isPaused) {
      console.log("Process was paused during page load. Stopping.");
      return;
    }

    // Try to extract the FAQs with the specified target quantity
    let results;
    try {
      results = await chrome.tabs.sendMessage(tab.id, {
        action: "extractFAQ",
        options: {
          targetQuantity: batchOptions.targetQuantity,
        },
      });
    } catch (error) {
      console.error(`Error extracting FAQs for topic "${topic}":`, error);
      // Mark as "Not Found" and continue to the next topic
      addNotFoundTopic(topic, "Extraction failed");
      moveToNextTopic();
      return;
    }

    // Process the results
    let newFAQsCount = 0;
    if (
      results &&
      results.data &&
      results.data.faq &&
      results.data.faq.length > 0
    ) {
      const newFAQs = results.data.faq.map((item) => ({
        ...item,
        topic: topic,
      }));

      newFAQsCount = newFAQs.length;

      // Add the new FAQs to our collection
      allData.faq = [...allData.faq, ...newFAQs];

      // Add related searches without duplicates
      allData.relatedSearches = [
        ...new Set([
          ...allData.relatedSearches,
          ...(results.data.relatedSearches || []),
        ]),
      ];
    } else {
      // No FAQs found for this topic, add a "Not Found" entry
      addNotFoundTopic(topic, "No FAQs found");
    }

    // Save the updated data
    await chrome.storage.local.set({ faqData: allData });

    // If we're not using a single tab, close this one
    if (!useSingleTab) {
      await chrome.tabs.remove(tab.id);
    }

    // Send progress update with total FAQs and include the isPaused flag
    chrome.runtime.sendMessage({
      action: "batchProgress",
      completed: currentIndex + 1,
      total: topics.length,
      currentTopic: topic,
      currentFAQs: newFAQsCount,
      totalFAQs: allData.faq.length,
      isPaused: isPaused,
    });

    // Move to the next topic
    moveToNextTopic();
  } catch (error) {
    console.error(`Error processing topic "${topic}":`, error);

    // Add a "Not Found" entry for this failed topic
    addNotFoundTopic(topic, "Processing error");

    // Send error status
    chrome.runtime.sendMessage({
      action: "batchProgress",
      completed: currentIndex + 1,
      total: topics.length,
      currentTopic: topic + " (ERROR)",
      currentFAQs: 0,
      totalFAQs: allData.faq.length,
      error: error.message,
      isPaused: isPaused,
    });

    // Move to the next topic
    moveToNextTopic();
  }
}

// Helper function to add a "Not Found" entry for a topic
function addNotFoundTopic(topic, reason) {
  console.log(`No FAQs found for topic: ${topic} (${reason})`);
  allData.faq.push({
    topic: topic,
    question: "Not Found",
    answer: "Not Found",
    source: reason || "Not Found",
  });

  // Save the updated data with the Not Found entry
  chrome.storage.local.set({ faqData: allData });
}

// Helper function to move to the next topic
function moveToNextTopic() {
  currentIndex++;
  // Check if paused again before proceeding to next topic
  if (!isPaused) {
    setTimeout(processNextTopic, 2000);
  }
}
