import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyReply } from 'fastify';
import { registerAuth } from './auth.ts';
import { BUDGETS, PORT, estimateCost } from './config.ts';
import { store, tx } from './db.ts';
import { dfs, dfsConfigured } from './engine/dataforseo.ts';
import { embedderStatus, warmEmbedder } from './engine/embed.ts';
import { cancel, isRunning, lastEvent, startAnalysis, subscribe } from './jobs.ts';
import { mailStatus } from './mail.ts';
import { MARKETS, type Budget, type ItemKind, type ItemState, type LinkSuggestion, type MapNode, type MergeSuggestion, type PageSummary, type Project, type ProjectSettings, type Summary } from './types.ts';

const app = Fastify({ logger: false, bodyLimit: 1_000_000 });
// The browser only ever talks to the web app, which forwards /api to this server. No CORS on purpose.
registerAuth(app);

const VIEWER = { config: { access: 'viewer' as const } };
const ADMIN = { config: { access: 'admin' as const } };

const PER_PAGE = 20;

function paged<T>(items: T[], pageRaw: unknown) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(pageRaw) || 1));
  return { items: items.slice((page - 1) * PER_PAGE, page * PER_PAGE), page, pages, total, perPage: PER_PAGE };
}

function notFound(reply: FastifyReply, what = 'Project') {
  return reply.code(404).send({ error: `${what} not found.` });
}

function cleanDomain(raw: string): string {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.host.includes('.') || u.hostname === 'localhost' ? u.origin : '';
  } catch {
    return '';
  }
}

function readSettings(input: Partial<ProjectSettings> | undefined, prev?: ProjectSettings): ProjectSettings {
  const s = input ?? {};
  const budget = (Object.keys(BUDGETS) as Budget[]).includes(s.budget as Budget) ? (s.budget as Budget) : prev?.budget ?? (dfsConfigured() ? 'lean' : 'free');
  return {
    maxPages: Math.min(5000, Math.max(10, Math.round(Number(s.maxPages ?? prev?.maxPages ?? 1000)) || 1000)),
    market: s.market && MARKETS[s.market] ? s.market : prev?.market ?? 'us',
    budget,
    autocomplete: typeof s.autocomplete === 'boolean' ? s.autocomplete : prev?.autocomplete ?? true,
    centralEntity: String(s.centralEntity ?? prev?.centralEntity ?? '').trim().slice(0, 80),
    sourceContext: String(s.sourceContext ?? prev?.sourceContext ?? '').trim().slice(0, 600),
    subtopics: (Array.isArray(s.subtopics) ? s.subtopics : prev?.subtopics ?? [])
      .map((x) => String(x).trim())
      .filter(Boolean)
      .slice(0, 12),
  };
}

function projectView(p: Project) {
  const summary = store.getResult<Summary>(p.id, 'summary');
  return {
    ...p,
    hasResults: summary !== null,
    // a finished analysis nobody has looked at yet
    unopened: p.status === 'done' && summary !== null && p.resultsOpenedAt === null,
    counts: summary?.counts ?? null,
    coverage: summary?.coverage ?? null,
    progress: isRunning(p.id) ? lastEvent(p.id) : null,
    estimatedCost: estimateCost(p.settings.budget, p.mode),
    hasCrawl: p.mode === 'existing' && store.countPages(p.id) > 0,
  };
}

// ── Health and options ─────────────────────────────────────────────────────────
let balanceCache: { at: number; value: number | null } = { at: 0, value: null };

app.get('/health', async () => {
  if (dfsConfigured() && Date.now() - balanceCache.at > 60_000) balanceCache = { at: Date.now(), value: await dfs.balance() };
  return {
    ok: true,
    dataforseo: { configured: dfsConfigured(), balance: balanceCache.value },
    embedder: embedderStatus(),
    mail: await mailStatus(),
    markets: Object.entries(MARKETS).map(([key, m]) => ({ key, label: m.label })),
    budgets: (Object.keys(BUDGETS) as Budget[]).map((key) => ({ key, existing: estimateCost(key, 'existing'), fresh: estimateCost(key, 'new'), limits: BUDGETS[key] })),
  };
});

