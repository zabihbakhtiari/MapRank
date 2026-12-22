"use client";

import { ArrowRight, FileText, FolderKanban, GitMerge, Link2, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { can, fmt, invalidate, useApi, type Counts, type Paged, type Project } from "@/lib/api";
import { PlanArt } from "./art";
import { ProjectTile } from "./palette";
import { useMe } from "./shell";
import { ArchiveBar, Empty, Notice, Pager, SearchBox, SelectAll, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";

export function ProjectList() {
  const me = useMe();
  const { get, set } = useUrlState();
  const tab = get("tab") || "active";
  const query = new URLSearchParams({ tab, q: get("q"), page: get("page") });
  const { data, error, reload } = useApi<Paged<Project>>(`/projects/list?${query}`);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((p) => p.id));
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const manage = can(me, "admin");
  const running = items.some((p) => p.status === "running");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(reload, 2000);
    return () => clearInterval(t);
  }, [running, reload]);

  const t = data?.tabs;
  return (
    <div className="page space-y-4">
      <Start canAdd={can(me, "editor")} />
      {message && (
        <Notice tone={message.ok ? "ok" : "error"} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Projects">
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
          <Tabs
            label="Project status"
            value={tab}
            onChange={(k) => set({ tab: k === "active" ? null : k, page: null })}
            tabs={[
              { key: "active", label: "Active", count: t?.active },
              { key: "unopened", label: "Not opened", count: t?.unopened },
              { key: "archived", label: "Archived", count: t?.archived },
              { key: "all", label: "All", count: t?.all },
            ]}
          />
          <div className="w-full pb-2.5 sm:w-64 sm:pb-0">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search projects" />
          </div>
        </div>
        {manage && (
          <ArchiveBar
            ids={[...sel.selected]}
            noun="project"
            plural="projects"
            path="/projects/bulk"
            warning="The map, link plan and crawl go with it."
            onDone={(text, ok) => {
              setMessage({ text, ok });
              if (ok) sel.clear();
              invalidate("/projects");
            }}
          />
        )}
        {!data ? (
          <TableSkeleton rows={4} />
        ) : items.length === 0 ? (
          get("q") ? (
            <Empty title={`No project matches “${get("q")}”`}>Try part of the site address or the topic.</Empty>
          ) : tab === "active" ? (
            <Empty title="No projects yet">
              <p>Add a website to crawl, or a topic for a site you are planning.</p>
              {can(me, "editor") && (
                <Link href="/new" className="btn btn-primary mt-4">
                  <Plus /> Map your first site
                </Link>
              )}
            </Empty>
          ) : (
            <Empty title={tab === "unopened" ? "You have opened every result" : "Nothing here"} />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[900px]">
              <thead>
                <tr>
                  {manage && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all projects on this page" />
                    </th>
                  )}
                  <th>Project</th>
                  <th>Coverage</th>
                  <th className="num">To write</th>
                  <th className="num">Links</th>
                  <th className="num">Combine</th>
                  <th>Last analysis</th>
                  <th>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id} data-selected={sel.selected.has(p.id)}>
                    {manage && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(p.id)} onChange={() => sel.toggle(p.id)} aria-label={`Select ${p.name}`} />
                      </td>
                    )}
                    <td>
                      <span className="flex items-center gap-3">
                        <ProjectTile name={p.name} />
                        <span className="min-w-0">
                          <Link href={`/project?id=${p.id}`} className="font-semibold text-brand-deep hover:underline">
                            {p.name}
                          </Link>
                          {p.unopened && (
                            <span className="count ml-2 !px-1.5">
                              New<span className="sr-only"> results, not opened yet</span>
                            </span>
                          )}
                          {p.archivedAt && <span className="chip ml-2">Archived</span>}
                          <span className="block text-[0.8667rem] text-ink-2">
                            {p.mode === "existing" ? "Existing site" : "New site"}
                            {p.counts && `, ${p.counts.topics} topics`}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td>
                      {p.status === "running" ? (
                        <span className="block w-40">
                          <span className="font-semibold">Analysing, {Math.round(p.progress?.pct ?? 0)}%</span>
                          <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
                            <span className="progress-live block h-full rounded-full bg-brand transition-[width]" style={{ width: `${Math.max(3, p.progress?.pct ?? 0)}%` }} />
                          </span>
                        </span>
                      ) : p.counts ? (
                        p.mode === "existing" ? (
                          <Coverage value={p.coverage ?? 0} counts={p.counts} />
                        ) : (
                          <span className="chip">Planned site</span>
                        )
                      ) : (
                        <span className="text-ink-2">{p.status === "error" ? "Analysis stopped" : "Not analysed"}</span>
                      )}
                    </td>
                    <td className="num">{fmt.num(p.counts?.gaps)}</td>
                    <td className="num">{fmt.num(p.counts?.links)}</td>
                    <td className="num">{fmt.num(p.counts?.merges)}</td>
                    <td className="whitespace-nowrap text-ink-2">{fmt.ago(p.analyzedAt)}</td>
                    <td className="num">
                      <Link href={`/project?id=${p.id}`} className="btn btn-sm" aria-label={`Open ${p.name}`}>
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "project" : "projects"} onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}

