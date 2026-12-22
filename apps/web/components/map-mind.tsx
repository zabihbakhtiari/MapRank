"use client";

import { Check, ChevronLeft, ChevronRight, Gauge, NotebookPen } from "lucide-react";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { STATUS_LABEL, fmt, zoneColor, type MapNode } from "@/lib/api";
import type { MapHandle } from "./map-3d";
import { Plate, StatusDot } from "./ui";

export interface MindHandle extends MapHandle {
  /** Opens every pillar, or closes them all. */
  openAll: (open: boolean) => void;
}

interface Item {
  key: string;
  parent: string | null;
  kind: "root" | "pillar" | "topic" | "word";
  /** The topic it stands for; a keyword stands for the topic it belongs to. */
  n: MapNode;
  text: string;
  side: 1 | -1;
  kids: number;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** How visible it is: things that open fade in from their parent, things that close fade out into it. */
  o: number;
}
interface Camera {
  x: number;
  y: number;
  k: number;
}

const NOTHING: ReadonlySet<string> = new Set();
const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
const roomForTwoSides = (width: number) => width / remPx() >= 72;
const ease = (t: number) => 1 - Math.pow(1 - t, 4);

interface Tree {
  root: MapNode | undefined;
  pillars: MapNode[];
  kids: Map<string, MapNode[]>;
  side: Map<string, 1 | -1>;
}

/** Pillars in reading order, dealt to whichever side has less on it. */
function grow(nodes: MapNode[]): Tree {
  const pillars = nodes.filter((n) => n.level === "pillar");
  const kids = new Map(pillars.map((p) => [p.id, nodes.filter((n) => n.level === "cluster" && n.parentId === p.id).sort((a, b) => b.priority - a.priority)]));
  const side = new Map<string, 1 | -1>();
  const load = { right: 0, left: 0 };
  for (const p of pillars) {
    const to = load.right <= load.left ? "right" : "left";
    load[to] += kids.get(p.id)!.length + 2;
    side.set(p.id, to === "right" ? 1 : -1);
  }
  return { root: nodes.find((n) => n.level === "root"), pillars, kids, side };
}

const wordsOf = (n: MapNode) => n.keywords.filter((k) => k.kw !== n.primaryKeyword).slice(0, 6);

/** As many pillars open at first as stay easy to read on this screen. */
function firstOpen(t: Tree): Set<string> {
  const rem = remPx();
  const open = new Set<string>();
  if (window.innerWidth / rem < 56) return open;
  const two = roomForTwoSides(window.innerWidth - 14 * rem);
  const room = (window.innerHeight - 17 * rem) / rem / 0.86;
  const used = { 1: 0, [-1]: 0 } as Record<1 | -1, number>;
  const sideOf = (p: MapNode) => (two ? t.side.get(p.id)! : 1);
  for (const p of t.pillars) used[sideOf(p)] += 4;
  for (const p of t.pillars) {
    const more = Math.max(0, t.kids.get(p.id)!.length * 2.75 - 3);
    if (used[sideOf(p)] + more > room) continue;
    used[sideOf(p)] += more;
    open.add(p.id);
  }
  return open;
}

interface Props {
  nodes: MapNode[];
  selected: string;
  dim: (n: MapNode) => boolean;
  onPick: (id: string, panel?: "improve" | "notes") => void;
  /** Width of the panel that covers the right side while a topic is open. */
  rightRem: number;
  /** The buttons that float over the bottom edge. */
  bars: RefObject<HTMLElement | null>;
  label: string;
  ref: Ref<MindHandle>;
}

