import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, isNotFound } from "../api";
import { PageHeader } from "../components/PageHeader";
import { CitedSignalLine, CopyButton, ErrorBox, Loading, MovementText, Quote, Section } from "../components/ui";
import { layerLabel } from "../domain";
import { eventDate, eventKind, eventName } from "../events";
import { fmtDate, fmtLongDate, parseDay, pick, useT, weekLabel } from "../i18n";
import { usePeriod } from "../period";
import { type EventOut, type JudgementOut, type Layer, type Meta, type ReportBrief, type ReportFull, type ReportPayload } from "../types";
import { useAsync } from "../useAsync";
import { qNo, useQuestionsMap } from "../useQuestions";

/** The model's output may arrive flat or nested under `payload`; read either. */
function payload(r: ReportFull): ReportPayload {
  const p = r.payload ?? {};
  return {
    lead_de: r.lead_de ?? p.lead_de ?? "",
    questions: r.questions ?? p.questions ?? [],
    sections: r.sections ?? p.sections ?? [],
    chains: r.chains ?? p.chains ?? [],
    watch: r.watch ?? p.watch ?? [],
    friday_de: r.friday_de ?? p.friday_de ?? "",
    friday_signal_ids: r.friday_signal_ids ?? p.friday_signal_ids ?? [],
  };
}

function reportWeek(r: { week: string | null; created_at: string }) {
  return weekLabel(r.week ? parseDay(r.week) : new Date(r.created_at));
}

function reportLabel(r: ReportBrief) {
  if (!r.period_start || r.kind === "w") return reportWeek(r).kw;
  const start = parseDay(r.period_start);
  return r.kind === "m" ? start.toLocaleDateString("de-DE", { month: "long", year: "numeric" })
    : `${Math.floor(start.getMonth() / 3) + 1}. Quartal ${start.getFullYear()}`;
}

