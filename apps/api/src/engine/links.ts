import type { LinkSuggestion, MapNode, PageRecord } from '../types.ts';
import { containment, shortId, splitSentences, stem, stems, tokens } from './text.ts';
import { Mat, type Neighbor } from './vec.ts';

export interface LinkGraph {
  inlinks: Int32Array;
  contentInlinks: Int32Array;
  outlinks: Int32Array;
  pagerank: Float32Array;
  any: Set<string>; // "from\nto" for every link
  content: Set<string>; // links placed in body content
}

export function buildLinkGraph(pages: PageRecord[]): LinkGraph {
  const idx = new Map(pages.map((p, i) => [p.url, i]));
  const n = pages.length;
  const inlinks = new Int32Array(n);
  const contentInlinks = new Int32Array(n);
  const outlinks = new Int32Array(n);
  const any = new Set<string>();
  const content = new Set<string>();
  const out: number[][] = Array.from({ length: n }, () => []);
  pages.forEach((p, i) => {
    const seenAny = new Set<number>();
    const seenContent = new Set<number>();
    for (const l of p.links) {
      const j = idx.get(l.to);
      if (j === undefined || j === i) continue;
      if (!seenAny.has(j)) {
        seenAny.add(j);
        inlinks[j]++;
        out[i].push(j);
        any.add(p.url + '\n' + l.to);
      }
      if (l.area === 'content' && !seenContent.has(j)) {
        seenContent.add(j);
        contentInlinks[j]++;
        content.add(p.url + '\n' + l.to);
      }
    }
    outlinks[i] = seenAny.size;
  });

  // Internal PageRank, 20 power iterations.
  let pr = new Float32Array(n).fill(1 / Math.max(1, n));
  const d = 0.85;
  for (let it = 0; it < 20; it++) {
    const next = new Float32Array(n).fill((1 - d) / Math.max(1, n));
    let dangling = 0;
    for (let i = 0; i < n; i++) {
      if (!out[i].length) {
        dangling += pr[i];
        continue;
      }
      const share = (d * pr[i]) / out[i].length;
      for (const j of out[i]) next[j] += share;
    }
    const spread = (d * dangling) / Math.max(1, n);
    for (let i = 0; i < n; i++) next[i] += spread;
    pr = next;
  }
  return { inlinks, contentInlinks, outlinks, pagerank: pr, any, content };
}

/** Finds the sentence in the source page where a link with this anchor would read naturally. */
function findSnippet(fullText: string, anchor: string, ignore: Set<string>): { snippet: string; exact: boolean } | null {
  // the first stretch of extracted text is the title, byline and intro chrome, never a place for a link
  const text = fullText.length > 500 ? fullText.slice(160) : fullText;
  if (!text) return null;
  const lower = text.toLowerCase();
  // whole-phrase match only, so "bake" never matches inside "baker"
  const escaped = anchor.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, (c) => '\\' + c);
  const at = lower.search(new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'u'));
  if (at >= 0) {
    const start = Math.max(0, lower.lastIndexOf('. ', at) + 2, at - 110);
    let end = lower.indexOf('. ', at + anchor.length);
    if (end < 0 || end - at > 160) end = Math.min(text.length, at + anchor.length + 110);
    return { snippet: text.slice(start, end + 1).trim(), exact: true };
  }
  // match on the words that make this anchor distinct, not on the subject every page shares
  const all = stems(anchor);
  const distinct = all.filter((t) => !ignore.has(t));
  const want = distinct.length ? distinct : all;
  if (!want.length) return null;
  let best: string | null = null;
  let bestScore = want.length === 1 ? 0.99 : 0.74;
  for (const s of splitSentences(text.slice(0, 6000))) {
    const have = new Set(tokens(s).map(stem));
    const c = containment(want, have);
    if (c > bestScore) {
      bestScore = c;
      best = s;
    }
  }
  return best ? { snippet: best.length > 240 ? best.slice(0, 237) + '…' : best, exact: false } : null;
}

