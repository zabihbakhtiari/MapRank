"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

/** Same origin: next.config.ts forwards /api to the Node server, so the session cookie stays first-party. */
export const API = "/api";

export type Intent = "informational" | "commercial" | "transactional" | "navigational";
/** `starred` is only used for competitors that matter most. */
export type ItemState = "open" | "done" | "dismissed" | "deleted" | "starred";
export type ItemKind = "topic" | "link" | "merge" | "fix" | "keyword" | "rival";
export type Status = "covered" | "weak" | "gap";

/** A country, state or town. `code` is 0 when the place is only known by name. */
export interface Place {
  code: number;
  name: string;
  region: string;
  country: string;
  type: "country" | "region" | "city";
}
export type GeoMode = "location" | "locations" | "region" | "country" | "international";
export interface Settings {
  maxPages: number;
  market: string;
  budget: "free" | "lean" | "standard" | "deep";
  autocomplete: boolean;
  centralEntity?: string;
  sourceContext?: string;
  subtopics?: string[];
  industry?: string;
  services?: string[];
  notServices?: string[];
  geoMode?: GeoMode;
  areas?: Place[];
  countries?: string[];
  localVolumes?: boolean;
  keywordLimit?: number;
  competitorLimit?: number;
  rivalGaps?: number;
  serpChecks?: number;
  minVolume?: number;
  minKd?: number;
  maxKd?: number;
  intents?: Intent[];
  questions?: boolean;
  longTail?: boolean;
  branded?: boolean;
  include?: string[];
  exclude?: string[];
}

export interface Progress {
  step: string;
  label: string;
  pct: number;
  detail?: string;
  done?: boolean;
  error?: string;
  parts?: Parts;
}
export type PartState = "running" | "done" | "failed" | "skipped";
/** How each part of a run went. */
export type Parts = Record<string, PartState>;

export interface Counts {
  pages: number;
  keywords: number;
  pillars: number;
  topics: number;
  covered: number;
  weak: number;
  gaps: number;
  links: number;
  merges: number;
  orphans: number;
  thin: number;
  offMap: number;
}

export interface Project {
  id: string;
  name: string;
  mode: "existing" | "new";
  domain: string;
  seed: string;
  description: string;
  settings: Settings;
  status: "idle" | "running" | "done" | "error";
  error: string | null;
  cost: number;
  createdAt: number;
  updatedAt: number;
  analyzedAt: number | null;
  archivedAt: number | null;
  hasResults: boolean;
  unopened: boolean;
  counts: Counts | null;
  coverage: number | null;
  progress: Progress | null;
  estimatedCost: number;
  hasCrawl: boolean;
  /** Keywords are saved, so the map can be made again for free. */
  hasResearch: boolean;
  /** False for maps from before the quality checks. */
  checkedMap: boolean;
}

export interface Summary {
  context: {
    centralEntity: string;
    sourceContext: string;
    siteType: string;
    centralIntent: string;
    brand: string;
    topTerms: { term: string; score: number }[];
    seeds: string[];
    notes: string[];
  };
  embedder: string;
  counts: Counts;
  coverage: number;
  cost: number;
  durationMs: number;
  steps: { step: string; ms: number }[];
  warnings: string[];
}

export interface MapKeyword {
  kw: string;
  volume: number | null;
  local?: number | null;
  kd: number | null;
  intent: Intent;
  rankUrl?: string;
  rankPos?: number;
}

