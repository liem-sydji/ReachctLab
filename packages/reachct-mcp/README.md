# ReachCT MCP

HTTP-only Model Context Protocol server for ReachCT. External LLMs (Claude Desktop, ChatGPT, Cursor) can discover companies, scrape websites into outreach tables, and manage personal databases — without any Postgres access.

## Tools

| Tool | Purpose |
|------|---------|
| `scrape_urls` | Start Google Maps discovery → returns `job_id` quickly |
| `reachct` | Start URL scrape → returns `job_id` quickly |
| `get_job_status` | Poll a maps/urls job until `done` (then optional save) |
| `create_database` | Create a personal DB before saving |
| `list_databases` | List DBs with id / name / entry counts / columns |
| `pull_from_database` | Tabular read **including entry `id`** |
| `save_to_database` | Insert rows into an existing DB |
| `delete_rows` | Delete rows by entry id (after you identify duplicates) |
| `update_row` | Patch cell fields on one row |
| `add_row_comment` | Row note via a `comments` column |
| `add_columns` / `reorder_columns` / `set_columns` | Column schema / order |
| `rename_column` / `delete_column` | Rename or drop a column |
| `enrich_database` | Scrape row websites or pull from shared company pool |
| `gmail_status` | Is Gmail connected? (connecting is done in ReachCT Settings) |
| `preview_campaign` | How many rows of a company DB can get a draft |
| `draft_campaign_template` | ReachAI writes one reusable subject/body with `{{merge tags}}` |
| `create_gmail_drafts` | Start N Gmail **drafts** (template or personalized) → returns `job_id` |
| `get_campaign_status` | Poll a draft campaign until `done` (works with `job_id` or `campaign_id`) |
| `list_campaigns` | Past draft campaigns with counts |

### Gmail draft campaigns

Drafts only — ReachCT never sends; the user reviews and sends from Gmail. Company databases only. Flow: `list_databases` → `preview_campaign` → (`draft_campaign_template`, approve with the user) → `create_gmail_drafts` → `get_campaign_status` until `done`. `create_gmail_drafts` returns `job_id` immediately (same polling pattern as scrapes), so a large batch never blocks a tool call. `mode='personalized'` makes ReachAI write each row's email server-side (max 50 recipients, uses Claude credit). Gmail OAuth tokens stay on the ReachCT server; MCP only ever holds the ReachCT API key.

### Duplicates & comments

ReachCT does **not** auto-detect duplicates. Typical flow: `pull_from_database` → compare rows → `delete_rows` with the entry ids to drop.

**Comments:** there are no sticky cell notes and no database-level description field. `add_row_comment` writes ordinary spreadsheet values into a `comments` column (created if missing).

### Long scrapes (Claude Desktop / Cursor)

Maps and URL scrapes often take **many minutes**. MCP hosts commonly abort a single tool call around ~80s. By default `scrape_urls` / `reachct` **do not wait** — they return `{ job_id, status, pending: true, hint }`. Keep calling `get_job_status(job_id, kind)` until `status` is `done`. A `pending` response is **not** a failure.

| Env | Default | Meaning |
|-----|---------|---------|
| `REACHCT_MCP_WAIT_S` | `0` | Max seconds `scrape_urls` / `reachct` may block |
| `REACHCT_MCP_POLL_SLICE_S` | `25` | Default wait inside one `get_job_status` call |

Hard cap per wait: 30 minutes. For unattended long waits on a host that allows it, set `REACHCT_MCP_WAIT_S=1800` or pass `wait_s`.

## Install

```bash
pip install -e packages/reachct-mcp
```

## Environment

| Variable | Description |
|----------|-------------|
| `REACHCT_API_URL` | ReachCT API base (default production Railway URL) |
| `REACHCT_API_KEY` | Per-user key from ReachCT → Settings |

## Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "reachct": {
      "command": "python",
      "args": ["-m", "reachct_mcp"],
      "env": {
        "REACHCT_API_URL": "https://reachct-production.up.railway.app",
        "REACHCT_API_KEY": "rct_…"
      }
    }
  }
}
```

Copy the same snippet from **ReachCT → Settings**.

## ChatGPT / other MCP hosts

Point a custom MCP / connector at `python -m reachct_mcp` with the same env vars. Auth is the API key (`Authorization: Bearer` or `x-api-key`).

## Smoke test

See [SMOKE.md](./SMOKE.md).
