import { DFS_LOGIN, DFS_PASSWORD } from '../config.ts';
import type { Intent } from '../types.ts';
import { normalizeKeyword } from './text.ts';

const BASE = 'https://api.dataforseo.com/v3';

export interface DfsKeyword {
  kw: string;
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  intent: Intent | null;
  rankUrl?: string;
  rankPos?: number;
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

async function call(path: string, body?: unknown, signal?: AbortSignal): Promise<{ result: Record<string, unknown>[]; cost: number }> {
  const timeout = AbortSignal.timeout(90000);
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

export const dfs = {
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
  async suggestions(seed: string, m: Market, limit: number, signal?: AbortSignal) {
    const { result, cost } = await call(
      '/dataforseo_labs/google/keyword_suggestions/live',
      [{ keyword: seed, location_code: m.locationCode, language_code: m.lang, limit, include_serp_info: false, order_by: ['keyword_info.search_volume,desc'] }],
      signal,
    );
    return { keywords: items(result), cost };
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
    const { result, cost } = await call(
      '/dataforseo_labs/google/ranked_keywords/live',
      [
        {
          target: domain,
          location_code: m.locationCode,
          language_code: m.lang,
          limit: Math.min(limit, 1000),
          item_types: ['organic'],
          filters: [['ranked_serp_element.serp_item.rank_group', '<=', 50]],
          order_by: ['keyword_data.keyword_info.search_volume,desc'],
        },
      ],
      signal,
    );
    return { keywords: items(result), cost };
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
