import { createHash } from 'node:crypto';
import { store, tx } from '../db.ts';
import type { MergeSuggestion } from '../types.ts';
import { raise, viewLink } from './alerts.ts';
import { all, comparable, logEvent, one, pct, run, searchPeriod, sourceDays, totals, type Monitored, type Row, type Totals } from './core.ts';
import type { JobResult } from './collect.ts';
import { DAY, daysBetween, iso, localDay, nice, periodFor, type Period } from './dates.ts';
import { planRows, progress } from './plan.ts';
import { findAll, move, n0, priorityOf, type Finding, type Scope } from './rules.ts';
import type { Built } from './sitecheck.ts';
import { explain, writerReady, type Written } from './writer.ts';

/** What a person changed on a finding. It stays when the numbers are updated. */
export interface Own {
  title?: string;
  description?: string;
  steps?: string[];
  category?: Finding['category'];
}
export type Stored = Finding & { own?: Own };

export interface Analysis {
  signature: string;
  at: number;
  share: number | null;
  summary: string | null;
  writer: { asked: number; used: number; refused: number; error: string | null } | null;
}

const WRITE_MAX = 12;
const REOPEN_AFTER = 28;

/** Everything the rules read, as one short text. The same text means there is nothing new to say. */
function signature(m: Monitored): string {
  const id = m.project.id;
  const facts = [
    all('SELECT source, last_date FROM coverage WHERE project_id = ? ORDER BY source', id),
    one('SELECT MAX(id) n FROM site_checks WHERE project_id = ?', id),
    one('SELECT MAX(r.checked_at) n, COUNT(*) c FROM rank_checks r JOIN tracked_keywords k ON k.id = r.keyword_id WHERE k.project_id = ? AND k.archived_at IS NULL', id),
    one('SELECT MAX(date) d FROM vitals WHERE project_id = ?', id),
    one(`SELECT GROUP_CONCAT(id || status) s FROM recommendations WHERE project_id = ? AND status <> 'cleared'`, id),
    one(`SELECT COUNT(*) n, MAX(updated_at) u FROM item_state WHERE project_id = ?`, id),
    one('SELECT COUNT(*) n, MAX(updated_at) u FROM plan_pages WHERE project_id = ?', id),
    one('SELECT MAX(version) v FROM plan_versions WHERE project_id = ?', id),
    one(`SELECT COUNT(*) n FROM issues WHERE project_id = ? AND status = 'open'`, id),
    m.project.analyzedAt, m.config.dropPct, m.config.minClicks, m.config.positionDrop, writerReady(),
  ];
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, 24);
}

