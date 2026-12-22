// The keyword research from end to end on a made-up towing business: what gets in, what stays out, and what is advised.
// The data provider is a small stand-in, so nothing is bought. Every number in here is invented.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { Excluded, MapNode, PageRecord, Place, Summary } from '../src/types.ts';
import { listen } from './stand-ins.ts';

const PORT = 4397;
const ORIGIN = 'http://localhost:3297';
const dir = mkdtempSync(join(tmpdir(), 'maprank-accuracy-'));
const models = resolve('data/models');
// with the model on disk the real thing is tested, without it the plain-wording fallback has to pass the same tests
if (process.env.EMBED_MODEL !== 'off' && existsSync(models)) symlinkSync(models, join(dir, 'models'), 'junction');
else process.env.EMBED_MODEL = 'off';

const SITE = 'https://harbour-towing.example';
const ADELAIDE: Place = { code: 1000422, name: 'Adelaide', region: 'South Australia', country: 'AU', type: 'city' };

// ── A stand-in for the data provider ──────────────────────────────────────────
type Kw = [kw: string, volume: number | null, intent?: string];
const WORDS: Kw[] = [
  ['tow truck', 14800, 'transactional'], ['tow truck near me', 9900, 'transactional'], ['tow truck adelaide', 720, 'transactional'], ['towing service', 2400, 'transactional'], ['towing service near me', 1900, 'transactional'], ['towing near me', 5400, 'transactional'], ['cheap towing near me', 320, 'transactional'], ['24 hour towing near me', 390, 'transactional'], ['closest tow truck near me', 170, 'transactional'], ['tow truck near me now', 90, 'transactional'],
  ['tow truck cost', 480, 'commercial'], ['towing prices', 390, 'commercial'], ['how much does a tow truck cost', 260, 'informational'], ['towing prices adelaide', 40, 'commercial'],
  ['accident towing', 320, 'transactional'], ['accident towing adelaide', 70, 'transactional'], ['tilt tray towing', 590, 'transactional'], ['tilt tray tow truck', 480, 'transactional'],
  ['caravan towing', 480, 'commercial'], ['caravan towing service', 260, 'transactional'], ['caravan towing adelaide', 30, 'transactional'], ['caravan transport adelaide', 50, 'transactional'],
  ['tow a car without keys', 110, 'informational'], ['can you tow a car without keys', 90, 'informational'], ['towing without insurance', 50, 'informational'], ['can i get a tow without insurance', 40, 'informational'],
  // none of these belong to a towing company in Adelaide
  ['tow truck sydney', 1300, 'transactional'], ['tow truck darwin', 390, 'transactional'], ['towing parramatta', 210, 'transactional'], ['tow truck houston', 880, 'transactional'], ['towing service london', 260, 'transactional'],
  ['tow truck for sale', 1300, 'transactional'], ['tow truck driver jobs', 170, 'transactional'], ['tow truck licence', 210, 'informational'], ['tow truck toy', 590, 'transactional'], ['lego tow truck', 480, 'transactional'], ['tow truck games', 260, 'informational'], ['racv tow truck', 210, 'navigational'], ['tow truck colouring pages', 110, 'informational'],
  ['speedy sams towing', 210, 'navigational'],
];
let balance = 5;
const asked: { path: string; body: any }[] = [];
const paid = () => asked.filter((a) => !/locations|user_data/.test(a.path)).length;
const provider = createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const path = req.url!.replace(/^\/v3/, '');
  const body = raw ? JSON.parse(raw)[0] : null;
  asked.push({ path, body });
  const item = ([keyword, v, intent]: Kw) => ({ keyword, keyword_info: { search_volume: v, cpc: 2.5, last_updated_time: '2026-11-20 00:00:00 +00:00' }, keyword_properties: { keyword_difficulty: 22 }, search_intent_info: { main_intent: intent ?? 'informational' }, serp_info: { serp_item_types: ['organic', 'local_pack'] } });
  let result: unknown[] = [];
  let cost = 0.012;
  if (path.startsWith('/appendix')) [result, cost] = [[{ money: { balance } }], 0];
  else if (path.includes('google_ads/locations')) {
    const states = ['South Australia', 'New South Wales', 'Victoria', 'Queensland', 'Northern Territory'].map((name, i) => ({ location_code: 20030 + i, location_name: `${name},Australia`, location_code_parent: 2036, location_type: 'State' }));
    const towns = ['Adelaide,South Australia', 'Glenelg,South Australia', 'Salisbury,South Australia', 'Orange,New South Wales', 'Sydney,New South Wales', 'Parramatta,New South Wales', 'Melbourne,Victoria', 'Darwin,Northern Territory'].map((name, i) => ({ location_code: 1000422 + i, location_name: `${name},Australia`, location_code_parent: 0, location_type: 'City' }));
    [result, cost] = [[...states, ...towns], 0];
  }
  else if (path.includes('search_volume')) [result, cost] = [(body.keywords as string[]).map((keyword) => ({ keyword, search_volume: /adelaide/.test(keyword) ? 20 : 90 })), 0.09];
  else if (path.includes('keyword_suggestions') || path.includes('related_keywords')) {
    const rows = body.offset ? [] : WORDS.slice(0, body.limit);
    result = [{ items: path.includes('related') ? rows.map((w) => ({ keyword_data: item(w) })) : rows.map(item), total_count: rows.length }];
    cost = 0.012 + rows.length * 0.00012;
  } else if (path.includes('ranked_keywords')) result = [{ items: [['caravan towing', 34, '/accident-towing'], ['tilt tray towing', 7, '/tilt-tray-towing']].map(([keyword, rank_group, to]) => ({ keyword_data: item(WORDS.find((w) => w[0] === keyword)!), ranked_serp_element: { serp_item: { type: 'organic', rank_group, url: SITE + to } } })), total_count: 2 }];
  else if (path.includes('serp_competitors')) result = [{ items: [['yellowpages.com.au', 30], ['speedysamstowing.example', 12], ['harbour-towing.example', 9], ['facebook.com', 20]].map(([domain, n]) => ({ domain, avg_position: 4, etv: 100, keywords_count: n })) }];
  else if (path.includes('/serp/')) [result, cost] = [[{ items: Array.from({ length: 10 }, (_, i) => ({ type: 'organic', rank_group: i + 1, domain: `site${i}.example`, url: `https://site${i}.example/${/caravan/.test(body.keyword) ? 'caravan' : 'tow'}`, title: 'A result' })) }], 0.002];
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status_code: 20000, status_message: 'Ok.', cost, tasks: [{ status_code: 20000, status_message: 'Ok.', result }] }));
});

