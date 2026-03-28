## **Project Structure (Flowchart)** 

```
ROOT
│
├── background.js
├── content.js
├── database.js
├── icons/
├── lib/
├── manifest.json
├── popup.html
├── popup.js
└── urls.csv
```

---

### **Tool Name:**  **Index Request Automation** 

এই Chrome Extension টি Google Search Console ব্যবহার করে **স্বয়ংক্রিয়ভাবে URL indexing request পাঠানোর** জন্য তৈরি।

* `urls.csv` ফাইল থেকে URL গুলো পড়ে
* একে একে Google Search Console এ সাবমিট করে
* প্রতিটি URL-এর জন্য “Request Indexing” অটোমেটেডভাবে ক্লিক করে
* প্রগ্রেস দেখায় (Processing → Completed)

---

## **Installation** 

1. পুরো প্রোজেক্ট ফোল্ডারটি আপনার কম্পিউটারে সেভ করুন
2. Chrome ব্রাউজারে যান: **chrome://extensions/**
3. উপরের ডানদিকে **Developer mode** enable করুন
4. **Load unpacked** ক্লিক করুন
5. এই প্রোজেক্ট ফোল্ডারটি সিলেক্ট করে ওপেন করুন

---

# **Input Requirements**

* **Row 1:** `url` (header)
* **Row 2+**: প্রতিটি লাইনে একটি করে URL দিন যেগুলো ইনডেক্স করতে চান
* ব্রাউজারে অবশ্যই **আপনার Google Search Console অ্যাকাউন্টে লগইন থাকা** লাগবে
* Google Search Console এর “URL Inspection” পেজ ওপেন রাখতে হবে (টুল তখনই কাজ করবে)

---

## **Usage Steps** 

1. ফোল্ডারের `urls.csv` ফাইলটি ওপেন করে ইনডেক্সিং-এর জন্য প্রয়োজনীয় URL লিস্ট যোগ করুন
2. Chrome এ গিয়ে Google Search Console ওপেন রাখুন
3. Browser toolbar থেকে **Index Request Automation** এক্সটেনশনে ক্লিক করুন
4. Popup আসলে **Start** বাটনে ক্লিক করুন
5. টুলটি অটোমেটিকভাবে প্রতিটি URL প্রসেস করবে এবং

   * **Processing**
   * **Completed**
     স্ট্যাটাস দেখাবে





