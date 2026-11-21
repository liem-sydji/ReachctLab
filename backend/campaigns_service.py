"""
ReachCT — campaigns_service.py
Template campaigns: turn the rows of a company database into N Gmail drafts
(same subject/body, one recipient each). Drafts only — nothing is ever sent.

The job pattern matches the scrape jobs in api.py: an in-memory dict keyed by job_id,
polled over HTTP. Durable state (campaign + per-recipient draft rows) lives in Postgres,
so a restart loses only the live progress counters, never the drafts already made.
"""

import os
import re
import threading
import time
import uuid
from html import escape

import gmail_client
from database import (add_campaign_drafts, create_campaign, fail_pending_campaign_drafts,
                      get_db_entries, get_oauth_token, update_campaign_draft,
                      update_campaign_progress)
import gmail_oauth

MAX_RECIPIENTS = int(os.environ.get("GMAIL_CAMPAIGN_MAX", "500"))
PACE_S         = float(os.environ.get("GMAIL_DRAFT_PACE_S", "0.25"))

MODES = ("template", "personalized")

_EMAIL_FIND = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
_TAG        = re.compile(r"\{\{\s*([A-Za-z0-9_ .-]+?)\s*\}\}")

# Merge-tag aliases onto the column names company databases actually use.
_ALIASES = {
    "company": ("company", "name", "company_name"),
    "name":    ("name", "full_name", "company", "company_name"),
}


class CampaignError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status  = status
        self.message = message


def _norm(key: str) -> str:
    return re.sub(r"[\s-]+", "_", str(key).strip().lower())


def extract_email(data: dict) -> str | None:
    """First valid address in any column whose name contains 'mail' (Email, e-mail, Contact Email…)."""
    for key, value in (data or {}).items():
        if "mail" not in _norm(key) or not isinstance(value, str):
            continue
        found = _EMAIL_FIND.search(value)
        if found:
            return found.group(0).lower()
    return None


def company_name(data: dict) -> str:
    lowered = {_norm(k): v for k, v in (data or {}).items()}
    for key in ("company", "name", "company_name", "full_name"):
        if isinstance(lowered.get(key), str) and lowered[key].strip():
            return lowered[key].strip()
    return ""


def _lookup(data: dict, tag: str) -> str:
    lowered = {_norm(k): v for k, v in (data or {}).items()}
    for key in _ALIASES.get(_norm(tag), (_norm(tag),)):
        value = lowered.get(key)
        if value not in (None, ""):
            return str(value).strip()
    return ""


def render(template: str, data: dict, as_html: bool) -> str:
    """Fill {{tag}} merge tags from the row. Unknown/empty tags become empty — never left raw."""
    def fill(match):
        value = _lookup(data, match.group(1))
        return escape(value) if as_html else re.sub(r"\s+", " ", value)
    return _TAG.sub(fill, template or "")


def plan_recipients(entries: list, subject: str, body: str) -> list:
    """One planned draft per entry. Rows without an email, or repeating an address already
    planned, are kept as 'skipped' so the campaign shows exactly what was left out and why."""
    planned, seen = [], set()
    for entry in entries:
        data  = entry.get("data") or {}
        email = extract_email(data)
        row = {"contact_entry_id": entry.get("id"), "company_name": company_name(data),
               "to_email": email or "", "subject": "", "body": "", "status": "pending", "error": None}
        if not email:
            row.update(status="skipped", error="no_email")
        elif email in seen:
            row.update(status="skipped", error="duplicate_email")
        else:
            seen.add(email)
            row.update(subject=render(subject, data, False).strip(), body=render(body, data, True))
        planned.append(row)
    return planned


def preview(entries: list) -> dict:
    planned = plan_recipients(entries, "", "")
    ok = [r for r in planned if r["status"] == "pending"]
    return {
        "total":          len(planned),
        "with_email":     len(ok),
        "without_email":  sum(1 for r in planned if r["error"] == "no_email"),
        "duplicates":     sum(1 for r in planned if r["error"] == "duplicate_email"),
        "max_recipients": MAX_RECIPIENTS,
        "sample":         [{"company_name": r["company_name"], "to_email": r["to_email"]} for r in ok[:5]],
    }


# ── Jobs ──────────────────────────────────────────────────────────────────────

campaign_jobs: dict = {}
_jobs_lock = threading.Lock()


def public_job(job: dict) -> dict:
    return {k: v for k, v in job.items() if not k.startswith("_")}


def get_job(job_id: str, user_id: int) -> dict | None:
    job = campaign_jobs.get(job_id)
    return public_job(job) if job and job["_user_id"] == user_id else None


