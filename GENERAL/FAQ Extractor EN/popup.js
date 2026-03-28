// Updated popup.js with topic name support and data persistence

let faqData = null;
let csvTopics = [];
let currentTopicIndex = 0;
let isProcessingBatch = false;
let isPaused = false;
let batchTabId = null; // Track the tab ID for batch processing
let totalStats = {
  faqsCollected: 0,
  topicsProcessed: 0,
  totalTopics: 0,
};

// Load saved data when popup opens
document.addEventListener("DOMContentLoaded", async () => {
  try {
    // Load saved data
    const result = await chrome.storage.local.get([
      "faqData",
      "totalStats",
      "autoDownload",
      "batchState",
    ]);

    // Set FAQ data
    if (result.faqData) {
      faqData = result.faqData;
      document.getElementById("downloadBtn").disabled = false;
      document.getElementById("status").textContent = `Loaded ${
        result.faqData.faq.length
      } saved FAQ items from ${result.faqData.topic || "previous search"}`;

      // Update the FAQs counter
      updateTotalStatsDisplay(result.faqData.faq.length, 0, 0);
    }

    // Set auto-download preference (default to true if not set)
    const autoDownload =
      result.autoDownload !== undefined ? result.autoDownload : true;
    document.getElementById("autoDownloadCheck").checked = autoDownload;

    // Add event listener for auto-download checkbox
    document
      .getElementById("autoDownloadCheck")
      .addEventListener("change", function () {
        chrome.storage.local.set({ autoDownload: this.checked });
      });

    // Check if we have a paused batch process
    if (result.batchState && result.batchState.isProcessing) {
      // We have a paused process, enable the resume button
      document.getElementById("pauseResumeBtn").disabled = false;
      document.getElementById("pauseResumeBtn").textContent = "Resume";
      document.getElementById("pauseResumeBtn").classList.add("resume");
      document.getElementById("downloadPartialBtn").disabled = false;

      // Show progress
      if (result.batchState.progress) {
        const progress = result.batchState.progress;

        // Update progress bar and text with explicit function call
        updateProgressBar(progress.percent, progress.completed, progress.total);

        // Update status
        document.getElementById(
          "status"
        ).textContent = `Batch process paused. Processed ${progress.completed} of ${progress.total} topics.`;

        // Update overall stats
        updateTotalStatsDisplay(
          progress.totalFAQs,
          progress.completed,
          progress.total
        );
      }
    }

    // Set up event listeners for the new buttons
    document
      .getElementById("pauseResumeBtn")
      .addEventListener("click", togglePauseResume);
    document
      .getElementById("downloadPartialBtn")
      .addEventListener("click", downloadPartialResults);
  } catch (error) {
    console.error("Error loading saved data:", error);
  }
});

// Helper function to update total stats display
function updateTotalStatsDisplay(
  faqsCount = null,
  topicsProcessed = null,
  totalTopics = null
) {
  // Update only the values that are provided
  if (faqsCount !== null) {
    totalStats.faqsCollected = faqsCount;
    document.getElementById("faqsCollected").textContent = faqsCount;
  }

  if (topicsProcessed !== null && totalTopics !== null) {
    totalStats.topicsProcessed = topicsProcessed;
    totalStats.totalTopics = totalTopics;
    document.getElementById(
      "topicsProcessed"
    ).textContent = `${topicsProcessed}/${totalTopics}`;
  } else if (topicsProcessed !== null) {
    totalStats.topicsProcessed = topicsProcessed;
    document.getElementById(
      "topicsProcessed"
    ).textContent = `${totalStats.topicsProcessed}/${totalStats.totalTopics}`;
  } else if (totalTopics !== null) {
    totalStats.totalTopics = totalTopics;
    document.getElementById(
      "topicsProcessed"
    ).textContent = `${totalStats.topicsProcessed}/${totalTopics}`;
  }

  // Save stats to storage
  chrome.storage.local.set({ totalStats: totalStats });
}

