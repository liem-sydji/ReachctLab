import { useEffect, useState } from "react";
import { API } from "../styles.js";
import { MailIcon } from "./icons.jsx";

const ERROR_TEXT = {
  access_denied:             "Google sign-in was cancelled.",
  invalid_state:             "The connect link expired — try again.",
  token_exchange:            "Google rejected the connection. Check the OAuth client secret and redirect URI.",
  compose_scope_not_granted: "Gmail permission was not granted. Tick the Gmail checkbox on Google's consent screen.",
  no_email:                  "Could not read the Gmail address for that account.",
  no_refresh_token:          "Google did not return offline access. Disconnect and connect again.",
  not_configured:            "Gmail connect is not configured on the server.",
};

/** Reads and strips ?gmail=connected|error&reason=… left by the OAuth callback redirect. */
function takeCallbackResult() {
  const params = new URLSearchParams(window.location.search);
  const result = params.get("gmail");
  if (!result) return null;
  const reason = params.get("reason") || "";
  params.delete("gmail"); params.delete("reason");
  const qs = params.toString();
  window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
  return result === "connected"
    ? { ok: true, text: "Gmail connected." }
    : { ok: false, text: ERROR_TEXT[reason] || `Gmail connect failed (${reason || "unknown"}).` };
}

/**
 * Connect / disconnect the Gmail mailbox used for campaign drafts.
 * Independent of Sign-In — the connected mailbox may differ from the login email.
 * layout: "settings" (settings-card section) | "campaigns" (centered connect card)
 */
export default function GmailConnect({ token, layout = "settings", returnTo = "settings", onStatus }) {
  const [status,  setStatus]  = useState(null);
  const [busy,    setBusy]    = useState(false);
  const [notice,  setNotice]  = useState(() => takeCallbackResult());

  const headers = { Authorization: `Bearer ${token}` };

  const load = async () => {
    try {
      const res = await fetch(`${API}/api/gmail/status`, { headers });
      const next = res.ok ? await res.json() : { configured: false, connected: false };
      setStatus(next);
      onStatus?.(next);
    } catch {
      const next = { configured: false, connected: false };
      setStatus(next);
      onStatus?.(next);
    }
  };

  useEffect(() => { if (token) load(); }, [token]);

  const connect = async () => {
    setBusy(true); setNotice(null);
    try {
      const res  = await fetch(`${API}/api/gmail/connect?return_to=${returnTo}`, { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not start Gmail connect");
      window.location.href = data.url;
    } catch (e) {
      setNotice({ ok: false, text: e.message });
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm(`Disconnect ${status?.gmail_email || "Gmail"}? ReachCT will lose access to create drafts.`)) return;
    setBusy(true); setNotice(null);
    try {
      await fetch(`${API}/api/gmail/disconnect`, { method: "DELETE", headers });
      await load();
      setNotice({ ok: true, text: "Gmail disconnected." });
    } catch {
      setNotice({ ok: false, text: "Disconnect failed — try again." });
    }
    setBusy(false);
  };

  const connected  = !!status?.connected;
  const configured = status?.configured !== false;

  const noticeEl = notice && (
    <div style={{
      fontSize: 13, marginBottom: 12, fontFamily: "var(--font-body)",
      color: notice.ok ? "#166534" : "var(--coral)",
    }}>{notice.text}</div>
  );

  const statusLine = !status ? "Checking…"
    : connected ? <>Connected as <strong>{status.gmail_email}</strong></>
    : !configured ? "Not configured on the server (missing Google client secret or encryption key)."
    : "Not connected.";

  const buttons = (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      {connected ? (
        <>
          <button type="button" className="btn-secondary" disabled={busy} onClick={connect}>
            Switch account
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={disconnect}>
            {busy ? "…" : "Disconnect"}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !status || !configured}
          onClick={connect}
          style={layout === "campaigns" ? { width: "100%", padding: "12px 0" } : undefined}
        >
          {busy ? "Opening Google…" : "Connect Gmail"}
        </button>
      )}
    </div>
  );

  if (layout === "campaigns") {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, padding: 40 }}>
        <div className="dash-connect-card">
          <div className="dash-connect-card__mark" aria-hidden="true">
            <MailIcon size={64} />
          </div>
          <h2 className="dash-connect-card__title">{connected ? "Gmail connected" : "Connect Gmail"}</h2>
          <p className="dash-connect-card__sub">
            {connected
              ? <>Drafts will be created in <strong>{status.gmail_email}</strong>. Draft campaigns are coming next.</>
              : "Connect the Gmail mailbox ReachCT should create campaign drafts in. It can differ from your login account."}
          </p>
          {noticeEl}
          {!connected && !configured && status && (
            <p className="dash-connect-card__sub" style={{ marginTop: 0 }}>{statusLine}</p>
          )}
          {buttons}
        </div>
      </div>
    );
  }

  return (
    <section className="settings-card" style={{ marginBottom: 24 }}>
      <h2 className="settings-card__title">Gmail for campaigns</h2>
      <p className="settings-card__sub">
        Mailbox ReachCT creates campaign drafts in. Separate from sign-in — it can be a different Google account.
      </p>
      {noticeEl}
      <p className="settings-card__meta" style={{ marginTop: 0, marginBottom: 12 }}>{statusLine}</p>
      {buttons}
    </section>
  );
}
