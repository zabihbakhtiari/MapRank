import type { Intent, Keyword, MapKeyword, MapNode, PageRecord, SiteContext } from '../types.ts';
import { groupPillars } from './cluster.ts';
import { intentValue, pageTypeFor } from './intent.ts';
import { GENERIC, NEAR_ME, clamp, containment, gist, shortId, slugify, stems, titleCase } from './text.ts';
import { PRICE, type Role } from './business.ts';
import { slugPhrase } from './understand.ts';
import { Mat, breathe, centroid, dot, normalize } from './vec.ts';

export interface MapInput {
  context: SiteContext;
  keywords: Keyword[];
  raw: Mat; // embedding per keyword
  centred: Mat; // same, with the component every keyword shares removed
  clusters: number[][]; // keyword indices, root and location keywords excluded
  /** Keywords about one town each, already grouped by that town. */
  towns: { name: string; members: number[] }[];
  rootMembers: number[];
  centralVec: Float32Array;
  contextVec: Float32Array;
  localSite: boolean;
  /** The main area, for naming the pillar that holds the towns. */
  area: string;
}

export interface BuiltMap {
  nodes: MapNode[];
  vecs: Mat; // raw vector per node, for matching against pages
  cvecs: Mat; // centred vector per node, for comparing topics with each other
  notes: string[];
}

interface Draft {
  members: number[];
  primary: number;
  cent: Float32Array;
  ccent: Float32Array;
  volume: number | null;
  local: number | null | undefined;
  weight: number;
  kd: number | null;
  intent: Intent;
  town: string | null;
}

const QUESTION = /^(how|what|why|when|where|who|which|can|does|do|is|are|should|will)\b/;
const LOCATION_PAGE = 'Location / service-area page';
const MAX_LOCATION_TOPICS = 24;

function draftCluster(members: number[], input: MapInput, town: string | null = null): Draft {
  const { keywords, raw, centred } = input;
  const cent = centroid(raw, members);
  const ccent = centroid(centred, members);
  let maxVol = 0;
  let maxW = 0;
  for (const m of members) {
    maxVol = Math.max(maxVol, keywords[m].volume ?? 0);
    maxW = Math.max(maxW, keywords[m].weight);
  }
  let primary = members[0];
  let bestScore = -1;
  for (const m of members) {
    const k = keywords[m];
    const demand = maxVol > 0 ? Math.log1p(k.volume ?? 0) / Math.log1p(maxVol) : maxW > 0 ? k.weight / maxW : 0;
    const central = dot(centred.row(m), ccent);
    const words = k.kw.split(' ').length;
    const shortness = 1 - clamp((words - 1) / 6, 0, 1);
    // a question makes a fine article title but a poor name for a whole topic
    const penalty = (QUESTION.test(k.kw) && members.length > 1 ? 0.12 : 0) + (NEAR_ME.test(k.kw) ? 0.3 : 0);
    // without measured volume, how central and how plain a phrase is matters more than how often it was suggested
    const s = maxVol > 0 ? 0.5 * demand + 0.3 * central + 0.2 * shortness - penalty : 0.25 * demand + 0.42 * central + 0.33 * shortness - penalty;
    if (s > bestScore) {
      bestScore = s;
      primary = m;
    }
  }
  let weight = 0;
  for (const m of members) weight += keywords[m].weight;
  // the most searched keyword stands for the topic: adding up variants would count the same people twice
  const volume = strongest(members.map((m) => keywords[m].volume));
  const measured = members.filter((m) => keywords[m].at !== undefined);
  const local = measured.length ? strongest(measured.map((m) => mainLocal(keywords[m]))) : undefined;
  // the intent most of the demand has, not just the label of one keyword
  const tally = new Map<Intent, number>();
  for (const m of members) {
    const k = keywords[m];
    tally.set(k.intent, (tally.get(k.intent) ?? 0) + 1 + Math.log1p(k.volume ?? 0));
  }
  let intent: Intent = keywords[primary].intent;
  let top = 0;
  for (const [i, v] of tally) if (v > top) [intent, top] = [i, v];
  if (town) intent = 'transactional';
  return { members, primary, cent, ccent, volume, local, weight, kd: keywords[primary].kd, intent, town };
}

