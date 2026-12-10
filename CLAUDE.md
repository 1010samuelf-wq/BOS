# Just Cake — Bakery Operations System (BOS)

Operations platform for a working kosher bakery: order taking, a tablet POS, an
admin web dashboard, a public ordering site, plus recipe costing, production
planning, payroll hours and a simple AP/AR ledger.

**The backend is the single source of truth.** Every client talks to the same
API. Read `docs/SPEC.md` for the product spec and `docs/PERMISSIONS.md` for the
role/section model.

## Layout

```
app/          FastAPI backend — models, schemas, services, api/v1 routers
alembic/      migrations
tests/        pytest suite (SQLite in-memory by default)
web/          admin dashboard (React + Vite + TanStack Query)  -> just-cake-dashboard.fly.dev
              + Just Cake Easy, the big-button tablet layout (web/easy.html,
                web/src/easy/)                                -> just-cake-easy.fly.dev
                                                                 = easy.justcakemtl.com
tablet/       tablet POS (Expo / React Native, expo-router)     -> EAS OTA channel "production"
menu/         public menu site, view only: to order, customers call -> justcakeskosher.com
docs/         spec, deployment, backups, permissions, in-flight handoffs
```

## Commands

```bash
# backend  (venv at ./.venv, Python 3.14)
source .venv/Scripts/activate      # Git Bash on Windows
python -m pytest                   # full suite
alembic upgrade head
python dev_server.py               # SQLite dev API on :8000, auto-schema + seeds admin

# web
cd web && npm install && npx tsc --noEmit && npm test && npm run dev   # :5173

# tablet
cd tablet && npm install && npx tsc --noEmit && npx jest
```

There is **no browser-based way to view the tablet UI** in this project. Tablet
changes are verified with `tsc` + `jest` + a real device. Don't hunt for a
preview harness; there isn't one.

## Deploying

| Target | App | How |
|---|---|---|
| Backend | `just-cake-bakery` | `flyctl deploy --remote-only --depot=false` from repo root |
| Dashboard | `just-cake-dashboard` | build `dist/` first (below), then same flyctl command from `web/` |
| Easy (tablet layout) | `just-cake-easy` | same build as the dashboard, then `flyctl deploy --remote-only --config fly.easy.toml` from `web/` |
| Menu | `just-cake-menu` | same pattern from `menu/` |
| Tablet (JS only) | EAS | `npx eas-cli update --branch production --platform android -m "..."` |
| Tablet (native dep added) | EAS | full `eas build` — an OTA **cannot** add a native module |

Two deploy landmines, both of which have bitten:

1. **`web/Dockerfile` ships a *prebuilt* `dist/`** — `flyctl deploy` does not
   build the frontend. Always run this first, or you silently ship a stale bundle:
   ```bash
   cd web && VITE_API_URL=https://just-cake-bakery.fly.dev npm run build
   ```
   Then confirm: `dist/` timestamp is fresh, it contains a marker string from your
   change, and it contains no `localhost:8000`.
2. **Never OTA the tablet from a dirty tree.** `eas update` bundles the *whole*
   current working directory. If unfinished work (especially anything importing a
   native module the installed binary lacks) is present, the tablets crash on
   launch. Isolate the change first — see the git-stash recipe in
   `docs/OFFLINE_HANDOFF.md`.

   **This constraint is now historical.** The offline work shipped in the
   v1.1.0 binary (versionCode 4, 2026-08-30), so any tablet on 1.1.0 already has
   netinfo and an ordinary OTA from `main` is safe again. The recipe below only
   applies if you ever need to publish to the **old 1.0.0 runtime**: branch from
   the commit before the offline work (`b9b3f68^`), OTA from there, then merge
   back. Prove the bundle is clean before publishing:
   ```bash
   grep -rn "netinfo\|offline/\|OutboxProvider" tablet/src tablet/app   # must be empty
   ```
   and after `eas update`, grep the exported bytecode as a second check:
   ```bash
   grep -a RNCNetInfo tablet/dist/_expo/static/js/android/*.hbc          # must be empty
   ```

**The production branch now serves two runtimes.** `runtimeVersion.policy` is
`appVersion`, so an OTA is only picked up by tablets whose installed APK has a
matching version. Every update before 2026-09-02 was runtime **1.0.0**; the
first **1.1.0** update was published on 2026-09-02. A tablet still on the old
1.0.0 APK therefore receives nothing new no matter how many times you run
`eas update` from `main` — it needs the 1.1.0 APK installed. Check which
runtimes are live with `eas update:list --branch production` before assuming
a fix reached the shop floor.

`.github/workflows/deploy.yml` does all of this on GitHub Actions (manual
dispatch, gated on the backend suite) if you'd rather not deploy locally.

