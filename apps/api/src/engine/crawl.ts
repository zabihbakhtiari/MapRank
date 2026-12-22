import { USER_AGENT } from '../config.ts';
import type { PageRecord } from '../types.ts';
import { extractPage, normalizeUrl, siteKey } from './extract.ts';

export interface CrawlOptions {
  maxPages: number;
  concurrency?: number;
  signal?: AbortSignal;
  onProgress?: (done: number, queued: number, url: string) => void;
  /** Replaces the plain page request, for callers that need to see redirects and failures. */
  fetcher?: typeof fetchText;
  /** Every HTML page that was read, including the ones left out of the result (noindex, other canonical). */
  onPage?: (page: PageRecord, html: string) => void;
}

export interface CrawlResult {
  pages: PageRecord[];
  start: string;
  fetched: number;
  skipped: { url: string; reason: string }[];
  sitemapUrls: number;
  sitemap: string[];
  /** False when the page limit was reached with addresses still waiting. */
  complete: boolean;
}

export async function fetchText(url: string, signal: AbortSignal | undefined, timeoutMs: number, accept: string): Promise<{ status: number; url: string; type: string; body: string } | null> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetch(url, {
      signal: sig,
      redirect: 'follow',
      headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'en' },
    });
    const type = res.headers.get('content-type') ?? '';
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > 4_000_000) {
      await res.body?.cancel();
      return { status: res.status, url: res.url, type, body: '' };
    }
    const body = await res.text();
    return { status: res.status, url: res.url, type, body };
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

interface Robots {
  disallow: RegExp[];
  sitemaps: string[];
}

export function parseRobots(txt: string): Robots {
  const disallow: RegExp[] = [];
  const sitemaps: string[] = [];
  let applies = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'sitemap') sitemaps.push(val);
    else if (key === 'user-agent') applies = val === '*' || /maprank/i.test(val);
    else if (key === 'disallow' && applies && val) {
      const pattern = val.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$');
      try {
        disallow.push(new RegExp('^' + pattern));
      } catch {
        /* ignore a rule we cannot express */
      }
    }
  }
  return { disallow, sitemaps };
}

export async function readSitemaps(urls: string[], host: string, limit: number, signal?: AbortSignal, allowed: (url: string) => boolean = () => true): Promise<string[]> {
  const found = new Set<string>();
  const queue = [...new Set(urls)];
  const visited = new Set<string>();
  let fetches = 0;
  while (queue.length && found.size < limit && fetches < 60) {
    const batch = queue.splice(0, 6).filter((u) => !visited.has(u));
    batch.forEach((u) => visited.add(u));
    fetches += batch.length;
    const results = await Promise.all(batch.map((u) => fetchText(u, signal, 15000, 'application/xml,text/xml,*/*')));
    for (const r of results) {
      if (!r || r.status !== 200 || !r.body) continue;
      const isIndex = /<sitemapindex/i.test(r.body);
      for (const m of r.body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)) {
        const loc = m[1].replace(/&amp;/g, '&');
        if (isIndex || /\.xml(?:\.gz)?$/i.test(loc)) {
          if (!loc.endsWith('.gz') && allowed(loc)) queue.push(loc);
          continue;
        }
        const n = normalizeUrl(loc);
        if (!n) continue;
        try {
          if (siteKey(new URL(n).host) !== host) continue;
        } catch {
          continue;
        }
        found.add(n);
        if (found.size >= limit) break;
      }
    }
  }
  return [...found];
}

function pathDepth(url: string): number {
  const p = new URL(url).pathname;
  return p === '/' ? 0 : p.split('/').filter(Boolean).length;
}

/**
 * Crawls one site: robots.txt and sitemaps first, then link discovery, shallow pages before deep ones.
 * Only indexable HTML pages on the same host are kept.
 */
