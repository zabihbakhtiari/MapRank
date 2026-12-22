import type { User } from '../auth.ts';
import { store, tx } from '../db.ts';
import { ALERTS, all, monitored, one, run, type AlertType, type Monitored } from './core.ts';
import { localDay, nice } from './dates.ts';
import { PHASES } from './plan.ts';
import { mail } from '../mail.ts';

export interface AlertIn {
  /** The same key is only ever raised once. */
  key: string;
  type: AlertType;
  severity: 'critical' | 'high' | 'info' | 'good';
  title: string;
  body: string;
  /** Where it leads, inside the web app. */
  link: string;
  /** Only these people, when the alert is personal. */
  to?: string[];
}

const active = () => all('SELECT id, role FROM users WHERE active = 1');
/** The people chosen for a project, or everyone while nobody was chosen. */
function receivers(m: Monitored, type: AlertType): string[] {
  const users = active();
  const team = m.config.team.filter((t) => users.some((u) => u.id === t));
  const admins = users.filter((u) => u.role === 'owner' || u.role === 'admin').map((u) => u.id as string);
  // only administrators can decide, so only they are asked to
  if (type === 'approval' || type === 'review') {
    const chosen = admins.filter((a) => team.includes(a));
    return chosen.length ? chosen : admins;
  }
  return team.length ? team : users.map((u) => u.id as string);
}

export function raise(m: Monitored, a: AlertIn): boolean {
  if (!m.config.alerts[a.type]) return false;
  const r = run('INSERT OR IGNORE INTO alerts (project_id, key, type, severity, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', m.project.id, a.key, a.type, a.severity, a.title.slice(0, 300), a.body.slice(0, 1000), a.link, Date.now());
  if (!Number(r.changes)) return false;
  for (const u of new Set(a.to ?? receivers(m, a.type))) run('INSERT OR IGNORE INTO alert_users (alert_id, user_id) SELECT ?, id FROM users WHERE id = ? AND active = 1', Number(r.lastInsertRowid), u);
  return true;
}

export const viewLink = (view: string, projectId: string, extra = '') => `/monitor?view=${view}&id=${projectId}${extra}`;

/** Tasks whose day has passed. Each due date is announced once. */
export function overdueAlerts(m: Monitored) {
  const today = localDay();
  for (const t of all(`SELECT * FROM tasks WHERE project_id = ? AND archived_at IS NULL AND due < ? AND status NOT IN ('completed', 'dismissed', 'needs_review')`, m.project.id, today))
    raise(m, {
      key: `overdue:${t.id}:${t.due}`, type: 'overdue', severity: 'high', title: `Overdue: ${t.title}`, body: `It was due on ${nice(t.due)}. Part of the plan: ${PHASES[t.phase as keyof typeof PHASES] ?? t.phase}.`, link: viewLink('tasks', m.project.id, `&task=${t.id}`),
      to: t.assignee_id ? [t.assignee_id, ...receivers(m, 'review')] : receivers(m, 'review'),
    });
}

/** One email per person with what they have not opened yet. Null when no project wants email today. */
export async function sendDigests(): Promise<{ sent: number; failed: number } | null> {
  const monday = new Date().getDay() === 1;
  const wanted = new Map(store.listProjects().filter((p) => p.archivedAt === null).map((p) => [p.id, monitored(p)] as const).filter(([, m]) => m.enabled && (m.config.email === 'daily' || (m.config.email === 'weekly' && monday))));
  let sent = 0;
  let failed = 0;
  if (!wanted.size) return null;
  for (const u of all('SELECT id, name, email FROM users WHERE active = 1 AND notify = 1 AND password_hash IS NOT NULL')) {
    const rows = all('SELECT a.* FROM alert_users x JOIN alerts a ON a.id = x.alert_id WHERE x.user_id = ? AND x.opened_at IS NULL AND x.archived_at IS NULL AND x.emailed_at IS NULL AND a.created_at > ? ORDER BY a.id DESC', u.id, Date.now() - 14 * 86_400_000).filter((a) => wanted.has(a.project_id));
    if (!rows.length) continue;
    const lines = [...new Set(rows.map((r) => r.project_id as string))].flatMap((id) => {
      const mine = rows.filter((r) => r.project_id === id);
      return [`${wanted.get(id)!.project.name}:`, ...mine.slice(0, 8).map((r) => `• ${r.title}`), ...(mine.length > 8 ? [`and ${mine.length - 8} more`] : [])];
    });
    if (await mail.alertDigest(u.email, u.name, rows.length, lines)) {
      tx(() => rows.forEach((r) => run('UPDATE alert_users SET emailed_at = ? WHERE alert_id = ? AND user_id = ?', Date.now(), r.id, u.id)));
      sent++;
    } else failed++;
  }
  return { sent, failed };
}

export const unopenedAlerts = (user: User) => one('SELECT COUNT(*) n FROM alert_users x JOIN alerts a ON a.id = x.alert_id JOIN projects p ON p.id = a.project_id WHERE x.user_id = ? AND x.opened_at IS NULL AND x.archived_at IS NULL AND p.archived_at IS NULL', user.id)!.n as number;
export const ALERT_LABELS = ALERTS;