const strongest = (values: (number | null)[]): number | null => values.reduce<number | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);

/** Searches in the first place that was measured, which is the main area. */
const mainLocal = (k: Keyword): number | null => {
  const v = k.at && Object.values(k.at)[0];
  return v ?? null;
};

interface Counted { volume: number | null; local?: number | null }
/**
 * The one count a list is compared by. Searches in a town and searches in a country are never put on the same scale:
 * the town is used when enough of the list was counted there, otherwise the country is used for all of it.
 */
export function countBy(list: Counted[]): { local: boolean; of: (x: Counted) => number | null } {
  const there = list.filter((x) => x.local != null).length;
  const local = there >= Math.max(3, list.length * 0.2);
  return { local, of: (x) => (local ? (x.local ?? null) : x.volume) };
}
/** Most searched first. Where the first count is missing, the country decides among those, after all the others. */
export function mostSearched<T extends Counted>(list: T[]): (a: T, b: T) => number {
  const by = countBy(list);
  return (a, b) => (by.of(b) ?? -1) - (by.of(a) ?? -1) || (b.volume ?? -1) - (a.volume ?? -1);
}

function toMapKeywords(members: number[], keywords: Keyword[]): MapKeyword[] {
  return members
    .map((m) => keywords[m])
    .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || b.weight - a.weight)
    .slice(0, 40)
    .map((k) => ({ kw: k.kw, volume: k.volume, ...(k.at ? { local: mainLocal(k) } : {}), kd: k.kd, intent: k.intent, rankUrl: k.rankUrl, rankPos: k.rankPos }));
}

