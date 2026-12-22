import type { FastifyReply } from 'fastify';
import { store } from './db.ts';
import type { ItemKind, ItemState } from './types.ts';

export type Query = Record<string, string | undefined>;
export const VIEWER = { config: { access: 'viewer' as const } };
export const ADMIN = { config: { access: 'admin' as const } };

const PER_PAGE = 20;
const TABS = new Set(['open', 'done', 'dismissed', 'all']);

export function paged<T>(items: T[], pageRaw: unknown) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(pageRaw) || 1));
  return { items: items.slice((page - 1) * PER_PAGE, page * PER_PAGE), page, pages, total, perPage: PER_PAGE };
}

export function notFound(reply: FastifyReply, what = 'Project') {
  return reply.code(404).send({ error: `${what} not found.` });
}

export function withState<T extends { id: string }>(projectId: string, kind: ItemKind, items: T[]) {
  const states = store.getStates(projectId, kind);
  const live: (T & { state: ItemState })[] = [];
  for (const it of items) {
    const state = states.get(it.id) ?? 'open';
    if (state !== 'deleted') live.push({ ...it, state });
  }
  const tabs = { open: 0, done: 0, dismissed: 0, all: live.length };
  for (const it of live) tabs[it.state as 'open' | 'done' | 'dismissed']++;
  return { live, tabs };
}

export function byTab<T extends { state: ItemState }>(items: T[], tabRaw: string | undefined): T[] {
  const tab = TABS.has(tabRaw ?? '') ? tabRaw : 'open';
  return tab === 'all' ? items : items.filter((x) => x.state === tab);
}

export type Cell = string | number | null | undefined;

export function csv(rows: Cell[][]): string {
  const cell = (v: Cell) => {
    let s = v === null || v === undefined ? '' : String(v);
    // stop spreadsheet apps from running a cell as a formula
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

export function sendCsv(reply: FastifyReply, name: string, rows: Cell[][]) {
  const file = `${name.replace(/[^a-z0-9.-]+/gi, '-').toLowerCase()}.csv`;
  return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${file}"`).send(csv(rows));
}
