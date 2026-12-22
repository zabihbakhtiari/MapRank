import type { FastifyInstance } from 'fastify';
import { LEVELS, MAX, estimateFor, estimateLines } from './config.ts';
import { store } from './db.ts';
import { ACTION_LABELS, CONFIDENCE_LABELS, GAP_LABELS } from './engine/decide.ts';
import { countBy, mostSearched } from './engine/map.ts';
import { knowBusiness, rolesOf, type Role } from './engine/business.ts';
import { crawlSite } from './engine/crawl.ts';
import { dfs, dfsConfigured } from './engine/dataforseo.ts';
import { auditMap } from './engine/mapaudit.ts';
import { marketOf, isoOf, searchPlaces } from './engine/places.ts';
import { EXCLUDE_LABELS } from './engine/relevance.ts';
import { RIVAL_LABELS, classifyRivals, type Seen } from './engine/rivals.ts';
import { checkOnGoogle } from './engine/serpcheck.ts';
import { NEAR_ME } from './engine/text.ts';
import { understandSite } from './engine/understand.ts';
import { VIEWER, notFound, paged, sendCsv, withState, type Cell, type Query } from './lists.ts';
import { estimate, limitProblem, readSettings } from './settings.ts';
import { GENERAL, Refused, credit, hostOf, needCredit, ownHost, refuse, sameSite, siteFixes } from './tools.ts';
import { DECIDED, mapOf, mapStamp, mergedInto, saveSerp, volumePlaces, type DecisionKind, type LiveNode } from './topics.ts';
import { MARKETS, type Action, type Excluded, type Fit, type Intent, type ItemState, type LinkSuggestion, type MapNode, type MergeSuggestion, type PageSummary, type Project, type ProjectSettings, type RivalRow, type Summary } from './types.ts';

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};

/** Stops an order that cannot be paid, and asks once more before an unusually big one. */
export async function orderProblem(settings: ProjectSettings, mode: Project['mode'], o: { reuse: boolean; recrawl: boolean; confirm: boolean }): Promise<{ code: number; body: Record<string, unknown> } | null> {
  const e = estimate(settings, mode, { reuse: o.reuse, recrawl: o.recrawl, balance: await credit(), month: store.spentSince(monthStart()) });
  if (!e.enough && dfsConfigured()) return { code: 402, body: { error: `This research costs about $${e.total.toFixed(2)} and the DataForSEO balance is $${e.balance!.toFixed(2)}. ${e.fits ? `The most it can pay for is ${e.fits.keywords.toLocaleString('en-US')} keywords, about $${e.fits.total.toFixed(2)}.` : 'Choose the free research or top up first.'}`, estimate: e } };
  if (e.big.length && !o.confirm) return { code: 409, body: { error: `This is a big job. ${e.big.join(' ')} Confirm it to start.`, confirm: true, estimate: e } };
  return null;
}