// Extract FAQ function
async function extractFAQ() {
  const statusDiv = document.getElementById("status");
  const downloadBtn = document.getElementById("downloadBtn");
  statusDiv.textContent = "Extracting FAQ data...";

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab) {
      statusDiv.textContent = "Error: Cannot find active tab";
      return;
    }

    // Get the quantity parameter from the input field
    const quantityInput = document.getElementById("faqQuantity");
    const targetQuantity = quantityInput.value
      ? parseInt(quantityInput.value, 10)
      : null;

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });

    setTimeout(async () => {
      try {
        const response = await chrome.tabs.sendMessage(tab.id, {
          action: "extractFAQ",
          options: {
            targetQuantity: targetQuantity,
          },
        });

        if (response && response.data) {
          const { topic, faq, relatedSearches } = response.data;

          if (faq.length > 0) {
            // If we already have data, merge with existing data to avoid duplicates
            if (faqData && faqData.faq && faqData.faq.length > 0) {
              // Combine existing data with new data
              const mergedFAQs = mergeFAQData(faqData.faq, faq, topic);

              faqData = {
                topic: faqData.topic, // Keep original topic
                faq: mergedFAQs,
                relatedSearches: [
                  ...new Set([...faqData.relatedSearches, ...relatedSearches]),
                ],
              };
            } else {
              // No existing data, just use the new data
              faqData = response.data;
            }

            // Save to storage
            await chrome.storage.local.set({ faqData: faqData });

            // Update the total FAQs counter
            updateTotalStatsDisplay(faqData.faq.length, null, null);

            downloadBtn.disabled = false;

            // Include quantity information in the status message
            if (targetQuantity) {
              statusDiv.textContent = `Extracted ${faq.length}/${targetQuantity} requested FAQ items about "${topic}"`;
            } else {
              statusDiv.textContent = `Extracted ${faq.length} FAQ items about "${topic}"`;
            }

            // Process single extraction as "1 topic" for stats
            updateTotalStatsDisplay(faqData.faq.length, 1, 1);

            // Check if auto-download is enabled
            const autoDownloadCheck =
              document.getElementById("autoDownloadCheck");
            if (autoDownloadCheck.checked) {
              downloadExcelFile(false); // false = don't use saveAs dialog
            }
          } else {
            statusDiv.textContent =
              "No FAQ data found. Please make sure you're on a Google search page with 'People also ask' section.";
          }
        } else {
          statusDiv.textContent = "Error: Invalid response format";
        }
      } catch (error) {
        statusDiv.textContent = "Error extracting FAQ: " + error.message;
        console.error("FAQ extraction error:", error);
      }
    }, 1000);
  } catch (error) {
    statusDiv.textContent = "Error: " + error.message;
    console.error("Script injection error:", error);
  }
}

// Helper function to merge FAQ data and avoid duplicates
function mergeFAQData(existingFAQs, newFAQs, newTopic) {
  // Create a map of existing questions for quick lookup
  const existingQuestions = new Map();
  existingFAQs.forEach((item) => {
    existingQuestions.set(item.question, item);
  });

  // Process new FAQs
  for (const newItem of newFAQs) {
    // If this question doesn't exist yet, add it
    if (!existingQuestions.has(newItem.question)) {
      existingFAQs.push({
        ...newItem,
        topic: newItem.topic || newTopic, // Ensure topic is set
      });
    }
  }

  return existingFAQs;
}

// Clear data function
function clearData() {
  faqData = null;
  chrome.storage.local.remove(["faqData", "batchState"]);
  document.getElementById("downloadBtn").disabled = true;
  document.getElementById("downloadPartialBtn").disabled = true;
  document.getElementById("status").textContent = "Data cleared";
  updateTotalStatsDisplay(0, 0, 0);

  // Reset pause/resume button
  const pauseResumeBtn = document.getElementById("pauseResumeBtn");
  pauseResumeBtn.textContent = "Pause";
  pauseResumeBtn.classList.remove("resume");
  pauseResumeBtn.disabled = true;
  isPaused = false;
}

// Download function - modified to support saveAs parameter
document.getElementById("downloadBtn").addEventListener("click", () => {
  downloadExcelFile(true); // true = use saveAs dialog
});

