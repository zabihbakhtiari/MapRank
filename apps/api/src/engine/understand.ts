import type { PageRecord, ProjectSettings, SiteContext } from '../types.ts';
import { contentTokens, ngrams, normalizeKeyword, tokens } from './text.ts';

const TITLE_SEP = /\s+[|–—·•»:-]\s+|\s*[|»•]\s*/;
const UTILITY_PATH = /(?:^|\/)(?:contact|contact-us|about|about-us|privacy|privacy-policy|terms|terms-of-service|terms-of-use|terms-and-conditions|cookie|cookies|cookie-policy|legal|disclaimer|sitemap|html-sitemap|careers|jobs|thank-you|thanks|404|login|account|cart|checkout|wishlist|refund-policy|returns|shipping-policy|accessibility|imprint|unsubscribe|search)(?:\/|$)|(?:^|\/)(?:tag|tags|author|authors)\//i;

export interface Understanding {
  context: SiteContext;
  cleanTitles: Map<string, string>;
  kinds: Map<string, 'content' | 'utility'>;
  brandTokens: Set<string>;
  homeUrl: string;
}

function domainLabel(domain: string): string {
  const host = domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  return host.split('.')[0].toLowerCase();
}

function slugPhrase(url: string): string {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    return seg.replace(/\.[a-z0-9]+$/i, '').replace(/[-_+]+/g, ' ');
  } catch {
    return '';
  }
}

interface SiteTypeGuess {
  siteType: string;
  money: string;
  intent: (entity: string) => string;
}

