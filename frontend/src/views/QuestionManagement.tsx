import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, HttpError } from "../api";
import { PageHeader } from "../components/PageHeader";
import { Empty, Fail, Loading, Section } from "../components/ui";
import { pick, useT } from "../i18n";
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
    <div className="fade-in">
      <PageHeader title={t("q_manage")} period={false}>
        <span className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link to="/fragen" className="link">
            {t("all_questions")}
          </Link>
          <Link to="/fragen/neu" className="btn btn-pri">
            {t("q_add")}
          </Link>
        </span>
      </PageHeader>
      {message && (
        <p role={message === "q_saved" ? "status" : "alert"} className="font-bold mb-5">
          {t(message)}
        </p>
      )}
      {res.error ? (
        <Fail error={res.error} retry={res.reload} />
      ) : !res.data ? (
        <Loading />
      ) : (
        <>
          <Section title={t("q_active")}>
            <QuestionList questions={questions.filter((q) => !q.archived_at)} onStatus={changeStatus} disabled={busy || res.loading} emptyKey="q_none" />
          </Section>
          <Section className="mt-9" title={t("q_archive")}>
            <QuestionList questions={questions.filter((q) => q.archived_at)} onStatus={changeStatus} disabled={busy || res.loading} emptyKey="q_archive_empty" />
          </Section>
        </>
      )}
    </div>
  );
}

function QuestionList({ questions, disabled, onStatus, emptyKey }: { questions: QuestionCatalogueEntry[]; disabled: boolean; onStatus: (q: QuestionCatalogueEntry) => void; emptyKey: Key }) {
  const t = useT();
  if (!questions.length) return <Empty k={emptyKey} />;
  return (
    <ul>
      {questions.map((q, i) => (
        <li key={q.id} className={`${i ? "rule" : ""} grid grid-cols-[34px_minmax(0,1fr)] sm:grid-cols-[34px_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3 py-3.5`}>
          <span className="num font-bold">{q.sort}</span>
          <div className="min-w-0 max-w-[75ch]">
            <Link to={`/fragen/${q.id}`} className="link">
              {pick(q, "title")}
            </Link>
            <p className="meta mt-1">
              <span>{t("q_version", { n: q.version })}</span>
              {q.replaced_by_id && <span>{t("q_previous_version")}</span>}
            </p>
          </div>
          {!q.replaced_by_id && (
            <div className="flex flex-wrap gap-2 max-sm:col-start-2">
              <Link to={`/fragen/${q.id}/bearbeiten`} className="btn btn-small">
                {t("q_edit")}
              </Link>
              <button type="button" className="btn btn-small" disabled={disabled} onClick={() => onStatus(q)}>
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
  if (res.error || !res.data || res.data.replaced_by_id)
    return (
      <div className="fade-in">
        <PageHeader title={t("q_edit_heading")} period={false} />
        {res.error ? (
          <Fail error={res.error} retry={res.reload} emptyKey="q_not_found" />
        ) : !res.data ? (
          <Loading />
        ) : (
          <p>
            {t("q_superseded")}{" "}
            <Link className="link" to={`/fragen/${res.data.replaced_by_id}`}>
              {t("q_newer_version")}
            </Link>
          </p>
        )}
      </div>
    );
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
      const result = question ? await api.editQuestion(question.id, values, question.revision, form.has("correction")) : await api.createQuestion(values);
      nav(`/fragen/${result.id}`, { replace: true });
    } catch (err) {
      setError(saveError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fade-in">
      <PageHeader title={t(question ? "q_edit_heading" : "q_add")} period={false}>
        <Link to="/fragen/verwalten" className="link">
          {t("q_manage")}
        </Link>
      </PageHeader>
      <p className="max-w-[80ch] mb-7">{t("q_review_intro")}</p>
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="min-w-0">
          <div className="rule-strong">
            {questionFields.map(({ field, label, max, multiline }, i) => {
              const name = `${field}_de` as const;
              return <QuestionField key={name} name={name} guide={field} label={t(label)} initialValue={question?.[name]} max={max} multiline={multiline} required first={i === 0} />;
            })}
            <QuestionField name="sources_de" guide="sources" label={t("q_sources_hint")} initialValue={question?.sources_de} max={3000} multiline />
          </div>
          {question && (
            <div className="rule pt-4">
              <p className="mut max-w-[80ch]">{t("q_edit_version_hint")}</p>
              <label className="flex items-start gap-2.5 mt-2.5">
                <input type="checkbox" name="correction" className="mt-1 w-4 h-4 accent-ink" />
                {t("q_correction")}
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="font-bold mt-5">
              {t(error)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-7">
            <button type="submit" className="btn btn-pri">
              {t(saving ? "q_saving" : "q_save")}
            </button>
            <Link to={back} className="link">
              {t("q_cancel")}
            </Link>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
