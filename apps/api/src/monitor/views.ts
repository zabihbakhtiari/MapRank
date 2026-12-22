import { store } from '../db.ts';
import { mapOf } from '../topics.ts';
import { health, headline, overdue, type Analysis } from './analyse.ts';
import { PROVIDERS, rankSpend } from './collect.ts';
import { addr, all, comparable, compareKeys, one, pct, series, sourceDays, totals, traffic, type Compared, type Monitored, type Row, type Source } from './core.ts';
import { addDays, iso, localDay, periodFor, type Compare, type Period } from './dates.ts';
import { googleReady, vitalsKey } from './google.ts';
import { progress, planRows } from './plan.ts';
import type { Stored } from './analyse.ts';
import { ISSUES } from './sitecheck.ts';
import { recView } from './work.ts';

export interface Metric {
  key: string;
  label: string;
  unit: 'number' | 'percent' | 'position';
  /** Null when it is not known. That is not the same as zero. */
  now: number | null;
  was: number | null;
  change: number | null;
  pct: number | null;
  /** False when a lower number is the better one. */
  up: boolean;
  source: string;
  period: Period | null;
  day: string | null;
  at: number | null;
  why: string | null;
}
const metric = (m: Pick<Metric, 'key' | 'label' | 'unit' | 'source'> & Partial<Metric>): Metric => {
  const now = m.now ?? null;
  const was = m.was ?? null;
  return { up: true, period: null, day: null, at: null, why: null, ...m, now, was, change: now !== null && was !== null ? now - was : null, pct: now !== null && was !== null ? pct(now, was) : null };
};
const SC = 'Google Search Console';
const GA = 'Google Analytics 4';

export function metrics(m: Monitored, compare: Compare, custom?: { from: string; to: string }): Metric[] {
  const id = m.project.id;
  const s = sourceDays(id, 'search');
  const t = sourceDays(id, 'traffic');
  const p = s && periodFor(compare, s.last, custom);
  const now = p && totals(id, 'site', '', p.from, p.to);
  const was = p && comparable(s, p) ? totals(id, 'site', '', p.prevFrom, p.prevTo) : null;
  const why = !s ? (m.config.gscProperty ? 'Waiting for the first data' : 'Search Console is not connected') : !now ? 'These days are not stored' : !was ? `Stored since ${s.first}, so there is nothing to compare with` : null;
  const base = { source: SC, period: p, day: s?.last ?? null, at: s?.at ?? null, why };
  const out = [
    metric({ ...base, key: 'clicks', label: 'Clicks from Google', unit: 'number', now: now?.clicks, was: was?.clicks }),
    metric({ ...base, key: 'impressions', label: 'Times shown', unit: 'number', now: now?.impressions, was: was?.impressions }),
    metric({ ...base, key: 'ctr', label: 'Click rate', unit: 'percent', now: now?.ctr, was: was?.ctr }),
    metric({ ...base, key: 'position', label: 'Average position', unit: 'position', now: now?.position, was: was?.position, up: false }),
  ];
  const g = t && periodFor(compare, t.last, custom);
  const visits = g && traffic(id, '', g.from, g.to);
  const before = g && comparable(t, g) ? traffic(id, '', g.prevFrom, g.prevTo) : null;
  const ga = { source: GA, period: g, day: t?.last ?? null, at: t?.at ?? null, why: !t ? (m.config.ga4Property ? 'Waiting for the first data' : 'Google Analytics is not connected') : !before ? 'Nothing to compare with yet' : null };
  out.push(metric({ ...ga, key: 'sessions', label: 'Visits from organic search', unit: 'number', now: visits?.sessions, was: before?.sessions }));
  if (visits) out.push(metric({ ...ga, key: 'engaged', label: 'Engaged visits', unit: 'percent', now: visits.sessions ? visits.engaged / visits.sessions : null, was: before?.sessions ? before.engaged / before.sessions : null }));
  // conversions are only shown once a person confirmed that they are measured properly
  if (visits && m.config.conversions) out.push(metric({ ...ga, key: 'conversions', label: 'Key events', unit: 'number', now: visits.conversions, was: before?.conversions }));
  return out;
}

