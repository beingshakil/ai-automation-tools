## **Project Structure (Flowchart)**

```
FB AUTO JOB POST
│
├── Fb Content URLS.xlsx
├── JOB POST.jpg
├── JOB POST.png
├── background.js
├── content.js
├── icon128.png
├── icon16.png
├── icon48.png
├── manifest.json
├── merge-files.js
├── merge-files.ps1
├── merged_files_output.txt
├── popup.html
├── popup.js
├── resources.txt
├── styles.css
└── xlsx.full.min.js
```

---

### **Tool Name:****Facebook Auto Job Post**

### **Overview:**

এই Chrome Extension টি Facebook এ অটোমেটেডভাবে জব পোস্ট ম্যানেজমেন্টের কাজ করে। এটি:

* পেন্ডিং পোস্ট অটোমেটিক ডিলিট করতে পারে
* গ্রুপে অটো-জয়েন করতে পারে
* Excel ডাটার ওপর ভিত্তি করে নতুন জব পোস্ট তৈরি করতে পারে
* Batch processing + cooldown delay সাপোর্ট করে
* Excel ফাইল ব্যবহার করে সম্পূর্ণ workflow অটো রান করে

Facebook Marketplace / Groups এ নিয়মিত জব পোস্ট করা বা মেইনটেইন করার জন্য এটি খুবই কার্যকর।

---

## **Installation**

1. Chrome এ যান → **chrome://extensions/**
2. উপরের ডান দিকে **Developer mode** অন করুন
3. **Load unpacked** সিলেক্ট করুন
4. **FB AUTO JOB POST** ফোল্ডারটি নির্বাচন করুন

---

## **Input Requirements**

* **Fb Content URLS.xlsx**

  * এটি অবশ্যই মূল (ROOT) ফোল্ডারে থাকতে হবে


Excel ফাইলে নিচের কলামগুলো থাকা বাধ্যতামূলক:

**URL**: পেন্ডিং পোস্ট ডিলিট করার লিংক                |
**Group Link**: গ্রুপ জয়েন / জব পোস্ট করার জন্য গ্রুপের লিংক

অতিরিক্ত কন্টেন্ট (যেমন পোস্ট টেক্সট, ইমেজ) resources.txt বা popup interface এর মাধ্যমে সিলেক্ট করা যেতে পারে।

---

## **Usage Steps**

1. Chrome toolbar থেকে **Facebook Auto Job Post** আইকনে ক্লিক করুন

2. আপনার প্রয়োজনীয় অ্যাকশন নির্বাচন করুন:

   * **Delete Pending Posts**
   * **Join Groups**
   * **Create Job Posts**

3. **Batch Size** সেট করুন

   * কতগুলো অ্যাকশন একসাথে চলবে

4. **Cooldown (min)** সেট করুন

   * প্রতিটি ব্যাচের মাঝে কত মিনিট বিরতি দিবে

5. **Range Settings**

   * **From Row** এবং **To Row** দিয়ে কোন সারি থেকে Excel ডাটা প্রসেস হবে ঠিক করুন

6. **Job Post Dropdown** (যদি Create Posts মোড ব্যবহার করেন)

   * পোস্ট টেমপ্লেট বা জব টাইপ নির্বাচন করুন

7. সবশেষে **Start** বাটনে ক্লিক করুন

   * Extension স্বয়ংক্রিয়ভাবে Facebook পেজে কাজ শুরু করবে
   * সম্পূর্ণ প্রসেস শেষ হলে আপনাকে নোটিফাই করবে

---
