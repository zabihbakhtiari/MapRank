import { BUDGETS, LEVELS, MAX, estimateLines, researchRows } from './config.ts';
import { dfsConfigured } from './engine/dataforseo.ts';
import { placeByCode } from './engine/places.ts';
import { MARKETS, type Budget, type GeoMode, type Intent, type Place, type ProjectSettings } from './types.ts';

const INTENTS: Intent[] = ['informational', 'commercial', 'transactional', 'navigational'];
const MODES: GeoMode[] = ['location', 'locations', 'region', 'country', 'international'];

const words = (v: unknown, prev: string[] | undefined, max: number, len = 80): string[] | undefined => {
  if (v === undefined) return prev;
  const raw = Array.isArray(v) ? v : String(v ?? '').split(/[\n,]+/);
  return [...new Set(raw.map((x) => String(x).trim().slice(0, len)).filter(Boolean))].slice(0, max);
};
/** A number, or nothing when the field was emptied. */
const count = (v: unknown, prev: number | undefined, lo: number, hi: number): number | undefined => {
  if (v === undefined) return prev;
  if (v === null || v === '') return undefined;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : prev;
};
const flag = (v: unknown, prev: boolean | undefined) => (typeof v === 'boolean' ? v : prev);

function areasFrom(v: unknown, prev: Place[] | undefined): Place[] | undefined {
  if (v === undefined) return prev;
  if (!Array.isArray(v)) return [];
  const out: Place[] = [];
  for (const a of v as Partial<Place>[]) {
    const code = Number(a?.code) || 0;
    const known = code ? placeByCode(code) : null;
    const p: Place | null = known ?? (a?.name ? { code: 0, name: String(a.name).trim().slice(0, 80), region: String(a.region ?? '').slice(0, 80), country: String(a.country ?? '').slice(0, 2).toUpperCase(), type: a.type === 'region' ? 'region' : 'city' } : null);
    if (p?.name && !out.some((x) => x.name === p.name && x.region === p.region)) out.push(p);
  }
  return out;
}

/** Asking for more than one run can do is answered with the limit. Nothing is made smaller behind your back. */
export function limitProblem(s: Partial<ProjectSettings> | undefined): string | null {
  const over = (v: unknown, max: number, what: string) => (Number(v) > max ? `One run can use up to ${max.toLocaleString('en-US')} ${what}. Enter ${max.toLocaleString('en-US')} or less.` : null);
  return (
    over(s?.keywordLimit, MAX.keywords, 'keywords') ??
    over(s?.competitorLimit, MAX.competitors, 'competitors') ??
    over(s?.maxPages, MAX.pages, 'pages') ??
    over(s?.rivalGaps, MAX.gaps, 'competitors for the keyword comparison') ??
    over(s?.serpChecks, MAX.serp, 'live Google checks') ??
    over(Array.isArray(s?.areas) ? s.areas.length : 0, MAX.areas, 'places') ??
    over(Array.isArray(s?.countries) ? s.countries.length : 0, MAX.countries, 'extra countries') ??
    (s?.minKd != null && s?.maxKd != null && Number(s.minKd) > Number(s.maxKd) ? 'The lowest difficulty is above the highest one.' : null)
  );
}

