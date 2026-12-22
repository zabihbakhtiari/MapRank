import { MAX, researchRows } from '../config.ts';
import { store } from '../db.ts';
import { MARKETS, type Excluded, type Fit, type Intent, type Keyword, type PageRecord, type PageSummary, type Place, type ProgressEvent, type Project, type Quality, type RivalRow, type SerpCheck, type Summary, type VolumePlace } from '../types.ts';
import { knowBusiness, rolesOf, type Role } from './business.ts';
import { clusterKeywords } from './cluster.ts';
import { findConsolidations } from './consolidate.ts';
import { crawlSite } from './crawl.ts';
import { dfs, dfsConfigured, type DfsKeyword } from './dataforseo.ts';
import { decide, validate } from './decide.ts';
import { embedTexts } from './embed.ts';
import { expandKeywords } from './expand.ts';
import { siteKey } from './extract.ts';
import { classifyIntent } from './intent.ts';
import { buildLinkGraph, planLinks } from './links.ts';
import { WEAK, buildMap, mapCoverage, scorePriorities } from './map.ts';
import { isoOf } from './places.ts';
import { filterReason, makeJudge, type Judgement } from './relevance.ts';
import { classifyRivals } from './rivals.ts';
import { applySerp, checkOnGoogle } from './serpcheck.ts';
import { NEAR_ME, gist, normalizeKeyword, stems } from './text.ts';
import { slugPhrase, understandSeed, understandSite, type Understanding } from './understand.ts';
import { Mat, centroid, normalize, topNeighbors, type Neighbor } from './vec.ts';

export interface RunOptions {
  recrawl: boolean;
  /** Use the keywords of the last run again. Nothing is bought. */
  reuse?: boolean;
  signal: AbortSignal;
  emit: (e: ProgressEvent) => void;
}

const MAX_KEYWORDS = 3500;
const MAX_TOPICS = 700;

/** Raw keyword research, kept so a map can be rebuilt without paying again. */
export interface Research {
  at: number;
  market: string;
  asked: number;
  cost: number;
  rows: Keyword[];
  places: VolumePlace[];
}

/** Maps made before research was kept still hold their strongest keywords. */
function earlierResearch(projectId: string, market: string, at: number): Research | null {
  const nodes = store.getResult<{ primaryKeyword: string; keywords: { kw: string; volume: number | null; kd: number | null; intent: Intent; rankUrl?: string; rankPos?: number }[] }[]>(projectId, 'map');
  if (!nodes) return null;
  const rows = new Map<string, Keyword>();
  for (const n of nodes) for (const k of n.keywords) if (!rows.has(k.kw)) rows.set(k.kw, { kw: k.kw, sources: ['earlier'], volume: k.volume, kd: k.kd, cpc: null, intent: k.intent, weight: 1, told: k.volume !== null ? k.intent : undefined, rankUrl: k.rankUrl, rankPos: k.rankPos });
  return rows.size ? { at, market, asked: rows.size, cost: 0, rows: [...rows.values()], places: [] } : null;
}
export const hasResearch = (projectId: string) => store.getResult(projectId, 'research') !== null || store.getResult(projectId, 'map') !== null;