// ── Charts ────────────────────────────────────────────────────────────────────
export type By = 'day' | 'week' | 'month';
export interface Point {
  date: string;
  days: number;
  /** The week or month is not complete in the data. */
  partial: boolean;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
  sessions: number | null;
}
const bucketOf = (d: string, by: By) => (by === 'day' ? d : by === 'month' ? `${d.slice(0, 7)}-01` : addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7)));
const lengthOf = (b: string, by: By) => (by === 'day' ? 1 : by === 'week' ? 7 : new Date(Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)), 0)).getUTCDate());

export function chart(m: Monitored, days: number, by: By, kind = 'site', key = ''): { points: Point[]; from: string; to: string } | null {
  const id = m.project.id;
  const s = sourceDays(id, kind === 'site' ? 'search' : 'search-detail');
  if (!s) return null;
  const to = s.last;
  const from = addDays(to, 1 - days) < s.first ? s.first : addDays(to, 1 - days);
  const stored = new Map(series(id, kind, key, from, to).map((r) => [r.date, r]));
  const t = sourceDays(id, 'traffic');
  const path = kind === 'page' ? pathOf(key) : '';
  const visits = kind === 'site' || kind === 'page' ? new Map(all('SELECT date, sessions FROM traffic_daily WHERE project_id = ? AND kind = ? AND key = ? AND date BETWEEN ? AND ?', id, kind, path, from, to).map((r) => [r.date as string, r.sessions as number])) : new Map<string, number>();
  const groups = new Map<string, { n: number; c: number; i: number; p: number; s: number; sn: number }>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const b = bucketOf(d, by);
    const g = groups.get(b) ?? { n: 0, c: 0, i: 0, p: 0, s: 0, sn: 0 };
    const r = stored.get(d);
    g.n++;
    // inside the reported days a page without a row really had nothing
    if (r) {
      g.c += r.clicks;
      g.i += r.impressions;
      g.p += (r.position ?? 0) * r.impressions;
    }
    if (t && d >= t.first && d <= t.last) {
      g.s += visits.get(d) ?? 0;
      g.sn++;
    }
    groups.set(b, g);
  }
  return {
    from, to,
    points: [...groups].map(([date, g]) => ({ date, days: g.n, partial: g.n < lengthOf(date, by), clicks: g.c, impressions: g.i, ctr: g.i ? g.c / g.i : null, position: g.i ? g.p / g.i : null, sessions: g.sn === g.n ? g.s : null })),
  };
}
export const pathOf = (url: string) => {
  try {
    return new URL(url).pathname.replace(/(.)\/$/, '$1').toLowerCase();
  } catch {
    return url;
  }
};