export type Confidence = "high" | "medium" | "low" | "none";
export type GapKind = "gap" | "improve" | "covered" | "linking" | "targeting" | "consolidate" | "unsure";
export type Action = "new-page" | "improve-page" | "add-section" | "add-faq" | "title-meta" | "wording" | "links" | "merge" | "none";
export type Needs = "write" | "improve" | "check" | "none";
export type DecisionKind = "approve" | "edit" | "reject" | "merge" | "reassign" | "covered" | "research";
export type Basis = "crawl" | "provider" | "google" | "meaning" | "you";
export interface Evidence {
  label: string;
  seen: string;
  basis: Basis;
  url?: string;
}
export interface Advice {
  gap: GapKind;
  action: Action;
  target: string | null;
  targetTitle: string | null;
  reason: string;
  confidence: Confidence;
  evidence: Evidence[];
  missing: string[];
  review: string | null;
  faq?: { question: string; outline: string[] };
  asked?: { q: string; ok: boolean | null; note: string }[];
}
export interface SerpCheck {
  at: number;
  place: string;
  keyword: string;
  shared: number | null;
  against: string | null;
  own: { position: number; url: string } | null;
  top: { position: number; domain: string; url: string; title: string }[];
}
export interface TopicDecision {
  action: DecisionKind;
  note: string;
  user: string;
  at: number;
}
/** Names of the places searches were counted in. Numbers from different places are never added up. */
export interface Places {
  wide: string | null;
  local: string | null;
}
export interface Labels {
  action: Record<Action, string>;
  gap: Record<GapKind, string>;
  confidence: Record<Confidence, string>;
}

export interface MapNode {
  id: string;
  code: string;
  zone: number;
  parentId: string | null;
  level: "root" | "pillar" | "cluster";
  section: "core" | "outer";
  title: string;
  primaryKeyword: string;
  slug: string;
  intent: Intent;
  pageType: string;
  keywords: MapKeyword[];
  keywordCount: number;
  volume: number | null;
  kd: number | null;
  status: Status;
  matchedUrl: string | null;
  matchScore: number;
  competingUrls: string[];
  priority: number;
  linkFrom: string[];
  linkTo: string[];
  state: ItemState;
  /** How many notes people left on it. */
  notes?: number;
  pillarTitle?: string;
  needs: Needs;
  decision?: TopicDecision;
  // from the quality checks, so maps made before them do not have these
  local?: number | null;
  kind?: "core" | "supporting" | "informational" | "commercial" | "local";
  place?: string | null;
  worth?: { brand: number; business: number; volume: number | null; reach: number; weak: number };
  band?: number;
  advice?: Advice;
  serp?: SerpCheck;
}

export interface NodeBrief {
  id: string;
  code: string;
  zone: number;
  title: string;
  slug: string;
  status: Status;
  matchedUrl: string | null;
  level: string;
  anchor: string;
}

export interface TopicDetail {
  node: MapNode;
  parent: NodeBrief | null;
  children: NodeBrief[];
  linkFrom: NodeBrief[];
  linkTo: NodeBrief[];
  page: (PageSummary & { metaDescription: string; h1: string; h2: string[]; canonical: string | null; noindex: boolean }) | null;
  merges: { id: string; action: MergeSuggestion["action"]; keepTitle: string; count: number; keep: boolean }[];
  noteCount: number;
  places: Places;
  checks: { id: string; title: string; state: "warn" | "fail"; fix: string; note: string | null }[];
  hasSite: boolean;
  labels: Labels;
}

export type Level = "high" | "medium" | "low";
export interface Fix {
  id: string;
  check: string;
  level: Level;
  title: string;
  detail: string;
  copy?: string;
  state: ItemState;
}
export interface SiteFix extends Fix {
  url: string;
  pageTitle: string;
  nodeId: string | null;
  nodeCode: string | null;
  nodeTitle: string | null;
}
export interface FixList extends Paged<SiteFix> {
  checked: number;
  clean: number;
  score: number | null;
  levels: Record<Level, number>;
  checks: { key: string; label: string; count: number }[];
}
export type LinkRow = Pick<LinkSuggestion, "id" | "from" | "fromTitle" | "fromCode" | "to" | "toTitle" | "toCode" | "anchor">;
export type Improvements =
  | {
      kind: "page";
      url: string;
      checkedLive: boolean;
      score: number;
      fixes: Fix[];
      answers: { label: string; ok: boolean; note: string }[];
      facts: { status: number; ms: number; kb: number; words: number; headings: number; images: number; schema: string[]; updated: string | null } | null;
      linksIn: LinkRow[];
      linksOut: LinkRow[];
    }
  | { kind: "write"; brief: { title: string; h1: string; url: string; pageType: string; schema: string; sections: { heading: string; volume: number | null }[]; questions: string[] } };