// ── The website ───────────────────────────────────────────────────────────────
const page = (path: string, title: string, h1: string, h2: string[], text: string, links: [string, string][] = []): PageRecord => ({
  url: SITE + path, title: `${title} | Harbour Towing`, metaDescription: title, h1, h2, canonical: null, noindex: false, wordCount: text.split(' ').length, text, depth: path === '/' ? 0 : 1,
  links: links.map(([to, anchor]) => ({ to: SITE + to, anchor, area: 'content' as const })),
});
const PAGES: PageRecord[] = [
  page('/', 'Tow Truck Adelaide, Day and Night', 'Tow truck service in Adelaide', ['Why drivers call us', 'What we tow'], 'Harbour Towing is a tow truck service in Adelaide. We tow cars, utes and vans after a breakdown or an accident. Call us for a quote, day or night. Our tow truck drivers know the streets of Adelaide well and arrive as fast as traffic allows.', [['/tilt-tray-towing', 'tilt tray towing'], ['/accident-towing', 'accident towing'], ['/towing-prices', 'towing prices'], ['/service-areas', 'areas we serve']]),
  page('/tilt-tray-towing', 'Tilt Tray Towing Adelaide', 'Tilt tray towing', ['When a tilt tray is the right choice', 'What fits on the tray'], 'A tilt tray tow truck carries the whole car on its bed. Low cars, new cars and cars with damaged wheels travel safely on a tilt tray. We use tilt tray towing for most jobs in Adelaide.', [['/', 'tow truck Adelaide']]),
  page('/accident-towing', 'Accident Towing Adelaide', 'Accident towing after a crash', ['What to do first', 'Where we take the car'], 'After an accident we tow your car to a repairer or to your home. Accident towing is available all night in Adelaide. Take photos before the tow truck moves the car.', [['/', 'tow truck Adelaide']]),
  page('/towing-prices', 'Towing Prices Adelaide', 'What does towing cost in Adelaide?', ['Price by distance', 'What makes a tow cost more'], 'A tow truck in Adelaide costs from 120 dollars for short trips. The price depends on the distance, the time of day and the car. We tell you the price before we come.', [['/', 'tow truck Adelaide']]),
  page('/prepare-your-car', 'How to Prepare Your Car for Towing', 'How to prepare your car for towing', ['Can you tow a car without keys?', 'Can I get a tow without insurance?'], 'Take your things out of the car before the tow truck arrives. Yes, we can tow a car without keys, because the tilt tray lifts the whole car. Yes, you can get a tow without insurance. You pay the price we agree on and no policy is needed.', [['/', 'tow truck Adelaide']]),
  page('/service-areas', 'Areas We Serve', 'Where our tow trucks work', ['Suburbs near Adelaide'], 'We work in Adelaide, Glenelg, Salisbury and Elizabeth. Call to ask about other suburbs.', [['/service-areas/glenelg', 'tow truck Glenelg'], ['/service-areas/salisbury', 'tow truck Salisbury']]),
  page('/service-areas/glenelg', 'Tow Truck Glenelg', 'Tow truck in Glenelg', [], 'Our tow truck in Glenelg waits near Jetty Road. Cars stuck at the beach are a common job for us in summer.'),
  page('/service-areas/salisbury', 'Tow Truck Salisbury', 'Tow truck in Salisbury', [], 'We tow cars in Salisbury and near the railway station. Most tows from Salisbury go to repairers on the north side.'),
  page('/contact', 'Contact', 'Contact us', [], 'Call or write to us.'),
];

