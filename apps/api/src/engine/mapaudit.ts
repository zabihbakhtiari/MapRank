import type { MapNode, MergeSuggestion, PageRecord, PageSummary, Project, Summary } from '../types.ts';
import type { Role } from './business.ts';
import { buildLinkGraph } from './links.ts';
import { NEAR_ME, gist } from './text.ts';

/**
 * A checklist for topical maps. The rules follow two public guides:
 *   Ahrefs, "SEO Topical Map" (https://ahrefs.com/blog/seo-topical-map/)
 *   SensAI, "Topical map" (https://sensai.io/brain/semantic-seo/topical-map/)
 * The guides describe the rules in words. Limits in numbers that they do not give are ours, and are marked as such.
 */
export type AuditState = 'pass' | 'warn' | 'fail' | 'skip';
export type AuditGroup = 'focus' | 'structure' | 'worth' | 'pages' | 'links' | 'upkeep';
export const AUDIT_GROUPS: Record<AuditGroup, { label: string; about: string }> = {
  focus: { label: 'One clear subject', about: 'The site has one main topic, one reason to exist, and a home page that says so.' },
  structure: { label: 'Pillars and topics', about: 'Topics sit under the right pillar, each need appears once, and no pillar is empty or overloaded.' },
  worth: { label: 'Topics worth having', about: 'Every topic fits the business, could bring customers, and has some sign that people search for it.' },
  pages: { label: 'Topics and pages', about: 'Every topic has one page that really answers it, and every page has a topic.' },
  links: { label: 'Links that hold it together', about: 'Pillar pages, topic pages and the home page link to each other from their text.' },
  upkeep: { label: 'Kept up to date', about: 'The map, the numbers behind it and your decisions are current.' },
};

export interface AuditItem {
  nodeId?: string;
  code?: string;
  title: string;
  url?: string | null;
  note?: string;
}
export interface AuditCheck {
  id: string;
  group: AuditGroup;
  title: string;
  rule: string;
  source: 'Ahrefs' | 'SensAI' | 'Both';
  /** True when the number in the rule is our own choice. */
  ours?: boolean;
  state: AuditState;
  seen: string;
  /** What to do about it. Empty when there is nothing to do. */
  fix: string;
  items: AuditItem[];
  total: number;
  /** Where in the app the work is done. */
  view: string | null;
  weight: number;
}
export interface MapAudit {
  score: number | null;
  counts: Record<AuditState, number>;
  groups: { id: AuditGroup; label: string; about: string; score: number | null; pass: number; total: number }[];
  checks: AuditCheck[];
}

type Node = MapNode & { needs?: string; decision?: { action: string } };
export interface AuditInput {
  project: Project;
  summary: Summary;
  nodes: Node[];
  pages: PageRecord[];
  summaries: PageSummary[];
  merges: MergeSuggestion[];
  roles: Record<string, Role>;
  now?: number;
}

const DAY = 86_400_000;
const MOST = 60;
const QUESTION = /^(?:how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const path = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};

