import { useState, useEffect, useRef } from "react";
import { API } from "../styles.js";
import RichEditor from "./RichEditor.jsx";

const STEPS = ["Database", "Mode", "Write", "Create"];

const labelStyle = {
  display: "block", fontSize: 11, fontWeight: 600, color: "#7a6f66",
  letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 6,
  fontFamily: "var(--font-body)",
};
const inputStyle = {
  width: "100%", padding: "10px 14px", border: "1.5px solid var(--sand)",
  borderRadius: 10, fontSize: 14, fontFamily: "var(--font-body)",
  color: "var(--ink)", background: "#fff", outline: "none", boxSizing: "border-box",
};
const muted = { fontSize: 13, color: "#5a524c", fontFamily: "var(--font-body)", lineHeight: 1.5 };

const draftsUrl = (email) =>
  `https://mail.google.com/mail/${email ? `u/${encodeURIComponent(email)}/` : ""}#drafts`;

function StepDots({ step }) {
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
      {STEPS.map((label, i) => (
        <div key={label} style={{
          display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600,
          fontFamily: "var(--font-body)", color: i === step ? "var(--ink)" : "#9a8f85",
        }}>
          <span style={{
            width: 20, height: 20, borderRadius: "50%", display: "inline-flex",
            alignItems: "center", justifyContent: "center", fontSize: 11,
            background: i <= step ? "var(--coral)" : "var(--sand)", color: i <= step ? "#fff" : "var(--ink)",
          }}>{i + 1}</span>
          {label}
          {i < STEPS.length - 1 && <span style={{ color: "#cfc6bb", margin: "0 2px" }}>—</span>}
        </div>
      ))}
    </div>
  );
}

/**
 * Template campaign wizard: company DB → mode → author → create drafts.
 * Creates Gmail drafts only; nothing is sent.
 */