// ── Keywords ──────────────────────────────────────────────────────────────────
export const BANDS: [string, number, number][] = [['0-10', 0, 10], ['11-20', 11, 20], ['21-40', 21, 40], ['41-60', 41, 60], ['61-80', 61, 80], ['81-100', 81, 100]];
const bandOf = (kd: number | null) => (kd === null ? 'unknown' : BANDS.find(([, lo, hi]) => kd >= lo && kd <= hi)?.[0] ?? 'unknown');
const QUESTION = /^(?:how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/;

export interface KeywordRow {
  id: string;
  kw: string;
  volume: number | null;
  local: number | null;
  /** Every place the volume was looked up in. */
  at: Record<number, number | null> | null;
  kd: number | null;
  cpc: number | null;
  intent: Intent;
  fit: Fit | null;
  note: string;
  topic: { id: string; code: string; title: string; page: string | null; action: Action | null; reason: string; confidence: string | null; targeted: 'yes' | 'partly' | 'no' } | null;
  rankPos: number | null;
  rankUrl: string | null;
  features: string[];
  rival: { domain: string; position: number; url: string } | null;
  updated: string | null;
  why: string | null;
  tab: 'map' | 'review' | 'excluded';
  /** Changed by a person, and not on the map until the next update. */
  waiting: boolean;
  state: ItemState;
}
type Stored = { kw: string; volume: number | null; at?: Record<number, number | null>; kd: number | null; cpc?: number | null; intent: Intent; fit?: Fit; note?: string; node?: string | null; rankUrl?: string; rankPos?: number; features?: string[]; rival?: KeywordRow['rival']; updated?: string };

export function keywordRows(projectId: string): KeywordRow[] {
  const nodes = mapOf(projectId);
  const on = new Map<string, LiveNode>();
  for (const n of nodes) for (const k of n.keywords) on.set(k.kw, n);
  const list: Stored[] = store.getResult<Stored[]>(projectId, 'keywords') ?? nodes.flatMap((n) => n.keywords.map((k) => ({ ...k, node: n.id })));
  const excluded = store.getResult<Excluded[]>(projectId, 'excluded') ?? [];
  const states = store.getStates(projectId, 'keyword');
  const topicOf = (kw: string): KeywordRow['topic'] => {
    const n = on.get(kw);
    if (!n) return null;
    const page = n.advice?.target ?? n.matchedUrl;
    return { id: n.id, code: n.code, title: n.title, page, action: n.advice?.action ?? null, reason: n.advice?.reason ?? '', confidence: n.advice?.confidence ?? null, targeted: !page ? 'no' : n.status === 'covered' ? 'yes' : 'partly' };
  };
  const blank = { cpc: null, features: [], rival: null, updated: null, rankPos: null, rankUrl: null, at: null };
  const rows: KeywordRow[] = list.map((k) => {
    const state = states.get(k.kw) ?? 'open';
    const out = state === 'dismissed' || state === 'deleted';
    return {
      id: k.kw, kw: k.kw, volume: k.volume, local: k.at ? (Object.values(k.at)[0] ?? null) : null, at: k.at ?? null, kd: k.kd, cpc: k.cpc ?? null, intent: k.intent, fit: k.fit ?? null, note: out ? 'You rejected this keyword. It leaves the map at the next update.' : (k.note ?? ''),
      topic: topicOf(k.kw), rankPos: k.rankPos ?? null, rankUrl: k.rankUrl ?? null, features: k.features ?? [], rival: k.rival ?? null, updated: k.updated ?? null, why: out ? 'rejected' : null,
      tab: out ? 'excluded' : k.fit === 'potential' && state !== 'done' ? 'review' : 'map', waiting: out, state,
    };
  });
  for (const x of excluded) {
    const state = states.get(x.kw) ?? 'open';
    const back = state === 'done';
    rows.push({ ...blank, id: x.kw, kw: x.kw, volume: x.volume, local: x.local ?? null, kd: x.kd, intent: x.intent, fit: 'irrelevant', note: back ? 'You put this back. It joins the map at the next update.' : x.reason, topic: null, why: back ? null : x.why, tab: back ? 'map' : 'excluded', waiting: back, state });
  }
  return rows;
}

const KINDS: Record<string, (k: KeywordRow) => boolean> = {
  question: (k) => QUESTION.test(k.kw),
  long: (k) => k.kw.split(' ').length >= 4,
  near: (k) => NEAR_ME.test(k.kw),
  ranking: (k) => k.rankPos !== null,
  rival: (k) => k.rival !== null,
  measured: (k) => k.volume !== null || k.local !== null,
};

function filterKeywords(rows: KeywordRow[], q: Query): KeywordRow[] {
  let items = rows;
  const by = countBy(rows);
  if (q.intent) items = items.filter((k) => k.intent === q.intent);
  if (q.kd) items = items.filter((k) => bandOf(k.kd) === q.kd);
  if (q.why) items = items.filter((k) => k.why === q.why);
  if (q.kind && Object.hasOwn(KINDS, q.kind)) items = items.filter(KINDS[q.kind]);
  if (q.min) items = items.filter((k) => (by.of(k) ?? -1) >= Number(q.min));
  const needle = (q.q ?? '').trim().toLowerCase();
  if (needle) items = items.filter((k) => k.kw.includes(needle) || (k.topic?.title.toLowerCase().includes(needle) ?? false));
  const most = mostSearched(rows);
  return [...items].sort((a, b) => (q.sort === 'kd' ? (a.kd ?? 101) - (b.kd ?? 101) || most(a, b) : q.sort === 'name' ? a.kw.localeCompare(b.kw) : q.sort === 'position' ? (a.rankPos ?? 999) - (b.rankPos ?? 999) : most(a, b) || Number(b.waiting) - Number(a.waiting)));
}

// ── Competitors ───────────────────────────────────────────────────────────────
type RivalView = RivalRow & { id: string; state: ItemState };
/** Lists bought with the earlier competitor tool are still good, they only say less about each site. */
function olderRivals(projectId: string): RivalRow[] {
  const last = store.runs(projectId, 'competitors')[0];
  const data = last && (store.getRun(projectId, last.id)?.data as { rows: { domain: string; keywords: number; position: number | null; traffic: number }[] } | undefined);
  const own = ownHost(store.getProject(projectId)!);
  return (data?.rows ?? []).filter((r) => !sameSite(r.domain, own)).map((r) => {
    const general = GENERAL.test(r.domain);
    return { domain: r.domain, kind: general ? 'directory' : 'search', why: general ? 'A directory, marketplace or social site.' : 'Shows up for the same searches. Its home page was not read yet.', keywords: r.keywords, position: r.position, traffic: r.traffic, seen: null, from: 'search', found: last.createdAt };
  });
}

function rivalRows(projectId: string): RivalView[] {
  const states = store.getStates(projectId, 'rival');
  return (store.getResult<RivalRow[]>(projectId, 'rivals') ?? olderRivals(projectId)).map((r) => ({ ...r, id: r.domain, state: states.get(r.domain) ?? 'open' })).filter((r) => r.state !== 'deleted');
}

async function businessOf(p: Project) {
  const summary = store.getResult<Summary>(p.id, 'summary');
  if (!summary) throw new Refused('Analyse the project first. Competitors are found through the keywords on your map.');
  // maps from before the quality checks have no business record yet
  const business = summary.business ?? (await knowBusiness(p, summary.context, p.mode === 'existing' ? store.loadPages(p.id) : [], new Map(Object.entries(store.getResult<Record<string, Role>>(p.id, 'roles') ?? {})), new Map())).business;
  return { business, central: summary.context.centralEntity };
}

async function findRivals(p: Project, want: number) {
  const n = Math.min(MAX.competitors, Math.max(5, Math.round(want) || 10));
  if (want > MAX.competitors) throw new Refused(`One search can return up to ${MAX.competitors} competitors.`);
  const price = 0.012 + (n + 1) * 0.00012;
  await needCredit(price);
  const { business, central } = await businessOf(p);
  const nodes = mapOf(p.id).filter((x) => x.level !== 'root' && x.needs !== 'check').sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  const ask = [...new Set([mapOf(p.id)[0]?.primaryKeyword, ...nodes.map((x) => x.primaryKeyword)].filter(Boolean))].slice(0, 200);
  if (ask.length < 3) throw new Refused('The map has too few topics to find competitors with.');
  const own = ownHost(p);
  const { rows, cost } = await dfs.rivals(ask, MARKETS[p.settings.market] ?? MARKETS.us, n + 1);
  const theirs = (rows as Seen[]).filter((r) => r.domain && !sameSite(r.domain, own)).slice(0, n);
  const fresh = await classifyRivals(theirs, business, central, ask.length, { looks: Math.min(n, 60) });
  const listed = new Set(fresh.map((r) => r.domain));
  const states = store.getStates(p.id, 'rival');
  const kept = (store.getResult<RivalRow[]>(p.id, 'rivals') ?? olderRivals(p.id)).filter((r) => !listed.has(r.domain) && (r.from === 'you' || states.has(r.domain)));
  store.putResults(p.id, { rivals: [...fresh, ...kept] });
  store.addRun(p.id, { tool: 'rivals', query: `${ask.length} main keywords`, summary: `${theirs.length} of ${n} found`, cost, data: { asked: n, found: theirs.length } });
  return { cost, asked: n, found: theirs.length, note: theirs.length < n ? `You asked for ${n}. Google shows ${theirs.length} sites for your keywords, so that is the whole list.` : null };
}

// ── Action plan ───────────────────────────────────────────────────────────────
export const SECTIONS = {
  opportunities: { label: 'New pages', about: 'Needs no page answers yet. Each one passed the checks for fit, demand and overlap.' },
  improvements: { label: 'Improve pages', about: 'Pages you already have that can do more. This always comes before writing something new.' },
  technical: { label: 'Page fixes', about: 'Titles, headings, descriptions and other details found while reading the site.' },
  links: { label: 'Internal links', about: 'Links to add between your own pages.' },
  merges: { label: 'Combine pages', about: 'Pages that overlap. Read both before you change anything.' },
  review: { label: 'Needs your decision', about: 'The evidence is thin or unclear. Approve it, change it or reject it.' },
  excluded: { label: 'Left out', about: 'Keywords that do not belong to the business, each with a reason. Put one back if it is wrong.' },
} as const;
export type Section = keyof typeof SECTIONS;

export interface PlanItem {
  id: string;
  kind: 'topic' | 'fix' | 'link' | 'merge' | 'keyword';
  title: string;
  code: string | null;
  nodeId: string | null;
  action: string;
  page: string | null;
  pageTitle: string | null;
  reason: string;
  confidence: string | null;
  keyword: string | null;
  volume: number | null;
  local: number | null;
  kd: number | null;
  intent: string | null;
  priority: number;
  evidence: { label: string; seen: string; basis: string; url?: string }[];
  review: string | null;
  decision: LiveNode['decision'] | null;
  extra: string[];
}

const fromTopic = (n: LiveNode): PlanItem => ({
  id: n.id, kind: 'topic', title: n.title, code: n.code, nodeId: n.id, action: n.advice ? ACTION_LABELS[n.advice.action] : n.status === 'gap' ? 'Create a new page' : 'Improve the existing page', page: n.advice?.target ?? n.matchedUrl, pageTitle: n.advice?.targetTitle ?? null,
  reason: n.advice?.reason ?? '', confidence: n.advice?.confidence ?? null, keyword: n.primaryKeyword, volume: n.volume, local: n.local ?? null, kd: n.kd, intent: n.intent, priority: n.priority, evidence: n.advice?.evidence ?? [], review: n.advice?.review ?? null, decision: n.decision ?? null,
  extra: [...(n.advice?.missing ?? []), ...(n.advice?.faq ? [n.advice.faq.question, ...n.advice.faq.outline] : [])],
});
const none = { code: null, nodeId: null, confidence: null, keyword: null, volume: null, local: null, kd: null, intent: null, priority: 0, evidence: [], review: null, decision: null, extra: [] };

export function actionPlan(projectId: string) {
  const topics = withState(projectId, 'topic', mapOf(projectId).filter((n) => n.level !== 'root')).live.filter((n) => n.state === 'open').sort((a, b) => b.priority - a.priority);
  const words = keywordRows(projectId);
  const links = withState(projectId, 'link', store.getResult<LinkSuggestion[]>(projectId, 'links') ?? []).live.filter((l) => l.state === 'open');
  const merges = withState(projectId, 'merge', store.getResult<MergeSuggestion[]>(projectId, 'merges') ?? []).live.filter((m) => m.state === 'open');
  const fixes = store.getResult(projectId, 'pages') ? siteFixes(projectId).live.filter((f) => f.state === 'open') : [];
  const items: Record<Section, PlanItem[]> = {
    opportunities: topics.filter((n) => n.needs === 'write').map(fromTopic),
    improvements: topics.filter((n) => n.needs === 'improve').map(fromTopic),
    technical: fixes.map((f) => ({ ...none, id: f.id, kind: 'fix', title: f.title, code: f.nodeCode, nodeId: f.nodeId, action: 'Fix on the page', page: f.url, pageTitle: f.pageTitle, reason: f.detail, confidence: 'high', extra: f.copy ? [f.copy] : [] })),
    links: links.map((l) => ({ ...none, id: l.id, kind: 'link', title: `${l.fromTitle} to ${l.toTitle}`, code: l.toCode, action: ACTION_LABELS.links, page: l.from, pageTitle: l.fromTitle, reason: l.reason, extra: [`Link to ${l.to}`, `Link text: ${l.anchor}`, ...(l.snippet ? [`Place it here: ${l.snippet}`] : [])] })),
    merges: merges.map((m) => ({ ...none, id: m.id, kind: 'merge', title: m.keepTitle, action: m.action === 'merge' ? ACTION_LABELS.merge : m.action === 'differentiate' ? 'Make the pages clearly different' : 'Expand it or fold it into another page', page: m.keepUrl, pageTitle: m.keepTitle, reason: m.reason, confidence: 'medium', review: 'Read the pages first. Only you can decide about redirects.', extra: [...m.pages.map((p) => p.url), ...m.steps] })),
    review: topics.filter((n) => n.needs === 'check').map(fromTopic),
    excluded: words.filter((k) => k.tab === 'excluded').map((k) => ({ ...none, id: k.kw, kind: 'keyword', title: k.kw, action: EXCLUDE_LABELS[k.why ?? ''] ?? 'Left out', page: null, pageTitle: null, reason: k.note, keyword: k.kw, volume: k.volume, local: k.local, kd: k.kd, intent: k.intent })),
  };
  const reasons: Record<string, number> = {};
  for (const k of words) if (k.tab === 'excluded' && k.why) reasons[k.why] = (reasons[k.why] ?? 0) + 1;
  const acts = [...items.opportunities, ...items.improvements];
  const has = (label: string) => acts.filter((x) => x.action === label).length;
  return {
    items,
    counts: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.length])) as Record<Section, number>,
    totals: {
      original: words.length,
      validated: words.filter((k) => k.tab === 'map').length,
      review: words.filter((k) => k.tab === 'review').length,
      excluded: words.filter((k) => k.tab === 'excluded').length,
      waiting: words.filter((k) => k.waiting).length,
      gaps: topics.filter((n) => n.advice?.gap === 'gap').length,
      newPages: items.opportunities.length,
      improvements: items.improvements.length,
      faqs: has(ACTION_LABELS['add-faq']),
      sections: has(ACTION_LABELS['add-section']),
      titles: has(ACTION_LABELS['title-meta']),
      covered: topics.filter((n) => n.needs === 'none').length,
      topicsToReview: items.review.length,
    },
    reasons: Object.entries(reasons).map(([key, count]) => ({ key, label: EXCLUDE_LABELS[key] ?? key, count })).sort((a, b) => b.count - a.count),
  };
}

