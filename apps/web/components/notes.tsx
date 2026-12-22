"use client";

import { Download, Pencil, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { API, api, can, fmt, invalidate, post, useApi, type Note, type Paged, type Project } from "@/lib/api";
import { useMe } from "./shell";
import { Empty, Notice, Pager, Plate, SearchBox, TableSkeleton, Tabs, useUrlState } from "./ui";

/** Writes a note on one topic, or on the whole map when no topic is given. */
export function NoteForm({ projectId, nodeId, placeholder }: { projectId: string; nodeId: string | null; placeholder: string }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      await post(`/projects/${projectId}/notes`, { nodeId, body });
      setBody("");
      setError(null);
      invalidate(`/projects/${projectId}`);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  return (
    <form onSubmit={save} className="space-y-2">
      {error && <Notice tone="error">{error}</Notice>}
      <textarea className="field" rows={3} maxLength={4000} aria-label="New note" placeholder={placeholder} value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && void save()} />
      <button className="btn btn-primary" disabled={busy || !body.trim()}>
        Add note
      </button>
    </form>
  );
}

export function NoteItem({ projectId, note, onTopic }: { projectId: string; note: Note; onTopic?: (id: string) => void }) {
  const edit = can(useMe(), "editor");
  const [mode, setMode] = useState<"" | "edit" | "delete">("");
  const [body, setBody] = useState(note.body);
  const [error, setError] = useState<string | null>(null);
  async function send(method: "PATCH" | "DELETE") {
    try {
      await api(`/projects/${projectId}/notes/${note.id}`, { method, body: method === "PATCH" ? JSON.stringify({ body }) : undefined });
      setMode("");
      invalidate(`/projects/${projectId}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <li className="px-[1.15rem] py-3.5">
      {onTopic && (
        <p className="mb-1.5">
          {note.nodeId && note.nodeCode ? (
            <button className="flex items-center gap-2 text-left font-semibold text-brand-deep hover:underline" onClick={() => onTopic(note.nodeId!)}>
              <Plate code={note.nodeCode} /> {note.nodeTitle}
            </button>
          ) : (
            <span className="font-semibold">{note.nodeTitle ? `${note.nodeTitle} (no longer on the map)` : "The whole map"}</span>
          )}
        </p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {mode === "edit" ? (
        <div className="space-y-2">
          <textarea className="field" rows={3} maxLength={4000} aria-label="Edit note" autoFocus value={body} onChange={(e) => setBody(e.target.value)} />
          <button className="btn btn-sm btn-primary" disabled={!body.trim()} onClick={() => send("PATCH")}>
            Save
          </button>{" "}
          <button
            className="btn btn-sm"
            onClick={() => {
              setBody(note.body);
              setMode("");
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <p className="max-w-[90ch] whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p>
      )}
      <div className="mt-1 flex min-h-8 flex-wrap items-center gap-x-1 text-[0.8667rem] text-ink-2">
        <span className="mr-auto">
          {note.user}, {fmt.ago(note.createdAt)}
          {note.updatedAt > note.createdAt && ", edited"}
        </span>
        {edit && mode === "" && (
          <>
            <button className="btn btn-sm btn-quiet !px-2" aria-label="Edit note" title="Edit note" onClick={() => setMode("edit")}>
              <Pencil />
            </button>
            <button className="btn btn-sm btn-quiet !px-2" aria-label="Delete note" title="Delete note" onClick={() => setMode("delete")}>
              <Trash2 />
            </button>
          </>
        )}
        {mode === "delete" && (
          <>
            <span className="mr-1">Delete this note?</span>
            <button className="btn btn-sm btn-danger" onClick={() => send("DELETE")}>
              Yes, delete
            </button>
            <button className="btn btn-sm" onClick={() => setMode("")}>
              Keep
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Every note in the project, on one page. */
export function NotesView({ project }: { project: Project }) {
  const edit = can(useMe(), "editor");
  const { get, set } = useUrlState();
  const tab = get("tab") || "all";
  const { data, error } = useApi<Paged<Note>>(`/projects/${project.id}/notes?${new URLSearchParams({ tab, q: get("q"), page: get("page") })}`);
  const t = data?.tabs;
  return (
    <div className={`grid items-start gap-4 ${edit ? "xl:grid-cols-[minmax(0,1fr)_24rem]" : ""}`}>
      <section className="panel overflow-hidden xl:order-none" aria-label="Notes">
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
          <Tabs
            label="Where the note is"
            value={tab}
            onChange={(k) => set({ tab: k === "all" ? null : k, page: null })}
            tabs={[
              { key: "all", label: "All", count: t?.all },
              { key: "topics", label: "On topics", count: t?.topics },
              { key: "map", label: "On the whole map", count: t?.map },
            ]}
          />
          <div className="flex w-full items-center gap-2 pb-2.5 sm:w-auto sm:pb-0">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search notes" />
            {t && t.all > 0 && (
              <a className="btn" href={`${API}/projects/${project.id}/export/notes`} download>
                <Download /> Export
              </a>
            )}
          </div>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {!data ? (
          <TableSkeleton rows={4} />
        ) : data.items.length === 0 ? (
          <Empty title={get("q") ? `No note matches “${get("q")}”` : "No notes yet"}>{!get("q") && "Click a topic on the map and choose Add note, or write one here about the whole map."}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((n) => (
              <NoteItem key={n.id} projectId={project.id} note={n} onTopic={(node) => set({ node, panel: "notes" })} />
            ))}
          </ul>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="notes" onPage={(p) => set({ page: String(p) })} />}
      </section>
      {edit && (
        <section className="panel p-[1.15rem] max-xl:order-first">
          <h3 className="panel-title mb-3">Note on the whole map</h3>
          <NoteForm projectId={project.id} nodeId={null} placeholder="For example: start with pillar A before Christmas" />
        </section>
      )}
    </div>
  );
}
