// Updated content.js for FAQ Extractor with topic support
// This works with your existing popup.js but adds topic name functionality

// Main function to expand People Also Ask questions and extract data
async function extractFAQData(targetQuantity = null) {
  const faqData = [];
  const relatedSearches = [];
  let topicName = "";

  try {
    console.log("Starting FAQ extraction...");
    console.log(
      `Target quantity of FAQs: ${targetQuantity || "All available"}`
    );

    // Try to detect the topic from the page
    topicName = detectTopicName();
    console.log(`Detected topic name: "${topicName}"`);

    // First, expand questions based on target quantity or default (3)
    const initialExpand = targetQuantity ? Math.min(targetQuantity, 5) : 3;
    await expandPeopleAlsoAskQuestions(initialExpand);

    // Wait for the answers to load
    await new Promise((resolve) => setTimeout(resolve, 1500));

    // Extract the questions and answers
    let questionsAndAnswers = document.querySelectorAll(
      '.related-question-pair, [jsname="Cpkphb"]'
    );
    console.log(
      `Found ${questionsAndAnswers.length} potential question-answer pairs`
    );

    // If we need more questions and answers to meet the target quantity
    if (targetQuantity && questionsAndAnswers.length < targetQuantity) {
      console.log(
        `Need more questions to meet target of ${targetQuantity}. Expanding more questions...`
      );

      // Try to expand more questions to reach target quantity
      // We'll try up to 3 cycles of expansion with a maximum of 10 expansions total
      let maxExpansionAttempts = Math.min(
        targetQuantity - questionsAndAnswers.length,
        10
      );

      for (let attempt = 0; attempt < 3; attempt++) {
        if (questionsAndAnswers.length >= targetQuantity) break;

        await expandPeopleAlsoAskQuestions(maxExpansionAttempts);
        await new Promise((resolve) => setTimeout(resolve, 2000)); // Give more time for expansion

        // Refresh our collection of questions and answers
        questionsAndAnswers = document.querySelectorAll(
          '.related-question-pair, [jsname="Cpkphb"]'
        );
        console.log(
          `After expansion attempt ${attempt + 1}: Found ${
            questionsAndAnswers.length
          } potential question-answer pairs`
        );
      }
    }

    // Process each question-answer pair
    for (const item of questionsAndAnswers) {
      try {
        // Find question (multiple possible selectors)
        const questionElement = item.querySelector(
          '.CSkcDe, .JCzEY, div[jsname="tJHJj"]'
        );
        // Find answer
        const answerElement = item.querySelector(".hgKElc");
        // Find source
        const sourceElement = item.querySelector(".yuRUbf a, .g a, a.E8hWLe");

        if (questionElement && answerElement) {
          const questionText = questionElement.textContent.trim();
          const answerText = answerElement.textContent.trim();

          let sourceName = "Google";
          let sourceUrl = "";

          if (sourceElement) {
            sourceUrl = sourceElement.href;
            sourceName = sourceElement.querySelector("h3")
              ? sourceElement.querySelector("h3").textContent.trim()
              : new URL(sourceUrl).hostname;
          }

          faqData.push({
            topic: topicName, // Add topic name to each FAQ item
            question: questionText,
            answer: answerText,
            source: sourceName,
          });

          console.log(`Added FAQ: "${questionText.substring(0, 30)}..."`);

          // If we've reached our target quantity, we can stop
          if (targetQuantity && faqData.length >= targetQuantity) {
            console.log(
              `Reached target quantity of ${targetQuantity} FAQs. Stopping extraction.`
            );
            break;
          }
        }
      } catch (error) {
        console.error("Error processing FAQ item:", error);
        continue;
      }
    }

    // If we couldn't find any FAQs with the primary method, try alternative approach
    if (faqData.length === 0) {
      console.log("Trying alternative extraction method...");

      // Get all questions
      const questions = document.querySelectorAll(
        '.CSkcDe, .JCzEY, span[jsname="r4nke"]'
      );
      // Get all answers
      const answers = document.querySelectorAll(".hgKElc");

      // Match them by position/index if possible
      const count = Math.min(questions.length, answers.length);

      for (let i = 0; i < count; i++) {
        const questionText = questions[i].textContent.trim();
        const answerText = answers[i].textContent.trim();

        if (questionText && answerText) {
          faqData.push({
            topic: topicName, // Add topic name here too
            question: questionText,
            answer: answerText,
            source: "Google",
          });

          console.log(
            `Added position-based FAQ: "${questionText.substring(0, 30)}..."`
          );

          // If we've reached our target quantity, we can stop
          if (targetQuantity && faqData.length >= targetQuantity) {
            console.log(
              `Reached target quantity of ${targetQuantity} FAQs with alternative method. Stopping extraction.`
            );
            break;
          }
        }
      }
    }

    // Extract related searches
    const relatedSearchElements = document.querySelectorAll(
      '.s75CSd, .k8XOCe a, a[jsname="TrMVBd"]'
    );
    for (const element of relatedSearchElements) {
      const searchText = element.textContent.trim();
      if (searchText && !relatedSearches.includes(searchText)) {
        relatedSearches.push(searchText);
      }
    }

    console.log(
      `Extracted ${faqData.length} FAQs and ${relatedSearches.length} related searches`
    );

    // Return data in the format expected by your popup.js
    return {
      topic: topicName,
      faq: faqData,
      relatedSearches: relatedSearches,
    };
  } catch (error) {
    console.error("Error in extractFAQData:", error);
    return {
      topic: topicName || "Unknown Topic",
      faq:
        faqData.length > 0
          ? faqData
          : [
              {
                topic: topicName || "Unknown Topic",
                question: "Example Question",
                answer: "Example Answer",
                source: "Fallback",
              },
            ],
      relatedSearches: relatedSearches,
    };
  }
}