// ── Tracked keywords ──────────────────────────────────────────────────────────
export interface KeywordRow {
  id: number;
  keyword: string;
  market: string;
  engine: string;
  intent: string;
  group: string;
  volume: number | null;
  targetUrl: string | null;
  archived: boolean;
  position: number | null;
  previous: number | null;
  /** Places won (above zero) or lost. Null when there is nothing to compare. */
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
export function keywordRows(m: Monitored): KeywordRow[] {
  const id = m.project.id;
  const checks = new Map<number, Row[]>();
  for (const r of all('SELECT * FROM (SELECT r.*, ROW_NUMBER() OVER (PARTITION BY r.keyword_id ORDER BY r.date DESC) n FROM rank_checks r JOIN tracked_keywords k ON k.id = r.keyword_id WHERE k.project_id = ?) WHERE n <= 2 ORDER BY keyword_id, n', id)) checks.set(r.keyword_id, [...(checks.get(r.keyword_id) ?? []), r]);
  const queries = new Map<string, Row[]>();
  for (const r of all('SELECT * FROM query_pages WHERE project_id = ? AND query IN (SELECT keyword FROM tracked_keywords WHERE project_id = ?) ORDER BY impressions DESC', id, id)) queries.set(r.query, [...(queries.get(r.query) ?? []), r]);
  return all('SELECT * FROM tracked_keywords WHERE project_id = ? ORDER BY keyword', id).map((k) => {
    const [cur, prev] = checks.get(k.id) ?? [];
    const a: number | null = prev?.position ?? null;
    const b: number | null = cur?.position ?? null;
    // a site outside the results that were read has no known place, so the move is counted from the edge
    const move = !cur || !prev || (a === null && b === null) ? null : (a ?? Math.max(prev.depth, b!) + 1) - (b ?? Math.max(cur.depth, a!) + 1);
    const flags: string[] = [];
    if (move !== null && move > 0) flags.push('up');
    if (move !== null && move < 0) flags.push('down');
    if (move !== null && move <= -m.config.positionDrop) flags.push('big-drop');
    if (prev && b !== null && b <= 10 && (a === null || a > 10)) flags.push('top10');
    if (prev && b !== null && b <= 20 && (a === null || a > 20)) flags.push('top20');
    if (!k.target_url) flags.push('no-page');
    if (k.target_url && cur?.url && addr(k.target_url) !== addr(cur.url)) flags.push('wrong-page');
    const qs = queries.get(k.keyword) ?? [];
    const sum = qs.reduce((s, q) => s + q.impressions, 0);
    const shared = sum >= 50 ? qs.filter((q) => q.impressions >= sum * 0.25).map((q) => q.page as string) : [];
    if (shared.length > 1) flags.push('shared');
    if (b !== null && b >= 8 && b <= 20) flags.push('chance');
    return {
      id: k.id, keyword: k.keyword, market: k.market, engine: k.engine, intent: k.intent, group: k.grp, volume: k.volume, targetUrl: k.target_url, archived: k.archived_at !== null,
      position: b, previous: a, move, url: cur?.url ?? null, depth: cur?.depth ?? null, checked: cur?.date ?? null, checkedAt: cur?.checked_at ?? null, previousDay: prev?.date ?? null, provider: cur ? (PROVIDERS[cur.provider]?.label ?? cur.provider) : null,
      flags, gsc: sum ? { position: qs.reduce((s, q) => s + q.position * q.impressions, 0) / sum, clicks: qs.reduce((s, q) => s + q.clicks, 0), impressions: sum } : null, shared: shared.length > 1 ? shared : [],
    };
  });
}
export function keywordSummary(rows: KeywordRow[]) {
  const live = rows.filter((r) => !r.archived);
  const has = (f: string) => live.filter((r) => r.flags.includes(f)).length;
  const known = live.filter((r) => r.checked);
  return { tracked: live.length, checked: known.length, up: has('up'), down: has('down'), top10: has('top10'), top20: has('top20'), bigDrop: has('big-drop'), noPage: has('no-page'), inTop3: known.filter((r) => r.position !== null && r.position <= 3).length, inTop10: known.filter((r) => r.position !== null && r.position <= 10).length, last: known.map((r) => r.checked!).sort().at(-1) ?? null };
}
/** Sites that show up for the tracked keywords, from the first five results of the last checks. */
export function rivals(m: Monitored) {
  const own = m.site ? new URL(m.site).host.replace(/^www\./, '') : '';
  const seen = new Map<string, { n: number; best: number }>();
  let words = 0;
  for (const r of all('SELECT * FROM (SELECT r.top, ROW_NUMBER() OVER (PARTITION BY r.keyword_id ORDER BY r.date DESC) n FROM rank_checks r JOIN tracked_keywords k ON k.id = r.keyword_id WHERE k.project_id = ? AND k.archived_at IS NULL) WHERE n = 1', m.project.id)) {
    words++;
    for (const t of new Map((JSON.parse(r.top) as { position: number; domain: string }[]).reverse().map((x) => [x.domain, x])).values()) {
      const s = seen.get(t.domain) ?? { n: 0, best: 99 };
      seen.set(t.domain, { n: s.n + 1, best: Math.min(s.best, t.position) });
    }
  }
  return { words, domains: [...seen].filter(([d]) => d && d !== own && !d.endsWith(`.${own}`)).map(([domain, s]) => ({ domain, ...s })).sort((a, b) => b.n - a.n || a.best - b.best).slice(0, 10) };
}
/** Searches worth following: what Google already shows the site for, then the main keywords of the map. */
export function keywordIdeas(m: Monitored, max = 40) {
  const id = m.project.id;
  const have = new Set(all('SELECT keyword FROM tracked_keywords WHERE project_id = ?', id).map((r) => r.keyword as string));
  const nodes = mapOf(id).filter((n) => n.level !== 'root');
  const byKw = new Map(nodes.flatMap((n) => n.keywords.map((k) => [k.kw, { n, k }] as const)));
  const out: { keyword: string; source: 'search' | 'map'; impressions: number | null; position: number | null; volume: number | null; intent: string; url: string | null }[] = [];
  for (const r of all('SELECT query, SUM(impressions) i, SUM(position * impressions) / SUM(impressions) p FROM query_pages WHERE project_id = ? GROUP BY query HAVING i > 0 ORDER BY i DESC LIMIT 200', id)) {
    if (have.has(r.query) || out.length >= max) continue;
    have.add(r.query);
    const hit = byKw.get(r.query);
    out.push({ keyword: r.query, source: 'search', impressions: r.i, position: r.p, volume: hit?.k.volume ?? null, intent: hit?.n.intent ?? 'informational', url: one('SELECT page FROM query_pages WHERE project_id = ? AND query = ? ORDER BY impressions DESC LIMIT 1', id, r.query)?.page ?? null });
  }
  for (const n of [...nodes].sort((a, b) => b.priority - a.priority)) {
    if (have.has(n.primaryKeyword) || out.length >= max) continue;
    have.add(n.primaryKeyword);
    out.push({ keyword: n.primaryKeyword, source: 'map', impressions: null, position: null, volume: n.volume, intent: n.intent, url: n.status === 'gap' ? null : n.matchedUrl });
  }
  return out;
}

export interface QueryRow extends Compared {
  move: number | null;
  tracked: boolean;
}
export function queryRows(m: Monitored, p: Period): QueryRow[] {
  const have = new Set(all('SELECT keyword FROM tracked_keywords WHERE project_id = ? AND archived_at IS NULL', m.project.id).map((r) => r.keyword as string));
  return compareKeys(m.project.id, 'query', p).map((c) => ({ ...c, move: c.now.position !== null && c.was.position !== null ? c.was.position - c.now.position : null, tracked: have.has(c.key) }));
}

// ── Pages ─────────────────────────────────────────────────────────────────────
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
  recs: { id: number; title: string; category: string }[];
}
export function pageRows(m: Monitored, compare: Compare, custom?: { from: string; to: string }): { rows: PageRow[]; period: Period | null; compared: boolean } {
  const id = m.project.id;
  const s = sourceDays(id, 'search-detail');
  const p = s && periodFor(compare, s.last, custom);
  const both = comparable(s, p ?? periodFor('28', localDay()));
  const rows = new Map<string, PageRow>();
  const blank = (url: string): PageRow => ({ url, title: '', clicks: p ? 0 : null, clicksWas: both ? 0 : null, impressions: p ? 0 : null, impressionsWas: both ? 0 : null, ctr: null, position: null, positionWas: null, sessions: null, issues: 0, inlinks: null, status: null, flags: [], why: [], recs: [] });
  for (const r of all('SELECT * FROM site_pages WHERE project_id = ?', id)) {
    if (r.status !== 200 || r.hops > 0) continue;
    rows.set(addr(r.url), { ...blank(r.url), title: r.title, inlinks: r.content_inlinks, status: r.status });
  }
  if (p)
    for (const c of compareKeys(id, 'page', p)) {
      const row = rows.get(addr(c.key)) ?? blank(c.key);
      Object.assign(row, { clicks: (row.clicks ?? 0) + c.now.clicks, impressions: (row.impressions ?? 0) + c.now.impressions, ctr: c.now.ctr, position: c.now.position, positionWas: both ? c.was.position : null });
      if (both) Object.assign(row, { clicksWas: (row.clicksWas ?? 0) + c.was.clicks, impressionsWas: (row.impressionsWas ?? 0) + c.was.impressions });
      rows.set(addr(c.key), row);
    }
  const t = sourceDays(id, 'traffic');
  if (t) {
    const g = periodFor(compare, t.last, custom);
    const visits = new Map(all(`SELECT key, SUM(sessions) n FROM traffic_daily WHERE project_id = ? AND kind = 'page' AND date BETWEEN ? AND ? GROUP BY key`, id, g.from, g.to).map((r) => [r.key as string, r.n as number]));
    for (const r of rows.values()) r.sessions = visits.get(pathOf(r.url)) ?? 0;
  }
  for (const r of all(`SELECT url, check_key, severity FROM issues WHERE project_id = ? AND status = 'open'`, id)) {
    const row = rows.get(addr(r.url));
    if (!row) continue;
    row.issues++;
    if (r.severity !== 'low') row.why.push(ISSUES[r.check_key]?.label ?? r.check_key);
  }
  for (const r of all(`SELECT id, json, category FROM recommendations WHERE project_id = ? AND url IS NOT NULL AND status IN ('new', 'approved', 'task') ORDER BY priority DESC`, id)) {
    const f = JSON.parse(r.json) as Stored;
    const row = rows.get(addr(f.url!));
    if (!row) continue;
    row.recs.push({ id: r.id, title: f.own?.title ?? f.title, category: r.category });
    if (f.rule === 'low-ctr') row.flags.push('low-ctr');
    if (f.category === 'opportunity' && f.rule !== 'low-ctr') row.flags.push('chance');
    if (!f.rule.startsWith('tech-') && f.category !== 'positive') row.why.push(f.description);
  }
  for (const r of rows.values()) {
    if (r.clicks !== null && r.clicksWas !== null) {
      if (r.clicks < r.clicksWas) r.flags.push('losing');
      if (r.clicks > r.clicksWas) r.flags.push('gaining');
      if (r.impressions! < r.impressionsWas! * 0.8 && r.impressionsWas! >= 50) r.flags.push('less-shown');
    }
    if (r.issues) r.flags.push('issues');
    if (r.inlinks !== null && r.inlinks < 2) r.flags.push('few-links');
    r.why = [...new Set(r.why)].slice(0, 4);
  }
  return { rows: [...rows.values()], period: p, compared: both };
}

