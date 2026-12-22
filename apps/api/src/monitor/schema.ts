import { LOG, db, trigger } from '../db.ts';

// Everything monitoring adds. Existing tables are only read, so removing this folder leaves the maps as they were.
db.exec(`
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS monitor_config (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,
  json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

-- run_key makes a scheduled run happen once, however often the clock asks for it
CREATE TABLE IF NOT EXISTS monitor_jobs (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  run_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'waiting', 'done', 'skipped', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  error TEXT,
  cost REAL NOT NULL DEFAULT 0,
  state TEXT,
  UNIQUE (project_id, kind, run_key)
);
CREATE INDEX IF NOT EXISTS monitor_jobs_due ON monitor_jobs(status, next_at);
CREATE INDEX IF NOT EXISTS monitor_jobs_project ON monitor_jobs(project_id, kind, id);

-- pos_sum is position times impressions, so any group of days can be averaged correctly
CREATE TABLE IF NOT EXISTS search_daily (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('site', 'page', 'query', 'country', 'device')),
  key TEXT NOT NULL,
  date TEXT NOT NULL,
  clicks INTEGER NOT NULL,
  impressions INTEGER NOT NULL,
  pos_sum REAL NOT NULL,
  PRIMARY KEY (project_id, kind, key, date)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS search_daily_date ON search_daily(project_id, kind, date);

CREATE TABLE IF NOT EXISTS query_pages (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  query TEXT NOT NULL,
  page TEXT NOT NULL,
  clicks INTEGER NOT NULL,
  impressions INTEGER NOT NULL,
  position REAL NOT NULL,
  PRIMARY KEY (project_id, query, page)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS traffic_daily (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('site', 'page', 'event')),
  key TEXT NOT NULL,
  date TEXT NOT NULL,
  sessions INTEGER NOT NULL,
  engaged INTEGER NOT NULL,
  conversions REAL NOT NULL,
  PRIMARY KEY (project_id, kind, key, date)
) WITHOUT ROWID;

-- which days are stored for each source, and when they were fetched
CREATE TABLE IF NOT EXISTS coverage (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  first_date TEXT NOT NULL,
  last_date TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, source)
);

CREATE TABLE IF NOT EXISTS vitals (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  form TEXT NOT NULL,
  lcp REAL,
  inp REAL,
  cls REAL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, date, form)
);

CREATE TABLE IF NOT EXISTS tracked_keywords (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  keyword TEXT NOT NULL,
  market TEXT NOT NULL,
  engine TEXT NOT NULL DEFAULT 'google',
  target_url TEXT,
  intent TEXT NOT NULL,
  volume INTEGER,
  grp TEXT NOT NULL DEFAULT '',
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (project_id, keyword, market, engine)
);
-- position is null when the site was not in the results that were read (depth)
CREATE TABLE IF NOT EXISTS rank_checks (
  keyword_id INTEGER NOT NULL REFERENCES tracked_keywords(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  position INTEGER,
  url TEXT,
  depth INTEGER NOT NULL,
  provider TEXT NOT NULL,
  top TEXT NOT NULL DEFAULT '[]',
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (keyword_id, date)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS site_checks (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  pages INTEGER NOT NULL,
  complete INTEGER NOT NULL,
  usable INTEGER NOT NULL,
  json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS site_checks_project ON site_checks(project_id, id);

CREATE TABLE IF NOT EXISTS site_pages (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  status INTEGER NOT NULL,
  final_url TEXT,
  hops INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '',
  h1 TEXT NOT NULL DEFAULT '',
  canonical TEXT,
  noindex INTEGER NOT NULL DEFAULT 0,
  words INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  inlinks INTEGER NOT NULL DEFAULT 0,
  content_inlinks INTEGER NOT NULL DEFAULT 0,
  in_sitemap INTEGER NOT NULL DEFAULT 0,
  hash TEXT NOT NULL DEFAULT '',
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  check_id INTEGER NOT NULL,
  PRIMARY KEY (project_id, url)
);

CREATE TABLE IF NOT EXISTS page_changes (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  check_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  url TEXT NOT NULL,
  field TEXT NOT NULL,
  before TEXT NOT NULL,
  after TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS page_changes_project ON page_changes(project_id, id);

-- one row per problem and address, however many times it is found
CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  check_key TEXT NOT NULL,
  url TEXT NOT NULL,
  severity TEXT NOT NULL,
  evidence TEXT NOT NULL,
  fix TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  first_check INTEGER NOT NULL,
  last_check INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_check INTEGER,
  reappeared_check INTEGER,
  times_back INTEGER NOT NULL DEFAULT 0,
  UNIQUE (project_id, check_key, url)
);
CREATE INDEX IF NOT EXISTS issues_status ON issues(project_id, status);

-- approved copies of the map; a new analysis never changes them
CREATE TABLE IF NOT EXISTS plan_versions (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  json TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  user_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, version)
);
CREATE TABLE IF NOT EXISTS plan_pages (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  url TEXT,
  source TEXT NOT NULL CHECK (source IN ('found', 'set')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, node_id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  phase TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('new', 'approved', 'assigned', 'in_progress', 'blocked', 'needs_review', 'completed', 'dismissed')),
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  due TEXT,
  url TEXT,
  keyword TEXT,
  plan_kind TEXT,
  plan_item TEXT,
  progress INTEGER NOT NULL DEFAULT 0,
  completion_note TEXT NOT NULL DEFAULT '',
  submitted_by TEXT,
  reviewed_by TEXT,
  completed_at INTEGER,
  verified TEXT,
  verified_at INTEGER,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  opened_at INTEGER,
  archived_at INTEGER
);
CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project_id, status);
CREATE INDEX IF NOT EXISTS tasks_unopened ON tasks(assignee_id) WHERE opened_at IS NULL;

CREATE TABLE IF NOT EXISTS task_items (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS task_items_task ON task_items(task_id);

-- comments, evidence and every change, in one trail that is only ever added to
CREATE TABLE IF NOT EXISTS task_log (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  user_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  file_name TEXT,
  file_type TEXT,
  file BLOB
);
CREATE INDEX IF NOT EXISTS task_log_task ON task_log(task_id);

CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  rule TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'approved', 'task', 'snoozed', 'dismissed', 'irrelevant', 'cleared', 'done')),
  priority INTEGER NOT NULL,
  json TEXT NOT NULL,
  ai TEXT,
  url TEXT,
  keyword TEXT,
  plan_kind TEXT,
  plan_item TEXT,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  snooze_until TEXT,
  reason TEXT NOT NULL DEFAULT '',
  decided_by TEXT,
  first_found INTEGER NOT NULL,
  last_found INTEGER NOT NULL,
  times_seen INTEGER NOT NULL DEFAULT 1,
  cleared_at INTEGER,
  opened_at INTEGER,
  UNIQUE (project_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS recommendations_status ON recommendations(project_id, status);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  url TEXT,
  keyword TEXT,
  rec_id INTEGER,
  task_id INTEGER,
  user_id TEXT,
  user_name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_project ON events(project_id, id);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- alerts go to chosen people, so each person has their own opened mark
CREATE TABLE IF NOT EXISTS alert_users (
  alert_id INTEGER NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_at INTEGER,
  archived_at INTEGER,
  emailed_at INTEGER,
  PRIMARY KEY (alert_id, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS alert_users_unopened ON alert_users(user_id) WHERE opened_at IS NULL;

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  json TEXT NOT NULL,
  user_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  opened_at INTEGER,
  archived_at INTEGER
);
CREATE INDEX IF NOT EXISTS reports_project ON reports(project_id, id);
`);