export interface Note {
  id: string;
  nodeId: string | null;
  nodeTitle: string;
  nodeCode: string | null;
  body: string;
  user: string;
  createdAt: number;
  updatedAt: number;
}
export interface RunInfo {
  id: string;
  tool: string;
  query: string;
  summary: string;
  cost: number;
  user: string;
  createdAt: number;
}
export interface TopicRef {
  id: string;
  code: string;
  title: string;
  status: Status;
  matchedUrl: string | null;
}
export interface FoundKeyword {
  kw: string;
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  intent: Intent | null;
  trend?: number[];
  rankPos?: number | null;
  rankUrl?: string;
  topic: TopicRef | null;
}
export interface KeywordRun {
  paid: boolean;
  volume: number | null;
  keywords: FoundKeyword[];
}
export interface OverviewRun {
  overview: { lines: { text: string; heading: boolean }[]; sources: { domain: string; url: string; title: string }[] } | null;
  organic: { position: number; domain: string; url: string; title: string }[];
  questions: string[];
  pending: boolean;
  hidden: number;
  topic: TopicRef | null;
  mine: { position: number; url: string } | null;
  citedAt: number | null;
  own: string | null;
  points: string[];
  questionsToAnswer: string[];
  steps: string[];
  hasPage: boolean;
}
export interface RivalsRun {
  asked: number;
  rows: { domain: string; position: number | null; traffic: number; keywords: number; visibility: number; own: boolean; general: boolean }[];
}
export interface Ranks {
  keywords: number;
  traffic: number;
  top3: number;
  top10: number;
  top20: number;
  top50: number;
}
export interface AuditRun {
  domain: string;
  home: { title: string; metaDescription: string; h1: string; words: number; schema: string[]; ms: number } | null;
  urls: number;
  sections: { name: string; pages: number }[];
  topics: (TopicRef & { volume: number | null; priority: number; theirs: string })[];
  ranks: { rival: Ranks; own: Ranks | null } | null;
  keywords: FoundKeyword[];
  ownPages: number | null;
}
export interface BacklinksRun {
  domain: string;
  summary: { rank: number; backlinks: number; domains: number; nofollowDomains: number; broken: number; spam: number | null; firstSeen: string | null };
  domains: { domain: string; rank: number; backlinks: number; spam: number | null; firstSeen: string }[];
  links: { from: string; domain: string; title: string; to: string; anchor: string; follow: boolean; broken: boolean; rank: number; spam: number | null; firstSeen: string }[];
}
export interface LinkCheckRun {
  domain: string;
  rows: { url: string; status: number | null; links: { to: string; anchor: string; rel: string }[] }[];
}

export interface LinkSuggestion {
  id: string;
  type: "hub-to-spoke" | "spoke-to-hub" | "sibling" | "bridge" | "related" | "home-to-hub";
  from: string;
  fromTitle: string;
  fromCode: string | null;
  to: string;
  toTitle: string;
  toCode: string | null;
  anchor: string;
  altAnchors: string[];
  snippet: string | null;
  reason: string;
  score: number;
  state: ItemState;
}

export interface MergeSuggestion {
  id: string;
  action: "merge" | "differentiate" | "expand-or-fold";
  keepUrl: string;
  keepTitle: string;
  pages: { url: string; title: string; wordCount: number; inlinks: number; rankedKeywords: number; code: string | null }[];
  similarity: number;
  reason: string;
  steps: string[];
  topic: string | null;
  score: number;
  state: ItemState;
}

export interface PageSummary {
  url: string;
  title: string;
  wordCount: number;
  depth: number;
  inlinks: number;
  contentInlinks: number;
  outlinks: number;
  pagerank: number;
  nodeId: string | null;
  nodeCode: string | null;
  nodeTitle: string | null;
  matchScore: number;
  kind: "content" | "utility";
  flags: string[];
  rankedKeywords: number;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pages: number;
  total: number;
  perPage: number;
  tabs: Record<string, number>;
}

