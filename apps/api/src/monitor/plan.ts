import { actor } from '../context.ts';
import { store } from '../db.ts';
import type { LinkSuggestion, MapNode, MergeSuggestion, Status } from '../types.ts';
import { mapOf, type LiveNode } from '../topics.ts';
import { addr, all, logEvent, one, run, sourceDays, totals, type Row } from './core.ts';
import { addDays } from './dates.ts';
import type { Built } from './sitecheck.ts';

/** The parts of a plan in the order they are usually worked through. */
export const PHASES = {
  fix: 'Fix what is broken',
  pages: 'Write the missing pages',
  improve: 'Improve existing pages',
  links: 'Link pages together',
  combine: 'Combine overlapping pages',
} as const;
export type Phase = keyof typeof PHASES;

export interface PlanTopic {
  id: string;
  code: string;
  title: string;
  keyword: string;
  slug: string;
  pageType: string;
  level: MapNode['level'];
  status: Status;
  url: string | null;
  volume: number | null;
  priority: number;
}
export interface Plan {
  topics: PlanTopic[];
  links: { id: string; from: string; to: string }[];
  merges: { id: string; keepUrl: string; action: string; count: number }[];
}
export interface Approved extends Plan {
  version: number;
  note: string;
  user: string;
  at: number;
}

const latest = new Map<string, Approved | null>();
export function approvedPlan(id: string): Approved | null {
  if (!latest.has(id)) {
    const r = one('SELECT * FROM plan_versions WHERE project_id = ? ORDER BY version DESC LIMIT 1', id);
    latest.set(id, r ? { ...(JSON.parse(r.json) as Plan), version: r.version, note: r.note, user: r.user_name, at: r.created_at } : null);
  }
  return latest.get(id)!;
}

const alive = <T extends { id: string }>(id: string, kind: 'topic' | 'link' | 'merge', items: T[]) => {
  const states = store.getStates(id, kind);
  return items.filter((x) => !['deleted', 'dismissed'].includes(states.get(x.id) ?? 'open'));
};
/** The plan as the latest analysis sees it, without what people threw out. */
export function currentPlan(id: string): Plan | null {
  const nodes = mapOf(id);
  if (!nodes.length) return null;
  // topics a person still has to decide about are not work yet, and only real new pages are "missing"
  const status = (n: LiveNode): Status => (n.advice ? (n.needs === 'write' ? 'gap' : n.needs === 'improve' ? 'weak' : 'covered') : n.status);
  return {
    topics: alive(id, 'topic', nodes.filter((n) => n.level !== 'root' && n.needs !== 'check')).map((n) => ({ id: n.id, code: n.code, title: n.title, keyword: n.primaryKeyword, slug: n.slug, pageType: n.pageType, level: n.level, status: status(n), url: n.matchedUrl, volume: n.volume, priority: n.priority })),
    links: alive(id, 'link', store.getResult<LinkSuggestion[]>(id, 'links') ?? []).map((l) => ({ id: l.id, from: l.from, to: l.to })),
    merges: alive(id, 'merge', store.getResult<MergeSuggestion[]>(id, 'merges') ?? []).map((m) => ({ id: m.id, keepUrl: m.keepUrl, action: m.action, count: m.pages.length })),
  };
}

export interface Proposed {
  added: { title: string; code: string; status: Status }[];
  removed: { title: string; code: string; status: Status }[];
  changed: { title: string; code: string; from: string; to: string }[];
  links: { added: number; removed: number };
  merges: { added: number; removed: number };
}
/** What the newest analysis would change in the approved plan. Null when nothing would. */
export function proposed(id: string): Proposed | null {
  const old = approvedPlan(id);
  const now = currentPlan(id);
  if (!old || !now) return null;
  const was = new Map(old.topics.map((t) => [t.id, t]));
  const is = new Map(now.topics.map((t) => [t.id, t]));
  const brief = (t: PlanTopic) => ({ title: t.title, code: t.code, status: t.status });
  const LABEL = { gap: 'missing', weak: 'weak', covered: 'covered' };
  const count = (a: { id: string }[], b: { id: string }[]) => {
    const has = new Set(b.map((x) => x.id));
    return a.filter((x) => !has.has(x.id)).length;
  };
  const out: Proposed = {
    added: now.topics.filter((t) => !was.has(t.id)).map(brief),
    removed: old.topics.filter((t) => !is.has(t.id)).map(brief),
    changed: now.topics.flatMap((t) => {
      const o = was.get(t.id);
      return o && o.status !== t.status ? [{ title: t.title, code: t.code, from: LABEL[o.status], to: LABEL[t.status] }] : [];
    }),
    links: { added: count(now.links, old.links), removed: count(old.links, now.links) },
    merges: { added: count(now.merges, old.merges), removed: count(old.merges, now.merges) },
  };
  const any = out.added.length + out.removed.length + out.changed.length + out.links.added + out.links.removed + out.merges.added + out.merges.removed;
  return any ? out : null;
}

