"use client";

import { Check, CircleCheck, Download, Paperclip, Pause, Play, Plus, RotateCcw, Send, Trash2, TriangleAlert, Undo2, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { API, api, can, fmt, post, useApi, type Paged } from "@/lib/api";
import { PHASE, PRIORITY, TASK_STATUS, monitorHref, show, type Task, type TaskDetail } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { ArchiveBar, Empty, ExternalUrl, Notice, Pager, SelectAll, TableSkeleton, useSelection, useUrlState } from "../ui";
import { Block, Bullets, Choice, Detail, Facts, Fresh, ListHead, Meter, PriorityChip, TaskChip, Who, refresh, useMonitor, useOpened } from "./bits";
import { TaskForm } from "./improvements";

export function Tasks({ id }: { id: string }) {
  const me = useMe();
  const admin = can(me, "admin");
  const { get, set } = useUrlState();
  const state = useMonitor();
  const { data, error } = useApi<Paged<Task>>(`/monitor/tasks?${listQuery(get, ["tab", "member", "phase", "priority", "status", "q", "sort", "page"])}${id ? `&project=${id}` : ""}`);
  const [flash, setFlash] = useState<Flash>(null);
  const [adding, setAdding] = useState(false);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((t) => String(t.id)));
  const pick = (key: string) => (v: string) => set({ [key]: v || null, page: null });
  const t = data?.tabs;
  const filtered = Boolean(get("q") || get("member") || get("phase") || get("priority") || get("status"));
  return (
    <div className="space-y-4">
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Tasks">
        <ListHead
          label="Tasks"
          first="open"
          tab={get("tab") || "open"}
          search="Search tasks"
          tabs={[
            { key: "open", label: "Open", count: t?.open },
            { key: "mine", label: "Mine", count: t?.mine },
            { key: "review", label: "Needs review", count: t?.review },
            { key: "overdue", label: "Overdue", count: t?.overdue },
            { key: "completed", label: "Completed", count: t?.completed },
            { key: "dismissed", label: "Dismissed", count: t?.dismissed },
            { key: "archived", label: "Archived", count: t?.archived },
          ]}
        >
          <Choice label="Person" value={get("member")} onChange={pick("member")} options={[["", "Everyone"], ["none", "No one yet"], ...(state?.people ?? []).filter((p) => p.role !== "viewer").map((p) => [p.id, p.name] as [string, string])]} />
          <Choice label="Status" value={get("status")} onChange={pick("status")} options={[["", "Any status"], ...Object.entries(TASK_STATUS)]} />
          <Choice label="Phase" value={get("phase")} onChange={pick("phase")} options={[["", "Every phase"], ...Object.entries(PHASE)]} />
          <Choice label="Priority" value={get("priority")} onChange={pick("priority")} options={[["", "Any priority"], ...Object.entries(PRIORITY)]} />
          <Choice label="Order" value={get("sort")} onChange={pick("sort")} options={[["", "Most pressing first"], ["due", "Due date"], ["newest", "Newest first"]]} />
          <span className="ml-auto flex gap-2">
            <a className="btn" href={`${API}/monitor/export/tasks${id ? `?project=${id}` : ""}`} download>
              <Download /> Export
            </a>
            {can(me, "editor") && (
              <button className="btn btn-primary" onClick={() => setAdding(true)}>
                <Plus /> New task
              </button>
            )}
          </span>
        </ListHead>
        {admin && (
          <ArchiveBar
            ids={[...sel.selected]}
            noun="task"
            plural="tasks"
            path="/monitor/tasks/bulk"
            warning="Their notes and files go with them. The suggestion goes back to the approved list."
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              refresh();
            }}
          />
        )}
        {!data && !error ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <Empty title={filtered ? "No task matches" : "No tasks here"}>
            {filtered ? (
              <button className="btn mt-3" onClick={() => set({ q: null, member: null, phase: null, priority: null, status: null })}>
                Clear the filters
              </button>
            ) : (
              !get("tab") && (
                <>
                  Approve a suggestion and turn it into a task, or add one by hand.{" "}
                  <Link href={monitorHref("improvements", id)} className="font-semibold text-brand-deep hover:underline">
                    See the suggestions
                  </Link>
                </>
              )
            )}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[960px]">
              <thead>
                <tr>
                  {admin && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all tasks on this page" />
                    </th>
                  )}
                  <th>Task</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Person</th>
                  <th>Due</th>
                  <th className="w-32">Progress</th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x.id} data-selected={sel.selected.has(String(x.id))}>
                    {admin && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(String(x.id))} onChange={() => sel.toggle(String(x.id))} aria-label={`Select ${x.title}`} />
                      </td>
                    )}
                    <td className="max-w-[460px] max-sm:min-w-[15rem] max-sm:max-w-[17rem]">
                      <span className="flex items-baseline gap-2">
                        <Fresh on={x.unopened} />
                        <button className="min-w-0 text-left font-semibold leading-snug text-brand-deep hover:underline [overflow-wrap:anywhere]" onClick={() => set({ task: String(x.id) }, { push: true })}>
                          {x.title}
                        </button>
                      </span>
                      <span className="block text-[0.8267rem] text-ink-2">
                        {!id && `${x.projectName}, `}
                        {id ? PHASE[x.phase] : PHASE[x.phase].toLowerCase()}
                      </span>
                    </td>
                    <td>
                      <TaskChip status={x.status} />
                      {x.verified && <Verified v={x.verified} />}
                    </td>
                    <td>
                      <PriorityChip priority={x.priority} />
                    </td>
                    <td className="max-w-[170px]">
                      <Who person={x.assignee} />
                    </td>
                    <td className={`whitespace-nowrap ${x.overdue ? "font-semibold text-danger" : ""}`}>
                      {x.due ? show.day(x.due) : <span className="text-ink-3">–</span>}
                      {x.overdue && <span className="block text-[0.8rem]">Overdue</span>}
                    </td>
                    <td>
                      <Meter value={x.progress / 100} label="Progress" />
                      <span className="mt-1 block text-[0.8rem] text-ink-2">{x.items ? `${x.itemsDone} of ${x.items} steps` : `${x.progress}%`}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "task" : "tasks"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      {adding && <NewTask id={id} onClose={() => setAdding(false)} onDone={(text) => setFlash({ text, ok: true })} />}
      {get("task") && <TaskPanel key={get("task")} tid={get("task")} onClose={() => set({ task: null })} />}
    </div>
  );
}

