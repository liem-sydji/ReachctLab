# ReachCT MCP

HTTP-only Model Context Protocol server for ReachCT. External LLMs (Claude Desktop, ChatGPT, Cursor) can discover companies, scrape websites into outreach tables, and manage personal databases — without any Postgres access.

## Tools

| Tool | Purpose |
|------|---------|
| `scrape_urls` | Start Google Maps discovery → returns `job_id` quickly |
| `reachct` | Start URL scrape → returns `job_id` quickly |
| `get_job_status` | Poll a maps/urls job until `done` (then optional save) |
| `create_database` | Create a personal DB before saving |
| `list_databases` | List DBs with id / name / entry counts |
| `pull_from_database` | Tabular read of saved rows |
| `save_to_database` | Insert rows into an existing DB |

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
