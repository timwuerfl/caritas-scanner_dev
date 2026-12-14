import { useRef, useState, type FormEvent } from "react";
import { api, errorDetail, HttpError } from "../api";
import { layerLabel, METHOD_LABELS, safeUrl } from "../domain";
import { fmtDate, useT, type Key } from "../i18n";
import { LAYERS, type DocumentOut, type Meta } from "../types";
import { useAsync } from "../useAsync";
import { Section } from "./ui";

type Mode = "url" | "pdf";
/** What the last submit came to: a line of its own, plus (for a refusal) the backend's reason, shown quieter. */
type Notice = { ok: boolean; text: string; detail?: string };

const DOC_STATUS_KEY: Record<DocumentOut["status"], Key> = {
  pending: "add_doc_pending",
  signal: "add_doc_signal",
  discarded: "add_doc_discarded",
};
const FALLBACK_LIMITS = { pages: 12, chars: 20000, megabytes: 15 };

/**
 * A reader adds a source by hand: a website or feed the scanner then collects like any other,
 * or a single PDF, which is stored and evaluated once. Both are marked as manual wherever
 * sources are listed. `onAdded` reloads the source tables below.
 */
export function AddSourcePanel({ meta, onAdded }: { meta: Meta | null; onAdded: () => void }) {
  const t = useT();
  const docs = useAsync(() => api.documents(), []);
  const [mode, setMode] = useState<Mode>("url");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [layer, setLayer] = useState<string>("landkreis");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const limits = meta?.upload_limits ?? FALLBACK_LIMITS;

  function refusal(e: unknown): Notice {
    const pdf = mode === "pdf";
    if (e instanceof HttpError && e.status === 409) return { ok: false, text: t(pdf ? "add_err_exists_pdf" : "add_err_exists_url") };
    if (e instanceof HttpError && e.status === 413) return { ok: false, text: t("add_err_too_large") };
    if (e instanceof HttpError && e.status === 422) return { ok: false, text: t(pdf ? "add_err_rejected_pdf" : "add_err_rejected_url"), detail: e.detail };
    return { ok: false, text: errorDetail(e) };
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      if (mode === "url") {
        const s = await api.addSource({ url: url.trim(), name: name.trim(), layer });
        setNotice({ ok: true, text: t("add_ok_url", { name: s.name, method: METHOD_LABELS[s.method] ?? s.method, n: s.items_at_check ?? 0 }) });
        setUrl("");
        setName("");
      } else if (file) {
        const d = await api.uploadDocument(file, layer, title);
        setNotice({ ok: true, text: t("add_ok_pdf", { title: d.title, read: d.pages_read, pages: d.pages }), detail: d.truncated ? t("add_truncated") : undefined });
        setTitle("");
        setFile(null);
        if (fileInput.current) fileInput.current.value = "";
        docs.reload();
      }
      onAdded();
    } catch (e) {
      setNotice(refusal(e));
    } finally {
      setBusy(false);
    }
  }

  function choose(next: Mode) {
    setMode(next);
    setNotice(null);
  }

  const ready = mode === "url" ? url.trim().length > 7 && name.trim().length > 1 : file !== null;

  return (
    <Section title={t("add_title")} hint={t("add_hint")}>
      <form onSubmit={(e) => void submit(e)} className="max-w-[980px]">
        <div className="seg" role="group" aria-label={t("add_title")}>
          <button type="button" aria-pressed={mode === "url"} onClick={() => choose("url")}>
            {t("add_mode_url")}
          </button>
          <button type="button" aria-pressed={mode === "pdf"} onClick={() => choose("pdf")}>
            {t("add_mode_pdf")}
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-end gap-x-4 gap-y-4">
          {mode === "url" ? (
            <>
              <label key="url" className="grid gap-1.5 grow basis-[320px] min-w-0">
                <span className="cap">{t("add_url")}</span>
                <input type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
              </label>
              <label key="name" className="grid gap-1.5 grow basis-[220px] min-w-0">
                <span className="cap">{t("add_name")}</span>
                <input type="text" maxLength={300} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
            </>
          ) : (
            <>
              <label key="file" className="grid gap-1.5 grow basis-[320px] min-w-0">
                <span className="cap">{t("add_file")}</span>
                <input ref={fileInput} type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
              <label key="title" className="grid gap-1.5 grow basis-[220px] min-w-0">
                <span className="cap">{t("add_doc_title")}</span>
                <input type="text" maxLength={300} placeholder={t("add_doc_title_placeholder")} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </>
          )}
          <label className="grid gap-1.5 min-w-0">
            <span className="cap">{t("layer")}</span>
            <select value={layer} onChange={(e) => setLayer(e.target.value)}>
              {LAYERS.map((l) => (
                <option key={l} value={l}>
                  {layerLabel(l, meta)}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-pri" disabled={busy || !ready}>
            {busy ? t("add_working") : t(mode === "url" ? "add_submit_url" : "add_submit_pdf")}
          </button>
        </div>

        <p className="mut text-[13.5px] leading-5 mt-3 max-w-[78ch]">
          {mode === "url" ? t("add_url_rule") : t("add_pdf_rule", { pages: limits.pages, chars: limits.chars.toLocaleString("de-DE"), mb: limits.megabytes })}
        </p>

        {notice && (
          <div className="mt-3 max-w-[78ch]" role="status">
            <p className="font-bold">{notice.text}</p>
            {notice.detail && <p className="mut text-[13.5px] leading-5 mt-0.5">{notice.detail}</p>}
          </div>
        )}
      </form>

      {docs.data && docs.data.length > 0 && (
        <div className="mt-7 max-w-[980px]">
          <h3 className="cap mb-1">{t("add_documents")}</h3>
          <ul>
            {docs.data.map((d, i) => (
              <li key={d.id} className={`py-2.5 ${i ? "rule" : ""}`}>
                <a href={safeUrl(d.url)} target="_blank" rel="noreferrer" className="link">
                  {d.title}
                </a>
                <p className="meta mut mt-0.5">
                  <span>{layerLabel(d.layer, meta)}</span>
                  <span className="num">{fmtDate(d.uploaded_at)}</span>
                  <span className="num">{t("add_doc_pages", { read: d.pages_read, pages: d.pages })}</span>
                  <span>{t(DOC_STATUS_KEY[d.status] ?? "add_doc_pending")}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
