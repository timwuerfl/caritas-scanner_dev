import type {
  CycleOut,
  DocumentOut,
  EntityBrief,
  EntityDetail,
  EventOut,
  Meta,
  Mover,
  Network,
  Overview,
  QuestionCatalogueEntry,
  QuestionDetail,
  QuestionFields,
  QuestionOut,
  QuestionReviewDraft,
  QuestionReviewResult,
  ReportBrief,
  ReportFull,
  Signal,
  SourceOut,
  Suggestion,
  SuggestionRunResult,
  TrendCell,
} from "./types";

export class AuthError extends Error {}

export class HttpError extends Error {
  status: number;
  /** FastAPI's `{"detail": "..."}` body, when the error response is JSON and carries one. */
  detail?: string;
  constructor(status: number, message: string, detail?: string) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init });
  if (res.status === 401) throw new AuthError("not signed in");
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail: string | undefined;
    try {
      const j: unknown = JSON.parse(text);
      if (j && typeof j === "object" && typeof (j as Record<string, unknown>).detail === "string") {
        detail = (j as Record<string, string>).detail;
      }
    } catch {
      /* body is not JSON */
    }
    throw new HttpError(res.status, detail ?? `${res.status} ${res.statusText}: ${text.slice(0, 200)}`, detail);
  }
  return (await res.json()) as T;
}

type Params = Record<string, string | number | undefined | null>;

export function get<T>(path: string, params?: Params): Promise<T> {
  const qs = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    }
  }
  const q = qs.toString();
  return request<T>(q ? `${path}?${q}` : path);
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function put<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const isNotFound = (e: unknown) => e instanceof HttpError && e.status === 404;

/** The backend's stated reason, when there is one; otherwise the plain error message. */
export const errorDetail = (e: unknown): string => {
  if (e instanceof HttpError && e.detail) return e.detail;
  return e instanceof Error ? e.message : String(e);
};

export const api = {
  login: (password: string) => post<{ ok: boolean }>("/api/login", { password }),
  meta: () => get<Meta>("/api/meta"),
  overview: () => get<Overview>("/api/overview"),
  signals: (params: Params) => get<{ total: number; page: number; per_page: number; items: Signal[] }>("/api/signals", params),
  signal: (id: string) => get<Signal>(`/api/signals/${id}`),
  entities: (kind?: string) => get<{ items: EntityBrief[] }>("/api/entities", { kind }),
  entity: (slug: string) => get<EntityDetail>(`/api/entities/${encodeURIComponent(slug)}`),
  events: (from?: string, to?: string) => get<{ from: string; to: string; items: EventOut[] }>("/api/events", { from, to }),
  questions: (params?: Params) => get<QuestionOut[] | { items: QuestionOut[] }>("/api/questions", params).then(unwrapList),
  question: (id: string, params?: Params) => get<QuestionDetail>(`/api/questions/${encodeURIComponent(id)}`, params),
  questionCatalogue: () => get<QuestionCatalogueEntry[]>("/api/questions/catalogue"),
  reviewQuestion: (draft: QuestionReviewDraft) => post<QuestionReviewResult>("/api/questions/review", draft),
  createQuestion: (fields: QuestionFields) => post<{ id: string }>("/api/questions", fields).then(questionChanged),
  editQuestion: (id: string, fields: QuestionFields, revision: number, correction: boolean) =>
    put<{ id: string }>(`/api/questions/${encodeURIComponent(id)}`, { ...fields, revision, correction }).then(questionChanged),
  setQuestionStatus: (id: string, revision: number, archived: boolean) =>
    put<{ id: string }>(`/api/questions/${encodeURIComponent(id)}/status`, { revision, archived }).then(questionChanged),
  network: () => get<Network>("/api/network"),
  reports: (params?: Params) => get<ReportBrief[] | { items: ReportBrief[] }>("/api/reports", params).then(unwrapList),
  report: (id: string | "latest") => get<ReportFull>(id === "latest" ? "/api/reports/latest" : `/api/reports/${encodeURIComponent(id)}`),
  runReport: (kind: ReportBrief["kind"], start: string) =>
    post<{ ok: boolean; id?: string | null; reason?: string }>("/api/report/run", { kind, start }),
  trends: (weeks = 12) => get<{ weeks: number; cells: TrendCell[]; movers: Mover[] }>("/api/trends", { weeks }),
  sources: () => get<{ items: SourceOut[] }>("/api/sources"),
  addSource: (body: { url: string; name: string; layer: string }) => post<SourceOut>("/api/sources", body),
  /** The file itself is the request body; title and layer travel in the query string. */
  uploadDocument: (file: File, layer: string, title: string) => {
    const qs = new URLSearchParams({ layer, filename: file.name });
    if (title.trim()) qs.set("title", title.trim());
    return request<DocumentOut>(`/api/sources/upload?${qs}`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file });
  },
  documents: () => get<DocumentOut[]>("/api/documents"),
  cycles: () => get<{ items: CycleOut[] }>("/api/cycles"),
  runCycle: () => post<{ started: boolean; reason?: string }>("/api/cycle/run"),
  suggestions: (status: string = "all") => get<Suggestion[] | { items: Suggestion[] }>("/api/suggestions", { status }).then(unwrapList),
  declineSuggestion: (id: string) => post<unknown>(`/api/suggestions/${encodeURIComponent(id)}/decline`),
  adoptSuggestion: (id: string) => post<unknown>(`/api/suggestions/${encodeURIComponent(id)}/adopt`),
  runSuggestions: () => post<SuggestionRunResult>("/api/suggestions/run"),
};

/** The list endpoints are specified as bare arrays; accept the template's `{items}` wrapper too. */
function unwrapList<T>(r: T[] | { items: T[] }): T[] {
  return Array.isArray(r) ? r : (r?.items ?? []);
}

// Historical reports and judgements need labels for archived versions as well.
let cataloguePromise: Promise<QuestionCatalogueEntry[]> | null = null;
function questionChanged(result: { id: string }): { id: string } {
  cataloguePromise = null;
  return result;
}

export function questionCatalogueCached(): Promise<QuestionCatalogueEntry[]> {
  if (!cataloguePromise) {
    const pending = api.questionCatalogue().finally(() => {
      if (cataloguePromise === pending) cataloguePromise = null;
    });
    cataloguePromise = pending;
  }
  return cataloguePromise;
}
