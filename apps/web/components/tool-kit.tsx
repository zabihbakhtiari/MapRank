"use client";

import { ChevronLeft, ChevronRight, LoaderCircle, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api, can, fmt, invalidate, post, topicHref, useApi, type FoundKeyword, type Health, type Paged, type Project, type RunInfo, type TopicRef } from "@/lib/api";
import { useMe } from "./shell";
import { Empty, IntentBadge, Kd, Notice, Pager, Plate, SearchBox, Select, SelectAll, StatusChip, TableSkeleton, useSelection, useUrlState } from "./ui";
import { CopyButton } from "./improve";

/** One tool: its saved results, the one on screen, and running it again. The latest result opens by itself. */
export function useTool<T>(project: Project, tool: string, key = "run") {
  const { get, set } = useUrlState();
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const runs = useApi<Paged<RunInfo>>(`/projects/${project.id}/runs?tool=${tool}&page=${page}`);
  const id = get(key) || runs.data?.items[0]?.id || "";
  const one = useApi<RunInfo & { data: T }>(id ? `/projects/${project.id}/runs/${id}` : null);
  const run = one.data && one.data.id === id && one.data.tool === tool ? one.data : null;
  /** Name what was pressed, so only that button shows it is working. */
  async function start(body: Record<string, unknown>, which = "main") {
    if (busy) return;
    setBusy(which);
    setError(null);
    try {
      const r = await post<{ id: string }>(`/projects/${project.id}/tools/${tool}`, body);
      invalidate(`/projects/${project.id}/runs`);
      setPage(1);
      set({ [key]: r.id });
    } catch (e) {
      setError((e as Error).message);
    }
    invalidate("/health");
    setBusy("");
  }
  async function remove(gone: string) {
    try {
      await api(`/projects/${project.id}/runs/${gone}`, { method: "DELETE" });
      if (get(key) === gone) set({ [key]: null });
      invalidate(`/projects/${project.id}/runs?`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return { runs: runs.data, run, id, loading: Boolean(id) && !run && !one.error, failed: one.error, reload: one.reload, start, busy, error, setError, remove, open: (r: string) => set({ [key]: r }), setPage };
}

/** What each paid button costs, and whether it can be used at all. */
export function usePrices() {
  const { data } = useApi<Health>("/health");
  return { prices: data?.tools, ready: data ? data.dataforseo.configured : true };
}

export function RunButton({ busy, disabled, price, primary = true, small, children, onClick }: { busy: boolean; disabled?: boolean; price?: number | null; primary?: boolean; small?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button type={onClick ? "button" : "submit"} className={`btn ${primary ? "btn-primary" : ""} ${small ? "btn-sm" : ""}`} disabled={busy || disabled} onClick={onClick}>
      {busy && <LoaderCircle className="animate-spin" />} {children}
      {price !== undefined && <span className={`rounded px-1.5 py-1 text-[0.8rem] ${primary ? "bg-white/20" : "bg-sunken"}`}>{price === null ? "Free" : price ? `about ${fmt.price(price)}` : "…"}</span>}
    </button>
  );
}

/** Saved results, newest first. Opening one again is free. */
function History({ tool }: { tool: ReturnType<typeof useTool> }) {
  const admin = can(useMe(), "admin");
  const [asking, setAsking] = useState("");
  const { runs } = tool;
  if (!runs?.total) return null;
  return (
    <nav aria-label="Saved results" className="flex items-center gap-2">
      <div className="flex min-w-0 flex-1 items-stretch gap-2 overflow-x-auto p-0.5">
        {runs.items.map((r) => {
          const on = r.id === tool.id;
          return (
            <div key={r.id} className={`flex flex-none items-center rounded-xl border bg-surface ${on ? "border-brand" : "border-line hover:border-ink-3"}`}>
              {asking === r.id ? (
                <span className="flex items-center gap-2 px-3 py-2">
                  Delete this result?
                  <button className="btn btn-sm btn-danger" onClick={() => tool.remove(r.id).then(() => setAsking(""))}>
                    Yes, delete
                  </button>
                  <button className="btn btn-sm" onClick={() => setAsking("")}>
                    Keep
                  </button>
                </span>
              ) : (
                <>
                  <button className="max-w-[19rem] px-3 py-2 text-left" aria-current={on || undefined} title={r.summary} onClick={() => tool.open(r.id)}>
                    <span className="block truncate font-semibold">{r.query}</span>
                    <span className="block truncate text-[0.8267rem] text-ink-2">
                      {fmt.ago(r.createdAt)}, {r.cost ? fmt.price(r.cost) : "free"}
                    </span>
                  </button>
                  {admin && on && (
                    <button className="btn btn-quiet btn-sm mr-1.5 !px-2" aria-label={`Delete result for ${r.query}`} title="Delete" onClick={() => setAsking(r.id)}>
                      <Trash2 />
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {runs.pages > 1 && (
        <span className="flex flex-none gap-1">
          <button className="btn btn-sm !px-2" disabled={runs.page <= 1} aria-label="Newer results" onClick={() => tool.setPage(runs.page - 1)}>
            <ChevronLeft />
          </button>
          <button className="btn btn-sm !px-2" disabled={runs.page >= runs.pages} aria-label="Older results" onClick={() => tool.setPage(runs.page + 1)}>
            <ChevronRight />
          </button>
        </span>
      )}
    </nav>
  );
}

/** Form on top, then earlier results to pick from, then the one that is open. */
export function ToolPage({ form, tool, children }: { form: ReactNode; tool: ReturnType<typeof useTool>; children: ReactNode }) {
  const edit = can(useMe(), "editor");
  return (
    <div className="space-y-4">
      {edit && form}
      {tool.error && (
        <Notice tone="error" onClose={() => tool.setError(null)}>
          {tool.error}
        </Notice>
      )}
      {tool.failed && <Notice tone="error">{tool.failed}</Notice>}
      <History tool={tool} />
      {tool.loading ? (
        <div className="panel">
          <TableSkeleton rows={6} />
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** Pages through rows that are already in the browser. */
export function useRows<T>(rows: T[], reset: string) {
  const [state, setState] = useState({ reset, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / 20));
  const page = Math.min(pages, state.reset === reset ? state.page : 1);
  return { items: rows.slice((page - 1) * 20, page * 20), page, pages, total: rows.length, onPage: (p: number) => setState({ reset, page: p }) };
}

export function TopicLink({ projectId, topic }: { projectId: string; topic: TopicRef | null }) {
  if (!topic) return <span className="text-ink-2">Not on the map</span>;
  return (
    <Link href={topicHref(projectId, topic.id)} className="flex items-start gap-2 hover:underline">
      <Plate code={topic.code} /> <span className="leading-snug">{topic.title}</span>
    </Link>
  );
}

/** Twelve months of searches as small bars. */
function Trend({ values }: { values: number[] | undefined }) {
  if (!values?.length) return <span className="text-ink-3">–</span>;
  const top = Math.max(1, ...values);
  return (
    <span className="flex h-6 w-[5.2rem] items-end gap-[2px]" title={`Last ${values.length} months: lowest ${fmt.num(Math.min(...values))}, highest ${fmt.num(top)}`}>
      {values.map((v, i) => (
        <span key={i} className="flex-1 rounded-t-[2px] bg-brand/70" style={{ height: `${Math.max(6, (v / top) * 100)}%` }} />
      ))}
      <span className="sr-only">{values.map(fmt.num).join(", ")}</span>
    </span>
  );
}

/** Keywords from any tool: filter, tick, copy. `theirs` adds the other site's position. */
export function KeywordTable({ keywords, exportHref, theirs, paid = true, title }: { keywords: FoundKeyword[]; exportHref: string; theirs?: string; paid?: boolean; title: string }) {
  const projectId = useUrlState().get("id");
  const [q, setQ] = useState("");
  const [where, setWhere] = useState("");
  const [kd, setKd] = useState("");
  const shown = keywords.filter((k) => (!q || k.kw.includes(q.trim().toLowerCase())) && (!where || (where === "off") === !k.topic) && (!kd || (k.kd !== null && k.kd < Number(kd))));
  const rows = useRows(shown, `${q}|${where}|${kd}|${keywords.length}`);
  const sel = useSelection(rows.items.map((k) => k.kw));
  const off = keywords.filter((k) => !k.topic).length;
  return (
    <section className="panel overflow-hidden" aria-label={title}>
      <div className="panel-head">
        <h3 className="panel-title">{title}</h3>
        <a className="btn btn-sm" href={exportHref} download>
          Export CSV
        </a>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-3">
        <SearchBox value={q} onChange={setQ} placeholder="Filter keywords" />
        <Select
          label="On the map"
          value={where}
          onChange={setWhere}
          options={[
            { value: "", label: "On and off the map" },
            { value: "off", label: `Not on your map (${off})` },
            { value: "on", label: `On your map (${keywords.length - off})` },
          ]}
        />
        {paid && (
          <Select
            label="Difficulty"
            value={kd}
            onChange={setKd}
            options={[
              { value: "", label: "Any difficulty" },
              { value: "30", label: "Easy, under 30" },
              { value: "50", label: "Under 50" },
            ]}
          />
        )}
        {sel.selected.size > 0 && (
          <span className="flex items-center gap-1 font-semibold">
            {sel.selected.size} selected <CopyButton text={[...sel.selected].join("\n")} label="Copy selected" />
          </span>
        )}
      </div>
      {rows.total === 0 ? (
        <Empty title={keywords.length ? "No keyword matches these filters" : "No keywords found"} />
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl tbl-mid min-w-[820px]">
            <thead>
              <tr>
                <th className="w-9">
                  <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all keywords on this page" />
                </th>
                <th>Keyword</th>
                <th>Intent</th>
                {paid && (
                  <>
                    <th className="num">Searches a month</th>
                    {!theirs && <th>12 months</th>}
                    <th className="num">Difficulty</th>
                    <th className="num">Cost per click</th>
                  </>
                )}
                {theirs && <th className="num">Their position</th>}
                <th>Topic on your map</th>
              </tr>
            </thead>
            <tbody>
              {rows.items.map((k) => (
                <tr key={k.kw} data-selected={sel.selected.has(k.kw)}>
                  <td>
                    <input type="checkbox" className="check" checked={sel.selected.has(k.kw)} onChange={() => sel.toggle(k.kw)} aria-label={`Select ${k.kw}`} />
                  </td>
                  <td className="font-semibold">
                    {k.kw}
                    {!theirs && k.rankPos ? <span className="chip ml-2">You rank {k.rankPos}</span> : null}
                  </td>
                  <td>{k.intent ? <IntentBadge intent={k.intent} /> : "–"}</td>
                  {paid && (
                    <>
                      <td className="num">{fmt.num(k.volume)}</td>
                      {!theirs && (
                        <td>
                          <Trend values={k.trend} />
                        </td>
                      )}
                      <td className="num">
                        <Kd value={k.kd} />
                      </td>
                      <td className="num">{k.cpc === null ? "–" : `$${k.cpc.toFixed(2)}`}</td>
                    </>
                  )}
                  {theirs && (
                    <td className="num">
                      {k.rankUrl ? (
                        <a href={k.rankUrl} target="_blank" rel="noreferrer" className="text-brand-deep hover:underline">
                          {k.rankPos}
                        </a>
                      ) : (
                        "–"
                      )}
                    </td>
                  )}
                  <td>
                    <span className="flex items-center gap-2">
                      <TopicLink projectId={projectId} topic={k.topic} />
                      {k.topic && k.topic.status !== "covered" && <StatusChip status={k.topic.status} />}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.total > 0 && <Pager {...rows} noun="keywords" />}
    </section>
  );
}

/** Asks again every few seconds while a result is still being finished. */
export function usePoll(on: boolean, fn: () => void) {
  useEffect(() => {
    if (!on) return;
    const t = setInterval(fn, 6000);
    return () => clearInterval(t);
  }, [on, fn]);
}
