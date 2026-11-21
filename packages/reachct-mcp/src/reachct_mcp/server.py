"""ReachCT MCP server — tools talk to the ReachCT HTTP API only."""

from __future__ import annotations

import json
from typing import Any, Optional

from mcp.server.fastmcp import FastMCP

from reachct_mcp.client import ReachCTClient

mcp = FastMCP("reachct")


def _client() -> ReachCTClient:
    return ReachCTClient()


def _dump(data: Any) -> str:
    return json.dumps(data, indent=2, default=str)


@mcp.tool()
def scrape_urls(
    query: str,
    city: str,
    country: str,
    start: int = 0,
    end: int = 25,
    wait_s: int = 0,
) -> str:
    """Start Google Maps company discovery (type/query + city + country).

    Scrapes usually take several minutes. This tool returns a job_id quickly by
    default (wait_s=0). Poll with get_job_status(kind='maps') until status=done.
    A pending response is NOT a failure — keep polling.
    Optional wait_s blocks this call (also REACHCT_MCP_WAIT_S); keep under ~60s
    on Claude Desktop.
    """
    result = _client().scrape_urls(
        query=query,
        city=city,
        country=country,
        start=start,
        end=end,
        wait_s=wait_s,
    )
    return _dump(result)


@mcp.tool()
def reachct(
    urls: list[str],
    company_type: str = "Company",
    city: Optional[str] = None,
    country: Optional[str] = None,
    database_id: Optional[int] = None,
    database_name: Optional[str] = None,
    wait_s: int = 0,
) -> str:
    """Start scraping company websites into outreach contact rows.

    Returns job_id quickly by default. Poll get_job_status(kind='urls') until
    done. Pass the same database_id/database_name into get_job_status to save
    when finished (or call save_to_database yourself with the result rows).
    Pending is not failure — scrapes often exceed one minute.
    """
    if not urls:
        return _dump({"error": "urls is required"})
    result = _client().reachct(
        urls=urls,
        company_type=company_type or "Company",
        city=city,
        country=country,
        database_id=database_id,
        database_name=database_name,
        wait_s=wait_s,
    )
    return _dump(result)


@mcp.tool()
def get_job_status(
    job_id: str,
    kind: str = "urls",
    wait_s: int = 25,
    database_id: Optional[int] = None,
    database_name: Optional[str] = None,
) -> str:
    """Poll a scrape job started by scrape_urls (kind='maps') or reachct (kind='urls').

    Default wait_s=25 is a short slice safe for MCP hosts — call again while
    status is queued/running/starting. When done, returns the markdown table;
    optional database_* creates/saves rows then.
    """
    if not job_id or not str(job_id).strip():
        return _dump({"error": "job_id is required"})
    result = _client().get_job_status(
        job_id=str(job_id).strip(),
        kind=kind or "urls",
        wait_s=wait_s,
        database_id=database_id,
        database_name=database_name,
    )
    return _dump(result)


@mcp.tool()
def create_database(
    name: str,
    kind: str = "maps",
    columns: Optional[list[str]] = None,
) -> str:
    """Create a personal ReachCT database before adding companies."""
    if not name or not name.strip():
        return _dump({"error": "name is required"})
    result = _client().create_database(name=name.strip(), kind=kind or "maps", columns=columns)
    return _dump(result)


@mcp.tool()
def list_databases() -> str:
    """List the user's databases (id, name, kind, role, entry_count, columns)."""
    result = _client().list_databases()
    return _dump(result)


@mcp.tool()
def pull_from_database(database_id: int) -> str:
    """Pull rows from a user database as a markdown table + JSON rows (includes entry id).

    Use the `id` column when deleting duplicates or updating/commenting a row.
    Only databases the API key owns or collaborates on are readable.
    """
    result = _client().pull_from_database(database_id)
    return _dump(result)


@mcp.tool()
def save_to_database(database_id: int, rows: list[dict]) -> str:
    """Add rows to an existing ReachCT database (after create_database or list_databases)."""
    if not rows:
        return _dump({"error": "rows is required"})
    result = _client().save_to_database(database_id, rows)
    return _dump(result)


@mcp.tool()
def delete_rows(database_id: int, entry_ids: list[int]) -> str:
    """Delete specific rows by entry id (e.g. duplicates).

    Workflow: pull_from_database → compare rows yourself → pass only the entry ids
    to remove. Never invent ids. Does not auto-detect duplicates.
    """
    if not entry_ids:
        return _dump({"error": "entry_ids is required — pull first and choose which ids to delete"})
    result = _client().delete_rows(database_id, entry_ids)
    return _dump(result)


@mcp.tool()
def update_row(database_id: int, entry_id: int, fields: dict) -> str:
    """Patch fields on one row (merged into JSONB). Use for cell edits."""
    if not fields:
        return _dump({"error": "fields is required"})
    result = _client().update_row(database_id, entry_id, fields)
    return _dump(result)


@mcp.tool()
def add_row_comment(database_id: int, entry_id: int, comment: str) -> str:
    """Add/replace a row note in the `comments` column.

    ReachCT has no sticky cell notes and no database-level description field.
    Comments are ordinary spreadsheet column values named `comments` (created if missing).
    """
    if not comment or not str(comment).strip():
        return _dump({"error": "comment text is required"})
    result = _client().add_row_comment(database_id, entry_id, comment)
    return _dump(result)