export function auditMap(input: AuditInput): MapAudit {
  const { project, summary, pages, summaries, merges, roles } = input;
  const now = input.now ?? Date.now();
  const root = input.nodes.find((n) => n.level === 'root')!;
  const topics = input.nodes.filter((n) => n.level !== 'root');
  const pillars = topics.filter((n) => n.level === 'pillar');
  const hasSite = pages.length > 0;
  const checked = topics.some((n) => n.advice);
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  const pageOf = new Map(pages.map((p) => [p.url, p]));
  const sums = new Map(summaries.map((s) => [s.url, s]));
  const kids = (p: Node) => topics.filter((n) => n.parentId === p.id);
  const graph = hasSite ? buildLinkGraph(pages) : null;
  const linked = (from: string | null | undefined, to: string | null | undefined, area: 'any' | 'content' = 'any') => Boolean(from && to && graph && graph[area].has(`${from}\n${to}`));
  const home = root.matchedUrl ? pageOf.get(root.matchedUrl) : undefined;
  const entity = summary.context.centralEntity;
  const central = new Set(gist(entity));
  const item = (n: Node, note?: string): AuditItem => ({ nodeId: n.id, code: n.code, title: n.title, url: n.matchedUrl, note });
  const areas = pillars.find((p) => p.place && !p.keywordCount);

  const checks: AuditCheck[] = [];
  interface Said { state: AuditState; seen: string; fix?: string; items?: AuditItem[]; view?: string | null }
  const add = (c: Pick<AuditCheck, 'id' | 'group' | 'title' | 'rule' | 'source' | 'ours'> & { weight?: number; site?: boolean; new?: boolean }, run: () => Said) => {
    const said: Said = c.site && !hasSite ? { state: 'skip', seen: 'The site has no pages yet.' } : c.new && !checked ? { state: 'skip', seen: 'This map was made before topics were scored. Update the map to see this. It is free.' } : run();
    const items = said.items ?? [];
    checks.push({ id: c.id, group: c.group, title: c.title, rule: c.rule, source: c.source, ours: c.ours, weight: c.weight ?? 2, state: said.state, seen: said.seen, fix: said.state === 'pass' || said.state === 'skip' ? '' : (said.fix ?? ''), items: items.slice(0, MOST), total: items.length, view: said.view ?? null });
  };
  /** Pass when nothing is wrong, warn for a few, fail when it is more than the given share. */
  const by = (bad: number, of: number, most: number): AuditState => (bad === 0 ? 'pass' : of > 0 && bad / of > most ? 'fail' : 'warn');

  // ── One clear subject ───────────────────────────────────────────────────────
  add({ id: 'one-topic', group: 'focus', title: 'The site has one main topic', rule: 'Start from a single main topic with a clear scope. Everything on the map hangs from it.', source: 'Both', weight: 3 }, () => {
    const n = entity.split(' ').length;
    return !entity ? { state: 'fail', seen: 'No main topic is set.', fix: 'Set the main topic in the project settings.', view: 'settings' }
      : n > 4 ? { state: 'warn', seen: `The main topic is “${entity}”, which is ${n} words long.`, fix: 'A main topic is usually one to three words. Shorten it in the project settings.', view: 'settings' }
      : { state: 'pass', seen: `Everything hangs from “${entity}”.` };
  });
  add({ id: 'purpose', group: 'focus', title: 'It is clear how the site earns money', rule: 'The reason the business exists decides which topics are core and which only support them.', source: 'SensAI' }, () => {
    const own = project.settings.sourceContext || project.description;
    return own ? { state: 'pass', seen: `Described by you: “${own.length > 140 ? `${own.slice(0, 140)}…` : own}”` }
      : { state: 'warn', seen: `Worked out from the site: “${summary.context.sourceContext}”. Nobody has confirmed it.`, fix: 'Write one or two sentences about what you sell and to whom in the project settings.', view: 'settings' };
  });
  add({ id: 'services', group: 'focus', title: 'What you offer, and do not offer, is written down', rule: 'Decide the borders of the topic first, so off-brand subjects do not get in.', source: 'Both' }, () => {
    const b = summary.business;
    if (!b) return { state: 'skip', seen: 'Update the map to see this. It is free.' };
    const named = project.settings.services?.length ?? 0;
    const not = b.notServices.length;
    return named || not ? { state: 'pass', seen: `${plural(b.services.length, 'service')} known${not ? `, and ${plural(not, 'thing')} you do not do: ${b.notServices.slice(0, 4).join(', ')}` : ''}.` }
      : { state: 'warn', seen: b.services.length ? `${plural(b.services.length, 'service')} read from the pages of the site. Nothing is listed as not offered.` : 'No services are known.', fix: 'Check the services and add what you do not offer in the project settings. It keeps wrong topics off the map.', view: 'settings' };
  });
  add({ id: 'home', group: 'focus', title: 'The home page says what the site is about', rule: 'The main heading of the home page states the main topic and what visitors can do there.', source: 'SensAI', weight: 3, site: true }, () => {
    if (!home) return { state: 'warn', seen: 'The home page was not part of the crawl.', fix: 'Read the site again.' };
    const inTitle = [...central].every((w) => gist(home.title).includes(w));
    const inH1 = [...central].every((w) => gist(home.h1).includes(w));
    const items = [{ title: `Title: ${home.title || 'none'}`, url: home.url }, { title: `Main heading: ${home.h1 || 'none'}`, url: home.url }];
    return inTitle && inH1 ? { state: 'pass', seen: `Its title and main heading both name “${entity}”.`, items }
      : { state: inTitle || inH1 ? 'warn' : 'fail', seen: !inTitle && !inH1 ? `Neither its title nor its main heading names “${entity}”.` : `Its ${inTitle ? 'main heading does' : 'title does'} not name “${entity}”.`, fix: `Name “${entity}” in the ${!inTitle && !inH1 ? 'title and the main heading' : inTitle ? 'main heading' : 'title'} of the home page.`, items };
  });

  // ── Pillars and topics ──────────────────────────────────────────────────────
  add({ id: 'pillars', group: 'structure', title: 'There is a workable number of pillars', rule: 'A pillar is a main part of the subject. Too few means no structure, too many means no focus. We use 3 to 15.', source: 'Ahrefs', ours: true }, () => {
    const n = pillars.length;
    return n >= 3 && n <= 15 ? { state: 'pass', seen: `${n} pillars.` } : n < 3 ? { state: 'warn', seen: `Only ${plural(n, 'pillar')}.`, fix: 'Add the main services as subtopics in the project settings, then update the map.', view: 'settings' } : { state: 'warn', seen: `${n} pillars.`, fix: 'Combine pillars that are really parts of the same subject.', view: 'topics', items: pillars.map((p) => item(p, plural(kids(p).length, 'topic'))) };
  });
  add({ id: 'overloaded', group: 'structure', title: 'No pillar holds more than 20 topics', rule: 'Up to about 20 topics fit under one pillar. After that it is better to split it.', source: 'Ahrefs' }, () => {
    const bad = pillars.filter((p) => p !== areas && kids(p).length > 20);
    return { state: by(bad.length, pillars.length, 0.3), seen: bad.length ? `${plural(bad.length, 'pillar')} with more than 20 topics.` : `The largest pillar has ${plural(Math.max(0, ...pillars.filter((p) => p !== areas).map((p) => kids(p).length)), 'topic')}.`, fix: 'Split the pillar into two that each cover one part of it.', items: bad.map((p) => item(p, plural(kids(p).length, 'topic'))), view: 'topics' };
  });
  add({ id: 'empty', group: 'structure', title: 'Every pillar has topics under it', rule: 'A pillar without supporting topics is just a page.', source: 'Ahrefs' }, () => {
    const bad = pillars.filter((p) => kids(p).length < 2);
    return { state: by(bad.length, pillars.length, 0.4), seen: bad.length ? `${plural(bad.length, 'pillar')} with fewer than two topics.` : 'Every pillar has at least two topics.', fix: 'Join it with a related pillar, or research its subject with the Keywords tool.', items: bad.map((p) => item(p, plural(kids(p).length, 'topic'))), view: 'topics' };
  });
  add({ id: 'twice', group: 'structure', title: 'Each need is on the map once', rule: 'Different wordings of the same question belong to one topic, and so to one page.', source: 'Both', weight: 3 }, () => {
    const seen = new Map<string, Node>();
    const bad: AuditItem[] = [];
    for (const n of topics) {
      if (n.place && !n.keywordCount) continue;
      const key = `${gist(n.primaryKeyword.replace(NEAR_ME, ' ')).sort().join(' ')}|${n.place ?? ''}`;
      const first = seen.get(key);
      if (first && first.id !== n.parentId) bad.push(item(n, `Same need as ${first.code} ${first.title}`));
      else if (!first) seen.set(key, n);
    }
    return { state: by(bad.length, topics.length, 0.05), seen: bad.length ? `${plural(bad.length, 'topic repeats', 'topics repeat')} another one.` : 'No two topics ask for the same thing.', fix: 'Open the topic and merge it into the other one.', items: bad, view: 'topics' };
  });
  add({ id: 'core', group: 'structure', title: 'Core topics come first', rule: 'Core topics are the ones you earn from. They should not be a small part of the map.', source: 'SensAI' }, () => {
    const core = topics.filter((n) => n.section === 'core').length;
    const share = topics.length ? core / topics.length : 0;
    return { state: share >= 0.4 ? 'pass' : share >= 0.2 ? 'warn' : 'fail', seen: `${core} of ${plural(topics.length, 'topic')} are core. The others support them.`, fix: 'Work on core topics first, and leave out supporting topics that lead nowhere.', view: 'topics' };
  });

  // ── Topics worth having ─────────────────────────────────────────────────────
  add({ id: 'fits', group: 'worth', title: 'Every topic fits the business', rule: 'Do not add subjects only because many people search for them. They have to fit what you do.', source: 'Both', weight: 3, new: true }, () => {
    const bad = topics.filter((n) => n.fit === 'potential' && n.decision?.action !== 'approve');
    return { state: by(bad.length, topics.length, 0.25), seen: bad.length ? `${plural(bad.length, 'topic')} may not fit.` : 'All topics fit what the business does.', fix: 'Open each one and approve or reject it.', items: bad.map((n) => item(n, n.advice?.review ?? undefined)), view: 'plan&section=review' };
  });
  add({ id: 'weak', group: 'worth', title: 'No topic scores low on most counts', rule: 'Score each topic on brand fit, business value, searches and reach. Remove or replace topics that are low on two or more.', source: 'Ahrefs', new: true }, () => {
    const open = topics.filter((n) => n.needs !== 'none' && !(n.place && !n.keywordCount));
    const bad = open.filter((n) => (n.worth?.weak ?? 0) >= 2);
    const w = (n: Node) => [`fit ${n.worth!.brand}`, `business ${n.worth!.business}`, n.worth!.volume === null ? 'searches unknown' : `searches ${n.worth!.volume}`, `reach ${n.worth!.reach}`].join(', ');
    return { state: by(bad.length, open.length, 0.5), seen: bad.length ? `${bad.length} of ${plural(open.length, 'topic')} with work left score low on two or more counts.` : 'None of the topics with work left score low on two counts.', fix: 'Reject the ones that would not bring customers. Leave the others for last.', items: bad.map((n) => item(n, w(n))), view: 'topics' };
  });
  add({ id: 'business', group: 'worth', title: 'New pages can bring customers', rule: 'Give more weight to topics where your product or service is part of the answer.', source: 'Ahrefs', new: true }, () => {
    const make = topics.filter((n) => n.needs === 'write');
    const bad = make.filter((n) => (n.worth?.business ?? 0) === 0);
    return !make.length ? { state: 'pass', seen: 'No new page is needed right now.' } : { state: by(bad.length, make.length, 0.3), seen: bad.length ? `${bad.length} of ${plural(make.length, 'planned page')} would not lead to a sale.` : `All ${plural(make.length, 'planned page')} can lead to a sale.`, fix: 'Write these last, or leave them out.', items: bad.map((n) => item(n)), view: 'topics' };
  });
  add({ id: 'measured', group: 'worth', title: 'Topics have search numbers behind them', rule: 'Check how many people search for a topic before you put work into it.', source: 'Ahrefs' }, () => {
    const real = topics.filter((n) => n.keywordCount > 0 && !n.place);
    const bad = real.filter((n) => n.volume === null && (n.local ?? null) === null);
    return { state: by(bad.length, real.length, 0.7), seen: `${real.length - bad.length} of ${plural(real.length, 'topic')} have a measured search volume.`, fix: 'Numbers are missing, not zero. Run the paid research once, or check single topics with the Keywords tool.', items: bad.map((n) => item(n, 'Volume unavailable')), view: 'keywords' };
  });
  add({ id: 'order', group: 'worth', title: 'Work is put in order', rule: 'Rank topics in five groups by priority and start with the highest.', source: 'Ahrefs', new: true, weight: 1 }, () => {
    const open = topics.filter((n) => n.needs === 'write' || n.needs === 'improve');
    const top = open.filter((n) => (n.band ?? 0) >= 4);
    return { state: 'pass', seen: open.length ? `${plural(top.length, 'topic')} in the two highest groups, out of ${open.length} with work left.` : 'No topic has work left.', items: top.sort((a, b) => b.priority - a.priority).map((n) => item(n, `Group ${n.band} of 5`)), view: 'topics' };
  });

  // ── Topics and pages ────────────────────────────────────────────────────────
  add({ id: 'mapped', group: 'pages', title: 'Every topic has a page, or a plan for one', rule: 'Match each topic to an existing address. A topic without one is a gap.', source: 'Ahrefs', weight: 3, site: true }, () => {
    const bad = topics.filter((n) => !n.matchedUrl && n.needs !== 'check');
    return { state: by(bad.length, topics.length, 0.3), seen: bad.length ? `${topics.length - bad.length} of ${topics.length} topics have a page.` : 'Every topic has a page.', fix: 'Write the missing pages, highest priority first.', items: bad.map((n) => item(n)), view: 'topics' };
  });
  add({ id: 'delivered', group: 'pages', title: 'Pages really answer their topic', rule: 'A map shows what a site means to cover. Check that the page delivers it.', source: 'SensAI', weight: 3, site: true, new: true }, () => {
    const have = topics.filter((n) => n.matchedUrl && n.advice && n.needs !== 'check');
    const bad = have.filter((n) => ['add-section', 'improve-page', 'wording', 'add-faq'].includes(n.advice!.action));
    return { state: by(bad.length, have.length, 0.35), seen: bad.length ? `${bad.length} of ${have.length} pages leave part of their topic open.` : 'Every page answers its topic.', fix: 'Open the topic to see what is missing and add it to the page.', items: bad.map((n) => item(n, n.advice!.missing.length ? `Missing: ${n.advice!.missing.slice(0, 3).join(', ')}` : n.advice!.reason)), view: 'plan&section=improvements' };
  });
  add({ id: 'says-it', group: 'pages', title: 'Titles name the topic', rule: 'Title, main heading and address of a page should name the one topic it is about.', source: 'SensAI', site: true, new: true }, () => {
    const bad = topics.filter((n) => n.advice?.action === 'title-meta' && n.needs !== 'check');
    return { state: by(bad.length, topics.length, 0.15), seen: bad.length ? `${plural(bad.length, 'page')} without the topic in the title.` : 'Titles and headings name their topic.', fix: 'Rewrite the title and main heading so they name the topic.', items: bad.map((n) => item(n, `Say “${n.primaryKeyword}”`)), view: 'plan&section=improvements' };
  });
  add({ id: 'one-owner', group: 'pages', title: 'One page owns each topic', rule: 'When two pages answer the same need, choose one owner and combine the rest into it.', source: 'Both', weight: 3, site: true }, () => {
    const bad = merges.filter((m) => m.action === 'merge');
    return { state: by(bad.length, topics.length, 0.12), seen: bad.length ? `${plural(bad.length, 'group')} of pages overlap.` : 'No pages compete for the same need.', fix: 'Read both pages. Keep one, move the best parts into it and redirect the other.', items: bad.map((m) => ({ title: m.keepTitle, url: m.keepUrl, note: `${m.pages.length} pages: ${m.pages.map((p) => path(p.url)).join(', ')}` })), view: 'merges' };
  });
  add({ id: 'split', group: 'pages', title: 'No page carries too many topics', rule: 'A page that covers many topics answers none of them well. Split it. We look at pages with more than five.', source: 'Ahrefs', ours: true, site: true }, () => {
    const on = new Map<string, Node[]>();
    for (const n of topics) if (n.matchedUrl && n.matchedUrl !== root.matchedUrl && !n.place) on.set(n.matchedUrl, [...(on.get(n.matchedUrl) ?? []), n]);
    const bad = [...on].filter(([, l]) => l.length > 5).sort((a, b) => b[1].length - a[1].length);
    return { state: by(bad.length, on.size, 0.15), seen: bad.length ? `${plural(bad.length, 'page carries', 'pages carry')} more than five topics.` : 'No page is asked to answer more than five topics.', fix: 'Give the strongest of these topics a page of its own, or check that they really are one need.', items: bad.map(([url, l]) => ({ title: sums.get(url)?.title ?? path(url), url, note: l.slice(0, 5).map((n) => n.title).join(', ') })), view: 'topics' };
  });
  add({ id: 'off-map', group: 'pages', title: 'Every page belongs to a topic', rule: 'Pages about something else weaken what the site is known for.', source: 'Both', site: true }, () => {
    const real = summaries.filter((s) => s.kind === 'content');
    const bad = real.filter((s) => s.flags.includes('off-map') && !['home', 'index', 'location', 'utility', 'media'].includes(roles[s.url] ?? ''));
    return { state: by(bad.length, real.length, 0.15), seen: bad.length ? `${bad.length} of ${plural(real.length, 'page')} fit no topic on the map.` : 'Every page fits a topic.', fix: 'Decide for each page: give it a topic, combine it with another page, or remove it.', items: bad.map((s) => ({ title: s.title, url: s.url, note: plural(s.wordCount, 'word') })), view: 'pages' };
  });
  add({ id: 'small', group: 'pages', title: 'Small questions stay sections', rule: 'A question that only completes another page is a section there, not a page.', source: 'SensAI', new: true }, () => {
    const bad = topics.filter((n) => n.needs === 'write' && n.advice?.action === 'new-page' && QUESTION.test(n.primaryKeyword) && n.keywordCount <= 2 && !((n.local ?? n.volume ?? 0) >= 100));
    return { state: by(bad.length, topics.length, 0.05), seen: bad.length ? `${plural(bad.length, 'single question is', 'single questions are')} planned as pages.` : 'No single question is planned as a page of its own.', fix: 'Answer it on the closest page instead.', items: bad.map((n) => item(n)), view: 'topics' };
  });
  add({ id: 'towns', group: 'pages', title: 'Town pages have something of their own', rule: 'Changing only the town name does not justify a page.', source: 'SensAI', site: true }, () => {
    const towns = pages.filter((p) => roles[p.url] === 'location');
    if (!towns.length) return { state: 'pass', seen: 'The site has no town pages.' };
    // the share of a page's sentences that also stand on other town pages, with the town names taken out
    const names = new Set(towns.flatMap((p) => gist(path(p.url))));
    const lines = towns.map((p) => new Set((p.text.match(/[^.!?]{25,}[.!?]/g) ?? []).map((s) => s.toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w && !names.has(w) && !gist(w).some((g) => names.has(g))).join(' '))));
    const count = new Map<string, number>();
    for (const l of lines) for (const s of l) count.set(s, (count.get(s) ?? 0) + 1);
    const bad = towns.flatMap((p, i) => {
      const own = [...lines[i]].filter((s) => count.get(s) === 1).length;
      const same = lines[i].size ? 1 - own / lines[i].size : 1;
      return towns.length > 1 && same >= 0.7 ? [{ title: p.title, url: p.url, note: `${Math.round(same * 100)}% of the text is also on other town pages`, same }] : p.wordCount < 150 ? [{ title: p.title, url: p.url, note: `Only ${plural(p.wordCount, 'word')}`, same: 0 }] : [];
    }).sort((a, b) => b.same - a.same);
    return { state: by(bad.length, towns.length, 0.3), seen: bad.length ? `${bad.length} of ${plural(towns.length, 'town page')} say nearly the same as the others.` : `All ${plural(towns.length, 'town page')} have text of their own.`, fix: 'Add real local work, photos, prices or travel times. Fold pages that have none into one page about your areas.', items: bad.map(({ same: _, ...x }) => x), view: 'pages' };
  });

  // ── Links ───────────────────────────────────────────────────────────────────
  const hubs = pillars.filter((p) => p.matchedUrl && p.matchedUrl !== root.matchedUrl);
  const pairs = hubs.flatMap((p) => kids(p).filter((n) => n.matchedUrl && n.matchedUrl !== p.matchedUrl && n.matchedUrl !== root.matchedUrl && n.needs !== 'check').map((n) => ({ p, n })));
  add({ id: 'hubs', group: 'links', title: 'Every pillar has its own page', rule: 'Each pillar needs one main page that introduces it and leads to its topics.', source: 'Both', site: true }, () => {
    const bad = pillars.filter((p) => !p.matchedUrl);
    return { state: by(bad.length, pillars.length, 0.4), seen: bad.length ? `${bad.length} of ${plural(pillars.length, 'pillar')} have no page.` : 'Every pillar has a page.', fix: 'Write a page for the pillar, or choose an existing one in the topic.', items: bad.map((n) => item(n)), view: 'topics' };
  });
  add({ id: 'home-links', group: 'links', title: 'The home page links to every pillar', rule: 'The home page leads to all main topics, so they are one click away.', source: 'SensAI', site: true }, () => {
    const bad = hubs.filter((p) => !linked(root.matchedUrl, p.matchedUrl));
    return { state: by(bad.length, hubs.length, 0.4), seen: bad.length ? `${bad.length} of ${plural(hubs.length, 'pillar page')} are not linked from the home page.` : 'Every pillar page is linked from the home page.', fix: 'Add a link to these pages on the home page.', items: bad.map((n) => item(n, path(n.matchedUrl!))), view: 'links' };
  });
  add({ id: 'down', group: 'links', title: 'Pillar pages link to their topics', rule: 'A pillar page links to each topic page under it.', source: 'Both', weight: 3, site: true }, () => {
    const bad = pairs.filter(({ p, n }) => !linked(p.matchedUrl, n.matchedUrl));
    return { state: by(bad.length, pairs.length, 0.4), seen: pairs.length ? `${pairs.length - bad.length} of ${pairs.length} links from pillar to topic exist.` : 'No pillar has topic pages of its own yet.', fix: 'Link to the topic page from the text of its pillar page.', items: bad.map(({ p, n }) => item(n, `Not linked from ${path(p.matchedUrl!)}`)), view: 'links' };
  });
  add({ id: 'up', group: 'links', title: 'Topic pages link back to their pillar', rule: 'Every topic page links back up to the page it belongs to.', source: 'Both', weight: 3, site: true }, () => {
    const bad = pairs.filter(({ p, n }) => !linked(n.matchedUrl, p.matchedUrl));
    return { state: by(bad.length, pairs.length, 0.4), seen: pairs.length ? `${pairs.length - bad.length} of ${pairs.length} topic pages link back to their pillar.` : 'No pillar has topic pages of its own yet.', fix: 'Add one link to the pillar page near the top of each topic page.', items: bad.map(({ p, n }) => item(n, `No link to ${path(p.matchedUrl!)}`)), view: 'links' };
  });
  add({ id: 'siblings', group: 'links', title: 'Related topics link to each other', rule: 'Pages under the same pillar link to at least one neighbour from their text.', source: 'SensAI', site: true }, () => {
    const groups = pillars.map((p) => [...new Set(kids(p).filter((n) => n.matchedUrl && n.needs !== 'check').map((n) => n.matchedUrl!))]).filter((l) => l.length > 1);
    const all = groups.flatMap((l) => l.map((url) => ({ url, ok: l.some((x) => x !== url && linked(url, x, 'content')) })));
    const bad = all.filter((x) => !x.ok);
    return { state: by(bad.length, all.length, 0.5), seen: all.length ? `${all.length - bad.length} of ${all.length} topic pages link to a neighbour.` : 'No pillar has two topic pages yet.', fix: 'Add a link to the closest related page in the text.', items: bad.map((x) => ({ title: sums.get(x.url)?.title ?? path(x.url), url: x.url })), view: 'links' };
  });
  add({ id: 'outer', group: 'links', title: 'Supporting topics lead to core topics', rule: 'Supporting pages pass visitors on to a page you earn from.', source: 'SensAI', site: true }, () => {
    const core = new Set([...topics.filter((n) => n.section === 'core' && n.matchedUrl).map((n) => n.matchedUrl!), root.matchedUrl ?? '']);
    const outer = [...new Set(topics.filter((n) => n.section === 'outer' && n.matchedUrl && !core.has(n.matchedUrl) && n.needs !== 'check').map((n) => n.matchedUrl!))];
    const bad = outer.filter((u) => ![...core].some((c) => c !== root.matchedUrl && linked(u, c, 'content')));
    return { state: by(bad.length, outer.length, 0.4), seen: outer.length ? `${outer.length - bad.length} of ${plural(outer.length, 'supporting page')} link to a core page from their text.` : 'The map has no supporting pages.', fix: 'Add one link to the core page it supports.', items: bad.map((u) => ({ title: sums.get(u)?.title ?? path(u), url: u })), view: 'links' };
  });
  add({ id: 'orphans', group: 'links', title: 'No page stands alone', rule: 'A page nobody links to is hard to find for visitors and for Google.', source: 'Both', site: true }, () => {
    const bad = summaries.filter((s) => s.kind === 'content' && s.flags.includes('orphan'));
    return { state: by(bad.length, summaries.length, 0.1), seen: bad.length ? `${plural(bad.length, 'page')} without any link from another page.` : 'Every page is linked from at least one other page.', fix: 'Link to these pages from a related page.', items: bad.map((s) => ({ title: s.title, url: s.url })), view: 'pages' };
  });
  add({ id: 'depth', group: 'links', title: 'Core pages are close to the home page', rule: 'Pages you earn from should be easy to reach. We use three clicks.', source: 'SensAI', ours: true, site: true }, () => {
    const core = [...new Set(topics.filter((n) => n.section === 'core' && n.matchedUrl).map((n) => n.matchedUrl!))].flatMap((u) => sums.get(u) ?? []);
    const bad = core.filter((s) => s.depth < 0 || s.depth > 3);
    return { state: by(bad.length, core.length, 0.2), seen: bad.length ? `${bad.length} of ${plural(core.length, 'core page')} are more than three clicks away.` : `All ${plural(core.length, 'core page')} are within three clicks.`, fix: 'Link to them from the home page, a pillar page or the menu.', items: bad.map((s) => ({ title: s.title, url: s.url, note: s.depth < 0 ? 'Not reachable by links' : `${s.depth} clicks` })), view: 'pages' };
  });

  // ── Upkeep ──────────────────────────────────────────────────────────────────
  add({ id: 'fresh', group: 'upkeep', title: 'The map is up to date', rule: 'Look at the map again when the business or the site changes. We remind you after 90 days.', source: 'Both', ours: true, weight: 1 }, () => {
    const age = project.analyzedAt ? Math.floor((now - project.analyzedAt) / DAY) : null;
    return age === null ? { state: 'warn', seen: 'The map has no date.' } : { state: age <= 90 ? 'pass' : 'warn', seen: age === 0 ? 'Made today.' : `Made ${plural(age, 'day')} ago.`, fix: 'Read the site again and update the map.' };
  });
  add({ id: 'numbers', group: 'upkeep', title: 'Search numbers are recent', rule: 'Search volumes change through the year. We remind you after six months.', source: 'Ahrefs', ours: true, weight: 1 }, () => {
    const r = summary.quality?.research;
    if (!r) return { state: 'skip', seen: 'Update the map to see this. It is free.' };
    const age = Math.floor((now - r.at) / DAY);
    return { state: age <= 183 ? 'pass' : 'warn', seen: age <= 0 ? 'Looked up today.' : `Looked up ${plural(age, 'day')} ago.`, fix: 'Run the research again to refresh the numbers.' };
  });
  add({ id: 'decided', group: 'upkeep', title: 'Open questions are answered', rule: 'A person decides the unclear cases. Nothing is published, removed or redirected by itself.', source: 'SensAI', new: true }, () => {
    const bad = topics.filter((n) => n.needs === 'check');
    return { state: by(bad.length, topics.length, 0.3), seen: bad.length ? `${plural(bad.length, 'topic waits', 'topics wait')} for your decision.` : 'Nothing waits for a decision.', fix: 'Go through the review list and approve or reject each one.', items: bad.map((n) => item(n, n.advice?.review ?? undefined)), view: 'plan&section=review' };
  });

  const points: Record<AuditState, number> = { pass: 1, warn: 0.5, fail: 0, skip: 0 };
  const scoreOf = (list: AuditCheck[]) => {
    const real = list.filter((c) => c.state !== 'skip');
    const all = real.reduce((s, c) => s + c.weight, 0);
    return all ? Math.round((real.reduce((s, c) => s + c.weight * points[c.state], 0) / all) * 100) : null;
  };
  const counts: MapAudit['counts'] = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const c of checks) counts[c.state]++;
  return {
    score: scoreOf(checks),
    counts,
    groups: (Object.keys(AUDIT_GROUPS) as AuditGroup[]).map((id) => {
      const list = checks.filter((c) => c.group === id);
      return { id, ...AUDIT_GROUPS[id], score: scoreOf(list), pass: list.filter((c) => c.state === 'pass').length, total: list.filter((c) => c.state !== 'skip').length };
    }),
    checks,
  };
}