/** Turns keyword clusters into a three-level map: central entity, pillars (hubs) and topics (spokes). */
export function buildMap(input: MapInput): BuiltMap {
  const { context, keywords, raw, clusters, rootMembers, centralVec, contextVec } = input;
  const dim = raw.dim;
  const notes: string[] = [];
  const rest = clusters.map((c) => draftCluster(c, input));
  const counted = countBy(rest);
  const demandOf = (d: Draft) => counted.of(d) ?? d.weight * 10;

  const used = new Set<string>();
  const makeId = (kw: string) => {
    let id = 't_' + shortId(kw);
    while (used.has(id)) id = 't_' + shortId(id);
    used.add(id);
    return id;
  };
  const slugs = new Set<string>(['/']);
  const uniqueSlug = (s: string) => {
    let out = s;
    let n = 2;
    while (slugs.has(out)) out = `${s}-${n++}`;
    slugs.add(out);
    return out;
  };

  const nodes: MapNode[] = [];
  const vecs: Float32Array[] = [];
  const cvecs: Float32Array[] = [];
  const blank = (): Pick<MapNode, 'status' | 'matchedUrl' | 'matchScore' | 'competingUrls' | 'priority' | 'linkFrom' | 'linkTo'> => ({
    status: 'gap',
    matchedUrl: null,
    matchScore: 0,
    competingUrls: [],
    priority: 0,
    linkFrom: [],
    linkTo: [],
  });

  // Root: the central entity and its plain rewordings belong to the home page.
  const rootId = makeId('root:' + context.centralEntity);
  const rootVolume = strongest(rootMembers.map((m) => keywords[m].volume));
  const rootMeasured = rootMembers.filter((m) => keywords[m].at !== undefined);
  const rootKw = rootMembers.find((m) => keywords[m].kw === context.centralEntity);
  nodes.push({
    id: rootId,
    code: 'Home', // never a bare letter: pillars use those
    zone: -1,
    parentId: null,
    level: 'root',
    section: 'core',
    title: titleCase(context.centralEntity),
    primaryKeyword: context.centralEntity,
    slug: '/',
    intent: rootKw !== undefined ? keywords[rootKw].intent : 'commercial',
    pageType: 'Home page',
    keywords: toMapKeywords(rootMembers, keywords),
    keywordCount: rootMembers.length,
    volume: rootVolume,
    ...(rootMeasured.length ? { local: strongest(rootMeasured.map((m) => mainLocal(keywords[m]))) } : {}),
    kd: rootKw !== undefined ? keywords[rootKw].kd : null,
    ...blank(),
  });
  vecs.push(centralVec);
  cvecs.push(new Float32Array(dim));

  let zone = -1;
  let seat = 0;
  const letters = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
  const addNode = (d: Draft, level: MapNode['level'], id: string, parentId: string, slug: string, section: MapNode['section']) => {
    const kw = keywords[d.primary].kw;
    if (level === 'pillar') {
      zone++;
      seat = 0;
    } else seat++;
    nodes.push({
      id,
      code: level === 'pillar' ? letters(zone) : letters(zone) + seat,
      zone,
      parentId,
      level,
      section,
      title: titleCase(kw),
      primaryKeyword: kw,
      slug,
      intent: d.intent,
      pageType: d.town ? LOCATION_PAGE : pageTypeFor(kw, d.intent, level === 'pillar'),
      ...(d.town ? { place: d.town } : {}),
      ...(d.local !== undefined ? { local: d.local } : {}),
      keywords: toMapKeywords(d.members, keywords),
      keywordCount: d.members.length,
      volume: d.volume,
      kd: d.kd,
      ...blank(),
    });
    const v = new Float32Array(dim);
    const pv = raw.row(d.primary);
    for (let i = 0; i < dim; i++) v[i] = 0.5 * pv[i] + 0.5 * d.cent[i];
    vecs.push(normalize(v));
    cvecs.push(d.ccent);
  };

  // Topic pillars: everything that is not a location variant.
  const cents = new Mat(rest.length, dim);
  rest.forEach((d, i) => cents.setRow(i, d.ccent));
  const demand = rest.map(demandOf);
  const k = rest.length < 4 ? 1 : clamp(Math.round(Math.sqrt(rest.length) * 0.95), 2, 14);
  const assign = groupPillars(cents, demand, rest.map((d) => d.members.length), k);
  const pillarCount = assign.length ? Math.max(...assign) + 1 : 0;

  interface PillarInfo {
    members: number[];
    hub: number;
    demand: number;
    money: number;
    ctxSim: number;
  }
  const pillars: PillarInfo[] = [];
  for (let p = 0; p < pillarCount; p++) {
    const members = assign.map((a, i) => (a === p ? i : -1)).filter((i) => i >= 0);
    if (!members.length) continue;
    const weights = members.map((i) => 1 + Math.log1p(demand[i]));
    const ccent = centroid(cents, members, weights);
    const maxDemand = Math.max(1, ...members.map((i) => demand[i]));
    let hub = members[0];
    let best = -Infinity;
    for (const i of members) {
      const d = rest[i];
      const kw = keywords[d.primary].kw;
      const words = kw.split(' ').length;
      // the hub is the broadest, most searched topic in the group, never a question
      const s =
        0.3 * dot(d.ccent, ccent) + 0.35 * (Math.log1p(demand[i]) / Math.log1p(maxDemand)) + 0.2 * (1 - clamp((words - 1) / 5, 0, 1)) + 0.15 * Math.min(1, d.members.length / 8) - (QUESTION.test(kw) ? 0.25 : 0);
      if (s > best) {
        best = s;
        hub = i;
      }
    }
    let money = 0;
    let total = 0;
    const rawIdx: number[] = [];
    for (const i of members)
      for (const m of rest[i].members) {
        total++;
        rawIdx.push(m);
        if (keywords[m].intent === 'transactional' || keywords[m].intent === 'commercial') money++;
      }
    pillars.push({ members, hub, demand: members.reduce((s, i) => s + demand[i], 0), money: total ? money / total : 0, ctxSim: dot(centroid(raw, rawIdx), contextVec) });
  }
  pillars.sort((a, b) => b.demand - a.demand);

  // Core vs outer: how close a pillar sits to how the site earns.
  const sims = pillars.map((p) => p.ctxSim);
  const lo = Math.min(...sims);
  const hi = Math.max(...sims);
  const coreScores = pillars.map((p) => 0.5 * (hi > lo ? (p.ctxSim - lo) / (hi - lo) : 1) + 0.5 * Math.min(1, p.money * 1.6));
  const topCore = coreScores.length ? Math.max(...coreScores) : 0;

  pillars.forEach((p, pi) => {
    const section: MapNode['section'] = coreScores[pi] >= 0.5 || coreScores[pi] === topCore ? 'core' : 'outer';
    const hubDraft = rest[p.hub];
    const hubKw = keywords[hubDraft.primary].kw;
    const pillarId = makeId(hubKw);
    const pillarSlug = uniqueSlug('/' + slugify(hubKw));
    addNode(hubDraft, 'pillar', pillarId, rootId, pillarSlug, section);
    const spokes = p.members.filter((i) => i !== p.hub).sort((a, b) => demand[b] - demand[a]);
    for (const i of spokes) {
      const kw = keywords[rest[i].primary].kw;
      addNode(rest[i], 'cluster', makeId(kw), pillarId, uniqueSlug(`${pillarSlug}/${slugify(kw)}`), section);
    }
  });

  // Towns get one pillar of their own, one topic for each town, so place names never flood the map.
  const towns = input.towns.map((t) => draftCluster(t.members, input, titleCase(t.name.toLowerCase()))).sort((a, b) => demandOf(b) - demandOf(a));
  if (towns.length) {
    const section: MapNode['section'] = input.localSite ? 'core' : 'outer';
    const kept = towns.slice(0, MAX_LOCATION_TOPICS);
    const hub = kept[0];
    const pillarId = makeId(`areas:${context.centralEntity}`);
    const pillarSlug = uniqueSlug('/service-areas');
    if (kept.length > 1) {
      addNode(hub, 'pillar', pillarId, rootId, pillarSlug, section);
      const node = nodes.at(-1)!;
      Object.assign(node, { title: 'Areas you serve', primaryKeyword: `${context.centralEntity} ${input.area}`.trim(), keywords: [], keywordCount: 0, volume: null, kd: null, place: input.area || null });
      if ('local' in node) node.local = null;
    }
    for (const d of kept) {
      const kw = keywords[d.primary].kw;
      if (kept.length > 1) addNode(d, 'cluster', makeId(kw), pillarId, uniqueSlug(`${pillarSlug}/${slugify(d.town!)}`), section);
      else addNode(d, 'pillar', makeId(kw), rootId, uniqueSlug(`/${slugify(kw)}`), section);
    }
    if (towns.length > kept.length) notes.push(`The map shows the ${kept.length} strongest towns and leaves out ${towns.length - kept.length} more.`);
  }

  const out = new Mat(nodes.length, dim);
  const cout = new Mat(nodes.length, dim);
  vecs.forEach((v, i) => out.setRow(i, v));
  cvecs.forEach((v, i) => cout.setRow(i, v));
  return { nodes, vecs: out, cvecs: cout, notes };
}

