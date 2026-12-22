"use client";

import { ArrowLeft, Download, FilePlus2 } from "lucide-react";
import { useState } from "react";
import { API, can, fmt, post, useApi } from "@/lib/api";
import { show, type Metric, type ReportDetail, type ReportRows, type ReportSection } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { ArchiveBar, Empty, Notice, Pager, SelectAll, TableSkeleton, useSelection, useUrlState } from "../ui";
import { Choice, Detail, Fresh, ListHead, refresh, useMonitor, useOpened } from "./bits";
import { SoloTrend } from "./chart";

export function Reports({ id }: { id: string }) {
  const me = useMe();
  const admin = can(me, "admin");
  const { get, set } = useUrlState();
  const open = get("report");
  const { data, error } = useApi<ReportRows>(open ? null : `/monitor/reports?${listQuery(get, ["tab", "type", "q", "page"])}${id ? `&project=${id}` : ""}`);
  const [flash, setFlash] = useState<Flash>(null);
  const [making, setMaking] = useState(false);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((r) => String(r.id)));
  const t = data?.tabs;
  if (open) return <Viewer key={open} rid={open} onBack={() => set({ report: null })} />;
  return (
    <div className="space-y-4">
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Reports">
        <ListHead
          label="Reports"
          first="all"
          tab={get("tab") || "all"}
          search="Search reports"
          tabs={[
            { key: "all", label: "All", count: t?.all },
            { key: "unopened", label: "Not opened", count: t?.unopened },
            { key: "archived", label: "Archived", count: t?.archived },
          ]}
        >
          <Choice label="Kind" value={get("type")} onChange={(v) => set({ type: v || null, page: null })} options={[["", "Every kind"], ...Object.entries(data?.types ?? {})]} />
          {can(me, "editor") && (
            <button className="btn btn-primary ml-auto" onClick={() => setMaking(true)}>
              <FilePlus2 /> New report
            </button>
          )}
        </ListHead>
        {admin && (
          <ArchiveBar
            ids={[...sel.selected]}
            noun="report"
            plural="reports"
            path="/monitor/reports/bulk"
            warning="The data behind it stays."
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              refresh();
            }}
          />
        )}
        {!data && !error ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <Empty title={get("q") || get("type") ? "No report matches" : "No reports yet"}>While monitoring is on, weekly and monthly reports are made automatically. You can also make one now for any dates.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[760px]">
              <thead>
                <tr>
                  {admin && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all reports on this page" />
                    </th>
                  )}
                  <th>Report</th>
                  <th>Days</th>
                  <th>Made</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} data-selected={sel.selected.has(String(r.id))}>
                    {admin && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(String(r.id))} onChange={() => sel.toggle(String(r.id))} aria-label={`Select ${r.title}`} />
                      </td>
                    )}
                    <td>
                      <span className="flex items-baseline gap-2">
                        <Fresh on={r.unopened} />
                        <button className="text-left font-semibold text-brand-deep hover:underline" onClick={() => set({ report: String(r.id) }, { push: true })}>
                          {data!.types[r.type]}
                        </button>
                      </span>
                      {!id && <span className="block text-[0.8267rem] text-ink-2">{r.projectName}</span>}
                    </td>
                    <td className="whitespace-nowrap">
                      {show.day(r.from)} to {show.day(r.to, true)}
                    </td>
                    <td className="text-ink-2">
                      {fmt.ago(r.at)} by {r.user}
                    </td>
                    <td className="num">
                      <a className="btn btn-sm" href={`${API}/monitor/reports/${r.id}/pdf`} download>
                        <Download /> PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "report" : "reports"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      {making && data && <Maker id={id} d={data} onClose={() => setMaking(false)} onMade={(n) => set({ report: String(n) }, { push: true })} />}
    </div>
  );
}

