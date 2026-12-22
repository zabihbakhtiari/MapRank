import { usersToNotify } from './auth.ts';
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
export function startAnalysis(projectId: string, recrawl: boolean): boolean {
  if (jobs.has(projectId)) return false;
  const project = store.getProject(projectId);
  if (!project) return false;

  const job: Job = { controller: new AbortController(), last: { step: 'start', label: 'Starting', pct: 0 }, listeners: new Set() };
  jobs.set(projectId, job);
  store.setStatus(projectId, 'running');

  const emit = (e: ProgressEvent) => {
    e.pct = Math.round(e.pct * 10) / 10;
    job.last = e;
    for (const fn of job.listeners) fn(e);
  };

  runPipeline(project, { recrawl, signal: job.controller.signal, emit })
    .then(({ cost }) => {
      store.markFinished(projectId, cost);
      emit({ step: 'done', label: 'Done', pct: 100, done: true });
      const c = store.getResult<Summary>(projectId, 'summary')?.counts;
      if (!c) return;
      const line = `The analysis of ${project.name} found ${c.pillars} pillars and ${c.topics} topics: ${c.gaps} to write, ${c.links} internal links to add and ${c.merges} pages or groups to combine.`;
      for (const u of usersToNotify()) void mail.analysisFinished(u.email, u.name, project, line);
    })
    .catch((err: Error) => {
      const cancelled = job.controller.signal.aborted;
      const message = cancelled ? 'Analysis cancelled.' : err.message || 'The analysis failed.';
      if (!cancelled) console.error(`[analysis ${projectId}]`, err);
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
