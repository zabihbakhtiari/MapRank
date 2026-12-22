// The whole monitoring loop on a throwaway database: data in, findings, approval, work, review, re-check, reports.
// Google, the rank provider, the language model and the website are the stand-ins from stand-ins.ts.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { Google, Ranks, Site, Writer, day, listen, shift, steady } from './stand-ins.ts';

const PORT = 4398;
const ORIGIN = 'http://localhost:3298';
const dir = mkdtempSync(join(tmpdir(), 'maprank-monitor-'));
const site = new Site();
const google = new Google();
const ranks = new Ranks();
const writer = new Writer();
const inbox: string[] = [];
let api: ChildProcess;
let env: Record<string, string> = {};
let id = '';

const smtp = createServer((s) => {
  let data: string | null = null;
  s.write('220 test\r\n');
  s.on('error', () => {});
  s.on('data', (d) => {
    const t = d.toString();
    if (data !== null) {
      data += t;
      if (!data.endsWith('\r\n.\r\n')) return;
      inbox.push(data.replace(/=\r\n/g, '').replace(/=3D/g, '='));
      data = null;
      s.write('250 ok\r\n');
    } else if (/^DATA/i.test(t)) {
      data = '';
      s.write('354 go\r\n');
    } else if (/^QUIT/i.test(t)) s.end('221 bye\r\n');
    else s.write('250 ok\r\n');
  });
});

class Client {
  cookie = '';
  async call(method: string, path: string, body?: unknown) {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, redirect: 'manual', headers: { origin: ORIGIN, ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const raw = Buffer.from(await res.arrayBuffer());
    let parsed: any = null;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      /* not json */
    }
    return { status: res.status, headers: res.headers, raw, body: parsed };
  }
  get = (p: string) => this.call('GET', p);
  post = (p: string, b: unknown = {}) => this.call('POST', p, b);
  put = (p: string, b: unknown) => this.call('PUT', p, b);
  patch = (p: string, b: unknown) => this.call('PATCH', p, b);
  /** The answer, or a clear failure. */
  async ok(method: 'get' | 'post' | 'put' | 'patch', p: string, b?: unknown) {
    const r = await (this[method] as (p: string, b?: unknown) => ReturnType<Client['call']>)(p, b);
    assert.equal(r.status, 200, `${method} ${p}: ${JSON.stringify(r.body)}`);
    return r.body;
  }
}
const owner = new Client();
const ed = new Client();
const vic = new Client();
const people: Record<string, string> = {};