export interface QueueTopic {
  id: string;
  code: string;
  title: string;
  volume: number | null;
  local?: number | null;
  priority: number;
  action: Action | null;
  review: string | null;
}
export interface Queues {
  write: { open: number; next: QueueTopic[] };
  check: { open: number; next: QueueTopic[] };
  improve: { open: number; next: QueueTopic[] };
  links: { open: number; next: { id: string; fromCode: string | null; toCode: string | null; fromTitle: string; toTitle: string; anchor: string }[] };
  merges: { open: number; next: { id: string; action: MergeSuggestion["action"]; keepTitle: string; count: number }[] };
  fixes: { open: number; score: number | null; next: { id: string; title: string; pageTitle: string; url: string; nodeId: string | null; nodeCode: string | null; level: Level }[] };
  notes: { total: number; next: Omit<Note, "nodeCode">[] };
  places: Places;
}

export interface Stats {
  intent: Record<Intent, number>;
  difficulty: Record<string, number> | null;
  positions: Record<string, number> | null;
  volume: number | null;
  depth: Record<string, number> | null;
  inlinks: Record<string, number> | null;
  progress: { topics: number; links: number };
}

export interface TopicList extends Paged<MapNode> {
  totals: { gap: number; weak: number; covered: number };
  needs: Record<Needs, number>;
  places: Places;
  pillars: { id: string; title: string; code: string; zone: number }[];
}

