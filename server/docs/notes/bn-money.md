# bn-money: Bangla for the money and marketing screens

Screens: Expenses, Reports, Tax, History, Customers, Loyalty, Discounts, AutoSales, Ads. One file of words per screen in
`admin/src/lang/bn/` (expenses, reports, tax, history, customers, loyalty, discounts, autosales, ads).

- Default chosen: page names follow `bn/shell.ts` (খরচ, রিপোর্ট, ভ্যাট/ট্যাক্স, হিস্ট্রি, কাস্টমার, লয়্যালটি পয়েন্ট, ডিসকাউন্ট কোড, বিজ্ঞাপন).
- Default chosen: amounts, counts, rates, percentages and dates for reading use Bangla digits; codes (discount and voucher codes), phone numbers, order numbers, campaign names, link tags, currency codes, keyboard keys (1–9, Enter) and anything typed back into a box stay Western. Error texts that give an example to type ("like 15 or 7.5") keep Western digits.
- Default chosen: the Reports downloads (Excel/CSV) are unchanged and stay English.
- Default chosen: on Customers, an order's badge used to show the raw status code ("pending"); it now shows the same words as the Orders screen ("Waiting for the call"), so it can be translated. This changes the English too.
- Default chosen: Reports used to build the running-cost names from the code ("Payment fees", "Stock purchase other"); the same English is now written out per code so it can be translated. English shows the same as before.
- Default chosen: on Ads, the channel names and the visit steps come from the server in English; the screen now looks them up by their code, so they show in Bangla. An unknown code still shows the server's words.
- Default chosen: History line titles come from the server; they pass through `known()`, so any title that gets Bangla later shows in Bangla. None have Bangla today (they are sentences built on the server).
- Owner to decide: "Could not reach Meta" (Ads, from the server) stays English: it belongs in `bn/server.ts`, a shared file this pass did not edit.
- Owner to decide: wording choices to review: "টেকসই/টিকেছে" for orders that stayed (not cancelled or returned), "অটো সেল" for automatic sales, "হাতে বদলানো" for points adjusted by hand.
