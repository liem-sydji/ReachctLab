# ReachCT

**B2B contact intelligence for outreach teams.**  
Internal tool built at Piktalent: Google Maps + website scraping, collaborative personal databases, ReachAI (Claude), Gmail draft campaigns, and an external MCP server so Claude Desktop / ChatGPT / Cursor can drive the same workflows.

> Started as a Maps scraper on day one of an internship; became company-wide production within a month.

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
9. [MCP package setup](#mcp-package-setup)
10. [Local setup & configuration](#local-setup--configuration)
11. [Deployment](#deployment)
12. [Non-obvious decisions](#non-obvious-decisions)
13. [For AI agents](#for-ai-agents)

---

## Why it exists

Sales / talent teams need company websites and emails in one place. ReachCT compounds value with usage:

- Every Maps / URL scrape enriches a **shared companies** pool.
- Users keep **personal databases** (spreadsheet UI) with collaborators.
- Verified emails are added manually.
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
| PostgreSQL | Users, shared companies, personal DBs, OAuth tokens, campaigns |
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
└── AGENT.md                 # Agent-oriented project notes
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
| Hosting | Railway (Docker backend + PostgreSQL); Vite static frontend |

---

## Product surfaces

### Web app (`frontend/src/pages`)

| Route | Purpose |
|-------|---------|
| `/` | Landing |
| `/login` | Google sign-in |
| `/search` | Maps discovery + URL scrape |
| `/database` | Shared company filters |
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

- Google Sign-In is gated by `ALLOWED_EMAILS` in `backend/.env` (comma-separated); unlisted emails are rejected with `403`.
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
| `user_databases` | Personal DB metadata (`columns` JSONB) |
| `user_database_entries` | Rows as JSONB `data` (+ optional `company_id`) |
| `user_database_collaborators` | editor / viewer |
| `user_oauth_tokens` | Gmail OAuth (encrypted) |
| `campaigns` / `campaign_drafts` | Draft campaign runs and per-recipient status |
| `email_templates` | Reusable subject/body |

**Design rule:** user spreadsheet columns are not rigid SQL columns — they live in JSONB and evolve without migrations.

---

## Async jobs & scraping

Scrapes are **queued, in-memory** (`jobs`, `url_scrape_jobs`):

- Worker threads use `daemon=False` so Railway HTTP 499 / client disconnect does not kill in-flight Playwright work.
- Job state is lost on process restart; **DB writes already committed stay**.
- MCP hosts often time out ~80s, so MCP starts jobs and **polls** (`get_job_status`) instead of blocking.

---

## MCP package setup

`packages/reachct-mcp` exposes ReachCT tools over stdio to Claude Desktop, Cursor, or any MCP host. **Invariant:** it has no Postgres drivers and no DB connection string — HTTP only.

### 1. Install

```bash
pip install -e packages/reachct-mcp
```

### 2. Get an API key

Sign in to the ReachCT web app, open **Settings** (`/settings`), and copy your per-user `rct_…` API key (minted automatically on first login; regenerable anytime).

### 3. Configure your MCP client

Add to Claude Desktop (`claude_desktop_config.json`) or your MCP host config (Settings also renders a copyable snippet):

```json
{
  "mcpServers": {
    "reachct": {
      "command": "python",
      "args": ["-m", "reachct_mcp"],
      "env": {
        "REACHCT_API_URL": "http://localhost:8000",
        "REACHCT_API_KEY": "rct_your_api_key_here"
      }
    }
  }
}
```

> On Windows with a virtualenv, point `"command"` at the venv's Python (e.g. `C:\\path\\to\\backend\\.venv\\Scripts\\python.exe`). Point `REACHCT_API_URL` at your Railway URL when targeting a deployed backend.

### MCP environment variables

| Variable | Required | Default | Purpose |
|----------|----------|---------|---------|
| `REACHCT_API_KEY` | Yes | — | Per-user `rct_…` key from `/settings` |
| `REACHCT_API_URL` | No | Production Railway URL | ReachCT FastAPI base URL (`http://localhost:8000` locally) |
| `REACHCT_MCP_WAIT_S` | No | `0` | Max seconds `scrape_urls` / `reachct` may block before returning `job_id` (hard cap `1800`) |
| `REACHCT_MCP_POLL_SLICE_S` | No | `25` | Default wait inside one `get_job_status` poll call |

### Dual-auth notes

- Every protected API route accepts **either** a browser JWT (`Authorization: Bearer <jwt>`) **or** a personal API key (`Authorization: Bearer rct_…` or `x-api-key: rct_…`, normalized to Bearer in FastAPI middleware).
- The MCP client sends both headers and operates as the exact same ReachCT user (same personal databases, collaborators, and connected Gmail mailbox).
- Gmail OAuth tokens remain encrypted on the server; MCP never receives or stores Google tokens.

Full tool reference & smoke test: [`packages/reachct-mcp/README.md`](packages/reachct-mcp/README.md) and [`packages/reachct-mcp/SMOKE.md`](packages/reachct-mcp/SMOKE.md).

---

## Local setup & configuration

Go from a fresh clone to a running local stack (backend, frontend, Google Sign-In, Gmail drafts, and optional ReachAI / MCP).

### Prerequisites

- **Python 3.11+**
- **Node.js 18+**
- **PostgreSQL** (local instance or Railway Postgres — tables are created automatically on startup via `init_db()`)
- **Google Cloud project** (for Google Sign-In and optional Gmail draft campaigns)
- **Anthropic API key** (optional — required for ReachAI `/api/ai/chat`, upload cleaning, and campaign copywriting)

### 1. Google Cloud Console & Gmail OAuth (Testing mode)

ReachCT uses **one** Google Web OAuth client for two distinct flows:

| Flow | Used for | Credentials needed |
|------|----------|--------------------|
| **App Google Sign-In** (`/login` → `POST /api/auth/google`) | Logging into ReachCT (ID token only) | `GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_ID`, `ALLOWED_EMAILS` |
| **Gmail Campaign Connect** (`/settings` or `/campaigns` → `/api/gmail/connect`) | Creating Gmail drafts (`gmail.compose`) — may connect a different mailbox than your login account | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `GMAIL_OAUTH_REDIRECT_URI` |

Setup in [Google Cloud Console](https://console.cloud.google.com):

1. **Enable the Gmail API:** *APIs & Services → Library* → search **Gmail API** → **Enable**.
2. **Configure the OAuth consent screen:** *APIs & Services → OAuth consent screen* → **External** (keep Publishing status in **Testing** for personal/team use):
   - Add scopes: `openid`, `email`, and `https://www.googleapis.com/auth/gmail.compose`.
   - Under **Test users**, add every Gmail address that will sign in or connect Gmail. While the app is in Testing mode, Google blocks OAuth consent for any account not listed here.
3. **Create an OAuth 2.0 Client ID:** *APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application*:
   - **Authorized JavaScript origins:** `http://localhost:5173` (add `http://127.0.0.1:5173` and any deployed frontend origin if used).
   - **Authorized redirect URIs:** `http://localhost:8000/api/gmail/callback` (must match `GMAIL_OAUTH_REDIRECT_URI` exactly).
   - Copy the **Client ID** and **Client secret**.

> **Two separate allowlists:** Google's **Test users** list controls who can pass Google's OAuth consent screen in Testing mode. ReachCT's `ALLOWED_EMAILS` env var in `backend/.env` is the **app sign-in gate** (`POST /api/auth/google` fails closed and returns `403` for any email not listed there).

### 2. Environment variables

#### Backend (`backend/.env`)

| Variable | Required | Where to get / generate | Purpose |
|----------|----------|-------------------------|---------|
| `DATABASE_URL` | Yes | Local Postgres or Railway Postgres service | `postgresql://user:pass@host:port/db` |
| `JWT_SECRET` | Yes | `openssl rand -hex 32` (or `python -c "import secrets; print(secrets.token_hex(32))"`) | Signs 7-day app JWTs and short-lived Gmail OAuth state tokens |
| `GOOGLE_CLIENT_ID` | Yes | Google Cloud Console → Web OAuth Client ID | Verifies Google Sign-In ID tokens and initiates Gmail OAuth |
| `ALLOWED_EMAILS` | Yes | Comma-separated list of authorized user emails | Fail-closed app sign-in allowlist (case-insensitive; unlisted emails get `403`) |
| `GOOGLE_CLIENT_SECRET` | For Gmail | Google Cloud Console → Web OAuth Client secret | Exchanges Gmail OAuth code and refreshes tokens |
| `TOKEN_ENCRYPTION_KEY` | For Gmail | `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` | Fernet key encrypting Gmail tokens at rest in `user_oauth_tokens` |
| `GMAIL_OAUTH_REDIRECT_URI` | Optional | Default `http://localhost:8000/api/gmail/callback` | Backend callback URL (must match Google Cloud Console redirect URI) |
| `FRONTEND_URL` | Optional | Default `http://localhost:5173` | Frontend origin redirected to after `/api/gmail/callback` |
| `ANTHROPIC_API_KEY` | For AI | [console.anthropic.com](https://console.anthropic.com) | Powers ReachAI chat, upload cleaning, and campaign copywriting |
| `REACHCT_AI_MODEL` | Optional | Default `claude-haiku-4-5-20251001` | Claude model ID for `personalize.py` and `_generate` helpers |
| `GMAIL_CAMPAIGN_MAX` | Optional | Default `500` | Max recipients per template draft campaign |
| `GMAIL_PERSONALIZED_MAX` | Optional | Default `50` | Max recipients per ReachAI-personalized campaign |
| `GMAIL_DRAFT_PACE_S` | Optional | Default `0.25` | Delay in seconds between Gmail draft API calls |

Example `backend/.env`:

```env
DATABASE_URL=postgresql://postgres:password@localhost:5432/reachct
JWT_SECRET=<64-char-hex-secret>
GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com
ALLOWED_EMAILS=you@gmail.com,teammate@company.com

# Gmail draft campaigns (optional if not using Gmail drafts)
GOOGLE_CLIENT_SECRET=GOCSPX-<your-client-secret>
TOKEN_ENCRYPTION_KEY=<fernet-key>
GMAIL_OAUTH_REDIRECT_URI=http://localhost:8000/api/gmail/callback
FRONTEND_URL=http://localhost:5173

# ReachAI + upload cleaning + personalized campaigns (optional)
ANTHROPIC_API_KEY=sk-ant-...
```

#### Frontend (`frontend/.env.local`)

| Variable | Required | Where to get | Purpose |
|----------|----------|--------------|---------|
| `VITE_API_URL` | Optional | Default `http://localhost:8000` | ReachCT backend API base URL |
| `VITE_GOOGLE_CLIENT_ID` | Yes | Same Web OAuth Client ID as `GOOGLE_CLIENT_ID` | Google Sign-In button on `/login` |

Example `frontend/.env.local`:

```env
VITE_API_URL=http://localhost:8000
VITE_GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com
```

### 3. Run locally

**Terminal 1 — Backend (FastAPI + Playwright):**

```bash
cd backend
python -m venv .venv
.\.venv\Scripts\activate          # Windows (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
playwright install chromium
uvicorn api:app --host 127.0.0.1 --port 8000 --reload
```

**Terminal 2 — Frontend (Vite):**

```bash
cd frontend
npm install
npm run dev -- --host localhost --port 5173
```

### 4. Verify your local setup

1. **API health:** open `http://localhost:8000/api/health` → `{"status":"ok", ...}`.
2. **Sign in:** open `http://localhost:5173`, click **Sign in**, and log in with an email listed in `ALLOWED_EMAILS`. (Testing with an unlisted Google account should show an authorization `403` error.)
3. **Connect Gmail (optional):** go to `/settings` → **Connect Gmail** → approve the `gmail.compose` prompt → verify status shows connected (use **Send test draft** to confirm a draft appears in Gmail Drafts).
4. **MCP (optional):** copy your `rct_…` API key from `/settings` into your MCP client config (see [MCP package setup](#mcp-package-setup)).

---

## Deployment

- **Backend:** Root `Dockerfile` (configured via `railway.toml`) copies `backend/`, installs Playwright Chromium, and serves FastAPI via Uvicorn on `:8000`.
- **Database:** PostgreSQL (`DATABASE_URL`); tables initialize on startup (`init_db`).
- **Frontend:** Standard Vite SPA (`cd frontend && npm run build`, pointing `VITE_API_URL` at the backend).

---

## Non-obvious decisions

1. **Queue children `daemon=False`** — survive client disconnect on Railway.
2. **Active Anthropic helpers** — `_generate` / `_generate_json` power database upload cleaning and legacy campaign generate/enhance; ReachAI chat and personalize use dedicated Anthropic clients (all need `ANTHROPIC_API_KEY`).
3. **Gmail = drafts only** — humans send from Gmail; improves safety and deliverability review.
4. **MCP long scrapes return `job_id` quickly** — poll until `done` (host timeout avoidance).

---

## For AI agents

**Read first:** this file + `AGENT.md` + `packages/reachct-mcp/README.md`.

**Safe defaults**

- Prefer editing existing patterns (inline styles, FastAPI + Header auth, JSONB rows).
- Protect user/data endpoints with `get_current_user` (JWT or API key).
- Do not add DB access to the MCP package.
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
