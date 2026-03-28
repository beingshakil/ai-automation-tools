// Updated content.js for FAQ Extractor with topic support and FAQ quantity option

// Main function to expand People Also Ask questions and extract data
async function extractFAQData(requestedQuantity = null) {
  const faqData = [];
  const relatedSearches = [];
  let topicName = "";

  try {
    console.log(
      `Starting FAQ extraction... ${
        requestedQuantity
          ? `(Requested quantity: ${requestedQuantity})`
          : "(All available)"
      }`
    );

    // Try to detect the topic from the page
    topicName = detectTopicName();
    console.log(`Detected topic name: "${topicName}"`);

    // Calculate how many questions to expand initially
    // If requestedQuantity is provided, try to expand more questions to meet the requirement
    const initialExpansions = requestedQuantity
      ? Math.min(Math.max(requestedQuantity, 3), 15)
      : 3;

    // First, expand questions based on requested quantity
    await expandPeopleAlsoAskQuestions(initialExpansions);

    // Wait for the answers to load
    await new Promise((resolve) => setTimeout(resolve, 1500));

    // Extract the questions and answers
    const questionsAndAnswers = document.querySelectorAll(
      '.related-question-pair, [jsname="Cpkphb"]'
    );
    console.log(
      `Found ${questionsAndAnswers.length} potential question-answer pairs`
    );

    // If we need more and haven't reached the requested quantity, try to expand more
    if (requestedQuantity && questionsAndAnswers.length < requestedQuantity) {
      console.log(
        `Trying to expand more questions to reach requested quantity (${requestedQuantity})...`
      );

      // Try to expand more questions - up to twice the requested amount to account for possible duplicates
      const additionalExpansions =
        requestedQuantity * 2 - questionsAndAnswers.length;
      if (additionalExpansions > 0) {
        await expandPeopleAlsoAskQuestions(additionalExpansions);

        // Wait for the answers to load
        await new Promise((resolve) => setTimeout(resolve, 1500));

        // Re-query to get the updated list
        const updatedQuestionsAndAnswers = document.querySelectorAll(
          '.related-question-pair, [jsname="Cpkphb"]'
        );
        console.log(
          `After additional expansion, found ${updatedQuestionsAndAnswers.length} potential question-answer pairs`
        );
      }
    }

    // Final collection of all questions and answers
    const allQuestionsAndAnswers = document.querySelectorAll(
      '.related-question-pair, [jsname="Cpkphb"]'
    );

    // Process each question-answer pair up to the requested quantity
    const itemsToProcess = requestedQuantity
      ? Array.from(allQuestionsAndAnswers).slice(0, requestedQuantity)
      : allQuestionsAndAnswers;

    console.log(`Processing ${itemsToProcess.length} question-answer pairs`);

    // Process each question-answer pair
    for (const item of itemsToProcess) {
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
      const itemsToProcess = requestedQuantity
        ? Math.min(count, requestedQuantity)
        : count;

      for (let i = 0; i < itemsToProcess; i++) {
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
    const maxAttempts = 10;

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
        window.scrollBy(0, 200);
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
        console.error(`Error clicking question:`, error);
      }

      attempts++;
    }

    console.log(
      `Expanded ${expandedCount} questions after ${attempts} attempts`
    );
    return expandedCount;
  } catch (error) {
    console.error("Error in expandPeopleAlsoAskQuestions:", error);
    return 0; // Return 0 instead of throwing an error
  }
}

// Message listener for communication with popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "extractFAQ") {
    console.log("Received extractFAQ request", request);
    (async () => {
      try {
        const data = await extractFAQData(request.faqQuantity);
        console.log("Sending FAQ response:", data);
        sendResponse({ data: data });
      } catch (error) {
        console.error("Error in FAQ extraction:", error);
        // Return at least an empty valid structure to prevent undefined errors
        sendResponse({
          data: {
            topic: "Unknown Topic",
            faq: [],
            relatedSearches: [],
          },
          error: error.message,
        });
      }
    })();
    return true; // Keep the message channel open for async response
  }
});

console.log("FAQ Extractor content script loaded");
