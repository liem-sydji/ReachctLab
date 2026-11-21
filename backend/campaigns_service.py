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
import personalize
from database import (add_campaign_drafts, create_campaign, fail_pending_campaign_drafts,
                      get_campaign, get_db_entries, get_oauth_token, get_user_database,
                      get_user_databases, update_campaign_draft, update_campaign_progress)
import gmail_oauth

MAX_RECIPIENTS = int(os.environ.get("GMAIL_CAMPAIGN_MAX", "500"))
PACE_S         = float(os.environ.get("GMAIL_DRAFT_PACE_S", "0.25"))
# Personalized mode is one Claude call per row: keep batches small (cost + wall-clock).
MAX_PERSONALIZED = int(os.environ.get("GMAIL_PERSONALIZED_MAX", "50"))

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
               "to_email": email or "", "subject": "", "body": "", "status": "pending", "error": None,
               "_data": data}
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
        "max_personalized": MAX_PERSONALIZED,
        "reachai_configured": personalize.configured(),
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
                   subject: str = "", body: str = "", instructions: str = "") -> dict:
    """Validate, record the campaign and its planned drafts, and start the draft job.

    template:     subject + body required; one identical email (merge tags filled) per row.
    personalized: instructions required; ReachAI writes each row's subject/body server-side.
                  subject/body are optional here and serve as an example to follow."""
    if mode not in MODES:
        raise CampaignError(400, f"Unknown campaign mode '{mode}'.")
    body_empty = not re.sub(r"<[^>]*>|&nbsp;|\s", "", body or "")
    if mode == "template":
        if not (subject or "").strip():
            raise CampaignError(400, "Subject is required.")
        if body_empty:
            raise CampaignError(400, "Email body is required.")
    else:
        if not (instructions or "").strip():
            raise CampaignError(400, "Instructions are required for personalized campaigns: say what the "
                                     "email should achieve and any points to include.")
        if not personalize.configured():
            raise CampaignError(503, "ReachAI is not configured on the server (ANTHROPIC_API_KEY missing).")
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

    planned = plan_recipients(get_db_entries(database["id"]),
                              subject if mode == "template" else "", body if mode == "template" else "")
    sendable = [r for r in planned if r["status"] == "pending"]
    if not sendable:
        raise CampaignError(400, "No rows with an email address in that database.")
    limit = MAX_RECIPIENTS if mode == "template" else MAX_PERSONALIZED
    if len(sendable) > limit:
        raise CampaignError(400, f"That database has {len(sendable)} recipients; the limit per {mode} campaign "
                                 f"is {limit}. Split it into smaller databases.")

    skipped = len(planned) - len(sendable)
    campaign_id = create_campaign(user_id, name, mode, database["id"], database.get("name") or "",
                                  (subject or "").strip(), body or "", token_row.get("gmail_email"),
                                  len(sendable), (instructions or "").strip())
    draft_ids = add_campaign_drafts(campaign_id, planned)
    for row, draft_id in zip(planned, draft_ids):
        row["_draft_id"] = draft_id
    update_campaign_progress(campaign_id, 0, 0, skipped)

    job_id = uuid.uuid4().hex[:8]
    job = {
        "job_id": job_id, "campaign_id": campaign_id, "mode": mode, "status": "queued",
        "total": len(sendable), "processed": 0, "created": 0, "failed": 0, "skipped": skipped,
        "current": None, "error": None, "started_at": time.time(), "finished_at": None,
        "gmail_email": token_row.get("gmail_email"),
        "_user_id": user_id,
        "_instructions": (instructions or "").strip(),
        "_base_subject": (subject or "").strip(),
        "_base_body": body or "",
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
            subject, body = row["subject"], row["body"]
            try:
                if job["mode"] == "personalized":
                    subject, body = personalize.generate_email(
                        row["_data"], job["_instructions"],
                        render(job["_base_subject"], row["_data"], False),
                        render(job["_base_body"], row["_data"], True))
                draft = gmail_client.create_draft_with_backoff(
                    user_id, row["to_email"], subject, body, sleep=sleep)
                update_campaign_draft(row["_draft_id"], "created", draft.get("draft_id"), None,
                                      *((subject, body) if job["mode"] == "personalized" else (None, None)))
                job["created"] += 1
            except (gmail_client.GmailError, personalize.PersonalizeError) as e:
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


# ── Shared by the API, ReachAI tools and MCP ──────────────────────────────────

def drafts_url(gmail_email: str | None) -> str:
    return f"https://mail.google.com/mail/u/{gmail_email}/#drafts" if gmail_email else "https://mail.google.com/mail/#drafts"


def _campaign_summary(c: dict) -> dict:
    return {
        "id": c["id"], "name": c.get("name"), "mode": c.get("mode"), "status": c.get("status"),
        "source_database_id": c.get("source_database_id"), "source_database_name": c.get("source_database_name"),
        "recipients": c.get("contact_count"), "drafts_created": c.get("draft_count"),
        "failed": c.get("failed_count"), "skipped": c.get("skipped_count"),
        "gmail_email": c.get("gmail_email"), "drafts_url": drafts_url(c.get("gmail_email")),
        "created_at": str(c.get("created_at") or ""),
    }


def get_status(user_id: int, job_id: str | None = None, campaign_id: int | None = None) -> dict:
    """Live job state when this process still has it, plus the saved campaign record.
    Either id works; pass campaign_id to survive a server restart (jobs are in memory)."""
    job = get_job(job_id, user_id) if job_id else None
    if job_id and not job and not campaign_id:
        raise CampaignError(404, "Job not found (the server may have restarted). Pass campaign_id to read "
                                 "the saved campaign instead.")
    campaign_id = campaign_id or (job or {}).get("campaign_id")
    camp = get_campaign(int(campaign_id), user_id) if campaign_id else None
    if not camp:
        raise CampaignError(404, "Campaign not found.")
    if not job:
        live = [j for j in campaign_jobs.values() if j["campaign_id"] == camp["id"] and j["_user_id"] == user_id]
        job = public_job(live[0]) if live else None
    return {"campaign": _campaign_summary(camp), "job": job,
            "done": not job or job["status"] in ("done", "error")}


def list_company_databases(user_id: int) -> list:
    """Company databases (no LinkedIn) with how many rows can actually receive a draft."""
    out = []
    for db in get_user_databases(user_id):
        if db.get("kind") == "linkedin":
            continue
        pv = preview(get_db_entries(db["id"]))
        out.append({"id": db["id"], "name": db.get("name"), "kind": db.get("kind"), "role": db.get("role"),
                    "rows": pv["total"], "with_email": pv["with_email"],
                    "columns": db.get("columns") or []})
    return out


def draft_template_for(user_id: int, database_id: int, brief: str) -> dict:
    """ReachAI drafts one reusable subject/body with merge tags for this database."""
    db = get_user_database(database_id, user_id)
    if not db:
        raise CampaignError(403, "Access denied")
    if not (brief or "").strip():
        raise CampaignError(400, "Say what the email is for (brief).")
    entries = [e.get("data") or {} for e in get_db_entries(db["id"])]
    entries.sort(key=lambda d: extract_email(d) is None)
    columns = db.get("columns") or sorted({k for d in entries for k in d})
    try:
        subject, body = personalize.draft_template(columns, entries[:3], brief)
    except personalize.PersonalizeError as e:
        raise CampaignError(503 if e.fatal else 502, e.message)
    return {"subject": subject, "body": body, "merge_tags": [f"{{{{{c}}}}}" for c in columns]}
