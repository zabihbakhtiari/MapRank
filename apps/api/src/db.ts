import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { DATA_DIR } from './config.ts';
import { actor } from './context.ts';
import type { ItemKind, ItemState, PageRecord, Project, ProjectSettings } from './types.ts';

export const db = new DatabaseSync(join(DATA_DIR, 'maprank.db'));

db.exec(`
PRAGMA busy_timeout = 4000;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  seed TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  settings TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  error TEXT,
  cost REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  analyzed_at INTEGER,
  results_opened_at INTEGER
);

CREATE TABLE IF NOT EXISTS results (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (project_id, kind)
);

CREATE TABLE IF NOT EXISTS pages (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (project_id, url)
);

CREATE TABLE IF NOT EXISTS item_state (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, kind, item_id)
);

CREATE TABLE IF NOT EXISTS embeddings (
  key TEXT PRIMARY KEY,
  vec BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
  password_hash TEXT,
  photo TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  notify INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER
);

-- only hashes are stored, so a copy of the database cannot be used to sign in
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT NOT NULL,
  device TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reset', 'invite')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS signins (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  user_id TEXT,
  ok INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ip TEXT NOT NULL,
  location TEXT NOT NULL,
  device TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS signins_recent ON signins(at);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  user_id TEXT,
  user_name TEXT NOT NULL,
  ip TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  project_id TEXT,
  label TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS activity_at ON activity(at);

-- node_title is kept so a note still says what it was about when a new analysis drops the topic
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  node_id TEXT,
  node_title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  user_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_project ON notes(project_id, node_id);

-- every tool result is kept, so opening it again costs nothing
CREATE TABLE IF NOT EXISTS tool_runs (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  tool TEXT NOT NULL,
  query TEXT NOT NULL,
  summary TEXT NOT NULL,
  cost REAL NOT NULL,
  json TEXT NOT NULL,
  user_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tool_runs_project ON tool_runs(project_id, tool);

-- one line for every analysis: what was asked for, what came back and what it cost
CREATE TABLE IF NOT EXISTS analysis_runs (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL,
  user_name TEXT NOT NULL,
  cost REAL NOT NULL DEFAULT 0,
  asked TEXT NOT NULL,
  got TEXT,
  parts TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS analysis_runs_project ON analysis_runs(project_id);

-- what people decided about a topic. The topic id comes from its main keyword, so a decision survives a new analysis.
CREATE TABLE IF NOT EXISTS decisions (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  title TEXT NOT NULL,
  action TEXT NOT NULL,
  data TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  user_name TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (project_id, node_id)
);
`);

