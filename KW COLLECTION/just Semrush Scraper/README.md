## **Project Structure (Flowchart)**

> Start/Stop behavior: Scraping only runs after you press **Start** in the popup. In **Stopped/Ready** state, the extension will not auto-redirect from `smrs.digitavision.com/home` and will not start Organic Research by itself.

```
ROOT
│
├── background.js
├── content.js
├── google_content.js
├── icon128.png
├── icon16.png
├── input.csv
├── input.csv.csv
├── manifest.json
├── options.html
├── options.js
├── popup.html
├── popup.js
├── README.md
└── styles.css
```

---

### **Tool Name:** **URLs Extractor and SEMrush KW Scraper**

### **Overview:**

এই Chrome Extension টি SEMrush থেকে স্বয়ংক্রিয়ভাবে **URL → Keyword List → Volume → Traffic Data** স্ক্র্যাপ করে।
এটি:

* অটোমেটিক পেজিনেশন সাপোর্ট করে
* বাল্ক URL প্রসেসিং করতে পারে
* স্ক্র্যাপ করা keyword ও traffic metrics CSV আকারে এক্সপোর্ট করে
* SEMrush UI-এর সাথে ইন্টারঅ্যাক্ট করতে content scripts ব্যবহার করে

এই টুলটি কিওয়ার্ড রিসার্চ, URL-ভিত্তিক বিশ্লেষণ এবং ট্রাফিক অ্যানালাইসিসের কাজকে দ্রুত ও অটোমেটেড করে।

---

# **Installation**

1. Chrome ব্রাউজারে যান → **chrome://extensions/**
2. উপরের ডান কোণায় **Developer mode** অন করুন
3. **Load unpacked** ক্লিক করুন
4. **semrush scrapper** ফোল্ডারটি সিলেক্ট করুন

---

# **Input Requirements**

* প্রথম লাইনে অবশ্যই একটি হেডার থাকতে হবে:

  * `url` বা `urls`
* হেডারের নিচে প্রতিটি লাইনে একটি করে URL অথবা keyword source URL থাকবে

* **input.csv.csv**

  * এটি ডিফল্ট ইনপুট ফাইল হিসেবে লোড হয়
  * চাইলে popup থেকে অন্য CSV ফাইল আপলোড করতে পারবেন

---

# **Usage Steps**

1. Chrome toolbar থেকে Extension টি পিন করুন এবং আইকনে ক্লিক করুন
2. যদি `input.csv.csv` ফোল্ডারে থাকে, এটি **স্বয়ংক্রিয়ভাবে লোড হবে**
3. নতুন ফাইল ব্যবহার করতে চাইলে → **Load CSV** বাটনে ক্লিক করুন
4. “**Start Extraction**” বাটনে ক্লিক করুন
5. প্রসেস চলাকালীন:

   * “Pause” করে থামানো যাবে
   * Progress popup এ দেখা যাবে
6. Extraction সম্পন্ন হলে → **Download CSV** ক্লিক করে ফলাফল সেভ করুন
