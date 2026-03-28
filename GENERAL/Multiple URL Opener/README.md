## **Project Structure (Flowchart)**

```
Multiple URL Opener
│
├── .github
├── icons
│   ├── icon128.png
│   ├── icon16.png
│   └── icon48.png
├── ICONS_README.md
├── manifest.json
├── popup.html
├── popup.js
├── README.md
└── UI_UPDATES.md
```

---

### **Tool Name:** **URL Opener**

এই Chrome Extension টি ব্যবহারকারীকে একসাথে **মাল্টিপল URL পৃথক ট্যাবে ওপেন** করার সুবিধা দেয়।

এটি:

* টেক্সট বক্সে লাইন-বাই-লাইন URL ইনপুট গ্রহণ করে
* প্রতিটি URL নতুন ট্যাবে ওপেন করে
* কাস্টম **delay** সেট করে প্রতিটি ট্যাব নির্দিষ্ট ব্যবধানে ওপেন করতে পারে
* URL-এ প্রোটোকল না থাকলে স্বয়ংক্রিয়ভাবে `https://` যোগ করে

ম্যানুয়ালভাবে একাধিক লিঙ্ক খুলতে সময় লাগে—এই টুলটি সেই কাজকে দ্রুত, সহজ ও অটোমেটেড করে।

---

## **Installation**

1. Chrome ব্রাউজারে যান: **chrome://extensions/**
2. উপরের ডানদিকে **Developer mode** enable করুন
3. **Load unpacked** এ ক্লিক করুন
4. আপনার কম্পিউটার থেকে **Multiple URL Opener** ফোল্ডারটি সিলেক্ট করুন

---

## **Input Requirements**

* **Accepted Input:** Text (পপআপের টেক্সট বক্সে সরাসরি URL লিখতে হবে)
* **User Input:** প্রতিটি লাইনে একটি করে URL লিখতে হবে
  উদাহরণ:
  `google.com`
  `facebook.com/page`
* **Extra Requirements:**

  * কোনো অতিরিক্ত ফাইল প্রয়োজন নেই
  * তবে `icons` ফোল্ডারে আইকন ফাইলগুলো থাকা আবশ্যক (manifest.json এর জন্য)

---

## **Usage Steps**

1. Chrome toolbar থেকে **URL Opener** এক্সটেনশন আইকনে ক্লিক করুন
2. পপআপ উইন্ডোর টেক্সট বক্সে আপনার URL গুলো টাইপ বা পেস্ট করুন
   (প্রতি লাইনে একটি URL)
3. প্রয়োজন হলে Delay (ms/sec) সেট করুন
4. **Open URLs** বাটনে ক্লিক করুন
5. টুলটি প্রতিটি URL নতুন ট্যাবে ক্রমানুসারে ওপেন করবে

---