## Landmines

These are all real bugs that were shipped or nearly shipped. Read before editing.

- **Production refuses to boot on a bad config, and that check is newer than
  the running release.** `Settings.validate_for_runtime()` raises on a dev/short
  JWT secret, a non-Postgres URL, or *any* localhost entry in
  `BOS_CORS_ORIGINS`. Deploying this took the live API down for ~1 minute: prod's
  `BOS_CORS_ORIGINS` still had a `http://localhost:5173` entry from local
  testing, so every machine crashed on import while `release_command` (which
  doesn't build the app) had already passed. Before deploying the backend after
  a gap, check the secret actually holds only https origins — the value is not
  readable from `flyctl secrets list`, only its digest, so the cheap way to be
  sure is to set it explicitly. The recovery is `flyctl secrets set
  BOS_CORS_ORIGINS=...`, which restarts the machines with the new value.
- **A JWT stays valid until it expires, unless the version says otherwise.**
  `users.token_version` is stamped into every token as `tv` and checked on each
  request; bumping it retires every session that employee has. It is bumped
  automatically on a PIN reset and on setting a new PIN, and on demand via
  `POST /auth/sign-out-everywhere`. A token with no `tv` claim is treated as
  version 0 so deploying the check didn't sign the whole shop out.
- **PIN login locks the employee row, and counts failures per address.**
  `auth._find_user` does `SELECT … FOR UPDATE`; without it parallel guesses all
  read the same failure count and the 5-try lockout is bypassed
  (`test_sixty_concurrent_wrong_pins_check_at_most_five`, Postgres only — CI
  runs it). The 5-try lock lives in `login_attempts` per (employee, IP), so a
  stranger only locks themselves out. `users.failed_login_count` is a 20-try
  ceiling across all IPs within 24h (`failed_login_window_start`); it never
  blocks an address that has had a real sign-in as that employee, and a right
  PIN must **not** reset it — that let one address wipe what the others piled
  up. Only a sign-in that issues a session marks an address known
  (`_signed_in`), not a refused short PIN. Tripping it posts a `login_attack`
  notification. `POST /auth/login` and `/auth/change-pin` also have a per-IP
  limit (10/min, 50/hour) that refunds right PINs, because the whole shop
  shares one address.
- **The public roster has every name but no roles.** `/auth/roster` sends
  `role: "staff"` for everyone so it doesn't point at the accounts worth
  guessing. The constant (rather than dropping the key) exists only because the
  1.1.0 tablet bundle calls `roleLabel(e.role)`, which throws on undefined —
  dropping it would crash the tablets' login screen. Pickers inside the app use
  the signed-in `/auth/staff`.
- **Admin and manager PINs are 6+ digits.** A shorter existing PIN is still
  verified, then refused with `pin_change_required`; `/auth/change-pin` swaps it
  and returns a session. The error text tells older tablets to use the
  dashboard, since they can't show the change screen. Every admin/manager PIN
  change, set or reset posts a `pin_security` notification naming who and the
  address. By the owner's choice there is **no** known-device requirement on
  that change: whoever has the old short PIN can set the new one.
- **Just Cake Easy is a second page of the dashboard, not a separate app.**
  `vite.config.ts` builds `index.html` and `easy.html` together; the easy Fly
  app serves the same `dist/` with `nginx.easy.conf` (every route →
  `easy.html`) and its own `security-headers.easy.conf`, which allows the
  microphone for the 🎤 button — the dashboard's headers block it, so don't
  "unify" them. Its origin is allowed by CORS in code
  (`FIRST_PARTY_ORIGINS` in `app/config.py`, both its fly.dev name and
  `easy.justcakemtl.com`), not via the `BOS_CORS_ORIGINS` secret. The custom
  domain's certificate is added by `.github/workflows/domain.yml`. It deliberately has no reports, settings or problem list (the
  owner's call: it would confuse the people it's for).
- **The problem checker (`app/services/problems.py`) is read in two places:**
  `GET /problems` → the dashboard's "Needs attention" card (managers and
  admins only), and the assistant's `find_problems` tool. Each check is gated
  on a section, so add new ones to `_CHECKS` with the section that owns the
  data. Product stock going negative is *not* a problem (stock is advisory and
  every order deducts it); only ingredients under their threshold are.
- **React Query must not be allowed to pause.** The dashboard sets
  `networkMode: "always"` in `web/src/main.tsx`; don't remove it. By default
  React Query pauses every query when its `onlineManager` thinks the browser is
  offline, and a dropped wifi or a slept laptop can latch that state without the
  matching "online" event ever arriving. A paused query is `status: "pending"`
  with `fetchStatus: "paused"`, so **`isLoading` is false and `data` is
  undefined** — a page that only branches on `isLoading` then renders its empty
  shell with no spinner and no error, forever, until a reload. This shipped and
  was reported by the shop as "the notifications dosent load at all" while the
  API was serving 200s.