def start_campaign(user_id: int, *, name: str, mode: str, database: dict,
                   subject: str, body: str) -> dict:
    """Validate, record the campaign and its planned drafts, and start the draft job."""
    if mode not in MODES:
        raise CampaignError(400, f"Unknown campaign mode '{mode}'.")
    if mode != "template":
        raise CampaignError(400, "Personalized campaigns are not available yet. Use template mode.")
    if not (subject or "").strip():
        raise CampaignError(400, "Subject is required.")
    if not re.sub(r"<[^>]*>|&nbsp;|\s", "", body or ""):
        raise CampaignError(400, "Email body is required.")
    if database.get("kind") == "linkedin":
        raise CampaignError(400, "Campaigns use company databases only (Google Maps / company scrapes).")

    missing = gmail_oauth.missing_config()
    if missing:
        raise CampaignError(503, f"Gmail is not configured on the server. Missing env: {', '.join(missing)}")
    token_row = get_oauth_token(user_id, gmail_oauth.PROVIDER)
    if not token_row or not token_row.get("refresh_token_enc"):
        raise CampaignError(400, "Gmail is not connected. Use Connect Gmail first.")

    with _jobs_lock:
        if any(j["_user_id"] == user_id and j["status"] in ("queued", "running")
               for j in campaign_jobs.values()):
            raise CampaignError(409, "A campaign is already creating drafts. Wait for it to finish.")

    planned = plan_recipients(get_db_entries(database["id"]), subject, body)
    sendable = [r for r in planned if r["status"] == "pending"]
    if not sendable:
        raise CampaignError(400, "No rows with an email address in that database.")
    if len(sendable) > MAX_RECIPIENTS:
        raise CampaignError(400, f"That database has {len(sendable)} recipients; the limit per campaign "
                                 f"is {MAX_RECIPIENTS}. Split it into smaller databases.")

    skipped = len(planned) - len(sendable)
    campaign_id = create_campaign(user_id, name, mode, database["id"], database.get("name") or "",
                                  subject.strip(), body, token_row.get("gmail_email"), len(sendable))
    draft_ids = add_campaign_drafts(campaign_id, planned)
    for row, draft_id in zip(planned, draft_ids):
        row["_draft_id"] = draft_id
    update_campaign_progress(campaign_id, 0, 0, skipped)

    job_id = uuid.uuid4().hex[:8]
    job = {
        "job_id": job_id, "campaign_id": campaign_id, "status": "queued",
        "total": len(sendable), "processed": 0, "created": 0, "failed": 0, "skipped": skipped,
        "current": None, "error": None, "started_at": time.time(), "finished_at": None,
        "gmail_email": token_row.get("gmail_email"),
        "_user_id": user_id,
    }
    with _jobs_lock:
        campaign_jobs[job_id] = job
    threading.Thread(target=_run_job, args=(job, sendable), daemon=False).start()
    return public_job(job)


def _run_job(job: dict, sendable: list, sleep=time.sleep):
    job["status"] = "running"
    campaign_id, user_id = job["campaign_id"], job["_user_id"]
    try:
        for i, row in enumerate(sendable):
            job["current"] = row["to_email"]
            try:
                draft = gmail_client.create_draft_with_backoff(
                    user_id, row["to_email"], row["subject"], row["body"], sleep=sleep)
                update_campaign_draft(row["_draft_id"], "created", draft.get("draft_id"))
                job["created"] += 1
            except gmail_client.GmailError as e:
                update_campaign_draft(row["_draft_id"], "failed", None, e.message[:500])
                job["failed"] += 1
                job["processed"] += 1
                if e.fatal:
                    job["error"] = e.message
                    rest = fail_pending_campaign_drafts(campaign_id, f"Not attempted: {e.message}"[:500])
                    job["failed"] += rest
                    job["processed"] += rest
                    break
                continue
            job["processed"] += 1
            if i % 10 == 9:
                update_campaign_progress(campaign_id, job["created"], job["failed"], job["skipped"])
            sleep(PACE_S)
        job["status"] = "error" if job["error"] else "done"
    except Exception as e:
        print(f"⚠️  campaign job {job['job_id']}: {e}")
        job["error"]  = "Unexpected error while creating drafts."
        job["status"] = "error"
        try:
            job["failed"] += fail_pending_campaign_drafts(campaign_id, "Not attempted: unexpected error")
        except Exception:
            pass

    job["current"]     = None
    job["finished_at"] = time.time()
    if job["created"] == 0:
        final = "failed"
    elif job["failed"]:
        final = "partial"
    else:
        final = "drafted"
    try:
        update_campaign_progress(campaign_id, job["created"], job["failed"], job["skipped"], final)
    except Exception as e:
        print(f"⚠️  campaign {campaign_id} final update: {e}")
