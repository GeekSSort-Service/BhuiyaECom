# Content agent (wave 4): choices and questions

## Discount codes, "More options"
- Owner to decide: do you want codes with dates, a use limit and a minimum order at all (spec/08 §2.7 kept them on Medusa's
  own screens)? They are built and folded under "More options"; leaving the boxes empty gives the old plain code.
- Default chosen: the minimum counts the items before delivery and before the discount (sale prices included).
- Default chosen: a use is taken when the order is placed and is not given back when that order is cancelled (same as
  the loyalty vouchers). The screen shows "N of M left". Owner to decide: should a cancelled order give its use back?
- Default chosen: making the limit bigger or smaller counts the uses already had (orders placed with the code).
- Default chosen: when the dates end, the uses run out or the bag falls below the minimum after the code was put on,
  the bag shows the full price; pressing "Order" is refused once with the reason, the code is taken off the bag, and the
  next press orders without it (same as a code switched off).
- Default chosen: start and end are typed in Bangladesh time; an empty start means now, an empty end means never.

## Popups
- Default chosen: the code is picked from the shop's codes that are on (chips, plus "Make a new code"). The server refuses
  a code that is not an active shop code, but only when the code is new or changed, so an old popup whose code was
  switched off later can still be edited (the screen marks that code "off now").

## E-mails and SMS
- Default chosen: every preview is filled with the shop's newest order (customer, number, date, items, total); what an
  order does not have (courier, tracking, a product to remind about) keeps its made-up value. Without orders, all
  values are made up. The screen says which order was used.

## Reminders
- Default chosen: counter sales where the phone was typed now count in "All customers" (orders, spent, last bought), so
  the new "Website / Counter" filter means something. A counter sale counts in full even if part was brought back.
- Owner to decide: should counter purchases also make "Remind now" lines (they don't yet: only delivered website orders)?
- Default chosen: tick boxes on the "All customers" list; ticks stay while you page and search; "Download N ticked
  customers (CSV)" makes a file Excel opens (Bangla kept, phone written 01712-345678 so the first 0 stays, cells that look
  like formulas are made plain text). No .xlsx: CSV opens in Excel and Google Sheets.

## Ads
- Default chosen: cost per click = Meta spend in taka ÷ clicks, shown once in the Meta line; hidden when there are no
  clicks or no taka rate yet.

## Blog editor
- Default chosen: a draft saves itself 3 seconds after typing stops ("Saving soon…", "Saving…", "Saved just now",
  "Saved 3 min ago"). A published or scheduled post never saves by itself: "Save changes" as before.
- Default chosen: a new post's web address follows its title until the owner types one.
- Default chosen: pasting from Google Docs/Word keeps headings (ranked to heading / sub-heading), lists (Word's "·" and
  "1." lines become real lists), links (Google's redirect links unwrapped), bold, italic and tables (first row made the
  heading row); styles, colours, fonts and classes are dropped. Pictures inside a paste are not copied (they would load
  from another site): the owner is told to drop or paste each picture by itself. The server's existing cleaning runs again.
- Default chosen: a pasted, dropped or picked picture is uploaded and the owner is asked for a few words describing it.
- Default chosen: "Before you publish" has 9 checks (title, cover, short description, 300+ words, headings, short
  paragraphs, pictures described, 2–6 topics, language matches). Advice only, never blocks publishing.
- Not done (skipped by the task): undo/redo buttons, Google result mock, Markdown mode, the "Tidy" button.
- Not tested automatically: the paste clean-up itself runs on the browser's HTML reader, which the admin's test runner
  does not have; its rules (styles, heading ranks, links, list lines, bold-line headings) are unit-tested one by one.
  Owner to check: paste a real Google Doc and a Word file once.

## Simplified (Wave 4 rules)
- Discount codes: Delete moved from each row into the row's edit form (row: switch + pencil); limits folded under
  "More options".
- Blog list: the /blog/address line (jargon) replaced by the language; the Language column removed.
- Blog editor: web address, Google title/description and Delete folded under "More options"; Publish shows the
  "N of 9 ready" score; Preview button added.
- Reminders: the auto-SMS badge and the Settings button merged into one button.
- Bundles: the /bundles/address (jargon) taken off the rows and the drawer.
- Banners, Popups, Blog: the keyboard-shortcut badges taken off the main buttons (the shortcuts still work).
