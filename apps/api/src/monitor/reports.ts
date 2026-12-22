import { actor } from '../context.ts';
import { store } from '../db.ts';
import { headline } from './analyse.ts';
import { all, byId, comparable, compareKeys, logEvent, one, run, sourceDays, type Monitored, type Row } from './core.ts';
import { addDays, daysBetween, iso, localDay, nice, niceRange, periodFor, type Period } from './dates.ts';
import { planRows, progress } from './plan.ts';
import { CATEGORIES, move, n0, n1, share } from './rules.ts';
import { ISSUES } from './sitecheck.ts';
import { chart, keywordRows, keywordSummary, metrics, sources, technical, type Metric } from './views.ts';
import { TASK_STATUS, recView, type TaskStatus } from './work.ts';

export const REPORT_TYPES = {
  daily: 'Daily summary', weekly: 'Weekly performance report', monthly: 'Monthly report', technical: 'Technical report', keywords: 'Keyword movement report', pages: 'Page performance report', content: 'Content improvement report', plan: 'Plan progress report', team: 'Team task report',
} as const;
export type ReportType = keyof typeof REPORT_TYPES;
export const SECTIONS = {
  summary: 'Summary', organic: 'Organic performance', keywords: 'Keywords', pages: 'Pages', technical: 'Technical changes', plan: 'Plan progress', wins: 'What got better', losses: 'What got worse', problems: 'New problems', team: 'Work by person', done: 'Completed tasks', open: 'Open tasks', recommendations: 'Suggestions', next: 'Next actions',
} as const;
export type SectionKey = keyof typeof SECTIONS;
const ALL = Object.keys(SECTIONS) as SectionKey[];
export const PART: Record<ReportType, SectionKey[]> = {
  daily: ['summary', 'organic', 'technical', 'wins', 'losses', 'problems', 'done', 'open', 'recommendations', 'next'],
  weekly: ALL.filter((s) => s !== 'team'), monthly: ALL,
  technical: ['summary', 'technical', 'problems', 'done', 'open', 'recommendations', 'next'], keywords: ['summary', 'keywords', 'wins', 'losses', 'recommendations', 'next'], pages: ['summary', 'organic', 'pages', 'wins', 'losses', 'recommendations', 'next'],
  content: ['summary', 'pages', 'plan', 'done', 'open', 'recommendations', 'next'], plan: ['summary', 'plan', 'done', 'open', 'next'], team: ['summary', 'team', 'done', 'open', 'next'],
};

export interface Section {
  key: SectionKey;
  title: string;
  /** Where the numbers come from and which days they cover. */
  source: string;
  text?: string[];
  stats?: { label: string; value: string; was: string | null; change: string | null; good: boolean | null }[];
  chart?: { label: string; unit: string; points: { date: string; value: number }[] };
  table?: { head: string[]; align?: ('l' | 'r')[]; rows: string[][] };
  /** Said when there is nothing to list. */
  empty?: string;
}
export interface Report {
  type: ReportType;
  project: { name: string; domain: string };
  period: { from: string; to: string; prevFrom: string; prevTo: string; note: string | null };
  work: { from: string; to: string };
  sources: { label: string; text: string }[];
  sections: Section[];
}

const val = (m: Metric, v: number | null) => (v === null ? 'Not known' : m.unit === 'percent' ? share(v) : m.unit === 'position' ? n1(v) : n0(v));
const cut = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** A few clicks up or down happen every month and mean nothing. */
const clear = (was: number, now: number) => Math.abs(now - was) >= Math.max(3, was * 0.05);
const path = (u: string) => {
  try {
    const x = new URL(u);
    return cut(decodeURI(x.pathname + x.search));
  } catch {
    return cut(u);
  }
};

/** Search days run behind the calendar, so the numbers and the work can cover different days. Both are written on the report. */
export function reportPeriod(m: Monitored, type: ReportType, custom?: { from: string; to: string }): { search: Period; work: { from: string; to: string } } {
  const today = localDay();
  const latest = sourceDays(m.project.id, 'search')?.last ?? addDays(today, -1);
  if (custom) return { search: periodFor('custom', latest, custom), work: custom };
  if (type === 'monthly') {
    const to = addDays(`${today.slice(0, 7)}-01`, -1);
    const from = `${to.slice(0, 7)}-01`;
    const prevTo = addDays(from, -1);
    const end = to > latest ? latest : to;
    if (end >= from) return { search: { kind: 'custom', from, to: end, prevFrom: `${prevTo.slice(0, 7)}-01`, prevTo, text: '', note: end < to ? `Search data only reaches ${nice(end)}, so the month is not complete.` : null }, work: { from, to } };
  }
  const kind = type === 'daily' ? 'day' : type === 'monthly' ? '28' : type === 'weekly' ? '7' : '28';
  const len = kind === 'day' ? 1 : kind === '7' ? 7 : 28;
  return { search: periodFor(kind, latest), work: { from: addDays(today, -len), to: today } };
}

