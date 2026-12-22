import { fmt, type Paged } from "./api";

/** What the monitoring part of the API answers with. */
export type ViewKey = "projects" | "overview" | "keywords" | "pages" | "technical" | "plan" | "improvements" | "tasks" | "timeline" | "alerts" | "reports" | "settings";
export type CompareKey = "day" | "7" | "28" | "mtd" | "custom";
export const COMPARE_LABEL: Record<CompareKey, string> = { day: "Day against day", "7": "Last 7 days", "28": "Last 28 days", mtd: "This month so far", custom: "Own dates" };

export interface Period {
  kind: CompareKey;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  text: string;
  note: string | null;
}
export interface Person {
  id: string;
  name: string;
  photo: string | null;
}
export type Phase = "fix" | "pages" | "improve" | "links" | "combine";
export interface AlertRow {
  id: number;
  projectId: string;
  projectName: string;
  type: string;
  severity: string;
  title: string;
  body: string;
  link: string;
  at: number;
  unopened: boolean;
  archived: boolean;
}
export interface MonitorState {
  badges: { recs: number; tasks: number; alerts: number; reports: number };
  latest: AlertRow[];
  projects: { id: string; name: string; domain: string; enabled: boolean }[];
  people: (Person & { role: string })[];
  google: "none" | "client" | "connected" | "broken";
  writer: string | null;
  phases: Record<Phase, string>;
  today: string;
}

export type HealthState = "good" | "look" | "attention" | "none";
export interface HealthInfo {
  state: HealthState;
  score: number | null;
  lost: { label: string; points: number }[];
  missing: string[];
}
export interface Figure {
  now: number | null;
  was: number | null;
  pct: number | null;
  change: number | null;
  why: string | null;
}
export interface KeywordSummary {
  tracked: number;
  checked: number;
  up: number;
  down: number;
  top10: number;
  top20: number;
  bigDrop: number;
  noPage: number;
  inTop3: number;
  inTop10: number;
  last: string | null;
}
export interface ProjectRow {
  id: string;
  name: string;
  domain: string;
  industry: string;
  enabled: boolean;
  health: HealthInfo;
  updatedAt: number | null;
  day: string | null;
  clicks?: Figure;
  impressions?: Figure;
  ctr?: Figure;
  position?: Figure;
  sessions?: Figure;
  keywords: KeywordSummary;
  checked: boolean;
  issues: { open: number; critical: number };
  recs: { fresh: number; unopened: number; chances: number };
  tasks: { pending: number; completed: number; review: number; overdue: number };
  plan: number | null;
  failed: string[];
  team: string[];
  people: string[];
}
export interface ProjectRows extends Paged<ProjectRow> {
  summary: { good: number; look: number; attention: number; none: number; overdue: number; critical: number; fresh: number; review: number };
  industries: string[];
  rules: string[];
  compare: CompareKey;
  days: string[];
  note: Period | null;
}

export interface Metric extends Figure {
  key: string;
  label: string;
  unit: "number" | "percent" | "position";
  up: boolean;
  source: string;
  period: Period | null;
  day: string | null;
  at: number | null;
}
export interface SourceState {
  key: "search" | "traffic" | "ranks" | "site" | "vitals";
  label: string;
  state: "ok" | "waiting" | "off" | "failed";
  day: string | null;
  at: number | null;
  text: string;
}
export interface PlanProgress {
  version: number | null;
  parts: { key: string; label: string; done: number; total: number }[];
  share: number | null;
}
export interface EventRow {
  id: number;
  projectId: string;
  projectName: string;
  at: number;
  type: string;
  tone: "good" | "bad" | "info";
  title: string;
  detail: string;
  url: string | null;
  keyword: string | null;
  recId: number | null;
  taskId: number | null;
  user: string;
  byPerson: boolean;
}
export interface JobRow {
  id: number;
  projectId: string;
  projectName: string;
  kind: string;
  label: string;
  status: "queued" | "running" | "waiting" | "done" | "skipped" | "failed";
  attempts: number;
  at: number;
  finishedAt: number | null;
  detail: string;
  error: string | null;
  cost: number;
  asked: boolean;
}
export interface OverviewData {
  project: { id: string; name: string; domain: string; enabled: boolean; startedAt: number | null; industry: string; hasMap: boolean };
  compare: CompareKey;
  rules: string[];
  metrics: Metric[];
  period: Period | null;
  headline: string[];
  analysis: { at: number; summary: string | null; writer: { asked: number; used: number; refused: number; error: string | null } | null } | null;
  health: HealthInfo;
  sources: SourceState[];
  keywords: KeywordSummary;
  issues: { open: number; critical: number };
  recs: { fresh: number; unopened: number; chances: number };
  tasks: { pending: number; completed: number; review: number; overdue: number };
  plan: PlanProgress;
  winners: { url: string; now: number; was: number; diff: number }[];
  losers: { url: string; now: number; was: number; diff: number }[];
  next: Rec[];
  countries: Split[];
  devices: Split[];
  spend: { used: number; limit: number };
  events: EventRow[];
  running: JobRow[];
}
export interface Split {
  key: string;
  clicks: number;
  impressions: number;
  position: number | null;
}
export interface Point {
  date: string;
  days: number;
  partial: boolean;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
  sessions: number | null;
}
export interface ChartData {
  points: Point[];
  from: string;
  to: string;
}

