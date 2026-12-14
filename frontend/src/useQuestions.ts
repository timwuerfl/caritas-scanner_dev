import { useMemo } from "react";
import { questionCatalogueCached } from "./api";
import { inPeriod, type Period } from "./period";
import type { QuestionCatalogueEntry, WeekPoint } from "./types";
import { useAsync } from "./useAsync";

/** All versions keyed by id, so historical reports and judgements keep their question labels. */
export function useQuestionsMap(): Record<string, QuestionCatalogueEntry> {
  const res = useAsync(questionCatalogueCached, []);
  return useMemo(() => Object.fromEntries((res.data ?? []).map((q) => [q.id, q])), [res.data]);
}

/** The number a question is shown under: its place in the list; the id's digits when the question is unknown. */
export function qNo(q: { sort?: number } | null | undefined, id: string): string {
  return q?.sort != null ? String(q.sort) : qNumber(id);
}

/** "3" for "q03". */
export function qNumber(id: string): string {
  const m = /(\d+)$/.exec(id);
  return m ? String(Number(m[1])) : id;
}

/**
 * Evidence a question gained inside the period, from its weekly series (twelve weeks back;
 * a week counts when its Monday lies in the period). Older periods read as zero.
 */
export function evidenceIn(q: { series?: WeekPoint[] }, p: Period): number {
  return (q.series ?? []).reduce((n, w) => (inPeriod(w.week.slice(0, 10), p) ? n + w.n : n), 0);
}

/** The running balance as it stood at the end of the period; today's balance when the series does not reach back. */
export function balanceAt(q: { series?: WeekPoint[]; balance: number }, p: Period): number {
  const upTo = (q.series ?? []).filter((w) => w.week.slice(0, 10) <= p.to);
  return p.offset === 0 || upTo.length === 0 ? q.balance : upTo[upTo.length - 1].balance;
}