export function Lagebericht({ meta }: { meta: Meta | null }) {
  const { id } = useParams();
  const t = useT();
  const nav = useNavigate();
  const { period } = usePeriod();
  const archive = useAsync(() => api.reports({ kind: period.gran, start: period.from }), [period.gran, period.from]);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // A report opened by its address stays open; stepping to another period returns to that period's reports.
  const periodKey = `${period.gran}${period.from}`;
  const seen = useRef(periodKey);
  useEffect(() => {
    if (seen.current === periodKey) return;
    seen.current = periodKey;
    setNotice(null);
    if (id) nav("/lagebericht", { replace: true });
  }, [periodKey, id, nav]);

  const inRange = (archive.data ?? []).filter((r) => r.kind === period.gran && r.period_start === period.from);
  const chosen = id ?? inRange[0]?.id ?? null;
  const rep = useAsync(() => (chosen ? api.report(chosen) : Promise.resolve(null)), [chosen]);

  async function run() {
    setRunning(true);
    setNotice(null);
    try {
      const r = await api.runReport(period.gran, period.from);
      if (seen.current !== periodKey) return;
      if (r.ok && r.id) {
        archive.reload();
        nav(`/lagebericht/${r.id}`);
      } else setNotice(t(r.reason === "no_signals" ? "rep_no_signals" : "rep_failed"));
    } catch (e) {
      if (seen.current === periodKey) setNotice((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const archiveMissing = archive.error && isNotFound(archive.error);

  return (
    <div className="fade-in">
      <PageHeader title={t("nav_bericht")} />
      <div className="flex flex-wrap items-start gap-x-9 gap-y-8">
        <aside className="flex-[1_1_240px] max-w-[320px] min-w-0">
          <p className="cap mut px-3 pb-2">{t("rep_in_period")}</p>
          {archive.error && !archiveMissing ? (
            <ErrorBox error={archive.error} retry={archive.reload} />
          ) : archive.loading || (!archive.data && !archiveMissing) ? (
            <Loading />
          ) : inRange.length === 0 ? (
            <p className="mut px-3 py-2">{t("rep_none_period")}</p>
          ) : (
            <ul className="flex flex-col gap-px">
              {inRange.map((a) => (
                <ArchiveLink key={a.id} a={a} current={chosen === a.id} />
              ))}
            </ul>
          )}
          <div className="px-3 mt-6">
            <button type="button" className="btn btn-small" onClick={() => void run()} disabled={running}>
              {t(period.gran === "m" ? "rep_run_month" : period.gran === "q" ? "rep_run_quarter" : "rep_run")}
            </button>
            {running && <p className="mut text-[13.5px] mt-2">{t("rep_running")}</p>}
            {notice && <p className="text-[13.5px] mt-2 max-w-[40ch]">{notice}</p>}
          </div>
        </aside>

        <div className="flex-[999_1_520px] min-w-0">
          {!chosen ? (
            !archive.loading && (archive.data || archiveMissing) ? (
              <div className="sheet">
                <p className="max-w-[62ch]">{t("rep_none_period")}</p>
              </div>
            ) : null
          ) : rep.error ? (
            isNotFound(rep.error) ? (
              <div className="sheet">
                <p>{t("rep_none_period")}</p>
              </div>
            ) : (
              <ErrorBox error={rep.error} retry={rep.reload} />
            )
          ) : !rep.data || rep.data.id !== chosen ? (
            <Loading />
          ) : (
            <Report key={rep.data.id} r={rep.data} meta={meta} />
          )}
        </div>
      </div>
    </div>
  );
}

function ArchiveLink({ a, current }: { a: ReportBrief; current: boolean }) {
  const t = useT();
  return (
    <li>
      <Link to={`/lagebericht/${a.id}`} className="hit block px-3 py-2.5" aria-current={current ? "page" : undefined}>
        <span className="flex items-baseline justify-between gap-3">
          <span className={current ? "font-bold" : ""}>{reportLabel(a)}</span>
          <span className="num mut text-[13.5px]">{fmtDate(a.created_at, { year: true })}</span>
        </span>
        {a.partial && <span className="block mut text-sm">{t("rep_partial", { day: fmtDate(a.period_through) })}</span>}
        <span className="block mut text-[13.5px] leading-[20px] line-clamp-2 mt-0.5">{pick(a, "lead")}</span>
      </Link>
    </li>
  );
}

function Report({ r, meta }: { r: ReportFull; meta: Meta | null }) {
  const t = useT();
  const p = payload(r);
  const signals = r.signals ?? {};
  const events = r.events ?? {};
  const judgements = r.judgements ?? {};
  const [layer, setLayer] = useState<Layer | "">("");
  const friday = p.friday_de;
  const basis = p.friday_signal_ids.filter((sid) => signals[sid]);
  const sections = p.sections.filter((s) => (s.items ?? []).length > 0);
  const shown = layer ? sections.filter((s) => s.layer === layer) : sections;
  const nSignals = Object.keys(signals).length || sections.reduce((n, s) => n + s.items.length, 0);
  const watch = p.watch.filter((w) => events[w.event_id]);

  return (
    <article className="sheet">
      <p className="meta">
        <span>{fmtLongDate(r.created_at)}</span>
        <span>{nSignals === 1 ? t("n_signals_1") : t("n_signals", { n: nSignals })}</span>
        {r.partial && <span>{t("rep_partial", { day: fmtDate(r.period_through) })}</span>}
      </p>
      <h2 className="text-[26px] leading-[34px] font-light mt-1.5 max-w-[30em]">
        {r.kind === "w" ? t("rep_for_week", { range: reportWeek(r).range }) :
          t(r.kind === "m" ? "rep_for_month" : "rep_for_quarter", { label: reportLabel(r) })}
      </h2>

      <Block title={t("rep_core")}>
        <p className="text-[19px] leading-[29px] max-w-[66ch]">{pick(p, "lead")}</p>
      </Block>

      {friday && (
        <section className="mt-8 border-[1.5px] border-ink px-5 py-4 md:px-6 md:py-5" aria-labelledby="friday-h">
          <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div>
              <h3 id="friday-h" className="cap">
                {t("friday")}
              </h3>
              <p className="mut text-[13.5px]">{t("friday_to")}</p>
            </div>
            <CopyButton text={friday} />
          </header>
          <div className="mt-3 max-w-[70ch] space-y-3">
            {friday
              .split(/\n\s*\n/)
              .map((para) => para.trim())
              .filter(Boolean)
              .map((para, i) => (
                <p key={i}>{para}</p>
              ))}
          </div>
          {basis.length > 0 && (
            <div className="rule mt-5 pt-3">
              <h4 className="cap mut mb-2.5">{t("friday_basis")}</h4>
              <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2 text-[14px] leading-[21px]">
                {basis.map((sid) => (
                  <li key={sid}>
                    <CitedSignalLine s={signals[sid]} meta={meta} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {p.questions.length > 0 && <QuestionsBlock items={p.questions} judgements={judgements} meta={meta} />}

      {sections.length > 0 && (
        <Block title={t("rep_by_layer")}>
          <div role="group" aria-label={t("layer")} className="flex flex-wrap gap-1.5 mb-2">
            <Chip on={layer === ""} onClick={() => setLayer("")}>
              {t("all_layers")}
            </Chip>
            {sections.map((s) => (
              <Chip key={s.layer} on={layer === s.layer} onClick={() => setLayer(s.layer)}>
                {layerLabel(s.layer, meta)} <span className="num mut ml-1">{s.items.length}</span>
              </Chip>
            ))}
          </div>
          {shown.map((sec) => (
            <div key={sec.layer} className="mt-4">
              <h4 className="font-bold mb-2">{layerLabel(sec.layer, meta)}</h4>
              {sec.items.map((it, i) => (
                <div key={it.signal_id + i} className="rule grid gap-x-8 gap-y-1.5 md:grid-cols-2 py-3">
                  <CitedSignalLine s={signals[it.signal_id]} />
                  <p className="text-[14.5px] leading-[22px]">{pick(it, "note")}</p>
                </div>
              ))}
            </div>
          ))}
        </Block>
      )}

      {p.chains.length > 0 && (
        <Block title={t("rep_chains")} hint={t("rep_chains_hint")}>
          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
            {p.chains.map((c, i) => (
              <div key={i}>
                <h4 className="font-bold mb-2.5">{pick(c, "title")}</h4>
                <ol className="border-l-2 border-ink pl-4 space-y-3 text-[14px] leading-[21px]">
                  {(c.signal_ids ?? [])
                    .filter((sid) => signals[sid])
                    .map((sid, n) => (
                      <li key={sid} className="grid grid-cols-[20px_minmax(0,1fr)]">
                        <span className="num font-bold">{n + 1}</span>
                        <CitedSignalLine s={signals[sid]} meta={meta} />
                      </li>
                    ))}
                </ol>
              </div>
            ))}
          </div>
        </Block>
      )}

      {watch.length > 0 && (
        <Block title={t("rep_watch")}>
          <ul>
            {watch.map((w, i) => (
              <WatchRow key={w.event_id + i} e={events[w.event_id]} why={pick(w, "why")} first={i === 0} />
            ))}
          </ul>
        </Block>
      )}

      <p className="rule meta mt-9 pt-3">
        <span>
          {t("rep_written_by")} {r.model}
        </span>
        <span>{fmtDate(r.created_at, { time: true, year: true })}</span>
      </p>
    </article>
  );
}

function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Section title={title} hint={hint} className="mt-8">
      {children}
    </Section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="hit min-h-[38px] px-3 border border-ink text-[14px]" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function QuestionsBlock({ items, judgements, meta }: { items: ReportPayload["questions"]; judgements: Record<string, JudgementOut>; meta: Meta | null }) {
  const t = useT();
  const qs = useQuestionsMap();
  return (
    <Block title={t("rep_questions")}>
      <ul>
        {items.map((it, i) => {
          const q = qs[it.question_id];
          const cited = (it.judgement_ids ?? []).map((jid) => judgements[jid]).filter(Boolean);
          return (
            <li key={it.question_id} className={`${i ? "rule" : ""} py-4 grid gap-x-8 gap-y-2 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
              <div>
                <Link to={`/fragen/${it.question_id}`} className="link">
                  <span className="font-bold">{t("q_label", { n: qNo(q, it.question_id) })}</span> {q ? pick(q, "title") : ""}
                </Link>
                {q && <MovementText q={q} movement={it.movement} className="block text-[13.5px] font-bold mt-1.5" />}
              </div>
              <div>
                <p>{pick(it, "note")}</p>
                {cited.length > 0 && (
                  <ul className="mt-3 space-y-3">
                    {cited.map((j) => (
                      <li key={j.id} className="border-l-2 border-ink pl-3.5 text-[14px] leading-[21px]">
                        <Quote text={j.quote} />
                        <div className="mt-1">
                          <CitedSignalLine s={j.signal} meta={meta} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

function WatchRow({ e, why, first }: { e: EventOut; why: string; first: boolean }) {
  const t = useT();
  const kind = eventKind(e);
  return (
    <li className={`${first ? "" : "rule"} grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[190px_minmax(0,1fr)] gap-x-4 gap-y-1 py-3`}>
      <span className="num font-bold">
        {kind === "deadline" ? (
          <>
            {t("deadline")} {fmtDate(eventDate(e), { year: true })}
          </>
        ) : kind === "window" ? (
          <>
            {fmtDate(e.start_date)} {t("until")} {fmtDate(e.end_date, { year: true })}
          </>
        ) : (
          fmtDate(eventDate(e), { year: true })
        )}
      </span>
      <span>
        <span className="block">{eventName(e)}</span>
        <span className="block mut text-[14px] leading-[21px] mt-0.5">{why}</span>
      </span>
    </li>
  );
}