let store: typeof import('../src/db.ts').store;
let map: MapNode[] = [];
let excluded: Excluded[] = [];
let summary: Summary;
let id = '';
const settings = { maxPages: 100, market: 'au', budget: 'lean' as const, autocomplete: false, centralEntity: 'tow truck', keywordLimit: 400, competitorLimit: 5, areas: [ADELAIDE], serpChecks: 2 };
const topicFor = (kw: string) => map.find((n) => n.keywords.some((k) => k.kw === kw));
const reasonFor = (kw: string) => excluded.find((x) => x.kw === kw)?.why;

let api: ChildProcess;
let cookie = '';
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  const text = await res.text();
  return { status: res.status, text, body: text.startsWith('{') ? (JSON.parse(text) as any) : null };
};

before(async () => {
  const url = `http://127.0.0.1:${await listen(provider)}/v3`;
  Object.assign(process.env, { DATA_DIR: dir, DATAFORSEO_URL: url, DATAFORSEO_LOGIN: 'test', DATAFORSEO_PASSWORD: 'test' });
  ({ store } = await import('../src/db.ts'));
  const { runPipeline } = await import('../src/engine/pipeline.ts');
  id = store.createProject({ id: 'harbour1', name: 'Harbour Towing', mode: 'existing', domain: SITE, seed: '', description: 'A towing company in Adelaide.', settings }).id;
  store.savePages(id, PAGES);
  const r = await runPipeline(store.getProject(id)!, { recrawl: false, signal: new AbortController().signal, emit() {} });
  store.markFinished(id, r.cost);
  map = store.getResult<MapNode[]>(id, 'map')!;
  excluded = store.getResult<Excluded[]>(id, 'excluded')!;
  summary = store.getResult<Summary>(id, 'summary')!;

  api = spawn(process.execPath, ['src/server.ts'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PORT: String(PORT), WEB_ORIGIN: ORIGIN, SKIP_WARMUP: '1', SMTP_PORT: '1' } });
  for (let i = 0; i < 150; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/auth/state`).then((x) => x.ok, () => false)) break;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert.equal((await call('POST', '/auth/setup', { name: 'Olive Owner', email: 'olive@example.test', password: 'first-Passphrase-1' })).status, 200);
});
after(async () => {
  const gone = new Promise((r) => api.once('exit', r));
  api.kill();
  await gone;
  provider.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* the database is still open in this process, and the folder is a temporary one */
  }
});

// ── The eight situations the research has to get right ─────────────────────────
test('A: a business in Adelaide gets no topics about other cities or countries', () => {
  for (const kw of ['tow truck sydney', 'tow truck darwin', 'towing parramatta']) assert.equal(reasonFor(kw), 'elsewhere', kw);
  for (const kw of ['tow truck houston', 'towing service london']) assert.equal(reasonFor(kw), 'abroad', kw);
  for (const n of map) for (const k of n.keywords) assert.doesNotMatch(k.kw, /sydney|darwin|parramatta|houston|london/);
  assert.ok(topicFor('tow truck adelaide'), 'its own city stays');
});

test('B: a question the site already answers is not suggested again', () => {
  for (const kw of ['tow a car without keys', 'towing without insurance']) {
    const n = topicFor(kw)!;
    assert.ok(n, kw);
    assert.equal(n.advice!.gap, 'covered', `${kw}: ${n.advice!.reason}`);
    assert.equal(n.advice!.target, `${SITE}/prepare-your-car`);
  }
  assert.ok(!map.some((n) => n.advice?.action === 'add-faq' && /key|insurance/.test(n.primaryKeyword)));
});

test('C: price searches go to the page about prices', () => {
  for (const kw of ['tow truck cost', 'towing prices', 'how much does a tow truck cost']) {
    const n = topicFor(kw)!;
    assert.equal(n.advice?.target ?? n.matchedUrl, `${SITE}/towing-prices`, kw);
    assert.notEqual(n.advice?.action, 'new-page');
  }
});

test('D: “near me” searches are one need, not a pile of pages', () => {
  const near = map.filter((n) => /near me|closest/.test(n.primaryKeyword) && n.level !== 'root');
  assert.ok(near.every((n) => n.advice!.action !== 'new-page'), near.map((n) => n.title).join());
  assert.ok(map[0].keywords.some((k) => k.kw === 'tow truck near me'), 'they belong to the home page');
});

test('E: wordings with the same meaning become one suggestion', async () => {
  const { gist } = await import('../src/engine/text.ts');
  const open = map.filter((n) => n.level !== 'root' && n.advice && !['none', 'links'].includes(n.advice.action));
  const keys = open.map((n) => gist(n.primaryKeyword).sort().join(' '));
  assert.equal(new Set(keys).size, keys.length, keys.join(' | '));
  assert.equal(topicFor('can you tow a car without keys')!.id, topicFor('tow a car without keys')!.id);
  for (const n of open) assert.equal(new Set(n.advice!.missing).size, n.advice!.missing.length);
});

test('F: a town number and a country number are never mixed', () => {
  const n = topicFor('caravan towing')!;
  assert.equal(n.volume, 480, 'the country number');
  assert.equal(n.local, 90, 'the Adelaide number');
  const places = summary.quality!.volumes.map((v) => [v.name, v.type]);
  assert.deepEqual(places, [['Australia', 'country'], ['Adelaide', 'city']]);
  assert.match(n.advice!.evidence.find((e) => e.label === 'Searches a month')!.seen, /90 in Adelaide/);
  // several wordings of one need are not added up
  assert.equal(map[0].volume, 14800);
});

test('G: directories are not called direct competitors', () => {
  const rivals = store.getResult<{ domain: string; kind: string }[]>(id, 'rivals')!;
  assert.equal(rivals.find((r) => r.domain === 'yellowpages.com.au')!.kind, 'directory');
  assert.equal(rivals.find((r) => r.domain === 'facebook.com')!.kind, 'directory');
  assert.ok(!rivals.some((r) => r.domain === 'harbour-towing.example'), 'your own site is not on the list');
  assert.ok(!rivals.some((r) => r.kind === 'direct'), 'nothing is called direct without having seen its home page');
});

test('H: something the site really misses is found, with evidence', () => {
  const n = topicFor('caravan towing')!;
  assert.equal(n.advice!.gap, 'gap', n.advice!.reason);
  assert.equal(n.advice!.action, 'new-page', n.advice!.reason);
  assert.ok(n.advice!.evidence.length >= 3);
  assert.equal(n.serp?.shared, 0, 'Google shows other results for it');
  assert.equal(n.advice!.confidence, 'high');
  // the site never says it tows caravans, so a person confirms the service first
  assert.match(n.advice!.review!, /caravan.*Check that you offer it/);
});

// ── Relevance, limits and money ───────────────────────────────────────────────
test('a page Google lists far down for something else is not the page for it', () => {
  const van = topicFor('caravan towing')!;
  assert.equal(van.keywords.find((k) => k.kw === 'caravan towing')!.rankPos, 34, 'the position is still shown');
  assert.notEqual(van.advice!.target, `${SITE}/accident-towing`);
  assert.equal(van.advice!.action, 'new-page');
  assert.equal(topicFor('tilt tray towing')!.matchedUrl, `${SITE}/tilt-tray-towing`, 'a page about it that ranks is its page');
});

test('the price page stays the price page, whatever its heading says', async () => {
  const { rolesOf, PRICE } = await import('../src/engine/business.ts');
  const page = (path: string, title: string, h1 = title) => ({ url: `https://yard.example${path}`, title, h1 }) as never;
  const roles = rolesOf([page('/prices', 'Scrap Prices Today', 'Scrap Prices Today: Per Kg Guide'), page('/how-much-is-copper-worth', 'How Much Is Copper Worth?'), page('/copper-price', 'Copper Price')], new Map(), 'https://yard.example/', new Map());
  assert.deepEqual([...roles.values()], ['pricing', 'article', 'pricing']);
  for (const q of ['what is scrap going for right now', 'how much is copper worth', 'copper price per kg']) assert.ok(PRICE.test(q), q);
  for (const q of ['is it worth stripping wire', 'towing for beginners']) assert.ok(!PRICE.test(q), q);
});

