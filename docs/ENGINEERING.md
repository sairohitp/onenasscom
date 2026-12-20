# onenasscom engineering rulebook

How the backend, data and security are built. Every rule names its source and the place in the code that implements it, so the rule can be checked rather than trusted. Companion files: `docs/DESIGN.md` (interface), `docs/COMPONENTS.md` (component inventory), `docs/SCHEMA.md` (tables and keys).

Sources:
- O'Reilly: Massé, *REST API Design Rulebook*; Jin, Sahni and Shevat, *Designing Web APIs*; Kleppmann, *Designing Data-Intensive Applications* (DDIA); Robinson, Webber and Eifrem, *Graph Databases*; Hoffman, *Web Application Security* (WAS); Dotson, *Practical Cloud Security*; *CyberSec*; Zwicky, Cooper and Chapman, *Building Internet Firewalls*; McNab, *Network Security Assessment*; Reese, Yarger and King, *Managing and Using MySQL*.
- Also: Hoffer, Prescott and McFadden, *Modern Database Management*; C. J. Date, *SQL and Relational Theory*; Martin Fowler, *Patterns of Enterprise Application Architecture* (PoEAA); Michael Nygard, *Release It!*.

---

## 1. Data

| # | Rule | Source | Implemented in |
|---|---|---|---|
| D1 | **Refer by ID, never by name.** A startup, corporate, person, team or SPOC that appears anywhere is a foreign key to one row. Names are stored once, so renaming an organisation updates every screen. | DDIA ch. 2 ("Whether you store an ID or a text string is a question of duplication"); Date (keys) | `organizations`, `people` and `teams` tables. Link fields store IDs. Free-text SPOC and team values were resolved to keys in migration 0004. |
| D2 | **Every relation has a primary key and the real-world identifiers are alternate keys.** Organisation name (normalised) is unique; a person's email is unique. Duplicates are refused with 409, never silently created. | Hoffer ch. 5; Date ("no duplicates"); MySQL (normalisation, update anomalies) | `organizations.name_key UNIQUE`, `people.email UNIQUE`. `worker/directory.ts` returns 409 with the existing record. |
| D3 | **Supertype and subtype, overlapping.** An organisation is one row. Startup and corporate details live in subtype tables keyed by the organisation's ID. One organisation can be both, for example Razorpay as a startup and as a corporate partner. | Hoffer ch. 4 (EER, overlap rule); PoEAA (Class Table Inheritance) | `startup_profiles` and `corporate_profiles` (PK = FK to `organizations`). |
| D4 | **Unary relationship for group entities.** A subsidiary, GCC or Indian entity points to its parent (Hindustan Unilever → Unilever) with a relation label. They stay separate records because they are separate legal entities with separate people. | Hoffer ch. 3 (unary 1:N) | `organizations.parent_id`, `organizations.relation`. |
| D5 | **Model interactions as facts.** An engagement between a startup and a corporate, and the person involved, is its own record with a date, not a note on either side. Counts are queries over those facts. | *Graph Databases* ch. 4 ("Model facts as nodes"); Hoffer (associative entity) | Engagement trackers, with link fields to organisations and people. People and organisation engagement counts are derived by `worker/directory.ts`. |
| D6 | **Derived data is never hand-maintained.** Counts, "last engaged" and titles are computed from the source rows, so they cannot drift. | DDIA ch. 1 and 11 (systems of record versus derived data) | `engagements` and `last_engaged` are computed in SQL; nothing stores them. |
| D7 | **Index every foreign key and every sort or cursor column.** | MySQL (indexes); DDIA ch. 3 | Migration 0004 creates indexes on `organization_id`, `team_id`, `spoc_id`, `parent_id`, `links.to_item` and `(kind, name_key)`. |
| D8 | **Schema changes are additive and versioned.** Migrations add; data moves run as idempotent upgrade steps that are safe to run twice. Old readers keep working during the move. | DDIA ch. 4 (schema evolution, backward and forward compatibility) | `migrations/000N_*.sql`; `worker/upgrade.ts` with one step per cron tick. |
| D9 | **No lost updates.** Edits carry the version they were based on. If someone else saved first, the server refuses with 412 and the screen offers to reload. | DDIA ch. 7 (compare-and-set); PoEAA (Optimistic Offline Lock); REST Rulebook (412) | `PATCH` accepts an `If-Match` header holding `updated_at`. `UPDATE … WHERE updated_at = ?` runs, and 0 rows changed returns 412. |
| D10 | **History is an append-only log.** Every change to a record is a history row; merges and deletes are audited. | DDIA ch. 11 (event log); *Practical Cloud Security* ch. 7 | `history` and `audit` tables. |
| D11 | **Merge rather than delete duplicates.** Merging re-points every reference (links, history, evaluations, people, recipients) to the kept record in one batch. Suggestions show their reason and never merge automatically. | Hoffer (entity integrity); HIG (machine learning: explain, let people decide) | `worker/merge.ts` with the Duplicates screen. |

