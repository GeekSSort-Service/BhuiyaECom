# Reports and downloads (agent `reports`) — choices and questions

- Default chosen: a new Reports page (Money group, after Expenses): month picker, the month's books as tables, Excel (.xlsx) and CSV for the month, and "Download your data" (Orders, Products and stock, Customers, Purchases, Expenses, History) each with Excel and CSV. Owner only.
- Default chosen: a wrong month is refused (the old shop silently used this month).
- Owner to decide: returns count on the day the order was placed (as the dashboard). Count them in the month the parcel came back instead?
- Owner decided (1 Dec 2026): counter sales are in "Sales" and the profit, on the day sold, less what was brought back (the dashboard and Tax page rule). The Customers download still lists website orders only.
- Default chosen: "Sales" is the order total (delivery and tax on top included); profit uses product lines only, VAT inside the price left out; products without a cost price are left out of profit and shown as "Sales with no cost price".
- Default chosen: net profit = profit on products − running costs − goods thrown away (stock bought counts when it sells).
- Owner to decide: Excel amounts are two columns, taka as exact text and paisa as a number (the library only takes floating-point numbers, which the shop's code never uses). Keep, or write the workbook another way so taka is a real number?
- Default chosen: CSV is UTF-8 with BOM (Bangla opens correctly); text starting with = + - @ gets an apostrophe (formula guard); program-written negative amounts stay numbers. Excel drops the leading 0 of phone numbers in CSV: use the .xlsx download for phone numbers.
- Default chosen: at most 366 days and 100,000 rows per download.
- Owner to decide: should a download be recorded in History (it contains customer phone numbers)?
- Owner to decide: which till figures (cash/bKash/card, dues) go in the report now that the counter exists.
