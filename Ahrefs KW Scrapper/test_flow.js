// Test script to verify the complete flow
// This script can be run in the browser console to test the functionality

console.log("Testing Ahrefs Keyword Scraper Flow");

// Test 1: Check if accumulated data structure is properly initialized
chrome.storage.local.get("accumulatedData", (data) => {
  console.log("Accumulated data structure:", data.accumulatedData);
  
  // Verify structure has all required data types
  const requiredTypes = ["matchingTerms", "clustersByTerms", "parentTopics", "searchSuggestions"];
  const accData = data.accumulatedData || {};
  
  let structureValid = true;
  requiredTypes.forEach(type => {
    if (!accData[type]) {
      console.error(`Missing data type: ${type}`);
      structureValid = false;
    }
  });
  
  if (structureValid) {
    console.log("✓ Accumulated data structure is valid");
  } else {
    console.error("✗ Accumulated data structure is invalid");
  }
});

// Test 2: Check if current country and indices are properly set
chrome.storage.local.get(["currentCountryIndex", "currentGroupIndex", "groupedKeywords"], (data) => {
  console.log("Current indices:", {
    countryIndex: data.currentCountryIndex,
    groupIndex: data.currentGroupIndex
  });
  
  const countries = Object.keys(data.groupedKeywords || {});
  if (countries.length > 0) {
    const currentCountry = countries[data.currentCountryIndex || 0];
    console.log(`Current country: ${currentCountry}`);
    
    const groups = data.groupedKeywords[currentCountry] || [];
    console.log(`Total groups for ${currentCountry}: ${groups.length}`);
    console.log(`Current group index: ${data.currentGroupIndex || 0}`);
    
    if (data.currentGroupIndex >= groups.length) {
      console.log("✓ All groups for current country have been processed");
    } else {
      console.log(`✗ Still have ${groups.length - (data.currentGroupIndex || 0)} groups to process`);
    }
  } else {
    console.log("No countries found in groupedKeywords");
  }
});

// Test 3: Simulate data consolidation
console.log("To test data consolidation, you can run:");
console.log("consolidateCountryData('TestCountry', () => console.log('Consolidation complete'))");

// Test 4: Check if all functions are available
const requiredFunctions = [
  "appendDataToAccumulator",
  "downloadCSV",
  "consolidateCountryData",
  "downloadConsolidatedCSV",
  "checkAndProcessNext"
];

let functionsValid = true;
requiredFunctions.forEach(funcName => {
  if (typeof window[funcName] === "function") {
    console.log(`✓ Function ${funcName} is available`);
  } else {
    console.error(`✗ Function ${funcName} is missing`);
    functionsValid = false;
  }
});

if (functionsValid) {
  console.log("✓ All required functions are available");
} else {
  console.error("✗ Some functions are missing");
}

console.log("Test complete. Check the console output for any errors.");