export interface KeywordRow {
  id: number;
  keyword: string;
  market: string;
  engine: string;
  intent: "informational" | "commercial" | "transactional" | "navigational";
  group: string;
  volume: number | null;
  targetUrl: string | null;
  archived: boolean;
  position: number | null;
  previous: number | null;
  move: number | null;
  url: string | null;
  depth: number | null;
  checked: string | null;
  checkedAt: number | null;
  previousDay: string | null;
  provider: string | null;
  flags: string[];
  gsc: { position: number; clicks: number; impressions: number } | null;
  shared: string[];
}
export interface KeywordRows extends Paged<KeywordRow> {
  summary: KeywordSummary;
  groups: string[];
  markets: string[];
  rivals: { words: number; domains: { domain: string; n: number; best: number }[] };
  market: string;
  checks: { every: string; provider: string; ready: boolean; price: number; spent: number; limit: number; depth: number; device: string; running: boolean };
  search: { first: string; last: string; at: number } | null;
}
export interface KeywordDetail extends KeywordRow {
  history: { date: string; position: number | null; url: string | null; depth: number; provider: string; top: { position: number; domain: string; url: string }[] }[];
  search: ChartData | null;
  pages: { page: string; clicks: number; impressions: number; position: number }[];
}
export interface KeywordIdea {
  keyword: string;
  source: "search" | "map";
  impressions: number | null;
  position: number | null;
  volume: number | null;
  intent: string;
  url: string | null;
}
interface Totals {
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
}
export interface QueryRow {
  key: string;
  now: Totals;
  was: Totals;
  move: number | null;
  tracked: boolean;
}

export interface PageRow {
  url: string;
  title: string;
  clicks: number | null;
  clicksWas: number | null;
  impressions: number | null;
  impressionsWas: number | null;
  ctr: number | null;
  position: number | null;
  positionWas: number | null;
  sessions: number | null;
  issues: number;
  inlinks: number | null;
  status: number | null;
  flags: string[];
  why: string[];
  recs: { id: number; title: string; category: Category }[];
}
export interface PageRows extends Paged<PageRow> {
  period: Period | null;
  compared: boolean;
  sources: SourceState[];
}
export interface PageDetail {
  url: string;
  title: string;
  page: { status: number; words: number; meta: string; h1: string; canonical: string | null; noindex: boolean; inlinks: number; contentInlinks: number; inSitemap: boolean; firstSeen: number; lastSeen: number } | null | undefined;
  chart: ChartData | null;
  queries: { query: string; clicks: number; impressions: number; position: number }[];
  changes: ChangeRow[];
  issues: Issue[];
  recs: Rec[];
  tasks: Task[];
  day: string | null;
}
export interface ChangeRow {
  id?: number;
  at: number;
  url: string;
  field: string;
  before: string;
  after: string;
}
export type Severity = "critical" | "high" | "medium" | "low";
export interface Issue {
  id: number;
  check: string;
  label: string;
  url: string;
  severity: Severity;
  evidence: string[];
  fix: string;
  state: "new" | "back" | "existing" | "resolved" | "ignored";
  firstSeen: number;
  lastSeen: number;
  resolvedAt: number | null;
  timesBack: number;
}
export interface Technical extends Paged<Issue> {
  last: { at: number; pages: number; complete: boolean; first: boolean; counts: { new: number; back: number; resolved: number; open: number }; changes: number; median: number | null; slowest: { url: string; ms: number }[]; sitemap: number; external: number; limit: number } | null;
  checks: { at: number; pages: number; usable: boolean; open: number | null; new: number | null; resolved: number | null }[];
  vitals: { form: string; date: string; lcp: number | null; inp: number | null; cls: number | null }[];
  vitalsReady: boolean;
  vitalsAsked: boolean;
  levels: Record<Severity, number>;
  kinds: { key: string; label: string; n: number }[];
  every: string;
  running: boolean;
}

