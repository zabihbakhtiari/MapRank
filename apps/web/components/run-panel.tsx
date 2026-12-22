"use client";

import { Check, CircleDashed, CircleX, FileSearch, LoaderCircle, Minus, RefreshCw, Search, TriangleAlert, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { API, ApiError, fmt, invalidate, post, useApi, type AnalysisRun, type Estimate, type Parts, type PartState, type Progress, type Project, type Usage } from "@/lib/api";
import { PlanArt } from "./art";
import { EstimateBox, useEstimate } from "./research-form";
import { sectionHref } from "./sections";
import { Notice, Pager, TableSkeleton } from "./ui";

export interface RunChoice {
  recrawl: boolean;
  /** Use the keywords that are already saved. Free. */
  reuse: boolean;
}
export interface Runner {
  start: (o: RunChoice) => Promise<void>;
  error: string | null;
  setError: (e: string | null) => void;
  /** A big order that has to be confirmed first. */
  ask: { o: RunChoice; estimate: Estimate } | null;
  cancelAsk: () => void;
  confirm: () => Promise<void>;
  busy: boolean;
}

export function useRunner(id: string): Runner {
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Runner["ask"]>(null);
  const [busy, setBusy] = useState(false);
  async function send(o: RunChoice, confirm: boolean) {
    setBusy(true);
    setError(null);
    try {
      await post(`/projects/${id}/analyze`, { ...o, confirm });
      setAsk(null);
      invalidate("/projects");
    } catch (e) {
      const body = e instanceof ApiError ? e.body : {};
      if (body.confirm) setAsk({ o, estimate: body.estimate as Estimate });
      else {
        setAsk(null);
        setError((e as Error).message);
      }
    }
    setBusy(false);
  }
  return { start: (o) => send(o, false), error, setError, ask, cancelAsk: () => setAsk(null), confirm: async () => {
      if (ask) await send(ask.o, true);
    }, busy };
}

/** Asks once more before an unusually big order. */
export function BigJob({ estimate, busy, onYes, onNo }: { estimate: Estimate; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Notice tone="warn">
      <p className="font-semibold">This is a big job. Start it?</p>
      <ul className="mt-1 list-disc pl-5">
        {estimate.big.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={onYes}>
          {busy && <LoaderCircle className="animate-spin" />} Yes, start it
        </button>
        <button type="button" className="btn btn-sm" onClick={onNo}>
          No, change it
        </button>
      </div>
    </Notice>
  );
}

/** Three ways to update a map, the free ones first. */
export function UpdatePanel({ project, run, onClose }: { project: Project; run: Runner; onClose: () => void }) {
  const est = useEstimate({ projectId: project.id, reuse: false });
  const [costs, setCosts] = useState(false);
  const existing = project.mode === "existing";
  const ways: { key: string; icon: LucideIcon; title: string; text: string; price: string; o: RunChoice; show: boolean }[] = [
    { key: "free", icon: RefreshCw, title: "Update the map", text: `Uses the saved keywords${existing ? " and pages" : ""}. Choose this after changing settings or putting keywords back.`, price: "Free", o: { recrawl: false, reuse: true }, show: project.hasResearch && (!existing || project.hasCrawl) },
    { key: "read", icon: FileSearch, title: "Read the site again", text: "Reads your pages again and keeps the saved keywords. Choose this after changing the site.", price: "Free", o: { recrawl: true, reuse: true }, show: existing && project.hasResearch },
    { key: "new", icon: Search, title: project.hasResearch ? "New keyword research" : "Run the research", text: `Looks up keywords, numbers and competitors again${existing ? ", and reads the site again" : ""}.`, price: est.data ? (est.data.total ? `about ${fmt.price(est.data.total)}` : "Free") : "…", o: { recrawl: true, reuse: false }, show: true },
  ];
  return (
    <section className="panel mt-3 overflow-hidden" aria-label="Update the map">
      <div className="panel-head">
        <div>
          <h3 className="panel-title">Update the map</h3>
          <p className="mt-0.5 text-[0.8667rem] text-ink-2">Your decisions, notes, and everything you marked done stay as they are.</p>
        </div>
        <button className="btn btn-sm btn-quiet !px-2" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      {run.ask && (
        <div className="p-[1.15rem] pb-0">
          <BigJob estimate={run.ask.estimate} busy={run.busy} onYes={run.confirm} onNo={run.cancelAsk} />
        </div>
      )}
      <ul className="grid divide-line max-lg:divide-y lg:grid-flow-col lg:auto-cols-fr lg:divide-x">
        {ways
          .filter((w) => w.show)
          .map((w, i) => (
            <li key={w.key} className="flex flex-col p-[1.15rem]">
              <p className="flex items-center gap-2 font-semibold">
                <w.icon className="size-4 text-brand" aria-hidden /> {w.title}
                <span className={`chip ml-auto ${w.price === "Free" ? "chip-covered" : ""}`}>{w.price}</span>
              </p>
              <p className="mb-3 mt-1.5 max-w-[52ch] text-[0.9rem] text-ink-2">{w.text}</p>
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <button className={`btn btn-sm ${i === 0 ? "btn-primary" : ""}`} disabled={run.busy || (w.key === "new" && est.data?.enough === false)} onClick={() => run.start(w.o)}>
                  {w.title}
                </button>
                {w.key === "new" && est.data && est.data.total > 0 && (
                  <button className="btn btn-sm btn-quiet" aria-expanded={costs} onClick={() => setCosts(!costs)}>
                    {costs ? "Hide the costs" : "What does it cost?"}
                  </button>
                )}
                {w.key === "new" && (
                  <Link href={sectionHref(project.id, "settings")} className="btn btn-sm btn-quiet">
                    Change the size
                  </Link>
                )}
              </div>
              {w.key === "new" && costs && (
                <div className="mt-3 border-t border-line pt-3">
                  <EstimateBox e={est.data} loading={est.loading} error={est.error} />
                </div>
              )}
              {w.key === "new" && est.data?.enough === false && <p className="mt-2 text-[0.8933rem] text-danger">Your balance is too low for this size. {est.data.fits ? `It can pay for ${est.data.fits.keywords.toLocaleString("en-US")} keywords.` : ""}</p>}
            </li>
          ))}
      </ul>
    </section>
  );
}

/** Maps from before the accuracy checks still work. This offers the free update that adds them. */
export function OldMapNotice({ project, run, edit }: { project: Project; run: Runner; edit: boolean }) {
  if (project.checkedMap || !project.hasResults || project.status === "running") return null;
  return (
    <div className="mb-4">
      <Notice tone="info">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 basis-80">
            <span className="font-semibold">This map was made before the accuracy checks.</span> Update it to leave out searches that do not fit, check every new page idea against your own pages, and see the proof behind each piece of advice. It uses what is already saved.
          </p>
          {edit && project.hasResearch && (
            <button className="btn btn-primary" disabled={run.busy} onClick={() => run.start({ recrawl: project.mode === "existing" && !project.hasCrawl, reuse: true })}>
              {run.busy ? <LoaderCircle className="animate-spin" /> : <RefreshCw />} Update for free
            </button>
          )}
        </div>
      </Notice>
    </div>
  );
}

// ── While it runs ─────────────────────────────────────────────────────────────
const PARTS: { key: string; label: string; existing?: boolean }[] = [
  { key: "crawl", label: "Find and read the pages", existing: true },
  { key: "understand", label: "Learn what the business does" },
  { key: "research", label: "Research keywords" },
  { key: "rivals", label: "Find and read competitors" },
  { key: "volumes", label: "Look up local search numbers" },
  { key: "relevance", label: "Leave out what does not fit" },
  { key: "embed", label: "Compare meaning" },
  { key: "cluster", label: "Group into topics by intent" },
  { key: "map", label: "Build the topical map" },
  { key: "links", label: "Plan internal links", existing: true },
  { key: "consolidate", label: "Find pages to combine", existing: true },
  { key: "google", label: "Check ideas on Google" },
  { key: "audit", label: "Check every recommendation" },
  { key: "save", label: "Save the results" },
];
const STATE: Record<PartState | "waiting", [LucideIcon, string, string]> = {
  done: [Check, "Finished", "border-brand bg-brand text-white"],
  running: [LoaderCircle, "Working", "border-brand bg-brand-wash text-brand-deep [&>svg]:animate-spin"],
  failed: [CircleX, "Did not work", "border-gap bg-gap-wash text-[oklch(0.45_0.17_27)]"],
  skipped: [Minus, "Not needed", "border-line-strong text-ink-3"],
  waiting: [CircleDashed, "Waiting", "border-line text-ink-3"],
};
export function PartList({ parts, mode, waiting = true }: { parts: Parts; mode: Project["mode"]; waiting?: boolean }) {
  return (
    <ol className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
      {PARTS.filter((s) => (!s.existing || mode === "existing") && (waiting || parts[s.key])).map((s) => {
        const [Icon, word, look] = STATE[parts[s.key] ?? "waiting"];
        return (
          <li key={s.key} className="flex items-center gap-2.5">
            <span className={`grid size-[1.35rem] flex-none place-items-center rounded-full border-[1.5px] ${look}`} aria-hidden>
              <Icon className="size-3" strokeWidth={3} />
            </span>
            <span className={`min-w-0 flex-1 ${parts[s.key] === "running" ? "font-semibold" : parts[s.key] ? "" : "text-ink-2"}`}>{s.label}</span>
            <span className="text-[0.8267rem] text-ink-2">{word}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function ProgressPanel({ project, canCancel }: { project: Project; canCancel: boolean }) {
  const [p, setP] = useState<Progress>(project.progress ?? { step: "start", label: "Starting", pct: 0 });
  const id = project.id;
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource(`${API}/projects/${id}/events`);
    const refresh = () => {
      invalidate("/projects");
      invalidate("/dashboard");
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
  return (
    <section className="panel grid w-full max-w-[76rem] overflow-hidden md:grid-cols-[260px_minmax(0,1fr)]" aria-label="Analysis progress">
      <div className="h-32 md:h-full">
        <PlanArt name="standard" />
      </div>
      <div className="min-w-0 p-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-[1.25rem] font-semibold tracking-tight" role="status">
            {p.label}
          </h2>
          <span className="font-display text-[1.5rem] font-semibold tabular-nums">{Math.round(p.pct)}%</span>
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={Math.round(p.pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Analysis">
          <div className="progress-live h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${Math.max(2, p.pct)}%` }} />
        </div>
        <p className="mb-5 mt-2 min-h-[1.45em] truncate text-[0.8667rem] text-ink-2">{p.detail}</p>
        <PartList parts={p.parts ?? {}} mode={project.mode} />
        <p className="mt-5 text-[0.8667rem] text-ink-2">It runs in the background, so you can leave this page. Keywords that were bought are saved, even when a later part stops.</p>
        {canCancel && (
          <button className="btn mt-4" onClick={() => post(`/projects/${id}/cancel`)}>
            <X /> Cancel
          </button>
        )}
      </div>
    </section>
  );
}

// ── What was used ─────────────────────────────────────────────────────────────
const RUN_LOOK: Record<string, [string, string]> = { done: ["chip-covered", "Finished"], error: ["chip-gap", "Stopped"], cancelled: ["", "Cancelled"], running: ["chip-info", "Running"] };
const WHAT: [string, string][] = [
  ["keywords", "keywords"],
  ["competitors", "competitors"],
  ["pages", "pages"],
  ["places", "places"],
  ["serp", "Google checks"],
];
const said = (o: Record<string, unknown> | null) => WHAT.flatMap(([k, label]) => (Number(o?.[k]) ? [`${Number(o![k]).toLocaleString("en-US")} ${label}`] : [])).join(", ");

function RunRow({ r, mode }: { r: AnalysisRun; mode: Project["mode"] }) {
  const [open, setOpen] = useState(false);
  const [cls, label] = RUN_LOOK[r.status] ?? ["", r.status];
  return (
    <>
      <tr>
        <td className="whitespace-nowrap">
          <span className="font-medium">{fmt.time(r.startedAt)}</span>
          <span className="block text-[0.8267rem] text-ink-2">{r.user}</span>
        </td>
        <td>
          <span className={`chip ${cls}`}>{label}</span>
          {r.error && <span className="mt-1 block max-w-[34ch] text-[0.8267rem] text-ink-2">{r.error}</span>}
        </td>
        <td className="text-[0.9rem] text-ink-2">{r.asked.reuse ? "Saved keywords" : said(r.asked) || "–"}</td>
        <td className="text-[0.9rem]">{said(r.got) || "–"}</td>
        <td className="num">{r.cost ? fmt.price(r.cost) : "Free"}</td>
        <td className="num">
          {r.parts && (
            <button className="btn btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : "Steps"}
            </button>
          )}
        </td>
      </tr>
      {open && r.parts && (
        <tr>
          <td colSpan={6} className="!py-4">
            <PartList parts={r.parts} mode={mode} waiting={false} />
          </td>
        </tr>
      )}
    </>
  );
}

export function UsageCard({ project }: { project: Project }) {
  const [page, setPage] = useState(1);
  const { data, error } = useApi<Usage>(`/projects/${project.id}/usage?page=${page}`);
  const money = (n: number | null | undefined) => (n === undefined ? "…" : n === null ? "Unknown" : n ? fmt.price(n) : "$0");
  return (
    <section className="panel overflow-hidden" aria-label="Research history">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">Research history and spending</h2>
          <p className="mt-0.5 text-[0.8667rem] text-ink-2">What each run asked for, what it really found and what it cost.</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
        {(
          [
            ["DataForSEO balance", money(data?.balance)],
            ["Spent this month, all projects", money(data?.month)],
            ["Spent on this project", money(data?.project)],
            ["Next full research, about", money(data?.next)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="bg-surface px-[1.15rem] py-3">
            <dt className="text-[0.8267rem] text-ink-2">{k}</dt>
            <dd className="text-[1.15rem] font-semibold tracking-tight">{v}</dd>
          </div>
        ))}
      </dl>
      {error && (
        <p className="flex items-center gap-2 px-[1.15rem] py-3 text-danger">
          <TriangleAlert className="size-4" aria-hidden /> {error}
        </p>
      )}
      {!data ? (
        !error && <TableSkeleton rows={2} />
      ) : data.total === 0 ? (
        <p className="px-[1.15rem] py-4 text-ink-2">Runs are listed here from the next update on.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl min-w-[760px]">
            <thead>
              <tr>
                <th>Started</th>
                <th>Result</th>
                <th>Asked for</th>
                <th>Got</th>
                <th className="num">Cost</th>
                <th>
                  <span className="sr-only">Steps</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <RunRow key={r.id} r={r} mode={project.mode} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.pages > 1 && <Pager page={data.page} pages={data.pages} total={data.total} noun="runs" onPage={setPage} />}
    </section>
  );
}