const Verified = ({ v }: { v: "confirmed" | "still" }) => (
  <span className={`mt-1 flex items-center gap-1 text-[0.8rem] font-semibold ${v === "confirmed" ? "text-brand-deep" : "text-danger"}`}>
    {v === "confirmed" ? <CircleCheck className="size-3.5" aria-hidden /> : <TriangleAlert className="size-3.5" aria-hidden />}
    {v === "confirmed" ? "Seen on the site" : "Still on the site"}
  </span>
);

export function NewTask({ id, base, extra, onClose, onDone }: { id: string; base?: Parameters<typeof TaskForm>[0]["base"]; extra?: object; onClose: () => void; onDone: (text: string) => void }) {
  const state = useMonitor();
  const [project, setProject] = useState(id);
  const [error, setError] = useState("");
  const chosen = project || state?.projects[0]?.id || "";
  return (
    <Detail back="Back" label="New task" title="New task" onClose={onClose}>
      {error && <Notice tone="error">{error}</Notice>}
      {!id && (
        <div>
          <label className="label" htmlFor="n-project">
            Project
          </label>
          <select id="n-project" className="field" value={chosen} onChange={(e) => setProject(e.target.value)}>
            {state?.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <TaskForm
        base={base}
        onCancel={onClose}
        onSave={async (b) => {
          try {
            await post("/monitor/tasks", { projectId: chosen, ...b, ...extra });
            onDone(`Task created: ${b.title}`);
            onClose();
          } catch (e) {
            setError((e as Error).message);
          }
          refresh();
        }}
      />
    </Detail>
  );
}

const KIND: Record<string, string> = { created: "created the task", assigned: "changed the person", attached: "added a suggestion", approve: "approved the task", take: "took the task", start: "started", block: "marked it as blocked", submit: "sent it for review", accept: "accepted the work", reject: "sent it back", dismiss: "dismissed it", reopen: "reopened it", edited: "edited the task", progress: "set the progress", comment: "wrote", evidence: "added a file", verified: "checked the site" };

function TaskPanel({ tid, onClose }: { tid: string; onClose: () => void }) {
  const me = useMe();
  const { data: t, error } = useApi<TaskDetail>(`/monitor/tasks/${tid}`);
  useOpened(`/monitor/tasks/${tid}/opened`, t?.unopened);
  const [flash, setFlash] = useState<Flash>(null);
  const [asking, setAsking] = useState<null | "block" | "submit" | "reject" | "dismiss">(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, said = "") {
    setBusy(true);
    try {
      await fn();
      setFlash(said ? { text: said, ok: true } : null);
      setAsking(null);
      setNote("");
      return true;
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
      return false;
    } finally {
      setBusy(false);
      refresh();
    }
  }
  const move = (action: string, said: string) =>
    run(async () => {
      const r = await post<{ recheck: boolean }>(`/monitor/tasks/${tid}/move`, { action, note });
      if (r.recheck) said += " The site is being checked again to confirm it.";
      return r;
    }).then((ok) => ok && setFlash({ text: said, ok: true }));
  const patch = (b: object) => run(() => api(`/monitor/tasks/${tid}`, { method: "PATCH", body: JSON.stringify(b) }));

  const s = t?.status;
  const own = t?.assignee?.id === me.id;
  const buttons: ReactNode[] = [];
  const add = (key: string, el: ReactNode) => buttons.push(<span key={key}>{el}</span>);
  if (t && !t.archivedAt) {
    if (s === "new" && t.can.decide) add("approve", <button className="btn btn-primary" disabled={busy} onClick={() => move("approve", "Approved.")}><Check /> Approve</button>);
    if (t.can.take && s === "approved") add("take", <button className="btn btn-primary" disabled={busy} onClick={() => move("take", "The task is yours.")}><UserPlus /> Take it</button>);
    if (t.can.work && ["assigned", "blocked", "approved"].includes(s!) && t.assignee) add("start", <button className={`btn ${own ? "btn-primary" : ""}`} disabled={busy} onClick={() => move("start", "Work started.")}><Play /> {s === "blocked" ? "Go on" : "Start"}</button>);
    if (t.can.work && ["assigned", "in_progress", "blocked"].includes(s!)) add("submit", <button className={`btn ${s === "in_progress" ? "btn-primary" : ""}`} disabled={busy} onClick={() => setAsking("submit")}><Send /> Send for review</button>);
    if (t.can.work && ["assigned", "in_progress"].includes(s!)) add("block", <button className="btn" disabled={busy} onClick={() => setAsking("block")}><Pause /> Blocked</button>);
    if (t.can.decide && s === "needs_review") {
      add("accept", <button className="btn btn-primary" disabled={busy} onClick={() => move("accept", "Accepted and completed.")}><Check /> Accept the work</button>);
      add("reject", <button className="btn" disabled={busy} onClick={() => setAsking("reject")}><Undo2 /> Send back</button>);
    }
    if (t.can.decide && ["completed", "dismissed"].includes(s!)) add("reopen", <button className="btn" disabled={busy} onClick={() => move("reopen", "Reopened.")}><RotateCcw /> Reopen</button>);
    if (t.can.decide && !["completed", "dismissed"].includes(s!)) add("dismiss", <button className="btn" disabled={busy} onClick={() => setAsking("dismiss")}><X /> Dismiss</button>);
  }
  const ASK = { block: ["What is in the way?", "Mark as blocked", "Marked as blocked."], submit: ["What did you do? The reviewer reads this.", "Send for review", "Sent for review."], reject: ["What still has to change?", "Send back", "Sent back."], dismiss: ["Why is it not needed? (optional)", "Dismiss the task", "Dismissed."] } as const;

  return (
    <Detail
      back="All tasks"
      label="Task"
      title={t?.title ?? (error ? "Task not found" : "Loading…")}
      sub={
        t && (
          <span className="flex flex-wrap items-center gap-2">
            <TaskChip status={t.status} />
            <PriorityChip priority={t.priority} />
            {t.overdue && <span className="font-semibold text-danger">Overdue</span>}
            {t.archivedAt && <span className="chip">Archived</span>}
            <span>{t.projectName}</span>
          </span>
        )
      }
      onClose={onClose}
      actions={!asking && buttons.length ? buttons : undefined}
      aside={
        t && (
          <>
            <Block title="Settings">
              <TaskSettings t={t} busy={busy} onPatch={patch} />
            </Block>
            {t.recs.map((r) => (
              <Block key={r.id} title="Why this task exists" aside={`${r.source}, ${r.period}`}>
                <p className="[overflow-wrap:anywhere]">{r.description}</p>
                {(r.previous !== null || r.current !== null) && (
                  <p className="mt-1">
                    Before {r.previous ?? "not known"}, now <strong>{r.current ?? "not known"}</strong>
                  </p>
                )}
                <details className="mt-2">
                  <summary className="font-semibold text-brand-deep">See the facts</summary>
                  <div className="mt-2">
                    <Bullets items={r.evidence} />
                  </div>
                </details>
                <Link href={monitorHref("improvements", t.projectId, `&tab=task&rec=${r.id}`)} className="mt-2 inline-block text-[0.9rem] font-semibold text-brand-deep hover:underline">
                  Open the suggestion
                </Link>
              </Block>
            ))}
            {t.results && (
              <Block title="After it was finished">
                {t.results.state === "ready" ? (
                  <>
                    <p>
                      {t.results.days} days before and after {show.day(t.results.day, true)}: {show.num(t.results.before.clicks)} clicks before, <strong>{show.num(t.results.after.clicks)}</strong> after. Position {show.pos(t.results.before.position)} before, <strong>{show.pos(t.results.after.position)}</strong> after.
                    </p>
                    <p className="mt-1 text-[0.8667rem] text-ink-2">Other things changed in the same days, so this shows what happened and not what caused it.</p>
                  </>
                ) : (
                  <p className="text-ink-2">{t.results.state === "wait" ? `Clicks before and after appear once a week of data is in. ${t.results.days} of 7 days so far.` : "There is no search data to compare for this task."}</p>
                )}
              </Block>
            )}
          </>
        )
      }
    >
      {(error || flash) && (
        <Notice tone={flash?.ok ? "ok" : "error"} onClose={flash ? () => setFlash(null) : undefined}>
          {flash?.text ?? error}
        </Notice>
      )}
      {asking && (
        <form
          className="slab space-y-3 bg-brand-wash"
          onSubmit={(e) => {
            e.preventDefault();
            void move(asking, ASK[asking][2]);
          }}
        >
          <label className="block font-semibold" htmlFor="t-note">
            {ASK[asking][0]}
          </label>
          <textarea id="t-note" autoFocus className="field" rows={3} required={asking !== "dismiss"} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <button className="btn btn-primary btn-sm" disabled={busy}>
              {ASK[asking][1]}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setAsking(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {t && (
        <>
          {t.gone && <Notice tone="ok">The last analysis no longer finds this problem. It may already be solved.</Notice>}
          {t.verified && (
            <Notice tone={t.verified === "confirmed" ? "ok" : "warn"}>
              {t.verified === "confirmed" ? "A later check no longer finds this problem on the site." : "The work was accepted, but a later check still finds the problem on the site."} {t.verifiedAt && show.date(t.verifiedAt)}
            </Notice>
          )}
          {t.instructions && (
            <Block title="Instructions">
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{t.instructions}</p>
            </Block>
          )}
          <Block title="Checklist" aside={t.items ? `${t.itemsDone} of ${t.items} done` : undefined}>
            <Checklist t={t} run={run} />
          </Block>
          {t.completionNote && (
            <Block title="What was done" aside={t.submittedBy ?? undefined}>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{t.completionNote}</p>
            </Block>
          )}
          <Block title="Notes and files">
            {t.can.comment && !t.archivedAt && <Comment tid={tid} run={run} busy={busy} />}
            <ol className="mt-4 space-y-3">
              {t.log.map((l) => (
                <li key={l.id} className="text-[0.9333rem]">
                  <p>
                    <strong className="font-semibold">{l.user}</strong> {KIND[l.kind] ?? l.kind} <span className="text-[0.8267rem] text-ink-2">{fmt.time(l.at)}</span>
                  </p>
                  {l.body && <p className={`whitespace-pre-line [overflow-wrap:anywhere] ${["comment", "evidence", "submit", "reject", "block"].includes(l.kind) ? "" : "text-ink-2"}`}>{l.body}</p>}
                  {l.file && (
                    <a href={`${API}/monitor/tasks/${tid}/files/${l.id}`} download className="mt-1 inline-flex items-center gap-1.5 font-semibold text-brand-deep hover:underline">
                      <Paperclip className="size-3.5" aria-hidden /> {l.file.name} <span className="font-normal text-ink-2">({Math.max(1, Math.round(l.file.size / 1000))} KB)</span>
                    </a>
                  )}
                </li>
              ))}
            </ol>
          </Block>
        </>
      )}
    </Detail>
  );
}

function TaskSettings({ t, busy, onPatch }: { t: TaskDetail; busy: boolean; onPatch: (b: object) => void }) {
  const state = useMonitor();
  const closed = ["completed", "dismissed"].includes(t.status) || Boolean(t.archivedAt);
  const about: [string, ReactNode][] = [
    ...(t.url ? [["Page", <ExternalUrl key="u" url={t.url} />] as [string, ReactNode]] : []),
    ...(t.keyword ? [["Keyword", t.keyword] as [string, ReactNode]] : []),
  ];
  const made: [string, ReactNode] = ["Created", `${show.date(t.createdAt)} by ${t.createdBy}`];
  const reviewed: [string, ReactNode][] = t.reviewedBy ? [["Reviewed by", t.reviewedBy]] : [];
  if (!t.can.decide || closed)
    return <Facts rows={[["Person", <Who key="w" person={t.assignee} />], ["Due", t.due ? show.day(t.due, true) : "No date"], ["Phase", PHASE[t.phase]], ...about, made, ...reviewed]} />;
  return (
    <div className="space-y-4">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="p-who">
            Person
          </label>
          <select id="p-who" className="field" disabled={busy} value={t.assignee?.id ?? ""} onChange={(e) => onPatch({ assigneeId: e.target.value || null })}>
            <option value="">No one yet</option>
            {(state?.people ?? [])
              .filter((p) => p.role !== "viewer")
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="p-due">
            Due date
          </label>
          <DueField key={t.due ?? ""} value={t.due ?? ""} onSave={(due) => onPatch({ due: due || null })} />
        </div>
        <div>
          <label className="label" htmlFor="p-pri">
            Priority
          </label>
          <select id="p-pri" className="field" disabled={busy} value={t.priority} onChange={(e) => onPatch({ priority: e.target.value })}>
            {Object.entries(PRIORITY).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="p-phase">
            Phase of the plan
          </label>
          <select id="p-phase" className="field" disabled={busy} value={t.phase} onChange={(e) => onPatch({ phase: e.target.value })}>
            {Object.entries(PHASE).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Facts rows={[...about, made, ...reviewed]} />
    </div>
  );
}
/** Saves when the field is left, so typing a date does not send half of it. */
function DueField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  return <input id="p-due" type="date" className="field" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />;
}

function Checklist({ t, run }: { t: TaskDetail; run: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const work = t.can.work && !["completed", "dismissed"].includes(t.status) && !t.archivedAt;
  const send = (b: object) => run(() => post(`/monitor/tasks/${t.id}/items`, b));
  return (
    <>
      <ul className="space-y-0.5">
        {t.checklist.map((i) => (
          <li key={i.id} className="group flex items-start gap-3 rounded-lg px-1.5 py-1.5 hover:bg-sunken">
            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
              <input type="checkbox" className="check mt-0.5 flex-none" checked={i.done} disabled={!work} onChange={() => send({ id: i.id, done: !i.done })} />
              <span className={`min-w-0 [overflow-wrap:anywhere] ${i.done ? "text-ink-2 line-through" : ""}`}>{i.text}</span>
            </label>
            {work && (
              <button className="grid size-6 flex-none place-items-center rounded text-ink-3 hover:text-danger" aria-label={`Remove step: ${i.text}`} onClick={() => send({ remove: i.id })}>
                <Trash2 className="size-3.5" />
              </button>
            )}
          </li>
        ))}
        {!t.checklist.length && <li className="text-ink-2">No steps yet.</li>}
      </ul>
      {work && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (text.trim() && (await send({ add: text }))) setText("");
          }}
        >
          <input className="field" placeholder="Add a step" aria-label="Add a step" maxLength={400} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" disabled={!text.trim()}>
            Add
          </button>
        </form>
      )}
      {work && !t.checklist.length && (
        <label className="mt-3 flex items-center gap-3 text-[0.9333rem]">
          Progress
          <select className="field !w-auto" value={String(Math.round(t.progress / 25) * 25)} onChange={(e) => run(() => api(`/monitor/tasks/${t.id}`, { method: "PATCH", body: JSON.stringify({ progress: Number(e.target.value) }) }))}>
            {[0, 25, 50, 75, 100].map((n) => (
              <option key={n} value={n}>
                {n}%
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

const base64 = (f: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => no(new Error("The file could not be read."));
    r.readAsDataURL(f);
  });
function Comment({ tid, run, busy }: { tid: string; run: (fn: () => Promise<unknown>) => Promise<boolean>; busy: boolean }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    setFile(null);
    if (input.current) input.current.value = "";
  };
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(async () => {
          if (file && file.size > 4_000_000) throw new Error("The file must be smaller than 4 MB.");
          await post(`/monitor/tasks/${tid}/log`, { body: text, ...(file ? { file: { name: file.name, data: await base64(file) } } : {}) });
        });
        if (!ok) return;
        setText("");
        clear();
      }}
    >
      <textarea className="field" rows={2} placeholder="Write a note" aria-label="Write a note" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-sm" disabled={busy || (!text.trim() && !file)}>
          Add the note
        </button>
        <input ref={input} type="file" className="sr-only" id="task-file" accept=".png,.jpg,.jpeg,.webp,.pdf,.csv,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <label htmlFor="task-file" className="btn btn-sm cursor-pointer">
          <Paperclip /> {file ? file.name.slice(0, 40) : "Attach a file"}
        </label>
        {file && (
          <button type="button" className="btn btn-sm btn-quiet" onClick={clear}>
            Remove
          </button>
        )}
      </div>
    </form>
  );
}