// ── Map audit ─────────────────────────────────────────────────────────────────
const audits = new Map<string, { stamp: string; audit: ReturnType<typeof auditMap> }>();
export function mapAuditOf(p: Project) {
  const summary = store.getResult<Summary>(p.id, 'summary');
  const nodes = mapOf(p.id);
  if (!summary || !nodes.length) return null;
  const states = store.getStates(p.id, 'topic');
  const stamp = `${mapStamp(p.id)}:${p.updatedAt}:${[...states.values()].filter((s) => s === 'dismissed' || s === 'deleted').length}:${Math.floor(Date.now() / 86_400_000)}`;
  const had = audits.get(p.id);
  if (had?.stamp === stamp) return had.audit;
  const audit = auditMap({
    project: p, summary, nodes: nodes.filter((n) => !['dismissed', 'deleted'].includes(states.get(n.id) ?? 'open')), pages: p.mode === 'existing' ? store.loadPages(p.id) : [], summaries: store.getResult<PageSummary[]>(p.id, 'pages') ?? [],
    merges: store.getResult<MergeSuggestion[]>(p.id, 'merges') ?? [], roles: store.getResult<Record<string, Role>>(p.id, 'roles') ?? {},
  });
  audits.set(p.id, { stamp, audit });
  if (audits.size > 12) audits.delete(audits.keys().next().value as string);
  return audit;
}

