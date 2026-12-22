"use client";

import { Maximize2, Minus, Plus } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABEL, useApi, zoneColor, type MapNode, type Project, type Status } from "@/lib/api";
import { Notice, Plate, StatusDot, useUrlState } from "./ui";

interface Placed {
  n: MapNode;
  x: number;
  y: number;
  r: number;
}
interface Layout {
  root: Placed | null;
  pillars: Placed[];
  topics: Placed[];
  at: Map<string, Placed>;
  size: number;
}

const HUB_R = 230;
const FIRST_R = 330;
const ROW = 52;
const GAP = 40;

/** Each pillar owns a wedge sized by its topic count. Topics fill arcs outward, most important first. */
function layout(nodes: MapNode[]): Layout {
  const root = nodes.find((n) => n.level === "root");
  const pillars = nodes.filter((n) => n.level === "pillar");
  const kids = new Map(pillars.map((p) => [p.id, nodes.filter((n) => n.level === "cluster" && n.parentId === p.id).sort((a, b) => b.priority - a.priority)]));
  const weight = (p: MapNode) => Math.sqrt((kids.get(p.id)?.length ?? 0) + 2);
  const total = pillars.reduce((s, p) => s + weight(p), 0) || 1;
  const out: Layout = { root: null, pillars: [], topics: [], at: new Map(), size: FIRST_R + 80 };
  const put = (n: MapNode, x: number, y: number, r: number) => {
    const p = { n, x, y, r };
    out.at.set(n.id, p);
    out.size = Math.max(out.size, Math.hypot(x, y) + 36);
    return p;
  };
  if (root) out.root = put(root, 0, 0, 44);
  let angle = -Math.PI / 2;
  pillars.forEach((p, i) => {
    const wedge = (weight(p) / total) * Math.PI * 2;
    const mid = angle + wedge / 2;
    // neighbouring hubs step in and out so their names do not collide
    const hub = HUB_R + (pillars.length > 7 && i % 2 ? -62 : 0);
    out.pillars.push(put(p, Math.cos(mid) * hub, Math.sin(mid) * hub, 20));
    const rest = [...(kids.get(p.id) ?? [])];
    const usable = pillars.length === 1 ? wedge : wedge * 0.88;
    for (let radius = FIRST_R; rest.length; radius += ROW) {
      const row = rest.splice(0, Math.max(1, Math.floor((usable * radius) / GAP)));
      const step = Math.min(usable / row.length, (GAP * 1.5) / radius);
      row.forEach((n, k) => {
        const a = mid + (k - (row.length - 1) / 2) * step;
        out.topics.push(put(n, Math.cos(a) * radius, Math.sin(a) * radius, 6 + (n.priority / 100) * 10));
      });
    }
    angle += wedge;
  });
  return out;
}

function Dot({ p }: { p: Placed }) {
  const color = zoneColor(p.n.zone);
  return (
    <>
      <circle r={p.r} fill={p.n.status === "covered" ? color : "var(--surface)"} stroke={color} strokeWidth="2.5" />
      {p.n.status === "weak" && <path d={`M0 ${-p.r} A${p.r} ${p.r} 0 0 0 0 ${p.r} Z`} fill={color} />}
    </>
  );
}

const wrap = (s: string, max = 13): string[] => {
  const lines = [""];
  for (const w of s.split(" ")) {
    const last = lines.length - 1;
    if (lines[last] && (lines[last] + " " + w).length > max) lines.push(w);
    else lines[last] = lines[last] ? `${lines[last]} ${w}` : w;
  }
  return lines.length > 3 ? [lines[0], lines[1], lines[2] + "…"] : lines;
};