const TYPE_WEIGHT: Record<LinkSuggestion['type'], number> = {
  'spoke-to-hub': 0.92,
  'hub-to-spoke': 0.88,
  'home-to-hub': 0.84,
  sibling: 0.72,
  bridge: 0.62,
  related: 0.56,
};

export interface LinkPlanInput {
  nodes: MapNode[];
  centralEntity: string;
  nodeVecs: Mat; // centred: similarity between topics, not inflated by the shared subject
  lexicalOnly: boolean;
  pages: PageRecord[];
  pageNeighbors: Neighbor[][];
  pageNode: Int32Array;
  kinds: Map<string, 'content' | 'utility'>;
  cleanTitles: Map<string, string>;
  graph: LinkGraph;
}

/**
 * Plans internal links from the map (hub and spoke, siblings, bridges between pillars)
 * and from page-to-page similarity, then keeps only the ones the site does not have yet.
 * Also fills each topic's link plan so pages that are not written yet know what to link to.
 */
export function planLinks(input: LinkPlanInput): LinkSuggestion[] {
  const { nodes, nodeVecs, pages, pageNeighbors, pageNode, kinds, cleanTitles, graph } = input;
  // thresholds on centred similarity, where unrelated topics sit near zero
  const SIBLING_MIN = input.lexicalOnly ? 0.3 : 0.08;
  const BRIDGE_MIN = input.lexicalOnly ? 0.5 : 0.38;
  const PILLAR_MIN = input.lexicalOnly ? 0.4 : 0.15;
  const nodeIdx = new Map(nodes.map((n, i) => [n.id, i]));
  const pageIdx = new Map(pages.map((p, i) => [p.url, i]));
  const children = new Map<string, number[]>();
  nodes.forEach((n, i) => {
    if (n.parentId) (children.get(n.parentId) ?? children.set(n.parentId, []).get(n.parentId)!).push(i);
  });

  // 1. Map-level plan: every topic links up to its hub, across to close siblings and once over a bridge.
  type Edge = { from: number; to: number; type: LinkSuggestion['type']; sim: number };
  const edges: Edge[] = [];
  const pillarsIdx = nodes.map((n, i) => (n.level === 'pillar' ? i : -1)).filter((i) => i >= 0);
  const rootI = nodes.findIndex((n) => n.level === 'root');

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.level === 'root') continue;
    const parentI = n.parentId ? nodeIdx.get(n.parentId)! : -1;
    if (n.level === 'pillar') {
      if (rootI >= 0) {
        edges.push({ from: rootI, to: i, type: 'home-to-hub', sim: 0.6 });
        edges.push({ from: i, to: rootI, type: 'spoke-to-hub', sim: 0.5 });
      }
      // hubs of neighbouring pillars reference each other where they are close
      const close = pillarsIdx
        .filter((j) => j !== i)
        .map((j) => ({ j, s: Mat.sim(nodeVecs, i, nodeVecs, j) }))
        .filter((x) => x.s >= PILLAR_MIN)
        .sort((a, b) => b.s - a.s)
        .slice(0, 2);
      for (const x of close) edges.push({ from: i, to: x.j, type: 'bridge', sim: x.s });
      continue;
    }
    if (parentI >= 0) {
      edges.push({ from: i, to: parentI, type: 'spoke-to-hub', sim: 0.7 });
      edges.push({ from: parentI, to: i, type: 'hub-to-spoke', sim: 0.7 });
    }
    const sibs = (children.get(n.parentId ?? '') ?? [])
      .filter((j) => j !== i)
      .map((j) => ({ j, s: Mat.sim(nodeVecs, i, nodeVecs, j) }))
      .filter((x) => x.s >= SIBLING_MIN)
      .sort((a, b) => b.s - a.s)
      .slice(0, 3);
    for (const x of sibs) edges.push({ from: i, to: x.j, type: 'sibling', sim: x.s });

    let bridge = -1;
    let bridgeSim = BRIDGE_MIN;
    for (let j = 0; j < nodes.length; j++) {
      const o = nodes[j];
      if (o.level !== 'cluster' || o.parentId === n.parentId) continue;
      const s = Mat.sim(nodeVecs, i, nodeVecs, j);
      if (s > bridgeSim) {
        bridgeSim = s;
        bridge = j;
      }
    }
    if (bridge >= 0) edges.push({ from: i, to: bridge, type: 'bridge', sim: bridgeSim });
  }

  for (const e of edges) {
    const a = nodes[e.from];
    const b = nodes[e.to];
    if (!a.linkTo.includes(b.id)) a.linkTo.push(b.id);
    if (!b.linkFrom.includes(a.id)) b.linkFrom.push(a.id);
  }

  // 2. Turn plan edges between pages that exist into concrete suggestions.
  const out = new Map<string, LinkSuggestion>();
  const titleOf = (url: string) => cleanTitles.get(url) ?? url;
  const ignore = new Set(stems(input.centralEntity));
  const pageWords = new Map<string, Set<string>>();
  const wordsOf = (url: string) => {
    let w = pageWords.get(url);
    if (!w) {
      const p = pages[pageIdx.get(url)!];
      w = new Set(stems(`${cleanTitles.get(url) ?? p.title} ${p.h1} ${p.h2.slice(0, 6).join(' ')}`));
      pageWords.set(url, w);
    }
    return w;
  };
  /** Anchors must describe the target page as it is today: keep keywords the page's own headings support. */
  const fitAnchors = (candidates: string[], to: string): string[] => {
    const words = wordsOf(to);
    const fit = candidates.filter((a) => {
      const st = stems(a);
      const distinct = st.filter((t) => !ignore.has(t));
      return (distinct.length ? distinct : st).every((t) => words.has(t));
    });
    const title = (cleanTitles.get(to) ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
    const short = title.split(' ').slice(0, 7).join(' ');
    return [...new Set([...fit, ...(short ? [short] : [])])];
  };
  const add = (from: string, to: string, type: LinkSuggestion['type'], sim: number, anchors: string[], reasonBase: string) => {
    if (from === to) return;
    if (graph.content.has(from + '\n' + to)) return;
    const key = from + '\n' + to;
    const navOnly = graph.any.has(key);
    const src = pages[pageIdx.get(from)!];
    const dstI = pageIdx.get(to)!;
    let anchor = anchors[0];
    let found: ReturnType<typeof findSnippet> = null;
    for (const a of anchors.slice(0, 4)) {
      const f = findSnippet(src.text, a, ignore);
      if (f && (!found || (f.exact && !found.exact))) {
        found = f;
        anchor = a;
        if (f.exact) break;
      }
    }
    const need = graph.contentInlinks[dstI] < 3 ? 1.25 : graph.contentInlinks[dstI] < 8 ? 1.08 : 1;
    const strength = type === 'sibling' || type === 'bridge' ? Math.min(1, 0.45 + Math.max(0, sim)) : Math.max(0, sim);
    let score = TYPE_WEIGHT[type] * (0.55 + 0.45 * strength) * need * (found ? (found.exact ? 1.18 : 1.08) : 1) * (navOnly ? 0.7 : 1);
    score = Math.round(Math.min(1, score / 1.3) * 100);
    const reason = `${reasonBase}${navOnly ? ' Today the only link is in the menu or footer, which carries less weight than a link in the text.' : ''}${
      graph.contentInlinks[dstI] < 3 ? ` The target has only ${graph.contentInlinks[dstI]} in-content link${graph.contentInlinks[dstI] === 1 ? '' : 's'} pointing to it.` : ''
    }`;
    const prev = out.get(key);
    if (prev && prev.score >= score) return;
    out.set(key, {
      id: 'l_' + shortId(key),
      type,
      from,
      fromTitle: titleOf(from),
      fromCode: null,
      to,
      toTitle: titleOf(to),
      toCode: null,
      anchor,
      altAnchors: anchors.filter((a) => a !== anchor).slice(0, 3),
      snippet: found?.snippet ?? null,
      reason,
      score,
    });
  };

  const anchorsFor = (n: MapNode): string[] => {
    const list = [n.primaryKeyword, ...n.keywords.map((k) => k.kw).filter((k) => k !== n.primaryKeyword && k.split(' ').length <= 6)];
    return [...new Set(list)].slice(0, 5);
  };

  const REASONS: Record<LinkSuggestion['type'], (a: MapNode, b: MapNode) => string> = {
    'spoke-to-hub': (a, b) => `"${a.title}" is part of the "${b.title}" pillar, so it should link up to its hub.`,
    'hub-to-spoke': (a, b) => `"${a.title}" is the hub for "${b.title}" and should link down to it.`,
    'home-to-hub': (_a, b) => `"${b.title}" is a main pillar and should be linked from the home page content.`,
    sibling: (a, b) => `"${a.title}" and "${b.title}" sit in the same pillar and answer closely related searches.`,
    bridge: (a, b) => `Contextual bridge between two pillars: "${a.title}" and "${b.title}" overlap in meaning.`,
    related: () => '',
  };

  for (const e of edges) {
    const a = nodes[e.from];
    const b = nodes[e.to];
    // only pages that genuinely cover their topic take part; a weak match would point links at the wrong page
    if (a.status !== 'covered' || b.status !== 'covered' || !a.matchedUrl || !b.matchedUrl) continue;
    if (!pageIdx.has(a.matchedUrl) || !pageIdx.has(b.matchedUrl)) continue;
    const anchors = fitAnchors(anchorsFor(b), b.matchedUrl);
    if (!anchors.length) continue;
    add(a.matchedUrl, b.matchedUrl, e.type, e.sim, anchors, REASONS[e.type](a, b));
  }

  // 3. Page-level: closely related pages that never mention each other.
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (kinds.get(p.url) === 'utility') continue;
    let added = 0;
    for (const nb of pageNeighbors[i]) {
      if (added >= 3 || nb.sim < 0.55) break;
      const q = pages[nb.j];
      if (kinds.get(q.url) === 'utility') continue;
      // near-duplicates are a consolidation problem, not a linking opportunity
      if (nb.sim > 0.93) continue;
      const target = pageNode[nb.j] >= 0 ? nodes[pageNode[nb.j]] : null;
      const anchors = fitAnchors(target && target.matchedUrl === q.url && target.status === 'covered' ? anchorsFor(target) : [], q.url);
      if (!anchors.length) continue;
      const before = out.size;
      add(p.url, q.url, 'related', nb.sim, anchors, `These two pages cover closely related ground (${Math.round(nb.sim * 100)}% similar) but "${titleOf(p.url)}" does not link to "${titleOf(q.url)}" in its content.`);
      if (out.size > before) added++;
    }
  }

  // Cap per source page so no page is asked to carry a wall of links.
  const bySource = new Map<string, LinkSuggestion[]>();
  for (const s of out.values()) (bySource.get(s.from) ?? bySource.set(s.from, []).get(s.from)!).push(s);
  const final: LinkSuggestion[] = [];
  for (const list of bySource.values()) {
    list.sort((a, b) => b.score - a.score);
    final.push(...list.slice(0, 10));
  }
  const holdsAnchor = (l: LinkSuggestion) => l.snippet !== null && l.snippet.toLowerCase().includes(l.anchor.toLowerCase());
  for (const l of final) {
    // an ingredients or spec table is no place for a link
    if (l.snippet && !holdsAnchor(l) && (l.snippet.match(/\d[\d.,]*/g)?.length ?? 0) > 4) l.snippet = null;
  }
  // between equals, the ones whose anchor text is already on the page come first
  return final.sort((a, b) => b.score - a.score || Number(holdsAnchor(b)) - Number(holdsAnchor(a)));
}