test('text is only added to a page that is about it, and a title is changed for its main topic only', () => {
  const titleOf = new Map<string, string[]>();
  for (const n of map) {
    const a = n.advice;
    if (!a || n.level === 'root' || n.place) continue;
    if (['add-section', 'add-faq'].includes(a.action) && !a.target) assert.ok(a.review || a.confidence === 'low', `${n.title}: without a page the person has to choose`);
    if (a.action === 'title-meta') titleOf.set(a.target!, [...(titleOf.get(a.target!) ?? []), n.title]);
  }
  for (const [url, topics] of titleOf) assert.ok(topics.length <= 2, `${url} is asked to change its title for ${topics.join(', ')}`);
});

test('one look at Google settles the doubt, and the advice says so', async () => {
  const { applySerp } = await import('../src/engine/serpcheck.ts');
  const idea = () => ({ ...structuredClone(topicFor('caravan towing')!), advice: { gap: 'gap', action: 'new-page', reason: '', confidence: 'medium', target: null, targetTitle: null, evidence: [], missing: [], review: 'Only the word “caravan” sets it apart from “Car Towing”. Check the live Google results first.' } }) as MapNode;
  const near = { ...structuredClone(topicFor('tilt tray towing')!), title: 'Tilt Tray Towing' } as MapNode;
  const seen = (shared: number) => ({ at: 1, place: 'Adelaide', keyword: 'caravan towing', shared, against: near.title, own: null, top: [{ position: 1, domain: 'a.example', url: 'https://a.example/', title: 'A' }] }) as never;
  const same = idea(), apart = idea(), lost = idea();
  applySerp(same, seen(8), () => 'Tilt tray', [near]);
  assert.deepEqual([same.advice!.action, same.advice!.target, same.advice!.review], ['add-section', near.matchedUrl, null]);
  applySerp(apart, seen(0), () => null, [near]);
  assert.deepEqual([apart.advice!.action, apart.advice!.confidence, apart.advice!.review], ['new-page', 'high', null]);
  applySerp(lost, seen(8), () => null, []);
  assert.ok(lost.advice!.review?.includes('has no page yet'));
});

