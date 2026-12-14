// --- vocabulary (binding: backend mhs/vocab.py) ---------------------------------------------
export type Layer = "gemeinden" | "landkreis" | "wohlfahrt" | "kirche" | "bezirk" | "freistaat" | "bund" | "medien" | "vergleich";

export const LAYERS: Layer[] = ["gemeinden", "landkreis", "wohlfahrt", "kirche", "bezirk", "freistaat", "bund", "medien", "vergleich"];

export type Family = "struktur" | "personal" | "bedarf" | "geld" | "regeln" | "stimmung";
export const FAMILIES: Family[] = ["struktur", "personal", "bedarf", "geld", "regeln", "stimmung"];

export type EntityKind = "place" | "organisation" | "forum" | "programme" | "office";
export type ActorKind = "authority" | "provider" | "forum" | "church" | "funder" | "programme" | "media" | "peer" | "other";
export const ACTOR_KINDS: ActorKind[] = ["authority", "provider", "forum", "church", "funder", "programme", "media", "peer", "other"];

export type Relation = "funding" | "commissioning" | "membership" | "coordination" | "supervision" | "cooperation" | "consultation" | "transfer";
export type Direction = "for" | "against";
export type Movement = "for" | "against" | "mixed" | "quiet";
export type Strength = "weak" | "moderate" | "strong";
export type EventKind = "event" | "deadline" | "window";
export type Origin = "report" | "signal";

export interface Label {
  de: string;
}

// --- signals -----------------------------------------------------------------------------------
export interface Factors {
  authority: number;
  regional_relevance: number;
  novelty: number;
  consequence: number;
  forward_lag: number;
}

export interface StoryBrief {
  id: string;
  corroboration_count: number;
  distinct_sources: number;
  confidence: number;
  score: number;
  first_seen: string | null;
  last_seen: string | null;
  members?: StoryMember[];
}

export interface StoryMember {
  id: string;
  headline_de: string;
  source_name: string | null;
  source_slug: string | null;
  layer: Layer | null;
  url: string | null;
  published_at: string | null;
  is_founder: boolean;
  nearest_distance: number | null;
}

export interface Signal {
  id: string;
  headline_de: string;
  summary_de: string | null;
  signal_type: string;
  layer: Layer | null;
  source_name: string | null;
  source_slug: string | null;
  authority_tier: string | null;
  url: string | null;
  original_title: string | null;
  published_at: string | null;
  score: number;
  is_founder: boolean;
  factors: Factors;
  topics: string[];
  places: string[];
  story: StoryBrief | null;
  entities?: EntityBrief[];
  events?: EventOut[];
  /** /api/signals/{id} only (Task 4/5 additions). */
  judgements?: JudgementOut[];
  edges?: NetEdge[];
}

/** The short signal shape the questions, network and report endpoints embed. */
export interface CitedSignal {
  id?: string;
  headline_de: string;
  layer?: Layer | null;
  source_name?: string | null;
  url: string | null;
  published_at: string | null;
}

export interface EntityBrief {
  id: string;
  slug: string;
  kind: EntityKind | string;
  name: string;
  seeded: boolean;
  actor_kind?: ActorKind | null;
  count_30d?: number;
  count_90d?: number;
}

export interface EntityDetail extends EntityBrief {
  aliases: string[];
  timeline: Signal[];
  weekly: [string, number][];
}

// --- events / calendar ---------------------------------------------------------------------------
export interface EventOut {
  id: string;
  slug?: string | null;
  name: string;
  kind?: EventKind;
  origin?: Origin;
  note_de?: string | null;
  organizer: string | null;
  location: string | null;
  place?: string | null;
  programme?: string | null;
  start_date: string | null;
  end_date: string | null;
  deadline: string | null;
  topic: string | null;
  registration_url: string | null;
  funding_program: string | null;
  target_audience: string | null;
  brief_ref?: string | null;
  signal_id: string | null;
  signal?: { id: string; headline_de: string; layer: Layer | null; url: string | null };
}

