"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

/** Same origin: next.config.ts forwards /api to the Node server, so the session cookie stays first-party. */
export const API = "/api";

export type Intent = "informational" | "commercial" | "transactional" | "navigational";
export type ItemState = "open" | "done" | "dismissed" | "deleted";
export type ItemKind = "topic" | "link" | "merge";
export type Status = "covered" | "weak" | "gap";

export interface Settings {
  maxPages: number;
  market: string;
  budget: "free" | "lean" | "standard" | "deep";
  autocomplete: boolean;
  centralEntity?: string;
  sourceContext?: string;
  subtopics?: string[];
}

export interface Progress {
  step: string;
  label: string;
  pct: number;
  detail?: string;
  done?: boolean;
  error?: string;
}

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
  kd: number | null;
  intent: Intent;
  rankUrl?: string;
  rankPos?: number;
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
  pillarTitle?: string;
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

export interface Queues {
  write: { open: number; next: { id: string; code: string; title: string; volume: number | null; priority: number }[] };
  improve: { open: number; next: { id: string; code: string; title: string; volume: number | null; priority: number }[] };
  links: { open: number; next: { id: string; fromCode: string | null; toCode: string | null; fromTitle: string; toTitle: string; anchor: string }[] };
  merges: { open: number; next: { id: string; action: MergeSuggestion["action"]; keepTitle: string; count: number }[] };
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
  pillars: { id: string; title: string; code: string; zone: number }[];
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
  markets: { key: string; label: string }[];
  budgets: { key: Settings["budget"]; existing: number; fresh: number; limits: { suggestions: number; related: number; ranked: number; overview: number } }[];
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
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
  if (!res.ok) throw new ApiError(body.error ?? (res.status >= 500 ? "The MapRank server is not responding. Check that “npm run dev” is still running." : `Request failed (${res.status}).`), res.status);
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

export const STATUS_LABEL: Record<Status, string> = { covered: "Covered", weak: "Weak", gap: "Gap" };
export const LINK_TYPE_LABEL: Record<LinkSuggestion["type"], string> = {
  "spoke-to-hub": "Topic to hub",
  "hub-to-spoke": "Hub to topic",
  "home-to-hub": "Home to hub",
  sibling: "Sibling",
  bridge: "Bridge",
  related: "Related pages",
};
export const ACTION_LABEL: Record<MergeSuggestion["action"], string> = { merge: "Merge", differentiate: "Differentiate", "expand-or-fold": "Expand or fold" };
