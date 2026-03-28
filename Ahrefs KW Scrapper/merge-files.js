/**
 * Script to merge all project files with their filenames into a single text output file
 */

const fs = require("fs");
const path = require("path");

// Configuration
const OUTPUT_FILE = "merged_files_output.txt";
const EXCLUDE_FILES = [
  "merged_files_output.txt", // Don't include the output file itself
  "merge-files.js", // Don't include this script
  "node_modules", // Exclude node_modules if exists
  ".git", // Exclude .git if exists
  "xlsx.full.min.js",
  "HTML-ELEMENTS.md",
  "parse_keyword_table.js",
  "parse_parent_table.js",
  "parse_terms_table.js",
  "test_flow.js",
  "parse_search_suggestions_table.js",
  "output_parent_table.csv",
  "output_terms_table.csv",
  "output_search_suggestions.csv",
  "output_keyword_table.csv",
  "output_clusters_by_terms.csv",
  "output_suggestions_table_data.csv",
  "output_terms_table_data.csv",
  "output_keyword_table_data.csv",
  "output_clusters_by_terms_data.csv",
  "output_suggestions_table_data.csv",
  "output_terms_table_data.csv",
  "output_keyword_table_data.csv",
  "output_clusters_by_terms_data.csv",
];

// File extensions to include (text-based files)
const INCLUDE_EXTENSIONS = [
  ".js",
  ".json",
  ".html",
  ".css",
  ".txt",
  ".md",
  ".xml",
  ".yaml",
  ".yml",
  ".ts",
  ".tsx",
  ".jsx",
  ".vue",
  ".py",
  ".java",
  ".cpp",
  ".c",
  ".h",
  ".hpp",
  ".cs",
  ".php",
  ".rb",
  ".go",
  ".rs",
  ".swift",
  ".kt",
  ".scala",
  ".sh",
  ".bat",
  ".ps1",
];

// Binary file extensions to exclude
const EXCLUDE_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".svg",
  ".webp", // Images
  ".xlsx",
  ".xls",
  ".doc",
  ".docx",
  ".pdf",
  ".zip",
  ".rar", // Documents/Archives
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin", // Binaries
  ".woff",
  ".woff2",
  ".ttf",
  ".eot", // Fonts
  ".mp3",
  ".mp4",
  ".avi",
  ".mov",
  ".wav", // Media
];

/**
 * Check if a file should be included
 */
function shouldIncludeFile(filePath) {
  const fileName = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();

  // Check exclude list
  if (EXCLUDE_FILES.some((excluded) => fileName.includes(excluded))) {
    return false;
  }

  // Check binary extensions
  if (EXCLUDE_EXTENSIONS.includes(ext)) {
    return false;
  }

  // If it has an extension, check if it's in include list
  if (ext && INCLUDE_EXTENSIONS.includes(ext)) {
    return true;
  }

  // If no extension, check if it's a known text file
  const knownTextFiles = [
    "manifest",
    "README",
    "LICENSE",
    ".gitignore",
    ".env",
  ];
  if (knownTextFiles.some((known) => fileName.includes(known))) {
    return true;
  }

  // Include files without extensions (might be config files)
  return !ext || ext === "";
}

/**
 * Read all files in directory recursively
 */
function getAllFiles(dirPath, arrayOfFiles = []) {
  const files = fs.readdirSync(dirPath);

  files.forEach((file) => {
    const filePath = path.join(dirPath, file);

    try {
      if (fs.statSync(filePath).isDirectory()) {
        // Skip excluded directories
        if (!EXCLUDE_FILES.some((excluded) => file.includes(excluded))) {
          arrayOfFiles = getAllFiles(filePath, arrayOfFiles);
        }
      } else {
        if (shouldIncludeFile(filePath)) {
          arrayOfFiles.push(filePath);
        }
      }
    } catch (error) {
      console.warn(`Warning: Could not process ${filePath}: ${error.message}`);
    }
  });

  return arrayOfFiles;
}

/**
 * Read file content safely
 */
function readFileContent(filePath) {
  try {
    const content = fs.readFileSync(filePath, "utf8");
    return content;
  } catch (error) {
    return `[ERROR: Could not read file - ${error.message}]\n`;
  }
}

/**
 * Main function to merge files
 */
function mergeFiles() {
  const projectRoot = process.cwd();
  console.log(`📁 Scanning directory: ${projectRoot}\n`);

  // Get all files
  const allFiles = getAllFiles(projectRoot);

  if (allFiles.length === 0) {
    console.log("❌ No files found to merge.");
    return;
  }

  console.log(`✅ Found ${allFiles.length} file(s) to merge:\n`);
  allFiles.forEach((file, index) => {
    const relativePath = path.relative(projectRoot, file);
    console.log(`  ${index + 1}. ${relativePath}`);
  });

  console.log(`\n📝 Merging files into ${OUTPUT_FILE}...\n`);

  // Create output content
  let outputContent = "";
  outputContent += "=".repeat(80) + "\n";
  outputContent += "PROJECT FILES MERGED OUTPUT\n";
  outputContent += `Generated: ${new Date().toLocaleString()}\n`;
  outputContent += `Project Root: ${projectRoot}\n`;
  outputContent += `Total Files: ${allFiles.length}\n`;
  outputContent += "=".repeat(80) + "\n\n";

  // Process each file
  allFiles.forEach((filePath, index) => {
    const relativePath = path.relative(projectRoot, filePath);
    const fileName = path.basename(filePath);
    const fileContent = readFileContent(filePath);

    outputContent += "\n" + "=".repeat(80) + "\n";
    outputContent += `FILE ${index + 1}/${allFiles.length}: ${relativePath}\n`;
    outputContent += `File Name: ${fileName}\n`;
    outputContent += `Full Path: ${filePath}\n`;
    outputContent += `File Size: ${fs.statSync(filePath).size} bytes\n`;
    outputContent += "=".repeat(80) + "\n\n";
    outputContent += fileContent;
    outputContent += "\n\n";

    console.log(`  ✓ Processed: ${relativePath}`);
  });

  // Add footer
  outputContent += "\n" + "=".repeat(80) + "\n";
  outputContent += "END OF MERGED FILES\n";
  outputContent += `Total Files Merged: ${allFiles.length}\n`;
  outputContent += `Generated: ${new Date().toLocaleString()}\n`;
  outputContent += "=".repeat(80) + "\n";

  // Write output file
  try {
    fs.writeFileSync(OUTPUT_FILE, outputContent, "utf8");
    const outputSize = fs.statSync(OUTPUT_FILE).size;
    console.log(
      `\n✅ Successfully merged ${allFiles.length} file(s) into ${OUTPUT_FILE}`
    );
    console.log(`📊 Output file size: ${(outputSize / 1024).toFixed(2)} KB\n`);
  } catch (error) {
    console.error(`\n❌ Error writing output file: ${error.message}`);
    process.exit(1);
  }
}

// Run the script
if (require.main === module) {
  mergeFiles();
}

module.exports = { mergeFiles };