export const hasColumn = (table: string, column: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
if (!hasColumn('projects', 'archived_at')) db.exec('ALTER TABLE projects ADD COLUMN archived_at INTEGER');

// ── Activity log ──────────────────────────────────────────────────────────────
// Written by triggers, so no code path can change a record without leaving a line.
// Readable names for bulk item changes, set by setStates just before it writes.
let itemLabels = new Map<string, string>();
db.function('app_user_id', () => actor().id);
db.function('app_user_name', () => actor().name);
db.function('app_ip', () => actor().ip);
db.function('app_now', () => Date.now());
db.function('app_label', (id) => itemLabels.get(String(id)) ?? String(id));

export const LOG = 'INSERT INTO activity (at, user_id, user_name, ip, action, entity, entity_id, project_id, label, detail) SELECT app_now(), app_user_id(), app_user_name(), app_ip()';
export const trigger = (name: string, on: string, body: string) => db.exec(`DROP TRIGGER IF EXISTS ${name}; CREATE TRIGGER ${name} ${on} BEGIN ${body}; END;`);

trigger('log_project_add', 'AFTER INSERT ON projects', `${LOG}, 'created', 'project', new.id, new.id, new.name, NULL`);
trigger('log_project_del', 'AFTER DELETE ON projects', `${LOG}, 'deleted', 'project', old.id, old.id, old.name, NULL`);
trigger(
  'log_project_edit',
  'AFTER UPDATE OF name, description, seed, settings ON projects WHEN old.name IS NOT new.name OR old.description IS NOT new.description OR old.seed IS NOT new.seed OR old.settings IS NOT new.settings',
  `${LOG}, 'edited', 'project', new.id, new.id, new.name, CASE WHEN old.name IS NOT new.name THEN 'Renamed from ' || old.name ELSE 'Settings changed' END`,
);
trigger(
  'log_project_archive',
  'AFTER UPDATE OF archived_at ON projects WHEN (old.archived_at IS NULL) <> (new.archived_at IS NULL)',
  `${LOG}, CASE WHEN new.archived_at IS NULL THEN 'restored' ELSE 'archived' END, 'project', new.id, new.id, new.name, NULL`,
);
trigger(
  'log_project_run',
  'AFTER UPDATE OF status ON projects WHEN old.status IS NOT new.status',
  `${LOG}, CASE new.status WHEN 'running' THEN 'started analysis' WHEN 'done' THEN 'finished analysis' ELSE 'analysis stopped' END, 'project', new.id, new.id, new.name, new.error`,
);
// keywords and competitors are not work to tick off, so they get words of their own
const MARKED = `CASE new.kind WHEN 'keyword' THEN CASE new.state WHEN 'done' THEN 'put back' WHEN 'open' THEN 'undid a choice about' ELSE 'left out' END WHEN 'rival' THEN CASE new.state WHEN 'done' THEN 'accepted' WHEN 'starred' THEN 'put first' WHEN 'open' THEN 'undid a choice about' ELSE 'left out' END ELSE 'marked ' || new.state END`;
trigger('log_item_add', 'AFTER INSERT ON item_state', `${LOG}, ${MARKED}, new.kind, new.item_id, new.project_id, app_label(new.item_id), NULL`);
trigger('log_item_edit', 'AFTER UPDATE OF state ON item_state WHEN old.state IS NOT new.state', `${LOG}, ${MARKED}, new.kind, new.item_id, new.project_id, app_label(new.item_id), 'Was ' || old.state`);
// deleting a project removes its item states too; that is one event, not thousands
trigger('log_item_del', 'AFTER DELETE ON item_state WHEN EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)', `${LOG}, 'restored', old.kind, old.item_id, old.project_id, app_label(old.item_id), 'Was ' || old.state`);
const ABOUT = (row: string) => `CASE ${row}.node_title WHEN '' THEN 'The whole map' ELSE ${row}.node_title END`;
trigger('log_note_add', 'AFTER INSERT ON notes', `${LOG}, 'added', 'note', new.id, new.project_id, ${ABOUT('new')}, substr(new.body, 1, 160)`);
trigger('log_note_edit', 'AFTER UPDATE OF body ON notes WHEN old.body IS NOT new.body', `${LOG}, 'edited', 'note', new.id, new.project_id, ${ABOUT('new')}, substr(new.body, 1, 160)`);
trigger('log_note_del', 'AFTER DELETE ON notes WHEN EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)', `${LOG}, 'deleted', 'note', old.id, old.project_id, ${ABOUT('old')}, substr(old.body, 1, 160)`);
trigger('log_run_add', 'AFTER INSERT ON tool_runs', `${LOG}, 'ran', 'tool', new.id, new.project_id, new.tool || ': ' || new.query, CASE WHEN new.cost > 0 THEN printf('Cost $%.3f', new.cost) END`);
trigger('log_run_del', 'AFTER DELETE ON tool_runs WHEN EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)', `${LOG}, 'deleted', 'tool', old.id, old.project_id, old.tool || ': ' || old.query, NULL`);
trigger('log_decision_add', 'AFTER INSERT ON decisions', `${LOG}, new.action, 'topic', new.node_id, new.project_id, new.title, NULLIF(new.note, '')`);
trigger('log_decision_edit', 'AFTER UPDATE ON decisions WHEN old.action IS NOT new.action OR old.data IS NOT new.data', `${LOG}, new.action, 'topic', new.node_id, new.project_id, new.title, NULLIF(new.note, '')`);
trigger('log_decision_del', 'AFTER DELETE ON decisions WHEN EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)', `${LOG}, 'took back a decision on', 'topic', old.node_id, old.project_id, old.title, 'Was ' || old.action`);
trigger('log_user_add', 'AFTER INSERT ON users', `${LOG}, 'created', 'user', new.id, NULL, new.name, new.email || ' as ' || new.role`);
trigger('log_user_del', 'AFTER DELETE ON users', `${LOG}, 'deleted', 'user', old.id, NULL, old.name, old.email`);
trigger(
  'log_user_edit',
  'AFTER UPDATE OF name, email, role, active, photo, notify, password_hash ON users',
  [
    `${LOG}, 'changed role', 'user', new.id, NULL, new.name, old.role || ' to ' || new.role WHERE old.role IS NOT new.role`,
    `${LOG}, CASE new.active WHEN 1 THEN 'restored' ELSE 'archived' END, 'user', new.id, NULL, new.name, NULL WHERE old.active IS NOT new.active`,
    `${LOG}, 'set password', 'user', new.id, NULL, new.name, NULL WHERE old.password_hash IS NOT new.password_hash`,
    `${LOG}, 'edited', 'user', new.id, NULL, new.name, 'Profile details' WHERE old.name IS NOT new.name OR old.email IS NOT new.email OR old.photo IS NOT new.photo OR old.notify IS NOT new.notify`,
  ].join('; '),
);

// A run that was interrupted by a restart can never finish; show it as failed, not as running forever.
db.prepare(`UPDATE projects SET status = 'error', error = 'The analysis was interrupted. Run it again. Everything it had already saved is kept.' WHERE status = 'running'`).run();
db.prepare(`UPDATE analysis_runs SET status = 'interrupted', finished_at = ? WHERE status = 'running'`).run(Date.now());

export interface Decision {
  nodeId: string;
  title: string;
  action: string;
  data: Record<string, unknown>;
  note: string;
  user: string;
  at: number;
}
export interface AnalysisRun {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: string;
  user: string;
  cost: number;
  asked: Record<string, unknown>;
  got: Record<string, unknown> | null;
  parts: Record<string, string> | null;
  error: string | null;
}

type Row = Record<string, unknown>;

function toProject(r: Row): Project {
  return {
    id: r.id as string,
    name: r.name as string,
    mode: r.mode as Project['mode'],
    domain: r.domain as string,
    seed: r.seed as string,
    description: r.description as string,
    settings: JSON.parse(r.settings as string) as ProjectSettings,
    status: r.status as Project['status'],
    error: (r.error as string) ?? null,
    cost: r.cost as number,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
    analyzedAt: (r.analyzed_at as number) ?? null,
    resultsOpenedAt: (r.results_opened_at as number) ?? null,
    archivedAt: (r.archived_at as number) ?? null,
  };
}

export interface Note {
  id: string;
  nodeId: string | null;
  nodeTitle: string;
  body: string;
  user: string;
  createdAt: number;
  updatedAt: number;
}
export interface RunInfo {
  id: string;
  tool: string;
  query: string;
  summary: string;
  cost: number;
  user: string;
  createdAt: number;
}
const toRun = (r: Row): RunInfo => ({ id: String(r.id), tool: r.tool as string, query: r.query as string, summary: r.summary as string, cost: r.cost as number, user: r.user_name as string, createdAt: r.created_at as number });

const q = {
  list: db.prepare('SELECT * FROM projects ORDER BY updated_at DESC'),
  get: db.prepare('SELECT * FROM projects WHERE id = ?'),
  insert: db.prepare(
    'INSERT INTO projects (id, name, mode, domain, seed, description, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ),
  del: db.prepare('DELETE FROM projects WHERE id = ?'),
  status: db.prepare('UPDATE projects SET status = ?, error = ?, updated_at = ? WHERE id = ?'),
  finished: db.prepare(
    `UPDATE projects SET status = 'done', error = NULL, cost = cost + ?, analyzed_at = ?, updated_at = ?, results_opened_at = NULL WHERE id = ?`,
  ),
  opened: db.prepare('UPDATE projects SET results_opened_at = ? WHERE id = ? AND results_opened_at IS NULL'),
  settings: db.prepare('UPDATE projects SET name = ?, description = ?, seed = ?, settings = ?, updated_at = ? WHERE id = ?'),
  archive: db.prepare('UPDATE projects SET archived_at = ? WHERE id = ?'),
  putResult: db.prepare('INSERT INTO results (project_id, kind, json) VALUES (?, ?, ?) ON CONFLICT (project_id, kind) DO UPDATE SET json = excluded.json'),
  getResult: db.prepare('SELECT json FROM results WHERE project_id = ? AND kind = ?'),
  delPages: db.prepare('DELETE FROM pages WHERE project_id = ?'),
  putPage: db.prepare('INSERT OR REPLACE INTO pages (project_id, url, json) VALUES (?, ?, ?)'),
  getPages: db.prepare('SELECT json FROM pages WHERE project_id = ?'),
  getPage: db.prepare('SELECT json FROM pages WHERE project_id = ? AND url = ?'),
  countPages: db.prepare('SELECT COUNT(*) AS n FROM pages WHERE project_id = ?'),
  states: db.prepare('SELECT item_id, state FROM item_state WHERE project_id = ? AND kind = ?'),
  putState: db.prepare(
    'INSERT INTO item_state (project_id, kind, item_id, state, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (project_id, kind, item_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at',
  ),
  notes: db.prepare('SELECT * FROM notes WHERE project_id = ? ORDER BY id DESC'),
  putNote: db.prepare('INSERT INTO notes (project_id, node_id, node_title, body, user_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
  editNote: db.prepare('UPDATE notes SET body = ?, updated_at = ? WHERE id = ? AND project_id = ?'),
  delNote: db.prepare('DELETE FROM notes WHERE id = ? AND project_id = ?'),
  runs: db.prepare('SELECT id, tool, query, summary, cost, user_name, created_at FROM tool_runs WHERE project_id = ? AND tool = ? ORDER BY id DESC'),
  getRun: db.prepare('SELECT * FROM tool_runs WHERE id = ? AND project_id = ?'),
  putRun: db.prepare('INSERT INTO tool_runs (project_id, tool, query, summary, cost, json, user_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  setRun: db.prepare('UPDATE tool_runs SET summary = ?, cost = cost + ?, json = ? WHERE id = ? AND project_id = ?'),
  delRun: db.prepare('DELETE FROM tool_runs WHERE id = ? AND project_id = ?'),
  addCost: db.prepare('UPDATE projects SET cost = cost + ? WHERE id = ?'),
  delState: db.prepare('DELETE FROM item_state WHERE project_id = ? AND kind = ? AND item_id = ?'),
  decisions: db.prepare('SELECT * FROM decisions WHERE project_id = ? ORDER BY at DESC'),
  putDecision: db.prepare(
    'INSERT INTO decisions (project_id, node_id, title, action, data, note, user_name, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (project_id, node_id) DO UPDATE SET title = excluded.title, action = excluded.action, data = excluded.data, note = excluded.note, user_name = excluded.user_name, at = excluded.at',
  ),
  delDecision: db.prepare('DELETE FROM decisions WHERE project_id = ? AND node_id = ?'),
  startRun: db.prepare(`INSERT INTO analysis_runs (project_id, started_at, status, user_name, asked) VALUES (?, ?, 'running', ?, ?)`),
  endRun: db.prepare('UPDATE analysis_runs SET finished_at = ?, status = ?, cost = ?, got = ?, parts = ?, error = ? WHERE id = ?'),
  analysisRuns: db.prepare('SELECT * FROM analysis_runs WHERE project_id = ? ORDER BY id DESC'),
  spentSince: db.prepare('SELECT (SELECT COALESCE(SUM(cost), 0) FROM analysis_runs WHERE started_at >= ?1) + (SELECT COALESCE(SUM(cost), 0) FROM tool_runs WHERE created_at >= ?1) AS n'),
  getVec: db.prepare('SELECT vec FROM embeddings WHERE key = ?'),
  putVec: db.prepare('INSERT OR REPLACE INTO embeddings (key, vec) VALUES (?, ?)'),
};

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Parsed results are read far more often than written, so keep the latest ones in memory.
const resultCache = new Map<string, unknown>();
const CACHE_MAX = 64;

export const store = {
  listProjects: (): Project[] => (q.list.all() as Row[]).map(toProject),
  getProject: (id: string): Project | null => {
    const r = q.get.get(id) as Row | undefined;
    return r ? toProject(r) : null;
  },
  createProject(p: Pick<Project, 'id' | 'name' | 'mode' | 'domain' | 'seed' | 'description' | 'settings'>): Project {
    const now = Date.now();
    q.insert.run(p.id, p.name, p.mode, p.domain, p.seed, p.description, JSON.stringify(p.settings), now, now);
    return store.getProject(p.id)!;
  },
  updateProject(id: string, p: Pick<Project, 'name' | 'description' | 'seed' | 'settings'>): void {
    q.settings.run(p.name, p.description, p.seed, JSON.stringify(p.settings), Date.now(), id);
  },
  deleteProject(id: string): void {
    q.del.run(id);
    for (const k of resultCache.keys()) if (k.startsWith(id + ':')) resultCache.delete(k);
  },
  setArchived(id: string, archived: boolean): void {
    q.archive.run(archived ? Date.now() : null, id);
  },
  setStatus(id: string, status: Project['status'], error: string | null = null): void {
    q.status.run(status, error, Date.now(), id);
  },
  markFinished(id: string, cost: number): void {
    const now = Date.now();
    q.finished.run(cost, now, now, id);
  },
  markOpened(id: string): boolean {
    return Number(q.opened.run(Date.now(), id).changes) > 0;
  },

  putResults(projectId: string, results: Record<string, unknown>): void {
    tx(() => {
      for (const [kind, value] of Object.entries(results)) {
        q.putResult.run(projectId, kind, JSON.stringify(value));
        resultCache.set(`${projectId}:${kind}`, value);
      }
    });
    while (resultCache.size > CACHE_MAX) resultCache.delete(resultCache.keys().next().value as string);
  },
  getResult<T>(projectId: string, kind: string): T | null {
    const key = `${projectId}:${kind}`;
    if (resultCache.has(key)) return resultCache.get(key) as T;
    const r = q.getResult.get(projectId, kind) as { json: string } | undefined;
    if (!r) return null;
    const value = JSON.parse(r.json) as T;
    resultCache.set(key, value);
    while (resultCache.size > CACHE_MAX) resultCache.delete(resultCache.keys().next().value as string);
    return value;
  },

  savePages(projectId: string, pages: PageRecord[]): void {
    tx(() => {
      q.delPages.run(projectId);
      for (const p of pages) q.putPage.run(projectId, p.url, JSON.stringify(p));
    });
  },
  loadPages: (projectId: string): PageRecord[] => (q.getPages.all(projectId) as { json: string }[]).map((r) => JSON.parse(r.json) as PageRecord),
  getPage: (projectId: string, url: string): PageRecord | null => {
    const r = q.getPage.get(projectId, url) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as PageRecord) : null;
  },
  countPages: (projectId: string): number => (q.countPages.get(projectId) as { n: number }).n,

  getStates(projectId: string, kind: ItemKind): Map<string, ItemState> {
    const m = new Map<string, ItemState>();
    for (const r of q.states.all(projectId, kind) as { item_id: string; state: ItemState }[]) m.set(r.item_id, r.state);
    return m;
  },
  setStates(projectId: string, kind: ItemKind, ids: string[], state: ItemState, labels: Map<string, string>): void {
    const now = Date.now();
    itemLabels = labels;
    tx(() => {
      for (const id of ids) {
        if (state === 'open') q.delState.run(projectId, kind, id);
        else q.putState.run(projectId, kind, id, state, now);
      }
    });
  },

  notes: (projectId: string): Note[] =>
    (q.notes.all(projectId) as Row[]).map((r) => ({
      id: String(r.id),
      nodeId: (r.node_id as string) ?? null,
      nodeTitle: r.node_title as string,
      body: r.body as string,
      user: r.user_name as string,
      createdAt: r.created_at as number,
      updatedAt: r.updated_at as number,
    })),
  addNote(projectId: string, nodeId: string | null, nodeTitle: string, body: string): string {
    const now = Date.now();
    return String(q.putNote.run(projectId, nodeId, nodeTitle, body, actor().name, now, now).lastInsertRowid);
  },
  editNote: (projectId: string, id: string, body: string): boolean => Number(q.editNote.run(body, Date.now(), id, projectId).changes) > 0,
  deleteNote: (projectId: string, id: string): boolean => Number(q.delNote.run(id, projectId).changes) > 0,

  runs: (projectId: string, tool: string): RunInfo[] => (q.runs.all(projectId, tool) as Row[]).map(toRun),
  getRun: (projectId: string, id: string): { info: RunInfo; data: unknown } | null => {
    const r = q.getRun.get(id, projectId) as Row | undefined;
    return r ? { info: toRun(r), data: JSON.parse(r.json as string) } : null;
  },
  addRun(projectId: string, run: { tool: string; query: string; summary: string; cost: number; data: unknown }): string {
    return tx(() => {
      if (run.cost > 0) q.addCost.run(run.cost, projectId);
      return String(q.putRun.run(projectId, run.tool, run.query, run.summary, run.cost, JSON.stringify(run.data), actor().name, Date.now()).lastInsertRowid);
    });
  },
  /** Fills in a result that was still being worked on when it was saved. */
  finishRun(projectId: string, id: string, run: { summary: string; cost: number; data: unknown }): void {
    tx(() => {
      if (run.cost > 0) q.addCost.run(run.cost, projectId);
      q.setRun.run(run.summary, run.cost, JSON.stringify(run.data), id, projectId);
    });
  },
  addCost: (projectId: string, cost: number): void => void q.addCost.run(cost, projectId),
  deleteRun: (projectId: string, id: string): boolean => Number(q.delRun.run(id, projectId).changes) > 0,

  decisions: (projectId: string): Decision[] =>
    (q.decisions.all(projectId) as Row[]).map((r) => ({ nodeId: r.node_id as string, title: r.title as string, action: r.action as string, data: JSON.parse(r.data as string), note: r.note as string, user: r.user_name as string, at: r.at as number })),
  decide(projectId: string, d: Pick<Decision, 'nodeId' | 'title' | 'action' | 'data' | 'note'>): void {
    q.putDecision.run(projectId, d.nodeId, d.title, d.action, JSON.stringify(d.data), d.note, actor().name, Date.now());
  },
  undecide: (projectId: string, nodeId: string): boolean => Number(q.delDecision.run(projectId, nodeId).changes) > 0,

  startRun: (projectId: string, asked: unknown): number => Number(q.startRun.run(projectId, Date.now(), actor().name, JSON.stringify(asked)).lastInsertRowid),
  endRun(id: number, r: { status: string; cost: number; got: unknown; parts: unknown; error: string | null }): void {
    q.endRun.run(Date.now(), r.status, r.cost, r.got ? JSON.stringify(r.got) : null, r.parts ? JSON.stringify(r.parts) : null, r.error, id);
  },
  analysisRuns: (projectId: string): AnalysisRun[] =>
    (q.analysisRuns.all(projectId) as Row[]).map((r) => ({
      id: String(r.id), startedAt: r.started_at as number, finishedAt: (r.finished_at as number) ?? null, status: r.status as string, user: r.user_name as string, cost: r.cost as number,
      asked: JSON.parse(r.asked as string), got: r.got ? JSON.parse(r.got as string) : null, parts: r.parts ? JSON.parse(r.parts as string) : null, error: (r.error as string) ?? null,
    })),
  spentSince: (at: number): number => (q.spentSince.get(at) as { n: number }).n,

  getVec(key: string): Float32Array | null {
    const r = q.getVec.get(key) as { vec: Uint8Array } | undefined;
    if (!r) return null;
    // copy out of the driver's buffer so the view is aligned and owned
    const bytes = new Uint8Array(r.vec);
    return new Float32Array(bytes.buffer, 0, bytes.byteLength / 4);
  },
  putVecs(entries: { key: string; vec: Float32Array }[]): void {
    if (!entries.length) return;
    tx(() => {
      for (const e of entries) q.putVec.run(e.key, new Uint8Array(e.vec.buffer, e.vec.byteOffset, e.vec.byteLength));
    });
  },
};
