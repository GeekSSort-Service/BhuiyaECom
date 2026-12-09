// Courier settings (screens/Couriers.tsx, couriers.ts): is each courier working, on or off, and its store number.
import type { Dict } from "../types"

export default {
  // how a courier stands (couriers.ts)
  "Not connected": "চালু নেই",
  "Switched off": "বন্ধ করা আছে",
  "Almost ready": "প্রায় তৈরি",
  "Keys are set on the server": "সার্ভারে কী (key) দেওয়া আছে",
  "Has a problem": "সমস্যা আছে",
  "Working": "চলছে",
  "Add {keys} on the server. Until then Book records a test parcel and calls nobody.":
    "সার্ভারে {keys} যোগ করুন। ততক্ষণ \"বুক\" চাপলে শুধু একটা টেস্ট পার্সেল লেখা হবে, কুরিয়ারের কাছে কিছু যাবে না।",
  "No parcel can be booked with {name}. Parcels already booked are still followed.":
    "{name}-এ কোনো পার্সেল বুক করা যাবে না। আগে বুক করা পার্সেলগুলোর খোঁজ রাখা চলবে।",
  "Enter your store ID, then test the keys.": "আপনার স্টোর আইডি দিন, তারপর কী (key) টেস্ট করুন।",
  "Press Test the keys to see that the courier accepts them.": "কুরিয়ার কী (key) মেনে নেয় কি না দেখতে \"কী টেস্ট করুন\" চাপুন।",
  "Could not reach {name}. Try again in a minute.": "{name}-এর সাথে যোগাযোগ হয়নি। এক মিনিট পরে আবার চেষ্টা করুন।",
  "{name} did not accept the keys: {message}": "{name} কী (key) মেনে নেয়নি: {message}",
  "The keys work; enter your store ID.": "কী (key) কাজ করছে; আপনার স্টোর আইডি দিন।",
  "Send parcels from the order desk.": "অর্ডার পেজ থেকে পার্সেল পাঠান।",
  "Send parcels from the order desk. Balance {amount}.": "অর্ডার পেজ থেকে পার্সেল পাঠান। ব্যালেন্স {amount}।",

  "{n} order updated": "{n}টি অর্ডার আপডেট হয়েছে",
  "{n} orders updated": "{n}টি অর্ডার আপডেট হয়েছে",
  "No courier changes": "কুরিয়ারের কোনো নতুন খবর নেই",
  "No parcel to check": "দেখার মতো কোনো পার্সেল নেই",
  "Courier settings": "কুরিয়ার সেটিংস",
  "Is your courier working? Switch it on or off and give its store number. Keys are set on the server.":
    "আপনার কুরিয়ার চলছে কি? চালু বা বন্ধ করুন, আর স্টোর নম্বর দিন। কী (key) সার্ভারে দেওয়া হয়।",
  "Check courier updates": "কুরিয়ারের আপডেট দেখুন",
  "Parcels on their way are checked with the courier every {n} minutes. The first courier is the one the order desk books.":
    "পথে থাকা পার্সেলের খবর প্রতি {n} মিনিটে কুরিয়ারের কাছ থেকে নেওয়া হয়। অর্ডার পেজ প্রথম কুরিয়ারেই বুক করে।",
  "{courier} saved": "{courier} সেভ হয়েছে",
  "Default": "প্রথম পছন্দ",
  "Test system": "টেস্ট সিস্টেম",
  "On": "চালু",
  "Off": "বন্ধ",
  "Your stores: {stores}": "আপনার স্টোর: {stores}",
  "Store ID": "স্টোর আইডি",
  "saved here": "এখানে সেভ করা",
  "from the server: {id}": "সার্ভার থেকে: {id}",
  "needed": "দরকার",
  "Your store number at the courier": "কুরিয়ারে আপনার স্টোর নম্বর",
  "Save": "সেভ করুন",
  "Test the keys": "কী টেস্ট করুন",
  "Switch off": "বন্ধ করুন",
  "Tap again: no parcel can be booked": "আবার চাপুন: কোনো পার্সেল বুক করা যাবে না",
  "Switch on": "চালু করুন",
  "Your status-update address": "আপনার স্ট্যাটাস-আপডেট ঠিকানা",
  "Connected": "সংযুক্ত",
  "Copy": "কপি",
  "Address copied": "ঠিকানা কপি হয়েছে",
  "Could not copy": "কপি করা গেল না",
  "Paste it in the courier's settings: each parcel then moves here as soon as the courier knows.": "কুরিয়ারের সেটিংসে এটি বসান: কুরিয়ার জানামাত্র প্রতিটি পার্সেলের খবর এখানে চলে আসবে।",
  "Not connected: add {keys} on the server, then paste this address in the courier's settings.": "সংযুক্ত নয়: সার্ভারে {keys} যোগ করুন, তারপর এই ঠিকানা কুরিয়ারের সেটিংসে বসান।",
} satisfies Dict