const Scene = memo(function Scene({ l, selected, dim, onPick }: { l: Layout; selected: string; dim: (n: MapNode) => boolean; onPick: (id: string) => void }) {
  const sel = l.at.get(selected);
  const related = sel ? [...new Set([...sel.n.linkTo, ...sel.n.linkFrom])].map((id) => l.at.get(id)).filter((p): p is Placed => Boolean(p)) : [];
  return (
    <>
      <g fill="none">
        {l.pillars.map((p) => (
          <line key={p.n.id} x1={0} y1={0} x2={p.x} y2={p.y} stroke="var(--line-strong)" strokeWidth="3" />
        ))}
        {l.topics.map((t) => {
          const hub = l.at.get(t.n.parentId ?? "");
          return hub && <line key={t.n.id} x1={hub.x} y1={hub.y} x2={t.x} y2={t.y} stroke={zoneColor(t.n.zone)} strokeOpacity={dim(t.n) ? 0.05 : 0.22} strokeWidth="1.4" />;
        })}
        {sel && related.map((r) => <path key={r.n.id} d={`M${sel.x} ${sel.y} Q${(sel.x + r.x) * 0.36} ${(sel.y + r.y) * 0.36} ${r.x} ${r.y}`} stroke="var(--ink)" strokeWidth="2" strokeDasharray="6 5" />)}
      </g>
      {l.topics.map((t) => {
        const left = t.x < 0;
        return (
          <g key={t.n.id} transform={`translate(${t.x} ${t.y})`} className="map-node" opacity={dim(t.n) ? 0.13 : 1} onClick={() => onPick(t.n.id)}>
            <title>{`${t.n.code} ${t.n.title}: ${STATUS_LABEL[t.n.status]}, priority ${t.n.priority}`}</title>
            <circle r={Math.max(t.r + 5, 16)} fill="transparent" />
            {t.n.id === selected && <circle r={t.r + 6} fill="none" stroke="var(--lime)" strokeWidth="6" />}
            <Dot p={t} />
            {t.n.state === "done" && <path d="M-4 0 L-1 3.5 L4.5 -3.5" fill="none" stroke={t.n.status === "covered" ? "#fff" : "var(--ink)"} strokeWidth="2" strokeLinecap="round" />}
            <text className="map-label" x={left ? -t.r - 5 : t.r + 5} dominantBaseline="central" textAnchor={left ? "end" : "start"}>
              {t.n.title}
            </text>
          </g>
        );
      })}
      {l.pillars.map((p) => (
        <g
          key={p.n.id}
          transform={`translate(${p.x} ${p.y})`}
          className="map-node"
          role="button"
          tabIndex={0}
          aria-label={`Pillar ${p.n.code}: ${p.n.title}, ${STATUS_LABEL[p.n.status]}`}
          onClick={() => onPick(p.n.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onPick(p.n.id);
            }
          }}
        >
          <rect x="-21" y="-19" width="42" height="38" rx="12" fill={zoneColor(p.n.zone)} stroke={p.n.id === selected ? "var(--lime)" : "var(--surface)"} strokeWidth={p.n.id === selected ? 6 : 4} />
          <text textAnchor="middle" y="8" fill="#fff" fontSize="23" fontWeight="800">
            {p.n.code}
          </text>
          {wrap(p.n.title).map((line, i) => (
            <text key={i} className="map-hub" textAnchor="middle" y={36 + i * 16}>
              {line}
            </text>
          ))}
        </g>
      ))}
      {l.root && (
        <g className="map-node" onClick={() => onPick(l.root!.n.id)}>
          <circle r="58" fill="var(--rail)" stroke={l.root.n.id === selected ? "var(--lime)" : "var(--surface)"} strokeWidth="6" />
          {wrap(l.root.n.title, 12).map((line, i, all) => (
            <text key={i} textAnchor="middle" y={6 + (i - (all.length - 1) / 2) * 19} fill="#fff" fontSize="17" fontWeight="800">
              {line}
            </text>
          ))}
        </g>
      )}
    </>
  );
});

function CameraButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Plus; onClick: () => void }) {
  return (
    <button aria-label={label} title={label} className="grid size-10 place-items-center border-r border-line last:border-0 hover:bg-sunken" onClick={onClick}>
      <Icon className="size-4" />
    </button>
  );
}

const LABEL_PX = 12.5;

/**
 * Names stay the same size on screen at every zoom, so zooming in makes room for more of them.
 * The most important topics get theirs first; a name that would touch a dot or another name waits.
 */
