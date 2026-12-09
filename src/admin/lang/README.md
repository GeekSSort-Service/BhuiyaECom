# Bangla for the admin screens

One language at a time for every screen: English or Bangla (বাংলা). The owner picks it in **Settings → Appearance**;
the server keeps it for the shop (`GET /admin/language` for everyone signed in, `POST /admin/language` for the owner,
with a History line), and this browser keeps a copy (`localStorage["shop-admin-lang"]`) so the next visit starts in
the right language. `<html lang>` follows.

No library. A text is looked up **by its English words**, so anything without Bangla yet simply shows in English.

## Adding Bangla to one screen (no shared file to edit)

1. **Make the screen's file of words**: `admin/src/lang/bn/<area>.ts`, named after the screen (`orders.ts`,
   `counter.ts`, `products.ts`). Add it to the list in `bn/index.ts` (a test fails if a file is missing from it).

   ```ts
   import type { Dict } from "../types"

   export default {
     "Orders": "অর্ডার",
     "Confirm": "কনফার্ম",
     "{n} orders waiting": "{n}টি অর্ডার অপেক্ষায়",
   } satisfies Dict
   ```

2. **Wrap the screen's texts** at the place they are drawn. At the top of the screen's file:

   ```tsx
   import { words } from "../lang"
   const t = words("orders")          // the same name as the file

   <h1>{t("Orders")}</h1>
   <input placeholder={t("Search by name or phone")} aria-label={t("Search by name or phone")} />
   toast(t("Order confirmed"))
   ```

   `words("orders")` looks in `bn/orders.ts` first, then `bn/common.ts`, then every other file. So two screens may
   translate the same English differently, and neither needs to edit the other's file or `common.ts`.

3. Run `npm run check`. The test `lang/lang.test.ts` checks every file of words (see below).

That is all. Do not edit `lang/index.tsx`, `bn/common.ts` or another screen's file to add your own words: put them in
yours, even ones that are also in common (yours win on your screen).

## The rules that keep it working

- **Whole sentences, never pieces.** Bangla puts words in another order. Not `` `${n} ${t("orders")}` `` but
  `t("{n} orders", { n })`. A number given as a placeholder gets Bangla digits by itself.
- **One and many**: `t.count(n, "{n} order", "{n} orders")`. Give both English texts Bangla (often the same Bangla).
- **A piece of the page inside a sentence** (bold, a link): `t.node("Signed in until {time}", { time: <strong>{at}</strong> })`.
- **Call `t()` where the text is drawn**, never when a file loads. A list made once at the top of a file
  (`const TABS = [["all", "All orders"]]`) keeps its English; write `t(label)` where it is shown. Then the screen
  changes language at once and the existing tests, which read the English, keep passing.
- **The key is the English exactly**: the same letters, spaces and punctuation (`…` is not `...`). Placeholders in
  the Bangla must be the same as in the English.
- **Leave these in English / Western digits**: what the server stores or searches (status codes, keys), anything typed
  back into a box, phone numbers, order numbers, barcodes and SKUs, the customer's printouts (invoice, receipt, labels:
  they use `takaPrinted`), and files that are downloaded.
- **Not a string?** Product names, customer names and anything else the shop typed are never translated.

## Numbers, money and dates

In Bangla mode amounts and counts are shown with **Bangla digits and lakh commas**: ৳১,০২,৬৪০.

- Money: `takaShown(paisa)` (`money.ts`) already follows the language. Printouts use `takaPrinted` (always Western).
- A count on its own: `num(n)`; any text with digits (`"3–5 days"`): `digits(text)`.
- A date or time for reading: `when(iso, { day: "numeric", month: "short" })` (Dhaka time, Bangla month names in
  Bangla mode), or pass `locale()` where the screen calls `toLocaleString("en-GB", …)` today.
  Keep `en-CA` formatters that work out dates (`day.ts`): they are arithmetic, not display.

## Messages from the server

Refusals ("Wrong email or password") and History titles come from the server in English. `<Problem>` and `toast()`
look the whole message up, so a message given Bangla in a file of words shows in Bangla; any other stays English.
Put a server message's Bangla in your screen's file only if your screen shows it.

## Finding what is not translated yet

Switch to Bangla, use the screen, then in the browser console: `shopAdminUntranslated()` lists every English text that
was asked for in Bangla and had none.

## What the test checks (`lang.test.ts`)

- every value is a non-empty string, and keeps exactly the placeholders of its English;
- every English key appears as a quoted text somewhere in `admin/src` (so a word left over after a screen changed
  is noticed), except in `bn/server.ts`, whose keys are the server's messages;
- `t()` falls back to English, fills placeholders, uses Bangla digits, and a screen's own file wins over common.
