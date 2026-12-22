"use client";

import Link from "next/link";
import { fmt, useApi, type Paged } from "@/lib/api";
import { Empty, Notice, PageHeader, Pager, SearchBox, TableSkeleton, Tabs, useUrlState } from "./ui";

interface ActivityRow {
  id: string;
  at: number;
  user: string;
  ip: string;
  action: string;
  entity: string;
  projectId: string | null;
  label: string;
  detail: string | null;
}
interface SigninRow {
  id: string;
  at: number;
  email: string;
  ok: boolean;
  reason: string;
  ip: string;
  location: string;
  device: string;
}
const ENTITY: Record<string, string> = { project: "project", topic: "topic", link: "link suggestion", merge: "combine suggestion", fix: "improvement", note: "note on", tool: "tool", user: "person", monitoring: "monitoring of", setting: "setting", keyword: "keyword", rival: "competitor", issue: "technical problem", plan: "plan", recommendation: "suggestion", task: "task", report: "report" };

export function ActivityLog() {
  const { get, set } = useUrlState();
  const signins = get("view") === "signins";
  const tab = get("tab") || "all";
  const { data, error } = useApi<Paged<ActivityRow | SigninRow>>(`/log/${signins ? "signins" : "activity"}?${new URLSearchParams({ tab, q: get("q"), page: get("page") })}`);
  const t = data?.tabs;
  const tabs = signins
    ? [
        { key: "all", label: "All", count: t?.all },
        { key: "ok", label: "Successful", count: t?.ok },
        { key: "failed", label: "Failed", count: t?.failed },
      ]
    : [
        { key: "all", label: "All", count: t?.all },
        { key: "projects", label: "Projects", count: t?.projects },
        { key: "suggestions", label: "Suggestions", count: t?.suggestions },
        { key: "notes", label: "Notes and tools", count: t?.notes },
        { key: "monitoring", label: "Monitoring", count: t?.monitoring },
        { key: "people", label: "People", count: t?.people },
      ];
  return (
    <div className="page space-y-4">
      <PageHeader sub={signins ? "Every sign-in, including the ones that failed" : "Every change, who made it and from where"}>
        <div className="flex rounded-[10px] bg-[oklch(0.927_0.006_165)] p-1" role="group" aria-label="Which log">
          {(
            [
              ["", "Changes"],
              ["signins", "Sign-ins"],
            ] as const
          ).map(([view, label]) => (
            <button key={view} aria-pressed={signins === (view === "signins")} className={`h-8 rounded-[7px] px-3 text-[0.9rem] font-semibold ${signins === (view === "signins") ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2 hover:text-ink"}`} onClick={() => set({ view, tab: null, q: null, page: null })}>
              {label}
            </button>
          ))}
        </div>
      </PageHeader>
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label={signins ? "Sign-ins" : "Changes"}>
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
          <Tabs label="Filter" value={tab} tabs={tabs} onChange={(k) => set({ tab: k === "all" ? null : k, page: null })} />
          <div className="w-full py-2 sm:w-64">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder={signins ? "Search email, IP or device" : "Search person or item"} />
          </div>
        </div>
        {!data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          <Empty title="Nothing recorded for this filter" />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[760px]">
              <thead>
                {signins ? (
                  <tr>
                    <th>When</th>
                    <th>Email</th>
                    <th>Result</th>
                    <th>Device</th>
                    <th>Location</th>
                  </tr>
                ) : (
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>What</th>
                    <th>IP</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {data.items.map((r) =>
                  "email" in r ? (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap text-ink-2">{fmt.time(r.at)}</td>
                      <td className="font-semibold">{r.email}</td>
                      <td>
                        <span className={`chip ${r.ok ? "chip-covered" : "chip-gap"}`}>{r.reason}</span>
                      </td>
                      <td>{r.device}</td>
                      <td>
                        {r.location} <span className="text-ink-2">{r.ip}</span>
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap text-ink-2">{fmt.time(r.at)}</td>
                      <td className="font-semibold">{r.user}</td>
                      <td>
                        <span className="first-letter:uppercase inline-block">{r.action}</span> <span className="text-ink-2">{/analysis|password|role/.test(r.action) ? "for" : ENTITY[r.entity]}</span>{" "}
                        {r.projectId && r.action !== "deleted" ? (
                          <Link className="font-semibold hover:underline" href={`/project?id=${r.projectId}`}>
                            {r.label}
                          </Link>
                        ) : (
                          <strong>{r.label}</strong>
                        )}
                        {r.detail && <span className="block text-[0.8667rem] text-ink-2">{r.detail}</span>}
                      </td>
                      <td className="text-ink-2">{r.ip || "–"}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="entries" onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}
