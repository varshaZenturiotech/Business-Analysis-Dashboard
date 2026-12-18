# Multi-Product Business Analysis Dashboard (MERN, live MongoDB)

Pick a product (SereinSoul, AI Maveli, ...) and the dashboard analyses that product's collections live from MongoDB:
record counts, completeness, trends, distributions, auto-written findings, and a print/PDF report.
Internal and test data can be excluded with one click, and the dashboard shows exactly how much was removed.

## Demo mode (no database needed)
Shows the full dashboard on built-in fictional data, ideal for presenting to seniors.
```bash
cd server && npm install && npm run demo      # terminal 1
cd client && npm install && npm run dev       # terminal 2, open http://localhost:5173
```
Three demo products (SereinSoul, AI Maveli, Partner Portal) with ~15,000 dummy records, including internal-team and test
records, so the **Exclude from analysis** checkboxes visibly change the numbers. A yellow "DEMO MODE" banner is shown, and PDF
reports are labelled "DEMO (dummy) data". Demo mode ignores `.env` and `config/products.json`
(it reads `config/products.demo.json`). To go live, stop it and use `npm start`.

## Setup (real database)
```bash
cd server && cp .env.example .env     # set a connection string per server (see below)
npm install && npm start              # http://localhost:5000
cd ../client && cp .env.example .env && npm install && npm run dev   # http://localhost:5173
```

## Step 1: edit `server/config/products.json` (required)
The dashboard can't know which collections belong to which product, so you tell it:

- `products[].collections`: exact names, `regex:^serein_`, or `["*"]`.
- `products[].db`: the product's database name.
- `products[].uriEnv`: name of the `.env` variable holding that product's connection string (use different ones when products are on different clusters/servers; omit to use `MONGO_URI`).
- `products[].scope`: only if products share a collection, e.g. `{ "field": "product", "value": "sereinsoul" }`.
- `exclusionRules[]`: each becomes a checkbox in the sidebar.
  - `type: "regex"`: exclude records whose field matches `pattern` (e.g. company email domains, "test..." titles).
  - `type: "in"`: exclude records whose field is in `values` (e.g. `["ORG-006"]`, known test user IDs).
  - `fields`: candidate field names. Collections without a field simply skip it.
  - `default`: whether the rule starts switched on.

The sample file contains placeholders (collection patterns, `@zenturiotech.com`, `ORG-006`). Replace them with your real values.
Restart the server after editing.

## PDF report (preview and download)
Click **Report: preview and PDF** in the sidebar. The report is generated on the server from live data, shown in a preview pane,
and downloaded with **Download PDF** (same file as the preview). It follows the selected product and exclusion checkboxes.
- **Product report:** executive summary, volume chart, all-collections table, monthly trends for the top 3/5/8 collections,
  data-quality actions, and an appendix listing the exclusion rules applied.
- **All-products comparison:** side-by-side summary of every product.
- API: `GET /api/products/:pid/report.pdf?exclude=rule-id,rule-id&top=5` and `GET /api/report.pdf?exclude=...`.

## Business insights (default landing page)
The dashboard opens on **Business insights**, and the PDF report now starts with the same business view; the earlier technical detail (record counts, completeness, exclusions) moved to the **Data overview** page and to the report appendices.
It answers: are we growing, do people come back, who is slipping away, where is money or effort wasted, and what should we do next.

- **Growth:** active users per month (distinct users with at least one record), new vs returning, new registrations. The month in progress is shown separately and never compared with full months.
- **Retention:** share of each month's users, and of new users, who are active again the next month. Lifecycle of everyone ever active (active / lapsing / lost). Share of users who were only ever active in one month.
- **Engagement:** records per active user, how concentrated activity is in the top 10% of users, activity by hour and weekday.
- **Segments and outcomes:** plan mix and paid share, organisation mix, device/language, status and completion rates, guest share, ratings.
- **Commercial:** campaign cost per conversion by channel, seat utilisation and inactive accounts, when those fields exist.
- **Insights:** every finding is a computed statement with a severity (risk, opportunity, working well, note) and a suggested action. Nothing is invented; thresholds are in `server/business.js`.
- API: `GET /api/products/:pid/business?exclude=...` and `GET /api/business?exclude=...`.