function guessSiteType(pages: PageRecord[]): SiteTypeGuess {
  const n = Math.max(1, pages.length);
  let shop = 0;
  let local = 0;
  let saas = 0;
  let editorial = 0;
  for (const p of pages) {
    const path = new URL(p.url).pathname.toLowerCase();
    const head = `${p.title} ${p.h1}`.toLowerCase();
    const body = p.text.slice(0, 1500).toLowerCase();
    if (/\/(?:product|products|shop|store|collections?|category)\//.test(path) || /add to (?:cart|basket)|free shipping|in stock/.test(body)) shop++;
    if (/\/(?:locations?|service-areas?|areas?-we-serve|near-me)\b/.test(path) || /free (?:estimate|quote|inspection)|call (?:us )?(?:now|today)|licensed|serving [a-z]+|book (?:an )?appointment|near you/.test(body + ' ' + head)) local++;
    if (/\/(?:pricing|features|integrations|demo|docs|changelog|signup|sign-up)\b/.test(path) || /free trial|book a demo|start for free|per (?:user|seat|month)/.test(body)) saas++;
    if (/\/(?:blog|news|articles?|guides?|posts?|learn|resources|recipes?)\//.test(path) || /\/20\d\d\/\d\d\//.test(path) || /\bby [A-Z][a-z]+ [A-Z][a-z]+\b.{0,40}\b(?:updated|published|posted)\b|\b\d+ comments?\b|\bmin(?:ute)? read\b|\bposted (?:on|in|by)\b|\bjump to recipe\b/i.test(p.text.slice(0, 600))) editorial++;
  }
  const share = (x: number) => x / n;
  if (share(shop) > 0.25)
    return { siteType: 'Online store', money: 'product sales', intent: (e) => `Research, compare and buy ${e}` };
  if (share(saas) > 0.06 && saas >= 3)
    return { siteType: 'Software product site', money: 'trials, demos and subscriptions', intent: (e) => `Understand, evaluate and adopt ${e}` };
  if (share(local) > 0.2)
    return { siteType: 'Local service business', money: 'calls, quotes and bookings', intent: (e) => `Find and hire a trusted provider of ${e}` };
  if (share(editorial) > 0.5)
    return { siteType: 'Publisher / content site', money: 'audience, ads and affiliate referrals', intent: (e) => `Learn about ${e} and decide what to do next` };
  return { siteType: 'Business website', money: 'enquiries and leads', intent: (e) => `Learn about ${e} and contact the business` };
}

/**
 * Learns what a crawled site is about: brand, central entity, main terms and how it earns.
 * Everything is derived from titles, headings, URLs and page mix, with no external calls.
 */
export function understandSite(pages: PageRecord[], homeUrl: string, domain: string, settings: ProjectSettings, description: string): Understanding {
  // 1. Title boilerplate: any separator-delimited segment repeated on many pages is the brand or tagline.
  const segCount = new Map<string, { n: number; raw: string }>();
  const split = new Map<string, string[]>();
  for (const p of pages) {
    const segs = p.title.split(TITLE_SEP).map((s) => s.trim()).filter(Boolean);
    split.set(p.url, segs);
    for (const s of new Set(segs.map((x) => x.toLowerCase()))) {
      const e = segCount.get(s) ?? { n: 0, raw: segs.find((x) => x.toLowerCase() === s)! };
      e.n++;
      segCount.set(s, e);
    }
  }
  const boilerMin = Math.max(3, Math.ceil(pages.length * 0.3));
  const boiler = new Set<string>();
  let brand = '';
  let brandN = 0;
  for (const [s, e] of segCount) {
    if (e.n >= boilerMin) {
      boiler.add(s);
      if (e.n > brandN) {
        brandN = e.n;
        brand = e.raw;
      }
    }
  }
  const label = domainLabel(domain);
  if (!brand) brand = label;

  const cleanTitles = new Map<string, string>();
  const kinds = new Map<string, 'content' | 'utility'>();
  for (const p of pages) {
    const segs = (split.get(p.url) ?? []).filter((s) => !boiler.has(s.toLowerCase()));
    const t = segs.join(' - ') || p.h1 || slugPhrase(p.url) || p.title;
    cleanTitles.set(p.url, t);
    const path = new URL(p.url).pathname;
    kinds.set(p.url, UTILITY_PATH.test(path) ? 'utility' : 'content');
  }

  // 2. Weighted phrase statistics over titles, H1s, slugs and subheadings.
  const score = new Map<string, number>();
  const df = new Map<string, number>();
  const home = pages.find((p) => p.url === homeUrl);
  for (const p of pages) {
    if (kinds.get(p.url) === 'utility') continue;
    const best = new Map<string, number>();
    const feed = (text: string, w: number) => {
      for (const g of ngrams(text, 4)) if ((best.get(g) ?? 0) < w) best.set(g, w);
    };
    feed(cleanTitles.get(p.url) ?? '', 3);
    feed(p.h1, 3);
    feed(slugPhrase(p.url), 2);
    for (const h of p.h2.slice(0, 12)) feed(h, 1);
    feed(p.metaDescription, 1);
    for (const [g, w] of best) {
      score.set(g, (score.get(g) ?? 0) + w);
      if (w >= 2) df.set(g, (df.get(g) ?? 0) + 1);
    }
  }

  // Brand tokens are the brand words that also appear in the domain, so a generic word in the brand is kept.
  const brandTokens = new Set<string>([label]);
  for (const t of tokens(brand)) if (t.length >= 4 && label.includes(t)) brandTokens.add(t);

  const homeText = home ? `${home.title} ${home.h1} ${home.metaDescription}`.toLowerCase() : '';
  const ranked: { term: string; score: number; n: number; base: number }[] = [];
  for (const [g, s] of score) {
    const toks = g.split(' ');
    if (toks.some((t) => brandTokens.has(t))) continue;
    if ((df.get(g) ?? 0) < 2 && pages.length > 6) continue;
    if (toks.length === 1 && toks[0].length < 3) continue;
    const lenBoost = [0, 1, 1.9, 2.3, 2.3][toks.length] ?? 2;
    const homeBoost = homeText.includes(g) ? 1.6 : 1;
    ranked.push({ term: g, score: s * lenBoost * homeBoost, n: toks.length, base: s });
  }
  ranked.sort((a, b) => b.score - a.score);

  // Drop phrases that are fragments of a stronger phrase or weak extensions of one.
  const picked: typeof ranked = [];
  const within = (small: string, big: string) => (' ' + big + ' ').includes(' ' + small + ' ');
  for (const r of ranked) {
    if (picked.length >= 40) break;
    // a fragment that almost only ever appears inside a chosen longer phrase adds nothing
    if (picked.some((t) => t.n > r.n && within(r.term, t.term) && r.base <= t.base * 1.3)) continue;
    // a longer phrase must carry real weight of its own next to the shorter one it extends
    if (picked.some((t) => t.n < r.n && within(t.term, r.term) && r.base < t.base * 0.12)) continue;
    picked.push(r);
  }
  const topTerms = picked.map((r) => ({ term: r.term, score: Math.round(r.score * 10) / 10 }));

  const guess = guessSiteType(pages);
  const override = normalizeKeyword(settings.centralEntity ?? '');
  const centralEntity = override || topTerms[0]?.term || normalizeKeyword(label);

  const notes: string[] = [];
  if (!override && topTerms.length) notes.push(`Central entity inferred from ${pages.length} page titles, headings and URLs. Override it in project settings if it is wrong.`);
  if (boiler.size) notes.push(`Ignored repeated title text: ${[...boiler].slice(0, 3).map((b) => `"${b}"`).join(', ')}.`);

  const seeds: string[] = [centralEntity];
  const centralToks = new Set(contentTokens(centralEntity));
  for (const t of topTerms) {
    if (seeds.length >= 9) break;
    if (t.term === centralEntity) continue;
    const toks = t.term.split(' ');
    // a bare single word is too ambiguous to seed keyword research on its own:
    // pair it with the central entity in the word order the site itself uses
    if (toks.length === 1) {
      if (centralToks.has(toks[0]) || centralToks.size > 2) continue;
      const a = `${centralEntity} ${t.term}`;
      const b = `${t.term} ${centralEntity}`;
      const sa = score.get(a) ?? 0;
      const sb = score.get(b) ?? 0;
      if (sa === 0 && sb === 0) continue;
      const combined = sb > sa ? b : a;
      if (!seeds.some((s) => s === combined)) seeds.push(combined);
      continue;
    }
    if (!seeds.includes(t.term)) seeds.push(t.term);
  }
  for (const s of settings.subtopics ?? []) {
    const k = normalizeKeyword(s);
    if (k && !seeds.includes(k)) seeds.push(k);
  }

  const sourceContext =
    (settings.sourceContext ?? '').trim() ||
    description.trim() ||
    `${guess.siteType} about ${centralEntity}. It earns through ${guess.money}, so the topics closest to that are the core of the map and everything else supports them.`;

  return {
    context: {
      centralEntity,
      sourceContext,
      siteType: guess.siteType,
      centralIntent: guess.intent(centralEntity),
      brand,
      topTerms: topTerms.slice(0, 30),
      seeds,
      notes,
    },
    cleanTitles,
    kinds,
    brandTokens,
    homeUrl,
  };
}

/** Context for a site that does not exist yet: everything comes from what the user typed. */
export function understandSeed(seed: string, description: string, settings: ProjectSettings): Understanding {
  const centralEntity = normalizeKeyword(settings.centralEntity || seed);
  const seeds = [centralEntity];
  for (const s of settings.subtopics ?? []) {
    const k = normalizeKeyword(s);
    if (k && !seeds.includes(k)) seeds.push(k);
  }
  const d = `${description} ${settings.sourceContext ?? ''}`.toLowerCase();
  let siteType = 'New website';
  let money = 'enquiries and leads';
  let intent = `Learn about ${centralEntity} and take the next step`;
  if (/\b(shop|store|ecommerce|e-commerce|sell|products?)\b/.test(d)) {
    siteType = 'Online store';
    money = 'product sales';
    intent = `Research, compare and buy ${centralEntity}`;
  } else if (/\b(saas|software|app|platform|tool|subscription)\b/.test(d)) {
    siteType = 'Software product site';
    money = 'trials, demos and subscriptions';
    intent = `Understand, evaluate and adopt ${centralEntity}`;
  } else if (/\b(local|service|services|clinic|contractor|agency|studio|near|city|area)\b/.test(d)) {
    siteType = 'Local service business';
    money = 'calls, quotes and bookings';
    intent = `Find and hire a trusted provider of ${centralEntity}`;
  } else if (/\b(blog|affiliate|ads|adsense|magazine|news|niche site)\b/.test(d)) {
    siteType = 'Publisher / content site';
    money = 'audience, ads and affiliate referrals';
    intent = `Learn about ${centralEntity} and decide what to do next`;
  }
  const sourceContext =
    (settings.sourceContext ?? '').trim() || description.trim() || `${siteType} about ${centralEntity}. It earns through ${money}.`;
  return {
    context: {
      centralEntity,
      sourceContext,
      siteType,
      centralIntent: intent,
      brand: '',
      topTerms: [],
      seeds,
      notes: ['New site: the map is built from your seed topic, description and keyword research only.'],
    },
    cleanTitles: new Map(),
    kinds: new Map(),
    brandTokens: new Set(),
    homeUrl: '',
  };
}

export { slugPhrase };
