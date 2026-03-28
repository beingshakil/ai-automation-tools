# AI Web Scraper - Input/Output Guide and Setup (বাংলা)

এই ডকুমেন্টে extension সেটআপ, expected input/output, এবং desired output পাওয়ার নিয়মগুলো বাংলায় ব্যাখ্যা করা হয়েছে। **terms/keywords ইংরেজিতেই রাখা হয়েছে**।

## Quick Setup

1) dependencies install
```
npm install
```

2) extension build
```
npm run build
```

3) Chrome এ load
- `chrome://extensions/` খুলুন
- "Developer mode" চালু করুন
- "Load unpacked" ক্লিক করুন
- `dist` folder সিলেক্ট করুন

## Expected Inputs

### Supported file types
- CSV (`.csv`, `.txt`)
- Excel (`.xlsx`, `.xls`)

### Expected file shape
- প্রথম row কে headers ধরা হয়।
- পরের প্রতিটি row একটি record।
- এক বা একাধিক column সিলেক্ট করে keyword text তৈরি করা হয়।

Example CSV:
```
id,location,extra
4511,Greece Acharnes,foo
4871,Haiti Port-a-Piment,bar
```

### How keywords are formed
- selected column values স্পেস দিয়ে join করে keyword বানানো হয়।
- যদি `id` এবং `location` সিলেক্ট করেন:
  - `4511 Greece Acharnes`

### How Input IDs are detected
Export "ID" column input file থেকে নিচের priority অনুযায়ী নেয়:
1) header ঠিক `id` নামের column (case-insensitive)
2) header নামের ভেতরে `id` আছে এমন column (case-insensitive)
3) selected column value যদি ID-like হয় (short token, numeric বা alphanumeric)
4) প্রথম column value যদি ID-like হয়
5) fallback: row number (1, 2, 3, ...)

Tip: নির্দিষ্ট ID চাইলে column নাম দিন ঠিক `id`।

## Expected Outputs

### Export files
Export format:
- CSV
- XLSX
- Both

প্রতিটি exported row এ থাকে:
- `ID`
- `Platform`
- `Keyword`
- `Success`
- `Timestamp`

এরপর:
- যদি table parsed হয়: `Column_1`, `Column_2`, ...
- যদি table না হয়: `Response` (raw text)

### Output formats (AI থেকে)
Settings -> Output Format থেকে control করবেন।

#### 1) Markdown Table (structured data এর জন্য best)
একটি code block এর ভিতরে pipe table দিন।
```
| Input | Category | Summary | Score |
|-------|----------|---------|-------|
| 4511 Greece Acharnes | Location/Address | Location entry ID 4511 for Acharnes | 7 |
| 4871 Haiti Port-a-Piment | Location/Address | Location entry ID 4871 for Port-a-Piment | 7 |
```

Notes:
- পুরো batch এর জন্য single table দিন।
- যদি এক keyword এর জন্য multiple rows চান, `Input` বা `Keyword` column রাখুন যাতে mapping ঠিক থাকে।

#### 2) JSON Code Block
code block এর ভিতরে JSON array দিন।
```
```json
[{"keyword":"4511 Greece Acharnes","result":"..."},{"keyword":"4871 Haiti Port-a-Piment","result":"..."}]
```
```

#### 3) Markdown List
single code block এর ভিতরে list দিন।
```
- **4511 Greece Acharnes**: Brief analysis
  - Category: Location/Address
```

#### 4) Paragraph
single code block এর ভিতরে plain text paragraph দিন।

## How to Get the Desired Output

### Step-by-step flow
1) File upload (CSV/XLS/XLSX/TXT)।
2) Input columns select করুন (এগুলো দিয়ে keyword তৈরি হবে)।
3) System Instruction নির্বাচন করুন (recommended)।
4) Output Format ঠিক করুন যেটা AI থেকে চান।
5) Save Settings চাপুন।
6) Start Collection দিন।

### System Instructions
System instructions থাকে `src/data/system_instructions.json` এ।
Output format enforce করতে instruction add/edit করতে পারেন।

Markdown Table এর জন্য recommended:
```
You analyze inputs and return results in a markdown table format.
For each input, create a row with columns: Input, Category, Summary, Score (1-10).
IMPORTANT: Always wrap your entire output in a single markdown code block.
```

### Batch size and format
Batch Size > 1 হলে, extension একসাথে multiple keywords পাঠায় (প্রতি line এ 1টা)।

Output এ অবশ্যই প্রতিটি keyword এর result থাকতে হবে:
- JSON output: JSON array, প্রতিটি keyword এর জন্য ১টা item।
- Table output: single table, প্রতিটি keyword এর জন্য ১টা row।

### Multiple rows per keyword (table output)
AI যদি একটি keyword এর জন্য multiple table rows দেয়, extension এগুলো group করবে যখন:
- table এ `Input`, `Keyword`, `Query`, `Term`, `Search`, বা `Phrase` নামে column থাকে, অথবা
- table এ `id` নামে column থাকে

Tip: mismatch এড়াতে সবসময় `Input` বা `Keyword` column রাখুন।

## Troubleshooting

- Output parsed হচ্ছে না:
  - Output Format আর AI output একসাথে match করছে কি না চেক করুন।
  - response single code block এর ভিতরে আছে কিনা দেখুন।
  - Batch Size = 1 দিয়ে test করুন।

- ID ভুল আসছে:
  - input file এ `id` নামে column আছে কি না নিশ্চিত করুন।
  - ID column empty যেন না থাকে।

## Build Commands

```
npm run dev
npm run build
npm run type-check
```
