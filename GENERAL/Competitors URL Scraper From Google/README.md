
---

## **Project Structure (Flowchart)**

```
ROOT
│
├── README.md
├── background.js
├── content.js
├── icon128.png
├── icon16.png
├── input.csv
├── manifest.json
├── popup.html
└── popup.js
```

---

### **Tool Name:** **Competitor URL Extractor**

এই Chrome Extension টি Google search results থেকে Competitors URL লিস্ট অটোমেটিকভাবে extract করার জন্য তৈরি।
এটি **input.csv** থেকে URL নিয়ে batch আকারে Google search করে, search result থেকে competitor URLs সংগ্রহ করে এবং CSV ফাইল হিসেবে আউটপুট দেয়।

---

## **Installation (Short Version)**

1. Chrome এ যান: **chrome://extensions/**
2. উপরের ডানদিকে **Developer mode** enable করুন
3. **Load unpacked** ক্লিক করুন
4. Extension ফোল্ডারটি select করুন

---

## **Input Requirements**

* **input.csv**

* ফাইলে একটি কলাম থাকতে হবে:

  * **url**
* এই `url` কলামের নিচে টার্গেট URL গুলো থাকবে (যেগুলোর competitor URLs সংগ্রহ করা হবে)

* `input.csv` ফাইলটি **extension folder-এর ভেতরেই** থাকতে হবে (extension কোড সরাসরি এখান থেকে ফাইল পড়ে)।

---

## **Usage Steps**

1. নিশ্চিত করুন যে `input.csv` ফাইলটি extension folder-এ আছে এবং এর মধ্যে **url** কলাম সঠিকভাবে রয়েছে।
2. Chrome toolbar থেকে Extension আইকনে ক্লিক করুন।
3. “**Start Extraction**” বাটনে ক্লিক করুন।
4. Popup এর progress bar দেখে প্রক্রিয়া মনিটর করুন।
5. প্রতিটি batch শেষ হলে রেজাল্ট CSV **স্বয়ংক্রিয়ভাবে ডাউনলোড** হবে।

---
