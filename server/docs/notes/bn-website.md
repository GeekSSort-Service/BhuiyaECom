# bn-website: Bangla for the website pages and the rest of Settings

Screens translated: Banners, Popups, Blog, Blog post, Reviews, Support, Website words, Delivery charges, Staff,
Shop rules, Settings (Shop details groups, Money and time), and the shared pieces in `components/ui/showing.tsx`.
Word files: `lang/bn/website.ts` (Banners, Popups, Website words, showing.tsx, the banner places), `lang/bn/blog.ts`,
`lang/bn/reviews.ts`, `lang/bn/support.ts`, and more words added to `lang/bn/settings.ts` (Settings, Delivery, Staff,
Shop rules). No server change.

- Default chosen: texts that live in helper files I was not given (`places.ts`, `blog.ts`, `support.ts`, `packs.ts`)
  are looked up where they are drawn (`t(PLACES[x].name)`, `t(STATE_WORDS[s])`, `t(TOPICS[x])`, `known(packsFrom(...))`),
  so those helper files did not change.
- Default chosen: sentences those helpers build from numbers (`pictureHint` in places.ts, `dueText` in support.ts)
  are built again in the screen with whole-sentence keys. The rule and the colour are still read from the helper
  (`dueText(ticket).tone`). `pictureHint` in places.ts is now unused by the screen; whoever owns places.ts may remove it.
- Default chosen: dates on these screens use `when(...)` (Dhaka time; Bangla months and digits in Bangla mode). English
  output is the same as before (`en-GB`, same options).
- Default chosen: "Shop now" (the placeholder of a banner or popup button, and the popup preview's button) stays English:
  it is the website's own default text, which the shopper sees, not admin wording.
- Default chosen: "Untitled post" (the title saved when a post has none) stays English: it is stored, not shown.
- Default chosen: the e-mail subject `Re: <ticket>` stays English (it goes to the customer).
- Default chosen: ticket numbers, order numbers and phones keep Western digits.
- Default chosen: the product page's placeholders `{dhaka}`, `{request_days}`, `{return_days}`, `{hours}` are kept as
  they are in the Bangla, because the owner types them into the boxes.
- Owner to decide: Bangla wording for the website's own names ("Shop window", "pill", "strip"). I used শপ উইন্ডো,
  পিল, সরু পট্টি; change them in `lang/bn/website.ts` if the shop says it differently.
- Owner to decide: "Appearance" is "ভাষা ও রং" (from settings.ts, kept). Brand names (Facebook, WhatsApp, bKash shown
  as বিকাশ in the Money and time text) are kept as people write them.