// Download Excel file function
function downloadExcelFile(saveAs = true) {
  if (!faqData) return;

  try {
    const filename = "FAQ Data.xls";

    // Group FAQ data by topic for better organization
    const topicGroups = groupByTopic(faqData.faq);

    let xmlContent = `<?xml version="1.0"?>
      <?mso-application progid="Excel.Sheet"?>
      <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
        xmlns:o="urn:schemas-microsoft-com:office:office"
        xmlns:x="urn:schemas-microsoft-com:office:excel"
        xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
        xmlns:html="http://www.w3.org/TR/REC-html40">
        <Styles>
          <Style ss:ID="Header">
            <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
            <Font ss:Bold="1"/>
            <Interior ss:Color="#90EE90" ss:Pattern="Solid"/>
            <Borders>
              <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
            </Borders>
          </Style>
          <Style ss:ID="TopicRow">
            <Font ss:Bold="1"/>
            <Interior ss:Color="#E0FFE0" ss:Pattern="Solid"/>
          </Style>
          <Style ss:ID="Default">
            <Alignment ss:Vertical="Top" ss:WrapText="1"/>
            <Font ss:Size="10"/>
          </Style>
          <Style ss:ID="ErrorRow">
            <Interior ss:Color="#FFCCCC" ss:Pattern="Solid"/>
            <Font ss:Color="#CC0000"/>
          </Style>
        </Styles>
        <Worksheet ss:Name="FAQ Data">
          <Table ss:DefaultColumnWidth="150">
            <Column ss:Width="150"/>
            <Column ss:Width="300"/>
            <Column ss:Width="400"/>
            <Column ss:Width="600"/>
            <Row ss:Height="30" ss:StyleID="Header">
              <Cell><Data ss:Type="String">Topic</Data></Cell>
              <Cell><Data ss:Type="String">Question</Data></Cell>
              <Cell><Data ss:Type="String">Answer</Data></Cell>
              <Cell><Data ss:Type="String">Jason Faq</Data></Cell>
            </Row>`;

    // Add rows for each topic group
    Object.entries(topicGroups).forEach(([topic, items]) => {
      // Check if this topic has "Not Found" status
      const isNotFound =
        items.length === 1 &&
        items[0].question === "Not Found" &&
        items[0].answer === "Not Found";

      if (isNotFound) {
        // Add a "Not Found" row with error styling
        xmlContent += `
            <Row ss:Height="30" ss:StyleID="ErrorRow">
              <Cell><Data ss:Type="String">${escapeXml(topic)}</Data></Cell>
              <Cell><Data ss:Type="String">Not Found</Data></Cell>
              <Cell><Data ss:Type="String">No FAQ data could be extracted for this topic</Data></Cell>
              <Cell><Data ss:Type="String">[]</Data></Cell>
            </Row>`;
      } else {
        // Prepare the Jason Faq JSON for this topic
        const jasonFaqArr = items.map((item) => ({
          question: item.question,
          answer: item.answer,
        }));
        const jasonFaqStr = escapeXml(JSON.stringify(jasonFaqArr, null, 2));

        // Add normal rows for this topic
        items.forEach((item, index) => {
          const escapedQuestion = escapeXml(item.question);
          const escapedAnswer = escapeXml(item.answer);
          xmlContent += `
              <Row ss:Height="30">
                <Cell${
                  index === 0 ? ' ss:StyleID="TopicRow"' : ""
                }><Data ss:Type="String">${
            index === 0 ? escapeXml(topic) : ""
          }</Data></Cell>
                <Cell><Data ss:Type="String">${escapedQuestion}</Data></Cell>
                <Cell><Data ss:Type="String">${escapedAnswer}</Data></Cell>
                <Cell><Data ss:Type="String">${
                  index === 0 ? jasonFaqStr : ""
                }</Data></Cell>
              </Row>`;
        });
      }
    });

    xmlContent += `
          </Table>
          <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
            <FreezePanes/>
            <FrozenNoSplit/>
            <SplitHorizontal>1</SplitHorizontal>
            <TopRowBottomPane>1</TopRowBottomPane>
          </WorksheetOptions>
        </Worksheet>`;

    // Add Related Searches worksheet if there are any
    if (faqData.relatedSearches && faqData.relatedSearches.length > 0) {
      xmlContent += `
        <Worksheet ss:Name="Related Searches">
          <Table ss:DefaultColumnWidth="150">
            <Column ss:Width="300"/>
            <Row ss:Height="30" ss:StyleID="Header">
              <Cell><Data ss:Type="String">Related Search</Data></Cell>
            </Row>`;

      faqData.relatedSearches.forEach((search, index) => {
        const escapedSearch = escapeXml(search);
        xmlContent += `
              <Row ss:StyleID="${index % 2 === 0 ? "Default" : "AlternateRow"}">
                <Cell><Data ss:Type="String">${escapedSearch}</Data></Cell>
              </Row>`;
      });

      xmlContent += `
          </Table>
          <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
            <FreezePanes/>
            <FrozenNoSplit/>
            <SplitHorizontal>1</SplitHorizontal>
            <TopRowBottomPane>1</TopRowBottomPane>
          </WorksheetOptions>
        </Worksheet>`;
    }

    xmlContent += `
      </Workbook>`;

    const blob = new Blob([xmlContent], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob);

    chrome.downloads.download({
      url: url,
      filename: filename,
      saveAs: saveAs, // Use the saveAs parameter
    });

    document.getElementById("status").textContent = saveAs
      ? "Excel file created successfully"
      : "Excel file automatically saved to your Downloads folder";
  } catch (error) {
    console.error("Error creating download:", error);
    document.getElementById("status").textContent =
      "Error creating download file";
  }
}

