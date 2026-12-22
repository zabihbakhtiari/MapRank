import type { Business, RivalRow } from '../types.ts';
import { fetchHtml, isPublicHost } from './audit.ts';
import { fetchText, parseRobots, readSitemaps } from './crawl.ts';
import { siteKey } from './extract.ts';
import { gist, tokens } from './text.ts';
import { load } from 'cheerio/slim';

export const RIVAL_LABELS: Record<RivalRow['kind'], string> = {
  direct: 'Direct business competitor',
  search: 'Competes in search only',
  content: 'Content site',
  directory: 'Directory or marketplace',
  info: 'Reference site',
  irrelevant: 'Not a competitor',
};

/** Sites that show up for everything. They take a place in the results, but nobody competes with them for customers. */
const DIRECTORY = /(^|\.)(facebook|instagram|youtube|tiktok|linkedin|pinterest|reddit|quora|amazon|ebay|gumtree|craigslist|yelp|yellowpages|whitepages|truelocal|localsearch|hotfrog|mapquest|tripadvisor|trustpilot|productreview|oneflare|hipages|airtasker|serviceseeking|wordofmouth|startlocal|bark|thumbtack|angi|homeadvisor|checkatrade|trustatrader|yell|cylex|brownbook|foursquare|nextdoor|womo|alibaba|etsy|carsales|autotrader|indeed|seek|glassdoor|jora|houzz|clutch|g2|capterra|apps|play|google|bing|apple)\./;
const INFO = /(\.gov|\.edu|\.gov\.[a-z]{2}|\.edu\.[a-z]{2}|\.ac\.[a-z]{2}|\.mil|\.int)$|(^|\.)(wikipedia|wiktionary|wikihow|britannica|merriam-webster|dictionary|cambridge|investopedia|archive)\./;
const CONTENT = /(^|\.)(medium|forbes|businessinsider|nytimes|theguardian|bbc|cnn|news|abc|sbs|smh|theage|adelaidenow|9news|7news|huffpost|buzzfeed|wordpress|blogspot|substack|tumblr|canstar|finder|choice|moneysmart|whichcar|carsguide|drive|caradvice|motortrend|caranddriver)\./;

/** The public home page and sitemap of a site. Nothing behind a login, nothing the robots file closes off. */
async function look(domain: string): Promise<{ title: string; text: string; pages: number | null; services: string[] } | null> {
  if (!(await isPublicHost(domain))) return null;
  const home = await fetchHtml(`https://${domain}/`, true, 8000);
  if (!home?.html || home.status >= 400) return null;
  const $ = load(home.html);
  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const services = [...new Set($('nav a, header a').toArray().map((a) => $(a).text().replace(/\s+/g, ' ').trim()).filter((t) => t.length > 3 && t.length < 40 && !/^(?:home|about|contact|blog|menu|login|sign|cart|call|news|faq|gallery|reviews|services|get |book|free |our )/i.test(t)))].slice(0, 8);
  $('script, style, noscript, svg').remove();
  const text = `${title} ${$('h1').first().text()} ${$('meta[name="description"]').attr('content') ?? ''} ${$('body').text().slice(0, 4000)}`.toLowerCase();
  let pages: number | null = null;
  try {
    const origin = new URL(home.url).origin;
    const host = siteKey(new URL(home.url).host);
    const near = (u: string) => siteKey(new URL(u).host) === host;
    const robots = await fetchText(`${origin}/robots.txt`, undefined, 6000, 'text/plain');
    const listed = robots?.status === 200 ? parseRobots(robots.body).sitemaps.filter(near) : [];
    const urls = await readSitemaps(listed.length ? listed : [`${origin}/sitemap.xml`], host, 3000, AbortSignal.timeout(9000), near);
    pages = urls.length || null;
  } catch {
    /* no sitemap, so the size stays unknown */
  }
  return { title, text, pages, services };
}

export interface Seen { domain: string; keywords: number; position: number | null; traffic: number }

/** Says what kind of competitor each site is, and why. Known directories are settled by name, the rest by looking at their home page. */
export async function classifyRivals(rows: Seen[], business: Business, central: string, asked: number, opts: { looks: number; signal?: AbortSignal; from?: RivalRow['from'] }): Promise<RivalRow[]> {
  const need = gist(central);
  const services = business.services.map((s) => gist(s.name)).filter((g) => g.length);
  const areas = [...business.areas.flatMap((a) => [a.name, a.region]), ...business.served].filter(Boolean).map((a) => a.toLowerCase());
  const now = Date.now();
  const out: RivalRow[] = rows.map((r) => {
    const base = { domain: r.domain, keywords: r.keywords, position: r.position, traffic: Math.round(r.traffic), seen: null, from: opts.from ?? ('search' as const), found: now };
    const d = `.${r.domain}`;
    if (DIRECTORY.test(d)) return { ...base, kind: 'directory' as const, why: 'A directory, shop or social site. It ranks for many businesses at once.' };
    if (INFO.test(d)) return { ...base, kind: 'info' as const, why: 'A public or reference site. It explains, it does not sell.' };
    if (CONTENT.test(d)) return { ...base, kind: 'content' as const, why: 'A news or advice site. It competes for readers, not for customers.' };
    return { ...base, kind: 'search' as const, why: `Ranks for ${r.keywords} of the ${asked} searches that were checked. Its own site was not opened.` };
  });
  const queue = out.filter((r) => r.kind === 'search').slice(0, opts.looks);
  let next = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < queue.length && !opts.signal?.aborted) {
        const r = queue[next++];
        const s = await look(r.domain).catch(() => null);
        if (!s) continue;
        r.seen = { title: s.title.slice(0, 140), pages: s.pages, services: s.services };
        const words = new Set(gist(`${s.title} ${s.text}`));
        const same = need.every((w) => words.has(w)) || services.some((g) => g.every((w) => words.has(w)));
        const inTitle = need.some((w) => gist(s.title).includes(w)) || services.some((g) => g.every((w) => gist(s.title).includes(w)));
        const place = areas.find((a) => s.text.includes(a));
        const local = business.areas.length > 0;
        const articles = /\b(?:magazine|blog|news|reviews? site|compare)\b/.test(s.title.toLowerCase());
        if (same && inTitle && (!local || place)) Object.assign(r, { kind: 'direct', why: `Offers the same thing${place ? ` and names ${place.replace(/\b\w/g, (c) => c.toUpperCase())}` : ''} on its home page.` });
        else if (articles) Object.assign(r, { kind: 'content', why: 'Its home page reads like a magazine or review site.' });
        else if (same) Object.assign(r, { kind: 'search', why: local ? `Offers something similar, but its home page does not name ${business.areas[0].name}.` : 'Mentions the same subject, but it is not its main offer.' });
        else Object.assign(r, { kind: 'irrelevant', why: 'Its home page does not mention what you offer.' });
      }
    }),
  );
  const order: RivalRow['kind'][] = ['direct', 'search', 'content', 'directory', 'info', 'irrelevant'];
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.keywords - a.keywords || b.traffic - a.traffic);
}

export const brandWords = (domains: string[]) => domains.flatMap((d) => tokens(d.split('.')[0]));