@mcp.tool()
def add_columns(database_id: int, columns: list[str]) -> str:
    """Append new column names to a database (empty cells until filled)."""
    if not columns:
        return _dump({"error": "columns is required"})
    result = _client().add_columns(database_id, columns)
    return _dump(result)


@mcp.tool()
def reorder_columns(database_id: int, columns: list[str]) -> str:
    """Reorder columns. Pass the full desired left-to-right order.

    Any existing columns you omit are kept and appended at the end (non-destructive).
    """
    if not columns:
        return _dump({"error": "columns order is required"})
    result = _client().reorder_columns(database_id, columns)
    return _dump(result)


@mcp.tool()
def set_columns(database_id: int, columns: list[str]) -> str:
    """Replace the full column list/order (same persist API as the spreadsheet UI)."""
    if not columns:
        return _dump({"error": "columns is required"})
    result = _client().set_columns(database_id, columns)
    return _dump(result)


@mcp.tool()
def rename_column(database_id: int, old_name: str, new_name: str) -> str:
    """Rename a column across the database schema and all row data."""
    if not old_name or not new_name:
        return _dump({"error": "old_name and new_name are required"})
    result = _client().rename_column(database_id, old_name, new_name)
    return _dump(result)


@mcp.tool()
def delete_column(database_id: int, column_name: str) -> str:
    """Delete a column from schema and strip that key from all rows. Destructive — confirm name."""
    if not column_name:
        return _dump({"error": "column_name is required"})
    result = _client().delete_column(database_id, column_name)
    return _dump(result)


@mcp.tool()
def enrich_database(
    database_id: int,
    mode: str = "scrape_websites",
    company_type: str = "Company",
    city: Optional[str] = None,
    country: Optional[str] = None,
    queries: Optional[list[str]] = None,
    cities: Optional[list[str]] = None,
    countries: Optional[list[str]] = None,
    max_urls: int = 25,
    wait_s: int = 0,
) -> str:
    """Enrich an existing database.

    mode='scrape_websites' (default): scrape each row's website URL (async job —
    poll get_job_status; results are saved back into this database_id).
    mode='pull_shared': pull matching companies from the shared ReachCT pool
    (same as the spreadsheet Pull action) using queries/cities/countries filters.
    """
    result = _client().enrich_database(
        database_id=database_id,
        mode=mode or "scrape_websites",
        company_type=company_type or "Company",
        city=city,
        country=country,
        queries=queries,
        cities=cities,
        countries=countries,
        max_urls=max_urls,
        wait_s=wait_s,
    )
    return _dump(result)


@mcp.tool()
def gmail_status() -> str:
    """Check whether the user has connected Gmail (needed for draft campaigns).

    If connected is false, the user must click Connect Gmail in ReachCT Settings —
    this cannot be done through MCP. Gmail tokens are never exposed here.
    """
    return _dump(_client().gmail_status())


@mcp.tool()
def preview_campaign(database_id: int) -> str:
    """Count the rows of a COMPANY database that can receive a draft (rows with an email),
    plus the per-mode limits. Call before create_gmail_drafts."""
    return _dump(_client().preview_campaign(database_id))


@mcp.tool()
def draft_campaign_template(database_id: int, brief: str) -> str:
    """Have ReachAI write one reusable email (subject + HTML body with {{merge tags}}) for a
    company database. Nothing is created or sent — show it to the user, then pass the
    approved text to create_gmail_drafts(mode='template')."""
    if not brief or not brief.strip():
        return _dump({"error": "brief is required (what the email is for, offer, tone, language)"})
    return _dump(_client().draft_campaign_template(database_id, brief))


@mcp.tool()
def create_gmail_drafts(
    database_id: int,
    mode: str = "template",
    subject: str = "",
    body: str = "",
    instructions: str = "",
    name: str = "",
    wait_s: int = 0,
) -> str:
    """Create Gmail DRAFTS (never sent) in the user's connected Gmail, one per company-database
    row that has an email. Returns job_id immediately; poll get_campaign_status.

    mode='template': subject + body (HTML) required; identical email for every recipient,
      {{company}} / {{city}} / any column name merge tags are filled per row.
    mode='personalized': instructions required — ReachAI (Claude) writes each row's email
      server-side from that row's data; subject/body are optional examples. Max 50 recipients,
      about 3-6s per row, uses Claude credit.
    Get the user's go-ahead on database, mode and wording first. Gmail tokens never leave the server.
    """
    return _dump(_client().create_gmail_drafts(
        database_id=database_id, mode=mode or "template", subject=subject, body=body,
        instructions=instructions, name=name, wait_s=wait_s))


@mcp.tool()
def get_campaign_status(job_id: str = "", campaign_id: int = 0, wait_s: int = 25) -> str:
    """Poll a draft campaign started by create_gmail_drafts. Pass job_id (or campaign_id —
    works even after a server restart). Waits up to wait_s (default 25s) per call; keep calling
    while pending is true. When done, shows created/failed/skipped counts and drafts_url."""
    if not (job_id or "").strip() and not campaign_id:
        return _dump({"error": "job_id or campaign_id is required"})
    return _dump(_client().get_campaign_status(
        job_id=(job_id or "").strip() or None, campaign_id=campaign_id or None, wait_s=wait_s))


@mcp.tool()
def list_campaigns() -> str:
    """List the user's Gmail draft campaigns (mode, status, counts)."""
    return _dump(_client().list_campaigns())


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
