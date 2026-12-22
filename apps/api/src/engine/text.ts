import { createHash } from 'node:crypto';

export const STOPWORDS = new Set(
  `a about above after again against all am an and any are aren't as at be because been before being below between both
but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had
hadn't has hasn't have haven't having he her here hers herself him himself his how i if in into is isn't it its itself
let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own same
shan't she should shouldn't so some such than that the their theirs them themselves then there these they this those
through to too under until up very was wasn't we were weren't what when where which while who whom why with won't would
wouldn't you your yours yourself yourselves also just get got will us vs via per amp nbsp`
    .split(/\s+/)
    .filter(Boolean),
);

/** Words that say nothing about the topic when they sit at the edge of a phrase. */
const EDGE_NOISE = new Set(['home', 'page', 'welcome', 'official', 'site', 'website', 'blog', 'new', 'our', 'us', 'learn', 'read', 'click', 'here']);

const TOKEN_RE = /[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu;

export function tokens(s: string): string[] {
  return s.toLowerCase().match(TOKEN_RE) ?? [];
}

export function contentTokens(s: string): string[] {
  return tokens(s).filter((t) => !STOPWORDS.has(t) && t.length > 1);
}

/** Very light stemmer, only used for lexical overlap checks. */
export function stem(t: string): string {
  if (t.length > 5 && t.endsWith('ing')) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('es') && /(s|x|z|ch|sh)es$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  if (t.length > 4 && t.endsWith('ed')) return t.slice(0, -2);
  return t;
}

export function stems(s: string): string[] {
  return contentTokens(s).map(stem);
}

/** Words that change nothing about what a page has to say. */
export const GENERIC = new Set(['close', 'closest', 'near', 'nearby', 'nearest', 'best', 'top', 'good', 'cheap', 'cheapest', 'online', 'place', 'local', 'now', 'today', 'tonight', 'asap', 'allhours'].map(stem));

/** Different words for the same thing. "Price", "cost" and "cheap" all ask what it costs. */
const SAME: Record<string, string> = {};
for (const group of ['price cost pricing rate fee charge cheap cheapest affordable quote', 'licen licence license licensed licensing', 'insur insurance insured', 'remov remove removal removing', 'transport transportation haul hauling haulage', 'tyre tire', 'repair fix', 'lawyer attorney solicitor', 'photo picture image', 'aluminium aluminum', 'colour color', 'grey gray', 'centre center', 'jewellery jewelry', 'mould mold', 'recycl recycle recycling recycler recyclers', 'catalogue catalog'])
  for (const w of group.split(' ')) SAME[stem(w)] = SAME[w] = group.split(' ')[0];
/** Words that shape a question without naming a subject. */
const FILLER = new Set('need needed get getting want use using make take happen mean way thing someone something anyone people really actually much many long do service services company companies business provider'.split(' ').flatMap((w) => [w, stem(w)]));

/** The words that carry the meaning of a phrase, with word endings, filler and synonyms evened out. */
export function gist(s: string): string[] {
  const t = s
    .toLowerCase()
    .replace(/\bhow much\b(?!.*\b(?:weigh|weight|carry|pull|lift|hold|make|earn)\b)/g, 'price')
    .replace(/\b(what|who|how|where|it|that|there|here|let)['’]s\b/g, '$1 is')
    .replace(/['’]s\b/g, 's')
    .replace(/\bhow long\b/g, 'duration')
    .replace(/\bpick(?:ed|ing)?[ -]?ups?\b/g, 'pickup')
    .replace(/\b24 ?\/? ?7\b|\b24 ?hours?\b|\b24 ?hrs?\b/g, 'allhours');
  return [...new Set(contentTokens(t).map(stem).map((w) => SAME[w] ?? w).filter((w) => !FILLER.has(w) && !GENERIC.has(w)))];
}

/** "Near me" and its misspellings. Google reads all of them as the same local search. */
export const NEAR_ME = /\bnear(?:by|est)?(?: (?:me|ne|mw|by|you|my (?:location|area)|here))\b|\b(?:nearby|nearest|closest|in my area|close to me|around me|close by)\b/;

export function normalizeKeyword(s: string): string {
  return s
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^\p{L}\p{N}\s'&+.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .trim();
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'with']);

export function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const sa = a instanceof Set ? a : new Set(a);
  const sb = b instanceof Set ? b : new Set(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

/** Share of `needle` stems that appear in `hay` stems. */
export function containment(needle: string[], hay: Set<string>): number {
  if (!needle.length) return 0;
  let hit = 0;
  for (const t of needle) if (hay.has(t)) hit++;
  return hit / needle.length;
}

export function sha1(s: string): string {
  return createHash('sha1').update(s).digest('hex');
}

export function shortId(s: string): string {
  return sha1(s).slice(0, 12);
}

export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+(?=[A-Z0-9"'“])/).filter((s) => s.length > 20 && s.length < 400);
}

/** n-grams (1..maxN) that do not start or end with a stopword or noise word. */
export function ngrams(text: string, maxN = 4): string[] {
  const out: string[] = [];
  // split on punctuation first so phrases never span a sentence or separator
  for (const part of text.toLowerCase().split(/[|:;,.!?()\[\]{}"“”«»/\\–—-]+|\s-\s/)) {
    const toks = part.match(TOKEN_RE) ?? [];
    for (let i = 0; i < toks.length; i++) {
      for (let n = 1; n <= maxN && i + n <= toks.length; n++) {
        const first = toks[i];
        const last = toks[i + n - 1];
        if (STOPWORDS.has(first) || STOPWORDS.has(last)) continue;
        if (EDGE_NOISE.has(first) || EDGE_NOISE.has(last)) continue;
        if (first.length < 2 || last.length < 2) continue;
        if (/^\d+$/.test(first) && n === 1) continue;
        out.push(toks.slice(i, i + n).join(' '));
      }
    }
  }
  return out;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}
