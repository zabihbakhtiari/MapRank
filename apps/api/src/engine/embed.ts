import { join } from 'node:path';
import { DATA_DIR, EMBED_MODEL } from '../config.ts';
import { store } from '../db.ts';
import { sha1, tokens } from './text.ts';
import { Mat, breathe, normalize } from './vec.ts';

const DIM = 384;
type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array; dims: number[] }>;

let extractor: Promise<Extractor | null> | null = null;
let engine = 'pending';
let loadError: string | null = null;

/** Loads the local ONNX model once. Falls back to hashed n-gram vectors if it cannot be loaded. */
function getExtractor(): Promise<Extractor | null> {
  extractor ??= (async () => {
    try {
      if (EMBED_MODEL === 'off') throw new Error('The meaning model is switched off.');
      const tf = await import('@huggingface/transformers');
      tf.env.cacheDir = join(DATA_DIR, 'models');
      const pipe = await tf.pipeline('feature-extraction', EMBED_MODEL, { dtype: 'q8' });
      engine = EMBED_MODEL;
      return pipe as unknown as Extractor;
    } catch (e) {
      loadError = (e as Error).message;
      engine = 'lexical-hash';
      return null;
    }
  })();
  return extractor;
}

export function embedderStatus(): { engine: string; error: string | null } {
  return { engine, error: loadError };
}

export function warmEmbedder(): void {
  void getExtractor();
}

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Feature-hashed bag of words and character trigrams. Lexical only, used when the model is unavailable. */
function hashEmbed(text: string): Float32Array {
  const v = new Float32Array(DIM);
  const toks = tokens(text);
  const add = (feature: string, w: number) => {
    const h = fnv(feature);
    v[h % DIM] += h & 0x80000000 ? -w : w;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    add('w:' + t, 1);
    if (i + 1 < toks.length) add('b:' + t + ' ' + toks[i + 1], 0.7);
    const padded = `^${t}$`;
    for (let c = 0; c + 3 <= padded.length; c++) add('c:' + padded.slice(c, c + 3), 0.35);
  }
  return normalize(v);
}

export interface EmbedResult {
  mat: Mat;
  engine: string;
  cached: number;
}

/** Embeds texts into unit vectors. Results are cached on disk by content hash, so re-runs are near instant. */
export async function embedTexts(texts: string[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<EmbedResult> {
  const pipe = await getExtractor();
  const prefix = pipe ? EMBED_MODEL : 'lexical-hash';
  const mat = new Mat(texts.length, DIM);
  const keys = texts.map((t) => sha1(prefix + '\n' + t));
  const missing: number[] = [];
  for (let i = 0; i < texts.length; i++) {
    const hit = store.getVec(keys[i]);
    if (hit && hit.length === DIM) mat.setRow(i, hit);
    else missing.push(i);
  }
  const cached = texts.length - missing.length;
  onProgress?.(cached, texts.length);

  if (!pipe) {
    for (const i of missing) mat.setRow(i, hashEmbed(texts[i]));
    return { mat, engine: prefix, cached };
  }

  // Similar lengths in one batch means less padding, which is most of the cost on CPU.
  missing.sort((a, b) => texts[a].length - texts[b].length);
  const BATCH = 32;
  let done = cached;
  for (let s = 0; s < missing.length; s += BATCH) {
    if (signal?.aborted) throw new Error('cancelled');
    const idx = missing.slice(s, s + BATCH);
    const out = await pipe(
      idx.map((i) => texts[i] || ' '),
      { pooling: 'mean', normalize: true },
    );
    const fresh: { key: string; vec: Float32Array }[] = [];
    for (let k = 0; k < idx.length; k++) {
      const vec = out.data.slice(k * DIM, (k + 1) * DIM);
      mat.setRow(idx[k], vec);
      fresh.push({ key: keys[idx[k]], vec });
    }
    store.putVecs(fresh);
    done += idx.length;
    onProgress?.(done, texts.length);
    await breathe();
  }
  return { mat, engine: prefix, cached };
}

export async function embedOne(text: string): Promise<Float32Array> {
  const { mat } = await embedTexts([text]);
  return mat.row(0).slice();
}
