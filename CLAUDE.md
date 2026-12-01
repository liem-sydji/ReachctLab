# ReachCT

B2B contact intelligence for outreach teams. Built at Piktalent (Maps scraper → company-wide tool in a month). This checkout is **ReachctLab** (`liem-sydji/ReachctLab`). Full architecture: `README.md`. MCP details: `packages/reachct-mcp/README.md`.

## The core idea

Everyone contributes to a shared growing companies pool. Personal databases hold spreadsheet-style rows (JSONB) with collaborators. Verified emails are added manually. Outreach ends as **Gmail drafts** humans review — ReachCT never auto-sends. External agents drive the same API via the MCP package + per-user API keys.

## Stack

- **Backend:** FastAPI + PostgreSQL (Railway) + Playwright (Maps / URL scrape) + Anthropic (ReachAI)
- **Frontend:** React 18 + Vite, inline styles only (no CSS framework)
- **Auth:** Google OAuth → JWT (web); per-user API keys `rct_…` hashed at rest (MCP / scripts)
- **Mail:** Gmail OAuth drafts only (tokens encrypted in `user_oauth_tokens`)
- **MCP:** `packages/reachct-mcp` — HTTP client only (no DB drivers)
- **Hosting:** Railway (API + Postgres Docker); Vite static frontend

## Non-obvious decisions worth knowing

**No SMTP email guessing.**
SMTP verification was slow (up to 60s per company), unreliable, and produced unverified guesses. Emails are added manually (e.g. via Mailmeteor). A verified email is worth more than 10 unverified guesses for campaign deliverability.

**Queue worker child threads must be daemon=False.**
Railway's proxy closes upstream connections on client disconnect (HTTP 499). Daemon threads die with the parent — setting `daemon=False` lets scrape jobs finish even when the user closes their tab.

**AI upload/generation endpoints are disabled (raise 503).**
`_generate()` and `_generate_json()` are stubbed out. ReachAI (`/api/ai/chat`) has its own Anthropic client and is active.

**User DB entries use JSONB `data` column.**
All user database content lives in a single JSONB column per entry. Column structure is derived dynamically from the keys present in entries. New fields appear automatically without schema migrations.

**MCP long scrapes return `job_id` and poll.**
LLM hosts often time out ~80s. Start the job, then poll status — do not block the MCP tool on a multi-minute scrape.

**Gmail = drafts only.**
Campaigns create drafts in the connected Gmail account; humans send from Gmail.

## Visual identity

`#E8005A` pink, `'Syne'` for headings, `'DM Sans'` for body. All inline styles. Match existing pages unless deliberately redesigning.

## Known constraints

- In-memory job state (`jobs`, `url_scrape_jobs` dicts) — lost on Railway restart; DB writes already committed stay
- Search history page not built yet — users can't recover Maps results after closing the tab
- LinkedIn / internship scrapers were removed; do not reintroduce `/api/linkedin/*` or those UI flows