// ── Projects ───────────────────────────────────────────────────────────────────
app.get('/projects', async () => ({ projects: store.listProjects().filter((p) => p.archivedAt === null).map(projectView) }));

app.get<{ Querystring: Record<string, string | undefined> }>('/projects/list', async (req) => {
  const all = store.listProjects().map(projectView);
  const inTab: Record<string, (p: (typeof all)[number]) => boolean> = {
    active: (p) => p.archivedAt === null,
    unopened: (p) => p.archivedAt === null && p.unopened,
    archived: (p) => p.archivedAt !== null,
    all: () => true,
  };
  const tabs = Object.fromEntries(Object.entries(inTab).map(([k, f]) => [k, all.filter(f).length]));
  const needle = (req.query.q ?? '').trim().toLowerCase();
  const items = all.filter(inTab[req.query.tab ?? 'active'] ?? inTab.active).filter((p) => !needle || `${p.name} ${p.domain} ${p.seed} ${p.description}`.toLowerCase().includes(needle));
  return { ...paged(items, req.query.page), tabs };
});

app.post('/projects/bulk', ADMIN, async (req, reply) => {
  const b = (req.body ?? {}) as { ids?: unknown; action?: unknown };
  const action = String(b.action);
  const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x): x is string => typeof x === 'string' && store.getProject(x) !== null).slice(0, 500);
  if (!['archive', 'restore', 'delete'].includes(action)) return reply.code(400).send({ error: 'Unknown action.' });
  if (!ids.length) return reply.code(400).send({ error: 'Nothing selected.' });
  if (action !== 'restore') for (const id of ids) cancel(id);
  tx(() => {
    for (const id of ids) {
      if (action === 'delete') store.deleteProject(id);
      else store.setArchived(id, action === 'archive');
    }
  });
  return { ok: true, changed: ids.length };
});

app.post('/projects', async (req, reply) => {
  const b = (req.body ?? {}) as Record<string, any>;
  const mode = b.mode === 'new' ? 'new' : 'existing';
  const domain = mode === 'existing' ? cleanDomain(String(b.domain ?? '')) : '';
  const seed = String(b.seed ?? '').trim().slice(0, 80);
  if (mode === 'existing' && !domain) return reply.code(400).send({ error: 'Enter a valid website address, for example example.com.' });
  if (mode === 'new' && seed.length < 2) return reply.code(400).send({ error: 'Enter the main topic of the new site.' });
  const settings = readSettings(b.settings);
  if (mode === 'new' && !settings.centralEntity) settings.centralEntity = seed;
  const name = String(b.name ?? '').trim().slice(0, 80) || (mode === 'existing' ? new URL(domain).host.replace(/^www\./, '') : seed);
  const project = store.createProject({ id: randomUUID().slice(0, 8), name, mode, domain, seed, description: String(b.description ?? '').trim().slice(0, 800), settings });
  if (b.start !== false) startAnalysis(project.id, true);
  return projectView(store.getProject(project.id)!);
});

app.get<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
  const p = store.getProject(req.params.id);
  if (!p) return notFound(reply);
  return { project: projectView(p), summary: store.getResult<Summary>(p.id, 'summary') };
});

app.patch<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
  const p = store.getProject(req.params.id);
  if (!p) return notFound(reply);
  const b = (req.body ?? {}) as Record<string, any>;
  store.updateProject(p.id, {
    name: String(b.name ?? p.name).trim().slice(0, 80) || p.name,
    description: String(b.description ?? p.description).trim().slice(0, 800),
    seed: p.mode === 'new' ? String(b.seed ?? p.seed).trim().slice(0, 80) || p.seed : p.seed,
    settings: readSettings(b.settings, p.settings),
  });
  return projectView(store.getProject(p.id)!);
});

