"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentType } from "react";
import { monitorHref, type ViewKey } from "@/lib/monitor";
import { Empty, useUrlState } from "../ui";
import { Alerts } from "./alerts";
import { CompareChoice, useMonitor } from "./bits";
import { Improvements } from "./improvements";
import { Keywords } from "./keywords";
import { ProjectOverview } from "./overview";
import { PagePerformance } from "./pages";
import { ContentPlan } from "./plan";
import { AllProjects } from "./projects";
import { Reports } from "./reports";
import { MonitorSettings } from "./settings";
import { Tasks } from "./tasks";
import { TechnicalView } from "./technical";
import { Timeline } from "./timeline";
import { VIEWS } from "./views";

const PAGES: Record<Exclude<ViewKey, "projects">, ComponentType<{ id: string }>> = { overview: ProjectOverview, keywords: Keywords, pages: PagePerformance, technical: TechnicalView, plan: ContentPlan, improvements: Improvements, tasks: Tasks, timeline: Timeline, alerts: Alerts, reports: Reports, settings: MonitorSettings };

export function Monitor() {
  const router = useRouter();
  const { get } = useUrlState();
  const state = useMonitor();
  const view = VIEWS.find((v) => v.key === get("view")) ?? VIEWS[0];
  // pages about one website open the first monitored one when none is chosen
  const needsOne = view.one || view.key === "settings";
  const id = get("id") || (needsOne ? (state?.projects.find((p) => p.enabled) ?? state?.projects[0])?.id : "") || "";
  const project = state?.projects.find((p) => p.id === id);
  const unknown = Boolean(state && id && !project);
  const Page = view.key === "projects" ? null : PAGES[view.key];
  return (
    <div className="page space-y-4">
      <div className="view-head flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 className="panel-title">{view.label}</h2>
          <p className="text-[0.8667rem] text-ink-2">{view.note}</p>
        </div>
        {view.key !== "projects" && (state?.projects.length ?? 0) > 0 && !get("report") && (
          <div className="flex flex-wrap items-center gap-2">
            {view.key === "overview" && <CompareChoice value="28" />}
            <select className="field !w-auto max-w-full pr-8 font-semibold" aria-label="Project" value={id} onChange={(e) => router.push(monitorHref(view.key, e.target.value))}>
              {!needsOne && <option value="">All projects</option>}
              {unknown && <option value={id}>Archived project</option>}
              {state!.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {!Page ? (
        <AllProjects />
      ) : !state ? (
        <div className="skeleton h-96 !rounded-2xl" />
      ) : needsOne && !id ? (
        <section className="panel">
          <Empty title="No projects yet">
            <p>Add a website first. Then it can be monitored.</p>
            <Link href="/new" className="btn btn-primary mt-4">
              Add a website
            </Link>
          </Empty>
        </section>
      ) : (
        <Page key={`${view.key}${needsOne ? id : ""}`} id={id} />
      )}
    </div>
  );
}
