import { useState, useEffect, useRef } from "react";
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

// ─── Shared styles ────────────────────────────────────────────────────────────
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

// ─── Connect Card ─────────────────────────────────────────────────────────────
function ConnectCard({ onConnected, token }) {
  const [apiKey,  setApiKey]  = useState("");
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");

  const handleConnect = async () => {
    if (!apiKey.trim()) return;
    setLoading(true); setError("");
    try {
      const res = await fetch(`${API}/api/mailrelay/connect`, {
        method:"POST",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({api_key: apiKey.trim()}),
      });
      if (!res.ok) { const e=await res.json(); throw new Error(e.detail||"Connection failed"); }
      onConnected();
    } catch(e) { setError(e.message); }
    setLoading(false);
  };

  return (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", flex:1, padding:40 }}>
      <div className="dash-connect-card">
        <div className="dash-connect-card__mark" aria-hidden="true">
          <MailIcon size={64} />
        </div>
        <h2 className="dash-connect-card__title">Link Mailrelay Account</h2>
        <p className="dash-connect-card__sub">
          Connect your Mailrelay account to create email campaigns from your ReachCT contacts.
          Find your API key in <strong>Mailrelay → Settings → API Keys</strong>.
        </p>
        <input value={apiKey} onChange={e=>setApiKey(e.target.value)}
          placeholder="Paste your Mailrelay API key" type="password"
          style={{ ...inputStyle, marginBottom:16 }}
          onFocus={e=>e.target.style.borderColor="var(--coral)"}
          onBlur={e=>e.target.style.borderColor="#e8e8e8"}
          onKeyDown={e=>e.key==="Enter"&&handleConnect()} />
        {error && <div style={{ fontSize:13, color:"var(--coral)", marginBottom:12 }}>{error}</div>}
        <button
          type="button"
          className="btn-primary"
          onClick={handleConnect}
          disabled={!apiKey.trim()||loading}
          style={{ width:"100%", padding:"12px 0", opacity:apiKey.trim()?1:0.5 }}
        >
          {loading?"Connecting…":"Connect Mailrelay"}
        </button>
      </div>
    </div>
  );
}

// ─── Quill Editor ─────────────────────────────────────────────────────────────
function RichEditor({ value, onChange, height=280 }) {
  const containerRef = useRef(null);
  const quillRef     = useRef(null);
  const onChangeRef  = useRef(onChange);
  onChangeRef.current = onChange;
  const initialValue = useRef(value);

  useEffect(() => {
    if (quillRef.current) return;

    // Load CSS first, then init Quill
    const loadQuill = () => {
      import("quill").then(({ default: Quill }) => {
        if (quillRef.current) return;
        quillRef.current = new Quill(containerRef.current, {
          theme:"snow",
          modules:{ toolbar:[
            [{header:[1,2,3,false]}],
            ["bold","italic","underline","strike"],
            [{color:[]},{background:[]}],
            [{list:"ordered"},{list:"bullet"}],
            [{align:[]}],
            ["link","image"],
            ["clean"],
          ]},
          placeholder:"Write your email here, paste content, or use ReachAI below…",
        });
        if (initialValue.current) {
          quillRef.current.root.innerHTML = initialValue.current;
        }
        quillRef.current.on("text-change", () => {
          onChangeRef.current(quillRef.current.root.innerHTML);
        });
      });
    };

    if (!document.getElementById("quill-css")) {
      const link = document.createElement("link");
      link.id  = "quill-css";
      link.rel = "stylesheet";
      link.href = "https://cdnjs.cloudflare.com/ajax/libs/quill/1.3.7/quill.snow.min.css";
      link.onload = loadQuill;
      document.head.appendChild(link);
    } else {
      loadQuill();
    }
  }, []);

  // Sync external value changes (e.g. AI append)
  useEffect(() => {
    if (quillRef.current) {
      const current = quillRef.current.root.innerHTML;
      if (value !== current) {
        quillRef.current.root.innerHTML = value || "";
        // Move cursor to end
        const len = quillRef.current.getLength();
        quillRef.current.setSelection(len, 0);
      }
    }
  }, [value]);

  return (
    <div style={{ border:"1.5px solid var(--sand)", borderRadius:10, overflow:"hidden",
      background:"var(--cream-light)" }}>
      <div ref={containerRef} style={{ height, fontFamily:"var(--font-body)",
        fontSize:14, color:"var(--ink)", background:"var(--cream-light)" }} />
      <style>{`
        .ql-container { font-family: var(--font-body) !important; color: #111 !important; }
        .ql-editor { color: #111 !important; min-height: ${height}px; }
        .ql-editor.ql-blank::before { color: #bbb !important; }
        .ql-toolbar { border-bottom: 1px solid #eee !important; background: #fafafa; }
        .ql-container.ql-snow { border: none !important; }
        .ql-toolbar.ql-snow { border: none !important; border-bottom: 1px solid #eee !important; }
      `}</style>
    </div>
  );
}

