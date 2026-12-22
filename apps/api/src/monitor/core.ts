import './schema.ts';
import { dfsConfigured } from '../engine/dataforseo.ts';
import { normalizeUrl } from '../engine/extract.ts';
import { actor } from '../context.ts';
import { db, store } from '../db.ts';
import { MARKETS, type Project } from '../types.ts';
import { COMPARES, addDays, daysBetween, periodFor, type Compare, type Period } from './dates.ts';

export type Row = Record<string, any>;
export const all = (sql: string, ...args: any[]): Row[] => db.prepare(sql).all(...args) as Row[];
export const one = (sql: string, ...args: any[]): Row | undefined => db.prepare(sql).get(...args) as Row | undefined;
export const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

/** One spelling for a page address, so the crawl, Search Console and Analytics can be joined. */
export const addr = (url: string): string => (normalizeUrl(url) ?? url).replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();

// ── Settings ──────────────────────────────────────────────────────────────────
export const ALERTS = {
  traffic: 'Search clicks fall a lot',
  keyword: 'A tracked keyword falls',
  page: 'An important page loses clicks',
  technical: 'A new critical technical problem',
  opportunity: 'A new content opportunity',
  overdue: 'A task is overdue',
  failed: 'Data could not be collected',
  approval: 'Suggestions wait for approval',
  review: 'A task waits for review',
  milestone: 'A plan milestone is reached',
  assigned: 'A task is assigned to someone',
} as const;
export type AlertType = keyof typeof ALERTS;
export const EVERY = ['off', 'daily', 'weekly', 'monthly'] as const;
export type Every = (typeof EVERY)[number];
export const EVERY_DAYS: Record<Every, number> = { off: Infinity, daily: 1, weekly: 7, monthly: 30 };
export const DEPTHS = [10, 30, 50, 100];

export interface Config {
  /** The live address of a project that was planned before its site existed. */
  domain: string;
  industry: string;
  gscProperty: string | null;
  ga4Property: string | null;
  /** Set by a person who has checked that key events are measured properly. */
  conversions: boolean;
  crawl: Every;
  maxPages: number;
  external: boolean;
  rank: Every;
  rankProvider: string;
  rankDepth: number;
  rankDevice: 'desktop' | 'mobile';
  rankLimit: number;
  market: string;
  engine: string;
  compare: Compare;
  dropPct: number;
  minClicks: number;
  positionDrop: number;
  alerts: Record<AlertType, boolean>;
  email: 'off' | 'daily' | 'weekly';
  team: string[];
  reports: { daily: boolean; weekly: boolean; monthly: boolean };
}
export const DEFAULTS: Config = {
  domain: '', industry: '', gscProperty: null, ga4Property: null, conversions: false,
  crawl: 'weekly', maxPages: 500, external: true,
  rank: 'off', rankProvider: 'dataforseo', rankDepth: 30, rankDevice: 'desktop', rankLimit: 0, market: '', engine: 'google',
  compare: '28', dropPct: 25, minClicks: 20, positionDrop: 5,
  alerts: Object.fromEntries(Object.keys(ALERTS).map((k) => [k, true])) as Record<AlertType, boolean>,
  email: 'off', team: [], reports: { daily: false, weekly: true, monthly: true },
};
/** What an administrator can set for every project at once. The rest belongs to one site. */
export const SHARED: (keyof Config)[] = ['crawl', 'maxPages', 'external', 'rankDepth', 'rankDevice', 'compare', 'dropPct', 'minClicks', 'positionDrop', 'alerts', 'email', 'reports'];

export const setting = <T,>(key: string, fallback: T): T => {
  const r = one('SELECT value FROM app_settings WHERE key = ?', key);
  return r ? (JSON.parse(r.value) as T) : fallback;
};
export const putSetting = (key: string, value: unknown) =>
  run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', key, JSON.stringify(value), Date.now());
export const dropSetting = (key: string) => run('DELETE FROM app_settings WHERE key = ?', key);

