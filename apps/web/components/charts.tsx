"use client";

import { ArrowDown, ArrowUp, ChartColumn, Minus, Table2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { fmt } from "@/lib/api";

/** Four colours that stay apart for colour-blind readers, always handed out in this order. */
export const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];

/** The width a chart really has, so its text is never stretched. */
export function useWidth() {
  const [w, setW] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const o = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Round numbers from zero, three or four of them. */
function scale(top: number): number[] {
  const raw = Math.max(top, 1) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((n) => n * mag).find((n) => n >= raw)!);
  const out = [0];
  while (out.at(-1)! < top || out.length < 2) out.push(out.at(-1)! + step);
  return out;
}

const LG = ["", "lg:col-span-1", "lg:col-span-2"];
const XL = ["", "xl:col-span-1", "xl:col-span-2", "xl:col-span-3"];
const WIDE = ["", "wide:col-span-1", "wide:col-span-2", "wide:col-span-3", "wide:col-span-4"];
/** How many columns a card takes in a grid of two, three and four columns. */
export const span = (lg: number, xl: number, wide: number) => `${LG[lg]} ${XL[xl]} ${WIDE[wide]}`;
/** Lets the last card take what is left of its row. `cells` counts every other card in the grid. */
export const rest = (cells: number) => span(2 - (cells % 2), 3 - (cells % 3), 4 - (cells % 4));
/** Two, three or four columns. A small card moves up when a wide one leaves a hole before it. */
export const GRID = "grid grid-flow-dense gap-4 *:min-w-0 lg:grid-cols-2 xl:grid-cols-3 wide:grid-cols-4";

