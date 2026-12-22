import type { User } from '../auth.ts';
import { actor } from '../context.ts';
import { store, tx } from '../db.ts';
import { raise, viewLink } from './alerts.ts';
import type { Analysis, Stored } from './analyse.ts';
import { addr, all, logEvent, monitored, one, run, sinceDay, sourceDays, type Monitored, type Row } from './core.ts';
import { isDay, iso, localDay, nice } from './dates.ts';
import { PHASES, finishPlanItem, type Phase } from './plan.ts';
import { CATEGORIES, type Category } from './rules.ts';
import type { Written } from './writer.ts';

export class WorkError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}
export const isAdmin = (u: User) => u.role === 'owner' || u.role === 'admin';
const adminOnly = (u: User, what: string) => {
  if (!isAdmin(u)) throw new WorkError(`Only an administrator can ${what}.`, 403);
};
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export const TASK_STATUS = {
  new: 'New', approved: 'Approved', assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', needs_review: 'Needs review', completed: 'Completed', dismissed: 'Dismissed',
} as const;
export type TaskStatus = keyof typeof TASK_STATUS;
export const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
const priorityFor = (c: Category): Priority => (c === 'critical' ? 'urgent' : c === 'high' ? 'high' : c === 'medium' || c === 'opportunity' ? 'medium' : 'low');

const names = () => new Map(all('SELECT id, name, photo FROM users').map((u) => [u.id as string, { id: u.id as string, name: u.name as string, photo: (u.photo as string) ?? null }]));

// ── Recommendations ───────────────────────────────────────────────────────────
export const REC_STATUS = {
  new: 'New', approved: 'Approved', task: 'In tasks', snoozed: 'Snoozed', dismissed: 'Dismissed', irrelevant: 'Not relevant', cleared: 'No longer found', done: 'Completed',
} as const;
export type RecStatus = keyof typeof REC_STATUS;

export function recView(r: Row) {
  const { own, ...f } = JSON.parse(r.json) as Stored;
  return {
    id: r.id as number, projectId: r.project_id as string, projectName: (r.project_name as string) ?? '', status: r.status as RecStatus,
    ...f, title: own?.title ?? f.title, description: own?.description ?? f.description, steps: own?.steps ?? f.steps, category: (own?.category ?? f.category) as Category, edited: Boolean(own),
    priority: r.priority as number, ai: r.ai ? (JSON.parse(r.ai) as Written) : null, taskId: r.task_id as number | null, snoozeUntil: r.snooze_until as string | null, reason: r.reason as string, decidedBy: r.decided_by as string | null,
    firstFound: r.first_found as number, lastFound: r.last_found as number, timesSeen: r.times_seen as number, clearedAt: r.cleared_at as number | null, unopened: r.opened_at === null && r.status === 'new',
  };
}
export const getRec = (id: unknown): Row => {
  const r = one('SELECT r.*, p.name AS project_name FROM recommendations r JOIN projects p ON p.id = r.project_id WHERE r.id = ?', Number(id));
  if (!r) throw new WorkError('Suggestion not found.', 404);
  return r;
};

export const REC_ACTIONS = ['approve', 'dismiss', 'irrelevant', 'snooze', 'reopen'] as const;
export type RecAction = (typeof REC_ACTIONS)[number];
const SAID: Record<RecAction, string> = { approve: 'Approved', dismiss: 'Dismissed', irrelevant: 'Marked as not relevant', snooze: 'Snoozed', reopen: 'Put back on the list' };

export function decide(user: User, ids: number[], action: RecAction, o: { reason?: unknown; until?: unknown }): number {
  adminOnly(user, 'decide on suggestions');
  const until = String(o.until ?? '');
  if (action === 'snooze' && (!isDay(until) || until <= localDay())) throw new WorkError('Choose a later date to be reminded.');
  const reason = text(o.reason, 500);
  let changed = 0;
  tx(() => {
    for (const id of ids) {
      const r = one('SELECT * FROM recommendations WHERE id = ?', id);
      // work already running is stopped in the task, not here
      if (!r || r.status === 'task') continue;
      const to: RecStatus = { approve: 'approved', dismiss: 'dismissed', irrelevant: 'irrelevant', snooze: 'snoozed', reopen: 'new' }[action] as RecStatus;
      if (r.status === to && action !== 'snooze') continue;
      run('UPDATE recommendations SET status = ?, reason = ?, snooze_until = ?, decided_by = ?, opened_at = COALESCE(opened_at, ?), cleared_at = NULL WHERE id = ?', to, reason, action === 'snooze' ? until : null, action === 'reopen' ? null : user.name, Date.now(), id);
      logEvent(r.project_id, { type: 'recommendation', title: `${SAID[action]}: ${recView(r).title}`, detail: action === 'snooze' ? `Until ${nice(until)}. ${reason}`.trim() : reason, recId: id });
      changed++;
    }
  });
  return changed;
}

