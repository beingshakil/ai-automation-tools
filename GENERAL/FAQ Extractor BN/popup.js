// Updated popup.js with topic name support and data persistence

let faqData = null;

// Load saved data when popup opens
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const result = await chrome.storage.local.get("faqData");
    if (result.faqData) {
      faqData = result.faqData;
      document.getElementById("downloadBtn").disabled = false;
      document.getElementById("status").textContent = `Loaded ${
        result.faqData.faq.length
      } saved FAQ items from ${result.faqData.topic || "previous search"}`;
    }
  } catch (error) {
    console.error("Error loading saved data:", error);
  }
});

// Extract FAQ function
async function extractFAQ() {
  const statusDiv = document.getElementById("status");
  const downloadBtn = document.getElementById("downloadBtn");
  statusDiv.textContent = "Extracting FAQ data...";

  // Get the FAQ quantity value (if provided)
  const faqQuantityInput = document.getElementById("faqQuantity");
  const faqQuantity = faqQuantityInput.value
    ? parseInt(faqQuantityInput.value, 10)
    : null;

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab) {
      statusDiv.textContent = "Error: Cannot find active tab";
      return;
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });

    setTimeout(async () => {
      try {
        const response = await chrome.tabs.sendMessage(tab.id, {
          action: "extractFAQ",
          faqQuantity: faqQuantity, // Pass the quantity value to content.js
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

            downloadBtn.disabled = false;
            const quantityText = faqQuantity
              ? `(requested: ${faqQuantity})`
              : "(all available)";
            statusDiv.textContent = `Extracted ${faq.length} FAQ items ${quantityText} about "${topic}"`;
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
  chrome.storage.local.remove("faqData");
  document.getElementById("downloadBtn").disabled = true;
  document.getElementById("status").textContent = "Data cleared";
}

// Download function
document.getElementById("downloadBtn").addEventListener("click", () => {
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
        </Styles>
        <Worksheet ss:Name="FAQ Data">
          <Table ss:DefaultColumnWidth="150">
            <Column ss:Width="150"/>
            <Column ss:Width="300"/>
            <Column ss:Width="400"/>
            <Column ss:Width="200"/>
            <Row ss:Height="30" ss:StyleID="Header">
              <Cell><Data ss:Type="String">Topic</Data></Cell>
              <Cell><Data ss:Type="String">Question</Data></Cell>
              <Cell><Data ss:Type="String">Answer</Data></Cell>
              <Cell><Data ss:Type="String">Source</Data></Cell>
            </Row>`;

    // Add rows for each topic group
    Object.entries(topicGroups).forEach(([topic, items]) => {
      items.forEach((item, index) => {
        const escapedQuestion = escapeXml(item.question);
        const escapedAnswer = escapeXml(item.answer);
        const escapedSource = escapeXml(item.source);
        const escapedTopic = escapeXml(topic);

        xmlContent += `
              <Row>
                <Cell${
                  index === 0 ? ' ss:StyleID="TopicRow"' : ""
                }><Data ss:Type="String">${escapedTopic}</Data></Cell>
                <Cell><Data ss:Type="String">${escapedQuestion}</Data></Cell>
                <Cell><Data ss:Type="String">${escapedAnswer}</Data></Cell>
                <Cell><Data ss:Type="String">${escapedSource}</Data></Cell>
              </Row>`;
      });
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
      saveAs: true,
    });

    document.getElementById("status").textContent =
      "Excel file created successfully";
  } catch (error) {
    console.error("Error creating download:", error);
    document.getElementById("status").textContent =
      "Error creating download file";
  }
});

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

// Add input field event listener for Enter key
document.getElementById("faqQuantity").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    extractFAQ();
  }
});
