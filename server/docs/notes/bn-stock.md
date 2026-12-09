# bn-stock: Bangla for the stock and product screens

- Default chosen: one file of words per screen group: `bn/stock.ts` (Inventory), `bn/products.ts` (Products, ProductForm, PageDetails), `bn/categories.ts`, `bn/import.ts`, `bn/purchases.ts`, `bn/bundles.ts`.
- Default chosen: page names follow `bn/shell.ts` (Inventory = স্টক, Purchases = মাল কেনা, Bundles = বান্ডেল অফার, Import products = প্রোডাক্ট ইমপোর্ট).
- Default chosen: numbers typed back into boxes (counts, prices, the "30"/"10"/"500" hints), SKUs, barcodes, handles (`/bundles/...`), file names and the expiry month boxes stay in Western digits. Shown counts, percentages, dates and the write-off day use Bangla digits in Bangla mode.
- Default chosen: the "Copy list" text for a supplier (What to buy) stays as it was (English words, Western digits): it is pasted into a message to someone outside the shop. Owner to decide: should it follow the admin's language?
- Default chosen: example texts in empty boxes (Tea set, Best value, Adults with dry skin…) are translated, as they are only hints.
- Default chosen: Products, Purchases and Import showed dates with a fixed English formatter; they now use `when()` so Bangla mode shows Bangla months. `day.ts` (shared) was not changed: Import has its own local `dhakaShown` with the same format.
- Not translated (comes from the server in English): the import's row notes, failure reasons and "Worth a look" titles, a bundle's `problem` text, and server refusals. Their Bangla would go in `bn/server.ts` (not mine to edit). "No category" (import) is translated because the screen names it.
- PageDetails: the "Missing: …" names come from the server (`src/domain/page_details.rs` CHECKLIST); the screen lists those nine names so they get Bangla. If the server list changes, add the new name there.
- PageDetails: the form's state variable was called `t`; renamed to `form` so `t` can be the words. No behaviour change.
- Default chosen: hints and refusals ("0 or more", "up to {n}", "90% off") use Bangla digits in Bangla mode, like `bn/counter.ts` does. Owner to decide: the count boxes accept only Western digits (`/^\d{1,6}$/`, `takaToPaisa`); a Bangla-mode user typing ১২ is refused. Accepting Bangla digits in those boxes would be a small change in the shared number parsing (not done here).