test('jobs, toys, sales, licences and company names stay out, each with a reason', () => {
  const want: Record<string, string> = { 'tow truck for sale': 'equipment', 'tow truck driver jobs': 'jobs', 'tow truck licence': 'paperwork', 'tow truck toy': 'entertainment', 'lego tow truck': 'entertainment', 'tow truck games': 'entertainment', 'racv tow truck': 'platform', 'speedy sams towing': 'brand' };
  for (const [kw, why] of Object.entries(want)) assert.equal(reasonFor(kw), why, kw);
  assert.ok(excluded.every((x) => x.reason.length > 10));
  const q = summary.quality!;
  assert.equal(q.original - q.validated, excluded.length);
  assert.equal(Object.values(q.excluded).reduce((a, b) => a + b, 0), excluded.length);
  assert.ok(q.checks.every((c) => c.ok), q.checks.filter((c) => !c.ok).map((c) => c.note).join());
});

test('places: small towns, states, ordinary words and foreign names', async () => {
  const { gazetteer } = await import('../src/engine/places.ts');
  const g = await gazetteer('AU', [ADELAIDE], new Set(['glenelg']), false);
  const cls = (kw: string) => g.find(kw).cls;
  assert.equal(cls('tow truck adelaide'), 'target');
  assert.equal(cls('towing sa'), 'target');
  assert.equal(cls('tow truck glenelg'), 'served');
  assert.equal(cls('tow truck melbourne cbd prices'), 'elsewhere');
  assert.equal(cls('tow truck auckland'), 'abroad');
  assert.equal(cls('orange tow truck'), 'none');
  assert.equal(cls('tow truck in orange'), 'elsewhere');
  assert.equal(cls('gold price'), 'none');
});

test('what a business says it does not do is understood', async () => {
  const { refusals } = await import('../src/engine/business.ts');
  assert.deepEqual(refusals('We buy scrap. We do not do any pickups.'), ['pickups']);
  assert.deepEqual(refusals("They don't offer roadside repairs and only work in Adelaide"), ['roadside repairs']);
  const { makeJudge } = await import('../src/engine/relevance.ts');
  const { gazetteer } = await import('../src/engine/places.ts');
  const judge = makeJudge({
    known: { business: { kind: 'service', services: [], notServices: ['pickups'], areas: [], areasFrom: null, served: [], geoMode: 'country' }, places: await gazetteer('AU', [], new Set(), true) },
    context: { centralEntity: 'scrap metal', sourceContext: '', siteType: 'Local business', centralIntent: '', brand: '', topTerms: [], seeds: [], notes: [] }, settings: { maxPages: 10, market: 'au', budget: 'free', autocomplete: false },
    pages: [], roles: new Map(), titles: new Map(), brandTokens: new Set(), rivals: [], kept: new Set(), rejected: new Set(['scrap metal bin']),
  });
  const why = (kw: string) => judge.words({ kw, sources: [], volume: 100, kd: null, cpc: null, intent: 'commercial', weight: 1 }).why;
  assert.equal(why('scrap metal pick up'), 'not-offered');
  assert.equal(why('scrap metal collection'), 'not-offered');
  assert.equal(why('scrap metal bin'), 'rejected');
  assert.equal(why('scrap metal prices'), '');
});