// ── Research: keywords, competitors, plan and audit ──────────────────────────
export interface KeywordRow {
  id: string;
  kw: string;
  volume: number | null;
  local: number | null;
  at: Record<number, number | null> | null;
  kd: number | null;
  cpc: number | null;
  intent: Intent;
  fit: "high" | "relevant" | "potential" | "irrelevant" | null;
  note: string;
  topic: { id: string; code: string; title: string; page: string | null; action: Action | null; reason: string; confidence: Confidence | null; targeted: "yes" | "partly" | "no" } | null;
  rankPos: number | null;
  rankUrl: string | null;
  features: string[];
  rival: { domain: string; position: number; url: string } | null;
  updated: string | null;
  why: string | null;
  tab: "map" | "review" | "excluded";
  waiting: boolean;
  state: ItemState;
}
export interface VolumePlace {
  code: number;
  name: string;
  type: Place["type"];
  provider: string;
  method: string;
  lang: string;
  at: number;
}
export interface KeywordList extends Paged<KeywordRow> {
  waiting: number;
  whys: { key: string; label: string; count: number }[];
  bands: { key: string; count: number }[];
  intents: Partial<Record<Intent, number>>;
  kinds: Record<string, number>;
  places: Places;
  volumes: VolumePlace[];
  difficulty: { provider: string; scale: string; at: number } | null;
  researched: { at: number; reused: boolean; asked: number; found: number } | null;
  checked: boolean;
}
export type RivalKind = "direct" | "search" | "content" | "directory" | "info" | "irrelevant";
export interface RivalItem {
  id: string;
  domain: string;
  kind: RivalKind;
  label: string;
  why: string;
  keywords: number;
  position: number | null;
  traffic: number;
  seen: { title: string; pages: number | null; services: string[] } | null;
  from: "search" | "you";
  found: number;
  gap: number;
  state: ItemState;
}
export interface RivalList extends Paged<RivalItem> {
  limit: number | null;
  levels: Record<string, number>;
  max: number;
  own: string;
}
export type PlanSection = "opportunities" | "improvements" | "technical" | "links" | "merges" | "review" | "excluded";
export interface PlanItem {
  id: string;
  kind: "topic" | "fix" | "link" | "merge" | "keyword";
  title: string;
  code: string | null;
  nodeId: string | null;
  action: string;
  page: string | null;
  pageTitle: string | null;
  reason: string;
  confidence: Confidence | null;
  keyword: string | null;
  volume: number | null;
  local: number | null;
  kd: number | null;
  intent: Intent | null;
  priority: number;
  evidence: Evidence[];
  review: string | null;
  decision: TopicDecision | null;
  extra: string[];
}
export interface Quality {
  original: number;
  validated: number;
  excluded: Record<string, number>;
  unmeasured: number;
  volumes: VolumePlace[];
  difficulty: { provider: string; scale: string; at: number } | null;
  research: { at: number; reused: boolean; asked: number; found: number };
  checks: { id: string; label: string; ok: boolean; count: number; note: string }[];
}
export interface PlanList extends Paged<PlanItem> {
  section: PlanSection;
  sections: { id: PlanSection; label: string; about: string; count: number }[];
  totals: Record<"original" | "validated" | "review" | "excluded" | "waiting" | "gaps" | "newPages" | "improvements" | "faqs" | "sections" | "titles" | "covered" | "topicsToReview", number>;
  reasons: { key: string; label: string; count: number }[];
  places: Places;
  quality: Quality | null;
  merged: { id: string; title: string; into: string; intoTitle: string; user: string; at: number }[];
  labels: Labels & { excluded: Record<string, string> };
}
export type AuditState = "pass" | "warn" | "fail" | "skip";
export interface AuditCheck {
  id: string;
  group: string;
  title: string;
  rule: string;
  source: "Ahrefs" | "SensAI" | "Both";
  ours?: boolean;
  state: AuditState;
  seen: string;
  fix: string;
  items: { nodeId?: string; code?: string; title: string; url?: string | null; note?: string }[];
  total: number;
  view: string | null;
  weight: number;
}
export interface MapAudit {
  score: number | null;
  counts: Record<AuditState, number>;
  groups: { id: string; label: string; about: string; score: number | null; pass: number; total: number }[];
  checks: AuditCheck[];
}
export interface Estimate {
  lines: { key: string; label: string; requests: number; rows: number; cost: number }[];
  total: number;
  requests: number;
  balance: number | null;
  enough: boolean;
  big: string[];
  fits: { keywords: number; total: number } | null;
  month: number;
  asked: { keywords: number; competitors: number; gaps: number; serp: number; pages: number; places: number };
  configured: boolean;
  /** The same order at every size, so each choice can carry its own price. */
  levels: Record<string, number>;
}
export interface Detected {
  market: string;
  sure: boolean;
  pages: number;
  centralEntity: string;
  sourceContext: string;
  kind: string;
  services: string[];
  areas: Place[];
}
export interface AnalysisRun {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: string;
  user: string;
  cost: number;
  asked: Record<string, number | string | boolean>;
  got: Record<string, number> | null;
  parts: Parts | null;
  error: string | null;
}
export interface Usage extends Paged<AnalysisRun> {
  month: number;
  project: number;
  balance: number | null;
  next: number;
}
export type Week = { from: number } & Record<"topic" | "link" | "fix" | "merge", number>;
export interface Standing {
  covered: number;
  weak: number;
  gap: number;
  coverage: number;
  write: number;
  improve: number;
  check: number;
  links: number;
  merges: number;
  fixes: number;
  score: number | null;
  next: { id: string; code: string; title: string; needs: Needs } | null;
}
export interface Dashboard {
  weeks: Week[];
  done: { now: number; before: number };
  projects: { id: string; name: string; mode: Project["mode"]; status: Project["status"]; analyzedAt: number | null; now: Standing | null }[];
  people: { id: string; name: string; photo: string | null; role: Role; seen: number | null; changes: number }[];
  google: { id: string; name: string; total: number; dots: { date: string; value: number | null }[] }[];
}

export type Role = "owner" | "admin" | "editor" | "viewer";
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  photo: string | null;
  active: boolean;
  notify: boolean;
  createdAt: number;
  lastSeenAt: number | null;
  pending: boolean;
}
export interface AuthState {
  needsSetup: boolean;
  user: User | null;
}
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
export const can = (user: User | null | undefined, role: Role) => Boolean(user && RANK[user.role] >= RANK[role]);
export const ROLE_TEXT: Record<Role, string> = {
  viewer: "Can open maps and export, cannot change anything",
  editor: "Can create projects, run analyses and work the queues",
  admin: "Everything an editor can, plus archive and delete projects, manage people and see the logs",
  owner: "Full access, including other owners",
};

