import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { API } from "../styles.js";
import { MailIcon } from "../components/icons.jsx";
import DashboardLeftPanel from "../components/DashboardLeftPanel.jsx";
import { PageTransition } from "../components/ui/index.js";

function statusMeta(status) {
  const raw = String(status || "draft").toLowerCase();
  if (raw.includes("sent")) return { label: "Sent", cls: "sent" };
  if (raw.includes("schedul")) return { label: "Scheduled", cls: "scheduled" };
  return { label: "Draft", cls: "draft" };
}

function ConnectGmailCard() {
  return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", flex:1, padding:40 }}>
      <div className="dash-connect-card">
        <div className="dash-connect-card__mark" aria-hidden="true">
          <MailIcon size={64} />
        </div>
        <h2 className="dash-connect-card__title">Connect Gmail</h2>
        <p className="dash-connect-card__sub">
          Gmail draft campaigns are coming soon. You will connect a Gmail account and
          ReachCT will create drafts from your company databases.
        </p>
        <button
          type="button"
          className="btn-primary"
          disabled
          style={{ width:"100%", padding:"12px 0", opacity:0.5, cursor:"not-allowed" }}
        >
          Connect Gmail — coming soon
        </button>
      </div>
    </div>
  );
}

export default function MailCampaignsPage() {
  const { user, token } = useAuth();
  const navigate        = useNavigate();
  const [campaigns, setCampaigns] = useState([]);
  const [loading,   setLoading]   = useState(true);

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
              Gmail draft campaigns — coming soon
            </p>
          </div>

          <ConnectGmailCard />

          {campaigns.length > 0 && (
            <>
              <h2 style={{ fontFamily:"var(--font-display)", fontSize:16, fontWeight:700,
                color:"var(--cream)", margin:"24px 0 12px" }}>Past campaign records</h2>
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
                            {c.contact_count} contact{c.contact_count === 1 ? "" : "s"}
                          </span>
                        </div>
                        <h3 className="dash-db-card__title">{c.name}</h3>
                        {c.subject ? (
                          <p className="dash-db-card__subject">{c.subject}</p>
                        ) : null}
                      </div>
                      <div className="dash-db-card__footer">
                        <span className="dash-db-card__date">
                          {new Date(c.created_at).toLocaleDateString()}
                        </span>
                        <div className="dash-db-card__actions">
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