// Helper function to group FAQ items by topic
function groupByTopic(faqItems) {
  const groups = {};

  faqItems.forEach((item) => {
    // Use a default topic if none is provided
    const topic = item.topic || "General";

    if (!groups[topic]) {
      groups[topic] = [];
    }

    groups[topic].push(item);
  });

  return groups;
}

// Helper function to escape XML special characters
function escapeXml(unsafe) {
  if (!unsafe) return "";
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Event listeners
document.getElementById("faqBtn").addEventListener("click", extractFAQ);
document.getElementById("clearBtn").addEventListener("click", clearData);

function handleCSVFile(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }
  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const csvContent = e.target.result;
      const lines = csvContent.split(/\r\n|\n/);
      csvTopics = [];
      const firstRow = lines[0].split(",");
      let startIndex = 0;
      if (
        firstRow.some(
          (header) =>
            header.toLowerCase().includes("topic") ||
            header.toLowerCase().includes("keyword")
        )
      ) {
        startIndex = 1;
      }
      for (let i = startIndex; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line) {
          const columns = line.split(",");
          const topic = columns[0].trim();
          if (topic) {
            csvTopics.push(topic);
          }
        }
      }
      document.getElementById("batchExtractBtn").disabled =
        csvTopics.length === 0;
      document.getElementById(
        "status"
      ).textContent = `Loaded ${csvTopics.length} topics from CSV. Click "Process CSV Topics" to start.`;
    } catch (error) {
      console.error("Error parsing CSV:", error);
      document.getElementById("status").textContent =
        "Error parsing CSV file: " + error.message;
    }
  };
  reader.readAsText(file);
}

async function processBatchTopics() {
  if (csvTopics.length === 0 || isProcessingBatch) {
    return;
  }

  // Reset pause state
  isPaused = false;
  const pauseResumeBtn = document.getElementById("pauseResumeBtn");
  pauseResumeBtn.textContent = "Pause";
  pauseResumeBtn.classList.remove("resume");
  pauseResumeBtn.disabled = false;

  // Enable partial download button
  document.getElementById("downloadPartialBtn").disabled = false;

  isProcessingBatch = true;
  currentTopicIndex = 0;

  // Initialize progress UI
  const progressBar = document.querySelector(".progress-bar");
  const progressText = document.querySelector(".progress-text");
  const progressContainer = document.getElementById("batchProgress");
  progressContainer.style.display = "block";
  progressBar.style.width = "0%";
  progressText.textContent = "0%";

  // Disable buttons during processing
  document.getElementById("batchExtractBtn").disabled = true;
  document.getElementById("faqBtn").disabled = true;
  document.getElementById("clearBtn").disabled = true;

  // Get the quantity parameter from the input field
  const quantityInput = document.getElementById("faqQuantity");
  const targetQuantity = quantityInput.value
    ? parseInt(quantityInput.value, 10)
    : null;

  // Reset and initialize total stats
  updateTotalStatsDisplay(0, 0, csvTopics.length);

  // Create a new object with batch options
  const batchOptions = {
    topics: csvTopics,
    targetQuantity: targetQuantity,
    useSingleTab: true, // Always use a single tab for batch processing
    autoDownload: document.getElementById("autoDownloadCheck").checked,
  };

  chrome.runtime.sendMessage({
    action: "startBatchProcess",
    batchOptions: batchOptions,
  });

  // Set up the message listener for batch progress
  setBatchProgressListener();
}