export function pageDetail(m: Monitored, url: string) {
  const id = m.project.id;
  const a = addr(url);
  const s = sourceDays(id, 'search-detail');
  // the same page can be stored with and without "www" or a last slash; the most shown one is used
  const stored = all(`SELECT key FROM search_daily WHERE project_id = ? AND kind = 'page' GROUP BY key ORDER BY SUM(impressions) DESC`, id).find((r) => addr(r.key) === a)?.key ?? url;
  const page = all('SELECT * FROM site_pages WHERE project_id = ?', id).find((r) => addr(r.url) === a);
  return {
    url, title: page?.title ?? '', page: page && { status: page.status, words: page.words, meta: page.meta, h1: page.h1, canonical: page.canonical, noindex: page.noindex === 1, inlinks: page.inlinks, contentInlinks: page.content_inlinks, inSitemap: page.in_sitemap === 1, firstSeen: page.first_seen, lastSeen: page.last_seen },
    chart: chart(m, 90, 'day', 'page', stored),
    queries: all('SELECT query, clicks, impressions, position FROM query_pages WHERE project_id = ? AND page = ? ORDER BY impressions DESC LIMIT 15', id, stored),
    changes: all('SELECT at, url, field, before, after FROM page_changes WHERE project_id = ? ORDER BY id DESC LIMIT 5000', id).filter((c) => addr(c.url) === a).slice(0, 15),
    issues: all(`SELECT * FROM issues WHERE project_id = ? AND status = 'open'`, id).filter((r) => addr(r.url) === a).map((r) => issueView(r, 0)),
    recs: all(`SELECT * FROM recommendations WHERE project_id = ? AND url IS NOT NULL AND status IN ('new', 'approved', 'task', 'snoozed') ORDER BY priority DESC`, id).filter((r) => addr(r.url) === a).map(recView),
    day: s?.last ?? null,
  };
}

