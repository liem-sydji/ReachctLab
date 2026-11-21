"""
ReachCT — gmail_client.py
Gmail API client for the mailbox a user connected via gmail_oauth.
Drafts only (users.drafts.create) — there is deliberately no send call.

Tokens are read from user_oauth_tokens, decrypted in memory, and never returned or logged.
"""

import base64
import re
import time
from datetime import datetime, timedelta
from email.message import EmailMessage
from html import unescape

import requests

import gmail_oauth
from database import get_oauth_token, upsert_oauth_token

DRAFTS_URL = "https://gmail.googleapis.com/gmail/v1/users/me/drafts"

# Refresh a little early so a token never expires mid-request.
EXPIRY_SKEW = timedelta(seconds=120)

_EMAIL_RE = re.compile(r"^[^@\s,;<>\"]+@[^@\s,;<>\"]+\.[^@\s,;<>\"]+$")


class GmailError(Exception):
    """status maps to the HTTP status the API layer should answer with."""

    # Codes that no retry can fix for the rest of a batch (setup/permission/credential problems).
    FATAL_CODES = {"not_configured", "not_connected", "missing_scope", "reconnect_required",
                   "gmail_forbidden", "quota_exhausted", "refresh_failed"}

    def __init__(self, status: int, message: str, code: str = "gmail_error",
                 retryable: bool = False, retry_after: float | None = None):
        super().__init__(message)
        self.status      = status
        self.message     = message
        self.code        = code
        self.retryable   = retryable
        self.retry_after = retry_after

    @property
    def fatal(self) -> bool:
        return self.code in self.FATAL_CODES


def _load_row(user_id: int) -> dict:
    missing = gmail_oauth.missing_config()
    if missing:
        raise GmailError(503, f"Gmail is not configured on the server. Missing env: {', '.join(missing)}",
                         "not_configured")
    row = get_oauth_token(user_id, gmail_oauth.PROVIDER)
    if not row or not row.get("refresh_token_enc"):
        raise GmailError(400, "Gmail is not connected. Use Connect Gmail in Settings first.", "not_connected")
    if gmail_oauth.GMAIL_COMPOSE not in (row.get("scopes") or "").split():
        raise GmailError(400, "Connected Gmail account lacks the compose permission. Disconnect and connect again.",
                         "missing_scope")
    return row


def _refresh(user_id: int, row: dict) -> str:
    refresh_token = gmail_oauth.decrypt(row.get("refresh_token_enc"))
    if not refresh_token:
        raise GmailError(400, "Stored Gmail credentials can't be decrypted (TOKEN_ENCRYPTION_KEY changed?). "
                              "Disconnect and connect Gmail again.", "reconnect_required")
    try:
        res = requests.post(gmail_oauth.TOKEN_URL, data={
            "client_id":     gmail_oauth.client_id(),
            "client_secret": gmail_oauth._env("GOOGLE_CLIENT_SECRET"),
            "refresh_token": refresh_token,
            "grant_type":    "refresh_token",
        }, timeout=20)
    except requests.RequestException:
        raise GmailError(502, "Could not reach Google to refresh Gmail access.", "google_unreachable",
                         retryable=True)

    if res.status_code != 200:
        try:
            err = res.json().get("error", "")
        except Exception:
            err = ""
        if err == "invalid_grant":
            raise GmailError(400, "Gmail access was revoked or expired. Disconnect and connect Gmail again.",
                             "reconnect_required")
        raise GmailError(502, f"Google refused to refresh Gmail access ({err or res.status_code}).",
                         "refresh_failed")

    tokens = res.json()
    access = tokens.get("access_token")
    if not access:
        raise GmailError(502, "Google returned no access token.", "refresh_failed")

    # refresh_token=None keeps the stored refresh token (see upsert_oauth_token).
    upsert_oauth_token(
        user_id, gmail_oauth.PROVIDER, row.get("gmail_email"),
        None, gmail_oauth.encrypt(access), gmail_oauth.expires_at(tokens),
        row.get("scopes") or "",
    )
    return access


def get_access_token(user_id: int, force_refresh: bool = False) -> tuple[str, dict]:
    """Valid access token for the user's connected mailbox, refreshing when needed."""
    row = _load_row(user_id)
    expiry = row.get("access_token_expires_at")
    if not force_refresh and expiry and expiry - EXPIRY_SKEW > datetime.utcnow():
        access = gmail_oauth.decrypt(row.get("access_token_enc"))
        if access:
            return access, row
    return _refresh(user_id, row), row