function placeLabels(svg: SVGSVGElement, l: Layout, cam: { x: number; y: number; k: number }, dim: (n: MapNode) => boolean) {
  const { width, height } = svg.getBoundingClientRect();
  const labels = svg.querySelectorAll<SVGTextElement>(".map-label");
  const { x: ox, y: oy, k } = cam;
  type Box = [number, number, number, number];
  type Spot = { b: Box; dx: number; dy: number; anchor: string };
  // a coarse grid keeps this fast with hundreds of topics
  const CELL = 64;
  const grid = new Map<string, Box[]>();
  const cells = (b: Box, fn: (key: string) => boolean | void) => {
    for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++) for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor(b[3] / CELL); cy++) if (fn(`${cx},${cy}`)) return true;
    return false;
  };
  const add = (b: Box) => void cells(b, (key) => void (grid.get(key)?.push(b) ?? grid.set(key, [b])));
  const hits = (b: Box) => cells(b, (key) => grid.get(key)?.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]));

  const seen = (x: number, y: number) => x > -40 && y > -40 && x < width + 40 && y < height + 40;
  if (l.root) add([ox - 62 * k, oy - 62 * k, ox + 62 * k, oy + 62 * k]);
  for (const p of l.pillars) {
    const [x, y] = [p.x * k + ox, p.y * k + oy];
    if (seen(x, y)) add([x - 55 * k, y - 22 * k, x + 55 * k, y + 74 * k]);
  }
  for (const t of l.topics) {
    const [x, y, r] = [t.x * k + ox, t.y * k + oy, t.r * k + 1];
    if (seen(x, y)) add([x - r, y - r, x + r, y + r]);
  }
  const order = l.topics.map((_, i) => i).sort((a, b) => l.topics[b].n.priority - l.topics[a].n.priority);
  for (const i of order) {
    const t = l.topics[i];
    const el = labels[i];
    if (!el) continue;
    const [x, y] = [t.x * k + ox, t.y * k + oy];
    let show = false;
    if (seen(x, y) && !dim(t.n)) {
      const w = t.n.title.length * LABEL_PX * 0.53;
      const edge = t.r * k + 5;
      const right: Spot = { b: [x + edge, y - 8, x + edge + w, y + 8], dx: edge, dy: 0, anchor: "start" };
      const left: Spot = { b: [x - edge - w, y - 8, x - edge, y + 8], dx: -edge, dy: 0, anchor: "end" };
      const below: Spot = { b: [x - w / 2, y + edge, x + w / 2, y + edge + 15], dx: 0, dy: edge + 7, anchor: "middle" };
      const above: Spot = { b: [x - w / 2, y - edge - 15, x + w / 2, y - edge], dx: 0, dy: -edge - 7, anchor: "middle" };
      const spot = (t.x < 0 ? [left, right, below, above] : [right, left, below, above]).find(({ b }) => b[0] > 4 && b[1] > 4 && b[2] < width - 4 && b[3] < height - 4 && !hits(b));
      if (spot) {
        show = true;
        add(spot.b);
        el.setAttribute("x", String(spot.dx / k));
        el.setAttribute("y", String(spot.dy / k));
        el.setAttribute("text-anchor", spot.anchor);
      }
    }
    el.toggleAttribute("data-show", show);
  }
}

