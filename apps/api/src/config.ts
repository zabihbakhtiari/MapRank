import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ProjectSettings } from './types.ts';

export const DATA_DIR = resolve(process.env.DATA_DIR ?? './data');
mkdirSync(DATA_DIR, { recursive: true });

export const PORT = Number(process.env.PORT ?? 4317);
export const WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:3210';
export const DFS_LOGIN = process.env.DATAFORSEO_LOGIN ?? '';
export const DFS_PASSWORD = process.env.DATAFORSEO_PASSWORD ?? '';
export const EMBED_MODEL = process.env.EMBED_MODEL ?? 'Xenova/all-MiniLM-L6-v2';

/** Outgoing email. The defaults are the local inbox from docker-compose.yml (http://localhost:4326). */
export const SMTP = {
  host: process.env.SMTP_HOST || '127.0.0.1',
  port: Number(process.env.SMTP_PORT || 4325),
  secure: process.env.SMTP_SECURE === 'true',
  user: process.env.SMTP_USER ?? '',
  password: process.env.SMTP_PASSWORD ?? '',
  from: process.env.MAIL_FROM || 'MapRank <maprank@localhost>',
};
export const USER_AGENT = 'Mozilla/5.0 (compatible; MapRankBot/0.1; topical map crawler)';

/** Per-run DataForSEO limits by budget. Labs pricing: $0.012 per request + $0.00012 per row. */
export const BUDGETS = {
  free: { suggestions: 0, related: 0, ranked: 0, overview: 0 },
  lean: { suggestions: 200, related: 150, ranked: 300, overview: 0 },
  standard: { suggestions: 500, related: 300, ranked: 800, overview: 400 },
  deep: { suggestions: 1000, related: 600, ranked: 2000, overview: 700 },
} as const;

/** What one press of each tool's button costs, from the row limits below. */
const LABS = (rows: number) => 0.012 + rows * 0.00012;
export const TOOL_ROWS = { keywords: 200, rivals: 40, gap: 200 };
export const TOOL_PRICES = {
  keywords: LABS(TOOL_ROWS.keywords),
  overview: 0.007,
  competitors: LABS(TOOL_ROWS.rivals),
  audit: 2 * LABS(1) + LABS(TOOL_ROWS.gap),
  auditNew: LABS(1) + LABS(TOOL_ROWS.gap),
  backlinks: 3 * 0.024 + 301 * 0.000036,
};

/** Starting points for the research setup. Any number in between can be typed in. */
export const LEVELS = {
  keywords: { quick: 100, standard: 500, advanced: 1000, extensive: 2500, large: 5000, enterprise: 10000 },
  competitors: { quick: 5, standard: 10, advanced: 20, extensive: 50, large: 100, enterprise: 300 },
  pages: [50, 100, 300, 500, 1000, 5000],
} as const;
export const MAX = { keywords: 20000, competitors: 400, pages: 5000, gaps: 10, serp: 50, areas: 12, countries: 5 };

const GAP_ROWS = 100;
const SERP_PRICE = 0.002;
const ADS_PRICE = 0.09;

/** How an order for N keywords is spread over the sources. */
export function researchRows(s: ProjectSettings, mode: 'existing' | 'new') {
  if (s.budget === 'free') return { ranked: 0, suggestions: 0, related: 0, seeds: 0, seedRows: 0, overview: 0, rivals: 0, gaps: 0, gapRows: 0, local: 0, countries: 0, serp: 0 };
  const n = s.keywordLimit;
  const old = BUDGETS[s.budget] ?? BUDGETS.lean;
  const share = (x: number) => Math.max(20, Math.round((n ?? 0) * x));
  const base = n
    ? mode === 'existing'
      ? { ranked: share(0.35), suggestions: share(0.25), related: share(0.15), seeds: n >= 300 ? 4 : 2, seedRows: share(n >= 300 ? 0.0625 : 0.125), overview: Math.min(2100, Math.round(n * 0.3)) }
      : { ranked: 0, suggestions: share(0.45), related: share(0.2), seeds: n >= 300 ? 4 : 2, seedRows: share(n >= 300 ? 0.0875 : 0.175), overview: Math.min(2100, Math.round(n * 0.3)) }
    : { ranked: mode === 'existing' ? old.ranked : 0, suggestions: old.suggestions, related: old.related, seeds: 0, seedRows: 0, overview: old.overview };
  const areas = (s.areas ?? []).filter((a) => a.code > 0).length;
  return {
    ...base,
    rivals: s.competitorLimit ?? 0,
    gaps: s.competitorLimit ? (s.rivalGaps ?? 0) : 0,
    gapRows: GAP_ROWS,
    local: s.localVolumes === false ? 0 : areas,
    countries: s.geoMode === 'international' ? (s.countries ?? []).filter((c) => c !== s.market).length : 0,
    serp: s.serpChecks ?? 0,
  };
}

export interface CostLine {
  key: string;
  label: string;
  requests: number;
  rows: number;
  cost: number;
}

/** What a run will ask for and what that costs, line by line. */
export function estimateLines(s: ProjectSettings, mode: 'existing' | 'new'): CostLine[] {
  const r = researchRows(s, mode);
  const out: CostLine[] = [];
  const labs = (key: string, label: string, rows: number, times = 1, per = 1000) => {
    if (rows <= 0 || times <= 0) return;
    const requests = Math.ceil(rows / per) * times;
    out.push({ key, label, requests, rows: rows * times, cost: requests * 0.012 + rows * times * 0.00012 });
  };
  labs('ranked', 'Searches the site already ranks for', r.ranked);
  labs('suggestions', 'Searches around the main topic', r.suggestions);
  labs('seeds', 'Searches around the main services', r.seedRows, r.seeds);
  labs('related', 'Related searches', r.related);
  labs('overview', 'Volumes for searches found for free', r.overview, 1, 700);
  labs('rivals', 'Finding competitors', r.rivals);
  labs('gaps', 'Keywords of the closest competitors', r.gapRows, r.gaps);
  const kept = Math.max(300, s.keywordLimit ?? 700);
  if (r.local) out.push({ key: 'local', label: `Search volumes for ${r.local === 1 ? s.areas![0].name : `${r.local} places`}`, requests: r.local * Math.ceil(kept / 1000), rows: r.local * kept, cost: r.local * Math.ceil(kept / 1000) * ADS_PRICE });
  labs('countries', 'Volumes for the other countries', r.countries ? kept : 0, r.countries, 700);
  if (r.serp) out.push({ key: 'serp', label: 'Checks on the live Google results', requests: r.serp * 2, rows: r.serp * 20, cost: r.serp * 2 * SERP_PRICE });
  return out.map((l) => ({ ...l, cost: Math.round(l.cost * 10000) / 10000 }));
}

export const estimateFor = (s: ProjectSettings, mode: 'existing' | 'new') => Math.round(estimateLines(s, mode).reduce((t, l) => t + l.cost, 0) * 1000) / 1000;

export function estimateCost(budget: keyof typeof BUDGETS, mode: 'existing' | 'new'): number {
  const b = BUDGETS[budget];
  let cost = 0;
  const add = (rows: number) => {
    if (rows > 0) cost += 0.012 + rows * 0.00012;
  };
  add(b.suggestions);
  add(b.related);
  if (mode === 'existing') add(b.ranked);
  add(b.overview);
  return Math.round(cost * 1000) / 1000;
}
