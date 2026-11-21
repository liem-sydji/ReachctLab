import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { API } from "../styles.js";
import DashboardLeftPanel from "../components/DashboardLeftPanel.jsx";
import { PageTransition } from "../components/ui/index.js";
import { SettingsIcon } from "../components/icons.jsx";
import GmailConnect from "../components/GmailConnect.jsx";

function mcpSnippet(apiUrl, apiKey) {
  const key = apiKey || "YOUR_REACHCT_API_KEY";
  return JSON.stringify({
    mcpServers: {
      reachct: {
        command: "python",
        args: ["-m", "reachct_mcp"],
        env: {
          REACHCT_API_URL: apiUrl,
          REACHCT_API_KEY: key,
        },
      },
    },
  }, null, 2);
}

export default function SettingsPage() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const [meta, setMeta] = useState(null);
  const [plaintext, setPlaintext] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    loadMeta();
  }, [token]);

  const authHeaders = () => ({ Authorization: `Bearer ${token}` });

  const loadMeta = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/auth/api-key`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Failed to load API key");
      const data = await res.json();
      setMeta(data);
      if (!data.has_key) {
        const mint = await fetch(`${API}/api/auth/api-key`, {
          method: "POST",
          headers: authHeaders(),
        });
        const minted = await mint.json();
        setMeta(minted);
        if (minted.api_key) setPlaintext(minted.api_key);
      }
    } catch (e) {
      setError(e.message || "Failed to load settings");
    } finally {
      setLoading(false);
    }
  };

  const regenerate = async () => {
    if (!confirm("Regenerate API key? Existing MCP configs will stop working until updated.")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/auth/api-key/regenerate`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Failed to regenerate key");
      const data = await res.json();
      setMeta(data);
      setPlaintext(data.api_key || "");
    } catch (e) {
      setError(e.message || "Regenerate failed");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (label, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setError("Clipboard copy failed");
    }
  };

  const handleNav = (p) => {
    if (p === "/") navigate("/");
    else if (p === "databases") navigate("/dashboard");
    else if (p === "campaigns") navigate("/campaigns");
    else if (p === "templates") navigate("/templates");
    else if (p === "settings") navigate("/settings");
  };

  const displayKey = plaintext || (meta?.prefix ? `${meta.prefix}${"•".repeat(20)}` : "—");
  const snippet = mcpSnippet(API, plaintext || undefined);

  return (
    <PageTransition>
      <div style={{ display: "flex", minHeight: "100vh", background: "var(--bg-night)" }}>
        <DashboardLeftPanel user={user} activePage="settings" onNav={handleNav} />

        <main style={{ flex: 1, padding: "36px 40px", overflowY: "auto", maxWidth: 860 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
            <SettingsIcon size={36} />
            <h1 style={{
              fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 800,
              color: "var(--cream)", letterSpacing: "-0.5px", margin: 0,
            }}>Settings</h1>
          </div>
          <p style={{ color: "#666", fontSize: 13, marginTop: 0, marginBottom: 28, fontFamily: "var(--font-body)" }}>
            API key for MCP clients (Claude Desktop, ChatGPT, Cursor) and the Gmail mailbox for campaigns.
          </p>

          {error && (
            <div style={{
              background: "rgba(238,104,94,0.12)", border: "var(--border-chunky)",
              borderRadius: 12, padding: "10px 14px", color: "var(--coral)", fontSize: 13,
              marginBottom: 16, fontFamily: "var(--font-body)",
            }}>{error}</div>
          )}

          {loading ? (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 60 }}>
              <div style={{
                width: 32, height: 32, borderRadius: "50%", border: "3px solid rgba(246,235,217,0.2)",
                borderTopColor: "var(--coral)", animation: "spin 0.8s linear infinite",
              }} />
            </div>
          ) : (
            <>
              <section className="settings-card" style={{ marginBottom: 24 }}>
                <h2 className="settings-card__title">API key</h2>
                <p className="settings-card__sub">
                  Stored hashed server-side. Plaintext is shown only when minted or regenerated — copy it now.
                </p>

                <div className="settings-card__key-row">
                  <code className={`settings-card__key${plaintext ? " is-plain" : ""}`}>{displayKey}</code>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!plaintext}
                    onClick={() => copyText("key", plaintext)}
                  >{copied === "key" ? "Copied" : "Copy"}</button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={regenerate}
                  >{busy ? "…" : "Regenerate"}</button>
                </div>

                {meta?.created_at && (
                  <p className="settings-card__meta">
                    Created {new Date(meta.created_at).toLocaleString()}
                    {meta.last_used_at ? ` · Last used ${new Date(meta.last_used_at).toLocaleString()}` : ""}
                  </p>
                )}
                {!plaintext && meta?.has_key && (
                  <p className="settings-card__hint">
                    Full key is hidden. Regenerate to get a new plaintext key.
                  </p>
                )}
              </section>

              <GmailConnect token={token} layout="settings" returnTo="settings" />

              <section className="settings-card" style={{ marginBottom: 24 }}>
                <h2 className="settings-card__title">MCP setup</h2>
                <p className="settings-card__sub">
                  Paste into Claude Desktop <code>claude_desktop_config.json</code>
                  {" "}or any MCP client. Install with{" "}
                  <code>pip install -e packages/reachct-mcp</code>.
                </p>
                <pre className="settings-card__pre">{snippet}</pre>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ marginTop: 12 }}
                  onClick={() => copyText("snippet", snippet)}
                >{copied === "snippet" ? "Copied" : "Copy snippet"}</button>
              </section>

              <button
                type="button"
                className="btn-secondary"
                onClick={() => { logout(); navigate("/login"); }}
              >Sign out</button>
            </>
          )}
        </main>

        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </PageTransition>
  );
}
