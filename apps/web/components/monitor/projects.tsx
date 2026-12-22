"use client";

import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { can, fmt, useApi } from "@/lib/api";
import { HEALTH, monitorHref, show, type HealthState, type ProjectRow, type ProjectRows } from "@/lib/monitor";
import { ProjectTile } from "../palette";
import { useMe } from "../shell";
import { listQuery } from "../topics-view";
import { Empty, Notice, Pager, TableSkeleton, useUrlState } from "../ui";
import { Change, Choice, CompareChoice, HealthChip, ListHead, Meter, useMonitor } from "./bits";

const KEYS = ["compare", "from", "to", "q", "tab", "industry", "member", "has", "sort", "page"];

export function AllProjects() {
  const me = useMe();
  const { get, set } = useUrlState();
  const state = useMonitor();
  const { data, error } = useApi<ProjectRows>(`/monitor/projects?${listQuery(get, KEYS)}`);
  const [rules, setRules] = useState(false);
  const pick = (key: string) => (v: string) => set({ [key]: v || null, page: null });
  const s = data?.summary;
  const tiles: [string, number | undefined, string, string][] = [
    ["Need attention", s?.attention, "Websites with a low health score", monitorHref("projects", null, "&tab=attention")],
    ["New suggestions", s?.fresh, "Waiting for your decision", monitorHref("improvements")],
    ["Ready for review", s?.review, "Work that someone finished", monitorHref("tasks", null, "&tab=review")],
    ["Overdue tasks", s?.overdue, "Past their due date", monitorHref("tasks", null, "&tab=overdue")],
    ["Critical problems", s?.critical, "Open technical problems", monitorHref("projects", null, "&has=critical")],
  ];
  const t = data?.tabs;
  const filtered = Boolean(get("q") || get("industry") || get("member") || get("has"));
  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <dl className="panel grid grid-cols-2 gap-px overflow-hidden bg-line lg:grid-cols-5">
        {tiles.map(([label, n, note, href]) => (
          <Link key={label} href={href} className="bg-surface p-[1.15rem] transition-colors last:col-span-2 hover:bg-[oklch(0.985_0.006_160)] lg:last:col-span-1">
            <dt className="text-[0.8667rem] font-medium text-ink-2">{label}</dt>
            <dd className="mt-2 font-display text-[1.9rem] font-bold leading-none tracking-tight">{n ?? "…"}</dd>
            <dd className="mt-1.5 text-[0.8267rem] text-ink-2">{note}</dd>
          </Link>
        ))}
      </dl>

      <section className="panel overflow-hidden" aria-label="Projects">
        <ListHead
          label="Project health"
          first="all"
          tab={get("tab") || "all"}
          search="Search projects"
          tabs={[{ key: "all", label: "All", count: t?.all }, ...(["attention", "look", "good", "none"] as HealthState[]).map((k) => ({ key: k, label: HEALTH[k], count: t?.[k] }))]}
        >
          <CompareChoice value={data?.compare ?? "28"} />
          {Boolean(data?.industries.length) && <Choice label="Industry" value={get("industry")} onChange={pick("industry")} options={[["", "Every industry"], ...data!.industries.map((i) => [i, i] as [string, string])]} />}
          <Choice label="Team member" value={get("member")} onChange={pick("member")} options={[["", "Everyone"], ...(state?.people ?? []).map((p) => [p.id, p.name] as [string, string])]} />
          <Choice label="Only projects with" value={get("has")} onChange={pick("has")} options={[["", "Any work"], ["tasks", "With open tasks"], ["critical", "With critical problems"], ["chances", "With opportunities"]]} />
          <Choice label="Order" value={get("sort")} onChange={pick("sort")} options={[["", "Lowest health first"], ["name", "Name"], ["clicks", "Most clicks"], ["change", "Biggest fall in clicks"], ["issues", "Most problems"], ["tasks", "Most open tasks"], ["recs", "Most suggestions"]]} />
          <button className="btn btn-sm btn-quiet ml-auto" aria-expanded={rules} onClick={() => setRules(!rules)}>
            How health is counted
          </button>
        </ListHead>
        {rules && data && (
          <ul className="list-disc space-y-1 border-b border-line bg-sunken py-3 pl-9 pr-4 text-[0.9rem]">
            {data.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        {!data ? (
          <TableSkeleton rows={4} />
        ) : data.items.length === 0 ? (
          <Empty title={filtered ? "No project matches these filters" : get("tab") ? "No project in this group" : "No projects yet"}>
            {filtered ? (
              <button className="btn mt-3" onClick={() => set({ q: null, industry: null, member: null, has: null })}>
                Clear the filters
              </button>
            ) : !get("tab") && can(me, "editor") ? (
              <Link href="/new" className="btn btn-primary mt-3">
                <Plus /> Add a website
              </Link>
            ) : null}
          </Empty>
        ) : (
          <ul>
            {data.items.map((p) => (
              <Row key={p.id} p={p} />
            ))}
          </ul>
        )}
        {data?.note && (
          <p className="border-t border-line px-[1.15rem] py-2.5 text-[0.8267rem] text-ink-2">
            {data.note.text}. Search Console is a few days behind, so its newest day is {data.days.map((d) => show.day(d)).join(" and ")}. {data.note.note}
          </p>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "project" : "projects"} onPage={(n) => set({ page: String(n) })} />}
      </section>
    </div>
  );
}

function Row({ p }: { p: ProjectRow }) {
  const cells: { label: string; value: string; below: React.ReactNode; href: string }[] = [
    { label: "Clicks", value: show.num(p.clicks?.now), below: p.clicks?.now === null || !p.clicks ? "Not known" : <Change figure={p.clicks} short />, href: monitorHref("overview", p.id) },
    { label: "Times shown", value: show.num(p.impressions?.now), below: <Change figure={p.impressions} short />, href: monitorHref("overview", p.id) },
    { label: "Position", value: show.pos(p.position?.now), below: <Change figure={p.position} unit="position" up={false} short />, href: monitorHref("keywords", p.id, "&list=searches") },
    { label: "Visits", value: show.num(p.sessions?.now), below: <Change figure={p.sessions} short />, href: monitorHref("overview", p.id) },
    { label: "Keywords", value: show.num(p.keywords.tracked), below: p.keywords.checked ? `${p.keywords.up} up, ${p.keywords.down} down` : p.keywords.tracked ? "Not checked" : "None tracked", href: monitorHref("keywords", p.id) },
    { label: "Problems", value: p.checked ? show.num(p.issues.open) : "–", below: p.checked ? (p.issues.critical ? `${p.issues.critical} critical` : "None critical") : "Not checked", href: monitorHref("technical", p.id) },
    { label: "Suggestions", value: show.num(p.recs.fresh), below: `${p.recs.chances} ${p.recs.chances === 1 ? "opportunity" : "opportunities"}`, href: monitorHref("improvements", p.id) },
    { label: "Tasks", value: show.num(p.tasks.pending), below: p.tasks.overdue ? <span className="font-semibold text-danger">{p.tasks.overdue} overdue</span> : `${p.tasks.completed} completed`, href: monitorHref("tasks", p.id) },
  ];
  return (
    <li className="grid gap-x-6 gap-y-4 border-b border-line px-[1.15rem] py-4 last:border-b-0 xl:grid-cols-[minmax(230px,1.1fr)_minmax(0,3.4fr)_auto] xl:items-center">
      <div className="flex min-w-0 items-start gap-3">
        <ProjectTile name={p.name} />
        <div className="min-w-0">
          <Link href={monitorHref("overview", p.id)} className="block truncate font-semibold text-brand-deep hover:underline">
            {p.name}
          </Link>
          <p className="truncate text-[0.8267rem] text-ink-2">{[p.domain ? show.host(p.domain) : "No address yet", p.industry].filter(Boolean).join(", ")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {p.enabled ? <HealthChip state={p.health.state} /> : <span className="chip">Monitoring is off</span>}
            {p.health.score !== null && <span className="text-[0.8267rem] text-ink-2">{p.health.score} of 100</span>}
          </div>
        </div>
      </div>
      {p.enabled || p.updatedAt ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 2xl:grid-cols-8">
          {cells.map((c) => (
            <Link key={c.label} href={c.href} className="min-w-0 rounded-md hover:bg-sunken">
              <dt className="text-[0.8rem] text-ink-2">{c.label}</dt>
              <dd className="font-display text-[1.15rem] font-bold leading-tight tracking-tight">{c.value}</dd>
              <dd className="truncate text-[0.8267rem] text-ink-2">{c.below}</dd>
            </Link>
          ))}
        </dl>
      ) : (
        <p className="text-[0.9333rem] text-ink-2">Nothing has been collected for this project. Start monitoring to follow its clicks, positions and problems.</p>
      )}
      <div className="flex items-center gap-3 xl:w-40 xl:flex-col xl:items-stretch xl:gap-2">
        {p.enabled || p.updatedAt ? (
          <>
            {p.plan !== null && (
              <div className="flex-1 xl:flex-none">
                <p className="mb-1 flex justify-between text-[0.8rem] text-ink-2">
                  <span>Plan done</span> <strong className="text-ink">{Math.round(p.plan * 100)}%</strong>
                </p>
                <Meter value={p.plan} label="Plan done" />
              </div>
            )}
            <p className="text-[0.8rem] text-ink-2">{p.failed.length ? <span className="font-semibold text-danger">{p.failed[0]} failed</span> : `Updated ${fmt.ago(p.updatedAt)}`}</p>
          </>
        ) : (
          <Link href={monitorHref("settings", p.id)} className="btn btn-sm">
            Set up <ArrowRight />
          </Link>
        )}
      </div>
    </li>
  );
}
