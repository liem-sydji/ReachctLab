import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { API, COMPANY_TYPES_GROUPED } from "../styles.js";
import DashboardLeftPanel from "../components/DashboardLeftPanel.jsx";
import { PageTransition } from "../components/ui/index.js";

// Canonical column priority — unknown cols appended after
const MAPS_PRIORITY         = ["name","email","phone","website","city","country","company_type"];
const LINKEDIN_PRIORITY     = ["full_name","job_title","profile_title","company","email","linkedin_url","location"];
const INTERNSHIPS_PRIORITY  = ["internship","internship_type","company","email","company_website","linkedin_url","city","country"];

const DEFAULT_COL_WIDTH = 180;
const ROW_NUM_W         = 52;
const ROW_H             = 32;
const EMPTY_ROWS        = 50;

// Renders a cell value as a clickable link when it looks like a website URL
// (but not an email — those stay plain text, they aren't meant to be opened in a browser).
function toHref(val) {
  const v = (val || "").trim();
  if (!v || v.includes("@")) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (/^www\./i.test(v)) return `https://${v}`;
  if (/^[^\s]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(v)) return `https://${v}`;
  return null;
}

// ─── Tag Input ────────────────────────────────────────────────────────────────
function TagInput({ placeholder, options, value, onChange }) {
  const [inputVal, setInputVal] = useState("");
  const [open, setOpen]         = useState(false);
  const filtered = options.filter(o => o.toLowerCase().includes(inputVal.toLowerCase()) && !value.includes(o)).slice(0,200);
  const add    = (item) => { onChange([...value, item]); setInputVal(""); setOpen(false); };
  const remove = (item) => onChange(value.filter(v => v !== item));
  return (
    <div style={{ position:"relative" }}>
      <div style={{ minHeight:40, padding:"6px 10px", border:"1.5px solid var(--sand)", borderRadius:10,
        background:"var(--cream-light)", display:"flex", flexWrap:"wrap", gap:6, alignItems:"center", cursor:"text" }}
        onClick={() => setOpen(true)}>
        {value.map(v => (
          <span key={v} style={{ background:"rgba(238,104,94,0.08)", border:"1px solid rgba(238,104,94,0.2)",
            borderRadius:6, padding:"2px 8px", fontSize:12, color:"var(--coral)",
            display:"flex", alignItems:"center", gap:4 }}>
            {v}
            <button onClick={e => { e.stopPropagation(); remove(v); }} style={{
              background:"none", border:"none", cursor:"pointer", color:"var(--coral)", fontSize:14, padding:0, lineHeight:1 }}>×</button>
          </span>
        ))}
        <input value={inputVal} onChange={e => { setInputVal(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={value.length === 0 ? placeholder : ""}
          style={{ border:"none", outline:"none", fontSize:13, flex:1, minWidth:80,
            fontFamily:"var(--font-body)", background:"transparent" }} />
      </div>
      {open && filtered.length > 0 && (
        <div style={{ position:"absolute", top:"100%", left:0, right:0, zIndex:100, background:"var(--cream-light)",
          border:"1px solid var(--sand)", borderRadius:10, boxShadow:"0 4px 20px rgba(0,0,0,0.1)",
          maxHeight:260, overflowY:"auto", marginTop:4 }}>
          {filtered.map(o => (
            <div key={o} onMouseDown={() => add(o)} style={{ padding:"9px 14px", fontSize:13,
              cursor:"pointer", fontFamily:"var(--font-body)", color:"var(--ink)", background:"var(--cream-light)" }}
              onMouseEnter={e => e.target.style.background="#f9f9f9"}
              onMouseLeave={e => e.target.style.background="var(--cream-light)"}>{o}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Modal primitives ─────────────────────────────────────────────────────────
const labelStyle = { display:"block", fontSize:11, fontWeight:600, color:"#999",
  letterSpacing:"0.07em", textTransform:"uppercase", marginBottom:6, fontFamily:"var(--font-body)" };
const inputStyle = { width:"100%", padding:"10px 14px", border:"1.5px solid var(--sand)",
  borderRadius:10, fontSize:14, fontFamily:"var(--font-body)", color:"var(--ink)",
  background:"var(--cream-light)", outline:"none", boxSizing:"border-box" };

function ModalWrap({ onClose, title, subtitle, children, width=480 }) {
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:1000,
      display:"flex", alignItems:"center", justifyContent:"center", padding:20 }} onClick={onClose}>
      <div style={{ background:"var(--cream-light)", borderRadius:16, padding:32, width:"100%", maxWidth:width,
        maxHeight:"90vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.15)" }}
        onClick={e => e.stopPropagation()}>
        <h2 style={{ fontFamily:"var(--font-display)", fontSize:20, fontWeight:800, color:"var(--ink)",
          margin:"0 0 4px", letterSpacing:"-0.4px" }}>{title}</h2>
        {subtitle && <p style={{ fontSize:13, color:"#999", marginBottom:24 }}>{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

function ModalFooter({ onClose, onConfirm, loading, label, disabled }) {
  return (
    <div style={{ display:"flex", justifyContent:"flex-end", gap:10, marginTop:24 }}>
      <button onClick={onClose} style={{ background:"none", border:"1.5px solid var(--sand)", borderRadius:8,
        padding:"9px 18px", color:"#666", fontSize:13, cursor:"pointer", fontFamily:"var(--font-body)" }}>
        Cancel</button>
      <button onClick={onConfirm} disabled={disabled||loading} style={{ background:"var(--coral)", border:"none",
        borderRadius:8, padding:"9px 20px", color:"var(--cream)", fontSize:13, fontWeight:600, cursor:"pointer",
        fontFamily:"var(--font-body)", opacity:(disabled||loading)?0.5:1 }}>
        {loading?"Loading…":label}</button>
    </div>
  );
}

// ─── Pull Modal ───────────────────────────────────────────────────────────────
function PullModal({ onClose, onPull, filters, kind, liFilters }) {
  const [queries,          setQueries]          = useState([]);
  const [cities,           setCities]           = useState([]);
  const [countries,        setCountries]        = useState([]);
  const [jobTitles,        setJobTitles]        = useState([]);
  const [companies,        setCompanies]        = useState([]);
  const [locations,        setLocations]        = useState([]);
  const [internshipTypes,  setInternshipTypes]  = useState([]);
  const [loading,          setLoading]          = useState(false);

  const allTypes     = filters?.company_types || [];
  const allCountries = filters?.countries || [];
  const allCities    = filters?.cities ? Object.values(filters.cities).flat() : [];

  const handlePull = async () => {
    setLoading(true);
    if (kind === "linkedin") await onPull({ job_titles:jobTitles, companies, locations });
    else if (kind === "internships") await onPull({ kind:"internships", internshipTypes, companies, cities, countries });
    else await onPull({ queries, cities, countries });
    setLoading(false); onClose();
  };

  if (kind === "linkedin") return (
    <ModalWrap onClose={onClose} title="Pull from LinkedIn Contacts" subtitle="Import people from the shared LinkedIn contacts database.">
      <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
        <div><label style={labelStyle}>Job Title</label>
          <TagInput placeholder="e.g. HR Manager" options={liFilters?.job_titles||[]} value={jobTitles} onChange={setJobTitles} /></div>
        <div><label style={labelStyle}>Company</label>
          <TagInput placeholder="e.g. Kreaset" options={liFilters?.companies||[]} value={companies} onChange={setCompanies} /></div>
        <div><label style={labelStyle}>Location</label>
          <TagInput placeholder="e.g. Madrid" options={liFilters?.locations||[]} value={locations} onChange={setLocations} /></div>
        <p style={{ fontSize:12, color:"#999" }}>Multiple values are OR-matched. Leave empty to pull all contacts.</p>
      </div>
      <ModalFooter onClose={onClose} onConfirm={handlePull} loading={loading} label="Pull Contacts" />
    </ModalWrap>
  );

  if (kind === "internships") return (
    <ModalWrap onClose={onClose} title="Pull from Internship Listings" subtitle="Import from the shared internship listings database.">
      <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
        <div><label style={labelStyle}>Internship Type</label>
          <TagInput placeholder="e.g. marketing, sales, data" options={[]} value={internshipTypes} onChange={setInternshipTypes} /></div>
        <div><label style={labelStyle}>Company</label>
          <TagInput placeholder="e.g. Google" options={[]} value={companies} onChange={setCompanies} /></div>
        <div><label style={labelStyle}>City</label>
          <TagInput placeholder="e.g. Paris" options={allCities} value={cities} onChange={setCities} /></div>
        <div><label style={labelStyle}>Country</label>
          <TagInput placeholder="e.g. France" options={allCountries} value={countries} onChange={setCountries} /></div>
        <p style={{ fontSize:12, color:"#999" }}>Multiple values are OR-matched. Leave empty to pull all listings.</p>
      </div>
      <ModalFooter onClose={onClose} onConfirm={handlePull} loading={loading} label="Pull Listings" />
    </ModalWrap>
  );

  return (
    <ModalWrap onClose={onClose} title="Pull from Database" subtitle="Import contacts from the shared ReachCT database.">
      <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
        <div><label style={labelStyle}>Company Type</label>
          <TagInput placeholder="e.g. Marketing Agency" options={allTypes} value={queries} onChange={setQueries} /></div>
        <div><label style={labelStyle}>Country</label>
          <TagInput placeholder="e.g. Germany" options={allCountries} value={countries} onChange={setCountries} /></div>
        <div><label style={labelStyle}>City</label>
          <TagInput placeholder="e.g. Berlin" options={allCities} value={cities} onChange={setCities} /></div>
        <p style={{ fontSize:12, color:"#999" }}>Multiple values are OR-matched. Leave empty to pull all.</p>
      </div>
      <ModalFooter onClose={onClose} onConfirm={handlePull} loading={loading} label="Pull Data" />
    </ModalWrap>
  );
}

// ─── Upload Modal ─────────────────────────────────────────────────────────────
function UploadModal({ onClose, onUpload }) {
  const [file, setFile]       = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult]   = useState(null);
  const [error, setError]     = useState("");
  const handleUpload = async () => {
    if (!file) return;
    setLoading(true); setError("");
    try { const res = await onUpload(file); setResult(res); }
    catch (e) { setError(e.message || "Upload failed"); }
    setLoading(false);
  };
  return (
    <ModalWrap onClose={onClose} title="Push Spreadsheet" subtitle="Upload an Excel or CSV file to import contacts.">
      <div style={{ background:"#f8f9ff", border:"1px solid #e8eeff", borderRadius:12,
        padding:"16px 20px", marginBottom:20, fontSize:13, color:"#444", lineHeight:1.6 }}>
        <strong>📋 Tips for best results:</strong>
        <ul style={{ marginTop:8, paddingLeft:20 }}>
          <li>Include column headers like: <em>Company Name, Email, Phone, Website, City, Country</em></li>
          <li>One company per row</li>
          <li>Missing columns are fine — Claude will do its best</li>
          <li>Files with no headers are supported but may be less accurate</li>
          <li>Supported formats: <strong>.xlsx, .xls, .csv</strong></li>
        </ul>
      </div>
      <div style={{ border:"2px dashed #e8e8e8", borderRadius:12, padding:32, textAlign:"center",
        cursor:"pointer", marginBottom:16, transition:"all 0.2s" }}
        onMouseEnter={e => { e.currentTarget.style.borderColor="var(--coral)"; e.currentTarget.style.background="rgba(238,104,94,0.02)"; }}
        onMouseLeave={e => { e.currentTarget.style.borderColor="#e8e8e8"; e.currentTarget.style.background="none"; }}
        onClick={() => document.getElementById("upload-file-input").click()}>
        <div style={{ fontSize:32, marginBottom:8 }}>📂</div>
        <div style={{ fontSize:14, fontWeight:600, color:"var(--ink)", marginBottom:4 }}>
          {file ? file.name : "Click to select file"}</div>
        <div style={{ fontSize:12, color:"#999" }}>.xlsx, .xls, .csv supported</div>
        <input id="upload-file-input" type="file" accept=".xlsx,.xls,.csv"
          style={{ display:"none" }} onChange={e => setFile(e.target.files[0])} />
      </div>
      {loading && (
        <div style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 0", color:"#666", fontSize:13 }}>
          <div style={{ width:20, height:20, borderRadius:"50%", border:"2px solid #eee",
            borderTopColor:"var(--coral)", animation:"spin 0.8s linear infinite", flexShrink:0 }} />
          Claude is analyzing and cleaning your data…
        </div>
      )}
      {result && (
        <div style={{ background:"#f0fdf4", border:"1px solid #86efac", borderRadius:10,
          padding:"12px 16px", fontSize:13, color:"#166534", marginBottom:8 }}>
          ✅ Imported {result.inserted} companies — cleaned by Claude
        </div>
      )}
      {error && <div style={{ background:"#FFF1F2", border:"1px solid #FECDD3", borderRadius:10,
        padding:"12px 16px", fontSize:13, color:"#9F1239", marginBottom:8 }}>{error}</div>}
      <ModalFooter onClose={onClose} onConfirm={handleUpload}
        loading={loading} label={result?"Done":"Import"} disabled={!file||!!result} />
    </ModalWrap>
  );
}

// ─── LinkedIn People Search Modal ─────────────────────────────────────────────
function LinkedInPeopleSearchModal({ onClose, onDone, token }) {
  const [companyType, setCompanyType] = useState("");
  const [city,        setCity]        = useState("");
  const [country,     setCountry]     = useState("");
  const [maxResults,  setMaxResults]  = useState(15);
  const [loading,     setLoading]     = useState(false);
  const [loadMsg,     setLoadMsg]     = useState("");
  const pollRef = useRef(null);

  const handleSearch = async () => {
    if (!companyType) return;
    setLoading(true); setLoadMsg("Starting search…");
    try {
      const res  = await fetch(`${API}/api/linkedin/people`, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ company_type:companyType, city, country, max_results:maxResults }),
      });
      const data = await res.json();
      setLoadMsg(data.queue_position > 0 ? `Queued at position ${data.queue_position}…` : "Searching LinkedIn…");
      pollRef.current = setInterval(async () => {
        const jr = await fetch(`${API}/api/linkedin/status/${data.job_id}`, { headers:{Authorization:`Bearer ${token}`} });
        if (jr.status === 404) {
          clearInterval(pollRef.current); setLoading(false);
          setLoadMsg("Search job not found — the server may have restarted. Please start the search again.");
          return;
        }
        const jd = await jr.json();
        if (jd.status==="done"||jd.status==="cancelled") {
          clearInterval(pollRef.current); setLoading(false);
          await onDone(jd.results||[]); onClose();
        } else if (jd.status==="error") {
          clearInterval(pollRef.current); setLoading(false); setLoadMsg(`Error: ${jd.error||"Search failed"}`);
        } else {
          const found = jd.found||(jd.results||[]).length;
          setLoadMsg(jd.queue_position > 0 ? `Queued at position ${jd.queue_position}…` : `Searching… (${found} found so far)`);
        }
      }, 5000);
    } catch { setLoading(false); setLoadMsg("Failed to start search."); }
  };
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  return (
    <ModalWrap onClose={onClose} title="Search LinkedIn People" subtitle="Find contacts at companies by role on LinkedIn.">
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div><label style={labelStyle}>Company Type / Role</label>
          <input style={inputStyle} value={companyType} onChange={e=>setCompanyType(e.target.value)}
            placeholder="e.g. Marketing Agency" /></div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <div><label style={labelStyle}>City</label>
            <input style={inputStyle} value={city} onChange={e=>setCity(e.target.value)} placeholder="e.g. Madrid" /></div>
          <div><label style={labelStyle}>Country</label>
            <input style={inputStyle} value={country} onChange={e=>setCountry(e.target.value)} placeholder="e.g. Spain" /></div>
        </div>
        <div><label style={labelStyle}>Max Results</label>
          <input style={inputStyle} type="number" min="1" max="50" value={maxResults}
            onChange={e=>setMaxResults(Math.min(50,Math.max(1,Number(e.target.value))))} /></div>
        {loading && (
          <div style={{ display:"flex", alignItems:"center", gap:12, color:"#666", fontSize:13 }}>
            <div style={{ width:20, height:20, borderRadius:"50%", border:"2px solid #eee",
              borderTopColor:"#0a66c2", animation:"spin 0.8s linear infinite", flexShrink:0 }} />
            {loadMsg}
          </div>
        )}
      </div>
      <ModalFooter onClose={onClose} onConfirm={handleSearch} loading={loading}
        label={loading?"Searching…":"Search"} disabled={!companyType||loading} />
    </ModalWrap>
  );
}

// ─── LinkedIn Internship Search Modal ─────────────────────────────────────────
function LinkedInCompaniesSearchModal({ onClose, onDone, token }) {
  const [internTitle, setInternTitle] = useState("");
  const [city,        setCity]        = useState("");
  const [country,     setCountry]     = useState("");
  const [maxResults,  setMaxResults]  = useState(15);
  const [loading,     setLoading]     = useState(false);
  const [loadMsg,     setLoadMsg]     = useState("");
  const pollRef = useRef(null);

  const handleSearch = async () => {
    if (!internTitle) return;
    setLoading(true); setLoadMsg("Starting search…");
    try {
      const res  = await fetch(`${API}/api/linkedin/companies`, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ intern_title:internTitle, city, country, max_results:maxResults }),
      });
      const data = await res.json();
      setLoadMsg(data.queue_position > 0 ? `Queued at position ${data.queue_position}…` : "Searching LinkedIn Jobs…");
      pollRef.current = setInterval(async () => {
        const jr = await fetch(`${API}/api/linkedin/status/${data.job_id}`, { headers:{Authorization:`Bearer ${token}`} });
        if (jr.status === 404) {
          clearInterval(pollRef.current); setLoading(false);
          setLoadMsg("Search job not found — the server may have restarted. Please start the search again.");
          return;
        }
        const jd = await jr.json();
        if (jd.status==="done"||jd.status==="cancelled") {
          clearInterval(pollRef.current); setLoading(false);
          await onDone(jd.results||[]); onClose();
        } else if (jd.status==="error") {
          clearInterval(pollRef.current); setLoading(false); setLoadMsg(`Error: ${jd.error||"Search failed"}`);
        } else {
          const found = jd.found||(jd.results||[]).length;
          setLoadMsg(jd.queue_position > 0 ? `Queued at position ${jd.queue_position}…` : `Searching… (${found} found so far)`);
        }
      }, 5000);
    } catch { setLoading(false); setLoadMsg("Failed to start search."); }
  };
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  return (
    <ModalWrap onClose={onClose} title="Search LinkedIn Internships" subtitle="Find internship listings on LinkedIn Jobs.">
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div><label style={labelStyle}>Internship Title</label>
          <input style={inputStyle} value={internTitle} onChange={e=>setInternTitle(e.target.value)}
            placeholder="e.g. Marketing Internship" /></div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <div><label style={labelStyle}>City</label>
            <input style={inputStyle} value={city} onChange={e=>setCity(e.target.value)} placeholder="e.g. Barcelona" /></div>
          <div><label style={labelStyle}>Country</label>
            <input style={inputStyle} value={country} onChange={e=>setCountry(e.target.value)} placeholder="e.g. Spain" /></div>
        </div>
        <div><label style={labelStyle}>Max Results</label>
          <input style={inputStyle} type="number" min="1" max="50" value={maxResults}
            onChange={e=>setMaxResults(Math.min(50,Math.max(1,Number(e.target.value))))} /></div>
        {loading && (
          <div style={{ display:"flex", alignItems:"center", gap:12, color:"#666", fontSize:13 }}>
            <div style={{ width:20, height:20, borderRadius:"50%", border:"2px solid #eee",
              borderTopColor:"#9333ea", animation:"spin 0.8s linear infinite", flexShrink:0 }} />
            {loadMsg}
          </div>
        )}
      </div>
      <ModalFooter onClose={onClose} onConfirm={handleSearch} loading={loading}
        label={loading?"Searching…":"Search"} disabled={!internTitle||loading} />
    </ModalWrap>
  );
}

// ─── Search Modal ─────────────────────────────────────────────────────────────
function SearchModal({ onClose, onSearch, token }) {
  const [query, setQuery]     = useState("");
  const [city, setCity]       = useState("");
  const [country, setCountry] = useState("");
  const [start, setStart]     = useState(0);
  const [end, setEnd]         = useState(25);
  const [loading, setLoading] = useState(false);
  const [loadMsg, setLoadMsg] = useState("");
  const pollRef = useRef(null);
  const handleSearch = async () => {
    if (!query||!city||!country) return;
    setLoading(true); setLoadMsg("Starting search…");
    try {
      const res  = await fetch(`${API}/api/scrape?query=${encodeURIComponent(query)}&city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&start=${start}&end=${end}`,
        { headers:{ Authorization:`Bearer ${token}` } });
      const data = await res.json();
      setLoadMsg(data.queue_position > 0 ? `Queued at position ${data.queue_position}…` : "Your search is in progress…");
      pollRef.current = setInterval(async () => {
        const jr = await fetch(`${API}/api/job/${data.job_id}`);
        if (jr.status === 404) {
          clearInterval(pollRef.current); setLoading(false);
          setLoadMsg("Search job not found — the server may have restarted. Please start the search again.");
          return;
        }
        const jd = await jr.json();
        if (jd.status==="done"||jd.status==="cancelled") {
          clearInterval(pollRef.current); setLoading(false);
          await onSearch(jd.results||[]); onClose();
        } else if (jd.status==="error") {
          clearInterval(pollRef.current); setLoading(false); setLoadMsg("Search failed.");
        } else {
          setLoadMsg(jd.queue_position > 0 ? `Queued at position ${jd.queue_position}…` : "Your search is in progress…");
        }
      }, 4000);
    } catch { setLoading(false); setLoadMsg("Failed to start search."); }
  };
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);
  return (
    <ModalWrap onClose={onClose} title="New Search" subtitle="Search Google Maps and save to this database.">
      <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
        <div><label style={labelStyle}>Business Type</label>
          <select value={query} onChange={e => setQuery(e.target.value)}
            style={{ ...inputStyle, appearance:"none", cursor:"pointer" }}>
            <option value="">Select company type…</option>
            {Object.entries(COMPANY_TYPES_GROUPED).map(([letter, types]) => (
              <optgroup key={letter} label={`── ${letter} ──`}>
                {types.map(ct => <option key={ct} value={ct}>{ct}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <div><label style={labelStyle}>City</label>
            <input style={inputStyle} value={city} onChange={e=>setCity(e.target.value)} placeholder="e.g. Berlin"/></div>
          <div><label style={labelStyle}>Country</label>
            <input style={inputStyle} value={country} onChange={e=>setCountry(e.target.value)} placeholder="e.g. Germany"/></div>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
          <div><label style={labelStyle}>Start</label>
            <input style={inputStyle} type="number" min="0" value={start}
              onChange={e=>{ const v=e.target.value; setStart(v===""?"":Number(v)); }}
              onBlur={e=>{ if(e.target.value==="") setStart(0); }}/></div>
          <div><label style={labelStyle}>End (max +50)</label>
            <input style={inputStyle} type="number" min="1" value={end}
              onChange={e=>{ const v=e.target.value; setEnd(v===""?"":Math.min(Number(v),(start||0)+50)); }}
              onBlur={e=>{ if(e.target.value==="") setEnd(25); }}/></div>
        </div>
        {loading && (
          <div style={{ display:"flex", alignItems:"center", gap:12, color:"#666", fontSize:13 }}>
            <div style={{ width:20, height:20, borderRadius:"50%", border:"2px solid #eee",
              borderTopColor:"var(--coral)", animation:"spin 0.8s linear infinite", flexShrink:0 }} />
            {loadMsg}
          </div>
        )}
      </div>
      <ModalFooter onClose={onClose} onConfirm={handleSearch} loading={loading}
        label={loading?"Searching…":"Search"} disabled={!query||!city||!country||loading} />
    </ModalWrap>
  );
}

// ─── Collaborator Modal ───────────────────────────────────────────────────────
function CollaboratorModal({ onClose, dbId, token }) {
  const [email, setEmail]     = useState("");
  const [role, setRole]       = useState("viewer");
  const [collabs, setCollabs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg]         = useState("");
  const [suggestions,     setSuggestions]     = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const debounceRef = useRef(null);
  useEffect(() => { fetchCollabs(); }, []);
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);
  const fetchCollabs = async () => {
    try {
      const res  = await fetch(`${API}/api/databases/${dbId}/collaborators`, { headers:{Authorization:`Bearer ${token}`} });
      const data = await res.json();
      setCollabs(Array.isArray(data)?data:[]);
    } catch {}
  };
  const handleEmailChange = (v) => {
    setEmail(v); setMsg("");
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = v.trim();
    if (q.length < 2) { setSuggestions([]); setShowSuggestions(false); return; }
    debounceRef.current = setTimeout(async () => {
      try {
        const res  = await fetch(`${API}/api/users/search?q=${encodeURIComponent(q)}`, { headers:{Authorization:`Bearer ${token}`} });
        const data = await res.json();
        const existing = new Set(collabs.map(c => c.email));
        setSuggestions((Array.isArray(data)?data:[]).filter(u => !existing.has(u.email)));
        setShowSuggestions(true);
      } catch { setSuggestions([]); }
    }, 250);
  };
  const selectSuggestion = (u) => {
    setEmail(u.email); setSuggestions([]); setShowSuggestions(false);
  };
  const handleAdd = async () => {
    if (!email.trim()) return; setLoading(true);
    try {
      const res = await fetch(`${API}/api/databases/${dbId}/collaborators`, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({email:email.trim(),role}),
      });
      if (!res.ok) { const err=await res.json(); setMsg(err.detail||"Failed"); }
      else { setEmail(""); setMsg(""); setSuggestions([]); fetchCollabs(); }
    } catch { setMsg("Failed to add collaborator"); }
    setLoading(false);
  };
  const handleRemove = async (userId) => {
    try {
      await fetch(`${API}/api/databases/${dbId}/collaborators/${userId}`, { method:"DELETE", headers:{Authorization:`Bearer ${token}`} });
      setCollabs(prev => prev.filter(c => c.user_id !== userId));
    } catch {}
  };
  return (
    <ModalWrap onClose={onClose} title="Share Database" subtitle="Add collaborators by their ReachCT email.">
      <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
        <div style={{ display:"flex", gap:8 }}>
          <div style={{ position:"relative", flex:1 }}>
            <input style={{ ...inputStyle, width:"100%", boxSizing:"border-box" }} value={email}
              onChange={e=>handleEmailChange(e.target.value)}
              onFocus={()=>{ if (suggestions.length) setShowSuggestions(true); }}
              onBlur={()=>setTimeout(()=>setShowSuggestions(false), 150)}
              placeholder="colleague@email.com" onKeyDown={e=>e.key==="Enter"&&handleAdd()} />
            {showSuggestions && suggestions.length > 0 && (
              <div style={{ position:"absolute", top:"100%", left:0, right:0, zIndex:100, background:"var(--cream-light)",
                border:"1px solid var(--sand)", borderRadius:10, boxShadow:"0 4px 20px rgba(0,0,0,0.1)",
                maxHeight:220, overflowY:"auto", marginTop:4 }}>
                {suggestions.map(u => (
                  <div key={u.id} onMouseDown={()=>selectSuggestion(u)} style={{ display:"flex", alignItems:"center",
                    gap:10, padding:"8px 12px", cursor:"pointer" }}
                    onMouseEnter={e=>e.currentTarget.style.background="#f9f9f9"}
                    onMouseLeave={e=>e.currentTarget.style.background="var(--cream-light)"}>
                    {u.picture ? <img src={u.picture} alt="" referrerPolicy="no-referrer"
                      style={{ width:24, height:24, borderRadius:"50%", objectFit:"cover" }} />
                    : <div style={{ width:24, height:24, borderRadius:"50%", background:"var(--coral)",
                        display:"flex", alignItems:"center", justifyContent:"center",
                        fontSize:11, color:"var(--cream)", fontWeight:700, flexShrink:0 }}>{(u.name||u.email||"?")[0].toUpperCase()}</div>}
                    <div style={{ overflow:"hidden" }}>
                      <div style={{ fontSize:13, fontWeight:500, color:"var(--ink)", whiteSpace:"nowrap",
                        overflow:"hidden", textOverflow:"ellipsis" }}>{u.name||u.email}</div>
                      {u.name && <div style={{ fontSize:11, color:"#999", whiteSpace:"nowrap",
                        overflow:"hidden", textOverflow:"ellipsis" }}>{u.email}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <select value={role} onChange={e=>setRole(e.target.value)} style={{ padding:"10px 12px",
            border:"1.5px solid var(--sand)", borderRadius:10, fontSize:13, fontFamily:"var(--font-body)",
            color:"var(--ink)", background:"var(--cream-light)", outline:"none", cursor:"pointer" }}>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
          </select>
          <button onClick={handleAdd} disabled={loading||!email.trim()} style={{ background:"var(--coral)",
            border:"none", borderRadius:10, padding:"10px 16px", color:"var(--cream)", fontSize:13,
            fontWeight:600, cursor:"pointer", fontFamily:"var(--font-body)", opacity:email.trim()?1:0.5 }}>Add</button>
        </div>
        {msg && <div style={{ fontSize:12, color:"var(--coral)" }}>{msg}</div>}
        {collabs.length > 0 && (
          <div style={{ borderTop:"1px solid var(--sand)", paddingTop:16 }}>
            <div style={{ fontSize:11, fontWeight:600, color:"#999", letterSpacing:"0.06em",
              textTransform:"uppercase", marginBottom:10 }}>Current collaborators</div>
            {collabs.map(c => (
              <div key={c.user_id} style={{ display:"flex", alignItems:"center",
                justifyContent:"space-between", padding:"8px 0", borderBottom:"1px solid #f5f5f5" }}>
                <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                  {c.picture ? <img src={c.picture} alt="" referrerPolicy="no-referrer"
                    style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover" }} />
                  : <div style={{ width:28, height:28, borderRadius:"50%", background:"var(--coral)",
                      display:"flex", alignItems:"center", justifyContent:"center",
                      fontSize:12, color:"var(--cream)", fontWeight:700 }}>{(c.name||c.email||"?")[0].toUpperCase()}</div>}
                  <div>
                    <div style={{ fontSize:13, fontWeight:500, color:"var(--ink)" }}>{c.name||c.email}</div>
                    <div style={{ fontSize:11, color:"#999" }}>{c.role}</div>
                  </div>
                </div>
                <button onClick={()=>handleRemove(c.user_id)} style={{ background:"none", border:"none",
                  color:"#ccc", fontSize:12, cursor:"pointer", fontFamily:"var(--font-body)" }}
                  onMouseEnter={e=>e.target.style.color="var(--coral)"} onMouseLeave={e=>e.target.style.color="#ccc"}>
                  Remove</button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div style={{ display:"flex", justifyContent:"flex-end", marginTop:24 }}>
        <button onClick={onClose} style={{ background:"none", border:"1.5px solid var(--sand)", borderRadius:8,
          padding:"9px 20px", color:"var(--ink)", fontSize:13, cursor:"pointer", fontFamily:"var(--font-body)" }}>
          Done</button>
      </div>
    </ModalWrap>
  );
}

// ─── Three Dots Menu ──────────────────────────────────────────────────────────
function ThreeDotsMenu({ onPull, onSearch, onLinkedInSearch, onCompaniesSearch, onShare, onExport, onCopy, onUpload, kind }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const options = [
    { label:"Pull from Database", icon: kind === "linkedin" ? "🔗" : kind === "internships" ? "🎓" : "🗄️", onClick:onPull },
    ...(kind !== "linkedin" && kind !== "internships" ? [{ label:"Start Search", icon:"🔍", onClick:onSearch }] : []),
    ...(kind === "linkedin"     ? [{ label:"Start People Search",     icon:"🔗", onClick:onLinkedInSearch  }] : []),
    ...(kind === "internships"  ? [{ label:"Start Internship Search", icon:"🎓", onClick:onCompaniesSearch }] : []),
    { label:"Push Spreadsheet", icon:"📤", onClick:onUpload },
    { label:"Share Database", icon:"👥", onClick:onShare },
    { label:"Export to Excel", icon:"⬇️", onClick:onExport },
    { label:"Copy Table",      icon:"📋", onClick:onCopy },
  ];
  return (
    <div ref={ref} style={{ position:"relative" }}>
      <button onClick={()=>setOpen(!open)} style={{ background:"none", border:"1.5px solid var(--sand)",
        borderRadius:8, width:36, height:36, display:"flex", alignItems:"center", justifyContent:"center",
        cursor:"pointer", fontSize:18, color:"#666", transition:"all 0.15s" }}
        onMouseEnter={e=>{ e.currentTarget.style.background="var(--cream)"; e.currentTarget.style.borderColor="#ccc"; }}
        onMouseLeave={e=>{ e.currentTarget.style.background="none"; e.currentTarget.style.borderColor="#e8e8e8"; }}>
        ⋯
      </button>
      {open && (
        <div style={{ position:"absolute", top:"100%", right:0, zIndex:200, background:"var(--cream-light)",
          border:"1px solid var(--sand)", borderRadius:12, boxShadow:"0 8px 30px rgba(0,0,0,0.12)",
          minWidth:200, marginTop:6, overflow:"hidden" }}>
          {options.map(opt => (
            <button key={opt.label} onClick={()=>{ opt.onClick(); setOpen(false); }} style={{
              display:"flex", alignItems:"center", gap:10, width:"100%", padding:"11px 16px",
              background:"none", border:"none", cursor:"pointer", fontSize:13, color:"#333",
              fontFamily:"var(--font-body)", transition:"background 0.1s", textAlign:"left" }}
              onMouseEnter={e=>e.currentTarget.style.background="#f9f9f9"}
              onMouseLeave={e=>e.currentTarget.style.background="none"}>
              <span>{opt.icon}</span>{opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Add Column Inline ────────────────────────────────────────────────────────
function AddColInline({ onAddCol }) {
  const [show, setShow] = useState(false);
  const [name, setName] = useState("");
  if (!show) return (
    <button onClick={()=>setShow(true)} style={{ background:"none", border:"1.5px dashed #d0d0d0",
      borderRadius:5, padding:"2px 10px", color:"#aaa", fontSize:11, cursor:"pointer",
      fontFamily:"var(--font-body)", whiteSpace:"nowrap" }}>+ Col</button>
  );
  return (
    <div style={{ display:"flex", gap:4, alignItems:"center" }}>
      <input autoFocus value={name} onChange={e=>setName(e.target.value)}
        onKeyDown={e=>{ if(e.key==="Enter"){ onAddCol(name.trim()); setName(""); setShow(false); } if(e.key==="Escape") setShow(false); }}
        placeholder="Column name"
        style={{ width:90, padding:"3px 7px", border:"1.5px solid var(--coral)", borderRadius:5, fontSize:11, outline:"none" }} />
      <button onClick={()=>{ onAddCol(name.trim()); setName(""); setShow(false); }}
        style={{ background:"var(--coral)", border:"none", borderRadius:5, padding:"3px 7px", color:"var(--cream)", fontSize:11, cursor:"pointer" }}>+</button>
    </div>
  );
}

// ─── Spreadsheet Grid ─────────────────────────────────────────────────────────
function SpreadsheetGrid({
  entries, columns, setColumns,
  onDeleteRow, onDeleteCol, onAddCol, onRenameCol, isViewer,
  // Cell editing (lifted to parent)
  selectedCell, onCellClick,
  editCell, editVal, onEditValChange, onCellDoubleClick, onCellCommit,
  // Feedback
  savedCells, errorCells,
  // Range selection for Ctrl+C
  isCellSelected, onCellMouseDown, onCellMouseEnter,
  // Column resize
  colWidths, onColResize,
  // Row selection
  selectedRows, onRowSelect,
  // Add row
  onAddRow,
  // Grid ref for keyboard focus
  gridRef,
  onKeyDown,
}) {
  const [editColHeader, setEditColHeader] = useState(null);
  const [newColName,    setNewColName]    = useState("");
  const [dragCol,       setDragCol]       = useState(null);
  const [dragOverCol,   setDragOverCol]   = useState(null);

  const getW = (col) => colWidths[col] || DEFAULT_COL_WIDTH;

  const handleResizeMouseDown = (e, col) => {
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX, startW = getW(col);
    const onMove = (me) => onColResize(col, Math.max(48, startW + me.clientX - startX));
    const onUp   = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleDragStart = (col) => setDragCol(col);
  const handleDragOver  = (e, col) => { e.preventDefault(); setDragOverCol(col); };
  const handleDrop      = (col) => {
    if (!dragCol || dragCol === col) { setDragCol(null); setDragOverCol(null); return; }
    const nc = [...columns], fi = nc.indexOf(dragCol), ti = nc.indexOf(col);
    nc.splice(fi, 1); nc.splice(ti, 0, dragCol);
    setColumns(nc); setDragCol(null); setDragOverCol(null);
  };

  const startRenameCol   = (col) => { setEditColHeader(col); setNewColName(col); };
  const confirmRenameCol = () => {
    if (newColName.trim() && newColName.trim() !== editColHeader) onRenameCol(editColHeader, newColName.trim());
    setEditColHeader(null);
  };

  return (
    <div ref={gridRef} tabIndex={0} onKeyDown={onKeyDown} style={{ flex:1, overflow:"auto", outline:"none" }}>
      <table style={{ borderCollapse:"collapse", fontSize:13, fontFamily:"var(--font-body)",
        minWidth:"100%", tableLayout:"fixed" }}>
        <colgroup>
          <col style={{ width:ROW_NUM_W }} />
          {columns.map(col => <col key={col} style={{ width:getW(col) }} />)}
          {!isViewer && <col style={{ width:90 }} />}
        </colgroup>
        <thead>
          <tr>
            {/* Corner */}
            <th style={{ background:"var(--cream)", borderRight:"2px solid #d0d0d0",
              borderBottom:"2px solid #c8c8c8", position:"sticky", top:0, left:0,
              zIndex:20, width:ROW_NUM_W, boxSizing:"border-box" }} />
            {columns.map((col, ci) => (
              <th key={col}
                draggable={!isViewer && !editColHeader}
                onDragStart={() => handleDragStart(col)}
                onDragOver={(e) => handleDragOver(e, col)}
                onDrop={() => handleDrop(col)}
                style={{
                  padding:`0 ${ROW_NUM_W === 52 ? 10 : 12}px 0 10px`, height:ROW_H,
                  background: dragOverCol===col ? "rgba(238,104,94,0.1)" : "var(--cream)",
                  borderRight: ci === 0 ? "2px solid #d0d0d0" : "1px solid #d8d8d8",
                  borderBottom:"2px solid #c8c8c8",
                  textAlign:"left", fontWeight:700, color:"#555", fontSize:11,
                  letterSpacing:"0.05em", textTransform:"uppercase",
                  position:"sticky", top:0,
                  zIndex:9,
                  cursor: isViewer ? "default" : "grab", userSelect:"none",
                  boxSizing:"border-box", overflow:"hidden", whiteSpace:"nowrap",
                  transition:"background 0.12s",
                }}>
                {editColHeader === col ? (
                  <input autoFocus value={newColName} onChange={e=>setNewColName(e.target.value)}
                    onBlur={confirmRenameCol}
                    onKeyDown={e=>{ if(e.key==="Enter") confirmRenameCol(); if(e.key==="Escape") setEditColHeader(null); }}
                    style={{ border:"none", outline:"none", fontSize:11, fontWeight:700, textTransform:"uppercase",
                      letterSpacing:"0.05em", background:"transparent", width:"100%", fontFamily:"var(--font-body)" }} />
                ) : (
                  <div style={{ display:"flex", alignItems:"center", height:"100%", position:"relative", gap:4 }}>
                    <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:1 }}
                      onDoubleClick={() => !isViewer && startRenameCol(col)}>{col}</span>
                    {!isViewer && (
                      <button onClick={()=>onDeleteCol(col)} style={{ background:"none", border:"none",
                        color:"#ccc", cursor:"pointer", fontSize:13, padding:"0 2px", lineHeight:1,
                        flexShrink:0, opacity:0 }} className="col-del-btn">×</button>
                    )}
                    {!isViewer && (
                      <div onMouseDown={(e) => handleResizeMouseDown(e, col)}
                        style={{ position:"absolute", right:0, top:0, bottom:0, width:5, cursor:"col-resize", zIndex:3 }}
                        onMouseEnter={e => e.currentTarget.style.background="rgba(238,104,94,0.4)"}
                        onMouseLeave={e => e.currentTarget.style.background="transparent"} />
                    )}
                  </div>
                )}
              </th>
            ))}
            {!isViewer && (
              <th style={{ background:"var(--cream)", borderBottom:"2px solid #c8c8c8",
                position:"sticky", top:0, zIndex:9, padding:"0 8px", height:ROW_H }}>
                <AddColInline onAddCol={onAddCol} />
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, rowIdx) => {
            const rowSel = selectedRows.has(entry.id);
            return (
              <tr key={entry.id} style={{ borderBottom:"1.5px solid var(--sand)" }}>
                {/* Row number gutter */}
                <td onClick={() => !isViewer && onRowSelect(entry.id)}
                  className="row-num-cell"
                  style={{
                    background: rowSel ? "rgba(238,104,94,0.12)" : "var(--cream)",
                    borderRight:"2px solid #d0d0d0",
                    color: rowSel ? "var(--coral)" : "#bbb",
                    fontSize:11, textAlign:"right", padding:"0 6px 0 4px",
                    position:"sticky", left:0, height:ROW_H, verticalAlign:"middle",
                    cursor: isViewer ? "default" : "pointer",
                    userSelect:"none", zIndex:5, width:ROW_NUM_W, boxSizing:"border-box",
                  }}>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"flex-end", gap:3 }}>
                    {rowSel
                      ? <span style={{ fontSize:13, color:"var(--coral)", fontWeight:700 }}>✓</span>
                      : <>
                          <span className="row-num-label">{rowIdx+1}</span>
                          {!isViewer && (
                            <button onClick={e=>{e.stopPropagation();onDeleteRow(entry.id);}}
                              className="row-del-btn"
                              style={{ background:"none", border:"none", color:"transparent",
                                cursor:"pointer", fontSize:14, padding:0, lineHeight:1, flexShrink:0 }}>×</button>
                          )}
                        </>
                    }
                  </div>
                </td>
                {columns.map((col, ci) => {
                  const isEditing  = editCell?.entryId === entry.id && editCell?.col === col;
                  const isFocused  = selectedCell?.rowIdx === rowIdx && selectedCell?.colIdx === ci;
                  const isRange    = !isEditing && isCellSelected && isCellSelected(rowIdx, ci);
                  const cellKey    = `${entry.id}-${col}`;
                  const isSaved    = savedCells.has(cellKey);
                  const isErr      = errorCells.has(cellKey);
                  const val        = entry.data?.[col] ?? "";

                  const bg =
                    isEditing  ? "#fffcfe" :
                    isSaved    ? "rgba(34,197,94,0.16)" :
                    isErr      ? "rgba(239,68,68,0.13)" :
                    isFocused  ? "rgba(238,104,94,0.07)" :
                    isRange    ? "rgba(238,104,94,0.05)" :
                    rowSel     ? "rgba(238,104,94,0.04)" :
                    "#fff";

                  const outlineVal =
                    isEditing  ? "2px solid var(--coral)" :
                    isFocused  ? "2px solid rgba(238,104,94,0.55)" :
                    isRange    ? "1px solid rgba(238,104,94,0.2)" : "none";

                  const href = toHref(val);

                  return (
                    <td key={col}
                      data-entry-id={entry.id}
                      data-col={col}
                      style={{
                        padding:0,
                        borderRight: ci === 0 ? "2px solid #d0d0d0" : "1.5px solid var(--sand)",
                        background: bg,
                        outline: outlineVal, outlineOffset:"-1px",
                        cursor: isViewer ? "default" : "text",
                        height:ROW_H, verticalAlign:"middle", userSelect:"none",
                        boxSizing:"border-box",
                        transition: (isSaved||isErr) ? "background 0.25s" : "none",
                      }}
                      onMouseDown={(e) => { if(onCellMouseDown) onCellMouseDown(entry.id, col, e); }}
                      onMouseEnter={() => { if(onCellMouseEnter) onCellMouseEnter(entry.id, col); }}
                      onClick={() => { if(!isViewer) { onCellClick(rowIdx, ci, entry.id, col); gridRef.current?.focus(); } }}
                      onDoubleClick={() => { if(!isViewer) onCellDoubleClick(entry.id, col, val); }}>
                      {isEditing ? (
                        <input autoFocus value={editVal}
                          onChange={e => onEditValChange(e.target.value)}
                          onBlur={() => onCellCommit("blur")}
                          onKeyDown={e => {
                            if      (e.key==="Escape")    { e.preventDefault(); onCellCommit("escape"); }
                            else if (e.key==="Tab")       { e.preventDefault(); onCellCommit(e.shiftKey?"shift-tab":"tab"); }
                            else if (e.key==="Enter")     { e.preventDefault(); onCellCommit("enter"); }
                            else if (e.key==="ArrowDown") { e.preventDefault(); onCellCommit("enter"); }
                            else if (e.key==="ArrowUp")   { e.preventDefault(); onCellCommit("up"); }
                          }}
                          style={{ width:"100%", height:ROW_H, padding:"0 10px", border:"none", outline:"none",
                            fontSize:13, fontFamily:"var(--font-body)", background:"transparent",
                            boxSizing:"border-box", color: col==="email" ? "var(--coral)" : "#111" }} />
                      ) : (
                        <div style={{ padding:"0 10px", height:ROW_H, display:"flex", alignItems:"center",
                          overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap",
                          color: col==="email" ? "var(--coral)" : "#333", fontWeight: col==="email" ? 500 : 400 }}>
                          {href ? (
                            <a href={href} target="_blank" rel="noreferrer"
                              onClick={e => e.stopPropagation()}
                              style={{ color:"var(--coral)", textDecoration:"underline",
                                overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                              {val}
                            </a>
                          ) : val}
                        </div>
                      )}
                    </td>
                  );
                })}
                {!isViewer && <td style={{ height:ROW_H }} />}
              </tr>
            );
          })}
          {/* Empty rows — same height and grid lines as data rows */}
          {Array.from({ length: EMPTY_ROWS }).map((_, i) => (
            <tr key={`e-${i}`}
              className={i === 0 && !isViewer ? "empty-row-add" : ""}
              onClick={() => i === 0 && !isViewer && onAddRow && onAddRow()}
              style={{ borderBottom:"1.5px solid var(--sand)", height:ROW_H,
                cursor: i === 0 && !isViewer ? "pointer" : "default" }}>
              <td style={{ background:"var(--cream)", borderRight:"2px solid #d0d0d0", color:"#ddd",
                fontSize:11, textAlign:"right", padding:"0 6px",
                position:"sticky", left:0, height:ROW_H, zIndex:5 }}>
                {i === 0 && !isViewer
                  ? <span className="empty-row-hint" style={{ fontSize:13, color:"#d0d0d0" }}>+</span>
                  : entries.length + i + 1}
              </td>
              {columns.map((col, ci) => (
                <td key={col} style={{
                  borderRight: ci === 0 ? "2px solid #d0d0d0" : "1.5px solid var(--sand)",
                  height:ROW_H, background:"var(--cream-light)",
                }}>
                  {i === 0 && ci === 0 && !isViewer && (
                    <span className="empty-row-hint" style={{ padding:"0 10px", color:"#ccc", fontSize:12, userSelect:"none" }}>
                      Click to add a row…
                    </span>
                  )}
                </td>
              ))}
              {!isViewer && <td />}
            </tr>
          ))}
        </tbody>
      </table>
      <style>{`
        tbody .row-num-cell:hover { background: rgba(238,104,94,0.07) !important; }
        tbody .row-num-cell:hover .row-del-btn { color: #ccc !important; }
        tbody .row-num-cell:hover .row-del-btn:hover { color: var(--coral) !important; }
        thead th:hover .col-del-btn { opacity: 1 !important; }
        tbody tr.empty-row-add:hover td { background: #fafafa !important; }
        tbody tr.empty-row-add:hover .empty-row-hint { color: #bbb !important; }
      `}</style>
    </div>
  );
}

// ─── Spreadsheet Page ─────────────────────────────────────────────────────────
export default function SpreadsheetPage() {
  const { dbId }        = useParams();
  const { user, token } = useAuth();
  const navigate        = useNavigate();

  const [db,       setDb]       = useState(null);
  const [entries,  setEntries]  = useState([]);
  const [columns,  setColumns]  = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [filters,  setFilters]  = useState({});
  const [liFilters,setLiFilters]= useState({});
  const [modal,    setModal]    = useState(null);
  const [colWidths,setColWidths]= useState(() => {
    try { return JSON.parse(localStorage.getItem(`reachct-colwidths-${dbId}`) || '{}'); } catch { return {}; }
  });

  // Cell selection / editing
  const [selectedCell,  setSelectedCell]  = useState(null); // { rowIdx, colIdx, entryId, col }
  const [editCell,      setEditCell]      = useState(null); // { entryId, col }
  const [editVal,       setEditVal]       = useState("");
  const [editOrigVal,   setEditOrigVal]   = useState("");

  // Save feedback
  const [savedCells,  setSavedCells]  = useState(new Set());
  const [errorCells,  setErrorCells]  = useState(new Set());

  // Undo
  const [lastEdit, setLastEdit] = useState(null); // { entryId, col, oldVal }

  // Bulk row selection
  const [selectedRows, setSelectedRows] = useState(new Set());

  // Range selection (Ctrl+C)
  const [selection,   setSelection]   = useState(null);
  const [isSelecting, setIsSelecting] = useState(false);

  const gridRef        = useRef(null);
  const newRowFocusRef = useRef(false);
  const isViewer = db?.role === "viewer";

  // ── Persist column widths across reloads (cosmetic, per-browser only) ─────
  useEffect(() => {
    if (Object.keys(colWidths).length > 0) localStorage.setItem(`reachct-colwidths-${dbId}`, JSON.stringify(colWidths));
  }, [colWidths, dbId]);

  // ── Column derivation with canonical order (fallback for legacy DBs / self-heal) ──
  const deriveColumns = useCallback((rows, kind) => {
    const priority = kind === "linkedin" ? LINKEDIN_PRIORITY
                   : kind === "internships" ? INTERNSHIPS_PRIORITY
                   : MAPS_PRIORITY;
    const allKeys  = new Set();
    rows.forEach(r => Object.keys(r.data||{}).forEach(k => allKeys.add(k)));
    const ordered = priority.filter(k => allKeys.has(k));
    const extras  = [...allKeys].filter(k => !priority.includes(k));
    return [...ordered, ...extras];
  }, []);

  // ── Persist the column list to the backend (source of truth, shared across collaborators) ──
  const persistColumns = useCallback(async (id, cols) => {
    try {
      await fetch(`${API}/api/databases/${id}/columns`, {
        method:"PUT",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ columns: cols }),
      });
    } catch {}
  }, [token]);

  // ── Data fetching ──────────────────────────────────────────────────────────
  const fetchAll = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [dbRes, entRes] = await Promise.all([
        fetch(`${API}/api/databases`,             { headers:{Authorization:`Bearer ${token}`} }),
        fetch(`${API}/api/databases/${dbId}/entries`, { headers:{Authorization:`Bearer ${token}`} }),
      ]);
      const dbs  = await dbRes.json();
      const rows = await entRes.json();
      const theDb = (Array.isArray(dbs)?dbs:[]).find(d=>String(d.id)===String(dbId)) || null;
      setDb(theDb);
      const safe    = Array.isArray(rows)?rows:[];
      setEntries(safe);

      // The persisted column list on the database is the source of truth — it survives
      // even when there's no row data for a column yet. Still scan actual row data for
      // any stray keys not in that list (legacy DBs from before this existed, or bulk
      // imports) and fold those in, self-healing the persisted list going forward.
      const persisted = Array.isArray(theDb?.columns) ? theDb.columns : [];
      const derived   = deriveColumns(safe, theDb?.kind);
      const fallback  = theDb?.kind === "linkedin" ? LINKEDIN_PRIORITY
                      : theDb?.kind === "internships" ? INTERNSHIPS_PRIORITY
                      : MAPS_PRIORITY;

      let finalColumns;
      if (persisted.length > 0) {
        const extras = derived.filter(c => !persisted.includes(c));
        finalColumns = [...persisted, ...extras];
      } else if (derived.length > 0) {
        finalColumns = derived;
      } else {
        finalColumns = fallback;
      }
      setColumns(finalColumns);

      if (theDb && theDb.role !== "viewer" && JSON.stringify(finalColumns) !== JSON.stringify(persisted)) {
        persistColumns(theDb.id, finalColumns);
      }
    } catch {}
    if (!silent) setLoading(false);
  }, [dbId, token, deriveColumns, persistColumns]);

  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    fetchAll();
    fetch(`${API}/api/filters`).then(r=>r.json()).then(setFilters).catch(()=>{});
    fetch(`${API}/api/linkedin/filters`, { headers:{Authorization:`Bearer ${token}`} }).then(r=>r.json()).then(setLiFilters).catch(()=>{});
  }, [dbId, token]);

  // ── Background sync: pick up collaborators' edits without a manual reload ──
  // Skipped while actively editing/loading/in a modal so a poll can't yank the
  // grid out from under an in-progress action.
  const skipPollRef = useRef(false);
  useEffect(() => {
    skipPollRef.current = !!(editCell || modal || loading);
  }, [editCell, modal, loading]);

  useEffect(() => {
    if (!token) return;
    const interval = setInterval(() => {
      if (skipPollRef.current) return;
      fetchAll({ silent: true });
    }, 8000);
    return (
    ) => clearInterval(interval);
  }, [token, dbId, fetchAll]);

  // ── Save a cell value ──────────────────────────────────────────────────────
  const saveCell = useCallback(async (entryId, col, val) => {
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;
    const oldVal = entry.data?.[col] ?? "";
    if (val === oldVal) return;
    const cellKey = `${entryId}-${col}`;
    try {
      // Send only the changed field — the backend merges it into the row's JSONB data.
      // Sending the whole row (built from this client's possibly-stale copy) would
      // silently clobber a different field a collaborator changed in the meantime.
      const res = await fetch(`${API}/api/databases/${dbId}/entries/${entryId}`, {
        method:"PATCH",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ data: { [col]: val } }),
      });
      if (res.status === 404) {
        // Row was deleted by another collaborator — drop it locally instead of
        // splicing the error body in as if it were the updated entry.
        setEntries(prev => prev.filter(e => e.id !== entryId));
        throw new Error("row deleted");
      }
      if (!res.ok) throw new Error("save failed");
      const updated = await res.json();
      setEntries(prev => prev.map(e => e.id===entryId ? updated : e));
      setLastEdit({ entryId, col, oldVal });
      setSavedCells(prev => { const s = new Set(prev); s.add(cellKey); return s; });
      setTimeout(() => setSavedCells(prev => { const s = new Set(prev); s.delete(cellKey); return s; }), 1100);
    } catch {
      setErrorCells(prev => { const s = new Set(prev); s.add(cellKey); return s; });
      setTimeout(() => setErrorCells(prev => { const s = new Set(prev); s.delete(cellKey); return s; }), 1800);
    }
  }, [entries, dbId, token]);

  // ── Navigate to a cell ────────────────────────────────────────────────────
  const navTo = useCallback((rowIdx, colIdx) => {
    const r = Math.max(0, Math.min(rowIdx, entries.length - 1));
    const c = Math.max(0, Math.min(colIdx, columns.length - 1));
    const entry = entries[r];
    if (entry) setSelectedCell({ rowIdx:r, colIdx:c, entryId:entry.id, col:columns[c] });
  }, [entries, columns]);

  // ── Commit an edit and optionally navigate ─────────────────────────────────
  const handleCellCommit = useCallback(async (direction) => {
    if (!editCell) return;
    const { rowIdx, colIdx } = selectedCell || { rowIdx:0, colIdx:0 };

    if (direction !== "escape") {
      await saveCell(editCell.entryId, editCell.col, editVal);
    }

    setEditCell(null);
    setEditVal("");
    setEditOrigVal("");
    gridRef.current?.focus();

    if      (direction === "tab")       colIdx === columns.length - 1 ? navTo(rowIdx + 1, 0) : navTo(rowIdx, colIdx + 1);
    else if (direction === "shift-tab") colIdx === 0 ? navTo(rowIdx - 1, columns.length - 1) : navTo(rowIdx, colIdx - 1);
    else if (direction === "enter")     navTo(rowIdx + 1, colIdx);
    else if (direction === "up")        navTo(rowIdx - 1, colIdx);
    // blur: keep selection where it is
  }, [editCell, editVal, selectedCell, saveCell, navTo]);

  // ── Enter edit mode ────────────────────────────────────────────────────────
  const startEdit = useCallback((entryId, col, val, replaceWith = null) => {
    setEditCell({ entryId, col });
    setEditVal(replaceWith !== null ? replaceWith : (val ?? ""));
    setEditOrigVal(val ?? "");
  }, []);

  // ── Keyboard handler on grid container ────────────────────────────────────
  const handleGridKeyDown = useCallback((e) => {
    // Don't steal events from any input/textarea (AddColInline, header rename, etc.)
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (editCell) return; // cell input handles its own keys
    if (modal)    return; // modal is open

    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      if (lastEdit && !isViewer) {
        const { entryId, col, oldVal } = lastEdit;
        saveCell(entryId, col, oldVal);
        setLastEdit(null);
      }
      return;
    }

    if (!selectedCell) return;
    const { rowIdx, colIdx, entryId, col } = selectedCell;

    if (e.key === "ArrowRight" || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();
      if (e.key === "Tab" && colIdx === columns.length - 1) navTo(rowIdx + 1, 0);
      else navTo(rowIdx, colIdx + 1);
    } else if (e.key === "ArrowLeft" || (e.key === "Tab" && e.shiftKey)) {
      e.preventDefault();
      if (e.key === "Tab" && colIdx === 0) navTo(rowIdx - 1, columns.length - 1);
      else navTo(rowIdx, colIdx - 1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault(); navTo(rowIdx + 1, colIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault(); navTo(rowIdx - 1, colIdx);
    } else if ((e.key === "Enter" || e.key === "F2") && !isViewer) {
      e.preventDefault();
      const entry = entries.find(en => en.id === entryId);
      if (entry) startEdit(entryId, col, entry.data?.[col] ?? "");
    } else if ((e.key === "Delete" || e.key === "Backspace") && !isViewer) {
      e.preventDefault();
      saveCell(entryId, col, "");
    } else if (e.key === "Escape") {
      setSelectedCell(null);
      setSelection(null);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !isViewer) {
      // Printable key: start editing and pre-load the character
      const entry = entries.find(en => en.id === entryId);
      if (entry) startEdit(entryId, col, entry.data?.[col] ?? "", e.key);
    }
  }, [editCell, modal, selectedCell, lastEdit, isViewer, entries, navTo, saveCell, startEdit]);

  // ── Ctrl+C / Ctrl+V range copy-paste ──────────────────────────────────────
  useEffect(() => {
    const handler = async (e) => {
      if (modal) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "c" && selection) {
        const minR = Math.min(selection.startRow, selection.endRow);
        const maxR = Math.max(selection.startRow, selection.endRow);
        const minC = Math.min(selection.startCol, selection.endCol);
        const maxC = Math.max(selection.startCol, selection.endCol);
        const selCols = columns.slice(minC, maxC+1);
        const data    = entries.slice(minR, maxR+1).map(entry => selCols.map(c => entry.data?.[c] || ""));
        await navigator.clipboard.writeText(data.map(r => r.join("\t")).join("\n")).catch(()=>{});
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "v" && selection && !isViewer) {
        try {
          const text  = await navigator.clipboard.readText();
          const lines = text.trim().split("\n").filter(l => l.trim());
          if (!lines.length) return;
          const pasteRows = lines.map(l => l.split("\t"));
          const startRow  = Math.min(selection.startRow, selection.endRow);
          const startCol  = Math.min(selection.startCol, selection.endCol);
          const updates   = [];
          for (let ri = 0; ri < pasteRows.length; ri++) {
            const ei = startRow + ri;
            if (ei >= entries.length) break;
            const entry   = entries[ei];
            const newData = { ...(entry.data||{}) };
            for (let ci = 0; ci < pasteRows[ri].length; ci++) {
              const cIdx = startCol + ci;
              if (cIdx < columns.length) newData[columns[cIdx]] = pasteRows[ri][ci];
            }
            updates.push({ id:entry.id, data:newData });
          }
          await Promise.all(updates.map(u =>
            fetch(`${API}/api/databases/${dbId}/entries/${u.id}`, {
              method:"PATCH",
              headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
              body:JSON.stringify({data:u.data}),
            })
          ));
          fetchAll();
        } catch {}
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selection, entries, columns, dbId, token, isViewer, modal]);

  // ── Mouse up (end range drag) ──────────────────────────────────────────────
  useEffect(() => {
    const h = () => setIsSelecting(false);
    window.addEventListener("mouseup", h);
    return () => window.removeEventListener("mouseup", h);
  }, []);

  // ── Range selection helpers ────────────────────────────────────────────────
  const getCellCoords = (entryId, col) => ({
    rowIdx: entries.findIndex(e => e.id === entryId),
    colIdx: columns.indexOf(col),
  });

  const isCellSelected = (rowIdx, colIdx) => {
    if (!selection) return false;
    const minR = Math.min(selection.startRow, selection.endRow);
    const maxR = Math.max(selection.startRow, selection.endRow);
    const minC = Math.min(selection.startCol, selection.endCol);
    const maxC = Math.max(selection.startCol, selection.endCol);
    return rowIdx >= minR && rowIdx <= maxR && colIdx >= minC && colIdx <= maxC;
  };

  const dragOriginRef = useRef(null);

  const handleCellMouseDown = (entryId, col, e) => {
    if (e.button !== 0) return;
    const { rowIdx, colIdx } = getCellCoords(entryId, col);
    setSelection({ startRow:rowIdx, startCol:colIdx, endRow:rowIdx, endCol:colIdx });
    setIsSelecting(true);
    dragOriginRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleCellMouseEnter = (entryId, col) => {
    if (!isSelecting) return;
    const { rowIdx, colIdx } = getCellCoords(entryId, col);
    setSelection(prev => prev ? { ...prev, endRow:rowIdx, endCol:colIdx } : null);
  };

  // Kept fresh every render so the auto-scroll loop below (which only restarts when
  // isSelecting flips) always calls the latest version instead of a stale closure.
  const handleCellMouseEnterRef = useRef(handleCellMouseEnter);
  useEffect(() => { handleCellMouseEnterRef.current = handleCellMouseEnter; });

  // ── Auto-scroll the grid while drag-selecting past its visible edge ───────
  // Range selection only expanded to cells the mouse physically entered, so dragging
  // to the bottom of the viewport and holding there couldn't reach rows below the fold.
  useEffect(() => {
    if (!isSelecting) return;
    const mousePos = { x: 0, y: 0 };
    let hasDragged = false;
    const DRAG_THRESHOLD = 6; // px — a click/double-click's mousedown+mouseup shouldn't count as a drag
    const onMove = (e) => {
      mousePos.x = e.clientX; mousePos.y = e.clientY;
      if (!hasDragged && dragOriginRef.current) {
        const dx = e.clientX - dragOriginRef.current.x, dy = e.clientY - dragOriginRef.current.y;
        if (Math.hypot(dx, dy) > DRAG_THRESHOLD) hasDragged = true;
      }
    };
    window.addEventListener("mousemove", onMove);

    const EDGE = 50, MAX_SPEED = 22;
    let raf;
    const tick = () => {
      const el = gridRef.current;
      if (el && hasDragged) {
        const rect = el.getBoundingClientRect();
        const { x, y } = mousePos;
        let scrolled = false;

        const distTop = y - rect.top, distBottom = rect.bottom - y;
        if (distBottom >= -EDGE && distBottom < EDGE) {
          el.scrollTop += MAX_SPEED * (1 - Math.max(distBottom, 0) / EDGE); scrolled = true;
        } else if (distTop >= -EDGE && distTop < EDGE) {
          el.scrollTop -= MAX_SPEED * (1 - Math.max(distTop, 0) / EDGE); scrolled = true;
        }

        const distLeft = x - rect.left, distRight = rect.right - x;
        if (distRight >= -EDGE && distRight < EDGE) {
          el.scrollLeft += MAX_SPEED * (1 - Math.max(distRight, 0) / EDGE); scrolled = true;
        } else if (distLeft >= -EDGE && distLeft < EDGE) {
          el.scrollLeft -= MAX_SPEED * (1 - Math.max(distLeft, 0) / EDGE); scrolled = true;
        }

        if (scrolled) {
          const hovered = document.elementFromPoint(x, y);
          const cellEl  = hovered && hovered.closest("[data-entry-id]");
          if (cellEl) handleCellMouseEnterRef.current(Number(cellEl.dataset.entryId), cellEl.dataset.col);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => { window.removeEventListener("mousemove", onMove); cancelAnimationFrame(raf); };
  }, [isSelecting]);

  // ── Cell click / double-click ──────────────────────────────────────────────
  const handleCellClick = (rowIdx, colIdx, entryId, col) => {
    // If already in edit mode on a different cell, blur will commit it first
    setSelectedCell({ rowIdx, colIdx, entryId, col });
    setSelectedRows(new Set()); // deselect rows when clicking a cell
  };

  const handleCellDoubleClick = (entryId, col, val) => {
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;
    startEdit(entryId, col, val);
  };

  // ── Row selection ──────────────────────────────────────────────────────────
  const handleRowSelect = (entryId) => {
    setSelectedCell(null);
    setSelectedRows(prev => {
      const s = new Set(prev);
      if (s.has(entryId)) s.delete(entryId); else s.add(entryId);
      return s;
    });
  };

  const handleBulkDelete = async () => {
    if (!selectedRows.size) return;
    if (!confirm(`Delete ${selectedRows.size} row${selectedRows.size>1?"s":""}?`)) return;
    await Promise.all([...selectedRows].map(id =>
      fetch(`${API}/api/databases/${dbId}/entries/${id}`, { method:"DELETE", headers:{Authorization:`Bearer ${token}`} })
    ));
    const newEntries = entries.filter(e => !selectedRows.has(e.id));
    setEntries(newEntries);
    setSelectedRows(new Set());
    // Columns are a persisted, independent list — deleting rows never touches them.
  };

  // ── Add row ───────────────────────────────────────────────────────────────
  const handleAddRow = useCallback(async () => {
    if (isViewer) return;
    const emptyData = {};
    columns.forEach(c => { emptyData[c] = ""; });
    try {
      await fetch(`${API}/api/databases/${dbId}/entries`, {
        method:"POST",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ rows:[emptyData] }),
      });
      newRowFocusRef.current = true;
      await fetchAll();
    } catch {}
  }, [columns, dbId, token, isViewer, fetchAll]);

  // Focus first cell of newly added row after fetchAll resolves
  useEffect(() => {
    if (newRowFocusRef.current && entries.length > 0 && columns.length > 0) {
      newRowFocusRef.current = false;
      const lastEntry = entries[entries.length - 1];
      setSelectedCell({ rowIdx:entries.length - 1, colIdx:0, entryId:lastEntry.id, col:columns[0] });
      startEdit(lastEntry.id, columns[0], lastEntry.data?.[columns[0]] ?? "");
      gridRef.current?.focus();
    }
  }, [entries]);

  // ── Single row delete ──────────────────────────────────────────────────────
  const handleDeleteRow = useCallback(async (entryId) => {
    await fetch(`${API}/api/databases/${dbId}/entries/${entryId}`, {
      method:"DELETE", headers:{Authorization:`Bearer ${token}`},
    });
    const newEntries = entries.filter(e => e.id !== entryId);
    setEntries(newEntries);
    // Columns are a persisted, independent list — deleting a row never touches them.
  }, [entries, dbId, token]);

  // ── Column ops ────────────────────────────────────────────────────────────
  const handleDeleteCol = useCallback(async (col) => {
    if (!confirm(`Delete column "${col}"?`)) return;
    try {
      // Single atomic bulk-delete on the server — avoids the old per-row PATCH
      // loop, where a row deleted by another collaborator mid-loop could corrupt
      // local state with a 404 error body mistaken for the updated row.
      await fetch(`${API}/api/databases/${dbId}/columns/${encodeURIComponent(col)}`, {
        method:"DELETE", headers:{Authorization:`Bearer ${token}`},
      });
    } catch { return; }
    setEntries(prev => prev.map(e => {
      if (!e.data || !(col in e.data)) return e;
      const data = { ...e.data };
      delete data[col];
      return { ...e, data };
    }));
    setColumns(prev => prev.filter(c => c !== col));
  }, [dbId, token]);

  const handleAddCol = useCallback((colName) => {
    if (!colName || columns.includes(colName)) return;
    const next = [...columns, colName];
    setColumns(next);
    persistColumns(dbId, next);
  }, [columns, dbId, persistColumns]);

  const handleReorderCols = useCallback((next) => {
    setColumns(next);
    persistColumns(dbId, next);
  }, [dbId, persistColumns]);

  const handleRenameCol = useCallback(async (oldName, newName) => {
    try {
      const res = await fetch(`${API}/api/databases/${dbId}/rename-column`, {
        method:"POST",
        headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({old_name:oldName, new_name:newName}),
      });
      // Only reflect the rename locally once the server confirms it — otherwise this
      // client's view would silently diverge from the actual server/collaborator state.
      if (!res.ok) return;
      setEntries(prev => prev.map(entry => {
        const data = { ...(entry.data||{}) };
        if (oldName in data) { data[newName] = data[oldName]; delete data[oldName]; }
        return { ...entry, data };
      }));
      setColumns(prev => prev.map(c => c===oldName ? newName : c));
    } catch {}
  }, [dbId, token]);

  // ── Pull / Upload / Search / Export / Copy ─────────────────────────────────
  const handlePull = async (params) => {
    if (db?.kind === "linkedin") {
      const res  = await fetch(`${API}/api/linkedin/pull`, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify(params),
      });
      const data = await res.json();
      const rows = (data.results||[]).map(r => ({
        full_name:r.full_name||"", job_title:r.job_title||"", profile_title:r.profile_title||"",
        company:r.company||"", email:r.email||"", linkedin_url:r.linkedin_url||"", location:r.location||"",
      }));
      if (rows.length) await fetch(`${API}/api/databases/add-rows`, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ db_id:Number(dbId), rows }),
      });
      fetchAll(); return;
    }
    if (db?.kind === "internships") {
      const qs = new URLSearchParams();
      if (params.internshipTypes?.length) params.internshipTypes.forEach(t => qs.append("internship_type", t));
      if (params.companies?.length)       params.companies.forEach(c => qs.append("company", c));
      if (params.cities?.length)          params.cities.forEach(c => qs.append("city", c));
      if (params.countries?.length)       params.countries.forEach(c => qs.append("country", c));
      const res  = await fetch(`${API}/api/linkedin/internships?${qs}`, { headers:{Authorization:`Bearer ${token}`} });
      const data = await res.json();
      const rows = (data.results||[]).map(r => ({
        internship:r.internship||"", internship_type:r.internship_type||"",
        company:r.company||"", email:r.email||"",
        company_website:r.company_website||"", linkedin_url:r.linkedin_url||"",
        city:r.city||"", country:r.country||"",
      }));
      if (rows.length) await fetch(`${API}/api/databases/add-rows`, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        body:JSON.stringify({ db_id:Number(dbId), rows }),
      });
      fetchAll(); return;
    }
    const res  = await fetch(`${API}/api/databases/${dbId}/pull`, {
      method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
      body:JSON.stringify(params),
    });
    const data = await res.json();
    if (data.columns) setColumns(prev => [...new Set([...prev, ...data.columns])]);
    fetchAll();
  };

  const handleUpload = async (file) => {
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch(`${API}/api/databases/${dbId}/upload`, { method:"POST", headers:{Authorization:`Bearer ${token}`}, body:fd });
    if (!res.ok) { const err=await res.json(); throw new Error(err.detail||"Upload failed"); }
    const data = await res.json();
    if (data.columns) setColumns(prev => [...new Set([...prev, ...data.columns])]);
    fetchAll(); return data;
  };

  const handleSearch = async (results) => {
    if (!results.length) return;
    const rows = results.map(r => ({ name:r.name||"", email:r.email||"", phone:r.phone||"",
      website:r.website||"", city:r.city||"", country:r.country||"", company_type:r.company_type||"" }));
    await fetch(`${API}/api/databases/${dbId}/entries`, {
      method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
      body:JSON.stringify({rows}),
    });
    setColumns(prev => [...new Set([...prev, "name","email","phone","website","city","country","company_type"])]);
    fetchAll();
  };

  const handleLinkedInSearch = async (results) => {
    if (!results.length) return;
    const rows = results.map(r => ({
      full_name:r.full_name||"", job_title:r.job_title||"", profile_title:r.profile_title||"",
      company:r.company||"", email:r.email||"", linkedin_url:r.linkedin_url||"", location:r.location||"",
    }));
    await fetch(`${API}/api/databases/${dbId}/entries`, {
      method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
      body:JSON.stringify({rows}),
    });
    setColumns(prev => [...new Set([...prev, ...LINKEDIN_PRIORITY])]);
    fetchAll();
  };

  const handleCompaniesSearch = async (results) => {
    if (!results.length) return;
    const rows = results.map(r => ({
      internship:r.internship||"", internship_type:r.internship_type||"",
      company:r.company||"", email:r.email||"",
      company_website:r.company_website||"", linkedin_url:r.linkedin_url||"",
      city:r.city||"", country:r.country||"",
    }));
    await fetch(`${API}/api/databases/${dbId}/entries`, {
      method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
      body:JSON.stringify({rows}),
    });
    setColumns(prev => [...new Set([...prev, ...INTERNSHIPS_PRIORITY])]);
    fetchAll();
  };

  const handleExport = async () => {
    try {
      const res = await fetch(`${API}/api/databases/${dbId}/export`, { headers:{Authorization:`Bearer ${token}`} });
      if (!res.ok) { alert("Export failed"); return; }
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url; a.download = `${db?.name||"database"}.xlsx`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch { alert("Export failed"); }
  };

  const handleCopy = () => {
    if (!entries.length) return;
    const tsv = [columns, ...entries.map(e => columns.map(c => e.data?.[c]||""))].map(r => r.join("\t")).join("\n");
    navigator.clipboard.writeText(tsv).then(() => alert("Copied! Paste into Google Sheets or Excel."));
  };

  // ── Loading state ──────────────────────────────────────────────────────────
  if (loading) return (
    <PageTransition>
      <div style={{ display:"flex", minHeight:"100vh", background:"var(--bg-night)",
        alignItems:"center", justifyContent:"center" }}>
        <div style={{ width:32, height:32, borderRadius:"50%", border:"3px solid rgba(246,235,217,0.2)",
          borderTopColor:"var(--coral)", animation:"spin 0.8s linear infinite" }} />
      </div>
    </PageTransition>
  );

  const kindLabel = db?.kind === "linkedin" ? "LinkedIn" : db?.kind === "internships" ? "Internships" : "Maps";
  const rangeActive = selection &&
    (selection.startRow !== selection.endRow || selection.startCol !== selection.endCol);

  return (
    <PageTransition>
    <div style={{ display:"flex", height:"100vh", background:"var(--cream)", overflow:"hidden" }}>
      <DashboardLeftPanel
        user={user}
        activePage="databases"
        onNav={(p) => {
          if (p === "/") navigate("/");
          else if (p === "databases") navigate("/dashboard");
          else if (p === "campaigns") navigate("/campaigns");
          else if (p === "templates") navigate("/templates");
          else if (p === "settings") navigate("/settings");
        }}
      />

      <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden" }}>
        {/* Top bar */}
        <div style={{ background:"var(--cream-light)", borderBottom:"1px solid #e0e0e0", padding:"0 16px",
          height:48, display:"flex", alignItems:"center", gap:10, flexShrink:0 }}>
          <button onClick={()=>navigate("/dashboard")} style={{ background:"none", border:"none",
            color:"#999", cursor:"pointer", fontSize:13, fontFamily:"var(--font-body)",
            display:"flex", alignItems:"center", gap:4, padding:"4px 8px", borderRadius:6 }}
            onMouseEnter={e=>{ e.currentTarget.style.color="#333"; e.currentTarget.style.background="var(--cream)"; }}
            onMouseLeave={e=>{ e.currentTarget.style.color="#999"; e.currentTarget.style.background="none"; }}>
            ← Databases
          </button>
          <div style={{ width:1, height:16, background:"#e8e8e8" }} />
          <h1 style={{ fontFamily:"var(--font-display)", fontSize:14, fontWeight:700,
            color:"var(--ink)", margin:0, flex:1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
            {db?.name||"Database"}
          </h1>
          {/* Kind badge */}
          <span style={{ fontSize:11, fontWeight:600,
            color: db?.kind==="linkedin" ? "#0a66c2" : db?.kind==="internships" ? "#9333ea" : "#16a34a",
            background: db?.kind==="linkedin" ? "rgba(10,102,194,0.09)" : db?.kind==="internships" ? "rgba(147,51,234,0.09)" : "rgba(22,163,74,0.09)",
            border: `1px solid ${db?.kind==="linkedin" ? "rgba(10,102,194,0.2)" : db?.kind==="internships" ? "rgba(147,51,234,0.2)" : "rgba(22,163,74,0.2)"}`,
            borderRadius:5, padding:"2px 8px", fontFamily:"var(--font-body)", flexShrink:0 }}>
            {kindLabel}
          </span>
          <span style={{ fontSize:12, color:"#bbb", flexShrink:0 }}>{entries.length} rows</span>
          <span style={{ fontSize:12, color:"#bbb", flexShrink:0 }}>{columns.length} cols</span>
          {/* Add row */}
          {!isViewer && (
            <button onClick={handleAddRow} style={{ background:"none", border:"1px solid #e0e0e0",
              borderRadius:7, padding:"5px 12px", color:"#555", fontSize:12, fontWeight:600,
              cursor:"pointer", fontFamily:"var(--font-body)", flexShrink:0, display:"flex",
              alignItems:"center", gap:5 }}
              onMouseEnter={e=>{ e.currentTarget.style.borderColor="var(--coral)"; e.currentTarget.style.color="var(--coral)"; }}
              onMouseLeave={e=>{ e.currentTarget.style.borderColor="var(--sand)"; e.currentTarget.style.color="#555"; }}>
              + Row
            </button>
          )}
          {/* Bulk delete */}
          {selectedRows.size > 0 && !isViewer && (
            <button onClick={handleBulkDelete} style={{ background:"var(--coral)", border:"none",
              borderRadius:7, padding:"5px 12px", color:"var(--cream)", fontSize:12, fontWeight:600,
              cursor:"pointer", fontFamily:"var(--font-body)", flexShrink:0 }}>
              Delete {selectedRows.size} row{selectedRows.size>1?"s":""}
            </button>
          )}
          {rangeActive && (
            <span style={{ fontSize:11, color:"#bbb", fontFamily:"var(--font-body)", flexShrink:0 }}>
              Ctrl+C · Ctrl+V
            </span>
          )}
          {!isViewer && (
            <ThreeDotsMenu
              onPull={()=>setModal("pull")}
              onSearch={()=>setModal("search")}
              onLinkedInSearch={()=>setModal("linkedin-search")}
              onCompaniesSearch={()=>setModal("companies-search")}
              onShare={()=>setModal("share")}
              onUpload={()=>setModal("upload")}
              onExport={handleExport}
              onCopy={handleCopy}
              kind={db?.kind}
            />
          )}
        </div>

        <SpreadsheetGrid
          entries={entries} columns={columns} setColumns={handleReorderCols}
          onDeleteRow={handleDeleteRow} onDeleteCol={handleDeleteCol}
          onAddCol={handleAddCol} onRenameCol={handleRenameCol}
          isViewer={isViewer}
          selectedCell={selectedCell}
          onCellClick={handleCellClick}
          editCell={editCell} editVal={editVal}
          onEditValChange={setEditVal}
          onCellDoubleClick={handleCellDoubleClick}
          onCellCommit={handleCellCommit}
          savedCells={savedCells} errorCells={errorCells}
          isCellSelected={isCellSelected}
          onCellMouseDown={handleCellMouseDown}
          onCellMouseEnter={handleCellMouseEnter}
          colWidths={colWidths} onColResize={(col, w) => setColWidths(prev => ({ ...prev, [col]:w }))}
          selectedRows={selectedRows} onRowSelect={handleRowSelect}
          onAddRow={handleAddRow}
          gridRef={gridRef}
          onKeyDown={handleGridKeyDown}
        />
      </div>

      {modal==="pull"             && <PullModal                   onClose={()=>setModal(null)} onPull={handlePull} filters={filters} kind={db?.kind} liFilters={liFilters} />}
      {modal==="upload"           && <UploadModal                 onClose={()=>setModal(null)} onUpload={handleUpload} />}
      {modal==="search"           && <SearchModal                 onClose={()=>setModal(null)} onSearch={handleSearch} token={token} />}
      {modal==="share"            && <CollaboratorModal           onClose={()=>setModal(null)} dbId={dbId} token={token} />}
      {modal==="linkedin-search"  && <LinkedInPeopleSearchModal   onClose={()=>setModal(null)} onDone={handleLinkedInSearch}  token={token} />}
      {modal==="companies-search" && <LinkedInCompaniesSearchModal onClose={()=>setModal(null)} onDone={handleCompaniesSearch} token={token} />}
    </div>
  </PageTransition>
  );
}
