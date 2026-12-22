"use client";

import { useCallback, useState, type PointerEvent } from "react";
import { show, type Metric } from "@/lib/monitor";

export interface Dot {
  date: string;
  value: number | null;
  /** The week or month is not complete yet. */
  partial?: boolean;
}
const H = 132;
const PAD = { top: 10, right: 10, bottom: 20, left: 40 };

/** Round numbers for the scale, three or four of them. */
function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo || 1) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * mag).find((n) => n >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.999; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
const short = (n: number, unit: Metric["unit"]) => (unit === "percent" ? `${+(n * 100).toFixed(1)}%` : n >= 1_000_000 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : `${+n.toFixed(1)}`);

/**
 * One line on its own scale. Charts that belong together share the pointer, so the same day is marked on all of them.
 * Positions are drawn upside down, because first place belongs at the top.
 */
export function Trend({ dots, unit, label, at, onAt, name, height = H }: { dots: Dot[]; unit: Metric["unit"]; label: string; at: number | null; onAt: (i: number | null) => void; name: (d: Dot) => string; height?: number }) {
  const [w, setW] = useState(0);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const o = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const known = dots.flatMap((d) => (d.value === null ? [] : [d.value]));
  if (!known.length)
    return (
      <div className="grid place-items-center rounded-lg bg-sunken text-[0.8667rem] text-ink-2" style={{ height }}>
        Nothing to draw for these days
      </div>
    );
  const flip = unit === "position";
  const marks = ticks(flip ? Math.max(1, Math.min(...known)) : 0, Math.max(...known, flip ? 2 : unit === "percent" ? 0.001 : 3)).map((t) => (flip ? Math.max(1, t) : t));
  const lo = marks[0];
  const hi = marks.at(-1)!;
  const x = (i: number) => PAD.left + (dots.length > 1 ? (i / (dots.length - 1)) * (w - PAD.left - PAD.right) : (w - PAD.left - PAD.right) / 2);
  const y = (v: number) => {
    const s = (v - lo) / (hi - lo || 1);
    return PAD.top + (flip ? s : 1 - s) * (height - PAD.top - PAD.bottom);
  };
  // a day without a value leaves a hole in the line
  let path = "";
  dots.forEach((d, i) => {
    if (d.value === null) return;
    const joined = i > 0 && dots[i - 1].value !== null && !d.partial && !dots[i - 1].partial;
    path += `${joined ? "L" : "M"}${x(i).toFixed(1)} ${y(d.value).toFixed(1)}`;
  });
  const loose = dots.map((d, i) => ({ d, i })).filter(({ d, i }) => d.value !== null && (d.partial || ((dots[i - 1]?.value ?? null) === null && (dots[i + 1]?.value ?? null) === null)));
  const labels = [...new Set([0, Math.round((dots.length - 1) / 2), dots.length - 1])];
  const hot = at !== null && at < dots.length ? dots[at] : null;
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - PAD.left) / Math.max(1, w - PAD.left - PAD.right)) * (dots.length - 1));
    onAt(Math.max(0, Math.min(dots.length - 1, i)));
  };
  return (
    <div ref={measure} className="relative" style={{ height }}>
      {w > 0 && (
        <svg
          width={w}
          height={height}
          role="img"
          tabIndex={0}
          aria-label={`${label}. From ${show.value(known[0], unit)} to ${show.value(known.at(-1), unit)}. Use the arrow keys to read each point.`}
          className="block touch-pan-y"
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={() => onAt(null)}
          onBlur={() => onAt(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            onAt(Math.max(0, Math.min(dots.length - 1, (at ?? dots.length) + (e.key === "ArrowLeft" ? -1 : 1))));
          }}
        >
          {marks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
              <text x={PAD.left - 7} y={y(t)} dy="0.33em" textAnchor="end" fontSize="0.7467rem" fill="var(--ink-2)">
                {short(t, unit)}
              </text>
            </g>
          ))}
          {labels.map((i) => (
            <text key={i} x={x(i)} y={height - 5} textAnchor={i === 0 && dots.length > 1 ? "start" : i === dots.length - 1 && dots.length > 1 ? "end" : "middle"} fontSize="0.7467rem" fill="var(--ink-2)">
              {name(dots[i])}
            </text>
          ))}
          {hot && <line x1={x(at!)} x2={x(at!)} y1={PAD.top} y2={height - PAD.bottom} stroke="var(--ink-3)" strokeDasharray="3 3" />}
          <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {loose.map(({ d, i }) => (
            <circle key={d.date} cx={x(i)} cy={y(d.value!)} r="3.5" fill="var(--surface)" stroke="var(--brand)" strokeWidth="2" />
          ))}
          {hot && hot.value !== null && <circle cx={x(at!)} cy={y(hot.value)} r="4.5" fill="var(--brand)" stroke="var(--surface)" strokeWidth="2" />}
        </svg>
      )}
      {hot && w > 0 && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-lg bg-rail px-2.5 py-1.5 text-[0.8rem] leading-tight text-rail-ink" style={x(at!) > w / 2 ? { right: w - x(at!) + 10 } : { left: x(at!) + 10 }}>
          <span className="block whitespace-nowrap text-rail-dim">{name(hot)}</span>
          <strong className="mt-0.5 block whitespace-nowrap text-[0.9333rem]">{hot.value === null ? "No data" : show.value(hot.value, unit)}</strong>
          {hot.partial && <span className="block whitespace-nowrap text-rail-dim">Not complete</span>}
        </div>
      )}
    </div>
  );
}

/** A single chart that keeps its own pointer. */
export function SoloTrend(p: { dots: Dot[]; unit: Metric["unit"]; label: string; height?: number }) {
  const [at, setAt] = useState<number | null>(null);
  return <Trend {...p} at={at} onAt={setAt} name={(d) => show.day(d.date)} />;
}