export interface Coverage {
  /** best node for each page: index into nodes, or -1 */
  pageNode: Int32Array;
  pageScore: Float32Array;
}

export const COVERED = 0.6;
export const WEAK = 0.48;

/**
 * Matches every topic to the existing page that answers it best.
 * Score blends meaning (embedding), wording (title, H1, slug) and, when available, real ranking evidence.
 */
export async function mapCoverage(
  nodes: MapNode[],
  nodeVecs: Mat,
  nodeCvecs: Mat,
  pages: PageRecord[],
  pageVecs: Mat,
  pageCvecs: Mat,
  cleanTitles: Map<string, string>,
  homeUrl: string,
  lexicalOnly: boolean,
  centralEntity: string,
  authority: Float32Array,
  roles: Map<string, Role>,
): Promise<Coverage> {
  const pageNode = new Int32Array(pages.length).fill(-1);
  const pageScore = new Float32Array(pages.length);
  if (!pages.length) return { pageNode, pageScore };

  const pageStems = pages.map((p) => new Set(gist(`${cleanTitles.get(p.url) ?? p.title}. ${p.h1}. ${slugPhrase(p.url)}`)));
  const titleStems = pages.map((p) => new Set(stems(cleanTitles.get(p.url) ?? p.title)).size);
  const urlIndex = new Map(pages.map((p, i) => [p.url, i]));
  const norm = (u: string) => u.replace(/\/$/, '').replace(/^http:/, 'https:').replace('://www.', '://');
  const urlIndexLoose = new Map(pages.map((p, i) => [norm(p.url), i]));
  // the hashed fallback has no notion of meaning, so lean on wording more
  const centralStems = new Set(gist(centralEntity));
  const wSem = lexicalOnly ? 0.45 : 0.7;
  const wLex = 1 - wSem;

  type Scored = { i: number; s: number }[];
  const pillars: { n: number; scored: Scored }[] = [];
  /** Records the best page for a topic. Pillars arrive already ordered. */
  const settle = (node: MapNode, scored: Scored): void => {
    if (node.level !== 'pillar') scored.sort((a, b) => b.s - a.s);
    const top = scored[0];
    if (top && top.s >= WEAK && pages[top.i].url !== homeUrl) {
      node.matchedUrl = pages[top.i].url;
      node.matchScore = Math.round(top.s * 100) / 100;
      node.status = top.s >= COVERED ? 'covered' : 'weak';
      node.competingUrls = scored
        .slice(1, 4)
        .filter((x) => x.s >= COVERED && top.s - x.s <= 0.05 && pages[x.i].url !== homeUrl)
        .map((x) => pages[x.i].url);
    } else if (top) {
      node.matchScore = Math.round(top.s * 100) / 100;
    }
  };

  for (let n = 0; n < nodes.length; n++) {
    const node = nodes[n];
    if (node.level === 'root') {
      const hi = urlIndex.get(homeUrl);
      if (hi !== undefined) {
        node.status = 'covered';
        node.matchedUrl = homeUrl;
        node.matchScore = 1;
        if (pageScore[hi] < 1) {
          pageScore[hi] = 1;
          pageNode[hi] = n;
        }
      }
      continue;
    }
    const allStems = gist(node.primaryKeyword.replace(NEAR_ME, ' '));
    const distinct = allStems.filter((t) => !centralStems.has(t));
    const wantsPrice = distinct.includes('price') || PRICE.test(node.primaryKeyword);
    const buying = node.intent === 'transactional' || node.intent === 'commercial';
    const asks = QUESTION.test(node.primaryKeyword);
    const town = node.level === 'cluster' && node.place ? stems(node.place) : null;
    const kwStems = distinct.length ? distinct : allStems;
    // ranking evidence: which pages already rank for this topic's keywords
    const ranked = new Map<number, { n: number; best: number }>();
    for (const k of node.keywords) {
      if (!k.rankUrl) continue;
      const pi = urlIndexLoose.get(norm(k.rankUrl));
      if (pi === undefined) continue;
      const e = ranked.get(pi) ?? { n: 0, best: 100 };
      e.n++;
      e.best = Math.min(e.best, k.rankPos ?? 100);
      ranked.set(pi, e);
    }
    const scored: { i: number; s: number }[] = [];
    for (let i = 0; i < pages.length; i++) {
      // raw similarity says "same subject area"; centred similarity says "same topic within it"
      const sem = Mat.sim(nodeVecs, n, pageVecs, i);
      const csem = lexicalOnly ? sem : Math.min(1, Math.max(0, Mat.sim(nodeCvecs, n, pageCvecs, i)) * 1.3);
      const lex = containment(kwStems, pageStems[i]);
      let s = wSem * (0.62 * Math.max(0, sem) + 0.38 * csem) + wLex * lex;
      // a page only counts as a match with some evidence beyond sharing the site's subject
      const related = lex > 0 || csem >= 0.5;
      if (!related) s = Math.min(s, WEAK - 0.01);
      const role = roles.get(pages[i].url);
      // the page has to be the right kind of page, not just use the right words
      if (role === 'utility' || role === 'media') s = Math.min(s, WEAK - 0.02);
      if (wantsPrice && !town) s += role === 'pricing' ? 0.16 : role === 'article' ? -0.02 : -0.08;
      else if (role === 'pricing') s -= 0.06;
      if (buying && !asks && role === 'article') s -= 0.07;
      if (asks && role === 'article') s += 0.03;
      // a town page is only ever the answer for its town
      if (role === 'location' && !node.place) s = Math.min(s, WEAK - 0.02);
      if (role === 'index' && node.level === 'cluster') s -= 0.08;
      if (town) s = town.every((w) => pageStems[i].has(w)) ? Math.max(s, role === 'location' ? 0.86 : 0.62) : Math.min(s, WEAK - 0.02);
      if (node.level === 'pillar' && node.place && !node.keywordCount) s = role === 'index' && /areas?|locations?|suburbs/.test(pages[i].url) ? 0.8 : Math.min(s, WEAK - 0.02);
      const r = ranked.get(i);
      // Google already ranking a page is good evidence, unless it is plainly the wrong kind of page. Far down the
      // results Google also lists pages about something else, for want of a better one, and that says nothing.
      if (r && !(wantsPrice && role !== 'pricing') && !town && (role !== 'location' || node.place)) s = Math.max(s, related && r.best <= 20 ? 0.72 + Math.min(0.2, r.n * 0.04) : related || r.best <= 10 ? 0.56 : 0);
      // A hub has to be about the whole pillar. A long title that merely contains its words is about something narrower.
      const hub = node.level === 'pillar' && !r ? s - 0.22 * (1 - Math.min(1, (allStems.length + 2) / Math.max(1, titleStems[i]))) : s;
      if (hub >= WEAK - 0.06) scored.push({ i, s: hub });
      if (s > pageScore[i] && pages[i].url !== homeUrl) {
        pageScore[i] = s;
        pageNode[i] = n;
      }
    }
    if (node.level === 'pillar') pillars.push({ n, scored });
    else settle(node, scored);
    if (n % 40 === 0) await breathe();
  }

  // Hubs are settled last, once every page has found its own best topic.
  for (const { n, scored } of pillars) {
    const node = nodes[n];
    for (const c of scored) {
      const own = nodes[pageNode[c.i]];
      // a page that answers a topic in another pillar is not this pillar's hub
      if (own && own !== node && own.parentId !== node.id) c.s -= 0.12;
    }
    scored.sort((a, b) => b.s - a.s);
    // A hub is the page the site itself treats as important: among near-equal matches, take the best linked one.
    if (scored.length > 1) {
      let pick = 0;
      for (let x = 1; x < scored.length && scored[0].s - scored[x].s <= 0.08; x++) if (authority[scored[x].i] > authority[scored[pick].i] * 1.5) pick = x;
      if (pick > 0) [scored[0], scored[pick]] = [scored[pick], scored[0]];
    }
    settle(node, scored);
  }
  return { pageNode, pageScore };
}

