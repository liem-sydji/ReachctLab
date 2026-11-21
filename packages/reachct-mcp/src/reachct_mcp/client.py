"""HTTP client for the ReachCT API. No database drivers."""

from __future__ import annotations

import os
import time
from typing import Any, Optional

import httpx

DEFAULT_API_URL = "https://reachct-production.up.railway.app"
MAPS_COLUMNS = ["name", "email", "phone", "website", "city", "country", "company_type"]

# Claude Desktop and similar hosts often kill a single tool call around ~60–90s.
# Scrapes routinely take many minutes, so tools MUST return a job_id quickly by
# default and let the host call get_job_status repeatedly.
# Override with REACHCT_MCP_WAIT_S (seconds to block inside one tool call).
DEFAULT_TOOL_WAIT_S = 0
# Soft per-poll budget when the model asks get_job_status to wait a bit.
DEFAULT_POLL_SLICE_S = 25
MAX_WAIT_S = 1800  # 30 min hard cap for any single blocking wait


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def _env_int(name: str, default: int) -> int:
    raw = _env(name)
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _clamp_wait(seconds: int | None, default: int) -> int:
    if seconds is None:
        seconds = default
    return max(0, min(int(seconds), MAX_WAIT_S))


class ReachCTClient:
    def __init__(self, api_url: str | None = None, api_key: str | None = None):
        self.api_url = (api_url or _env("REACHCT_API_URL", DEFAULT_API_URL)).rstrip("/")
        self.api_key = api_key or _env("REACHCT_API_KEY")
        if not self.api_key:
            raise RuntimeError("REACHCT_API_KEY is required")

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.api_key}",
            "x-api-key": self.api_key,
            "Content-Type": "application/json",
        }

    def _request(self, method: str, path: str, **kwargs) -> Any:
        url = f"{self.api_url}{path}"
        with httpx.Client(timeout=120.0) as client:
            res = client.request(method, url, headers=self._headers(), **kwargs)
            if res.status_code >= 400:
                detail = res.text
                try:
                    detail = res.json().get("detail", detail)
                except Exception:
                    pass
                raise RuntimeError(f"{method} {path} failed ({res.status_code}): {detail}")
            if res.status_code == 204 or not res.content:
                return None
            return res.json()

    @staticmethod
    def to_table(rows: list[dict], columns: list[str] | None = None) -> dict:
        cols = columns or MAPS_COLUMNS
        structured = []
        for row in rows or []:
            src = row.get("data") if isinstance(row.get("data"), dict) else row
            structured.append({c: (src.get(c) if isinstance(src, dict) else None) or "" for c in cols})
        header = "| " + " | ".join(cols) + " |"
        sep = "| " + " | ".join("---" for _ in cols) + " |"
        lines = [header, sep]
        for r in structured:
            cells = [str(r.get(c, "")).replace("|", "\\|").replace("\n", " ") for c in cols]
            lines.append("| " + " | ".join(cells) + " |")
        return {
            "columns": cols,
            "rows": structured,
            "markdown": "\n".join(lines),
            "total": len(structured),
        }

    @staticmethod
    def _status_path(kind: str, job_id: str) -> str:
        k = (kind or "urls").strip().lower()
        if k in ("maps", "scrape", "google_maps"):
            return f"/api/job/{job_id}"
        if k in ("urls", "url", "reachct", "web"):
            return f"/api/scrape/urls/status/{job_id}"
        raise RuntimeError(f"Unknown job kind '{kind}' (use 'maps' or 'urls')")

    def _default_wait(self, wait_s: int | None) -> int:
        return _clamp_wait(wait_s, _env_int("REACHCT_MCP_WAIT_S", DEFAULT_TOOL_WAIT_S))

    def _poll_slice(self, wait_s: int | None) -> int:
        return _clamp_wait(wait_s, _env_int("REACHCT_MCP_POLL_SLICE_S", DEFAULT_POLL_SLICE_S))

    def scrape_urls(
        self,
        query: str,
        city: str,
        country: str,
        start: int = 0,
        end: int = 25,
        wait_s: int | None = None,
        poll_timeout_s: int | None = None,
    ) -> dict:
        """Start Google Maps discovery. Returns job_id immediately by default.

        Scrapes often take many minutes. Hosts like Claude Desktop abort a single
        tool call around ~80s — do NOT block that long here. Poll with
        get_job_status(kind='maps', job_id=...).

        wait_s / poll_timeout_s: optional block budget for this call only
        (env REACHCT_MCP_WAIT_S, default 0 = return as soon as the job is queued).
        """
        if poll_timeout_s is not None and wait_s is None:
            wait_s = poll_timeout_s
        params = {
            "query": query,
            "city": city,
            "country": country,
            "start": start,
            "end": end,
        }
        started = self._request("GET", "/api/scrape", params=params)
        job_id = started["job_id"]
        return self._await_or_pending(
            kind="maps",
            job_id=job_id,
            wait_s=self._default_wait(wait_s),
            extra={
                "query": query,
                "city": city,
                "country": country,
                "queue_position": started.get("queue_position"),
                "message": started.get("message"),
            },
        )

    def reachct(
        self,
        urls: list[str],
        company_type: str = "Company",
        city: Optional[str] = None,
        country: Optional[str] = None,
        database_id: Optional[int] = None,
        database_name: Optional[str] = None,
        wait_s: int | None = None,
        poll_timeout_s: int | None = None,
    ) -> dict:
        """Start URL scrape. Returns job_id immediately by default.

        When the job finishes (this call or via get_job_status), optional
        database_id / database_name triggers create+save.
        """
        if poll_timeout_s is not None and wait_s is None:
            wait_s = poll_timeout_s
        # Prefer server-side convenience endpoint when present and wait is large.
        wait = self._default_wait(wait_s)
        if wait >= 60:
            try:
                return self._request(
                    "POST",
                    "/api/mcp/reachct",
                    json={
                        "urls": urls,
                        "company_type": company_type,
                        "city": city,
                        "country": country,
                        "database_id": database_id,
                        "database_name": database_name,
                        "poll_timeout_s": wait,
                    },
                )
            except RuntimeError:
                pass

        started = self._request(
            "POST",
            "/api/scrape/urls",
            json={
                "urls": urls,
                "company_type": company_type,
                "city": city,
                "country": country,
            },
        )
        job_id = started["job_id"]
        return self._await_or_pending(
            kind="urls",
            job_id=job_id,
            wait_s=wait,
            database_id=database_id,
            database_name=database_name,
            extra={
                "total_urls": started.get("total"),
                "queue_position": started.get("queue_position"),
                "company_type": company_type,
                "city": city,
                "country": country,
            },
        )

    def get_job_status(
        self,
        job_id: str,
        kind: str = "urls",
        wait_s: int | None = None,
        database_id: Optional[int] = None,
        database_name: Optional[str] = None,
    ) -> dict:
        """Poll a maps or urls scrape job.

        Default wait is REACHCT_MCP_POLL_SLICE_S (25s) — short enough for MCP
        hosts, long enough to avoid chatty no-op polls. Call again until
        status is done/error/cancelled. Pass database_* to save when done.
        """
        return self._await_or_pending(
            kind=kind,
            job_id=job_id,
            wait_s=self._poll_slice(wait_s),
            database_id=database_id,
            database_name=database_name,
        )

    def create_database(
        self,
        name: str,
        kind: str = "maps",
        columns: list[str] | None = None,
    ) -> dict:
        payload: dict[str, Any] = {"name": name, "kind": kind}
        if columns:
            payload["columns"] = columns
        return self._request("POST", "/api/databases", json=payload)

    def list_databases(self) -> dict:
        dbs = self._request("GET", "/api/databases")
        rows = []
        for db in dbs or []:
            rows.append({
                "id": db.get("id"),
                "name": db.get("name"),
                "kind": db.get("kind"),
                "role": db.get("role"),
                "entry_count": int(db.get("entry_count") or 0),
                "created_at": str(db.get("created_at") or ""),
            })
        table = self.to_table(
            rows,
            ["id", "name", "kind", "role", "entry_count", "created_at"],
        )
        return {"databases": rows, **table}

    def pull_from_database(self, database_id: int) -> dict:
        try:
            return self._request("GET", f"/api/mcp/databases/{database_id}/table")
        except RuntimeError:
            entries = self._request("GET", f"/api/databases/{database_id}/entries")
            return self.to_table(entries or [])

    def save_to_database(self, database_id: int, rows: list[dict]) -> dict:
        return self._request(
            "POST",
            "/api/databases/add-rows",
            json={"db_id": database_id, "rows": rows},
        )

    def _await_or_pending(
        self,
        kind: str,
        job_id: str,
        wait_s: int,
        database_id: Optional[int] = None,
        database_name: Optional[str] = None,
        extra: dict | None = None,
    ) -> dict:
        path = self._status_path(kind, job_id)
        job = self._poll_job(path, wait_s)
        status = job.get("status")
        base = {
            "job_id": job_id,
            "kind": "maps" if kind in ("maps", "scrape", "google_maps") else "urls",
            "status": status,
            "progress": job.get("progress") or job.get("index") or job.get("found"),
            "total": job.get("total"),
            "queue_position": job.get("queue_position"),
            "processing": job.get("processing"),
            "error": job.get("error"),
            **(extra or {}),
        }

        if status not in ("done", "error", "cancelled"):
            return {
                **base,
                "pending": True,
                "hint": (
                    "Scrape still running (often several minutes). "
                    f"Call get_job_status(job_id={job_id!r}, kind={base['kind']!r}) "
                    "again until status is done. Do not treat this as failure."
                ),
                "next_tool": {
                    "name": "get_job_status",
                    "arguments": {
                        "job_id": job_id,
                        "kind": base["kind"],
                        **({"database_id": database_id} if database_id else {}),
                        **({"database_name": database_name} if database_name else {}),
                    },
                },
            }

        if status == "error":
            raise RuntimeError(job.get("error") or f"Job {job_id} failed")
        if status == "cancelled":
            raise RuntimeError(f"Job {job_id} cancelled")

        results = job.get("results") or []
        table = self.to_table(results, MAPS_COLUMNS)
        payload = {
            **base,
            "pending": False,
            **table,
            "websites": [r.get("website") for r in table["rows"] if r.get("website")],
            "skipped_urls": job.get("skipped_urls") or [],
        }
        if database_id or database_name:
            payload["saved"] = self._save_results(
                table["rows"], database_id=database_id, database_name=database_name
            )
        return payload

    def _save_results(
        self,
        rows: list[dict],
        database_id: Optional[int] = None,
        database_name: Optional[str] = None,
    ) -> dict:
        saved: dict[str, Any] = {}
        if database_name and not database_id:
            # Reuse same-named DB so repeated get_job_status polls don't mint duplicates.
            want = database_name.strip().lower()
            for db in (self.list_databases().get("databases") or []):
                if str(db.get("name") or "").strip().lower() == want:
                    database_id = db["id"]
                    saved["reused_database"] = db
                    break
            if not database_id:
                db = self.create_database(database_name)
                database_id = db["id"]
                saved["created_database"] = db
        if database_id:
            if not rows:
                saved["database_id"] = database_id
                saved["inserted"] = 0
                saved["note"] = "Job finished with 0 rows — nothing inserted"
                return saved
            inserted = self.save_to_database(database_id, rows)
            saved["database_id"] = database_id
            saved.update(inserted)
        return saved

    def _poll_job(self, status_path: str, timeout_s: int) -> dict:
        """Poll until terminal status or timeout. On timeout returns last non-terminal job."""
        deadline = time.time() + max(0, timeout_s)
        job: dict = {"status": "queued"}
        while True:
            job = self._request("GET", status_path)
            status = job.get("status")
            if status in ("done", "error", "cancelled"):
                return job
            if time.time() >= deadline:
                job = dict(job)
                job["timed_out_waiting"] = True
                return job
            # Leave a little room before deadline for the next GET.
            remaining = deadline - time.time()
            if remaining <= 0:
                continue
            time.sleep(min(2.0, remaining))
