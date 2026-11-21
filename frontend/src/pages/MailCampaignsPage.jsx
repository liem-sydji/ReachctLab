import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { API } from "../styles.js";
import { MailIcon } from "../components/icons.jsx";
import DashboardLeftPanel from "../components/DashboardLeftPanel.jsx";
import { PageTransition } from "../components/ui/index.js";
import GmailConnect from "../components/GmailConnect.jsx";
import CampaignWizard from "../components/CampaignWizard.jsx";

const STATUS_LABEL = {
  creating: "Creating drafts…",
  drafted:  "Drafts created",
  partial:  "Partly created",
  failed:   "Failed",
  stalled:  "Interrupted",
};

function statusMeta(status) {
  const raw = String(status || "").toLowerCase();
  return { label: STATUS_LABEL[raw] || "Draft", cls: "draft", problem: raw === "failed" || raw === "partial" || raw === "stalled" };
}

const draftsUrl = (email) =>
  `https://mail.google.com/mail/${email ? `u/${encodeURIComponent(email)}/` : ""}#drafts`;

const SKIP_REASON = { no_email: "no email", duplicate_email: "duplicate address" };

function CampaignDetails({ campaignId, token }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    fetch(`${API}/api/campaigns/${campaignId}/drafts`, { headers:{Authorization:`Bearer ${token}`} })
      .then(r => r.json()).then(d => setRows(Array.isArray(d) ? d : [])).catch(() => setRows([]));
  }, [campaignId]);
  if (!rows) return <div style={{ fontSize:12, color:"#888" }}>Loading…</div>;
  const issues = rows.filter(r => r.status !== "created");
  if (!issues.length) return <div style={{ fontSize:12, color:"#888" }}>All {rows.length} drafts were created.</div>;
  return (
    <div style={{ fontSize:12, color:"#888", maxHeight:140, overflowY:"auto", lineHeight:1.6 }}>
      {issues.map(r => (
        <div key={r.id}>
          {r.status === "skipped" ? "Skipped" : r.status === "failed" ? "Failed" : "Pending"}
          {" · "}{r.company_name || r.to_email || `row ${r.contact_entry_id}`}
          {" — "}{SKIP_REASON[r.error] || r.error || r.status}
        </div>
      ))}
    </div>
  );
}

