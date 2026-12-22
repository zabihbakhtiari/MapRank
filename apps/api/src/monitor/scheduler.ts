import { runAs } from '../context.ts';
import { store } from '../db.ts';
import { isRunning } from '../jobs.ts';
import { overdueAlerts, raise, sendDigests, viewLink } from './alerts.ts';
import { analyse } from './analyse.ts';
import { collectRanks, collectSearch, collectTraffic, collectVitals, type JobResult } from './collect.ts';
import { DAILY_HOUR, EVERY_DAYS, JobError, all, byId, logEvent, monitored, one, putSetting, run, setting, type Every, type Monitored, type Row } from './core.ts';
import { DAY, localDay } from './dates.ts';
import { createReport, dueReports, type ReportType } from './reports.ts';
import { checkSite } from './sitecheck.ts';

export const JOBS = {
  search: 'Search Console', traffic: 'Google Analytics', vitals: 'Speed for real visitors', site: 'Site check', ranks: 'Rank checks', analyse: 'Analysis', report: 'Report',
} as const;
export type JobKind = keyof typeof JOBS;
export const isJob = (k: unknown): k is JobKind => typeof k === 'string' && k in JOBS;

const TICK = Number(process.env.MONITOR_TICK_MS ?? 20_000);
const RETRY = (process.env.MONITOR_RETRY_MS ? [1, 1, 1].map((n) => n * Number(process.env.MONITOR_RETRY_MS)) : [60_000, 10 * 60_000, 60 * 60_000]) as number[];
const AT_ONCE = 2;
/** The clock is nobody: what it does must not be written down as the work of whoever was signed in. */
const asSystem = <T,>(fn: () => T): T => runAs({ id: null, name: 'System', ip: '' }, fn);

const add = (projectId: string, kind: JobKind, key: string, at = Date.now()) =>
  Number(run('INSERT OR IGNORE INTO monitor_jobs (project_id, kind, run_key, next_at, created_at) VALUES (?, ?, ?, ?, ?)', projectId, kind, key, at, Date.now()).changes) > 0;
export const active = (projectId: string, kind?: string) => all(`SELECT * FROM monitor_jobs WHERE project_id = ? AND status IN ('queued', 'running', 'waiting') ${kind ? 'AND kind = ?' : ''} ORDER BY id`, ...(kind ? [projectId, kind] : [projectId]));

/** Runs that a person asked for. A kind that is already on its way is not started twice. */
export function ask(m: Monitored, kinds: JobKind[]): { started: JobKind[]; already: JobKind[] } {
  const key = `asked:${Date.now()}`;
  const started: JobKind[] = [];
  const already: JobKind[] = [];
  for (const k of kinds) {
    if (active(m.project.id, k).length) already.push(k);
    else if (add(m.project.id, k, key)) started.push(k);
  }
  poke();
  return { started, already };
}

/** The runs of one day. Asking again changes nothing, because each run has its own key. */
function planDay(m: Monitored, day: string) {
  const id = m.project.id;
  const c = m.config;
  if (c.gscProperty) add(id, 'search', day);
  if (c.ga4Property) add(id, 'traffic', day);
  const due = (kind: JobKind, every: Every) => {
    if (every === 'off') return false;
    const last = one(`SELECT MAX(created_at) t FROM monitor_jobs WHERE project_id = ? AND kind = ? AND status IN ('done', 'queued', 'running', 'waiting')`, id, kind)?.t;
    // half a day of slack, so a run that started late does not push the next one to another day
    return !last || Date.now() - last >= (EVERY_DAYS[every] - 0.5) * DAY;
  };
  if (m.site) {
    add(id, 'vitals', day);
    if (due('site', c.crawl)) add(id, 'site', day);
    if (due('ranks', c.rank) && one('SELECT 1 FROM tracked_keywords WHERE project_id = ? AND archived_at IS NULL', id)) add(id, 'ranks', day);
  }
  add(id, 'analyse', day);
  for (const r of dueReports(id)) add(id, 'report', r.key);
}

const running = new Map<number, { projectId: string; stop: AbortController }>();
export function stopJobs(projectId: string, why: string) {
  run(`UPDATE monitor_jobs SET status = 'skipped', detail = ?, finished_at = ?, state = NULL WHERE project_id = ? AND status IN ('queued', 'waiting')`, why, Date.now(), projectId);
  for (const r of running.values()) if (r.projectId === projectId) r.stop.abort();
}

const work: Record<JobKind, (m: Monitored, job: Row, stop: AbortSignal) => Promise<JobResult & { wait?: number }>> = {
  search: collectSearch, traffic: collectTraffic, vitals: collectVitals,
  site: (m, _job, stop) => checkSite(m, stop),
  ranks: (m, job) => collectRanks(m, job.state ? JSON.parse(job.state) : null, (state, cost) => run('UPDATE monitor_jobs SET state = ?, cost = cost + ? WHERE id = ?', state && JSON.stringify(state), cost, job.id)),
  analyse: (m) => analyse(m),
  report: async (m, job) => {
    createReport(m, String(job.run_key).split(':')[0] as ReportType);
    return { detail: 'Report saved' };
  },
};