export default function CampaignWizard({ token, gmailEmail, onClose, onFinished }) {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const [step,      setStep]      = useState(0);
  const [databases, setDatabases] = useState(null);
  const [dbId,      setDbId]      = useState(null);
  const [preview,   setPreview]   = useState(null);
  const [mode,      setMode]      = useState("template");
  const [name,      setName]      = useState("");
  const [subject,   setSubject]   = useState("");
  const [body,      setBody]      = useState("");
  const [instructions, setInstructions] = useState("");
  const [brief,     setBrief]     = useState("");
  const [drafting,  setDrafting]  = useState(false);
  const [templates, setTemplates] = useState([]);
  const [error,     setError]     = useState("");
  const [job,       setJob]       = useState(null);
  const [creating,  setCreating]  = useState(false);
  const pollRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const res  = await fetch(`${API}/api/databases`, { headers });
        const data = await res.json();
        setDatabases(Array.isArray(data) ? data.filter(d => d.kind !== "linkedin" && d.kind !== "internships") : []);
      } catch { setDatabases([]); }
      try {
        const res  = await fetch(`${API}/api/templates`, { headers });
        const data = await res.json();
        setTemplates(Array.isArray(data) ? data : []);
      } catch {}
    })();
    return () => clearInterval(pollRef.current);
  }, []);

  const pickDatabase = async (id) => {
    setDbId(id); setPreview(null); setError("");
    try {
      const res  = await fetch(`${API}/api/campaigns/preview?database_id=${id}`, { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not read that database");
      setPreview(data);
    } catch (e) { setError(e.message); }
  };

  const applyTemplate = (id) => {
    const t = templates.find(x => String(x.id) === String(id));
    if (t) { setSubject(t.subject || ""); setBody(t.body || ""); }
  };

  const bodyEmpty = !body.replace(/<[^>]*>|&nbsp;|\s/g, "");
  const personalized = mode === "personalized";
  const tooMany   = preview && preview.with_email > preview.max_recipients;
  const tooManyPersonalized = personalized && preview && preview.with_email > preview.max_personalized;
  const canNext = [
    !!preview && preview.with_email > 0 && !tooMany,
    !tooManyPersonalized,
    personalized ? !!instructions.trim() : (!!subject.trim() && !bodyEmpty),
    true,
  ][step];

  const draftWithReachAI = async () => {
    setDrafting(true); setError("");
    try {
      const res  = await fetch(`${API}/api/campaigns/draft-template`, {
        method: "POST", headers, body: JSON.stringify({ database_id: dbId, brief }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "ReachAI could not draft that");
      setSubject(data.subject || ""); setBody(data.body || "");
    } catch (e) { setError(e.message); }
    setDrafting(false);
  };

  const poll = (jobId) => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API}/api/campaigns/jobs/${jobId}`, { headers });
        if (res.status === 404) {
          clearInterval(pollRef.current);
          setError("Lost track of the job (the server restarted). Check the campaign list for what was created.");
          return;
        }
        const data = await res.json();
        setJob(data);
        if (data.status === "done" || data.status === "error") {
          clearInterval(pollRef.current);
          onFinished?.();
        }
      } catch {}
    }, 1500);
  };

  const create = async () => {
    setCreating(true); setError("");
    try {
      const res  = await fetch(`${API}/api/campaigns`, {
        method: "POST", headers,
        body: JSON.stringify({ name, mode, database_id: dbId, subject, body, instructions }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Could not create the campaign");
      setJob({ ...data, processed: 0, created: 0, failed: 0 });
      poll(data.job_id);
    } catch (e) { setError(e.message); }
    setCreating(false);
  };

  const finished = job && (job.status === "done" || job.status === "error");
  const database = databases?.find(d => d.id === dbId);

  return (
    <section className="settings-card" style={{ marginBottom: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <h2 className="settings-card__title">New campaign</h2>
        {!job && <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>}
      </div>
      <p className="settings-card__sub">
        ReachCT creates one Gmail draft per recipient in <strong>{gmailEmail}</strong>. Nothing is sent —
        you review and send each draft from Gmail.
      </p>
      <StepDots step={job ? 3 : step} />

      {error && <div style={{ color: "var(--coral)", fontSize: 13, marginBottom: 12, fontFamily: "var(--font-body)" }}>{error}</div>}

      {!job && step === 0 && (
        <div>
          <label style={labelStyle}>Company database</label>
          {databases === null ? <p style={muted}>Loading…</p>
            : databases.length === 0 ? <p style={muted}>No company databases yet. Run a search and save the results to a database first.</p>
            : (
              <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
                {databases.map(d => (
                  <button key={d.id} type="button" onClick={() => pickDatabase(d.id)} style={{
                    textAlign: "left", padding: "12px 14px", borderRadius: 10, cursor: "pointer",
                    border: `2px solid ${dbId === d.id ? "var(--coral)" : "var(--sand)"}`,
                    background: dbId === d.id ? "rgba(232,0,90,0.06)" : "#fff", fontFamily: "var(--font-body)",
                  }}>
                    <div style={{ fontWeight: 700, color: "var(--ink)", fontSize: 14 }}>{d.name}</div>
                    <div style={{ fontSize: 12, color: "#7a6f66", marginTop: 2 }}>{d.entry_count ?? 0} rows</div>
                  </button>
                ))}
              </div>
            )}
          {preview && (
            <div style={{ ...muted, marginTop: 14 }}>
              <strong>{preview.with_email}</strong> recipient{preview.with_email === 1 ? "" : "s"} with an email
              {preview.without_email > 0 && <> · {preview.without_email} without an email will be skipped</>}
              {preview.duplicates > 0 && <> · {preview.duplicates} duplicate address{preview.duplicates === 1 ? "" : "es"} skipped</>}
              {preview.sample.length > 0 && (
                <div style={{ fontSize: 12, color: "#7a6f66", marginTop: 4 }}>
                  e.g. {preview.sample.map(s => s.to_email).join(", ")}
                </div>
              )}
              {preview.with_email === 0 && <div style={{ color: "var(--coral)", marginTop: 4 }}>This database has no emails to draft to.</div>}
              {tooMany && <div style={{ color: "var(--coral)", marginTop: 4 }}>
                Over the {preview.max_recipients}-recipient limit per campaign — split this database first.</div>}
            </div>
          )}
        </div>
      )}

      {!job && step === 1 && (
        <div>
          <label style={labelStyle}>Campaign type</label>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {[
              { id: "template",     title: "Template",     sub: "One email, one recipient per draft.", enabled: true },
              { id: "personalized", title: "Personalized",
                sub: preview?.reachai_configured === false
                  ? "ReachAI isn't configured on the server."
                  : `ReachAI writes each email from the row's data. Up to ${preview?.max_personalized ?? 50} recipients.`,
                enabled: preview?.reachai_configured !== false },
            ].map(m => (
              <button key={m.id} type="button" disabled={!m.enabled}
                onClick={() => m.enabled && setMode(m.id)} style={{
                  textAlign: "left", padding: "14px 16px", borderRadius: 10, width: 260,
                  cursor: m.enabled ? "pointer" : "not-allowed", opacity: m.enabled ? 1 : 0.5,
                  border: `2px solid ${mode === m.id ? "var(--coral)" : "var(--sand)"}`,
                  background: "#fff", fontFamily: "var(--font-body)",
                }}>
                <div style={{ fontWeight: 700, color: "var(--ink)" }}>{m.title}</div>
                <div style={{ fontSize: 12, color: "#7a6f66", marginTop: 2 }}>{m.sub}</div>
              </button>
            ))}
          </div>
          {tooManyPersonalized && (
            <div style={{ color: "var(--coral)", fontSize: 13, marginTop: 12, fontFamily: "var(--font-body)" }}>
              This database has {preview.with_email} recipients; personalized campaigns are limited to{" "}
              {preview.max_personalized}. Use Template, or split the database.
            </div>
          )}
        </div>
      )}

      {!job && step === 2 && (
        <div style={{ display: "grid", gap: 14 }}>
          <div>
            <label style={labelStyle}>Campaign name (optional)</label>
            <input style={inputStyle} value={name} onChange={e => setName(e.target.value)}
              placeholder={`${database?.name || "Campaign"} outreach`} />
          </div>
          {personalized ? (
            <>
              <div>
                <label style={labelStyle}>Instructions for ReachAI</label>
                <textarea style={{ ...inputStyle, minHeight: 110, resize: "vertical" }} value={instructions}
                  onChange={e => setInstructions(e.target.value)}
                  placeholder="e.g. Introduce Piktalent, offer vetted interns for their team, mention something specific about their business, ask for a 15-minute call. Friendly, in Spanish." />
                <p style={{ ...muted, fontSize: 12, marginTop: 6 }}>
                  ReachAI writes a separate subject and body for each company from its row (name, website, city…).
                  It uses only what is in the row and never invents facts. Review every draft in Gmail before sending.
                </p>
              </div>
              <details>
                <summary style={{ ...labelStyle, cursor: "pointer" }}>Optional example email to follow</summary>
                <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
                  <input style={inputStyle} value={subject} onChange={e => setSubject(e.target.value)}
                    placeholder="Example subject" />
                  <RichEditor value={body} onChange={setBody} height={200} />
                </div>
              </details>
            </>
          ) : (
            <>
              {templates.length > 0 && (
                <div>
                  <label style={labelStyle}>Start from a saved template</label>
                  <select style={inputStyle} defaultValue="" onChange={e => applyTemplate(e.target.value)}>
                    <option value="" disabled>Choose…</option>
                    {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label style={labelStyle}>Subject</label>
                <input style={inputStyle} value={subject} onChange={e => setSubject(e.target.value)}
                  placeholder="e.g. Internship opportunity for {{company}}" />
              </div>
              <div>
                <label style={labelStyle}>Email body</label>
                <RichEditor value={body} onChange={setBody} height={260} />
                <p style={{ ...muted, fontSize: 12, marginTop: 6 }}>
                  Merge tags fill from each row: <code>{"{{company}}"}</code> <code>{"{{name}}"}</code>{" "}
                  <code>{"{{website}}"}</code> <code>{"{{city}}"}</code> <code>{"{{country}}"}</code> — or any column name.
                  Empty values become blank.
                </p>
              </div>
              <div style={{ border: "1.5px dashed var(--sand)", borderRadius: 10, padding: 12 }}>
                <label style={labelStyle}>Let ReachAI draft it</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input style={inputStyle} value={brief} onChange={e => setBrief(e.target.value)}
                    placeholder="What is the email for? Offer, tone, language…" />
                  <button type="button" className="btn-secondary" disabled={drafting || !brief.trim()}
                    onClick={draftWithReachAI}>{drafting ? "Writing…" : "Draft"}</button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {!job && step === 3 && (
        <div style={muted}>
          <p style={{ margin: "0 0 6px" }}>
            Ready to create <strong>{preview?.with_email}</strong> draft{preview?.with_email === 1 ? "" : "s"} from{" "}
            <strong>{database?.name}</strong> in <strong>{gmailEmail}</strong>.
          </p>
          {personalized ? (
            <p style={{ margin: "0 0 6px" }}>ReachAI will write each email from your instructions:{" "}
              <em>{instructions.length > 140 ? instructions.slice(0, 140) + "…" : instructions}</em></p>
          ) : (
            <p style={{ margin: "0 0 6px" }}>Subject: <strong>{subject}</strong></p>
          )}
          <p style={{ margin: 0 }}>
            {personalized
              ? `Writing and creating drafts takes roughly ${Math.max(1, Math.round(((preview?.with_email || 0) * 5) / 60))} min and uses Claude credit. `
              : "Drafts are created one by one, so large lists take a while. "}
            You can leave this page; the drafts keep being created.
          </p>
        </div>
      )}

      {job && (
        <div style={muted}>
          <div style={{ height: 10, borderRadius: 6, background: "var(--sand)", overflow: "hidden", marginBottom: 10 }}>
            <div style={{
              height: "100%", background: "var(--coral)", transition: "width 0.4s",
              width: `${job.total ? Math.round(((job.processed || 0) / job.total) * 100) : 0}%`,
            }} />
          </div>
          <div>
            {finished ? (job.status === "done" ? "Done." : "Stopped.")
              : (job.mode === "personalized" ? "Writing and creating drafts…" : "Creating drafts…")}{" "}
            <strong>{job.created || 0}</strong> of {job.total} created
            {job.failed > 0 && <> · <span style={{ color: "var(--coral)" }}>{job.failed} failed</span></>}
            {job.skipped > 0 && <> · {job.skipped} skipped (no email / duplicate)</>}
          </div>
          {!finished && job.current && <div style={{ fontSize: 12, color: "#7a6f66" }}>Now: {job.current}</div>}
          {job.error && <div style={{ color: "var(--coral)", marginTop: 6 }}>{job.error}</div>}
          {finished && (
            <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
              {(job.created || 0) > 0 && (
                <a className="btn-primary" href={draftsUrl(gmailEmail)} target="_blank" rel="noreferrer"
                  style={{ textDecoration: "none", display: "inline-block" }}>Open Gmail Drafts</a>
              )}
              <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
            </div>
          )}
        </div>
      )}

      {!job && (
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 22 }}>
          <button type="button" className="btn-secondary" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
          {step < 3 ? (
            <button type="button" className="btn-primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Next</button>
          ) : (
            <button type="button" className="btn-primary" disabled={creating} onClick={create}>
              {creating ? "Starting…" : `Create ${preview?.with_email} draft${preview?.with_email === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
