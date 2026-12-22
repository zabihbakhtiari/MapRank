import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { User } from '../auth.ts';
import { WEB_ORIGIN } from '../config.ts';
import { store, tx } from '../db.ts';
import { ADMIN, VIEWER, paged, sendCsv, type Cell, type Query } from '../lists.ts';
import { normalizeKeyword } from '../engine/text.ts';
import { MARKETS } from '../types.ts';
import { ALERT_LABELS, unopenedAlerts } from './alerts.ts';
import { HEALTH_RULES } from './analyse.ts';
import { PROVIDERS, forget, rankSpend, trackedLive } from './collect.ts';
import { DAILY_HOUR, JobError, SHARED, addr, all, byId, cleanConfig, logEvent, monitored, one, putSetting, run, saveConfig, sharedDefaults, sourceDays, type Monitored, type Row } from './core.ts';
import { COMPARES, addDays, isDay, localDay, periodFor, type Compare } from './dates.ts';
import { disconnect, finishSignIn, googleReady, googleState, properties, saveClient, saveServiceAccount, startSignIn, vitalsKey } from './google.ts';
import { PHASES, approve, approvedPlan, currentPlan, pageTotals, planRows, progress, proposed, versions } from './plan.ts';
import { reportPdf } from './pdf.ts';
import { PART, REPORT_TYPES, SECTIONS, createReport, getReport, reportRow, type ReportType, type SectionKey } from './reports.ts';
import { CATEGORIES } from './rules.ts';
import { JOBS, active, ask, isJob, jobView, startClock, stopJobs, type JobKind } from './scheduler.ts';
import { ISSUES } from './sitecheck.ts';
import { EVENT_TYPES, chart, eventView, keywordIdeas, keywordRows, keywordSummary, overview, pageDetail, pageRows, projectRow, queryRows, rivals, sources, technical, type By } from './views.ts';
import { OPEN, REC_ACTIONS, REC_STATUS, TASK_ACTIONS, WorkError, attach, bulkTasks, comment, createTask, decide, editRec, editTask, fileOf, getRec, getTask, isAdmin, listTasks, moveTask, recView, setItem, taskBadge, taskDetail, waitsFor, type RecAction, type TaskAction } from './work.ts';
import { writerName } from './writer.ts';



type Req = FastifyRequest<{ Params: Record<string, string>; Querystring: Query }>;
const body = (req: FastifyRequest) => (req.body ?? {}) as Row;
const me = (req: FastifyRequest) => req.user as User;
const numbers = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter(Number.isInteger).slice(0, 1000) : []);
const has = (s: string, needle: string) => s.toLowerCase().includes(needle);
/** A page address as people type it: in full, or only the part after the domain. */
function pageUrl(v: unknown, site: string): string {
  const s = String(v ?? '').trim().slice(0, 2000);
  if (!s || /^https?:\/\/[^\s/]+\.[^\s]+$/.test(s)) return s;
  if (/^\/[^\s]*$/.test(s) && site) return `https://${site.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}${s}`;
  throw new WorkError('Enter the address of the page, like https://example.com/page or /page.');
}
const needleOf = (q: Query) => (q.q ?? '').trim().toLowerCase();

