"use client";

import { AlarmClock, Archive, Ban, Check, Download, ListPlus, Pencil, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { API, api, can, fmt, post, useApi } from "@/lib/api";
import { CATEGORY, EFFORT, PHASE, PRIORITY, SURE, monitorHref, show, type Category, type Phase, type Priority, type Rec, type RecDetail, type RecRows } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { Empty, ExternalUrl, Notice, Pager, SelectAll, TableSkeleton, useSelection, useUrlState } from "../ui";
import { Block, Bullets, CategoryChip, Choice, Detail, Facts, Fresh, ListHead, TaskChip, Who, refresh, useMonitor, useOpened } from "./bits";
import { EventLine } from "./timeline";

const later = (days: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const act = (ids: (string | number)[], action: string, more = {}) => post<{ changed: number }>("/monitor/recommendations/act", { ids, action, ...more });

export function Improvements({ id }: { id: string }) {
  const me = useMe();
  const admin = can(me, "admin");
  const { get, set } = useUrlState();
  const state = useMonitor();
  const tab = get("tab") || "new";
  const { data, error } = useApi<RecRows>(`/monitor/recommendations?${listQuery(get, ["tab", "category", "phase", "member", "q", "sort", "page"])}${id ? `&project=${id}` : ""}`);
  const [flash, setFlash] = useState<Flash>(null);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((r) => String(r.id)));
  const pick = (key: string) => (v: string) => set({ [key]: v || null, page: null });
  const t = data?.tabs;
  const filtered = Boolean(get("q") || get("category") || get("phase") || get("member"));

  async function bulk(action: string, said: string, more = {}) {
    try {
      const r = await act([...sel.selected], action, more);
      setFlash({ text: `${r.changed} ${r.changed === 1 ? "suggestion" : "suggestions"} ${said}.`, ok: true });
      sel.clear();
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  async function quick(r: Rec, action: string, said: string) {
    try {
      await act([r.id], action);
      setFlash({ text: `${said}: ${r.title}`, ok: true });
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  const open = (r: Rec, extra = {}) => set({ rec: String(r.id), do: null, ...extra }, { push: true });

  return (
    <div className="space-y-4">
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Suggestions">
        <ListHead
          label="Suggestions"
          first="new"
          tab={tab}
          search="Search suggestions"
          tabs={[
            { key: "new", label: "To decide", count: t?.new },
            { key: "opportunity", label: "Opportunities", count: t?.opportunity },
            { key: "approved", label: "Approved", count: t?.approved },
            { key: "task", label: "In tasks", count: t?.task },
            { key: "snoozed", label: "Snoozed", count: t?.snoozed },
            { key: "positive", label: "Good news", count: t?.positive },
            { key: "closed", label: "Closed", count: t?.closed },
          ]}
        >
          <Choice label="Category" value={get("category")} onChange={pick("category")} options={[["", "Every category"], ...Object.entries(CATEGORY)]} />
          <Choice label="Kind of work" value={get("phase")} onChange={pick("phase")} options={[["", "Every kind of work"], ...Object.entries(PHASE)]} />
          {tab === "task" && <Choice label="Person" value={get("member")} onChange={pick("member")} options={[["", "Everyone"], ...(state?.people ?? []).map((p) => [p.id, p.name] as [string, string])]} />}
          <Choice label="Order" value={get("sort")} onChange={pick("sort")} options={[["", "Most important first"], ["newest", "Newest first"]]} />
          <a className="btn ml-auto" href={`${API}/monitor/export/recommendations${id ? `?project=${id}` : ""}`} download>
            <Download /> Export
          </a>
        </ListHead>
        {admin && items.length > 0 && <DecideBar n={sel.selected.size} all={sel.all} some={sel.some} onAll={sel.toggleAll} onAct={bulk} />}
        {!data && !error ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <Empty title={filtered ? "No suggestion matches" : tab === "new" ? "Nothing waits for a decision" : "Nothing in this list"}>
            {filtered ? (
              <button className="btn mt-3" onClick={() => set({ q: null, category: null, phase: null, member: null })}>
                Clear the filters
              </button>
            ) : (
              tab === "new" && "New suggestions arrive after each daily analysis of the collected data."
            )}
          </Empty>
        ) : (
          <ul>
            {items.map((r) => (
              <li key={r.id} data-selected={sel.selected.has(String(r.id))} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-3 border-b border-line px-[1.15rem] py-4 last:border-b-0 data-[selected=true]:bg-brand-wash lg:grid-cols-[auto_minmax(0,1fr)_16rem]">
                {admin ? <input type="checkbox" className="check mt-1" checked={sel.selected.has(String(r.id))} onChange={() => sel.toggle(String(r.id))} aria-label={`Select ${r.title}`} /> : <span />}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CategoryChip category={r.category} />
                    <span className="text-[0.8267rem] text-ink-2">
                      {EFFORT[r.effort]}, {SURE[r.confidence].toLowerCase()}
                    </span>
                  </div>
                  <button className="mt-1.5 block text-left text-[1.0333rem] font-semibold leading-snug hover:underline [overflow-wrap:anywhere]" onClick={() => open(r)}>
                    <Fresh on={r.unopened} /> {r.title}
                  </button>
                  <p className="mt-0.5 max-w-[85ch] text-[0.9333rem] text-ink-2 [overflow-wrap:anywhere]">{r.description}</p>
                  <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[0.8267rem] text-ink-2">
                    {!id && <span className="font-medium text-ink">{r.projectName}</span>}
                    {r.previous !== null && r.current !== null && r.previous !== r.current && (
                      <span>
                        Before {r.previous}, now <strong className="text-ink">{r.current}</strong>
                      </span>
                    )}
                    <span>
                      {r.source}, {r.period}
                    </span>
                    {r.task && (
                      <span className="flex items-center gap-1.5">
                        {waiting(r) && "Found again. Earlier task:"} <TaskChip status={r.task.status} /> {r.task.assignee?.name ?? "No one yet"}
                        {r.task.due && `, due ${show.day(r.task.due)}`}
                      </span>
                    )}
                    {r.status === "snoozed" && <span>Comes back {show.day(r.snoozeUntil, true)}</span>}
                    {tab === "closed" && (
                      <span>
                        {data?.statuses[r.status]}
                        {r.decidedBy && ` by ${r.decidedBy}`}
                        {r.reason && `: ${r.reason}`}
                      </span>
                    )}
                  </p>
                </div>
                <div className="col-start-2 flex flex-wrap content-start items-start gap-2 lg:col-start-3 lg:justify-end">
                  {r.taskId && !waiting(r) ? (
                    <Link href={monitorHref("tasks", r.projectId, `&task=${r.taskId}`)} className="btn btn-sm">
                      Open the task
                    </Link>
                  ) : (
                    waiting(r) &&
                    r.category !== "positive" && (
                      <>
                        {admin && r.status !== "approved" && (
                          <button className="btn btn-sm" onClick={() => quick(r, "approve", "Approved")}>
                            <Check /> Approve
                          </button>
                        )}
                        {(admin || (r.status === "approved" && can(me, "editor"))) && (
                          <button className="btn btn-sm btn-primary" onClick={() => open(r, { do: "task" })}>
                            <ListPlus /> Make a task
                          </button>
                        )}
                      </>
                    )
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "suggestion" : "suggestions"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      {get("rec") && <RecPanel key={get("rec")} rid={get("rec")} start={get("do")} onClose={() => set({ rec: null, do: null })} onDone={(text) => setFlash({ text, ok: true })} />}
    </div>
  );
}

/** Someone still has to decide about it. */
const waiting = (r: { status: string }) => ["new", "approved", "snoozed"].includes(r.status);

function DecideBar({ n, all, some, onAll, onAct }: { n: number; all: boolean; some: boolean; onAll: () => void; onAct: (action: string, said: string, more?: object) => void }) {
  const [asked, setAsked] = useState(0);
  const confirm = n > 0 && asked === n;
  return (
    <div className={`flex min-h-12 flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-2 ${n ? "bg-brand-wash" : ""}`} role="region" aria-label="Bulk actions">
      <label className="mr-1.5 flex cursor-pointer items-center gap-3.5 text-[0.9rem]">
        <SelectAll all={all} some={some} onChange={onAll} label="Select all suggestions on this page" />
        <span className={n ? "font-bold" : "text-ink-2"}>{n ? `${n} selected` : "Select all on this page"}</span>
      </label>
      {n > 0 &&
        (confirm ? (
          <>
            <span className="text-[0.9333rem]">Delete {n} for good? If the problem is still there, the next analysis finds it again.</span>
            <button className="btn btn-sm btn-danger" onClick={() => (setAsked(0), onAct("delete", "deleted"))}>
              <Trash2 /> Yes, delete
            </button>
            <button className="btn btn-sm" onClick={() => setAsked(0)}>
              Keep
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-sm" onClick={() => onAct("approve", "approved")}>
              <Check /> Approve
            </button>
            <button className="btn btn-sm" onClick={() => onAct("snooze", "snoozed for two weeks", { until: later(14) })}>
              <AlarmClock /> Snooze two weeks
            </button>
            <button className="btn btn-sm" onClick={() => onAct("dismiss", "dismissed")}>
              <Archive /> Dismiss
            </button>
            <button className="btn btn-sm" onClick={() => onAct("reopen", "put back")}>
              <RotateCcw /> Put back
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => setAsked(n)}>
              <Trash2 /> Delete
            </button>
          </>
        ))}
    </div>
  );
}

type Mode = "" | "task" | "attach" | "snooze" | "dismiss" | "irrelevant" | "edit";
function RecPanel({ rid, start, onClose, onDone }: { rid: string; start: string; onClose: () => void; onDone: (text: string) => void }) {
  const me = useMe();
  const admin = can(me, "admin");
  const { data: r, error } = useApi<RecDetail>(`/monitor/recommendations/${rid}`);
  useOpened(`/monitor/recommendations/${rid}/opened`, r?.unopened);
  const [mode, setMode] = useState<Mode>(start === "task" ? "task" : "");
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [until, setUntil] = useState(later(14));
  const [taskId, setTaskId] = useState("");
  // a problem that came back after its task is a new decision, so only the link to the old task stays
  const again = Boolean(r?.taskId) && waiting(r!);
  const wasTask = Boolean(r?.taskId) && !again;
  const mayTask = r && waiting(r) && (admin || (r.status === "approved" && can(me, "editor")));

  async function run(fn: () => Promise<unknown>, said: string) {
    setProblem("");
    try {
      await fn();
      onDone(said);
      onClose();
    } catch (e) {
      setProblem((e as Error).message);
    }
    refresh();
  }
  const say = (action: string, said: string, more = {}) => run(() => act([rid], action, more), `${said}: ${r?.title}`);

  const forms: Partial<Record<Mode, React.ReactNode>> = r
    ? {
        snooze: (
          <Ask title="Snooze until" go="Snooze" onGo={() => say("snooze", "Snoozed", { until, reason: note })} onCancel={() => setMode("")}>
            <input type="date" className="field !w-auto" aria-label="Date" min={later(1)} value={until} onChange={(e) => setUntil(e.target.value)} />
            <input className="field" placeholder="Why (optional)" aria-label="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
          </Ask>
        ),
        dismiss: (
          <Ask title="Dismiss this suggestion" go="Dismiss" onGo={() => say("dismiss", "Dismissed", { reason: note })} onCancel={() => setMode("")}>
            <input className="field" placeholder="Why (optional). It is kept in the history." aria-label="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
          </Ask>
        ),
        irrelevant: (
          <Ask title="Not relevant for this website" go="Mark as not relevant" onGo={() => say("irrelevant", "Marked as not relevant", { reason: note })} onCancel={() => setMode("")}>
            <input className="field" placeholder="Why (optional). It is not suggested again." aria-label="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
          </Ask>
        ),
        attach: (
          <Ask title="Add it to a task that is already planned" go="Add to the task" onGo={() => run(() => post(`/monitor/recommendations/${rid}/attach`, { taskId: Number(taskId) }), `Added to a task: ${r.title}`)} onCancel={() => setMode("")} off={!taskId}>
            {r.openTasks.length ? (
              <Choice label="Task" value={taskId} onChange={setTaskId} options={[["", "Choose a task"], ...r.openTasks.map((t) => [String(t.id), t.title] as [string, string])]} />
            ) : (
              <p className="text-ink-2">There is no open task in this project.</p>
            )}
          </Ask>
        ),
        task: <TaskForm rec={r} onCancel={() => setMode("")} onSave={(b) => run(() => post("/monitor/tasks", { recId: r.id, ...b }), `Task created: ${b.title}`)} />,
        edit: <EditRec r={r} onCancel={() => setMode("")} onSaved={() => setMode("")} />,
      }
    : {};

  return (
    <Detail
      back="All suggestions"
      label="Suggestion"
      title={r?.title ?? (error ? "Suggestion not found" : "Loading…")}
      sub={
        r && (
          <span className="flex flex-wrap items-center gap-2">
            <CategoryChip category={r.category} />
            <span>
              {r.projectName}
              {r.edited && ", edited by your team"}
            </span>
          </span>
        )
      }
      onClose={onClose}
      actions={
        r &&
        !mode && (
          <>
            {wasTask && (
              <Link className="btn btn-primary" href={monitorHref("tasks", r.projectId, `&task=${r.taskId}`)}>
                Open the task
              </Link>
            )}
            {mayTask && (
              <button className="btn btn-primary" onClick={() => setMode("task")}>
                <ListPlus /> Make a task
              </button>
            )}
            {admin && !wasTask && (
              <>
                {["new", "snoozed"].includes(r.status) && (
                  <button className="btn" onClick={() => say("approve", "Approved")}>
                    <Check /> Approve
                  </button>
                )}
                {mayTask && (
                  <button className="btn" onClick={() => setMode("attach")}>
                    Add to existing task
                  </button>
                )}
                <button className="btn" onClick={() => setMode("edit")}>
                  <Pencil /> Edit
                </button>
                {waiting(r) ? (
                  <>
                    <button className="btn" onClick={() => setMode("snooze")}>
                      <AlarmClock /> Snooze
                    </button>
                    <button className="btn" onClick={() => setMode("dismiss")}>
                      <Archive /> Dismiss
                    </button>
                    <button className="btn" onClick={() => setMode("irrelevant")}>
                      <Ban /> Not relevant
                    </button>
                  </>
                ) : (
                  <button className="btn" onClick={() => say("reopen", "Put back on the list")}>
                    <RotateCcw /> Put back on the list
                  </button>
                )}
              </>
            )}
            {again && (
              <Link className="btn" href={monitorHref("tasks", r.projectId, `&task=${r.taskId}`)}>
                See the earlier task
              </Link>
            )}
            {!admin && !mayTask && !wasTask && <p className="text-[0.9rem] text-ink-2">An administrator decides on suggestions.</p>}
          </>
        )
      }
      aside={
        r &&
        mode !== "edit" && (
          <>
            <Block title="Details">
              <Facts
                rows={[
                  ...(r.url ? [["Page", <ExternalUrl key="u" url={r.url} />] as [string, React.ReactNode]] : []),
                  ...(r.keyword ? [["Keyword", r.keyword] as [string, React.ReactNode]] : []),
                  ["Kind of work", PHASE[r.phase]],
                  ["Effort", EFFORT[r.effort]],
                  ["Confidence", SURE[r.confidence]],
                  ["Importance", `${r.priority} of 100`],
                  ...(r.task ? [["Assigned to", <Who key="w" person={r.task.assignee} />] as [string, React.ReactNode], ["Deadline", r.task.due ? show.day(r.task.due, true) : "None"] as [string, React.ReactNode]] : []),
                  ["First found", show.date(r.firstFound)],
                  ["Last found", `${show.date(r.lastFound)}, seen ${r.timesSeen} ${r.timesSeen === 1 ? "time" : "times"}`],
                  ...(r.snoozeUntil ? [["Snoozed until", show.day(r.snoozeUntil, true)] as [string, React.ReactNode]] : []),
                  ...(r.reason ? [["Reason", r.reason] as [string, React.ReactNode]] : []),
                ]}
              />
            </Block>
            {r.history.length > 0 && (
              <Block title="History">
                <ul className="-mx-[1.15rem]">
                  {r.history.map((e) => (
                    <EventLine key={e.id} e={{ ...e, recId: null }} />
                  ))}
                </ul>
              </Block>
            )}
          </>
        )
      }
    >
      {(error || problem) && <Notice tone="error">{error || problem}</Notice>}
      {mode && forms[mode]}
      {r && mode !== "edit" && (
        <>
          <Block title="What was found">
            <p className="[overflow-wrap:anywhere]">{r.description}</p>
            {r.why && <p className="mt-1.5 text-ink-2">{r.why}</p>}
          </Block>
          <Block title="Facts" aside={`${r.source}, ${r.period}`}>
            {(r.previous !== null || r.current !== null) && r.previous !== r.current && (
              <dl className="mb-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
                {(
                  [
                    ["Before", r.previous],
                    ["Now", r.current],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="bg-surface px-3.5 py-2.5">
                    <dt className="text-[0.8267rem] text-ink-2">{k}</dt>
                    <dd className="font-display text-[1.2rem] font-bold leading-tight">{v ?? "Not known"}</dd>
                  </div>
                ))}
              </dl>
            )}
            <Bullets items={r.evidence} />
          </Block>
          <Block title="What to do">
            <Bullets items={r.steps} ordered />
          </Block>
          {r.maybe.length > 0 && (
            <Block title="Possible causes" aside="Not proven, check them first">
              <Bullets items={r.maybe} />
            </Block>
          )}
          {r.expected && (
            <Block title="Expected result">
              <p>{r.expected}</p>
            </Block>
          )}
          {r.ai && (
            <Block title="Explained by the language model" aside={`${r.ai.model}, ${fmt.ago(r.ai.at)}`}>
              <div className="slab space-y-2.5 bg-sunken">
                <p className="[overflow-wrap:anywhere]">{r.ai.explanation}</p>
                {r.ai.steps.length > 0 && <Bullets items={r.ai.steps} />}
                {r.ai.check.length > 0 && (
                  <div className="text-[0.9rem]">
                    <p className="font-semibold">Check first</p>
                    <Bullets items={r.ai.check} />
                  </div>
                )}
              </div>
            </Block>
          )}
        </>
      )}
    </Detail>
  );
}

function Ask({ title, go, onGo, onCancel, off, children }: { title: string; go: string; onGo: () => void; onCancel: () => void; off?: boolean; children: React.ReactNode }) {
  return (
    <form
      className="slab space-y-3 bg-brand-wash"
      onSubmit={(e) => {
        e.preventDefault();
        onGo();
      }}
    >
      <p className="font-semibold">{title}</p>
      {children}
      <div className="flex gap-2">
        <button className="btn btn-primary btn-sm" disabled={off}>
          {go}
        </button>
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function EditRec({ r, onCancel, onSaved }: { r: Rec; onCancel: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ title: r.title, description: r.description, steps: r.steps.join("\n"), category: r.category });
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api(`/monitor/recommendations/${r.id}`, { method: "PATCH", body: JSON.stringify({ ...f, steps: f.steps.split("\n") }) });
          onSaved();
        } catch (x) {
          setError((x as Error).message);
        }
        refresh();
      }}
    >
      {error && <Notice tone="error">{error}</Notice>}
      <p className="text-ink-2">You change the words and the importance. The measured facts stay as they were found.</p>
      <div>
        <label className="label" htmlFor="r-title">
          Title
        </label>
        <input id="r-title" className="field" required maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="r-text">
          Explanation
        </label>
        <textarea id="r-text" className="field" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="r-steps">
          Steps, one on each line
        </label>
        <textarea id="r-steps" className="field" rows={5} value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} />
      </div>
      <div>
        <label className="label" htmlFor="r-cat">
          Category
        </label>
        <Choice id="r-cat" label="Category" value={f.category} onChange={(v) => setF({ ...f, category: v as Category })} options={Object.entries(CATEGORY)} />
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary">Save</button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const FIRST: Record<Category, Priority> = { critical: "urgent", high: "high", medium: "medium", low: "low", opportunity: "medium", positive: "low", info: "low" };
export interface TaskInput {
  title: string;
  assigneeId: string;
  due: string;
  priority: Priority;
  phase: Phase;
  instructions?: string;
  items: string[];
}
/** The same form makes a task from a suggestion, from the plan and by hand. */
export function TaskForm({ rec, base, onSave, onCancel }: { rec?: Rec; base?: Partial<TaskInput>; onSave: (b: TaskInput) => void; onCancel: () => void }) {
  const me = useMe();
  const admin = can(me, "admin");
  const state = useMonitor();
  const [f, setF] = useState<TaskInput>({ title: rec?.title ?? "", assigneeId: "", due: "", priority: rec ? FIRST[rec.category] : "medium", phase: rec?.phase ?? "improve", instructions: rec ? undefined : "", items: rec?.steps ?? [], ...base });
  const [steps, setSteps] = useState((base?.items ?? rec?.steps ?? []).join("\n"));
  const workers = (state?.people ?? []).filter((p) => p.role !== "viewer" && (admin || p.id === me.id));
  return (
    <form
      className={rec ? "slab space-y-3.5 bg-brand-wash" : "space-y-3.5"}
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...f, items: steps.split("\n").map((s) => s.trim()).filter(Boolean) });
      }}
    >
      {rec && <p className="font-semibold">Make a task from this</p>}
      <div>
        <label className="label" htmlFor="t-title">
          Title
        </label>
        <input id="t-title" className="field" required maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <label className="label" htmlFor="t-who">
            Assign to
          </label>
          <select id="t-who" className="field" value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
            <option value="">No one yet</option>
            {workers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-due">
            Due date
          </label>
          <input id="t-due" type="date" className="field" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="t-pri">
            Priority
          </label>
          <select id="t-pri" className="field" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Priority })}>
            {Object.entries(PRIORITY).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="t-phase">
            Phase of the plan
          </label>
          <select id="t-phase" className="field" value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value as Phase })}>
            {Object.entries(PHASE).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>
      {!rec && (
        <div>
          <label className="label" htmlFor="t-text">
            Instructions
          </label>
          <textarea id="t-text" className="field" rows={3} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="t-steps">
          Checklist, one step on each line
        </label>
        <textarea id="t-steps" className="field" rows={4} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary">
          <ListPlus /> Create the task
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