app.delete<{ Params: { id: string } }>('/projects/:id', ADMIN, async (req, reply) => {
  if (!store.getProject(req.params.id)) return notFound(reply);
  cancel(req.params.id);
  store.deleteProject(req.params.id);
  return { ok: true };
});

app.post<{ Params: { id: string } }>('/projects/:id/analyze', async (req, reply) => {
  const p = store.getProject(req.params.id);
  if (!p) return notFound(reply);
  if (isRunning(p.id)) return reply.code(409).send({ error: 'An analysis is already running for this project.' });
  const b = (req.body ?? {}) as { recrawl?: boolean };
  startAnalysis(p.id, b.recrawl !== false);
  return { ok: true };
});

app.post<{ Params: { id: string } }>('/projects/:id/cancel', async (req) => ({ ok: cancel(req.params.id) }));

// Called by the browser once the results are actually on screen, never by a prefetch.
app.post<{ Params: { id: string } }>('/projects/:id/opened', VIEWER, async (req) => ({ changed: store.markOpened(req.params.id) }));

app.get<{ Params: { id: string } }>('/projects/:id/events', (req, reply) => {
  const id = req.params.id;
  reply.hijack();
  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
  });
  const send = (e: unknown) => reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
  if (!isRunning(id)) {
    const p = store.getProject(id);
    send({ step: p?.status === 'error' ? 'error' : 'done', label: p?.error ?? 'Done', pct: 100, done: true, error: p?.status === 'error' ? p.error : undefined });
    reply.raw.end();
    return;
  }
  send(lastEvent(id));
  const off = subscribe(id, (e) => {
    send(e);
    if (e.done) {
      off();
      reply.raw.end();
    }
  });
  const ping = setInterval(() => reply.raw.write(': ping\n\n'), 20000);
  req.raw.on('close', () => {
    clearInterval(ping);
    off();
  });
});

// ── Results ────────────────────────────────────────────────────────────────────
type Query = Record<string, string | undefined>;
const TABS = new Set(['open', 'done', 'dismissed', 'all']);

/** Names for the activity log, so a line reads "B4 Sourdough hydration" and not an internal id. */
function itemLabels(projectId: string, kind: ItemKind, ids: string[]): Map<string, string> {
  const wanted = new Set(ids);
  const pairs: [string, string][] =
    kind === 'topic'
      ? (store.getResult<MapNode[]>(projectId, 'map') ?? []).map((n) => [n.id, `${n.code} ${n.title}`])
      : kind === 'link'
        ? (store.getResult<LinkSuggestion[]>(projectId, 'links') ?? []).map((l) => [l.id, `${l.fromTitle} to ${l.toTitle}`])
        : (store.getResult<MergeSuggestion[]>(projectId, 'merges') ?? []).map((m) => [m.id, m.keepTitle]);
  return new Map(pairs.filter(([id]) => wanted.has(id)));
}

function withState<T extends { id: string }>(projectId: string, kind: ItemKind, items: T[]) {
  const states = store.getStates(projectId, kind);
  const live: (T & { state: ItemState })[] = [];
  for (const it of items) {
    const state = states.get(it.id) ?? 'open';
    if (state !== 'deleted') live.push({ ...it, state });
  }
  const tabs = { open: 0, done: 0, dismissed: 0, all: live.length };
  for (const it of live) tabs[it.state as 'open' | 'done' | 'dismissed']++;
  return { live, tabs };
}

function byTab<T extends { state: ItemState }>(items: T[], tabRaw: string | undefined): T[] {
  const tab = TABS.has(tabRaw ?? '') ? tabRaw : 'open';
  return tab === 'all' ? items : items.filter((x) => x.state === tab);
}

app.get<{ Params: { id: string } }>('/projects/:id/map', async (req, reply) => {
  const nodes = store.getResult<MapNode[]>(req.params.id, 'map');
  if (!nodes) return notFound(reply, 'Map');
  const states = store.getStates(req.params.id, 'topic');
  // the graph needs structure, not every keyword
  return {
    nodes: nodes
      .filter((n) => states.get(n.id) !== 'deleted')
      .map((n) => ({ ...n, keywords: n.keywords.slice(0, 8), state: states.get(n.id) ?? 'open' })),
  };
});