export function editRec(user: User, id: number, b: Row) {
  adminOnly(user, 'edit a suggestion');
  const r = getRec(id);
  const now = JSON.parse(r.json) as Stored;
  const own = { ...now.own };
  if (b.title !== undefined) own.title = text(b.title, 200) || undefined;
  if (b.description !== undefined) own.description = text(b.description, 2000) || undefined;
  if (Array.isArray(b.steps)) own.steps = b.steps.map((s: unknown) => text(s, 400)).filter(Boolean).slice(0, 20);
  if (b.category !== undefined && b.category in CATEGORIES) own.category = b.category;
  // the measured facts stay as they were found
  run('UPDATE recommendations SET json = ?, category = ? WHERE id = ?', JSON.stringify({ ...now, own }), own.category ?? now.category, id);
  logEvent(r.project_id, { type: 'recommendation', title: `Edited: ${own.title ?? now.title}`, recId: id });
}

// ── Tasks ─────────────────────────────────────────────────────────────────────
const TASK = `SELECT t.*, p.name AS project_name, r.id AS rec_id, (SELECT COUNT(*) FROM task_items i WHERE i.task_id = t.id) AS items, (SELECT COUNT(*) FROM task_items i WHERE i.task_id = t.id AND i.done = 1) AS items_done
  FROM tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN recommendations r ON r.task_id = t.id AND r.id = (SELECT MIN(id) FROM recommendations WHERE task_id = t.id)`;
export const OPEN = `t.status NOT IN ('completed', 'dismissed')`;

export function getTask(id: unknown): Row {
  const t = one(`${TASK} WHERE t.id = ?`, Number(id));
  if (!t) throw new WorkError('Task not found.', 404);
  return t;
}
/** Marks that wait for this person: work given to them, and work an administrator has to look at. */
export const waitsFor = (t: Row, u: User) => t.archived_at === null && t.opened_at === null && ((t.assignee_id === u.id && ['assigned', 'in_progress'].includes(t.status)) || (isAdmin(u) && ['new', 'needs_review'].includes(t.status)));
export const taskView = (t: Row, u: User, people = names()) => ({
  id: t.id as number, projectId: t.project_id as string, projectName: t.project_name as string, title: t.title as string, phase: t.phase as Phase, priority: t.priority as Priority, status: t.status as TaskStatus,
  assignee: t.assignee_id ? (people.get(t.assignee_id) ?? null) : null, due: t.due as string | null, overdue: Boolean(t.due && t.due < localDay() && !['completed', 'dismissed', 'needs_review'].includes(t.status)),
  url: t.url as string | null, keyword: t.keyword as string | null, progress: t.status === 'completed' ? 100 : t.items ? Math.round((t.items_done / t.items) * 100) : (t.progress as number), items: t.items as number, itemsDone: t.items_done as number,
  recId: t.rec_id as number | null, verified: t.verified as 'confirmed' | 'still' | null, completedAt: t.completed_at as number | null, createdAt: t.created_at as number, updatedAt: t.updated_at as number, archivedAt: t.archived_at as number | null, unopened: waitsFor(t, u),
});
export function listTasks(where: string, args: unknown[], u: User) {
  const people = names();
  return all(`${TASK} ${where}`, ...(args as string[])).map((t) => taskView(t, u, people));
}

const note = (taskId: number, kind: string, body: string, file?: { name: string; type: string; data: Buffer }) =>
  run('INSERT INTO task_log (task_id, at, user_name, kind, body, file_name, file_type, file) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', taskId, Date.now(), actor().name, kind, body, file?.name ?? null, file?.type ?? null, file?.data ?? null);
