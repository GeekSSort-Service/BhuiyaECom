// Words every screen shares: the kit pieces (lists, panels, notices), loading and the connection. A screen's own words
// go in its own file, not here (README.md).
import type { Dict } from "../types"

export default {
  "Loading…": "লোড হচ্ছে…",
  "Loading": "লোড হচ্ছে",
  "Close": "বন্ধ করুন",
  "Close this message": "এই মেসেজটি বন্ধ করুন",
  "Previous page": "আগের পেজ",
  "Next page": "পরের পেজ",
  "{from}–{to} of {count}": "{count}টির মধ্যে {from}–{to}",
  "Try again": "আবার চেষ্টা করুন",
  "Sign out": "সাইন আউট",
  "Back": "পেছনে",
  // the phone camera as a barcode scanner (kit.tsx)
  "Scan": "স্ক্যান",
  "Scan with the camera": "ক্যামেরা দিয়ে স্ক্যান",
  "Point the camera at the barcode": "বারকোডের দিকে ক্যামেরা ধরুন",
  "The camera did not open. Allow the camera for this site in the browser, then try again.": "ক্যামেরা খোলেনি। ব্রাউজারে এই সাইটকে ক্যামেরা ব্যবহারের অনুমতি দিয়ে আবার চেষ্টা করুন।",
  "Could not reach the server. Check the connection and try again.": "সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।",
  // a number box that saves itself (save-box.tsx)
  "Saving": "সেভ হচ্ছে",
  "Saved": "সেভ হয়েছে",
  "One less: {label}": "একটি কম: {label}",
  "One more: {label}": "একটি বেশি: {label}",
  // the month and year picker (month-picker.tsx)
  "{label}: month": "{label}: মাস",
  "{label}: year": "{label}: বছর",
  "No month": "কোনো মাস না",
  "Year": "বছর",
  "January": "জানুয়ারি",
  "February": "ফেব্রুয়ারি",
  "March": "মার্চ",
  "April": "এপ্রিল",
  "May": "মে",
  "June": "জুন",
  "July": "জুলাই",
  "August": "আগস্ট",
  "September": "সেপ্টেম্বর",
  "October": "অক্টোবর",
  "November": "নভেম্বর",
  "December": "ডিসেম্বর",
} satisfies Dict