- **A page that only handles `isLoading` is broken on failure.** Same root
  shape as above: on error, `isLoading` is false and `data` is undefined, so the
  page draws an empty list and the person can't tell "nothing to show" from
  "this is broken". Every page-level query needs an `isError` branch —
  `<LoadFailed what="…" onRetry={…} />` in `components/ui.tsx` is the shared one.
- **Nothing is hard-deleted; every delete records to the trash first.**
  `app/services/trash.py::record()` is called *before* the `db.delete(...)`,
  while the row still exists to snapshot. If you add a delete path anywhere,
  add the record call with it. `restore()` only handles kinds in
  `trash.RESTORABLE` (ledger entries, expenses, shifts) — orders and merged
  customers are kept and readable but deliberately not auto-restored, because
  re-inserting them would have to replay stock, payment state or a reassignment
  and getting that half right is worse than retyping. Money in a snapshot is
  stored as a **string**, never a float, or a restored amount comes back a cent
  off.
- **Migrations must be idempotent-guarded.** `0001_initial` builds the whole
  schema from the *current* models via `create_all`, so on a fresh DB it also
  creates columns added by later revisions. Every migration after `0001` must
  check `inspect(bind)` and return early if the table/column already exists, and
  skip FK-adds on SQLite. Otherwise `alembic upgrade head` breaks on fresh DBs.
- **Migration seeds must cast enums explicitly on Postgres.** A bound VARCHAR
  does not implicitly cast to a native enum (`DatatypeMismatch`); SQLite hides this.
- **`needed_for_date` is a wall-clock business value, not an instant.** The
  backend buckets Production/Deliveries/order filters by its UTC calendar day, and
  `src/order/dates.ts` (mirrored in `web/` and `tablet/`) parses it by reading the
  date/time components verbatim and *ignoring* any `Z`/offset. Do not "fix" this
  to a timezone conversion: Postgres returns this column tz-aware while the SQLite
  dev DB returns it naive, so converting makes a date-only order render a day
  earlier in production while looking fine in dev. `tablet/__tests__/dates.test.ts`
  locks this down.
- **Use `utc_today()` / `utcnow()` (`app/models/base.py`), never `date.today()`**
  for any "today" default — local dates misfile the business day near midnight.
- **`orders.idempotency_key` requires `min_length=8`.** Short keys in test
  payloads return 400 and you get a confusing `KeyError` on `["id"]`.
- **Pydantic partial updates need `exclude_unset=True`.** `update_order` only
  touches fields the client actually sent; dumping the whole model blanks the rest
  of the order. This shipped once as a real bug.
- **Stock is advisory and may go negative** — a sale never blocks. Because every
  order deducts stock at creation, the production report's `to_bake` is `-in_stock`,
  *not* `needed - in_stock` (that double-counts).
- **Reports are cash-basis, counted on the day the money arrived.** Revenue
  comes from `order_payments` rows in the window, **not** from the orders in it,
  because an order can be settled in instalments: a $100 deposit one week and
  $300 on collection the next are income in two different weeks. Don't "simplify"
  this back to `orders.total` on `order_date` — that books money in a week it
  wasn't taken and double-counts anything already reported. COGS still follows
  the order (matched once it's fully settled; splitting a recipe across a
  part-payment would be guesswork), and labor still counts only paid-out shifts.
  The `unpaid` breakdown bucket is `balance_due`, not `total`, or a part-paid
  order shows money that's already been banked as revenue.
- **`paid_status` is deliberately two-state, and must stay that way.** It is
  derived from the payments (`_sync_paid_status`): "paid" only once
  `balance_due` hits zero, so a part-paid order reads "unpaid". Do **not** add a
  "partial" value — `tablet/app/(main)/orders/index.tsx` and `deliveries.tsx`
  print this field verbatim and branch on `=== "unpaid"`, so a new value makes a
  part-paid order look collected on a device that can't be updated while the
  tablet is parked. "Unpaid" is the safe reading: money is still owed.
  `amount_paid`/`balance_due` are additive fields the tablet simply ignores.
- **`mark_paid` settles the *balance*, not the total.** It records a payment for
  whatever is outstanding, so a deposit already taken isn't charged twice. It
  also resolves the method onto the payment row (explicit → the order's →
  `expected_payment_method`), because that row is what the breakdown reads;
  `record_payment` itself stays literal. `tests/test_deposits.py` pins both.
- **Logging `extra=` must not use reserved keys** (`message`, `asctime`) — stdlib
  logging raises `KeyError`. Prefix them (`notif_message`).
