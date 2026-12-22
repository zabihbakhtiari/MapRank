import { load } from 'cheerio/slim';
import { USER_AGENT } from '../config.ts';
import { store, tx } from '../db.ts';
import { isPublicHost } from '../engine/audit.ts';
import { crawlSite, type fetchText } from '../engine/crawl.ts';
import { normalizeUrl, siteKey } from '../engine/extract.ts';
import { containment, shortId, stems } from '../engine/text.ts';
import { mapOf } from '../topics.ts';
import type { LinkSuggestion, MergeSuggestion, PageRecord, PageSummary } from '../types.ts';
import { JobError, addr, all, logEvent, one, run, type Monitored } from './core.ts';
import type { JobResult } from './collect.ts';
import { approvedPlan } from './plan.ts';

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export const ISSUES: Record<string, { label: string; severity: Severity; fix: string }> = {
  'server-error': { label: 'Page gives a server error', severity: 'critical', fix: 'Open the page and check the server log. Ask your host if it happens on many pages.' },
  noindex: { label: 'Page is hidden from Google', severity: 'high', fix: 'Remove the noindex tag if this page should be found in search. If it should stay hidden, take it out of the sitemap and ignore this issue.' },
  'broken-internal': { label: 'Broken link on your site', severity: 'high', fix: 'Point the links to a working page, or remove them. If the page moved, redirect the old address to the new one.' },
  'canonical-broken': { label: 'Canonical points to a page that does not work', severity: 'high', fix: 'Set the canonical tag to the address of this page, or to a working page with the same content.' },
  'redirect-loop': { label: 'Redirect that never ends', severity: 'high', fix: 'Find the rules that send the address back to itself and keep only one.' },
  'sitemap-broken': { label: 'Sitemap lists a page that does not work', severity: 'medium', fix: 'Remove the address from the sitemap, or bring the page back.' },
  'redirect-chain': { label: 'Several redirects in a row', severity: 'medium', fix: 'Send the first address straight to the last one, and link to the last one.' },
  'title-missing': { label: 'No page title', severity: 'high', fix: 'Add a title that says what the page offers, in about 60 characters.' },
  'title-duplicate': { label: 'Same title on several pages', severity: 'medium', fix: 'Give each page its own title. If the pages are about the same thing, consider combining them.' },
  'h1-missing': { label: 'No main heading', severity: 'medium', fix: 'Add one H1 that says what the page is about.' },
  'h1-duplicate': { label: 'Same main heading on several pages', severity: 'low', fix: 'Give each page a heading that fits only that page.' },
  'meta-missing': { label: 'No meta description', severity: 'low', fix: 'Write one or two sentences, up to about 155 characters, that say what the visitor gets.' },
  'meta-duplicate': { label: 'Same meta description on several pages', severity: 'low', fix: 'Write a description for each page, or leave it out where Google can pick a better line.' },
  'canonical-other': { label: 'Canonical names another page', severity: 'low', fix: 'Check that the other page is the one Google should show. If not, point the canonical at this page.' },
  orphan: { label: 'No page links here', severity: 'medium', fix: 'Add a link from at least one related page.' },
  'sitemap-missing': { label: 'No sitemap found', severity: 'low', fix: 'Publish an XML sitemap and name it in robots.txt.' },
  'broken-external': { label: 'Broken link to another site', severity: 'low', fix: 'Replace the link with a working page, or remove it.' },
};

interface Seen {
  status: number; // 0 when the server did not answer
  final: string;
  hops: string[];
  loop: boolean;
  ms: number;
}
interface Found {
  check: string;
  url: string;
  severity: Severity;
  evidence: string[];
}

/** Follows redirects one at a time, so chains and loops can be seen. */
async function follow(start: string, signal: AbortSignal | undefined, timeoutMs: number, accept: string, method: 'GET' | 'HEAD' = 'GET', guard = false) {
  const t = performance.now();
  const hops: string[] = [];
  let url = start;
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  for (;;) {
    if (guard && !(await isPublicHost(new URL(url).hostname.replace(/^\[|\]$/g, '')))) return null;
    const res = await fetch(url, { method, signal: sig, redirect: 'manual', headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'en' } });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    const ms = Math.round(performance.now() - t);
    if (!to) return { res, url, hops, loop: false, ms };
    await res.body?.cancel();
    const next = new URL(to, url).href;
    if (!/^https?:/.test(next)) return { res, url, hops, loop: false, ms };
    if (next === start || hops.includes(next) || hops.length >= 10) return { res, url, hops, loop: true, ms };
    hops.push(next);
    url = next;
  }
}

