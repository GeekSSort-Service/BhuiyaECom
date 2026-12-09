# Stock agent (wave 4): labels, Inventory filters, batches, Purchases

- Default chosen: a product with no barcode gets a shop barcode on its first label print: `20` + a 10-digit number + the
  EAN-13 check digit (13 digits; the `20…` range is kept for a shop's own codes). The old admin used 12 digits and fell back
  to the SKU; here a SKU is never printed as the barcode, the shop code is made instead. Owner to decide: keep the SKU
  fallback instead?
- Default chosen: the number comes from a database sequence; a number whose code is already some product's barcode or SKU
  is skipped. Each made code is kept in `shop_barcodes` (UNIQUE code, UNIQUE variant) and written to History
  ("Shop barcode: <name>").
- Default chosen: labels are owner only (Inventory and Purchases are owner screens). Owner to decide: should a cashier
  print labels too?
- Default chosen: label sizes 38 × 25 mm (default) and 50 × 30 mm, one label per page for a label printer, chosen in the
  print pop-up and remembered in the browser. A label shows the name (two lines at most), the price and the barcode.
  Up to 500 labels at once.
- Default chosen: from Inventory the number of labels starts at the pieces on the shelf; from a purchase it is one per
  piece received. After saving a new purchase a bar offers "Print labels" for what arrived.
- Default chosen: batches. Each delivery with an expiry month (since the month was last typed by hand) is one batch; the
  oldest pieces are taken to be sold first, so the shelf holds the newest deliveries; pieces beyond them carry the month
  typed on the product, or none. The list's warning (and the Expired / Expiring soon counts and filter) follows the
  soonest batch still on the shelf. Owner to decide: is "oldest sold first" right for this shop?
- Owner to decide / dashboard agent: the dashboard's Expired and Expiring counts read `products.expiry` only; Inventory
  now follows the soonest batch, so the two can differ for a product with several dates. The dashboard can link to
  `#/stock?expiry=expired` and `#/stock?expiry=soon`.
- Default chosen: the category filter shows a category's own products and those of its subcategories.
- Default chosen: "Page details missing" lists products whose page checklist (9 parts) is not complete; with that filter on,
  each row shows "Page n of 9: fill in" linking to the product.
- Default chosen: a new purchase being typed is kept in this browser tab (sessionStorage) until it is saved or cancelled.
  Closing the drawer with X keeps it; Cancel throws it away; coming back to Purchases opens it again.
- Products agent: `onNewProduct(barcode)` in `admin/src/screens/Purchases.tsx` is the hook for the QuickProduct drawer.
  Today it opens `#/products/new?barcode=…` (the barcode only when what was typed looks like a code).
- Not built: Inventory's "Add this product" for a scanned barcode nobody has (needs the products agent's QuickProduct).
- Server messages without Bangla yet (for `lang/bn/server.ts`, not my file): "Choose 1 to 200 products",
  "Invalid request: unknown category", "Invalid request: unknown expiry". The screens never cause them.