// ── Exports ───────────────────────────────────────────────────────────────────
export function researchExport(p: Project, kind: string): Cell[][] | null {
  const at = volumePlaces(p.id);
  const wide = `Searches a month, ${at.wide ?? MARKETS[p.settings.market]?.label ?? 'country'}`;
  const local = at.local ? `Searches a month, ${at.local}` : null;
  const vol = (v: number | null) => v ?? 'Volume unavailable';
  if (kind === 'plan') {
    const plan = actionPlan(p.id);
    const rows: Cell[][] = [['Section', 'What', 'Do this', 'Page', 'Why', 'Confidence', 'Main keyword', wide, ...(local ? [local] : []), 'Difficulty', 'Intent', 'Evidence', 'Details', 'Look at this first', 'Decision']];
    for (const s of Object.keys(SECTIONS) as Section[])
      for (const x of plan.items[s])
        rows.push([SECTIONS[s].label, x.code && x.kind === 'topic' ? `${x.code} ${x.title}` : x.title, x.action, x.page, x.reason, x.confidence ? CONFIDENCE_LABELS[x.confidence as 'high'] : null, x.keyword, x.keyword ? vol(x.volume) : null, ...(local ? [x.keyword ? vol(x.local) : null] : []), x.kd, x.intent, x.evidence.map((e) => `${e.label}: ${e.seen}`).join(' | '), x.extra.join(' | '), x.review, x.decision ? `${x.decision.user} ${DECIDED[x.decision.action]} this` : null]);
    const t = plan.totals;
    const pad = (label: string, n: Cell) => ['Totals', label, n];
    rows.push(pad('Keywords found', t.original), pad('Keywords that fit', t.validated), pad('Keywords to check', t.review), pad('Keywords left out', t.excluded), ...plan.reasons.map((r) => pad(`Left out: ${r.label}`, r.count)), pad('Content gaps', t.gaps), pad('New pages', t.newPages), pad('Pages to improve', t.improvements), pad('Questions to answer', t.faqs), pad('Links to add', plan.counts.links), pad('Topics that need a decision', t.topicsToReview));
    if (!t.newPages) rows.push(pad('No new page is necessary', null));
    return rows;
  }
  if (kind === 'keywords' || kind === 'excluded') {
    const rows = keywordRows(p.id).filter((k) => (kind === 'excluded' ? k.tab === 'excluded' : k.tab !== 'excluded'));
    if (!rows.length) return null;
    if (kind === 'excluded') return [['Keyword', 'Group', 'Reason', wide, ...(local ? [local] : []), 'Difficulty', 'Intent'], ...rows.map((k) => [k.kw, EXCLUDE_LABELS[k.why ?? ''] ?? '', k.note, vol(k.volume), ...(local ? [vol(k.local)] : []), k.kd, k.intent])];
    const q = store.getResult<Summary>(p.id, 'summary')?.quality;
    return [
      ['Keyword', wide, ...(local ? [local] : []), 'Difficulty', 'Difficulty scale', 'Intent', 'Cost per click', 'Country', 'Language', 'On the results page', 'Fit', 'Why it fits', 'Topic', 'Best page', 'Already covered', 'Your position', 'Your ranking page', 'Competitor', 'Competitor position', 'Source of numbers', 'Last updated'],
      ...rows.map((k) => [k.kw, vol(k.volume), ...(local ? [vol(k.local)] : []), k.kd, k.kd === null ? null : (q?.difficulty ? `${q.difficulty.provider}, ${q.difficulty.scale}` : 'DataForSEO, 0 to 100'), k.intent, k.cpc, MARKETS[p.settings.market]?.label, MARKETS[p.settings.market]?.lang, k.features.join(' | '), k.fit, k.note, k.topic ? `${k.topic.code} ${k.topic.title}` : null, k.topic?.page, k.topic?.targeted, k.rankPos, k.rankUrl, k.rival?.domain, k.rival?.position, k.volume === null && k.kd === null ? null : (q?.volumes[0]?.provider ?? 'DataForSEO'), k.updated ?? (q ? new Date(q.research.at).toISOString().slice(0, 10) : null)]),
    ];
  }
  if (kind === 'competitors') {
    const rows = rivalRows(p.id);
    return rows.length ? [['Site', 'Kind', 'Why', 'Shared searches', 'Average position', 'Estimated visits a month', 'Home page title', 'Pages in its sitemap', 'Services in its menu', 'Your choice'], ...rows.map((r) => [r.domain, RIVAL_LABELS[r.kind], r.why, r.keywords, r.position, r.traffic, r.seen?.title, r.seen?.pages, r.seen?.services.join(' | '), { open: '', done: 'Accepted', starred: 'Priority', dismissed: 'Left out', deleted: '' }[r.state]])] : null;
  }
  if (kind === 'audit') {
    const a = mapAuditOf(p);
    return a && [['Group', 'Check', 'Result', 'What was found', 'What to do', 'The rule', 'From', 'Topics or pages'], ...a.checks.map((c) => [a.groups.find((g) => g.id === c.group)!.label, c.title, { pass: 'Good', warn: 'Could be better', fail: 'Needs work', skip: 'Not checked' }[c.state], c.seen, c.fix, c.rule, c.source === 'Both' ? 'Ahrefs and SensAI' : c.source, c.items.map((i) => `${i.code ? `${i.code} ` : ''}${i.title}${i.note ? ` (${i.note})` : ''}`).join(' | ')])];
  }
  return null;
}

