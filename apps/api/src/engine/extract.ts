import { load, type CheerioAPI } from 'cheerio/slim';
import type { PageLink, PageRecord } from '../types.ts';

const SKIP_EXT = /\.(?:jpe?g|png|gif|webp|avif|svg|ico|bmp|pdf|zip|rar|gz|7z|mp[34]|mov|avi|webm|wav|css|js|mjs|json|xml|rss|atom|txt|woff2?|ttf|eot|docx?|xlsx?|pptx?|csv|exe|dmg|apk)$/i;
const SKIP_PATH = /^\/(?:wp-admin|wp-json|wp-login|wp-content|wp-includes|cdn-cgi|cart|checkout|my-account|account|login|logout|signin|signup|register|feed|search|admin|api)(?:\/|$)|\/feed\/?$|\/amp\/?$|\/page\/\d+\/?$/i;

export function siteKey(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

/** Canonical form used as the page identity: no hash, no query, no trailing slash except root. */
export function normalizeUrl(raw: string, base?: string): string | null {
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.search) return null; // parameter URLs are duplicates or facets, not topics
  if (SKIP_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) return null;
  let path = u.pathname.replace(/\/{2,}/g, '/');
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  path = path.replace(/\/index\.(?:html?|php)$/i, '') || '/';
  return `${u.protocol}//${u.host.toLowerCase()}${path}`;
}

function clean(s: string | undefined | null): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The part of the page that holds its content. A lone <article> is often just a card for another post,
 * so an element only counts when it carries a fair share of the words on the page.
 */
export function mainContent($: CheerioAPI) {
  const body = $('body');
  const enough = Math.max(200, clean(body.text()).length * 0.4);
  for (const pick of ['main, [role="main"]', 'article']) {
    const el = $(pick).first();
    if (el.length && clean(el.text()).length >= enough) return el;
  }
  return body;
}

export function extractPage(html: string, url: string, depth: number, host: string): PageRecord {
  const $ = load(html);

  const title = clean($('title').first().text());
  const metaDescription = clean($('meta[name="description"]').attr('content'));
  const robots = clean($('meta[name="robots"]').attr('content')).toLowerCase();
  const canonicalRaw = $('link[rel="canonical"]').attr('href');
  const canonical = canonicalRaw ? normalizeUrl(canonicalRaw, url) : null;

  // Links first, while navigation is still in the tree, so each one can be tagged by where it sits.
  const links: PageLink[] = [];
  const seen = new Set<string>();
  $('a[href]').each((_, el) => {
    const a = $(el);
    const rel = (a.attr('rel') ?? '').toLowerCase();
    const to = normalizeUrl(a.attr('href') ?? '', url);
    if (!to || to === url) return;
    let toHost: string;
    try {
      toHost = siteKey(new URL(to).host);
    } catch {
      return;
    }
    if (toHost !== host) return;
    const area: PageLink['area'] = a.closest('nav, header, footer, aside, [role="navigation"], [class*="menu"], [class*="breadcrumb"], [class*="sidebar"]').length ? 'nav' : 'content';
    const key = `${to}|${area}`;
    if (seen.has(key)) return;
    seen.add(key);
    const anchor = clean(a.text()) || clean(a.find('img').attr('alt')) || '';
    if (rel.includes('nofollow')) return;
    links.push({ to, anchor: anchor.slice(0, 120), area });
  });

  $('script, style, noscript, svg, nav, header, footer, aside, form, iframe, template, [role="navigation"]').remove();

  const h1 = clean($('h1').first().text());
  const main = mainContent($);

  const h2: string[] = [];
  main.find('h2, h3').each((_, el) => {
    const t = clean($(el).text());
    if (t && t.length < 140 && h2.length < 24) h2.push(t);
  });

  // Block elements end sentences that have no punctuation, e.g. list items and headings.
  main.find('p, li, h1, h2, h3, h4, h5, h6, td, th, div, br, section').each((_, el) => {
    $(el).append(' ');
  });
  const text = clean(main.text());
  const wordCount = text ? text.split(' ').length : 0;

  return {
    url,
    title,
    metaDescription,
    h1,
    h2,
    canonical,
    noindex: robots.includes('noindex'),
    wordCount,
    text: text.slice(0, 9000),
    depth,
    links,
  };
}
