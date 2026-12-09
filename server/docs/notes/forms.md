# forms: errors under the box that is wrong

- Default chosen: `fields` is only sent when the server knows the box; it is left out otherwise, so every existing
  refusal body is byte for byte what it was. `message` never changed.
- Default chosen: the checked-body extractor (`src/http/extract.rs`) fills `fields` for every route that uses it,
  website routes included. The website contract's `Error` allows extra keys, so this is additive. The website can
  ignore it.
- Default chosen: rows are named `items[2].quantity` / `variants[0].price_paisa`, by their place in the list sent.
- Default chosen: the words under a box come from the check: the hand-written checks reuse their own sentence; the
  automatic checks say "Fill this in", "Up to 200 letters", "At least ৳0", "At most 5", "Enter a valid e-mail
  address", "Upload the pictures here first". Amounts in paisa are said in taka.
- Default chosen: hand-written checks still stop at the first problem (as before); only the automatic checks and shop
  details list several at once. Owner to decide: whether to check every box of the other forms in one go.
- Default chosen: when every named box is on the screen, the line under the form says only "One box needs fixing: see
  the words under it." (or "N boxes ..."); otherwise it keeps the server's whole message, so nothing is lost.
- Default chosen: the first wrong box gets the focus after a refusal.
- Default chosen: on Staff, a refusal from the role or switch-off in the list stays as the whole message (it is not a
  box of "Add a person").
- Default chosen: a product's own variant names (two variants with one name) and a taken SKU are still refused with
  the whole message: the server does not know which row it was.
- Not done: the till, orders, inventory, reminders, messages, couriers, ads, reviews, support and website words
  screens still show one message (their checked bodies now name fields; the screens do not show them yet).
- Not done: the blog post's text itself (too long) and the product's picture / category pickers on Categories are
  shown as the whole message.