function Coverage({ value, counts }: { value: number; counts: Counts }) {
  const parts = [
    { label: "Covered", value: counts.covered, color: "var(--covered)" },
    { label: "Weak", value: counts.weak, color: "var(--weak)" },
    { label: "Gap", value: counts.gaps, color: "var(--gap)" },
  ];
  return (
    <span className="flex items-center gap-3" title={parts.map((p) => `${p.value} ${p.label.toLowerCase()}`).join(", ")}>
      <span className="w-10 font-display text-[1.1rem] font-bold">{Math.round(value * 100)}%</span>
      <span className="flex h-2.5 w-36 gap-[2px] overflow-hidden rounded-[4px]" aria-hidden>
        {parts.map((p) => p.value > 0 && <span key={p.label} style={{ flexGrow: p.value, background: p.color }} />)}
      </span>
    </span>
  );
}

/** Start a map from an address, next to what is waiting across every active project. */
function Start({ canAdd }: { canAdd: boolean }) {
  const router = useRouter();
  const [domain, setDomain] = useState("");
  const { data } = useApi<{ projects: Project[] }>("/projects");
  const sum = (k: keyof Counts) => (data ? fmt.num(data.projects.reduce((s, p) => s + (p.counts?.[k] ?? 0), 0)) : "…");
  const totals: [LucideIcon, string, string][] = [
    [FolderKanban, "Projects", data ? fmt.num(data.projects.length) : "…"],
    [FileText, "Pages to write", sum("gaps")],
    [Link2, "Links to add", sum("links")],
    [GitMerge, "Pages to combine", sum("merges")],
  ];
  return (
    <div className={`grid gap-4 ${canAdd ? "xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" : ""}`}>
      {canAdd && (
        <section className="on-rail relative min-h-[210px] overflow-hidden rounded-[var(--card)] bg-rail text-rail-ink">
          <div className="absolute inset-y-0 right-0 hidden w-[52%] [mask-image:linear-gradient(90deg,transparent_12%,#000_48%)] sm:block">
            <PlanArt name="standard" />
          </div>
          <form
            className="relative flex h-full max-w-[460px] flex-col justify-center p-6"
            onSubmit={(e) => {
              e.preventDefault();
              router.push(domain.trim() ? `/new?domain=${encodeURIComponent(domain.trim())}` : "/new");
            }}
          >
            <h2 className="text-[1.5rem] font-bold leading-tight tracking-tight">Map a website’s topic</h2>
            <p className="mt-1.5 max-w-[40ch] text-rail-ink/85">See what to write, what to link and what to combine.</p>
            <div className="mt-5 flex gap-1.5 rounded-[13px] bg-white p-1.5">
              <label className="sr-only" htmlFor="start-domain">
                Website address
              </label>
              <input id="start-domain" className="min-w-0 flex-1 bg-transparent px-2.5 text-ink outline-none placeholder:text-ink-3" inputMode="url" autoComplete="off" spellCheck={false} placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
              <button className="btn btn-primary">
                Build map <ArrowRight />
              </button>
            </div>
            <Link href="/new" className="mt-3 self-start text-[0.9rem] text-rail-ink/85 underline hover:text-white">
              No website yet? Start from a topic
            </Link>
          </form>
        </section>
      )}
      <dl className="panel grid grid-cols-2 gap-px overflow-hidden bg-line">
        {totals.map(([Icon, label, value]) => (
          <div key={label} className="flex flex-col justify-center bg-surface px-5 py-4">
            <dt className="flex items-center gap-2 text-[0.8667rem] font-medium text-ink-2">
              <Icon className="size-4 text-brand" aria-hidden /> {label}
            </dt>
            <dd className="mt-1.5 font-display text-[1.9rem] font-bold leading-none tracking-tight">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