const EXTERNAL_MAX = 200;
/** True or false only when it is certain. Sites that turn robots away are not called broken. */
async function externalWorks(url: string): Promise<boolean | null> {
  try {
    for (const method of ['HEAD', 'GET'] as const) {
      const r = await follow(url, undefined, 10_000, '*/*', method, true);
      if (!r) return null;
      await r.res.body?.cancel();
      if (r.res.ok) return true;
      if (method === 'GET') return r.res.status === 404 || r.res.status === 410 ? false : null;
    }
  } catch (e) {
    const code = ((e as Error).cause as { code?: string } | undefined)?.code;
    if (code === 'ENOTFOUND') return false;
  }
  return null;
}

const list = (urls: string[], max = 8) => [...urls.slice(0, max).map((u) => `Linked from ${u}`), ...(urls.length > max ? [`and ${urls.length - max} more pages`] : [])];
const clip = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 400);

export async function checkSite(m: Monitored, signal?: AbortSignal): Promise<JobResult> {
  const { project, config } = m;
  const id = project.id;
  if (!m.site) return { detail: 'The site has no address yet', skipped: true };

  const seen = new Map<string, Seen>();
  const pages = new Map<string, PageRecord>();
  const external = new Map<string, Set<string>>();
  let down: string | null = null;
  const host = siteKey(new URL(m.site).host);
  const fetcher: typeof fetchText = async (url, sig, timeoutMs, accept) => {
    const key = normalizeUrl(url) ?? url;
    const note = (s: Seen) => void seen.set(key, s);
    // one failed answer can be bad luck, so it gets a second try
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await follow(url, sig, timeoutMs, accept);
        if (!r) return null;
        if (r.res.status >= 500 && attempt === 0) {
          await r.res.body?.cancel();
          await new Promise((ok) => setTimeout(ok, 800));
          continue;
        }
        note({ status: r.loop ? 310 : r.res.status, final: normalizeUrl(r.url) ?? r.url, hops: r.hops, loop: r.loop, ms: r.ms });
        if (r.loop) return null;
        const type = r.res.headers.get('content-type') ?? '';
        if (!/html/i.test(type) || Number(r.res.headers.get('content-length') ?? 0) > 4_000_000) {
          await r.res.body?.cancel();
          return { status: r.res.status, url: r.url, type, body: '' };
        }
        return { status: r.res.status, url: r.url, type, body: await r.res.text() };
      } catch (e) {
        if (sig?.aborted) throw e;
        if (attempt === 0) continue;
        note({ status: 0, final: url, hops: [], loop: false, ms: 0 });
        down = (e as Error).name === 'TimeoutError' ? 'The site took too long to answer.' : 'The site did not answer.';
        return null;
      }
    }
  };

  let crawl;
  try {
    crawl = await crawlSite(m.site, {
      maxPages: config.maxPages,
      concurrency: 6,
      signal,
      fetcher,
      onPage: (page, html) => {
        pages.set(page.url, page);
        if (!config.external) return;
        const $ = load(html);
        $('a[href^="http"]').each((_, el) => {
          try {
            const u = new URL($(el).attr('href')!);
            u.hash = '';
            if (siteKey(u.host) !== host) external.set(u.href, (external.get(u.href) ?? new Set()).add(page.url));
          } catch {
            /* not an address */
          }
        });
      },
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new JobError(down ?? (e as Error).message, true);
  }
  if (!pages.size) throw new JobError('No page could be read. robots.txt may block it, or the pages may be built with JavaScript only.');

  const last = one('SELECT * FROM site_checks WHERE project_id = ? AND usable = 1 ORDER BY id DESC LIMIT 1', id);
  // a crawl that suddenly sees far less says more about the crawl than about the site
  const usable = !(last && last.pages >= 10 && pages.size < last.pages * 0.4);
  const now = Date.now();

  // ── Links between pages ─────────────────────────────────────────────────────
  const into = new Map<string, Set<string>>();
  const intoContent = new Map<string, Set<string>>();
  for (const p of pages.values())
    for (const l of p.links) {
      into.set(l.to, (into.get(l.to) ?? new Set()).add(p.url));
      if (l.area === 'content') intoContent.set(l.to, (intoContent.get(l.to) ?? new Set()).add(p.url));
    }
  const inSitemap = new Set(crawl.sitemap);
  const was = new Map(all('SELECT * FROM site_pages WHERE project_id = ?', id).map((r) => [r.url as string, r]));

  // ── What is wrong ───────────────────────────────────────────────────────────
  const found: Found[] = [];
  const add = (check: string, url: string, evidence: string[], severity = ISSUES[check].severity) => found.push({ check, url, severity, evidence: evidence.filter(Boolean).map(clip) });
  const same = (pick: (p: PageRecord) => string) => {
    const groups = new Map<string, string[]>();
    for (const p of crawl.pages) if (pick(p)) groups.set(pick(p).toLowerCase(), [...(groups.get(pick(p).toLowerCase()) ?? []), p.url]);
    return groups;
  };
  const titles = same((p) => p.title);
  const metas = same((p) => p.metaDescription);
  const heads = same((p) => p.h1);
  for (const [url, s] of seen) {
    const from = [...(into.get(url) ?? [])];
    const answer = s.status === 0 ? 'No answer, twice' : `Answered ${s.status}`;
    if (s.loop) add('redirect-loop', url, [`Goes round: ${[url, ...s.hops].slice(0, 5).join(' to ')}`, ...list(from)]);
    else if (s.status >= 500 || s.status === 0) add('server-error', url, [answer, ...list(from, 3)]);
    else if (s.status === 404 || s.status === 410) {
      if (from.length) add('broken-internal', url, [answer, ...list(from)]);
      if (inSitemap.has(url)) add('sitemap-broken', url, [answer, 'The sitemap lists this address']);
    }
    if (!s.loop && s.hops.length >= 2 && s.status < 400) add('redirect-chain', url, [`${s.hops.length} redirects: ${[url, ...s.hops].join(' to ')}`, ...list(from, 4)]);
  }
  for (const p of pages.values()) {
    const s = seen.get(p.url);
    if (s && s.status >= 400) continue;
    if (p.noindex) {
      const before = was.get(p.url);
      if (before && !before.noindex && before.status === 200) add('noindex', p.url, ['The page was open to Google in the last check and now has a noindex tag'], 'critical');
      else if (inSitemap.has(p.url)) add('noindex', p.url, ['The page has a noindex tag, but the sitemap asks Google to read it']);
      else if (one(`SELECT 1 FROM issues WHERE project_id = ? AND check_key = 'noindex' AND url = ? AND status = 'open'`, id, p.url)) add('noindex', p.url, ['The page still has a noindex tag'], 'critical');
      continue;
    }
    if (p.canonical && p.canonical !== p.url) {
      const target = seen.get(p.canonical);
      if (target && (target.status >= 400 || target.loop)) add('canonical-broken', p.url, [`The canonical names ${p.canonical}, which answered ${target.status || 'nothing'}`]);
      else if (addr(p.canonical) !== addr(p.url)) add('canonical-other', p.url, [`The canonical names ${p.canonical}`]);
      continue;
    }
    const twin = (g: Map<string, string[]>, v: string) => (v ? (g.get(v.toLowerCase()) ?? []).filter((u) => u !== p.url) : []);
    const others = (what: string, urls: string[]) => [`“${what}”`, `Also on ${urls.slice(0, 5).join(', ')}${urls.length > 5 ? ` and ${urls.length - 5} more` : ''}`];
    if (!p.title) add('title-missing', p.url, ['The title tag is empty or missing']);
    else if (twin(titles, p.title).length) add('title-duplicate', p.url, others(p.title, twin(titles, p.title)));
    if (!p.h1) add('h1-missing', p.url, ['No H1 was found']);
    else if (twin(heads, p.h1).length) add('h1-duplicate', p.url, others(p.h1, twin(heads, p.h1)));
    if (!p.metaDescription) add('meta-missing', p.url, ['The meta description is empty or missing']);
    else if (twin(metas, p.metaDescription).length) add('meta-duplicate', p.url, others(p.metaDescription, twin(metas, p.metaDescription)));
    // only a finished crawl can say that nothing links to a page
    if (crawl.complete && p.url !== crawl.start && !into.get(p.url)?.size) add('orphan', p.url, [inSitemap.has(p.url) ? 'Found in the sitemap, but no page links to it' : 'No page links to it']);
  }
  if (!crawl.sitemapUrls) add('sitemap-missing', crawl.start, ['Looked in robots.txt and at the usual addresses']);

  const probed = new Map<string, boolean | null>();
  if (config.external && usable) {
    const urls = [...external].sort((a, b) => b[1].size - a[1].size).slice(0, EXTERNAL_MAX).map(([u]) => u);
    let next = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < urls.length && !signal?.aborted) {
        const u = urls[next++];
        probed.set(u, await externalWorks(u));
      }
    }));
    for (const [u, ok] of probed) if (ok === false) add('broken-external', u, ['The page is gone', ...list([...external.get(u)!])]);
  }

  // ── The plan, checked against the real site ─────────────────────────────────
  // pages that should have been folded into another one are rarely linked any more, so they are opened on purpose
  for (const g of (store.getResult<MergeSuggestion[]>(id, 'merges') ?? []).filter((g) => g.action === 'merge').slice(0, 25))
    for (const p of g.pages) if (p.url !== g.keepUrl && !seen.has(p.url)) await fetcher(p.url, signal, 12_000, 'text/html');
  const plan = usable ? checkPlan(m, crawl.pages, pages, seen, was.size > 0) : [];

  const times = [...seen.values()].filter((s) => s.status === 200).map((s) => s.ms).sort((a, b) => a - b);
  const slowest = [...seen].filter(([, s]) => s.status === 200).sort((a, b) => b[1].ms - a[1].ms).slice(0, 5).map(([url, s]) => ({ url, ms: s.ms }));
  let checkId = 0;
  const counts = { new: 0, back: 0, resolved: 0, open: 0 };
  const news: { type: string; field: string; url: string; before: string; after: string }[] = [];
  tx(() => {
    checkId = Number(
      run('INSERT INTO site_checks (project_id, at, pages, complete, usable, json) VALUES (?, ?, ?, ?, ?, ?)', id, now, pages.size, crawl.complete ? 1 : 0, usable ? 1 : 0, '{}').lastInsertRowid,
    );
    if (!usable) return;

    // pages
    const put = `INSERT INTO site_pages (project_id, url, status, final_url, hops, title, meta, h1, canonical, noindex, words, ms, inlinks, content_inlinks, in_sitemap, hash, first_seen, last_seen, check_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (project_id, url) DO UPDATE SET status = excluded.status, final_url = excluded.final_url, hops = excluded.hops, title = excluded.title, meta = excluded.meta, h1 = excluded.h1,
      canonical = excluded.canonical, noindex = excluded.noindex, words = excluded.words, ms = excluded.ms, inlinks = excluded.inlinks, content_inlinks = excluded.content_inlinks, in_sitemap = excluded.in_sitemap, hash = excluded.hash, last_seen = excluded.last_seen, check_id = excluded.check_id`;
    for (const url of new Set([...seen.keys(), ...pages.keys()])) {
      const s = seen.get(url) ?? { status: 200, final: url, hops: [], loop: false, ms: 0 };
      const p = pages.get(url);
      const old = was.get(url);
      if (s.status === 0 && old) continue; // no answer says nothing new about the page
      run(put, id, url, s.status, s.final, s.hops.length, p?.title ?? '', p?.metaDescription ?? '', p?.h1 ?? '', p?.canonical ?? null, p?.noindex ? 1 : 0, p?.wordCount ?? 0, s.ms, into.get(url)?.size ?? 0, intoContent.get(url)?.size ?? 0, inSitemap.has(url) ? 1 : 0, p ? shortId(p.text) : '', old?.first_seen ?? now, now, checkId);
      if (!was.size) continue;
      const changed = (field: string, before: string, after: string) => before !== after && news.push({ type: 'changed', field, url, before, after });
      if (!old) {
        if (p && s.status === 200 && s.final === url) news.push({ type: 'added', field: 'new page', url, before: '', after: p.title });
        continue;
      }
      if (old.status === 200 && s.status >= 400) changed('answer', '200', String(s.status));
      else if (old.status >= 400 && s.status === 200) changed('answer', String(old.status), '200');
      if (!p || old.status !== 200) continue;
      changed('title', old.title, p.title);
      changed('meta description', old.meta, p.metaDescription);
      changed('main heading', old.h1, p.h1);
      changed('canonical', old.canonical ?? '', p.canonical ?? '');
      changed('noindex', old.noindex ? 'yes' : 'no', p.noindex ? 'yes' : 'no');
      if (old.words > 50 && Math.abs(p.wordCount - old.words) / old.words > 0.25) changed('words', String(old.words), String(p.wordCount));
      const links = intoContent.get(url)?.size ?? 0;
      if (Math.abs(links - old.content_inlinks) >= 3) changed('links from other pages', String(old.content_inlinks), String(links));
    }
    if (crawl.complete)
      for (const [url, old] of was) if (old.check_id === last?.id && old.status === 200 && !seen.has(url) && !pages.has(url)) {
        // nothing links to it any more; whether it still exists was not tested
        news.push({ type: 'changed', field: 'links from other pages', url, before: String(old.content_inlinks), after: '0, the crawl no longer finds this page' });
      }
    for (const c of news.slice(0, 3000)) run('INSERT INTO page_changes (project_id, check_id, at, url, field, before, after) VALUES (?, ?, ?, ?, ?, ?, ?)', id, checkId, now, c.url, c.field, c.before.slice(0, 500), c.after.slice(0, 500));

    // problems: one row each, whatever happens to them
    const open = new Map(all('SELECT * FROM issues WHERE project_id = ?', id).map((r) => [`${r.check_key} ${r.url}`, r]));
    const hit = new Set<string>();
    for (const f of found) {
      const k = `${f.check} ${f.url}`;
      if (hit.has(k)) continue;
      hit.add(k);
      const old = open.get(k);
      const evidence = JSON.stringify(f.evidence);
      if (!old) {
        run('INSERT INTO issues (project_id, check_key, url, severity, evidence, fix, first_seen, last_seen, first_check, last_check) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, f.check, f.url, f.severity, evidence, ISSUES[f.check].fix, now, now, checkId, checkId);
        counts.new++;
      } else if (old.status === 'resolved') {
        run(`UPDATE issues SET status = 'open', severity = ?, evidence = ?, last_seen = ?, last_check = ?, resolved_at = NULL, resolved_check = NULL, reappeared_check = ?, times_back = times_back + 1 WHERE id = ?`, f.severity, evidence, now, checkId, checkId, old.id);
        counts.back++;
      } else run('UPDATE issues SET severity = ?, evidence = ?, last_seen = ?, last_check = ? WHERE id = ?', f.severity, evidence, now, checkId, old.id);
    }
    for (const [k, old] of open) {
      if (hit.has(k) || old.status !== 'open') continue;
      // gone only when this crawl really looked; anything it could not see stays as it was
      const s = seen.get(old.url);
      const sure =
        old.check_key === 'broken-external' ? config.external && (probed.get(old.url) === true || (crawl.complete && !external.has(old.url)))
        : s ? s.status !== 0 && (s.status < 500 || old.check_key === 'server-error')
        : crawl.complete;
      if (!sure) continue;
      run(`UPDATE issues SET status = 'resolved', resolved_at = ?, resolved_check = ? WHERE id = ?`, now, checkId, old.id);
      counts.resolved++;
    }
    counts.open = one(`SELECT COUNT(*) n FROM issues WHERE project_id = ? AND status = 'open'`, id)!.n;
    run('UPDATE site_checks SET json = ? WHERE id = ?', JSON.stringify({ counts, changes: news.length, median: times[Math.floor(times.length / 2)] ?? null, slowest, sitemap: crawl.sitemapUrls, external: probed.size, limit: config.maxPages }), checkId);
  });

  if (!usable) {
    logEvent(id, { type: 'crawl', tone: 'bad', title: 'The site check looked incomplete', detail: `It read ${pages.size} pages and the one before read ${last!.pages}. Nothing was changed.` });
    return { detail: `Only ${pages.size} pages could be read, ${last!.pages} before. The result was not used` };
  }
  logEvent(id, { type: 'crawl', title: `Site check finished: ${pages.size} pages`, detail: last ? `${counts.new} new problems, ${counts.back} came back, ${counts.resolved} solved.` : `${counts.open} problems found in the first check.` });
  if (last && counts.new + counts.back) logEvent(id, { type: 'issue-new', tone: 'bad', title: `${counts.new + counts.back} technical ${counts.new + counts.back === 1 ? 'problem' : 'problems'} detected`, detail: [...new Set(found.map((f) => ISSUES[f.check].label))].slice(0, 5).join(', ') });
  if (counts.resolved) logEvent(id, { type: 'issue-resolved', tone: 'good', title: `${counts.resolved} technical ${counts.resolved === 1 ? 'problem' : 'problems'} solved` });
  for (const e of plan) logEvent(id, e);
  return { detail: `${pages.size} pages read, ${counts.new + counts.back} new problems, ${counts.resolved} solved${crawl.complete ? '' : `. Stopped at the limit of ${config.maxPages} pages`}` };
}

