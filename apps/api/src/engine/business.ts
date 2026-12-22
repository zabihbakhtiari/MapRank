import type { Business, GeoMode, PageRecord, Place, Project, SiteContext } from '../types.ts';
import { ngrams, normalizeKeyword, stems, titleCase, tokens } from './text.ts';
import { gazetteer, isoOf, ordinaryWord, placeKey, placesIn, type Gazetteer } from './places.ts';
import { slugPhrase } from './understand.ts';

export type Role = 'home' | 'service' | 'location' | 'pricing' | 'article' | 'index' | 'media' | 'utility';

/** Somebody asking what a thing costs or brings in. "Is it worth it" asks something else. */
export const PRICE = /\b(?:price|prices|pricing|cost|costs|cheap|cheapest|how much|rates|fees|quote|(?:go|goes|going) for|fetch|per (?:kg|kilo|pound|ton|tonne)|(?<!\b(?:is it|it is|it's|its|not) )worth(?! it\b))\b/;
const PRICE_PAGE = /\b(?:price|prices|pricing|cost|costs|rates|fees|charges|price list)\b/;
const ARTICLE_PATH = /\/(?:blog|news|articles?|guides?|posts?|learn|resources|recipes?|advice|help|faqs?)\/|\/20\d\d\/\d\d\//;
const LOCATION_PATH = /\/(?:locations?|services?-areas?|areas?(?:-we-(?:serve|cover))?|suburbs|cities|towns)\//;
const MEDIA_PATH = /(?:^|\/)(?:videos?|photos?|gallery|images|portfolio|projects)\//;
const ASKING = /\?|^(?:how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b|\b(?:guide|explained|tips|checklist|vs|versus|glossary|what to do|things to|reasons|steps to|ways to|difference between)\b/;

/** What a page is for. A price search belongs on a price page, and an article is no place for "call now" searches. */
export function rolesOf(pages: PageRecord[], kinds: Map<string, 'content' | 'utility'>, homeUrl: string, titles: Map<string, string>): Map<string, Role> {
  const paths = pages.map((p) => new URL(p.url).pathname.toLowerCase());
  const parents = new Map<string, number>();
  for (const p of paths) {
    const up = p.slice(0, p.lastIndexOf('/'));
    if (up) parents.set(up, (parents.get(up) ?? 0) + 1);
  }
  return new Map(
    pages.map((p, i) => {
      const path = paths[i];
      const head = `${titles.get(p.url) ?? p.title} ${p.h1}`.toLowerCase();
      const slug = slugPhrase(p.url);
      const asks = ASKING.test((titles.get(p.url) ?? p.title).toLowerCase()) || ASKING.test(p.h1.toLowerCase()) || ASKING.test(slug);
      const role: Role =
        p.url === homeUrl ? 'home'
        : kinds.get(p.url) === 'utility' ? 'utility'
        : MEDIA_PATH.test(path + '/') ? 'media'
        : LOCATION_PATH.test(path) ? 'location'
        : /^\/(?:reviews|testimonials|blog|news|articles|guides|services|services?-areas?|areas|locations|products|shop)\/?$/.test(path) || (parents.get(path) ?? 0) >= 3 ? 'index'
        // "/prices" stays the price page when its heading ends in "guide"
        : PRICE_PAGE.test(slug) && (!asks || (!ASKING.test(slug) && slug.split(' ').length <= 2)) ? 'pricing'
        : ARTICLE_PATH.test(path) || asks || slug.split(' ').length >= 6 ? 'article'
        : PRICE_PAGE.test(head) && PRICE_PAGE.test(p.h1.toLowerCase()) ? 'pricing'
        : 'service';
      return [p.url, role];
    }),
  );
}

/** What someone wrote the business does not do: "they do not do any pickups". */
export function refusals(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.toLowerCase().matchAll(/\b(?:(?:do|does|did|will|can)(?: not|n['’]t)|cannot|never|no longer)\s+(?:(?:do|offer|provide|sell|have|take|accept|work with|handle|buy|make|any|the)\s+)*([a-z][a-z -]{2,50})/g)) {
    const words = tokens(m[1]).slice(0, 4);
    const stop = words.findIndex((w) => ['and', 'or', 'but', 'so', 'because', 'for', 'from', 'in', 'at', 'on', 'to', 'just', 'only'].includes(w));
    const name = (stop < 0 ? words : words.slice(0, stop)).join(' ');
    if (name.length > 2) out.add(name);
  }
  return [...out].slice(0, 12);
}

function kindOf(siteType: string): Business['kind'] {
  return /^Local/.test(siteType) ? 'service' : /store/i.test(siteType) ? 'shop' : /^Software/.test(siteType) ? 'software' : /^Publisher/.test(siteType) ? 'publisher' : 'other';
}

/** Services as the site names them in its addresses, for example "Accident towing" or "Towing boats". */
function servicesOf(pages: PageRecord[], roles: Map<string, Role>, placeNames: Set<string>, central: string): Business['services'] {
  const seen = new Set<string>();
  const out: Business['services'] = [];
  const main = new Set(stems(central));
  for (const p of pages) {
    if (roles.get(p.url) !== 'service') continue;
    const parts = new URL(p.url).pathname.split('/').filter(Boolean);
    const own = slugPhrase(p.url);
    if (!own || own.length > 60) continue;
    const words = own.split(' ').filter((w) => !placeNames.has(w));
    const parent = parts.length > 1 ? parts.at(-2)!.replace(/[-_]+/g, ' ') : '';
    // "/towing/boats" is about towing boats
    const name = words.length <= 2 && parent && !/^(?:services?|products?|shop|store|category|collections?)$/.test(parent) && stems(parent).some((s) => main.has(s)) && !stems(own).some((s) => main.has(s)) ? `${words.join(' ')} ${parent}` : words.join(' ');
    const key = [...new Set(stems(name))].sort().join(' ');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name: titleCase(name), url: p.url, from: 'site' });
  }
  return out;
}

export interface Known {
  business: Business;
  places: Gazetteer;
}

/** What the business does and where, from its own words first and the user's settings on top. */
export async function knowBusiness(project: Project, context: SiteContext, pages: PageRecord[], roles: Map<string, Role>, titles: Map<string, string>): Promise<Known> {
  const s = project.settings;
  const iso = isoOf(s.market);
  const kind = kindOf(context.siteType);
  const countries = (s.countries ?? []).filter((c) => c !== s.market).map(isoOf);
  let areas: Place[] = s.areas ?? [];
  let areasFrom: Business['areasFrom'] = areas.length ? 'you' : null;

  // Places the site has pages about, or names in its titles.
  const served = new Map<string, number>();
  const heads = pages.filter((p) => roles.get(p.url) !== 'utility').map((p) => ({ role: roles.get(p.url)!, text: `${titles.get(p.url) ?? p.title}. ${p.h1}. ${slugPhrase(p.url)}`, h2: p.h2.join('. ') }));
  if (heads.length) {
    const all = await placesIn(iso);
    const known = new Map<string, Place[]>();
    for (const p of all) if (p.type !== 'country') known.set(placeKey(p.name), [...(known.get(placeKey(p.name)) ?? []), p]);
    const lower = new Set(pages.flatMap((p) => p.text.slice(0, 3000).match(/\b[a-z]{4,}\b/g) ?? []));
    const spotIn = (text: string) => {
      const found = new Set<string>();
      for (const g of ngrams(text, 3)) {
        const k = placeKey(g);
        // a name the site also writes in small letters is an ordinary word there
        if (known.has(k) && !ordinaryWord(k) && (k.includes(' ') || !lower.has(k))) found.add(k);
      }
      return found;
    };
    for (const h of heads) for (const k of spotIn(h.text)) served.set(k, (served.get(k) ?? 0) + (h.role === 'location' ? 3 : 1));
    if (!areas.length && (kind === 'service' || kind === 'other')) {
      const best = [...served].filter(([k]) => known.get(k)!.some((p) => p.type === 'city')).sort((a, b) => b[1] - a[1])[0];
      // one town has to stand out before the site is treated as local to it
      if (best && best[1] >= Math.max(2, heads.length * 0.12)) {
        const options = known.get(best[0])!.filter((p) => p.type === 'city');
        const regionVotes = new Map<string, number>();
        for (const [k, n] of served) for (const p of known.get(k)!) if (p.region) regionVotes.set(p.region, (regionVotes.get(p.region) ?? 0) + n / known.get(k)!.length);
        areas = [options.sort((a, b) => (regionVotes.get(b.region) ?? 0) - (regionVotes.get(a.region) ?? 0) || Number(b.code > 0) - Number(a.code > 0))[0]];
        areasFrom = 'site';
      }
    }
  }
  const mode: GeoMode = s.geoMode ?? (countries.length ? 'international' : areas.length > 1 ? 'locations' : areas.length ? (areas[0].type === 'region' ? 'region' : 'location') : 'country');
  if (mode === 'country' || mode === 'international') areas = s.areas?.length && mode === 'country' && !s.geoMode ? areas : [];
  if (!areas.length) areasFrom = null;
  const wide = !areas.length;

  const areaNames = new Set(areas.flatMap((a) => placeKey(a.name).split(' ')));
  const services: Business['services'] = [
    ...(s.services ?? []).map((name) => ({ name: titleCase(normalizeKeyword(name)), url: null, from: 'you' as const })),
    ...servicesOf(pages, roles, new Set([...areaNames, ...[...served.keys()].flatMap((k) => k.split(' ')).filter((w) => !ordinaryWord(w))]), context.centralEntity),
  ];
  const seen = new Set<string>();
  const business: Business = {
    kind,
    services: services.filter((x) => x.name && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase())).slice(0, 60),
    notServices: [...new Set([...(s.notServices ?? []), ...(s.notServices?.length ? [] : refusals(`${project.description}. ${s.sourceContext ?? ''}`))].map(normalizeKeyword).filter(Boolean))],
    areas,
    areasFrom,
    served: [...served.keys()],
    geoMode: mode,
  };
  return { business, places: await gazetteer(iso, areas, new Set(served.keys()), wide, countries) };
}