export async function analyse(m: Monitored): Promise<JobResult> {
  const id = m.project.id;
  const now = Date.now();
  const today = localDay();
  for (const r of all(`SELECT id, json FROM recommendations WHERE project_id = ? AND status = 'snoozed' AND snooze_until <= ?`, id, today)) {
    run(`UPDATE recommendations SET status = 'new', snooze_until = NULL, opened_at = NULL WHERE id = ?`, r.id);
    logEvent(id, { type: 'recommendation', title: `Back from snooze: ${JSON.parse(r.json).title}`, recId: r.id });
  }
  const before = store.getResult<Analysis>(id, 'monitor-analysis');
  const sig = signature(m);
  if (before?.signature === sig) return { detail: 'Nothing new since the last analysis', skipped: true };

  const { findings, present, scopes } = findAll(m);
  if (!scopes.size) return { detail: 'There is no data to analyse yet', skipped: true };
  const lastCheck: number = one('SELECT MAX(at) t FROM site_checks WHERE project_id = ? AND usable = 1', id)?.t ?? 0;
  const lastSearch = sourceDays(id, 'search-detail')?.last ?? '';

  const fresh: { id: number; f: Finding; back: boolean }[] = [];
  const changed: { id: number; f: Finding }[] = [];
  let cleared = 0;
  tx(() => {
    const had = new Map(all('SELECT * FROM recommendations WHERE project_id = ?', id).map((r) => [r.fingerprint as string, r]));
    for (const f of findings) {
      const old = had.get(f.fp);
      const priority = priorityOf(f);
      if (!old) {
        const r = run('INSERT INTO recommendations (project_id, fingerprint, rule, category, priority, json, url, keyword, plan_kind, plan_item, first_found, last_found) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, f.fp, f.rule, f.category, priority, JSON.stringify(f), f.url, f.keyword, f.planKind, f.planItem, now, now);
        fresh.push({ id: Number(r.lastInsertRowid), f, back: false });
        continue;
      }
      const was = JSON.parse(old.json) as Stored;
      const next: Stored = was.own ? { ...f, own: was.own } : f;
      const same = JSON.stringify(was.evidence) === JSON.stringify(f.evidence);
      // work that was finished gets time to show in the data before the same finding counts again
      const finished = old.status === 'done' && f.scope !== 'plan' && (f.scope === 'crawl' ? lastCheck > (doneAt(old) ?? now) : daysBetween(iso(doneAt(old) ?? now), lastSearch || iso(now)) >= REOPEN_AFTER);
      if (old.status === 'cleared' || finished) {
        run(`UPDATE recommendations SET status = 'new', json = ?, ai = NULL, category = ?, priority = ?, last_found = ?, times_seen = times_seen + 1, cleared_at = NULL, opened_at = NULL, reason = '', decided_by = NULL WHERE id = ?`, JSON.stringify(next), was.own?.category ?? f.category, priority, now, old.id);
        fresh.push({ id: old.id, f, back: true });
      } else {
        // a decision stands; only the numbers behind it are kept current
        run('UPDATE recommendations SET json = ?, category = ?, priority = ?, url = ?, keyword = ?, plan_kind = ?, plan_item = ?, last_found = ?, times_seen = times_seen + 1, ai = CASE WHEN ? THEN ai ELSE NULL END WHERE id = ?', JSON.stringify(next), was.own?.category ?? f.category, priority, f.url, f.keyword, f.planKind, f.planItem, now, same ? 1 : 0, old.id);
        if (!same && (old.status === 'new' || old.status === 'approved')) changed.push({ id: old.id, f });
      }
    }
    for (const [fp, old] of had) {
      if (!['new', 'approved', 'snoozed'].includes(old.status) || present.has(fp)) continue;
      if (!scopes.has((JSON.parse(old.json) as Finding).scope)) continue;
      run(`UPDATE recommendations SET status = 'cleared', cleared_at = ? WHERE id = ?`, now, old.id);
      cleared++;
    }
  });
  verifyTasks(m, present, scopes, lastCheck);

  // ── Tell people ─────────────────────────────────────────────────────────────
  const groups = { traffic: ['site-drop'], keyword: ['rank-drop'], page: ['page-drop'], technical: [] as string[] };
  const stamp = String(now);
  for (const [type, rules] of Object.entries(groups) as [keyof typeof groups, string[]][]) {
    const hits = fresh.filter(({ f }) => (type === 'technical' ? f.category === 'critical' : rules.includes(f.rule) && (type !== 'page' || f.category === 'high')));
    const send = (title: string, body: string, link: string, key: string) => raise(m, { key: `${type}:${id}:${key}`, type, severity: type === 'technical' ? 'critical' : 'high', title, body, link });
    if (hits.length > 3) send(`${hits.length} ${type === 'technical' ? 'critical technical problems' : type === 'keyword' ? 'tracked keywords fell' : 'important pages lost clicks'}`, hits.slice(0, 5).map((h) => h.f.title).join('. '), viewLink('improvements', id), stamp);
    else for (const h of hits) send(h.f.title, h.f.description, viewLink('improvements', id, `&rec=${h.id}`), `${h.id}:${stamp}`);
  }
  const chances = fresh.filter(({ f }) => f.category === 'opportunity');
  if (chances.length) raise(m, { key: `opportunity:${id}:${stamp}`, type: 'opportunity', severity: 'info', title: chances.length === 1 ? chances[0].f.title : `${chances.length} new content opportunities`, body: chances.slice(0, 4).map((c) => c.f.title).join('. '), link: viewLink('improvements', id, '&tab=opportunity') });
  const toDecide = fresh.filter(({ f }) => !['positive', 'info'].includes(f.category)).length;
  if (toDecide) raise(m, { key: `approval:${id}:${stamp}`, type: 'approval', severity: 'info', title: `${toDecide} new ${toDecide === 1 ? 'suggestion waits' : 'suggestions wait'} for a decision`, body: 'Approve, assign or dismiss them in SEO improvements.', link: viewLink('improvements', id) });

  const plan = progress(id);
  const share = plan.share;
  if (share !== null && before && before.share !== null)
    for (const step of [0.25, 0.5, 0.75, 1]) if (before.share < step && share >= step) {
      raise(m, { key: `milestone:${id}:${plan.version ?? 0}:${step}`, type: 'milestone', severity: 'good', title: step === 1 ? 'The plan is finished' : `${step * 100}% of the plan is done`, body: plan.parts.filter((p) => p.total).map((p) => `${p.label}: ${p.done} of ${p.total}`).join('. '), link: viewLink('plan', id) });
      logEvent(id, { type: 'plan', tone: 'good', title: step === 1 ? 'The plan is finished' : `${step * 100}% of the plan is done` });
    }

  // ── Plain-language explanations, when a language model is connected ─────────
  let writer: Analysis['writer'] = null;
  let summary: string | null = null;
  if (writerReady()) {
    const ask = [...fresh, ...changed].filter(({ f }) => f.category !== 'positive').sort((a, b) => priorityOf(b.f) - priorityOf(a.f)).slice(0, WRITE_MAX);
    writer = { asked: ask.length, used: 0, refused: 0, error: null };
    try {
      const reply = await explain(ask);
      if (reply) {
        for (const [rec, w] of reply.byId) run('UPDATE recommendations SET ai = ? WHERE id = ? AND project_id = ?', JSON.stringify(w satisfies Written), rec, id);
        writer.used = reply.byId.size;
        writer.refused = reply.refused;
        summary = reply.summary;
      } else if (ask.length) writer.error = 'The answer was not in the expected form, so it was not used.';
    } catch (e) {
      writer.error = (e as Error).name === 'TimeoutError' ? 'The language model took too long.' : (e as Error).message;
    }
  }

  // the timeline names the strongest findings one by one and counts the rest
  const kindOf = (f: Finding) => (f.rule.startsWith('site-') || f.rule.startsWith('page-') ? 'traffic' : f.rule.startsWith('rank-') || f.rule === 'wrong-page' ? 'ranks' : f.category === 'opportunity' ? 'opportunity' : 'recommendation');
  const shown = [...fresh].sort((a, b) => priorityOf(b.f) - priorityOf(a.f)).slice(0, 8);
  for (const { id: rec, f, back } of shown.reverse()) logEvent(id, { type: kindOf(f), tone: f.category === 'positive' ? 'good' : f.category === 'critical' || f.category === 'high' ? 'bad' : 'info', title: `${back ? 'Found again' : 'Found'}: ${f.title}`, detail: f.description, url: f.url, keyword: f.keyword, recId: rec });
  if (fresh.length > shown.length) logEvent(id, { type: 'recommendation', title: `${fresh.length - shown.length} more suggestions were added`, detail: 'They are listed in SEO improvements.' });
  if (cleared) logEvent(id, { type: 'recommendation', tone: 'good', title: `${cleared} ${cleared === 1 ? 'suggestion is' : 'suggestions are'} no longer needed`, detail: 'The data does not show them any more.' });
  store.putResults(id, { 'monitor-analysis': { signature: signature(m), at: now, share, summary: summary ?? (fresh.length ? null : (before?.summary ?? null)), writer } satisfies Analysis });
  return { detail: `${fresh.length} new, ${changed.length} updated, ${cleared} no longer found${writer?.error ? `. Language model: ${writer.error}` : ''}` };
}

const doneAt = (rec: Row): number | null => (rec.task_id ? (one('SELECT completed_at FROM tasks WHERE id = ?', rec.task_id)?.completed_at ?? null) : null);

/** Finished work is looked at again. What nobody could test stays open instead of being called solved. */
function verifyTasks(m: Monitored, present: Set<string>, scopes: Set<Scope>, lastCheck: number) {
  const id = m.project.id;
  const rows = all(`SELECT t.*, r.fingerprint, r.json AS rec, r.id AS rec_id FROM tasks t JOIN recommendations r ON r.task_id = t.id WHERE t.project_id = ? AND t.status = 'completed' AND t.verified IS NULL`, id);
  if (!rows.length) return;
  const plan = new Map(planRows(id).map((p) => [p.id, p]));
  const built = store.getResult<Built>(id, 'monitor-built');
  const merges = new Set((store.getResult<MergeSuggestion[]>(id, 'merges') ?? []).filter((g) => g.action === 'merge').map((g) => g.id));
  for (const t of rows) {
    const f = JSON.parse(t.rec) as Finding;
    const looked = lastCheck > t.completed_at;
    let ok: boolean | null = null;
    if (f.scope === 'crawl' && looked && scopes.has('crawl')) ok = !present.has(t.fingerprint);
    else if (f.rule === 'planned-page' && looked) ok = plan.get(f.planItem ?? '')?.steps.live ?? null;
    else if (f.rule === 'add-links' && looked && built) ok = (f.planItem ?? '').split(',').every((l) => built.links.includes(l));
    else if (f.rule === 'combine' && looked && built && merges.has(f.planItem ?? '')) ok = built.merges.includes(f.planItem!);
    if (ok === null) continue;
    run('UPDATE tasks SET verified = ?, verified_at = ? WHERE id = ?', ok ? 'confirmed' : 'still', Date.now(), t.id);
    logEvent(id, { type: 'task', tone: ok ? 'good' : 'bad', title: ok ? `Confirmed on the site: ${t.title}` : `Still found after the task: ${t.title}`, detail: ok ? '' : 'The last site check does not show the change yet.', taskId: t.id, recId: t.rec_id });
  }
}

// ── Health ────────────────────────────────────────────────────────────────────
export interface Health {
  state: 'good' | 'look' | 'attention' | 'none';
  score: number | null;
  /** Every point that was taken off, and why. */
  lost: { label: string; points: number }[];
  /** What could not be judged. */
  missing: string[];
}
export const HEALTH_RULES = [
  'Starts at 100. This is a MapRank number, not a score from Google.',
  'Each critical technical problem takes off 25 points, up to 50.',
  'Each high technical problem takes off 6 points, up to 24.',
  'Search clicks that fell past your limit take off 15 points, and 25 when they fell twice as far. Four weeks are compared with the four before.',
  'Data that did not arrive takes off 10 points.',
  'Each overdue task takes off 5 points, up to 15.',
  '80 and above is healthy, 55 to 79 needs a look, below 55 needs attention.',
];
export function health(m: Monitored): Health {
  const id = m.project.id;
  const search = sourceDays(id, 'search');
  const checked = one('SELECT at FROM site_checks WHERE project_id = ? AND usable = 1 ORDER BY id DESC LIMIT 1', id);
  const missing = [...(search ? [] : ['Search clicks, because Search Console has not sent data']), ...(checked ? [] : ['Technical problems, because the site has not been checked'])];
  if (!search && !checked) return { state: 'none', score: null, lost: [], missing };
  const lost: Health['lost'] = [];
  const take = (n: number, each: number, max: number, label: string) => n && lost.push({ label, points: Math.min(max, n * each) });
  const open = one(`SELECT COALESCE(SUM(severity = 'critical'), 0) c, COALESCE(SUM(severity = 'high'), 0) h FROM issues WHERE project_id = ? AND status = 'open'`, id)!;
  take(open.c, 25, 50, `${open.c} critical technical ${open.c === 1 ? 'problem' : 'problems'}`);
  take(open.h, 6, 24, `${open.h} high technical ${open.h === 1 ? 'problem' : 'problems'}`);
  if (search) {
    const p = periodFor('28', search.last);
    const now = totals(id, 'site', '', p.from, p.to);
    const was = totals(id, 'site', '', p.prevFrom, p.prevTo);
    const d = now && was && was.clicks >= m.config.minClicks ? pct(now.clicks, was.clicks) : null;
    if (d !== null && d <= -m.config.dropPct) lost.push({ label: `Search clicks ${move(d)} in four weeks`, points: d <= -2 * m.config.dropPct ? 25 : 15 });
    if (m.enabled && m.config.gscProperty && Date.now() - Date.parse(search.last) > 6 * DAY) lost.push({ label: `Newest search data is from ${nice(search.last)}`, points: 10 });
  }
  const late = overdue(id);
  take(late, 5, 15, `${late} overdue ${late === 1 ? 'task' : 'tasks'}`);
  const score = Math.max(0, 100 - lost.reduce((s, x) => s + x.points, 0));
  return { state: score >= 80 ? 'good' : score >= 55 ? 'look' : 'attention', score, lost, missing };
}
export const overdue = (id: string): number => one(`SELECT COUNT(*) n FROM tasks WHERE project_id = ? AND archived_at IS NULL AND due < ? AND status NOT IN ('completed', 'dismissed', 'needs_review')`, id, localDay())!.n;

/** The state of a project in a few sentences, made only from stored numbers. */
export function headline(m: Monitored, p: Period | null = searchPeriod(m.project.id, '28')): string[] {
  const id = m.project.id;
  const out: string[] = [];
  const days = sourceDays(id, 'search');
  const now: Totals | null = p && totals(id, 'site', '', p.from, p.to);
  const was: Totals | null = p && comparable(days, p) ? totals(id, 'site', '', p.prevFrom, p.prevTo) : null;
  if (!now) out.push(m.config.gscProperty ? 'Search Console data has not arrived yet, so clicks and positions are unknown.' : 'Search Console is not connected, so clicks and positions are unknown.');
  else {
    const d = was && pct(now.clicks, was.clicks);
    out.push(`The site got ${n0(now.clicks)} clicks from Google in this period${typeof d === 'number' ? `, ${Math.abs(d) < 3 ? 'about the same as' : `${Math.abs(Math.round(d))}% ${d > 0 ? 'more' : 'fewer'} than`} in the period before` : was ? '' : '. The period before is not stored in full, so there is no comparison'}.`);
  }
  const check = one('SELECT at, pages FROM site_checks WHERE project_id = ? AND usable = 1 ORDER BY id DESC LIMIT 1', id);
  if (check) {
    const o = one(`SELECT COUNT(*) n, COALESCE(SUM(severity = 'critical'), 0) c FROM issues WHERE project_id = ? AND status = 'open'`, id)!;
    out.push(o.n ? `The site check of ${nice(iso(check.at))} read ${n0(check.pages)} pages and has ${n0(o.n)} open technical problems${o.c ? `, ${o.c} of them critical` : ', none of them critical'}.` : `The site check of ${nice(iso(check.at))} read ${n0(check.pages)} pages and found no technical problems.`);
  }
  const top = one(`SELECT json, priority FROM recommendations WHERE project_id = ? AND status IN ('new', 'approved') AND category NOT IN ('positive', 'info') ORDER BY priority DESC LIMIT 1`, id);
  if (top) {
    const f = JSON.parse(top.json) as Stored;
    out.push(`The first thing to look at: ${f.own?.title ?? f.title}.`);
  }
  const late = overdue(id);
  if (late) out.push(`${late} ${late === 1 ? 'task is' : 'tasks are'} overdue.`);
  return out;
}