export interface Health {
  ok: boolean;
  mail: { ok: boolean; host: string; local: boolean };
  dataforseo: { configured: boolean; balance: number | null };
  embedder: { engine: string; error: string | null };
  tools: Record<"keywords" | "overview" | "competitors" | "audit" | "auditNew" | "backlinks", number>;
  markets: { key: string; label: string }[];
  levels: { keywords: Record<string, number>; competitors: Record<string, number>; pages: number[] };
  max: { keywords: number; competitors: number; pages: number; gaps: number; serp: number; areas: number; countries: number };
  budgets: { key: Settings["budget"]; existing: number; fresh: number; limits: { suggestions: number; related: number; ranked: number; overview: number } }[];
}

export class ApiError extends Error {
  status: number;
  /** The whole answer, for errors that come with a price or a question. */
  body: Record<string, unknown>;
  constructor(message: string, status = 0, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API + path, { ...init, headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers });
  } catch {
    throw new ApiError("MapRank is not reachable. Start it with “npm run dev” in the project folder.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401 && !path.startsWith("/auth/")) invalidate("/auth/state"); // the session ended: the shell sends them to sign in
  if (!res.ok) throw new ApiError(body.error ?? (res.status >= 500 ? "The MapRank server is not responding. Check that “npm run dev” is still running." : `Request failed (${res.status}).`), res.status, body);
  return body as T;
}

export const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });

// Small shared query store: screens that ask for the same path share one request and one result.
interface Entry {
  data?: unknown;
  error: string | null;
  loading: boolean;
}
const IDLE: Entry = { error: null, loading: false };
const LOADING: Entry = { error: null, loading: true };
const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const latest = new Map<string, number>();
let requests = 0;

function put(path: string, entry: Entry) {
  entries.set(path, entry);
  listeners.get(path)?.forEach((fn) => fn());
}

function load(path: string) {
  const request = ++requests;
  latest.set(path, request);
  put(path, { ...(entries.get(path) ?? IDLE), loading: true });
  // only the newest request for a path may write, so a slow old answer cannot undo a change
  const settle = (entry: Entry) => latest.get(path) === request && put(path, entry);
  api<unknown>(path).then(
    (data) => settle({ data, error: null, loading: false }),
    (e: Error) => settle({ data: entries.get(path)?.data, error: e.message, loading: false }),
  );
}

/** Re-fetches every mounted query whose path starts with the prefix, and forgets the rest. */
export function invalidate(prefix: string) {
  for (const path of [...entries.keys()]) {
    if (!path.startsWith(prefix)) continue;
    if (listeners.get(path)?.size) load(path);
    else {
      entries.delete(path);
      latest.delete(path);
    }
  }
}

/** Drops everything, for when a different person signs in or out. */
export function clearCache() {
  latest.clear();
  entries.clear();
}

export function setCached(path: string, value: unknown) {
  latest.delete(path);
  put(path, { data: value, error: null, loading: false });
}

export function useApi<T>(path: string | null) {
  const subscribe = useCallback(
    (fn: () => void) => {
      if (!path) return () => {};
      const set = listeners.get(path) ?? new Set();
      listeners.set(path, set);
      set.add(fn);
      // several components can mount on the same path at once: one request serves them all
      if (!entries.get(path)?.loading) load(path);
      return () => {
        set.delete(fn);
      };
    },
    [path],
  );
  const entry = useSyncExternalStore(
    subscribe,
    () => (path ? (entries.get(path) ?? LOADING) : IDLE),
    () => (path ? LOADING : IDLE),
  );
  // While a list moves to another page or filter, keep showing the rows it had.
  const list = path?.includes("?") ? path.split("?")[0] : null;
  const [kept, setKept] = useState<{ list: string | null; data: unknown }>({ list: null, data: undefined });
  if (list && entry.data !== undefined && kept.data !== entry.data) setKept({ list, data: entry.data });
  const data = (entry.data ?? (list && !entry.error && kept.list === list ? kept.data : undefined)) as T | undefined;
  const reload = useCallback(() => {
    if (path) load(path);
  }, [path]);
  return { data, error: entry.error, loading: entry.loading, reload };
}