// Function to detect the topic name based on the search query or page content
function detectTopicName() {
  try {
    // Method 1: Try to get from search input
    const searchInput = document.querySelector(
      'input[name="q"], textarea[name="q"]'
    );
    if (searchInput && searchInput.value) {
      return cleanTopicName(searchInput.value);
    }

    // Method 2: Try to get from page title
    const pageTitle = document.title;
    if (pageTitle && !pageTitle.includes("Google Search")) {
      return cleanTopicName(pageTitle.split("-")[0]);
    }

    // Method 3: Try to get from main heading or first People Also Ask question
    const mainHeading = document.querySelector("h1, h2, h3");
    if (mainHeading) {
      return cleanTopicName(mainHeading.textContent);
    }

    // Method 4: Try to get from first People Also Ask question
    const firstQuestion = document.querySelector(".CSkcDe, .JCzEY");
    if (firstQuestion) {
      const text = firstQuestion.textContent;
      // Try to extract a suitable topic name from the question
      const words = text.split(" ").filter((word) => word.length > 3);
      if (words.length > 0) {
        // Use the first substantial word/phrase as the topic
        return cleanTopicName(words[0]);
      }
    }

    // Fallback to default
    return "People Also Ask";
  } catch (error) {
    console.error("Error detecting topic name:", error);
    return "People Also Ask";
  }
}

// Helper function to clean up topic name
function cleanTopicName(rawName) {
  if (!rawName) return "People Also Ask";

  // Trim and limit length
  let cleaned = rawName.trim();

  // Remove common prefixes/suffixes
  cleaned = cleaned
    .replace(/what is|how to|why does|when do|where can/gi, "")
    .replace(/\?/g, "")
    .trim();

  // Capitalize words
  cleaned = cleaned
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

  // Limit length
  if (cleaned.length > 30) {
    cleaned = cleaned.substring(0, 30) + "...";
  }

  return cleaned || "People Also Ask";
}

// Function to expand "People also ask" questions
async function expandPeopleAlsoAskQuestions(maxQuestions = 3) {
  try {
    let expandedCount = 0;
    let attempts = 0;
    const maxAttempts = 15; // Increased from 10 to 15 for more thorough expansion

    console.log(`Attempting to expand up to ${maxQuestions} questions...`);

    while (expandedCount < maxQuestions && attempts < maxAttempts) {
      // Find the unexpanded questions
      const unexpandedQuestions = Array.from(
        document.querySelectorAll(
          '.related-question-pair, div[jsname="Cpkphb"]'
        )
      ).filter((q) => !q.querySelector(".hgKElc"));

      // Also look for question elements directly
      const questionElements = document.querySelectorAll(
        'div[jsname="tJHJj"]:not([data-expanded="true"])'
      );

      // Combine the lists of potential elements to click
      const elementsToClick = [
        ...unexpandedQuestions.slice(0, maxQuestions - expandedCount),
        ...Array.from(questionElements).slice(0, maxQuestions - expandedCount),
      ];

      console.log(
        `Found ${elementsToClick.length} unexpanded elements (attempt ${
          attempts + 1
        })`
      );

      if (elementsToClick.length === 0) {
        console.log("No more unexpanded questions found");

        // Try scrolling to reveal more questions
        window.scrollBy(0, 300); // Increased from 200 to 300 for more content
        await new Promise((resolve) => setTimeout(resolve, 1000));

        attempts++;
        continue;
      }

      // Try clicking the first unexpanded element
      try {
        // First look for the clickable element within the container
        const element = elementsToClick[0];
        const clickTarget =
          element.querySelector('div[jsname="tJHJj"]') ||
          element.querySelector(".JCzEY") ||
          element.querySelector(".CSkcDe") ||
          element;

        console.log(
          `Clicking on element:`,
          clickTarget.textContent.substring(0, 30)
        );
        clickTarget.click();

        // Mark as expanded to avoid re-clicking
        if (clickTarget.setAttribute) {
          clickTarget.setAttribute("data-expanded", "true");
        }

        expandedCount++;

        // Wait for expansion animation and content loading
        await new Promise((resolve) => setTimeout(resolve, 1200));
      } catch (error) {
        console.error("Error clicking element:", error);
        attempts++;
      }
    }

    console.log(
      `Successfully expanded ${expandedCount} questions after ${attempts} attempts`
    );
    return expandedCount;
  } catch (error) {
    console.error("Error expanding questions:", error);
    return 0;
  }
}

// Listen for messages from the popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "extractFAQ") {
    console.log("Received extractFAQ message with options:", request.options);

    extractFAQData(request.options?.targetQuantity)
      .then((data) => {
        sendResponse({ data: data });
      })
      .catch((error) => {
        console.error("Error in extraction:", error);
        sendResponse({ error: error.message });
      });

    return true; // Indicates we will send a response asynchronously
  }
});

console.log("FAQ Extractor content script loaded");
