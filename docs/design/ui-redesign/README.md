# UI redesign: web back office and desktop counter

Epic UI1 [#205](https://github.com/ShafeekSaleem/PharmaCeylon/issues/205). This folder is the repo copy of the redesign spec, the same way `docs/design/desktop-app/` is the P2b spec. Where this folder doesn't redraw a desktop page, `docs/design/desktop-app/` still applies.

- **Mockups:** the private design canvas "PharmaCeylon UI review and redesign" (link in #205). Each screen there has a note listing today's issues and what changed. Light and dark PNG exports of the agreed screens are added here once Shafeek signs them off.
- **Decisions (17 Nov 2026):** see #205, "Decisions". In short: web selling is hidden by W2 #64, not by this epic; quick keys belong to this epic; Settings replaces the main sidebar; the owner sets one pharmacy brand for everyone; the counter theme has a back-office default and a cashier switch; inventory and the stock and buying pages come later.

## Tokens

One semantic set for both apps: [`apps/web/src/app/tokens.css`](../../../apps/web/src/app/tokens.css). The web imports it from `globals.css`, and the desktop gets it through the same import.

| Token                                           | Use                                                          |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `--ui-surface-page`                             | Page and window background (desktop canvas)                  |
| `--ui-surface`                                  | Cards, panels, the sidebar, the desktop title bar            |
| `--ui-surface-raised`                           | A panel inside a card, table header rows                     |
| `--ui-surface-sunken`                           | Wells, inactive segments, code and muted panels              |
| `--ui-field`                                    | Text inputs and selects                                      |
| `--ui-line` / `--ui-line-strong`                | Dividers and borders; strong for inputs and outlined buttons |
| `--ui-text` / `--ui-text-2` / `--ui-text-muted` | Body, secondary, hints and table headers                     |
| `--ui-accent`, `-hover`, `-ink`, `-soft`        | The pharmacy brand colour. Ink is the text on an accent fill |
| `--ui-selected`                                 | The selected row, nav item or chip                           |
| `--ui-{ok,warn,danger,info}`                    | Solid status: icons, dots, bars, count badges                |
| `--ui-{ok,warn,danger,info}-ink`                | Status text                                                  |
| `--ui-{ok,warn,danger,info}-soft` / `-line`     | Status chip fill and border                                  |
| `--ui-on-status`                                | Text on a solid status fill (count badges)                   |

The older names still work and now follow this set. On the web, `--pc-page-bg`, `--pc-card-bg`, `--pc-foreground`, `--pc-muted-fg`, `--pc-border`, `--pc-alert-*`, and the danger, warning, success and info `--pc-tone-*` point at `--ui-*`. On the desktop, `--pos-canvas`, `--pos-surface*`, `--pos-text*`, `--pos-line*`, and the `--pos-{ok,warn,bad,info}*` tokens do the same. New and redesigned components should use `--ui-*` directly. Chart series, prescription purple and the desktop tile colours stay in their own app's tokens.

### Themes and status sets

- **Theme:** an explicit choice stamps `data-theme="light|dark"` on `<html>`; "match device" stamps nothing and `prefers-color-scheme` decides. The dark values are declared twice, under the media query and under `[data-theme="dark"]`, and the test keeps the two copies identical.
- **Status set:** `data-status-set="colour-blind"` on `<html>` switches danger, warning and ok to orange, yellow and blue, which differ in lightness as well as hue. With no attribute you get the Standard set. The owner chooses it in the pharmacy brand (below).

### Contrast

[`apps/web/src/app/tokens.spec.ts`](../../../apps/web/src/app/tokens.spec.ts) reads `tokens.css` and checks four palettes: light, dark, and each of those with the colour-blind set.

- Text, secondary text, muted text and accent text: at least 4.5:1 on every surface.
- Accent ink on the accent and on its hover: 4.5:1. Text on the selected fill: 4.5:1.
- Status ink: 4.5:1 on its soft fill, on the surface and on the page.
- Solid status marks: 3:1 on the surface (non-text contrast).

Every `--ui-*` value is a 6-digit hex so the test can read it without a browser. A colour that fails the test can't be merged.

What changed on 18 Nov 2026 to pass:

|                                             | Before                         | After                          |
| ------------------------------------------- | ------------------------------ | ------------------------------ |
| Web muted text on muted panels              | `#64748b` on `#f1f5f9`, 4.34:1 | `#56617a` on `#eef2f6`, 5.51:1 |
| Desktop hint text, light                    | `#8391a7` on white, 3.19:1     | `#56617a`, 6.20:1              |
| Desktop hint text, dark                     | `#6b7a93` on `#121b2c`, 3.96:1 | `#9aa8bd` on `#131c2e`, 7.06:1 |
| Default teal accent (links, selected items) | `#0d9488` on white, 3.74:1     | `#0f766e`, 5.47:1              |
| Cyan accent preset                          | `#0891b2` on white, 3.68:1     | `#0e7490`, 5.36:1              |

## Rules

1. **Colour only the exception.** Late, low, zero, inactive, blocked. Normal states ("Active", "In stock", "Synced") are plain text or not shown at all. If most rows on a page are coloured, nothing stands out.
2. **Status is never colour alone.** Every coloured chip, dot or bar carries a word ("3 days late", "Low · 14"). This is what makes the colour-blind set safe, and it's what a screen reader reads.
3. **Components never hard-code colours.** Use a token. A literal hex stays light-on-dark in the dark theme, which is the bug the token layer exists to prevent. Print styles are the one exception.
4. **Text on an accent fill uses the accent ink**, not `#fff`. The dark accent is bright, so white text on it fails contrast.
5. **One scope control per page.** The top-bar branch switch decides what every card shows.
6. **Dates in day-month order** (18 Nov 2026), currency as LKR on the web and Rs on the desktop.

## Theme switch

- **Web:** a sun/moon button in the top bar on every page flips what is showing and saves it as that person's choice in this browser (the same preferences Settings › Appearance edits). Under "Match device" a click leaves it and picks the other look; the Appearance page offers Match device to go back. The choice is applied before first paint (`THEME_BOOTSTRAP_SCRIPT`), which now reads the preferences of whoever saved last, so a shared browser shows the right person's theme.
- **Desktop:** a sun/moon button in the title bar. Main sets Electron's `nativeTheme.themeSource`, so the page's `prefers-color-scheme` and the Windows minimise, maximise and close buttons change together, and saves the choice to `counter-theme.json` in the app's data folder on this computer. With nothing saved, the counter follows Windows. The back-office default ("light/dark/follow Windows") and the lock that hides the button come with the pharmacy brand settings.
- Screenshots: `screenshots/pr2-theme-switch/`.

## Pharmacy brand

One appearance for everyone at the pharmacy, set by an owner on Settings › Appearance › Pharmacy brand. Light or dark, density and text size stay each person's own; the personal accent swatches are gone.

- **Stored on the server:** `tenant_appearance`, one row per tenant: `accent`, `sidebarStyle` (light, tinted, dark), `chartPalette`, `statusSet` (standard, colour-blind), `counterTheme` (system, light, dark), `counterThemeLocked`, and a `version`. No row means the PharmaCeylon defaults at version 0.
- **API:** `GET /tenant/appearance` for anyone signed in (every page needs it to draw). `PUT /tenant/appearance` with `{ expectedVersion, appearance }`: owners only, even though the guard key is `tenant.management`; a stale `expectedVersion` is a 409; every save is audited as `tenant.appearance_updated` with the before and after.
- **One contrast rule, two places:** [`packages/shared/src/pharmacy-appearance.ts`](../../../packages/shared/src/pharmacy-appearance.ts). `accentProblem` refuses an accent below 4.5:1 on any light surface, and the API and the form show the same sentence. `deriveAccentTokens` builds hover, ink and soft for light, and a lifted accent for dark that reaches 6:1 on every dark surface. The surface lists there are checked against `tokens.css` by `tokens.spec.ts`.
- **On the web:** a custom accent becomes a `<style id="pc-brand">` with the same three selectors as `tokens.css`, one `:root` more specific, so it follows light and dark without script. The status set and sidebar style are `data-status-set` and `data-sidebar` on `<html>`. The last brand is cached in this browser and redrawn before first paint (`BRAND_BOOTSTRAP_SCRIPT`), then replaced by the server copy. The default teal adds no stylesheet. An owner's choices preview live and are put back if they leave without saving.
- **Sidebar styles:** Tinted sits on the accent's soft fill; Dark uses the dark surface in either theme.
- **Chart colours:** six series colours, `--pc-chart-1` … `--pc-chart-6`, in two sets. **Brand colours** (`--ui-chart-accent-*`) start from the accent: the accent itself, two neighbouring hues, a contrast hue, a fifth hue and a neutral. **Distinct colours** (`--ui-chart-distinct-*`) are fixed Okabe–Ito hues that stay apart for the common colour blindnesses. The owner picks one with "Chart colours" on the card, and the web marks the choice with `data-chart="distinct"` on `<html>`. Every series colour reaches 3:1 on every surface in both themes (charts are not text, so WCAG 1.4.11's 3:1 applies). `tokens.spec.ts` checks the defaults in `tokens.css` against `accentChartSeries` and `distinctChartSeries` in the shared package, and the shared tests check every preset and edge-case accent. The branch, payment-mix, category-mix, branch-sales and cashier palettes use them, and so do the dashboard's single-series charts. Semantic colours (danger, expiry, ageing buckets) keep their own tones.
- **Counter app theme** (Match Windows, Light, Dark) and **Lock it on every counter** are on the same card.
- **Logo:** the PharmaCeylon mark keeps its own teal gradient whatever the accent.
- **On the desktop counter:** main reads `GET /tenant/appearance` (a counter route) when someone signs in, by password or PIN, and every five minutes while someone is signed in, and keeps it in `counter-brand.json` in the app's data folder. So a counter that restarts offline, or before anyone signs in, still has the pharmacy's look and keeps the lock. Main builds the accent stylesheet with the same shared code as the web, and the title bar draws it with the status set (`counter-brand.ts`, read every 30 seconds).
- **Counter theme default and lock:** the owner's `counterTheme` is where a counter starts. A cashier's switch on that computer wins until the owner locks it. While it is locked, the owner's theme is shown, the switch is hidden, and main refuses a change. The cashier's last choice is kept, so unlocking brings it back.
- **Receipt header:** the branch name prints in the accent over a 2px rule in the same colour. Every accent an owner can save reaches 4.5:1 on white, so a one-colour thermal printer prints it as solid dark text.
- **Desktop soft fills** (`--pos-primary-soft`, `-soft-2`) now mix from the accent instead of a fixed teal.
- Screenshots: `screenshots/pr-chart-palette/` (dashboard with Teal and Plum brand colours and the distinct set), `screenshots/pr3-brand-settings/` (web) and `screenshots/pr4-desktop-brand/` (counter and receipt). The counter shots stand in a fake bridge for main. The appearance endpoint was stubbed in the browser for these, because the shared dev database is behind on migrations.

## List pattern

One way to show a list of records, built with Products first and adopted later by Inventory, Purchasing and the other stock and buying pages. The pieces live in `apps/web/src/components/ui/`:

| Piece                                    | What it does                                                                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `DataTable` with `variant="list"`        | 44px rows, about 36px when the person picks compact density (`data-density="compact"` on `<html>`). `--ui-*` colours only.                       |
| `minTableWidth` on the list variant      | The narrowest the table gets. Below it the table scrolls sideways inside its own box; the page never scrolls sideways, and rows don't turn into cards. |
| `FilterChips`                            | Quick filters above the list. Every chip is neutral and carries its count; only the applied filter is filled (accent and accent ink). None is filled when the list is filtered some other way. |
| `rowMenuColumn(getActions, rowLabel)`    | The one row-actions column: a single menu per row, flush right, named "Actions for {row}". A row with nothing to do has an empty cell.           |
| `RowMenu` / `orderRowMenuActions`        | Destructive actions always go last, behind a divider, so Delete is never next to Edit, whatever order the caller passes.                        |

Filter controls beside the list: `InventoryFilterSelect` for a dropdown (pass `defaultValue` when the page opens on something other than All, such as a period or the current branch, so it doesn't look like an applied filter), `FilterPopover` with `size="lg"` next to those dropdowns, and `DateRangeField` with `size="sm"` next to 36px header buttons. All of them, and every search box, show the accent focus ring.

Rules for a page moving onto it:

- Use `variant="list"` and give every column but one a `width` (with `fixedLayout`) so pages of results don't reflow.
- Put one action in each row's menu per thing a person can do to that row. A row's single next step (Add, on the Reference catalog) can stay a button.
- Show a cell only when it says something: leave it blank rather than repeating another column, and show only exceptional states (rule 1).
- The `variant="default"` table is unchanged for pages not moved yet, including its phone card layout.

### Products

- 13 rows show at 1440 × 900 and 9 at 1366 × 768 (25 per page; the rest scroll). Before, it was 5 and 2, because each row was about 107px tall. The other two rows of the "about 15" target sit in the page chrome above the list (top bar, breadcrumb, page header), which the web shell PR reworks.
- Every value is one line, cut with an ellipsis (Form / Strength has the full text as a tooltip). The product cell is the one with two lines.
- The product name has the generic name under it on a muted line. When the Brand column is hidden, a brand that differs from the name joins that line.
- One schedule badge: **OTC** (plain muted text), **Rx · II B** (outlined), **Controlled · III** (outlined on the sunken fill). It replaces the Rx tag, the "Prescription required" chip and the plain Schedule column. None of the three is coloured, because a prescription medicine isn't an exception in a pharmacy.
- Brand is blank when it only repeats the name; SKU is blank when it only repeats the registration number (register imports).
- No thumbnail column until products have real images. The category chip under the name is gone too; categories stay in the filters and on the product page.
- Stock is a number with a short note ("Reorder at 20"). Only zero ("Out of stock", danger ink) and low ("Low · reorder at 20", warning ink) are coloured, and both say so in words.
- Status shows only **Inactive**.
- Actions: one menu with Edit product, then Delete product behind a divider.
- Not yet in the stock note: batches, nearest expiry and last sold. The list endpoint doesn't return them, and this PR changes no data.
- An OTC product shows plain "OTC" even when it has a schedule; the schedule is in the tooltip.
- Screenshots: `screenshots/pr-list-pattern/`, before and after, light and dark, at 1440 × 900, 1366 × 768 and 390 × 844. No page scroll sideways at any of them; at 390 px the table scrolls inside its box.

## Web colour sweep

The web CSS modules now take every surface, line, text, accent and status colour from a token (104 literal colours before, 35 after, all on the allow-list below).

- **Which token:** text on an accent fill uses `--pc-btn-primary-text` (the accent ink); text on a solid tone fill (role avatars, rank dots) uses `--pc-on-tone`. Text on the brand gradient, the fixed accent preset swatches and the photo scrim uses `--pc-brand-text`, white in both themes, because those fills don't change with the theme. Tints that mixed into `white` mix into `--pc-card-bg`, so they darken in dark. The onboarding journey panel sits on the accent, so its text and its translucent rings are mixed from the accent ink.
- **Fallbacks removed:** `var(--token, #fff)` and the like are now `var(--token)`, so a missing token shows up instead of hiding behind a light-theme literal.
- **The eight undefined names** are defined in `globals.css`: `--pc-surface-2` (sunken surface), `--pc-rule` and `--pc-border-subtle` (line), `--pc-alert-danger-bg` (danger soft), `--pc-radius` (8px), `--pc-radius-lg` (20px), `--pc-shadow-sm` (with a dark value) and `--pc-font-mono`.
- **Guard:** `apps/web/src/app/no-literal-colours.spec.ts` scans every `*.module.css` and fails on a hex, `rgb()`, `hsl()`, `white` or `black` outside its allow-list. It skips `@media print` and shadow properties (`box-shadow`, `text-shadow`, `filter`), which are depth, not colour roles. The allow-list holds the reports treemap and heatmap text, which sits on chart series fills, and, as TODO entries, the files the web shell and shared list PRs own (`components/app-shell/**`, `page-header`, `data-table`, filter, chip and row-menu components, `app/(app)/products/**`).
- Screenshots: `screenshots/pr-web-colour-sweep/`, 1440 × 900, light and dark, before and after.

## Desktop colour sweep

Every colour in the counter's renderer comes from a token. [`tokens.css`](../../../apps/pos-desktop/src/renderer/src/tokens.css) is the one renderer file that holds literals, and [`colour-literals.spec.ts`](../../../apps/pos-desktop/src/renderer/src/colour-literals.spec.ts) fails on a hex, `rgb()`/`hsl()`, named colour or web `--pc-*` colour anywhere else in `src/renderer/src` (stylesheets and component strings), with an allow-list that is empty today. Receipt and print HTML in `src/main/printing` is outside it.

- **Follows the accent now:** primary buttons and the PIN pad's Go (`--pos-grad` runs from `--ui-accent` to `--ui-accent-hover`, so the accent ink keeps its contrast across the fill), the focus ring (`--pos-focus`), the key hints on a primary button (tinted from `--ui-accent-ink`, one rule for light and dark), and the tile that was fixed teal: receiving on Counter work, the counter on This counter, the first avatar colour and Cash & shift's "other" method. That tile is `--pos-t-accent` (it was `--pos-t-teal`).
- **Solid ok, warn and bad fills** (Counter work's step dots, Dispensing's done tick, Setup's done steps) draw their tick in `--pos-on-status` (`--ui-on-status`) instead of the surface colour.
- **Stays the counter's own:** the other tile colours (`--pos-t-cyan`, `-indigo`, `-rose`, `-amber`, `-violet`, `-emerald`, `-blue`), prescription purple (`--pos-rx*`), shadows and the sheet scrim. The PharmaCeylon mark in the title bar keeps its teal as `--pos-logo-grad`, `--pos-logo-ink` and `--pos-logo-edge`.
- `App.module.css`, the last stylesheet on the web's `--pc-*` names, was imported nowhere and is gone.
- Screenshots: `screenshots/pr-desktop-colour-sweep/`, before and after, Sell, Counter work, Cash & shift and Returns at 1366 × 768 and 1024 × 640 in light and dark, from the screenshot fixture.

## Web shell

The frame around every back-office page ([`components/app-shell/`](../../../apps/web/src/components/app-shell)).

- **Top bar, left to right:** sidebar button, branch switch, search, theme switch, notifications, account. The branch switch is the only scope control in the shell. It stays off Settings pages, as before, because those say their own scope. The top bar has no New sale slot (decision 1). The New Sale button and its Ctrl+Shift+P shortcut are unchanged, because hiding web selling is W2 #64's job.
- **Full screen** moved from the top bar into the account menu. Ctrl+Shift+F still works.
- **The page title appears once, in the page header.** The top bar no longer shows it, and the breadcrumb row under the top bar is gone. The shell works out the page's name (`PAGE_TITLES`, or a page's `setLastSegmentLabel`, e.g. a product's name or an invoice number) and passes it down through `PageTitleProvider`. `PageHeader` with `subtitleOnly` now shows it as the page's `<h1>`. A page that draws no `<h1>` of its own gets one from the shell, so every page has exactly one.
- **Breadcrumb only for parents.** A nested page shows the pages above it, as links over its title ("Settings ›" over "Appearance"). A top-level page has no breadcrumb. A record id in the path is never shown as a name.
- **Sidebar:** a group shows its heading only when it shows more than one item. Sales and Catalog have one item each, and Main shrinks to Dashboard where POS is hidden. A group with nothing visible is dropped. Badges show only counts that need someone to act, never totals (see Finishing Phase 1).
- **Narrow screens:** search sits in its own slot between the branch switch and the icons, so it can't slide under them. At 390 px the branch name truncates and the page doesn't scroll sideways. Checked at 1440 × 900, 1366 × 768 and 390 × 844.
- `components/pms-nav.tsx`, an old link row nothing used, is deleted.
- Screenshots: `screenshots/pr-web-shell/` (Dashboard, Products, Settings › Appearance and Batch stock, before and after, light and dark).

## Dates and money

Dates read the same on every screen and printout, whatever the computer's region is set to (rule 6).

- **Where it lives:** `packages/shared/src/display-format.ts`. `DISPLAY_LOCALE` is `en-GB`; `formatDisplayDate` ("19 Nov 2026"), `formatDayMonth` ("19 Nov"), `formatDisplayTime` ("13:26", 24-hour), `formatDisplayDateTime` ("19 Nov 2026, 13:26"), `formatMonthYear` and `formatAmount` ("12,450.00").
- **What changed:** about 60 date calls passed no locale, `undefined` or `"en-US"`, so a browser or Windows set to US English wrote 11/19/2026 and 1:27:35 PM. Counter receipts and X-reports did the same. Numbers that used `"en-IN"` (lakh grouping, 1,23,456) or the computer's region now group in thousands like the money helpers. Days are no longer zero-padded ("5 Nov", not "05 Nov").
- **Currency:** the web says LKR everywhere; the customers page was the last one saying Rs. The desktop counter and its receipts say Rs.
- **Guards:** `apps/web/src/lib/display-locale.spec.ts` and `apps/pos-desktop/src/display-locale.spec.ts` fail on any `toLocale*String` or `Intl.DateTimeFormat` / `NumberFormat` call that doesn't pass `DISPLAY_LOCALE`. `"en-CA"` is allowed for building YYYY-MM-DD keys that nobody reads.
- **Not changed:** times are shown in the computer's own time zone, as before.
- Screenshots: `screenshots/pr-dates-currency/`, a US-English browser before and after (Sales, Audit Log, Purchasing, Password & Login).

## Finishing Phase 1

- **Last literal colours.** The 32 left in `app-shell.module.css`, `products.module.css` and `product-detail.module.css` are tokens now: text on the brand gradient uses `--pc-brand-text` (and `--pc-brand-text-muted`), text on an accent fill drops its `#fff` fallback, the photo overlays use `--pc-image-scrim`, the primary hover uses `--pc-primary-hover`, and the dark sidebar's navy palette is named once in `globals.css` (`--pc-sidebar-dark-*`). The guard's 17 TODO entries are gone, so it now covers the shell and Products files; only the three chart entries remain.
- **Status in words.** The stocktake approval checklist showed each step's state by dot colour alone; each step now ends with "Done", "To do" or "Not yet". The unread dot in notifications reads "Unread" to a screen reader. Every other coloured dot found sits beside its word already (status badges, work-queue chips, the desktop's connection and stock bands); chart legend dots name a series, not a status.
- **Sidebar badges.** Inventory, Purchasing, Transfers and Stocktakes show how many things wait there at the selected branch: the dashboard work queue's own per-area counts (`GET /dashboard/work` `categories`), so a badge and the queue agree, and each source already leaves out what the person may not do. Neutral pill, "99+" above 99, "need action" for screen readers; it sits on the icon's corner when the sidebar is collapsed. Counts belong to the branch they were read for, so switching branch clears them at once. They refresh on branch change, page change, focus and each minute, but a page change or focus within 10 s of the last read reuses it, because each read runs the whole work-queue query. Returns (`/returns`) and counter work have no sidebar item, so no badge.
- Screenshots: `screenshots/pr-phase1-finish/` (sidebar light, dark sidebar, dark theme, collapsed; the product page's uploading overlay before and after, light and dark, which look the same).

## Dashboard

Owner and manager dashboards (Phase 2). The other three roles keep their layout for now.

- **One scope.** Every card follows the branch chosen in the top bar. The owner's All/Current toggle is gone. Comparing branches is done in Reports, or on the optional "All branches · revenue" card in Customise, whose title says it covers every branch. Insights keeps its own scope dropdown.
- **Header.** The date is the title, with the branch, role and last update under it. The only controls are Refresh and Customise. The role badge and the shortcuts menu are gone for these two roles.
- **Key figures.** One strip of plain numbers, each with one line of explanation. When Sales today is zero, it says why: a counter that hasn't sent sales since the branch's day began, or one whose upload has stopped, is named. This is read from the counters' sync freshness, the same read Reports uses (`lib/sales-zero.ts`).
- **Work queue.** "To do at this branch" groups the page's rows by what you do next: Needs your decision, Stock safety, Receiving and dispatch, Counts and returns, At the counter, Other work (`lib/work-groups.ts`). Each row shows the step, the document number and the source's detail line. Lateness is counted in the branch's days, and it is the only thing on the row in colour. The filter tabs are neutral. The items, their order, the counts and the permissions are unchanged (W11 #145).
- **Waiting at the counter** is no longer a card for owners and managers. Those rows are the queue's "At the counter" group.
- **How customers paid** is one stacked bar with a legend giving the amount and share of each payment type. The period is shown on the card. The second payment-mix donut (Cash flow) is no longer on the default layout.
- **Sales trend.** Daily bars for 7, 14 or 30 days, so a day with no sales shows as zero. A run of empty days ends in "No sales recorded since…".
- **Sizing.** The fixed cards are as tall as their content and wrap under the queue when there is no room beside it. Cards in the Customise canvas are too: each card's frame reports its height and the canvas gives it the rows that hold it (`lib/content-rows.ts`), so nothing scrolls inside a card, no card stands empty below its content, and vertical compaction pulls a card up under a shorter neighbour. A card's cell is at most one row step (26 px) taller than the card. The registry's `rows` is only the first-paint guess. The queue keeps its own height beside the right-hand cards: stretching it to match a tall Staff productivity card left a few hundred pixels of blank card, which reads worse than the gap.
- Screenshots: `screenshots/pr-dashboard-rail/` (owner before and after, light and dark, 1440 × 900 and 1366 × 768 full page, at Galle — Fort; 390 px after; the manager at Kandy before and after, in view and in Customise, where the AI insights card was 454 px tall for 294 px of content).

## Settings

Settings home and navigation (Phase 2, decision 3).

- **The settings menu replaces the main sidebar.** Inside `/settings` the shell's sidebar shows the settings menu instead of the main nav, with "Back to app" at the top. It returns to the last page you had open outside Settings in this tab (Dashboard if there is none). Collapsing, the mobile drawer and Ctrl + B work the same as on the main nav.
- **One list of settings pages:** [`apps/web/src/lib/settings-menu.tsx`](../../../apps/web/src/lib/settings-menu.tsx). Each page has its display name, its own icon, a group, whether it is admin-only, and the names of the fields inside it. The menu, the breadcrumb and the shell's page title read it, so the same page is never called two things.
- **Groups state their scope once:** You (Your account; Password & Login and Appearance mark the owner settings on them that apply to everyone), Pharmacy, At the counter, Stock & buying, Reports & alerts (Everyone). The Personal / Organization-wide banner at the top of every page is gone. Recipients & Channels and Insights & Reports, which the old subnav never listed, now sit under Reports & alerts; the old Profitability route counts as Catalog.
- **Content is capped at 880 px**, so forms such as My Profile no longer stretch across a wide screen.
- **At the counter is four pages:** Counters, Receipts, Payments and Offline selling, each with its own icon. "Counters & receipts" and "Counters & devices" are gone. Counters holds the counter computers and "How every counter sells" (quick-add, held sales, require customer, the discount limit). Receipts holds the printed receipt, auto-print and each register's number series. Payments gains the pharmacy-wide default payment method beside the branch's accepted methods. Offline selling is the old Offline policy page. `/settings/main` redirects to Counters (get-started's "Review sales settings" step still links there) and `/settings/offline-policy` to Offline selling; the menu counts each old route as its new page. The home cards show the counter count, the receipt size and whether it prints by itself, the branch's ways to pay and what a sale starts on, and whether the branch may sell offline.
- **Settings home** (`/settings`, which used to redirect to My Profile): search, "Needs attention" for owners and managers, then a card for every page the person may open, in the menu's groups with their scope. Each card shows its current value (your name, theme, the number of branches, the receipt size and discount limit, the VAT rate, how many approval rules are on, and so on), worked out in `settings/lib/settings-overview.ts`. A card whose read fails or isn't allowed shows its one-line description instead of a guess. The home is open to everyone, like My Profile, because it lists only what that person can open.
- **Needs attention** is headed with the branch it checked ("Needs attention at Colombo"), because the counter checks look at the selected branch only and Settings hides the branch switch. Most pressing first: restored counters waiting to be acknowledged, counter journal recoveries waiting for approval, recoveries out of date (the counter has to report again), no counters at a branch that sells on PharmaCeylon POS, and no pharmacy logo. The branch rows name the branch. Only the checks the person's permissions allow are run. A check whose read fails, or that cannot run because no branch is selected, gets a quiet "Couldn't check …" row, so "Nothing needs your attention at Colombo." appears only when every check ran. The warning icon is the page's only colour.
- **Search** matches every word of the query against the page name, its description and the field names inside it, so "refund limit" finds Approval Rules ("Includes “refund limit”") and "colour" or "color" both find Appearance. Name matches come first; a polite live line says how many matched and which one Enter opens; Escape clears. Search only finds pages the person can open.
- Screenshots: `screenshots/pr-settings-shell/` (menu) and `screenshots/pr-settings-home/` (home and search; "before" is My Profile, where `/settings` used to land).
- Screenshots: `screenshots/pr-settings-split/` (home and the four pages, before and after; `settings-main` and `settings-offline-policy` "after" show where the old routes land, and the 390 px shots check the narrow layout).
- **Counters as cards:** one card per counter instead of a table with six buttons a row. Each card shows the name, a plain-word state (In use, No computer yet, Key revoked, Retired), the computer and the date it was enrolled, then three facts: last offline upload, offline sales received and whether a shift is open. It has one primary action: Get enrolment code with no computer, Rename once one is enrolled, Use again when retired. Stop using and Delete sit in the card's menu, which says once why either is unavailable, so the fine print under the buttons is gone. Report lost and Retire this computer are in a quieter row at the foot of a card with a computer; Retire is red and asks for a reason before it runs. A card with no computer shows the three enrolment steps and any waiting code, which can be revoked there. Two counters in use whose names differ only by case, spacing, punctuation or a trailing "(2)" are flagged on both cards, and again while adding or renaming. The branch is chosen on the page (the same switch as the top bar, listing only branches the person works at), and Add counter is in the header.
  - W6 #68 Phase B filled the two gaps. The desktop checks in through the signed-in person's session when they sign in and every minute after (`POST /terminals/sessions/:id/check-in`, one `terminal_check_in` row per enrollment), so the card's first fact is **Last heard from** ("Just now", "12 min ago", or the branch's clock time; "Not yet" until it has checked in) instead of the last offline upload. **App version** is what it reported, with "older than 1.10.0" when another counter in use at the branch reports a newer one. **Open shift** names it: "S-0412 · Nimal Perera, since 09:02". A computer only checks in while someone is signed in there, so silence alone is not an alarm. The card warns only when the server knows a staff session is still open on the counter's key *and* a shift is open, and nothing has arrived for ten minutes ("Not heard from for 25 min, though a shift is open and someone is still signed in there. It may be offline or switched off."). A shift left open with everyone signed out is not flagged. One on an older app version never checks in, so it stays "Not yet" and is never flagged. The page re-reads the counters every minute while it is in view, so "12 min ago" and the warning keep up, and every time is read in the branch's own timezone (from the branch list, then the journal status). The offline-sales fact keeps its "last received" time, which the card used to show on its own.
- **Choosing the offline counter (W6 #68 Phase C, revised D13).** An "Offline counter" panel heads the list: which counter sells through an outage (with who activated it and when), or "No counter sells offline at this branch yet". An owner, or a manager the owner delegated at the branch (Offline selling → assignment authority), gets **Make this the offline counter** in an enrolled counter's menu. It asks for a reason and authorizes that exact computer only; the card and the panel then say **Waiting for activation at the counter**, name who authorized it and why, and say what happens next: someone who may activate offline selling signs in on that computer online and confirms it on This counter. The web never activates. Choosing another counter replaces the waiting authorization (the server supersedes it), and **Revoke authorization** withdraws it with a reason. When a counter already holds the role, the panel says it keeps it until the new one is activated, and that the switch also waits for D11 clearance, linking Offline selling. Everyone else sees the state and "Only an owner, or a manager the owner has delegated…". Refusals read in staff words; a changed nomination version re-reads the panel. Authorizations carry `authorizedByFullName`, so a delegated manager needn't read the staff list. Screenshots: `screenshots/pr-w6-offline-counter/` (the real API and web against a seeded local database, with demo counters added: the waiting panel at 1280 px and 390 px, the card menu, and the authorize dialog).
- **Lost computers and the installer (W6 #68).** Report lost now says, before revoking, when a computer still holds offline permission: revoking stops it online, not offline, and it may keep selling offline until that runs out. The branch's counter-alert recipients get the `device_lost` alert (Settings → Counter alerts), with the reason and the same warning. Afterwards the card says when, why and by whom the key was revoked, repeats the offline warning while it applies (linking Offline selling, where its journal is reviewed), and says what to do next: retire it, or enroll it again if it turns up. Revoking also withdraws an offline-counter authorization waiting on that key; one left from before that change shows as **Can't be activated** instead of waiting. **PharmaCeylon POS for Windows** sits under the cards: the version, a Download installer link, release notes and the SHA-256 for a copy passed around by USB, all from the server's `DESKTOP_RELEASE_*` settings, which P7 fills when it publishes a signed build. Until then the panel says the installer isn't published here yet and links nothing. Counters whose computer reported an older version are named ("Install 1.5.1 on it"). Screenshots: `screenshots/pr-w6-lost-device-installer/` (the real API and web on a seeded local database with demo counters and a sample release configured; Dispensary reported lost through the page).
- **The offline counter's card (W6 #68 Phase C).** Under "keeps selling through an internet outage", the panel shows its readiness, one fact a line with a coloured dot (the dot is the only colour; screen readers hear "Check:" or "Problem:"): offline permission (valid until, ended, or none yet), stock and prices (too old to start selling offline past D4's 15 minutes), and, from the counter's own last report, trusted time, disk space (the counter's own thresholds, now shared), backups and notes or card payments not on the server yet, with when it reported. Then who can sign in offline there: everyone prepared on that computer with Can sign in offline, Joins at the next renewal, Changed their PIN, PIN off or locked, or Can't sell here, and what the permission lets them do offline (acknowledge selling outside hours, close someone else's shift). Anyone whose PIN changed since signing in there gets the line "{Name} can't sign in offline on {counter} until they sign in there once online." Unsynced sales stay on the counter's own card (Offline sales received). Screenshots: `screenshots/pr-w6-offline-counter-card/` (the real API and web on a seeded database, with a nomination, a grant, prepared staff and a health report staged by SQL).
- Screenshots: `screenshots/pr-counters-cards/` (before and after at Colombo — Main, with demo counters added to a local database, one with a computer enrolled; 390 px after).

### Appearance

- **Two sections, one Save.** "Your display" (only your account): theme (Light, Dark, Match device), density and text size, as segmented choices. "Pharmacy brand" (everyone, owner only) keeps every control and its contrast check from the brand PR. The page has one Save and one "Reset to defaults"; the brand card saves through the page (a ref handle), no longer with its own button.
- **Live, then kept.** Every choice shows at once on the whole page and in the preview, and is kept only on Save. Reset puts the PharmaCeylon defaults in the form (and, for an owner, the default brand); nothing changes until Save. Leaving without saving puts back what was saved. Closing or reloading the tab, or following a link in the app, asks first (`lib/use-unsaved-changes.ts`); the browser's back button isn't caught.
- **Preview of real components:** a sidebar in the brand's sidebar style, the app's primary and secondary buttons, status chips, a link, a bar chart in the chart colours and a checkbox. It reads the same tokens as every page, so it shows the draft. It's a picture: none of it is in the tab order. Below about 46 rem of content width it moves under the form.
- **The top-bar switch** saves a theme from outside the page; it becomes the saved theme here and replaces a theme picked but not saved, keeping the other unsaved choices.
- Screenshots: `screenshots/pr-appearance/` (before and after in light and dark at 1440 × 900 and 1366 × 768, 390 px, and `unsaved-preview`: Compact, Plum, Tinted sidebar and Distinct colours chosen but not saved).

## Desktop: Sell

The counter's Sell page (Phase 3). Behaviour, the keyboard map and the checkout contract are unchanged (P2b #103); this is layout and what shows when.

- **Empty sale, find panel.** With search empty, the hint is followed by "Sold recently at this counter": the last eight products this computer sold, newest first, kept in this computer's storage (`sell-empty-model.ts`). A click adds the product the way Enter adds a search result, with the same stock and prescription checks. Out of stock says so in words and can't be added. Quick keys (Ctrl + 1–6) join this panel in their own PR.
- **Empty sale, ticket.** The column headings and the "0 lines" footer are hidden until there is a line. The ticket offers "Recall a held sale (n)" (opens the Held menu) and "Start a return" (opens Returns), and the last sale this session as a card: invoice, total, time, "Saved on the server", and Reprint receipt to the first printer.
- **Long-open shift.** A shift open 13 hours or more shows an amber strip on the empty sale, naming whose shift and for how long, with Close shift (opens Cash & shift). The counter doesn't hold the branch's trading hours, so 13 hours stands in for "longer than a normal day" at every branch.
- **Pay panel before the first item.** Only the total (Rs 0.00, muted) and one sentence on why there's nothing to do yet. No breakdown, payment methods, cash field or "Change to give Rs 0.00". Complete sale is disabled and says why under it.
- **Sale in progress.** Quantity and amount are the strongest text on a line; the name is regular weight and the stock line muted. Rx is a small mark with its state as its accessible name; the per-line "Needs prescription" and Rx-number pills are gone, because the prescription block in the pay panel is the one place that blocks or allows payment.
- **Change to give** appears once cash covers the total, as the largest number on the panel (48 px, the total drops to 30 px). Short of the total it reads "Still to pay". Nothing shows before any cash is typed. The suggested amounts (Exact and the next round notes) are as before.
- **Hold and Discount** sit together above Complete sale ("Before completing"), with Last receipt; Hold left the ticket header. There is no sale note on the checkout contract yet, so Note waits for one.
- **1024 × 640:** the hint, the "No items yet" message and the strip's second sentence hide, so the strip and the two actions fit under the find panel.
- **Not in this PR:** batch and expiry on a line (the counter's catalog has neither; FEFO picks the batch at checkout), and the sale note.
- Screenshots: `screenshots/pr-sell/`, from the real Sell page on fixture answers (`?page=sell&state=empty|long-shift|progress`, `scripts/capture-sell.mjs`), at 1440 × 900, 1366 × 768 and 1024 × 640, light and dark, before and after.

## Quick keys

Decision 2: up to six products per branch that the counters add with Ctrl + 1–6. The mockup (Settings page and the counter's empty sale) was agreed with Shafeek on 7 Dec 2026.

- **Stored on the server:** `branch_quick_keys`, one row per branch: `productIds` in key order (position 1 is Ctrl + 1, at most six, no repeats) and a `version`. No row means no keys.
- **API:** `GET /tenant/branches/:branchId/quick-keys` (`tenant.branches_view`) returns each key as the counter will show it: name, unit, the selling price of the batch the counter sells first (FEFO), what is sellable now, and `problem` (`out_of_stock`, `inactive`, `not_ranged`) when it can't add the product. `?draft=id,id` describes an unsaved list the same way, so the form shows a key's price before Save. `PUT` with `{ expectedVersion, productIds }` (`tenant.branches_manage`): an owner for any branch, a manager only for a branch they manage; a stale version is a 409; every save is audited as `branch.quick_keys_updated`.
- **To the counters:** `GET /sales/pos/catalog` carries `quickKeys: [{ key, productId, name }]`. The counter reads it with its product list, so a change arrives when Sell opens, after each sale, or with Refresh products. A key whose product isn't in the counter's list shows Out of stock. The offline selling screen doesn't show quick keys.
- **Settings › Quick keys** (At the counter): the branch, then six numbered rows. A key shows its product, unit, price and stock, or says in words why the counter can't add it (Out of stock in amber, "Inactive · can't be sold" in red). Up, down and remove on each; the first empty key holds an "Add a product" search of the pharmacy's range (products already on a key are left out); the rest say keys fill in order. One Save, Discard, and the last save time.
- **On the counter:** the keys sit above "Sold recently", two to a row (three at 1024 × 640, where the second line gives way). Ctrl + n, or a click, adds the product exactly as Enter adds a search result, so stock and prescription checks are the same; a key that can't add its product says why. Ctrl + n works from the search field and during a sale, but not while a sale is being completed.
- Screenshots: `screenshots/pr-quick-keys/` (the counter's empty sale with six keys, one out of stock, at 1440 × 900, 1366 × 768 and 1024 × 640, light and dark). The web page was checked by its tests only: this environment can't run the API.

## Desktop: Cash & shift

The counter's Cash & shift page, built to the redesign canvas's "POS Cash and shift" screen.

- **The count is the main column.** Counting the drawer sits on the left, the widest panel. Counted, Should be and the difference sit in the panel's footer with the close buttons, so they stay in view while the rows scroll at 1024 × 640. They update as each row is typed, and the difference ("Short by" or "Over by", in rupees) is the largest figure. Opening a shift uses the same three figures against the last close.
- **Expected cash as a sum.** "Why the drawer should hold Rs …" lists the opening count, cash sales (net of change), any cash paid in, each cash refund and each pay-out, and ends on Expected in drawer (`cash-shift-model.ts`). With no refunds or pay-outs it says so on one line. If the counter's own figure includes sales the server's summary doesn't have yet, the gap is its own line ("Saved on this counter, not yet on the server"), so the lines always add up to the figure the count is checked against.
- **No repeated totals.** The four figure tiles and the separate "Cash in and out" log are gone: both were the same numbers as the sum. Takings this shift keeps sales by payment method (or by hour). Cash refunds appear once, in the sum; only refunds paid back another way are listed under takings. "Waiting to be paid out" shows only when a payout is waiting.
- **The header says what you are doing:** "Close shift S-0412" with whose shift, their role and when it opened, the sync state and Print X report beside the tabs. With no shift it reads "Open your shift".
- **Long-open shift.** At 13 hours or more (the same stand-in for "longer than a working day" as Sell) an amber strip says how long, that the count now covers more than one day's sales, and that closing starts the next shift from a fresh count. The counter doesn't hold the branch's trading hours.
- **A note is needed when the count is off.** The "What happened?" field appears once the count differs and the close buttons wait for it. A count that matches needs no note. The buttons say why they are disabled ("Count the drawer to close.", or the manager's reason and PIN when closing for someone else).
- **Close for the day and Close and hand over** are both full buttons side by side; Ctrl + Enter is Close and hand over, as before.
- **One sale, one time.** Cash sales show "08:10 to 14:30", or one time when there is a single sale. Totals carry Rs.
- Screenshots: `screenshots/pr-cash-shift/`, from the real page on fixture answers (`?page=cash&state=close|long|open`, `scripts/capture-cash.mjs`), drawer counted Rs 5 short, at 1366 × 768 and 1024 × 640, light and dark, before and after.

## Desktop: Returns

The counter's Returns page, built to the redesign canvas's "POS Returns" screen. Behaviour, the server calls and the refund rules are unchanged.

- **Three numbered steps.** "1 Find the sale", "2 Choose what comes back" and "3 Refund to customer" head the three panels. From web and Today stay as tabs of the first panel. The customer strip over the lines is gone: the found-sale card already names them, and the refund-method buttons say where the money goes.
- **Lines that can't come back are one row.** A line with nothing left to return no longer gets a row of its own; one row under the lines says how many and why ("1 line can't be returned. Panadol 500mg Tablets ×2 was refunded on 30 Oct.").
- **Shelf / Quarantine on every line.** The switch shows on each returnable line, quiet until something comes back. "Restock" is now "Shelf", with S as its key (R still works). Prescription and controlled items are locked to quarantine: Shelf is disabled on those lines and the reason sits under the switch ("Prescription items always").
- **Where the stock goes, before confirming.** One sentence above the refund button: "1 unit goes back on the shelf. 1 unit goes to quarantine for the pharmacist to inspect." The per-line breakdown in the refund panel is gone, since each line shows its own refund.
- **Manager PIN only over the limit, directly above the button,** with "Send to web instead" in the block. The two always-on notes about quarantine and the limit at the bottom of the find panel are gone; the page says each where it applies.
- **The refund button says why it is disabled:** "Find the sale first.", "Choose what comes back first.", "Add a note to say what “Other” was." or "Waiting for Dilini's PIN."
- **1024 × 640:** the refund panel tightens (smaller total, shorter method buttons and refund button) so the summary, the limit block and the button stay in view.
- Screenshots: `screenshots/pr-returns/`, from the real page on fixture answers (`?page=returns&state=empty|refund`, `scripts/capture-returns.mjs`), at 1366 × 768 and 1024 × 640, light and dark, before and after.

## Desktop: Counter work

The counter's Counter work page, built to the redesign canvas's "POS Counter work" screen. The rules are unchanged: the counter never edits a line, a mismatch report goes to the approver, and a report on a delivery or a dispatch holds it until the approver answers.

- **Each card leads with what to do.** The title is the next step ("Book in held delivery", "Receive transfer", "Refund customer"), with the reference and what it is underneath and one status chip. The "Approved by …" line on every card is gone: it is said once, in the detail.
- **Late work stands out.** A card shows its time today, else "3 days waiting". The counter has no due date for this work, so more than 2 days waiting is the stand-in for late, and only then is the age in red (`counter-work-display.ts`, `LATE_AFTER_DAYS`).
- **The trail is one line.** "Requested by Kasun J., 29 Oct · approved v3 by Dilini F. on the web, 29 Oct · unchanged since approval · you, Sachini Rathnayake at Counter 2" replaces the three-step strip and the separate "Matches the approved version" note. A changed or withdrawn approval, or one that wasn't needed, still gets its own note.
- **A delivery is a checklist.** Each line has its checkbox, Product, Batch, Expiry, Units (packs under), Free, Damaged and a Check column: "Checked", "To check" with a **Short?** button, or "Reported · fewer arrived". Short? opens the mismatch report already set to that line and "Fewer arrived"; nothing on the line changes at the counter. The canvas's editable received, batch and expiry fields are not built, because the counter doesn't change what was approved.
- **Jump to a line.** "Scan a batch label or type a product" moves to the line with that batch number, else the first product whose name contains the text, and says when nothing matches. Receipt lines carry no barcode, so a product barcode does not find its line.
- **Post sits in a bar that stays in view,** with "4 of 7 lines checked", a progress bar, how many lines are reported, and why Post is off beside the button ("Post receiving unlocks when all 7 lines are checked.", "Waiting for the approver: a line was reported as not matching.", the counter being offline, and so on). The same bar serves a transfer's pick list.
- **No repeated "Next:" note** for work this counter can finish; it shows only for kinds whose counter screen is still to come.
- Screenshots: `screenshots/pr-counter-work/`, from the real page on fixture answers (`?page=work&state=ready|stale|offline`, `scripts/capture-work-redesign.mjs`, four of seven lines checked), at 1366 × 768 and 1024 × 640, light and dark, before and after.

### Counter work: typing over a delivery line

Shafeek decided the receiving checklist should have the canvas's editable fields after all. What arrived, the batch and the expiry can be typed over on each line of a prepared receipt or held delivery. The document never changes at the counter:

- A changed line shows **Changed**, can't be ticked, and has **Send** and **Undo**. Post receiving waits ("Send the changed line to the approver, or undo it.") until every change is sent or undone.
- **Send** raises reports on that line, pinned to the approval and version on screen: "Fewer arrived" or "More arrived" with the count, and "Different batch or expiry" with the batch and expiry typed (`foundBatchNo`, `foundExpiry`, new on the report; either one stands in for the note). As before, an open report holds the delivery until the approver corrects it or keeps it as approved, and the approver sees "found batch B2291, expiry …" on the web.
- Offline, or when the approval changed, the lines stay read-only. The Short? button is gone where the line can be typed over, since typing the count does the same.
- Screenshots: `screenshots/pr-counter-edits/`, the ready fixture with one line typed over (`STATES=edited` in `scripts/capture-work-redesign.mjs`), at 1366 × 768 and 1024 × 640, light and dark. The before is `screenshots/pr-counter-work/work-ready-*-after.png`.

## Desktop: Stock (restyle only)

- **Units read as words.** The catalogue often writes units in capitals ("BOTTLE"), which the page pluralised as "BOTTLEs". `unitWord` now lowers an all-capitals word and pluralises plain words ("3 bottles", "2 boxes"), while measures such as mL and IU keep their case and take no plural.
- **Write off is not the main button.** The footer's Write off is an outline button in the warning colour instead of the filled primary; Ctrl + Enter still opens it. The confirm button inside the write-off sheet is unchanged.
- Screenshots: `screenshots/pr-stock/`, from the real page on fixture answers (`?page=stock`, `scripts/capture-stock.mjs`), at 1366 × 768 and 1024 × 640, light and dark, before and after.

## Web: Inventory (Phase 4)

The back office's Inventory page, built to the approved "Inventory, proposed" mockup in the redesign canvas.

- **The header says what the branch holds.** Units on hand, units that can be sold and the value at cost (with `costs.view`), and this month's write-offs on the line below. The five stat tiles are gone. Export, Start a stocktake (opens the new-stocktake form on Stocktakes) and New adjustment sit at the right.
- **What needs doing comes first.** "Expired batches still on the shelf" and "Batches with an expiry date to confirm" are cards with a count and one link each, shown only when there is something to do. They replace the two alert banners.
- **One row of quick filters.** All, Low stock, Out of stock, Expiring soon, Expired, Quarantined, Reserved and No batches here, each with its product count from the summary (new: `expiredProducts`, `reservedProducts`, `noBatchProducts`). They replace the Stock status and Show selects; a link that arrives with a filter no chip describes (`view=ok`, `show=expiry_review`) fills no chip and the filter banner names it.
- **The table answers "can I sell it, and what next".** Product (form and strength, then Rx, OTC or Controlled), Can sell (coloured only when low or out, with the unit as a word), Level (a bar against the reorder level, and on hand when it differs), Held back, Nearest expiry (an expired batch first, a date inside the warning window highlighted), Other branches and Next step. The row menu keeps Stock details, Batches, Movement history and Adjust stock.
- **Other branches** comes from `stock-by-product`'s new `otherBranches`: sellable units at the other active branches the user may see (an owner every branch, anyone else the branches they work at, a counter login none), most first, branches with nothing left out. One query for the whole page. The column is hidden for someone who works at one branch only.
- **Next step** is Review expired when an expired batch is on the shelf, Add to order (opens a new purchase order for the product) when the product is low or out and the user may order, otherwise View batches.
- **Not built from the mockup:** "Request transfer". A transfer here is always sent from the branch that has the stock; there is no way to ask another branch for it yet, so the column names the branch and the next step stays Add to order. The tabs are renamed "Stock on hand" and "Offline records"; the mockup's Adjustments tab is not added, since adjustments open as a form from any tab.
- Screenshots: `screenshots/pr-inventory/`, signed in as the seed owner at Negombo — Beach Road, at 1440 × 900 and 1366 × 768, light and dark; the before is the page as it was at 1440 × 900.

## Web: Purchasing (Phase 4)

The back office's Purchasing orders page, built to the approved "Purchasing, proposed" mockup in the redesign canvas. Web only: every order is already loaded for the branch, so no API change.

- **The header says what the period cost.** Ordered, received and still on order, in whole rupees, for the period chosen in the toolbar (orders a supplier has: drafts, orders awaiting approval and closed ones are left out), and a link to Purchase movements. Without `costs.view` it gives the number of orders instead. Below it, one supplier alert names the supplier with the most late orders, with a link to that supplier. The six stat tiles and the side column (summary, alerts, related links) are gone. "What to order" shows how many lines the reorder suggestions hold.
- **Stages are the filter.** Draft, Awaiting approval, With supplier, Partly received, Received, and Cancelled or closed short, each a count with one note: drafts older than a week, "Needs you" when the viewer may approve, how many are late, and the period for the finished stages. Click a stage to show it, click again to show all. The Status select and the date range are replaced by the stage grid and a Period select. Open orders always show whatever their date, since a late order from last quarter still needs chasing; received and closed orders show for the period. Old `?status=` links still work (`overdue` shows late orders, `receivable` those with the supplier).
- **The table reads like the mockup.** Order (number and the day it was made), Supplier (lines and units), Value, Stage, Expected (with "N days late" in red, "Due today", "Due in N days" or "No date agreed"), Received (a bar and "x of y" units) and Next step: Issue a draft, Approve when it waits on the viewer, Chase supplier (opens the supplier) when late, otherwise View order. Receiving stays counter work, so there is no receive step here.
- Tabs renamed to the mockup's "Supplier invoices" and "Cash pay-outs".
- **Not built from the mockup:** the "Delivered, not booked in" stage text and "At the counter" step (the order list does not know about deliveries waiting at a counter), and "Issued 6 Nov" (orders do not record when they were issued, so the line says when the order was created).
- Screenshots: `screenshots/pr-purchasing/`, signed in as the seed owner at Colombo — Main, at 1440 × 900 and 1366 × 768, light and dark, plus With supplier selected; the before is the page as it was. Two orders were made late in the local database to show the alert.

## Web: Transfers (Phase 4)

The back office's Transfers page, built to the approved "Transfers, proposed" mockup, with the same layout as Purchasing. Web only, no API change.

- **The header reads as a sentence.** The branch, the period, units sent from and received at the branch, how many transfers are on the way, and a Transfer movements link; below it, how many transfers are past their expected date. Export moves into the header beside New transfer. The six stat tiles and the side column (summary, alerts, quick actions) are gone.
- **Direction tabs:** All, Coming in, Going out, relative to the selected branch. They narrow the stage counts and the table.
- **Stages are the filter:** Awaiting approval ("Needs you" when the viewer may approve at the sending branch), Ready to send, On the way and Partly received (each with how many are past their expected date), Received (for the period) and Cancelled or rejected. The Status select, From and To selects and the date range become one Other branch select and a Period select. Open transfers always show; finished ones follow the period. Old `?status=` links still work.
- **The table:** Transfer (number, the day it was requested), Route (from → to, with "Coming in · dispatched 18 Nov", "Going out · asked by …"), Items (products and units), Stage, Expected ("18 days late" in red, "Due today", "In 2 days", or "On time" / "Arrived N days late" once received), Received (bar and units) and Next step: Approve at the sending branch, Dispatch or Receive (at a branch live on PharmaCeylon POS, "Dispatch at the counter" / "Receive at the counter", muted), Chase <branch> when an outgoing transfer is late, otherwise View. Every step opens the transfer.
- **Not built from the mockup:** "Request transfer" stays "New transfer", because a transfer is still raised by the branch that sends the stock (there is no way to ask another branch for stock yet), and "Delivered, not confirmed" and "deliveries waiting at the counter" need counter data the list does not have.
- Screenshots: `screenshots/pr-transfers/`, signed in as the seed owner at Kandy — Branch 2, at 1440 × 900 and 1366 × 768, light and dark, plus On the way selected; the before is the page as it was.

## Web: Stocktakes (Phase 4)

The back office's Stocktakes list, built to the approved "Stocktakes, proposed" mockup, with the same layout as Purchasing and Transfers. Web only, no API change; the stocktake workspace is unchanged.

- **The header:** the branch, the period, counts submitted, lines that differ and the net difference in units and money for those counts, and an Inventory batches link; below it, how many counts are waiting for a reviewer. Export sits beside New stocktake. The six stat tiles and the side column are gone.
- **Stages are the filter:** Draft ("Not scheduled"), Scheduled (when the next one starts), Counting (lines counted of all lines being counted), Waiting for review (submitted, under review, or approved but not posted: "Needs you" when the viewer may review, approve or post it, and did not count it), Posted (for the period) and Cancelled. The Status select becomes a Period select. Old `?status=` links still work (`attention` lands on Waiting for review).
- **The table:** Stocktake (number, title, Blind), Area (label and products), Stage, Counted (bar and lines), Difference (lines that differ and the net units and money, in red when stock is short; hidden on a blind count), Counted by (who, with when it started, was submitted or was posted) and Next step: Review differences, Post the count, "Waiting for a reviewer" (muted) when it is someone else's move, Finish and schedule, View progress or View. Each opens the stocktake's workspace. The quick-summary drawer, reachable only from the old row's eye icon, is removed.
- Screenshots: `screenshots/pr-stocktakes/`, signed in as the seed owner at Colombo — Main, at 1440 × 900 and 1366 × 768, light and dark, plus Waiting for review selected; the before is the page as it was.

## Web: Suppliers (Phase 4)

The back office's Suppliers list, built to the approved "Suppliers, proposed" mockup. The supplier window is unchanged apart from opening on a chosen tab.

- **The header says what the pharmacy owes.** What we owe, how much of it is overdue, this month's orders and their value, and a Supplier invoices link (for someone who handles supplier money); below it, how many suppliers have overdue bills and which one is on hold. The five stat tiles and the side column (period summary, top suppliers, recent activity) are gone; Export moves into the header.
- **Status chips with counts:** All, Active, On hold, Inactive and Overdue bills replace the Status select and the overdue tile. Type and Payment terms stay as selects. `?status=` and `?overdue=1` links pick a chip.
- **The table:** Supplier (name with an On hold or Inactive flag, code and type), Contact (phone, email), Terms, We owe (amount and when it is due, red when overdue, or "Nothing owed"), Last order (date and orders this month) and Next step: Record payment when bills are overdue and the viewer may pay (opens the supplier on its Money tab), New order for an active supplier when the viewer may order (opens Purchasing's new-order form with the supplier chosen, through a new `?supplierId=`), otherwise View.
- **API:** the supplier list gains `ordersThisMonth` per supplier (cancelled orders left out, the same month boundary as the summary's total), with a spec.
- Screenshots: `screenshots/pr-suppliers/`, signed in as the seed owner, at 1440 × 900 and 1366 × 768, light and dark, plus Overdue bills selected; the before is the page as it was.

## Not done yet

These items in #205 come in later PRs:

- **Pharmacist, cashier and inventory clerk dashboards** getting the grouped queue and the same header.

## Screenshots

`screenshots/pr1-tokens/` holds before and after captures for the token PR. Web pages are at 1440 × 900 (before and after) and 1366 × 768 (after), signed in as the seed owner. Desktop pages are at 1366 × 768 and 1024 × 640, from the screenshot fixture. Each is in light and dark. The changes are deliberately small: muted text and links get darker on light, muted text gets lighter on dark, and the default teal is one step deeper.

`screenshots/pr-dashboard/` holds the owner dashboard before and after, in light and dark, at 1440 × 900 and 1366 × 768 (full page), plus the manager dashboard in light at 1440 × 900. All are signed in as the seed users at Colombo — Main.
