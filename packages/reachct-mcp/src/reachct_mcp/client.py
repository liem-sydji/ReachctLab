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
            cols = db.get("columns") or []
            if not isinstance(cols, list):
                cols = []
            rows.append({
                "id": db.get("id"),
                "name": db.get("name"),
                "kind": db.get("kind"),
                "role": db.get("role"),
                "entry_count": int(db.get("entry_count") or 0),
                "columns": cols,
                "created_at": str(db.get("created_at") or ""),
            })
        table = self.to_table(
            [{**r, "columns": ", ".join(r["columns"])} for r in rows],
            ["id", "name", "kind", "role", "entry_count", "columns", "created_at"],
        )
        return {"databases": rows, **table}

    def get_database(self, database_id: int) -> dict:
        for db in self.list_databases().get("databases") or []:
            if int(db["id"]) == int(database_id):
                return db
        raise RuntimeError(f"Database {database_id} not found or not accessible")

    def pull_from_database(self, database_id: int) -> dict:
        """Return rows including entry `id` so callers can delete/update duplicates."""
        db = self.get_database(database_id)
        entries = self._request("GET", f"/api/databases/{database_id}/entries")
        col_order = list(db.get("columns") or [])
        rows = []
        extras: list[str] = []
        for e in entries or []:
            data = e.get("data") if isinstance(e.get("data"), dict) else {}
            row = {"id": e.get("id"), **{k: data.get(k, "") for k in col_order}}
            for k, v in (data or {}).items():
                if k not in row:
                    row[k] = v if v is not None else ""
                    if k not in extras:
                        extras.append(k)
            rows.append(row)
        columns = ["id"] + col_order + [c for c in extras if c not in col_order]
        # Fill missing keys for stable markdown
        for r in rows:
            for c in columns:
                r.setdefault(c, "")
        table = self.to_table(rows, columns)
        return {
            "database_id": database_id,
            "database_name": db.get("name"),
            "columns": columns,
            **table,
            "hint": (
                "Use the `id` column for delete_rows / update_row / add_row_comment. "
                "To remove duplicates: compare rows here, then delete_rows with the "
                "entry ids you want removed — never delete without confirming ids."
            ),
        }

    def save_to_database(self, database_id: int, rows: list[dict]) -> dict:
        cleaned = []
        for row in rows or []:
            if not isinstance(row, dict):
                continue
            cleaned.append({k: v for k, v in row.items() if k != "id"})
        return self._request(
            "POST",
            "/api/databases/add-rows",
            json={"db_id": database_id, "rows": cleaned},
        )

    def delete_rows(self, database_id: int, entry_ids: list[int]) -> dict:
        if not entry_ids:
            raise RuntimeError("entry_ids is required — pull_from_database first and pick ids to delete")
        deleted, missing = [], []
        for eid in entry_ids:
            try:
                self._request("DELETE", f"/api/databases/{database_id}/entries/{int(eid)}")
                deleted.append(int(eid))
            except RuntimeError as e:
                if "404" in str(e):
                    missing.append(int(eid))
                else:
                    raise
        return {
            "database_id": database_id,
            "deleted": deleted,
            "missing": missing,
            "deleted_count": len(deleted),
        }

    def update_row(self, database_id: int, entry_id: int, fields: dict) -> dict:
        if not fields:
            raise RuntimeError("fields is required")
        clean = {k: v for k, v in fields.items() if k not in ("id", "company_id")}
        row = self._request(
            "PATCH",
            f"/api/databases/{database_id}/entries/{entry_id}",
            json={"data": clean},
        )
        return {"database_id": database_id, "entry_id": entry_id, "entry": row}

    def add_row_comment(self, database_id: int, entry_id: int, comment: str) -> dict:
        """Row note via a normal `comments` column (ReachCT has no separate note store)."""
        text = (comment or "").strip()
        if not text:
            raise RuntimeError("comment text is required")
        db = self.get_database(database_id)
        cols = list(db.get("columns") or [])
        if "comments" not in cols:
            cols.append("comments")
            self.set_columns(database_id, cols)
        updated = self.update_row(database_id, entry_id, {"comments": text})
        return {
            **updated,
            "note": (
                "ReachCT has no cell-sticky notes or DB description field. "
                "Comments are stored as the row's `comments` column value."
            ),
        }

    def set_columns(self, database_id: int, columns: list[str]) -> dict:
        """Replace column list / order (same as UI drag-reorder + persist)."""
        cols = [c.strip() for c in columns if isinstance(c, str) and c.strip()]
        if not cols:
            raise RuntimeError("columns must be a non-empty list")
        updated = self._request(
            "PUT",
            f"/api/databases/{database_id}/columns",
            json={"columns": cols},
        )
        return {
            "database_id": database_id,
            "columns": (updated or {}).get("columns") or cols,
        }

    def add_columns(self, database_id: int, columns: list[str]) -> dict:
        db = self.get_database(database_id)
        existing = list(db.get("columns") or [])
        added = []
        for c in columns or []:
            name = (c or "").strip()
            if name and name not in existing:
                existing.append(name)
                added.append(name)
        if not added:
            return {"database_id": database_id, "columns": existing, "added": []}
        result = self.set_columns(database_id, existing)
        return {**result, "added": added}

    def reorder_columns(self, database_id: int, columns: list[str]) -> dict:
        """Reorder columns. Pass the full desired order (must include existing names)."""
        db = self.get_database(database_id)
        current = list(db.get("columns") or [])
        ordered = [c.strip() for c in columns if isinstance(c, str) and c.strip()]
        if not ordered:
            raise RuntimeError("columns order is required")
        # Keep any current columns omitted from the new order at the end (non-destructive).
        for c in current:
            if c not in ordered:
                ordered.append(c)
        return self.set_columns(database_id, ordered)

    def rename_column(self, database_id: int, old_name: str, new_name: str) -> dict:
        old_name = (old_name or "").strip()
        new_name = (new_name or "").strip()
        if not old_name or not new_name:
            raise RuntimeError("old_name and new_name are required")
        result = self._request(
            "POST",
            f"/api/databases/{database_id}/rename-column",
            json={"old_name": old_name, "new_name": new_name},
        )
        return {"database_id": database_id, "old_name": old_name, "new_name": new_name, **(result or {})}

    def delete_column(self, database_id: int, column_name: str) -> dict:
        column_name = (column_name or "").strip()
        if not column_name:
            raise RuntimeError("column_name is required")
        result = self._request(
            "DELETE",
            f"/api/databases/{database_id}/columns/{column_name}",
        )
        return {"database_id": database_id, "column_name": column_name, **(result or {})}

    def enrich_database(
        self,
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
    ) -> dict:
        """Enrich an existing DB — scrape row websites or pull from the shared company pool."""
        mode_l = (mode or "scrape_websites").strip().lower()
        if mode_l in ("pull_shared", "pull", "shared"):
            result = self._request(
                "POST",
                f"/api/databases/{database_id}/pull",
                json={
                    "queries": queries or [],
                    "cities": cities or ([] if not city else [city]),
                    "countries": countries or ([] if not country else [country]),
                },
            )
            return {
                "database_id": database_id,
                "mode": "pull_shared",
                **(result or {}),
                "hint": "Rows inserted from the shared ReachCT company pool (same as UI Pull).",
            }

        if mode_l not in ("scrape_websites", "scrape", "websites", "url", "urls"):
            raise RuntimeError("mode must be 'scrape_websites' or 'pull_shared'")

        pulled = self.pull_from_database(database_id)
        urls: list[str] = []
        seen = set()
        for row in pulled.get("rows") or []:
            site = (row.get("website") or "").strip()
            if not site:
                continue
            if not site.startswith("http"):
                site = "https://" + site
            key = site.rstrip("/").lower()
            if key in seen:
                continue
            seen.add(key)
            urls.append(site)
            if len(urls) >= max(1, min(int(max_urls), 50)):
                break
        if not urls:
            return {
                "database_id": database_id,
                "mode": "scrape_websites",
                "error": "No website values found on rows — add websites first or use mode=pull_shared",
            }
        started = self.reachct(
            urls=urls,
            company_type=company_type or "Company",
            city=city,
            country=country,
            database_id=database_id,
            wait_s=wait_s,
        )
        return {
            **started,
            "mode": "scrape_websites",
            "database_id": database_id,
            "urls_queued": urls,
            "hint": (
                started.get("hint")
                or "Enrich scrape finished or still running — use get_job_status if pending."
            ),
        }

    # ── Gmail draft campaigns (company databases; drafts only, never sent) ────

    def gmail_status(self) -> dict:
        """Is a Gmail mailbox connected for this user? (Tokens are never exposed.)"""
        st = self._request("GET", "/api/gmail/status")
        return {"configured": st.get("configured"), "connected": st.get("connected"),
                "gmail_email": st.get("gmail_email")}

    def preview_campaign(self, database_id: int) -> dict:
        return self._request("GET", f"/api/campaigns/preview?database_id={int(database_id)}")

    def draft_campaign_template(self, database_id: int, brief: str) -> dict:
        return self._request("POST", "/api/campaigns/draft-template",
                             json={"database_id": int(database_id), "brief": brief})

    def create_gmail_drafts(
        self,
        database_id: int,
        mode: str = "template",
        subject: str = "",
        body: str = "",
        instructions: str = "",
        name: str = "",
        wait_s: int | None = None,
    ) -> dict:
        """Start a draft campaign. Returns job_id immediately (default wait_s=0); poll
        get_campaign_status. Personalized campaigns take about 3-6s per row."""
        started = self._request("POST", "/api/campaigns", json={
            "database_id": int(database_id), "mode": mode, "subject": subject, "body": body,
            "instructions": instructions, "name": name,
        })
        wait = self._default_wait(wait_s)
        if wait <= 0:
            return {**started, "pending": True,
                    "hint": "Drafts are being created. Call get_campaign_status(job_id) until done is true; "
                            "a pending status is not a failure."}
        return self.get_campaign_status(job_id=started["job_id"], campaign_id=started["campaign_id"], wait_s=wait)

    def get_campaign_status(
        self,
        job_id: str | None = None,
        campaign_id: int | None = None,
        wait_s: int | None = None,
    ) -> dict:
        """Poll a draft campaign. Waits up to wait_s (default 25s) for it to finish; returns
        the live counters and, once finished, the Gmail drafts link."""
        if not job_id and not campaign_id:
            raise RuntimeError("job_id or campaign_id is required")
        if job_id:
            try:
                job = self._poll_job(f"/api/campaigns/jobs/{job_id}", self._poll_slice(wait_s))
                campaign_id = campaign_id or job.get("campaign_id")
            except RuntimeError as e:
                if "404" not in str(e) or not campaign_id:
                    raise
        status = self._request("GET", f"/api/campaigns/{int(campaign_id)}")
        done = bool(status.get("done"))
        return {**status, "pending": not done,
                **({} if done else {"hint": "Still creating drafts. Call get_campaign_status again."})}

    def list_campaigns(self) -> dict:
        rows = self._request("GET", "/api/campaigns") or []
        slim = [{"id": c.get("id"), "name": c.get("name"), "mode": c.get("mode"), "status": c.get("status"),
                 "source_database": c.get("source_database_name"), "recipients": c.get("contact_count"),
                 "drafts_created": c.get("draft_count"), "failed": c.get("failed_count"),
                 "skipped": c.get("skipped_count"), "created_at": str(c.get("created_at") or "")}
                for c in rows if c.get("mode")]
        return {"campaigns": slim, "total": len(slim)}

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