// Open work in each queue, with the first few items, for the overview.
app.get<{ Params: { id: string } }>('/projects/:id/queues', async (req, reply) => {
  const id = req.params.id;
  const nodes = store.getResult<MapNode[]>(id, 'map');
  if (!nodes) return notFound(reply, 'Map');
  const open = <T extends { state: ItemState }>(xs: T[]) => xs.filter((x) => x.state === 'open');
  const topics = open(withState(id, 'topic', nodes.filter((n) => n.level !== 'root')).live);
  const write = topics.filter((n) => n.status === 'gap').sort((a, b) => b.priority - a.priority);
  const improve = topics.filter((n) => n.status === 'weak').sort((a, b) => b.priority - a.priority);
  const links = open(withState(id, 'link', store.getResult<LinkSuggestion[]>(id, 'links') ?? []).live);
  const merges = open(withState(id, 'merge', store.getResult<MergeSuggestion[]>(id, 'merges') ?? []).live);
  const brief = (n: MapNode) => ({ id: n.id, code: n.code, title: n.title, volume: n.volume, priority: n.priority });
  return {
    write: { open: write.length, next: write.slice(0, 3).map(brief) },
    improve: { open: improve.length, next: improve.slice(0, 3).map(brief) },
    links: { open: links.length, next: links.slice(0, 3).map((l) => ({ id: l.id, fromCode: l.fromCode, toCode: l.toCode, fromTitle: l.fromTitle, toTitle: l.toTitle, anchor: l.anchor })) },
    merges: { open: merges.length, next: merges.slice(0, 3).map((m) => ({ id: m.id, action: m.action, keepTitle: m.keepTitle, count: m.pages.length })) },
  };
});

// Distributions for the overview charts.
app.get<{ Params: { id: string } }>('/projects/:id/stats', async (req, reply) => {
  const id = req.params.id;
  const nodes = store.getResult<MapNode[]>(id, 'map');
  if (!nodes) return notFound(reply, 'Map');
  const { live } = withState(id, 'topic', nodes.filter((n) => n.level !== 'root'));
  const pages = store.getResult<PageSummary[]>(id, 'pages') ?? [];
  const links = withState(id, 'link', store.getResult<LinkSuggestion[]>(id, 'links') ?? []);
  const count = <K extends string>(keys: K[], of: (add: (k: K) => void) => void) => {
    const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
    of((k) => out[k]++);
    return out;
  };
  const kds = live.filter((n) => n.kd !== null);
  const ranked = nodes.flatMap((n) => n.keywords).filter((k) => k.rankPos);
  return {
    intent: count(['informational', 'commercial', 'transactional', 'navigational'], (add) => live.forEach((n) => add(n.intent))),
    difficulty: kds.length ? count(['easy', 'medium', 'hard', 'very hard'], (add) => kds.forEach((n) => add(n.kd! < 30 ? 'easy' : n.kd! < 50 ? 'medium' : n.kd! < 70 ? 'hard' : 'very hard'))) : null,
    positions: ranked.length ? count(['1-3', '4-10', '11-20', '21-50', '51+'], (add) => ranked.forEach((k) => add(k.rankPos! <= 3 ? '1-3' : k.rankPos! <= 10 ? '4-10' : k.rankPos! <= 20 ? '11-20' : k.rankPos! <= 50 ? '21-50' : '51+'))) : null,
    volume: live.some((n) => n.volume !== null) ? live.reduce((s, n) => s + (n.volume ?? 0), 0) : null,
    depth: pages.length ? count(['1', '2', '3', '4+', 'not linked'], (add) => pages.forEach((p) => p.depth !== 0 && add(p.depth < 0 ? 'not linked' : p.depth >= 4 ? '4+' : (String(p.depth) as '1')))) : null,
    inlinks: pages.length ? count(['0', '1-2', '3-5', '6-10', '11+'], (add) => pages.forEach((p) => add(p.contentInlinks === 0 ? '0' : p.contentInlinks <= 2 ? '1-2' : p.contentInlinks <= 5 ? '3-5' : p.contentInlinks <= 10 ? '6-10' : '11+'))) : null,
    progress: { topics: live.filter((n) => n.state === 'done').length, links: links.tabs.done },
  };
});

