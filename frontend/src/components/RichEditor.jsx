import { useEffect, useRef } from "react";

export default function RichEditor({ value, onChange, height = 300 }) {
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