## 2. API

| # | Rule | Source | Implemented in |
|---|---|---|---|
| A1 | Plural nouns for collections, a singular resource by ID, lowercase, no trailing slash, no verbs except controllers (`/merge`, `/import`). | REST Rulebook ch. 2 | `/api/organizations`, `/api/people`, `/api/teams`, `/api/organizations/:id/merge`. |
| A2 | `GET` never changes state. | REST Rulebook ch. 3; WAS ch. 23 (CSRF) | Router; checked by the security test. |
| A3 | Status codes mean what they say: 201 on create (with `Location`), 204 when there is no body, 400 bad input, 401 not signed in, 403 not allowed, 404 not found, 409 conflict with existing state, 412 stale edit, 413 too large, 429 rate limited. Never 200 with an error body. | REST Rulebook ch. 3 | `worker/util.ts` (`HttpError`, `json`). |
| A4 | One error shape everywhere: `{ "error": "<human message>", "code": "<machine code>" }`. | REST Rulebook ch. 5; *Designing Web APIs* ch. 4 | `worker/index.ts` error handler. |
| A5 | **Cursor pagination, never offset.** The server returns `next` (an opaque cursor over a unique, ordered key), so rows are never skipped or repeated while data changes. The interface uses it for endless scrolling, so there are no page numbers. | *Designing Web APIs* ch. 6 | `GET /api/organizations?after=`, `GET /api/people?after=`, `GET /api/spaces/:id/items?after=`. |
| A6 | Bounded results: every list has a maximum page size (200), and every bulk input has a maximum (import 250 rows, merge 20 records, search 30 results). | *Release It!* (unbounded result sets); WAS ch. 26 (DoS) | Each handler clamps `limit`. |
| A7 | Rate limits per user and IP on sign-in and on the API. | *Designing Web APIs* ch. 6; WAS ch. 26 | `AUTH_LIMIT`, `API_LIMIT` bindings. |
| A8 | API responses are private: `Cache-Control: no-store`. | REST Rulebook ch. 4 (caching), applied to personal data | `worker/util.ts` `json()`. |
| A9 | Use open standards for identity; never invent an auth scheme. | *Designing Web APIs* ch. 3; HIG (privacy) | OIDC with PKCE (Google, Microsoft) and email one-time codes. |

## 3. Security

| # | Rule | Source | Implemented in |
|---|---|---|---|
| S1 | **XSS:** the interface renders text, never HTML from data. The one rich-text path (mail body preview) is sanitised in one central function. A strict CSP is the second line, with no inline script and no `eval`. | WAS ch. 22 | React escaping; `src/lib/sanitize.ts`; CSP in `worker/index.ts`. |
| S2 | **CSRF:** session cookie `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`; every write also needs the `x-csrf` header and a same-origin `Origin`. | WAS ch. 23 | `worker/auth.ts`, `worker/index.ts`. |
| S3 | **Injection:** every SQL value is a bound parameter. Identifiers (column names) come only from server-side allowlists. JSON paths are built from validated field keys (`^[a-z0-9_]+$`). | WAS ch. 25; MySQL | `scripts/lint-sql.mjs` fails the build on template literals with `${` inside `prepare(`, except allowlisted identifiers. |
| S4 | **CSV formula injection:** exported cells that begin with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'` so spreadsheets do not execute them. | WAS ch. 25 (injection beyond SQL) | `src/lib/csv.ts`. |
| S5 | **XXE:** no XML parser runs on the server. Excel files are parsed in the browser and sent as JSON rows. | WAS ch. 24 | `ImportWizard` (client-side `read-excel-file`). |
| S6 | **DoS:** bounded inputs (A6), request body cap 2 MB, no user-supplied regular expressions, and the app's own regexes avoid nested quantifiers. | WAS ch. 26 | `worker/util.ts` `body()`; regex review in `test/security.test.ts`. |
| S7 | **Least privilege:** three roles (Superadmin, Admin, User). Users see only their own applications and registrations. Personal contact data (email, phone) is returned only to staff. Exports are staff-only and audited. | *Practical Cloud Security* ch. 1 and 4; *CyberSec* (IAM domain) | `worker/access.ts`; `worker/directory.ts` strips contact fields for non-staff. |
| S8 | **Data classification:** people's email, phone and LinkedIn are *personal*; revenue and partnership terms are *confidential*; use cases and grants marked public are *public*. Only *public* data can reach the public site. | *Practical Cloud Security* ch. 2 | Field `public` flags; the public endpoints select explicit columns. |
| S9 | **Detection and response:** sign-ins, role changes, exports, merges, deletes and publishing are written to the audit log with user, time and IP. Superadmin can review it in the app. | *Practical Cloud Security* ch. 7; *Building Internet Firewalls* ch. 26 and 27 | `audit` table; Audit log screen. |
| S10 | **Minimal attack surface, default deny:** only `/api`, `/auth`, `/u` and `/pay` reach the Worker; the `workers.dev` hostname is off; unknown routes return 404; no admin interface exists outside the app's role checks. | *Building Internet Firewalls* ch. 3 (default deny, least privilege); *Network Security Assessment* ch. 6 and 7 | `wrangler.jsonc`; `worker/router.ts`. |
| S11 | **Transport and headers:** HSTS (preload), `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'`. | *Network Security Assessment* ch. 6 | `worker/index.ts`. |
| S12 | **Session handling:** server-side sessions; the cookie holds a random token and the database stores only its hash; sessions rotate on sign-in (no session fixation) and expire. | WAS ch. 9; *Network Security Assessment* ch. 7 (session fixation) | `worker/auth.ts`. |
| S13 | **Dependencies:** versions are locked (`package-lock.json`). `npm audit --omit=dev` runs before every deploy. Third-party code never runs on the server except the pinned libraries listed in `package.json`. | WAS ch. 15 and 27 | `npm run check`. |
| S14 | **Secrets** live only in Worker secrets, never in the repository, the browser or logs. Deploy tokens are short-lived and deleted after use. | *Practical Cloud Security* ch. 4 | `wrangler secret`; `DEPLOY.md`. |