// --- questions (Task 4) --------------------------------------------------------------------------
export interface JudgementOut {
  id: string;
  question_id: string;
  direction: Direction;
  strength: Strength;
  weight: number;
  quote: string;
  rationale_de: string;
  model: string;
  created_at: string;
  signal: CitedSignal & { id: string };
}

export interface WeekPoint {
  week: string;
  net: number;
  balance: number;
  n: number;
}

export interface QuestionLabels {
  id: string;
  title_de: string;
  for_label_de: string;
  against_label_de: string;
}

/** One version of a monitoring question: editing its content creates a new version, the old one is archived. */
export interface QuestionVersion extends QuestionLabels {
  sort: number;
  version: number;
  revision: number;
  archived_at: string | null;
  replaces_id: string | null;
  driver_de: string;
}

export interface QuestionCatalogueEntry extends QuestionVersion {
  replaced_by_id: string | null;
}

export interface QuestionOut extends QuestionVersion {
  period_count?: number | null;
  balance: number;
  movement: Movement;
  series: WeekPoint[];
  counts: { for: number; against: number };
  latest: JudgementOut[];
}

export interface QuestionDetail extends QuestionOut {
  replaced_by_id: string | null;
  for_de: string;
  against_de: string;
  sources_de: string;
  evidence: JudgementOut[];
}

export type QuestionFields = Pick<QuestionDetail, "title_de" | "driver_de" | "for_label_de" | "against_label_de" | "for_de" | "against_de" | "sources_de">;

export interface QuestionReviewDraft {
  field: keyof QuestionFields;
  text: string;
  context: Partial<QuestionFields>;
}

export interface QuestionReviewResult {
  assessment: string;
  suggestion: string;
}

export interface QuestionMoving extends QuestionLabels {
  sort: number;
  movement: Movement;
  balance: number;
}

// --- network (Task 5) ----------------------------------------------------------------------------
export interface NetNode {
  id: string;
  slug: string;
  name: string;
  kind: EntityKind | string;
  actor_kind: ActorKind | string | null;
  seeded: boolean;
  degree: number;
  signals_30d: number;
}

export interface NetEdge {
  id: string;
  a: string;
  b: string;
  relation: Relation | string;
  origin: Origin;
  confidence: string | null;
  evidence_de: string | null;
  quote: string | null;
  brief_ref: string | null;
  signal: (CitedSignal & { id: string }) | null;
}

export interface ForumProfile {
  slug: string;
  name: string;
  convener_de: string;
  attendance_visible: boolean;
  public_minutes: boolean;
  treatment_de: string;
  brief_ref: string | null;
}

export interface NetworkGap {
  id: string;
  kind: string;
  title_de: string;
  detail_de: string;
  actor_slugs: string[];
}

export interface Network {
  nodes: NetNode[];
  edges: NetEdge[];
  forums: ForumProfile[];
  gaps: NetworkGap[];
}

// --- reports (Task 6) ----------------------------------------------------------------------------
export interface ReportBrief {
  id: string;
  week: string | null;
  kind: "w" | "m" | "q";
  period_start: string | null;
  period_end: string | null;
  period_through: string | null;
  partial: boolean;
  created_at: string;
  model: string;
  lead_de: string;
}

export interface ReportPayload {
  lead_de: string;
  questions: { question_id: string; movement: Movement; note_de: string; judgement_ids: string[] }[];
  sections: { layer: Layer; items: { signal_id: string; note_de: string }[] }[];
  chains: { title_de: string; signal_ids: string[] }[];
  watch: { event_id: string; why_de: string }[];
  friday_de: string;
  friday_signal_ids: string[];
}

export interface ReportFull extends ReportBrief, Partial<Omit<ReportPayload, "lead_de">> {
  /** Some serialisations nest the model's output under `payload`. */
  payload?: Partial<ReportPayload>;
  signals?: Record<string, CitedSignal>;
  events?: Record<string, EventOut>;
  judgements?: Record<string, JudgementOut>;
}