export function build(m: Monitored, type: ReportType, want: SectionKey[], custom?: { from: string; to: string }): Report {
  const id = m.project.id;
  const { search: p, work } = reportPeriod(m, type, custom);
  const exact = { from: p.from, to: p.to };
  const days = niceRange(p.from, p.to);
  const a = Date.parse(`${work.from}T00:00:00`);
  const b = Date.parse(`${addDays(work.to, 1)}T00:00:00`);
  const inWork = niceRange(work.from, work.to);
  const people = new Map(all('SELECT id, name FROM users').map((u) => [u.id as string, u.name as string]));
  // a month is compared with the whole month before it, every other range with the same number of days
  const ms = withPeriod(m, p, exact);
  const detail = sourceDays(id, 'search-detail');
  const both = comparable(detail, p);
  const pages = detail && p.from >= detail.first ? compareKeys(id, 'page', p) : [];
  const recs = all(`SELECT * FROM recommendations WHERE project_id = ? AND status IN ('new', 'approved', 'task') AND category NOT IN ('positive', 'info') ORDER BY priority DESC`, id).map(recView);
  const wins = all(`SELECT * FROM recommendations WHERE project_id = ? AND category = 'positive' AND status = 'new' ORDER BY priority DESC`, id).map(recView);
  const tasks = all('SELECT * FROM tasks WHERE project_id = ? AND archived_at IS NULL', id);
  const today = localDay();
  const SC = `Google Search Console, ${days}`;
  const none = { text: [] as string[] };

  const make: Record<SectionKey, () => Omit<Section, 'key' | 'title'>> = {
    summary: () => ({ source: 'Stored data of this project', text: headline(m, sourceDays(id, 'search') ? p : null) }),
    organic: () => {
      const known = ms.filter((x) => x.now !== null);
      if (!known.length) return { source: SC, ...none, empty: ms[0].why ?? 'No search data is stored for these days.' };
      const len = daysBetween(p.from, p.to) + 1;
      const c = chart(m, daysBetween(p.from, detail?.last ?? p.to) + 1, 'day');
      const points = (c?.points ?? []).filter((x) => x.date >= p.from && x.date <= p.to).map((x) => ({ date: x.date, value: x.clicks }));
      return {
        source: `${SC}, against ${niceRange(p.prevFrom, p.prevTo)}${known.some((x) => x.key === 'sessions') ? '. Visits: Google Analytics 4' : ''}`,
        stats: known.map((x) => {
          const diff = x.unit === 'number' ? (x.pct === null ? null : move(x.pct)) : x.change === null ? null : x.unit === 'percent' ? (Math.abs(x.change) < 0.0005 ? 'Same' : `${x.change > 0 ? '+' : ''}${(x.change * 100).toFixed(1)} points`) : Math.abs(x.change) < 0.05 ? 'Same' : `${n1(Math.abs(x.change))} ${x.change < 0 ? 'higher' : 'lower'}`;
          return { label: x.label, value: val(x, x.now), was: x.was === null ? null : val(x, x.was), change: diff, good: x.change === null || Math.abs(x.pct ?? 0) < 0.5 ? null : x.change > 0 === x.up };
        }),
        ...(len > 2 && points.length > 2 ? { chart: { label: 'Clicks per day', unit: 'clicks', points } } : {}),
      };
    },
    keywords: () => {
      const rows = keywordRows(m).filter((r) => !r.archived);
      const s = keywordSummary(rows);
      if (!s.checked) return { source: 'Tracked keywords', empty: s.tracked ? 'No rank check has finished yet.' : 'No keywords are tracked.' };
      const list = [...rows].filter((r) => r.checked).sort((x, y) => Math.abs(y.move ?? 0) - Math.abs(x.move ?? 0) || (x.position ?? 999) - (y.position ?? 999)).slice(0, 25);
      return {
        source: `Rank checks by ${list[0].provider}, last on ${nice(s.last!)}. These are single checks, not the average position of Search Console`,
        text: [`${s.tracked} tracked, ${s.up} up and ${s.down} down since the check before. ${s.inTop10} are on the first page.`],
        table: { head: ['Keyword', 'Before', 'Now', 'Change', 'Ranking page'], align: ['l', 'r', 'r', 'r', 'l'], rows: list.map((r) => [cut(r.keyword, 48), r.previousDay ? String(r.previous ?? 'Not found') : 'First check', String(r.position ?? `Not in top ${r.depth}`), r.move === null || r.move === 0 ? '0' : `${r.move > 0 ? '+' : ''}${r.move}`, r.url ? path(r.url) : '']) },
      };
    },
    pages: () => {
      if (!pages.length) return { source: SC, empty: 'No page data is stored for these days.' };
      const list = [...pages].filter((x) => x.now.impressions || x.was.impressions).sort((x, y) => y.now.clicks - x.now.clicks || y.now.impressions - x.now.impressions).slice(0, 20);
      return { source: both ? `${SC}, against ${niceRange(p.prevFrom, p.prevTo)}` : SC, table: { head: ['Page', 'Clicks', ...(both ? ['Before'] : []), 'Shown', 'Click rate', 'Position'], align: ['l', 'r', ...(both ? ['r' as const] : []), 'r', 'r', 'r'], rows: list.map((x) => [path(x.key), n0(x.now.clicks), ...(both ? [n0(x.was.clicks)] : []), n0(x.now.impressions), x.now.ctr === null ? '' : share(x.now.ctr), x.now.position === null ? '' : n1(x.now.position)]) } };
    },
    technical: () => {
      const t = technical(m);
      if (!t.last) return { source: 'MapRank site check', empty: 'The site has not been checked yet.' };
      const open = t.issues.filter((i) => i.state !== 'resolved' && i.state !== 'ignored');
      const solved = t.issues.filter((i) => i.resolvedAt && i.resolvedAt >= a && i.resolvedAt < b);
      const by = new Map<string, number>();
      for (const i of open) by.set(i.check, (by.get(i.check) ?? 0) + 1);
      return {
        source: `MapRank site check of ${nice(iso(t.last.at))}, ${n0(t.last.pages)} pages`,
        text: [`${open.length} open problems. ${open.filter((i) => i.firstSeen >= a && i.firstSeen < b).length} were first found and ${solved.length} were solved between ${inWork}.`],
        table: { head: ['Problem', 'Importance', 'Addresses'], align: ['l', 'l', 'r'], rows: [...by].sort((x, y) => RANK[ISSUES[x[0]].severity] - RANK[ISSUES[y[0]].severity] || y[1] - x[1]).map(([k, n]) => [ISSUES[k].label, ISSUES[k].severity, String(n)]) },
        empty: 'No open problems.',
      };
    },
    plan: () => {
      const rows = planRows(id);
      if (!rows.length) return { source: 'Topical map', empty: 'This project has no map yet.' };
      const g = progress(id, rows);
      return {
        source: g.version ? `Approved plan, version ${g.version}` : 'Topical map, not approved yet', text: [`${Math.round((g.share ?? 0) * 100)}% of the plan is done. This measures the work, not how Google rates the site.`],
        stats: g.parts.filter((x) => x.total).map((x) => ({ label: x.label, value: `${x.done} of ${x.total}`, was: null, change: null, good: null })),
        table: { head: ['Planned page', 'Live', 'Title and description', 'Linked', 'Open to Google'], rows: rows.filter((r) => r.planned).slice(0, 25).map((r) => [cut(r.title, 60), ...[r.steps.live, r.steps.details, r.steps.linked, r.steps.indexable].map((s) => (s === null ? 'Not checked' : s ? 'Yes' : 'No'))]) },
      };
    },
    wins: () => {
      const up = both ? pages.filter((x) => x.now.clicks > x.was.clicks && clear(x.was.clicks, x.now.clicks)).sort((x, y) => y.now.clicks - y.was.clicks - (x.now.clicks - x.was.clicks)).slice(0, 8) : [];
      const kw = keywordRows(m).filter((r) => !r.archived && (r.move ?? 0) > 0).sort((x, y) => y.move! - x.move!).slice(0, 8);
      const fixed = all(`SELECT check_key, COUNT(*) n FROM issues WHERE project_id = ? AND resolved_at >= ? AND resolved_at < ? GROUP BY check_key`, id, a, b);
      return { source: `${SC}, and site checks from ${inWork}`, text: [...wins.filter((w) => w.rule === 'site-gain').map((w) => w.title), ...up.map((x) => `${path(x.key)}: ${n0(x.was.clicks)} to ${n0(x.now.clicks)} clicks`), ...kw.map((r) => `“${r.keyword}”: ${r.previous ?? 'not found'} to ${r.position}`), ...fixed.map((f) => `Solved: ${ISSUES[f.check_key]?.label} (${f.n})`)], empty: 'Nothing got clearly better in this period.' };
    },
    losses: () => {
      const down = both ? pages.filter((x) => x.now.clicks < x.was.clicks && clear(x.was.clicks, x.now.clicks)).sort((x, y) => x.now.clicks - x.was.clicks - (y.now.clicks - y.was.clicks)).slice(0, 8) : [];
      const kw = keywordRows(m).filter((r) => !r.archived && (r.move ?? 0) < 0).sort((x, y) => x.move! - y.move!).slice(0, 8);
      return { source: SC, text: [...down.map((x) => `${path(x.key)}: ${n0(x.was.clicks)} to ${n0(x.now.clicks)} clicks`), ...kw.map((r) => `“${r.keyword}”: ${r.previous ?? 'not found'} to ${r.position ?? 'not found'}`)], empty: 'Nothing got clearly worse in this period.' };
    },
    problems: () => {
      const rows = all(`SELECT * FROM issues WHERE project_id = ? AND status = 'open' AND first_seen >= ? AND first_seen < ?`, id, a, b).sort((x, y) => RANK[x.severity] - RANK[y.severity]);
      return { source: `MapRank site checks from ${inWork}`, table: { head: ['Problem', 'Importance', 'Address'], rows: rows.slice(0, 25).map((r) => [ISSUES[r.check_key]?.label ?? r.check_key, r.severity, path(r.url)]) }, text: rows.length > 25 ? [`The first 25 of ${rows.length}.`] : [], empty: 'No new problems were found.' };
    },
    team: () => {
      const by = new Map<string, { open: number; late: number; done: number }>();
      for (const t of tasks) {
        const k = t.assignee_id ? (people.get(t.assignee_id) ?? 'Someone who left') : 'Not assigned';
        const s = by.get(k) ?? { open: 0, late: 0, done: 0 };
        if (t.status === 'completed') s.done += t.completed_at >= a && t.completed_at < b ? 1 : 0;
        else if (t.status !== 'dismissed') {
          s.open++;
          if (t.due && t.due < today && t.status !== 'needs_review') s.late++;
        }
        by.set(k, s);
      }
      return { source: `Tasks from ${inWork}`, table: { head: ['Person', 'Completed', 'Open', 'Overdue'], align: ['l', 'r', 'r', 'r'], rows: [...by].sort((x, y) => y[1].done - x[1].done).map(([n, s]) => [n, String(s.done), String(s.open), String(s.late)]) }, empty: 'There are no tasks.' };
    },
    done: () => {
      const rows = tasks.filter((t) => t.status === 'completed' && t.completed_at >= a && t.completed_at < b);
      return { source: `Tasks completed from ${inWork}. A finished task does not mean that rankings improved`, table: { head: ['Task', 'By', 'Finished', 'On the site'], rows: rows.map((t) => [cut(t.title, 70), people.get(t.assignee_id) ?? t.submitted_by ?? '', nice(iso(t.completed_at)), t.verified === 'confirmed' ? 'Confirmed' : t.verified === 'still' ? 'Not seen yet' : 'Not checked']) }, empty: 'No task was completed in this period.' };
    },
    open: () => {
      const rows = tasks.filter((t) => !['completed', 'dismissed'].includes(t.status)).sort((x, y) => String(x.due ?? '9').localeCompare(String(y.due ?? '9')));
      return { source: `Tasks on ${nice(today)}`, table: { head: ['Task', 'Status', 'By', 'Due'], rows: rows.slice(0, 30).map((t) => [cut(t.title, 70), TASK_STATUS[t.status as TaskStatus], people.get(t.assignee_id) ?? 'Not assigned', t.due ? `${nice(t.due)}${t.due < today && t.status !== 'needs_review' ? ' (late)' : ''}` : 'No date']) }, text: rows.length > 30 ? [`The first 30 of ${rows.length}.`] : [], empty: 'There are no open tasks.' };
    },
    recommendations: () => {
      const only = type === 'technical' ? recs.filter((r) => r.scope === 'crawl' || r.scope === 'vitals') : type === 'keywords' ? recs.filter((r) => r.keyword) : type === 'content' ? recs.filter((r) => r.phase !== 'fix') : type === 'pages' ? recs.filter((r) => r.url) : recs;
      return { source: 'Findings from the sources named in each line', table: { head: ['Suggestion', 'Kind', 'Evidence', 'Source', 'Sure'], rows: only.slice(0, 15).map((r) => [cut(r.title, 110), CATEGORIES[r.category], cut(r.evidence[0] ?? '', 130), r.source, r.confidence[0].toUpperCase() + r.confidence.slice(1)]) }, text: only.length > 15 ? [`The 15 most important of ${only.length}.`] : [], empty: 'There are no open recommendations.' };
    },
    next: () => {
      const late = tasks.filter((t) => t.due && t.due < today && !['completed', 'dismissed', 'needs_review'].includes(t.status));
      const review = tasks.filter((t) => t.status === 'needs_review');
      return { source: 'Open tasks and the most important suggestions', text: [...late.slice(0, 3).map((t) => `Finish the overdue task: ${t.title}`), ...review.slice(0, 2).map((t) => `Review the finished work: ${t.title}`), ...recs.filter((r) => r.status !== 'task').slice(0, 5).map((r) => `${r.title}. ${r.steps[0] ?? ''}`.trim())], empty: 'Nothing is waiting.' };
    },
  };
  return {
    type, project: { name: m.project.name, domain: m.site }, period: { from: p.from, to: p.to, prevFrom: p.prevFrom, prevTo: p.prevTo, note: p.note }, work,
    sources: sources(m).map((s) => ({ label: s.label, text: s.day ? `Complete up to ${nice(s.day)}${s.state === 'failed' ? `. The last run failed: ${s.text}` : ''}` : s.text })),
    sections: ALL.filter((k) => want.includes(k)).map((key) => ({ key, title: SECTIONS[key], ...make[key]() })),
  };
}
const RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function withPeriod(m: Monitored, p: Period, exact: { from: string; to: string }): Metric[] {
  const plain = metrics(m, 'custom', exact);
  if (p.prevTo === addDays(p.from, -1) && p.prevFrom === addDays(p.from, -(daysBetween(p.from, p.to) + 1))) return plain;
  const before = metrics(m, 'custom', { from: p.prevFrom, to: p.prevTo });
  return plain.map((x) => {
    const was = before.find((y) => y.key === x.key)?.now ?? null;
    return { ...x, was, change: x.now !== null && was !== null ? x.now - was : null, pct: x.now !== null && was ? ((x.now - was) / was) * 100 : null };
  });
}

