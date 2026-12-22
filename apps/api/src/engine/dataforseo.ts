import { DFS_LOGIN, DFS_PASSWORD } from '../config.ts';
import type { Intent } from '../types.ts';
import { normalizeKeyword } from './text.ts';

const BASE = process.env.DATAFORSEO_URL || 'https://api.dataforseo.com/v3';

export interface DfsKeyword {
  kw: string;
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  intent: Intent | null;
  rankUrl?: string;
  rankPos?: number;
  /** Extra blocks Google shows for this search, such as a map or questions. */
  features?: string[];
  updated?: string;
}

export function dfsConfigured(): boolean {
  return Boolean(DFS_LOGIN && DFS_PASSWORD);
}

function auth(): string {
  return 'Basic ' + Buffer.from(`${DFS_LOGIN}:${DFS_PASSWORD}`).toString('base64');
}

interface DfsResponse {
  status_code: number;
  status_message: string;
  cost: number;
  tasks?: { status_code: number; status_message: string; result?: Record<string, unknown>[] | null }[];
}

async function call(path: string, body?: unknown, signal?: AbortSignal, timeoutMs = 90000): Promise<{ result: Record<string, unknown>[]; cost: number }> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: auth(), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const json = (await res.json()) as DfsResponse;
  if (json.status_code !== 20000) throw new Error(`DataForSEO: ${json.status_message} (${json.status_code})`);
  const task = json.tasks?.[0];
  if (!task || task.status_code !== 20000) throw new Error(`DataForSEO: ${task?.status_message ?? 'no task returned'} (${task?.status_code ?? '?'})`);
  return { result: task.result ?? [], cost: json.cost ?? 0 };
}

const INTENTS = new Set(['informational', 'commercial', 'transactional', 'navigational']);

/** Labs endpoints return the keyword either flat or nested under `keyword_data`. */
function parseItem(raw: Record<string, unknown>): DfsKeyword | null {
  const d = (raw.keyword_data ?? raw) as Record<string, any>;
  const kw = normalizeKeyword(String(d.keyword ?? ''));
  if (!kw) return null;
  const intent = d.search_intent_info?.main_intent;
  const out: DfsKeyword = {
    kw,
    volume: typeof d.keyword_info?.search_volume === 'number' ? d.keyword_info.search_volume : null,
    kd: typeof d.keyword_properties?.keyword_difficulty === 'number' ? d.keyword_properties.keyword_difficulty : null,
    cpc: typeof d.keyword_info?.cpc === 'number' ? Math.round(d.keyword_info.cpc * 100) / 100 : null,
    intent: INTENTS.has(intent) ? (intent as Intent) : null,
  };
  if (Array.isArray(d.serp_info?.serp_item_types)) out.features = d.serp_info.serp_item_types.filter((x: unknown) => x !== 'organic').map(String).slice(0, 8);
  if (typeof d.keyword_info?.last_updated_time === 'string') out.updated = d.keyword_info.last_updated_time.slice(0, 10);
  const serp = (raw.ranked_serp_element as Record<string, any> | undefined)?.serp_item;
  if (serp?.url) {
    out.rankUrl = String(serp.url);
    out.rankPos = Number(serp.rank_group ?? serp.rank_absolute ?? 0);
  }
  return out;
}

function items(result: Record<string, unknown>[]): DfsKeyword[] {
  const list = (result[0]?.items as Record<string, unknown>[] | null) ?? [];
  return list.map(parseItem).filter((x): x is DfsKeyword => x !== null);
}

export interface Market {
  locationCode: number;
  lang: string;
}

type Raw = Record<string, any>;
const rowsOf = (result: Record<string, unknown>[]): Raw[] => (result[0]?.items as Raw[] | null) ?? [];
const site = (v: unknown) => String(v ?? '').replace(/^www\./, '');
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

export interface KeywordIdea extends DfsKeyword {
  /** Searches in each of the last twelve months, oldest first. */
  trend: number[];
}
function idea(raw: Raw): KeywordIdea | null {
  const k = parseItem(raw);
  if (!k) return null;
  const months = ((raw.keyword_data ?? raw).keyword_info?.monthly_searches ?? []) as Raw[];
  const trend = [...months].sort((a, b) => a.year - b.year || a.month - b.month).slice(-12).map((m) => Number(m.search_volume ?? 0));
  return { ...k, trend };
}

