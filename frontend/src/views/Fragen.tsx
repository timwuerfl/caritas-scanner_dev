import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { PageHeader } from "../components/PageHeader";
import { BalanceSpark, CitedSignalLine, Empty, Fail, Loading, MovementText, Quote, StrengthMark, TiltBar } from "../components/ui";
import { pick, useT } from "../i18n";
import { usePeriod, type Period } from "../period";
import type { Direction, JudgementOut, QuestionOut } from "../types";
import { useAsync } from "../useAsync";
import { balanceAt, evidenceIn, qNo } from "../useQuestions";

/** The active questions on the left, the chosen one opened on the right. */
export function Fragen() {
  const t = useT();
  const { id } = useParams();
  const { period } = usePeriod();
  const navigate = useNavigate();
  const res = useAsync(() => api.questions({ since: period.from, until: period.to }), [period.from, period.to]);

  const body = () => {
    if (res.error) return <Fail error={res.error} retry={res.reload} emptyKey="q_none" />;
    if (!res.data || res.loading) return <Loading />;
    const qs = [...res.data].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.id.localeCompare(b.id));
    if (qs.length === 0 && !id) return <><Empty k="q_none" /><Link to="/fragen/verwalten" className="btn">{t("q_manage")}</Link></>;
    const withN = qs.map((q) => ({ q, n: q.period_count ?? evidenceIn(q, period) }));
    const moved = withN.filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    const quiet = withN.filter((x) => x.n === 0);
    const current = id ?? moved[0]?.q.id ?? qs[0]?.id;
    if (!current) return null;
    return (
      <div className="grid items-start gap-x-7 gap-y-5 lg:grid-cols-[minmax(210px,1fr)_minmax(0,3fr)]">
        <div className="flex flex-wrap items-end gap-3 lg:hidden">
          <label className="min-w-0 flex-1 text-sm">
            {t("q_switch")}
            <select className="mt-1 block w-full" value={current} onChange={(e) => navigate(`/fragen/${e.target.value}`)}>
              {!qs.some((q) => q.id === current) && <option value={current}>{t("q_archived")}</option>}
              {[...moved, ...quiet].map(({ q }) => <option key={q.id} value={q.id}>{qNo(q, q.id)}. {pick(q, "title")}</option>)}
            </select>
          </label>
          <Link to="/fragen/verwalten" className="btn btn-small">{t("q_manage")}</Link>
        </div>
        <nav className="hidden min-w-0 lg:block lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-2" aria-label={t("nav_fragen")}>
          <ListHead label={t("q_with_new")} count={t("n_of", { a: moved.length, b: qs.length })} />
          {moved.length === 0 && <p className="rule mut py-3.5 px-3.5">{t("moving_none")}</p>}
          <ul>
            {moved.map(({ q, n }) => (
              <Item key={q.id} q={q} n={n} period={period} current={q.id === current} />
            ))}
          </ul>
          <ListHead label={t("q_without_new")} count={String(quiet.length)} className="mt-7" />
          <ul>
            {quiet.map(({ q }) => (
              <Item key={q.id} q={q} n={0} period={period} current={q.id === current} />
            ))}
          </ul>
          <p className="px-3.5 mt-7">
            <Link to="/fragen/verwalten" className="btn btn-small">
              {t("q_manage")}
            </Link>
          </p>
        </nav>
        <QuestionSheet key={current} id={current} period={period} />
      </div>
    );
  };

  return (
    <div className="fade-in">
      <PageHeader title={t("nav_fragen")} />
      {body()}
    </div>
  );
}

function ListHead({ label, count, className = "" }: { label: string; count: string; className?: string }) {
  return (
    <p className={`cap flex justify-between gap-3 px-3.5 pb-2 ${className}`}>
      <span>{label}</span>
      <span className="num mut">{count}</span>
    </p>
  );
}

function Item({ q, n, period, current }: { q: QuestionOut; n: number; period: Period; current: boolean }) {
  const t = useT();
  return (
    <li className="rule">
      <Link to={`/fragen/${q.id}`} aria-current={current ? "true" : undefined} className="hit grid grid-cols-[34px_minmax(0,1fr)] gap-y-3 px-3.5 py-3.5">
        <span className="num font-bold">{qNo(q, q.id)}</span>
        <span>
          {pick(q, "title")}
          {n > 0 && <span className="new ml-2">{t("n_new", { n })}</span>}
        </span>
        {n > 0 ? (
          <span className="col-start-2">
            <TiltBar q={q} balance={balanceAt(q, period)} movement={q.movement} />
          </span>
        ) : (
          <MovementText q={q} movement={q.movement} className="col-start-2 -mt-2 text-[13.5px] leading-[20px] mut" />
        )}
      </Link>
    </li>
  );
}

const PANELS = { signals: "q_signals", criteria: "q_criteria", trend: "q_trend" } as const;
const DIRECTIONS = { all: "q_all_directions", for: "q_direction_for", against: "q_direction_against" } as const;

