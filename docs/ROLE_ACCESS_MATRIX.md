# Role-Based Access Matrix

This document defines which pages each role can access in PharmaCeylon. The tables describe the
web app as it behaves today; [After desktop POS](#after-desktop-pos-target-decided-2026-10-27)
describes the decided target once a branch moves checkout to PharmaCeylon POS.

## Roles

| Role              | Description                                                                     |
| ----------------- | ------------------------------------------------------------------------------- |
| `owner`           | Tenant owner. Full system access including billing and tenant config.           |
| `manager`         | Branch/operations manager. Near-full access except tenant-level settings.       |
| `pharmacist`      | Licensed pharmacist. Handles dispensing, POS, supplier and stock workflows.     |
| `cashier`         | Front-desk cashier. Processes sales and can browse products.                    |
| `inventory_clerk` | Stock management staff. Manages inventory, purchasing, transfers, and products. |

Tenants may also create **custom roles** (see `docs/API_CONTRACT.md` and the Users & Roles → Roles & Permissions page) with any subset of the permission catalog. Custom roles use the `custom` sentinel in `RoleName` and resolve their access from a per-tenant `Role`/`RolePermission` grant, not from this static matrix.

## Page Access Matrix

| Page               | Route              | owner | manager | pharmacist | cashier | inventory_clerk |
| ------------------ | ------------------ | ----- | ------- | ---------- | ------- | --------------- |
| Dashboard          | `/dashboard`       | yes   | yes     | yes        | yes     | yes             |
| POS / Checkout     | `/pos`             | yes   | yes     | yes        | yes     | —               |
| Sales history      | `/sales`           | yes   | yes     | yes        | yes     | yes             |
| Products           | `/products`        | yes   | yes     | view       | view    | yes             |
| Catalog management | `/products/manage` | yes   | yes     | view       | view    | yes             |
| Suppliers          | `/suppliers`       | yes   | yes     | yes        | —       | yes             |
| Inventory          | `/inventory`       | yes   | yes     | yes        | —       | yes             |
| Purchasing         | `/purchasing`      | yes   | yes     | yes        | —       | yes             |
| Transfers          | `/transfers`       | yes   | yes     | yes        | —       | yes             |
| Reports            | `/reports`         | yes   | yes     | —          | —       | —               |
| Audit Log          | `/audit`           | yes   | yes     | —          | —       | —               |
| Users & Roles      | `/users`           | yes   | yes\*   | —          | —       | —               |
| Settings           | `/settings`        | yes   | yes\*   | —          | —       | —               |

> **yes\*** = access with limitations (e.g. manager cannot escalate roles to owner, cannot modify tenant-level settings).
>
> **view** = page is visible (nav shown) but write operations (create/edit/delete) are restricted at the page and API level.

## After desktop POS (target, decided 2026-10-27)

Decided in [POS_V1_REVIEW.md](POS_V1_REVIEW.md) (D10, D-W1, D-W3, D-W4); page-by-page detail in
[WEB_BACKOFFICE_TARGET.md](WEB_BACKOFFICE_TARGET.md). Nothing below is implemented yet. Each
change applies to a branch once its "desktop POS live" switch is on. The web till itself was
removed under P7 #53: `/pos` is the "Checkout has moved" page for everyone, at every branch.

| Page | Route | Change from today | Who, by default |
| --- | --- | --- | --- |
| POS / Checkout | `/pos` | Removed. Checkout, held carts, refunds and prescription capture move to PharmaCeylon POS | Everyone who has `sales.pos_use` today uses the desktop instead |
| Sales (new) | `/sales` | Sales history, sale detail and receipt copies; remote refund authorization | Reading: `sales.view` (owner, manager, pharmacist, inventory clerk). Authorizing refunds: a new remote-refund permission |
| Counters (new) | Settings → Counters | Registers, enrollment, revoke, retire, offline-counter readiness | `tenant.management` (owner, manager), the key the terminal registry already checks. Offline-device assignment: owner, or a manager the owner delegated (D13) |
| Every page except the user's own account | — | Cashier-only users see only My Profile, Password & Security and personal display settings, and land on a "Use PharmaCeylon POS" page (D-W4) | Built-in cashier, and any custom role without back-office access |
| Operations pages | `/inventory`, `/purchasing`, `/suppliers`, `/transfers`, `/stocktakes` | Same people keep access. Physical steps (receive, dispatch, start and submit a count, adjust, write off, quarantine, cash payout) become handoffs to the counter. Count lines can still be entered on phones while a count is open (D-W3) | Unchanged |

Cashier-only access is web scoping, not authorization. The cashier keeps its API permissions
(`products.view`, `customers.view`, `prescriptions.view`, `inventory.view`, `sales.view`,
`sales.refund` and others) because the desktop POS uses the same keys. Back-office access is a
role setting, not a `RoleName` check, so custom roles can be given it or not.

Roles & Permissions groups the catalog three ways:

| Group | What it covers | Keys |
| --- | --- | --- |
| Manage from anywhere | Viewing, editing, approving and administration from the web, mobile or a remote desktop session | Today's view, manage, approve, invoice and pay keys |
| At the counter | Physical effects that work only from an enrolled, locally used desktop, owners included | Today's `sales.pos_use`, `sales.refund`, `purchasing.receive`, `inventory.*` stock keys and similar; their names stay, their physical effects need a counter |
| Offline capabilities | What a prepared person may do on the offline counter | `sales.offline_hours_acknowledge` (business-hours acknowledgement) and `sales.offline_handover_assist` (assisted shift handover), owner and manager by default (W7). Planned: offline-device assignment (owner, delegable), local activation |

New keys are added to `apps/api/src/security/permission-catalog.ts` by the epic that introduces
each endpoint (P1, P2, P4, P5 or W3). Planned: back-office web access (D-W4), terminal management,
offline assignment and activation, the two offline capabilities and remote refund authorization.
Exact names are chosen when they are added. Discrepancy review is `inventory.resolve_stock_cases`
(P5 #51, below).

The two offline capabilities protect no endpoint: P3 signs them into the branch's offline grant
for each prepared staff member who holds them there (see [W7_COUNTER_POLICY.md](W7_COUNTER_POLICY.md)).
Settings → Payments and Settings → Offline policy use `tenant.management`, like the rest of
Settings, and the read-only `GET /tenant/branches/:branchId/counter-settings` checks it at the
target branch.

Settings → Offline policy also provides **Offline-device assignment authority** for owners.
An owner can explicitly grant or revoke authority per staff member and selected branch. Eligible
staff must be active, assigned to that branch, and hold `tenant.management`, including through a
custom role. Owners already hold assignment authority and cannot be selected as delegates.
The list includes every active grant and up to 50 recent revoked grants. Revocation requires a
reason and also revokes outstanding device authorizations made with that delegation; it does
not deactivate an already nominated device. Role changes alone never create a delegation.
The API rechecks live owner and delegate authority on every change. Local device activation and
offline grants remain separate steps.

## Inventory actions (built-in defaults)

The Inventory page is visible to every role holding `inventory.view` (all five built-in roles). What each can *do* there:

| Action | Permission | owner | manager | pharmacist | cashier | inventory_clerk |
| --- | --- | --- | --- | --- | --- | --- |
| See stock, batches, movements | `inventory.view` | yes | yes | yes | yes | yes |
| See batch cost and stock value | `costs.view` | yes | yes | yes | — | yes |
| Add stock / confirm imported expiry | `inventory.manage` | yes | yes | — | — | yes |
| Write off stock (any decrease) | `inventory.write_off` | yes | yes | — | — | — |
| Send a write-off for approval | `inventory.manage` or `inventory.write_off` | yes | yes | — | — | yes |
| Quarantine units | `inventory.quarantine` | yes | yes | yes | — | yes |
| Release from quarantine | `inventory.release_quarantine` | yes | yes | yes | — | — |
| Quarantine all expired stock | `inventory.manage_bulk` | yes | yes | — | — | — |
| Review offline stock cases and approve their plans | `inventory.resolve_stock_cases` | yes | yes | — | — | — |
| Settle an approved stock case at the counter (count, correct, post) | `inventory.manage` | yes | yes | — | — | yes |
| Settle a refused offline record (record it or don't honour it) | `sales.review_offline_entries` | yes | yes | — | — | — |
| Export the Sales list as a CSV (customer columns also need `customers.view`) | `sales.export` | yes | yes | — | — | — |
| Change a product's price, a branch's own price or the NMRA maximum | `products.price` | yes | yes | — | — | — |
| Export the prescription register as a CSV, with patient names | `prescriptions.export` | yes | yes | — | — | — |
| Correct (until dispensed), cancel or link a prescription to a customer | `prescriptions.manage` | yes | yes | yes | — | — |
| Check a recorded prescription at a counter | `prescriptions.create` **and** a current SLMC registration; anyone selling can take a pharmacist's PIN | — | — | yes | — | — |

- **Cost is one permission for the whole app.** `costs.view` governs every figure that says what something cost or what it earns — batch costs and stock valuation, unit costs and order values, supplier prices on an order line, stocktake variance values, and any margin derived from them. It replaced the per-module `inventory.view_cost` and `purchasing.view_cost`, which answered the same question differently depending on the screen you were standing on. The API withholds the value (`null`); pages show a dash, never a zero.
- **Writing off directly or sending it for approval are separate actions (P1).** Posting an adjustment is counter work. A write-off that needs approval (no `inventory.write_off`, or over the tenant's threshold for a role that may not approve its own requests) is refused before anything moves; the web then sends the same write-off as a request, which anyone with `inventory.manage` or `inventory.write_off` may do from anywhere. Nothing moves until someone with `inventory.write_off` approves it and it is posted.
- **Releasing is a quality decision**, so it sits with pharmacists and managers rather than the clerk who may have held the stock. Expired stock can't be released at all.
- **Posting from the desktop counter** (`/terminal-commands/*`, P1 signed commands) needs `terminal.execute` **and** the posted operation's own permission. Since 2026-10-29 every counter role holds `terminal.execute` by default (owner, manager, pharmacist, cashier, inventory clerk; migration `20261029105000_terminal_execute_counter_roles` grants it to existing built-in roles, while custom roles keep their tenant's choice and the 2026-10-28 backfill). The operation keys (`stocktakes.review`, `transfers.manage`, `sales.refund`, …) still decide what each role may post or refund. Removing `terminal.execute` from a role stops its desktop posting without touching what it can do on the web.
- **Activating the offline counter at the counter** (revised D13) needs `terminal.activate_offline`, owner and manager by default (migration `20261031020000_terminal_activate_offline_permission` grants it to the built-in roles; custom roles opt in). It is deliberately separate from *authorizing* which counter it should be, which stays with owners or a manager the owner explicitly delegated.
- **Other branches at the counter** (P2b #103, decided 2026-11-05). The desktop Stock page shows every other active branch of the tenant for a product as *In stock*, *Low* or *Out* — never a quantity, cost or batch — and *Ask the pharmacist* for a controlled product, so the counter can answer "does another branch have it?" without advertising where scarce or abusable stock sits. It needs `inventory.view_other_branches_availability`: owner, manager, pharmacist and cashier by default (migration `20261105400000_other_branch_availability` grants it to the built-in roles; custom roles opt in), listed under *At the counter (desktop)* so an owner can switch it off per role. A PIN-opened counter login gets no other branches from `products/:productId/stock`; the web's full detail (branches the person works at, every branch for owners) is unchanged.
- **Till shifts at the counter** (P2b #103). Opening and closing your own shift needs only `sales.pos_use`, because selling at a counter needs an open shift. Closing *someone else's* shift — the absent-cashier close, with your own PIN, a reason and the count — needs `shifts.close_others`, owner and manager by default (migration `20261105200000_till_shifts` grants it to the built-in roles; custom roles opt in). The cashier stays on the record as the shift's owner and the manager as the person who closed it.
- **Offline stock cases** (P5 #51, revised D10). When an offline sale syncs and central stock can't cover it, its batches wait on a case. Reviewing the case (the sale, the batch timeline since the snapshot, pending quantities) and approving how it is resolved needs `inventory.resolve_stock_cases`, owner and manager by default (migration `20261107000000_offline_stock_case_resolution` grants it to the built-in roles; custom roles opt in) — on the web, from anywhere, at Inventory → Stock cases. Doing it — the physical count, the correction and posting the sale's stock — is counter work for someone with `inventory.manage` (owner, manager, inventory clerk), through a signed command at the branch's enrolled counter. The existing self-approval policy applies, and the requester, approver and person at the counter are recorded separately.
- **Refused offline records** (P5 #51 slice 4). A journal entry the server rejected stops its counter from finishing its sync. Deciding what happens to it — record it as it happened, or don't honour it — and approving that decision needs `sales.review_offline_entries`, owner and manager by default (migration `20261110100000_offline_journal_settlement` grants it to the built-in roles; custom roles opt in), on the web at Inventory → Refused offline records. It is a money decision about a sale the counter already took, so it sits with the people who approve refunds and stock cases, not with the cashier who made it. A recorded sale's stock then waits on a stock case, as above.
- **Write-offs moved from a hardcoded owner/manager check to `inventory.write_off`**, so a tenant can grant it to a custom role. The migration gave the new quarantine and release grants to any custom role that already had `inventory.manage`, so nobody lost an ability they had.

## Purchasing actions (built-in defaults)

| Action | Permission | owner | manager | pharmacist | cashier | inventory_clerk |
| --- | --- | --- | --- | --- | --- | --- |
| See orders and deliveries | `purchasing.view` | yes | yes | yes | — | yes |
| See unit costs and order values | `costs.view` | yes | yes | yes | — | yes |
| Raise, edit and issue orders | `purchasing.manage` **and** `costs.view` | yes | yes | — | — | yes |
| Book a delivery in | `purchasing.receive` | yes | yes | — | — | yes |
| Approve, reject, short-close, cancel | `purchasing.approve` | yes | yes | — | — | — |
| Accept an over-delivery | `purchasing.approve` | yes | yes | — | — | — |
| Accept a price above the order | `purchasing.approve` | yes | yes | — | — | — |
| See and change a supplier price list | `suppliers.manage_prices` | yes | yes | — | — | — |
| Record supplier invoices, raise / void debit notes | `purchasing.invoice` | yes | yes | — | — | — |
| Record and void supplier payments, apply debit notes | `suppliers.pay` | yes | yes | — | — | — |

- **Raising an order needs the cost permission too.** An order is a promise to pay a price, so `purchasing.manage` alone is not enough — a role that cannot see costs cannot commit the pharmacy's money. The API refuses, and the New purchase order button is disabled with the reason on it.
- **Receiving split away from managing orders**, so a storekeeper can book deliveries in without being able to raise or price one. The migration granted `purchasing.receive` to every role that already had `purchasing.manage`, so nobody lost an ability.
- **Costs are a separate key now.** The defaults match what every role could already see (anyone with `purchasing.view`), but an owner can now take costs away from a role — which was impossible before. Withholding happens in the API: `unitCost`, `packCost`, order values and delivery values come back `null`.
- **Money is separate from stock.** Recording what a supplier billed and what was paid moved out of `suppliers.manage` (which the clerk holds) into `purchasing.invoice` and `suppliers.pay`. The clerk who books a delivery in never sees payables; the Invoices tab only appears for someone holding either key. Custom roles that already had `suppliers.manage` kept both.
- **Agreeing what a supplier charges is its own permission.** `suppliers.manage` (which the inventory clerk holds) covers the supplier record; the price list — reading it included — needs `suppliers.manage_prices`, granted to owners and managers. A clerk raising an order still gets lines priced from the list; they just cannot change what the pharmacy has agreed to pay. Custom roles that already held `suppliers.manage` keep the new key, because that was a deliberate choice someone made.

## Customer payments (built-in defaults)

| Action | Permission | owner | manager | pharmacist | cashier | inventory_clerk |
| --- | --- | --- | --- | --- | --- | --- |
| Take a customer's payment against credit (cash, card or mobile wallet) | `customers.collect_payment` | yes | yes | yes | yes | — |
| Reverse a customer payment, with a reason | `customers.void_payment` | yes | yes | — | — | — |
| Allow a customer credit and set their limit | `customers.manage_credit` | yes | yes | — | — | — |

- **Credit is off for each customer until an owner or manager allows it.** Customers who had bought on credit before payments existed were allowed credit with no limit, so nothing they did changed.
- **Owed is tenant-wide.** A customer may buy on credit at one branch and pay at another; the payment records the branch that took it.
- **Web:** the customer page shows Take a payment to `customers.collect_payment` while they owe something, Credit settings to `customers.manage_credit`, and, in the Overview tab's payments, Reverse payment to `customers.void_payment`. Reports › Customers › Owed on credit (aged receivables) needs `reports.view` and `customers.view`.

## Customer loyalty (C1 #397, built-in defaults)

| Action | Permission | owner | manager | pharmacist | cashier | inventory_clerk |
| --- | --- | --- | --- | --- | --- | --- |
| See tier, points balance, expiring points and perks | `loyalty.view` | yes | yes | yes | yes | — |
| Enrol a customer, with their mobile number and consent | `loyalty.enrol` | yes | yes | yes | yes | — |
| Take points as a payment at an online counter, after the SMS code | `loyalty.redeem` | yes | yes | yes | yes | — |
| Add or remove points with a reason | `loyalty.adjust` | yes | yes | — | — | — |
| Settings › Rewards (rates, tiers, perks, limits) | `loyalty.configure` | yes | yes | — | — | — |

- **Points belong to the pharmacy, not a branch.** A member earns at one branch and spends at another, so every key is checked like `customers.view`, not per branch stock.
- **Only the owner sets a tier by hand.** That stays an owner action (the owner role cannot be edited), with a reason and an end date, rather than a grantable key.
- **Spending points needs the counter.** `loyalty.redeem` is only honoured on an enrolled online counter; the web has no route that spends points.

## Pharmacist qualification (P1)

| Action | Permission | owner | manager | pharmacist | cashier | inventory_clerk |
| --- | --- | --- | --- | --- | --- | --- |
| See pharmacist registrations | `users.view` | yes | yes | — | — | — |
| Record or revoke a pharmacist's SLMC registration | owner only (route gate `users.manage`) | yes | — | — | — | — |
| Clinical execution at the counter | the operation's permission **and** a current registration | registration needed | registration needed | registration needed | registration needed | registration needed |

- **Qualification is a recorded fact, not a role.** The pharmacist role and permissions such as `sales.approve_controlled` say what someone may do. They do not say that the person is a registered pharmacist. Clinical execution also needs that person's current SLMC registration, which only an owner records. An owner who dispenses needs one too.
- **Owner only, and not configurable.** Granting `users.manage` to a role doesn't let it record registrations. A manager can't make themselves, or anyone else, qualified.
- **Where (#301).** Users & Roles → SLMC registrations (`/users/registrations`). Managers see the list, expiry reminders and branches with nobody registered; only an owner sees Record, Renew and Revoke (revoking needs a reason). The page is UX only: the API refuses anyone else.

## Approving your own requests

Holding an approve permission (`purchasing.approve`, `transfers.approve`, `returns.approve`, `stocktakes.review`) lets someone approve *other people's* requests. Whether they may approve requests **they raised** is the tenant's choice in Settings → Approval Rules:

| Role | Default |
| --- | --- |
| Owner | may approve own |
| Manager | may approve own |
| Pharmacist, inventory clerk, cashier, custom roles | need a second approver |

A small pharmacy run by its owner is never blocked; a clerk's transfer, return or stocktake count still gets a second pair of eyes. Owners can switch any role on or off, including custom roles.

## Role Groups (code constants)

These are the named groups used in `app-shell.tsx` for nav-level visibility:

| Constant           | Roles                                       | Used by                                     |
| ------------------ | ------------------------------------------- | ------------------------------------------- |
| `ADMIN_ROLES`      | owner, manager                              | Audit Log, Users & Roles, Settings          |
| `POS_ROLES`        | owner, manager, pharmacist, cashier         | `/pos` page guard and its deep links (not the nav since W1) |
| `CATALOG_ROLES`    | owner, manager, cashier, inventory_clerk    | Products                                    |
| `OPERATIONS_ROLES` | owner, manager, pharmacist, inventory_clerk | Suppliers, Inventory, Purchasing, Transfers |
| `INSIGHTS_ROLES`   | owner, manager                              | Reports                                     |

Pages without a `roles` restriction (Dashboard) are visible to all authenticated users.

Target: nav gates on permissions (`usePermissions()`) rather than these role groups. Since W1,
Customers and Prescriptions gate on `customers.view` and `prescriptions.view` alone. With the web
till removed (P7 #53), POS / Checkout, the Quick Sale button and the search's POS action are gone
from the web, `POS_ROLES` is gone, and `/customers` and `/prescriptions` use
`COUNTER_STAFF_ROLES` (the same four roles).

## Enforcement Layers

Access is enforced at three levels:

1. **Nav visibility (frontend)** — The sidebar hides pages the user cannot access. This is a UX convenience, not a security boundary.

2. **Page-level guards (frontend)** — Individual pages should check roles before rendering write actions (create/edit/delete buttons). Read-only users see data but cannot modify it.

3. **API guards (backend)** — NestJS `@RequirePermission(...)` decorator + `RolesGuard` on each endpoint, resolved against the tenant's configurable `Role`/`RolePermission` grants (see `apps/api/src/security/permission-catalog.ts`). This is the authoritative enforcement layer. Even if the frontend is bypassed, the API rejects unauthorized requests. The `owner` role's grants are hardcoded and non-editable, so a tenant can never lock out every owner.

## Design Decisions

- **Dashboard** is unrestricted because each role sees a tailored summary relevant to their function.
- **Products** is open to every role because all staff may need to look up drug information, which is what Search Catalog used to be for. Its Reference catalog tab absorbed that page (`/catalog` now redirects there), so the route guard admits `catalog.view` as well as `products.view` and the two tabs are gated separately — a tenant that granted one key and not the other keeps exactly the access it had. Write actions stay behind `products.manage`.
- **POS** excludes `inventory_clerk` as they do not process customer sales.
- **Catalog management** (`/products/manage`) holds the work queue, categories and tags. Reading it takes `products.view` and every action inside takes `products.manage` — the same pair the `/products/organize` and `/products/nmra-matches` screens it replaced required, so consolidating four screens into one changed no one's access. Both old routes redirect to the matching filter.
- **Reports** (the analytics/financial section labeled "Insights" in the nav group) is restricted to owner and manager to protect sensitive financial data.
- **AI Insights** (`/insights`) is a separate, unrestricted hub aggregating every role's own dashboard recommendations — every role sees their own relevant insights, reached via the "View all insights" link on their dashboard rather than a sidebar entry (same pattern as `/notifications`). Owner/manager additionally see insights sourced from the 6 report sections whose backend already computes them (stock movement, transfers, stocktakes, purchase summary, supplier spend, supplier performance); that report-sourced content is gated inline by the `reports.view` permission, not by a route-level restriction, so it simply doesn't fetch/render for the other three roles.
- **Admin** pages are limited to owner and manager to prevent privilege escalation.
- **Owners can't skip the counter.** After desktop POS, physical stock, branch cash, refund execution and dispensing need an enrolled, locally used desktop for every role, owners included (revised D10). The owner shortcut in `RolesGuard` covers permissions, not that local-execution check.
- Owner/manager can grant any of the above to a custom role via Users & Roles → Roles & Permissions — this matrix describes the built-in defaults, not a hard ceiling.


### W3 web access setting (2026-10-28)

Roles now carry `backOfficeAccess`, separately from operation permission keys. The role editor
saves it with the permission selection. Built-in cashier defaults to false; other built-ins
and existing custom roles retain web access. New custom roles start with it off unless explicitly
copied/enabled. Owner access is locked on, with a database constraint as well as the service check.
Seed reruns preserve an administrator's existing setting.

`GET /tenant/my-permissions` returns the setting resolved across the caller's roles at the
selected branch (owner access is retained across branches). No desktop/API permission is
removed by disabling web access. This is web scope, not a replacement for API authorization.
The shell does not mount denied route content and hides navigation, search and notifications.
Personal profile, password/security and display pages remain available; tenant password-policy
controls still require web access. Unknown/failed scope reads do not expose branch pages.

Before a branch is desktop-live its existing web workflows remain available. At a live branch,
a counter-only role sees the Use PharmaCeylon POS landing content. During an owner fallback it
can also open `/pos`; the rest of the back office remains scoped. Permission groups describe
remote management versus counter execution, with mixed workflow descriptions retaining their
local physical steps. Offline capabilities, PIN preparation and device-assignment delegation
are not granted by this web setting and remain follow-up W3/P2/P3 work.