// ── Routes ────────────────────────────────────────────────────────────────────
export function registerResearch(app: FastifyInstance) {
  type P = { Params: { id: string; nodeId: string }; Querystring: Query };
  const project = (id: string) => store.getProject(id);

  app.get<{ Querystring: Query }>('/places', async (req) => {
    const market = MARKETS[req.query.market ?? ''] ? req.query.market! : 'us';
    return { places: await searchPlaces(isoOf(market), String(req.query.q ?? '').slice(0, 60)), market: marketOf(isoOf(market)) };
  });

  // Costs nothing and changes nothing, so anyone who can look at a project can ask for a price.
  app.post('/estimate', VIEWER, async (req, reply) => {
    const b = (req.body ?? {}) as { mode?: string; projectId?: string; settings?: Partial<ProjectSettings>; reuse?: boolean; recrawl?: boolean };
    const p = b.projectId ? project(b.projectId) : null;
    const problem = limitProblem(b.settings);
    if (problem) return reply.code(400).send({ error: problem });
    const mode = p?.mode ?? (b.mode === 'new' ? 'new' : 'existing');
    const settings = readSettings(b.settings, p?.settings);
    return {
      ...estimate(settings, mode, { reuse: b.reuse === true, recrawl: b.recrawl !== false, balance: await credit(), month: store.spentSince(monthStart()) }),
      configured: dfsConfigured(),
      // the same order at every size, so each choice can carry its own price
      levels: Object.fromEntries(Object.entries(LEVELS.keywords).map(([key, keywordLimit]) => [key, Math.round(estimateLines({ ...settings, budget: settings.budget === 'free' ? 'lean' : settings.budget, keywordLimit }, mode).reduce((t, l) => t + l.cost, 0) * 1000) / 1000])),
    };
  });

  /** Reads a few pages of a site and suggests how to fill in the form. Free, and nothing is saved. */
  app.post('/detect', async (req, reply) => {
    const b = (req.body ?? {}) as { domain?: string; market?: string };
    try {
      const domain = hostOf(b.domain);
      const res = await crawlSite(domain, { maxPages: 24, concurrency: 6, signal: AbortSignal.timeout(30_000), onProgress: () => {} });
      if (!res.pages.length) throw new Refused('The site answered, but no readable page was found. Fill in the form yourself.', 422);
      const byEnding = Object.keys(MARKETS).find((k) => k !== 'us' && domain.endsWith(`.${k}`));
      const market = byEnding ?? (MARKETS[b.market ?? ''] ? b.market! : 'us');
      const settings = readSettings({ market });
      const u = understandSite(res.pages, res.start, domain, settings, '');
      const roles = rolesOf(res.pages, u.kinds, res.start, u.cleanTitles);
      const { business } = await knowBusiness({ id: '', name: domain, mode: 'existing', domain: res.start, seed: '', description: '', settings } as unknown as Project, u.context, res.pages, roles, u.cleanTitles);
      return { market, sure: Boolean(byEnding), pages: res.pages.length, centralEntity: u.context.centralEntity, sourceContext: u.context.sourceContext, kind: u.context.siteType, services: business.services.map((s) => s.name).slice(0, 20), areas: business.areas };
    } catch (e) {
      if (e instanceof Refused) return refuse(reply, e);
      return reply.code(422).send({ error: `The site could not be read. ${(e as Error).name === 'TimeoutError' ? 'It took too long to answer.' : (e as Error).message}` });
    }
  });

  app.get<P>('/projects/:id/usage', async (req, reply) => {
    const p = project(req.params.id);
    if (!p) return notFound(reply);
    const runs = store.analysisRuns(p.id);
    return { ...paged(runs, req.query.page), month: store.spentSince(monthStart()), project: p.cost, balance: await credit(), next: estimateFor(p.settings, p.mode), levels: LEVELS };
  });

  app.get<P>('/projects/:id/keywords', async (req, reply) => {
    if (!project(req.params.id)) return notFound(reply);
    const all = keywordRows(req.params.id);
    if (!all.length) return notFound(reply, 'Keyword list');
    const q = req.query;
    const tab = ['map', 'review', 'excluded', 'all'].includes(q.tab ?? '') ? q.tab! : 'map';
    const inTab = tab === 'all' ? all : all.filter((k) => k.tab === tab);
    const tally = (of: (k: KeywordRow) => string | null) => {
      const out: Record<string, number> = {};
      for (const k of inTab) {
        const v = of(k);
        if (v) out[v] = (out[v] ?? 0) + 1;
      }
      return out;
    };
    const whys = tally((k) => k.why);
    const quality = store.getResult<Summary>(req.params.id, 'summary')?.quality ?? null;
    return {
      ...paged(filterKeywords(inTab, q), q.page),
      tabs: { map: all.filter((k) => k.tab === 'map').length, review: all.filter((k) => k.tab === 'review').length, excluded: all.filter((k) => k.tab === 'excluded').length, all: all.length },
      waiting: all.filter((k) => k.waiting).length,
      whys: Object.entries(whys).map(([key, count]) => ({ key, label: EXCLUDE_LABELS[key] ?? key, count })).sort((a, b) => b.count - a.count),
      bands: [...BANDS.map(([key]) => key), 'unknown'].map((key) => ({ key, count: inTab.filter((k) => bandOf(k.kd) === key).length })),
      intents: tally((k) => k.intent),
      kinds: Object.fromEntries(Object.entries(KINDS).map(([k, f]) => [k, inTab.filter(f).length])),
      places: volumePlaces(req.params.id),
      volumes: quality?.volumes ?? [],
      difficulty: quality?.difficulty ?? null,
      researched: quality?.research ?? null,
      checked: quality !== null,
    };
  });

  app.get<P>('/projects/:id/rivals', async (req, reply) => {
    const p = project(req.params.id);
    if (!p) return notFound(reply);
    const all = rivalRows(p.id);
    const q = req.query;
    const inTab: Record<string, (r: RivalView) => boolean> = {
      all: (r) => r.state !== 'dismissed',
      direct: (r) => r.state !== 'dismissed' && r.kind === 'direct',
      search: (r) => r.state !== 'dismissed' && r.kind === 'search',
      other: (r) => r.state !== 'dismissed' && !['direct', 'search'].includes(r.kind),
      excluded: (r) => r.state === 'dismissed',
    };
    const needle = (q.q ?? '').trim().toLowerCase();
    const items = all.filter(inTab[q.tab ?? 'all'] ?? inTab.all).filter((r) => !needle || `${r.domain} ${r.seen?.title ?? ''} ${r.seen?.services.join(' ') ?? ''}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.state === 'starred') - Number(a.state === 'starred') || Number(b.kind === 'direct') - Number(a.kind === 'direct') || b.keywords - a.keywords);
    const gaps: Record<string, number> = {};
    for (const k of store.getResult<Stored[]>(p.id, 'keywords') ?? []) if (k.rival) gaps[k.rival.domain] = (gaps[k.rival.domain] ?? 0) + 1;
    return { ...paged(items.map((r) => ({ ...r, label: RIVAL_LABELS[r.kind], gap: gaps[r.domain] ?? 0 })), q.page), tabs: Object.fromEntries(Object.entries(inTab).map(([k, f]) => [k, all.filter(f).length])), limit: p.settings.competitorLimit ?? null, levels: LEVELS.competitors, max: MAX.competitors, own: ownHost(p) };
  });

  app.post<P>('/projects/:id/rivals/find', async (req, reply) => {
    const p = project(req.params.id);
    if (!p) return notFound(reply);
    try {
      return await findRivals(p, Number((req.body as { count?: number })?.count ?? p.settings.competitorLimit ?? LEVELS.competitors.standard));
    } catch (e) {
      return refuse(reply, e);
    }
  });

  /** Adds a site by hand, or puts it in the place of another one. Only its public home page is opened. */
  app.post<P>('/projects/:id/rivals', async (req, reply) => {
    const p = project(req.params.id);
    if (!p) return notFound(reply);
    try {
      const b = (req.body ?? {}) as { domain?: string; replaces?: string };
      const domain = hostOf(b.domain);
      if (sameSite(domain, ownHost(p))) throw new Refused('That is your own site.');
      const list = store.getResult<RivalRow[]>(p.id, 'rivals') ?? olderRivals(p.id);
      const had = list.find((r) => r.domain === domain);
      if (!had) {
        const { business, central } = await businessOf(p);
        const [row] = await classifyRivals([{ domain, keywords: 0, position: null, traffic: 0 }], business, central, 0, { looks: 1, from: 'you' });
        if (row.kind === 'search' && !row.seen) row.why = 'Added by you. Its home page could not be opened.';
        store.putResults(p.id, { rivals: [...list, row] });
      }
      store.setStates(p.id, 'rival', [domain], 'done', new Map([[domain, domain]]));
      if (b.replaces && list.some((r) => r.domain === b.replaces)) store.setStates(p.id, 'rival', [b.replaces], 'dismissed', new Map([[b.replaces, b.replaces]]));
      return { ok: true, domain, known: had !== undefined };
    } catch (e) {
      return refuse(reply, e);
    }
  });

  app.get<P>('/projects/:id/plan', async (req, reply) => {
    const p = project(req.params.id);
    if (!p || !mapOf(p.id).length) return notFound(reply, 'Action plan');
    const plan = actionPlan(p.id);
    const section = Object.hasOwn(SECTIONS, req.query.section ?? '') ? (req.query.section as Section) : (Object.keys(SECTIONS) as Section[]).find((s) => plan.counts[s] > 0) ?? 'opportunities';
    const needle = (req.query.q ?? '').trim().toLowerCase();
    const why = req.query.why;
    const items = plan.items[section].filter((x) => (!needle || `${x.title} ${x.page ?? ''} ${x.action} ${x.keyword ?? ''} ${x.reason}`.toLowerCase().includes(needle)) && (!why || (section === 'excluded' ? x.action === (EXCLUDE_LABELS[why] ?? why) : x.action === why)));
    const quality = store.getResult<Summary>(p.id, 'summary')?.quality ?? null;
    return {
      ...paged(items, req.query.page), section,
      sections: (Object.keys(SECTIONS) as Section[]).map((id) => ({ id, ...SECTIONS[id], count: plan.counts[id] })),
      totals: plan.totals, reasons: plan.reasons, places: volumePlaces(p.id), quality,
      merged: mergedInto(p.id).map((m) => ({ ...m, intoTitle: mapOf(p.id).find((n) => n.id === m.into)?.title ?? '' })),
      labels: { action: ACTION_LABELS, gap: GAP_LABELS, confidence: CONFIDENCE_LABELS, excluded: EXCLUDE_LABELS },
    };
  });

  /** A person's word on one or more topics. The analysis stays as it was, so everything here can be undone. */
  app.post<P>('/projects/:id/decisions', async (req, reply) => {
    const p = project(req.params.id);
    if (!p) return notFound(reply);
    const b = (req.body ?? {}) as { ids?: unknown; action?: string; note?: string; data?: { title?: string; slug?: string; action?: string; target?: string; into?: string } };
    const raw = new Map((store.getResult<MapNode[]>(p.id, 'map') ?? []).map((n) => [n.id, n]));
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter((x): x is string => typeof x === 'string' && raw.has(x)).slice(0, 1000);
    if (!ids.length) return reply.code(400).send({ error: 'Nothing selected.' });
    const labels = new Map(ids.map((id) => [id, `${raw.get(id)!.code} ${raw.get(id)!.title}`]));
    if (b.action === 'undo') {
      for (const id of ids) store.undecide(p.id, id);
      const out = ids.filter((id) => store.getStates(p.id, 'topic').get(id) === 'dismissed');
      if (out.length) store.setStates(p.id, 'topic', out, 'open', labels);
      return { ok: true, changed: ids.length };
    }
    if (!b.action || !Object.hasOwn(DECIDED, b.action)) return reply.code(400).send({ error: 'Unknown decision.' });
    const action = b.action as DecisionKind;
    const d = b.data ?? {};
    const data: Record<string, unknown> = {};
    const bad = (error: string) => reply.code(400).send({ error });
    if (action === 'edit') {
      if (d.title) data.title = String(d.title).trim().slice(0, 120);
      if (d.slug) data.slug = `/${String(d.slug).trim().replace(/^\/+/, '').slice(0, 160)}`;
      if (d.action && Object.hasOwn(ACTION_LABELS, d.action)) data.action = d.action;
      if (!Object.keys(data).length) return bad('Change something first.');
    }
    if (action === 'reassign' || (action === 'covered' && d.target)) {
      const target = String(d.target ?? '').trim();
      if (!(store.getResult<PageSummary[]>(p.id, 'pages') ?? []).some((x) => x.url === target)) return bad('Choose one of the pages of your site.');
      data.target = target;
    }
    if (action === 'merge') {
      const into = mapOf(p.id).find((n) => n.id === d.into);
      if (!into || ids.includes(into.id)) return bad('Choose the topic it should become part of.');
      if (ids.some((id) => raw.get(id)!.level !== 'cluster')) return bad('A pillar with its topics cannot be merged. Merge its topics one by one.');
      data.into = into.id;
    }
    const note = String(b.note ?? '').trim().slice(0, 500) || (action === 'merge' ? `Into ${mapOf(p.id).find((n) => n.id === data.into)!.title}` : '');
    for (const id of ids) store.decide(p.id, { nodeId: id, title: labels.get(id)!, action: DECIDED[action], data, note });
    if (action === 'reject') store.setStates(p.id, 'topic', ids, 'dismissed', labels);
    return { ok: true, changed: ids.length };
  });

  /** Two live searches: the topic, and the page it is closest to. */
  app.post<P>('/projects/:id/topics/:nodeId/google', async (req, reply) => {
    const p = project(req.params.id);
    const nodes = p ? mapOf(p.id) : [];
    const node = nodes.find((n) => n.id === req.params.nodeId);
    if (!p || !node) return notFound(reply, 'Topic');
    try {
      await needCredit(0.004);
      const market = MARKETS[p.settings.market] ?? MARKETS.us;
      const area = store.getResult<Summary>(p.id, 'summary')?.business?.areas.find((a) => a.code > 0);
      const near = nodes.find((n) => n.id === node.parentId && n.keywordCount > 0) ?? nodes[0];
      const { serp, cost } = await checkOnGoogle(node, near && near.id !== node.id ? { keyword: near.primaryKeyword, label: near.title } : null, { code: area?.code ?? market.locationCode, name: area?.name ?? market.label, lang: market.lang, own: ownHost(p) }, new Map());
      saveSerp(p.id, node.id, serp);
      store.addRun(p.id, { tool: 'google', query: node.primaryKeyword, summary: serp.own ? `Position ${serp.own.position}` : 'Not in the top 10', cost, data: serp });
      return { ok: true, cost };
    } catch (e) {
      return refuse(reply, e);
    }
  });

  app.get<P>('/projects/:id/audit', async (req, reply) => {
    const p = project(req.params.id);
    const audit = p && mapAuditOf(p);
    return audit ?? notFound(reply, 'Map audit');
  });
}

export const auditOf = (p: Project, nodeId: string) =>
  (mapAuditOf(p)?.checks ?? []).filter((c) => (c.state === 'warn' || c.state === 'fail') && c.items.some((i) => i.nodeId === nodeId)).map((c) => ({ id: c.id, title: c.title, state: c.state, fix: c.fix, note: c.items.find((i) => i.nodeId === nodeId)?.note ?? null }));