/** Labs returns at most 1,000 rows for a request, so bigger orders are fetched in parts. What arrived before a failure is kept. */
async function pagesOf(limit: number, ask: (n: number, offset: number) => Promise<{ result: Record<string, unknown>[]; cost: number }>) {
  const keywords: DfsKeyword[] = [];
  let cost = 0;
  for (let offset = 0; offset < limit; offset += 1000) {
    const n = Math.min(1000, limit - offset);
    try {
      const r = await ask(n, offset);
      cost += r.cost;
      const list = items(r.result);
      keywords.push(...list);
      if (list.length < n) break;
    } catch (e) {
      if (!keywords.length) throw e;
      break;
    }
  }
  return { keywords, cost };
}

export interface OverviewSource {
  domain: string;
  url: string;
  title: string;
}
export interface SearchPage {
  overview: { lines: { text: string; heading: boolean }[]; sources: OverviewSource[] } | null;
  organic: { position: number; domain: string; url: string; title: string }[];
  questions: string[];
}
const MASKED = /^https?:\/\/(?:www\.)?google\.[a-z.]+\/(?:goto|url)\?/;

/** Google hides result addresses behind its own redirect, but the line above a result still names the site. */
const fromTrail = (r: Raw) => site(/^https?:\/\/([^\s/›]+)/.exec(String(r.breadcrumb ?? ''))?.[1] ?? r.domain);

export const maskedIn = (page: SearchPage) => [...(page.overview?.sources ?? []), ...page.organic].filter((x) => MASKED.test(x.url));