// ── Frame ─────────────────────────────────────────────────────────────────────
export interface Rows {
  head: string[];
  rows: (string | number)[][];
}
/** A card with a line under its title. Charts can be swapped for a table with the same numbers. */
export function ChartCard({ title, note, side, table, legend, className = "", children }: { title: string; note?: ReactNode; side?: ReactNode; table?: Rows; legend?: ReactNode; className?: string; children: ReactNode }) {
  const [plain, setPlain] = useState(false);
  return (
    <section className={`panel flex flex-col overflow-hidden ${className}`} aria-label={title}>
      <div className="panel-head !flex-nowrap">
        <div className="min-w-0">
          <h2 className="panel-title truncate">{title}</h2>
          {note && <p className="mt-0.5 text-[0.8267rem] leading-snug text-ink-2">{note}</p>}
        </div>
        <div className="flex flex-none items-center gap-1.5">
          {side}
          {table && (
            <button className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-sunken hover:text-ink" aria-pressed={plain} aria-label={plain ? "Show the chart" : "Show the numbers as a table"} title={plain ? "Show the chart" : "Show as a table"} onClick={() => setPlain(!plain)}>
              {plain ? <ChartColumn className="size-4" /> : <Table2 className="size-4" />}
            </button>
          )}
        </div>
      </div>
      {plain && table ? (
        <div className="max-h-[22rem] overflow-auto">
          <table className="tbl tbl-mid">
            <thead>
              <tr>
                {table.head.map((h, i) => (
                  <th key={h} className={i ? "num" : ""}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, n) => (
                <tr key={n}>
                  {r.map((c, i) => (
                    <td key={i} className={i ? "num" : ""}>
                      {typeof c === "number" ? c.toLocaleString("en-US") : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-1 flex-col p-[1.15rem]">
          {legend && <div className="mb-3">{legend}</div>}
          {children}
        </div>
      )}
    </section>
  );
}

export interface Key {
  label: string;
  color: string;
  value?: string;
  icon?: ReactNode;
}
export function Legend({ items, line }: { items: Key[]; line?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[0.8667rem]">
      {items.map((s) => (
        <li key={s.label} className="flex items-center gap-2">
          {s.icon ?? <span className={line ? "h-[3px] w-4 rounded-full" : "size-2.5 rounded-[3px]"} style={{ background: s.color }} aria-hidden />}
          <span className="text-ink-2">{s.label}</span>
          {s.value !== undefined && <strong className="font-semibold">{s.value}</strong>}
        </li>
      ))}
    </ul>
  );
}

function Tip({ x, w, title, rows, total }: { x: number; w: number; title: string; rows: Key[]; total?: string }) {
  return (
    <div className="pointer-events-none absolute top-0 z-20 min-w-[9.5rem] rounded-xl bg-rail px-3 py-2.5 text-[0.8267rem] leading-tight text-rail-ink shadow-[var(--shadow)]" style={x > w / 2 ? { right: w - x + 14 } : { left: x + 14 }}>
      <p className="max-w-[15rem] font-semibold">{title}</p>
      <ul className="mt-2 space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2">
            <span className="size-2 flex-none rounded-[3px]" style={{ background: `color-mix(in oklab, ${r.color} 72%, white)` }} aria-hidden />
            <span className="flex-1 whitespace-nowrap text-rail-dim">{r.label}</span>
            <strong className="ml-3 tabular-nums">{r.value}</strong>
          </li>
        ))}
      </ul>
      {total && (
        <p className="mt-2 flex justify-between gap-4 border-t border-rail-line pt-2">
          <span className="text-rail-dim">Total</span>
          <strong className="tabular-nums">{total}</strong>
        </p>
      )}
    </div>
  );
}

// ── Figures ───────────────────────────────────────────────────────────────────
/** A change against the time before, with an arrow and words, never colour alone. */
export function Delta({ now, before, what }: { now: number; before: number; what: string }) {
  const d = now - before;
  const Icon = d > 0 ? ArrowUp : d < 0 ? ArrowDown : Minus;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.8rem] font-semibold ${d > 0 ? "bg-covered-wash text-brand-deep" : d < 0 ? "bg-weak-wash text-[oklch(0.43_0.1_65)]" : "bg-sunken text-ink-2"}`} title={`${before.toLocaleString("en-US")} ${what}`}>
      <Icon className="size-3" strokeWidth={2.6} aria-hidden />
      {d === 0 ? "Same" : before ? `${Math.abs(Math.round((d / before) * 100))}%` : Math.abs(d).toLocaleString("en-US")}
      <span className="sr-only">
        {d > 0 ? " more" : d < 0 ? " less" : ""} than {before} {what}
      </span>
    </span>
  );
}

/** One number with what it means, and where to go with it. */
export function Stat({ icon: Icon, label, value, note, href, side, children }: { icon: LucideIcon; label: string; value: string | undefined; note?: ReactNode; href?: string; side?: ReactNode; children?: ReactNode }) {
  const body = (
    <>
      <span className="flex min-h-[2.4rem] items-center gap-2.5 text-[0.8933rem] font-medium text-ink-2">
        <span className="grid size-8 flex-none place-items-center rounded-[9px] bg-brand-wash text-brand-deep" aria-hidden>
          <Icon className="size-[1.05rem]" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">{label}</span>
        {side}
      </span>
      <span className="mt-2.5 flex items-end justify-between gap-3">
        <span className="font-display text-[2rem] font-semibold leading-none tracking-[-0.03em]">{value ?? "…"}</span>
        {children}
      </span>
      {note && <span className="mt-2 block text-[0.8533rem] leading-snug text-ink-2">{note}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="panel block p-[1.05rem] transition-shadow hover:shadow-[var(--shadow-card),0_0_0_1px_var(--brand-line)]">
      {body}
    </Link>
  ) : (
    <div className="panel p-[1.05rem]">{body}</div>
  );
}

/** Small bars without an axis. The numbers are in the title and for screen readers. */
export function Spark({ values, label }: { values: number[]; label: string }) {
  const top = Math.max(1, ...values);
  return (
    <span className="flex h-8 items-end gap-[3px]" role="img" aria-label={`${label}: ${values.join(", ")}`} title={`${label}: ${values.join(", ")}`}>
      {values.map((v, i) => (
        <span key={i} className={`w-[5px] rounded-t-[2px] ${i === values.length - 1 ? "bg-brand" : "bg-brand-line"}`} style={{ height: `${Math.max(8, (v / top) * 100)}%` }} />
      ))}
    </span>
  );
}

// ── Lines ─────────────────────────────────────────────────────────────────────
export interface Line {
  label: string;
  color: string;
  values: (number | null)[];
}
/** A curve through every point that never swings past the points themselves. */
function curve(pts: [number, number][]): string {
  if (pts.length < 3) return pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const slope = pts.slice(1).map(([x, y], i) => (y - pts[i][1]) / (x - pts[i][0]));
  const m = pts.map((_, i) => (i === 0 ? slope[0] : i === pts.length - 1 ? slope.at(-1)! : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const h = (x1 - x0) / 3;
    d += `C${(x0 + h).toFixed(1)} ${(y0 + m[i - 1] * h).toFixed(1)} ${(x1 - h).toFixed(1)} ${(y1 - m[i] * h).toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

export function LineChart({ names, lines, label, height = 230 }: { names: string[]; lines: Line[]; label: string; height?: number }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const fill = useId();
  const marks = scale(Math.max(1, ...lines.flatMap((l) => l.values.map((v) => v ?? 0))));
  const top = marks.at(-1)!;
  const pad = { l: 38, r: 12, t: 8, b: 24 };
  const n = names.length;
  const x = (i: number) => pad.l + (n > 1 ? (i / (n - 1)) * (w - pad.l - pad.r) : 0);
  const y = (v: number) => pad.t + (1 - v / top) * (height - pad.t - pad.b);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - 50) / 78))));
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pad.l) / Math.max(1, w - pad.l - pad.r)) * (n - 1)))));
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(n - 1, (at ?? (e.key === "ArrowLeft" ? n : -1)) + (e.key === "ArrowLeft" ? -1 : 1))));
  };
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" tabIndex={0} aria-label={`${label}. Use the arrow keys to read each point.`} className="block touch-pan-y" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={keys}>
          {marks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t ? "3 4" : undefined} />
              <text x={pad.l - 9} y={y(t)} dy="0.33em" textAnchor="end" fontSize="0.7667rem" fill="var(--ink-2)">
                {fmt.num(t)}
              </text>
            </g>
          ))}
          {names.map((name, i) =>
            i % every === 0 ? (
              <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize="0.7667rem" fill="var(--ink-2)">
                {name}
              </text>
            ) : null,
          )}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={pad.t} y2={height - pad.b} stroke="var(--ink-3)" strokeDasharray="3 3" />}
          {lines.map((l, k) => {
            const pts = l.values.flatMap((v, i): [number, number][] => (v === null ? [] : [[x(i), y(v)]]));
            const d = curve(pts);
            return (
              <g key={l.label}>
                {lines.length === 1 && pts.length > 1 && (
                  <>
                    <linearGradient id={`${fill}${k}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor={l.color} stopOpacity="0.16" />
                      <stop offset="1" stopColor={l.color} stopOpacity="0" />
                    </linearGradient>
                    <path d={`${d}L${pts.at(-1)![0]} ${y(0)}L${pts[0][0]} ${y(0)}Z`} fill={`url(#${fill}${k})`} />
                  </>
                )}
                <path d={d} fill="none" stroke={l.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                {at !== null && l.values[at] !== null && <circle cx={x(at)} cy={y(l.values[at]!)} r="4.5" fill={l.color} stroke="var(--surface)" strokeWidth="2" />}
              </g>
            );
          })}
        </svg>
      )}
      {at !== null && w > 0 && <Tip x={x(at)} w={w} title={names[at]} rows={lines.map((l) => ({ label: l.label, color: l.color, value: l.values[at] === null ? "No data" : l.values[at]!.toLocaleString("en-US") }))} />}
    </div>
  );
}

