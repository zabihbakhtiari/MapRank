"use client";

import { ArrowRight, Check, Copy, RefreshCw, RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { LEVEL_LABEL, can, fmt, invalidate, post, topicHref, useApi, type Fix, type FixList, type Improvements, type ItemState, type Level, type LinkRow, type Project } from "@/lib/api";
import { useMe } from "./shell";
import { STATE_TABS, listQuery, type Flash } from "./topics-view";
import { BulkBar, Empty, ExternalUrl, Notice, Pager, Plate, Ring, SearchBox, Select, SelectAll, Stamp, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";

const LEVEL_CHIP: Record<Level, string> = { high: "chip-gap", medium: "chip-weak", low: "" };

export function LevelChip({ level }: { level: Level }) {
  return <span className={`chip ${LEVEL_CHIP[level]}`}>{LEVEL_LABEL[level]}</span>;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-sm btn-quiet"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check /> : <Copy />} {done ? "Copied" : label}
    </button>
  );
}

export function ScoreRing({ score, size = 76 }: { score: number; size?: number }) {
  const color = score >= 85 ? "var(--covered)" : score >= 60 ? "var(--weak)" : "var(--gap)";
  return (
    <Ring
      size={size}
      width={size > 100 ? 14 : 9}
      parts={[
        { label: "Score", value: score, color },
        { label: "Left to gain", value: 100 - score, color: "var(--line)" },
      ]}
    >
      <span className="font-display text-[1.35rem] font-bold leading-none">{score}</span>
    </Ring>
  );
}

const Part = ({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) => (
  <section className="border-t border-line p-[1.15rem]">
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h3 className="font-bold">{title}</h3>
      {side}
    </div>
    <div className="mt-1.5">{children}</div>
  </section>
);

/** Everything that would make this topic's page better, or how to write it when it does not exist yet. */
export function Improve({ project, nodeId }: { project: Project; nodeId: string }) {
  const path = `/projects/${project.id}/topics/${nodeId}/improve`;
  const { data, error, loading, reload } = useApi<Improvements>(path);
  const edit = can(useMe(), "editor");
  const [message, setMessage] = useState<string | null>(null);
  if (!data)
    return error ? (
      <div className="p-[1.15rem]">
        <Notice tone="error">{error}</Notice>
      </div>
    ) : (
      <div className="space-y-3 p-[1.15rem]" role="status">
        <p className="text-ink-2">Opening the page and checking it…</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-16" />
        ))}
      </div>
    );

  if (data.kind === "write") {
    const b = data.brief;
    const outline = [`Title: ${b.title}`, `H1: ${b.h1}`, `Address: ${b.url}`, "", ...b.sections.map((s) => `H2: ${s.heading}`), ...(b.questions.length ? ["", "Questions to answer:", ...b.questions.map((q) => `- ${q}`)] : [])].join("\n");
    return (
      <>
        <div className="flex items-start justify-between gap-3 p-[1.15rem]">
          <p className="max-w-[44ch] text-ink-2">There is no page for this topic yet. This is a plan for writing it.</p>
          <CopyButton text={outline} label="Copy plan" />
        </div>
        <Part title="Set-up">
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
            {(
              [
                ["Title", b.title],
                ["Main heading", b.h1],
                ["Address", b.url],
                ["Kind of page", b.pageType],
                ["Structured data", b.schema],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-2">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Part>
        {b.sections.length > 0 && (
          <Part title="Sections to write">
            <ol className="list-decimal space-y-1 pl-5">
              {b.sections.map((s) => (
                <li key={s.heading}>
                  {s.heading}
                  {s.volume ? <span className="text-ink-2">, {fmt.num(s.volume)} searches a month</span> : null}
                </li>
              ))}
            </ol>
          </Part>
        )}
        {b.questions.length > 0 && (
          <Part title="Questions to answer">
            <ul className="list-disc space-y-1 pl-5">
              {b.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </Part>
        )}
        <p className="border-t border-line p-[1.15rem] text-[0.8667rem] text-ink-2">Check that every section fits what you really offer before you write it.</p>
      </>
    );
  }

  const open = data.fixes.filter((f) => f.state === "open");
  const closed = data.fixes.filter((f) => f.state !== "open");
  async function mark(kind: "fix" | "link", id: string, state: ItemState) {
    try {
      await post(`/projects/${project.id}/state`, { kind, ids: [id], state });
      setMessage(null);
      invalidate(`/projects/${project.id}`);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  const row = (f: Fix) => (
    <li key={f.id} className="py-3 first:pt-1">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {f.title} <LevelChip level={f.level} /> <Stamp state={f.state} />
          </p>
          <p className="mt-1 text-[0.9333rem] text-ink-2">{f.detail}</p>
          {f.copy && !f.copy.includes("\n") && <p className="mt-1.5 rounded-lg bg-sunken px-2.5 py-1.5 font-medium">{f.copy}</p>}
        </div>
        {edit && (
          <button className="btn btn-sm flex-none" aria-label={`${f.state === "open" ? "Mark fixed" : "Put back"}: ${f.title}`} onClick={() => mark("fix", f.id, f.state === "open" ? "done" : "open")}>
            {f.state === "open" ? <Check /> : <RotateCcw />} {f.state === "open" ? "Fixed" : "Undo"}
          </button>
        )}
      </div>
      {f.copy && <CopyButton text={f.copy} label={f.copy.includes("\n") ? "Copy the list" : "Copy"} />}
    </li>
  );
  return (
    <>
      <div className="flex items-center gap-4 p-[1.15rem]">
        <ScoreRing score={data.score} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{open.length ? `${open.length} ${open.length === 1 ? "thing" : "things"} to improve` : "Nothing left to fix here"}</p>
          <p className="text-[0.8667rem] text-ink-2">{data.checkedLive ? "Checked on the live page just now" : "The page did not open, so this uses the last crawl"}</p>
          <ExternalUrl url={data.url} />
        </div>
        <button className="btn btn-sm" disabled={loading} onClick={reload}>
          <RefreshCw className={loading ? "animate-spin" : ""} /> Check again
        </button>
      </div>
      {message && (
        <div className="px-[1.15rem] pb-[1.15rem]">
          <Notice tone="error">{message}</Notice>
        </div>
      )}
      {open.length > 0 && (
        <Part title="Fix on the page">
          <ul className="divide-y divide-line">{open.map(row)}</ul>
        </Part>
      )}
      {data.answers.length > 0 && (
        <Part title="Easy to quote in AI answers">
          <p className="mb-2 text-[0.8667rem] text-ink-2">Google has no special switch for AI Overviews. Pages that answer clearly are the ones it can quote.</p>
          <ul className="space-y-2">
            {data.answers.map((a) => (
              <li key={a.label} className="flex items-start gap-2.5">
                {a.ok ? <Check className="mt-0.5 size-4 flex-none text-covered" aria-label="Good" /> : <TriangleAlert className="mt-0.5 size-4 flex-none text-weak" aria-label="Could be better" />}
                <span>
                  <span className="font-medium">{a.label}.</span> <span className="text-ink-2">{a.note}</span>
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <LinkRows title="Add links to this page from" rows={data.linksIn} side="from" onDone={edit ? (id) => mark("link", id, "done") : undefined} />
      <LinkRows title="Add links on this page to" rows={data.linksOut} side="to" onDone={edit ? (id) => mark("link", id, "done") : undefined} />
      {data.facts && (
        <Part title="Measured now">
          <p className="text-[0.9333rem] text-ink-2">
            Answered in {fmt.secs(data.facts.ms)}, {fmt.num(data.facts.words)} words, {data.facts.headings} subheadings, {data.facts.images} images, {data.facts.kb} KB of HTML.
            {data.facts.schema.length > 0 && ` Structured data: ${data.facts.schema.join(", ")}.`}
          </p>
        </Part>
      )}
      {closed.length > 0 && (
        <Part title="Dealt with">
          <ul className="divide-y divide-line">{closed.map(row)}</ul>
        </Part>
      )}
    </>
  );
}

function LinkRows({ title, rows, side, onDone }: { title: string; rows: LinkRow[]; side: "from" | "to"; onDone?: (id: string) => void }) {
  if (!rows.length) return null;
  return (
    <Part title={title}>
      <ul className="space-y-2">
        {rows.map((l) => (
          <li key={l.id} className="flex items-start gap-2.5">
            <Plate code={side === "from" ? l.fromCode : l.toCode} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium leading-snug">{side === "from" ? l.fromTitle : l.toTitle}</span>
              <span className="text-[0.8667rem] text-ink-2">Anchor: {l.anchor}</span>
            </span>
            {onDone && (
              <button className="btn btn-sm flex-none" aria-label={`Mark added: ${l.anchor}`} onClick={() => onDone(l.id)}>
                <Check /> Added
              </button>
            )}
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** The whole site's list of improvements, from the last crawl. */
export function ImproveView({ project }: { project: Project }) {
  const edit = can(useMe(), "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<FixList>(`/projects/${project.id}/improve?${listQuery(get, ["tab", "level", "check", "q", "page"])}`);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((f) => f.id));
  const [flash, setFlash] = useState<Flash>(null);
  const top = Math.max(1, ...(data?.checks ?? []).map((c) => c.count));
  const filtered = Boolean(get("q") || get("level") || get("check"));
  return (
    <div className="space-y-4">
      <section className="panel flex flex-wrap items-center gap-x-8 gap-y-2 px-[1.15rem] py-3.5" aria-label="Site score">
        <div className="flex items-center gap-4 py-1">
          {!data ? <div className="skeleton size-[84px] !rounded-full" /> : data.score != null && <ScoreRing score={data.score} size={84} />}
          <div className="max-w-[21rem]">
            <h3 className="panel-title">On-page score</h3>
            <p className="mt-0.5 text-[0.9rem] text-ink-2">{data ? `${data.clean} of ${data.checked} pages have nothing to fix.` : "Checking pages…"} From the crawl {fmt.ago(project.analyzedAt)}. Open a topic to check its page live.</p>
          </div>
        </div>
        {data && data.checks.length > 0 && (
          <ul className="-mx-2.5 grid min-w-[min(100%,20rem)] flex-1 grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-1 sm:mx-0">
            {data.checks.map((c) => {
              const on = get("check") === c.key;
              return (
                <li key={c.key}>
                  <button aria-pressed={on} onClick={() => set({ check: on ? null : c.key, page: null })} className={`w-full rounded-lg px-2.5 py-2 text-left ${on ? "bg-brand-wash" : "hover:bg-sunken"}`}>
                    <span className="flex justify-between gap-3">
                      <span className={on ? "font-semibold" : ""}>{c.label}</span>
                      <strong className="font-semibold">{c.count}</strong>
                    </span>
                    <span className="mt-1.5 block h-1.5 rounded-full bg-brand" style={{ width: `${Math.max(3, (c.count / top) * 100)}%` }} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
        {flash && (
          <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
            {flash.text}
          </Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <section className="panel overflow-hidden" aria-label="Improvements">
          <div className="border-b border-line px-[1.15rem]">
            <Tabs label="Progress" value={get("tab") || "open"} onChange={(k) => set({ tab: k === "open" ? null : k, page: null })} tabs={STATE_TABS(data?.tabs)} />
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-3">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search page or problem" />
            <Select label="Importance" value={get("level")} onChange={(level) => set({ level, page: null })} options={[{ value: "", label: "Any importance" }, ...(["high", "medium", "low"] as Level[]).map((l) => ({ value: l, label: `${LEVEL_LABEL[l]}${data ? ` (${data.levels[l]})` : ""}` }))]} />
            {filtered && (
              <button className="btn btn-quiet" onClick={() => set({ q: null, level: null, check: null, page: null })}>
                Clear filters
              </button>
            )}
          </div>
          {edit && (
            <BulkBar
              projectId={project.id}
              kind="fix"
              ids={[...sel.selected]}
              noun="improvement"
              doneLabel="Mark fixed"
              onDone={(text, ok) => {
                setFlash({ text, ok });
                if (ok) sel.clear();
                invalidate(`/projects/${project.id}`);
              }}
            />
          )}
          {!data ? (
            <TableSkeleton />
          ) : items.length === 0 ? (
            <Empty title={filtered ? "Nothing matches these filters" : "Nothing in this tab"} />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl min-w-[860px]">
                <thead>
                  <tr>
                    {edit && (
                      <th className="w-9">
                        <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all improvements on this page" />
                      </th>
                    )}
                    <th className="w-[30%]">Page</th>
                    <th>What to improve</th>
                    <th>Importance</th>
                    <th>
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((f) => (
                    <tr key={f.id} data-selected={sel.selected.has(f.id)}>
                      {edit && (
                        <td>
                          <input type="checkbox" className="check" checked={sel.selected.has(f.id)} onChange={() => sel.toggle(f.id)} aria-label={`Select ${f.title} on ${f.pageTitle}`} />
                        </td>
                      )}
                      <td>
                        <span className="flex gap-2.5">
                          <Plate code={f.nodeCode} />
                          <span className="min-w-0">
                            <span className="block font-semibold leading-snug">{f.pageTitle}</span>
                            <ExternalUrl url={f.url} />
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="flex flex-wrap items-center gap-2 font-semibold">
                          {f.title} <Stamp state={f.state} />
                        </span>
                        <span className="mt-0.5 block text-[0.9333rem] text-ink-2">{f.detail}</span>
                        {f.copy && (
                          <span className="mt-1 flex flex-wrap items-center gap-x-1">
                            <span className="rounded-md bg-sunken px-2 py-1 font-medium">{f.copy}</span> <CopyButton text={f.copy} />
                          </span>
                        )}
                      </td>
                      <td>
                        <LevelChip level={f.level} />
                      </td>
                      <td className="num">
                        {f.nodeId ? (
                          <Link className="btn btn-sm" aria-label={`Open ${f.nodeTitle}`} href={`${topicHref(project.id, f.nodeId)}#improvements`}>
                            Open <ArrowRight />
                          </Link>
                        ) : (
                          <Link className="btn btn-sm" href={`/project?id=${project.id}&view=pages&q=${encodeURIComponent(f.url)}`}>
                            Page <ArrowRight />
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="improvements" onPage={(p) => set({ page: String(p) })} />}
        </section>
    </div>
  );
}