// ── Technical ─────────────────────────────────────────────────────────────────
export const issueView = (r: Row, lastCheck: number) => ({
  id: r.id as number, check: r.check_key as string, label: ISSUES[r.check_key]?.label ?? (r.check_key as string), url: r.url as string, severity: r.severity as string, evidence: JSON.parse(r.evidence) as string[], fix: r.fix as string,
  /** Where it stands against the newest site check. */
  state: (r.status !== 'open' ? r.status : r.first_check === lastCheck ? 'new' : r.reappeared_check === lastCheck ? 'back' : 'existing') as 'new' | 'back' | 'existing' | 'resolved' | 'ignored',
  firstSeen: r.first_seen as number, lastSeen: r.last_seen as number, resolvedAt: r.resolved_at as number | null, timesBack: r.times_back as number,
});
export function technical(m: Monitored) {
  const id = m.project.id;
  const checks = all('SELECT * FROM site_checks WHERE project_id = ? ORDER BY id DESC LIMIT 30', id);
  const last = checks.find((c) => c.usable === 1);
  const issues = all('SELECT * FROM issues WHERE project_id = ?', id).map((r) => issueView(r, last?.id ?? 0));
  const v = all('SELECT * FROM vitals WHERE project_id = ? AND date = (SELECT MAX(date) FROM vitals WHERE project_id = ?)', id, id);
  return {
    issues,
    last: last ? { at: last.at as number, pages: last.pages as number, complete: last.complete === 1, first: checks.filter((c) => c.usable === 1).length === 1, ...(JSON.parse(last.json) as Row) } : null,
    checks: checks.map((c) => ({ at: c.at as number, pages: c.pages as number, usable: c.usable === 1, open: (JSON.parse(c.json) as Row).counts?.open ?? null, new: (JSON.parse(c.json) as Row).counts?.new ?? null, resolved: (JSON.parse(c.json) as Row).counts?.resolved ?? null })),
    vitals: v.map((r) => ({ form: r.form as string, date: r.date as string, lcp: r.lcp as number | null, inp: r.inp as number | null, cls: r.cls as number | null })),
    vitalsReady: vitalsKey(),
    vitalsAsked: Boolean(one(`SELECT 1 x FROM monitor_jobs WHERE project_id = ? AND kind = 'vitals' AND status = 'done' LIMIT 1`, id)),
  };
}

