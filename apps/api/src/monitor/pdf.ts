import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import * as fontkit from 'fontkit';
import PDFDocument from 'pdfkit';
import { nice, niceRange } from './dates.ts';
import { REPORT_TYPES, type Report, type Section } from './reports.ts';

// the font of the app comes first, the second one has the alphabets the first does not have
const FONTS = ['libre-franklin', 'google-sans'].map((name) => ({ name, dir: join(dirname(createRequire(import.meta.url).resolve(`@fontsource/${name}/package.json`)), 'files') }));
const SUBSETS = ['latin', 'latin-ext', 'vietnamese', 'cyrillic', 'cyrillic-ext', 'greek', 'greek-ext', 'arabic', 'hebrew', 'devanagari', 'bengali', 'thai', 'armenian', 'georgian', 'symbols'];
interface Face {
  name: string;
  path: string;
  has: (cp: number) => boolean;
}
const faces: Record<400 | 700, Face[]> = { 400: [], 700: [] };
for (const w of [400, 700] as const)
  for (const { name, dir } of FONTS)
    for (const s of SUBSETS) {
      const path = join(dir, `${name}-${s}-${w}-normal.woff`);
      if (existsSync(path)) {
        let font: { hasGlyphForCodePoint: (cp: number) => boolean } | null = null;
        // most reports only ever need the first one, so the others are opened when a letter asks for them
        faces[w].push({ name: `${name}-${s}-${w}`, path, has: (cp) => (font ??= fontkit.openSync(path) as never as typeof font)!.hasGlyphForCodePoint(cp) });
      }
    }

const INK = '#10211e';
const SOFT = '#4b5f58';
const LINE = '#d6e5dc';
const WASH = '#f1f8f4';
const BRAND = '#0f7a4b';
const RAIL = '#0b2422';
const BAD = '#b3261e';
const M = 48;