async function runJob(job: Row, m: Monitored) {
  const id = m.project.id;
  const stop = new AbortController();
  running.set(job.id, { projectId: id, stop });
  run(`UPDATE monitor_jobs SET status = 'running', started_at = COALESCE(started_at, ?), attempts = attempts + ? WHERE id = ?`, Date.now(), job.status === 'waiting' ? 0 : 1, job.id);
  const end = (status: string, detail: string, error: string | null = null) => run('UPDATE monitor_jobs SET status = ?, detail = ?, error = ?, finished_at = ? WHERE id = ?', status, detail.slice(0, 500), error, Date.now(), job.id);
  try {
    const r = await work[job.kind as JobKind](m, job, stop.signal);
    if (stop.signal.aborted) return end('skipped', 'Stopped');
    if (r.wait) return void run(`UPDATE monitor_jobs SET status = 'waiting', detail = ?, next_at = ? WHERE id = ?`, r.detail, Date.now() + r.wait, job.id);
    end(r.skipped ? 'skipped' : 'done', r.detail);
    if (!r.skipped && (job.kind === 'search' || job.kind === 'traffic')) logEvent(id, { type: 'data', title: r.detail, detail: JOBS[job.kind as JobKind] });
    // data that came late, after a retry or from the rank queue, is looked at again
    if (!r.skipped && !['analyse', 'report'].includes(job.kind) && !active(id, 'analyse').length) add(id, 'analyse', `after:${job.id}`);
  } catch (e) {
    if (stop.signal.aborted) return end('skipped', 'Stopped');
    if (!byId(id)) return;
    const known = e instanceof JobError;
    const message = known ? e.message : `Something went wrong: ${(e as Error).message}`;
    if (!known) console.error(`[monitor ${job.kind} ${id}]`, e);
    const wait = (known ? e.retry : /fetch failed|timeout|aborted/i.test((e as Error).message)) ? RETRY[job.attempts] : undefined;
    if (wait !== undefined) return void run(`UPDATE monitor_jobs SET status = 'queued', next_at = ?, detail = ?, error = ? WHERE id = ?`, Date.now() + wait, 'Trying again soon', message, job.id);
    end('failed', '', message);
    logEvent(id, { type: 'failed', tone: 'bad', title: `${JOBS[job.kind as JobKind]} failed`, detail: message });
    // one alert for a row of failures, not one a day
    const good = one(`SELECT MAX(id) n FROM monitor_jobs WHERE project_id = ? AND kind = ? AND status = 'done'`, id, job.kind)?.n ?? 0;
    raise(m, { key: `failed:${id}:${job.kind}:${good}`, type: 'failed', severity: 'high', title: `${JOBS[job.kind as JobKind]} could not be updated for ${m.project.name}`, body: message, link: viewLink('settings', id) });
  } finally {
    running.delete(job.id);
    poke();
  }
}

let cleaned = '';
let mailAt = 0;
function tick() {
  const day = localDay();
  const live = new Map(store.listProjects().filter((p) => p.archivedAt === null).map((p) => [p.id, monitored(p)]));
  if (new Date().getHours() >= DAILY_HOUR()) {
    for (const m of live.values()) if (m.enabled) planDay(m, day);
    if (setting('monitor.digest', '') !== day && Date.now() > mailAt && !all(`SELECT 1 FROM monitor_jobs WHERE status IN ('queued', 'running') AND run_key = ? LIMIT 1`, day).length) {
      mailAt = Date.now() + 3_600_000;
      void sendDigests().then((r) => {
        // email that is switched on later in the day still goes out today
        if (!r) mailAt = 0;
        else if (!r.failed) putSetting('monitor.digest', day);
      });
    }
  }
  for (const m of live.values()) overdueAlerts(m);
  if (cleaned !== day) {
    cleaned = day;
    run(`DELETE FROM monitor_jobs WHERE finished_at < ? AND status IN ('done', 'skipped', 'failed')`, Date.now() - 180 * DAY);
  }

  for (const job of all(`SELECT * FROM monitor_jobs WHERE status IN ('queued', 'waiting') AND next_at <= ? ORDER BY next_at, id`, Date.now())) {
    if (running.size >= AT_ONCE) break;
    const m = live.get(job.project_id);
    if (!m || !m.enabled) {
      run(`UPDATE monitor_jobs SET status = 'skipped', detail = 'Monitoring is off', finished_at = ?, state = NULL WHERE id = ?`, Date.now(), job.id);
      continue;
    }
    if ([...running.values()].some((r) => r.projectId === job.project_id) || isRunning(job.project_id)) continue;
    // the analysis waits for today's data, and reports wait for the analysis; a run that is being retried later holds nobody up
    const first = job.kind === 'analyse' ? ['search', 'traffic', 'vitals', 'site'] : job.kind === 'report' ? ['search', 'traffic', 'vitals', 'site', 'analyse'] : [];
    if (first.length && active(job.project_id).some((j) => first.includes(j.kind) && j.status === 'queued' && j.attempts === 0)) continue;
    void runJob(job, m);
  }
}

let soon: NodeJS.Timeout | null = null;
const guarded = () => {
  try {
    asSystem(tick);
  } catch (e) {
    console.error('[monitor]', e);
  }
};
/** Looks at the queue right away instead of at the next tick. */
export function poke() {
  soon ??= setTimeout(() => {
    soon = null;
    guarded();
  }, 30);
}
export function startClock() {
  setInterval(guarded, TICK).unref();
  poke();
}
export const jobView = (j: Row) => ({ id: j.id as number, projectId: j.project_id as string, projectName: (j.project_name as string) ?? '', kind: j.kind as JobKind, label: JOBS[j.kind as JobKind] ?? j.kind, status: j.status as string, attempts: j.attempts as number, at: (j.started_at ?? j.created_at) as number, finishedAt: j.finished_at as number | null, detail: j.detail as string, error: j.error as string | null, cost: j.cost as number, asked: String(j.run_key).startsWith('asked') });
