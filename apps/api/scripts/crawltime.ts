// Dev helper: time the crawler. Usage: node scripts/crawltime.ts <domain> [maxPages] [concurrency]
import { crawlSite } from '../src/engine/crawl.ts';
const t0 = Date.now();
let first = 0;
const res = await crawlSite(process.argv[2], {
  maxPages: Number(process.argv[3] ?? 40),
  concurrency: Number(process.argv[4] ?? 12),
  onProgress: (done) => {
    if (!first) {
      first = Date.now();
      console.log(`first page after ${first - t0} ms (robots + sitemaps + home)`);
    }
    if (done % 20 === 0) console.log(`${done} pages at ${Date.now() - t0} ms`);
  },
});
const ms = Date.now() - t0;
console.log(`${res.pages.length} pages, ${res.fetched} fetched, ${res.sitemapUrls} sitemap urls, ${res.skipped.length} skipped in ${ms} ms → ${(res.pages.length / ((ms - (first - t0)) / 1000)).toFixed(1)} pages/s after setup`);
const reasons: Record<string, number> = {};
for (const s of res.skipped) reasons[s.reason.replace(/ .*/, '')] = (reasons[s.reason.replace(/ .*/, '')] ?? 0) + 1;
console.log('skipped:', reasons);
process.exit(0);