// --- overview / meta / sources -------------------------------------------------------------------
export interface Mover {
  topic: string;
  layer: Layer;
  current: number;
  previous: number;
  delta: number;
}

export interface CycleOut {
  id: string;
  mode: "live" | "mock";
  started_at: string | null;
  finished_at: string | null;
  items_fetched: number;
  items_new: number;
  extracted: number;
  signals: number;
  stories_new: number;
  corroborations: number;
  failed_sources: number;
  judged?: number;
  judgements?: number;
  edges_new?: number;
  digest_ok: boolean | null;
  error: string | null;
}

export interface TopicLabel extends Label {
  family?: Family | string;
}

export interface Meta {
  mode: "live" | "mock";
  extraction_model: string;
  digest_model: string;
  judge_model?: string;
  embedding_model: string;
  layers: Partial<Record<Layer, Label>>;
  topics: Record<string, TopicLabel>;
  families?: Record<string, Label>;
  topic_family?: Record<string, string>;
  relations?: Record<string, Label>;
  signal_types: Record<string, Label>;
  last_cycle: CycleOut | null;
  cycle_hour_utc: number;
  /** How much of an uploaded PDF is read, and how large the file may be. Older backends omit it. */
  upload_limits?: { pages: number; chars: number; megabytes: number };
}

export interface Overview {
  last_cycle: CycleOut | null;
  top_stories: Signal[];
  layers: { layer: Layer; count_7d: number; count_30d: number }[];
  next_events: EventOut[];
  latest_digest?: { id: string; lead_de: string; created_at: string; model: string } | null;
  report_lead?: { lead_de: string; week: string | null; id?: string } | null;
  questions_moving?: QuestionMoving[];
  movers: Mover[];
  totals: { signals: number; stories: number; items: number; sources_collected: number };
}

export interface SourceOut {
  id: string;
  slug: string;
  name: string;
  layer: Layer;
  authority: string;
  scope: string;
  places?: string[];
  language: string;
  method: string;
  url: string | null;
  homepage: string | null;
  priority: string;
  cadence: string | null;
  notes: string | null;
  brief_ref: string | null;
  collect: boolean;
  not_collected_reason: string | null;
  items_at_check: number | null;
  status: string;
  consecutive_failures: number;
  last_fetched_at: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  items_7d: number;
  items_30d?: number;
  signals_7d: number;
  /** "catalogue" (the original 168), "suggestion" (adopted from the weekly proposal run) or "manual" (added by a reader). Older backends omit it. */
  origin?: "catalogue" | "suggestion" | "manual";
}

/** A PDF a reader uploaded. `url` is the stored file, served by this backend. */
export interface DocumentOut {
  id: string;
  title: string;
  filename: string;
  layer: Layer;
  source_slug: string;
  url: string;
  size_bytes: number;
  pages: number;
  pages_read: number;
  chars: number;
  truncated: boolean;
  pdf_created_at: string | null;
  uploaded_at: string;
  /** pending: waits for the next cycle. discarded: extraction found no signal in it. */
  status: "pending" | "signal" | "discarded";
  signal_id: string | null;
}

// --- source suggestions (Task 9/10: self-updating sources) -------------------------------------
export type SuggestionStatus = "pending" | "adopted" | "declined" | "rejected" | "failed";

export interface Suggestion {
  id: string;
  name: string;
  url: string | null;
  layer: Layer;
  scope: string;
  places?: string[];
  rationale_de: string;
  method: string | null;
  feed_url: string | null;
  items_at_check: number | null;
  status: SuggestionStatus;
  reason: string | null;
  suggested_at: string;
  adopt_after: string | null;
  resolved_at: string | null;
  source_slug: string | null;
}

export interface SuggestionRunResult {
  proposed: number;
  pending_new: number;
  rejected: number;
  known: number;
}

export interface TrendCell {
  week: string;
  topic: string;
  layer: Layer;
  count: number;
}