function project(id: unknown): Monitored {
  const m = byId(String(id));
  if (!m) throw new WorkError('Project not found.', 404);
  return m;
}
function comparing(q: Query, fallback: Compare): { compare: Compare; custom?: { from: string; to: string } } {
  const compare = COMPARES.includes(q.compare as Compare) ? (q.compare as Compare) : fallback;
  if (compare !== 'custom') return { compare };
  return isDay(q.from) && isDay(q.to) && q.from <= q.to ? { compare, custom: { from: q.from, to: q.to } } : { compare: fallback };
}
/** Counts for each tab, then the rows of the chosen one. */
function tabbed<T>(items: T[], tabs: Record<string, (x: T) => boolean>, tab: string | undefined, first: string) {
  return { counts: Object.fromEntries(Object.entries(tabs).map(([k, f]) => [k, items.filter(f).length])), items: items.filter(tabs[tab ?? ''] ?? tabs[first]) };
}
const LEVEL: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function registerMonitor(app: FastifyInstance): void {
  const liveProjects = () => store.listProjects().filter((p) => p.archivedAt === null);

  // ── Shell ───────────────────────────────────────────────────────────────────
  app.get('/monitor/state', async (req) => {
    const u = me(req);
    return {
      badges: {
        recs: one(`SELECT COUNT(*) n FROM recommendations r JOIN projects p ON p.id = r.project_id WHERE p.archived_at IS NULL AND r.status = 'new' AND r.opened_at IS NULL`)!.n as number,
        tasks: taskBadge(u), alerts: unopenedAlerts(u),
        reports: one('SELECT COUNT(*) n FROM reports r JOIN projects p ON p.id = r.project_id WHERE p.archived_at IS NULL AND r.opened_at IS NULL AND r.archived_at IS NULL')!.n as number,
      },
      latest: all('SELECT a.*, x.opened_at, p.name AS project_name FROM alert_users x JOIN alerts a ON a.id = x.alert_id JOIN projects p ON p.id = a.project_id WHERE x.user_id = ? AND x.archived_at IS NULL AND p.archived_at IS NULL ORDER BY a.id DESC LIMIT 6', u.id).map(alertView),
      projects: liveProjects().map((p) => ({ id: p.id, name: p.name, domain: p.domain, enabled: monitored(p).enabled })),
      people: all('SELECT id, name, photo, role FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE').map((p) => ({ id: p.id as string, name: p.name as string, photo: p.photo as string | null, role: p.role as string })),
      google: googleState().state, writer: writerName(), phases: PHASES, today: localDay(),
    };
  });

  // ── All projects ────────────────────────────────────────────────────────────
  app.get('/monitor/projects', async (req) => {
    const q = req.query as Query;
    const { compare, custom } = comparing(q, sharedDefaults().compare);
    const rows = liveProjects().map((p) => projectRow(monitored(p), compare, custom));
    const needle = needleOf(q);
    const all2 = rows
      .filter((r) => !needle || has(`${r.name} ${r.domain} ${r.industry}`, needle))
      .filter((r) => !q.project || r.id === q.project)
      .filter((r) => !q.industry || r.industry === q.industry)
      .filter((r) => !q.member || r.team.includes(q.member) || r.people.includes(q.member))
      .filter((r) => !q.has || (q.has === 'tasks' ? r.tasks.pending > 0 : q.has === 'critical' ? r.issues.critical > 0 : q.has === 'chances' ? r.recs.chances > 0 : true));
    const t = tabbed(all2, { all: () => true, attention: (r) => r.health.state === 'attention', look: (r) => r.health.state === 'look', good: (r) => r.health.state === 'good', none: (r) => r.health.state === 'none' }, q.tab, 'all');
    const by = q.sort ?? 'health';
    const last = (v: number | null | undefined) => v ?? -Infinity;
    t.items.sort((a, b) =>
      by === 'name' ? a.name.localeCompare(b.name) : by === 'clicks' ? last(b.clicks?.now) - last(a.clicks?.now) : by === 'change' ? (a.clicks?.pct ?? Infinity) - (b.clicks?.pct ?? Infinity) : by === 'issues' ? b.issues.open - a.issues.open : by === 'tasks' ? b.tasks.pending - a.tasks.pending : by === 'recs' ? b.recs.fresh - a.recs.fresh : (a.health.score ?? 101) - (b.health.score ?? 101),
    );
    const sum = { good: 0, look: 0, attention: 0, none: 0 };
    for (const r of rows) sum[r.health.state]++;
    return {
      ...paged(t.items, q.page), tabs: t.counts, summary: { ...sum, overdue: rows.reduce((s, r) => s + r.tasks.overdue, 0), critical: rows.reduce((s, r) => s + r.issues.critical, 0), fresh: rows.reduce((s, r) => s + r.recs.fresh, 0), review: rows.reduce((s, r) => s + r.tasks.review, 0) },
      industries: [...new Set(rows.map((r) => r.industry).filter(Boolean))].sort(), rules: HEALTH_RULES, compare, days: [...new Set(rows.map((r) => r.day).filter(Boolean))].sort(),
      note: rows.find((r) => r.day) ? periodFor(compare, rows.map((r) => r.day).filter(Boolean).sort().at(-1)!, custom) : null,
    };
  });

  app.get('/monitor/projects/:id/overview', async (req) => {
    const m = project((req as Req).params.id);
    const { compare, custom } = comparing(req.query as Query, m.config.compare);
    return {
      project: { id: m.project.id, name: m.project.name, domain: m.site, enabled: m.enabled, startedAt: m.startedAt, industry: m.config.industry, hasMap: currentPlan(m.project.id) !== null }, compare, rules: HEALTH_RULES, ...overview(m, compare, custom),
      events: all('SELECT e.*, ? AS project_name FROM events e WHERE e.project_id = ? ORDER BY e.id DESC LIMIT 6', m.project.name, m.project.id).map(eventView), running: active(m.project.id).filter((j) => j.status !== 'waiting' && j.next_at <= Date.now() + 5000).map((j) => jobView(j)),
    };
  });
  app.get('/monitor/projects/:id/chart', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const days = [28, 90, 180, 480].includes(Number(q.days)) ? Number(q.days) : 90;
    return { chart: chart(m, days, (['day', 'week', 'month'].includes(q.by ?? '') ? q.by : 'day') as By), traffic: sourceDays(m.project.id, 'traffic') };
  });

  // ── Keywords ────────────────────────────────────────────────────────────────
  app.get('/monitor/projects/:id/keywords', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const rows = keywordRows(m);
    const live = rows.filter((r) => !r.archived);
    const needle = needleOf(q);
    const found = rows
      .filter((r) => !needle || has(`${r.keyword} ${r.targetUrl ?? ''} ${r.group}`, needle))
      .filter((r) => !q.market || r.market === q.market)
      .filter((r) => !q.group || r.group === q.group)
      .filter((r) => !q.url || (r.url && has(r.url, q.url.toLowerCase())) || (r.targetUrl && has(r.targetUrl, q.url.toLowerCase())))
      .filter((r) => !q.pos || (q.pos === 'none' ? r.checked !== null && r.position === null : r.position !== null && (q.pos === '3' ? r.position <= 3 : q.pos === '10' ? r.position <= 10 : q.pos === '20' ? r.position > 10 && r.position <= 20 : r.position > 20)));
    const flag = (f: string) => (r: (typeof rows)[number]) => !r.archived && r.flags.includes(f);
    const t = tabbed(found, { all: (r) => !r.archived, up: flag('up'), down: flag('down'), top10: flag('top10'), top20: flag('top20'), drops: flag('big-drop'), nopage: flag('no-page'), shared: flag('shared'), chance: flag('chance'), archived: (r) => r.archived }, q.tab, 'all');
    const by = q.sort ?? 'move';
    t.items.sort((a, b) => (by === 'keyword' ? a.keyword.localeCompare(b.keyword) : by === 'position' ? (a.position ?? 999) - (b.position ?? 999) : by === 'volume' ? (b.volume ?? -1) - (a.volume ?? -1) : Math.abs(b.move ?? 0) - Math.abs(a.move ?? 0) || (a.position ?? 999) - (b.position ?? 999)));
    const provider = PROVIDERS[m.config.rankProvider];
    return {
      ...paged(t.items, q.page), tabs: t.counts, summary: keywordSummary(rows), groups: [...new Set(rows.map((r) => r.group).filter(Boolean))].sort(), markets: [...new Set(rows.map((r) => r.market))], rivals: rivals(m), market: m.config.market,
      checks: { every: m.config.rank, provider: provider.label, ready: provider.ready(), price: provider.price(m.config.rankDepth) * live.length, spent: rankSpend(m.project.id), limit: m.config.rankLimit, depth: m.config.rankDepth, device: m.config.rankDevice, running: active(m.project.id, 'ranks').length > 0 },
      search: sourceDays(m.project.id, 'search-detail'),
    };
  });
  app.get('/monitor/projects/:id/keywords/:kid', async (req) => {
    const p = (req as Req).params;
    const m = project(p.id);
    const row = keywordRows(m).find((r) => r.id === Number(p.kid));
    if (!row) throw new WorkError('Keyword not found.', 404);
    return {
      ...row, history: all('SELECT date, position, url, depth, provider, top FROM rank_checks WHERE keyword_id = ? ORDER BY date DESC LIMIT 180', row.id).reverse().map((r) => ({ ...r, top: JSON.parse(r.top) })),
      search: chart(m, 90, 'day', 'query', row.keyword), pages: all('SELECT page, clicks, impressions, position FROM query_pages WHERE project_id = ? AND query = ? ORDER BY impressions DESC LIMIT 8', m.project.id, row.keyword),
    };
  });
  app.get('/monitor/projects/:id/keyword-ideas', async (req) => ({ items: keywordIdeas(project((req as Req).params.id)) }));
  app.post('/monitor/projects/:id/keywords', async (req) => {
    const m = project((req as Req).params.id);
    const b = body(req);
    const market = MARKETS[String(b.market)] ? String(b.market) : m.config.market;
    const ideas = new Map(keywordIdeas(m, 500).map((i) => [i.keyword, i]));
    const list = (Array.isArray(b.keywords) ? b.keywords : String(b.keywords ?? '').split('\n')).slice(0, 500);
    let added = 0;
    let known = 0;
    tx(() => {
      for (const raw of list) {
        const kw = normalizeKeyword(String(typeof raw === 'object' && raw ? raw.keyword : raw)).slice(0, 120);
        if (kw.length < 2) continue;
        const idea = ideas.get(kw);
        const url = String((typeof raw === 'object' && raw?.url) || b.url || idea?.url || '').trim().slice(0, 2000);
        const r = run('INSERT OR IGNORE INTO tracked_keywords (project_id, keyword, market, engine, target_url, intent, volume, grp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', m.project.id, kw, market, 'google', /^https?:\/\//.test(url) ? url : null, idea?.intent ?? 'informational', idea?.volume ?? null, String(b.group ?? '').trim().slice(0, 60), Date.now());
        if (Number(r.changes)) added++;
        else if (Number(run('UPDATE tracked_keywords SET archived_at = NULL WHERE project_id = ? AND keyword = ? AND market = ? AND archived_at IS NOT NULL', m.project.id, kw, market).changes)) added++;
        else known++;
      }
    });
    if (!added && !known) throw new WorkError('Enter at least one keyword.');
    if (added) logEvent(m.project.id, { type: 'settings', title: `${added} ${added === 1 ? 'keyword' : 'keywords'} added to tracking` });
    return { added, known };
  });
  app.patch('/monitor/projects/:id/keywords/:kid', async (req) => {
    const p = (req as Req).params;
    const k = one('SELECT * FROM tracked_keywords WHERE id = ? AND project_id = ?', Number(p.kid), p.id);
    if (!k) throw new WorkError('Keyword not found.', 404);
    const b = body(req);
    const url = b.targetUrl === undefined ? k.target_url : pageUrl(b.targetUrl, project(p.id).site) || null;
    const intent = ['informational', 'commercial', 'transactional', 'navigational'].includes(b.intent) ? b.intent : k.intent;
    run('UPDATE tracked_keywords SET target_url = ?, grp = ?, intent = ? WHERE id = ?', url, b.group === undefined ? k.grp : String(b.group).trim().slice(0, 60), intent, k.id);
    return { ok: true };
  });
  app.post('/monitor/projects/:id/keywords/bulk', async (req) => {
    const id = (req as Req).params.id;
    const b = body(req);
    const ids = numbers(b.ids);
    if (b.action === 'delete' && !isAdmin(me(req))) throw new WorkError('Only an administrator can delete keywords. Archive them instead.', 403);
    if (!['archive', 'restore', 'delete', 'group'].includes(b.action) || !ids.length) throw new WorkError('Nothing selected.');
    let changed = 0;
    tx(() => {
      for (const k of ids)
        changed += Number(
          (b.action === 'delete' ? run('DELETE FROM tracked_keywords WHERE id = ? AND project_id = ?', k, id) : b.action === 'group' ? run('UPDATE tracked_keywords SET grp = ? WHERE id = ? AND project_id = ?', String(b.group ?? '').trim().slice(0, 60), k, id) : run('UPDATE tracked_keywords SET archived_at = ? WHERE id = ? AND project_id = ?', b.action === 'archive' ? Date.now() : null, k, id)).changes,
        );
    });
    return { ok: true, changed };
  });
  app.get('/monitor/projects/:id/queries', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const s = sourceDays(m.project.id, 'search-detail');
    const { compare, custom } = comparing(q, m.config.compare);
    const period = s && periodFor(compare, s.last, custom);
    if (!period) return { ...paged([], 1), tabs: { all: 0 }, period: null };
    const needle = needleOf(q);
    const rows = queryRows(m, period).filter((r) => (r.now.impressions || r.was.impressions) && (!needle || has(r.key, needle)));
    const t = tabbed(rows, { all: (r) => r.now.impressions > 0, up: (r) => r.now.clicks > r.was.clicks || (r.move ?? 0) >= 1, down: (r) => r.now.clicks < r.was.clicks || (r.move ?? 0) <= -1, fresh: (r) => r.was.impressions === 0, gone: (r) => r.now.impressions === 0, near: (r) => r.now.impressions >= 20 && r.now.position! > 7.5 && r.now.position! <= 20.5 }, q.tab, 'all');
    t.items.sort((a, b) => (q.sort === 'position' ? (a.now.position ?? 999) - (b.now.position ?? 999) : q.sort === 'impressions' ? b.now.impressions - a.now.impressions : q.sort === 'change' ? Math.abs(b.now.clicks - b.was.clicks) - Math.abs(a.now.clicks - a.was.clicks) : b.now.clicks - a.now.clicks || b.now.impressions - a.now.impressions));
    return { ...paged(t.items, q.page), tabs: t.counts, period };
  });

  // ── Pages ───────────────────────────────────────────────────────────────────
  app.get('/monitor/projects/:id/pages', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const { compare, custom } = comparing(q, m.config.compare);
    const r = pageRows(m, compare, custom);
    const needle = needleOf(q);
    const f = (x: string) => (p: (typeof r.rows)[number]) => p.flags.includes(x);
    const t = tabbed(r.rows.filter((p) => !needle || has(`${p.url} ${p.title}`, needle)), { all: () => true, losing: f('losing'), gaining: f('gaining'), shown: f('less-shown'), ctr: f('low-ctr'), chance: f('chance'), links: f('few-links'), issues: f('issues') }, q.tab, 'all');
    const by = q.sort ?? 'clicks';
    t.items.sort((a, b) => (by === 'loss' ? (a.clicks ?? 0) - (a.clicksWas ?? 0) - ((b.clicks ?? 0) - (b.clicksWas ?? 0)) : by === 'impressions' ? (b.impressions ?? -1) - (a.impressions ?? -1) : by === 'position' ? (a.position ?? 999) - (b.position ?? 999) : by === 'issues' ? b.issues - a.issues : (b.clicks ?? -1) - (a.clicks ?? -1) || (b.impressions ?? -1) - (a.impressions ?? -1)));
    return { ...paged(t.items, q.page), tabs: t.counts, period: r.period, compared: r.compared, sources: sources(m).filter((s) => ['search', 'traffic', 'site'].includes(s.key)) };
  });
  app.get('/monitor/projects/:id/page', async (req) => {
    const p = project((req as Req).params.id);
    const url = String((req.query as Query).url ?? '');
    return { ...pageDetail(p, url), tasks: listTasks('WHERE t.project_id = ? AND t.url IS NOT NULL AND t.archived_at IS NULL', [p.project.id], me(req)).filter((t) => addr(t.url!) === addr(url)) };
  });

  // ── Technical ───────────────────────────────────────────────────────────────
  app.get('/monitor/projects/:id/technical', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const t = technical(m);
    const needle = needleOf(q);
    const list = t.issues.filter((i) => !needle || has(`${i.url} ${i.label}`, needle)).filter((i) => !q.severity || i.severity === q.severity).filter((i) => !q.check || i.check === q.check);
    const open = (i: (typeof list)[number]) => !['resolved', 'ignored'].includes(i.state);
    const tab = tabbed(list, { open, new: (i) => i.state === 'new', back: (i) => i.state === 'back', existing: (i) => i.state === 'existing', resolved: (i) => i.state === 'resolved', ignored: (i) => i.state === 'ignored' }, q.tab, 'open');
    tab.items.sort((a, b) => (q.tab === 'resolved' ? (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0) : LEVEL[a.severity] - LEVEL[b.severity] || b.firstSeen - a.firstSeen));
    const kinds = new Map<string, number>();
    for (const i of t.issues.filter(open)) kinds.set(i.check, (kinds.get(i.check) ?? 0) + 1);
    const levels = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const i of t.issues.filter(open)) levels[i.severity as 'low']++;
    return { ...paged(tab.items, q.page), tabs: tab.counts, last: t.last, checks: t.checks, vitals: t.vitals, vitalsReady: t.vitalsReady, vitalsAsked: t.vitalsAsked, levels, kinds: [...kinds].map(([key, n]) => ({ key, label: ISSUES[key]?.label ?? key, n })).sort((a, b) => b.n - a.n), every: m.config.crawl, running: active(m.project.id, 'site').length > 0 };
  });
  app.get('/monitor/projects/:id/changes', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const needle = needleOf(q);
    return paged(all('SELECT id, at, url, field, before, after FROM page_changes WHERE project_id = ? ORDER BY id DESC LIMIT 5000', m.project.id).filter((c) => (!needle || has(c.url, needle)) && (!q.field || c.field === q.field)), q.page);
  });
  app.post('/monitor/projects/:id/issues', async (req) => {
    const id = (req as Req).params.id;
    const b = body(req);
    if (!['ignore', 'open'].includes(b.action)) throw new WorkError('Unknown action.');
    let changed = 0;
    tx(() => {
      for (const i of numbers(b.ids)) changed += Number(run(`UPDATE issues SET status = ? WHERE id = ? AND project_id = ? AND status = ?`, b.action === 'ignore' ? 'ignored' : 'open', i, id, b.action === 'ignore' ? 'open' : 'ignored').changes);
    });
    if (changed) logEvent(id, { type: 'settings', title: `${changed} technical ${changed === 1 ? 'problem' : 'problems'} ${b.action === 'ignore' ? 'ignored' : 'put back'}` });
    return { ok: true, changed };
  });

  // ── Content plan ────────────────────────────────────────────────────────────
  app.get('/monitor/projects/:id/plan', async (req) => {
    const q = req.query as Query;
    const m = project((req as Req).params.id);
    const id = m.project.id;
    const rows = planRows(id);
    const needle = needleOf(q);
    const t = tabbed(rows.filter((r) => !needle || has(`${r.title} ${r.keyword} ${r.url ?? ''}`, needle)), { planned: (r) => r.planned, live: (r) => r.planned && r.steps.live === true, missing: (r) => r.planned && r.steps.live !== true, weak: (r) => r.status === 'weak', all: () => true }, q.tab, 'planned');
    t.items.sort((a, b) => b.priority - a.priority);
    const page = paged(t.items, q.page);
    const tasks = listTasks(`WHERE t.project_id = ? AND t.archived_at IS NULL`, [id], me(req));
    const byItem = new Map(all('SELECT id, plan_item FROM tasks WHERE project_id = ? AND plan_kind = ? AND archived_at IS NULL', id, 'topic').map((x) => [x.plan_item as string, x.id as number]));
    const a = approvedPlan(id);
    const overlap = currentPlan(id)?.merges.length ?? 0;
    return {
      ...page, items: page.items.map((r) => ({ ...r, search: r.url ? pageTotals(id, r.url) : null, taskId: byItem.get(r.id) ?? null })), tabs: t.counts, progress: progress(id, rows),
      approved: a && { version: a.version, at: a.at, user: a.user, note: a.note }, proposed: proposed(id), versions: versions(id), hasMap: currentPlan(id) !== null, checked: sources(m).find((s) => s.key === 'site')!.at, overlap,
      phases: Object.entries(PHASES).map(([key, label]) => ({ key, label, tasks: tasks.filter((x) => x.phase === key && x.status !== 'dismissed').sort((x, y) => Number(x.status === 'completed') - Number(y.status === 'completed')).slice(0, 12), open: tasks.filter((x) => x.phase === key && !['completed', 'dismissed'].includes(x.status)).length, done: tasks.filter((x) => x.phase === key && x.status === 'completed').length })),
    };
  });
  app.post('/monitor/projects/:id/plan/approve', ADMIN, async (req) => {
    const version = approve(project((req as Req).params.id).project.id, String(body(req).note ?? ''));
    if (version === null) throw new WorkError('This project has no map yet.');
    return { version };
  });
  app.post('/monitor/projects/:id/plan/page', async (req) => {
    const id = project((req as Req).params.id).project.id;
    const b = body(req);
    const topic = planRows(id).find((r) => r.id === b.topic);
    if (!topic) throw new WorkError('Topic not found.', 404);
    const url = pageUrl(b.url, project(id).site);
    if (b.reset) run('DELETE FROM plan_pages WHERE project_id = ? AND node_id = ?', id, topic.id);
    else run(`INSERT INTO plan_pages (project_id, node_id, url, source, updated_at) VALUES (?, ?, ?, 'set', ?) ON CONFLICT (project_id, node_id) DO UPDATE SET url = excluded.url, source = 'set', updated_at = excluded.updated_at`, id, topic.id, url || null, Date.now());
    logEvent(id, { type: 'plan', title: url ? `Page set for ${topic.title}` : `Page removed from ${topic.title}`, url: url || null });
    return { ok: true };
  });

  // ── Recommendations ─────────────────────────────────────────────────────────
  const recRows = (projectId?: string) => all(`SELECT r.*, p.name AS project_name FROM recommendations r JOIN projects p ON p.id = r.project_id WHERE p.archived_at IS NULL ${projectId ? 'AND r.project_id = ?' : ''}`, ...(projectId ? [projectId] : []));
  const recTask = (u: User) => new Map(listTasks('', [], u).map((t) => [t.id, t]));
  app.get('/monitor/recommendations', async (req) => {
    const q = req.query as Query;
    const needle = needleOf(q);
    const tasks = recTask(me(req));
    const list = recRows(q.project).map(recView).map((r) => ({ ...r, task: r.taskId ? (tasks.get(r.taskId) ?? null) : null }))
      .filter((r) => !needle || has(`${r.title} ${r.url ?? ''} ${r.keyword ?? ''} ${r.projectName}`, needle))
      .filter((r) => !q.category || r.category === q.category).filter((r) => !q.phase || r.phase === q.phase).filter((r) => !q.member || r.task?.assignee?.id === q.member);
    const real = (r: (typeof list)[number]) => r.category !== 'positive' && r.category !== 'info';
    const t = tabbed(list, { new: (r) => r.status === 'new' && real(r), approved: (r) => r.status === 'approved', opportunity: (r) => ['new', 'approved'].includes(r.status) && r.category === 'opportunity', task: (r) => r.status === 'task', positive: (r) => !real(r) && r.status === 'new', snoozed: (r) => r.status === 'snoozed', closed: (r) => ['dismissed', 'irrelevant', 'cleared', 'done'].includes(r.status) }, q.tab, 'new');
    t.items.sort((a, b) => (q.sort === 'newest' ? b.firstFound - a.firstFound : q.tab === 'closed' ? b.lastFound - a.lastFound : b.priority - a.priority));
    return { ...paged(t.items, q.page), tabs: t.counts, categories: CATEGORIES, statuses: REC_STATUS };
  });
  app.get('/monitor/recommendations/:rid', async (req) => {
    const r = getRec((req as Req).params.rid);
    const open = listTasks(`WHERE t.project_id = ? AND t.archived_at IS NULL AND ${OPEN}`, [r.project_id], me(req)).map((t) => ({ id: t.id, title: t.title }));
    return { ...recView(r), task: r.task_id ? listTasks('WHERE t.id = ?', [r.task_id], me(req))[0] : null, openTasks: open, history: all('SELECT e.*, ? AS project_name FROM events e WHERE e.rec_id = ? ORDER BY e.id DESC LIMIT 20', r.project_name, r.id).map(eventView) };
  });
  app.post('/monitor/recommendations/:rid/opened', VIEWER, async (req) => ({ changed: Number(run('UPDATE recommendations SET opened_at = ? WHERE id = ? AND opened_at IS NULL', Date.now(), Number((req as Req).params.rid)).changes) > 0 }));
  app.patch('/monitor/recommendations/:rid', async (req) => {
    editRec(me(req), Number((req as Req).params.rid), body(req));
    return { ok: true };
  });
  app.post('/monitor/recommendations/act', async (req) => {
    const b = body(req);
    const ids = numbers(b.ids);
    if (!ids.length) throw new WorkError('Nothing selected.');
    if (b.action === 'delete') {
      if (!isAdmin(me(req))) throw new WorkError('Only an administrator can delete suggestions.', 403);
      let changed = 0;
      tx(() => ids.forEach((i) => (changed += Number(run(`DELETE FROM recommendations WHERE id = ? AND status <> 'task'`, i).changes))));
      return { changed };
    }
    if (!REC_ACTIONS.includes(b.action)) throw new WorkError('Unknown action.');
    return { changed: decide(me(req), ids, b.action as RecAction, { reason: b.reason, until: b.until }) };
  });
  app.post('/monitor/recommendations/:rid/attach', async (req) => ({ taskId: attach(me(req), Number((req as Req).params.rid), Number(body(req).taskId)) }));

  // ── Tasks ───────────────────────────────────────────────────────────────────
  app.get('/monitor/tasks', async (req) => {
    const q = req.query as Query;
    const u = me(req);
    const needle = needleOf(q);
    const list = listTasks(`WHERE p.archived_at IS NULL ${q.project ? 'AND t.project_id = ?' : ''}`, q.project ? [q.project] : [], u)
      .filter((t) => !needle || has(`${t.title} ${t.url ?? ''} ${t.keyword ?? ''} ${t.projectName} ${t.assignee?.name ?? ''}`, needle))
      .filter((t) => !q.member || (q.member === 'none' ? !t.assignee : t.assignee?.id === q.member)).filter((t) => !q.phase || t.phase === q.phase).filter((t) => !q.priority || t.priority === q.priority).filter((t) => !q.status || t.status === q.status);
    const live = (t: (typeof list)[number]) => t.archivedAt === null;
    const open = (t: (typeof list)[number]) => live(t) && !['completed', 'dismissed'].includes(t.status);
    const t = tabbed(list, { open, mine: (x) => open(x) && x.assignee?.id === u.id, review: (x) => live(x) && x.status === 'needs_review', overdue: (x) => live(x) && x.overdue, completed: (x) => live(x) && x.status === 'completed', dismissed: (x) => live(x) && x.status === 'dismissed', archived: (x) => !live(x) }, q.tab, 'open');
    const rank = { urgent: 0, high: 1, medium: 2, low: 3 };
    t.items.sort((a, b) => (q.tab === 'completed' ? (b.completedAt ?? 0) - (a.completedAt ?? 0) : q.sort === 'due' ? (a.due ?? '9').localeCompare(b.due ?? '9') : q.sort === 'newest' ? b.createdAt - a.createdAt : Number(b.overdue) - Number(a.overdue) || rank[a.priority] - rank[b.priority] || (a.due ?? '9').localeCompare(b.due ?? '9')));
    return { ...paged(t.items, q.page), tabs: t.counts };
  });
  app.post('/monitor/tasks', async (req) => ({ id: createTask(me(req), body(req)) }));
  app.get('/monitor/tasks/:tid', async (req) => taskDetail(me(req), Number((req as Req).params.tid)));
  app.post('/monitor/tasks/:tid/opened', VIEWER, async (req) => {
    const t = getTask((req as Req).params.tid);
    // only the person it waits for clears the mark
    if (!waitsFor(t, me(req))) return { changed: false };
    run('UPDATE tasks SET opened_at = ? WHERE id = ?', Date.now(), t.id);
    return { changed: true };
  });
  app.patch('/monitor/tasks/:tid', async (req) => {
    editTask(me(req), Number((req as Req).params.tid), body(req));
    return { ok: true };
  });
  app.post('/monitor/tasks/:tid/move', async (req) => {
    const b = body(req);
    if (!TASK_ACTIONS.includes(b.action)) throw new WorkError('Unknown step.');
    const r = moveTask(me(req), Number((req as Req).params.tid), b.action as TaskAction, b);
    // finished work on the site is looked at again right away
    const recheck = r.recheck ? ask(project(r.projectId), ['site']).started.length > 0 : false;
    return { ok: true, recheck };
  });
  app.post('/monitor/tasks/:tid/items', async (req) => {
    setItem(me(req), Number((req as Req).params.tid), body(req));
    return { ok: true };
  });
  app.post('/monitor/tasks/:tid/log', { bodyLimit: 6_000_000 }, async (req) => {
    comment(me(req), Number((req as Req).params.tid), body(req));
    return { ok: true };
  });
  app.get('/monitor/tasks/:tid/files/:lid', async (req, reply: FastifyReply) => {
    const p = (req as Req).params;
    const f = fileOf(Number(p.tid), Number(p.lid));
    if (!f) throw new WorkError('File not found.', 404);
    // always a download, so an uploaded file can never run as part of the app
    return reply.header('content-type', f.file_type).header('x-content-type-options', 'nosniff').header('content-disposition', `attachment; filename="${f.file_name}"`).send(Buffer.from(f.file));
  });
  app.post('/monitor/tasks/bulk', async (req) => {
    const b = body(req);
    const ids = numbers(b.ids);
    if (!['archive', 'restore', 'delete'].includes(b.action) || !ids.length) throw new WorkError('Nothing selected.');
    return { ok: true, changed: bulkTasks(me(req), ids, b.action) };
  });

  // ── Timeline ────────────────────────────────────────────────────────────────
  app.get('/monitor/timeline', async (req) => {
    const q = req.query as Query;
    const where = ['p.archived_at IS NULL'];
    const args: (string | number)[] = [];
    const and = (sql: string, ...v: (string | number)[]) => (where.push(sql), args.push(...v));
    if (q.project) and('e.project_id = ?', q.project);
    if (q.type && EVENT_TYPES[q.type]) and('e.type = ?', q.type);
    if (q.about === 'rec') and('e.rec_id IS NOT NULL');
    if (q.about === 'task') and('e.task_id IS NOT NULL');
    if (q.about === 'issue') and(`e.type IN ('issue-new', 'issue-resolved', 'crawl')`);
    if (q.member) q.member === 'system' ? and('e.user_id IS NULL') : and('e.user_id = ?', q.member);
    if (isDay(q.from)) and('e.at >= ?', Date.parse(`${q.from}T00:00:00`));
    if (isDay(q.to)) and('e.at < ?', Date.parse(`${addDays(q.to, 1)}T00:00:00`));
    const needle = needleOf(q);
    if (needle) and(`(LOWER(e.title) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.url, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.keyword, '')) LIKE ? ESCAPE '\\')`, ...Array(3).fill(`%${needle.replace(/[\\%_]/g, '\\$&')}%`));
    const from = `FROM events e JOIN projects p ON p.id = e.project_id WHERE ${where.join(' AND ')}`;
    const total = one(`SELECT COUNT(*) n ${from}`, ...args)!.n as number;
    const pages = Math.max(1, Math.ceil(total / 20));
    const page = Math.min(pages, Math.max(1, Number(q.page) || 1));
    return { items: all(`SELECT e.*, p.name AS project_name ${from} ORDER BY e.id DESC LIMIT 20 OFFSET ?`, ...args, (page - 1) * 20).map(eventView), page, pages, total, perPage: 20, types: EVENT_TYPES };
  });

  // ── Alerts ──────────────────────────────────────────────────────────────────
  app.get('/monitor/alerts', async (req) => {
    const q = req.query as Query;
    const needle = needleOf(q);
    const list = all('SELECT a.*, x.opened_at, x.archived_at, p.name AS project_name FROM alert_users x JOIN alerts a ON a.id = x.alert_id JOIN projects p ON p.id = a.project_id WHERE x.user_id = ? AND p.archived_at IS NULL ORDER BY a.id DESC LIMIT 5000', me(req).id).map(alertView)
      .filter((a) => (!q.project || a.projectId === q.project) && (!q.type || a.type === q.type) && (!needle || has(`${a.title} ${a.body} ${a.projectName}`, needle)));
    const t = tabbed(list, { unopened: (a) => !a.archived && a.unopened, all: (a) => !a.archived, archived: (a) => a.archived }, q.tab, 'all');
    return { ...paged(t.items, q.page), tabs: t.counts, types: ALERT_LABELS };
  });
  app.post('/monitor/alerts/opened', VIEWER, async (req) => {
    const b = body(req);
    const now = Date.now();
    if (b.all) return { changed: Number(run('UPDATE alert_users SET opened_at = ? WHERE user_id = ? AND opened_at IS NULL', now, me(req).id).changes) };
    let changed = 0;
    for (const i of numbers(b.ids)) changed += Number(run('UPDATE alert_users SET opened_at = ? WHERE alert_id = ? AND user_id = ? AND opened_at IS NULL', now, i, me(req).id).changes);
    return { changed };
  });
  // people tidy their own list, so everyone may do it
  app.post('/monitor/alerts/bulk', VIEWER, async (req) => {
    const b = body(req);
    const ids = numbers(b.ids);
    if (!['archive', 'restore', 'delete'].includes(b.action) || !ids.length) throw new WorkError('Nothing selected.');
    let changed = 0;
    tx(() => ids.forEach((i) => (changed += Number((b.action === 'delete' ? run('DELETE FROM alert_users WHERE alert_id = ? AND user_id = ?', i, me(req).id) : run('UPDATE alert_users SET archived_at = ? WHERE alert_id = ? AND user_id = ?', b.action === 'archive' ? Date.now() : null, i, me(req).id)).changes))));
    return { ok: true, changed };
  });

  // ── Reports ─────────────────────────────────────────────────────────────────
  app.get('/monitor/reports', async (req) => {
    const q = req.query as Query;
    const needle = needleOf(q);
    const list = all('SELECT r.id, r.project_id, r.type, r.title, r.date_from, r.date_to, r.user_name, r.created_at, r.opened_at, r.archived_at, p.name AS project_name FROM reports r JOIN projects p ON p.id = r.project_id WHERE p.archived_at IS NULL ORDER BY r.id DESC').map(reportRow).filter((r) => (!q.project || r.projectId === q.project) && (!q.type || r.type === q.type) && (!needle || has(`${r.title} ${r.projectName}`, needle)));
    const t = tabbed(list, { all: (r) => !r.archived, unopened: (r) => r.unopened, archived: (r) => r.archived }, q.tab, 'all');
    return { ...paged(t.items, q.page), tabs: t.counts, types: REPORT_TYPES, sections: SECTIONS, parts: PART };
  });
  app.post('/monitor/reports', async (req) => {
    const b = body(req);
    const m = project(b.projectId);
    if (!(String(b.type) in REPORT_TYPES)) throw new WorkError('Choose a kind of report.');
    const range = b.from || b.to;
    if (range && !(isDay(b.from) && isDay(b.to) && b.from <= b.to)) throw new WorkError('Choose a start day that is before the end day.');
    const want = (Array.isArray(b.sections) ? b.sections : []).filter((s: unknown): s is SectionKey => typeof s === 'string' && s in SECTIONS);
    return { id: createReport(m, b.type as ReportType, want, range ? { from: b.from, to: b.to } : undefined) };
  });
  app.get('/monitor/reports/:rid', async (req) => {
    const r = getReport((req as Req).params.rid);
    if (!r) throw new WorkError('Report not found.', 404);
    return { ...reportRow(r.row), report: r.report };
  });
  app.get('/monitor/reports/:rid/pdf', async (req, reply) => {
    const r = getReport((req as Req).params.rid);
    if (!r) throw new WorkError('Report not found.', 404);
    const name = `${r.row.project_name}-${r.report.type}-${r.row.date_to}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${name}.pdf"`).send(await reportPdf(r.report, { at: r.row.created_at, by: r.row.user_name }));
  });
  app.post('/monitor/reports/:rid/opened', VIEWER, async (req) => ({ changed: Number(run('UPDATE reports SET opened_at = ? WHERE id = ? AND opened_at IS NULL', Date.now(), Number((req as Req).params.rid)).changes) > 0 }));
  app.post('/monitor/reports/bulk', ADMIN, async (req) => {
    const b = body(req);
    const ids = numbers(b.ids);
    if (!['archive', 'restore', 'delete'].includes(b.action) || !ids.length) throw new WorkError('Nothing selected.');
    let changed = 0;
    tx(() => ids.forEach((i) => (changed += Number((b.action === 'delete' ? run('DELETE FROM reports WHERE id = ?', i) : run('UPDATE reports SET archived_at = ? WHERE id = ?', b.action === 'archive' ? Date.now() : null, i)).changes))));
    return { ok: true, changed };
  });

  // ── Settings ────────────────────────────────────────────────────────────────
  app.get('/monitor/settings', async () => ({
    google: googleState(), vitals: vitalsKey(), writer: writerName(), hour: DAILY_HOUR(), defaults: sharedDefaults(), shared: SHARED, alerts: ALERT_LABELS,
    providers: Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label, ready: p.ready() })), markets: Object.entries(MARKETS).map(([key, x]) => ({ key, label: x.label })), jobs: JOBS,
  }));
  app.put('/monitor/settings', ADMIN, async (req) => {
    const b = body(req);
    if (b.defaults) {
      const next = cleanConfig(b.defaults, sharedDefaults()) as unknown as Row;
      putSetting('monitor.defaults', Object.fromEntries(SHARED.map((k) => [k, next[k]])));
    }
    if (b.hour !== undefined) {
      const h = Number(b.hour);
      if (!Number.isInteger(h) || h < 0 || h > 23) throw new WorkError('Choose an hour from 0 to 23.');
      putSetting('monitor.hour', h);
    }
    return { ok: true };
  });
  app.get('/monitor/projects/:id/settings', async (req) => {
    const m = project((req as Req).params.id);
    return { id: m.project.id, name: m.project.name, enabled: m.enabled, startedAt: m.startedAt, config: m.config, ownSite: Boolean(m.project.domain), site: m.site, sources: sources(m), keywords: trackedLive(m.project.id).length, spent: rankSpend(m.project.id), prices: Object.fromEntries([10, 30, 50, 100].map((d) => [d, PROVIDERS[m.config.rankProvider].price(d)])) };
  });
  app.put('/monitor/projects/:id/settings', ADMIN, async (req) => {
    const m = project((req as Req).params.id);
    const id = m.project.id;
    const b = body(req);
    const next = b.config ? cleanConfig(b.config, m.config) : m.config;
    if (next.gscProperty !== m.config.gscProperty) forget(id, 'search');
    if (next.ga4Property !== m.config.ga4Property) forget(id, 'traffic');
    const on = typeof b.enabled === 'boolean' ? b.enabled : m.enabled;
    if (on && !m.enabled && !m.project.domain && !next.domain && !next.gscProperty && !next.ga4Property) throw new WorkError('Add the address of the live site first.');
    saveConfig(id, next, on);
    if (on !== m.enabled) {
      logEvent(id, { type: 'settings', title: on ? 'Monitoring started' : 'Monitoring stopped' });
      if (!on) stopJobs(id, 'Monitoring was stopped');
    } else if (JSON.stringify(next) !== JSON.stringify(m.config)) logEvent(id, { type: 'settings', title: 'Monitoring settings changed' });
    // the first look at a project should not wait until tomorrow morning
    if (on && (!m.enabled || next.gscProperty !== m.config.gscProperty || next.ga4Property !== m.config.ga4Property)) {
      const fresh = project(id);
      ask(fresh, [...(next.gscProperty ? ['search' as const] : []), ...(next.ga4Property ? ['traffic' as const] : []), ...(!m.enabled && fresh.site ? ['vitals' as const, ...(next.crawl === 'off' ? [] : ['site' as const])] : []), 'analyse']);
    }
    return { ok: true, enabled: on };
  });
  app.post('/monitor/projects/:id/run', async (req) => {
    const m = project((req as Req).params.id);
    if (!m.enabled) throw new WorkError('Start monitoring first.');
    const b = body(req);
    const c = m.config;
    const usual: JobKind[] = [...(c.gscProperty ? ['search' as const] : []), ...(c.ga4Property ? ['traffic' as const] : []), 'vitals', ...(m.site ? ['site' as const] : []), 'analyse'];
    const kinds = Array.isArray(b.kinds) ? b.kinds.filter(isJob).filter((k: JobKind) => k !== 'report') : usual;
    // rank checks cost money, so they only run by hand when they are asked for by name
    if (!kinds.length) throw new WorkError('Nothing to run.');
    return ask(m, kinds);
  });
  app.get('/monitor/jobs', async (req) => {
    const q = req.query as Query;
    const list = all(`SELECT j.*, p.name AS project_name FROM monitor_jobs j JOIN projects p ON p.id = j.project_id ${q.project ? 'WHERE j.project_id = ?' : ''} ORDER BY COALESCE(j.finished_at, 9e15) DESC, j.id DESC LIMIT 2000`, ...(q.project ? [q.project] : [])).map(jobView).filter((j) => !q.kind || j.kind === q.kind);
    const t = tabbed(list, { all: () => true, running: (j) => ['queued', 'running', 'waiting'].includes(j.status), done: (j) => j.status === 'done', skipped: (j) => j.status === 'skipped', failed: (j) => j.status === 'failed' }, q.tab, 'all');
    return { ...paged(t.items, q.page), tabs: t.counts, kinds: JOBS };
  });

  // ── Google ──────────────────────────────────────────────────────────────────
  app.post('/google/client', ADMIN, async (req) => {
    const b = body(req);
    saveClient(String(b.clientId ?? '').trim(), String(b.clientSecret ?? '').trim());
    return googleState();
  });
  app.post('/google/service', ADMIN, async (req) => {
    saveServiceAccount(String(body(req).json ?? ''));
    // tried at once, so a wrong file is noticed now and not tomorrow morning
    const p = await properties();
    return { ...googleState(), found: p.search.length + p.analytics.length, problems: p.problems };
  });
  app.post('/google/disconnect', ADMIN, async () => {
    await disconnect();
    return googleState();
  });
  app.get('/google/properties', ADMIN, async () => (googleReady() ? properties() : { search: [], analytics: [], problems: [] }));
  app.get('/google/start', ADMIN, async (req, reply) => reply.redirect(startSignIn(me(req).id)));
  app.get('/google/callback', ADMIN, async (req, reply) => {
    const q = req.query as Query;
    const back = (r: string) => reply.redirect(`${WEB_ORIGIN}/monitor?view=settings&google=${encodeURIComponent(r)}`);
    if (!q.code || !q.state) return back(q.error === 'access_denied' ? 'You did not allow access.' : 'Google did not finish the sign-in.');
    try {
      await finishSignIn(me(req).id, q.state, q.code);
      return back('ok');
    } catch (e) {
      return back(e instanceof JobError ? e.message : 'The sign-in failed.');
    }
  });

  // ── Files ───────────────────────────────────────────────────────────────────
  app.get('/monitor/export/:kind', async (req, reply) => {
    const { kind } = (req as Req).params;
    const q = req.query as Query;
    const m = q.project ? project(q.project) : null;
    const need = (): Monitored => m ?? (() => { throw new WorkError('Choose a project.'); })();
    const day = (t: number | null) => (t ? new Date(t).toISOString() : '');
    let rows: Cell[][];
    if (kind === 'keywords') rows = [['Keyword', 'Country', 'Group', 'Intent', 'Volume', 'Position', 'Before', 'Change', 'Checked', 'Provider', 'Ranking page', 'Target page', 'Search Console average position'], ...keywordRows(need()).filter((k) => !k.archived).map((k) => [k.keyword, k.market, k.group, k.intent, k.volume, k.position ?? (k.checked ? `not in top ${k.depth}` : ''), k.previous, k.move, k.checked, k.provider, k.url, k.targetUrl, k.gsc && Math.round(k.gsc.position * 10) / 10])];
    else if (kind === 'pages') rows = [['URL', 'Title', 'Clicks', 'Clicks before', 'Impressions', 'Impressions before', 'Click rate', 'Average position', 'Position before', 'Visits', 'Technical problems', 'Links from other pages', 'Why it is listed'], ...pageRows(need(), need().config.compare).rows.map((p) => [p.url, p.title, p.clicks, p.clicksWas, p.impressions, p.impressionsWas, p.ctr, p.position, p.positionWas, p.sessions, p.issues, p.inlinks, p.why.join(' | ')])];
    else if (kind === 'issues') rows = [['Problem', 'Importance', 'URL', 'State', 'First seen', 'Last seen', 'Solved', 'Evidence', 'How to fix it'], ...technical(need()).issues.map((i) => [i.label, i.severity, i.url, i.state, day(i.firstSeen), day(i.lastSeen), day(i.resolvedAt), i.evidence.join(' | '), i.fix])];
    else if (kind === 'recommendations') rows = [['Project', 'Suggestion', 'Category', 'Priority', 'Status', 'URL', 'Keyword', 'Before', 'Now', 'Period', 'Source', 'Evidence', 'Steps', 'Confidence', 'Effort', 'First found'], ...recRows(q.project).map(recView).sort((a, b) => b.priority - a.priority).map((r) => [r.projectName, r.title, CATEGORIES[r.category], r.priority, REC_STATUS[r.status], r.url, r.keyword, r.previous, r.current, r.period, r.source, r.evidence.join(' | '), r.steps.join(' | '), r.confidence, r.effort, day(r.firstFound)])];
    else if (kind === 'tasks') rows = [['Project', 'Task', 'Status', 'Priority', 'Phase', 'Person', 'Due', 'Progress', 'URL', 'Created', 'Completed', 'Seen on the site'], ...listTasks(`WHERE t.archived_at IS NULL AND p.archived_at IS NULL ${q.project ? 'AND t.project_id = ?' : ''}`, q.project ? [q.project] : [], me(req)).map((t) => [t.projectName, t.title, t.status, t.priority, PHASES[t.phase], t.assignee?.name, t.due, t.progress, t.url, day(t.createdAt), day(t.completedAt), t.verified])];
    else throw new WorkError('Export not found.', 404);
    return sendCsv(reply, `${m?.project.name ?? 'all-projects'}-${kind}`, rows);
  });

  startClock();
}
const alertView = (a: Row) => ({ id: a.id as number, projectId: a.project_id as string, projectName: a.project_name as string, type: a.type as string, severity: a.severity as string, title: a.title as string, body: a.body as string, link: a.link as string, at: a.created_at as number, unopened: a.opened_at === null, archived: Boolean(a.archived_at) });
