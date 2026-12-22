import { store } from './db.ts';
import { applySerp } from './engine/serpcheck.ts';
import type { MapNode, PageSummary, SerpCheck } from './types.ts';

/** What a topic asks of you. `check` means a person has to decide something first. */
export type Needs = 'write' | 'improve' | 'check' | 'none';
export type DecisionKind = 'approve' | 'edit' | 'reject' | 'merge' | 'reassign' | 'covered' | 'research';

export interface TopicDecision {
  action: DecisionKind;
  note: string;
  user: string;
  at: number;
  into?: { id: string; code: string; title: string };
}
export type LiveNode = MapNode & { needs: Needs; decision?: TopicDecision };

/** How a decision reads in the activity log: "Priya approved A3 Tilt tray towing". */
export const DECIDED: Record<DecisionKind, string> = {
  approve: 'approved', edit: 'edited', reject: 'rejected', merge: 'merged', reassign: 'gave another page to', covered: 'marked as covered', research: 'asked for more research on',
};
const KIND_OF = Object.fromEntries(Object.entries(DECIDED).map(([k, v]) => [v, k])) as Record<string, DecisionKind>;

export function needsOf(n: MapNode, approved = false): Needs {
  const a = n.advice;
  // maps made before the quality checks only know covered, weak and missing
  if (!a) return n.status === 'gap' ? 'write' : n.status === 'weak' ? 'improve' : 'none';
  if (a.review && !approved) return 'check';
  if (a.action === 'none') return 'none';
  if (a.action === 'new-page' || (!a.target && n.status === 'gap')) return 'write';
  return 'improve';
}

const strongest = (a: number | null | undefined, b: number | null | undefined) => (a == null ? (b ?? null) : b == null ? a : Math.max(a, b));

interface Held { raw: MapNode[]; stamp: string; nodes: LiveNode[] }
const held = new Map<string, Held>();

/** Changes whenever the map or a decision about it changes. */
export function mapStamp(projectId: string): string {
  const d = store.decisions(projectId);
  return `${store.getProject(projectId)?.analyzedAt ?? 0}:${d.length}:${d.reduce((m, x) => Math.max(m, x.at), 0)}`;
}

/**
 * The map as people see it: the result of the analysis with every human decision on top.
 * The analysis itself is never changed, so a decision can always be taken back.
 */
export function mapOf(projectId: string): LiveNode[] {
  const raw = store.getResult<MapNode[]>(projectId, 'map');
  if (!raw) return [];
  const stamp = mapStamp(projectId);
  const had = held.get(projectId);
  if (had && had.raw === raw && had.stamp === stamp) return had.nodes;

  const byId = new Map<string, LiveNode>(raw.map((n) => [n.id, { ...n, needs: 'none' }]));
  const titles = new Map((store.getResult<PageSummary[]>(projectId, 'pages') ?? []).map((p) => [p.url, p.title]));
  const merged = new Set<string>();
  for (const d of store.decisions(projectId).reverse()) {
    const n = byId.get(d.nodeId);
    const action = KIND_OF[d.action];
    if (!n || !action) continue;
    n.decision = { action, note: d.note, user: d.user, at: d.at };
    const own = { label: 'Decided by a person', seen: `${d.user}${d.note ? `: ${d.note}` : ''}`, basis: 'you' as const };
    const data = d.data as { title?: string; slug?: string; action?: string; target?: string | null; into?: string };
    if (n.advice) n.advice = { ...n.advice, evidence: [...n.advice.evidence, own] };
    const said = n.advice;
    if (action === 'edit') {
      if (data.title) n.title = data.title;
      if (data.slug) n.slug = data.slug;
      if (said && data.action) said.action = data.action as NonNullable<MapNode['advice']>['action'];
    } else if (action === 'reassign' && data.target) {
      n.matchedUrl = data.target;
      n.status = 'weak';
      if (said) Object.assign(said, { target: data.target, targetTitle: titles.get(data.target) ?? null, gap: 'improve', action: said.action === 'new-page' || said.action === 'none' ? 'improve-page' : said.action, reason: 'You chose this page for the topic.', confidence: 'high' });
    } else if (action === 'covered') {
      n.status = 'covered';
      if (data.target) n.matchedUrl = data.target;
      if (said) Object.assign(said, { gap: 'covered', action: 'none', target: n.matchedUrl, targetTitle: n.matchedUrl ? (titles.get(n.matchedUrl) ?? null) : null, reason: 'You marked this as already covered.', confidence: 'high', review: null });
    } else if (action === 'research' && said) {
      said.review = d.note || 'You asked for more research before anything is done.';
    } else if (action === 'merge' && data.into) {
      const into = byId.get(data.into);
      if (!into || into === n || merged.has(into.id)) continue;
      const have = new Set(into.keywords.map((k) => k.kw));
      into.keywords = [...into.keywords, ...n.keywords.filter((k) => !have.has(k.kw))];
      into.keywordCount = into.keywords.length;
      into.volume = strongest(into.volume, n.volume);
      if (into.local != null || n.local != null) into.local = strongest(into.local, n.local);
      merged.add(n.id);
    }
  }
  const alive = [...byId.values()].filter((n) => !merged.has(n.id));
  for (const n of alive) {
    n.linkFrom = n.linkFrom.filter((x) => !merged.has(x));
    n.linkTo = n.linkTo.filter((x) => !merged.has(x));
    n.needs = needsOf(n, n.decision?.action === 'approve' || n.decision?.action === 'edit' || n.decision?.action === 'reassign');
  }
  held.set(projectId, { raw, stamp, nodes: alive });
  if (held.size > 12) held.delete(held.keys().next().value as string);
  return alive;
}

/** Topics that were folded into another one, so the decision can be taken back. */
export function mergedInto(projectId: string): { id: string; title: string; into: string; user: string; at: number }[] {
  return store.decisions(projectId).filter((d) => d.action === DECIDED.merge).map((d) => ({ id: d.nodeId, title: d.title, into: String((d.data as { into?: string }).into ?? ''), user: d.user, at: d.at }));
}

/** Live results are saved by keyword, so a later free update can use them again. */
export function saveSerp(projectId: string, nodeId: string, serp: SerpCheck): void {
  const all = { ...(store.getResult<Record<string, SerpCheck>>(projectId, 'serps') ?? {}), [serp.keyword]: serp };
  const titles = new Map((store.getResult<PageSummary[]>(projectId, 'pages') ?? []).map((p) => [p.url, p.title]));
  const map = structuredClone(store.getResult<MapNode[]>(projectId, 'map') ?? []);
  const n = map.find((x) => x.id === nodeId);
  if (n) applySerp(n, serp, (url) => titles.get(url) ?? null, map);
  store.putResults(projectId, { serps: all, map });
}

const place = (projectId: string) => store.getResult<{ quality?: { volumes: { name: string; type: string }[] } }>(projectId, 'summary')?.quality?.volumes ?? [];
/** Names for the two volume columns, so a number is never shown without its place. */
export function volumePlaces(projectId: string): { wide: string | null; local: string | null } {
  const v = place(projectId);
  return { wide: v.find((x) => x.type === 'country')?.name ?? null, local: v.find((x) => x.type !== 'country')?.name ?? null };
}