// ── Project and workspace ─────────────────────────────────────────────────────
export interface SourceState {
  key: 'search' | 'traffic' | 'ranks' | 'site' | 'vitals';
  label: string;
  state: 'ok' | 'waiting' | 'off' | 'failed';
  day: string | null;
  at: number | null;
  text: string;
}
/** Where each kind of data comes from and how fresh it is. */
export function sources(m: Monitored): SourceState[] {
  const id = m.project.id;
  const c = m.config;
  const last = (kind: string) => one(`SELECT * FROM monitor_jobs WHERE project_id = ? AND kind = ? AND status IN ('done', 'failed', 'skipped') ORDER BY finished_at DESC LIMIT 1`, id, kind);
  const make = (key: SourceState['key'], label: string, on: boolean, off: string, days: Source | null, at: number | null, day: string | null): SourceState => {
    const job = last(key);
    if (!on) return { key, label, state: 'off', day, at, text: off };
    if (job?.status === 'failed') return { key, label, state: 'failed', day, at, text: job.error ?? 'The last run failed.' };
    if (!days && !at) return { key, label, state: 'waiting', day, at, text: job?.status === 'skipped' ? job.detail : m.enabled ? 'Waiting for the first run' : 'Starts when monitoring is on' };
    return { key, label, state: 'ok', day, at, text: '' };
  };
  const s = sourceDays(id, 'search');
  const t = sourceDays(id, 'traffic');
  const site = one('SELECT at FROM site_checks WHERE project_id = ? AND usable = 1 ORDER BY id DESC LIMIT 1', id)?.at ?? null;
  const rank = one('SELECT MAX(r.checked_at) at, MAX(r.date) day FROM rank_checks r JOIN tracked_keywords k ON k.id = r.keyword_id WHERE k.project_id = ?', id);
  const v = one('SELECT MAX(date) day, MAX(fetched_at) at FROM vitals WHERE project_id = ?', id);
  return [
    make('search', SC, googleReady() && Boolean(c.gscProperty), googleReady() ? 'Choose the property in the monitoring settings' : 'Not connected', s, s?.at ?? null, s?.last ?? null),
    make('traffic', GA, googleReady() && Boolean(c.ga4Property), googleReady() ? 'Choose the property in the monitoring settings' : 'Not connected', t, t?.at ?? null, t?.last ?? null),
    make('ranks', 'Rank checks', c.rank !== 'off', 'Rank checks are off', null, rank?.at ?? null, rank?.day ?? null),
    make('site', 'Site check', c.crawl !== 'off' && Boolean(m.site), m.site ? 'Site checks are off' : 'The site has no address yet', null, site, site ? iso(site) : null),
    make('vitals', 'Speed for real visitors', vitalsKey(), 'No Google API key', null, v?.at ?? null, v?.day ?? null),
  ];
}

