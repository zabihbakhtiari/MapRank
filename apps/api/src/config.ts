import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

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