export type Category = "critical" | "high" | "medium" | "low" | "opportunity" | "positive" | "info";
export type RecStatus = "new" | "approved" | "task" | "snoozed" | "dismissed" | "irrelevant" | "cleared" | "done";
export interface Rec {
  id: number;
  projectId: string;
  projectName: string;
  status: RecStatus;
  category: Category;
  title: string;
  description: string;
  why: string;
  url: string | null;
  keyword: string | null;
  source: string;
  period: string;
  previous: string | null;
  current: string | null;
  evidence: string[];
  maybe: string[];
  steps: string[];
  expected: string;
  confidence: "high" | "medium" | "low";
  effort: "small" | "medium" | "large";
  phase: Phase;
  edited: boolean;
  priority: number;
  ai: { explanation: string; steps: string[]; check: string[]; model: string; at: number } | null;
  taskId: number | null;
  snoozeUntil: string | null;
  reason: string;
  decidedBy: string | null;
  firstFound: number;
  lastFound: number;
  timesSeen: number;
  clearedAt: number | null;
  unopened: boolean;
  task?: Task | null;
}
export interface RecRows extends Paged<Rec> {
  categories: Record<Category, string>;
  statuses: Record<RecStatus, string>;
}
export interface RecDetail extends Rec {
  openTasks: { id: number; title: string }[];
  history: EventRow[];
}

export type TaskStatus = "new" | "approved" | "assigned" | "in_progress" | "blocked" | "needs_review" | "completed" | "dismissed";
export type Priority = "urgent" | "high" | "medium" | "low";
export interface Task {
  id: number;
  projectId: string;
  projectName: string;
  title: string;
  phase: Phase;
  priority: Priority;
  status: TaskStatus;
  assignee: Person | null;
  due: string | null;
  overdue: boolean;
  url: string | null;
  keyword: string | null;
  progress: number;
  items: number;
  itemsDone: number;
  recId: number | null;
  verified: "confirmed" | "still" | null;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  unopened: boolean;
}
export interface TaskDetail extends Task {
  instructions: string;
  completionNote: string;
  submittedBy: string | null;
  reviewedBy: string | null;
  createdBy: string;
  verifiedAt: number | null;
  planKind: string | null;
  planItem: string | null;
  recs: Rec[];
  gone: boolean;
  checklist: { id: number; text: string; done: boolean }[];
  log: { id: number; at: number; user: string; kind: string; body: string; file: { name: string; size: number } | null }[];
  results: null | { state: "no-data" } | { state: "wait"; day: string; days: number } | { state: "ready"; day: string; days: number; before: Totals; after: Totals; of: "page" | "query" };
  can: { decide: boolean; work: boolean; take: boolean; comment: boolean };
}

export interface PlanRow {
  id: string;
  code: string;
  title: string;
  keyword: string;
  slug: string;
  pageType: string;
  level: string;
  status: "covered" | "weak" | "gap";
  url: string | null;
  volume: number | null;
  priority: number;
  planned: boolean;
  found: "found" | "set" | "map" | null;
  steps: { live: boolean | null; details: boolean | null; linked: boolean | null; indexable: boolean | null; seen: boolean | null };
  issues: number;
  impressions: number | null;
  done: boolean;
  search: Totals | null;
  taskId: number | null;
}
export interface PlanRows extends Paged<PlanRow> {
  progress: PlanProgress;
  approved: { version: number; at: number; user: string; note: string } | null;
  proposed: {
    added: { title: string; code: string; status: string }[];
    removed: { title: string; code: string; status: string }[];
    changed: { title: string; code: string; from: string; to: string }[];
    links: { added: number; removed: number };
    merges: { added: number; removed: number };
  } | null;
  versions: { version: number; note: string; user: string; at: number; topics: number }[];
  hasMap: boolean;
  checked: number | null;
  overlap: number;
  phases: { key: Phase; label: string; tasks: Task[]; open: number; done: number }[];
}

export interface ReportRow {
  id: number;
  projectId: string;
  projectName: string;
  type: string;
  title: string;
  from: string;
  to: string;
  user: string;
  at: number;
  unopened: boolean;
  archived: boolean;
}
export interface ReportRows extends Paged<ReportRow> {
  types: Record<string, string>;
  sections: Record<string, string>;
  parts: Record<string, string[]>;
}
export interface ReportSection {
  key: string;
  title: string;
  source: string;
  text?: string[];
  stats?: { label: string; value: string; was: string | null; change: string | null; good: boolean | null }[];
  chart?: { label: string; unit: string; points: { date: string; value: number }[] };
  table?: { head: string[]; align?: ("l" | "r")[]; rows: string[][] };
  empty?: string;
}
export interface ReportDetail extends ReportRow {
  report: { type: string; project: { name: string; domain: string }; period: { from: string; to: string; prevFrom: string; prevTo: string; note: string | null }; work: { from: string; to: string }; sources: { label: string; text: string }[]; sections: ReportSection[] };
}

