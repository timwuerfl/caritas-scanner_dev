import { useMemo } from "react";
import { questionCatalogueCached } from "./api";
import type { QuestionCatalogueEntry } from "./types";
import { useAsync } from "./useAsync";

/** All versions keyed by id so historical reports keep their question labels. */
export function useQuestionsMap(): Record<string, QuestionCatalogueEntry> {
  const res = useAsync(questionCatalogueCached, []);
  return useMemo(() => Object.fromEntries((res.data ?? []).map((q) => [q.id, q])), [res.data]);
}

/** "3" for "q03". */
export function qNumber(id: string): string {
  const m = /(\d+)$/.exec(id);
  return m ? String(Number(m[1])) : id;
}
