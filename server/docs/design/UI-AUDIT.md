# Admin screens audit, 30 Nov 2026

Checked against the rules of the "UI UX Pro Max" skill (installed in `.claude/skills/ui-ux-pro-max`, MIT licence,
commit 968fb31), in its priority order. Measured in the browser on the demo, at phone width (390 px) and on a computer,
in light and dark. Not checked: a real phone, Firefox, Safari, a screen reader.

## 1. Accessibility (critical)

| Rule | Found | Fix |
|---|---|---|
| Text contrast 4.5:1 | **Fails in light:** grey hint text 4.14:1 | Darken the grey |
| | **Fails in light:** violet text on pale violet (order numbers, chosen tab, Today tile) 3.79:1 | Darker violet for text |
| | **Fails in dark:** white on violet buttons 3.24:1 | Darker violet behind white text |
| | Passes: normal and secondary text, green, red, amber, links | |
| Focus ring | Kept everywhere (2 px violet) | — |
| Icon-only buttons named | All have names | — |
| Form fields labelled | All labelled | — |
| Headings in order | In order on every screen | — |
| Skip link | **Missing** | "Skip to content" on the first Tab |
| Focus after moving screen | **Stays on the old link** | Move focus to the new screen's title |

## 2. Touch (critical)

| Rule | Found | Fix |
|---|---|---|
| Targets 44 × 44 on a phone | **Many smaller:** Orders 45 of 51, Inventory 37 of 48, Expenses 12 of 28, Dashboard 8 of 32 | 44 px height for buttons, links and boxes on phones |
| Targets at least 24 × 24 (WCAG 2.2) | **Smaller:** phone links on Orders, "+ Add expiry", "Cost, expiry ▾", edit pencil in Inventory, the "Previous period" switch | Bigger tap area round them |
| Loading feedback on buttons | Buttons go dim while working; no spinner | Spinner in the pressed button |

## 3. Layout

| Rule | Found |
|---|---|
| No sideways scroll on a phone | None on any screen |
| Zoom not blocked | Not blocked |

## 4. Typography and colour

| Rule | Found | Fix |
|---|---|---|
| Body text 16 px, line height 1.5 | 15 px, 1.45 | 16 px and 1.5 on phones |
| Nothing under 12 px | 31 pieces of text under 12 px (labels under figures, chart axes, "soon" tags) | 12 px floor |
| Colour not the only sign | Badges have words, changes have ▲ ▼ | — |
| Colours as tokens | Yes | — |

## 5. Forms and feedback

| Rule | Found | Fix |
|---|---|---|
| Errors next to the field | **Errors show under the whole form** | Under the field that is wrong |
| Notices disappear in 3–5 s | Good ones 3.5 s; problems 7 s, no close button | Close button on problem notices |
| Confirm before destroying | Two taps for cancel, delete, remove | — |

## 6. Navigation

| Rule | Found |
|---|---|
| Bottom bar at most 5 | 5 (4 tabs + More) |
| Links can be bookmarked | Yes |

## Order of fixing

1. Contrast (three colours).
2. Tap targets on phones.
3. Skip link and focus on screen change.
4. Errors beside fields, close button on problem notices, spinner in busy buttons.
5. 16 px body text, 12 px floor.

## Fixed, 30 Nov 2026

1. **Contrast:** grey hint text 5.2:1 (was 4.1); violet text on pale violet 5.3:1 (was 3.8, light violet is now #5442e0);
   white on violet buttons in dark 5.8:1 (was 3.2: buttons use a deeper violet `--acc-btn`, violet text stays light).
2. **Touch:** buttons, links styled as buttons, phone links and disclosure rows are 44 px tall where a finger is used
   (`pointer: coarse`), and never under 24 px anywhere; tick boxes 24 px; the dashboard's "Previous period" label and
   Inventory's pencil grew their tap area.
3. **Skip link and focus:** "Skip to the page" on the first Tab; changing screen moves the keyboard to the new screen
   (not while someone is typing in it).
4. **Feedback:** the pressed button shows a turning circle while it works (every action, through `useAction`);
   problem notices have a close button.
5. **Text:** 16 px with 1.5 line height on phones; nothing under 12 px (printed pages excepted: they are sized for paper).

**Fixed: errors beside the field.** A refused form now names the wrong boxes: next to the whole `message` the server
sends `fields`, a list of `{ field, message }` by the name the request used (`title`, `items[2].quantity`). Every
checked body names its fields by itself; the hand-written checks name theirs in products, categories, expenses,
purchases (and paying a supplier), shop details, tax, discount codes, automatic sales, banners, popups, blog posts,
staff, delivery, loyalty rules and adjustments, and shop rules. On those screens each problem shows in red under its
own box (`aria-invalid` and `aria-describedby` on the box, the first wrong box gets the focus), and the line under the
form only says how many boxes need fixing. A problem about no box, or about a box that is not on the screen just now
(a hidden "more" section, the row of another form), stays whole under the form as before. `message` is unchanged, so
the website and the other screens read refusals as they did. Not done: the till, orders, inventory, reminders,
messages and the other screens still show the one message (they get `fields` too where their checked body is refused).
