## **Project Structure (Flowchart)**

```
ROOT
│
├── content.js
├── manifest.json
├── popup.html
├── popup.js
└── styles.css
```

---

### **Tool Name:** **FAQ Data Extractor**

এই Chrome Extension টি Google Search Result পেজের **“People also ask”** সেকশন থেকে স্বয়ংক্রিয়ভাবে প্রশ্ন ও উত্তর (FAQ) সংগ্রহ করার জন্য তৈরি।

এটি:

* “People also ask” ব্লক থেকে প্রশ্ন ও উত্তর এক্সট্র্যাক্ট করে
* ব্যবহারকারী চাইলে নির্দিষ্ট সংখ্যক FAQ সংগ্রহ করতে পারে
* সংগ্রহ করা ডেটা Excel ফরম্যাটে ডাউনলোড করার সুবিধা দেয়
* সম্পূর্ণ প্রক্রিয়া popup ইন্টারফেস থেকে নিয়ন্ত্রণ করা যায়

---

## **Installation**

1. প্রজেক্ট ফোল্ডারটি আপনার কম্পিউটারে সেভ করুন
2. Chrome ব্রাউজারে যান: **chrome://extensions/**
3. উপরের ডানদিকে **Developer mode** enable করুন
4. **Load unpacked** এ ক্লিক করুন
5. প্রজেক্ট ফোল্ডারটি সিলেক্ট করে ওপেন করুন

---

## **Input Requirements**

* **Accepted Input:** Google Search Result Page
  (অবশ্যই “People also ask” সেকশন থাকতে হবে)
* **User Input:** FAQs Quantity (অপশনাল – কতগুলো প্রশ্ন এক্সট্র্যাক্ট করতে চান)
* **Required Files:** `manifest.json`, `content.js`, `popup.js`
  (এক্সটেনশন কাজ করার জন্য এই ফাইলগুলো ফোল্ডারে থাকা জরুরি)

---

## **Usage Steps**

1. Google এ যেকোনো কীওয়ার্ড সার্চ করুন
2. নিশ্চিত করুন “People also ask” সেকশনটি পেজে প্রদর্শিত হয়েছে
3. Chrome toolbar থেকে **FAQ Data Extractor** আইকনে ক্লিক করুন
4. FAQs Quantity বক্সে সংখ্যা লিখুন (খালি রাখলে সব প্রশ্ন আসবে)
5. **Extract FAQ** বাটনে ক্লিক করে প্রসেস শেষ হওয়া পর্যন্ত অপেক্ষা করুন

   * **Processing**
   * **Completed**
     — স্ট্যাটাস মেসেজ দেখাবে
6. কাজ শেষ হলে **Download Excel** বাটনে ক্লিক করে ডেটা সেভ করুন

---