const touch = (id: number) => run('UPDATE tasks SET updated_at = ? WHERE id = ?', Date.now(), id);

const phaseOf = (v: unknown, fallback: Phase): Phase => (v && String(v) in PHASES ? (v as Phase) : fallback);
const member = (id: unknown): string | null => {
  if (!id) return null;
  if (!one(`SELECT 1 FROM users WHERE id = ? AND active = 1 AND role <> 'viewer'`, String(id))) throw new WorkError('That person cannot work on tasks. Choose someone with the editor role or higher.');
  return String(id);
};
const dueDay = (v: unknown): string | null => {
  if (!v) return null;
  if (!isDay(v)) throw new WorkError('That is not a valid date.');
  return v;
};
function tellAssignee(m: Monitored, taskId: number, title: string, to: string) {
  if (to === actor().id) return;
  raise(m, { key: `assigned:${taskId}:${to}:${Date.now()}`, type: 'assigned', severity: 'info', title: `New task for you: ${title}`, body: `${actor().name} gave you this task.`, link: viewLink('tasks', m.project.id, `&task=${taskId}`), to: [to] });
}

export function createTask(user: User, b: Row): number {
  const rec = b.recId ? getRec(b.recId) : null;
  const projectId = rec ? (rec.project_id as string) : String(b.projectId ?? '');
  const project = store.getProject(projectId);
  if (!project) throw new WorkError('Project not found.', 404);
  const v = rec && recView(rec);
  if (rec) {
    if (rec.status === 'task') throw new WorkError('There is already a task for this suggestion.', 409);
    if (rec.status !== 'approved') adminOnly(user, 'turn a suggestion into a task before it is approved');
  }
  const title = text(b.title, 200) || v?.title || '';
  if (!title) throw new WorkError('Give the task a title.');
  const assignee = member(b.assigneeId);
  if (assignee && assignee !== user.id) adminOnly(user, 'give a task to someone else');
  const planKind = v?.planKind ?? (['topic', 'link', 'merge'].includes(b.planKind) ? String(b.planKind) : null);
  const planItem = v?.planItem ?? (planKind ? text(b.planItem, 4000) || null : null);
  const m = monitored(project);

  // one piece of plan work has one task, whichever way people get to it
  const twin = planItem ? one(`SELECT id, title FROM tasks t WHERE project_id = ? AND plan_kind = ? AND plan_item = ? AND archived_at IS NULL AND ${OPEN}`, projectId, planKind, planItem) : null;
  if (twin) {
    if (rec) return attach(user, Number(rec.id), twin.id);
    throw new WorkError(`This is already planned in the task “${twin.title}”.`, 409);
  }

  const approved = isAdmin(user) || rec?.status === 'approved';
  const status: TaskStatus = assignee && approved ? 'assigned' : approved ? 'approved' : 'new';
  const priority = (PRIORITIES as readonly string[]).includes(b.priority) ? b.priority : v ? priorityFor(v.category) : 'medium';
  const instructions = b.instructions !== undefined ? text(b.instructions, 8000) : v ? [v.description, v.expected && `Expected result: ${v.expected}`].filter(Boolean).join('\n\n') : '';
  const steps: string[] = Array.isArray(b.items) ? b.items.map((s: unknown) => text(s, 400)).filter(Boolean).slice(0, 50) : (v?.steps ?? []);
  const id = tx(() => {
    const now = Date.now();
    const id = Number(
      run(
        `INSERT INTO tasks (project_id, title, instructions, phase, priority, status, assignee_id, due, url, keyword, plan_kind, plan_item, created_by, created_at, updated_at, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        projectId, title, instructions, phaseOf(b.phase, v?.phase ?? 'improve'), priority, status, assignee, dueDay(b.due), text(b.url, 2000) || v?.url || null, text(b.keyword, 200) || v?.keyword || null, planKind, planItem, user.name, now, now, status === 'new' || (assignee && assignee !== user.id) ? null : now,
      ).lastInsertRowid,
    );
    for (const s of steps) run('INSERT INTO task_items (task_id, text) VALUES (?, ?)', id, s);
    note(id, 'created', rec ? 'Created from a suggestion' : 'Created by hand');
    if (assignee) note(id, 'assigned', `Assigned to ${names().get(assignee)?.name}`);
    if (rec) run(`UPDATE recommendations SET status = 'task', task_id = ?, decided_by = COALESCE(decided_by, ?), opened_at = COALESCE(opened_at, ?), snooze_until = NULL WHERE id = ?`, id, user.name, now, rec.id);
    return id;
  });
  logEvent(projectId, { type: 'task', title: `Task created: ${title}`, detail: assignee ? `Assigned to ${names().get(assignee)?.name}.` : '', taskId: id, recId: rec?.id ?? null });
  if (assignee) tellAssignee(m, id, title, assignee);
  if (status === 'new') raise(m, { key: `review:${id}:new`, type: 'review', severity: 'info', title: `New task to approve: ${title}`, body: `${user.name} suggested it.`, link: viewLink('tasks', projectId, `&task=${id}`) });
  return id;
}

/** Joins a recommendation to work that is already planned, instead of planning it twice. */
export function attach(user: User, recId: number, taskId: number): number {
  const rec = getRec(recId);
  const t = getTask(taskId);
  if (rec.status === 'task') throw new WorkError('There is already a task for this suggestion.', 409);
  if (rec.status !== 'approved') adminOnly(user, 'add a suggestion to a task before it is approved');
  if (t.project_id !== rec.project_id) throw new WorkError('The task belongs to another project.');
  if (['completed', 'dismissed'].includes(t.status) || t.archived_at) throw new WorkError('That task is closed. Reopen it first, or create a new one.');
  const v = recView(rec);
  tx(() => {
    run('INSERT INTO task_items (task_id, text) VALUES (?, ?)', taskId, v.title);
    note(taskId, 'attached', `Suggestion added: ${v.title}`);
    run(`UPDATE recommendations SET status = 'task', task_id = ?, decided_by = COALESCE(decided_by, ?), opened_at = COALESCE(opened_at, ?), snooze_until = NULL WHERE id = ?`, taskId, user.name, Date.now(), recId);
    touch(taskId);
  });
  logEvent(rec.project_id, { type: 'task', title: `Added to a task: ${v.title}`, detail: t.title, taskId, recId });
  return taskId;
}

const mayWork = (u: User, t: Row) => {
  if (u.role === 'viewer') throw new WorkError('Your role (viewer) cannot do this.', 403);
  if (!isAdmin(u) && t.assignee_id !== u.id) throw new WorkError(t.assignee_id ? 'This task belongs to someone else.' : 'Take the task first.', 403);
};

export const TASK_ACTIONS = ['approve', 'take', 'start', 'block', 'submit', 'accept', 'reject', 'dismiss', 'reopen'] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number];
const FROM: Record<TaskAction, TaskStatus[]> = {
  approve: ['new'], take: ['approved', 'assigned'], start: ['approved', 'assigned', 'blocked'], block: ['assigned', 'in_progress'], submit: ['assigned', 'in_progress', 'blocked'],
  accept: ['needs_review'], reject: ['needs_review'], dismiss: ['new', 'approved', 'assigned', 'in_progress', 'blocked', 'needs_review'], reopen: ['completed', 'dismissed'],
};

/** Moves a task one step. Returns true when the site should be checked again. */
export function moveTask(user: User, id: number, action: TaskAction, b: Row): { recheck: boolean; projectId: string } {
  const t = getTask(id);
  const said = text(b.note, 2000);
  if (!FROM[action].includes(t.status)) throw new WorkError(`This task is ${TASK_STATUS[t.status as TaskStatus].toLowerCase()}, so that step is not possible now.`, 409);
  if (t.archived_at) throw new WorkError('This task is archived. Restore it first.', 409);
  if (['approve', 'accept', 'reject', 'dismiss', 'reopen'].includes(action)) adminOnly(user, { approve: 'approve a task', accept: 'accept finished work', reject: 'send work back', dismiss: 'dismiss a task', reopen: 'reopen a task' }[action as 'approve']);
  else if (action === 'take') {
    if (t.assignee_id && t.assignee_id !== user.id) throw new WorkError('This task belongs to someone else.', 403);
    member(user.id);
  } else if (!(action === 'start' && !t.assignee_id)) mayWork(user, t);
  else member(user.id);

  const now = Date.now();
  const set = (cols: Row) => run(`UPDATE tasks SET ${Object.keys(cols).map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(cols), now, id);
  const m = monitored(store.getProject(t.project_id)!);
  const link = viewLink('tasks', t.project_id, `&task=${id}`);
  let recheck = false;
  if (action === 'block' && !said) throw new WorkError('Say what is in the way.');
  if (action === 'submit' && !said) throw new WorkError('Write down what was done, so it can be checked.');
  if (action === 'reject' && !said) throw new WorkError('Say what still has to change.');

  tx(() => {
    if (action === 'approve') set({ status: t.assignee_id ? 'assigned' : 'approved', opened_at: t.assignee_id && t.assignee_id !== user.id ? null : now });
    if (action === 'take') set({ status: 'assigned', assignee_id: user.id, opened_at: now });
    if (action === 'start') set({ status: 'in_progress', assignee_id: t.assignee_id ?? user.id, opened_at: now });
    if (action === 'block') set({ status: 'blocked' });
    if (action === 'submit') set({ status: 'needs_review', completion_note: said, submitted_by: user.name, opened_at: null });
    if (action === 'reject') set({ status: 'in_progress', reviewed_by: user.name, opened_at: null });
    if (action === 'accept') {
      set({ status: 'completed', progress: 100, reviewed_by: user.name, completed_at: now, verified: null, verified_at: null });
      run(`UPDATE recommendations SET status = 'done' WHERE task_id = ?`, id);
    }
    if (action === 'dismiss') {
      set({ status: 'dismissed' });
      run(`UPDATE recommendations SET status = 'dismissed', reason = ?, decided_by = ? WHERE task_id = ?`, said || 'The task was dismissed', user.name, id);
    }
    if (action === 'reopen') {
      set({ status: t.assignee_id ? 'in_progress' : 'approved', completed_at: null, verified: null, verified_at: null, progress: 0 });
      run(`UPDATE recommendations SET status = 'task', reason = '' WHERE task_id = ?`, id);
    }
    const own = action === 'accept' && t.submitted_by === user.name;
    note(id, action, said || (own ? 'Accepted their own work, as no one else reviewed it' : ''));
  });

  const label: Record<TaskAction, string> = { approve: 'Task approved', take: 'Task taken', start: 'Work started', block: 'Task blocked', submit: 'Task ready for review', accept: 'Task completed', reject: 'Work sent back', dismiss: 'Task dismissed', reopen: 'Task reopened' };
  logEvent(t.project_id, { type: 'task', tone: action === 'accept' ? 'good' : action === 'block' || action === 'reject' ? 'bad' : 'info', title: `${label[action]}: ${t.title}`, detail: said, taskId: id, url: t.url });
  if (action === 'submit') raise(m, { key: `review:${id}:${now}`, type: 'review', severity: 'info', title: `Ready for review: ${t.title}`, body: `${user.name} finished it. ${said}`.slice(0, 500), link });
  if (action === 'reject' && t.assignee_id && t.assignee_id !== user.id) raise(m, { key: `assigned:${id}:back:${now}`, type: 'assigned', severity: 'info', title: `Sent back to you: ${t.title}`, body: said, link, to: [t.assignee_id] });
  if (action === 'accept') {
    // outside the transaction above, because the plan writes its own
    finishPlanItem(t.project_id, t.plan_kind, t.plan_item, t.title);
    recheck = m.enabled && all('SELECT json FROM recommendations WHERE task_id = ?', id).some((r) => ['crawl', 'plan'].includes((JSON.parse(r.json) as Stored).scope));
  }
  if (action === 'reopen' && t.plan_kind && t.plan_item) store.setStates(t.project_id, t.plan_kind, String(t.plan_item).split(','), 'open', new Map());
  return { recheck, projectId: t.project_id };
}

export function editTask(user: User, id: number, b: Row) {
  const t = getTask(id);
  const mine = t.created_by === user.name && ['new', 'approved'].includes(t.status);
  const now = Date.now();
  const set: Row = {};
  if (b.progress !== undefined) {
    mayWork(user, t);
    set.progress = Math.max(0, Math.min(100, Math.round(Number(b.progress) || 0)));
  }
  const wanted = ['title', 'instructions', 'phase', 'priority', 'due', 'url', 'keyword'].filter((k) => b[k] !== undefined);
  if (wanted.length && !mine) adminOnly(user, 'change a task');
  if (b.title !== undefined) {
    set.title = text(b.title, 200);
    if (!set.title) throw new WorkError('Give the task a title.');
  }
  if (b.instructions !== undefined) set.instructions = text(b.instructions, 8000);
  if (b.phase !== undefined) set.phase = phaseOf(b.phase, t.phase);
  if (b.priority !== undefined && (PRIORITIES as readonly string[]).includes(b.priority)) set.priority = b.priority;
  if (b.due !== undefined) set.due = dueDay(b.due);
  if (b.url !== undefined) set.url = text(b.url, 2000) || null;
  if (b.keyword !== undefined) set.keyword = text(b.keyword, 200) || null;
  let to: string | null | undefined;
  if (b.assigneeId !== undefined && (b.assigneeId || null) !== t.assignee_id) {
    adminOnly(user, 'give a task to someone else');
    to = member(b.assigneeId);
    set.assignee_id = to;
    if (['approved', 'assigned', 'new'].includes(t.status)) set.status = to ? 'assigned' : 'approved';
    set.opened_at = to && to !== user.id ? null : now;
  }
  const changed = Object.keys(set).filter((k) => set[k] !== t[k]);
  if (!changed.length) return;
  tx(() => {
    run(`UPDATE tasks SET ${Object.keys(set).map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(set), now, id);
    if (to !== undefined) note(id, 'assigned', to ? `Assigned to ${names().get(to)?.name}` : 'No one is assigned any more');
    const other = changed.filter((k) => !['assignee_id', 'status', 'opened_at', 'progress'].includes(k));
    if (other.length) note(id, 'edited', other.map((k) => (k === 'due' ? `Due ${set.due ?? 'date removed'}` : k === 'priority' ? `Priority ${set.priority}` : `Changed the ${k}`)).join(', '));
    if (changed.includes('progress')) note(id, 'progress', `${set.progress}%`);
  });
  if (to !== undefined) logEvent(t.project_id, { type: 'task', title: to ? `Assigned to ${names().get(to)?.name}: ${set.title ?? t.title}` : `Unassigned: ${t.title}`, taskId: id });
  if (to) tellAssignee(monitored(store.getProject(t.project_id)!), id, set.title ?? t.title, to);
}

export function setItem(user: User, taskId: number, b: Row) {
  const t = getTask(taskId);
  mayWork(user, t);
  if (b.add) run('INSERT INTO task_items (task_id, text) VALUES (?, ?)', taskId, text(b.add, 400));
  else if (b.remove) run('DELETE FROM task_items WHERE id = ? AND task_id = ?', Number(b.remove), taskId);
  else if (b.id) run('UPDATE task_items SET done = ?, text = COALESCE(?, text) WHERE id = ? AND task_id = ?', b.done ? 1 : 0, b.text ? text(b.text, 400) : null, Number(b.id), taskId);
  touch(taskId);
}

const FILES: Record<string, { type: string; starts?: number[] }> = {
  png: { type: 'image/png', starts: [0x89, 0x50, 0x4e, 0x47] },
  jpg: { type: 'image/jpeg', starts: [0xff, 0xd8, 0xff] },
  jpeg: { type: 'image/jpeg', starts: [0xff, 0xd8, 0xff] },
  webp: { type: 'image/webp', starts: [0x52, 0x49, 0x46, 0x46] },
  pdf: { type: 'application/pdf', starts: [0x25, 0x50, 0x44, 0x46] },
  csv: { type: 'text/csv; charset=utf-8' },
  txt: { type: 'text/plain; charset=utf-8' },
};
export const FILE_MAX = 4_000_000;
export function comment(user: User, taskId: number, b: Row) {
  getTask(taskId);
  if (user.role === 'viewer') throw new WorkError('Your role (viewer) cannot do this.', 403);
  const body = text(b.body, 4000);
  if (!b.file) {
    if (!body) throw new WorkError('Write something first.');
    note(taskId, 'comment', body);
  } else {
    const name = text(b.file.name, 120).replace(/[^\w. ()-]+/g, '_');
    const kind = FILES[name.split('.').pop()!.toLowerCase()];
    if (!kind) throw new WorkError('Use a PNG, JPG, WebP, PDF, CSV or TXT file.');
    const data = Buffer.from(String(b.file.data ?? ''), 'base64');
    if (!data.length || data.length > FILE_MAX) throw new WorkError('The file must be smaller than 4 MB.');
    if (kind.starts && !kind.starts.every((x, i) => data[i] === x)) throw new WorkError('The file does not match its name.');
    note(taskId, 'evidence', body, { name, type: kind.type, data });
  }
  touch(taskId);
}
export const fileOf = (taskId: number, logId: number) => one('SELECT file_name, file_type, file FROM task_log WHERE id = ? AND task_id = ? AND file IS NOT NULL', logId, taskId);

/** Clicks before and after the work was finished. This is kept apart from whether the work is done. */
function results(t: Row) {
  if (!t.completed_at) return null;
  const day = iso(t.completed_at);
  const kind = t.url ? 'page' : t.keyword ? 'query' : null;
  if (!kind || !sourceDays(t.project_id, 'search-detail')) return { state: 'no-data' as const };
  const s = sinceDay(t.project_id, kind, t.url ?? t.keyword, day);
  if (!s || s.days < 7) return { state: 'wait' as const, day, days: s?.days ?? 0 };
  return { state: 'ready' as const, day, days: s.days, before: s.before, after: s.after, of: kind };
}

export function taskDetail(user: User, id: number) {
  const t = getTask(id);
  const recs = all('SELECT r.*, p.name AS project_name FROM recommendations r JOIN projects p ON p.id = r.project_id WHERE r.task_id = ?', id).map(recView);
  const ran = store.getResult<Analysis>(t.project_id, 'monitor-analysis')?.at ?? 0;
  return {
    ...taskView(t, user), instructions: t.instructions as string, completionNote: t.completion_note as string, submittedBy: t.submitted_by as string | null, reviewedBy: t.reviewed_by as string | null, createdBy: t.created_by as string, verifiedAt: t.verified_at as number | null,
    planKind: t.plan_kind as string | null, planItem: t.plan_item as string | null, recs,
    /** True when the last analysis no longer finds what this task is about. */
    gone: recs.length > 0 && t.status !== 'completed' && recs.every((r) => r.scope !== 'plan' && r.lastFound < ran),
    checklist: all('SELECT id, text, done FROM task_items WHERE task_id = ? ORDER BY id', id).map((i) => ({ id: i.id as number, text: i.text as string, done: i.done === 1 })),
    log: all('SELECT id, at, user_name, kind, body, file_name, LENGTH(file) AS size FROM task_log WHERE task_id = ? ORDER BY id DESC', id).map((l) => ({ id: l.id as number, at: l.at as number, user: l.user_name as string, kind: l.kind as string, body: l.body as string, file: l.file_name ? { name: l.file_name as string, size: l.size as number } : null })),
    results: results(t),
    can: { decide: isAdmin(user), work: isAdmin(user) || (user.role !== 'viewer' && t.assignee_id === user.id), take: user.role !== 'viewer' && !t.assignee_id, comment: user.role !== 'viewer' },
  };
}

export function bulkTasks(user: User, ids: number[], action: string): number {
  adminOnly(user, 'archive or delete tasks');
  let n = 0;
  tx(() => {
    for (const id of ids) {
      if (action === 'delete') {
        // the finding goes back to the list, so deleting a task never hides a problem
        run(`UPDATE recommendations SET status = 'approved', task_id = NULL WHERE task_id = ? AND status = 'task'`, id);
        n += Number(run('DELETE FROM tasks WHERE id = ?', id).changes);
      } else n += Number(run('UPDATE tasks SET archived_at = ? WHERE id = ?', action === 'archive' ? Date.now() : null, id).changes);
    }
  });
  return n;
}
export const taskBadge = (u: User): number =>
  one(
    `SELECT COUNT(*) n FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.archived_at IS NULL AND t.archived_at IS NULL AND t.opened_at IS NULL AND ((t.assignee_id = ? AND t.status IN ('assigned', 'in_progress'))${isAdmin(u) ? ` OR t.status IN ('new', 'needs_review')` : ''})`,
    u.id,
  )!.n;
/** Same page, other spelling. */
export const tasksFor = (projectId: string, url: string, u: User) => listTasks('WHERE t.project_id = ? AND t.url IS NOT NULL AND t.archived_at IS NULL', [projectId], u).filter((t) => addr(t.url!) === addr(url));
