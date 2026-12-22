"use client";

import { Box, ChevronLeft, ChevronRight, ExternalLink, Gauge, Maximize2, Minimize2, Minus, NotebookPen, Pause, Play, Plus, Scan, UnfoldHorizontal, FoldHorizontal, Waypoints, X, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABEL, useApi, type MapNode, type Project, type Status } from "@/lib/api";
import type { MapHandle } from "./map-3d";
import { MapMind, type MindHandle } from "./map-mind";
import { DRAWER_REM } from "./topic-drawer";
import { Notice, Plate, StatusDot, useUrlState } from "./ui";

const Map3D = dynamic(() => import("./map-3d"), { ssr: false, loading: () => <div className="space absolute inset-0" /> });
const NONE: MapNode[] = [];

export function MapView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const { data, error } = useApi<{ nodes: MapNode[] }>(`/projects/${project.id}/map`);
  const nodes = data?.nodes ?? NONE;
  const [status, setStatus] = useState<Status | "">("");
  const [pillar, setPillar] = useState("");
  const [spin, setSpin] = useState(true);
  const [noWebgl, setNoWebgl] = useState(false);
  const [big, setBig] = useState(false);
  const map = useRef<MindHandle>(null);
  const keyPanel = useRef<HTMLElement>(null);
  const bars = useRef<HTMLDivElement>(null);
  const selected = get("node");
  const mind = noWebgl || get("style") !== "3d";
  const [wide, setWide] = useState(false);
  const existing = project.mode === "existing";
  const pillars = useMemo(() => nodes.filter((n) => n.level === "pillar"), [nodes]);
  const size = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of nodes) if (n.level === "cluster" && n.parentId) m.set(n.parentId, (m.get(n.parentId) ?? 0) + 1);
    return m;
  }, [nodes]);

  const dim = useCallback((n: MapNode) => Boolean((status && n.status !== status && n.level !== "root") || (pillar && n.id !== pillar && n.parentId !== pillar)), [status, pillar]);

  // the order people browse in: a pillar, its topics, then the next pillar
  const order = useMemo(() => [...nodes.filter((n) => n.level === "root"), ...pillars.flatMap((p) => [p, ...nodes.filter((n) => n.parentId === p.id && n.level === "cluster")])].filter((n) => !dim(n)), [nodes, pillars, dim]);
  const at = order.findIndex((n) => n.id === selected);
  const node = nodes.find((n) => n.id === selected);
  const step = useCallback(
    (by: number) => {
      if (order.length) set({ node: order[at < 0 ? (by > 0 ? 0 : order.length - 1) : (at + by + order.length) % order.length].id });
    },
    [order, at, set],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea, select, dialog, [role=tab]")) return;
      if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  // Escape leaves the browser's full screen without telling the page, so listen for it
  useEffect(() => {
    const onChange = () => !document.fullscreenElement && setBig(false);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  function toggleBig() {
    setBig(!big);
    if (big) void (document.fullscreenElement && document.exitFullscreen());
    else document.documentElement.requestFullscreen?.().catch(() => {}); // filling the window is enough when the browser says no
  }

  function focusPillar(id: string) {
    const next = pillar === id ? "" : id;
    setPillar(next);
    if (selected) set({ node: null });
    map.current?.fit(next ? [next, ...nodes.filter((n) => n.parentId === next).map((n) => n.id)] : undefined);
  }

  if (error) return <Notice tone="error">{error}</Notice>;
  const label = `Topical map of ${project.name}. The Topics page lists the same content as a table.`;
  const covered = selected ? DRAWER_REM : 0;
  const pick = (id: string, panel?: "improve" | "notes") => set(panel ? { node: id, panel } : { node: id });
  return (
    <div className={big ? "fixed inset-0 z-30 flex flex-col bg-rail" : "relative flex min-h-[560px] flex-1 flex-col overflow-hidden rounded-[var(--card)] bg-surface shadow-[var(--shadow-card)] lg:min-h-[480px]"}>
      <div className="relative min-h-[420px] min-w-0 flex-1 lg:min-h-0">
        {nodes.length > 0 &&
          (mind ? (
            <MapMind key={project.id} ref={map} nodes={nodes} selected={selected} dim={dim} onPick={pick} rightRem={covered} bars={bars} label={label} />
          ) : (
            <Map3D ref={map as React.Ref<MapHandle>} nodes={nodes} selected={selected} dim={dim} onPick={pick} left={keyPanel} label={label} spin={spin} rightRem={covered} onFail={() => setNoWebgl(true)}>
              {node && (
                <div className="glass pop hidden items-center gap-1 rounded-xl p-1 sm:flex">
                  <Quick icon={Gauge} label="Improvements" onClick={() => set({ panel: "improve" })} />
                  <Quick icon={NotebookPen} label={node.notes ? `Notes (${node.notes})` : "Add note"} onClick={() => set({ panel: "notes" })} />
                  {node.matchedUrl && (
                    <a href={node.matchedUrl} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-[0.88rem] font-semibold hover:bg-white/10">
                      <ExternalLink className="size-4 text-lime" aria-hidden /> Open page
                    </a>
                  )}
                </div>
              )}
            </Map3D>
          ))}
        {!data && <p className="absolute inset-0 grid place-items-center text-ink-2">Drawing the map…</p>}

        {mind && existing && nodes.length > 0 && (
          <div className="on-light absolute left-3 top-3 sm:left-4 sm:top-4">
            <Bar label="Show only">
              {(["covered", "weak", "gap"] as Status[]).map((s) => (
                <button key={s} aria-pressed={status === s} onClick={() => setStatus(status === s ? "" : s)} className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[0.88rem] font-semibold ${status === s ? "bg-brand-wash text-brand-deep" : "hover:bg-current/10"}`}>
                  <StatusDot status={s} /> {STATUS_LABEL[s]}
                </button>
              ))}
            </Bar>
          </div>
        )}

        <div ref={bars} className={`${mind ? "on-light" : "on-rail"} absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-2 sm:inset-x-4 sm:bottom-4 ${selected ? "sm:pr-[31rem]" : ""}`}>
          <Bar>
            <Tool icon={Minus} label="Zoom out" onClick={() => map.current?.zoom(1 / 1.35)} />
            <Tool icon={Plus} label="Zoom in" onClick={() => map.current?.zoom(1.35)} />
            <Tool
              icon={Scan}
              label="Show the whole map"
              onClick={() => {
                setPillar("");
                if (selected) set({ node: null });
                map.current?.fit();
              }}
            />
            {mind && (
              <Tool
                icon={wide ? FoldHorizontal : UnfoldHorizontal}
                label={wide ? "Close all" : "Open all"}
                onClick={() => {
                  map.current?.openAll(!wide);
                  setWide(!wide);
                }}
              />
            )}
            {!mind && <Tool icon={spin ? Pause : Play} label={spin ? "Stop turning" : "Turn slowly"} onClick={() => setSpin(!spin)} />}
            <Tool icon={big ? Minimize2 : Maximize2} label={big ? "Leave full screen" : "Full screen"} onClick={toggleBig} />
          </Bar>
          <Bar className="max-sm:hidden">
            <Tool icon={ChevronLeft} label="Previous topic" onClick={() => step(-1)} />
            <span className="min-w-[7.5rem] px-1 text-center text-[0.88rem] font-medium" aria-live="polite">
              {at >= 0 ? `${order[at].code}, ${at + 1} of ${order.length}` : `Browse ${order.length}`}
            </span>
            <Tool icon={ChevronRight} label="Next topic" onClick={() => step(1)} />
          </Bar>
          {!noWebgl && (
            <Bar label="Map style">
              {(
                [
                  ["", "Mind map", Waypoints],
                  ["3d", "3D", Box],
                ] as const
              ).map(([key, name, Icon]) => (
                <button key={name} aria-pressed={mind === !key} onClick={() => set({ style: key || null })} className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[0.88rem] font-semibold ${mind === !key ? (mind ? "bg-brand-wash text-brand-deep" : "bg-white/15 text-white") : "opacity-75 hover:opacity-100"}`}>
                  <Icon className="size-4" aria-hidden /> {name}
                </button>
              ))}
            </Bar>
          )}
        </div>
      </div>

      {!mind && (
      <aside
        ref={keyPanel}
        className={`flex max-h-[300px] w-full flex-none flex-col glass on-rail max-lg:border-0 lg:absolute lg:left-4 lg:top-4 lg:max-h-[calc(100%-6.5rem)] lg:w-[18rem] lg:rounded-2xl ${selected ? "max-wide:hidden" : ""}`}
        aria-label="Map key"
      >
        {existing && (
          <div className="flex gap-1.5 border-b border-white/10 p-3" role="group" aria-label="Show only">
            {(["covered", "weak", "gap"] as Status[]).map((s) => {
              const on = status === s;
              return (
                <button key={s} aria-pressed={on} onClick={() => setStatus(on ? "" : s)} className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[0.86rem] font-semibold ${on ? "bg-lime text-rail" : "bg-white/10 hover:bg-white/20"}`}>
                  {!on && <StatusDot status={s} />} {STATUS_LABEL[s]}
                </button>
              );
            })}
          </div>
        )}
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {pillars.map((p) => (
            <li key={p.id}>
              <button aria-pressed={pillar === p.id} onClick={() => focusPillar(p.id)} className={`flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left ${pillar === p.id ? "bg-white/15 font-semibold" : "hover:bg-white/10"}`}>
                <Plate code={p.code} />
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                {pillar === p.id ? <X className="size-4 flex-none" aria-hidden /> : <span className="text-[0.8667rem] text-rail-dim">{size.get(p.id) ?? 0}</span>}
              </button>
            </li>
          ))}
        </ul>
        <p className="hidden border-t border-white/10 p-3 text-[0.8rem] text-rail-dim lg:block">
          Drag to turn, scroll to zoom, click a topic to go to it. Bright balls have a page, glassy ones are gaps. A yellow mark means there is a note.
        </p>
      </aside>
      )}
    </div>
  );
}

function Bar({ label, className = "", children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`glass flex items-center rounded-xl p-1 ${className}`} role="group" aria-label={label}>
      {children}
    </div>
  );
}
function Tool({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="grid size-9 place-items-center rounded-lg hover:bg-current/10">
      <Icon className="size-4" />
    </button>
  );
}
function Quick({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-[0.88rem] font-semibold hover:bg-white/10">
      <Icon className="size-4 text-lime" aria-hidden /> {label}
    </button>
  );
}