// The change log records what people do. Automatic updates go to the project timeline instead.
const BY_PERSON = 'app_user_id() IS NOT NULL';
trigger('log_monitor_add', `AFTER INSERT ON monitor_config WHEN ${BY_PERSON}`, `${LOG}, CASE new.enabled WHEN 1 THEN 'started' ELSE 'set up' END, 'monitoring', new.project_id, new.project_id, (SELECT name FROM projects WHERE id = new.project_id), NULL`);
trigger(
  'log_monitor_edit',
  `AFTER UPDATE ON monitor_config WHEN ${BY_PERSON} AND (old.enabled IS NOT new.enabled OR old.json IS NOT new.json)`,
  `${LOG}, CASE WHEN old.enabled IS new.enabled THEN 'edited' WHEN new.enabled = 1 THEN 'started' ELSE 'stopped' END, 'monitoring', new.project_id, new.project_id, (SELECT name FROM projects WHERE id = new.project_id), NULL`,
);
// secrets live in this table, so only the name of the setting is ever logged
trigger('log_app_setting_add', `AFTER INSERT ON app_settings WHEN ${BY_PERSON}`, `${LOG}, 'saved', 'setting', new.key, NULL, new.key, NULL`);
trigger('log_app_setting_edit', `AFTER UPDATE ON app_settings WHEN ${BY_PERSON} AND old.value IS NOT new.value`, `${LOG}, 'changed', 'setting', new.key, NULL, new.key, NULL`);
trigger('log_app_setting_del', `AFTER DELETE ON app_settings WHEN ${BY_PERSON}`, `${LOG}, 'removed', 'setting', old.key, NULL, old.key, NULL`);
trigger('log_kw_add', `AFTER INSERT ON tracked_keywords WHEN ${BY_PERSON}`, `${LOG}, 'added', 'keyword', new.id, new.project_id, new.keyword, NULL`);
trigger('log_kw_edit', `AFTER UPDATE OF target_url, grp, archived_at, intent ON tracked_keywords WHEN ${BY_PERSON}`, `${LOG}, CASE WHEN (old.archived_at IS NULL) = (new.archived_at IS NULL) THEN 'edited' WHEN new.archived_at IS NULL THEN 'restored' ELSE 'archived' END, 'keyword', new.id, new.project_id, new.keyword, NULL`);
trigger('log_kw_del', `AFTER DELETE ON tracked_keywords WHEN ${BY_PERSON} AND EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)`, `${LOG}, 'deleted', 'keyword', old.id, old.project_id, old.keyword, NULL`);
trigger('log_issue_edit', `AFTER UPDATE OF status ON issues WHEN ${BY_PERSON} AND old.status IS NOT new.status`, `${LOG}, 'marked ' || new.status, 'issue', new.id, new.project_id, replace(new.check_key, '-', ' ') || ', ' || new.url, 'Was ' || old.status`);
trigger('log_plan_add', `AFTER INSERT ON plan_versions WHEN ${BY_PERSON}`, `${LOG}, 'approved', 'plan', new.version, new.project_id, 'Version ' || new.version, new.note`);
trigger('log_rec_edit', `AFTER UPDATE OF status ON recommendations WHEN ${BY_PERSON} AND old.status IS NOT new.status`, `${LOG}, 'marked ' || new.status, 'recommendation', new.id, new.project_id, json_extract(new.json, '$.title'), 'Was ' || old.status`);
trigger('log_rec_del', `AFTER DELETE ON recommendations WHEN ${BY_PERSON} AND EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)`, `${LOG}, 'deleted', 'recommendation', old.id, old.project_id, json_extract(old.json, '$.title'), NULL`);
trigger('log_task_add', `AFTER INSERT ON tasks WHEN ${BY_PERSON}`, `${LOG}, 'created', 'task', new.id, new.project_id, new.title, NULL`);
trigger(
  'log_task_edit',
  `AFTER UPDATE OF status, assignee_id, due, priority, title, instructions, phase, archived_at ON tasks WHEN ${BY_PERSON}`,
  `${LOG}, CASE WHEN old.status IS NOT new.status THEN 'marked ' || replace(new.status, '_', ' ') WHEN old.assignee_id IS NOT new.assignee_id THEN CASE WHEN new.assignee_id IS NULL THEN 'unassigned' ELSE 'assigned' END WHEN (old.archived_at IS NULL) <> (new.archived_at IS NULL) THEN CASE WHEN new.archived_at IS NULL THEN 'restored' ELSE 'archived' END ELSE 'edited' END, 'task', new.id, new.project_id, new.title, CASE WHEN old.status IS NOT new.status THEN 'Was ' || replace(old.status, '_', ' ') END`,
);
trigger('log_task_del', `AFTER DELETE ON tasks WHEN ${BY_PERSON} AND EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)`, `${LOG}, 'deleted', 'task', old.id, old.project_id, old.title, NULL`);
trigger('log_report_add', `AFTER INSERT ON reports WHEN ${BY_PERSON}`, `${LOG}, 'created', 'report', new.id, new.project_id, new.title, NULL`);
trigger('log_report_del', `AFTER DELETE ON reports WHEN ${BY_PERSON} AND EXISTS (SELECT 1 FROM projects WHERE id = old.project_id)`, `${LOG}, 'deleted', 'report', old.id, old.project_id, old.title, NULL`);

// A job cut off by a restart goes back in the queue. Work that was already paid for is kept in its state.
db.prepare(`UPDATE monitor_jobs SET status = CASE WHEN state IS NULL THEN 'queued' ELSE 'waiting' END, started_at = NULL WHERE status = 'running'`).run();