export interface Built {
  /** Planned links that are on the site, by id. */
  links: string[];
  merges: string[];
  at: number;
}

/** Looks for planned pages, links and merges on the live site. It reports; it never edits the plan. */
function checkPlan(m: Monitored, indexable: PageRecord[], every: Map<string, PageRecord>, seen: Map<string, Seen>, notFirst: boolean) {
  const id = m.project.id;
  const out: Parameters<typeof logEvent>[1][] = [];
  const nodes = approvedPlan(id)?.topics ?? mapOf(id);
  const known = new Set((store.getResult<PageSummary[]>(id, 'pages') ?? []).map((p) => addr(p.url)));
  const set = new Map(all('SELECT * FROM plan_pages WHERE project_id = ?', id).map((r) => [r.node_id as string, r]));
  const fresh = indexable.filter((p) => !known.has(addr(p.url))).map((p) => ({ p, words: new Set(stems(`${p.title} ${p.h1} ${new URL(p.url).pathname.replace(/[-_/.]+/g, ' ')}`)) }));
  const taken = new Set([...set.values()].filter((r) => r.url).map((r) => addr(r.url)));
  for (const n of nodes) {
    if (n.level === 'root' || n.status !== 'gap' || set.has(n.id)) continue;
    const need = [...new Set(stems('keyword' in n ? String(n.keyword) : n.primaryKeyword))];
    const hit = fresh
      .filter((f) => !taken.has(addr(f.p.url)) && (new URL(f.p.url).pathname === n.slug || (need.length > 1 && containment(need, f.words) === 1)))
      .sort((a, b) => a.words.size - b.words.size)[0];
    if (!hit) continue;
    taken.add(addr(hit.p.url));
    run(`INSERT INTO plan_pages (project_id, node_id, url, source, updated_at) VALUES (?, ?, ?, 'found', ?)`, id, n.id, hit.p.url, Date.now());
    if (notFirst) out.push({ type: 'plan', tone: 'good', title: `Planned page found: ${n.title}`, url: hit.p.url, detail: 'Matched by its title and address. Correct it in the content plan if it is another page.' });
  }

  const has = new Map([...every.values()].map((p) => [addr(p.url), new Set(p.links.filter((l) => l.area === 'content').map((l) => addr(l.to)))]));
  const links = (store.getResult<LinkSuggestion[]>(id, 'links') ?? []).filter((l) => has.get(addr(l.from))?.has(addr(l.to))).map((l) => l.id);
  const where = new Map([...seen].map(([url, s]) => [addr(url), s]));
  const merges = (store.getResult<MergeSuggestion[]>(id, 'merges') ?? [])
    .filter((g) => g.action === 'merge' && g.pages.filter((p) => p.url !== g.keepUrl).every((p) => {
      const r = where.get(addr(p.url));
      return r !== undefined && r.hops.length > 0 && addr(r.final) === addr(g.keepUrl);
    }))
    .map((g) => g.id);
  const before = store.getResult<Built>(id, 'monitor-built');
  store.putResults(id, { 'monitor-built': { links, merges, at: Date.now() } satisfies Built });

  // a planned link that is really on the site is done, whoever added it
  const open = store.getStates(id, 'link');
  const done = links.filter((l) => !open.has(l));
  if (done.length) {
    const by = new Map((store.getResult<LinkSuggestion[]>(id, 'links') ?? []).map((l) => [l.id, `${l.fromTitle} to ${l.toTitle}`]));
    store.setStates(id, 'link', done, 'done', by);
    if (before) out.push({ type: 'plan', tone: 'good', title: `${done.length} planned ${done.length === 1 ? 'link was' : 'links were'} found on the site`, detail: 'Marked done in the link list.' });
  }
  return out;
}