export const recCounts = (id: string) => one(`SELECT COALESCE(SUM(status = 'new'), 0) fresh, COALESCE(SUM(status = 'new' AND opened_at IS NULL), 0) unopened, COALESCE(SUM(status IN ('new', 'approved') AND category = 'opportunity'), 0) chances FROM recommendations WHERE project_id = ? AND category NOT IN ('positive', 'info')`, id) as { fresh: number; unopened: number; chances: number };
export const taskCounts = (id: string) => one(`SELECT COALESCE(SUM(status NOT IN ('completed', 'dismissed')), 0) pending, COALESCE(SUM(status = 'completed'), 0) completed, COALESCE(SUM(status = 'needs_review'), 0) review FROM tasks WHERE project_id = ? AND archived_at IS NULL`, id) as { pending: number; completed: number; review: number };
const issueCounts = (id: string) => one(`SELECT COALESCE(SUM(status = 'open'), 0) open, COALESCE(SUM(status = 'open' AND severity = 'critical'), 0) critical FROM issues WHERE project_id = ?`, id) as { open: number; critical: number };

export function projectRow(m: Monitored, compare: Compare, custom?: { from: string; to: string }) {
  const id = m.project.id;
  const ms = metrics(m, compare, custom);
  const src = sources(m);
  const pick = (k: string) => {
    const x = ms.find((y) => y.key === k);
    return x && { now: x.now, was: x.was, pct: x.pct, change: x.change, why: x.why };
  };
  const at = src.map((s) => s.at ?? 0).reduce((a, b) => Math.max(a, b), 0);
  return {
    id, name: m.project.name, domain: m.site, industry: m.config.industry, enabled: m.enabled, health: health(m), updatedAt: at || null, day: ms[0].day,
    clicks: pick('clicks'), impressions: pick('impressions'), ctr: pick('ctr'), position: pick('position'), sessions: pick('sessions'),
    keywords: keywordSummary(keywordRows(m)), checked: src.find((s) => s.key === 'site')!.at !== null, issues: issueCounts(id), recs: recCounts(id), tasks: { ...taskCounts(id), overdue: overdue(id) }, plan: progress(id).share,
    failed: src.filter((s) => s.state === 'failed').map((s) => s.label), team: m.config.team,
    people: all(`SELECT DISTINCT assignee_id FROM tasks WHERE project_id = ? AND assignee_id IS NOT NULL AND archived_at IS NULL AND status NOT IN ('completed', 'dismissed')`, id).map((r) => r.assignee_id as string),
  };
}