function Maker({ id, d, onClose, onMade }: { id: string; d: ReportRows; onClose: () => void; onMade: (id: number) => void }) {
  const state = useMonitor();
  const [project, setProject] = useState(id);
  const [type, setType] = useState("weekly");
  const [sections, setSections] = useState<ReadonlySet<string>>(new Set(d.parts.weekly));
  const [own, setOwn] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = project || state?.projects.find((p) => p.enabled)?.id || state?.projects[0]?.id || "";
  async function make() {
    setBusy(true);
    try {
      const r = await post<{ id: number }>("/monitor/reports", { projectId: chosen, type, sections: [...sections], ...(own ? { from, to } : {}) });
      refresh();
      onMade(r.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Detail
      back="All reports"
      label="New report"
      title="New report"
      onClose={onClose}
      aside={
        <fieldset>
          <legend className="label">Parts</legend>
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {Object.entries(d.sections).map(([k, v]) => (
              <label key={k} className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  className="check"
                  checked={sections.has(k)}
                  onChange={() => {
                    const next = new Set(sections);
                    if (!next.delete(k)) next.add(k);
                    setSections(next);
                  }}
                />
                {v}
              </label>
            ))}
          </div>
        </fieldset>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <label className="label" htmlFor="rp-project">
          Project
        </label>
        <select id="rp-project" className="field" value={chosen} onChange={(e) => setProject(e.target.value)}>
          {state?.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="rp-type">
          Kind of report
        </label>
        <select
          id="rp-type"
          className="field"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setSections(new Set(d.parts[e.target.value]));
          }}
        >
          {Object.entries(d.types).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className="label">Days</legend>
        <div className="space-y-2">
          <label className="flex items-center gap-2.5">
            <input type="radio" name="days" className="accent-brand" checked={!own} onChange={() => setOwn(false)} /> The usual days for this kind
          </label>
          <label className="flex items-center gap-2.5">
            <input type="radio" name="days" className="accent-brand" checked={own} onChange={() => setOwn(true)} /> My own dates
          </label>
          {own && (
            <div className="flex items-center gap-2 pl-6">
              <input type="date" className="field !w-auto" aria-label="From" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-ink-2">to</span>
              <input type="date" className="field !w-auto" aria-label="To" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </div>
          )}
        </div>
      </fieldset>
      <button className="btn btn-primary" disabled={busy || !sections.size || !chosen || (own && !(from && to))} onClick={make}>
        <FilePlus2 /> Make the report
      </button>
    </Detail>
  );
}

function Viewer({ rid, onBack }: { rid: string; onBack: () => void }) {
  const { data: r, error } = useApi<ReportDetail>(`/monitor/reports/${rid}`);
  useOpened(`/monitor/reports/${rid}/opened`, r?.unopened);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button className="btn" onClick={onBack}>
          <ArrowLeft /> All reports
        </button>
        {r && (
          <a className="btn btn-primary" href={`${API}/monitor/reports/${rid}/pdf`} download>
            <Download /> Download as PDF
          </a>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!r && !error && <div className="skeleton h-[70vh] !rounded-2xl" />}
      {r && (
        <article className="panel mx-auto max-w-[68rem] p-5 sm:p-8">
          <header className="border-b border-line pb-5">
            <h2 className="text-[1.6rem] font-bold leading-tight tracking-tight">{r.title}</h2>
            <p className="mt-1 text-ink-2">
              {r.report.project.name}
              {r.report.project.domain && show.host(r.report.project.domain) !== r.report.project.name && `, ${show.host(r.report.project.domain)}`}. Made {show.date(r.at)} by {r.user}.
            </p>
            <p className="mt-2 text-[0.9rem] text-ink-2">
              Search numbers: {show.day(r.report.period.from, true)} to {show.day(r.report.period.to, true)}, compared with {show.day(r.report.period.prevFrom, true)} to {show.day(r.report.period.prevTo, true)}. Tasks and problems: {show.day(r.report.work.from, true)} to {show.day(r.report.work.to, true)}. {r.report.period.note}
            </p>
          </header>
          <div className="divide-y divide-line">
            {r.report.sections.map((s) => (
              <Part key={s.key} s={s} />
            ))}
          </div>
          <footer className="border-t border-line pt-5">
            <h3 className="font-bold">Where the numbers come from</h3>
            <ul className="mt-2 space-y-1 text-[0.9rem] text-ink-2">
              {r.report.sources.map((s) => (
                <li key={s.label}>
                  <span className="font-medium text-ink">{s.label}:</span> {s.text}
                </li>
              ))}
            </ul>
          </footer>
        </article>
      )}
    </div>
  );
}
function Part({ s }: { s: ReportSection }) {
  const unit: Metric["unit"] = s.chart?.unit === "position" ? "position" : s.chart?.unit === "percent" ? "percent" : "number";
  return (
    <section className="py-6">
      <h3 className="text-[1.2rem] font-bold tracking-tight">{s.title}</h3>
      {s.source && <p className="text-[0.8267rem] text-ink-2">{s.source}</p>}
      {s.text && (
        <ul className="mt-3 max-w-[80ch] space-y-1.5">
          {s.text.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {s.stats && s.stats.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
          {s.stats.map((x) => (
            <div key={x.label}>
              <dt className="text-[0.8667rem] text-ink-2">{x.label}</dt>
              <dd className="font-display text-[1.4rem] font-bold leading-tight">{x.value}</dd>
              {(x.change || x.was) && (
                <dd className="text-[0.8667rem]">
                  {x.change && <span className={`font-semibold ${x.good === null ? "text-ink-2" : x.good ? "text-brand-deep" : "text-danger"}`}>{x.change}</span>} {x.was && <span className="text-ink-2">from {x.was}</span>}
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
      {s.chart && s.chart.points.length > 1 && (
        <figure className="mt-5">
          <figcaption className="mb-1.5 font-semibold">{s.chart.label}</figcaption>
          <SoloTrend dots={s.chart.points} unit={unit} label={s.chart.label} height={180} />
        </figure>
      )}
      {s.table && s.table.rows.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="tbl min-w-[560px]">
            <thead>
              <tr>
                {s.table.head.map((h, i) => (
                  <th key={h} className={s.table!.align?.[i] === "r" ? "num" : ""}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((c, j) => (
                    <td key={j} className={s.table!.align?.[j] === "r" ? "num" : "[overflow-wrap:anywhere]"}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.empty && <p className="mt-3 text-ink-2">{s.empty}</p>}
    </section>
  );
}
