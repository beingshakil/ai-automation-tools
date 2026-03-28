/**
 * Format instructions for AI output
 */

import { ExpectedOutputFormat } from '../../types';

export const OUTPUT_FORMAT_INSTRUCTIONS: Record<ExpectedOutputFormat, string> = {
  table: `
IMPORTANT OUTPUT FORMAT: You MUST format your response as a markdown table INSIDE A SINGLE CODE BLOCK. Use this exact structure:
\`\`\`
| Column1 | Column2 | Column3 |
|---------|---------|---------|
| Data1   | Data2   | Data3   |
\`\`\`

When given multiple inputs, return a markdown table with one row per input.
Keep the table clean and well-formatted with proper alignment.
ALWAYS wrap your entire table output in a single markdown code block.
`,
  json: `
IMPORTANT OUTPUT FORMAT: You MUST format your response as JSON INSIDE A SINGLE CODE BLOCK. Use this structure:
\`\`\`json
[{"keyword": "input1", "result": "your analysis here"}]
\`\`\`

When given multiple inputs, return a JSON array with one object per input, each having "keyword" and "result" keys.
ALWAYS wrap your entire JSON output in a single markdown code block with the json language identifier.
`,
  list: `
IMPORTANT OUTPUT FORMAT: You MUST format your response as a markdown list INSIDE A SINGLE CODE BLOCK:
\`\`\`
- **Item 1**: Description or analysis
  - Detail 1
  - Detail 2
- **Item 2**: Description or analysis
\`\`\`

When given multiple inputs, create one list item per input.
ALWAYS wrap your entire list output in a single markdown code block.
`,
  paragraph: `
IMPORTANT OUTPUT FORMAT: Format your response as plain text paragraphs INSIDE A SINGLE CODE BLOCK.
\`\`\`
Input 1: Your analysis here in 2-3 sentences.

Input 2: Your analysis here in 2-3 sentences.
\`\`\`

Keep each response concise and well-structured.
When given multiple inputs, separate each response with a blank line and clearly label which input each response is for.
ALWAYS wrap your entire output in a single markdown code block.
`,
  auto: '',
};

export function buildSystemPromptWithFormat(
  baseInstruction: string,
  format: ExpectedOutputFormat,
  batchOutputMode?: 'per-keyword' | 'unified'
): string {
  const formatInstruction = OUTPUT_FORMAT_INSTRUCTIONS[format];
  if (!formatInstruction) {
    return baseInstruction;
  }

  // In unified mode, strip per-keyword structuring hints
  if (batchOutputMode === 'unified') {
    const unifiedInstruction = formatInstruction
      .replace(/When given multiple inputs.*$/gm, '')
      .replace(/one row per input/gi, '')
      .replace(/one object per input/gi, '')
      .replace(/one list item per input/gi, '')
      .replace(/separate each response.*$/gm, '')
      .replace(/clearly label which input.*$/gm, '')
      .trim();
    return `${baseInstruction}\n\n${unifiedInstruction}`;
  }

  return `${baseInstruction}\n\n${formatInstruction}`;
}
