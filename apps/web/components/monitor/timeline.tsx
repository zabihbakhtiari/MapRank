"use client";

import { BadgeCheck, ChartNoAxesCombined, ClipboardCheck, Database, FileBarChart, KeyRound, Lightbulb, ListTodo, SlidersHorizontal, TriangleAlert, Wrench, CircleX, MessageSquareText, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { fmt, useApi, type Paged } from "@/lib/api";
import { monitorHref, type EventRow } from "@/lib/monitor";
import { listQuery } from "../topics-view";
import { Empty, Notice, Pager, SearchBox, TableSkeleton, useUrlState } from "../ui";
import { Choice, useMonitor } from "./bits";

const ICON: Record<string, LucideIcon> = { data: Database, traffic: ChartNoAxesCombined, ranks: KeyRound, crawl: Wrench, "issue-new": TriangleAlert, "issue-resolved": BadgeCheck, opportunity: Lightbulb, recommendation: MessageSquareText, task: ListTodo, plan: ClipboardCheck, report: FileBarChart, settings: SlidersHorizontal, failed: CircleX };

export function EventLine({ e, project }: { e: EventRow; project?: boolean }) {
  const Icon = ICON[e.type] ?? Database;
  const href = e.taskId ? monitorHref("tasks", e.projectId, `&task=${e.taskId}`) : e.recId ? monitorHref("improvements", e.projectId, `&rec=${e.recId}`) : e.type.startsWith("issue") || e.type === "crawl" ? monitorHref("technical", e.projectId) : e.type === "report" ? monitorHref("reports", e.projectId) : e.type === "ranks" ? monitorHref("keywords", e.projectId) : e.type === "plan" ? monitorHref("plan", e.projectId) : null;
  return (
    <li className="flex items-start gap-3 px-[1.15rem] py-2.5">
      <span className={`grid size-8 flex-none place-items-center rounded-[10px] ${e.tone === "good" ? "bg-covered-wash text-brand-deep" : e.tone === "bad" ? "bg-gap-wash text-danger" : "bg-sunken text-ink-2"}`}>
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium leading-snug [overflow-wrap:anywhere]">
          {href ? (
            <Link href={href} className="hover:underline">
              {e.title}
            </Link>
          ) : (
            e.title
          )}
        </p>
        {e.detail && <p className="text-[0.8667rem] text-ink-2 [overflow-wrap:anywhere]">{e.detail}</p>}
        <p className="text-[0.8267rem] text-ink-2">
          {project && `${e.projectName}, `}
          {e.byPerson ? e.user : "MapRank"}, {fmt.time(e.at)}
          {e.url && <span className="[overflow-wrap:anywhere]">, {fmt.path(e.url)}</span>}
        </p>
      </div>
    </li>
  );
}

const KEYS = ["type", "about", "member", "from", "to", "q", "page"];
export function Timeline({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const state = useMonitor();
  const { data, error } = useApi<Paged<EventRow> & { types: Record<string, string> }>(`/monitor/timeline?${listQuery(get, KEYS)}${id ? `&project=${id}` : ""}`);
  const pick = (key: string) => (v: string) => set({ [key]: v || null, page: null });
  const filtered = KEYS.slice(0, 6).some((k) => get(k));
  const days = [...new Set(data?.items.map((e) => new Date(e.at).toDateString()))];
  return (
    <section className="panel overflow-hidden" aria-label="Timeline">
      <div className="tools border-b border-line px-[1.15rem] py-2.5">
        <Choice label="Kind of event" value={get("type")} onChange={pick("type")} options={[["", "Every kind"], ...Object.entries(data?.types ?? {})]} />
        <Choice label="About" value={get("about")} onChange={pick("about")} options={[["", "About anything"], ["rec", "Suggestions"], ["task", "Tasks"], ["issue", "Technical problems"]]} />
        <Choice label="Who" value={get("member")} onChange={pick("member")} options={[["", "Everyone"], ["system", "MapRank itself"], ...(state?.people ?? []).map((p) => [p.id, p.name] as [string, string])]} />
        <span className="flex items-center gap-1.5">
          <input type="date" className="field !w-auto" aria-label="From" value={get("from")} max={get("to") || undefined} onChange={(e) => pick("from")(e.target.value)} />
          <span className="text-ink-2">to</span>
          <input type="date" className="field !w-auto" aria-label="To" value={get("to")} min={get("from") || undefined} onChange={(e) => pick("to")(e.target.value)} />
        </span>
        <div className="w-full sm:ml-auto sm:w-64">
          <SearchBox value={get("q")} onChange={pick("q")} placeholder="Search title, page or keyword" />
        </div>
      </div>
      {error && (
        <div className="p-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {!data && !error ? (
        <TableSkeleton />
      ) : data?.items.length === 0 ? (
        <Empty title={filtered ? "Nothing matches these filters" : "Nothing has happened yet"}>
          {filtered ? (
            <button className="btn mt-3" onClick={() => set(Object.fromEntries(KEYS.map((k) => [k, null])))}>
              Clear the filters
            </button>
          ) : (
            "Data collection, findings, decisions and finished work are written down here as they happen."
          )}
        </Empty>
      ) : (
        days.map((d) => (
          <div key={d}>
            <h2 className="border-b border-line bg-sunken px-[1.15rem] py-1.5 text-[0.8667rem] font-semibold">{new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
            <ul className="border-b border-line py-1">
              {data!.items
                .filter((e) => new Date(e.at).toDateString() === d)
                .map((e) => (
                  <EventLine key={e.id} e={e} project={!id} />
                ))}
            </ul>
          </div>
        ))
      )}
      {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "event" : "events"} onPage={(p) => set({ page: String(p) })} />}
    </section>
  );
}
