## **Project Structure**

```
ROOT
│
├── input.csv
├── README.md
├── background.js
├── content.js
├── manifest.json
├── popup.css
├── popup.html
└── popup.js
```

---

### **Tool Name:** **Keyword Planner Scraper**

### **Overview:**

এই Chrome Extensionটি Google Ads Keyword Planner থেকে স্বয়ংক্রিয়ভাবে ডেটা স্ক্র্যাপ করে।
এটি ইনপুট CSV ফাইল থেকে কীওয়ার্ড সংগ্রহ করে ব্যাচ আকারে সার্চ চালায় এবং ফলাফল (Search Volume + Keyword Ideas) নতুন CSV আকারে এক্সপোর্ট করে।

## **Installation**

1. Chrome এ যান: **chrome://extensions/**
2. উপরের ডানদিকে **Developer mode** অন করুন
3. **Load unpacked** ক্লিক করুন
4. আপনার **kw planner scrapper** ফোল্ডারটি সিলেক্ট করুন

---

## **Input Requirements**

- Input CSV অবশ্যই **ROOT ডিরেক্টরিতে** থাকতে হবে
- ফাইলের নাম অবশ্যই: **input.csv**
- **প্রথম কলামেই** কীওয়ার্ড লিস্ট দিতে হবে
- **Row 1 = Header**, তাই main কীওয়ার্ডগুলো **Row 2 থেকে শুরু** হবে
- কোড সরাসরি এখান থেকেই ফাইল রিড করে (পাথ হার্ড-কোডেড)

---

## **Usage Steps**

1. **input.csv** ওপেন করে আপনার টার্গেট কীওয়ার্ড যুক্ত করুন এবং সেভ করুন।
2. উপরের ধাপ অনুসারে **Extension লোড করুন**।
3. [Keyword Planner](https://ads.google.com/nav/selectaccount?euid=1191889630&__u=6311445870&authuser=1&dst=/aw/keywordplanner/&f.sid=-4746175445281354105&sourceid=emp&subid=bd-en-gdn-awa-pr-a-pmx!o3~CjwKCAiA24XJBhBXEiwAXElO34LciAq3ol985B56UE2iXNQZKjg1nluEyIQ1paVQLpjoNh8EMG2X0xoCtggQAvD_BwE~~~21215869349~) Open and Login করুন।
4. ব্রাউজারের Extension আইকনে ক্লিক করে **Popup খুলুন**।
5. **Row Range** এবং **Keywords per Search** প্রয়োজন অনুযায়ী সেট করুন।
6. **Start** চাপুন এবং অটোমেশন শেষ হওয়া পর্যন্ত অপেক্ষা করুন।
7. কাজ শেষ হলে **Download** ক্লিক করে স্ক্র্যাপ করা CSV ডাউনলোড করুন or Auto Download হবে।