export default function MailCampaignsPage() {
  const { user, token } = useAuth();
  const navigate        = useNavigate();
  const [campaigns, setCampaigns] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [gmail,     setGmail]     = useState(null);
  const [wizard,    setWizard]    = useState(false);
  const [openId,    setOpenId]    = useState(null);

  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    loadCampaigns();
  }, [token]);

  const loadCampaigns = async () => {
    try {
      const res  = await fetch(`${API}/api/campaigns`, { headers:{Authorization:`Bearer ${token}`} });
      const data = await res.json();
      setCampaigns(Array.isArray(data) ? data : []);
    } catch {}
    setLoading(false);
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this campaign record?")) return;
    await fetch(`${API}/api/campaigns/${id}`, { method:"DELETE", headers:{Authorization:`Bearer ${token}`} });
    setCampaigns(prev => prev.filter(c => c.id !== id));
  };

  const handleNav = (p) => {
    if (p === "/")                navigate("/");
    else if (p === "databases")   navigate("/dashboard");
    else if (p === "templates")   navigate("/templates");
    else if (p === "settings")    navigate("/settings");
  };

  if (loading) return (
    <div style={{ display:"flex", minHeight:"100vh", background:"var(--bg-night)" }}>
      <DashboardLeftPanel user={user} activePage="campaigns" onNav={handleNav}/>
      <div style={{ flex:1, display:"flex", alignItems:"center", justifyContent:"center" }}>
        <div style={{ width:32, height:32, borderRadius:"50%", border:"3px solid rgba(246,235,217,0.2)",
          borderTopColor:"var(--coral)", animation:"spin 0.8s linear infinite" }} />
      </div>
    </div>
  );

  return (
    <PageTransition>
      <div style={{ display:"flex", minHeight:"100vh", background:"var(--bg-night)" }}>
        <DashboardLeftPanel user={user} activePage="campaigns" onNav={handleNav} />

        <main style={{ flex:1, padding:"36px 40px", overflowY:"auto" }}>
          <div style={{ marginBottom:24 }}>
            <h1 style={{ fontFamily:"var(--font-display)", fontSize:26, fontWeight:800,
              color:"var(--cream)", letterSpacing:"-0.5px", margin:0 }}>Mail Campaigns</h1>
            <p style={{ color:"#444", fontSize:13, marginTop:4 }}>
              Turn a company database into Gmail drafts — you review and send from Gmail
            </p>
          </div>

          <GmailConnect token={token} returnTo="campaigns" onStatus={setGmail}
            layout={gmail?.connected ? "settings" : "campaigns"} />

          {gmail?.connected && !wizard && (
            <div style={{ marginBottom:24 }}>
              <button type="button" className="btn-primary" onClick={() => setWizard(true)}>New campaign</button>
            </div>
          )}
          {gmail?.connected && wizard && (
            <CampaignWizard token={token} gmailEmail={gmail.gmail_email}
              onClose={() => { setWizard(false); loadCampaigns(); }}
              onFinished={loadCampaigns} />
          )}

          {campaigns.length > 0 && (
            <>
              <h2 style={{ fontFamily:"var(--font-display)", fontSize:16, fontWeight:700,
                color:"var(--cream)", margin:"24px 0 12px" }}>Campaigns</h2>
              <div className="dash-db-grid">
                {campaigns.map((c) => {
                  const status = statusMeta(c.status);
                  return (
                    <div key={c.id} className="dash-db-card" style={{ cursor:"default" }}>
                      <div>
                        <div className="dash-db-card__meta">
                          <span className={`dash-db-card__kind dash-db-card__kind--${status.cls}`}>
                            <MailIcon size={16} />
                            {status.label}
                          </span>
                          <span className="dash-db-card__role">
                            {c.mode
                              ? `${c.draft_count}/${c.contact_count} draft${c.contact_count === 1 ? "" : "s"}`
                              : `${c.contact_count} contact${c.contact_count === 1 ? "" : "s"}`}
                          </span>
                        </div>
                        <h3 className="dash-db-card__title">{c.name}</h3>
                        {c.subject ? (
                          <p className="dash-db-card__subject">{c.subject}</p>
                        ) : null}
                        {c.source_database_name ? (
                          <p className="dash-db-card__subject">From {c.source_database_name}</p>
                        ) : null}
                        {c.failed_count > 0 || c.skipped_count > 0 ? (
                          <p className="dash-db-card__subject" style={{ color: status.problem ? "var(--coral)" : undefined }}>
                            {c.failed_count > 0 && `${c.failed_count} failed`}
                            {c.failed_count > 0 && c.skipped_count > 0 && " · "}
                            {c.skipped_count > 0 && `${c.skipped_count} skipped`}
                          </p>
                        ) : null}
                        {openId === c.id && c.mode ? <CampaignDetails campaignId={c.id} token={token} /> : null}
                      </div>
                      <div className="dash-db-card__footer">
                        <span className="dash-db-card__date">
                          {new Date(c.created_at).toLocaleDateString()}
                        </span>
                        <div className="dash-db-card__actions">
                          {c.mode && c.gmail_email && c.draft_count > 0 && (
                            <a className="dash-db-card__delete" style={{ textDecoration:"none" }}
                              href={draftsUrl(c.gmail_email)} target="_blank" rel="noreferrer">Gmail drafts</a>
                          )}
                          {c.mode && (
                            <button type="button" className="dash-db-card__delete"
                              onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                              {openId === c.id ? "Hide" : "Details"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="dash-db-card__delete"
                            onClick={() => handleDelete(c.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </main>

        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </PageTransition>
  );
}