test('a second run from saved keywords buys nothing', async () => {
  const { runPipeline } = await import('../src/engine/pipeline.ts');
  const before = paid();
  const r = await runPipeline(store.getProject(id)!, { recrawl: false, reuse: true, signal: new AbortController().signal, emit() {} });
  assert.equal(r.cost, 0);
  assert.equal(paid(), before);
  assert.equal(r.parts.rivals, 'skipped');
  const again = store.getResult<MapNode[]>(id, 'map')!;
  assert.deepEqual(again.map((n) => n.id).sort(), map.map((n) => n.id).sort());
  assert.equal(again.find((n) => n.id === topicFor('caravan towing')!.id)!.serp?.shared, 0, 'the paid look at Google is kept');
});

test('a cancelled run keeps what was already paid for', async () => {
  const { runPipeline } = await import('../src/engine/pipeline.ts');
  const p = store.createProject({ id: 'harbour2', name: 'Second', mode: 'existing', domain: SITE, seed: '', description: '', settings: { ...settings, serpChecks: 0 } });
  store.savePages(p.id, PAGES);
  const stop = new AbortController();
  await assert.rejects(runPipeline(p, { recrawl: false, signal: stop.signal, emit: (e) => e.step === 'relevance' && stop.abort() }));
  assert.ok(store.getResult<{ rows: unknown[] }>(p.id, 'research')!.rows.length > 20);
  const n = paid();
  await runPipeline(p, { recrawl: false, reuse: true, signal: new AbortController().signal, emit() {} });
  assert.equal(paid(), n);
  store.deleteProject(p.id);
});

// ── The same through the server ───────────────────────────────────────────────
test('prices are shown first, limits are explained, and big jobs ask once more', async () => {
  const e = (await call('POST', '/estimate', { mode: 'existing', settings })).body;
  assert.ok(e.total > 0 && e.lines.length >= 4 && e.enough);
  assert.equal(e.asked.keywords, 400);
  assert.equal((await call('POST', '/estimate', { projectId: id, reuse: true })).body.total, 0);
  const over = await call('POST', '/estimate', { mode: 'existing', settings: { ...settings, competitorLimit: 5000 } });
  assert.equal(over.status, 400);
  assert.match(over.body.error, /up to 400 competitors/);
  const big = await call('POST', '/projects', { mode: 'new', seed: 'tow truck', settings: { ...settings, keywordLimit: 5000 } });
  assert.equal(big.status, 409);
  assert.equal(big.body.confirm, true);
  balance = 0.1;
  await new Promise((r) => setTimeout(r, 10));
  const { estimate, readSettings } = await import('../src/settings.ts');
  const poor = estimate(readSettings({ ...settings, keywordLimit: 5000 }), 'existing', { reuse: false, recrawl: true, balance: 0.25, month: 0 });
  assert.equal(poor.enough, false);
  assert.ok(poor.fits!.keywords < 5000 && poor.fits!.total <= 0.25);
  balance = 5;
});

test('settings keep what was typed and an emptied field really is empty', async () => {
  const set = (s: unknown) => call('PATCH', `/projects/${id}`, { settings: s });
  const a = (await set({ notServices: ['pickups'], minVolume: 20, exclude: 'cheap, free' })).body.settings;
  assert.deepEqual([a.notServices, a.minVolume, a.exclude, a.keywordLimit], [['pickups'], 20, ['cheap', 'free'], 400]);
  const b = (await set({ notServices: [], minVolume: null, exclude: [] })).body.settings;
  assert.deepEqual([b.notServices, 'minVolume' in b, b.areas[0].name], [[], false, 'Adelaide']);
  assert.equal((await set({ minKd: 60, maxKd: 20 })).status, 400);
});