export type Every = "off" | "daily" | "weekly" | "monthly";
export interface Config {
  domain: string;
  industry: string;
  gscProperty: string | null;
  ga4Property: string | null;
  conversions: boolean;
  crawl: Every;
  maxPages: number;
  external: boolean;
  rank: Every;
  rankProvider: string;
  rankDepth: number;
  rankDevice: "desktop" | "mobile";
  rankLimit: number;
  market: string;
  engine: string;
  compare: CompareKey;
  dropPct: number;
  minClicks: number;
  positionDrop: number;
  alerts: Record<string, boolean>;
  email: "off" | "daily" | "weekly";
  team: string[];
  reports: { daily: boolean; weekly: boolean; monthly: boolean };
}
export interface GoogleState {
  state: "none" | "client" | "connected" | "broken";
  kind: "oauth" | "service" | null;
  account: string | null;
  problem: string | null;
  redirect: string;
}
export interface SharedSettings {
  google: GoogleState;
  vitals: boolean;
  writer: string | null;
  hour: number;
  defaults: Config;
  shared: string[];
  alerts: Record<string, string>;
  providers: { id: string; label: string; ready: boolean }[];
  markets: { key: string; label: string }[];
  jobs: Record<string, string>;
}
export interface ProjectSettings {
  id: string;
  name: string;
  enabled: boolean;
  startedAt: number | null;
  config: Config;
  ownSite: boolean;
  site: string;
  sources: SourceState[];
  keywords: number;
  spent: number;
  prices: Record<string, number>;
}
export interface GoogleProperties {
  search: { id: string; label: string; ok: boolean }[];
  analytics: { id: string; label: string }[];
  problems: string[];
}

// ── Words for codes ───────────────────────────────────────────────────────────
export const TASK_STATUS: Record<TaskStatus, string> = { new: "New", approved: "Approved", assigned: "Assigned", in_progress: "In progress", blocked: "Blocked", needs_review: "Needs review", completed: "Completed", dismissed: "Dismissed" };
export const PRIORITY: Record<Priority, string> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low" };
export const CATEGORY: Record<Category, string> = { critical: "Critical", high: "High priority", medium: "Medium priority", low: "Low priority", opportunity: "Opportunity", positive: "Good news", info: "For information" };
export const PHASE: Record<Phase, string> = { fix: "Fix what is broken", pages: "Write the missing pages", improve: "Improve existing pages", links: "Link pages together", combine: "Combine overlapping pages" };
export const HEALTH: Record<HealthState, string> = { good: "Healthy", look: "Needs a look", attention: "Needs attention", none: "No data yet" };
export const EVERY: Record<Every, string> = { off: "Off", daily: "Every day", weekly: "Every week", monthly: "Every month" };
export const SURE = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };
export const EFFORT = { small: "Small job", medium: "Medium job", large: "Large job" };

// ── Numbers ───────────────────────────────────────────────────────────────────
const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const show = {
  num: (n: number | null | undefined) => (n === null || n === undefined ? "–" : n >= 100_000 ? fmt.num(Math.round(n)) : whole(n)),
  pct: (n: number | null | undefined) => (n === null || n === undefined ? "–" : `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`),
  pos: (n: number | null | undefined) => (n === null || n === undefined ? "–" : n.toFixed(1)),
  value: (n: number | null | undefined, unit: Metric["unit"]) => (unit === "percent" ? show.pct(n) : unit === "position" ? show.pos(n) : show.num(n)),
  /** A change with its sign. */
  diff: (n: number, unit: Metric["unit"] = "number") => {
    const a = Math.abs(n);
    const t = unit === "percent" ? `${(a * 100).toFixed(1)} points` : unit === "position" ? a.toFixed(1) : whole(a);
    return `${n > 0 ? "+" : n < 0 ? "−" : ""}${t}`;
  },
  day: (d: string | null | undefined, year = false) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }) : "–"),
  date: (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
  host: (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, ""),
};
export const monitorHref = (view: ViewKey, id?: string | null, extra = "") => `/monitor?view=${view}${id ? `&id=${id}` : ""}${extra}`;