app.get<{ Params: { id: string; nodeId: string } }>('/projects/:id/topics/:nodeId', async (req, reply) => {
  const nodes = store.getResult<MapNode[]>(req.params.id, 'map');
  const node = nodes?.find((n) => n.id === req.params.nodeId);
  if (!nodes || !node) return notFound(reply, 'Topic');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const brief = (id: string) => {
    const n = byId.get(id);
    return n ? { id: n.id, code: n.code, zone: n.zone, title: n.title, slug: n.slug, status: n.status, matchedUrl: n.matchedUrl, level: n.level, anchor: n.primaryKeyword } : null;
  };
  return {
    node: { ...node, state: store.getStates(req.params.id, 'topic').get(node.id) ?? 'open' },
    parent: node.parentId ? brief(node.parentId) : null,
    children: nodes.filter((n) => n.parentId === node.id).map((n) => brief(n.id)),
    linkFrom: node.linkFrom.map(brief).filter(Boolean),
    linkTo: node.linkTo.map(brief).filter(Boolean),
  };
});

app.get<{ Params: { id: string }; Querystring: Query }>('/projects/:id/topics', async (req, reply) => {
  const nodes = store.getResult<MapNode[]>(req.params.id, 'map');
  if (!nodes) return notFound(reply, 'Map');
  const q = req.query;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { live, tabs } = withState(req.params.id, 'topic', nodes.filter((n) => n.level !== 'root'));
  const totals = { gap: 0, weak: 0, covered: 0 };
  for (const n of live) totals[n.status]++;
  let items = byTab(live, q.tab);
  if (q.status) items = items.filter((n) => n.status === q.status);
  if (q.section) items = items.filter((n) => n.section === q.section);
  if (q.intent) items = items.filter((n) => n.intent === q.intent);
  if (q.level) items = items.filter((n) => n.level === q.level);
  if (q.pillar) items = items.filter((n) => n.id === q.pillar || n.parentId === q.pillar);
  const needle = (q.q ?? '').trim().toLowerCase();
  if (needle) items = items.filter((n) => n.title.toLowerCase().includes(needle) || (n.matchedUrl ?? '').toLowerCase().includes(needle) || n.keywords.some((k) => k.kw.includes(needle)));
  const sort = q.sort ?? 'priority';
  items = [...items].sort((a, b) =>
    sort === 'volume' ? (b.volume ?? -1) - (a.volume ?? -1) : sort === 'kd' ? (a.kd ?? 101) - (b.kd ?? 101) : sort === 'title' ? a.title.localeCompare(b.title) : b.priority - a.priority,
  );
  // someone searching usually means the topic itself, not one of its keywords
  if (needle) items = [...items].sort((a, b) => Number(b.title.toLowerCase().includes(needle)) - Number(a.title.toLowerCase().includes(needle)));
  const page = paged(items, q.page);
  return {
    ...page,
    items: page.items.map((n) => ({ ...n, keywords: n.keywords.slice(0, 6), pillarTitle: n.level === 'pillar' ? n.title : byId.get(n.parentId ?? '')?.title ?? '' })),
    tabs,
    totals,
    pillars: nodes.filter((n) => n.level === 'pillar').map((n) => ({ id: n.id, title: n.title, code: n.code, zone: n.zone })),
  };
});

