import { BUDGETS } from '../config.ts';
import { store } from '../db.ts';
import { MARKETS, type Intent, type Keyword, type PageRecord, type PageSummary, type ProgressEvent, type Project, type Summary } from '../types.ts';
import { clusterKeywords } from './cluster.ts';
import { findConsolidations } from './consolidate.ts';
import { crawlSite } from './crawl.ts';
import { dfs, dfsConfigured, type DfsKeyword } from './dataforseo.ts';
import { embedTexts } from './embed.ts';
import { expandKeywords } from './expand.ts';
import { classifyIntent } from './intent.ts';
import { buildLinkGraph, planLinks } from './links.ts';
import { WEAK, buildMap, mapCoverage, scorePriorities } from './map.ts';
import { GENERIC, normalizeKeyword, stem, stems } from './text.ts';
import { understandSeed, understandSite, type Understanding } from './understand.ts';
import { Mat, centroid, normalize, topNeighbors, type Neighbor } from './vec.ts';

export interface RunOptions {
  recrawl: boolean;
  signal: AbortSignal;
  emit: (e: ProgressEvent) => void;
}

const MAX_KEYWORDS = 3500;
const MAX_TOPICS = 700;
/** Sample places. Their shared direction in embedding space is what a "location variant" keyword looks like. */
const GAMES = new Set(['roblox', 'blox', 'tarkov', 'fortnite', 'minecraft', 'xbox', 'playstation', 'ps3', 'ps4', 'ps5', 'nintendo', 'fallout', 'skyrim', 'warframe', 'runescape', 'osrs', 'palworld', 'terraria', 'gta', 'helldivers', 'stoneback', 'lyrics', 'imdb', 'wowhead']);
const PLACES = ['new york', 'london', 'chicago', 'los angeles', 'houston tx', 'california', 'toronto', 'sydney', 'dubai', 'mumbai', 'florida', 'uk', 'birmingham al', 'manchester', 'ohio', 'nashville tn', 'seattle', 'melbourne', 'karachi', 'dublin'];

