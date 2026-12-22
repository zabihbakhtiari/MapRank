"use client";

import { Check, Download, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { API, can, fmt, invalidate, post, useApi, type Progress, type Project, type Summary } from "@/lib/api";
import { PlanArt } from "./art";
import { AiOverviewView } from "./tool-ai";
import { BacklinksView } from "./tool-backlinks";
import { CompetitorsView } from "./tool-competitors";
import { KeywordsView } from "./tool-keywords";
import { ImproveView } from "./improve";
import { LinksView } from "./links-view";
import { MapView } from "./map-view";
import { MergesView } from "./merges-view";
import { NotesView } from "./notes";
import { Overview } from "./overview";
import { PagesView } from "./pages-view";
import { SettingsView } from "./settings-view";
import { SECTIONS, sectionHref, sectionsFor } from "./sections";
import { useMe } from "./shell";
import { TopicDrawer } from "./topic-drawer";
import { TopicsView } from "./topics-view";
import { Empty, Notice, useUrlState } from "./ui";

export interface ViewProps {
  project: Project;
  summary: Summary;
}

export function Workspace() {
  const me = useMe();
  const { get, set } = useUrlState();
  const id = get("id");
  const view = get("view") || "overview";
  const { data, error } = useApi<{ project: Project; summary: Summary | null }>(id ? `/projects/${id}` : null);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const opened = useRef("");

  const project = data?.project;
  const unopened = project?.unopened;
  // Runs only in a real, open page, so hovering or prefetching never clears the badge.
  useEffect(() => {
    if (!unopened || opened.current === id) return;
    opened.current = id;
    post(`/projects/${id}/opened`).then(
      () => invalidate("/projects"),
      () => {},
    );
  }, [id, unopened]);
  useEffect(() => {
    if (project?.status === "running") opened.current = "";
  }, [project?.status]);

  if (!id || error)
    return (
      <Empty title={error ?? "No project selected"}>
        <Link href="/" className="btn mt-3">
          See all projects
        </Link>
      </Empty>
    );
  if (!project || project.id !== id)
    return (
      <div className="space-y-4 p-8" aria-label="Loading project">
        <div className="skeleton h-9 w-72" />
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-64 w-full" />
      </div>
    );

  const summary = data?.summary ?? null;
  const running = project.status === "running";
  const edit = can(me, "editor");

  async function analyse(recrawl: boolean) {
    setAsking(false);
    setMessage(null);
    try {
      await post(`/projects/${id}/analyze`, { recrawl });
      invalidate("/projects");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  const exportKind = { topics: "topics", map: "topics", overview: "topics", links: "links", merges: "merges", pages: "pages", improve: "improve" }[view];

  return (
    <div className="flex flex-1 flex-col">
      <div className="page flex-none !pb-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <h2 className="panel-title">{SECTIONS.find((s) => s.key === view)?.long ?? "Overview"}</h2>
            <p className="text-[0.8667rem] text-ink-2">
              {project.mode === "existing" ? (
                <a href={project.domain} target="_blank" rel="noreferrer" className="text-brand-deep hover:underline">
                  {project.domain.replace(/^https?:\/\//, "")}
                </a>
              ) : (
                `New site about ${project.seed}`
              )}
              , analysed {fmt.ago(project.analyzedAt)}
              {project.archivedAt && " (archived)"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {summary && exportKind && (
              <a className="btn" href={`${API}/projects/${id}/export/${exportKind}`} download>
                <Download /> Export {exportKind === "merges" ? "combine list" : exportKind === "improve" ? "improvements" : exportKind}
              </a>
            )}
            {edit && !running && (
              <button className={`btn ${summary ? "" : "btn-primary"}`} aria-expanded={asking} onClick={() => setAsking(!asking)}>
                <RefreshCw /> {summary ? "Re-analyse" : "Analyse"}
              </button>
            )}
          </div>
        </div>
        {asking && !running && (
          <div className="panel mt-3 flex flex-wrap items-center gap-3 px-4 py-3">
            <p className="min-w-0 flex-1 text-[0.9333rem]">
              {project.estimatedCost > 0 ? (
                <>
                  This run buys keyword data for about <strong>{fmt.money(project.estimatedCost)}</strong> from your DataForSEO balance.
                </>
              ) : (
                "This run uses free sources only."
              )}{" "}
              Done and dismissed items stay as they are.
            </p>
            {project.hasCrawl && (
              <button className="btn btn-primary btn-sm" onClick={() => analyse(false)}>
                Use the saved crawl
              </button>
            )}
            <button className={`btn btn-sm ${project.hasCrawl ? "" : "btn-primary"}`} onClick={() => analyse(true)}>
              {project.mode === "existing" ? "Crawl the site again" : "Run it"}
            </button>
            <button className="btn btn-sm btn-quiet" aria-label="Cancel" onClick={() => setAsking(false)}>
              <X />
            </button>
          </div>
        )}
        {/* the rail carries these on a wide screen */}
        <nav aria-label="Project sections" className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] lg:hidden">
          {sectionsFor(project.mode).map((v) => (
            <Link key={v.key} href={sectionHref(id, v.key)} aria-current={v.key === view ? "page" : undefined} className={`flex h-9 flex-none items-center gap-1.5 rounded-full px-3.5 text-[0.9rem] font-semibold ${v.key === view ? "bg-rail text-white" : "bg-surface text-ink-2"}`}>
              {v.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className={`page flex flex-1 flex-col ${view === "map" ? "!px-2 !pb-2 lg:!px-3 lg:!pb-3" : ""}`}>
        {message && (
          <div className="mb-4">
            <Notice tone="error" onClose={() => setMessage(null)}>
              {message}
            </Notice>
          </div>
        )}
        {project.status === "error" && (
          <div className="mb-5">
            <Notice tone="error">
              {project.error ?? "The analysis stopped."} {summary && "The results below are from the previous run."}
            </Notice>
          </div>
        )}
        {view === "settings" ? (
          <SettingsView key={project.updatedAt} project={project} onAnalyse={analyse} running={running} />
        ) : running ? (
          <ProgressPanel project={project} canCancel={edit} />
        ) : !summary ? (
          <Empty title="No results yet">Run an analysis to build the map.</Empty>
        ) : view === "map" ? (
          <MapView project={project} />
        ) : view === "topics" ? (
          <TopicsView project={project} summary={summary} />
        ) : view === "links" ? (
          <LinksView project={project} summary={summary} />
        ) : view === "merges" ? (
          <MergesView project={project} summary={summary} />
        ) : view === "pages" ? (
          <PagesView project={project} />
        ) : view === "improve" ? (
          <ImproveView project={project} />
        ) : view === "notes" ? (
          <NotesView project={project} />
        ) : view === "keywords" ? (
          <KeywordsView project={project} />
        ) : view === "ai" ? (
          <AiOverviewView project={project} />
        ) : view === "competitors" ? (
          <CompetitorsView project={project} />
        ) : view === "backlinks" ? (
          <BacklinksView project={project} />
        ) : (
          <Overview project={project} summary={summary} />
        )}
      </div>
      {get("node") && summary && !running && <TopicDrawer project={project} nodeId={get("node")} onClose={() => set({ node: null, panel: null })} onOpen={(node) => set({ node })} />}
    </div>
  );
}

const STEPS: { key: string; label: string; existing?: boolean }[] = [
  { key: "crawl", label: "Read the site", existing: true },
  { key: "understand", label: "Learn what it is about" },
  { key: "research", label: "Research keywords" },
  { key: "embed", label: "Compare meaning" },
  { key: "cluster", label: "Group into topics" },
  { key: "map", label: "Build the map" },
  { key: "links", label: "Plan internal links", existing: true },
  { key: "consolidate", label: "Find pages to combine", existing: true },
  { key: "save", label: "Save" },
];

function ProgressPanel({ project, canCancel }: { project: Project; canCancel: boolean }) {
  const [p, setP] = useState<Progress>(project.progress ?? { step: "start", label: "Starting", pct: 0 });
  const id = project.id;
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource(`${API}/projects/${id}/events`);
    const refresh = () => {
      invalidate("/projects");
      invalidate("/health");
    };
    es.onmessage = (m) => {
      const e = JSON.parse(m.data) as Progress | null;
      if (!e) return;
      if (e.done) {
        es.close();
        refresh();
        // the run flips its saved status a moment after the last event
        retry = setTimeout(refresh, 400);
      } else setP(e);
    };
    es.onerror = () => {
      es.close();
      retry = setTimeout(refresh, 1500);
    };
    return () => {
      es.close();
      clearTimeout(retry);
    };
  }, [id]);
  const steps = STEPS.filter((s) => !s.existing || project.mode === "existing");
  const at = steps.findIndex((s) => s.key === p.step);
  return (
    <section className="panel grid w-full max-w-[70rem] overflow-hidden md:grid-cols-[300px_minmax(0,1fr)]" aria-label="Analysis progress">
      <div className="h-40 md:h-full">
        <PlanArt name="standard" />
      </div>
      <div className="min-w-0 p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[1.25rem] font-bold" role="status">
          {p.label}
        </h2>
        <span className="font-display text-[1.5rem] font-bold">{Math.round(p.pct)}%</span>
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={Math.round(p.pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Analysis">
        <div className="progress-live h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${Math.max(2, p.pct)}%` }} />
      </div>
      <p className="mt-2 min-h-[1.45em] truncate text-[0.8667rem] text-ink-2">{p.detail}</p>
      <ol className="mt-4 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {steps.map((s, i) => (
          <li key={s.key} className={`flex items-center gap-2.5 ${i === at ? "font-bold" : i < at ? "" : "text-ink-3"}`}>
            <span className={`grid size-5 flex-none place-items-center rounded-full border-[1.5px] ${i < at ? "border-brand bg-brand text-white" : i === at ? "border-brand bg-brand-wash" : "border-line-strong"}`} aria-hidden>
              {i < at ? <Check className="size-3" strokeWidth={3.5} /> : i === at ? <span className="size-2 rounded-full bg-brand" /> : null}
            </span>
            {s.label}
            <span className="sr-only">{i < at ? "done" : i === at ? "in progress" : "waiting"}</span>
          </li>
        ))}
      </ol>
      {canCancel && (
        <button className="btn mt-6" onClick={() => post(`/projects/${id}/cancel`)}>
          Cancel analysis
        </button>
      )}
      </div>
    </section>
  );
}
