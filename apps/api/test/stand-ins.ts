// Small local servers that answer like the outside services do, plus a little website that can be changed while it runs.
// Every number in here is made up for tests and demonstrations.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const DAY = 86_400_000;
export const day = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const read = async (req: IncomingMessage) => {
  let s = '';
  for await (const c of req) s += c;
  return s;
};
const json = (res: ServerResponse, code: number, body: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
export const listen = (s: Server, port = 0) => new Promise<number>((ok) => s.listen(port, '127.0.0.1', () => ok((s.address() as AddressInfo).port)));

// ── A website ─────────────────────────────────────────────────────────────────
export interface SitePage {
  title?: string;
  h1?: string;
  meta?: string;
  links?: [string, string][];
  words?: string;
  head?: string;
  status?: number;
  to?: string;
}
const filler = 'Good bread needs flour, water, salt and time. This page explains the step in plain words and shows what to look for at home. ';
export class Site {
  pages: Record<string, SitePage> = {};
  /** When set, every page answers with this code. */
  broken = 0;
  sitemap: string[] = [];
  origin = '';
  hits = 0;
  server = createServer((req, res) => {
    this.hits++;
    const path = new URL(req.url!, 'http://x').pathname;
    if (this.broken) return void res.writeHead(this.broken).end('no');
    if (path === '/robots.txt') return void res.writeHead(200, { 'content-type': 'text/plain' }).end(`User-agent: *\nAllow: /\nSitemap: ${this.origin}/sitemap.xml\n`);
    if (path === '/sitemap.xml' && this.sitemap.length) return void res.writeHead(200, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${this.sitemap.map((p) => `<url><loc>${this.origin}${p}</loc></url>`).join('')}</urlset>`);
    const p = this.pages[path];
    if (!p) return void res.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>');
    if (p.to) return void res.writeHead(p.status ?? 301, { location: p.to }).end();
    res.writeHead(p.status ?? 200, { 'content-type': 'text/html; charset=utf-8' });
    const nav = Object.keys(this.pages).filter((x) => x === '/' || x === '/about').map((x) => `<a href="${x}">${x === '/' ? 'Home' : 'About'}</a>`).join(' ');
    res.end(`<!doctype html><html lang="en"><head><title>${p.title ?? ''}</title>${p.meta ? `<meta name="description" content="${p.meta}">` : ''}${p.head ?? ''}</head><body><nav>${nav}</nav><main>${p.h1 ? `<h1>${p.h1}</h1>` : ''}<p>${(p.words ?? '') + filler.repeat(4)}</p>${(p.links ?? []).map(([to, t]) => `<p>Read about <a href="${to}">${t}</a> next.</p>`).join('')}</main></body></html>`);
  });
}

// ── Google ────────────────────────────────────────────────────────────────────
export interface Line {
  query: string;
  page: string;
  /** Clicks, times shown and position on a day, counted back from the newest one. */
  at: (ago: number) => [number, number, number];
}
export class Google {
  lines: Line[] = [];
  /** Search Console is always a few days behind. */
  lag = 3;
  history = 200;
  fail: { status: number; message: string } | null = null;
  expired = false;
  calls: string[] = [];
  /** Part of the address a call must contain for `fail` to apply. */
  failOn = '';
  pagePrefix = '';
  sites = ['sc-domain:dailycrumb.example'];
  sessions = (ago: number) => (ago < 28 ? 40 : 50);
  /** Share of the searches and of the visits for each country, device and landing page. */
  countries: [string, number][] = [['aus', 1]];
  devices: [string, number][] = [['MOBILE', 1]];
  landings: [string, number][] = [['/sourdough-starter', 1]];
  vitals = { lcp: 3100, inp: 150, cls: '0.04' };
  server = createServer(async (req, res) => {
    const url = req.url!;
    const body = await read(req);
    this.calls.push(url);
    if (url.includes('/token')) return this.expired ? json(res, 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }) : json(res, 200, { access_token: 'test-access-token', expires_in: 3600, refresh_token: 'test-refresh-token' });
    if (this.fail && url.includes(this.failOn)) return json(res, this.fail.status, { error: { message: this.fail.message } });
    if (url.endsWith('/webmasters/v3/sites')) return json(res, 200, { siteEntry: this.sites.map((siteUrl) => ({ siteUrl, permissionLevel: 'siteOwner' })) });
    if (url.includes('accountSummaries')) return json(res, 200, { accountSummaries: [{ displayName: 'Bakery', propertySummaries: [{ property: 'properties/111', displayName: 'Daily Crumb' }] }] });
    if (url.includes('searchAnalytics')) return json(res, 200, { rows: this.search(JSON.parse(body)) });
    if (url.includes(':runReport')) return json(res, 200, this.report(JSON.parse(body)));
    if (url.includes('queryRecord')) return json(res, 200, { record: { collectionPeriod: { lastDate: { year: 2026, month: 12, day: 20 } }, metrics: { largest_contentful_paint: { percentiles: { p75: this.vitals.lcp } }, interaction_to_next_paint: { percentiles: { p75: this.vitals.inp } }, cumulative_layout_shift: { percentiles: { p75: this.vitals.cls } } } } });
    json(res, 404, { error: { message: `No stand-in for ${url}` } });
  });
  private search(b: { startDate: string; endDate: string; dimensions: string[]; startRow: number; rowLimit: number }) {
    const sums = new Map<string, { keys: string[]; clicks: number; impressions: number; p: number }>();
    for (let ago = 0; ago < this.history; ago++) {
      const d = day(this.lag + ago);
      if (d < b.startDate || d > b.endDate) continue;
      for (const l of this.lines) {
        const [clicks, impressions, position] = l.at(ago);
        if (!impressions) continue;
        const by = b.dimensions.includes('country') ? this.countries.map(([country, n]) => ({ country, device: '', n })) : this.devices.map(([device, n]) => ({ country: '', device, n }));
        for (const { country, device, n: part } of by) {
          const all: Record<string, string> = { date: d, query: l.query, page: this.pagePrefix + l.page, country, device };
          const keys = b.dimensions.map((x) => all[x]);
          const s = sums.get(keys.join('\n')) ?? { keys, clicks: 0, impressions: 0, p: 0 };
          s.clicks += clicks * part;
          s.impressions += impressions * part;
          s.p += position * impressions * part;
          sums.set(keys.join('\n'), s);
        }
      }
    }
    return [...sums.values()].slice(b.startRow, b.startRow + b.rowLimit).map((s) => ({ keys: s.keys, clicks: s.clicks, impressions: s.impressions, ctr: s.clicks / s.impressions, position: s.p / s.impressions }));
  }
  private report(b: { dateRanges: { startDate: string; endDate: string }[]; dimensions: { name: string }[]; metrics: unknown[] }) {
    const rows: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] = [];
    const [{ startDate, endDate }] = b.dateRanges;
    const second = b.dimensions[1]?.name;
    for (let ago = 2; ago < this.history; ago++) {
      const d = day(ago);
      if (d < startDate || d > endDate) continue;
      const n = this.sessions(ago);
      const v = (...x: number[]) => x.map((y) => ({ value: String(y) }));
      const date = { value: d.replace(/-/g, '') };
      if (!second) rows.push({ dimensionValues: [date], metricValues: v(n, Math.round(n * 0.6), 2) });
      else if (second === 'landingPage') for (const [path, part] of this.landings) rows.push({ dimensionValues: [date, { value: path }], metricValues: v(Math.round(n * part), Math.round(n * part * 0.6), Math.round(2 * part)) });
      else rows.push({ dimensionValues: [date, { value: 'generate_lead' }], metricValues: v(2) });
    }
    return { rows, rowCount: rows.length };
  }
}

// ── Rank checks ───────────────────────────────────────────────────────────────
export class Ranks {
  /** Position of the site for a keyword; null when it is not in the results. */
  places: Record<string, number | null> = {};
  host = 'dailycrumb.example';
  page = '/sourdough-starter';
  ordered: string[] = [];
  ready = true;
  tasks = new Map<string, string>();
  balance = 5;
  server = createServer(async (req, res) => {
    const url = req.url!;
    const body = await read(req);
    if (url.includes('user_data')) return json(res, 200, { status_code: 20000, tasks: [{ status_code: 20000, result: [{ money: { balance: this.balance } }] }] });
    if (url.includes('task_post')) {
      const list = JSON.parse(body) as { keyword: string }[];
      this.ordered.push(...list.map((x) => x.keyword));
      return json(res, 200, { status_code: 20000, cost: list.length * 0.0024, tasks: list.map((x) => {
        const id = `t${this.tasks.size + 1}`;
        this.tasks.set(id, x.keyword);
        return { id, status_code: 20100 };
      }) });
    }
    const kw = this.tasks.get(url.split('/').pop()!)!;
    if (!this.ready) return json(res, 200, { tasks: [{ status_code: 40602, status_message: 'Task In Queue' }] });
    const mine = this.places[kw] ?? null;
    const items = [1, 2, 3].map((n) => ({ type: 'organic', rank_group: n, domain: `rival${n}.example`, url: `https://rival${n}.example/`, breadcrumb: `https://rival${n}.example` }));
    if (mine) items.push({ type: 'organic', rank_group: mine, domain: this.host, url: `https://${this.host}${this.page}`, breadcrumb: `https://${this.host}` });
    json(res, 200, { tasks: [{ status_code: 20000, result: [{ items }] }] });
  });
}

// ── A language model ──────────────────────────────────────────────────────────
export class Writer {
  asked: string[] = [];
  /** Turns the findings it is given into an answer. */
  answer: (findings: { id: number; facts: string[]; finding: string }[]) => string = (fs) => JSON.stringify({ summary: 'Look at the falling page first.', findings: fs.map((f) => ({ id: f.id, explanation: `${f.facts[0]}. This may need a look.`, steps: ['Open the page and compare it with the facts.'], check: [] })) });
  server = createServer(async (req, res) => {
    const b = JSON.parse(await read(req)) as { messages: { content: string }[] };
    const text = b.messages[1].content;
    this.asked.push(text);
    json(res, 200, { choices: [{ message: { content: this.answer(JSON.parse(text.slice(text.indexOf('[')))) } }] });
  });
}

export const steady = (query: string, page: string, clicks: number, impressions: number, position: number): Line => ({ query, page, at: () => [clicks, impressions, position] });
/** One value for the newest four weeks and another one before. */
export const shift = (query: string, page: string, now: [number, number, number], before: [number, number, number]): Line => ({ query, page, at: (ago) => (ago < 28 ? now : before) });
