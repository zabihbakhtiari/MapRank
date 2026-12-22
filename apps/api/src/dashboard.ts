import type { FastifyInstance } from 'fastify';
import { db, store } from './db.ts';
import { notFound, withState, type Query } from './lists.ts';
import { byId, series, sourceDays } from './monitor/core.ts';
import { addDays } from './monitor/dates.ts';
import { siteFixes } from './tools.ts';
import { mapOf } from './topics.ts';
import type { LinkSuggestion, MergeSuggestion, Project, Summary } from './types.ts';

const DAY = 86_400_000;
const KINDS = ['topic', 'link', 'fix', 'merge'] as const;
type Kind = (typeof KINDS)[number];
export type Week = { from: number } & Record<Kind, number>;

/** Midnight on the Monday of the week, where the person looking at it lives. `tz` is what the browser says: minutes behind UTC. */
function monday(at: number, tz: number): number {
  const local = at - tz * 60_000;
  const day = Math.floor(local / DAY);
  return (day - ((day + 3) % 7)) * DAY + tz * 60_000;
}

/** Work that was marked done, week by week. Only what people really ticked off is in here. */
function weeks(projects: string[], tz: number, n = 12): Week[] {
  const first = monday(Date.now(), tz) - (n - 1) * 7 * DAY;
  const out: Week[] = Array.from({ length: n }, (_, i) => ({ from: first + i * 7 * DAY, topic: 0, link: 0, fix: 0, merge: 0 }));
  if (!projects.length) return out;
  const rows = db.prepare(`SELECT kind, updated_at FROM item_state WHERE state = 'done' AND kind IN ('topic', 'link', 'fix', 'merge') AND updated_at >= ? AND project_id IN (${projects.map(() => '?').join(', ')})`).all(first, ...projects) as { kind: Kind; updated_at: number }[];
  for (const r of rows) {
    const w = out[Math.min(n - 1, Math.floor((r.updated_at - first) / (7 * DAY)))];
    if (w) w[r.kind]++;
  }
  return out;
}

/** What is left to do in one project, and the first thing to do. */
function standing(p: Project) {
  const nodes = mapOf(p.id);
  if (!nodes.length) return null;
  const topics = withState(p.id, 'topic', nodes.filter((n) => n.level !== 'root')).live;
  const open = topics.filter((n) => n.state === 'open').sort((a, b) => b.priority - a.priority);
  const left = <T extends { id: string }>(kind: 'link' | 'merge', key: string) => withState(p.id, kind, store.getResult<T[]>(p.id, key) ?? []).tabs.open;
  const fixes = store.getResult(p.id, 'pages') ? siteFixes(p.id) : null;
  const first = open.find((n) => n.needs === 'write' || n.needs === 'improve') ?? open.find((n) => n.needs === 'check');
  const s = store.getResult<Summary>(p.id, 'summary');
  return {
    covered: topics.filter((n) => n.status === 'covered').length,
    weak: topics.filter((n) => n.status === 'weak').length,
    gap: topics.filter((n) => n.status === 'gap').length,
    coverage: s?.coverage ?? 0,
    write: open.filter((n) => n.needs === 'write').length,
    improve: open.filter((n) => n.needs === 'improve').length,
    check: open.filter((n) => n.needs === 'check').length,
    links: left<LinkSuggestion>('link', 'links'),
    merges: left<MergeSuggestion>('merge', 'merges'),
    fixes: fixes ? fixes.live.filter((f) => f.state === 'open').length : 0,
    score: fixes?.score ?? null,
    next: first ? { id: first.id, code: first.code, title: first.title, needs: first.needs } : null,
  };
}

/** Clicks from Google for the last four weeks that are stored. Sites without Search Console are left out, not shown as zero. */
function clicks(projects: Project[]) {
  return projects.flatMap((p) => {
    const m = byId(p.id);
    const days = m?.enabled ? sourceDays(p.id, 'search') : null;
    if (!days) return [];
    const from = addDays(days.last, -27);
    const at = new Map(series(p.id, 'site', '', from < days.first ? days.first : from, days.last).map((d) => [d.date, d.clicks]));
    const dots = Array.from({ length: 28 }, (_, i) => addDays(from, i)).map((date) => ({ date, value: date < days.first ? null : (at.get(date) ?? 0) }));
    return [{ id: p.id, name: p.name, total: dots.reduce((s, d) => s + (d.value ?? 0), 0), dots }];
  });
}

export function registerDashboard(app: FastifyInstance) {
  const zone = (q: Query) => Math.max(-840, Math.min(840, Math.round(Number(q.tz)) || 0));

  app.get<{ Querystring: Query }>('/dashboard', async (req) => {
    const active = store.listProjects().filter((p) => p.archivedAt === null);
    const now = Date.now();
    const since = now - 30 * DAY;
    const done = (from: number, to: number) => {
      if (!active.length) return 0;
      return Number((db.prepare(`SELECT COUNT(*) n FROM item_state WHERE state = 'done' AND kind IN ('topic', 'link', 'fix', 'merge') AND updated_at >= ? AND updated_at < ? AND project_id IN (${active.map(() => '?').join(', ')})`).get(from, to, ...active.map((p) => p.id)) as { n: number }).n);
    };
    const people = db.prepare(`SELECT u.id, u.name, u.photo, u.role, u.last_seen_at, (SELECT COUNT(*) FROM activity a WHERE a.user_id = u.id AND a.at >= ?) n FROM users u WHERE u.active = 1 ORDER BY n DESC, u.name LIMIT 6`).all(since) as { id: string; name: string; photo: string | null; role: string; last_seen_at: number | null; n: number }[];
    return {
      weeks: weeks(active.map((p) => p.id), zone(req.query)),
      done: { now: done(since, now + 1), before: done(since - 30 * DAY, since) },
      projects: active.map((p) => ({ id: p.id, name: p.name, mode: p.mode, status: p.status, analyzedAt: p.analyzedAt, now: standing(p) })),
      people: people.map((u) => ({ id: u.id, name: u.name, photo: u.photo, role: u.role, seen: u.last_seen_at, changes: u.n })),
      google: clicks(active).sort((a, b) => b.total - a.total).slice(0, 4),
    };
  });

  app.get<{ Params: { id: string }; Querystring: Query }>('/projects/:id/progress', async (req, reply) => {
    if (!store.getProject(req.params.id)) return notFound(reply);
    return { weeks: weeks([req.params.id], zone(req.query)) };
  });
}