- **Realtime is push-only and coarse.** `broadcaster.publish` emits
  `orders_changed` / `stock_changed` / `notification` / `inquiry_created`; clients
  refetch. There is no "changes since" endpoint. `publish` no-ops until the app
  lifespan sets the loop, so it's inert in HTTP unit tests — WS tests need
  `with TestClient(app) as c:`.
- **A streamed response outlives its request, so it can't use `Depends(get_db)`.**
  `POST /assistant/chat/stream` opens its own `SessionLocal()` inside the
  generator and closes it in a `finally`. A dependency-managed session is handed
  back when the endpoint function returns, which for a `StreamingResponse` is
  *before* the first byte is produced. The same shape applies to the error path:
  the 200 has already gone out, so a failure mid-stream can only reach the
  person as an `{"type": "error"}` event — raising gives them a dead spinner.
- **The assistant has one turn implementation, not two.**
  `assistant.chat_events()` is the generator; `chat()` drains it and throws the
  progress events away. Don't add logic to one path only — a fallback that
  answers differently from the stream is the worst version of this. The browser
  falls back to `/chat` on `stream_failed` *only*, because that code is raised
  before the turn runs; retrying after a mid-answer failure would record the
  person's question twice.
- **Half-arrived markdown is not markdown.** `web/src/assistant/partial.ts`
  holds back a trailing table whose delimiter row hasn't landed and an unclosed
  `**`. Without it a streamed table shows raw `|` pipes for a few hundred
  milliseconds and then snaps into place, which reads as a rendering bug. GFM
  needs the delimiter row to have the same cell count as the header, so
  `|---|` under a three-column header is not yet a table.
- **`["products"]` is three different lists now.** The Settings catalog and the
  email picker ask for `active=true`; the Deleted page's "Retired products"
  section asks for `active=false`. They key on `["products", true|false]` —
  sharing one key would have each screen serving the other's filtered list.
  `invalidateQueries({ queryKey: ["products"] })` still refreshes all of them,
  because TanStack matches keys by prefix. The two lists must partition the
  catalog (`tests/test_retired_products.py` pins this): a leak either way means
  a retired product shows in both places or, worse, neither — and then there is
  no way back to selling it short of a hand-written API call.
- **Settings tabs come from the URL (`/settings?tab=…`).**
  `web/src/settings/tabs.ts` resolves it; an unknown tab falls back to Products
  rather than rendering nothing. Employees & hours is a tab there, not a nav
  item, and `/employees` redirects to it. The staff tab is gated on the
  `employees` section — admin-only and not grantable, so in practice admins
  only, but read the section rather than the role. Moving it was safe precisely
  because `employees` implies admin implies `settings`; check that relation
  before moving anything else under Settings, or you lock someone out.
- **The web has tests now — use them.** `cd web && npm test` (Vitest, jsdom).
  They exist because every bug that reached the shop in September was
  frontend and the 364 backend tests could not see any of them. Logic worth
  covering lives in plain `.ts` files (`order/money.ts`, `order/orderDraft.ts`,
  `order/useFormView.ts`) precisely so it can be tested without rendering a
  page. `npm test` gates the dashboard deploy in CI.
- **Test fixtures** (`tests/conftest.py`): `client` is an authenticated admin,
  `make_user(name, role)` returns `(id, token, authed_client)`, `anon_client` has
  no token. Compare money as `Decimal`, not strings.

## Working agreements

- Ship in reviewable phases; verify before claiming done. Run the suites and,
  where it's user-visible, check it live — don't report a feature complete on the
  strength of code that merely compiles.
- Tests must be able to fail. A test asserting a hand-built literal against itself
  is worse than no test (this has happened here).
- The GitHub repo is **public** — never commit secrets, PINs, tokens, or personal
  contact details.
- Production is a live shop. Don't create junk data in the prod DB to test; use
  the local SQLite dev server instead.
- **Cloud sessions: no branches, no PRs — commit to `main` and deploy.** The
  owner works from their phone and does not want a review/merge step. When a
  change is done, run the suites for every part it touches (backend `pytest`,
  web `tsc` + `npm test`, tablet `tsc` + `jest`), commit straight to `main`,
  push, then deploy the affected app(s) by dispatching
  `.github/workflows/deploy.yml` (target `backend` / `dashboard` / `menu` /
  `all`) and confirm the run went green. Changes that touch nothing deployed
  (docs, tests, tooling) just get pushed. If any suite is red, fix it before
  pushing — `main` is what ships. Tablet OTA is not in that workflow (it needs
  an Expo token), so say so rather than skip it silently when a tablet change
  needs to reach the devices. `.claude/hooks/session-start.sh` installs all
  dependencies when a cloud session starts.