export async function runPipeline(project: Project, opts: RunOptions): Promise<{ cost: number; got: Record<string, number>; parts: NonNullable<ProgressEvent['parts']> }> {
  const { signal } = opts;
  const t0 = Date.now();
  const steps: Summary['steps'] = [];
  const warnings: string[] = [];
  let stepStart = t0;
  let stepName = '';
  const parts: NonNullable<ProgressEvent['parts']> = {};
  const emit = (e: ProgressEvent) => opts.emit({ ...e, parts: { ...parts } });
  const begin = (step: string, label: string, pct: number) => {
    const now = Date.now();
    if (stepName) {
      steps.push({ step: stepName, ms: now - stepStart });
      if (parts[stepName] === 'running') parts[stepName] = 'done';
    }
    stepName = step;
    stepStart = now;
    parts[step] = 'running';
    emit({ step, label, pct });
  };
  const skip = (step: string) => void (parts[step] = 'skipped');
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

  const roles = existing ? rolesOf(pages, u.kinds, homeUrl, u.cleanTitles) : new Map<string, Role>();
  const known = await knowBusiness(project, context, pages, roles, u.cleanTitles);
  const { business, places } = known;
  const mainArea: Place | null = business.areas[0] ?? null;
  const own = existing ? siteKey(new URL(homeUrl).host) : null;
  if (business.areasFrom === 'site') context.notes.push(`Works in ${mainArea!.name}${mainArea!.region ? `, ${mainArea!.region}` : ''}, judging by the pages on the site. Change it in project settings if that is wrong.`);
  const words = store.getStates(project.id, 'keyword');
  const kept = new Set([...words].filter(([, v]) => v === 'done').map(([k]) => k));
  const rejected = new Set([...words].filter(([, v]) => v === 'dismissed' || v === 'deleted').map(([k]) => k));
  const rivalStates = store.getStates(project.id, 'rival');
  const oldRivals = store.getResult<RivalRow[]>(project.id, 'rivals') ?? [];
  const judge = (rivals: RivalRow[]) =>
    makeJudge({ known, context, settings, pages, roles, titles: u.cleanTitles, brandTokens: u.brandTokens, kept, rejected, rivals: rivals.filter((r) => r.kind === 'direct').map((r) => r.domain) });
  let rivals = oldRivals;
  let judged = judge(rivals);

  // ── 3. Keyword research ─────────────────────────────────────────────────────
  let research: Research | null = null;
  if (opts.reuse) research = store.getResult<Research>(project.id, 'research') ?? earlierResearch(project.id, settings.market, project.analyzedAt ?? Date.now());
  const reused = research !== null;
  const kw = new Map<string, Keyword>();
  const upsert = (raw: string, source: string, weight: number, data?: Partial<DfsKeyword>): Keyword | null => {
    const k = normalizeKeyword(raw).replace(/\bnear (?:ne|mw)\b/, 'near me');
    if (!k || k.length < 3 || k.split(' ').length > 10) return null;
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
      if (data.intent) e.told = data.intent;
      if (data.features?.length) e.features = data.features;
      if (data.updated) e.updated = data.updated;
      if (data.rankUrl && (e.rankPos === undefined || (data.rankPos ?? 100) < e.rankPos)) {
        e.rankUrl = data.rankUrl;
        e.rankPos = data.rankPos;
      }
    }
    return e;
  };

  let cost = 0;
  const rows = researchRows(settings, project.mode);
  const useDfs = !reused && settings.budget !== 'free' && dfsConfigured();
  const dfsMarket = { locationCode: market.locationCode, lang: market.lang };
  const volumes: VolumePlace[] = research?.places ?? [];
  const asked = settings.keywordLimit ?? rows.ranked + rows.suggestions + rows.related + rows.overview;
  const save = () => {
    const r: Research = { at: Date.now(), market: settings.market, asked, cost: Math.round(cost * 1e4) / 1e4, rows: [...kw.values()], places: volumes };
    store.putResults(project.id, { research: r });
    return r;
  };

  if (research) {
    begin('research', 'Using the saved keywords', 36);
    // page titles were once saved as keywords; nobody searches for those
    const titles = new Set(pages.map((p) => normalizeKeyword(u.cleanTitles.get(p.url) ?? '')));
    for (const r of research.rows) if (r.volume !== null || r.rankPos || !titles.has(r.kw)) kw.set(r.kw, { ...r });
    for (const s of context.seeds) upsert(s, 'seed', 0);
    skip('rivals');
    skip('volumes');
  } else {
    begin('research', 'Researching keywords', 33);
    if (settings.budget !== 'free' && !dfsConfigured()) warnings.push('DataForSEO keys are not set, so this run used free sources only.');
    for (const s of context.seeds) upsert(s, 'seed', 2);
    // a local business is searched for with its town, so that is where the questions start
    const localSeeds = mainArea ? [`${context.centralEntity} ${mainArea.name.toLowerCase()}`] : [];
    const serviceSeeds = business.services.map((s) => normalizeKeyword(s.name)).filter((s) => s.split(' ').length > 1 && s !== context.centralEntity);
    const seeds = [...new Set([...localSeeds, ...serviceSeeds])];

    const work: Promise<void>[] = [];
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
    if (useDfs) {
      // the volume and difficulty limits are applied at the source too, so nothing outside them is paid for
      const limits: unknown[] = [];
      const limit = (path: string, op: string, v: number) => limits.push(...(limits.length ? ['and'] : []), [path, op, v]);
      if (settings.minVolume) limit('keyword_info.search_volume', '>=', settings.minVolume);
      if (settings.minKd) limit('keyword_properties.keyword_difficulty', '>=', settings.minKd);
      if (settings.maxKd !== undefined && settings.maxKd < 100) limit('keyword_properties.keyword_difficulty', '<=', settings.maxKd);
      if (rows.suggestions) work.push(dfsJob('Searches around the main topic', 'dfs-suggest', 1, () => dfs.suggestions(context.centralEntity, dfsMarket, rows.suggestions, signal, limits)));
      if (rows.related) work.push(dfsJob('Related searches', 'dfs-related', 1, () => dfs.related(context.centralEntity, dfsMarket, Math.min(1000, rows.related), signal)));
      if (own && rows.ranked) work.push(dfsJob('Searches the site ranks for', 'ranked', 1.5, () => dfs.ranked(own, dfsMarket, rows.ranked, signal)));
      for (const s of seeds.slice(0, rows.seeds)) work.push(dfsJob(`Searches around “${s}”`, 'dfs-service', 1.2, () => dfs.suggestions(s, dfsMarket, rows.seedRows, signal, limits)));
    }
    if (settings.autocomplete) {
      work.push(
        (async () => {
          const r = await expandKeywords([...new Set([...localSeeds, ...context.seeds, ...serviceSeeds.slice(0, 6)])], market, (done, total) => emit({ step: 'research', label: 'Researching keywords', pct: 33 + (done / total) * 6, detail: `Autocomplete: ${done} of ${total} lookups` }), signal, business.kind === 'service');
          for (const s of r.suggestions) upsert(s.kw, 'autocomplete', s.weight);
          if (r.failed > r.requests * 0.5) warnings.push('Most autocomplete lookups failed. The search engines may be rate limiting this connection; try again in a few minutes.');
        })(),
      );
    }
    await Promise.all(work);
    check();
    if (useDfs && rows.overview) {
      const need = [...kw.values()].filter((k) => k.volume === null && judged.words(k).fit !== 'irrelevant').sort((a, b) => b.weight - a.weight).slice(0, rows.overview);
      for (let i = 0; i < need.length; i += 700) if (need.length >= 20) await dfsJob('Search volumes', 'overview', 0, () => dfs.overview(need.slice(i, i + 700).map((k) => k.kw), dfsMarket, signal));
    }
    if (useDfs) volumes.push({ code: market.locationCode, name: market.label, type: 'country', provider: 'DataForSEO', method: 'Labs, monthly average of the last 12 months', lang: market.lang, at: Date.now() });
    // from here on a cancelled run can be continued without paying for the keywords again
    save();
    check();

    // ── 3b. Competitors ───────────────────────────────────────────────────────
    if (useDfs && rows.rivals) {
      begin('rivals', 'Finding competitors', 40);
      try {
        const best = [...kw.values()].filter((k) => judged.words(k).fit !== 'irrelevant').sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0)).slice(0, 150).map((k) => k.kw);
        if (best.length >= 5) {
          const r = await dfs.rivals(best, dfsMarket, rows.rivals + 1);
          cost += r.cost;
          const theirs = r.rows.filter((x) => x.domain && x.domain !== own && !(own && x.domain.endsWith(`.${own}`))).slice(0, rows.rivals);
          const fresh = await classifyRivals(theirs, business, context.centralEntity, best.length, { looks: Math.min(rows.rivals, 60), signal });
          const listed = new Set(fresh.map((x) => x.domain));
          rivals = [...fresh, ...oldRivals.filter((x) => !listed.has(x.domain) && (x.from === 'you' || rivalStates.has(x.domain)))];
          store.putResults(project.id, { rivals });
          if (theirs.length < rows.rivals) warnings.push(`You asked for ${rows.rivals} competitors. Google shows ${theirs.length} for these searches, so that is the whole list.`);
        }
      } catch (e) {
        if (signal.aborted) throw e;
        parts.rivals = 'failed';
        warnings.push(`Finding competitors failed: ${(e as Error).message}`);
      }
      const chosen = rivals.filter((r) => rivalStates.get(r.domain) !== 'dismissed' && (rivalStates.has(r.domain) || r.kind === 'direct')).sort((a, b) => Number(rivalStates.get(b.domain) === 'starred') - Number(rivalStates.get(a.domain) === 'starred') || b.keywords - a.keywords).slice(0, rows.gaps);
      for (const r of chosen) {
        check();
        emit({ step: 'rivals', label: 'Comparing with competitors', pct: 42, detail: r.domain });
        try {
          const g = own ? await dfs.gap(r.domain, own, dfsMarket, rows.gapRows) : await dfs.ranked(r.domain, dfsMarket, rows.gapRows, signal);
          cost += g.cost;
          for (const k of g.keywords) {
            const { rankUrl, rankPos, ...rest } = k;
            const e = upsert(k.kw, 'rival', 0.8, rest);
            if (e && rankPos && (!e.rival || rankPos < e.rival.position)) e.rival = { domain: r.domain, position: rankPos, url: rankUrl ?? '' };
          }
        } catch (e) {
          if (signal.aborted) throw e;
          warnings.push(`Comparing with ${r.domain} failed: ${(e as Error).message}`);
        }
      }
      judged = judge(rivals);
      save();
    } else skip('rivals');
  }
  check();

  // What the site already says about itself is keyword evidence too.
  if (existing) {
    for (const p of pages) {
      const role = roles.get(p.url);
      if (role === 'location') {
        // named after its town, not after its whole title
        const town = places.spot(slugPhrase(p.url)).find((x) => business.served.includes(x.name.toLowerCase()));
        if (town) upsert(`${context.centralEntity} ${town.name}`, 'site', 0.6);
        continue;
      }
      if (!['service', 'pricing', 'article'].includes(role ?? '')) continue;
      // "Cable scrap price - stripped and insulated" is searched for as its first half
      const t = normalizeKeyword((u.cleanTitles.get(p.url) ?? '').split(/\s[-–—|]\s|[:|?]\s*/)[0]);
      const count = t.split(' ').length;
      if (count >= 2 && count <= 8) upsert(t, 'site', 0.6);
    }
  }

  // ── 3c. Which keywords belong here? ─────────────────────────────────────────
  begin('relevance', 'Checking every keyword against the business', 44);
  const excluded: Excluded[] = [];
  const leave = (k: Keyword, j: Pick<Judgement, 'why' | 'reason'>) =>
    excluded.push({ kw: k.kw, volume: k.volume, ...(k.at ? { local: Object.values(k.at)[0] ?? null } : {}), kd: k.kd, intent: k.intent, why: j.why, reason: j.reason });
  const original = kw.size;
  const verdicts = new Map<string, Judgement>();
  let all: Keyword[] = [];
  for (const k of kw.values()) {
    k.intent = k.told ?? classifyIntent(k.kw);
    const j = judged.words(k);
    if (j.fit === 'irrelevant') leave(k, j);
    else {
      verdicts.set(k.kw, j);
      all.push(k);
    }
  }
  // once Google has named a company, every search with that name goes with it
  const brands = excluded.filter((x) => x.why === 'brand').map((x) => judged.strange(gist(x.kw))).filter((w) => w.length);
  all = all.filter((k) => {
    const j = verdicts.get(k.kw)!;
    const name = j.why === 'kept' ? undefined : brands.find((b) => b.every((w) => j.about.includes(w)));
    if (!name) return true;
    leave(k, { why: 'brand', reason: `“${name.join(' ')}” is the name of another company.` });
    verdicts.delete(k.kw);
    return false;
  });
  const value = (k: Keyword) => Math.log1p(k.volume ?? 0) * 2 + k.weight + (k.sources.includes('seed') ? 100 : 0) + (k.rankUrl ? 3 : 0);
  all.sort((a, b) => value(b) - value(a));
  const most = Math.max(MAX_KEYWORDS, Math.min(MAX.keywords, asked));
  if (all.length > most * 1.4) {
    warnings.push(`${all.length.toLocaleString('en-US')} keywords fit the business. The map uses the strongest ${Math.round(most * 1.4).toLocaleString('en-US')}.`);
    all = all.slice(0, Math.round(most * 1.4));
  }
  if (all.length < 5) throw new Error('Almost no keyword fits the business as it is described now. Check the main topic, the area and what the business does not offer in the project settings, then run again.');

  // ── 4. Embeddings ───────────────────────────────────────────────────────────
  begin('embed', 'Reading meaning (local AI model)', 46);
  const pageTexts = pages.map((p) => `${u.cleanTitles.get(p.url) ?? p.title}. ${p.h1}. ${p.h2.slice(0, 8).join('. ')}. ${p.text.slice(0, 420)}`.slice(0, 720));
  const offers = [...new Set([...business.services.map((s) => s.name), ...(settings.subtopics ?? [])])].slice(0, 80);
  const head = [context.centralEntity, `${context.centralEntity}. ${context.sourceContext}`, ...offers];
  const rests = all.map((k) => judged.rest(verdicts.get(k.kw)!, k.kw));
  const restAt = new Map([...new Set(rests.filter(Boolean))].map((r, i) => [r, i]));
  const texts = [...head, ...all.map((k) => k.kw), ...pageTexts, ...restAt.keys()];
  let lastEmit = 0;
  const emb = await embedTexts(
    texts,
    (done, total) => {
      const now = Date.now();
      if (now - lastEmit < 200 && done < total) return;
      lastEmit = now;
      emit({ step: 'embed', label: 'Reading meaning (local AI model)', pct: 46 + (done / total) * 22, detail: `${done} of ${total} texts` });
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
  const pageMat = new Mat(pages.length, dim, emb.mat.data.subarray((H + all.length) * dim, (H + all.length + pages.length) * dim));
  const restFrom = H + all.length + pages.length;
  const contentIdx = pages.map((p, i) => (['utility', 'media'].includes(roles.get(p.url) ?? '') ? -1 : i)).filter((i) => i >= 0);

  // a real service is asked for in several ways ("caravan towing", "caravan transport"), a company name in one
  const ways = new Map<string, Set<string>>();
  for (const k of all) {
    const { about } = verdicts.get(k.kw)!;
    const key = [...about].sort().join(' ');
    for (const w of about) ways.set(w, (ways.get(w) ?? new Set()).add(key));
  }

  const keepIdx: number[] = [];
  const fits = new Map<string, Keyword & { fit?: Fit; note?: string; ask?: boolean }>();
  for (let i = 0; i < all.length; i++) {
    const k = all[i];
    // likeness to the closest thing the business offers, not to the average of everything
    let like = Mat.sim(kwAll, i, emb.mat, 0);
    for (let o = 2; o < H; o++) like = Math.max(like, Mat.sim(kwAll, i, emb.mat, o));
    let rest = 1;
    const r = restAt.get(rests[i]);
    if (r !== undefined) {
      rest = 0;
      for (let o = 2; o < H; o++) rest = Math.max(rest, Mat.sim(emb.mat, restFrom + r, emb.mat, o));
      if (H === 2) rest = Mat.sim(emb.mat, restFrom + r, emb.mat, 1);
    }
    const before = verdicts.get(k.kw)!;
    const j = judged.meaning(before, k, like, rest, lexicalOnly, judged.strange(before.about).every((w) => (ways.get(w)?.size ?? 0) < 2));
    verdicts.set(k.kw, j);
    if (j.fit === 'irrelevant') {
      leave(k, j);
      continue;
    }
    const filtered = kept.has(k.kw) || k.sources.includes('seed') ? null : filterReason(k, settings, false);
    if (filtered) {
      leave(k, { why: 'filtered', reason: filtered });
      continue;
    }
    keepIdx.push(i);
  }
  check();
  if (keepIdx.length < 5) throw new Error('Almost no keyword is left after the checks and your filters. Loosen the filters or correct the business details in the project settings, then run again.');
  const keywords = keepIdx.map((i) => all[i]);
  const kwMat = kwAll.subset(keepIdx);

  // ── 4b. Volumes where the customers are ─────────────────────────────────────
  const targets: Place[] = settings.localVolumes === false ? [] : business.areas.filter((a) => a.code > 0).slice(0, MAX.areas);
  const others = settings.geoMode === 'international' ? (settings.countries ?? []).filter((c) => c !== settings.market && MARKETS[c]).slice(0, MAX.countries) : [];
  if (useDfs && (targets.length || others.length)) {
    begin('volumes', 'Looking up local search volumes', 69);
    // the order of `at` matters: the main area comes first
    const list = keywords.map((k) => k.kw);
    for (const t of targets) {
      check();
      emit({ step: 'volumes', label: 'Looking up local search volumes', pct: 70, detail: t.name });
      try {
        const r = await dfs.volumesAt(list, t.code, market.lang, signal);
        cost += r.cost;
        for (const k of keywords) (k.at ??= {})[t.code] = r.found.get(k.kw) ?? null;
        volumes.push({ code: t.code, name: t.name, type: t.type, provider: 'Google Ads through DataForSEO', method: 'Keyword planner, monthly average of the last 12 months', lang: market.lang, at: Date.now() });
      } catch (e) {
        if (signal.aborted) throw e;
        parts.volumes = 'failed';
        warnings.push(`Search volumes for ${t.name} could not be read: ${(e as Error).message}. Numbers for ${market.label} are shown instead.`);
      }
    }
    for (const c of others) {
      check();
      const m = MARKETS[c];
      emit({ step: 'volumes', label: 'Looking up volumes in other countries', pct: 71, detail: m.label });
      try {
        const got = new Map<string, number | null>();
        for (let i = 0; i < list.length; i += 700) {
          const r = await dfs.overview(list.slice(i, i + 700), { locationCode: m.locationCode, lang: m.lang }, signal);
          cost += r.cost;
          for (const k of r.keywords) got.set(k.kw, k.volume);
        }
        // the first country keeps its own number in front
        for (const k of keywords) (k.at ??= { [market.locationCode]: k.volume })[m.locationCode] = got.get(k.kw) ?? null;
        volumes.push({ code: m.locationCode, name: m.label, type: 'country', provider: 'DataForSEO', method: 'Labs, monthly average of the last 12 months', lang: m.lang, at: Date.now() });
      } catch (e) {
        if (signal.aborted) throw e;
        parts.volumes = 'failed';
        warnings.push(`Volumes for ${m.label} could not be read: ${(e as Error).message}`);
      }
    }
    save();
  } else if (!reused) skip('volumes');
  for (const k of keywords) {
    const j = verdicts.get(k.kw)!;
    fits.set(k.kw, { ...k, fit: j.fit, note: j.reason, ask: j.why === 'ask' });
  }

  // ── 5. Cluster ──────────────────────────────────────────────────────────────
  begin('cluster', 'Grouping keywords into topics', 73);
  // One need, one group: word order, "near me", filler and synonyms do not make a new topic.
  const central = new Set(gist(context.centralEntity));
  const counts = new Map<string, number>();
  for (const p of pages) for (const w of new Set(gist(`${u.cleanTitles.get(p.url) ?? ''} ${p.h1}`))) if (central.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  // the word that names the service: "tow" in "tow truck"
  const core = [...central].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0];
  const rootMembers: number[] = [];
  const townOf = new Map<string, number[]>();
  const groups = new Map<string, number[]>();
  keywords.forEach((k, i) => {
    const j = verdicts.get(k.kw)!;
    // only a business that goes to its customers has towns to list
    const town = ['publisher', 'software'].includes(business.kind) ? null : j.place.cls === 'served' || j.place.cls === 'region' || (j.place.cls === 'target' && business.areas.length > 1) ? j.place.name : null;
    const rest = j.about.filter((w) => !central.has(w));
    if (town && !rest.length) {
      townOf.set(town, [...(townOf.get(town) ?? []), i]);
      return;
    }
    if (!rest.length && (j.about.includes(core) || (!j.about.length && NEAR_ME.test(k.kw)) || normalizeKeyword(k.kw) === context.centralEntity)) {
      rootMembers.push(i);
      return;
    }
    const key = rest.length ? [...rest].sort().join(' ') : [...j.about].sort().join(' ') || k.kw;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const towns = [...townOf].map(([name, members]) => ({ name, members }));
  // every group is represented by its strongest member
  const reps = [...groups.values()].map((g) => g.sort((a, b) => value(keywords[b]) - value(keywords[a])));

  // Every keyword shares the central entity, which inflates all similarities. Remove that shared
  // component so that what is left is the part that tells topics apart.
  const mu = new Float32Array(dim);
  for (const g of reps) {
    const row = kwMat.row(g[0]);
    for (let d = 0; d < dim; d++) mu[d] += row[d];
  }
  for (let d = 0; d < dim; d++) mu[d] /= Math.max(1, reps.length);
  const centred = new Mat(keywords.length, dim);
  for (let i = 0; i < keywords.length; i++) {
    const v = kwMat.row(i).slice();
    if (!lexicalOnly) for (let d = 0; d < dim; d++) v[d] -= mu[d];
    centred.setRow(i, normalize(v));
  }
  const sub = centred.subset(reps.map((g) => g[0]));
  let clusters = (
    await clusterKeywords(
      sub,
      reps.map((g) => Math.log1p(keywords[g[0]].volume ?? 0) + keywords[g[0]].weight),
      lexicalOnly ? { threshold: 0.5, joinThreshold: 0.45, mergeThreshold: 0.7, maxSize: 40 } : { threshold: 0.54, joinThreshold: 0.48, mergeThreshold: 0.64, maxSize: 40 },
      signal,
    )
  ).map((c) => c.flatMap((i) => reps[i]));

  // A keyword that stands alone, has no measured demand and was barely suggested is noise.
  if (clusters.length > 40) {
    clusters = clusters.filter((c) => {
      if (c.length > 1) return true;
      const k = keywords[c[0]];
      if (kept.has(k.kw) || k.sources.some((s) => s === 'seed' || s === 'site' || s === 'ranked')) return true;
      if ((k.volume ?? 0) >= 20 || k.weight >= 0.5) return true;
      leave(k, { why: 'filtered', reason: 'Stands alone and has no measured searches.' });
      return false;
    });
  }
  if (clusters.length > MAX_TOPICS) {
    const worth = (c: number[]) => c.reduce((s, m) => s + value(keywords[m]), 0) + (c.length > 1 ? 1000 : 0);
    warnings.push(`${clusters.length} topics were found. The map shows the strongest ${MAX_TOPICS}.`);
    clusters = clusters.sort((a, b) => worth(b) - worth(a)).slice(0, MAX_TOPICS);
  }

  // ── 6. Map ──────────────────────────────────────────────────────────────────
  begin('map', 'Building the topical map', 82);
  const built = buildMap({ context, keywords, raw: kwMat, centred, clusters, towns, rootMembers, centralVec, contextVec, localSite: business.kind === 'service', area: mainArea?.name.toLowerCase() ?? '' });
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
  const coverage = await mapCoverage(nodes, built.vecs, built.cvecs, pages, pageMat, pageCentred, u.cleanTitles, homeUrl, lexicalOnly, context.centralEntity, graph.pagerank, roles);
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
  for (const k of kw.values()) {
    if (!k.rankUrl) continue;
    const url = byLoose.get(loose(k.rankUrl));
    if (url) rankedCount.set(url, (rankedCount.get(url) ?? 0) + 1);
  }
  const merges = pages.length
    ? findConsolidations({ pages, pageNeighbors: neighbors, pageNode: coverage.pageNode, pageScore: coverage.pageScore, nodes, kinds: u.kinds, cleanTitles: u.cleanTitles, graph, rankedCount, homeUrl, lexicalOnly })
    : [];

  // ── 9. Page inventory ───────────────────────────────────────────────────────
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

  // ── 10. Advice, evidence and the final check ────────────────────────────────
  begin('audit', 'Searching the site for every topic', 95);
  await decide({ nodes, context, business, keywords: fits, pages, summaries: pageSummaries, roles, titles: u.cleanTitles, merges, nodeVecs: built.vecs, pageVecs: pageMat, volumePlace: targets.find((t) => volumes.some((v) => v.code === t.code)) ?? null, market: market.label, rough: lexicalOnly, signal });
  check();

  // live results paid for earlier are used again
  const checked = store.getResult<Record<string, SerpCheck>>(project.id, 'serps') ?? {};
  for (const n of nodes) if (checked[n.primaryKeyword]) applySerp(n, checked[n.primaryKeyword], (url) => u.cleanTitles.get(url) ?? null, nodes);
  if (useDfs && rows.serp) {
    begin('google', 'Checking new pages on Google', 96);
    const w = { code: targets[0]?.code || market.locationCode, name: targets[0]?.name ?? market.label, lang: market.lang, own };
    const seen = new Map();
    const ideas = nodes.filter((n) => n.advice?.action === 'new-page' && n.keywordCount > 0 && !n.serp).sort((a, b) => b.priority - a.priority).slice(0, rows.serp);
    for (const n of ideas) {
      check();
      emit({ step: 'google', label: 'Checking new pages on Google', pct: 96, detail: n.primaryKeyword });
      const parent = nodes.find((x) => x.id === n.parentId);
      const near = parent && parent.keywordCount > 0 ? parent : nodes[0];
      try {
        const r = await checkOnGoogle(n, { keyword: near.primaryKeyword, label: near.title }, w, seen, signal);
        cost += r.cost;
        checked[n.primaryKeyword] = r.serp;
        applySerp(n, r.serp, (url) => u.cleanTitles.get(url) ?? null, nodes);
      } catch (e) {
        if (signal.aborted) throw e;
        parts.google = 'failed';
        warnings.push(`A check on Google failed: ${(e as Error).message}`);
        break;
      }
    }
  } else skip('google');

  begin('save', 'Final check and saving', 98);
  const checks = validate(nodes, {
    original, excluded: excluded.length, market: market.label, main: mainArea?.name ?? null, hasSite: pages.length > 0,
    badPlace: (k) => ['elsewhere', 'abroad'].includes(places.find(k).cls), roleOf: (url) => roles.get(url), hasPricing: [...roles.values()].includes('pricing'),
  });
  const topics = nodes.filter((n) => n.level !== 'root');
  const covered = topics.filter((n) => n.status === 'covered').length;
  const weak = topics.filter((n) => n.status === 'weak').length;
  if (parts[stepName] === 'running') parts[stepName] = 'done';
  steps.push({ step: stepName, ms: Date.now() - stepStart });
  const reasons: Record<string, number> = {};
  for (const x of excluded) reasons[x.why] = (reasons[x.why] ?? 0) + 1;
  const measured = [...kw.values()].some((k) => k.kd !== null);
  const quality: Quality = {
    original,
    validated: original - excluded.length,
    excluded: reasons,
    unmeasured: keywords.filter((k) => k.volume === null && !Object.values(k.at ?? {}).some((v) => v !== null)).length,
    volumes: volumes.length ? volumes : measured ? [{ code: market.locationCode, name: market.label, type: 'country', provider: 'DataForSEO', method: 'Labs, monthly average of the last 12 months', lang: market.lang, at: research?.at ?? Date.now() }] : [],
    difficulty: measured ? { provider: 'DataForSEO', scale: '0 to 100, from the links of the pages that rank in the top 10', at: research?.at ?? Date.now() } : null,
    research: { at: research?.at ?? Date.now(), reused, asked, found: original },
    checks,
  };
  const summary: Summary = {
    context,
    business,
    quality,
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
  const topicOf = new Map(nodes.flatMap((n) => n.keywords.map((k) => [k.kw, n.id] as const)));
  const list = keywords.map((k) => ({ kw: k.kw, volume: k.volume, ...(k.at ? { at: k.at } : {}), kd: k.kd, cpc: k.cpc, intent: k.intent, fit: fits.get(k.kw)!.fit, note: fits.get(k.kw)!.note, node: topicOf.get(k.kw) ?? null, rankUrl: k.rankUrl, rankPos: k.rankPos, features: k.features, rival: k.rival, updated: k.updated, place: verdicts.get(k.kw)!.place.name || undefined }));
  store.putResults(project.id, { summary, map: nodes, pages: pageSummaries, links, merges, keywords: list, excluded, roles: Object.fromEntries(roles), serps: checked });
  return { cost, got: { pages: pages.length, keywords: original, kept: keywords.length, topics: topics.length, rivals: rivals.length }, parts };
}
