// Experiment: compare clustering settings on a live keyword set. Run: node scripts/tune.ts "puppy training"
import { embedTexts } from '../src/engine/embed.ts';
import { expandKeywords } from '../src/engine/expand.ts';
import { clusterKeywords } from '../src/engine/cluster.ts';
import { Mat, normalize, centroid, dot } from '../src/engine/vec.ts';

const seed = process.argv[2] ?? 'puppy training';
const thresholds = (process.argv[3] ?? '0.5,0.58,0.66').split(',').map(Number);
const r = await expandKeywords([seed], { gl: 'us', lang: 'en' });
const kws = r.suggestions.sort((a, b) => b.weight - a.weight).map((s) => s.kw);
console.log(`${kws.length} keywords, ${r.failed}/${r.requests} lookups failed`);

const t0 = Date.now();
const places = ['new york', 'london', 'chicago', 'los angeles', 'texas', 'california', 'toronto', 'sydney', 'dubai', 'mumbai', 'florida', 'uk'];
const { mat } = await embedTexts([seed, ...places.map((p) => `${seed} ${p}`), ...kws]);
console.log(`embedded in ${Date.now() - t0} ms`);
const dim = mat.dim;
const central = mat.row(0);
const kwMat = new Mat(kws.length, dim, mat.data.subarray((1 + places.length) * dim));

const rootish = kws.filter((_, i) => dot(kwMat.row(i), central) >= 0.88);
console.log('root-like:', rootish.join(' | '));

// centre: remove what every keyword has in common
const mu = new Float32Array(dim);
for (let i = 0; i < kws.length; i++) {
  const row = kwMat.row(i);
  for (let d = 0; d < dim; d++) mu[d] += row[d] / kws.length;
}
const centred = new Mat(kws.length, dim);
for (let i = 0; i < kws.length; i++) {
  const v = kwMat.row(i).slice();
  for (let d = 0; d < dim; d++) v[d] -= mu[d];
  centred.setRow(i, normalize(v));
}
const geo = new Float32Array(dim);
for (let p = 0; p < places.length; p++) {
  const v = mat.row(1 + p).slice();
  for (let d = 0; d < dim; d++) geo[d] += v[d] - mu[d];
}
normalize(geo);
const geoSim = kws.map((_, i) => dot(centred.row(i), geo));
const ranked = kws.map((k, i) => ({ k, s: geoSim[i] })).sort((a, b) => b.s - a.s);
console.log('\nmost geo-like:', ranked.slice(0, 25).map((x) => `${x.k} ${x.s.toFixed(2)}`).join(' | '));
console.log('\naround 0.3:', ranked.filter((x) => x.s < 0.36 && x.s > 0.24).slice(0, 40).map((x) => `${x.k} ${x.s.toFixed(2)}`).join(' | '));

for (const th of thresholds) {
  const clusters = await clusterKeywords(centred, kws.map(() => 1), { threshold: th, joinThreshold: th - 0.04, mergeThreshold: 0.62, maxSize: 40 });
  const multi = clusters.filter((c) => c.length > 1);
  console.log(`\n=== centred threshold ${th}: ${clusters.length} clusters, ${multi.length} multi, ${clusters.length - multi.length} singles, largest ${clusters[0].length}`);
  for (const c of clusters.slice(0, 22)) {
    const cent = centroid(centred, c);
    const g = dot(cent, geo);
    console.log(`  [${c.length}] geo ${g.toFixed(2)} :: ${c.slice(0, 7).map((i) => kws[i]).join(' | ')}`);
  }
}
process.exit(0);