export function reportPdf(r: Report, made: { at: number; by: string }): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: M, bottom: 56, left: M, right: M }, bufferPages: true, font: faces[400][0].path, info: { Title: `${r.project.name}: ${REPORT_TYPES[r.type]}`, Author: 'MapRank', Creator: 'MapRank', CreationDate: new Date(made.at) } });
  const out: Buffer[] = [];
  const finished = new Promise<Buffer>((ok, fail) => {
    doc.on('data', (d: Buffer) => out.push(d));
    doc.on('end', () => ok(Buffer.concat(out)));
    doc.on('error', fail);
  });
  const loaded = new Set<string>();
  const use = (f: Face) => {
    if (!loaded.has(f.name)) {
      doc.registerFont(f.name, f.path);
      loaded.add(f.name);
    }
    doc.font(f.name);
  };
  const W = doc.page.width - 2 * M;
  const bottom = () => doc.page.height - 56;

  /** Splits a line into pieces that one font file can draw each. */
  const pieces = (s: string, w: 400 | 700) => {
    const res: { f: Face; s: string }[] = [];
    for (const ch of s.replace(/[\r\n\t]+/g, ' ')) {
      const cp = ch.codePointAt(0)!;
      const f = faces[w].find((x) => x.has(cp));
      const c = f ? ch : '?';
      const face = f ?? faces[w][0];
      const last = res.at(-1);
      if (last && (last.f === face || (ch === ' ' && last))) last.s += c;
      else res.push({ f: face, s: c });
    }
    return res;
  };
  // measuring is the slow part, so each word is measured once at one size and scaled
  const sizes = new Map<string, number>();
  const wordWidth = (s: string, w: 400 | 700) => {
    let n = sizes.get(w + s);
    if (n === undefined) {
      doc.fontSize(100);
      n = pieces(s, w).reduce((sum, p) => {
        use(p.f);
        return sum + doc.widthOfString(p.s);
      }, 0);
      sizes.set(w + s, n);
    }
    return n;
  };
  const width = (s: string, size: number, w: 400 | 700) => (s.split(/( )/).reduce((n, x) => n + (x ? wordWidth(x, w) : 0), 0) * size) / 100;
  const wrap = (s: string, max: number, size: number, w: 400 | 700): string[] => {
    const lines: string[] = [];
    let line = '';
    for (let word of s.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (width(next, size, w) <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      // an address without spaces is cut where the column ends
      while (width(word, size, w) > max && word.length > 1) {
        let n = 0;
        for (let sum = 0; n < word.length - 1 && (sum += width(word[n], size, w)) <= max; ) n++;
        n = Math.max(1, n);
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  };
  const put = (s: string, x: number, y: number, size: number, w: 400 | 700, color: string, right?: number) => {
    let at = right === undefined ? x : right - width(s, size, w);
    doc.fontSize(size).fillColor(color);
    for (const p of pieces(s, w)) {
      use(p.f);
      doc.text(p.s, at, y, { lineBreak: false });
      at += doc.widthOfString(p.s);
    }
  };
  let y = 0;
  const room = (h: number) => {
    if (y + h <= bottom()) return;
    doc.addPage();
    y = M;
  };
  const para = (s: string, size: number, w: 400 | 700, color: string, gap = 6, x = M, max = W) => {
    for (const l of wrap(s, max, size, w)) {
      room(size * 1.45);
      put(l, x, y, size, w, color);
      y += size * 1.45;
    }
    y += gap;
  };

  // ── Head ────────────────────────────────────────────────────────────────────
  doc.rect(0, 0, doc.page.width, 132).fill(RAIL);
  put('MapRank', M, 30, 12, 700, '#b8f28a');
  wrap(REPORT_TYPES[r.type], W, 23, 700).slice(0, 1).forEach((l) => put(l, M, 52, 23, 700, '#ffffff'));
  const domain = r.project.domain.replace(/^https?:\/\//, '');
  put(wrap(domain && domain !== r.project.name ? `${r.project.name}, ${domain}` : r.project.name, W, 11, 400)[0], M, 88, 11, 400, '#d5e6df');
  y = 154;
  put('Period', M, y, 9, 400, SOFT);
  put(niceRange(r.period.from, r.period.to), M, y + 13, 11, 700, INK);
  put('Compared with', M + W / 3, y, 9, 400, SOFT);
  put(niceRange(r.period.prevFrom, r.period.prevTo), M + W / 3, y + 13, 11, 700, INK);
  put('Made', M + (W / 3) * 2, y, 9, 400, SOFT);
  put(`${nice(new Date(made.at).toISOString().slice(0, 10))} by ${made.by}`, M + (W / 3) * 2, y + 13, 11, 700, INK);
  y += 42;
  if (r.period.note) para(r.period.note, 9.5, 400, SOFT);
  para('Where the data comes from', 10, 700, INK, 2);
  for (const s of r.sources) para(`${s.label}: ${s.text}`, 9.5, 400, SOFT, 0);
  y += 14;

  // ── Sections ────────────────────────────────────────────────────────────────
  for (const s of r.sections) section(s);

  function section(s: Section) {
    room(96);
    doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.8).stroke(LINE);
    y += 14;
    para(s.title, 15, 700, INK, 0);
    para(s.source, 8.5, 400, SOFT, 6);
    const nothing = !s.stats?.length && !s.table?.rows.length && !s.text?.length;
    if (nothing) para(s.empty ?? 'Nothing to show.', 10, 400, INK, 10);
    for (const t of s.text ?? []) {
      const lines = wrap(t, W - 12, 10, 400);
      room(lines.length * 14.5);
      doc.circle(M + 2.5, y + 7, 1.7).fill(BRAND);
      for (const l of lines) {
        room(14.5);
        put(l, M + 12, y, 10, 400, INK);
        y += 14.5;
      }
      y += 3;
    }
    if (s.text?.length) y += 4;
    if (s.stats?.length) stats(s.stats);
    if (s.chart) line(s.chart);
    if (s.table?.rows.length) table(s.table);
    y += 10;
  }

  function stats(list: NonNullable<Section['stats']>) {
    const cols = 3;
    const w = W / cols;
    for (let i = 0; i < list.length; i += cols) {
      room(56);
      list.slice(i, i + cols).forEach((x, c) => {
        const at = M + c * w;
        put(wrap(x.label, w - 10, 9, 400)[0], at, y, 9, 400, SOFT);
        put(x.value, at, y + 12, 16, 700, INK);
        if (x.was !== null) {
          const lead = x.change ? `${x.change} ` : '';
          put(lead, at, y + 33, 9, 700, x.good === null ? SOFT : x.good ? BRAND : BAD);
          put(`before: ${x.was}`, at + (lead ? width(lead, 9, 700) + 2 : 0), y + 33, 9, 400, SOFT);
        }
      });
      y += 54;
    }
  }

  function line(c: NonNullable<Section['chart']>) {
    const h = 110;
    room(h + 40);
    put(c.label, M, y, 9, 700, INK);
    y += 16;
    const max = Math.max(1, ...c.points.map((p) => p.value));
    const left = M + 34;
    const w = W - 34;
    for (const f of [0, 0.5, 1]) {
      const at = y + h - h * f;
      doc.moveTo(left, at).lineTo(left + w, at).lineWidth(0.5).stroke(LINE);
      put(Math.round(max * f).toLocaleString('en-US'), M, at - 5, 8, 400, SOFT, left - 6);
    }
    c.points.forEach((p, i) => {
      const px = left + (i / (c.points.length - 1)) * w;
      const py = y + h - (p.value / max) * h;
      if (i) doc.lineTo(px, py);
      else doc.moveTo(px, py);
    });
    doc.lineWidth(1.6).lineJoin('round').stroke(BRAND);
    y += h + 6;
    put(nice(c.points[0].date), left, y, 8, 400, SOFT);
    put(nice(c.points.at(-1)!.date), left, y, 8, 400, SOFT, left + w);
    y += 22;
  }

  function table(t: NonNullable<Section['table']>) {
    const size = 8.5;
    const pad = 5;
    // columns get the room their longest text asks for, shared out when it does not fit
    const want = t.head.map((h, i) => Math.min(230, Math.max(width(h, size, 700), ...t.rows.map((r2) => width(r2[i] ?? '', size, 400)))) + 2 * pad);
    const floor = t.head.map((h, i) => Math.min(want[i], Math.max(46, ...h.split(' ').map((x) => width(x, size, 700) + 2 * pad), ...t.rows.map((r2) => Math.min(80, Math.max(0, ...(r2[i] ?? '').split(' ').map((x) => width(x, size, 400))) + 2 * pad)))));
    const sum = want.reduce((a, b) => a + b, 0);
    let ws = want.map((x) => (x / sum) * W);
    if (sum > W) {
      const spare = W - floor.reduce((a, b) => a + b, 0);
      const over = want.map((x, i) => x - floor[i]);
      const total = over.reduce((a, b) => a + b, 0) || 1;
      ws = floor.map((f, i) => f + (over[i] / total) * spare);
    }
    const xs = ws.map((_, i) => M + ws.slice(0, i).reduce((a, b) => a + b, 0));
    const row = (cells: string[], head: boolean) => {
      const lines = cells.map((c, i) => wrap(c, ws[i] - 2 * pad, size, head ? 700 : 400).slice(0, 4));
      const h = Math.max(...lines.map((l) => l.length)) * 12 + 8;
      if (y + h > bottom()) {
        doc.addPage();
        y = M;
        if (!head) row(t.head, true);
      }
      if (head) doc.rect(M, y, W, h).fill(WASH);
      lines.forEach((ls, i) => ls.forEach((l, k) => put(l, xs[i] + pad, y + 4 + k * 12, size, head ? 700 : 400, INK, t.align?.[i] === 'r' ? xs[i] + ws[i] - pad : undefined)));
      y += h;
      doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).stroke(LINE);
    };
    room(60);
    row(t.head, true);
    for (const r2 of t.rows) row(r2, false);
    y += 8;
  }

  // ── Foot of every page ──────────────────────────────────────────────────────
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    put(wrap(`${r.project.name}, ${REPORT_TYPES[r.type]}`, W - 80, 8, 400)[0], M, doc.page.height - 34, 8, 400, SOFT);
    put(`Page ${i + 1} of ${count}`, M, doc.page.height - 34, 8, 400, SOFT, M + W);
  }
  doc.end();
  return finished;
}
