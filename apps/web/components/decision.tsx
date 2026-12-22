"use client";

import { ArrowRightLeft, Check, FileCheck2, GitMerge, LoaderCircle, Microscope, PencilLine, RotateCcw, Search, X, type LucideIcon } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { fmt, invalidate, post, useApi, type Action, type DecisionKind, type MapNode, type PageSummary, type Paged, type Project, type TopicDecision, type TopicList } from "@/lib/api";
import { Notice, Plate } from "./ui";

export const DECIDED: Record<DecisionKind, string> = { approve: "Approved", edit: "Changed", reject: "Rejected", merge: "Merged", reassign: "Moved to another page", covered: "Marked as covered", research: "More research asked" };

export const decide = (projectId: string, ids: string[], action: DecisionKind | "undo", more?: { note?: string; data?: Record<string, string> }) =>
  post<{ changed: number }>(`/projects/${projectId}/decisions`, { ids, action, ...more }).then((r) => {
    invalidate(`/projects/${projectId}`);
    return r;
  });

interface Found {
  id: string;
  title: string;
  sub: string;
  code: string | null;
}
/** Search and pick one page of the site, or one topic of the map. */
export function Finder({ project, of, picked, onPick, skip }: { project: Project; of: "pages" | "topics"; picked: Found | null; onPick: (f: Found | null) => void; skip?: string }) {
  const [q, setQ] = useState("");
  const { data, error } = useApi<Paged<PageSummary> | TopicList>(`/projects/${project.id}/${of}?tab=all&q=${encodeURIComponent(q.trim())}`);
  const rows: Found[] =
    of === "pages"
      ? ((data as Paged<PageSummary> | undefined)?.items ?? []).map((p) => ({ id: p.url, title: p.title || fmt.path(p.url), sub: fmt.path(p.url), code: p.nodeCode }))
      : ((data as TopicList | undefined)?.items ?? []).filter((n) => n.id !== skip).map((n) => ({ id: n.id, title: n.title, sub: n.primaryKeyword, code: n.code }));
  if (picked)
    return (
      <div className="flex items-center gap-2.5 rounded-[10px] border border-brand bg-brand-wash px-3 py-2">
        <Plate code={picked.code} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold leading-tight">{picked.title}</span>
          <span className="block truncate text-[0.8267rem] text-ink-2">{picked.sub}</span>
        </span>
        <button type="button" className="btn btn-sm btn-quiet !px-2" aria-label="Choose another one" onClick={() => onPick(null)}>
          <X />
        </button>
      </div>
    );
  return (
    <div className="overflow-hidden rounded-[10px] border border-line-strong">
      <label className="flex items-center gap-2 border-b border-line px-3">
        <Search className="size-4 text-ink-3" aria-hidden />
        <span className="sr-only">Search {of}</span>
        <input className="h-10 min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3" placeholder={of === "pages" ? "Search the pages of the site" : "Search the topics on the map"} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </label>
      <ul className="max-h-56 overflow-y-auto p-1">
        {rows.slice(0, 20).map((r) => (
          <li key={r.id}>
            <button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-sunken" onClick={() => onPick(r)}>
              <Plate code={r.code} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium leading-tight">{r.title}</span>
                <span className="block truncate text-[0.8rem] text-ink-2">{r.sub}</span>
              </span>
            </button>
          </li>
        ))}
        {(error || (data && !rows.length)) && <li className="px-2 py-3 text-ink-2">{error ?? "Nothing found"}</li>}
      </ul>
    </div>
  );
}

const ACTIONS: { key: DecisionKind; label: string; icon: LucideIcon; site?: boolean }[] = [
  { key: "edit", label: "Edit", icon: PencilLine },
  { key: "reassign", label: "Use another page", icon: ArrowRightLeft, site: true },
  { key: "covered", label: "Already covered", icon: FileCheck2 },
  { key: "merge", label: "Merge into another topic", icon: GitMerge },
  { key: "research", label: "Needs more research", icon: Microscope },
  { key: "reject", label: "Reject", icon: X },
];

