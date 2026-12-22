import { store, tx } from '../db.ts';
import { dfs, dfsConfigured } from '../engine/dataforseo.ts';
import { normalizeUrl, siteKey } from '../engine/extract.ts';
import { credit } from '../tools.ts';
import { MARKETS } from '../types.ts';
import { JobError, all, logEvent, one, run, sourceDays, type Monitored } from './core.ts';
import { addDays, iso, localDay, nice } from './dates.ts';
import { analyticsReport, fieldVitals, searchAnalytics, vitalsKey } from './google.ts';

export interface JobResult {
  detail: string;
  skipped?: boolean;
  cost?: number;
}

const SITE_BACK = 480; // Search Console keeps sixteen months
const DETAIL_BACK = 120;
const OVERLAP = 4;

const cover = (projectId: string, source: string, first: string, last: string) =>
  run(
    `INSERT INTO coverage (project_id, source, first_date, last_date, fetched_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (project_id, source) DO UPDATE SET first_date = MIN(first_date, excluded.first_date), last_date = MAX(last_date, excluded.last_date), fetched_at = excluded.fetched_at`,
    projectId, source, first, last, Date.now(),
  );

/** Google leaves out days without any data. Inside the reported stretch those days really are zero. */
function* days(from: string, to: string) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}

// ── Search Console ────────────────────────────────────────────────────────────
export async function collectSearch(m: Monitored): Promise<JobResult> {
  const { project, config } = m;
  if (!config.gscProperty) return { detail: 'Search Console is not connected to this project', skipped: true };
  const id = project.id;
  const today = iso(Date.now());
  const had = sourceDays(id, 'search');
  const from = had ? addDays(had.last, -OVERLAP) : addDays(today, -SITE_BACK);
  const rows = await searchAnalytics(config.gscProperty, from, today, ['date']);
  if (!rows.length) {
    if (had) return { detail: `No newer days yet. The last full day is ${nice(had.last)}`, skipped: true };
    throw new JobError('Search Console has no data for this property yet. New properties need a few days.');
  }
  const byDay = new Map(rows.map((r) => [r.keys[0], r]));
  const first = [...byDay.keys()].sort()[0];
  const last = [...byDay.keys()].sort().at(-1)!;
  const put = 'INSERT INTO search_daily (project_id, kind, key, date, clicks, impressions, pos_sum) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (project_id, kind, key, date) DO UPDATE SET clicks = excluded.clicks, impressions = excluded.impressions, pos_sum = excluded.pos_sum';
  // the days up to the first answer are only known to be empty when they follow on from stored days
  tx(() => {
    for (const d of days(had ? from : first, last)) {
      const r = byDay.get(d);
      run(put, id, 'site', '', d, r?.clicks ?? 0, r?.impressions ?? 0, (r?.position ?? 0) * (r?.impressions ?? 0));
    }
    cover(id, 'search', had ? from : first, last);
  });

  const detail = sourceDays(id, 'search-detail');
  const start = detail ? addDays(detail.last, -OVERLAP) : first > addDays(last, -DETAIL_BACK) ? first : addDays(last, -DETAIL_BACK);
  const parts: { kind: string; from: string; to: string; sums: Map<string, [string, string, number, number, number]> }[] = [];
  for (const kind of ['page', 'query', 'country', 'device'])
    for (let a = start; a <= last; a = addDays(a, 30)) {
      const b = addDays(a, 29) < last ? addDays(a, 29) : last;
      // two spellings of one address become one page
      const sums = new Map<string, [string, string, number, number, number]>();
      for (const r of await searchAnalytics(config.gscProperty, a, b, ['date', kind])) {
        const key = kind === 'page' ? (normalizeUrl(r.keys[1].replace(/#.*$/, '')) ?? r.keys[1].replace(/#.*$/, '')) : r.keys[1];
        const at = `${r.keys[0]} ${key}`;
        const s = sums.get(at) ?? [key, r.keys[0], 0, 0, 0];
        s[2] += r.clicks;
        s[3] += r.impressions;
        s[4] += r.position * r.impressions;
        sums.set(at, s);
      }
      parts.push({ kind, from: a, to: b, sums });
    }
  const pairs = await searchAnalytics(config.gscProperty, addDays(last, -27), last, ['query', 'page'], 50_000);
  // all or nothing: a half-stored week would look like a drop
  tx(() => {
    for (const p of parts) {
      run('DELETE FROM search_daily WHERE project_id = ? AND kind = ? AND date BETWEEN ? AND ?', id, p.kind, p.from, p.to);
      for (const s of p.sums.values()) run(put, id, p.kind, ...s);
    }
    run('DELETE FROM query_pages WHERE project_id = ?', id);
    for (const r of pairs) run('INSERT OR REPLACE INTO query_pages (project_id, query, page, clicks, impressions, position) VALUES (?, ?, ?, ?, ?, ?)', id, r.keys[0], normalizeUrl(r.keys[1].replace(/#.*$/, '')) ?? r.keys[1], r.clicks, r.impressions, r.position);
    cover(id, 'search-detail', start, last);
  });
  const fresh = !had || last > had.last;
  return { detail: fresh ? `Search data up to ${nice(last)}` : `No newer days yet. The last full day is ${nice(last)}`, skipped: !fresh };
}

/** Data from another property must never be mixed with the old one. */
export function forget(projectId: string, what: 'search' | 'traffic') {
  tx(() => {
    if (what === 'search') {
      run('DELETE FROM search_daily WHERE project_id = ?', projectId);
      run('DELETE FROM query_pages WHERE project_id = ?', projectId);
      run(`DELETE FROM coverage WHERE project_id = ? AND source IN ('search', 'search-detail')`, projectId);
    } else {
      run('DELETE FROM traffic_daily WHERE project_id = ?', projectId);
      run(`DELETE FROM coverage WHERE project_id = ? AND source = 'traffic'`, projectId);
    }
  });
}

// ── Analytics ─────────────────────────────────────────────────────────────────
export async function collectTraffic(m: Monitored): Promise<JobResult> {
  const { project, config } = m;
  if (!config.ga4Property) return { detail: 'Google Analytics is not connected to this project', skipped: true };
  const id = project.id;
  const had = sourceDays(id, 'traffic');
  // Analytics keeps working on a day for up to two days after it ends
  const to = addDays(iso(Date.now()), -2);
  const from = had ? addDays(had.last, -OVERLAP) : addDays(to, -DETAIL_BACK);
  if (had && had.last >= to) return { detail: `No newer days yet. The last full day is ${nice(had.last)}`, skipped: true };
  const metrics = ['sessions', 'engagedSessions', 'keyEvents'];
  const day = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  const [site, pages, events] = await Promise.all([
    analyticsReport(config.ga4Property, from, to, ['date'], metrics),
    analyticsReport(config.ga4Property, from, to, ['date', 'landingPage'], metrics),
    analyticsReport(config.ga4Property, from, to, ['date', 'eventName'], ['keyEvents']),
  ]);
  if (!site.length && !had) throw new JobError('Analytics shows no visits from organic search in the last four months.');
  const byDay = new Map(site.map((r) => [day(r.keys[0]), r.values]));
  const first = had ? from : [...byDay.keys()].sort()[0];
  const put = 'INSERT INTO traffic_daily (project_id, kind, key, date, sessions, engaged, conversions) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (project_id, kind, key, date) DO UPDATE SET sessions = sessions + excluded.sessions, engaged = engaged + excluded.engaged, conversions = conversions + excluded.conversions';
  tx(() => {
    run('DELETE FROM traffic_daily WHERE project_id = ? AND date BETWEEN ? AND ?', id, from, to);
    for (const d of days(first, to)) {
      const v = byDay.get(d) ?? [0, 0, 0];
      run(put, id, 'site', '', d, v[0], v[1], v[2]);
    }
    for (const r of pages) if (r.keys[1] && r.keys[1] !== '(not set)') run(put, id, 'page', r.keys[1].replace(/(.)\/$/, '$1').toLowerCase(), day(r.keys[0]), r.values[0], r.values[1], r.values[2]);
    for (const r of events) if (r.values[0] > 0) run(put, id, 'event', r.keys[1], day(r.keys[0]), 0, 0, r.values[0]);
    cover(id, 'traffic', first, to);
  });
  return { detail: `Visits up to ${nice(to)}` };
}

// ── Speed for real visitors ───────────────────────────────────────────────────
export async function collectVitals(m: Monitored): Promise<JobResult> {
  if (!vitalsKey()) return { detail: 'No Google API key for speed data', skipped: true };
  if (!m.site) return { detail: 'The site has no address yet', skipped: true };
  let stored = 0;
  for (const form of ['PHONE', 'DESKTOP'] as const) {
    const v = await fieldVitals(new URL(m.site).origin, form);
    if (!v) continue;
    run('INSERT OR REPLACE INTO vitals (project_id, date, form, lcp, inp, cls, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)', m.project.id, v.date, form, v.lcp, v.inp, v.cls, Date.now());
    stored++;
  }
  return stored ? { detail: 'Speed for real visitors updated' } : { detail: 'Google has too few visitors to report speed for this site', skipped: true };
}

// ── Rankings ──────────────────────────────────────────────────────────────────
/** Another rank source only has to offer these four things. */
export interface RankProvider {
  id: string;
  label: string;
  ready: () => boolean;
  price: (depth: number) => number;
  queue: typeof dfs.queueRanks;
  read: typeof dfs.readRank;
}
export const PROVIDERS: Record<string, RankProvider> = {
  dataforseo: {
    id: 'dataforseo',
    label: 'DataForSEO',
    ready: dfsConfigured,
    // first ten results with the check for tampered results, then each further ten
    price: (depth) => 0.0012 + (depth / 10 - 1) * 0.0006,
    queue: dfs.queueRanks,
    read: dfs.readRank,
  },
};
export const rankSpend = (projectId: string): number => {
  const now = new Date();
  return one(`SELECT COALESCE(SUM(cost), 0) c FROM monitor_jobs WHERE project_id = ? AND kind = 'ranks' AND created_at >= ?`, projectId, new Date(now.getFullYear(), now.getMonth(), 1).getTime())!.c;
};
export const trackedLive = (projectId: string) => all('SELECT * FROM tracked_keywords WHERE project_id = ? AND archived_at IS NULL ORDER BY id', projectId);

interface RankState {
  market: string;
  left: Record<string, string>;
  since: number;
  date: string;
  depth: number;
  done: number;
}
const RANK_WAIT = 6 * 3_600_000;
const LOOK_AGAIN = Number(process.env.RANK_POLL_MS ?? 60_000);

/** Two steps: order the checks, then come back for them. The order is saved first, so nothing is paid for twice. */
export async function collectRanks(m: Monitored, state: RankState[] | null, keep: (state: RankState[] | null, cost: number) => void): Promise<JobResult & { wait?: number }> {
  const { project, config } = m;
  const provider = PROVIDERS[config.rankProvider];
  if (!state) {
    const words = trackedLive(project.id);
    if (!words.length) return { detail: 'No keywords are tracked yet', skipped: true };
    if (!provider.ready()) throw new JobError(`${provider.label} is not set up. Add its login to apps/api/.env.`);
    if (!m.site) return { detail: 'The site has no address yet', skipped: true };
    const price = provider.price(config.rankDepth) * words.length;
    const spent = rankSpend(project.id);
    if (spent + price > config.rankLimit) throw new JobError(`This check costs about $${price.toFixed(3)} and would pass the monthly limit of $${config.rankLimit.toFixed(2)} ($${spent.toFixed(3)} used). Raise the limit in monitoring settings to go on.`);
    const left = await credit();
    if (left !== null && left < price) throw new JobError(`This check costs about $${price.toFixed(3)} and the ${provider.label} balance is $${left.toFixed(2)}.`);
    const orders: RankState[] = [];
    let cost = 0;
    let lost = 0;
    for (const market of new Set(words.map((w) => w.market as string))) {
      const list = words.filter((w) => w.market === market);
      const q = await provider.queue(list.map((w) => w.keyword), MARKETS[market] ?? MARKETS.us, config.rankDepth, config.rankDevice);
      orders.push({ market, left: q.ids, since: Date.now(), date: localDay(), depth: config.rankDepth, done: 0 });
      cost += q.cost;
      lost += q.failed.length;
      keep(orders, q.cost);
    }
    store.addCost(project.id, cost);
    await credit(true);
    return { detail: `Ordered ${words.length - lost} rank checks`, cost: 0, wait: LOOK_AGAIN };
  }

  const domain = siteKey(new URL(m.site).host);
  for (const order of state) {
    const ids = new Map(all('SELECT id, keyword FROM tracked_keywords WHERE project_id = ? AND market = ?', project.id, order.market).map((r) => [r.keyword as string, r.id as number]));
    const waiting = Object.entries(order.left);
    for (let i = 0; i < waiting.length; i += 10)
      await Promise.all(
        waiting.slice(i, i + 10).map(async ([kw, task]) => {
          const place = await provider.read(task, domain).catch((e: Error) => {
            if (!e.message.startsWith('DataForSEO')) throw e;
            return 'failed' as const;
          });
          if (!place) return;
          delete order.left[kw];
          const kid = ids.get(kw);
          if (place === 'failed' || !kid) return;
          run('INSERT OR REPLACE INTO rank_checks (keyword_id, date, position, url, depth, provider, top, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', kid, order.date, place.position, place.url, order.depth, provider.id, JSON.stringify(place.top), Date.now());
          order.done++;
        }),
      );
    keep(state, 0);
  }
  const done = state.reduce((s, o) => s + o.done, 0);
  const left = state.reduce((s, o) => s + Object.keys(o.left).length, 0);
  if (left && Date.now() - state[0].since < RANK_WAIT) return { detail: `${done} rank checks are back, ${left} still in the queue`, wait: 2 * LOOK_AGAIN };
  keep(null, 0);
  if (!done) throw new JobError(`${provider.label} returned none of the rank checks.`);
  logEvent(project.id, { type: 'ranks', title: `Rankings updated for ${done} keywords`, detail: left ? `${left} checks never came back.` : '' });
  return { detail: `${done} rankings updated${left ? `, ${left} never came back` : ''}` };
}
