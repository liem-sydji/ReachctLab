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
    """List the user's databases (id, name, kind, role, entry_count)."""
    result = _client().list_databases()
    return _dump(result)


@mcp.tool()
def pull_from_database(database_id: int) -> str:
    """Pull rows from a user database as a markdown table + JSON rows.

    Only databases the API key owns or collaborates on are readable.
    This is the only read path into saved data — no SQL or DB credentials.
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


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