/** 0..100: how much a topic is worth working on next. Gaps in the core section with real demand come first. */
/** `placeless`: the site has no areas to serve (a publisher, a software product), so "near me" pages would not help it. */
export function scorePriorities(nodes: MapNode[], placeless: boolean): void {
  const counted = countBy(nodes.filter((n) => n.level !== 'root'));
  let maxVol = 0;
  let maxCount = 0;
  for (const n of nodes) {
    if (n.level === 'root') continue;
    maxVol = Math.max(maxVol, counted.of(n) ?? 0);
    maxCount = Math.max(maxCount, n.keywordCount);
  }
  for (const n of nodes) {
    if (n.level === 'root') {
      n.priority = 0;
      continue;
    }
    const byCount = Math.log1p(n.keywordCount) / Math.log1p(Math.max(2, maxCount));
    // no measured volume means unknown, not zero: fall back to how many searches the topic gathers
    const searches = counted.of(n);
    const demand = maxVol > 0 && searches !== null ? Math.log1p(searches) / Math.log1p(maxVol) : maxVol > 0 ? 0.25 + 0.3 * byCount : byCount;
    const ease = n.kd === null ? 0.5 : 1 - n.kd / 100;
    const base = 0.42 * demand + 0.18 * ease + 0.18 * intentValue(n.intent) + 0.14 * (n.section === 'core' ? 1 : 0.35) + 0.08 * (n.level === 'pillar' ? 1 : 0.4);
    const need = n.status === 'gap' ? 1 : n.status === 'weak' ? 0.75 : 0.3;
    const fits = placeless && n.pageType === LOCATION_PAGE ? 0.35 : 1;
    n.priority = Math.round(clamp(base * need * fits, 0, 1) * 100);
  }
}