function QuestionSheet({ id, period }: { id: string; period: Period }) {
  const t = useT();
  const [panel, setPanel] = useState<keyof typeof PANELS>("signals");
  const [direction, setDirection] = useState<keyof typeof DIRECTIONS>("all");
  const [allDates, setAllDates] = useState(false);
  const res = useAsync(() => api.question(id, { since: period.from, until: period.to }), [id, period.from, period.to]);
  const history = useAsync(() => allDates ? api.question(id) : Promise.resolve(null), [id, allDates]);
  if (res.error) return <div className="sheet"><Fail error={res.error} retry={res.reload} emptyKey="q_not_found" /></div>;
  if (!res.data || res.loading) return <div className="sheet"><Loading /></div>;
  const q = res.data;
  const evidence = q.evidence ?? q.latest ?? [];
  const visible = (allDates ? history.data?.evidence ?? [] : evidence)
    .filter((item) => direction === "all" || item.direction === direction);

  return (
    <article className="sheet min-w-0">
      <header>
        {!q.replaced_by_id && (
          <Link to={`/fragen/${q.id}/bearbeiten`} className="btn btn-small float-right ml-3 mb-2">{t("q_edit")}</Link>
        )}
        <p className="meta items-center">
          <span>{t("q_label", { n: qNo(q, q.id) })}</span>
          <span>{t("q_version", { n: q.version ?? 1 })}</span>
          {q.archived_at && <span className="tag">{t("q_archived")}</span>}
          <span>{evidence.length === 1 ? t("n_evidence_1") : t("q_evidence_n", { n: evidence.length })}</span>
        </p>
        <h2 className="text-[27px] leading-[35px] font-light mt-1.5">{pick(q, "title")}</h2>
        {(q.replaces_id || q.replaced_by_id) && (
          <p className="meta mt-2">
            {q.replaces_id && <Link className="link" to={`/fragen/${q.replaces_id}`}>{t("q_previous_version")}</Link>}
            {q.replaced_by_id && <Link className="link" to={`/fragen/${q.replaced_by_id}`}>{t("q_newer_version")}</Link>}
          </p>
        )}
      </header>

      <div role="group" aria-label={t("q_detail_sections")} className="seg flex-wrap mt-5 mb-4">
        {(Object.keys(PANELS) as (keyof typeof PANELS)[]).map((key) => (
          <button key={key} type="button" aria-pressed={panel === key} onClick={() => setPanel(key)}>{t(PANELS[key])}</button>
        ))}
      </div>

      {panel === "signals" && (
        <section aria-label={t("q_signals")}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex flex-wrap gap-1" role="group" aria-label={t("q_directions")}>
              {(Object.keys(DIRECTIONS) as (keyof typeof DIRECTIONS)[]).map((side) => (
                <button key={side} type="button" className="btn btn-small" aria-pressed={direction === side}
                        onClick={() => setDirection(side)}>{t(DIRECTIONS[side])}</button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allDates}
              onChange={(e) => setAllDates(e.target.checked)} />{t("q_all_dates")}</label>
          </div>
          {allDates && history.error ? <Fail error={history.error} retry={history.reload} /> :
            allDates && (history.loading || !history.data) ? <Loading /> :
            visible.length === 0 ? <Empty k={allDates ? "q_no_evidence" : "q_no_period_evidence"} /> : (
              <ul>{visible.map((item) => <EvidenceRow key={item.id} item={item} />)}</ul>
            )}
        </section>
      )}

      {panel === "criteria" && (
        <section aria-label={t("q_criteria")} className="space-y-5">
          <Definition label={t("q_driver")} text={pick(q, "driver")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rule pt-3"><Definition label={`${t("q_direction_for")} · ${pick(q, "for_label")}`} text={pick(q, "for")} /></div>
            <div className="rule pt-3"><Definition label={`${t("q_direction_against")} · ${pick(q, "against_label")}`} text={pick(q, "against")} /></div>
          </div>
          {q.sources_de && <div className="rule pt-3"><Definition label={t("q_where")} text={q.sources_de} /></div>}
        </section>
      )}

      {panel === "trend" && (
        <section aria-label={t("q_trend")} className="space-y-4">
          <TiltBar q={q} balance={balanceAt(q, period)} movement={q.movement} size="l" />
          <div><h3 className="cap">{t("q_movement_4w")}</h3><MovementText q={q} movement={q.movement} /></div>
          <div>
            <h3 className="cap">{t("q_weeks")}</h3>
            <p className="mut text-sm mt-1 mb-2">{t("q_balance_hint")}</p>
            <div className="max-w-[620px]"><BalanceSpark series={q.series ?? []} q={q} size="l" /></div>
          </div>
        </section>
      )}
    </article>
  );
}

function Definition({ label, text }: { label: string; text: string }) {
  return <div><h3 className="font-bold">{label}</h3><p className="mt-1.5">{text}</p></div>;
}

function EvidenceRow({ item }: { item: JudgementOut }) {
  const t = useT();
  const side: Direction = item.direction;
  return (
    <li className="rule space-y-2 py-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="tag">{t(DIRECTIONS[side])}</span><StrengthMark strength={item.strength} />
      </div>
      <CitedSignalLine s={item.signal} />
      <Quote text={item.quote} className="text-[16px] leading-[24px]" />
      <details className="text-sm">
        <summary className="link cursor-pointer">{t("q_evidence_reason")}</summary>
        <p className="mt-1.5">{pick(item, "rationale")}</p>
      </details>
    </li>
  );
}
