"""
ReachCT — gmail_oauth.py
"Connect Gmail" OAuth web flow + token encryption. Independent of Sign-In:
login stays Google ID-token only; this flow may connect a different mailbox.

Required env vars:
    GOOGLE_CLIENT_ID          — same Web OAuth client as Sign-In is fine
    GOOGLE_CLIENT_SECRET      — that client's secret (code exchange needs it)
    TOKEN_ENCRYPTION_KEY      — Fernet key: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
Optional:
    GMAIL_OAUTH_REDIRECT_URI  — default http://localhost:8000/api/gmail/callback
    FRONTEND_URL              — where the callback sends the browser; default http://localhost:5173
"""

import os
import secrets
from datetime import datetime, timedelta
from urllib.parse import urlencode

import requests
from cryptography.fernet import Fernet, InvalidToken
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from jose import JWTError, jwt

from auth import JWT_ALGORITHM, JWT_SECRET

PROVIDER = "gmail"

AUTH_URL   = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL  = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"

GMAIL_COMPOSE = "https://www.googleapis.com/auth/gmail.compose"
# openid + email only identify which mailbox was connected.
SCOPES = ["openid", "email", GMAIL_COMPOSE]

STATE_PURPOSE = "gmail_connect"
STATE_TTL_MIN = 10
RETURN_PAGES  = {"settings": "/settings", "campaigns": "/campaigns"}


def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def client_id() -> str:
    return _env("GOOGLE_CLIENT_ID")


def redirect_uri() -> str:
    return _env("GMAIL_OAUTH_REDIRECT_URI", "http://localhost:8000/api/gmail/callback")


def frontend_url() -> str:
    return _env("FRONTEND_URL", "http://localhost:5173").rstrip("/")


def missing_config() -> list[str]:
    required = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEY"]
    missing = [name for name in required if not _env(name)]
    if "TOKEN_ENCRYPTION_KEY" not in missing:
        try:
            Fernet(_env("TOKEN_ENCRYPTION_KEY").encode())
        except Exception:
            missing.append("TOKEN_ENCRYPTION_KEY (invalid Fernet key)")
    return missing


def encrypt(value: str | None) -> str | None:
    if not value:
        return None
    return Fernet(_env("TOKEN_ENCRYPTION_KEY").encode()).encrypt(value.encode()).decode()


def decrypt(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return Fernet(_env("TOKEN_ENCRYPTION_KEY").encode()).decrypt(value.encode()).decode()
    except InvalidToken:
        return None


def make_state(user_id: int, return_to: str) -> str:
    """Signed, short-lived state. The callback has no Authorization header, so the
    state is what binds Google's redirect back to the ReachCT user who started it."""
    payload = {
        "sub":     str(user_id),
        "purpose": STATE_PURPOSE,
        "ret":     return_to if return_to in RETURN_PAGES else "settings",
        "nonce":   secrets.token_urlsafe(16),
        "exp":     datetime.utcnow() + timedelta(minutes=STATE_TTL_MIN),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def read_state(state: str) -> tuple[int, str]:
    try:
        payload = jwt.decode(state, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except JWTError as e:
        raise ValueError("invalid_state") from e
    if payload.get("purpose") != STATE_PURPOSE:
        raise ValueError("invalid_state")
    return int(payload["sub"]), payload.get("ret") or "settings"


def build_auth_url(user_id: int, first_connect: bool, return_to: str = "settings") -> str:
    params = {
        "client_id":              client_id(),
        "redirect_uri":           redirect_uri(),
        "response_type":          "code",
        "scope":                  " ".join(SCOPES),
        "access_type":            "offline",
        "include_granted_scopes": "true",
        # Re-connecting while connected usually means switching mailbox: let the user pick
        # an account and re-consent so Google issues a fresh refresh token.
        "prompt":                 "consent" if first_connect else "select_account consent",
        "state":                  make_state(user_id, return_to),
    }
    return f"{AUTH_URL}?{urlencode(params)}"


def return_url(return_to: str, **query) -> str:
    path = RETURN_PAGES.get(return_to, "/settings")
    qs = urlencode({k: v for k, v in query.items() if v})
    return f"{frontend_url()}{path}" + (f"?{qs}" if qs else "")


def exchange_code(code: str) -> dict:
    res = requests.post(TOKEN_URL, data={
        "code":          code,
        "client_id":     client_id(),
        "client_secret": _env("GOOGLE_CLIENT_SECRET"),
        "redirect_uri":  redirect_uri(),
        "grant_type":    "authorization_code",
    }, timeout=20)
    if res.status_code != 200:
        try:
            body = res.json()
            reason = body.get("error_description") or body.get("error") or res.status_code
        except Exception:
            reason = res.status_code
        raise RuntimeError(f"token exchange failed: {reason}")
    return res.json()


def email_from_id_token(raw_id_token: str | None) -> str:
    if not raw_id_token:
        raise RuntimeError("no id_token in token response")
    claims = google_id_token.verify_oauth2_token(
        raw_id_token, google_requests.Request(), client_id()
    )
    email = (claims.get("email") or "").strip().lower()
    if not email or not claims.get("email_verified", False):
        raise RuntimeError("connected Google account has no verified email")
    return email


def expires_at(tokens: dict):
    seconds = int(tokens.get("expires_in") or 0)
    return datetime.utcnow() + timedelta(seconds=seconds) if seconds else None


def revoke(token: str | None) -> bool:
    if not token:
        return False
    try:
        res = requests.post(REVOKE_URL, params={"token": token}, timeout=10,
                            headers={"Content-Type": "application/x-www-form-urlencoded"})
        return res.status_code == 200
    except Exception:
        return False