// ── Stacked columns ───────────────────────────────────────────────────────────
export interface Column {
  key: string;
  /** Under the column. */
  short: ReactNode;
  /** In the tooltip. */
  name: string;
  values: number[];
  href?: string;
}
export function Stacked({ columns, parts, height = 230, min = 34, total = true }: { columns: Column[]; parts: { label: string; color: string }[]; height?: number; min?: number; total?: boolean }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const sums = columns.map((c) => c.values.reduce((s, v) => s + v, 0));
  const marks = scale(Math.max(1, ...sums));
  const top = marks.at(-1)!;
  const axis = 34;
  const wide = Math.max(w, axis + columns.length * min);
  const each = (wide - axis) / Math.max(1, columns.length);
  const hot = at === null ? null : columns[at];
  return (
    <div className="relative">
      <div ref={ref} className="overflow-x-auto overflow-y-hidden" onScroll={() => setAt(null)}>
        {w > 0 && (
          <div className="relative" style={{ width: wide, height: height + 26 }}>
            {marks.map((t) => (
              <div key={t} className="absolute inset-x-0 flex items-center" style={{ bottom: 26 + (t / top) * (height - 18) - 8, height: 16 }} aria-hidden>
                <span className="flex-none pr-2 text-right text-[0.7667rem] text-ink-2" style={{ width: axis }}>
                  {fmt.num(t)}
                </span>
                <span className={`flex-1 border-t border-line ${t ? "border-dashed" : ""}`} />
              </div>
            ))}
            <ul className="absolute bottom-0 right-0 top-0 flex" style={{ left: axis }}>
              {columns.map((c, i) => {
                const text = `${c.name}: ${parts.map((p, k) => `${c.values[k]} ${p.label.toLowerCase()}`).join(", ")}`;
                const over = { onPointerEnter: () => setAt(i), onPointerLeave: () => setAt(null), onFocus: () => setAt(i), onBlur: () => setAt(null), "aria-label": text };
                const bar = (
                  <>
                    <span className="absolute inset-x-0 flex flex-col-reverse items-center gap-[2px]" style={{ bottom: 26, height: height - 18 }}>
                      {c.values.map(
                        (v, k) =>
                          v > 0 && <span key={k} className="flex-none rounded-[4px] transition-opacity" style={{ width: Math.min(22, each * 0.52), height: `max(3px, calc(${(v / top) * 100}% - 2px))`, background: parts[k].color, opacity: at === null || at === i ? 1 : 0.4 }} />,
                      )}
                    </span>
                    <span className="absolute inset-x-0 bottom-0 grid h-[22px] place-items-center text-[0.7667rem] leading-none text-ink-2">{c.short}</span>
                  </>
                );
                const cls = `relative block h-full rounded-lg ${at === i ? "bg-sunken" : ""}`;
                return (
                  <li key={c.key} style={{ width: each }}>
                    {c.href ? (
                      <Link href={c.href} className={cls} {...over}>
                        {bar}
                      </Link>
                    ) : (
                      <span className={cls} role="img" tabIndex={0} {...over}>
                        {bar}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {hot && <Tip x={Math.min(w, axis + (at! + 0.5) * each)} w={w} title={hot.name} rows={parts.map((p, k) => ({ label: p.label, color: p.color, value: hot.values[k].toLocaleString("en-US") })).reverse()} total={total ? sums[at!].toLocaleString("en-US") : undefined} />}
    </div>
  );
}

// ── Rings ─────────────────────────────────────────────────────────────────────
export interface RingItem {
  label: string;
  /** From 0 to 1. */
  value: number;
  note: string;
  color: string;
  href?: string;
}
/** One ring for each item, inside each other, all measured against a full circle. */
export function Rings({ items, size = 176, center, under }: { items: RingItem[]; size?: number; center: string; under: string }) {
  const [at, setAt] = useState<number | null>(null);
  const width = items.length > 3 ? 11 : 13;
  const hot = at === null ? null : items[at];
  return (
    <div className="flex flex-1 flex-wrap items-center gap-x-7 gap-y-5">
      <div className="relative mx-auto flex-none sm:mx-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} role="img" aria-label={items.map((i) => `${i.label}: ${Math.round(i.value * 100)}%`).join(", ")}>
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`} fill="none" strokeWidth={width} strokeLinecap="round">
            {items.map((it, i) => {
              const r = size / 2 - width / 2 - i * (width + 4);
              const around = 2 * Math.PI * r;
              return (
                <g key={it.label} opacity={at === null || at === i ? 1 : 0.35} onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)}>
                  <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--sunken)" />
                  {it.value > 0 && <circle cx={size / 2} cy={size / 2} r={r} stroke={it.color} strokeDasharray={`${Math.max(0.1, it.value * around - (it.value < 1 ? width * 0.4 : 0))} ${around}`} />}
                </g>
              );
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <span>
            <span className="block font-display text-[1.45rem] font-semibold leading-none tracking-tight">{hot ? `${Math.round(hot.value * 100)}%` : center}</span>
            <span className="mx-auto mt-1 block max-w-[4.6rem] truncate text-[0.7667rem] text-ink-2">{hot ? hot.label : under}</span>
          </span>
        </div>
      </div>
      <ul className="min-w-[11rem] flex-1">
        {items.map((it, i) => {
          const row = (
            <>
              <span className="size-2.5 flex-none rounded-[3px]" style={{ background: it.color }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium leading-tight">{it.label}</span>
                <span className="text-[0.8rem] text-ink-2">{it.note}</span>
              </span>
              <strong className="font-semibold">{Math.round(it.value * 100)}%</strong>
            </>
          );
          const over = { onPointerEnter: () => setAt(i), onPointerLeave: () => setAt(null) };
          return (
            <li key={it.label} {...over}>
              {it.href ? (
                <Link href={it.href} className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-sunken">
                  {row}
                </Link>
              ) : (
                <span className="-mx-2 flex items-center gap-2.5 px-2 py-1.5">{row}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ── Lollipops ─────────────────────────────────────────────────────────────────
export interface Pop {
  label: string;
  value: number;
  href?: string;
  icon?: ReactNode;
  tip?: string;
}
/** One measure, longest first or in its own order. The number stands at the end of each line. `full` is the value of a whole line. */
export function Lollipops({ items, color = "var(--brand)", full, empty = "Nothing to show yet." }: { items: Pop[]; color?: string; full?: number; empty?: string }) {
  const top = full ?? Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="text-ink-2">{empty}</p>;
  return (
    <ul className="-mx-2 flex flex-1 flex-col justify-between">
      {items.map((it) => {
        const row = (
          <>
            <span className="flex min-w-0 items-center gap-2 text-[0.9rem] leading-tight">
              {it.icon}
              <span className="min-w-0">{it.label}</span>
            </span>
            <span className="flex items-center gap-2.5">
              <span className="relative h-3 flex-1" aria-hidden>
                <span className="absolute left-0 top-1/2 h-[2px] w-full -translate-y-1/2 rounded-full bg-line" />
                {it.value > 0 && (
                  <>
                    <span className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ width: `${(it.value / top) * 100}%`, background: color }} />
                    <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface" style={{ left: `${Math.max(2, (it.value / top) * 100)}%`, background: color }} />
                  </>
                )}
              </span>
              <strong className="w-10 flex-none text-right font-semibold tabular-nums">{fmt.num(it.value)}</strong>
            </span>
          </>
        );
        const cls = "grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-center gap-3 rounded-lg px-2 py-[0.42rem]";
        return (
          <li key={it.label} title={it.tip}>
            {it.href ? (
              <Link href={it.href} className={`${cls} hover:bg-sunken`}>
                {row}
              </Link>
            ) : (
              <span className={cls}>{row}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** One series of counts. The number above each bar is the value, so there is no axis to read. */
export function Bars({ items, noun, height = 150 }: { items: Pop[]; noun: string; height?: number }) {
  const top = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="flex flex-1 items-end gap-2.5" style={{ minHeight: height }}>
      {items.map((it) => {
        const bar = (
          <>
            <span className="mb-1 text-[0.8267rem] font-semibold tabular-nums">{fmt.num(it.value)}</span>
            <span className="w-full max-w-10 rounded-[5px] bg-brand transition-colors group-hover:bg-brand-deep" style={{ height: it.value ? Math.max(3, (it.value / top) * (height - 52)) : 0 }} />
            <span className="mt-1.5 flex h-6 items-start border-line-strong text-center text-[0.7867rem] leading-tight text-ink-2">{it.label}</span>
          </>
        );
        const cls = "group flex h-full min-w-0 flex-col items-center justify-end rounded-lg";
        return (
          <li key={it.label} className="min-w-0 flex-1" title={it.tip ?? `${it.value.toLocaleString("en-US")} ${noun}: ${it.label}`}>
            {it.href ? (
              <Link href={it.href} className={cls}>
                {bar}
              </Link>
            ) : (
              <span className={cls}>{bar}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
