/** Row-major matrix of L2-normalised vectors in one contiguous buffer. */
export class Mat {
  data: Float32Array;
  n: number;
  dim: number;

  constructor(n: number, dim: number, data?: Float32Array) {
    this.n = n;
    this.dim = dim;
    this.data = data ?? new Float32Array(n * dim);
  }

  row(i: number): Float32Array {
    return this.data.subarray(i * this.dim, (i + 1) * this.dim);
  }

  setRow(i: number, v: Float32Array): void {
    this.data.set(v, i * this.dim);
  }

  /** Cosine similarity between rows of two matrices (vectors are unit length). */
  static sim(a: Mat, i: number, b: Mat, j: number): number {
    const d = a.dim;
    const x = a.data;
    const y = b.data;
    let p = i * d;
    let q = j * d;
    const end = p + d - (d % 4);
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    for (; p < end; p += 4, q += 4) {
      s0 += x[p] * y[q];
      s1 += x[p + 1] * y[q + 1];
      s2 += x[p + 2] * y[q + 2];
      s3 += x[p + 3] * y[q + 3];
    }
    for (const stop = i * d + d; p < stop; p++, q++) s0 += x[p] * y[q];
    return s0 + s1 + s2 + s3;
  }

  subset(idx: number[]): Mat {
    const m = new Mat(idx.length, this.dim);
    for (let k = 0; k < idx.length; k++) m.setRow(k, this.row(idx[k]));
    return m;
  }
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function normalize(v: Float32Array): Float32Array {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const n = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

/** Normalised mean of the given rows. */
export function centroid(m: Mat, idx: number[], weights?: number[]): Float32Array {
  const out = new Float32Array(m.dim);
  for (let k = 0; k < idx.length; k++) {
    const r = m.row(idx[k]);
    const w = weights ? weights[k] : 1;
    for (let d = 0; d < m.dim; d++) out[d] += r[d] * w;
  }
  return normalize(out);
}

/** Gives the event loop a turn so progress events and other requests are not starved. */
export function breathe(): Promise<void> {
  return new Promise((r) => setImmediate(r));
}

export interface Neighbor {
  j: number;
  sim: number;
}

/** Exact top-k neighbours for every row. O(n^2 * dim), yields between row blocks. */
export async function topNeighbors(m: Mat, k: number, minSim: number, onProgress?: (done: number) => void): Promise<Neighbor[][]> {
  const n = m.n;
  const out: Neighbor[][] = Array.from({ length: n }, () => []);
  const push = (list: Neighbor[], j: number, sim: number) => {
    if (list.length < k) {
      list.push({ j, sim });
      if (list.length === k) list.sort((a, b) => a.sim - b.sim);
    } else if (sim > list[0].sim) {
      // list is kept ascending once full; replace the weakest and bubble up
      list[0] = { j, sim };
      let p = 0;
      while (p + 1 < k && list[p].sim > list[p + 1].sim) {
        const t = list[p];
        list[p] = list[p + 1];
        list[p + 1] = t;
        p++;
      }
    }
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = Mat.sim(m, i, m, j);
      if (s < minSim) continue;
      push(out[i], j, s);
      push(out[j], i, s);
    }
    if (i % 64 === 0) {
      onProgress?.(i);
      await breathe();
    }
  }
  for (const list of out) list.sort((a, b) => b.sim - a.sim);
  return out;
}
