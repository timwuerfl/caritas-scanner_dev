import { useState } from "react";
import type { ChangeEvent } from "react";
import { api, HttpError } from "../api";
import { useT } from "../i18n";
import type { Key } from "../i18n";
import type { QuestionFields, QuestionReviewDraft, QuestionReviewResult } from "../types";
import { questionFieldGuide } from "./questionFieldGuide";

type ReviewState =
  | { status: "idle" | "checking" }
  | { status: "message"; message: Key; error?: boolean }
  | { status: "done"; snapshot: string; result: QuestionReviewResult };

/** The field under review plus the rest of the draft as context (the source notes are for readers, not for the review). */
function readDraft(form: HTMLFormElement, field: keyof QuestionFields): QuestionReviewDraft {
  const entries = new FormData(form);
  const context = Object.fromEntries([...entries].filter(([key, value]) => key !== field && key !== "sources_de" && key.endsWith("_de") && typeof value === "string" && value.trim()));
  return { field, text: String(entries.get(field) ?? ""), context };
}

export function QuestionField({
  name,
  guide,
  label,
  initialValue,
  max,
  required,
  multiline,
  first = false,
}: {
  name: keyof QuestionFields;
  guide: keyof typeof questionFieldGuide;
  label: string;
  initialValue?: string;
  max: number;
  required?: boolean;
  multiline?: boolean;
  first?: boolean;
}) {
  const t = useT();
  const info = questionFieldGuide[guide];
  const [value, setValue] = useState(initialValue ?? "");
  const [review, setReview] = useState<ReviewState>({ status: "idle" });

  async function check(form: HTMLFormElement) {
    const draft = readDraft(form, name);
    if (!draft.text.trim() && Object.keys(draft.context).length === 0) {
      setReview({ status: "message", message: "q_review_empty" });
      return;
    }
    const snapshot = JSON.stringify(draft);
    setReview({ status: "checking" });
    try {
      const result = await api.reviewQuestion(draft);
      setReview(JSON.stringify(readDraft(form, name)) === snapshot ? { status: "done", snapshot, result } : { status: "message", message: "q_review_changed" });
    } catch (error) {
      setReview({
        status: "message",
        error: true,
        message: error instanceof HttpError && error.status === 503 ? "q_review_unavailable" : "q_review_error",
      });
    }
  }

  function apply(form: HTMLFormElement) {
    if (review.status !== "done") return;
    if (JSON.stringify(readDraft(form, name)) !== review.snapshot) {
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
    "aria-describedby": `${name}-purpose ${name}-tip`,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValue(event.target.value);
      if (review.status !== "checking") setReview({ status: "idle" });
    },
    className: "block w-full min-w-0",
  };
  return (
    <div className={`${first ? "" : "rule"} grid gap-x-9 gap-y-4 py-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
      <div className="min-w-0">
        <label htmlFor={name} className="cap block mb-2">
          {label}
        </label>
        {multiline ? <textarea {...inputProps} rows={4} /> : <input {...inputProps} type="text" />}
      </div>
      <div className="min-w-0 text-[14px] leading-[21px]">
        <p id={`${name}-purpose`}>{info.purpose}</p>
        <p id={`${name}-tip`} className="mt-1.5">
          <span className="font-bold mr-2">{t("q_field_tip")}</span>
          {info.tip}
        </p>
        <p className="mut mt-1.5">
          <span className="font-bold mr-2">{t("q_field_example")}</span>
          {info.example}
        </p>
        <button
          type="button"
          className="btn btn-small mt-3"
          aria-label={t("q_review_field", { field: label })}
          disabled={review.status === "checking"}
          onClick={(event) => {
            if (event.currentTarget.form) void check(event.currentTarget.form);
          }}
        >
          {t(review.status === "checking" ? "q_review_pending" : "q_review")}
        </button>
        {review.status === "checking" && (
          <span role="status" className="sr-only">
            {t("q_review_pending")}
          </span>
        )}
        {review.status === "message" && (
          <p role={review.error ? "alert" : "status"} className={`mt-2.5 ${review.error ? "font-bold" : ""}`}>
            {t(review.message)}
          </p>
        )}
        {review.status === "done" && (
          <div className="sheet !p-4 mt-3 break-words">
            <div role="status">
              <p className="cap">{t("q_review_heading")}</p>
              <p className="mt-1">{review.result.assessment}</p>
              {review.result.suggestion && (
                <>
                  <p className="cap mt-3">{t("q_review_suggestion")}</p>
                  <p className="mt-1 whitespace-pre-wrap">{review.result.suggestion}</p>
                </>
              )}
            </div>
            {review.result.suggestion && (
              <button
                type="button"
                className="btn btn-small btn-pri mt-3"
                onClick={(event) => {
                  if (event.currentTarget.form) apply(event.currentTarget.form);
                }}
              >
                {t("q_review_apply")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
