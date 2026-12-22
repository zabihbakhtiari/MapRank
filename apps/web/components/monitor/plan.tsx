"use client";

import { BadgeCheck, Check, Minus, Plus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { can, fmt, post, useApi } from "@/lib/api";
import { monitorHref, show, type PlanRow, type PlanRows } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { Empty, ExternalUrl, Notice, Pager, Plate, StatusChip, TableSkeleton, useUrlState } from "../ui";
import { Block, Bullets, Detail, ListHead, Meter, TaskChip, refresh } from "./bits";
import { NewTask } from "./tasks";

const STEPS: { key: keyof PlanRow["steps"]; label: string }[] = [
  { key: "live", label: "Live" },
  { key: "details", label: "Title and headings" },
  { key: "linked", label: "Linked" },
  { key: "indexable", label: "Open to Google" },
  { key: "seen", label: "Shown in search" },
];

export function ContentPlan({ id }: { id: string }) {
  const me = useMe();
  const admin = can(me, "admin");
  const { get, set } = useUrlState();
  const { data, error } = useApi<PlanRows>(`/monitor/projects/${id}/plan?${listQuery(get, ["tab", "q", "page"])}`);
  const [flash, setFlash] = useState<Flash>(null);
  const [review, setReview] = useState(false);
  const [task, setTask] = useState<PlanRow | null>(null);
  const [page, setPage] = useState<PlanRow | null>(null);
  const t = data?.tabs;

  if (data && !data.hasMap)
    return (
      <section className="panel">
        <Empty title="This project has no topical map yet">
          <p>The content plan is the map you approved. Build the map first, then it shows here which pages are live.</p>
          <Link href={`/project?id=${id}`} className="btn btn-primary mt-4">
            Open the project
          </Link>
        </Empty>
      </section>
    );
  return (
    <div className="space-y-4">
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <section className="panel p-[1.15rem]">
          <h2 className="panel-title">The approved plan</h2>
          {!data ? (
            <div className="skeleton mt-3 h-28" />
          ) : (
            <>
              {data.approved ? (
                <p className="mt-2 text-[0.9333rem]">
                  Version {data.approved.version}, approved by {data.approved.user} on {show.date(data.approved.at)}. {data.approved.note && <span className="text-ink-2">“{data.approved.note}”</span>}
                </p>
              ) : (
                <p className="mt-2 text-[0.9333rem] text-ink-2">Nothing is approved yet. Until then the newest map is used, and it can change with every analysis.</p>
              )}
              {data.proposed && (
                <div className="mt-3">
                  <Notice tone="warn">
                    The newest map differs: {data.proposed.added.length} new topics, {data.proposed.removed.length} gone, {data.proposed.changed.length} with another state. Your approved plan stays as it is until you accept this.
                  </Notice>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {admin && (!data.approved || data.proposed) && (
                  <button className="btn btn-primary" onClick={() => setReview(true)}>
                    <BadgeCheck /> {data.approved ? "Look at the changes" : "Approve the plan"}
                  </button>
                )}
                <Link className="btn" href={`/project?id=${id}&view=map`}>
                  Open the map
                </Link>
              </div>
              {data.versions.length > 1 && (
                <details className="mt-3 text-[0.9rem]">
                  <summary className="font-semibold">Earlier versions</summary>
                  <ul className="mt-1.5 space-y-1 text-ink-2">
                    {data.versions.map((v) => (
                      <li key={v.version}>
                        Version {v.version}, {show.date(v.at)}, {v.user}, {v.topics} topics. {v.note}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </section>
        <section className="panel p-[1.15rem]">
          <h2 className="panel-title">How far it is</h2>
          {!data ? (
            <div className="skeleton mt-3 h-28" />
          ) : (
            <ul className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {data.progress.parts
                .filter((p) => p.total)
                .map((p) => (
                  <li key={p.key}>
                    <p className="mb-1.5 flex items-baseline justify-between">
                      <span className="font-medium">{p.label}</span>
                      <span className="text-[0.9rem] text-ink-2">
                        <strong className="text-ink">{p.done}</strong> of {p.total}
                      </span>
                    </p>
                    <Meter value={p.done / p.total} label={p.label} />
                  </li>
                ))}
            </ul>
          )}
          <p className="mt-4 text-[0.8267rem] text-ink-2">This measures work against your own plan. Google does not give a score for topical authority. {data?.checked ? `Site check of ${show.date(data.checked)}.` : "The site has not been checked yet, so nothing counts as live."}</p>
        </section>
      </div>

      {data && data.phases.some((p) => p.open || p.done) && (
        <section className="panel overflow-hidden" aria-label="Work in each phase">
          <div className="panel-head">
            <h2 className="panel-title">Work in each phase</h2>
            <Link href={monitorHref("tasks", id)} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
              All tasks
            </Link>
          </div>
          <div className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-5">
            {data.phases.map((p) => (
              <div key={p.key} className="min-w-0 bg-surface p-[1.15rem] last:sm:max-xl:col-span-2">
                <h3 className="font-semibold leading-snug">{p.label}</h3>
                <p className="text-[0.8267rem] text-ink-2">
                  {p.open} open, {p.done} completed
                </p>
                <ul className="mt-2.5 space-y-2">
                  {p.tasks.slice(0, 5).map((x) => (
                    <li key={x.id}>
                      <Link href={monitorHref("tasks", id, `&task=${x.id}`)} className="block rounded-md text-[0.9rem] leading-snug hover:underline">
                        <span className="line-clamp-2 [overflow-wrap:anywhere]">{x.title}</span>
                      </Link>
                      <span className="mt-1 flex items-center gap-2 text-[0.8267rem] text-ink-2">
                        <TaskChip status={x.status} /> <span className="truncate">{x.assignee?.name ?? "No one yet"}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="panel overflow-hidden" aria-label="Topics of the plan">
        <ListHead
          label="Topics"
          first="planned"
          tab={get("tab") || "planned"}
          search="Search topics"
          tabs={[
            { key: "planned", label: "Planned pages", count: t?.planned },
            { key: "missing", label: "Not live yet", count: t?.missing },
            { key: "live", label: "Live", count: t?.live },
            { key: "weak", label: "To improve", count: t?.weak },
            { key: "all", label: "Whole plan", count: t?.all },
          ]}
        />
        {!data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          <Empty title={get("q") ? "No topic matches" : get("tab") === "live" ? "No planned page is live yet" : "Nothing in this list"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[1080px]">
              <thead>
                <tr>
                  <th>Topic</th>
                  <th>Page</th>
                  {STEPS.map((s) => (
                    <th key={s.key} className="!text-center">
                      {s.label}
                    </th>
                  ))}
                  <th className="num">Clicks</th>
                  <th>
                    <span className="sr-only">Work</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="max-w-[320px]">
                      <span className="flex items-start gap-2.5">
                        <Plate code={r.code} />
                        <span className="min-w-0">
                          <span className="block font-semibold leading-snug">{r.title}</span>
                          <span className="block text-[0.8267rem] text-ink-2">
                            {r.keyword}
                            {r.volume !== null && `, ${fmt.num(r.volume)} searches a month`}
                          </span>
                          {!r.planned && (
                            <span className="mt-1 inline-block">
                              <StatusChip status={r.status} />
                            </span>
                          )}
                        </span>
                      </span>
                    </td>
                    <td className="max-w-[230px]">
                      {r.url ? <ExternalUrl url={r.url} /> : <span className="text-[0.8667rem] text-ink-2">Planned at {r.slug}</span>}
                      {can(me, "editor") && (
                        <button className="block text-[0.8267rem] font-semibold text-brand-deep hover:underline" onClick={() => setPage(r)}>
                          {r.url ? "Change the page" : "Set the page"}
                        </button>
                      )}
                    </td>
                    {STEPS.map((s) => (
                      <td key={s.key} className="text-center">
                        <Step v={r.steps[s.key]} />
                      </td>
                    ))}
                    <td className="num">{r.search ? show.num(r.search.clicks) : <span className="text-ink-3">–</span>}</td>
                    <td className="num">
                      {r.taskId ? (
                        <Link href={monitorHref("tasks", id, `&task=${r.taskId}`)} className="btn btn-sm">
                          Task
                        </Link>
                      ) : (
                        can(me, "editor") &&
                        !r.steps.live && (
                          <button className="btn btn-sm" onClick={() => setTask(r)}>
                            <Plus /> Task
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "topic" : "topics"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      {task && (
        <NewTask
          id={id}
          base={{ title: `Write the page: ${task.title}`, phase: "pages", instructions: `Main keyword: ${task.keyword}\nPlanned address: ${task.slug}\nKind of page: ${task.pageType}`, items: ["Write the page", "Set the title, description and main heading", "Link to it from related pages", "Publish it"] }}
          extra={{ planKind: "topic", planItem: task.id, keyword: task.keyword }}
          onClose={() => setTask(null)}
          onDone={(text) => setFlash({ text, ok: true })}
        />
      )}
      {page && <SetPage id={id} r={page} onClose={() => setPage(null)} />}
      {review && data && <Review id={id} d={data} onClose={() => setReview(false)} onDone={(v) => setFlash({ text: `Version ${v} is now the approved plan.`, ok: true })} />}
    </div>
  );
}

function Step({ v }: { v: boolean | null }) {
  const [Icon, cls, word] = v === null ? [Minus, "text-ink-3", "Not known"] : v ? [Check, "bg-covered-wash text-brand-deep", "Yes"] : [X, "bg-sunken text-ink-3", "No"];
  return (
    <span className={`mx-auto grid size-6 place-items-center rounded-full ${cls}`} title={word}>
      <Icon className="size-3.5" strokeWidth={2.4} aria-hidden />
      <span className="sr-only">{word}</span>
    </span>
  );
}

function SetPage({ id, r, onClose }: { id: string; r: PlanRow; onClose: () => void }) {
  const [url, setUrl] = useState(r.url ?? "");
  const [error, setError] = useState("");
  const send = async (b: object) => {
    try {
      await post(`/monitor/projects/${id}/plan/page`, { topic: r.id, ...b });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
    refresh();
  };
  return (
    <Detail back="Back to the plan" label="Page for this topic" title={r.title} sub="Which page of your site covers this topic?" onClose={onClose}>
      {error && <Notice tone="error">{error}</Notice>}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send({ url });
        }}
      >
        <label className="label" htmlFor="plan-url">
          Address of the page
        </label>
        <input id="plan-url" className="field" placeholder="/my-page or https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <p className="hint">MapRank finds new pages by itself when their address or title fits. Set it here when it chose the wrong one.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary">Save</button>
          {r.found === "set" && (
            <button type="button" className="btn" onClick={() => send({ reset: true })}>
              Find it automatically again
            </button>
          )}
        </div>
      </form>
    </Detail>
  );
}

function Review({ id, d, onClose, onDone }: { id: string; d: PlanRows; onClose: () => void; onDone: (v: number) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const p = d.proposed;
  const list = (title: string, items: string[]) =>
    items.length > 0 && (
      <Block title={title} aside={String(items.length)}>
        <Bullets items={items.slice(0, 40)} />
        {items.length > 40 && <p className="mt-1 text-ink-2">and {items.length - 40} more</p>}
      </Block>
    );
  return (
    <Detail
      back="Back to the plan"
      label="Approve the plan"
      title={p ? "Changes in the newest map" : "Approve the plan"}
      sub={p ? "Compared with the version you approved" : `${d.tabs.all} topics, ${d.tabs.planned} of them still to write`}
      onClose={onClose}
      actions={
        <>
          <button
            className="btn btn-primary"
            onClick={async () => {
              try {
                const r = await post<{ version: number }>(`/monitor/projects/${id}/plan/approve`, { note });
                onDone(r.version);
                onClose();
              } catch (e) {
                setError((e as Error).message);
              }
              refresh();
            }}
          >
            <BadgeCheck /> {p ? "Accept as the new plan" : "Approve this plan"}
          </button>
          <button className="btn" onClick={onClose}>
            {p ? "Keep the current plan" : "Not now"}
          </button>
        </>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      {p ? (
        <>
          {list("New topics", p.added.map((x) => `${x.code} ${x.title}`))}
          {list("Topics that are gone", p.removed.map((x) => `${x.code} ${x.title}`))}
          {list("Topics with another state", p.changed.map((x) => `${x.code} ${x.title}: was ${x.from}, now ${x.to}`))}
          <p className="text-[0.9333rem]">
            Links: {p.links.added} new, {p.links.removed} gone. Pages to combine: {p.merges.added} new, {p.merges.removed} gone.
          </p>
        </>
      ) : (
        <p>Approving keeps a copy of the map as it is now. Later analyses can suggest changes, but the plan your team works from only changes when you accept them.</p>
      )}
      <div>
        <label className="label" htmlFor="plan-note">
          Note (optional)
        </label>
        <textarea id="plan-note" className="field" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Detail>
  );
}