Fields are detected automatically (user id such as `userId`/`user_id`/`uid`, a registration collection such as `users`, plan, status, spend and conversion fields). Internal users found in the registration collection are removed from activity in every collection, even ones that have no email field.
If detection picks the wrong thing, override it per product in `server/config/products.json` using that product's own schema and identity model:
```json
{ "id": "partner-portal", "business": {
    "userField": "memberId",
    "activityCollections": ["portal_activity", "engagement_events"],
    "signupCollection": "accounts",
    "signupUserField": "customerId",
    "segmentFields": ["plan", "orgId", "country"]
} }
```
The analytics engine is intentionally generic: each product config declares its own signup collection, activity collections, identity field names and business metrics. It should never assume `users` or `ssId` unless that is the actual schema for that product.
Top-level `"timezone"` (default `Asia/Kolkata`, used for hour/weekday charts) and `"currencyLabel"` (default `Rs`) can also be set in the same file.
Limits: activity is counted per user per month and capped at 400,000 user-months per collection (most recent kept).

## Reading the numbers
- Every page shows "Showing X of Y records. Excluded Z (n%)", so reports always state what was filtered.
- Collection pages have an "Internal / test data check" table: records matched per rule (rules can overlap).
- **Compare all products** shows real vs excluded records and completeness side by side.
- Completeness % is estimated from a random sample (`SAMPLE_SIZE`, default 500). Counts and trends are exact.
- Exact filtered counts scan collections, so the first load can take a minute. Results are cached for 5 minutes.

## Confidentiality
- Use a read-only MongoDB user (role `read`), ideally on a secondary/replica.
- The API returns aggregates only, never raw records.
- Fields containing a term from `SENSITIVE_FIELDS` (email, phone, name, ...) are masked from charts and rankings.
  They can still be used by exclusion rules on the server, but their values are never sent to the browser.
- Set `API_KEY` / `VITE_API_KEY` (basic guard). Host on the company network/VPN and add SSO before wider use.
- Never commit `.env` files or exports.

## Requirements
Node 18+, MongoDB 5.0+ (`$dateTrunc`).

## Client v2 (Tailwind redesign)
Structure: `client/src/{components/{auth,layout,filters,dashboard},pages,store,hooks,lib}`. Global state (`selectedProduct`, `excludeTestData`, theme) lives in a Zustand store (`store/index.js`).
- All original features are ported: product switcher, master "Exclude internal / test data" switch plus one checkbox per rule (sidebar), removed-record banner on every analysis page, overview, product comparison, per-collection findings / trend / distribution / exclusion check / field quality, and the PDF report with in-app preview and download. `_legacy-client/` is the old UI, kept for reference and safe to delete.
- **Login is real.** Accounts are stored in MongoDB (`AUTH_MONGO_URI`, collection `users`, unique email index) with bcrypt-hashed passwords. Sessions are 8-hour JWTs in an httpOnly, SameSite=Lax cookie. Every `/api/*` route except `/api/auth/*` requires a session. Use a writable user on a database separate from your read-only analytics users, set `JWT_SECRET`, and restrict sign-up with `ALLOWED_EMAIL_DOMAINS`. Demo mode keeps users in memory and seeds `demo@example.com` / `Demo@1234`. Serve over HTTPS with `NODE_ENV=production` so the cookie is marked Secure.

## Analyse uploaded data files (no database connection needed)
Open **Import data files** in the sidebar, pick a format, drop the file, and the dataset appears as its own product in the switcher, with the same business insights, data overview and PDF report as a live MongoDB product.

| Format | Recommended use | Notes |
|---|---|---|
| JSON | MongoDB collection exports | Array of documents, or one object holding several arrays (`{"users": [...], "events": [...]}`). MongoDB Extended JSON (`$oid`, `$date`, `$numberLong`) is converted. |
| NDJSON / JSONL | Large collections, one document per line | Blank lines and CRLF are fine; a bad line is reported by number. |
| CSV | Structured tables and business data | Header row required. Numbers, true/false and ISO dates are typed automatically; empty cells become null. |
| XLSX | Excel-based business datasets | Every sheet becomes a collection (first row = headers). |
| ZIP | Multiple collections exported together | Each supported file inside becomes a collection; other files are listed as skipped. |

After import, check the suggested **mapping** (signup collection, user-id fields, activity collections) and save it. It feeds the same `business` settings used for live products.
- **Privacy:** uploads are private to the signed-in user, held in server memory (never written to the database), deleted after `UPLOAD_TTL_HOURS` (default 24) or on restart, and the same sensitive-field masking applies. At most 5 datasets per user.
- **Limits:** `UPLOAD_MAX_MB` per file (default 100), 500,000 records per collection, ZIPs up to 200 files / 500 MB uncompressed (checked before extraction). Very large datasets should be loaded into MongoDB and connected as a product instead.
- API: `POST /api/upload`, `GET /api/uploads`, `GET|POST /api/products/:pid/mapping`, `DELETE /api/products/:pid` (uploaded datasets only).
- Tests: `cd server && npm test`.
