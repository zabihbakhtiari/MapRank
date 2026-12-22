import { usersToNotify } from './auth.ts';
import { estimateFor } from './config.ts';
import { store } from './db.ts';
import { runPipeline } from './engine/pipeline.ts';
import { mail } from './mail.ts';
import type { ProgressEvent, Summary } from './types.ts';

interface Job {
  controller: AbortController;
  last: ProgressEvent;
  listeners: Set<(e: ProgressEvent) => void>;
}

const jobs = new Map<string, Job>();

export function isRunning(projectId: string): boolean {
  return jobs.has(projectId);
}

export function lastEvent(projectId: string): ProgressEvent | null {
  return jobs.get(projectId)?.last ?? null;
}

export function subscribe(projectId: string, fn: (e: ProgressEvent) => void): () => void {
  const job = jobs.get(projectId);
  if (!job) return () => {};
  job.listeners.add(fn);
  return () => job.listeners.delete(fn);
}

export function cancel(projectId: string): boolean {
  const job = jobs.get(projectId);
  if (!job) return false;
  job.controller.abort();
  return true;
}

/** Starts an analysis in the background. One run per project at a time. */
export function startAnalysis(projectId: string, recrawl: boolean, reuse = false): boolean {
  if (jobs.has(projectId)) return false;
  const project = store.getProject(projectId);
  if (!project) return false;

  const started = Date.now();
  const job: Job = { controller: new AbortController(), last: { step: 'start', label: 'Starting', pct: 0 }, listeners: new Set() };
  jobs.set(projectId, job);
  store.setStatus(projectId, 'running');
  const { settings } = project;
  const run = store.startRun(projectId, {
    crawl: recrawl, reuse, budget: settings.budget, pages: settings.maxPages, keywords: settings.keywordLimit ?? null, competitors: settings.competitorLimit ?? 0, serpChecks: settings.serpChecks ?? 0,
    places: (settings.areas ?? []).map((a) => a.name), geoMode: settings.geoMode ?? null, estimate: reuse ? 0 : estimateFor(settings, project.mode),
  });

  const emit = (e: ProgressEvent) => {
    e.pct = Math.round(e.pct * 10) / 10;
    job.last = e;
    for (const fn of job.listeners) fn(e);
  };

  runPipeline(project, { recrawl, reuse, signal: job.controller.signal, emit })
    .then(({ cost, got, parts }) => {
      store.markFinished(projectId, cost);
      store.endRun(run, { status: Object.values(parts).includes('failed') ? 'partly' : 'done', cost, got, parts, error: null });
      emit({ step: 'done', label: 'Done', pct: 100, done: true, parts });
      const c = store.getResult<Summary>(projectId, 'summary')?.counts;
      if (!c) return;
      const line = `The analysis of ${project.name} found ${c.pillars} pillars and ${c.topics} topics: ${c.gaps} to write, ${c.links} internal links to add and ${c.merges} pages or groups to combine.`;
      for (const u of usersToNotify()) void mail.analysisFinished(u.email, u.name, project, line);
    })
    .catch((err: Error) => {
      const cancelled = job.controller.signal.aborted;
      const message = cancelled ? 'Analysis cancelled.' : err.message || 'The analysis failed.';
      if (!cancelled) console.error(`[analysis ${projectId}]`, err);
      const parts = { ...job.last.parts };
      for (const k of Object.keys(parts)) if (parts[k] === 'running') parts[k] = cancelled ? 'skipped' : 'failed';
      // keywords that were bought before the stop are saved and paid for, so the history says so
      const spent = store.getResult<{ at: number; cost: number }>(projectId, 'research');
      const cost = !reuse && spent && spent.at >= started ? spent.cost : 0;
      if (cost > 0) store.addCost(projectId, cost);
      store.endRun(run, { status: cancelled ? 'cancelled' : 'failed', cost, got: null, parts, error: cancelled ? null : message });
      // a cancelled run leaves earlier results in place, so the project stays usable
      const hadResults = store.getResult(projectId, 'summary') !== null;
      store.setStatus(projectId, cancelled && hadResults ? 'done' : 'error', cancelled && hadResults ? null : message);
      emit({ step: 'error', label: message, pct: 100, done: true, error: message });
    })
    .finally(() => {
      jobs.delete(projectId);
    });
  return true;
}