export function MapView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const { data, error } = useApi<{ nodes: MapNode[] }>(`/projects/${project.id}/map`);
  const l = useMemo(() => layout(data?.nodes ?? []), [data]);
  const [status, setStatus] = useState<Status | "">("");
  const [pillar, setPillar] = useState("");
  const selected = get("node");
  const existing = project.mode === "existing";

  const svg = useRef<SVGSVGElement>(null);
  const scene = useRef<SVGGElement>(null);
  const cam = useRef({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const frame = useRef(0);
  const dimRef = useRef<(n: MapNode) => boolean>(() => false);
  const pinch = useRef(new Map<number, { x: number; y: number }>());

  // The camera moves outside React: panning a 700-topic map must not re-render it.
  const paint = useCallback(() => {
    const { x, y, k } = cam.current;
    scene.current?.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
    svg.current?.style.setProperty("--label", `${LABEL_PX / k}px`);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => svg.current && placeLabels(svg.current, l, cam.current, dimRef.current));
  }, [l]);
  const fit = useCallback(
    (to?: { x: number; y: number; size: number }) => {
      const box = svg.current?.getBoundingClientRect();
      if (!box?.width) return;
      const t = to ?? { x: 0, y: 0, size: l.size };
      // on a wide screen the key floats over the right side, so the map centres in what is left
      const width = box.width - (box.width > 860 ? 280 : 0);
      const height = box.height - (box.width > 860 ? 0 : 60); // room for the zoom buttons
      const k = Math.min(2, Math.min(width, height) / (t.size * 2));
      cam.current = { k, x: width / 2 - t.x * k, y: height / 2 - t.y * k };
      paint();
    },
    [l, paint],
  );
  const zoom = useCallback(
    (factor: number, px?: number, py?: number) => {
      const box = svg.current!.getBoundingClientRect();
      const cx = px === undefined ? box.width / 2 : px - box.left;
      const cy = py === undefined ? box.height / 2 : py - box.top;
      const c = cam.current;
      const k = Math.min(4, Math.max(0.15, c.k * factor));
      cam.current = { k, x: cx - ((cx - c.x) / c.k) * k, y: cy - ((cy - c.y) / c.k) * k };
      paint();
    },
    [paint],
  );
  useEffect(() => {
    fit();
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => {
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
    };
  }, [fit, zoom]);

  const dim = useCallback((n: MapNode) => Boolean((status && n.status !== status) || (pillar && n.id !== pillar && n.parentId !== pillar)), [status, pillar]);
  useEffect(() => {
    dimRef.current = dim;
    paint();
  }, [dim, paint]);
  const setRef = useRef(set);
  useEffect(() => {
    setRef.current = set;
  });
  const pick = useCallback((node: string) => {
    if (!drag.current?.moved) setRef.current({ node });
  }, []);

  function focusPillar(p: Placed) {
    if (pillar === p.n.id) {
      setPillar("");
      fit();
      return;
    }
    setPillar(p.n.id);
    const group = [p, ...l.topics.filter((t) => t.n.parentId === p.n.id)];
    const xs = group.map((g) => g.x);
    const ys = group.map((g) => g.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    fit({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) / 2 + 110 });
  }

  if (error) return <Notice tone="error">{error}</Notice>;
  return (
    <div className="panel relative flex min-h-[560px] flex-1 flex-col overflow-hidden lg:min-h-[480px]">
      <div className="relative min-h-[380px] min-w-0 flex-1 bg-surface lg:min-h-0">
        <svg
          ref={svg}
          className="map absolute inset-0 size-full touch-none select-none"
          role="group"
          aria-label={`Topical map of ${project.name}. The Topics tab lists the same content as a table.`}
          onPointerDown={(e) => {
            pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            drag.current = { x: e.clientX, y: e.clientY, moved: false };
          }}
          onPointerMove={(e) => {
            const prev = pinch.current.get(e.pointerId);
            if (!prev || !drag.current) return;
            const other = [...pinch.current].find(([id]) => id !== e.pointerId)?.[1];
            pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (other) {
              const d = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y);
              zoom(d({ x: e.clientX, y: e.clientY }) / Math.max(1, d(prev)), (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
              drag.current.moved = true;
              return;
            }
            if (!drag.current.moved && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) < 5) return;
            if (!drag.current.moved) svg.current?.setPointerCapture(e.pointerId);
            drag.current.moved = true;
            cam.current.x += e.clientX - prev.x;
            cam.current.y += e.clientY - prev.y;
            paint();
          }}
          onPointerUp={(e) => pinch.current.delete(e.pointerId)}
          onPointerCancel={(e) => pinch.current.delete(e.pointerId)}
        >
          <g ref={scene}>
            <Scene l={l} selected={selected} dim={dim} onPick={pick} />
          </g>
        </svg>
        <div className="absolute bottom-4 left-4 flex overflow-hidden rounded-xl bg-surface shadow-[var(--shadow),0_0_0_1px_var(--line)]">
          <CameraButton label="Zoom in" icon={Plus} onClick={() => zoom(1.35)} />
          <CameraButton label="Zoom out" icon={Minus} onClick={() => zoom(1 / 1.35)} />
          <CameraButton
            label="Show the whole map"
            icon={Maximize2}
            onClick={() => {
              setPillar("");
              fit();
            }}
          />
        </div>
        {!data && <p className="absolute inset-0 grid place-items-center text-ink-2">Drawing the map…</p>}
      </div>

      <aside className="flex max-h-[300px] w-full flex-none flex-col border-t border-line bg-surface lg:absolute lg:right-4 lg:top-4 lg:max-h-[calc(100%-2rem)] lg:w-[272px] lg:rounded-2xl lg:border-0 lg:shadow-[var(--shadow),0_0_0_1px_var(--line)]" aria-label="Map key">
        {existing && (
          <div className="flex gap-1.5 border-b border-line p-3" role="group" aria-label="Show only">
            {(["covered", "weak", "gap"] as Status[]).map((s) => (
              <button key={s} aria-pressed={status === s} className={`btn btn-sm flex-1 ${status === s ? "!border-rail !bg-rail !bg-none !text-white" : ""}`} onClick={() => setStatus(status === s ? "" : s)}>
                {status !== s && <StatusDot status={s} />} {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        )}
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {l.pillars.map((p) => (
            <li key={p.n.id}>
              <button aria-pressed={pillar === p.n.id} onClick={() => focusPillar(p)} className={`flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left ${pillar === p.n.id ? "bg-brand-wash font-semibold" : "hover:bg-sunken"}`}>
                <Plate code={p.n.code} />
                <span className="min-w-0 flex-1 truncate">{p.n.title}</span>
                <span className="text-[0.8667rem] text-ink-2">{l.topics.filter((t) => t.n.parentId === p.n.id).length}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="hidden border-t border-line p-3 text-[0.8rem] text-ink-2 lg:block">Bigger dots matter more. Scroll to zoom, drag to move, click a topic to see its page and links.</p>
      </aside>
    </div>
  );
}