export function approve(id: string, note: string): number | null {
  const plan = currentPlan(id);
  if (!plan) return null;
  const version = (approvedPlan(id)?.version ?? 0) + 1;
  run('INSERT INTO plan_versions (project_id, version, json, note, user_name, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, version, JSON.stringify(plan), note.trim().slice(0, 500), actor().name, Date.now());
  latest.delete(id);
  logEvent(id, { type: 'plan', title: version === 1 ? 'Plan approved' : `Plan updated to version ${version}`, detail: note.trim() });
  return version;
}
export const versions = (id: string) => all('SELECT version, note, user_name, created_at, json_array_length(json, \'$.topics\') topics FROM plan_versions WHERE project_id = ? ORDER BY version DESC', id).map((r) => ({ version: r.version, note: r.note, user: r.user_name, at: r.created_at, topics: r.topics }));

export type Step = boolean | null;
export interface PlanRow extends PlanTopic {
  planned: boolean;
  found: 'found' | 'set' | 'map' | null;
  steps: { live: Step; details: Step; linked: Step; indexable: Step; seen: Step };
  issues: number;
  impressions: number | null;
  done: boolean;
}

/** Each topic of the plan against the last site check. A step nobody could test is null, not "no". */
export function planRows(id: string): PlanRow[] {
  const plan = approvedPlan(id) ?? currentPlan(id);
  if (!plan) return [];
  const set = new Map(all('SELECT * FROM plan_pages WHERE project_id = ?', id).map((r) => [r.node_id as string, r]));
  const pages = new Map(all('SELECT * FROM site_pages WHERE project_id = ?', id).map((r) => [addr(r.url), r]));
  const issues = new Map<string, number>();
  for (const r of all(`SELECT url, COUNT(*) n FROM issues WHERE project_id = ? AND status = 'open' AND severity <> 'low' GROUP BY url`, id)) issues.set(addr(r.url), r.n);
  const days = sourceDays(id, 'search-detail');
  const seen = new Map<string, number>();
  if (days) for (const r of all(`SELECT key, SUM(impressions) n FROM search_daily WHERE project_id = ? AND kind = 'page' AND date BETWEEN ? AND ? GROUP BY key`, id, addDays(days.last, -27), days.last)) seen.set(addr(r.key), (seen.get(addr(r.key)) ?? 0) + r.n);
  const states = store.getStates(id, 'topic');
  return plan.topics.map((t) => {
    const own = set.get(t.id);
    const url: string | null = own ? own.url : t.status === 'gap' ? null : t.url;
    const p: Row | undefined = url ? pages.get(addr(url)) : undefined;
    const live: Step = url === null ? (pages.size ? false : null) : p ? p.status === 200 && (p.hops === 0 || addr(p.final_url) === addr(url)) : null;
    const when = (v: () => boolean): Step => (live && p ? v() : live === false ? false : null);
    return {
      ...t, url,
      planned: t.status === 'gap',
      found: own?.url ? own.source : url ? 'map' : null,
      steps: {
        live,
        details: when(() => Boolean(p!.title && p!.meta && p!.h1)),
        linked: when(() => p!.content_inlinks > 0),
        indexable: when(() => !p!.noindex && (!p!.canonical || addr(p!.canonical) === addr(url!))),
        seen: !days ? null : url ? (seen.get(addr(url)) ?? 0) > 0 : false,
      },
      issues: url ? (issues.get(addr(url)) ?? 0) : 0,
      impressions: days && url ? (seen.get(addr(url)) ?? 0) : null,
      done: states.get(t.id) === 'done',
    };
  });
}

export interface Progress {
  version: number | null;
  parts: { key: 'pages' | 'improve' | 'links' | 'combine'; label: string; done: number; total: number }[];
  /** Average of the parts that have any work in them. */
  share: number | null;
}
export function progress(id: string, rows = planRows(id)): Progress {
  const plan = approvedPlan(id) ?? currentPlan(id);
  const built = store.getResult<Built>(id, 'monitor-built');
  const marked = (kind: 'link' | 'merge', on: string[] | undefined, items: { id: string }[]) => {
    const states = store.getStates(id, kind);
    const real = new Set(on);
    return items.filter((x) => real.has(x.id) || states.get(x.id) === 'done').length;
  };
  const planned = rows.filter((r) => r.planned);
  const weak = rows.filter((r) => r.status === 'weak');
  const parts: Progress['parts'] = [
    { key: 'pages', label: 'Planned pages live', done: planned.filter((r) => r.steps.live).length, total: planned.length },
    { key: 'improve', label: 'Weak pages improved', done: weak.filter((r) => r.done).length, total: weak.length },
    { key: 'links', label: 'Planned links added', done: plan ? marked('link', built?.links, plan.links) : 0, total: plan?.links.length ?? 0 },
    { key: 'combine', label: 'Pages combined', done: plan ? marked('merge', built?.merges, plan.merges) : 0, total: plan?.merges.length ?? 0 },
  ];
  const some = parts.filter((p) => p.total);
  return { version: approvedPlan(id)?.version ?? null, parts, share: some.length ? some.reduce((s, p) => s + p.done / p.total, 0) / some.length : null };
}

/** Search numbers of a planned page since it went live, for the content plan. */
export const pageTotals = (id: string, url: string) => {
  const days = sourceDays(id, 'search-detail');
  return days && totals(id, 'page', url, addDays(days.last, -27), days.last);
};

const KIND = { topic: 'topic', link: 'link', merge: 'merge', fix: 'fix' } as const;
/** An approved task finishes the plan item it came from, so the same work is not listed twice. */
export function finishPlanItem(id: string, kind: string | null, item: string | null, label: string) {
  if (!kind || !item || !(kind in KIND)) return;
  const ids = item.split(',');
  store.setStates(id, kind as keyof typeof KIND, ids, 'done', new Map(ids.map((i) => [i, label])));
}