/** The full page of one topic. Real links, so it opens in a new tab like any other page. */
export const topicHref = (projectId: string, nodeId: string, tab?: string) => `/topic?id=${projectId}&node=${nodeId}${tab ? `&tab=${tab}` : ""}`;

/** Twelve pillar colours. Each holds white text at 4.5:1 or better. */
const ZONES = [
  "oklch(0.5 0.16 255)",
  "oklch(0.5 0.13 150)",
  "oklch(0.52 0.19 25)",
  "oklch(0.48 0.18 305)",
  "oklch(0.5 0.1 200)",
  "oklch(0.54 0.14 55)",
  "oklch(0.5 0.19 350)",
  "oklch(0.47 0.1 120)",
  "oklch(0.45 0.16 278)",
  "oklch(0.5 0.12 228)",
  "oklch(0.44 0.08 50)",
  "oklch(0.5 0.15 330)",
];

/** The same pillar colour as red, green and blue from 0 to 1, at another lightness, for places CSS cannot reach. */
export function zoneRgb(zone: number, lightness: number): [number, number, number] {
  const [, chroma, hue] = ZONES[Math.max(0, zone) % ZONES.length].match(/[\d.]+/g)!.map(Number);
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const out = (x: number) => Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  return [out(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), out(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), out(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}

export function zoneColor(zone: number): string {
  return zone < 0 ? "var(--ink)" : ZONES[zone % ZONES.length];
}

/** Zone index from a code such as "B4" or "AA2". */
export function zoneOfCode(code: string | null | undefined): number {
  if (!code || code === "Home") return -1;
  const letters = code.match(/^[A-Z]+/)?.[0] ?? "";
  if (!letters) return -1;
  return letters.length === 1 ? letters.charCodeAt(0) - 65 : (letters.charCodeAt(0) - 64) * 26 + (letters.charCodeAt(1) - 65);
}

export const fmt = {
  num: (n: number | null | undefined) => (n === null || n === undefined ? "–" : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US")),
  money: (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`),
  /** A price small enough that rounding to cents would mislead. */
  price: (n: number) => (n < 0.095 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`),
  path: (url: string) => {
    try {
      const u = new URL(url);
      return u.pathname === "/" ? "/" : u.pathname;
    } catch {
      return url;
    }
  },
  ago: (t: number | null) => {
    if (!t) return "never";
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  },
  time: (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
  secs: (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`),
};

export const NO_VOLUME = "Volume unavailable";
/** The number of searches people should look at first: the local one where a town was measured. The two are never mixed. */
export const searches = (x: { volume: number | null; local?: number | null }) => (x.local === undefined ? x.volume : x.local);

export const NEEDS_LABEL: Record<Needs, string> = { write: "Write a page", improve: "Improve a page", check: "Needs your decision", none: "Nothing to do" };
export const CONFIDENCE: Record<Confidence, string> = { high: "High", medium: "Medium", low: "Low", none: "Not enough evidence" };
export const BASIS_LABEL: Record<Basis, string> = { crawl: "Read on your site", provider: "Data provider", google: "Live Google results", meaning: "Compared by meaning, an estimate", you: "Decided by a person" };
export const STATUS_LABEL: Record<Status, string> = { covered: "Covered", weak: "Weak", gap: "Gap" };
export const LEVEL_LABEL: Record<Level, string> = { high: "Important", medium: "Worth doing", low: "Small win" };
export const LINK_TYPE_LABEL: Record<LinkSuggestion["type"], string> = {
  "spoke-to-hub": "Topic to hub",
  "hub-to-spoke": "Hub to topic",
  "home-to-hub": "Home to hub",
  sibling: "Sibling",
  bridge: "Bridge",
  related: "Related pages",
};
export const ACTION_LABEL: Record<MergeSuggestion["action"], string> = { merge: "Merge", differentiate: "Differentiate", "expand-or-fold": "Expand or fold" };
