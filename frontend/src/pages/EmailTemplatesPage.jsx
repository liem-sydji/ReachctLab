import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { API } from "../styles.js";
import DashboardLeftPanel from "../components/DashboardLeftPanel.jsx";
import { PageTransition } from "../components/ui/index.js";

// ─── Quill Editor ─────────────────────────────────────────────────────────────
function RichEditor({ value, onChange, height = 300 }) {
  const containerRef = useRef(null);
  const quillRef     = useRef(null);
  const onChangeRef  = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (quillRef.current) return;

    const initQuill = () => {
      import("quill").then(({ default: Quill }) => {
        if (quillRef.current) return;
        quillRef.current = new Quill(containerRef.current, {
          theme: "snow",
          modules: {
            toolbar: [
              [{ header: [1,2,3,false] }],
              ["bold","italic","underline","strike"],
              [{ color:[] },{ background:[] }],
              [{ list:"ordered" },{ list:"bullet" }],
              [{ align:[] }],
              ["link","image"],
              ["clean"],
            ],
          },
          placeholder: "Write your email here…",
        });
        if (value) quillRef.current.root.innerHTML = value;
        quillRef.current.on("text-change", () => {
          onChangeRef.current(quillRef.current.root.innerHTML);
        });
      });
    };

    if (!document.getElementById("quill-css")) {
      const link = document.createElement("link");
      link.id    = "quill-css";
      link.rel   = "stylesheet";
      link.href  = "https://cdnjs.cloudflare.com/ajax/libs/quill/1.3.7/quill.snow.min.css";
      link.onload = initQuill;
      document.head.appendChild(link);
    } else {
      initQuill();
    }
  }, []);

  useEffect(() => {
    if (quillRef.current && value !== quillRef.current.root.innerHTML) {
      quillRef.current.root.innerHTML = value || "";
    }
  }, [value]);

  return (
    <div style={{ border:"1.5px solid var(--sand)", borderRadius:10, overflow:"hidden", background:"var(--cream-light)" }}>
      <div ref={containerRef} style={{ height, fontFamily:"var(--font-body)", fontSize:14, color:"var(--ink)" }} />
      <style>{`
        .ql-container { font-family: var(--font-body) !important; color: #111 !important; }
        .ql-editor { color: #111 !important; }
        .ql-editor.ql-blank::before { color: #bbb !important; }
        .ql-container.ql-snow { border: none !important; }
        .ql-toolbar.ql-snow { border: none !important; border-bottom: 1px solid #eee !important; background: #fafafa; }
      `}</style>
    </div>
  );
}

// ─── Template Editor Modal ────────────────────────────────────────────────────
function TemplateModal({ template, onClose, onSave }) {
  const [name,    setName]    = useState(template?.name    || "");
  const [subject, setSubject] = useState(template?.subject || "");
  const [body,    setBody]    = useState(template?.body    || "");
  const [loading, setLoading] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) return;
    setLoading(true);
    await onSave({ name: name.trim(), subject, body });
    setLoading(false);
  };

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:1000,
      display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}
      onClick={onClose}>
      <div style={{ background:"var(--cream-light)", borderRadius:16, padding:32, width:"100%", maxWidth:700,
        maxHeight:"90vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.15)" }}
        onClick={e=>e.stopPropagation()}>
        <h2 style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:800,
          color:"var(--ink)", margin:"0 0 20px" }}>
          {template ? "Edit Template" : "New Template"}
        </h2>
        <div style={{ marginBottom:14 }}>
          <label style={labelStyle}>Template Name</label>
          <input value={name} onChange={e=>setName(e.target.value)}
            placeholder="e.g. Spanish Warm Outreach"
            style={inputStyle} autoFocus />
        </div>
        <div style={{ marginBottom:14 }}>
          <label style={labelStyle}>Subject Line</label>
          <input value={subject} onChange={e=>setSubject(e.target.value)}
            placeholder="e.g. Oportunidad de prácticas para tu empresa"
            style={inputStyle} />
        </div>
        <div style={{ marginBottom:20 }}>
          <label style={labelStyle}>Email Body</label>
          <RichEditor value={body} onChange={setBody} height={300} />
        </div>
        <div style={{ display:"flex", justifyContent:"flex-end", gap:10 }}>
          <button onClick={onClose} style={cancelBtnStyle}>Cancel</button>
          <button onClick={handleSave} disabled={!name.trim()||loading}
            style={{ ...primaryBtnStyle, opacity:name.trim()?1:0.5 }}>
            {loading?"Saving…":"Save Template"}
          </button>
        </div>
      </div>
    </div>
  );
}