app.get<{ Params: { id: string }; Querystring: Query }>('/projects/:id/links', async (req, reply) => {
  const all = store.getResult<LinkSuggestion[]>(req.params.id, 'links');
  if (!all) return notFound(reply, 'Link plan');
  const q = req.query;
  const { live, tabs } = withState(req.params.id, 'link', all);
  const types: Record<string, number> = {};
  for (const l of live) types[l.type] = (types[l.type] ?? 0) + 1;
  let items = byTab(live, q.tab);
  if (q.type) items = items.filter((l) => l.type === q.type);
  if (q.page_url) items = items.filter((l) => l.from === q.page_url || l.to === q.page_url);
  const needle = (q.q ?? '').trim().toLowerCase();
  if (needle) items = items.filter((l) => `${l.from} ${l.to} ${l.fromTitle} ${l.toTitle} ${l.anchor}`.toLowerCase().includes(needle));
  return { ...paged(items, q.page), tabs, types };
});

app.get<{ Params: { id: string }; Querystring: Query }>('/projects/:id/merges', async (req, reply) => {
  const all = store.getResult<MergeSuggestion[]>(req.params.id, 'merges');
  if (!all) return notFound(reply, 'Consolidation plan');
  const q = req.query;
  const { live, tabs } = withState(req.params.id, 'merge', all);
  const actions: Record<string, number> = {};
  for (const m of live) actions[m.action] = (actions[m.action] ?? 0) + 1;
  let items = byTab(live, q.tab);
  if (q.action) items = items.filter((m) => m.action === q.action);
  const needle = (q.q ?? '').trim().toLowerCase();
  if (needle) items = items.filter((m) => `${m.keepTitle} ${m.topic ?? ''} ${m.pages.map((p) => `${p.url} ${p.title}`).join(' ')}`.toLowerCase().includes(needle));
  return { ...paged(items, q.page), tabs, actions };
});

app.get<{ Params: { id: string }; Querystring: Query }>('/projects/:id/pages', async (req, reply) => {
  const all = store.getResult<PageSummary[]>(req.params.id, 'pages');
  if (!all) return notFound(reply, 'Page inventory');
  const q = req.query;
  const tabs = { all: all.length, orphan: 0, thin: 0, 'off-map': 0, deep: 0, utility: 0 };
  for (const p of all) {
    for (const f of p.flags) if (f in tabs) tabs[f as 'orphan']++;
    if (p.kind === 'utility') tabs.utility++;
  }
  let items = all;
  const tab = q.tab ?? 'all';
  if (tab === 'utility') items = items.filter((p) => p.kind === 'utility');
  else if (tab !== 'all') items = items.filter((p) => p.flags.includes(tab));
  const needle = (q.q ?? '').trim().toLowerCase();
  if (needle) items = items.filter((p) => `${p.url} ${p.title} ${p.nodeTitle ?? ''}`.toLowerCase().includes(needle));
  const sort = q.sort ?? 'pagerank';
  items = [...items].sort((a, b) =>
    sort === 'words' ? a.wordCount - b.wordCount : sort === 'inlinks' ? a.inlinks - b.inlinks : sort === 'url' ? a.url.localeCompare(b.url) : b.pagerank - a.pagerank,
  );
  return { ...paged(items, q.page), tabs };
});

app.post<{ Params: { id: string } }>('/projects/:id/state', async (req, reply) => {
  if (!store.getProject(req.params.id)) return notFound(reply);
  const b = (req.body ?? {}) as { kind?: ItemKind; ids?: string[]; state?: ItemState };
  if (!b.kind || !['topic', 'link', 'merge'].includes(b.kind)) return reply.code(400).send({ error: 'Unknown item kind.' });
  if (!b.state || !['open', 'done', 'dismissed', 'deleted'].includes(b.state)) return reply.code(400).send({ error: 'Unknown state.' });
  const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x) => typeof x === 'string').slice(0, 5000);
  if (!ids.length) return reply.code(400).send({ error: 'Nothing selected.' });
  store.setStates(req.params.id, b.kind, ids, b.state, itemLabels(req.params.id, b.kind, ids));
  return { ok: true, changed: ids.length };
});

