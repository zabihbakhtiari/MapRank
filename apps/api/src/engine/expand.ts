import { USER_AGENT } from '../config.ts';
import { normalizeKeyword, stems } from './text.ts';

export interface Suggestion {
  kw: string;
  weight: number;
  source: string;
}

interface Market {
  gl: string;
  lang: string;
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown | null> {
  const timeout = AbortSignal.timeout(6000);
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': USER_AGENT.replace('compatible; ', ''), accept: 'application/json,text/javascript,*/*' },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) return null;
    // Google answers in the page charset; decode bytes ourselves so accents survive.
    const buf = new Uint8Array(await res.arrayBuffer());
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder('latin1').decode(buf);
    }
    return JSON.parse(text);
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

function listFrom(json: unknown): string[] {
  if (!Array.isArray(json) || !Array.isArray(json[1])) return [];
  return (json[1] as unknown[]).filter((x): x is string => typeof x === 'string');
}

const providers = {
  google: (q: string, m: Market) =>
    `https://suggestqueries.google.com/complete/search?client=firefox&hl=${m.lang}&gl=${m.gl}&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`,
  bing: (q: string, m: Market) => `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(q)}&market=${m.lang}-${m.gl.toUpperCase()}`,
  duckduckgo: (q: string) => `https://duckduckgo.com/ac/?type=list&q=${encodeURIComponent(q)}`,
};

const QUESTIONS = ['how', 'what', 'why', 'when', 'which', 'can', 'does', 'is', 'are', 'should'];
const PREFIXES = ['best', 'top', 'cheap'];
const SUFFIXES = ['for', 'with', 'without', 'vs', 'near me', 'cost', 'price', 'ideas', 'tips', 'guide', 'examples', 'types', 'benefits', 'problems', 'alternatives', 'reviews', 'services', 'tools', 'checklist', 'mistakes'];
const SHORT_QUESTIONS = ['how', 'what', 'why', 'can', 'is'];
const SHORT_SUFFIXES = ['for', 'vs', 'cost', 'near me', 'types', 'tips', 'best', 'problems'];

interface Query {
  seed: string;
  q: string;
  provider: keyof typeof providers;
  factor: number;
}

/** What customers add to the name of a service. "Ideas", "checklist" and "tools" only bring noise here. */
const SERVICE_SUFFIXES = ['near me', 'cost', 'price', 'prices', 'for', 'with', 'without', 'vs', 'reviews', 'services', 'company', '24 hour', 'open now', 'same day', 'emergency'];

function plan(seeds: string[], service: boolean): Query[] {
  const out: Query[] = [];
  seeds.forEach((seed, i) => {
    const main = i === 0;
    out.push({ seed, q: seed, provider: 'google', factor: 1 }, { seed, q: seed, provider: 'bing', factor: 0.8 }, { seed, q: seed, provider: 'duckduckgo', factor: 0.7 });
    out.push({ seed, q: seed + ' ', provider: 'google', factor: 0.9 });
    for (const w of main ? QUESTIONS : SHORT_QUESTIONS) out.push({ seed, q: `${w} ${seed}`, provider: 'google', factor: 0.7 });
    for (const w of service ? SERVICE_SUFFIXES.slice(0, main ? undefined : 8) : main ? SUFFIXES : SHORT_SUFFIXES) out.push({ seed, q: `${seed} ${w}`, provider: 'google', factor: 0.6 });
    if (main) {
      for (const w of PREFIXES) out.push({ seed, q: `${w} ${seed}`, provider: 'google', factor: 0.6 });
      for (const c of 'abcdefghijklmnopqrstuvwxyz') out.push({ seed, q: `${seed} ${c}`, provider: 'google', factor: 0.4 });
      for (const w of QUESTIONS.slice(0, 5)) out.push({ seed, q: `${w} ${seed}`, provider: 'bing', factor: 0.5 });
    }
  });
  return out;
}

export interface ExpandResult {
  suggestions: Suggestion[];
  requests: number;
  failed: number;
}

/**
 * Free keyword expansion from Google, Bing and DuckDuckGo autocomplete.
 * No key needed. Position in the suggestion list is used as a popularity signal.
 */
export async function expandKeywords(seeds: string[], market: Market, onProgress?: (done: number, total: number) => void, signal?: AbortSignal, service = false): Promise<ExpandResult> {
  const queries = plan(seeds, service);
  // Search engines sometimes answer with a broader or corrected phrase. Keep a suggestion only if it
  // still contains every meaningful word of the seed, in any order ("how to train a puppy" is fine).
  const seedStems = new Map(seeds.map((s) => [s, [...new Set(stems(s))]]));
  const merged = new Map<string, Suggestion>();
  let done = 0;
  let failed = 0;
  let googleFails = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < queries.length) {
      if (signal?.aborted) throw new Error('cancelled');
      const query = queries[cursor++];
      // If Google starts refusing, stop hammering it and let the other providers finish.
      if (query.provider === 'google' && googleFails >= 8) {
        done++;
        failed++;
        continue;
      }
      const json = await getJson(providers[query.provider](query.q, market), signal);
      done++;
      if (json === null) {
        failed++;
        if (query.provider === 'google') googleFails++;
        continue;
      }
      listFrom(json).forEach((raw, pos) => {
        const kw = normalizeKeyword(raw);
        if (!kw || kw.length < 3 || kw.split(' ').length > 9) return;
        const need = seedStems.get(query.seed) ?? [];
        if (need.length) {
          const have = new Set(stems(kw));
          if (!need.every((t) => have.has(t))) return;
        }
        const w = query.factor * Math.max(0.2, (10 - pos) / 10);
        const cur = merged.get(kw);
        if (cur) {
          cur.weight += w;
          if (!cur.source.includes(query.provider)) cur.source += '+' + query.provider;
        } else merged.set(kw, { kw, weight: w, source: query.provider });
      });
      if (done % 8 === 0) onProgress?.(done, queries.length);
    }
  };

  await Promise.all(Array.from({ length: 8 }, worker));
  onProgress?.(queries.length, queries.length);
  return { suggestions: [...merged.values()], requests: queries.length, failed };
}
