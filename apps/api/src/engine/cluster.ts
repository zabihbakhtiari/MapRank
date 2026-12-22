import { Mat, breathe, centroid, dot } from './vec.ts';

export interface ClusterOptions {
  threshold: number; // similarity needed to share a page
  joinThreshold: number; // similarity needed for a leftover keyword to join an existing cluster
  mergeThreshold: number; // centroid similarity at which two clusters are one topic
  maxSize: number;
}

/**
 * Groups keywords that should be answered by the same page.
 * Greedy community detection on the similarity graph, then one reassignment pass to the nearest centroid.
 * Returns clusters as arrays of row indices, largest first.
 */
export async function clusterKeywords(mat: Mat, weights: number[], opts: ClusterOptions, signal?: AbortSignal): Promise<number[][]> {
  const n = mat.n;
  if (n === 0) return [];
  const neighbors: { j: number; sim: number }[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = Mat.sim(mat, i, mat, j);
      if (s >= opts.threshold) {
        neighbors[i].push({ j, sim: s });
        neighbors[j].push({ j: i, sim: s });
      }
    }
    if (i % 96 === 0) {
      if (signal?.aborted) throw new Error('cancelled');
      await breathe();
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => neighbors[b].length - neighbors[a].length || weights[b] - weights[a]);
  const assigned = new Int32Array(n).fill(-1);
  let clusters: number[][] = [];
  for (const i of order) {
    if (assigned[i] >= 0) continue;
    const members = [i];
    const free = neighbors[i].filter((x) => assigned[x.j] < 0).sort((a, b) => b.sim - a.sim);
    for (const x of free) {
      if (members.length >= opts.maxSize) break;
      members.push(x.j);
    }
    const id = clusters.length;
    for (const m of members) assigned[m] = id;
    clusters.push(members);
  }

  // Reassignment: a keyword grabbed by a big early cluster may sit closer to another one.
  const multi = clusters.map((c, id) => ({ id, c })).filter((x) => x.c.length > 1);
  if (multi.length) {
    const cents = new Mat(multi.length, mat.dim);
    multi.forEach((x, k) => cents.setRow(k, centroid(mat, x.c)));
    const next: number[][] = multi.map(() => []);
    const singles: number[] = [];
    for (let i = 0; i < n; i++) {
      let best = -1;
      let bestSim = -1;
      for (let k = 0; k < multi.length; k++) {
        const s = Mat.sim(mat, i, cents, k);
        if (s > bestSim) {
          bestSim = s;
          best = k;
        }
      }
      const wasMulti = clusters[assigned[i]].length > 1;
      if (best >= 0 && bestSim >= (wasMulti ? opts.joinThreshold - 0.05 : opts.joinThreshold) && next[best].length < opts.maxSize * 1.5) next[best].push(i);
      else singles.push(i);
      if (i % 256 === 0) await breathe();
    }
    clusters = [...next.filter((c) => c.length > 0), ...singles.map((i) => [i])];
  }

  // Merge pass: reworded variants of one search ("sourdough with starter" / "starter for sourdough")
  // can land in separate clusters. If the centroids agree, they are one page.
  for (let round = 0; round < 3; round++) {
    const cm = new Mat(clusters.length, mat.dim);
    clusters.forEach((c, k) => cm.setRow(k, centroid(mat, c)));
    const parent = clusters.map((_, k) => k);
    const size = clusters.map((c) => c.length);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    const pairs: { a: number; b: number; s: number }[] = [];
    for (let a = 0; a < clusters.length; a++) {
      for (let b = a + 1; b < clusters.length; b++) {
        const s = Mat.sim(cm, a, cm, b);
        if (s >= opts.mergeThreshold) pairs.push({ a, b, s });
      }
      if (a % 128 === 0) await breathe();
    }
    if (!pairs.length) break;
    pairs.sort((x, y) => y.s - x.s);
    let merged = 0;
    for (const p of pairs) {
      const ra = find(p.a);
      const rb = find(p.b);
      if (ra === rb || size[ra] + size[rb] > opts.maxSize * 2) continue;
      parent[rb] = ra;
      size[ra] += size[rb];
      merged++;
    }
    if (!merged) break;
    const groups = new Map<number, number[]>();
    clusters.forEach((c, k) => {
      const r = find(k);
      groups.set(r, [...(groups.get(r) ?? []), ...c]);
    });
    clusters = [...groups.values()];
  }

  return clusters.sort((a, b) => b.length - a.length);
}

/**
 * Groups page-level clusters into the pillars of the map.
 * Seeds are the highest-demand clusters that are clearly different from each other, so a pillar is
 * always anchored on a topic people search for. Spherical k-means then assigns the rest.
 * `minSize` filters which clusters may anchor a pillar. Returns a pillar index per cluster.
 */
export function groupPillars(cents: Mat, demand: number[], sizes: number[], k: number): number[] {
  const n = cents.n;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => demand[b] - demand[a]);
  const seeds: number[] = [];
  // relax the requirements step by step until there are enough distinct anchors
  for (const pass of [
    { minSize: 3, maxSim: 0.25 },
    { minSize: 2, maxSim: 0.35 },
    { minSize: 1, maxSim: 0.5 },
    { minSize: 1, maxSim: 2 },
  ]) {
    for (const i of order) {
      if (seeds.length >= k) break;
      if (seeds.includes(i) || sizes[i] < pass.minSize) continue;
      if (seeds.every((s) => Mat.sim(cents, i, cents, s) < pass.maxSim)) seeds.push(i);
    }
    if (seeds.length >= k) break;
  }

  let centers: Float32Array[] = seeds.map((s) => cents.row(s).slice());
  const assign = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 25; iter++) {
    let changed = 0;
    for (let i = 0; i < n; i++) {
      const row = cents.row(i);
      let best = 0;
      let bestSim = -2;
      for (let c = 0; c < centers.length; c++) {
        const s = dot(row, centers[c]);
        if (s > bestSim) {
          bestSim = s;
          best = c;
        }
      }
      if (assign[i] !== best) {
        assign[i] = best;
        changed++;
      }
    }
    centers = centers.map((old, c) => {
      const idx: number[] = [];
      const w: number[] = [];
      for (let i = 0; i < n; i++)
        if (assign[i] === c) {
          idx.push(i);
          w.push(1 + Math.log1p(demand[i]));
        }
      return idx.length ? centroid(cents, idx, w) : old;
    });
    if (!changed && iter > 0) break;
  }

  // A pillar with a single topic is not a pillar: fold it into its nearest neighbour.
  for (let guard = 0; guard < centers.length; guard++) {
    const counts = new Array<number>(centers.length).fill(0);
    for (const a of assign) counts[a]++;
    const alive = counts.filter((c) => c > 0).length;
    if (alive <= 2) break;
    const tiny = counts.findIndex((c) => c === 1);
    if (tiny < 0) break;
    let best = -1;
    let bestSim = -2;
    for (let c = 0; c < centers.length; c++) {
      if (c === tiny || counts[c] === 0) continue;
      const s = dot(centers[tiny], centers[c]);
      if (s > bestSim) {
        bestSim = s;
        best = c;
      }
    }
    if (best < 0) break;
    for (let i = 0; i < n; i++) if (assign[i] === tiny) assign[i] = best;
  }

  // Renumber so pillar ids are dense.
  const remap = new Map<number, number>();
  return assign.map((a) => {
    if (!remap.has(a)) remap.set(a, remap.size);
    return remap.get(a)!;
  });
}