export function MapMind({ nodes, selected, dim, onPick, rightRem, bars, label, ref }: Props) {
  const tree = useMemo(() => grow(nodes), [nodes]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => firstOpen(tree));
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(NOTHING);
  const [two, setTwo] = useState(true);

  // a topic chosen elsewhere, with the arrow keys or from a list, has to be on show
  const [seen, setSeen] = useState("");
  if (selected !== seen) {
    setSeen(selected);
    const parent = byId.get(selected)?.parentId;
    if (parent && byId.get(parent)?.level === "pillar" && !open.has(parent)) setOpen(new Set([...open, parent]));
  }

  const items = useMemo(() => {
    const out: Item[] = [];
    if (!tree.root) return out;
    const shown = (id: string) => open.has(id) || leaving.has(id);
    out.push({ key: tree.root.id, parent: null, kind: "root", n: tree.root, text: tree.root.title, side: 1, kids: 0 });
    for (const p of tree.pillars) {
      const side = two ? tree.side.get(p.id)! : 1;
      const kids = tree.kids.get(p.id)!;
      out.push({ key: p.id, parent: tree.root.id, kind: "pillar", n: p, text: p.title, side, kids: kids.length });
      if (!shown(p.id)) continue;
      for (const c of kids) {
        const words = wordsOf(c);
        out.push({ key: c.id, parent: p.id, kind: "topic", n: c, text: c.title, side, kids: words.length });
        if (shown(c.id)) for (const w of words) out.push({ key: `${c.id}~${w.kw}`, parent: c.id, kind: "word", n: c, text: w.kw, side, kids: 0 });
      }
    }
    return out;
  }, [tree, open, leaving, two]);

  const frame = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const lines = useRef(new Map<string, SVGPathElement>());
  const now = useRef(new Map<string, Box>());
  const goal = useRef(new Map<string, Box>());
  const cam = useRef<Camera>({ x: 0, y: 0, k: 1 });
  const camGoal = useRef<Camera>({ x: 0, y: 0, k: 1 });
  const raf = useRef(0);
  const list = useRef<Item[]>(items);
  const props = useRef({ rightRem, onPick, bars, selected });
  /** How far the columns are pulled apart, so a wide screen is filled. */
  const stretch = useRef(1);
  /** What the camera should do once the next arrangement is known. */
  const wish = useRef<{ do: "fit" | "first" | "hold"; key?: string }>({ do: "first" });

  const paint = useCallback(() => {
    const { x, y, k } = cam.current;
    if (world.current) world.current.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    for (const it of list.current) {
      const b = now.current.get(it.key);
      const el = els.current.get(it.key);
      if (!b || !el) continue;
      el.style.transform = `translate(${b.x}px, ${b.y - b.h / 2}px)`;
      el.style.opacity = String(b.o);
      const p = it.parent ? now.current.get(it.parent) : undefined;
      const line = lines.current.get(it.key);
      if (!p || !line) continue;
      const x1 = it.side > 0 ? p.x + p.w : p.x;
      const x2 = it.side > 0 ? b.x : b.x + b.w;
      const bend = (x2 - x1) * 0.5;
      line.setAttribute("d", `M${x1} ${p.y}C${x1 + bend} ${p.y} ${x2 - bend} ${b.y} ${x2} ${b.y}`);
      line.style.opacity = String(b.o);
    }
  }, []);

  /** Moves everything, and the camera, from where it is to where it should be. */
  const run = useCallback(
    (ms: number) => {
      cancelAnimationFrame(raf.current);
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const from = new Map([...now.current].map(([k, b]) => [k, { ...b }]));
      const c0 = { ...cam.current };
      const t0 = performance.now();
      const step = (t: number) => {
        const done = still || t - t0 >= ms;
        const e = done ? 1 : ease(Math.max(0, (t - t0) / ms));
        for (const [key, to] of goal.current) {
          const a = from.get(key) ?? to;
          now.current.set(key, { w: to.w, h: to.h, x: a.x + (to.x - a.x) * e, y: a.y + (to.y - a.y) * e, o: a.o + (to.o - a.o) * e });
        }
        const c1 = camGoal.current;
        cam.current = { x: c0.x + (c1.x - c0.x) * e, y: c0.y + (c1.y - c0.y) * e, k: c0.k + (c1.k - c0.k) * e };
        paint();
        if (!done) raf.current = requestAnimationFrame(step);
        else setLeaving((l) => (l.size ? NOTHING : l));
      };
      if (still || !ms) step(t0 + ms);
      else raf.current = requestAnimationFrame(step);
    },
    [paint],
  );

  /** The part of the frame nothing floats over. */
  const free = useCallback(() => {
    const el = frame.current!;
    const rem = remPx();
    const covered = props.current.rightRem && el.clientWidth > 48 * rem ? props.current.rightRem * rem : 0;
    const [top, bottom] = [4.6 * rem, (props.current.bars.current?.offsetHeight ?? 0) + 2.2 * rem];
    return { x: rem, y: top, w: el.clientWidth - covered - 2 * rem, h: Math.max(8 * rem, el.clientHeight - top - bottom) };
  }, []);

  const frameOn = useCallback(
    (keys: string[] | null, floor = 0.12) => {
      const boxes = (keys ?? [...goal.current.keys()]).flatMap((k) => goal.current.get(k) ?? []).filter((b) => b.o > 0);
      if (!boxes.length) return;
      const f = free();
      const [x0, x1] = [Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x + b.w))];
      const [y0, y1] = [Math.min(...boxes.map((b) => b.y - b.h / 2)), Math.max(...boxes.map((b) => b.y + b.h / 2))];
      const k = Math.max(floor, Math.min(1.3, f.w / (x1 - x0), f.h / (y1 - y0)));
      // too big to fit at a readable size: keep the root in view and let the rest run off the edge
      const wide = (x1 - x0) * k > f.w + 1;
      camGoal.current = { k, x: wide ? f.x - x0 * k : f.x + f.w / 2 - ((x0 + x1) / 2) * k, y: f.y + f.h / 2 - ((y0 + y1) / 2) * k };
    },
    [free],
  );

  /** Smallest move that brings these into view; the first one wins when they do not all fit. */
  const reveal = useCallback(
    (keys: string[]) => {
      const f = free();
      const c = { ...camGoal.current };
      for (const key of [...keys].reverse()) {
        const b = goal.current.get(key);
        if (!b) continue;
        const [l, r, t, u] = [b.x * c.k + c.x, (b.x + b.w) * c.k + c.x, (b.y - b.h / 2) * c.k + c.y, (b.y + b.h / 2) * c.k + c.y];
        if (r > f.x + f.w) c.x -= r - f.x - f.w;
        else if (l < f.x) c.x += f.x - l;
        if (u > f.y + f.h) c.y -= u - f.y - f.h;
        else if (t < f.y) c.y += f.y - t;
      }
      camGoal.current = c;
    },
    [free],
  );

  const start = useCallback(() => {
    frameOn(null, 0.62);
    if (props.current.selected) reveal([props.current.selected]);
  }, [frameOn, reveal]);

  // Cards are as wide as their text, so they are measured first and arranged second.
  useLayoutEffect(() => {
    list.current = items;
    const arrange = () => {
      const rem = remPx();
      const size = new Map(items.map((it) => [it.key, { w: els.current.get(it.key)?.offsetWidth ?? 0, h: els.current.get(it.key)?.offsetHeight ?? 0 }]));
      const root = items[0];
      if (!root || !size.get(root.key)!.w) return;
      const under = new Map<string, Item[]>();
      for (const it of items) if (it.parent && (it.parent === root.key || open.has(it.parent))) under.set(it.parent, [...(under.get(it.parent) ?? []), it]);
      const next = new Map<string, Box>();
      const rs = size.get(root.key)!;
      const spread = { pillar: 0.95 * rem, topic: 0.5 * rem, word: 0.2 * rem };
      const tall = (it: Item): number => {
        const kids = under.get(it.key);
        const own = size.get(it.key)!.h;
        return kids?.length ? Math.max(own, kids.reduce((s, c) => s + tall(c), 0) + (kids.length - 1) * spread[kids[0].kind as "topic" | "word"]) : own;
      };
      const place = (group: Item[], edge: number, middle: number) => {
        if (!group.length) return;
        const kind = group[0].kind as "pillar" | "topic" | "word";
        const heights = group.map(tall);
        // open groups get air around them, so it is clear what belongs together
        const gaps = group.map((it, i) => (i ? spread[kind] + (under.get(it.key)?.length || under.get(group[i - 1].key)?.length ? 0.6 * rem : 0) : 0));
        const widest = Math.max(...group.map((it) => size.get(it.key)!.w));
        let y = middle - (heights.reduce((s, h) => s + h, 0) + gaps.reduce((s, g) => s + g, 0)) / 2;
        group.forEach((it, i) => {
          const s = size.get(it.key)!;
          y += gaps[i];
          const at = y + heights[i] / 2;
          next.set(it.key, { x: it.side > 0 ? edge : edge - s.w, y: at, w: s.w, h: s.h, o: 1 });
          place(under.get(it.key) ?? [], edge + it.side * (widest + (kind === "pillar" ? 4.2 : 3) * rem * stretch.current), at);
          y += heights[i];
        });
      };
      const first = under.get(root.key) ?? [];
      const layOut = () => {
        next.set(root.key, { x: -rs.w / 2, y: 0, w: rs.w, h: rs.h, o: 1 });
        for (const side of [1, -1] as const)
          place(
            first.filter((it) => it.side === side),
            side * (rs.w / 2 + 5 * rem * stretch.current),
            0,
          );
      };
      if (wish.current.do !== "hold") {
        stretch.current = 1;
        layOut();
        const all = [...next.values()];
        const [w, h] = [Math.max(...all.map((b) => b.x + b.w)) - Math.min(...all.map((b) => b.x)), Math.max(...all.map((b) => b.y + b.h / 2)) - Math.min(...all.map((b) => b.y - b.h / 2))];
        const f = free();
        const spare = (f.w * 0.92) / Math.min(1.3, f.h / h) - w;
        const gaps = 9.2 * rem * new Set(first.map((it) => it.side)).size;
        stretch.current = Math.min(2.6, Math.max(1, 1 + spare / gaps));
      }
      layOut();
      for (const it of items) {
        const s = size.get(it.key)!;
        const p = it.parent ? next.get(it.parent)! : undefined;
        const tuck = (b: Box): Box => ({ x: it.side > 0 ? b.x + b.w : b.x - s.w, y: b.y, w: s.w, h: s.h, o: 0 });
        if (!next.has(it.key)) next.set(it.key, tuck(p!));
        if (!now.current.has(it.key)) now.current.set(it.key, wish.current.do === "first" ? next.get(it.key)! : tuck(now.current.get(it.parent!) ?? p!));
      }
      const { do: todo, key } = wish.current;
      const before = key ? now.current.get(key) : undefined;
      goal.current = next;
      for (const k of now.current.keys()) if (!next.has(k)) now.current.delete(k);
      if (todo === "first") start();
      else if (todo === "fit") frameOn(null);
      else if (key && before) {
        // what was pressed stays under the pointer
        const after = next.get(key)!;
        camGoal.current = { ...cam.current, x: cam.current.x - (after.x - before.x) * cam.current.k, y: cam.current.y - (after.y - before.y) * cam.current.k };
        const kids = under.get(key) ?? [];
        reveal([key, ...(kids.length ? [kids[0].key, kids[kids.length - 1].key] : [])]);
      }
      run(todo === "first" ? 0 : 460);
      wish.current = { do: "hold" };
    };
    arrange();
    let alive = true;
    // the first measure can happen before the typeface has arrived
    if (document.fonts.status !== "loaded")
      void document.fonts.ready.then(() => {
        if (!alive) return;
        wish.current = { do: "first" };
        now.current.clear();
        arrange();
      });
    return () => void (alive = false);
  }, [items, open, selected, frameOn, free, start, reveal, run]);

  // the card on show moves out from under the panel
  useEffect(() => {
    props.current = { rightRem, onPick, bars, selected };
    if (!selected || !goal.current.has(selected)) return;
    reveal([selected]);
    run(420);
  }, [selected, rightRem, onPick, bars, reveal, run]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    let last = 0;
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || Math.abs(el.clientWidth - last) < 2) return;
      last = el.clientWidth;
      const sides = roomForTwoSides(el.clientWidth);
      wish.current = { do: "first" };
      setTwo(sides);
      start();
      run(0);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
    };
  }, [start, run]);

  const zoom = useCallback(
    (factor: number, px?: number, py?: number, ms = 0) => {
      const box = frame.current!.getBoundingClientRect();
      const f = free();
      const cx = px === undefined ? f.x + f.w / 2 : px - box.left;
      const cy = py === undefined ? f.y + f.h / 2 : py - box.top;
      const c = ms ? camGoal.current : cam.current;
      const k = Math.min(2.5, Math.max(0.12, c.k * factor));
      camGoal.current = { k, x: cx - ((cx - c.x) / c.k) * k, y: cy - ((cy - c.y) / c.k) * k };
      run(ms);
    },
    [free, run],
  );
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0014)), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoom]);

  function toggle(key: string) {
    wish.current = { do: "hold", key };
    const next = new Set(open);
    if (next.delete(key)) {
      setLeaving(new Set([key]));
      // the panel would go on showing something that is no longer on the map
      if (byId.get(selected)?.parentId === key) onPick("");
    } else next.add(key);
    setOpen(next);
  }
  useImperativeHandle(
    ref,
    () => ({
      zoom: (f) => zoom(f, undefined, undefined, 220),
      fit: () => {
        frameOn(null);
        run(460);
      },
      openAll: (all) => {
        wish.current = { do: "fit" };
        const ids = new Set(tree.pillars.map((p) => p.id));
        setLeaving(all ? NOTHING : open);
        setOpen(all ? ids : new Set());
      },
    }),
    [zoom, frameOn, run, tree, open],
  );

  // ── Dragging and pinching ──
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef({ x: 0, y: 0, moved: false });
  const sel = byId.get(selected);
  const related = useMemo(() => new Set(sel ? [...sel.linkTo, ...sel.linkFrom] : []), [sel]);

  return (
    <div
      ref={frame}
      className="mind absolute inset-0 touch-none select-none overflow-clip"
      role="group"
      aria-label={label}
      onFocus={(e) => {
        const key = e.target.closest<HTMLElement>("[data-key]")?.dataset.key;
        if (!key || !e.target.matches(":focus-visible")) return;
        reveal([key]);
        run(260);
      }}
      onPointerDown={(e) => {
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.current.size === 1) drag.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        const prev = touches.current.get(e.pointerId);
        if (!prev) return;
        const other = [...touches.current].find(([id]) => id !== e.pointerId)?.[1];
        const d = drag.current;
        if (!other && !d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
        if (!d.moved) frame.current?.setPointerCapture(e.pointerId);
        d.moved = true;
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (other) {
          const far = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y);
          zoom(far({ x: e.clientX, y: e.clientY }) / Math.max(1, far(prev)), (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
          return;
        }
        camGoal.current = { ...cam.current, x: cam.current.x + e.clientX - prev.x, y: cam.current.y + e.clientY - prev.y };
        run(0);
      }}
      onPointerUp={(e) => touches.current.delete(e.pointerId)}
      onPointerCancel={(e) => touches.current.delete(e.pointerId)}
      onClickCapture={(e) => {
        if (!drag.current.moved) return;
        drag.current.moved = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <div ref={world} className="absolute left-0 top-0 origin-top-left">
        <svg className="absolute left-0 top-0 size-px overflow-visible" fill="none" aria-hidden>
          {items.map(
            (it) =>
              it.parent && (
                <path
                  key={it.key}
                  ref={(el) => void (el ? lines.current.set(it.key, el) : lines.current.delete(it.key))}
                  className="mind-line"
                  data-kind={it.kind}
                  data-dim={dim(it.n) || undefined}
                  style={{ "--z": zoneColor(it.n.zone) } as CSSProperties}
                />
              ),
          )}
        </svg>
        {items.map((it) => {
          const { n } = it;
          const on = it.kind !== "word" && n.id === selected;
          const isOpen = open.has(it.key);
          const Arrow = isOpen === it.side > 0 ? ChevronLeft : ChevronRight;
          return (
            <div
              key={it.key}
              ref={(el) => void (el ? els.current.set(it.key, el) : els.current.delete(it.key))}
              className="mind-spot"
              data-key={it.key}
              data-gone={leaving.has(it.parent ?? "") || undefined}
            >
              <div className={`mind-card mind-${it.kind}`} data-on={on || undefined} data-near={(it.kind === "topic" && related.has(n.id)) || undefined} data-dim={dim(n) || undefined} data-status={n.status} data-side={it.side > 0 ? "right" : "left"} style={{ "--z": zoneColor(n.zone) } as CSSProperties}>
                {it.kind === "word" ? (
                  <span className="mind-text">{it.text}</span>
                ) : (
                  <button className="mind-main" aria-pressed={on} aria-label={it.kind === "root" ? it.text : `${n.code} ${it.text}, ${STATUS_LABEL[n.status]}`} title={it.text} onClick={() => onPick(n.id)}>
                    {it.kind === "pillar" && <Plate code={n.code} />}
                    {it.kind === "topic" && (n.state === "done" ? <Check className="size-3.5 flex-none text-covered" aria-hidden /> : <StatusDot status={n.status} />)}
                    <span className="mind-text">{it.text}</span>
                    {it.kind === "topic" && n.volume ? <span className="mind-sub">{fmt.num(n.volume)}</span> : null}
                    {it.kind === "pillar" && !isOpen && <span className="mind-sub">{it.kids}</span>}
                    {Boolean(n.notes) && !on && <NotebookPen className="size-3.5 flex-none text-weak" aria-label="Has a note" />}
                  </button>
                )}
                {on && (
                  <span className="mind-quick">
                    <button aria-label="Improvements" title="Improvements" onClick={() => onPick(n.id, "improve")}>
                      <Gauge />
                    </button>
                    <button aria-label="Notes" title="Notes" onClick={() => onPick(n.id, "notes")}>
                      <NotebookPen />
                    </button>
                  </span>
                )}
                {it.kids > 0 && (
                  <button className="mind-arrow" aria-expanded={isOpen} aria-label={`${isOpen ? "Close" : "Open"} ${it.text}`} onClick={() => toggle(it.key)}>
                    <Arrow />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