const labelStyle = {
  display:"block", fontSize:11, fontWeight:600, color:"#999",
  letterSpacing:"0.07em", textTransform:"uppercase", marginBottom:6,
  fontFamily:"var(--font-body)",
};
const inputStyle = {
  width:"100%", padding:"10px 14px", border:"1.5px solid var(--sand)",
  borderRadius:10, fontSize:14, fontFamily:"var(--font-body)",
  color:"var(--ink)", background:"var(--cream-light)", outline:"none", boxSizing:"border-box",
};
const primaryBtnStyle = {
  background:"var(--coral)", border:"none", borderRadius:8, padding:"9px 20px",
  color:"var(--cream)", fontSize:13, fontWeight:600, cursor:"pointer",
  fontFamily:"var(--font-body)",
};
const cancelBtnStyle = {
  background:"none", border:"1.5px solid var(--sand)", borderRadius:8,
  padding:"9px 18px", color:"#666", fontSize:13, cursor:"pointer",
  fontFamily:"var(--font-body)",
};

// ─── Email Templates Page ─────────────────────────────────────────────────────
export default function EmailTemplatesPage() {
  const { user, token }           = useAuth();
  const navigate                  = useNavigate();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [modal, setModal]         = useState(null); // null | "create" | template object
  const [search, setSearch]       = useState("");

  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    fetchTemplates();
  }, [token]);

  const fetchTemplates = async () => {
    try {
      const res  = await fetch(`${API}/api/templates`, { headers:{Authorization:`Bearer ${token}`} });
      const data = await res.json();
      setTemplates(Array.isArray(data)?data:[]);
    } catch {}
    setLoading(false);
  };

  const handleSave = async ({ name, subject, body }) => {
    try {
      if (modal?.id) {
        // Edit existing
        const res = await fetch(`${API}/api/templates/${modal.id}`, {
          method:"PATCH",
          headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
          body:JSON.stringify({name,subject,body}),
        });
        const updated = await res.json();
        setTemplates(prev => prev.map(t => t.id===modal.id ? updated : t));
      } else {
        // Create new
        const res = await fetch(`${API}/api/templates`, {
          method:"POST",
          headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
          body:JSON.stringify({name,subject,body}),
        });
        const created = await res.json();
        setTemplates(prev => [created, ...prev]);
      }
      setModal(null);
    } catch { alert("Failed to save template"); }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this template?")) return;
    await fetch(`${API}/api/templates/${id}`, {
      method:"DELETE", headers:{Authorization:`Bearer ${token}`},
    });
    setTemplates(prev => prev.filter(t => t.id !== id));
  };

  const filtered = templates.filter(t =>
    t.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleNav = (p) => {
    if (p === "/") navigate("/");
    else if (p === "databases") navigate("/dashboard");
    else if (p === "campaigns") navigate("/campaigns");
    else if (p === "settings") navigate("/settings");
  };

  return (

    <PageTransition>
    <div style={{ display:"flex", minHeight:"100vh", background:"var(--bg-night)" }}>
      <DashboardLeftPanel user={user} activePage="templates" onNav={handleNav} />

      <main style={{ flex:1, padding:"36px 40px", overflowY:"auto" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:24 }}>
          <div>
            <h1 style={{ fontFamily:"var(--font-display)", fontSize:26, fontWeight:800,
              color:"var(--cream)", letterSpacing:"-0.5px", margin:0 }}>Email Templates</h1>
            <p style={{ color:"#444", fontSize:13, marginTop:4 }}>
              {templates.length} template{templates.length!==1?"s":""}
            </p>
          </div>
          <div style={{ display:"flex", gap:12, alignItems:"center" }}>
            <div style={{ position:"relative" }}>
              <input value={search} onChange={e=>setSearch(e.target.value)}
                placeholder="Search templates…"
                style={{ padding:"9px 16px 9px 36px", border:"1px solid rgba(246,235,217,0.14)", borderRadius:10,
                  background:"var(--ink-soft)", color:"var(--cream)", fontSize:13, outline:"none",
                  fontFamily:"var(--font-body)", width:200 }}
                onFocus={e=>e.target.style.borderColor="var(--coral)"}
                onBlur={e=>e.target.style.borderColor="rgba(246,235,217,0.14)"} />
              <span style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)",
                color:"#555", fontSize:14 }}>🔍</span>
            </div>
          </div>
        </div>

        {loading ? (
          <div style={{ display:"flex", justifyContent:"center", paddingTop:80 }}>
            <div style={{ width:32, height:32, borderRadius:"50%", border:"3px solid rgba(246,235,217,0.2)",
              borderTopColor:"var(--coral)", animation:"spin 0.8s linear infinite" }} />
          </div>
        ) : (
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(240px,1fr))", gap:14 }}>
            {/* Create card */}
            <div onClick={()=>setModal("create")} style={{ border:"1.5px dashed rgba(246,235,217,0.22)",
              borderRadius:12, padding:"24px 20px", cursor:"pointer",
              display:"flex", flexDirection:"column", alignItems:"center",
              justifyContent:"center", gap:10, minHeight:160, transition:"all 0.2s" }}
              onMouseEnter={e=>{ e.currentTarget.style.borderColor="var(--coral)"; e.currentTarget.style.background="rgba(238,104,94,0.04)"; }}
              onMouseLeave={e=>{ e.currentTarget.style.borderColor="rgba(246,235,217,0.14)"; e.currentTarget.style.background="none"; }}>
              <div style={{ width:34, height:34, borderRadius:"50%", background:"rgba(238,104,94,0.1)",
                border:"1px solid rgba(238,104,94,0.2)", display:"flex", alignItems:"center",
                justifyContent:"center", fontSize:20, color:"var(--coral)" }}>+</div>
              <span style={{ fontSize:12, fontWeight:600, color:"#555", fontFamily:"var(--font-body)" }}>
                Create Template</span>
            </div>

            {/* Template cards */}
            {filtered.map(t => (
              <div key={t.id} style={{ background:"var(--ink)", border:"1px solid rgba(246,235,217,0.08)",
                borderRadius:12, padding:20, transition:"all 0.2s",
                display:"flex", flexDirection:"column", justifyContent:"space-between", minHeight:160 }}
                onMouseEnter={e=>e.currentTarget.style.borderColor="rgba(246,235,217,0.14)"}
                onMouseLeave={e=>e.currentTarget.style.borderColor="#1e1e1e"}>
                <div>
                  <div style={{ fontFamily:"var(--font-display)", fontSize:15, fontWeight:700,
                    color:"var(--cream)", marginBottom:6, letterSpacing:"-0.3px" }}>{t.name}</div>
                  {t.subject && (
                    <div style={{ fontSize:12, color:"#555", overflow:"hidden",
                      textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{t.subject}</div>
                  )}
                  {t.body && (
                    <div style={{ fontSize:11, color:"#444", marginTop:6,
                      overflow:"hidden", display:"-webkit-box",
                      WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}
                      dangerouslySetInnerHTML={{ __html: t.body.replace(/<[^>]*>/g,"").slice(0,80)+"…" }} />
                  )}
                </div>
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginTop:14 }}>
                  <span style={{ fontSize:11, color:"#444" }}>
                    {new Date(t.created_at).toLocaleDateString()}
                  </span>
                  <div style={{ display:"flex", gap:10 }}>
                    <button onClick={()=>setModal(t)} style={{ background:"none", border:"none",
                      color:"#666", fontSize:12, cursor:"pointer", fontFamily:"var(--font-body)" }}
                      onMouseEnter={e=>e.target.style.color="#fff"} onMouseLeave={e=>e.target.style.color="#666"}>
                      Edit
                    </button>
                    <button onClick={()=>handleDelete(t.id)} style={{ background:"none", border:"none",
                      color:"#444", fontSize:12, cursor:"pointer", fontFamily:"var(--font-body)" }}
                      onMouseEnter={e=>e.target.style.color="var(--coral)"} onMouseLeave={e=>e.target.style.color="#444"}>
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {filtered.length===0 && search && (
              <div style={{ gridColumn:"1/-1", textAlign:"center", color:"#444",
                fontSize:14, padding:"40px 0", fontStyle:"italic" }}>
                No templates matching "{search}"
              </div>
            )}
          </div>
        )}
      </main>

      {modal && (
        <TemplateModal
          template={modal==="create" ? null : modal}
          onClose={()=>setModal(null)}
          onSave={handleSave}
        />
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  

    </PageTransition>

  );
}