const num = (v: unknown, lo: number, hi: number, fallback: number) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : fallback);
const pick = <T,>(v: unknown, from: readonly T[], fallback: T): T => (from.includes(v as T) ? (v as T) : fallback);
const yes = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/** Fills in and bounds whatever was sent; unknown fields are dropped. */
export function cleanConfig(b: Row, was: Config): Config {
  const site = b.domain === undefined ? was.domain : String(b.domain).trim();
  let domain = '';
  try {
    if (site) domain = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).origin;
  } catch {
    domain = was.domain;
  }
  const text = (v: unknown, fallback: string | null) => (v === undefined ? fallback : v ? String(v).slice(0, 200) : null);
  return {
    domain,
    industry: b.industry === undefined ? was.industry : String(b.industry).trim().slice(0, 60),
    gscProperty: text(b.gscProperty, was.gscProperty),
    ga4Property: b.ga4Property === undefined ? was.ga4Property : /^properties\/\d+$/.test(String(b.ga4Property)) ? String(b.ga4Property) : null,
    conversions: yes(b.conversions, was.conversions),
    crawl: pick(b.crawl, EVERY, was.crawl),
    maxPages: Math.round(num(b.maxPages, 10, 5000, was.maxPages)),
    external: yes(b.external, was.external),
    rank: pick(b.rank, EVERY, was.rank),
    rankProvider: pick(b.rankProvider, ['dataforseo'], was.rankProvider),
    rankDepth: pick(Number(b.rankDepth), DEPTHS, was.rankDepth),
    rankDevice: pick(b.rankDevice, ['desktop', 'mobile'] as const, was.rankDevice),
    rankLimit: num(b.rankLimit, 0, 1000, was.rankLimit),
    market: b.market !== undefined && MARKETS[String(b.market)] ? String(b.market) : was.market,
    engine: 'google',
    compare: pick(b.compare, COMPARES.filter((c) => c !== 'custom'), was.compare),
    dropPct: Math.round(num(b.dropPct, 5, 90, was.dropPct)),
    minClicks: Math.round(num(b.minClicks, 1, 100_000, was.minClicks)),
    positionDrop: Math.round(num(b.positionDrop, 1, 50, was.positionDrop)),
    alerts: Object.fromEntries(Object.keys(ALERTS).map((k) => [k, yes(b.alerts?.[k], was.alerts[k as AlertType] ?? true)])) as Config['alerts'],
    email: pick(b.email, ['off', 'daily', 'weekly'] as const, was.email),
    team: Array.isArray(b.team) ? b.team.filter((x: unknown) => typeof x === 'string').slice(0, 100) : was.team,
    reports: { daily: yes(b.reports?.daily, was.reports.daily), weekly: yes(b.reports?.weekly, was.reports.weekly), monthly: yes(b.reports?.monthly, was.reports.monthly) },
  };
}
export const sharedDefaults = (): Config => cleanConfig(setting<Row>('monitor.defaults', {}), DEFAULTS);

export interface Monitored {
  project: Project;
  enabled: boolean;
  startedAt: number | null;
  config: Config;
  /** Origin to crawl, or empty when the site does not exist yet. */
  site: string;
}
export function monitored(project: Project): Monitored {
  const r = one('SELECT * FROM monitor_config WHERE project_id = ?', project.id);
  const config = cleanConfig(r ? JSON.parse(r.json) : {}, sharedDefaults());
  if (!config.market) config.market = project.settings.market;
  return { project, enabled: r?.enabled === 1, startedAt: r?.started_at ?? null, config, site: project.domain || config.domain };
}
export const byId = (id: string): Monitored | null => {
  const p = store.getProject(id);
  return p && monitored(p);
};
export function saveConfig(id: string, config: Config, enabled: boolean) {
  const now = Date.now();
  run(
    `INSERT INTO monitor_config (project_id, enabled, started_at, json, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (project_id) DO UPDATE SET enabled = excluded.enabled, started_at = COALESCE(monitor_config.started_at, excluded.started_at), json = excluded.json, updated_at = excluded.updated_at`,
    id, enabled ? 1 : 0, enabled ? now : null, JSON.stringify(config), now,
  );
}
export const DAILY_HOUR = () => num(setting('monitor.hour', 6), 0, 23, 6);

// ── Timeline ──────────────────────────────────────────────────────────────────
export type Tone = 'good' | 'bad' | 'info';
export interface EventIn {
  type: string;
  title: string;
  detail?: string;
  tone?: Tone;
  url?: string | null;
  keyword?: string | null;
  recId?: number | null;
  taskId?: number | null;
}
export function logEvent(projectId: string, e: EventIn): void {
  const who = actor();
  run(
    'INSERT INTO events (project_id, at, type, tone, title, detail, url, keyword, rec_id, task_id, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    projectId, Date.now(), e.type, e.tone ?? 'info', e.title.slice(0, 300), (e.detail ?? '').slice(0, 1000), e.url ?? null, e.keyword ?? null, e.recId ?? null, e.taskId ?? null, who.id, who.name,
  );
}

// ── Stored numbers ────────────────────────────────────────────────────────────
export interface Totals {
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
}
const shape = (clicks: number, impressions: number, pos: number): Totals => ({ clicks, impressions, ctr: impressions ? clicks / impressions : null, position: impressions ? pos / impressions : null });

