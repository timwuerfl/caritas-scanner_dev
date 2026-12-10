import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, HttpError } from "../api";
import { Empty, Fail, Loading, Section } from "../components/ui";
import { pick, useLang, useT } from "../i18n";
import type { Key } from "../i18n";
import type { QuestionCatalogueEntry, QuestionDetail, QuestionFields } from "../types";
import { useAsync } from "../useAsync";
import { QuestionField } from "./QuestionField";

function saveError(error: unknown): Key {
  return error instanceof HttpError && error.status === 409 ? "q_save_conflict" : "q_save_error";
}

export function QuestionManagement() {
  const t = useT();
  const res = useAsync(api.questionCatalogue, []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Key | null>(null);

  async function changeStatus(q: QuestionCatalogueEntry) {
    setBusy(true);
    setMessage(null);
    try {
      await api.setQuestionStatus(q.id, q.revision, !q.archived_at);
      res.reload();
      setMessage("q_saved");
    } catch (error) {
      setMessage(saveError(error));
    } finally {
      setBusy(false);
    }
  }

  const questions = res.data ?? [];
  return (
    <div className="fade-in pt-5">
      <Link to="/fragen" className="link text-sm">{t("q_all")}</Link>
      <header className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="display text-[1.7rem]">{t("q_manage")}</h2>
        <Link to="/fragen/neu" className="btn">{t("q_add")}</Link>
      </header>
      {message && <p role={message === "q_saved" ? "status" : "alert"} className="mt-3 text-sm">{t(message)}</p>}
      {res.error ? <Fail error={res.error} retry={res.reload} /> : !res.data ? <Loading /> : (
        <>
          <Section title={t("q_active")}>
            <QuestionList questions={questions.filter((q) => !q.archived_at)}
                          onStatus={changeStatus} disabled={busy || res.loading} />
          </Section>
          <Section title={t("q_archive")}>
            <QuestionList questions={questions.filter((q) => q.archived_at)}
                          onStatus={changeStatus} disabled={busy || res.loading} />
          </Section>
        </>
      )}
    </div>
  );
}

function QuestionList({ questions, disabled, onStatus }: {
  questions: QuestionCatalogueEntry[];
  disabled: boolean;
  onStatus: (q: QuestionCatalogueEntry) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  if (!questions.length) return <Empty />;
  return (
    <ul>
      {questions.map((q) => (
        <li key={q.id} className="rule py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 max-w-[64ch]">
            <p className="label">
              {t("q_of", { n: q.sort })} · {t("q_version", { n: q.version })}
              {q.replaced_by_id && ` · ${t("q_previous_version")}`}
            </p>
            <Link to={`/fragen/${q.id}`} className="serif text-[1.05rem] hover:text-fir">
              {pick(q, "title", lang)}
            </Link>
          </div>
          {!q.replaced_by_id && (
            <div className="flex flex-wrap gap-2">
              <Link to={`/fragen/${q.id}/bearbeiten`} className="btn">{t("q_edit")}</Link>
              <button type="button" className="btn" disabled={disabled} onClick={() => onStatus(q)}>
                {t(q.archived_at ? "q_reactivate" : "q_archive_action")}
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function QuestionEditor() {
  const { id } = useParams();
  return id ? <ExistingQuestionEditor key={id} id={id} /> : <QuestionForm />;
}

function ExistingQuestionEditor({ id }: { id: string }) {
  const t = useT();
  const res = useAsync(() => api.question(id), [id]);
  if (res.error) return <Fail error={res.error} retry={res.reload} emptyKey="q_not_found" />;
  if (!res.data) return <Loading />;
  if (res.data.replaced_by_id) {
    return (
      <p className="mt-5">
        {t("q_superseded")}{" "}
        <Link className="link" to={`/fragen/${res.data.replaced_by_id}`}>{t("q_newer_version")}</Link>
      </p>
    );
  }
  return <QuestionForm question={res.data} />;
}

const questionFields = [
  { field: "title", label: "q_question", max: 600, multiline: false },
  { field: "driver", label: "q_driver", max: 3000, multiline: true },
  { field: "for_label", label: "q_for_label", max: 120, multiline: false },
  { field: "for", label: "q_for_criteria", max: 3000, multiline: true },
  { field: "against_label", label: "q_against_label", max: 120, multiline: false },
  { field: "against", label: "q_against_criteria", max: 3000, multiline: true },
] as const;

function QuestionForm({ question }: { question?: QuestionDetail }) {
  const t = useT();
  const nav = useNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Key | null>(null);
  const back = question ? `/fragen/${question.id}` : "/fragen/verwalten";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries([...form].filter(([key]) => key !== "correction")) as QuestionFields;
    setSaving(true);
    setError(null);
    try {
      const result = question
        ? await api.editQuestion(question.id, values, question.revision, form.has("correction"))
        : await api.createQuestion(values);
      nav(`/fragen/${result.id}`, { replace: true });
    } catch (err) {
      setError(saveError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fade-in pt-5">
      <Link to="/fragen/verwalten" className="link text-sm">{t("q_manage")}</Link>
      <h2 className="display text-[1.7rem] mt-3">{t(question ? "q_edit_heading" : "q_add")}</h2>
      <p className="mt-2 max-w-[80ch] text-sm text-ink-2">{t("q_review_intro")}</p>
      <form className="mt-6" onSubmit={submit}>
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <fieldset className="min-w-0">
            <legend className="label mb-2">{t("q_german_fields")}</legend>
            <QuestionInputs language="de" question={question} />
            <QuestionField name="sources_de" guide="sources" label={t("q_sources_hint")}
                           initialValue={question?.sources_de} max={3000} multiline />
          </fieldset>
          <details className="rule pt-3">
            <summary className="cursor-pointer font-medium">{t("q_english_fields")}</summary>
            <div className="mt-3">
              <p className="text-sm text-ink-3 mb-3">{t("q_english_hint")}</p>
              <QuestionInputs language="en" question={question} />
            </div>
          </details>
          {question && (
            <div className="rule pt-3">
              <p className="text-sm text-ink-3">{t("q_edit_version_hint")}</p>
              <label className="flex items-start gap-2 text-sm mt-2">
                <input type="checkbox" name="correction" className="mt-1" />
                {t("q_correction")}
              </label>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-rust">{t(error)}</p>}
          <div className="flex items-center gap-3">
            <button type="submit" className="btn">{t(saving ? "q_saving" : "q_save")}</button>
            <Link to={back} className="link text-sm">{t("q_cancel")}</Link>
          </div>
        </fieldset>
      </form>
    </div>
  );
}

function QuestionInputs({ language, question }: { language: "de" | "en"; question?: QuestionDetail }) {
  const t = useT();
  return questionFields.map(({ field, label, max, multiline }) => {
    const name = `${field}_${language}` as const;
    return <QuestionField key={name} name={name} guide={field} label={t(label)}
                          initialValue={question?.[name]} max={max} multiline={multiline}
                          required={language === "de"} />;
  });
}