// Set up the listener for batch progress messages
function setBatchProgressListener() {
  chrome.runtime.onMessage.addListener(function processMessage(
    request,
    sender,
    sendResponse
  ) {
    if (request.action === "batchProgress") {
      const {
        completed,
        total,
        currentTopic,
        currentFAQs,
        totalFAQs,
        isPaused,
      } = request;

      // Calculate and update the progress percentage
      const percent = Math.round((completed / total) * 100);
      updateProgressBar(percent, completed, total);

      // Update overall stats display
      if (totalFAQs !== undefined) {
        updateTotalStatsDisplay(totalFAQs, completed, total);
      } else {
        updateTotalStatsDisplay(null, completed, total);
      }

      // Save the current batch state for potential resuming
      chrome.storage.local.set({
        batchState: {
          isProcessing: true,
          isPaused: isPaused === true,
          progress: {
            completed,
            total,
            percent,
            totalFAQs: totalFAQs || 0,
          },
        },
      });

      // Update pause/resume button
      if (isPaused === true) {
        document.getElementById("pauseResumeBtn").textContent = "Resume";
        document.getElementById("pauseResumeBtn").classList.add("resume");
        document.getElementById(
          "status"
        ).textContent = `Batch process paused. Processed ${completed} of ${total} topics.`;
      } else {
        // Update status message for normal progress
        if (currentFAQs !== undefined) {
          document.getElementById(
            "status"
          ).textContent = `Processed "${currentTopic}": Found ${currentFAQs} FAQs. (${completed}/${total} topics complete)`;
        }
      }

      if (completed === total) {
        finishBatchProcess();
        chrome.runtime.onMessage.removeListener(processMessage);
      }
    }
  });
}

// Helper function to update the progress bar
function updateProgressBar(percent, completed, total) {
  const progressBar = document.querySelector(".progress-bar");
  const progressText = document.querySelector(".progress-text");
  const progressContainer = document.getElementById("batchProgress");

  // Make sure the progress container is visible
  if (progressContainer) {
    progressContainer.style.display = "block";
  }

  // Update the progress bar width
  if (progressBar) {
    progressBar.style.width = `${percent}%`;
  }

  // Update the progress text
  if (progressText) {
    progressText.textContent = `${percent}% (${completed}/${total})`;

    // Force repaint to ensure the text is visible
    progressText.style.display = "none";
    progressText.offsetHeight; // Force reflow
    progressText.style.display = "block";
  }
}

function finishBatchProcess() {
  isProcessingBatch = false;
  // Disable pause/resume button
  document.getElementById("pauseResumeBtn").disabled = true;
  document.getElementById("pauseResumeBtn").textContent = "Pause";
  document.getElementById("pauseResumeBtn").classList.remove("resume");

  document.getElementById("batchExtractBtn").disabled = false;
  document.getElementById("faqBtn").disabled = false;
  document.getElementById("clearBtn").disabled = false;
  document.getElementById("downloadBtn").disabled = false;
  document.getElementById("downloadPartialBtn").disabled = false;

  // Clear the batch state as it's completed
  chrome.storage.local.remove("batchState");

  document.getElementById("status").textContent = `Completed processing ${
    csvTopics.length
  } topics! ${
    document.getElementById("autoDownloadCheck").checked
      ? "Excel file downloaded."
      : "Click Download Excel to save."
  }`;

  // Automatically trigger download if auto-download is enabled
  if (document.getElementById("autoDownloadCheck").checked) {
    if (faqData) {
      downloadExcelFile(false); // Download without saveAs dialog
    } else {
      // Load from storage if not in memory
      chrome.storage.local.get("faqData", (result) => {
        if (result.faqData) {
          faqData = result.faqData;
          downloadExcelFile(false); // Download without saveAs dialog
        }
      });
    }
  }
}

// Function to toggle pause/resume of batch processing
function togglePauseResume() {
  const pauseResumeBtn = document.getElementById("pauseResumeBtn");

  if (isPaused) {
    // Resume processing
    isPaused = false;
    pauseResumeBtn.textContent = "Pause";
    pauseResumeBtn.classList.remove("resume");

    // Send message to background to resume
    chrome.runtime.sendMessage({ action: "resumeBatchProcess" });

    document.getElementById("status").textContent = "Resuming batch process...";
  } else {
    // Pause processing
    isPaused = true;
    pauseResumeBtn.textContent = "Resume";
    pauseResumeBtn.classList.add("resume");

    // Send message to background to pause
    chrome.runtime.sendMessage({ action: "pauseBatchProcess" });

    document.getElementById("status").textContent = "Pausing batch process...";
  }
}

// Function to download partial results
function downloadPartialResults() {
  if (faqData && faqData.faq && faqData.faq.length > 0) {
    downloadExcelFile(true);
    document.getElementById("status").textContent =
      "Downloaded partial results";
  } else {
    document.getElementById("status").textContent =
      "No data available to download";
  }
}

document.getElementById("csvFile").addEventListener("change", handleCSVFile);
document
  .getElementById("batchExtractBtn")
  .addEventListener("click", processBatchTopics);