// ── CSV export ─────────────────────────────────────────────────────────────────
function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? '' : String(v);
    // stop spreadsheet apps from running a cell as a formula
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

app.get<{ Params: { id: string; kind: string } }>('/projects/:id/export/:kind', async (req, reply) => {
  const { id, kind } = req.params;
  const project = store.getProject(id);
  if (!project) return notFound(reply);
  let rows: (string | number | null | undefined)[][] | null = null;
  if (kind === 'topics') {
    const nodes = store.getResult<MapNode[]>(id, 'map');
    if (nodes) {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const states = store.getStates(id, 'topic');
      rows = [['Level', 'Section', 'Pillar', 'Topic', 'Primary keyword', 'Suggested URL', 'Intent', 'Page type', 'Status', 'Existing URL', 'Match', 'Search volume', 'Difficulty', 'Priority', 'Keywords', 'Your status']];
      for (const n of nodes) {
        if (states.get(n.id) === 'deleted') continue;
        rows.push([n.level, n.section, n.level === 'cluster' ? byId.get(n.parentId ?? '')?.title : n.title, n.title, n.primaryKeyword, n.slug, n.intent, n.pageType, n.status, n.matchedUrl, n.matchScore, n.volume, n.kd, n.priority, n.keywords.map((k) => k.kw).join(' | '), states.get(n.id) ?? 'open']);
      }
    }
  } else if (kind === 'links') {
    const links = store.getResult<LinkSuggestion[]>(id, 'links');
    if (links) {
      const states = store.getStates(id, 'link');
      rows = [['Score', 'Type', 'From URL', 'From page', 'To URL', 'To page', 'Anchor text', 'Other anchors', 'Where to place it', 'Why', 'Your status']];
      for (const l of links) if (states.get(l.id) !== 'deleted') rows.push([l.score, l.type, l.from, l.fromTitle, l.to, l.toTitle, l.anchor, l.altAnchors.join(' | '), l.snippet, l.reason, states.get(l.id) ?? 'open']);
    }
  } else if (kind === 'merges') {
    const merges = store.getResult<MergeSuggestion[]>(id, 'merges');
    if (merges) {
      const states = store.getStates(id, 'merge');
      rows = [['Score', 'Action', 'Keep URL', 'Pages involved', 'Similarity', 'Topic', 'Why', 'Steps', 'Your status']];
      for (const m of merges) if (states.get(m.id) !== 'deleted') rows.push([m.score, m.action, m.keepUrl, m.pages.map((p) => p.url).join(' | '), m.similarity, m.topic, m.reason, m.steps.join(' / '), states.get(m.id) ?? 'open']);
    }
  } else if (kind === 'pages') {
    const pages = store.getResult<PageSummary[]>(id, 'pages');
    if (pages) {
      rows = [['URL', 'Title', 'Words', 'Click depth', 'Inlinks', 'In-content inlinks', 'Outlinks', 'Internal PageRank', 'Topic', 'Match', 'Ranked keywords', 'Flags']];
      for (const p of pages) rows.push([p.url, p.title, p.wordCount, p.depth, p.inlinks, p.contentInlinks, p.outlinks, p.pagerank, p.nodeTitle, p.matchScore, p.rankedKeywords, p.flags.join(' | ')]);
    }
  }
  if (!rows) return notFound(reply, 'Export');
  const file = `${project.name.replace(/[^a-z0-9.-]+/gi, '-').toLowerCase()}-${kind}.csv`;
  return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${file}"`).send(csv(rows));
});

app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
  const code = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
  if (code === 500) console.error(err);
  reply.code(code).send({ error: code === 500 ? 'Something went wrong on the server.' : err.message });
});

await app.listen({ port: PORT, host: '127.0.0.1' });
console.log(`MapRank API listening on http://127.0.0.1:${PORT}`);
if (process.env.SKIP_WARMUP !== '1') warmEmbedder();