export async function crawlSite(startInput: string, opts: CrawlOptions): Promise<CrawlResult> {
  const withProto = /^https?:\/\//i.test(startInput) ? startInput : `https://${startInput}`;
  const concurrency = opts.concurrency ?? 12;
  const get = opts.fetcher ?? fetchText;
  const skipped: CrawlResult['skipped'] = [];

  // Resolve the real home URL (protocol, www, redirects) before anything else.
  let home = await get(withProto, opts.signal, 20000, 'text/html,*/*');
  if (!home && withProto.startsWith('https://')) home = await get(withProto.replace('https://', 'http://'), opts.signal, 20000, 'text/html,*/*');
  if (!home) throw new Error(`Could not reach ${startInput}. Check the address and that the site is online.`);
  if (home.status >= 400) throw new Error(`${startInput} answered with HTTP ${home.status}. The site may be blocking crawlers.`);
  const origin = new URL(home.url).origin;
  const host = siteKey(new URL(home.url).host);
  const start = normalizeUrl(home.url) ?? origin + '/';

  const robotsRes = await fetchText(origin + '/robots.txt', opts.signal, 10000, 'text/plain,*/*');
  const robots = robotsRes && robotsRes.status === 200 ? parseRobots(robotsRes.body) : { disallow: [], sitemaps: [] };
  const allowed = (url: string) => {
    const p = new URL(url).pathname;
    return !robots.disallow.some((re) => re.test(p));
  };

  const sitemapSeeds = robots.sitemaps.length ? robots.sitemaps : [origin + '/sitemap.xml', origin + '/sitemap_index.xml', origin + '/wp-sitemap.xml'];
  const sitemapUrls = await readSitemaps(sitemapSeeds, host, opts.maxPages * 3, opts.signal);

  // Queue buckets by depth: index = depth, so shallow pages are always fetched first.
  const buckets: string[][] = [];
  const known = new Map<string, number>();
  const enqueue = (url: string, depth: number) => {
    if (known.has(url)) return;
    known.set(url, depth);
    (buckets[depth] ??= []).push(url);
  };
  enqueue(start, 0);
  for (const u of sitemapUrls) enqueue(u, Math.max(1, pathDepth(u)));

  const next = (): string | null => {
    for (const b of buckets) if (b?.length) return b.shift()!;
    return null;
  };

  const pages = new Map<string, PageRecord>();
  let fetched = 0;
  let active = 0;

  const handle = async (url: string) => {
    const depth = known.get(url) ?? 0;
    if (!allowed(url)) {
      skipped.push({ url, reason: 'blocked by robots.txt' });
      return;
    }
    const res = url === start && home ? home : await get(url, opts.signal, 15000, 'text/html,application/xhtml+xml');
    fetched++;
    if (!res) {
      skipped.push({ url, reason: 'no response' });
      return;
    }
    if (res.status !== 200) {
      skipped.push({ url, reason: `HTTP ${res.status}` });
      return;
    }
    if (!/html/i.test(res.type) || !res.body) {
      skipped.push({ url, reason: 'not an HTML page' });
      return;
    }
    const finalUrl = normalizeUrl(res.url);
    if (!finalUrl || siteKey(new URL(finalUrl).host) !== host) {
      skipped.push({ url, reason: 'redirects off site' });
      return;
    }
    if (pages.has(finalUrl)) return;
    const page = extractPage(res.body, finalUrl, depth, host);
    opts.onPage?.(page, res.body);
    for (const l of page.links) enqueue(l.to, depth + 1);
    if (page.noindex) {
      skipped.push({ url: finalUrl, reason: 'noindex' });
      return;
    }
    if (page.canonical && page.canonical !== finalUrl) {
      skipped.push({ url: finalUrl, reason: `canonical points to ${page.canonical}` });
      enqueue(page.canonical, depth);
      return;
    }
    known.set(finalUrl, Math.min(known.get(finalUrl) ?? depth, depth));
    pages.set(finalUrl, page);
    opts.onProgress?.(pages.size, known.size, finalUrl);
  };

  await new Promise<void>((resolve, reject) => {
    let failed = false;
    const pump = () => {
      if (failed) return;
      if (opts.signal?.aborted) {
        failed = true;
        reject(new Error('cancelled'));
        return;
      }
      while (active < concurrency && pages.size + active < opts.maxPages) {
        const url = next();
        if (!url) break;
        active++;
        handle(url)
          .catch((e) => {
            if (opts.signal?.aborted) {
              failed = true;
              reject(new Error('cancelled'));
            } else skipped.push({ url, reason: String((e as Error).message ?? e) });
          })
          .finally(() => {
            active--;
            pump();
          });
      }
      if (active === 0) resolve();
    };
    pump();
  });

  home = null;
  return { pages: [...pages.values()], start, fetched, skipped, sitemapUrls: sitemapUrls.length, sitemap: sitemapUrls, complete: next() === null };
}