/** Overview text arrives as markdown with links and pictures in it; keep the words. */
const plain = (s: string) => s.replace(/\[Highlight (?:start|end)\]|[\u2060\u200b]/gi, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[\[?\d+\]?\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#|]+/g, '').replace(/\s+/g, ' ').trim();

export interface RankOverview {
  keywords: number;
  traffic: number;
  top3: number;
  top10: number;
  top20: number;
  top50: number;
}

export interface RankPlace {
  position: number | null;
  url: string | null;
  top: { position: number; domain: string }[];
}

export const dfs = {
  /** Puts rank checks in the cheap queue. They take minutes, so the answers are fetched later by id. */
  async queueRanks(keywords: string[], m: Market, depth: number, device: string): Promise<{ ids: Record<string, string>; failed: string[]; cost: number }> {
    const ids: Record<string, string> = {};
    const failed: string[] = [];
    let cost = 0;
    for (let i = 0; i < keywords.length; i += 100) {
      const batch = keywords.slice(i, i + 100);
      const res = await fetch(BASE + '/serp/google/organic/task_post', {
        method: 'POST',
        headers: { authorization: auth(), 'content-type': 'application/json' },
        body: JSON.stringify(batch.map((keyword) => ({ keyword: keyword.replace(/%/g, '%25').replace(/\+/g, '%2B'), location_code: m.locationCode, language_code: m.lang, depth, device }))),
        signal: AbortSignal.timeout(60_000),
      });
      const json = (await res.json()) as { status_code: number; status_message: string; cost?: number; tasks?: { id: string; status_code: number }[] };
      if (json.status_code !== 20000) {
        // what is already in the queue has been paid for, so it is kept
        if (Object.keys(ids).length) return { ids, failed: [...failed, ...keywords.slice(i)], cost };
        throw new Error(`DataForSEO: ${json.status_message} (${json.status_code})`);
      }
      cost += json.cost ?? 0;
      batch.forEach((k, n) => {
        const t = json.tasks?.[n];
        if (t && t.status_code < 40000) ids[k] = t.id;
        else failed.push(k);
      });
    }
    return { ids, failed, cost };
  },

  /** Null while the check is still in the queue. */
  async readRank(id: string, domain: string): Promise<RankPlace | null> {
    const res = await fetch(`${BASE}/serp/google/organic/task_get/regular/${id}`, { headers: { authorization: auth() }, signal: AbortSignal.timeout(30_000) });
    const task = ((await res.json()) as DfsResponse).tasks?.[0];
    if (!task || task.status_code === 40601 || task.status_code === 40602 || task.status_code === 20100) return null;
    if (task.status_code === 40102) return { position: null, url: null, top: [] }; // Google showed no results
    if (task.status_code !== 20000) throw new Error(`DataForSEO: ${task.status_message} (${task.status_code})`);
    const organic = rowsOf(task.result ?? []).filter((i) => i.type === 'organic').map((i) => ({ position: Number(i.rank_group), domain: fromTrail(i), url: String(i.url ?? '') }));
    const mine = organic.find((o) => o.domain === domain || o.domain.endsWith(`.${domain}`));
    return { position: mine?.position ?? null, url: mine && !MASKED.test(mine.url) ? mine.url : null, top: organic.slice(0, 5).map(({ position, domain: d }) => ({ position, domain: d })) };
  },

  /** Keyword ideas around a phrase, with twelve months of history. The phrase itself comes first. */
  async ideas(seed: string, m: Market, limit: number) {
    const { result, cost } = await call('/dataforseo_labs/google/keyword_suggestions/live', [
      { keyword: seed, location_code: m.locationCode, language_code: m.lang, limit, include_seed_keyword: true, include_serp_info: false, order_by: ['keyword_info.search_volume,desc'] },
    ]);
    const seedRow = result[0]?.seed_keyword_data as Raw | null | undefined;
    const list = [...(seedRow ? [seedRow] : []), ...rowsOf(result)].map(idea).filter((x): x is KeywordIdea => x !== null);
    const seen = new Set<string>();
    return { keywords: list.filter((k) => !seen.has(k.kw) && seen.add(k.kw)), cost };
  },

  /** The live Google results page: the AI overview with its sources, ten organic results and the questions. */
  async searchPage(keyword: string, m: Market): Promise<{ page: SearchPage; cost: number }> {
    const { result, cost } = await call('/serp/google/organic/live/advanced', [{ keyword, location_code: m.locationCode, language_code: m.lang, depth: 10, device: 'desktop', load_async_ai_overview: true, resolve_poisoned_results: true }]);
    const all = rowsOf(result);
    const ai = all.find((i) => i.type === 'ai_overview');
    const lines: { text: string; heading: boolean }[] = [];
    const sources = new Map<string, OverviewSource>();
    const refs = (list: Raw[] | null | undefined) => {
      for (const r of list ?? []) if (r.url && !sources.has(r.url)) sources.set(r.url, { domain: site(r.domain), url: String(r.url), title: String(r.title ?? r.source ?? r.domain ?? '') });
    };
    refs(ai?.references);
    for (const el of (ai?.items ?? []) as Raw[]) {
      refs(el.references);
      if (el.title) lines.push({ text: plain(String(el.title)), heading: true });
      for (const line of String(el.markdown ?? el.text ?? '').split('\n')) {
        const text = plain(line.replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
        if (text && !/^[-: ]+$/.test(text)) lines.push({ text, heading: /^\s*#/.test(line) });
      }
    }
    const organic = all.filter((i) => i.type === 'organic' && i.url).map((i) => ({ position: Number(i.rank_group), domain: fromTrail(i), url: String(i.url), title: String(i.title ?? '') }));
    const listed = [...sources.values()];
    // a source that is also a normal result can be named from there
    for (const s of listed) if (MASKED.test(s.url)) s.domain = organic.find((o) => o.title === s.title)?.domain ?? '';
    return {
      cost,
      page: {
        overview: ai && (lines.length || sources.size) ? { lines: lines.slice(0, 80), sources: listed } : null,
        organic,
        questions: all.filter((i) => i.type === 'people_also_ask').flatMap((i) => ((i.items ?? []) as Raw[]).map((q) => String(q.title ?? ''))).filter(Boolean),
      },
    };
  },

  /** Real addresses behind Google's redirects. Can take a minute or two, so nobody should wait for it. */
  async addresses(urls: string[]) {
    const { result, cost } = await call('/appendix/goto_url_converter', [{ goto_urls: urls.slice(0, 100) }], undefined, 200_000);
    return { cost, real: new Map(result.flatMap((r) => (typeof r.url === 'string' && r.url ? [[String(r.goto), r.url] as const] : []))) };
  },

  /** Sites that rank for a list of keywords. */
  async rivals(keywords: string[], m: Market, limit: number) {
    const { result, cost } = await call('/dataforseo_labs/google/serp_competitors/live', [{ keywords: keywords.slice(0, 200), location_code: m.locationCode, language_code: m.lang, item_types: ['organic'], limit }]);
    return {
      cost,
      rows: rowsOf(result).map((r) => ({ domain: site(r.domain), position: num(r.avg_position), traffic: num(r.etv) ?? 0, keywords: num(r.keywords_count) ?? 0, visibility: num(r.visibility) ?? 0 })),
    };
  },

  async rankOverview(domain: string, m: Market): Promise<{ row: RankOverview; cost: number }> {
    const { result, cost } = await call('/dataforseo_labs/google/domain_rank_overview/live', [{ target: domain, location_code: m.locationCode, language_code: m.lang }]);
    const o = (rowsOf(result)[0]?.metrics?.organic ?? {}) as Raw;
    const n = (...keys: string[]) => keys.reduce((s, k) => s + (num(o[k]) ?? 0), 0);
    const top3 = n('pos_1', 'pos_2_3');
    const top10 = top3 + n('pos_4_10');
    const top20 = top10 + n('pos_11_20');
    return { cost, row: { keywords: n('count'), traffic: Math.round(n('etv')), top3, top10, top20, top50: top20 + n('pos_21_30', 'pos_31_40', 'pos_41_50') } };
  },

  /** Keywords the rival ranks for in the top 20 and the other site does not rank for at all. */
  async gap(rival: string, own: string, m: Market, limit: number) {
    const { result, cost } = await call('/dataforseo_labs/google/domain_intersection/live', [
      { target1: rival, target2: own, intersections: false, location_code: m.locationCode, language_code: m.lang, item_types: ['organic'], limit, filters: [['first_domain_serp_element.rank_group', '<=', 20]], order_by: ['keyword_data.keyword_info.search_volume,desc'] },
    ]);
    const keywords = rowsOf(result).flatMap((r) => {
      const k = parseItem({ ...r, ranked_serp_element: { serp_item: r.first_domain_serp_element } });
      return k ? [k] : [];
    });
    return { keywords, cost };
  },

  async links(target: string) {
    const body = { target, internal_list_limit: 1, include_subdomains: true, backlinks_status_type: 'live' };
    const [s, d, l] = await Promise.all([
      call('/backlinks/summary/live', [body]),
      call('/backlinks/referring_domains/live', [{ target, limit: 100, order_by: ['rank,desc'], backlinks_status_type: 'live' }]),
      call('/backlinks/backlinks/live', [{ target, limit: 200, mode: 'one_per_domain', order_by: ['rank,desc'], backlinks_status_type: 'live' }]),
    ]);
    const sum = (s.result[0] ?? {}) as Raw;
    return {
      cost: s.cost + d.cost + l.cost,
      summary: {
        rank: num(sum.rank) ?? 0,
        backlinks: num(sum.backlinks) ?? 0,
        domains: num(sum.referring_domains) ?? 0,
        nofollowDomains: num(sum.referring_domains_nofollow) ?? 0,
        broken: num(sum.broken_backlinks) ?? 0,
        spam: num(sum.backlinks_spam_score) ?? num(sum.info?.target_spam_score),
        firstSeen: sum.first_seen ? String(sum.first_seen).slice(0, 10) : null,
      },
      domains: rowsOf(d.result).map((r) => ({ domain: String(r.domain ?? ''), rank: num(r.rank) ?? 0, backlinks: num(r.backlinks) ?? 0, spam: num(r.backlinks_spam_score), firstSeen: String(r.first_seen ?? '').slice(0, 10) })),
      links: rowsOf(l.result).map((r) => ({
        from: String(r.url_from ?? ''),
        domain: site(r.domain_from),
        title: String(r.page_from_title ?? ''),
        to: String(r.url_to ?? ''),
        anchor: String(r.anchor ?? ''),
        follow: Boolean(r.dofollow),
        broken: Boolean(r.is_broken),
        rank: num(r.domain_from_rank) ?? 0,
        spam: num(r.backlink_spam_score),
        firstSeen: String(r.first_seen ?? '').slice(0, 10),
      })),
    };
  },

  async balance(): Promise<number | null> {
    if (!dfsConfigured()) return null;
    try {
      const { result } = await call('/appendix/user_data');
      const money = result[0]?.money as { balance?: number } | undefined;
      return typeof money?.balance === 'number' ? money.balance : null;
    } catch {
      return null;
    }
  },

  /** Long-tail keywords that contain the seed phrase. */
  async suggestions(seed: string, m: Market, limit: number, signal?: AbortSignal, filters?: unknown[]) {
    return pagesOf(limit, (n, offset) =>
      call('/dataforseo_labs/google/keyword_suggestions/live', [{ keyword: seed, location_code: m.locationCode, language_code: m.lang, limit: n, offset, include_serp_info: true, order_by: ['keyword_info.search_volume,desc'], ...(filters?.length ? { filters } : {}) }], signal),
    );
  },

  /** "Searches related to" graph around the seed, two hops out. */
  async related(seed: string, m: Market, limit: number, signal?: AbortSignal) {
    const { result, cost } = await call(
      '/dataforseo_labs/google/related_keywords/live',
      [{ keyword: seed, location_code: m.locationCode, language_code: m.lang, depth: limit > 250 ? 3 : 2, limit, include_serp_info: false }],
      signal,
    );
    return { keywords: items(result), cost };
  },

  /** Keywords a domain already ranks for, with the ranking URL and position. */
  async ranked(domain: string, m: Market, limit: number, signal?: AbortSignal) {
    return pagesOf(limit, (n, offset) =>
      call(
        '/dataforseo_labs/google/ranked_keywords/live',
        [{ target: domain, location_code: m.locationCode, language_code: m.lang, limit: n, offset, item_types: ['organic'], filters: [['ranked_serp_element.serp_item.rank_group', '<=', 50]], order_by: ['keyword_data.keyword_info.search_volume,desc'] }],
        signal,
      ),
    );
  },

  /** Every place Google Ads knows in a country. Free. */
  async locations(iso: string) {
    const { result } = await call(`/keywords_data/google_ads/locations/${iso.toLowerCase()}`);
    return (result as Raw[]).map((r) => ({ code: Number(r.location_code), full: String(r.location_name), name: String(r.location_name).split(',')[0], parent: Number(r.location_code_parent ?? 0), type: String(r.location_type) }));
  },

  /** Searches a month in one town or state. Labs data only exists for whole countries, so this asks Google Ads. */
  async volumesAt(keywords: string[], code: number, lang: string, signal?: AbortSignal) {
    const found = new Map<string, number | null>();
    let cost = 0;
    const ask = [...new Set(keywords)].filter((k) => k.length <= 80 && k.split(' ').length <= 10 && !/[^\p{L}\p{N}\s'&+.-]/u.test(k));
    for (let i = 0; i < ask.length; i += 1000) {
      const { result, cost: c } = await call('/keywords_data/google_ads/search_volume/live', [{ keywords: ask.slice(i, i + 1000), location_code: code, language_code: lang }], signal, 120_000);
      cost += c;
      for (const r of result as Raw[]) found.set(normalizeKeyword(String(r.keyword ?? '')), num(r.search_volume));
    }
    return { found, cost };
  },

  /** The ten normal results in one place, without extras. */
  async results(keyword: string, code: number, lang: string, signal?: AbortSignal) {
    const { result, cost } = await call('/serp/google/organic/live/regular', [{ keyword: keyword.replace(/%/g, '%25').replace(/\+/g, '%2B'), location_code: code, language_code: lang, depth: 10, resolve_poisoned_results: false }], signal);
    return { cost, top: rowsOf(result).filter((i) => i.type === 'organic').slice(0, 10).map((i) => ({ position: Number(i.rank_group), domain: fromTrail(i), url: String(i.url ?? ''), title: String(i.title ?? '') })) };
  },

  /** Volume, difficulty and intent for keywords gathered from free sources. Up to 700 per call. */
  async overview(keywords: string[], m: Market, signal?: AbortSignal) {
    const { result, cost } = await call(
      '/dataforseo_labs/google/keyword_overview/live',
      [{ keywords: keywords.slice(0, 700), location_code: m.locationCode, language_code: m.lang, include_serp_info: false }],
      signal,
    );
    return { keywords: items(result), cost };
  },
};
