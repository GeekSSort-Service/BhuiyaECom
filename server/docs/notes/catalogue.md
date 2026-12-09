# catalogue: choices and questions for the owner

Built overnight: Import products, Website words (product page words and the shop window), category pictures and
order, and the product page details on each product. Database change `migrations/0013_catalogue.sql`.

## Import products (menu: Stock and products → Import products)

- Default chosen: the file is checked first and the check is kept in the database (table `product_imports`), not in
  the server's memory as in the old shop; a restart no longer forgets it, and old checks can be opened again.
- Default chosen: one import per checked file. Pressing Import twice, or two people at once, adds the products once
  and both see the same result (the import's row is locked and marked done in the same transaction).
- Default chosen: everything is added in one database transaction. Rows that would fail are found at the check and
  left out with a reason, so one bad row cannot sink the rest. Up to 5,000 products per file (about two seconds
  here); a larger file is refused with "split it into smaller files".
- Default chosen: just before adding, the shop is checked again: a product added since the check with the same web
  address is left out ("added since the check"), and a SKU that became used is left off.
- Default chosen: a product already in the shop (same web address, also a removed one) is never changed. The preview
  says when the file's name or price differs from the shop's.
- Owner to decide: should an import also update products already in the shop (name, price, description)? Today it
  only adds new ones, as the old shop did.
- Default chosen: pictures in the file are addresses on another website (Shopify's). They are not fetched (that would
  be a call to an outside server) and never shown: they are kept on the product as "pictures to fetch"
  (`products.pictures_to_fetch`). The shop's own uploaded photos stay the only ones shown. A later step can fetch
  them into the shop's own storage.
- Owner to decide: should the server fetch those pictures later (it would download from Shopify's servers once)?
- Default chosen: a switch "Show priced products on the website straight away", off by default, so the owner can add
  photos first. The old shop always published priced products. Products without a price always come in hidden (the
  old shop's fix for products sold at ৳0).
- Default chosen: the category is matched by name against this shop's own categories: the most precise part of
  Shopify's "Product Category" first, then "Type", then the tags. The old shop's fixed list of category names belonged
  to another business (CLAUDE.md rule 11, spec/04 open question 10), so it is not copied. To steer the match, make or
  rename a category and check the file again.
- Default chosen: as in the old shop, only the first variant of each product comes in (the preview says how many more
  the file had); stock, cost, barcode, compare-at price, weight and "continue selling when out of stock" are left out.
  Imported variants are not stock-counted, like the old shop's.
- Owner to decide: bring in Shopify's "Variant Compare At Price" as the old (crossed-out) price? It is ignored today,
  as in the old shop.
- Default chosen: web addresses (handles) already in this shop's shape are kept whole; others are turned into it
  (lower case letters, digits and dashes, at most 60), and the preview lists each change. Two products whose
  addresses become the same: the second is not imported.
- Default chosen: a removed product still holds its web address (the database keeps it unique), so a file row with that
  address is not imported and the preview says "A removed product (...) still holds this web address".
- Owner to decide: after removing a bad import, should a new import be allowed to take back the addresses of removed
  products (rename the removed ones)? Today it cannot.
- Default chosen: a SKU written on two products of the file, or already used in the shop, is left off (the old shop's
  fix); a SKU over 100 letters is left off too. Names over 200 letters and descriptions over 20,000 are cut and said so.
- Default chosen: prices are read to the paisa without floats; a price that cannot be read ("abc", three decimals)
  stops that row.
- No CSV library was added: the reader is about 40 lines in `src/domain/import.rs` (quotes, doubled quotes, line
  breaks inside quotes, CR/LF), with unit tests, as the old shop's was.
- Default chosen: the file must be UTF-8 (Shopify's export is); the file name is kept for the list and History.

## Website words (Settings → Website words)

- Default chosen: admin addresses `/admin/product-page` and `/admin/display` (this program's style, not the old
  `/admin/kc/...`); the website reads `/store/kc/product-page` and `/store/kc/display` as before.
- Default chosen: each block of the product page words (promise line, comparison, help box, packs) is saved whole;
  saving the same again writes no History line. Two owners saving different blocks at once both land.
- Default chosen: texts are counted in letters, not bytes, so a Bangla text may be 200 letters too.
- Default chosen: the first home slide picture must be one uploaded to this shop; the website gets its full address,
  or "" when none.
- Owner to decide: the comparison table's third column ("other online sellers") is a claim about others; the screen
  warns about it. Keep the feature?

## Categories

- Default chosen: up and down arrows move a category one place among the categories with the same parent; the
  website and the admin list follow that order. A new category goes to the end of its list (before, it went by name).
  Moves are one at a time (a database lock), and each move writes a History line.
- Default chosen: two pictures per top category, as in the old shop: a small one for the home page and a big one for
  the home banner. Pictures are made JPEG by the screen (white behind see-through parts); the old shop asked for a
  see-through PNG for the home picture.
- Owner to decide: should sub categories have pictures too? Only top categories show the Pictures button now.

## Product page details (on each product's page)

- Default chosen: benefits, who it is for, how to use, ingredients, warnings, made in, importer, pack size, batch,
  "lasts about" days, up to 10 questions and 6 videos; the "N of 9 filled in" line follows the old checklist. MRP and
  expiry are not repeated here: MRP is the variant's old price, expiry is set on Inventory; the card shows both.
- Default chosen: the website reads them as the product's `metadata` (`kc_highlights`, `kc_faq`, ...), only the parts
  with something in them.
- Default chosen: "Prescription medicine" really stops online orders: the website cannot add it to a cart, or start a
  cart with it (400 `not_allowed`, "This medicine cannot be ordered online. Please call or message the shop."). A cart
  that already holds it when the switch is turned on is left alone (as in the old shop).
- Owner to decide: should checkout also refuse a cart that already holds a prescription medicine?
- Default chosen: a video address must start with `https://`. The limits of 6 videos, 365 days for "lasts about",
  300 letters per question and 2,000 per answer are mine (the old shop had none written down); 10 questions and 4,000
  letters per text box are the old shop's.
- Default chosen: `kc_refill_days` goes to the website as a number (the old shop stored the typed text).
- Not done: the old shop also hid restricted products from "popular" and other showable lists, and checked them on
  the bundle "add to bag" route. Popular and bundles are not built yet: whoever builds them must leave restricted
  products out (`products.restricted`). The website gets `kc_restricted: true` to hide its buy button.

## Not done

- The screens were type-checked, unit-tested and built (`npm run check`), but never opened in a browser tonight.
- `GET /admin/imports` reads each listed import's whole row list to count it; fine for 20 imports, could keep the
  counts in columns later.

- The website contract script (`scripts/contract.sh`) needs `kiri`, which agents may not run: the contract file was
  updated by hand for `/store/kc/display`, `/store/kc/product-page`, category and product `metadata`, and the cart's
  new refusal.
- No outside service is used, so no keys are needed.
