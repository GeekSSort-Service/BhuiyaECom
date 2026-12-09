# bn-messages: Bangla for E-mails/SMS, Reminders, Courier settings, Not built, the print pop-ups, and server messages

- Default chosen: invoices, packing slips, labels and receipts stay English with Western digits; only the pop-up's title, Print/Close buttons and warnings follow the language.
- Default chosen: "SMS" is shown as "এসএমএস", "WhatsApp" stays in Latin letters, "key" is written "কী (key)" so it is not read as the word "what".
- Default chosen: `reminders.ts` and `couriers.ts` (shared helpers with tests that read the English) were not changed. The screens draw the same texts through `t()`: "runs out" and the courier's "how it stands" are worked out again in the screen, in the same steps.
- Default chosen: the names of the shop's messages and when each goes ("Order received", "The shop confirms an order") come from the server, so their Bangla is in `bn/server.ts`.
- Default chosen: `bn/server.ts` got 120 or so refusals from orders, couriers, stock, the till, purchases, expenses, messages and reminders. Each key was checked to be the exact text in `src/**/*.rs`. Messages the server builds with a value in them (for example "Not connected: add X on the server") stay English.
- Owner to decide: "Default" courier is shown as "প্রথম পছন্দ" (first choice), and "Quiet" customers as "চুপচাপ". Change them if the shop says these differently.