export function readSettings(input: Partial<ProjectSettings> | undefined, prev?: ProjectSettings): ProjectSettings {
  const s = input ?? {};
  const budget = (Object.keys(BUDGETS) as Budget[]).includes(s.budget as Budget) ? (s.budget as Budget) : prev?.budget ?? (dfsConfigured() ? 'lean' : 'free');
  const intents = s.intents === undefined ? prev?.intents : INTENTS.filter((i) => (s.intents as string[])?.includes(i));
  const out: ProjectSettings = {
    maxPages: Math.min(MAX.pages, Math.max(10, Math.round(Number(s.maxPages ?? prev?.maxPages ?? 1000)) || 1000)),
    market: s.market && MARKETS[s.market] ? s.market : prev?.market ?? 'us',
    budget,
    autocomplete: flag(s.autocomplete, prev?.autocomplete) ?? true,
    centralEntity: String(s.centralEntity ?? prev?.centralEntity ?? '').trim().slice(0, 80),
    sourceContext: String(s.sourceContext ?? prev?.sourceContext ?? '').trim().slice(0, 600),
    subtopics: words(s.subtopics, prev?.subtopics, 12) ?? [],
    industry: s.industry === undefined ? prev?.industry : String(s.industry).trim().slice(0, 80) || undefined,
    services: words(s.services, prev?.services, 40),
    notServices: words(s.notServices, prev?.notServices, 40),
    geoMode: s.geoMode === undefined ? prev?.geoMode : MODES.includes(s.geoMode as GeoMode) ? s.geoMode : undefined,
    areas: areasFrom(s.areas, prev?.areas)?.slice(0, MAX.areas),
    countries: s.countries === undefined ? prev?.countries : (Array.isArray(s.countries) ? s.countries : []).filter((c) => MARKETS[c]).slice(0, MAX.countries),
    localVolumes: flag(s.localVolumes, prev?.localVolumes),
    keywordLimit: count(s.keywordLimit, prev?.keywordLimit, 50, MAX.keywords),
    competitorLimit: count(s.competitorLimit, prev?.competitorLimit, 0, MAX.competitors),
    rivalGaps: count(s.rivalGaps, prev?.rivalGaps, 0, MAX.gaps),
    serpChecks: count(s.serpChecks, prev?.serpChecks, 0, MAX.serp),
    minVolume: count(s.minVolume, prev?.minVolume, 0, 1_000_000),
    minKd: count(s.minKd, prev?.minKd, 0, 100),
    maxKd: count(s.maxKd, prev?.maxKd, 0, 100),
    intents: intents?.length ? intents : undefined,
    questions: flag(s.questions, prev?.questions),
    longTail: flag(s.longTail, prev?.longTail),
    branded: flag(s.branded, prev?.branded),
    include: words(s.include, prev?.include, 100),
    exclude: words(s.exclude, prev?.exclude, 200),
  };
  // the parts nobody filled in stay out of the record
  for (const k of Object.keys(out) as (keyof ProjectSettings)[]) if (out[k] === undefined) delete out[k];
  return out;
}

export interface Estimate {
  lines: ReturnType<typeof estimateLines>;
  total: number;
  requests: number;
  balance: number | null;
  enough: boolean;
  /** Reasons to ask once more before starting. Empty for ordinary jobs. */
  big: string[];
  /** The largest order the balance can pay for, when this one is too big. */
  fits: { keywords: number; total: number } | null;
  month: number;
  asked: { keywords: number; competitors: number; gaps: number; serp: number; pages: number; places: number };
}

const money = (n: number) => `$${n.toFixed(n < 0.1 ? 3 : 2)}`;
export function estimate(s: ProjectSettings, mode: 'existing' | 'new', opts: { reuse: boolean; recrawl: boolean; balance: number | null; month: number }): Estimate {
  const lines = opts.reuse || s.budget === 'free' ? [] : estimateLines(s, mode);
  const total = Math.round(lines.reduce((t, l) => t + l.cost, 0) * 1000) / 1000;
  const r = researchRows(s, mode);
  const keywords = s.keywordLimit ?? r.ranked + r.suggestions + r.related + r.overview;
  const enough = total === 0 || opts.balance === null || opts.balance >= total;
  const big: string[] = [];
  if (total >= 0.5) big.push(`It costs about ${money(total)}.`);
  else if (opts.balance !== null && total > opts.balance * 0.5 && total > 0.05) big.push(`It uses more than half of your balance: about ${money(total)} of ${money(opts.balance)}.`);
  if (!opts.reuse && keywords > LEVELS.keywords.extensive) big.push(`It asks for ${keywords.toLocaleString('en-US')} keywords.`);
  if (!opts.reuse && r.rivals > LEVELS.competitors.extensive) big.push(`It looks for ${r.rivals} competitors and opens their home pages.`);
  if (mode === 'existing' && opts.recrawl && s.maxPages > 1000) big.push(`It may read up to ${s.maxPages.toLocaleString('en-US')} pages of the site, at a polite speed.`);
  let fits: Estimate['fits'] = null;
  if (!enough && opts.balance !== null) {
    const costOf = (n: number) => estimateLines({ ...s, keywordLimit: n }, mode).reduce((t, l) => t + l.cost, 0);
    let lo = 0;
    for (let n = 50, step = 1600; step >= 50; step = Math.floor(step / 2)) while (n + step <= keywords && costOf(n + step) <= opts.balance) { n += step; lo = n; }
    if (lo) fits = { keywords: lo, total: Math.round(costOf(lo) * 1000) / 1000 };
  }
  return { lines, total, requests: lines.reduce((t, l) => t + l.requests, 0), balance: opts.balance, enough, big, fits, month: opts.month, asked: { keywords: opts.reuse ? 0 : keywords, competitors: r.rivals, gaps: r.gaps, serp: r.serp, pages: s.maxPages, places: r.local + r.countries } };
}
