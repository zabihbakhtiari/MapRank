"use client";

import { ArrowRight, Box, ChevronLeft, ChevronRight, ExternalLink, Gauge, Maximize2, Minimize2, Minus, NotebookPen, Pause, Play, Plus, Scan, UnfoldHorizontal, FoldHorizontal, Waypoints, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABEL, topicHref, useApi, type MapNode, type Project, type Status } from "@/lib/api";
import type { MapHandle } from "./map-3d";
import { MapMind, type MindHandle } from "./map-mind";
import { Notice, Plate, StatusDot, useUrlState } from "./ui";

const Map3D = dynamic(() => import("./map-3d"), { ssr: false, loading: () => <div className="space absolute inset-0" /> });
const NONE: MapNode[] = [];

export function MapView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const { data, error } = useApi<{ nodes: MapNode[] }>(`/projects/${project.id}/map`);
  const nodes = data?.nodes ?? NONE;
  const [status, setStatus] = useState<Status | "">("");
  const [spin, setSpin] = useState(true);
  const [noWebgl, setNoWebgl] = useState(false);
  const [big, setBig] = useState(false);
  const map = useRef<MindHandle>(null);
  const bars = useRef<HTMLDivElement>(null);
  const selected = get("node");
  const mind = noWebgl || get("style") !== "3d";
  const [wide, setWide] = useState(false);
  const existing = project.mode === "existing";
  const pillars = useMemo(() => nodes.filter((n) => n.level === "pillar"), [nodes]);
  const dim = useCallback((n: MapNode) => Boolean(status && n.status !== status && n.level !== "root"), [status]);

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

  if (error) return <Notice tone="error">{error}</Notice>;
  const label = `Topical map of ${project.name}. The Topics page lists the same content as a table.`;
  return (
    <div className={big ? "fixed inset-0 z-30 flex flex-col bg-rail" : "relative flex min-h-[560px] flex-1 flex-col overflow-hidden rounded-[var(--card)] bg-surface shadow-[var(--shadow-card)] lg:min-h-[480px]"}>
      <div className="relative min-h-[420px] min-w-0 flex-1 lg:min-h-0">
        {nodes.length > 0 &&
          (mind ? (
            <MapMind key={project.id} ref={map} projectId={project.id} nodes={nodes} selected={selected} dim={dim} onClear={() => set({ node: null })} bars={bars} label={label} />
          ) : (
            <Map3D ref={map as React.Ref<MapHandle>} nodes={nodes} selected={selected} dim={dim} onPick={(id) => set({ node: id })} label={label} spin={spin} onFail={() => setNoWebgl(true)}>
              {node && (
                <div className="on-light">
                  <div className="glass pop hidden items-center gap-1 rounded-xl p-1 sm:flex">
                    <Quick icon={Gauge} label="Improvements" href={`${topicHref(project.id, node.id)}#improvements`} />
                    <Quick icon={NotebookPen} label={node.notes ? `Notes (${node.notes})` : "Add note"} href={`${topicHref(project.id, node.id)}#notes`} />
                    {node.matchedUrl && (
                      <a href={node.matchedUrl} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-[0.88rem] font-semibold hover:bg-current/10">
                        <ExternalLink className="size-4 text-brand" aria-hidden /> Open page
                      </a>
                    )}
                  </div>
                </div>
              )}
            </Map3D>
          ))}
        {!data && <p className="absolute inset-0 grid place-items-center text-ink-2">Drawing the map…</p>}

        {existing && nodes.length > 0 && (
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

        <div ref={bars} className={`on-light absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-2 sm:inset-x-4 sm:bottom-4`}>
          <Bar>
            <Tool icon={Minus} label="Zoom out" onClick={() => map.current?.zoom(1 / 1.35)} />
            <Tool icon={Plus} label="Zoom in" onClick={() => map.current?.zoom(1.35)} />
            <Tool
              icon={Scan}
              label="Show the whole map"
              onClick={() => {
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
          {node && (
            <Link href={topicHref(project.id, node.id)} className="glass pop flex h-11 min-w-0 max-w-[min(26rem,100%)] items-center gap-2.5 rounded-xl pl-3 pr-2.5 text-[0.9rem] font-semibold hover:!border-brand">
              <Plate code={node.code} />
              <span className="min-w-0 truncate">{node.title}</span>
              <span className="flex flex-none items-center gap-1 text-brand-deep">
                Open <ArrowRight className="size-4" aria-hidden />
              </span>
            </Link>
          )}
          {!noWebgl && (
            <Bar label="Map style">
              {(
                [
                  ["", "Mind map", Waypoints],
                  ["3d", "3D", Box],
                ] as const
              ).map(([key, name, Icon]) => (
                <button key={name} aria-pressed={mind === !key} onClick={() => set({ style: key || null })} className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[0.88rem] font-semibold ${mind === !key ? "bg-brand-wash text-brand-deep" : "opacity-75 hover:opacity-100"}`}>
                  <Icon className="size-4" aria-hidden /> {name}
                </button>
              ))}
            </Bar>
          )}
        </div>
      </div>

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
function Quick({ icon: Icon, label, href }: { icon: LucideIcon; label: string; href: string }) {
  return (
    <Link href={href} className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-[0.88rem] font-semibold hover:bg-current/10">
      <Icon className="size-4 text-brand" aria-hidden /> {label}
    </Link>
  );
}
