"use client";

import { ArrowRight, Check, ChevronDown, CircleAlert, CircleCheck, FileCheck2, FilePlus2, Microscope, PencilLine, RotateCcw, SearchCheck, SearchX, X } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { can, fmt, invalidate, post, topicHref, useApi, type ItemKind, type PlanItem, type PlanList, type PlanSection, type Project } from "@/lib/api";
import { Lollipops, Stat } from "./charts";
import { DECIDED, decide } from "./decision";
import { CopyButton } from "./improve";
import { EvidenceList, Sure, Volume, localHead, wideHead } from "./quality";
import { sectionHref } from "./sections";
import { useMe } from "./shell";
import type { Flash } from "./topics-view";
import { BulkBar, Empty, ExternalUrl, IntentBadge, Kd, Notice, Pager, Plate, SearchBox, SelectAll, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";

/** Everything worth doing in one place, in the order it should be looked at. */
export function PlanView({ project }: { project: Project }) {
  const edit = can(useMe(), "editor");
  const { get, set } = useUrlState();
  const query = new URLSearchParams([["section", get("section")], ["q", get("q")], ["why", get("why")], ["page", get("page")]].filter(([, v]) => v));
  const { data, error } = useApi<PlanList>(`/projects/${project.id}/plan?${query}`);
  const [flash, setFlash] = useState<Flash>(null);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((x) => x.id));
  if (!data) return error ? <Notice tone="error">{error}</Notice> : <div className="panel"><TableSkeleton /></div>;

  const t = data.totals;
  const section = data.section;
  const now = data.sections.find((s) => s.id === section)!;
  const kind = items[0]?.kind;
  const topics = kind === "topic";
  const local = localHead(data.places);
  const done = (text: string, ok: boolean) => {
    setFlash({ text, ok });
    if (ok) sel.clear();
    invalidate(`/projects/${project.id}`);
  };
  return (
    <div className="space-y-4">
      <section aria-label="Totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={FilePlus2} label="New pages needed" value={fmt.num(t.newPages)} note={t.newPages ? "Each one passed every check" : "No new page is necessary"} href={`${sectionHref(project.id, "plan")}&section=opportunities`} />
        <Stat icon={PencilLine} label="Pages to improve" value={fmt.num(t.improvements)} note={`${t.sections} need a section, ${t.faqs} a question answered`} href={`${sectionHref(project.id, "plan")}&section=improvements`} />
        <Stat icon={SearchCheck} label="Keywords that fit" value={fmt.num(t.validated)} note={`of ${fmt.num(t.original)} found, ${fmt.num(t.review)} to check`} href={sectionHref(project.id, "keywords")} />
        <Stat icon={SearchX} label="Left out" value={fmt.num(t.excluded)} note="Each one has a reason" href={`${sectionHref(project.id, "plan")}&section=excluded`} />
      </section>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Action plan">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs label="Part of the plan" value={section} onChange={(k) => set({ section: k, why: null, page: null })} tabs={data.sections.filter((s) => project.mode === "existing" || !["technical", "links", "merges"].includes(s.id)).map((s) => ({ key: s.id, label: s.label, count: s.count }))} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-[1.15rem] py-3">
          <p className="max-w-[80ch] text-ink-2">{now.about}</p>
          <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search this part" />
        </div>
        {get("why") && (
          <p className="flex items-center gap-2 border-b border-line px-[1.15rem] py-2">
            Only: <span className="chip">{data.labels.excluded[get("why")] ?? get("why")}</span>
            <button className="btn btn-sm btn-quiet" onClick={() => set({ why: null, page: null })}>
              Show all
            </button>
          </p>
        )}
        {edit && sel.selected.size > 0 && (topics ? <TopicBar project={project} ids={[...sel.selected]} onDone={done} /> : kind === "keyword" ? <WordBar project={project} ids={[...sel.selected]} onDone={done} /> : <BulkBar projectId={project.id} kind={kind as ItemKind} ids={[...sel.selected]} noun={kind === "fix" ? "fix" : kind === "link" ? "link" : "suggestion"} onDone={done} />)}
        {items.length === 0 ? (
          <Nothing section={section} filtered={Boolean(get("q") || get("why"))} project={project} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[900px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select everything on this page" />
                    </th>
                  )}
                  <th className="w-[26%]">{topics ? "Topic" : kind === "keyword" ? "Keyword" : "What"}</th>
                  <th>{kind === "keyword" ? "Why it was left out" : "What to do and why"}</th>
                  {topics && <th>Confidence</th>}
                  {(topics || kind === "keyword") && (
                    <>
                      <th className="num">{local ?? wideHead(data.places)}</th>
                      <th className="num">Difficulty</th>
                    </>
                  )}
                  <th>
                    <span className="sr-only">More</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <Row key={x.id} x={x} project={project} edit={edit} review={section === "review"} columns={(topics ? 6 : kind === "keyword" ? 5 : 3) + (edit ? 1 : 0)} selected={sel.selected.has(x.id)} onSelect={() => sel.toggle(x.id)} useLocal={local !== null} onDone={done} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "item" : "items"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      <div className="grid items-start gap-4 *:min-w-0 lg:grid-cols-2 wide:grid-cols-3">
        <section className="panel overflow-hidden" aria-label="Why keywords were left out">
          <div className="panel-head">
            <h3 className="panel-title">Why keywords were left out</h3>
            <span className="text-[0.8667rem] text-ink-2">{fmt.num(t.excluded)} in total</span>
          </div>
          <div className="p-[1.15rem]">
            <Lollipops items={data.reasons.map((r) => ({ label: r.label, value: r.count, href: `${sectionHref(project.id, "plan")}&section=excluded&why=${r.key}` }))} color="var(--s4)" empty="Nothing was left out." />
          </div>
        </section>
        {data.quality && (
          <section className="panel overflow-hidden" aria-label="Checks">
            <div className="panel-head">
              <h3 className="panel-title">Checked before you see it</h3>
              <span className="text-[0.8667rem] text-ink-2">
                {data.quality.checks.filter((c) => c.ok).length} of {data.quality.checks.length} clean
              </span>
            </div>
            <ul className="divide-y divide-line">
              {data.quality.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2.5 px-[1.15rem] py-2.5">
                  {c.ok ? <CircleCheck className="mt-0.5 size-4 flex-none text-covered" aria-label="Clean" /> : <CircleAlert className="mt-0.5 size-4 flex-none text-weak" aria-label="Needs a look" />}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{c.label}</span>
                    <span className="block text-[0.8667rem] text-ink-2">{c.note}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {data.merged.length > 0 && <Merged project={project} data={data} edit={edit} />}
      </div>
    </div>
  );
}

function Nothing({ section, filtered, project }: { section: PlanSection; filtered: boolean; project: Project }) {
  if (filtered) return <Empty title="Nothing matches" />;
  if (section === "opportunities")
    return (
      <Empty title="No new page is necessary">
        <p>Your pages already cover the topics that fit the business. Improving them brings more than another page would.</p>
        <Link href={`${sectionHref(project.id, "plan")}&section=improvements`} className="btn btn-primary mt-4">
          See what to improve <ArrowRight />
        </Link>
      </Empty>
    );
  return <Empty title={{ improvements: "No page needs work", technical: "Nothing to fix on the pages", links: "Every link is dealt with", merges: "No overlapping pages", review: "Nothing waits for your decision", excluded: "Nothing was left out" }[section]} />;
}

function Row({ x, project, edit, review, columns, selected, onSelect, useLocal, onDone }: { x: PlanItem; project: Project; edit: boolean; review: boolean; columns: number; selected: boolean; onSelect: () => void; useLocal: boolean; onDone: (text: string, ok: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const topic = x.kind === "topic";
  const more = x.evidence.length > 0 || x.extra.length > 0;
  async function act(action: "approve" | "reject") {
    setBusy(true);
    await decide(project.id, [x.id], action).then(
      () => onDone(`${x.title} ${action === "approve" ? "approved" : "rejected"}.`, true),
      (e: Error) => onDone(e.message, false),
    );
    setBusy(false);
  }
  return (
    <Fragment>
      <tr data-selected={selected}>
        {edit && (
          <td>
            <input type="checkbox" className="check" checked={selected} onChange={onSelect} aria-label={`Select ${x.title}`} />
          </td>
        )}
        <td>
          <span className="flex items-start gap-2.5">
            {x.code && <Plate code={x.code} />}
            <span className="min-w-0">
              {x.nodeId ? (
                <Link href={`${topicHref(project.id, x.nodeId)}${x.kind === "fix" ? "#improvements" : ""}`} className="font-semibold leading-snug text-brand-deep hover:underline">
                  {x.title}
                </Link>
              ) : (
                <span className="font-semibold leading-snug">{x.title}</span>
              )}
              {topic && x.keyword && (
                <span className="mt-0.5 flex items-center gap-1.5 text-[0.8667rem] text-ink-2">
                  {x.intent && <IntentBadge intent={x.intent} />} {x.keyword}
                </span>
              )}
              {!topic && x.page && (
                <span className="block">
                  <ExternalUrl url={x.page} />
                </span>
              )}
            </span>
          </span>
        </td>
        <td>
          <span className="font-semibold">{x.action}</span>
          {topic && x.page && (
            <span className="ml-2">
              <ExternalUrl url={x.page} />
            </span>
          )}
          <span className="mt-0.5 block max-w-[78ch] text-[0.9333rem] text-ink-2">{x.reason}</span>
          {x.review && (
            <span className="mt-1.5 flex max-w-[78ch] items-start gap-2 rounded-lg bg-weak-wash px-2.5 py-1.5 text-[0.8933rem]">
              <CircleAlert className="mt-0.5 size-4 flex-none text-[oklch(0.5_0.12_65)]" aria-hidden /> {x.review}
            </span>
          )}
          {x.decision && (
            <span className="mt-1 block text-[0.8667rem] text-brand-deep">
              {DECIDED[x.decision.action]} by {x.decision.user}
            </span>
          )}
        </td>
        {topic && <td>{x.confidence ? <Sure value={x.confidence} /> : "–"}</td>}
        {(topic || x.kind === "keyword") && (
          <>
            <td className="num">
              <Volume value={useLocal ? x.local : x.volume} short />
            </td>
            <td className="num">
              <Kd value={x.kd} />
            </td>
          </>
        )}
        <td className="num">
          <span className="inline-flex gap-1.5">
            {edit && review && (
              <>
                <button className="btn btn-sm" disabled={busy} onClick={() => act("approve")} aria-label={`Approve ${x.title}`}>
                  <Check /> Approve
                </button>
                <button className="btn btn-sm btn-danger !px-2" disabled={busy} onClick={() => act("reject")} aria-label={`Reject ${x.title}`} title="Reject">
                  <X />
                </button>
              </>
            )}
            {more && (
              <button className="btn btn-sm btn-quiet !px-2" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} the details of ${x.title}`} onClick={() => setOpen(!open)}>
                <ChevronDown className={`transition-transform ${open ? "rotate-180" : ""}`} />
              </button>
            )}
          </span>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={columns} className="!bg-sunken">
            <div className="grid gap-x-10 gap-y-4 py-1 lg:grid-cols-2">
              {x.evidence.length > 0 && (
                <div>
                  <p className="mb-2 font-semibold">What this is based on</p>
                  <EvidenceList items={x.evidence} />
                </div>
              )}
              {x.extra.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="font-semibold">Details</p>
                    <CopyButton text={x.extra.join("\n")} />
                  </div>
                  <ul className="list-disc space-y-1 pl-5 [overflow-wrap:anywhere]">
                    {x.extra.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

/** Approve, reject or answer several topics at once. Nothing is written, moved or deleted on the website. */
export function TopicBar({ project, ids, onDone }: { project: Project; ids: string[]; onDone: (text: string, ok: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (action: "approve" | "covered" | "research" | "reject", said: string) => {
    setBusy(true);
    await decide(project.id, ids, action).then(
      () => onDone(`${ids.length} ${ids.length === 1 ? "topic" : "topics"} ${said}.`, true),
      (e: Error) => onDone(e.message, false),
    );
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-wash px-[1.15rem] py-2.5" role="region" aria-label="Bulk actions">
      <span className="mr-1 font-semibold">{ids.length} selected</span>
      <button className="btn btn-sm" disabled={busy} onClick={() => run("approve", "approved")}>
        <Check /> Approve
      </button>
      <button className="btn btn-sm" disabled={busy} onClick={() => run("covered", "marked as already covered")}>
        <FileCheck2 /> Already covered
      </button>
      <button className="btn btn-sm" disabled={busy} onClick={() => run("research", "sent back for more research")}>
        <Microscope /> Needs more research
      </button>
      <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run("reject", "rejected")}>
        <X /> Reject
      </button>
    </div>
  );
}

/** Put keywords back, or reject them. */
export function WordBar({ project, ids, onDone }: { project: Project; ids: string[]; onDone: (text: string, ok: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (state: "done" | "dismissed" | "open", said: string) => {
    setBusy(true);
    await post(`/projects/${project.id}/state`, { kind: "keyword", ids, state }).then(
      () => onDone(`${ids.length} ${ids.length === 1 ? "keyword" : "keywords"} ${said}`, true),
      (e: Error) => onDone(e.message, false),
    );
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-wash px-[1.15rem] py-2.5" role="region" aria-label="Bulk actions">
      <span className="mr-1 font-semibold">{ids.length} selected</span>
      <button className="btn btn-sm" disabled={busy} onClick={() => run("done", "kept. They join the map at the next free update.")}>
        <Check /> Keep on the map
      </button>
      <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run("dismissed", "rejected. They leave the map at the next free update.")}>
        <X /> Reject
      </button>
      <button className="btn btn-sm" disabled={busy} onClick={() => run("open", "back to how the tool sorted them.")}>
        <RotateCcw /> Undo my choice
      </button>
    </div>
  );
}

function Merged({ project, data, edit }: { project: Project; data: PlanList; edit: boolean }) {
  return (
    <section className="panel overflow-hidden" aria-label="Merged topics">
      <div className="panel-head">
        <h3 className="panel-title">Topics you merged</h3>
      </div>
      <ul className="divide-y divide-line">
        {data.merged.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-[1.15rem] py-2.5">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{m.title}</span>
              <span className="block text-[0.8667rem] text-ink-2">
                Into{" "}
                <Link href={topicHref(project.id, m.into)} className="text-brand-deep hover:underline">
                  {m.intoTitle}
                </Link>
                , by {m.user}, {fmt.ago(m.at)}
              </span>
            </span>
            {edit && (
              <button className="btn btn-sm" onClick={() => void decide(project.id, [m.id], "undo")}>
                <RotateCcw /> Undo
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
