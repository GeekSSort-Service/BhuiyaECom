// The print pop-up's own toolbar and warnings (screens/Print.tsx, screens/Receipt.tsx). The invoices, packing slips,
// labels and receipts themselves are for the customer and the courier: they stay English with Western digits.
import type { Dict } from "../types"

export default {
  "Invoice": "ইনভয়েস",
  "Packing slip": "প্যাকিং স্লিপ",
  "Delivery label": "ডেলিভারি লেবেল",
  "{doc} #{number}": "{doc} #{number}",
  "{doc} × {n}": "{doc} × {n}",
  "{n} order": "{n}টি অর্ডার",
  "{n} orders": "{n}টি অর্ডার",
  "loading…": "লোড হচ্ছে…",
  "Print": "প্রিন্ট",
  "Close": "বন্ধ করুন",
  "name": "নাম",
  "phone": "ফোন",
  "address": "ঠিকানা",
  "The shop's {fields} is not set, so it is not printed.": "শপের {fields} দেওয়া নেই, তাই প্রিন্টে আসবে না।",
  "The shop's {fields} are not set, so they are not printed.": "শপের {fields} দেওয়া নেই, তাই প্রিন্টে আসবে না।",
  "Add in Settings": "সেটিংসে যোগ করুন",
  '{numbers} is cancelled: printed with "CANCELLED" across.': "{numbers} ক্যানসেল হয়েছে: পাতার ওপর আড়াআড়ি \"CANCELLED\" লেখা থাকবে।",
  '{numbers} are cancelled: printed with "CANCELLED" across.': "{numbers} ক্যানসেল হয়েছে: পাতার ওপর আড়াআড়ি \"CANCELLED\" লেখা থাকবে।",
  "None of these orders was found.": "এই অর্ডারগুলোর একটাও পাওয়া যায়নি।",
  "Receipt": "রসিদ",
  "Receipt {receipt}": "রসিদ {receipt}",
} satisfies Dict
