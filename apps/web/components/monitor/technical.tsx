"use client";

import { Download, EyeOff, Play, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { API, can, fmt, post, useApi, type Paged } from "@/lib/api";
import { EVERY, show, type ChangeRow, type Every, type Issue, type Severity, type Technical } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { Empty, ExternalUrl, Notice, Pager, SearchBox, SelectAll, TableSkeleton, useSelection, useUrlState } from "../ui";
import { Choice, ListHead, SeverityChip, refresh } from "./bits";

export const FIELD: Record<string, string> = { "new page": "New page", answer: "Answer of the page", title: "Title", "meta description": "Description", "main heading": "Main heading", canonical: "Main address (canonical)", noindex: "Hidden from Google (noindex)", words: "Number of words", "links from other pages": "Links from other pages" };
const STATE: Record<Issue["state"], [string, string]> = { new: ["New", "chip-gap"], back: ["Came back", "chip-gap"], existing: ["Still there", ""], resolved: ["Solved", "chip-covered"], ignored: ["Ignored", ""] };

export function TechnicalView({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const changes = get("list") === "changes";
  return (
    <div className="space-y-4">
      <div className="flex w-fit rounded-[10px] bg-[oklch(0.927_0.006_165)] p-1" role="group" aria-label="Which list">
        {(
          [
            [false, "Problems"],
            [true, "Changes on the site"],
          ] as const
        ).map(([on, label]) => (
          <button key={label} aria-pressed={changes === on} className={`h-8 rounded-[7px] px-3 text-[0.9rem] font-semibold ${changes === on ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2 hover:text-ink"}`} onClick={() => set({ list: on ? "changes" : null, tab: null, q: null, page: null })}>
            {label}
          </button>
        ))}
      </div>
      {changes ? <Changes id={id} /> : <Problems id={id} />}
    </div>
  );
}

// the limits Google itself uses for "good" and "poor"
const VITALS = { lcp: { label: "Main content visible", good: 2500, poor: 4000, text: (v: number) => `${(v / 1000).toFixed(1)} s` }, inp: { label: "Reaction to a tap", good: 200, poor: 500, text: (v: number) => `${Math.round(v)} ms` }, cls: { label: "Page jumping around", good: 0.1, poor: 0.25, text: (v: number) => v.toFixed(2) } };

function Problems({ id }: { id: string }) {
  const me = useMe();
  const edit = can(me, "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<Technical>(`/monitor/projects/${id}/technical?${listQuery(get, ["tab", "severity", "check", "q", "page"])}`);
  const [flash, setFlash] = useState<Flash>(null);
  const [open, setOpen] = useState<number | null>(null);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((i) => String(i.id)));
  const running = data?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [running]);
  const t = data?.tabs;
  const last = data?.last;
  const tab = get("tab") || "open";

  async function act(action: "ignore" | "open") {
    try {
      const r = await post<{ changed: number }>(`/monitor/projects/${id}/issues`, { ids: [...sel.selected], action });
      setFlash({ text: `${r.changed} ${r.changed === 1 ? "problem" : "problems"} ${action === "ignore" ? "ignored. They stay in the history and no longer count" : "put back"}.`, ok: true });
      sel.clear();
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  async function check() {
    try {
      await post(`/monitor/projects/${id}/run`, { kinds: ["site", "analyse"] });
      setFlash({ text: "Reading the site. The list updates by itself.", ok: true });
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  return (
    <>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="panel p-[1.15rem]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="panel-title">Last site check</h2>
            {edit && (
              <button className="btn btn-sm" disabled={running} onClick={check}>
                <Play /> {running ? "Reading the site" : "Check now"}
              </button>
            )}
          </div>
          {!data ? (
            <div className="skeleton mt-3 h-24" />
          ) : last ? (
            <>
              <p className="mt-2 text-[0.9333rem] text-ink-2">
                {show.date(last.at)}, {show.num(last.pages)} pages read{last.complete ? "" : `. It stopped at the limit of ${show.num(last.limit)} pages, so this is not the whole site`}. {data.every !== "off" && `Checked ${EVERY[data.every as Every].toLowerCase()}.`}
              </p>
              <div className="-mx-2 mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(["critical", "high", "medium", "low"] as Severity[]).map((l) => (
                  <button key={l} className={`rounded-lg p-2 text-left hover:bg-sunken ${get("severity") === l ? "bg-sunken" : ""}`} aria-pressed={get("severity") === l} onClick={() => set({ severity: get("severity") === l ? null : l, page: null })}>
                    <SeverityChip level={l} />
                    <span className="mt-2 block font-display text-[1.6rem] font-bold leading-none">{data.levels[l]}</span>
                  </button>
                ))}
              </div>
              <p className="mt-3 border-t border-line pt-3 text-[0.9rem]">
                {last.first ? "This was the first check, so everything in it is a starting point." : `Since the check before: ${last.counts.new} new, ${last.counts.back} came back, ${last.counts.resolved} solved, ${last.changes} changes on pages.`}
              </p>
            </>
          ) : (
            <p className="mt-2 text-ink-2">The site has not been checked yet.</p>
          )}
        </section>
        <section className="panel p-[1.15rem]">
          <h2 className="panel-title">Speed for real visitors</h2>
          {!data ? (
            <div className="skeleton mt-3 h-24" />
          ) : data.vitals.length ? (
            <>
              <table className="mt-2 w-full text-[0.9333rem]">
                <thead>
                  <tr className="text-left text-[0.8rem] text-ink-2">
                    <th className="py-1 font-semibold">Measure</th>
                    {data.vitals.map((v) => (
                      <th key={v.form} className="py-1 text-right font-semibold">
                        {v.form === "PHONE" ? "Phone" : v.form === "DESKTOP" ? "Computer" : v.form}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(["lcp", "inp", "cls"] as const).map((k) => (
                    <tr key={k}>
                      <td className="py-2">{VITALS[k].label}</td>
                      {data.vitals.map((v) => {
                        const n = v[k];
                        const [cls, word] = n === null ? ["", "No data"] : n <= VITALS[k].good ? ["chip-covered", "good"] : n <= VITALS[k].poor ? ["chip-weak", "fair"] : ["chip-gap", "poor"];
                        return (
                          <td key={v.form} className="py-2 pl-2 text-right">
                            <span className={`chip ${cls}`}>{n === null ? word : `${VITALS[k].text(n)}, ${word}`}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[0.8267rem] text-ink-2">Chrome UX Report, 28 days up to {show.day(data.vitals[0].date, true)}.</p>
            </>
          ) : (
            <p className="mt-2 text-[0.9333rem] text-ink-2">{data.vitalsReady && !data.vitalsAsked ? "Not collected yet. It comes with the first run after monitoring starts." : data.vitalsReady ? "Google has no speed data for this site. It needs enough Chrome visitors first." : "Needs a free Google API key in the settings file of the server (GOOGLE_API_KEY)."}</p>
          )}
        </section>
      </div>

      <section className="panel overflow-hidden" aria-label="Problems">
        <ListHead
          label="Problems"
          first="open"
          tab={tab}
          search="Search page or problem"
          tabs={[
            { key: "open", label: "Open", count: t?.open },
            { key: "new", label: "New", count: t?.new },
            { key: "back", label: "Came back", count: t?.back },
            { key: "existing", label: "Still there", count: t?.existing },
            { key: "resolved", label: "Solved", count: t?.resolved },
            { key: "ignored", label: "Ignored", count: t?.ignored },
          ]}
        >
          <Choice label="Importance" value={get("severity")} onChange={(v) => set({ severity: v || null, page: null })} options={[["", "Any importance"], ["critical", "Critical"], ["high", "High"], ["medium", "Medium"], ["low", "Low"]]} />
          <Choice label="Problem" value={get("check")} onChange={(v) => set({ check: v || null, page: null })} options={[["", "Every problem"], ...(data?.kinds ?? []).map((k) => [k.key, `${k.label} (${k.n})`] as [string, string])]} />
          <a className="btn ml-auto" href={`${API}/monitor/export/issues?project=${id}`} download>
            <Download /> Export
          </a>
        </ListHead>
        {edit && sel.selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-wash px-[1.15rem] py-2.5" role="region" aria-label="Bulk actions">
            <span className="mr-1 text-[0.9333rem] font-bold">{sel.selected.size} selected</span>
            <button className="btn btn-sm" onClick={() => act("ignore")}>
              <EyeOff /> Ignore
            </button>
            <button className="btn btn-sm" onClick={() => act("open")}>
              <RotateCcw /> Put back
            </button>
          </div>
        )}
        {!data ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <Empty title={!last ? "The site has not been checked yet" : tab === "open" && !get("q") && !get("severity") && !get("check") ? "No open problems" : "Nothing in this list"}>{!last && "The first check runs when monitoring starts."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[900px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all problems on this page" />
                    </th>
                  )}
                  <th>Problem</th>
                  <th>Importance</th>
                  <th>State</th>
                  <th className="w-[36%]">What to do</th>
                  <th>First seen</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} data-selected={sel.selected.has(String(i.id))}>
                    {edit && (
                      <td>
                        <input type="checkbox" className="check mt-0.5" checked={sel.selected.has(String(i.id))} onChange={() => sel.toggle(String(i.id))} aria-label={`Select ${i.label}`} />
                      </td>
                    )}
                    <td className="max-w-[420px]">
                      <span className="font-semibold">{i.label}</span>
                      <span className="block">
                        <ExternalUrl url={i.url} />
                      </span>
                      {i.evidence.length > 0 && (
                        <button className="mt-1 text-[0.8267rem] font-semibold text-brand-deep hover:underline" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>
                          {open === i.id ? "Hide what was found" : "See what was found"}
                        </button>
                      )}
                      {open === i.id && (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[0.8667rem] text-ink-2 [overflow-wrap:anywhere]">
                          {i.evidence.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>
                      <SeverityChip level={i.severity} />
                    </td>
                    <td>
                      <span className={`chip ${STATE[i.state][1]}`}>{STATE[i.state][0]}</span>
                      {i.timesBack > 0 && <span className="mt-1 block text-[0.8rem] text-ink-2">Back {i.timesBack} times</span>}
                    </td>
                    <td className="text-[0.9rem]">{i.fix}</td>
                    <td className="whitespace-nowrap text-ink-2">
                      {show.date(i.firstSeen)}
                      {i.resolvedAt && <span className="block text-[0.8267rem]">Solved {fmt.ago(i.resolvedAt)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "problem" : "problems"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      {data && data.checks.length > 1 && (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="panel-title">Earlier checks</h2>
          </div>
          <div className="max-h-80 overflow-auto">
            <table className="tbl min-w-[520px]">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Pages read</th>
                  <th className="num">Open</th>
                  <th className="num">New</th>
                  <th className="num">Solved</th>
                </tr>
              </thead>
              <tbody>
                {data.checks.map((c) => (
                  <tr key={c.at}>
                    <td>
                      {fmt.time(c.at)} {!c.usable && <span className="chip chip-weak ml-1">The site did not answer, not counted</span>}
                    </td>
                    <td className="num">{show.num(c.pages)}</td>
                    <td className="num">{show.num(c.open)}</td>
                    <td className="num">{show.num(c.new)}</td>
                    <td className="num">{show.num(c.resolved)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function Changes({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const { data, error } = useApi<Paged<ChangeRow>>(`/monitor/projects/${id}/changes?${listQuery(get, ["q", "field", "page"])}`);
  return (
    <section className="panel overflow-hidden" aria-label="Changes on the site">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-2.5">
        <Choice label="What changed" value={get("field")} onChange={(v) => set({ field: v || null, page: null })} options={[["", "Every change"], ...Object.entries(FIELD)]} />
        <div className="w-full sm:ml-auto sm:w-64">
          <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search pages" />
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
        <Empty title={get("q") || get("field") ? "No change matches" : "No changes seen yet"}>Each site check is compared with the one before it, so changes show up from the second check.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl min-w-[820px]">
            <thead>
              <tr>
                <th>Seen on</th>
                <th>Page</th>
                <th>What</th>
                <th className="w-[26%]">Before</th>
                <th className="w-[26%]">After</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((c) => (
                <tr key={c.id}>
                  <td className="whitespace-nowrap text-ink-2">{show.date(c.at)}</td>
                  <td>
                    <ExternalUrl url={c.url} />
                  </td>
                  <td className="font-medium">{FIELD[c.field] ?? c.field}</td>
                  <td className="text-ink-2 [overflow-wrap:anywhere]">{c.before || "Empty"}</td>
                  <td className="[overflow-wrap:anywhere]">{c.after || "Empty"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "change" : "changes"} onPage={(p) => set({ page: String(p) })} />}
    </section>
  );
}