## 3a. Edge (Cloudflare readiness pack)

Applied to the `onenasscom.in` zone on 20 Dec 2026, following the Cloudflare *Security Guide for Small and Medium Enterprises*, the *Zero Trust Roadmap*, the WAF data sheet and the application performance briefs.

| # | Setting | Source | State |
|---|---|---|---|
| E1 | Always use HTTPS; minimum TLS 1.2; TLS 1.3 on; SSL mode Full (strict) | SME guide (SSL); Zero Trust Roadmap ("Enforce HTTPS and DNSSEC") | On |
| E2 | DNSSEC | Zero Trust Roadmap | Enabled at Cloudflare; the DS record must be added at the registrar (Namecheap) to complete it |
| E3 | Cloudflare Managed Free Ruleset, L7 DDoS ruleset | WAF data sheet | On (managed) |
| E4 | Custom WAF rule: block probes for paths the app does not have (`.php`, `/wp-`, `/.env`, `/.git`, `/cgi-bin`, `/phpmyadmin`) | SME guide (custom WAF rules) | On |
| E5 | Edge rate limit: 20 requests per 10 s per IP on `/auth/*`, in front of the Worker's own limits (A7) | SME guide (generic rate-limiting rules) | On |
| E6 | Bot Fight Mode | SME guide | On |
| E7 | Email spoofing: DMARC `p=reject`, SPF and DKIM for the sending subdomain | SME guide (prevent email spoofing) | On |
| E8 | Performance: Brotli, HTTP/3, Early Hints, immutable caching of hashed assets (`/assets/*`, one year) | Performance briefs and whitepapers | On |
| E9 | Not used: Rocket Loader and other script rewriting (they break the strict CSP); 0-RTT (replay risk on writes); "Only allow Cloudflare IPs to origin" (a Worker has no origin server) | Guides, reviewed | Off by decision |
| E10 | Zero Trust Access in front of the whole app: not used, because startups and the public use the same hostname. Staff sign in through Google or Microsoft, so their identity provider's MFA applies. | Zero Trust Roadmap ("Enforce MFA"), adapted | Through the identity provider |

## 4. Reliability

| # | Rule | Source | Implemented in |
|---|---|---|---|
| R1 | Timeouts on every outbound call (mail, payments, identity providers). | *Release It!* | `fetch` with `AbortSignal.timeout`. |
| R2 | Background work in small idempotent steps (campaign sending, upgrades), resumable after failure. | DDIA ch. 11; *Release It!* (steady state) | Cron handler in `worker/index.ts`. |
| R3 | Live updates are best-effort; the database is the source of truth, and clients re-fetch through access checks. | DDIA ch. 5 | `worker/room.ts`. |

## 5. Not applicable, and why

- *Building Internet Firewalls* (packet filtering, bastion hosts, proxy systems) and *Network Security Assessment* (port scanning, Windows, RPC, mail and database service enumeration): onenasscom has no servers, open ports or databases on the internet. Cloudflare terminates the network, and D1 is reachable only through the Worker binding. Their web-server and web-application chapters are applied (S10 to S12).
- *Managing and Using MySQL*: storage engines, replication and server administration do not apply to D1 (SQLite). Normalisation, keys and indexing are applied (D2, D7).
- DDIA partitioning, replication and consensus chapters: D1 manages these. Their consequences for the app (stale reads, idempotent retries) are applied in R2 and R3.
- *Designing Web APIs* chapters 8 to 10 (developer ecosystem and programs): there is no public developer API.
