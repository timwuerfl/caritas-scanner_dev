import { useState } from "react";
import type { ChangeEvent } from "react";
import { api, HttpError } from "../api";
import { useLang, useT } from "../i18n";
import type { Key } from "../i18n";
import type { Lang, QuestionFields, QuestionReviewDraft, QuestionReviewResult } from "../types";
import { questionFieldGuide } from "./questionFieldGuide";

type ReviewState =
  | { status: "idle" | "checking" }
  | { status: "message"; message: Key; error?: boolean }
  | { status: "done"; snapshot: string; result: QuestionReviewResult };

function readDraft(form: HTMLFormElement, field: keyof QuestionFields, lang: Lang): QuestionReviewDraft {
  const entries = new FormData(form);
  const context = Object.fromEntries([...entries].filter(([key, value]) => (
    key !== field && key !== "sources_de" && typeof value === "string" && value.trim() &&
    (key.endsWith("_de") || (field.endsWith("_en") && key.endsWith("_en")))
  )));
  return { field, feedback_language: lang, text: String(entries.get(field) ?? ""), context };
}

export function QuestionField({ name, guide, label, initialValue, max, required, multiline }: {
  name: keyof QuestionFields;
  guide: keyof typeof questionFieldGuide;
  label: string;
  initialValue?: string;
  max: number;
  required?: boolean;
  multiline?: boolean;
}) {
  const t = useT();
  const { lang } = useLang();
  const info = questionFieldGuide[guide];
  const fieldLang = name.endsWith("_en") ? "en" : "de";
  const [value, setValue] = useState(initialValue ?? "");
  const [review, setReview] = useState<ReviewState>({ status: "idle" });

  async function check(form: HTMLFormElement) {
    const draft = readDraft(form, name, lang);
    if (!draft.text.trim() && Object.keys(draft.context).length === 0) {
      setReview({ status: "message", message: "q_review_empty" });
      return;
    }
    const snapshot = JSON.stringify(draft);
    setReview({ status: "checking" });
    try {
      const result = await api.reviewQuestion(draft);
      setReview(JSON.stringify(readDraft(form, name, lang)) === snapshot
        ? { status: "done", snapshot, result }
        : { status: "message", message: "q_review_changed" });
    } catch (error) {
      setReview({
        status: "message", error: true,
        message: error instanceof HttpError && error.status === 503 ? "q_review_unavailable" : "q_review_error",
      });
    }
  }

  function apply(form: HTMLFormElement) {
    if (review.status !== "done") return;
    if (JSON.stringify(readDraft(form, name, lang)) !== review.snapshot) {
      setReview({ status: "message", message: "q_review_changed" });
      return;
    }
    setValue(review.result.suggestion);
    setReview({ status: "message", message: "q_review_applied" });
    const input = form.elements.namedItem(name);
    if (input instanceof HTMLElement) input.focus();
  }

  const inputProps = {
    id: name,
    name,
    value,
    maxLength: max,
    required,
    lang: fieldLang,
    "aria-describedby": `${name}-purpose ${name}-tip`,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValue(event.target.value);
      if (review.status !== "checking") setReview({ status: "idle" });
    },
    className: "mt-2 block w-full min-w-0 border border-rule bg-paper px-3 py-2",
  };
  return (
    <div className="rule grid gap-3 py-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
      <div className="min-w-0">
        <label htmlFor={name} className="block font-medium">{label}</label>
        {multiline ? <textarea {...inputProps} className={`${inputProps.className} resize-y`} rows={4} />
          : <input {...inputProps} type="text" />}
      </div>
      <div className="min-w-0 border-l-2 border-rule pl-3 lg:pl-5 text-sm leading-relaxed">
        <p id={`${name}-purpose`} className="text-ink-2">{info.purpose[lang]}</p>
        <p id={`${name}-tip`} className="mt-1 text-ink-2">
          <strong className="mr-2">{t("q_field_tip")}</strong>{info.tip[lang]}
        </p>
        <p className="mt-1 text-ink-3">
          <strong className="mr-2">{t("q_field_example")}</strong><span lang={fieldLang}>{info.example[fieldLang]}</span>
        </p>
        <button type="button" className="btn btn-quiet mt-2"
                aria-label={t("q_review_field", { field: label })} disabled={review.status === "checking"}
                onClick={(event) => {
                  if (event.currentTarget.form) void check(event.currentTarget.form);
                }}>
          {t(review.status === "checking" ? "q_review_pending" : "q_review")}
        </button>
        {review.status === "checking" && <span role="status" className="sr-only">{t("q_review_pending")}</span>}
        {review.status === "message" && (
          <p role={review.error ? "alert" : "status"} className="mt-2">{t(review.message)}</p>
        )}
        {review.status === "done" && (
          <div className="mt-3 border border-rule bg-paper-2 p-3 break-words">
            <div role="status">
              <p className="font-semibold">{t("q_review_heading")}</p>
              <p>{review.result.assessment}</p>
              {review.result.suggestion && (
                <>
                  <p className="font-semibold mt-2">{t("q_review_suggestion")}</p>
                  <p lang={fieldLang} className="whitespace-pre-wrap">{review.result.suggestion}</p>
                </>
              )}
            </div>
            {review.result.suggestion && (
              <button type="button" className="btn btn-fir mt-2" onClick={(event) => {
                if (event.currentTarget.form) apply(event.currentTarget.form);
              }}>{t("q_review_apply")}</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