export interface Source {
  first: string;
  last: string;
  at: number;
}
export function sourceDays(projectId: string, source: 'search' | 'search-detail' | 'traffic'): Source | null {
  const r = one('SELECT * FROM coverage WHERE project_id = ? AND source = ?', projectId, source);
  return r ? { first: r.first_date, last: r.last_date, at: r.fetched_at } : null;
}
/** Null when nothing is stored for those days: missing is not zero. */
export function totals(projectId: string, kind: string, key: string, from: string, to: string): Totals | null {
  const days = sourceDays(projectId, kind === 'site' ? 'search' : 'search-detail');
  if (!days || from < days.first || to > days.last) return null;
  const r = one('SELECT COALESCE(SUM(clicks), 0) c, COALESCE(SUM(impressions), 0) i, COALESCE(SUM(pos_sum), 0) p FROM search_daily WHERE project_id = ? AND kind = ? AND key = ? AND date BETWEEN ? AND ?', projectId, kind, key, from, to)!;
  return shape(r.c, r.i, r.p);
}
export interface Traffic {
  sessions: number;
  engaged: number;
  conversions: number;
}
export function traffic(projectId: string, key: string, from: string, to: string): Traffic | null {
  const days = sourceDays(projectId, 'traffic');
  if (!days || from < days.first || to > days.last) return null;
  const r = one('SELECT COALESCE(SUM(sessions), 0) s, COALESCE(SUM(engaged), 0) e, COALESCE(SUM(conversions), 0) c FROM traffic_daily WHERE project_id = ? AND kind = ? AND key = ? AND date BETWEEN ? AND ?', projectId, key ? 'page' : 'site', key, from, to)!;
  return { sessions: r.s, engaged: r.e, conversions: r.c };
}

export interface Compared {
  key: string;
  now: Totals;
  was: Totals;
}
/** Every page or query of a site in two periods, side by side. */
export function compareKeys(projectId: string, kind: 'page' | 'query' | 'country' | 'device', p: Period): Compared[] {
  return all(
    `SELECT key,
       SUM(CASE WHEN date >= ?1 THEN clicks ELSE 0 END) c, SUM(CASE WHEN date >= ?1 THEN impressions ELSE 0 END) i, SUM(CASE WHEN date >= ?1 THEN pos_sum ELSE 0 END) p,
       SUM(CASE WHEN date <= ?2 THEN clicks ELSE 0 END) c0, SUM(CASE WHEN date <= ?2 THEN impressions ELSE 0 END) i0, SUM(CASE WHEN date <= ?2 THEN pos_sum ELSE 0 END) p0
     FROM search_daily WHERE project_id = ?3 AND kind = ?4 AND date BETWEEN ?5 AND ?6 GROUP BY key`,
    p.from, p.prevTo, projectId, kind, p.prevFrom, p.to,
  ).map((r) => ({ key: r.key, now: shape(r.c, r.i, r.p), was: shape(r.c0, r.i0, r.p0) }));
}

export function searchPeriod(projectId: string, compare: Compare, custom?: { from: string; to: string }): Period | null {
  const days = sourceDays(projectId, 'search');
  return days && periodFor(compare, days.last, custom);
}
/** True when both halves of a comparison are stored in full. */
export const comparable = (s: Source | null, p: Period) => s !== null && s.first <= p.prevFrom && s.last >= p.to;
export const pct = (now: number, was: number): number | null => (was > 0 ? ((now - was) / was) * 100 : null);

export function series(projectId: string, kind: string, key: string, from: string, to: string) {
  return all('SELECT date, clicks, impressions, pos_sum FROM search_daily WHERE project_id = ? AND kind = ? AND key = ? AND date BETWEEN ? AND ? ORDER BY date', projectId, kind, key, from, to).map((r) => ({ date: r.date as string, ...shape(r.clicks, r.impressions, r.pos_sum) }));
}

/** Compares the four weeks before a day with the same number of days after it. */
export function sinceDay(projectId: string, kind: 'page' | 'query', key: string, day: string) {
  const days = sourceDays(projectId, 'search-detail');
  if (!days) return null;
  const after = Math.min(28, daysBetween(day, days.last));
  if (after < 1) return { days: 0, before: null, after: null };
  return { days: after, before: totals(projectId, kind, key, addDays(day, -after), addDays(day, -1)), after: totals(projectId, kind, key, addDays(day, 1), addDays(day, after)) };
}

export const ranksAvailable = (): boolean => dfsConfigured();
export class JobError extends Error {
  /** Worth another try later, unlike a missing permission. */
  retry: boolean;
  /** Shown as it is when a person asked for the action. */
  statusCode = 400;
  constructor(message: string, retry = false) {
    super(message);
    this.retry = retry;
  }
}
