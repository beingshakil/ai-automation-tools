## **Project Structure (Flowchart)**

```
ROOT
│
├── background.js
├── content.js
├── manifest.json
├── popup.html
├── popup.js
└── styles.css
```

---

### **Tool Name:** **FAQ Data Extractor**

এই Chrome Extension টি Google Search-এর **“People Also Ask”** সেকশন থেকে স্বয়ংক্রিয়ভাবে **FAQ (Questions + Answers)** সংগ্রহ করে।

* "People Also Ask" থেকে প্রশ্ন ও উত্তর এক্সট্র্যাক্ট করে
* পাশাপাশি **Related Searches** সংগ্রহ করে
* Single Search এবং Batch Search—দুই মোডে কাজ করতে পারে
* সংগ্রহ করা সব ডেটা একটি **Excel ফাইলে সেভ** করতে দেয়

ম্যানুয়ালি FAQ স্ক্র্যাপ করার পরিবর্তে এটি পুরো প্রক্রিয়াটি অটোমেট করে দ্রুত ডেটা সংগ্রহে সহায়তা করে।

---

## **Installation**

1. প্রোজেক্ট ফোল্ডারটি ডাউনলোড করে আনজিপ করুন
2. Chrome ব্রাউজারে যান: **chrome://extensions/**
3. উপরের ডানদিকে **Developer mode** অন করুন
4. **Load unpacked** বাটনে ক্লিক করুন
5. ডাউনলোড করা ফোল্ডারটি সিলেক্ট করুন

---

## **Input Requirements**

এই টুলটি ব্যবহারের জন্য দুটি ইনপুট পদ্ধতি রয়েছে:

### **1. Manual Search (Single Topic)**

* কোনো ফাইলের প্রয়োজন নেই
* সরাসরি Google Search Result পেজ থেকেই ডেটা এক্সট্র্যাক্ট করা হবে

### **2. Batch Processing (CSV)**

* একটি `.csv` ফাইল প্রয়োজন
* **CSV Format:**

  * প্রথম কলামে টপিক/কিওয়ার্ড লিস্ট থাকতে হবে
  * প্রতিটি সারিতে একটি টপিক

---

## **Usage Steps**

### **Method 1: Single Topic Extraction**

1. Google-এ গিয়ে আপনার কাঙ্ক্ষিত টপিক সার্চ করুন
2. Chrome toolbar থেকে **FAQ Data Extractor** আইকনে ক্লিক করুন
3. “Number of FAQs to collect” বক্সে সংখ্যা লিখুন (ফাঁকা রাখলে সব FAQ সংগ্রহ হবে)
4. **Extract FAQ** বাটনে ক্লিক করুন
5. প্রসেস শেষ হলে **Download Excel** বাটনটি সক্রিয় হবে — ক্লিক করে ফাইল ডাউনলোড করুন

---

### **Method 2: Batch Processing (CSV)**

1. এক্সটেনশন আইকনে ক্লিক করে popup ওপেন করুন
2. “**Step 2: Batch Processing**” সেকশনে **Upload Topics CSV** থেকে আপনার `.csv` ফাইল আপলোড করুন
3. ফাইল লোড হলে **Process CSV Topics** বাটনে ক্লিক করুন
4. টুলটি স্বয়ংক্রিয়ভাবে প্রতিটি টপিক সার্চ করে প্রয়োজনীয় ডেটা সংগ্রহ করবে
5. প্রসেস শেষে Excel ফাইল ডাউনলোডের অপশন দেখাবে

---