/** What a person says about a topic. The analysis stays as it was, so everything here can be undone. */
export function DecisionPanel({ project, node, decision, labels, hasSite }: { project: Project; node: MapNode; decision: TopicDecision | undefined; labels: Record<Action, string>; hasSite: boolean }) {
  const [open, setOpen] = useState<DecisionKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<Found | null>(null);
  const [form, setForm] = useState({ title: node.title, slug: node.slug, action: node.advice?.action ?? "" });
  async function send(action: DecisionKind | "undo", data?: Record<string, string>) {
    setBusy(true);
    try {
      await decide(project.id, [node.id], action, { note, data });
      setOpen(null);
      setNote("");
      setPicked(null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!open) return;
    if (open === "edit") {
      const data: Record<string, string> = {};
      if (form.title.trim() && form.title !== node.title) data.title = form.title;
      if (form.slug.trim() && form.slug !== node.slug) data.slug = form.slug;
      if (form.action && form.action !== node.advice?.action) data.action = form.action;
      if (!Object.keys(data).length) return setError("Change something first.");
      return void send("edit", data);
    }
    if (open === "reassign") return picked ? void send("reassign", { target: picked.id }) : setError("Choose a page first.");
    if (open === "merge") return picked ? void send("merge", { into: picked.id }) : setError("Choose a topic first.");
    if (open === "covered") return void send("covered", picked ? { target: picked.id } : undefined);
    void send(open);
  }
  const field = (label: string, input: ReactNode) => (
    <label className="block">
      <span className="label">{label}</span>
      {input}
    </label>
  );
  const pick = (k: DecisionKind) => {
    setOpen(open === k ? null : k);
    setPicked(null);
    setError(null);
  };
  return (
    <div>
      {decision ? (
        <div className="mb-3 flex items-start gap-3 rounded-[10px] bg-brand-wash px-3 py-2.5">
          <Check className="mt-0.5 size-4 flex-none text-brand-deep" aria-hidden />
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{DECIDED[decision.action]}</span> by {decision.user}, {fmt.ago(decision.at)}
            {decision.note && <span className="block text-[0.8933rem] text-ink-2">{decision.note}</span>}
          </p>
          <button className="btn btn-sm" disabled={busy} onClick={() => send("undo")}>
            <RotateCcw /> Undo
          </button>
        </div>
      ) : (
        <button className="btn btn-primary mb-2.5 h-11 w-full" disabled={busy} onClick={() => send("approve")}>
          {busy && !open ? <LoaderCircle className="animate-spin" /> : <Check />} Approve this advice
        </button>
      )}
      <div className="flex flex-wrap gap-2">
        {ACTIONS.filter((a) => (!a.site || hasSite) && (a.key !== "merge" || node.level === "cluster")).map((a) => (
          <button key={a.key} className={`btn btn-sm ${open === a.key ? "!border-brand !bg-brand-wash !bg-none !text-brand-deep" : ""}`} aria-expanded={open === a.key} onClick={() => pick(a.key)}>
            <a.icon /> {a.label}
          </button>
        ))}
      </div>
      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {open && (
        <form onSubmit={submit} className="mt-3 space-y-3 border-t border-line pt-3">
          {open === "edit" && (
            <>
              {field("Name of the topic", <input className="field" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />)}
              {!node.matchedUrl && field("Address for the new page", <input className="field" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />)}
              {node.advice &&
                field(
                  "What should be done",
                  <select className="field" value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
                    {Object.entries(labels).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>,
                )}
            </>
          )}
          {(open === "reassign" || (open === "covered" && hasSite)) && (
            <div>
              <p className="label">{open === "reassign" ? "Which page is about this?" : "Which page covers it? You can leave this empty."}</p>
              <Finder project={project} of="pages" picked={picked} onPick={setPicked} />
            </div>
          )}
          {open === "merge" && (
            <div>
              <p className="label">Which topic should it become part of?</p>
              <Finder project={project} of="topics" picked={picked} onPick={setPicked} skip={node.id} />
            </div>
          )}
          {field(open === "research" ? "What should be checked?" : "Why? This helps the next person.", <textarea className="field" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />)}
          <div className="flex gap-2">
            <button className="btn btn-primary btn-sm" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />} {open === "reject" ? "Reject topic" : "Save"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setOpen(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