test('keyword list: tabs, filters, and putting one back', async () => {
  const all = (await call('GET', `/projects/${id}/keywords`)).body;
  assert.equal(all.checked, true);
  assert.deepEqual(all.places, { wide: 'Australia', local: 'Adelaide' });
  const row = (await call('GET', `/projects/${id}/keywords?q=tow+truck+cost`)).body.items.find((k: any) => k.kw === 'tow truck cost');
  assert.equal(row.topic.page, `${SITE}/towing-prices`);
  assert.deepEqual(row.features, ['organic', 'local_pack'].filter((f) => row.features.includes(f)));
  const out = (await call('GET', `/projects/${id}/keywords?tab=excluded&why=elsewhere`)).body;
  assert.equal(out.total, 3);
  const band = async (b: string) => (await call('GET', `/projects/${id}/keywords?tab=map&kd=${b}`)).body.total;
  assert.equal((await band('21-40')) + (await band('unknown')), all.tabs.map, 'a missing difficulty is not counted as easy');
  await call('POST', `/projects/${id}/state`, { kind: 'keyword', ids: ['tow truck darwin'], state: 'done' });
  await call('POST', `/projects/${id}/state`, { kind: 'keyword', ids: ['tilt tray towing'], state: 'dismissed' });
  const now = (await call('GET', `/projects/${id}/keywords?tab=excluded`)).body;
  assert.equal(now.waiting, 2);
  assert.ok(now.items.some((k: any) => k.kw === 'tilt tray towing' && k.why === 'rejected'));
  await call('POST', `/projects/${id}/state`, { kind: 'keyword', ids: ['tow truck darwin', 'tilt tray towing'], state: 'open' });
  assert.equal((await call('GET', `/projects/${id}/keywords`)).body.waiting, 0);
});

test('decisions: approve, edit, move, cover, merge, reject, and take back', async () => {
  const get = async (nodeId: string) => (await call('GET', `/projects/${id}/topics/${nodeId}`)).body?.node;
  const decide = (ids: string[], action: string, data?: unknown, note?: string) => call('POST', `/projects/${id}/decisions`, { ids, action, data, note });
  const van = topicFor('caravan towing')!.id;
  const keys = topicFor('tow a car without keys')!.id;
  assert.equal((await decide([van], 'edit', { title: 'Caravan towing in Adelaide' })).status, 200);
  assert.equal((await get(van)).title, 'Caravan towing in Adelaide');
  assert.equal((await decide([van], 'reassign', { target: 'https://elsewhere.example/' })).status, 400);
  await decide([van], 'reassign', { target: `${SITE}/tilt-tray-towing` }, 'We carry them on the tray');
  const moved = await get(van);
  assert.deepEqual([moved.matchedUrl, moved.needs, moved.decision.user], [`${SITE}/tilt-tray-towing`, 'improve', 'Olive Owner']);
  await decide([van], 'covered');
  assert.equal((await get(van)).needs, 'none');
  await decide([van], 'undo');
  assert.deepEqual([(await get(van)).advice.action, (await get(van)).decision], ['new-page', undefined]);
  if (map.find((n) => n.id === keys)!.level === 'cluster') {
    const into = map.find((n) => n.id !== keys && n.level === 'pillar')!.id;
    await decide([keys], 'merge', { into });
    assert.equal(await get(keys), undefined);
    assert.ok((await get(into)).keywords.some((k: any) => k.kw === 'tow a car without keys'));
    await decide([keys], 'undo');
    assert.ok(await get(keys));
  }
  await decide([van], 'reject', undefined, 'Not our work');
  assert.equal((await get(van)).state, 'dismissed');
  await decide([van], 'undo');
  assert.equal((await get(van)).state, 'open');
  const log = (await call('GET', '/log/activity')).body.items.map((x: any) => x.action);
  assert.ok(log.includes('rejected') && log.includes('took back a decision on'));
});

test('action plan: honest counts, and an export with every section', async () => {
  const plan = (await call('GET', `/projects/${id}/plan?section=excluded`)).body;
  const t = plan.totals;
  assert.equal(t.original, t.validated + t.review + t.excluded);
  assert.equal(t.excluded, plan.reasons.reduce((s: number, r: any) => s + r.count, 0));
  assert.equal(plan.sections.find((s: any) => s.id === 'opportunities').count, t.newPages);
  assert.ok(plan.items.every((x: any) => x.reason));
  const csv = (await call('GET', `/projects/${id}/export/plan`)).text;
  for (const s of ['New pages', 'Left out', 'Totals', 'Searches a month, Australia', 'Searches a month, Adelaide']) assert.ok(csv.includes(s), s);
  for (const kind of ['keywords', 'excluded', 'competitors', 'audit']) assert.equal((await call('GET', `/projects/${id}/export/${kind}`)).status, 200, kind);
});