export function overview(m: Monitored, compare: Compare, custom?: { from: string; to: string }) {
  const id = m.project.id;
  const s = sourceDays(id, 'search');
  const p = s && periodFor(compare, s.last, custom);
  const a = store.getResult<Analysis>(id, 'monitor-analysis');
  const pages = p && comparable(sourceDays(id, 'search-detail'), p) ? compareKeys(id, 'page', p) : [];
  const moved = pages.map((c) => ({ url: c.key, now: c.now.clicks, was: c.was.clicks, diff: c.now.clicks - c.was.clicks })).filter((x) => x.diff !== 0);
  const split = (kind: 'country' | 'device') => (p ? compareKeys(id, kind, p).filter((c) => c.now.impressions).sort((x, y) => y.now.clicks - x.now.clicks || y.now.impressions - x.now.impressions).slice(0, 6).map((c) => ({ key: c.key, clicks: c.now.clicks, impressions: c.now.impressions, position: c.now.position })) : []);
  return {
    metrics: metrics(m, compare, custom), period: p, headline: headline(m, p), analysis: a && { at: a.at, summary: a.summary, writer: a.writer }, health: health(m), sources: sources(m),
    keywords: keywordSummary(keywordRows(m)), issues: issueCounts(id), recs: recCounts(id), tasks: { ...taskCounts(id), overdue: overdue(id) }, plan: progress(id),
    winners: [...moved].sort((x, y) => y.diff - x.diff).filter((x) => x.diff > 0).slice(0, 5), losers: [...moved].sort((x, y) => x.diff - y.diff).filter((x) => x.diff < 0).slice(0, 5),
    next: all(`SELECT * FROM recommendations WHERE project_id = ? AND status IN ('new', 'approved') AND category NOT IN ('positive', 'info') ORDER BY priority DESC LIMIT 8`, id).map(recView),
    countries: split('country'), devices: split('device'),
    spend: { used: rankSpend(id), limit: m.config.rankLimit },
  };
}

// ── Timeline ──────────────────────────────────────────────────────────────────
export const EVENT_TYPES: Record<string, string> = {
  data: 'Data collection', traffic: 'Search traffic', ranks: 'Rankings', crawl: 'Site checks', 'issue-new': 'Problems found', 'issue-resolved': 'Problems solved', opportunity: 'Opportunities', recommendation: 'Suggestions', task: 'Tasks', plan: 'Plan', report: 'Reports', settings: 'Settings', failed: 'Failed runs',
};
export const eventView = (e: Row) => ({ id: e.id as number, projectId: e.project_id as string, projectName: e.project_name as string, at: e.at as number, type: e.type as string, tone: e.tone as 'good' | 'bad' | 'info', title: e.title as string, detail: e.detail as string, url: e.url as string | null, keyword: e.keyword as string | null, recId: e.rec_id as number | null, taskId: e.task_id as number | null, user: e.user_name as string, byPerson: e.user_id !== null });

export const planView = (m: Monitored) => ({ rows: planRows(m.project.id), progress: progress(m.project.id) });