export async function runPipeline(project: Project, opts: RunOptions): Promise<{ cost: number }> {
  const { emit, signal } = opts;
  const t0 = Date.now();
  const steps: Summary['steps'] = [];
  const warnings: string[] = [];
  let stepStart = t0;
  let stepName = '';
  const begin = (step: string, label: string, pct: number) => {
    const now = Date.now();
    if (stepName) steps.push({ step: stepName, ms: now - stepStart });
    stepName = step;
    stepStart = now;
    emit({ step, label, pct });
  };
  const check = () => {
    if (signal.aborted) throw new Error('cancelled');
  };

  const settings = project.settings;
  const market = MARKETS[settings.market] ?? MARKETS.us;
  const existing = project.mode === 'existing';

  // ── 1. Crawl ────────────────────────────────────────────────────────────────
  let pages: PageRecord[] = [];
  let homeUrl = '';
  if (existing) {
    const cachedCount = store.countPages(project.id);
    if (!opts.recrawl && cachedCount > 0) {
      begin('crawl', 'Loading the saved crawl', 2);
      pages = store.loadPages(project.id);
      homeUrl = pages.reduce((a, b) => (b.url.length < a.url.length ? b : a), pages[0]).url;
    } else {
      begin('crawl', 'Crawling the site', 1);
      let last = 0;
      const res = await crawlSite(project.domain, {
        maxPages: settings.maxPages,
        signal,
        onProgress: (done, queued, url) => {
          const now = Date.now();
          if (now - last < 150) return;
          last = now;
          emit({ step: 'crawl', label: 'Crawling the site', pct: 1 + Math.min(28, (done / settings.maxPages) * 28), detail: `${done} pages read, ${queued} discovered · ${new URL(url).pathname}` });
        },
      });
      pages = res.pages;
      homeUrl = res.start;
      if (!pages.length) throw new Error('No indexable HTML pages were found. The site may block crawlers or render its content with JavaScript only.');
      if (pages.length >= settings.maxPages) warnings.push(`The crawl stopped at the ${settings.maxPages}-page limit. Raise the limit in project settings to cover the whole site.`);
      if (!res.sitemapUrls) warnings.push('No XML sitemap was found, so pages were discovered by following links only.');
      store.savePages(project.id, pages);
    }
    const sorted = pages.map((p) => p.wordCount).sort((a, b) => a - b);
    if (sorted[Math.floor(sorted.length / 2)] < 60) warnings.push('Most pages have almost no text in their HTML. The site probably renders content with JavaScript, which this crawler does not execute, so results will be weak.');
  }
  check();

  // ── 2. Understand ───────────────────────────────────────────────────────────
  begin('understand', existing ? 'Learning what the site is about' : 'Reading your brief', 30);
  const u: Understanding = existing ? understandSite(pages, homeUrl, project.domain, settings, project.description) : understandSeed(project.seed, project.description, settings);
  const context = u.context;
  if (!context.centralEntity) throw new Error('Could not work out a central topic. Add a central entity in the project settings and run again.');

  // ── 3. Keyword research ─────────────────────────────────────────────────────
  begin('research', 'Researching keywords', 33);
  const kw = new Map<string, Keyword>();
  const upsert = (raw: string, source: string, weight: number, data?: Partial<DfsKeyword>) => {
    const k = normalizeKeyword(raw);
    if (!k || k.length < 3 || k.split(' ').length > 9) return;
    let e = kw.get(k);
    if (!e) {
      e = { kw: k, sources: [], volume: null, kd: null, cpc: null, intent: 'informational', weight: 0 };
      kw.set(k, e);
    }
    if (!e.sources.includes(source)) e.sources.push(source);
    e.weight += weight;
    if (data) {
      if (data.volume != null) e.volume = data.volume;
      if (data.kd != null) e.kd = data.kd;
      if (data.cpc != null) e.cpc = data.cpc;
      if (data.intent) (e as Keyword & { dfsIntent?: Intent }).dfsIntent = data.intent;
      if (data.rankUrl && (e.rankPos === undefined || (data.rankPos ?? 100) < e.rankPos)) {
        e.rankUrl = data.rankUrl;
        e.rankPos = data.rankPos;
      }
    }
  };
  for (const s of context.seeds) upsert(s, 'seed', 2);

  let cost = 0;
  const budget = BUDGETS[settings.budget] ?? BUDGETS.free;
  const useDfs = settings.budget !== 'free' && dfsConfigured();
  if (settings.budget !== 'free' && !dfsConfigured()) warnings.push('DataForSEO keys are not set, so this run used free sources only.');

  const jobs: Promise<void>[] = [];
  const dfsJob = async (name: string, source: string, weight: number, run: () => Promise<{ keywords: DfsKeyword[]; cost: number }>) => {
    try {
      const r = await run();
      cost += r.cost;
      for (const k of r.keywords) upsert(k.kw, source, weight, k);
      emit({ step: 'research', label: 'Researching keywords', pct: 38, detail: `${name}: ${r.keywords.length} keywords` });
    } catch (e) {
      if (signal.aborted) throw e;
      warnings.push(`${name} failed: ${(e as Error).message}`);
    }
  };
  const dfsMarket = { locationCode: market.locationCode, lang: market.lang };
  if (useDfs) {
    if (budget.suggestions) jobs.push(dfsJob('Keyword suggestions', 'dfs-suggest', 1, () => dfs.suggestions(context.centralEntity, dfsMarket, budget.suggestions, signal)));
    if (budget.related) jobs.push(dfsJob('Related searches', 'dfs-related', 1, () => dfs.related(context.centralEntity, dfsMarket, budget.related, signal)));
    if (existing && budget.ranked) {
      const host = new URL(homeUrl).host.replace(/^www\./, '');
      jobs.push(dfsJob('Ranked keywords', 'ranked', 1.5, () => dfs.ranked(host, dfsMarket, budget.ranked, signal)));
    }
  }
  let autoFailed = 0;
  if (settings.autocomplete) {
    jobs.push(
      (async () => {
        const r = await expandKeywords(context.seeds, market, (done, total) => emit({ step: 'research', label: 'Researching keywords', pct: 33 + (done / total) * 12, detail: `Autocomplete: ${done} of ${total} lookups` }), signal);
        for (const s of r.suggestions) upsert(s.kw, 'autocomplete', s.weight);
        autoFailed = r.failed;
        if (r.failed > r.requests * 0.5) warnings.push('Most autocomplete lookups failed. The search engines may be rate limiting this connection; try again in a few minutes.');
      })(),
    );
  }
  await Promise.all(jobs);
  check();
  void autoFailed;

  // What the site already says about itself is keyword evidence too.
  if (existing) {
    for (const p of pages) {
      if (u.kinds.get(p.url) === 'utility' || p.url === homeUrl) continue;
      const t = normalizeKeyword(u.cleanTitles.get(p.url) ?? '');
      const words = t.split(' ').length;
      if (words >= 2 && words <= 8) upsert(t, 'site', 0.6);
    }
  }

  // Volumes for keywords that came from free sources.
  if (useDfs && budget.overview) {
    const need = [...kw.values()].filter((k) => k.volume === null).sort((a, b) => b.weight - a.weight).slice(0, budget.overview);
    if (need.length >= 20) await dfsJob('Search volumes', 'autocomplete', 0, () => dfs.overview(need.map((k) => k.kw), dfsMarket, signal));
  }

  // Brand searches belong to the home page; they are not topics.
  let all = [...kw.values()].filter((k) => !k.kw.split(' ').some((t) => u.brandTokens.has(t)));
  // "Scrap metal" is also a thing in half a dozen games. Leave those out unless the site is about them.
  const said = new Set(stems(`${context.centralEntity} ${context.sourceContext} ${pages.map((p) => `${p.title} ${p.text}`).join(' ')}`));
  all = all.filter((k) => {
    const words = k.kw.split(' ');
    if (words.some((w) => GAMES.has(w) && !said.has(stem(w)))) return false;
    // measured as a search for one particular company or place, and the site never names it
    const elsewhere = existing && (k as Keyword & { dfsIntent?: Intent }).dfsIntent === 'navigational' && !k.sources.includes('seed') && !k.sources.includes('site');
    return !elsewhere || stems(k.kw).every((s) => said.has(s) || GENERIC.has(s));
  });
  for (const k of all) k.intent = (k as Keyword & { dfsIntent?: Intent }).dfsIntent ?? classifyIntent(k.kw);
  const value = (k: Keyword) => Math.log1p(k.volume ?? 0) * 2 + k.weight + (k.sources.includes('seed') ? 100 : 0) + (k.rankUrl ? 3 : 0);
  all.sort((a, b) => value(b) - value(a));
  if (all.length > MAX_KEYWORDS * 1.4) all = all.slice(0, Math.round(MAX_KEYWORDS * 1.4));
  if (all.length < 5) throw new Error('Keyword research returned almost nothing. Check your internet connection, or add a few subtopics to the project and run again.');

  // ── 4. Embeddings ───────────────────────────────────────────────────────────
  begin('embed', 'Reading meaning (local AI model)', 46);
  const pageTexts = pages.map((p) => `${u.cleanTitles.get(p.url) ?? p.title}. ${p.h1}. ${p.h2.slice(0, 8).join('. ')}. ${p.text.slice(0, 420)}`.slice(0, 720));
  const head = [context.centralEntity, `${context.centralEntity}. ${context.sourceContext}`, ...PLACES.map((p) => `${context.centralEntity} ${p}`)];
  const texts = [...head, ...all.map((k) => k.kw), ...pageTexts];
  let lastEmit = 0;
  const emb = await embedTexts(
    texts,
    (done, total) => {
      const now = Date.now();
      if (now - lastEmit < 200 && done < total) return;
      lastEmit = now;
      emit({ step: 'embed', label: 'Reading meaning (local AI model)', pct: 46 + (done / total) * 26, detail: `${done} of ${total} texts` });
    },
    signal,
  );
  const lexicalOnly = emb.engine === 'lexical-hash';
  if (lexicalOnly) warnings.push('The local embedding model could not be loaded, so matching fell back to wording only. Results are rougher than normal.');
  const dim = emb.mat.dim;
  const centralVec = emb.mat.row(0).slice();
  const contextVec = emb.mat.row(1).slice();
  const H = head.length;
  const kwAll = new Mat(all.length, dim, emb.mat.data.subarray(H * dim, (H + all.length) * dim));
  const pageMat = new Mat(pages.length, dim, emb.mat.data.subarray((H + all.length) * dim));

  // Relevance gate: keep keywords near the central entity or near what the site already covers.
  const contentIdx = pages.map((p, i) => (u.kinds.get(p.url) === 'utility' ? -1 : i)).filter((i) => i >= 0);
  const siteVec = contentIdx.length ? centroid(pageMat, contentIdx) : null;
  const minRel = lexicalOnly ? 0.04 : 0.24;
  const keepIdx: number[] = [];
  for (let i = 0; i < all.length; i++) {
    const k = all[i];
    const row = kwAll.row(i);
    let rel = 0;
    let siteRel = 0;
    for (let d = 0; d < dim; d++) {
      rel += row[d] * centralVec[d];
      if (siteVec) siteRel += row[d] * siteVec[d];
    }
    const trusted = k.sources.includes('seed') || k.sources.includes('site') || k.sources.includes('dfs-suggest');
    if (trusted || Math.max(rel, siteRel) >= minRel) keepIdx.push(i);
    if (keepIdx.length >= MAX_KEYWORDS) break;
  }
  const keywords = keepIdx.map((i) => all[i]);
  const kwMat = kwAll.subset(keepIdx);
  check();

  // ── 5. Cluster ──────────────────────────────────────────────────────────────
  begin('cluster', 'Grouping keywords into topics', 73);
  // Plain rewordings of the central entity belong to the home page, not to a topic.
  const centralStems = [...new Set(stems(context.centralEntity))].sort().join(' ');
  const rootMembers: number[] = [];
  const topicIdx: number[] = [];
  keywords.forEach((k, i) => ([...new Set(stems(k.kw))].sort().join(' ') === centralStems ? rootMembers : topicIdx).push(i));

  // Every keyword shares the central entity, which inflates all similarities. Remove that shared
  // component so that what is left is the part that tells topics apart.
  const mu = new Float32Array(dim);
  for (const i of topicIdx) {
    const row = kwMat.row(i);
    for (let d = 0; d < dim; d++) mu[d] += row[d];
  }
  for (let d = 0; d < dim; d++) mu[d] /= Math.max(1, topicIdx.length);
  const centred = new Mat(keywords.length, dim);
  for (let i = 0; i < keywords.length; i++) {
    const v = kwMat.row(i).slice();
    if (!lexicalOnly) for (let d = 0; d < dim; d++) v[d] -= mu[d];
    centred.setRow(i, normalize(v));
  }
  let geoVec: Float32Array | null = null;
  if (!lexicalOnly) {
    geoVec = new Float32Array(dim);
    for (let p = 0; p < PLACES.length; p++) {
      const row = emb.mat.row(2 + p);
      for (let d = 0; d < dim; d++) geoVec[d] += row[d] - mu[d];
    }
    normalize(geoVec);
  }

  const sub = centred.subset(topicIdx);
  let clusters = (
    await clusterKeywords(
      sub,
      topicIdx.map((i) => Math.log1p(keywords[i].volume ?? 0) + keywords[i].weight),
      lexicalOnly ? { threshold: 0.5, joinThreshold: 0.45, mergeThreshold: 0.7, maxSize: 40 } : { threshold: 0.52, joinThreshold: 0.47, mergeThreshold: 0.62, maxSize: 40 },
      signal,
    )
  ).map((c) => c.map((i) => topicIdx[i]));

  // A keyword that stands alone, has no measured demand and was barely suggested is noise.
  if (clusters.length > 40) {
    clusters = clusters.filter((c) => {
      if (c.length > 1) return true;
      const k = keywords[c[0]];
      if (k.sources.some((s) => s === 'seed' || s === 'site' || s === 'ranked')) return true;
      return (k.volume ?? 0) >= 20 || k.weight >= 0.5;
    });
  }
  if (clusters.length > MAX_TOPICS) {
    const worth = (c: number[]) => c.reduce((s, m) => s + value(keywords[m]), 0) + (c.length > 1 ? 1000 : 0);
    clusters = clusters.sort((a, b) => worth(b) - worth(a)).slice(0, MAX_TOPICS);
  }

  // ── 6. Map ──────────────────────────────────────────────────────────────────
  begin('map', 'Building the topical map', 82);
  const built = buildMap({ context, keywords, raw: kwMat, centred, clusters, rootMembers, centralVec, contextVec, geoVec, localSite: context.siteType === 'Local service business' });
  context.notes.push(...built.notes);
  const nodes = built.nodes;
  // Pages get the same treatment as keywords: remove what all of them share before comparing topics.
  const pageCentred = new Mat(pages.length, dim);
  if (pages.length) {
    const pmu = new Float32Array(dim);
    const src = contentIdx.length ? contentIdx : pages.map((_, i) => i);
    for (const i of src) {
      const row = pageMat.row(i);
      for (let d = 0; d < dim; d++) pmu[d] += row[d] / src.length;
    }
    for (let i = 0; i < pages.length; i++) {
      const v = pageMat.row(i).slice();
      if (!lexicalOnly) for (let d = 0; d < dim; d++) v[d] -= pmu[d];
      pageCentred.setRow(i, normalize(v));
    }
  }
  const graph = buildLinkGraph(pages);
  const coverage = await mapCoverage(nodes, built.vecs, built.cvecs, pages, pageMat, pageCentred, u.cleanTitles, homeUrl, lexicalOnly, context.centralEntity, graph.pagerank);
  const placeless = /^(Publisher|Software)/.test(context.siteType);
  scorePriorities(nodes, placeless);
  check();

  // ── 7. Internal links ───────────────────────────────────────────────────────
  begin('links', 'Planning internal links', 87);
  let neighbors: Neighbor[][] = [];
  if (pages.length) {
    neighbors = await topNeighbors(pageMat, 12, lexicalOnly ? 0.3 : 0.5, (done) =>
      emit({ step: 'links', label: 'Planning internal links', pct: 87 + (done / pages.length) * 5, detail: `Comparing pages: ${done} of ${pages.length}` }),
    );
  }
  const links = planLinks({ nodes, centralEntity: context.centralEntity, nodeVecs: built.cvecs, lexicalOnly, pages, pageNeighbors: neighbors, pageNode: coverage.pageNode, kinds: u.kinds, cleanTitles: u.cleanTitles, graph });
  check();

  // ── 8. Consolidation ────────────────────────────────────────────────────────
  begin('consolidate', 'Looking for pages to combine', 94);
  const rankedCount = new Map<string, number>();
  const loose = (url: string) => url.replace(/\/$/, '').replace(/^http:/, 'https:').replace('://www.', '://');
  const byLoose = new Map(pages.map((p) => [loose(p.url), p.url]));
  for (const k of all) {
    if (!k.rankUrl) continue;
    const url = byLoose.get(loose(k.rankUrl));
    if (url) rankedCount.set(url, (rankedCount.get(url) ?? 0) + 1);
  }
  const merges = pages.length
    ? findConsolidations({ pages, pageNeighbors: neighbors, pageNode: coverage.pageNode, pageScore: coverage.pageScore, nodes, kinds: u.kinds, cleanTitles: u.cleanTitles, graph, rankedCount, homeUrl, lexicalOnly })
    : [];

  // ── 9. Page inventory ───────────────────────────────────────────────────────
  begin('save', 'Saving results', 97);
  const clickDepth = new Int32Array(pages.length).fill(-1);
  if (pages.length) {
    const idx = new Map(pages.map((p, i) => [p.url, i]));
    const start = idx.get(homeUrl);
    if (start !== undefined) {
      clickDepth[start] = 0;
      const queue = [start];
      for (let q = 0; q < queue.length; q++) {
        const i = queue[q];
        for (const l of pages[i].links) {
          const j = idx.get(l.to);
          if (j !== undefined && clickDepth[j] < 0) {
            clickDepth[j] = clickDepth[i] + 1;
            queue.push(j);
          }
        }
      }
    }
  }
  const pageSummaries: PageSummary[] = pages.map((p, i) => {
    const kind = u.kinds.get(p.url) ?? 'content';
    const nodeI = p.url === homeUrl ? nodes.findIndex((n) => n.level === 'root') : coverage.pageScore[i] >= WEAK ? coverage.pageNode[i] : -1;
    const flags: string[] = [];
    if (graph.inlinks[i] === 0 && p.url !== homeUrl) flags.push('orphan');
    if (kind === 'content' && p.wordCount < 250 && p.url !== homeUrl) flags.push('thin');
    if (kind === 'content' && nodeI < 0) flags.push('off-map');
    if (clickDepth[i] >= 4) flags.push('deep');
    return {
      url: p.url,
      title: u.cleanTitles.get(p.url) ?? p.title,
      h1: p.h1,
      wordCount: p.wordCount,
      depth: clickDepth[i],
      inlinks: graph.inlinks[i],
      contentInlinks: graph.contentInlinks[i],
      outlinks: graph.outlinks[i],
      pagerank: Math.round(graph.pagerank[i] * pages.length * 100) / 100,
      nodeId: nodeI >= 0 ? nodes[nodeI].id : null,
      nodeCode: nodeI >= 0 ? nodes[nodeI].code : null,
      nodeTitle: nodeI >= 0 ? nodes[nodeI].title : null,
      matchScore: Math.round(coverage.pageScore[i] * 100) / 100,
      kind,
      flags,
      rankedKeywords: rankedCount.get(p.url) ?? 0,
    };
  });

  const codeOf = new Map(pageSummaries.map((p) => [p.url, p.nodeCode]));
  for (const l of links) {
    l.fromCode = codeOf.get(l.from) ?? null;
    l.toCode = codeOf.get(l.to) ?? null;
  }
  const topics = nodes.filter((n) => n.level !== 'root');
  const covered = topics.filter((n) => n.status === 'covered').length;
  const weak = topics.filter((n) => n.status === 'weak').length;
  steps.push({ step: stepName, ms: Date.now() - stepStart });
  const summary: Summary = {
    context,
    embedder: emb.engine,
    counts: {
      pages: pages.length,
      keywords: keywords.length,
      pillars: nodes.filter((n) => n.level === 'pillar').length,
      topics: topics.length,
      covered,
      weak,
      gaps: topics.length - covered - weak,
      links: links.length,
      merges: merges.length,
      orphans: pageSummaries.filter((p) => p.flags.includes('orphan')).length,
      thin: pageSummaries.filter((p) => p.flags.includes('thin')).length,
      offMap: pageSummaries.filter((p) => p.flags.includes('off-map')).length,
    },
    coverage: topics.length ? (covered + weak * 0.5) / topics.length : 0,
    cost: Math.round(cost * 10000) / 10000,
    durationMs: Date.now() - t0,
    steps,
    warnings,
  };

  store.putResults(project.id, { summary, map: nodes, pages: pageSummaries, links, merges });
  return { cost };
}