test('competitors: add by hand, replace, leave out, and say when there are fewer', async () => {
  const r = (await call('POST', `/projects/${id}/rivals/find`, { count: 20 })).body;
  assert.deepEqual([r.asked, r.found], [20, 3]);
  assert.match(r.note, /shows 3 sites/);
  assert.equal((await call('POST', `/projects/${id}/rivals`, { domain: 'harbour-towing.example' })).status, 400);
  assert.equal((await call('POST', `/projects/${id}/rivals`, { domain: 'northside-tow.example', replaces: 'facebook.com' })).status, 200);
  const list = (await call('GET', `/projects/${id}/rivals`)).body;
  assert.ok(list.items.some((x: any) => x.domain === 'northside-tow.example' && x.from === 'you'));
  assert.equal(list.tabs.excluded, 1);
  await call('POST', `/projects/${id}/state`, { kind: 'rival', ids: ['speedysamstowing.example'], state: 'starred' });
  assert.equal((await call('GET', `/projects/${id}/rivals`)).body.items[0].domain, 'speedysamstowing.example');
});

test('map audit: finds what is wrong and says nothing about what it cannot see', async () => {
  const a = (await call('GET', `/projects/${id}/audit`)).body;
  const of = (x: string) => a.checks.find((c: any) => c.id === x);
  assert.ok(a.score > 0 && a.score <= 100);
  assert.equal(of('home').state, 'pass');
  assert.equal(of('orphans').state === 'pass', false, 'the how-to page has no links to it');
  assert.ok(of('orphans').items.some((i: any) => i.url === `${SITE}/prepare-your-car`));
  assert.ok(a.checks.filter((c: any) => c.state === 'warn' || c.state === 'fail').every((c: any) => c.fix));
  const { auditMap } = await import('../src/engine/mapaudit.ts');
  const fresh = auditMap({ project: store.getProject(id)!, summary, nodes: map, pages: [], summaries: [], merges: [], roles: {} });
  assert.equal(fresh.checks.find((c) => c.id === 'home')!.state, 'skip');
});

test('viewers can look, but not decide or spend', async () => {
  const { db } = await import('../src/db.ts');
  const be = (role: string) => db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, 'olive@example.test');
  be('viewer');
  try {
    assert.equal((await call('GET', `/projects/${id}/plan`)).status, 200);
    assert.equal((await call('POST', '/estimate', { projectId: id })).status, 200, 'asking for a price changes nothing');
    assert.equal((await call('POST', `/projects/${id}/decisions`, { ids: [map[1].id], action: 'approve' })).status, 403);
    assert.equal((await call('POST', `/projects/${id}/rivals/find`, { count: 5 })).status, 403);
    assert.equal((await call('POST', '/detect', { domain: 'harbour-towing.example' })).status, 403);
  } finally {
    be('owner');
  }
});

test('dashboard: only work that was really ticked off is counted, per week', async () => {
  const before = (await call('GET', '/dashboard?tz=-630')).body;
  const site = before.projects.find((p: any) => p.id === id);
  assert.equal(site.now.covered + site.now.weak + site.now.gap, before.projects.length === 1 ? (await call('GET', `/projects/${id}/topics?tab=all`)).body.tabs.all : 0);
  assert.equal(before.weeks.length, 12);
  const open = (await call('GET', `/projects/${id}/links`)).body.items[0];
  await call('POST', `/projects/${id}/state`, { kind: 'link', ids: [open.id], state: 'done' });
  const now = (await call('GET', '/dashboard?tz=-630')).body;
  assert.equal(now.weeks.at(-1).link, before.weeks.at(-1).link + 1);
  assert.equal(now.done.now, before.done.now + 1);
  assert.deepEqual(now.google, [], 'a site without Search Console has no line, not a line at zero');
  assert.ok(now.people[0].name === 'Olive Owner' && now.people[0].changes > 0);
  const one = (await call('GET', `/projects/${id}/progress`)).body;
  assert.equal(one.weeks.at(-1).link, now.weeks.at(-1).link);
});

test('reading a site to fill in the form: says what is wrong with an address', async () => {
  assert.equal((await call('POST', '/detect', { domain: 'not an address' })).status, 400);
  const gone = await call('POST', '/detect', { domain: 'nobody.invalid' });
  assert.equal(gone.status, 422);
  assert.match(gone.body.error, /could not be read/);
});

test('every size of research carries its own price', async () => {
  const e = (await call('POST', '/estimate', { mode: 'existing', settings: { budget: 'lean', market: 'au', keywordLimit: 500 } })).body;
  assert.equal(e.levels.standard, e.total);
  assert.ok(e.levels.quick < e.levels.standard && e.levels.standard < e.levels.enterprise);
});
