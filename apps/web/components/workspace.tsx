"use client";

import { Download, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { API, can, fmt, invalidate, post, useApi, type Project, type Summary } from "@/lib/api";
import { AuditView } from "./audit-view";
import { AiOverviewView } from "./tool-ai";
import { BacklinksView } from "./tool-backlinks";
import { CompetitorsView } from "./tool-competitors";
import { KeywordIdeas } from "./tool-keywords";
import { ImproveView } from "./improve";
import { KeywordList } from "./keyword-list";
import { LinksView } from "./links-view";
import { MapView } from "./map-view";
import { MergesView } from "./merges-view";
import { NotesView } from "./notes";
import { Overview } from "./overview";
import { PagesView } from "./pages-view";
import { PlanView } from "./plan-view";
import { OldMapNotice, ProgressPanel, UpdatePanel, useRunner } from "./run-panel";
import { SettingsView } from "./settings-view";
import { SECTIONS, sectionHref, sectionsFor } from "./sections";
import { useMe } from "./shell";
import { TopicsView } from "./topics-view";
import { Empty, Notice, useUrlState } from "./ui";

export interface ViewProps {
  project: Project;
  summary: Summary;
}

export function Workspace() {
  const me = useMe();
  const { get } = useUrlState();
  const id = get("id");
  const view = get("view") || "overview";
  const { data, error } = useApi<{ project: Project; summary: Summary | null }>(id ? `/projects/${id}` : null);
  const run = useRunner(id);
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

  const exportKind = { topics: "topics", map: "topics", overview: "topics", links: "links", merges: "merges", pages: "pages", improve: "improve", plan: "plan", audit: "audit", keywords: "keywords", competitors: "competitors" }[view];
  const EXPORT: Record<string, string> = { merges: "combine list", improve: "improvements", plan: "the plan", audit: "the audit" };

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
                <Download /> Export {EXPORT[exportKind] ?? exportKind}
              </a>
            )}
            {edit && !running && (
              <button className={`btn ${summary ? "" : "btn-primary"}`} aria-expanded={asking} onClick={() => setAsking(!asking)}>
                <RefreshCw /> {summary ? "Update the map" : "Analyse"}
              </button>
            )}
          </div>
        </div>
        {asking && !running && <UpdatePanel project={project} run={run} onClose={() => setAsking(false)} />}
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
        {run.error && (
          <div className="mb-4">
            <Notice tone="error" onClose={() => run.setError(null)}>
              {run.error}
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
        {["overview", "map", "topics", "plan", "audit", "keywords"].includes(view) && <OldMapNotice project={project} run={run} edit={edit} />}
        {view === "settings" ? (
          <SettingsView key={project.updatedAt} project={project} run={run} running={running} />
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
        ) : view === "plan" ? (
          <PlanView project={project} />
        ) : view === "audit" ? (
          <AuditView project={project} />
        ) : view === "keywords" ? (
          <KeywordList project={project} run={run} />
        ) : view === "ideas" ? (
          <KeywordIdeas project={project} />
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
    </div>
  );
}
