# ReachCT MCP — local smoke notes

Prereqs: ReachCT API running (local or Railway), a user account, API key from **Settings**.

## 1. Install

```bash
cd packages/reachct-mcp
pip install -e .
```

## 2. Env

```bash
# PowerShell
$env:REACHCT_API_URL = "http://127.0.0.1:8000"   # or Railway URL
$env:REACHCT_API_KEY = "rct_…"                    # from Settings
# Optional: block inside one tool call (default 0 — return job_id immediately)
# $env:REACHCT_MCP_WAIT_S = "0"
# $env:REACHCT_MCP_POLL_SLICE_S = "25"
```

## 3. Auth check (HTTP)

```bash
curl -s -H "Authorization: Bearer $env:REACHCT_API_KEY" "$env:REACHCT_API_URL/api/auth/me"
# expect: id, email, has_api_key / api_key_prefix

curl -s -H "x-api-key: $env:REACHCT_API_KEY" "$env:REACHCT_API_URL/api/databases"
# expect: JSON list (possibly empty)
```

## 4. Tool path (Python)

```bash
python - <<'PY'
from reachct_mcp.client import ReachCTClient
c = ReachCTClient()
print(c.list_databases())
db = c.create_database("MCP Smoke")
print(db)
print(c.save_to_database(db["id"], [{"name":"Acme","email":"a@acme.test","website":"https://example.com"}]))
print(c.pull_from_database(db["id"])["markdown"])
PY
```

Optional scrape (slow — needs Playwright on the API). Prefer start + poll:

```bash
python - <<'PY'
from reachct_mcp.client import ReachCTClient
import time
c = ReachCTClient()
# Start (returns immediately with job_id)
started = c.reachct(
    ["https://example.com"],
    company_type="Smoke Test",
    city="Valencia",
    country="Spain",
    database_name="MCP Smoke Short",
    wait_s=0,
)
print(started)
job_id = started["job_id"]
while True:
    st = c.get_job_status(job_id, kind="urls", wait_s=20, database_name="MCP Smoke Short")
    print(st.get("status"), st.get("pending"), st.get("total"), st.get("saved"))
    if not st.get("pending"):
        break
print("rows", st.get("total"), "saved", st.get("saved"))
print(c.list_databases()["markdown"])
PY
```

## 5. MCP process

```bash
python -m reachct_mcp
# stdio MCP server should start with no traceback
```

## 6. Manage tools (delete / columns / comments)

```bash
python - <<'PY'
from reachct_mcp.client import ReachCTClient
c = ReachCTClient()
db = c.create_database("MCP Manage Smoke")
db_id = db["id"]
c.save_to_database(db_id, [
    {"name": "Acme", "email": "a@acme.test", "website": "https://example.com"},
    {"name": "Acme", "email": "a@acme.test", "website": "https://example.com"},
])
pulled = c.pull_from_database(db_id)
ids = [r["id"] for r in pulled["rows"]]
print("ids", ids)
# Keep first, delete duplicate
print(c.delete_rows(db_id, [ids[1]]))
print(c.add_columns(db_id, ["priority"]))
print(c.reorder_columns(db_id, ["name", "email", "priority", "website"]))
print(c.add_row_comment(db_id, ids[0], "Kept after dedupe"))
print(c.pull_from_database(db_id)["markdown"])
# enrich: pull_shared (filters) or scrape_websites (async — poll get_job_status)
# print(c.enrich_database(db_id, mode="pull_shared", cities=["Valencia"], countries=["Spain"]))
PY
```

## 7. Gmail draft campaigns (needs Gmail connected in ReachCT Settings)

```bash
python - <<'PY'
from reachct_mcp.client import ReachCTClient
c = ReachCTClient()
print(c.gmail_status())                      # connected must be True
db_id = 123                                  # a COMPANY database with emails
print(c.preview_campaign(db_id))
tpl = c.draft_campaign_template(db_id, "Offer interns to the company, friendly, English")
started = c.create_gmail_drafts(db_id, mode="template", subject=tpl["subject"], body=tpl["body"])
print(started)                               # job_id returned immediately
while True:
    st = c.get_campaign_status(job_id=started["job_id"], wait_s=20)
    print(st["job"] and (st["job"]["status"], st["job"]["created"], st["job"]["total"]))
    if not st["pending"]:
        break
print(st["campaign"]["drafts_url"])
# personalized: c.create_gmail_drafts(db_id, mode="personalized", instructions="...")  (max 50 rows, uses Claude)
PY
```

## Pass criteria

- `/api/auth/me` accepts the API key
- `list_databases` / `create_database` / `save_to_database` / `pull_from_database` round-trip
- `delete_rows` / `add_columns` / `reorder_columns` / `add_row_comment` work
- `python -m reachct_mcp` stays up on stdio
- Draft campaign tools return a `job_id` immediately and `get_campaign_status` reaches `done`
- No DB connection strings in the MCP package (HTTP only)
