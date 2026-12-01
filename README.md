# ReachCT

**B2B contact intelligence for outreach teams.**  
Internal tool built at Piktalent: Google Maps + website scraping, LinkedIn contact search, collaborative personal databases, ReachAI (Claude), Gmail draft campaigns, and an external MCP server so Claude Desktop / ChatGPT / Cursor can drive the same workflows.

> Started as a Maps scraper on day one of an internship; became company-wide production within a month.  
> **Lab repo:** [liem-sydji/ReachctLab](https://github.com/liem-sydji/ReachctLab) (this checkout).  
> Live company frontend on Cloudflare is **out of scope** — do not deploy or publish to it from here.

---

## Table of contents

1. [Why it exists](#why-it-exists)
2. [Architecture at a glance](#architecture-at-a-glance)
3. [Repository map](#repository-map)
4. [Stack](#stack)
5. [Product surfaces](#product-surfaces)
6. [Auth model](#auth-model)
7. [Data model](#data-model)
8. [Async jobs & scraping](#async-jobs--scraping)
9. [MCP package](#mcp-package)
10. [Local development](#local-development)
11. [Deploy & constraints](#deploy--constraints)
12. [Non-obvious decisions](#non-obvious-decisions)
13. [For AI agents](#for-ai-agents)

---

## Why it exists

Sales / talent teams need company websites, emails, and LinkedIn contacts in one place. ReachCT compounds value with usage:

- Every Maps / URL scrape enriches a **shared companies** pool.
- Every LinkedIn save grows a **shared contacts** pool.
- Users keep **personal databases** (spreadsheet UI) with collaborators.
- Verified emails are added manually (quality over SMTP guessing).
- Outreach ends as **Gmail drafts** the human reviews and sends — ReachCT never auto-sends.

---

## Architecture at a glance

```text
┌─────────────────┐     JWT / Google OAuth      ┌──────────────────────────┐
│  React + Vite   │ ──────────────────────────► │  FastAPI (Railway)       │
│  frontend/      │     API key (MCP/clients)    │  backend/api.py          │
└────────┬────────┘ ◄────────────────────────── └────────────┬─────────────┘
         │                                                   │
         │              ┌────────────────────┐               │
         └──────────────┤ PostgreSQL (Railway)├───────────────┘
                        └────────────────────┘
                                 ▲
┌─────────────────┐              │ HTTP only (no DB drivers)
│ packages/       │  API key     │
│ reachct-mcp     │ ─────────────┘
│ (Claude/Cursor) │
└─────────────────┘

Scrapers (Playwright, daemon=False worker threads):
  Maps search → shared companies
  URL scrape  → emails/phones/websites
  LinkedIn    → shared contacts / internships (shared cookie session)
```

```mermaid
flowchart LR
  User[Web user] --> FE[React Vite]
  FE -->|JWT Bearer| API[FastAPI]
  MCP[MCP client] -->|rct_ API key| API
  API --> PG[(PostgreSQL)]
  API --> Q[In-memory job queues]
  Q --> PW[Playwright workers]
  API --> AI[Anthropic ReachAI]
  API --> Gmail[Gmail OAuth drafts]
```

| Layer | Responsibility |
|-------|----------------|
| `frontend/` | SPA: search, databases, campaigns, ReachAI, Settings |
| `backend/` | REST API, auth, queues, scrapers, Gmail, ReachAI tools |
| `packages/reachct-mcp/` | MCP stdio server → ReachCT HTTP API only |
| PostgreSQL | Users, shared companies/contacts, personal DBs, OAuth tokens, campaigns |
| Railway | Backend + DB hosting (Docker + Playwright) |

---

## Repository map

```text
.
├── backend/                 # FastAPI app (WORKDIR in Docker)
│   ├── api.py               # Routes, dual auth, queues, AI chat
│   ├── auth.py              # Google ID token, JWT, API-key hash helpers
│   ├── database.py          # Postgres schema + queries
│   ├── reachct.py           # Google Maps scrape orchestration
│   ├── webscraper.py        # Per-URL website enrichment
│   ├── linkedin.py          # LinkedIn people/companies/internships
│   ├── gmail_oauth.py       # OAuth connect / token exchange
│   ├── gmail_client.py      # Create Gmail drafts
│   ├── campaigns_service.py # Draft campaign jobs
│   ├── ai_tools.py          # ReachAI tool implementations
│   ├── personalize.py       # Per-row email personalization
│   └── requirements.txt
├── frontend/                # React 18 + Vite
│   └── src/
│       ├── App.jsx          # Routes
│       ├── pages/           # Landing, Search, Dashboard, Spreadsheet, …
│       ├── context/         # AuthContext
│       └── styles.js        # Brand CSS + API base URL
├── packages/reachct-mcp/    # External MCP server (HTTP client)
├── Dockerfile               # Backend image (Playwright Chromium)
├── railway.toml             # Railway build/deploy
└── CLAUDE.md                # Agent-oriented project notes
```

---

## Stack

| Area | Choice |
|------|--------|
| API | FastAPI + Uvicorn |
| DB | PostgreSQL (`psycopg2`), JSONB for flexible spreadsheet rows |
| Scraping | Playwright (Chromium), BeautifulSoup |
| Auth (humans) | Google OAuth ID token → app JWT (7-day) |
| Auth (MCP) | Per-user API key (`rct_…`), SHA-256 hashed at rest |
| AI | Anthropic Claude (ReachAI chat + campaign tools) |
| Mail | Gmail API — **drafts only** (OAuth tokens encrypted server-side) |
| Frontend | React 18, Vite, React Router, inline styles (no CSS framework) |
| Brand | `#E8005A`, Syne (headings), DM Sans (body) |
| Hosting | Railway (API + Postgres). Frontend historically on Cloudflare — **do not deploy from this lab** |

---

## Product surfaces

### Web app (`frontend/src/pages`)

| Route | Purpose |
|-------|---------|
| `/` | Landing |
| `/login` | Google sign-in |
| `/search` | Maps discovery + URL scrape + LinkedIn search |
| `/database` | Shared company / contact filters |
| `/dashboard` | Personal databases |
| `/dashboard/db/:dbId` | Spreadsheet editor (JSONB rows, collaborators) |
| `/campaigns` | Gmail draft campaigns |
| `/templates` | Email templates |
| `/ai` | ReachAI chat (tool-using Claude agent) |
| `/settings` | API key + MCP snippet + Gmail connect |
| `/admin` | Job admin |
| `/style-guide` | Design system playground |

### Backend capability groups (`backend/api.py`)

- **Auth / API keys** — `/api/auth/*`
- **Maps scrape jobs** — `/api/scrape`, `/api/job/{id}`
- **URL scrape jobs** — `/api/scrape/urls*`
- **Shared companies** — `/api/companies`, export, filters
- **Personal databases** — `/api/databases*` (CRUD, columns, collaborators, upload)
- **LinkedIn** — `/api/linkedin/*`
- **ReachAI** — `/api/ai/chat`
- **Gmail** — `/api/gmail/*` (connect, status, test draft)
- **Campaigns / templates** — `/api/campaigns*`, `/api/templates*`

### MCP (external LLMs)

Same user identity as the web app via API key. Tools cover discovery, scrape polling, database CRUD/enrich, and Gmail draft campaigns. Details: [`packages/reachct-mcp/README.md`](packages/reachct-mcp/README.md).

---

## Auth model

```text
Human (browser)     Google OAuth  →  POST /api/auth/google  →  JWT in localStorage
MCP / scripts       Settings key  →  Authorization: Bearer rct_…  OR  x-api-key: rct_…
```

- API keys are minted on first signup/login (and regenerable in Settings).
- Server stores **hash + prefix only**; plaintext shown once.
- `get_current_user` accepts JWT **or** API key; `x-api-key` is normalized to Bearer in middleware.
- Gmail OAuth is separate: tokens live in `user_oauth_tokens` (encrypted). MCP never holds Gmail tokens — only the ReachCT API key.

---

## Data model

| Table | Role |
|-------|------|
| `users` | Google identity + hashed API key metadata |
| `companies` | Shared Maps/URL scrape results (unique name+city+country) |
| `searches` | Maps search log |
| `linkedin_contacts` / `internship_listings` | Shared LinkedIn pools |
| `user_databases` | Personal DB metadata (`kind`: maps / linkedin / internships, `columns` JSONB) |
| `user_database_entries` | Rows as JSONB `data` (+ optional `company_id`) |
| `user_database_collaborators` | editor / viewer |
| `user_oauth_tokens` | Gmail OAuth (encrypted) |
| `campaigns` / `campaign_drafts` | Draft campaign runs and per-recipient status |
| `email_templates` | Reusable subject/body |

**Design rule:** user spreadsheet columns are not rigid SQL columns — they live in JSONB and evolve without migrations.

---

## Async jobs & scraping

Scrapes are **queued, in-memory** (`jobs`, `url_scrape_jobs`, `linkedin_jobs`):

- Worker threads use `daemon=False` so Railway HTTP 499 / client disconnect does not kill in-flight Playwright work.
- Job state is lost on process restart; **DB writes already committed stay**.
- MCP hosts often time out ~80s, so MCP starts jobs and **polls** (`get_job_status`) instead of blocking.

---

## MCP package

```bash
pip install -e packages/reachct-mcp
```

| Env | Meaning |
|-----|---------|
| `REACHCT_API_URL` | API base (local or Railway) |
| `REACHCT_API_KEY` | From **Settings** (`/settings`) |

Claude Desktop: `python -m reachct_mcp` with those env vars (snippet also copied from Settings).

**Invariant:** MCP has no Postgres drivers and no connection string — HTTP only.

---

## Local development

**Prereqs:** Python 3.11+, Node 18+, Postgres (`DATABASE_URL`), Google OAuth client, optional Anthropic + Gmail OAuth credentials.

```bash
# Backend
cd backend
python -m venv .venv
.\.venv\Scripts\activate          # Windows
pip install -r requirements.txt
playwright install chromium
# set DATABASE_URL, JWT_SECRET, GOOGLE_CLIENT_ID, … in backend/.env
uvicorn api:app --host 127.0.0.1 --port 8000 --reload

# Frontend
cd frontend
npm install
# frontend/.env.local → VITE_API_URL=http://localhost:8000
npm run dev -- --host 127.0.0.1 --port 5173
```

- App: http://127.0.0.1:5173  
- API health: http://127.0.0.1:8000/api/health  

---

## Deploy & constraints

| Do | Don't |
|----|-------|
| Push to **ReachctLab** when asked | Re-add / push **ReachCT-Contact-Hunter** |
| Run API on Railway (Dockerfile) | `wrangler deploy` / Cloudflare Pages publish from this lab |
| Treat Cloudflare live site as read-only company frontend | Merge Cloudflare Workers Builds “fixes” that publish production |

Backend image: root `Dockerfile` copies `backend/`, installs Playwright Chromium, runs Uvicorn on `:8000`.

---

## Non-obvious decisions

1. **LinkedIn `job_title`** = search role string (e.g. `"HR"`), not the profile headline. Headline → `profile_title`. Keeps shared contacts filterable by clean roles.
2. **No SMTP email guessing** on LinkedIn paths — slow/unreliable; prefer Mailmeteor-verified emails.
3. **Queue children `daemon=False`** — survive client disconnect on Railway.
4. **Stubbed `_generate` / `_generate_json`** (503); ReachAI uses its own Anthropic client.
5. **One shared LinkedIn cookie** (`LINKEDIN_COOKIES`) for all users — rate-limit carefully; refresh via `login_linkedin.py`.
6. **Gmail = drafts only** — humans send from Gmail; improves safety and deliverability review.
7. **MCP long scrapes return `job_id` quickly** — poll until `done` (host timeout avoidance).

---

## For AI agents

**Read first:** this file + `CLAUDE.md` + `packages/reachct-mcp/README.md`.

**Safe defaults**

- Prefer editing existing patterns (inline styles, FastAPI + Header auth, JSONB rows).
- Protect user/data endpoints with `get_current_user` (JWT or API key).
- Do not add DB access to the MCP package.
- Do not deploy Cloudflare; do not reconnect Contact-Hunter remote.
- Scrapes are slow — expose job IDs + poll endpoints rather than multi-minute blocking handlers when calling from MCP/LLM hosts.

**Key entrypoints**

| Concern | File |
|---------|------|
| HTTP surface | `backend/api.py` |
| Schema / queries | `backend/database.py` |
| Auth helpers | `backend/auth.py` |
| Routes / pages | `frontend/src/App.jsx` |
| MCP tools | `packages/reachct-mcp/src/reachct_mcp/server.py` |
| MCP HTTP client | `packages/reachct-mcp/src/reachct_mcp/client.py` |

**Visual identity:** `#E8005A`, Syne, DM Sans, inline styles — match existing pages unless deliberately redesigning.