export function createReport(m: Monitored, type: ReportType, sections?: SectionKey[], custom?: { from: string; to: string }): number {
  const r = build(m, type, sections?.length ? sections : PART[type], custom);
  const who = actor();
  const title = `${REPORT_TYPES[type]}, ${niceRange(r.period.from, r.period.to)}`;
  const id = Number(run('INSERT INTO reports (project_id, type, title, date_from, date_to, json, user_name, created_at, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', m.project.id, type, title, r.period.from, r.period.to, JSON.stringify(r), who.name, Date.now(), who.id ? Date.now() : null).lastInsertRowid);
  logEvent(m.project.id, { type: 'report', title: `Report ready: ${title}` });
  return id;
}
export const reportRow = (r: Row) => ({ id: r.id as number, projectId: r.project_id as string, projectName: r.project_name as string, type: r.type as ReportType, title: r.title as string, from: r.date_from as string, to: r.date_to as string, user: r.user_name as string, at: r.created_at as number, unopened: r.opened_at === null && r.archived_at === null, archived: r.archived_at !== null });
export const getReport = (id: unknown): { row: Row; report: Report } | null => {
  const row = one('SELECT r.*, p.name AS project_name FROM reports r JOIN projects p ON p.id = r.project_id WHERE r.id = ?', Number(id));
  return row ? { row, report: JSON.parse(row.json) as Report } : null;
};
/** Scheduled reports: which ones are due today. */
export function dueReports(id: string): { type: ReportType; key: string }[] {
  const m = byId(id);
  if (!m) return [];
  const day = localDay();
  const d = new Date();
  const monday = addDays(day, -((d.getDay() + 6) % 7));
  return [
    ...(m.config.reports.daily ? [{ type: 'daily' as const, key: `daily:${day}` }] : []),
    ...(m.config.reports.weekly && m.startedAt && Date.now() - m.startedAt > 5 * 86_400_000 ? [{ type: 'weekly' as const, key: `weekly:${monday}` }] : []),
    // Search Console needs a few days to complete the month
    ...(m.config.reports.monthly && d.getDate() >= 4 && m.startedAt && localDay(m.startedAt) < `${day.slice(0, 7)}-01` ? [{ type: 'monthly' as const, key: `monthly:${day.slice(0, 7)}` }] : []),
  ];
}