def _html_to_text(html: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?</\1>", "", html)
    text = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", "\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\n{3,}", "\n\n", unescape(text)).strip()


def _build_raw_message(to: str, subject: str, html: str) -> str:
    msg = EmailMessage()
    msg["To"]      = to
    msg["Subject"] = subject
    msg.set_content(_html_to_text(html) or " ")
    msg.add_alternative(html, subtype="html")
    return base64.urlsafe_b64encode(msg.as_bytes()).decode()


def create_draft(user_id: int, to: str, subject: str, html: str) -> dict:
    """Create one draft in the user's connected Gmail via users.drafts.create.
    Returns {draft_id, message_id, thread_id, gmail_email}. Never sends."""
    to = (to or "").strip()
    subject = (subject or "").strip()
    if not _EMAIL_RE.match(to):
        raise GmailError(422, "'to' must be a single valid email address.", "invalid_to")
    if "\r" in subject or "\n" in subject:
        raise GmailError(422, "Subject must be a single line.", "invalid_subject")

    try:
        raw = _build_raw_message(to, subject, html or "")
    except ValueError:
        raise GmailError(422, "Could not build the message from the supplied fields.", "invalid_message")

    access, row = get_access_token(user_id)
    for attempt in (1, 2):
        try:
            res = requests.post(DRAFTS_URL, json={"message": {"raw": raw}},
                                headers={"Authorization": f"Bearer {access}"}, timeout=30)
        except requests.RequestException:
            raise GmailError(502, "Could not reach the Gmail API.", "google_unreachable", retryable=True)
        if res.status_code == 401 and attempt == 1:
            access, row = get_access_token(user_id, force_refresh=True)
            continue
        break

    if res.status_code in (200, 201):
        data = res.json()
        msg  = data.get("message") or {}
        return {
            "draft_id":    data.get("id"),
            "message_id":  msg.get("id"),
            "thread_id":   msg.get("threadId"),
            "gmail_email": row.get("gmail_email"),
        }

    reason, reason_key = "", ""
    try:
        err = res.json().get("error") or {}
        reason = err.get("message", "")
        reason_key = ((err.get("errors") or [{}])[0].get("reason") or "")
    except Exception:
        pass

    try:
        retry_after = float(res.headers.get("Retry-After", "")) if getattr(res, "headers", None) else None
    except (TypeError, ValueError):
        retry_after = None
    if reason_key == "dailyLimitExceeded":
        raise GmailError(429, "Gmail's daily limit was reached. Try again tomorrow.", "quota_exhausted")
    if res.status_code == 429 or (res.status_code == 403 and reason_key in
                                  ("rateLimitExceeded", "userRateLimitExceeded")):
        raise GmailError(429, "Gmail rate limit hit.", "rate_limited", retryable=True, retry_after=retry_after)
    if res.status_code >= 500:
        raise GmailError(502, f"Gmail API error ({res.status_code}).", "gmail_api_error",
                         retryable=True, retry_after=retry_after)
    if res.status_code in (401, 403):
        code = "reconnect_required" if res.status_code == 401 else "gmail_forbidden"
        raise GmailError(400, f"Gmail rejected the request ({res.status_code}): {reason or 'permission denied'}. "
                              "Check the Gmail API is enabled and reconnect Gmail if needed.", code)
    raise GmailError(502, f"Gmail API error ({res.status_code}): {reason or 'unknown'}", "gmail_api_error")


BACKOFF_MAX_TRIES = 5
BACKOFF_BASE_S    = 2.0
BACKOFF_CAP_S     = 60.0


def create_draft_with_backoff(user_id: int, to: str, subject: str, html: str,
                              sleep=time.sleep) -> dict:
    """create_draft, retrying rate-limit / transient Gmail errors with exponential backoff
    (honouring Retry-After). Non-retryable errors are raised immediately."""
    for attempt in range(1, BACKOFF_MAX_TRIES + 1):
        try:
            return create_draft(user_id, to, subject, html)
        except GmailError as e:
            if not e.retryable or attempt == BACKOFF_MAX_TRIES:
                raise
            sleep(min(e.retry_after or BACKOFF_BASE_S * 2 ** (attempt - 1), BACKOFF_CAP_S))