async function until<T>(what: string, fn: () => Promise<T | undefined | false | null>, tries = 400): Promise<T> {
  for (let i = 0; i < tries; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const db = <T,>(fn: (d: DatabaseSync) => T): T => {
  const d = new DatabaseSync(join(dir, 'maprank.db'));
  d.exec('PRAGMA busy_timeout = 3000');
  try {
    return fn(d);
  } finally {
    d.close();
  }
};
const start = async () => {
  api = spawn(process.execPath, ['src/server.ts'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } });
  await until('the server', () => fetch(`http://127.0.0.1:${PORT}/auth/state`).then((r) => r.ok, () => false));
};
const stop = async () => {
  const gone = new Promise((r) => api.once('exit', r));
  api.kill();
  await gone;
};
const quiet = () => until('all runs to finish', async () => (await owner.ok('get', `/monitor/jobs?project=${id}&tab=running`)).total === 0);
const runNow = async (...kinds: string[]) => {
  await owner.ok('post', `/monitor/projects/${id}/run`, kinds.length ? { kinds } : {});
  await quiet();
};
const last = async (kind: string) => (await owner.ok('get', `/monitor/jobs?project=${id}&kind=${kind}`)).items[0];
const recs = async (tab: string, q = '') => (await owner.ok('get', `/monitor/recommendations?project=${id}&tab=${tab}${q}`)).items as any[];

const url = (p: string) => site.origin + p;
const crumb = { meta: 'Short text about this page.' };

before(async () => {
  site.origin = `http://127.0.0.1:${await listen(site.server)}`;
  google.pagePrefix = site.origin;
  ranks.host = site.origin.replace('http://', '');
  site.pages = {
    '/': { title: 'Daily Crumb', h1: 'Bread at home', ...crumb, links: [['/sourdough-starter', 'sourdough starter'], ['/bread-recipes', 'bread recipes'], ['/oven-guide', 'oven guide'], ['/gone', 'old article'], ['/a', 'shaping']] },
    '/about': { title: 'About us', h1: 'About', ...crumb },
    '/sourdough-starter': { title: 'Sourdough starter guide', h1: 'Sourdough starter', ...crumb },
    '/bread-recipes': { title: 'Bread recipes', h1: 'Bread recipes', ...crumb, links: [['/bread-recipe-ideas', 'bread recipe ideas']] },
    '/bread-recipe-ideas': { title: 'Bread recipes', h1: 'Bread recipe ideas', ...crumb },
    '/oven-guide': { title: 'Oven guide', h1: 'Oven guide', ...crumb },
    '/a': { to: '/b' },
    '/b': { to: '/oven-guide' },
  };
  google.lines = [
    shift('sourdough starter', '/sourdough-starter', [3, 60, 6], [10, 70, 3]),
    steady('daily crumb', '/', 4, 20, 1.2),
    steady('oven guide', '/oven-guide', 0, 40, 4.5),
    steady('steam oven bread', '/oven-guide', 0, 12, 12),
    steady('bread recipes', '/bread-recipes', 1, 20, 8),
    steady('bread recipes', '/bread-recipe-ideas', 1, 18, 9),
    steady('proofing basket', '/', 0, 9, 34),
    steady('rye flour shop', '/', 0, 8, 41),
  ];
  ranks.places = { 'sourdough starter': 4, 'oven guide': 12, 'proofing basket': null };
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
  env = {
    DATA_DIR: dir, PORT: String(PORT), WEB_ORIGIN: ORIGIN, SMTP_HOST: '127.0.0.1', SMTP_PORT: String((smtp.address() as AddressInfo).port), SKIP_WARMUP: '1',
    DATAFORSEO_LOGIN: 'test', DATAFORSEO_PASSWORD: 'secret-rank-password', DATAFORSEO_URL: `http://127.0.0.1:${await listen(ranks.server)}`, GOOGLE_GATEWAY: `http://127.0.0.1:${await listen(google.server)}`, GOOGLE_API_KEY: 'secret-api-key',
    AI_BASE_URL: `http://127.0.0.1:${await listen(writer.server)}`, AI_MODEL: 'test-model', AI_API_KEY: 'secret-model-key', MONITOR_TICK_MS: '100', MONITOR_RETRY_MS: '60', RANK_POLL_MS: '60',
  };
  await start();
  await owner.ok('post', '/auth/setup', { name: 'Olive Owner', email: 'owner@example.test', password: 'first-Passphrase-1' });
  for (const [c, name, role] of [[ed, 'Eddie Editor', 'editor'], [vic, 'Vic Viewer', 'viewer']] as const) {
    const email = `${role}@example.test`;
    await owner.ok('post', '/users', { name, email, role });
    const m = await until('the invitation', async () => inbox.find((x) => x.includes(`To: ${email}`)));
    await c.ok('post', '/auth/reset', { token: m.match(/token=([\w-]{40,})/)![1], password: `${role}-Passphrase-9` });
    if (!c.cookie) await c.ok('post', '/auth/login', { email, password: `${role}-Passphrase-9` });
  }
  for (const p of (await owner.ok('get', '/monitor/state')).people) people[p.role] = p.id;
  // the clock is set to an hour that never comes, so every test decides itself when something runs
  await owner.ok('put', '/monitor/settings', { hour: 23 });

  id = (await owner.ok('post', '/projects', { mode: 'existing', domain: site.origin, name: 'Daily Crumb', start: false })).id;
  const node = (n: object) => ({ zone: 0, parentId: null, level: 'cluster', section: 'core', intent: 'informational', pageType: 'guide', keywords: [], keywordCount: 1, volume: null, kd: null, status: 'covered', matchedUrl: null, matchScore: 0.8, competingUrls: [], priority: 50, linkFrom: [], linkTo: [], ...n });
  const results = {
    map: [
      node({ id: 'n1', code: 'A', level: 'pillar', title: 'Sourdough', primaryKeyword: 'sourdough starter', slug: '/sourdough-starter', matchedUrl: url('/sourdough-starter') }),
      node({ id: 'n2', code: 'A1', parentId: 'n1', title: 'Proofing basket', primaryKeyword: 'proofing basket', slug: '/proofing-basket', status: 'gap', priority: 80, volume: 900 }),
      node({ id: 'n3', code: 'A2', parentId: 'n1', title: 'Rye levain', primaryKeyword: 'rye levain', slug: '/rye-levain', status: 'gap', priority: 40 }),
      node({ id: 'n4', code: 'B', level: 'pillar', title: 'Bread recipes', primaryKeyword: 'bread recipes', slug: '/bread-recipes', matchedUrl: url('/bread-recipes') }),
      node({ id: 'n5', code: 'C', level: 'pillar', title: 'Ovens', primaryKeyword: 'oven guide', slug: '/oven-guide', status: 'weak', matchedUrl: url('/oven-guide') }),
    ],
    links: [
      { id: 'l1', type: 'related', from: url('/oven-guide'), fromTitle: 'Oven guide', fromCode: 'C', to: url('/sourdough-starter'), toTitle: 'Sourdough starter guide', toCode: 'A', anchor: 'sourdough starter', altAnchors: [], snippet: null, reason: 'Related', score: 80 },
      { id: 'l2', type: 'related', from: url('/bread-recipes'), fromTitle: 'Bread recipes', fromCode: 'B', to: url('/sourdough-starter'), toTitle: 'Sourdough starter guide', toCode: 'A', anchor: 'starter', altAnchors: [], snippet: null, reason: 'Related', score: 70 },
    ],
    merges: [{ id: 'm1', action: 'merge', keepUrl: url('/bread-recipes'), keepTitle: 'Bread recipes', pages: ['/bread-recipes', '/bread-recipe-ideas'].map((p) => ({ url: url(p), title: 'Bread recipes', wordCount: 100, inlinks: 1, rankedKeywords: 0, code: null })), similarity: 0.9, reason: 'Both cover bread recipes.', steps: ['Move the best parts over.', 'Redirect the weaker page.'], topic: 'Bread recipes', score: 70 }],
    pages: Object.keys(site.pages).filter((p) => !site.pages[p].to).map((p) => ({ url: url(p), title: site.pages[p].title, h1: '', wordCount: 100, depth: 1, inlinks: 1, contentInlinks: 1, outlinks: 0, pagerank: 1, nodeId: null, nodeCode: null, nodeTitle: null, matchScore: 0, kind: 'content', flags: [], rankedKeywords: 0 })),
  };
  db((d) => {
    for (const [kind, v] of Object.entries(results)) d.prepare('INSERT INTO results (project_id, kind, json) VALUES (?, ?, ?)').run(id, kind, JSON.stringify(v));
  });
});
after(async () => {
  await stop();
  for (const s of [site.server, google.server, ranks.server, writer.server, smtp]) s.close();
  rmSync(dir, { recursive: true, force: true });
});

test('nothing runs and nothing is made up before monitoring starts', async () => {
  const p = await owner.ok('get', '/monitor/projects');
  assert.equal(p.total, 1);
  assert.equal(p.items[0].health.state, 'none');
  assert.equal(p.items[0].clicks.now, null);
  assert.equal(p.items[0].clicks.why, 'Search Console is not connected');
  assert.equal((await owner.ok('get', '/monitor/jobs')).total, 0);
  assert.equal(site.hits, 0);
  assert.equal((await owner.post(`/monitor/projects/${id}/run`)).status, 400);
});

test('everything is closed without a session, and roles are kept', async () => {
  const nobody = new Client();
  for (const p of ['/monitor/state', '/monitor/projects', `/monitor/projects/${id}/overview`, '/monitor/recommendations', '/monitor/tasks', '/monitor/reports', '/monitor/settings', '/google/properties', '/google/start', '/monitor/export/tasks']) assert.equal((await nobody.get(p)).status, 401, p);
  assert.equal((await ed.put(`/monitor/projects/${id}/settings`, { enabled: true })).status, 403);
  assert.equal((await ed.post('/google/service', { json: '{}' })).status, 403);
  assert.equal((await vic.post(`/monitor/projects/${id}/keywords`, { keywords: ['tea'] })).status, 403);
  assert.equal((await vic.get('/monitor/projects')).status, 200);
});

test('without Google the site check still works', async () => {
  await owner.ok('put', `/monitor/projects/${id}/settings`, { enabled: true, config: { external: false } });
  await quiet();
  const t = await owner.ok('get', `/monitor/projects/${id}/technical`);
  const found = t.items.map((i: any) => `${i.check} ${i.url.replace(site.origin, '')}`);
  for (const x of ['broken-internal /gone', 'redirect-chain /a', 'title-duplicate /bread-recipes', 'title-duplicate /bread-recipe-ideas']) assert.ok(found.includes(x), `${x} in ${found.join(', ')}`);
  assert.ok(t.items.find((i: any) => i.check === 'broken-internal').evidence.some((e: string) => e.includes('Linked from')));
  const o = await owner.ok('get', `/monitor/projects/${id}/overview`);
  assert.equal(o.metrics.find((m: any) => m.key === 'clicks').now, null, 'missing data stays missing');
  assert.equal(o.sources.find((s: any) => s.key === 'search').state, 'off');
  assert.ok(o.health.score !== null && o.health.missing.length === 1);
  assert.ok((await recs('new')).some((r) => r.rule === 'tech-broken-internal'));
});

test('a wrong service account is refused, a right one lists the properties', async () => {
  assert.equal((await owner.post('/google/service', { json: '{"type":"other"}' })).status, 400);
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const r = await owner.ok('post', '/google/service', { json: JSON.stringify({ type: 'service_account', client_email: 'robot@project.iam.gserviceaccount.com', private_key: key }) });
  assert.equal(r.state, 'connected');
  const p = await owner.ok('get', '/google/properties');
  assert.equal(p.search[0].id, 'sc-domain:dailycrumb.example');
  assert.equal(p.analytics[0].id, 'properties/111');
  const raw = readFileSync(join(dir, 'maprank.db')).toString('latin1');
  assert.equal(raw.includes('BEGIN PRIVATE KEY'), false, 'the key is not readable in the database');
});

test('search and visit data is stored, compared and labelled with its real days', async () => {
  await owner.ok('put', `/monitor/projects/${id}/settings`, { config: { gscProperty: 'sc-domain:dailycrumb.example', ga4Property: 'properties/111' } });
  await quiet();
  const o = await owner.ok('get', `/monitor/projects/${id}/overview?compare=28`);
  const m = Object.fromEntries(o.metrics.map((x: any) => [x.key, x]));
  assert.equal(m.clicks.now, 28 * (3 + 4 + 2));
  assert.equal(m.clicks.was, 28 * (10 + 4 + 2));
  assert.equal(m.clicks.day, day(3), 'the newest day is the one Google reported, not today');
  assert.equal(m.sessions.now, 26 * 40 + 2 * 50);
  assert.equal(m.sessions.day, day(2));
  assert.equal(m.conversions, undefined, 'key events are hidden until a person says they are measured well');
  assert.ok(Math.abs(m.position.now - (3 * 0 + (60 * 6 + 20 * 1.2 + 40 * 4.5 + 12 * 12 + 20 * 8 + 18 * 9 + 9 * 34 + 8 * 41) / 187)) < 1e-6, 'position is weighted by how often it was shown');
  const c = await owner.ok('get', `/monitor/projects/${id}/chart?days=90&by=week`);
  assert.ok(c.chart.points.some((p: any) => p.partial) || c.chart.points.length > 0);
  const mtd = await owner.ok('get', `/monitor/projects/${id}/overview?compare=mtd`);
  assert.equal(mtd.period.from.slice(8), '01');
  // running it again adds nothing twice
  const count = () => db((d) => (d.prepare('SELECT COUNT(*) n, SUM(clicks) c FROM search_daily').get() as any));
  const a = count();
  await runNow('search', 'traffic');
  assert.deepEqual(count(), a);
  assert.equal((await last('search')).status, 'skipped');
});

test('findings come from the data, carry evidence, and are not repeated', async () => {
  const open = await recs('new');
  const by = (rule: string) => open.find((r) => r.rule === rule);
  const drop = by('page-drop');
  assert.ok(drop, open.map((r) => r.rule).join(', '));
  assert.equal(drop.url, url('/sourdough-starter'));
  assert.equal(drop.previous, '280 clicks');
  assert.equal(drop.current, '84 clicks');
  assert.ok(drop.evidence.some((e: string) => e.includes('Average position: 3 to 6')));
  assert.ok(drop.maybe.length, 'guesses are kept apart from facts');
  assert.ok(by('low-ctr'), 'shown often, never clicked');
  assert.equal(by('cannibal').planItem, 'm1', 'linked to the combine list that is already there');
  const gap = open.find((r) => r.fp === 'gap:n2');
  assert.ok(gap.evidence.some((e: string) => e.includes('“proofing basket”')));
  assert.ok(by('new-topic').title.includes('rye flour shop'));
  assert.ok(by('vitals'), 'slow for real visitors');
  const n = db((d) => (d.prepare('SELECT COUNT(*) n FROM recommendations').get() as any).n);
  await runNow('analyse');
  assert.equal((await last('analyse')).detail, 'Nothing new since the last analysis');
  await runNow();
  assert.equal(db((d) => (d.prepare('SELECT COUNT(*) n FROM recommendations').get() as any).n), n, 'the same findings are updated, not added again');
});

test('the language model may explain but not invent', async () => {
  const all = await recs('new');
  const with_ = all.filter((r) => r.ai);
  assert.ok(with_.length > 0);
  assert.ok(with_[0].ai.explanation.includes(with_[0].evidence[0]));
  const asked = writer.asked.length;
  await runNow('analyse');
  assert.equal(writer.asked.length, asked, 'nothing new, so it is not asked again');
  writer.answer = (fs) => JSON.stringify({ summary: 'You will reach 98765 clicks.', findings: fs.map((f) => ({ id: f.id, explanation: 'This will rank first and bring 98765 clicks.', steps: ['Do it.'], check: [] })) });
  google.lines.push(steady('sourdough discard crackers', '/', 0, 30, 45));
  google.lag = 2; // one more day arrives
  await runNow('search');
  const made = (await recs('new')).find((r) => r.keyword === 'sourdough discard crackers');
  assert.ok(made, 'the new search is found');
  assert.equal(made.ai, null, 'an answer with a made-up number is thrown away');
  assert.equal((await owner.ok('get', `/monitor/projects/${id}/overview`)).analysis.summary?.includes('98765') ?? false, false);
});

let task = 0;
test('approve, assign, work, evidence, review: each step by the right person', async () => {
  const broken = (await recs('new')).find((r) => r.rule === 'tech-broken-internal');
  assert.equal((await ed.post('/monitor/recommendations/act', { ids: [broken.id], action: 'approve' })).status, 403);
  assert.equal((await ed.post('/monitor/tasks', { recId: broken.id })).status, 403, 'not before it is approved');
  assert.equal((await owner.ok('post', '/monitor/recommendations/act', { ids: [broken.id], action: 'approve' })).changed, 1);
  assert.equal((await owner.post('/monitor/tasks', { recId: broken.id, assigneeId: people.viewer })).status, 400);
  assert.equal((await ed.post('/monitor/tasks', { recId: broken.id, assigneeId: people.owner })).status, 403);
  task = (await owner.ok('post', '/monitor/tasks', { recId: broken.id, assigneeId: people.editor, due: '2030-01-15', priority: 'urgent', instructions: 'Remove the old link.' })).id;
  assert.equal((await owner.post('/monitor/tasks', { recId: broken.id })).status, 409, 'one task for one finding');

  assert.equal((await ed.ok('get', '/monitor/state')).badges.tasks, 1);
  await owner.ok('post', `/monitor/tasks/${task}/opened`);
  assert.equal((await ed.ok('get', '/monitor/state')).badges.tasks, 1, 'someone else looking does not clear it');
  await ed.ok('post', `/monitor/tasks/${task}/opened`);
  assert.equal((await ed.ok('get', '/monitor/state')).badges.tasks, 0);

  const move = (c: Client, action: string, note = '') => c.post(`/monitor/tasks/${task}/move`, { action, note });
  assert.equal((await move(vic, 'start')).status, 403);
  assert.equal((await move(ed, 'accept')).status, 409, 'nothing to review yet');
  assert.equal((await move(ed, 'start')).status, 200);
  const d = await ed.ok('get', `/monitor/tasks/${task}`);
  assert.equal(d.status, 'in_progress');
  await ed.ok('post', `/monitor/tasks/${task}/items`, { id: d.checklist[0].id, done: true });
  assert.ok((await ed.ok('get', `/monitor/tasks/${task}`)).progress > 0);
  assert.equal((await ed.patch(`/monitor/tasks/${task}`, { due: '2031-01-01' })).status, 403);
  await ed.ok('post', `/monitor/tasks/${task}/log`, { body: 'Which page should it point to?' });

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  assert.equal((await ed.post(`/monitor/tasks/${task}/log`, { file: { name: 'page.html', data: Buffer.from('<script>').toString('base64') } })).status, 400);
  assert.equal((await ed.post(`/monitor/tasks/${task}/log`, { file: { name: 'fake.png', data: Buffer.from('<script>').toString('base64') } })).status, 400);
  await ed.ok('post', `/monitor/tasks/${task}/log`, { body: 'After', file: { name: 'after.png', data: png.toString('base64') } });
  const file = (await ed.ok('get', `/monitor/tasks/${task}`)).log.find((l: any) => l.file);
  const got = await owner.get(`/monitor/tasks/${task}/files/${file.id}`);
  assert.deepEqual(got.raw, png);
  assert.match(got.headers.get('content-disposition')!, /^attachment/);
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');

  assert.equal((await move(ed, 'submit')).status, 400, 'finishing needs a note');
  assert.equal((await move(ed, 'submit', 'The link is gone.')).status, 200);
  assert.equal((await move(ed, 'accept')).status, 403, 'the worker does not review');
  assert.equal((await owner.ok('get', '/monitor/state')).badges.tasks, 1);
  assert.equal((await move(owner, 'reject')).status, 400, 'sending back needs a reason');
  assert.equal((await move(owner, 'reject', 'It is still on the home page.')).status, 200);
  assert.equal((await ed.ok('get', '/monitor/state')).badges.tasks, 1);
  assert.equal((await move(ed, 'submit', 'Now it is really gone.')).status, 200);
});

test('accepted work is checked on the real site, and a wrong claim is noticed', async () => {
  const r = await owner.ok('post', `/monitor/tasks/${task}/move`, { action: 'accept' });
  assert.equal(r.recheck, true);
  await quiet();
  let t = await owner.ok('get', `/monitor/tasks/${task}`);
  assert.equal(t.status, 'completed');
  assert.equal(t.verified, 'still', 'the link is still broken on the site');
  assert.equal(t.results.state, 'wait', 'traffic is judged separately, and only later');
  const back = (await recs('new')).find((x) => x.rule === 'tech-broken-internal');
  assert.ok(back, 'the finding is open again');

  // now it is really fixed
  site.pages['/'].links = site.pages['/'].links!.filter(([to]) => to !== '/gone');
  const again = (await owner.ok('post', '/monitor/tasks', { recId: back.id })).id;
  assert.equal((await owner.ok('post', `/monitor/tasks/${again}/move`, { action: 'start' })).ok, true);
  await owner.ok('post', `/monitor/tasks/${again}/move`, { action: 'submit', note: 'Removed.' });
  await owner.ok('post', `/monitor/tasks/${again}/move`, { action: 'accept' });
  await quiet();
  t = await owner.ok('get', `/monitor/tasks/${again}`);
  assert.equal(t.verified, 'confirmed');
  assert.ok(t.log.some((l: any) => l.body.includes('own work')), 'reviewing your own work is written down');
  const solved = (await owner.ok('get', `/monitor/projects/${id}/technical?tab=resolved`)).items.find((i: any) => i.check === 'broken-internal');
  assert.ok(solved.resolvedAt);
  // and it breaks again
  site.pages['/'].links!.push(['/gone', 'old article']);
  await runNow('site');
  const issue = (await owner.ok('get', `/monitor/projects/${id}/technical?tab=back`)).items[0];
  assert.equal(issue.check, 'broken-internal');
  assert.equal(issue.timesBack, 1);
  assert.equal(db((d) => (d.prepare(`SELECT COUNT(*) n FROM issues WHERE check_key = 'broken-internal'`).get() as any).n), 1, 'one row for one problem');
});

test('decisions last: dismissed and snoozed findings do not come back by themselves', async () => {
  const list = await recs('new');
  const [a, b] = [list.find((r) => r.rule === 'new-topic'), list.find((r) => r.rule === 'low-ctr')];
  await owner.ok('post', '/monitor/recommendations/act', { ids: [a.id], action: 'irrelevant', reason: 'We do not sell flour' });
  assert.equal((await owner.post('/monitor/recommendations/act', { ids: [b.id], action: 'snooze', until: '2020-01-01' })).status, 400);
  await owner.ok('post', '/monitor/recommendations/act', { ids: [b.id], action: 'snooze', until: '2035-01-01' });
  await owner.ok('patch', `/monitor/recommendations/${list.find((r) => r.rule === 'page-drop').id}`, { title: 'Win back the starter guide' });
  google.lag = 1;
  await runNow('search');
  const now = await recs('new');
  assert.equal(now.some((r) => r.id === a.id || r.id === b.id), false);
  assert.ok(now.some((r) => r.title === 'Win back the starter guide' && r.edited), 'an edited title survives new data');
  db((d) => d.prepare('UPDATE recommendations SET snooze_until = ? WHERE id = ?').run('2020-01-01', b.id));
  await runNow('analyse');
  assert.ok((await recs('new')).some((r) => r.id === b.id), 'it is back when the day comes');
});

test('the plan is followed on the site and never changed in silence', async () => {
  assert.equal((await ed.post(`/monitor/projects/${id}/plan/approve`)).status, 403);
  assert.equal((await owner.ok('post', `/monitor/projects/${id}/plan/approve`, { note: 'First plan' })).version, 1);
  const gap = (await recs('new')).find((r) => r.fp === 'gap:n2');
  const t = (await owner.ok('post', '/monitor/tasks', { recId: gap.id })).id;
  assert.equal((await owner.post('/monitor/tasks', { projectId: id, title: 'Same page', planKind: 'topic', planItem: 'n2' })).status, 409, 'planned work is not planned twice');
  site.pages['/proofing-basket'] = { title: 'Proofing basket', h1: 'Proofing basket', ...crumb };
  site.pages['/oven-guide'].links = [['/proofing-basket', 'proofing basket'], ['/sourdough-starter', 'sourdough starter']];
  await runNow('site');
  let p = await owner.ok('get', `/monitor/projects/${id}/plan?tab=planned`);
  const row = p.items.find((r: any) => r.id === 'n2');
  assert.deepEqual(row.steps, { live: true, details: true, linked: true, indexable: true, seen: false });
  assert.equal(row.url, url('/proofing-basket'));
  assert.equal(p.progress.parts.find((x: any) => x.key === 'pages').done, 1);
  assert.equal(p.progress.parts.find((x: any) => x.key === 'links').done, 1, 'the planned link was found on the site');
  for (const [action, note] of [['start', ''], ['submit', 'Published.'], ['accept', '']]) await owner.ok('post', `/monitor/tasks/${t}/move`, { action, note });
  await quiet();
  assert.equal((await owner.ok('get', `/monitor/tasks/${t}`)).verified, 'confirmed');
  const topic = (await owner.ok('get', `/projects/${id}/topics?tab=done`)).items;
  assert.ok(topic.some((n: any) => n.id === 'n2'), 'the topical map shows it as done');
  // a new analysis of the map only proposes
  db((d) => {
    const r = d.prepare(`SELECT json FROM results WHERE project_id = ? AND kind = 'map'`).get(id) as { json: string };
    const nodes = JSON.parse(r.json);
    nodes.push({ ...nodes[2], id: 'n9', code: 'A9', title: 'Dough scraper', primaryKeyword: 'dough scraper', slug: '/dough-scraper' });
    d.prepare(`UPDATE results SET json = ? WHERE project_id = ? AND kind = 'map'`).run(JSON.stringify(nodes), id);
  });
  await stop();
  await start();
  p = await owner.ok('get', `/monitor/projects/${id}/plan?tab=all`);
  assert.equal(p.approved.version, 1);
  assert.equal(p.items.some((r: any) => r.id === 'n9'), false);
  assert.equal(p.proposed.added[0].title, 'Dough scraper');
  assert.equal((await owner.ok('post', `/monitor/projects/${id}/plan/approve`, { note: '' })).version, 2);
  p = await owner.ok('get', `/monitor/projects/${id}/plan?tab=all`);
  assert.ok(p.items.some((r: any) => r.id === 'n9'));
  assert.equal(p.versions.length, 2);
});

test('rank checks respect the spending limit and are never paid twice', async () => {
  assert.equal((await ed.ok('post', `/monitor/projects/${id}/keywords`, { keywords: 'Sourdough starter\noven guide\nproofing basket\noven guide' })).added, 3);
  await runNow('ranks');
  let j = await last('ranks');
  assert.equal(j.status, 'failed');
  assert.match(j.error, /monthly limit of \$0\.00/);
  assert.equal(ranks.ordered.length, 0);
  await owner.ok('put', `/monitor/projects/${id}/settings`, { config: { rankLimit: 1 } });
  ranks.ready = false;
  await owner.ok('post', `/monitor/projects/${id}/run`, { kinds: ['ranks'] });
  await until('the order', async () => ranks.ordered.length === 3 && (await last('ranks')).status === 'waiting');
  assert.deepEqual((await owner.ok('post', `/monitor/projects/${id}/run`, { kinds: ['ranks'] })).already, ['ranks']);
  await stop(); // the computer is switched off while the checks are in the queue
  await start();
  ranks.ready = true;
  await quiet();
  j = await last('ranks');
  assert.equal(j.status, 'done');
  assert.equal(ranks.ordered.length, 3);
  assert.ok(Math.abs(j.cost - 0.0072) < 1e-9);
  const k = await owner.ok('get', `/monitor/projects/${id}/keywords?sort=keyword`);
  const row = (kw: string) => k.items.find((x: any) => x.keyword === kw);
  assert.equal(row('sourdough starter').position, 4);
  assert.equal(row('proofing basket').position, null);
  assert.equal(row('proofing basket').move, null, 'one check is not a movement');
  assert.ok(row('sourdough starter').gsc.position !== 4, 'the Search Console average is kept apart');
  assert.equal(k.rivals.domains[0].domain, 'rival1.example');
  // a fall the day after
  db((d) => d.prepare('UPDATE rank_checks SET date = ?').run('2026-01-01'));
  ranks.places['sourdough starter'] = 15;
  ranks.places['proofing basket'] = 9;
  await runNow('ranks');
  const s = (await owner.ok('get', `/monitor/projects/${id}/keywords`)).tabs;
  assert.equal(s.drops, 1);
  assert.equal(s.top10, 1);
  assert.ok((await recs('new')).some((r) => r.rule === 'rank-drop' && r.current === 'position 15'));
});

test('broken connections: retry, one alert, old data kept', async () => {
  const stored = () => db((d) => (d.prepare('SELECT COUNT(*) n FROM search_daily').get() as any).n);
  const n = stored();
  google.fail = { status: 503, message: 'Backend Error' };
  google.failOn = 'searchAnalytics';
  await runNow('search');
  let j = await last('search');
  assert.equal(j.status, 'failed');
  assert.equal(j.attempts, 4, 'one try and three more');
  await runNow('search');
  const alerts = async (type: string) => (await owner.ok('get', `/monitor/alerts?type=${type}`)).total;
  assert.equal(await alerts('failed'), 2, 'one for the rank limit before, one for this row of failures');
  google.fail = { status: 403, message: 'User does not have sufficient permission for site' };
  await runNow('search');
  j = await last('search');
  assert.equal(j.attempts, 1, 'a missing permission is not tried again');
  assert.match(j.error, /no access/);
  google.fail = null;
  google.expired = true;
  await stop(); // forgets the token that still works
  await start();
  await runNow('search');
  assert.match((await last('search')).error, /expired or was removed/);
  assert.equal((await owner.ok('get', '/monitor/settings')).google.state, 'broken');
  const o = await owner.ok('get', `/monitor/projects/${id}/overview`);
  assert.equal(o.sources.find((s: any) => s.key === 'search').state, 'failed');
  assert.equal(stored(), n);
  assert.ok(o.metrics[0].now > 0, 'the last good numbers stay, with their own date');
  google.expired = false;
  await runNow('search');
  assert.equal((await owner.ok('get', '/monitor/settings')).google.state, 'connected');
});

test('a site that is down or half read does not look like a fixed site', async () => {
  const open = async () => (await owner.ok('get', `/monitor/projects/${id}/technical?tab=open`)).total;
  const before_ = await open();
  site.broken = 500;
  await runNow('site');
  assert.equal(await open(), before_);
  assert.equal((await last('site')).status, 'failed');
  site.broken = 0;
  await runNow('site');
  assert.equal(await open(), before_);
});

test('the clock makes each run once a day, and reports and email follow', async () => {
  db((d) => d.exec(`DELETE FROM monitor_jobs`));
  await owner.ok('post', `/monitor/tasks/${task}/move`, { action: 'reopen' });
  await owner.ok('patch', `/monitor/tasks/${task}`, { due: '2020-01-01' });
  const mails = inbox.length;
  await owner.ok('put', `/monitor/projects/${id}/settings`, { config: { reports: { daily: true }, email: 'daily' } });
  await owner.ok('put', '/monitor/settings', { hour: 0 });
  await until('the daily report', async () => (await owner.ok('get', `/monitor/reports?type=daily`)).total > 0);
  await quiet();
  const kinds = () => db((d) => d.prepare(`SELECT kind, COUNT(*) n FROM monitor_jobs WHERE run_key NOT LIKE 'after%' GROUP BY kind`).all() as { kind: string; n: number }[]);
  await new Promise((r) => setTimeout(r, 400));
  for (const k of kinds()) assert.equal(k.n, 1, k.kind);
  assert.ok(['search', 'traffic', 'vitals', 'site', 'analyse', 'report'].every((k) => kinds().some((x) => x.kind === k)));
  assert.equal((await owner.ok('get', '/monitor/alerts?type=overdue')).total, 1);
  const mail = await until('the email', async () => inbox.slice(mails).find((m) => m.includes('To: owner@example.test') && m.includes('new alert')));
  assert.ok(mail.includes('Overdue'));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(inbox.slice(mails).filter((m) => m.includes('To: owner@example.test')).length, 1, 'one email, not one per tick');
  await owner.ok('put', '/monitor/settings', { hour: 23 });
});

test('alerts belong to each person', async () => {
  const n = (await owner.ok('get', '/monitor/state')).badges.alerts;
  assert.ok(n > 0);
  const first = (await owner.ok('get', '/monitor/alerts')).items[0];
  await owner.ok('post', '/monitor/alerts/opened', { ids: [first.id] });
  assert.equal((await owner.ok('get', '/monitor/state')).badges.alerts, n - 1);
  const his = (await ed.ok('get', '/monitor/alerts')).items;
  assert.equal(his.some((a: any) => a.type === 'approval'), false, 'only administrators are asked to decide');
  assert.ok(his.some((a: any) => a.type === 'assigned'));
  await owner.ok('post', '/monitor/alerts/bulk', { ids: [first.id], action: 'archive' });
  assert.equal((await owner.ok('get', '/monitor/alerts?tab=archived')).total, 1);
});

test('reports hold the chosen sections, stay as they were, and export as PDF', async () => {
  const types = Object.keys((await owner.ok('get', '/monitor/reports')).types);
  assert.equal(types.length, 9);
  for (const type of types) {
    const r = await ed.ok('post', '/monitor/reports', { projectId: id, type });
    const pdf = await ed.get(`/monitor/reports/${r.id}/pdf`);
    assert.equal(pdf.status, 200, type);
    assert.equal(pdf.raw.subarray(0, 5).toString(), '%PDF-');
  }
  const one = (await owner.ok('post', '/monitor/reports', { projectId: id, type: 'weekly', sections: ['organic', 'done'], from: day(20), to: day(10) })).id;
  const r = await owner.ok('get', `/monitor/reports/${one}`);
  assert.deepEqual(r.report.sections.map((s: any) => s.key), ['organic', 'done']);
  assert.deepEqual([r.from, r.to], [day(20), day(10)]);
  assert.match(r.report.sections[0].source, /Google Search Console/);
  assert.equal((await owner.post('/monitor/reports', { projectId: id, type: 'weekly', from: day(1), to: day(9) })).status, 400);
  assert.equal((await ed.post('/monitor/reports/bulk', { ids: [one], action: 'delete' })).status, 403);
});

test('the timeline and the activity log tell what happened, and by whom', async () => {
  const all: any[] = [];
  for (let p = 1; ; p++) {
    const r = await owner.ok('get', `/monitor/timeline?project=${id}&page=${p}`);
    all.push(...r.items);
    if (p >= r.pages) break;
  }
  for (const t of ['data', 'traffic', 'ranks', 'crawl', 'issue-new', 'issue-resolved', 'opportunity', 'recommendation', 'task', 'plan', 'report', 'settings', 'failed']) assert.ok(all.some((e) => e.type === t), t);
  assert.ok(all.find((e) => e.title.startsWith('Task completed')).byPerson);
  assert.equal(all.find((e) => e.type === 'crawl').byPerson, false, 'the clock is not a person');
  const mine = await owner.ok('get', `/monitor/timeline?project=${id}&member=${people.editor}&about=task`);
  assert.ok(mine.items.length && mine.items.every((e: any) => e.user === 'Eddie Editor' && e.taskId));
  const log = await owner.ok('get', '/log/activity?tab=monitoring');
  assert.ok(log.total > 5);
  assert.equal(log.items.some((x: any) => /opened/.test(x.action)), false);
});

test('no secret ever leaves the server', async () => {
  const texts = await Promise.all(['/monitor/settings', '/monitor/state', `/monitor/projects/${id}/settings`, `/monitor/projects/${id}/overview`, '/monitor/jobs', '/google/properties', '/log/activity', '/log/activity?tab=monitoring', '/health'].map(async (p) => (await owner.get(p)).raw.toString()));
  for (const s of ['PRIVATE KEY', 'test-access-token', 'test-refresh-token', 'secret-rank-password', 'secret-api-key', 'secret-model-key']) assert.equal(texts.some((t) => t.includes(s)), false, s);
});

test('exports, old features and clean removal', async () => {
  for (const k of ['keywords', 'pages', 'issues', 'recommendations', 'tasks']) {
    const r = await vic.get(`/monitor/export/${k}?project=${id}`);
    assert.equal(r.status, 200, k);
    assert.ok(r.raw.toString().split('\r\n').length > 1, k);
  }
  for (const p of ['map', 'topics', 'links', 'merges', 'pages', 'queues', 'stats']) assert.equal((await owner.get(`/projects/${id}/${p}`)).status, 200, p);
  await owner.ok('put', `/monitor/projects/${id}/settings`, { enabled: false });
  assert.equal((await owner.post(`/monitor/projects/${id}/run`)).status, 400);
  await owner.ok('post', '/projects/bulk', { ids: [id], action: 'delete' });
  const left = db((d) => ['monitor_jobs', 'search_daily', 'recommendations', 'tasks', 'task_log', 'events', 'alerts', 'alert_users', 'issues', 'reports', 'tracked_keywords', 'rank_checks'].map((t) => (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n));
  assert.deepEqual(left, left.map(() => 0));
});