// ─── Step 1 — Name + Groups ───────────────────────────────────────────────────
function Step1({ groups, setGroups, token, onNext, onClose }) {
  const [databases,    setDatabases]    = useState([]);
  const [selectedDb,   setSelectedDb]   = useState(null);
  const [entries,      setEntries]      = useState([]);
  const [newGroupName, setNewGroupName] = useState("");
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API}/api/databases`, { headers:{Authorization:`Bearer ${token}`} })
      .then(r=>r.json())
      .then(async dbs => {
        if (!Array.isArray(dbs)) return;
        const withCounts = await Promise.all(dbs.map(async db => {
          try {
            const res  = await fetch(`${API}/api/databases/${db.id}/entries`, { headers:{Authorization:`Bearer ${token}`} });
            const rows = await res.json();
            const real = Array.isArray(rows) ? rows.filter(e=>Object.values(e.data||{}).some(v=>v&&String(v).trim())) : [];
            return { ...db, rowCount: real.length };
          } catch { return { ...db, rowCount:0 }; }
        }));
        setDatabases(withCounts);
      }).catch(()=>{});
  }, []);

  const loadEntries = async (dbId) => {
    setSelectedDb(dbId);
    const res  = await fetch(`${API}/api/databases/${dbId}/entries`, { headers:{Authorization:`Bearer ${token}`} });
    const data = await res.json();
    const real = Array.isArray(data) ? data.filter(e=>Object.values(e.data||{}).some(v=>v&&String(v).trim())) : [];
    setEntries(real);
  };

  const addGroup = () => {
    if (!newGroupName.trim()) return;
    setGroups(prev => [...prev, { name: newGroupName.trim(), emails: new Set() }]);
    setNewGroupName(""); setShowAddGroup(false);
  };

  const addEmailToGroup = (groupIdx, email) => {
    setGroups(prev => prev.map((g, i) => i===groupIdx
      ? { ...g, emails: new Set([...g.emails, email]) }
      : g
    ));
  };

  const removeEmailFromGroup = (groupIdx, email) => {
    setGroups(prev => prev.map((g, i) => i===groupIdx
      ? { ...g, emails: new Set([...g.emails].filter(e=>e!==email)) }
      : g
    ));
  };

  const addAllEmails = (groupIdx) => {
    const emails = entries.filter(e=>e.data?.email?.includes("@")).map(e=>e.data.email);
    setGroups(prev => prev.map((g, i) => i===groupIdx
      ? { ...g, emails: new Set([...g.emails, ...emails]) }
      : g
    ));
  };

  const totalEmails = groups.reduce((sum, g) => sum + g.emails.size, 0);

  const handleNext = () => {
    if (groups.length === 0) { setError("Add at least one group."); return; }
    if (totalEmails === 0) { setError("Add at least one email to a group."); return; }
    onNext();
  };

  return (
    <>
      <h2 style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:800,
        color:"var(--ink)", margin:"0 0 20px" }}>Create Contact Groups</h2>

      {/* Groups */}
      <div style={{ marginBottom:16 }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
          <label style={labelStyle}>Contact Groups ({totalEmails} emails total)</label>
          <button onClick={()=>setShowAddGroup(true)} style={{
            background:"none", border:"1px solid var(--coral)", borderRadius:6,
            padding:"4px 12px", fontSize:12, color:"var(--coral)", cursor:"pointer",
            fontFamily:"var(--font-body)" }}>+ New Group</button>
        </div>

        {showAddGroup && (
          <div style={{ display:"flex", gap:8, marginBottom:12 }}>
            <input autoFocus value={newGroupName} onChange={e=>setNewGroupName(e.target.value)}
              placeholder="Group name e.g. Real Estate Valencia"
              style={{ ...inputStyle, flex:1 }}
              onKeyDown={e=>{ if(e.key==="Enter") addGroup(); if(e.key==="Escape") setShowAddGroup(false); }} />
            <button onClick={addGroup} style={{ ...primaryBtnStyle, padding:"10px 16px" }}>Add</button>
            <button onClick={()=>setShowAddGroup(false)} style={cancelBtnStyle}>Cancel</button>
          </div>
        )}

        {groups.length === 0 && (
          <div style={{ border:"1.5px dashed #eee", borderRadius:10, padding:"20px",
            textAlign:"center", color:"#bbb", fontSize:13 }}>
            No groups yet — create a group to add contacts
          </div>
        )}

        {groups.map((group, gi) => (
          <div key={gi} style={{ border:"1px solid var(--sand)", borderRadius:12, marginBottom:12, overflow:"hidden" }}>
            <div style={{ background:"#f8f8f8", padding:"10px 16px", display:"flex",
              alignItems:"center", justifyContent:"space-between" }}>
              <span style={{ fontWeight:600, color:"var(--ink)", fontSize:14 }}>
                {group.name} <span style={{ color:"#999", fontWeight:400, fontSize:12 }}>({group.emails.size} emails)</span>
              </span>
              <button onClick={()=>setGroups(prev=>prev.filter((_,i)=>i!==gi))} style={{
                background:"none", border:"none", color:"#ccc", cursor:"pointer", fontSize:16 }}
                onMouseEnter={e=>e.target.style.color="var(--coral)"}
                onMouseLeave={e=>e.target.style.color="#ccc"}>×</button>
            </div>

            {/* Select database to add from */}
            <div style={{ padding:"12px 16px" }}>
              <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:10 }}>
                {databases.map(db => (
                  <button key={db.id} onClick={()=>loadEntries(db.id)} style={{
                    background: selectedDb===db.id ? "rgba(238,104,94,0.08)" : "#fff",
                    border: selectedDb===db.id ? "1.5px solid var(--coral)" : "1px solid var(--sand)",
                    borderRadius:8, padding:"5px 12px", fontSize:12, cursor:"pointer",
                    color: selectedDb===db.id ? "var(--coral)" : "#666",
                    fontFamily:"var(--font-body)" }}>
                    {db.name}
                  </button>
                ))}
              </div>

              {selectedDb && entries.length > 0 && (
                <div>
                  <div style={{ display:"flex", justifyContent:"flex-end", marginBottom:6 }}>
                    <button onClick={()=>addAllEmails(gi)} style={{
                      fontSize:11, color:"var(--coral)", background:"none", border:"none",
                      cursor:"pointer", fontFamily:"var(--font-body)" }}>
                      Add all with email
                    </button>
                  </div>
                  <div style={{ maxHeight:150, overflowY:"auto", border:"1px solid #f0f0f0", borderRadius:8 }}>
                    {entries.filter(e=>e.data?.email?.includes("@")).map((entry, ei) => {
                      const email = entry.data.email;
                      const inGroup = group.emails.has(email);
                      return (
                        <div key={ei} style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
                          padding:"7px 12px", borderBottom:"1px solid #f5f5f5",
                          background: inGroup ? "rgba(238,104,94,0.03)" : "#fff" }}>
                          <div>
                            <div style={{ fontSize:13, color:"var(--ink)", fontWeight:500 }}>{entry.data?.name||email}</div>
                            <div style={{ fontSize:11, color:"var(--coral)" }}>{email}</div>
                          </div>
                          <button onClick={()=> inGroup ? removeEmailFromGroup(gi,email) : addEmailToGroup(gi,email)}
                            style={{ background: inGroup?"#fff":"var(--coral)", border: inGroup?"1px solid var(--coral)":"none",
                              borderRadius:6, padding:"3px 10px", fontSize:11, cursor:"pointer",
                              color: inGroup?"var(--coral)":"#fff", fontFamily:"var(--font-body)" }}>
                            {inGroup?"Remove":"Add"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Show added emails */}
              {group.emails.size > 0 && (
                <div style={{ marginTop:10 }}>
                  <div style={{ fontSize:11, color:"#999", marginBottom:4 }}>Added emails:</div>
                  <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                    {[...group.emails].slice(0,8).map(email => (
                      <span key={email} style={{ background:"rgba(238,104,94,0.08)", border:"1px solid rgba(238,104,94,0.2)",
                        borderRadius:6, padding:"2px 8px", fontSize:11, color:"var(--coral)",
                        display:"flex", alignItems:"center", gap:4 }}>
                        {email}
                        <button onClick={()=>removeEmailFromGroup(gi,email)} style={{
                          background:"none", border:"none", cursor:"pointer", color:"var(--coral)",
                          fontSize:12, padding:0, lineHeight:1 }}>×</button>
                      </span>
                    ))}
                    {group.emails.size > 8 && (
                      <span style={{ fontSize:11, color:"#999" }}>+{group.emails.size-8} more</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {error && <div style={{ fontSize:13, color:"var(--coral)", marginBottom:12 }}>{error}</div>}

      <div style={{ display:"flex", justifyContent:"space-between" }}>
        <button onClick={onClose} style={cancelBtnStyle}>Cancel</button>
        <button onClick={handleNext} style={primaryBtnStyle}>Next → Write Email</button>
      </div>
    </>
  );
}

// ─── Step 2 — Write Email ─────────────────────────────────────────────────────
function Step2({ name, subject, setSubject, body, setBody, totalEmails, groups, token, onBack, onNext, onSkip }) {
  const [templates,     setTemplates]     = useState([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [aiInput,       setAiInput]       = useState("");
  const [aiLoading,     setAiLoading]     = useState(false);
  const [aiMessages,    setAiMessages]    = useState([]);
  const [error,         setError]         = useState("");

  useEffect(() => {
    fetch(`${API}/api/templates`, { headers:{Authorization:`Bearer ${token}`} })
      .then(r=>r.json()).then(d=>setTemplates(Array.isArray(d)?d:[])).catch(()=>{});
  }, []);

  const importTemplate = (t) => {
    setSubject(t.subject||"");
    setBody(t.body||"");
    setShowTemplates(false);
  };

  const handleAiSend = async () => {
    if (!aiInput.trim()||aiLoading) return;
    const instruction = aiInput.trim();
    setAiInput(""); setAiLoading(true);
    setAiMessages(prev=>[...prev,{role:"user",text:instruction}]);
    try {
      const res  = await fetch(`${API}/api/campaigns/enhance`, {
        method:"POST",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({current_body:body, instruction, subject}),
      });
      const data = await res.json();
      const appended = (body||"") + (body?"<br><br>":"") + data.body;
      setBody(appended);
      setAiMessages(prev=>[...prev,{role:"ai",text:"✅ Added to your email — review and edit as needed."}]);
    } catch {
      setAiMessages(prev=>[...prev,{role:"ai",text:"❌ Failed — please try again."}]);
    }
    setAiLoading(false);
  };

  return (
    <>
      <h2 style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:800,
        color:"var(--ink)", margin:"0 0 4px" }}>Write Your Email</h2>
      <p style={{ fontSize:13, color:"#999", marginBottom:16 }}>
        Sending to <strong style={{ color:"var(--ink)" }}>{totalEmails}</strong> contacts across <strong style={{ color:"var(--ink)" }}>{groups?.length||1}</strong> group{(groups?.length||1)!==1?"s":""}.
      </p>

      {/* Import template */}
      <div style={{ position:"relative", marginBottom:16 }}>
        <button onClick={()=>setShowTemplates(!showTemplates)} style={{
          background:"none", border:"1.5px solid var(--sand)", borderRadius:8,
          padding:"7px 14px", fontSize:12, cursor:"pointer",
          fontFamily:"var(--font-body)", color:"#666",
          display:"flex", alignItems:"center", gap:6 }}>
          📝 Import Template {templates.length>0?`(${templates.length})`:""} ▾
        </button>
        {showTemplates && (
          <div style={{ position:"absolute", top:"100%", left:0, zIndex:200,
            background:"var(--cream-light)", border:"1px solid var(--sand)", borderRadius:10,
            boxShadow:"0 8px 24px rgba(0,0,0,0.1)", minWidth:280, marginTop:4,
            maxHeight:200, overflowY:"auto" }}>
            {templates.length===0 ? (
              <div style={{ padding:"16px 20px", fontSize:13, color:"#999" }}>
                No templates yet — create some in Email Templates
              </div>
            ) : templates.map(t=>(
              <div key={t.id} onClick={()=>importTemplate(t)} style={{
                padding:"10px 16px", cursor:"pointer", borderBottom:"1px solid #f5f5f5" }}
                onMouseEnter={e=>e.currentTarget.style.background="#f9f9f9"}
                onMouseLeave={e=>e.currentTarget.style.background="var(--cream-light)"}>
                <div style={{ fontSize:13, fontWeight:600, color:"var(--ink)" }}>{t.name}</div>
                {t.subject&&<div style={{ fontSize:11, color:"#999" }}>{t.subject}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Subject */}
      <div style={{ marginBottom:14 }}>
        <label style={labelStyle}>Subject Line</label>
        <input value={subject} onChange={e=>setSubject(e.target.value)}
          placeholder="e.g. Oportunidad de prácticas para tu empresa"
          style={inputStyle} />
      </div>

      {/* Rich editor */}
      <div style={{ marginBottom:16 }}>
        <label style={labelStyle}>Email Body</label>
        <RichEditor value={body} onChange={setBody} height={240} />
      </div>

            {error&&<div style={{ fontSize:13, color:"var(--coral)", marginBottom:12 }}>{error}</div>}

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <button onClick={onBack} style={cancelBtnStyle}>← Back</button>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={onSkip} style={{ ...cancelBtnStyle, color:"var(--coral)", borderColor:"rgba(238,104,94,0.3)" }}>
            Skip → Mailrelay
          </button>
          <button onClick={()=>{ if(!subject){setError("Please add a subject line.");return;} onNext(); }}
            style={primaryBtnStyle}>
            Next → Review
          </button>
        </div>
      </div>
    </>
  );
}

// ─── Step 3 — Review & Send ───────────────────────────────────────────────────
function Step3({ name, subject, body, groups, token, onBack, onCreate, onClose }) {
  const [senders,    setSenders]    = useState([]);
  const [senderId,   setSenderId]   = useState("");
  const [loading,    setLoading]    = useState(false);
  const [error,      setError]      = useState("");
  const totalEmails = groups.reduce((sum, g) => sum + g.emails.size, 0);

  useEffect(() => {
    fetch(`${API}/api/mailrelay/senders`, { headers:{Authorization:`Bearer ${token}`} })
      .then(r=>r.json())
      .then(data => {
        const list = Array.isArray(data) ? data : [];
        setSenders(list);
        if (list.length > 0) setSenderId(list[0].id);
      }).catch(()=>{});
  }, []);

  const handleCreate = async () => {
    if (!senderId) { setError("Please select a sender."); return; }
    setLoading(true); setError("");
    try {
      const contacts = [];
      groups.forEach(g => g.emails.forEach(email => contacts.push({ email })));

      const res = await fetch(`${API}/api/campaigns`, {
        method:"POST",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({
          name: subject || groups[0]?.name || "ReachCT Campaign",
          subject,
          body: body || "<p>Email body — edit in Mailrelay before sending.</p>",
          contacts,
          sender_id: Number(senderId),
          groups: groups.map(g => ({ name: g.name, emails: [...g.emails] })),
        }),
      });
      if (!res.ok) { const e=await res.json(); throw new Error(e.detail||"Failed"); }
      const data = await res.json();
      onCreate(data);
      onClose();
    } catch(e) { setError(e.message); }
    setLoading(false);
  };

  return (
    <>
      <h2 style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:800,
        color:"var(--ink)", margin:"0 0 8px" }}>Review & Create Campaign</h2>
      <p style={{ fontSize:13, color:"#999", marginBottom:20 }}>
        ReachCT will create groups and a campaign draft in Mailrelay. You confirm and send from Mailrelay.
      </p>

      <div style={{ background:"#f8f8f8", borderRadius:12, padding:16, marginBottom:20 }}>
        <div style={{ fontWeight:600, color:"var(--ink)", marginBottom:6, fontSize:14 }}>Subject: {subject}</div>
        <div style={{ color:"#666", fontSize:13 }}>
          {groups.length} group{groups.length!==1?"s":""} · {totalEmails} contacts total
        </div>
        <div style={{ marginTop:8, display:"flex", flexWrap:"wrap", gap:6 }}>
          {groups.map((g,i)=>(
            <span key={i} style={{ background:"rgba(238,104,94,0.08)", border:"1px solid rgba(238,104,94,0.2)",
              borderRadius:6, padding:"2px 8px", fontSize:11, color:"var(--coral)" }}>
              {g.name} ({g.emails.size})
            </span>
          ))}
        </div>
      </div>

      <div style={{ marginBottom:16 }}>
        <label style={labelStyle}>Select Sender *</label>
        {senders.length === 0 ? (
          <div style={{ fontSize:13, color:"#999", padding:"10px 0" }}>
            Loading senders… Make sure you have configured senders in Mailrelay → Campaigns → Senders
          </div>
        ) : (
          <select value={senderId} onChange={e=>setSenderId(e.target.value)}
            style={{ ...inputStyle, cursor:"pointer", appearance:"none" }}>
            {senders.map(s=>(
              <option key={s.id} value={s.id}>{s.name} — {s.email}</option>
            ))}
          </select>
        )}
      </div>

      <div style={{ background:"#f0fdf4", border:"1px solid #86efac", borderRadius:10,
        padding:"12px 16px", fontSize:13, color:"#166534", marginBottom:16 }}>
        ℹ️ After creating, go to <strong>spain-internship.ipzmarketing.com</strong> to review and send.
      </div>

      {error && <div style={{ fontSize:13, color:"var(--coral)", marginBottom:12 }}>{error}</div>}

      <div style={{ display:"flex", justifyContent:"space-between" }}>
        <button onClick={onBack} style={cancelBtnStyle}>← Back</button>
        <button onClick={handleCreate} disabled={!senderId||loading}
          style={{ ...primaryBtnStyle, opacity:senderId?1:0.5 }}>
          {loading?"Creating…":"Create Campaign in Mailrelay"}
        </button>
      </div>
    </>
  );
}

// ─── Create Campaign Modal ────────────────────────────────────────────────────
function CreateCampaignModal({ onClose, onCreate, token }) {
  const [step,    setStep]    = useState(1);
  const [name,    setName]    = useState("");
  const [groups,  setGroups]  = useState([]); // [{name, emails: Set}]
  const [subject, setSubject] = useState("");
  const [body,    setBody]    = useState("");

  const totalEmails = groups.reduce((sum, g) => sum + g.emails.size, 0);

  const handleSkip = () => {
    // Just open Mailrelay directly — group + contacts already created in step 1
    window.open("https://spain-internship.ipzmarketing.com/admin/campaigns","_blank");
    onClose();
  };

  const stepLabel = ["Create Groups","Write Email","Review & Send"];

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:1000,
      display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}
      onClick={onClose}>
      <div style={{ background:"var(--cream-light)", borderRadius:16, padding:32, width:"100%", maxWidth:640,
        maxHeight:"92vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.15)" }}
        onClick={e=>e.stopPropagation()}>

        {/* Step indicators */}
        <div style={{ display:"flex", gap:8, marginBottom:28 }}>
          {stepLabel.map((label, i) => (
            <div key={i} style={{ flex:1, textAlign:"center" }}>
              <div style={{ width:28, height:28, borderRadius:"50%", margin:"0 auto 4px",
                background: step===i+1?"var(--coral)":step>i+1?"#111":"var(--sand)",
                display:"flex", alignItems:"center", justifyContent:"center",
                fontSize:12, fontWeight:700, color:step>=i+1?"#fff":"#999" }}>
                {step>i+1?"✓":i+1}
              </div>
              <div style={{ fontSize:11, color:step===i+1?"var(--coral)":"#999",
                fontFamily:"var(--font-body)", fontWeight:step===i+1?600:400 }}>
                {label}
              </div>
            </div>
          ))}
        </div>

        {step===1 && <Step1 groups={groups} setGroups={setGroups}
          token={token} onNext={()=>setStep(2)} onClose={onClose} />}
        {step===2 && <Step2 name={name} subject={subject} setSubject={setSubject}
          body={body} setBody={setBody} totalEmails={totalEmails} groups={groups} token={token}
          onBack={()=>setStep(1)} onNext={()=>setStep(3)} onSkip={handleSkip} />}
        {step===3 && <Step3 name={name} subject={subject} body={body} groups={groups}
          token={token} onBack={()=>setStep(2)} onCreate={onCreate} onClose={onClose} />}
      </div>
    </div>
  );
}

// ─── Mail Campaigns Page ──────────────────────────────────────────────────────
export default function MailCampaignsPage() {
  const { user, token }           = useAuth();
  const navigate                  = useNavigate();
  const [connected,   setConnected]   = useState(false);
  const [campaigns,   setCampaigns]   = useState([]);
  const [showCreate,  setShowCreate]  = useState(false);
  const [loading,     setLoading]     = useState(true);

  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    checkStatus();
  }, [token]);

  const checkStatus = async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        fetch(`${API}/api/mailrelay/status`,  { headers:{Authorization:`Bearer ${token}`} }),
        fetch(`${API}/api/campaigns`,          { headers:{Authorization:`Bearer ${token}`} }),
      ]);
      const status    = await sRes.json();
      const campaigns = await cRes.json();
      setConnected(status.connected);
      setCampaigns(Array.isArray(campaigns)?campaigns:[]);
    } catch {}
    setLoading(false);
  };

  const handleDisconnect = async () => {
    if (!confirm("Disconnect your Mailrelay account?")) return;
    await fetch(`${API}/api/mailrelay/disconnect`, { method:"DELETE", headers:{Authorization:`Bearer ${token}`} });
    setConnected(false);
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this campaign record?")) return;
    await fetch(`${API}/api/campaigns/${id}`, { method:"DELETE", headers:{Authorization:`Bearer ${token}`} });
    setCampaigns(prev=>prev.filter(c=>c.id!==id));
  };

  const handleNav = (p) => {
    if (p==="/")           navigate("/");
    else if (p==="databases")  navigate("/dashboard");
    else if (p==="templates")  navigate("/templates");
    else if (p==="settings")   navigate("/settings");
    // "campaigns" = current page, do nothing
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
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:24 }}>
          <div>
            <h1 style={{ fontFamily:"var(--font-display)", fontSize:26, fontWeight:800,
              color:"var(--cream)", letterSpacing:"-0.5px", margin:0 }}>Mail Campaigns</h1>
            <p style={{ color:"#444", fontSize:13, marginTop:4 }}>
              {connected ? (
                <span>Connected to Mailrelay ✅ &nbsp;
                  <button onClick={handleDisconnect} style={{ background:"none", border:"none",
                    color:"#555", fontSize:12, cursor:"pointer", textDecoration:"underline",
                    fontFamily:"var(--font-body)" }}>Disconnect</button>
                </span>
              ) : "Connect your Mailrelay account to get started"}
            </p>
          </div>
          {connected && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => setShowCreate(true)}
              style={{ display:"flex", alignItems:"center", gap:8 }}
            >
              <MailIcon size={18} />
              Create Campaign
            </button>
          )}
        </div>

        {!connected ? (
          <ConnectCard onConnected={()=>setConnected(true)} token={token} />
        ) : (
          <div className="dash-db-grid">
            <button
              type="button"
              className="dash-db-card dash-db-card--create"
              onClick={() => setShowCreate(true)}
            >
              <div className="dash-db-card__plus" aria-hidden="true">
                <MailIcon size={26} />
              </div>
              <span className="dash-db-card__create-label">Create Campaign</span>
            </button>

            {campaigns.map((c) => {
              const status = statusMeta(c.status);
              return (
                <div key={c.id} className="dash-db-card" style={{ cursor: "default" }}>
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
                      <a
                        href="https://app.mailrelay.com/campaigns"
                        target="_blank"
                        rel="noreferrer"
                        className="dash-db-card__open"
                      >
                        Open in Mailrelay →
                      </a>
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
        )}
      </main>

      {showCreate && (
        <CreateCampaignModal
          onClose={()=>setShowCreate(false)}
          onCreate={data=>{ if(data?.campaign) setCampaigns(prev=>[data.campaign,...prev]); }}
          token={token}
        />
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  

    </PageTransition>

  );
}