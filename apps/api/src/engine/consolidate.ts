import type { MapNode, MergeSuggestion, PageRecord } from '../types.ts';
import { COVERED } from './map.ts';
import { contentTokens, jaccard, shortId, stems } from './text.ts';
import type { LinkGraph } from './links.ts';
import type { Neighbor } from './vec.ts';

export interface ConsolidateInput {
  pages: PageRecord[];
  pageNeighbors: Neighbor[][];
  pageNode: Int32Array;
  pageScore: Float32Array;
  nodes: MapNode[];
  kinds: Map<string, 'content' | 'utility'>;
  cleanTitles: Map<string, string>;
  graph: LinkGraph;
  rankedCount: Map<string, number>;
  homeUrl: string;
  lexicalOnly: boolean;
}

const THIN_WORDS = 250;

/**
 * Finds pages that should be combined, sharpened or folded into a stronger page.
 * - merge: same topic and same job, one page should survive
 * - differentiate: overlapping pages that each have a reason to exist (incl. template sets such as city pages)
 * - expand-or-fold: thin pages that cannot hold a topic on their own
 */
export function findConsolidations(input: ConsolidateInput): MergeSuggestion[] {
  const { pages, pageNeighbors, pageNode, pageScore, nodes, kinds, cleanTitles, graph, rankedCount, homeUrl } = input;
  const n = pages.length;
  const eligible = pages.map((p) => kinds.get(p.url) !== 'utility' && p.url !== homeUrl);
  const titleToks = pages.map((p) => contentTokens(cleanTitles.get(p.url) ?? p.title));
  const titleStems = pages.map((p) => new Set(stems(`${cleanTitles.get(p.url) ?? p.title} ${p.h1}`)));

  // Template sets: titles that are identical except for one word (city, model, year...).
  const skeleton = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (!eligible[i]) continue;
    const t = titleToks[i];
    if (t.length < 3) continue;
    for (let k = 0; k < t.length; k++) {
      const key = t.filter((_, x) => x !== k).join(' ') + '#' + k;
      (skeleton.get(key) ?? skeleton.set(key, []).get(key)!).push(i);
    }
  }
  const templateOf = new Int32Array(n).fill(-1);
  const templates: number[][] = [];
  for (const group of [...skeleton.values()].sort((a, b) => b.length - a.length)) {
    const fresh = [...new Set(group)].filter((i) => templateOf[i] < 0);
    if (fresh.length < 4) continue;
    for (const i of fresh) templateOf[i] = templates.length;
    templates.push(fresh);
  }

  const info = (i: number) => ({
    url: pages[i].url,
    title: cleanTitles.get(pages[i].url) ?? pages[i].title,
    wordCount: pages[i].wordCount,
    inlinks: graph.inlinks[i],
    rankedKeywords: rankedCount.get(pages[i].url) ?? 0,
    code: pageNode[i] >= 0 && input.pageScore[i] >= 0.48 ? nodes[pageNode[i]].code : null,
  });
  const strength = (i: number) => (rankedCount.get(pages[i].url) ?? 0) * 40 + graph.inlinks[i] * 3 + Math.min(pages[i].wordCount, 3000) / 100 + graph.pagerank[i] * 500 - pages[i].url.length / 50;

  // Union-find over merge pairs so a chain of duplicates becomes one group.
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const groupSim = new Map<number, number>();
  const groupWhy = new Map<number, string>();
  const differentiate: { a: number; b: number; sim: number; sameTopic: boolean }[] = [];
  /** Titles that differ by one swapped word ("walnut" vs "sesame") are variants of a recipe or product, not duplicates. */
  const isVariant = (i: number, j: number) => {
    const a = titleToks[i];
    const b = titleToks[j];
    if (a.length !== b.length || a.length < 3) return false;
    const diff = a.map((t, k) => (t === b[k] ? -1 : k)).filter((k) => k >= 0);
    if (diff.length !== 1) return false;
    const [x, y] = [a[diff[0]], b[diff[0]]];
    return !x.startsWith(y) && !y.startsWith(x);
  };

  const mergeAt = input.lexicalOnly ? 0.8 : 0.9;
  const mergeWithTitle = input.lexicalOnly ? 0.6 : 0.78;

  for (let i = 0; i < n; i++) {
    if (!eligible[i]) continue;
    for (const nb of pageNeighbors[i]) {
      const j = nb.j;
      if (j <= i || !eligible[j]) continue;
      if (templateOf[i] >= 0 && templateOf[i] === templateOf[j]) continue;
      const tj = jaccard(titleStems[i], titleStems[j]);
      const sameTopic = pageNode[i] >= 0 && pageNode[i] === pageNode[j] && pageScore[i] >= COVERED && pageScore[j] >= COVERED;
      let why = '';
      const variant = isVariant(i, j);
      if (nb.sim >= mergeAt + (variant ? 0.04 : 0)) why = `The two pages say almost the same thing (${Math.round(nb.sim * 100)}% similar content).`;
      else if (!variant && nb.sim >= mergeWithTitle && tj >= 0.5) why = `Similar content (${Math.round(nb.sim * 100)}%) and near-identical titles, so both pages chase the same search.`;
      else if (!variant && sameTopic && nb.sim >= 0.82) why = `Both pages are the best match for the same topic, "${nodes[pageNode[i]].title}", and their content is ${Math.round(nb.sim * 100)}% similar.`;
      if (why) {
        const ra = find(i);
        const rb = find(j);
        if (ra !== rb) parent[rb] = ra;
        const root = find(i);
        groupSim.set(root, Math.max(groupSim.get(root) ?? 0, groupSim.get(ra) ?? 0, groupSim.get(rb) ?? 0, nb.sim));
        if (!groupWhy.has(root)) groupWhy.set(root, groupWhy.get(ra) ?? groupWhy.get(rb) ?? why);
      } else if ((nb.sim >= 0.74 && tj >= 0.34) || (sameTopic && nb.sim >= 0.7)) {
        differentiate.push({ a: i, b: j, sim: nb.sim, sameTopic });
      }
    }
  }

  const out: MergeSuggestion[] = [];
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (r === i && !groupSim.has(r)) continue;
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(i);
  }
  const merged = new Set<number>();
  for (const [root, members] of groups) {
    if (members.length < 2) continue;
    members.sort((a, b) => strength(b) - strength(a));
    const keep = members[0];
    const others = members.slice(1);
    members.forEach((m) => merged.add(m));
    const sim = groupSim.get(root) ?? 0;
    const inbound = others.reduce((s, m) => s + graph.inlinks[m], 0);
    const topic = pageNode[keep] >= 0 ? nodes[pageNode[keep]].title : null;
    out.push({
      id: 'm_' + shortId(members.map((m) => pages[m].url).sort().join('|')),
      action: 'merge',
      keepUrl: pages[keep].url,
      keepTitle: cleanTitles.get(pages[keep].url) ?? pages[keep].title,
      pages: members.map(info),
      similarity: Math.round(sim * 100) / 100,
      reason: groupWhy.get(root) ?? '',
      steps: [
        `Keep ${new URL(pages[keep].url).pathname} as the single page for this topic. It is the strongest of the group by rankings, internal links and depth.`,
        `Move anything unique from the other ${others.length === 1 ? 'page' : `${others.length} pages`} into it, then rewrite the title and H1 around one clear search intent.`,
        `301 redirect ${others.map((m) => new URL(pages[m].url).pathname).join(', ')} to the kept page.`,
        inbound > 0 ? `Update the ${inbound} internal link${inbound === 1 ? '' : 's'} that point at the retired URLs so they go straight to the kept page.` : 'No internal links point at the retired URLs, so there is nothing else to update.',
        'Remove the retired URLs from the XML sitemap.',
      ],
      topic,
      score: Math.round(Math.min(1, 0.5 + 0.35 * sim + 0.05 * Math.min(3, others.length)) * 100),
    });
  }

  for (const [t, members] of templates.entries()) {
    if (members.length < 4) continue;
    // only report template sets whose bodies really are near copies of each other
    const set = new Set(members);
    let close = 0;
    let maxSim = 0;
    for (const i of members)
      for (const nb of pageNeighbors[i])
        if (set.has(nb.j) && nb.sim >= 0.8) {
          close++;
          maxSim = Math.max(maxSim, nb.sim);
        }
    if (close < members.length) continue;
    const sorted = [...members].sort((a, b) => strength(b) - strength(a));
    out.push({
      id: 'm_' + shortId('tpl|' + sorted.map((m) => pages[m].url).sort().join('|')),
      action: 'differentiate',
      keepUrl: pages[sorted[0]].url,
      keepTitle: `${members.length} template pages like "${cleanTitles.get(pages[sorted[0]].url) ?? pages[sorted[0]].title}"`,
      pages: sorted.slice(0, 12).map(info),
      similarity: Math.round(maxSim * 100) / 100,
      reason: `${members.length} pages share one template and differ by a single word in the title (for example a city or model name), with near-identical body text.`,
      steps: [
        'Keep a separate page only where people really search for that variant. Check each one has its own demand.',
        'Give every kept page unique substance: local details, specific examples, prices, photos, FAQs. Changing only the name is not enough.',
        'Fold variants with no demand of their own into one parent page and 301 redirect them.',
        'Link the kept variants from the parent hub page so they are not orphaned.',
      ],
      topic: null,
      score: Math.round(Math.min(1, 0.45 + 0.03 * Math.min(10, members.length)) * 100),
    });
    void t;
  }

  const seenPair = new Set<string>();
  for (const d of differentiate.sort((a, b) => b.sim - a.sim)) {
    if (merged.has(d.a) && merged.has(d.b) && find(d.a) === find(d.b)) continue;
    const key = `${d.a}|${d.b}`;
    if (seenPair.has(key) || seenPair.size >= 150) continue;
    seenPair.add(key);
    const [a, b] = strength(d.a) >= strength(d.b) ? [d.a, d.b] : [d.b, d.a];
    out.push({
      id: 'm_' + shortId('diff|' + [pages[a].url, pages[b].url].sort().join('|')),
      action: 'differentiate',
      keepUrl: pages[a].url,
      keepTitle: cleanTitles.get(pages[a].url) ?? pages[a].title,
      pages: [info(a), info(b)],
      similarity: Math.round(d.sim * 100) / 100,
      reason: d.sameTopic
        ? `Both pages are the closest match for the same topic, "${nodes[pageNode[a]].title}" (${Math.round(d.sim * 100)}% similar). Search engines have to guess which one to rank for it.`
        : `These pages overlap (${Math.round(d.sim * 100)}% similar, related titles) but are not duplicates. Left as they are, they can swap places in the results for the same searches.`,
      steps: [
        'Decide the one search intent each page owns and rewrite title, H1 and intro to say it plainly.',
        'Move sections that belong to the other page across, so the overlap shrinks.',
        'Link each page to the other with a descriptive anchor so their relationship is explicit.',
        'If you cannot name a different intent for each page, merge them instead.',
      ],
      topic: pageNode[a] >= 0 ? nodes[pageNode[a]].title : null,
      score: Math.round(Math.min(1, 0.3 + 0.4 * d.sim + (d.sameTopic ? 0.08 : 0)) * 100),
    });
  }

  // Thin pages: too little content to hold a topic.
  const thin: number[] = [];
  for (let i = 0; i < n; i++) if (eligible[i] && !merged.has(i) && pages[i].wordCount < THIN_WORDS) thin.push(i);
  const mostlyEmpty = thin.length > n * 0.6;
  if (!mostlyEmpty) {
    const urlIdx = new Map(pages.map((p, i) => [p.url, i]));
    const nodeById = new Map(nodes.map((x) => [x.id, x]));
    for (const i of thin.slice(0, 300)) {
      const node = pageNode[i] >= 0 ? nodes[pageNode[i]] : null;
      const hub = node?.parentId ? nodeById.get(node.parentId) : null;
      let target = hub?.matchedUrl && hub.matchedUrl !== pages[i].url ? urlIdx.get(hub.matchedUrl) : undefined;
      if (target === undefined) target = pageNeighbors[i].find((nb) => eligible[nb.j] && pages[nb.j].wordCount >= THIN_WORDS * 2)?.j;
      const list = target !== undefined ? [info(i), info(target)] : [info(i)];
      out.push({
        id: 'm_' + shortId('thin|' + pages[i].url),
        action: 'expand-or-fold',
        keepUrl: target !== undefined ? pages[target].url : pages[i].url,
        keepTitle: cleanTitles.get(pages[i].url) ?? pages[i].title,
        pages: list,
        similarity: 0,
        reason: `Only ${pages[i].wordCount} words of main content. A page this thin rarely earns rankings and weakens the section it sits in.`,
        steps:
          target !== undefined
            ? [
                `If this topic has its own search demand, expand the page until it fully answers the search${node ? ` for "${node.primaryKeyword}"` : ''}.`,
                `Otherwise fold it into ${new URL(pages[target].url).pathname} as a section and 301 redirect this URL there.`,
                'Update internal links that point here.',
              ]
            : ['Expand the page until it fully answers one search intent, or remove it and redirect to the closest relevant page.'],
        topic: node?.title ?? null,
        score: Math.round(Math.min(1, 0.25 + (rankedCount.get(pages[i].url) ? 0.2 : 0) + 0.1 * Math.min(3, graph.inlinks[i] / 5)) * 100),
      });
    }
  }

  return out.sort((a, b) => b.score - a.score);
}
