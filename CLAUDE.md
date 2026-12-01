# ReachCT

B2B contact intelligence platform built as an internal tool at Piktalent. Started as a Google Maps scraper on day one of the internship, grew into a production system used company-wide within one month.

## The core idea

Everyone contributes to a shared growing database. Every search adds companies. Every manually verified email enriches the data for the whole team. The value compounds with usage.

## Stack

- **Backend:** FastAPI + PostgreSQL (Railway) + Playwright (scraping) + Claude Haiku (ReachAI agent)
- **Frontend:** React 18 + Vite, all inline styles, no CSS framework
- **Hosting:** Railway (backend + DB), Cloudfare (frontend)

## Non-obvious decisions worth knowing

**No SMTP email guessing.**
SMTP verification was slow (up to 60s per company), unreliable, and produced unverified guesses. Emails are added manually (e.g. via Mailmeteor). A verified email is worth more than 10 unverified guesses for campaign deliverability.

**Queue worker child threads must be daemon=False.**
Railway's proxy closes upstream connections on client disconnect (HTTP 499). Daemon threads die with the parent — setting daemon=False lets scrape jobs run to completion even when the user closes their tab.

**AI upload/generation endpoints are disabled (raise 503).**
`_generate()` and `_generate_json()` are stubbed out. ReachAI (`/api/ai/chat`) has its own Anthropic client and is active.

**User DB entries use JSONB `data` column.**
All user database content lives in a single JSONB column per entry. Column structure is derived dynamically from the keys present in entries. New fields appear automatically without schema migrations.

## Visual identity

`#E8005A` pink, `'Syne'` for headings, `'DM Sans'` for body. All inline styles. Consistent across every page — don't introduce new patterns without good reason.

## Known constraints

- Do not deploy or push anything to Cloudflare. That is the live company ReachCT frontend. Leave it unchanged.
- Keep ReachCT-Contact-Hunter disconnected. Do not add git remotes unless the user asks. The only future push target is ReachctLab.
- In-memory job state (`jobs`, `url_scrape_jobs` dicts) — lost on Railway restart, but scraped data already in DB is safe
- Search history page not built yet — users can't recover results after closing tab
