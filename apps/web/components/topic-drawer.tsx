"use client";

import { Archive, Check, Copy, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ACTION_LABEL, can, fmt, invalidate, post, useApi, type ItemState, type NodeBrief, type Note, type Paged, type Project, type TopicDetail } from "@/lib/api";
import { Improve } from "./improve";
import { NoteForm, NoteItem } from "./notes";
import { useMe } from "./shell";
import { Empty, ExternalUrl, IntentBadge, Kd, Notice, Pager, Plate, Score, Stamp, StatusChip, Tabs, useUrlState } from "./ui";

/** Width on a wide screen. The map keeps this much free on its right side. */
export const DRAWER_REM = 32;
const PANELS = ["page", "improve", "notes"];

export function TopicDrawer({ project, nodeId, onClose, onOpen }: { project: Project; nodeId: string; onClose: () => void; onOpen: (id: string) => void }) {
  const me = useMe();
  const { get, set } = useUrlState();
  const panel = PANELS.includes(get("panel")) ? get("panel") : "page";
  const body = useRef<HTMLDivElement>(null);
  // a new topic or tab starts at the top
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [nodeId, panel]);
  const { data, error } = useApi<TopicDetail>(`/projects/${project.id}/topics/${nodeId}`);
  const box = useRef<HTMLElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);

  const n = data?.node;
  async function mark(state: ItemState) {
    try {
      await post(`/projects/${project.id}/state`, { kind: "topic", ids: [nodeId], state });
      setMessage(null);
      invalidate(`/projects/${project.id}`);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  const links = (title: string, items: NodeBrief[]) =>
    items.length > 0 && (
      <section>
        <h3 className="font-bold">{title}</h3>
        <ul className="mt-1.5 space-y-0.5">
          {items.map((b) => (
            <li key={b.id}>
              <button className="flex w-full items-start gap-2.5 rounded px-1.5 py-1.5 text-left hover:bg-sunken" onClick={() => onOpen(b.id)}>
                <Plate code={b.code} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug">{b.title}</span>
                  <span className="text-[0.8667rem] text-ink-2">Anchor: {b.anchor}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <aside ref={box} tabIndex={-1} aria-label="Topic details" className="drawer fixed inset-y-0 right-0 z-40 flex w-full max-w-[31rem] flex-col bg-surface sm:inset-y-3 sm:right-3 sm:rounded-[20px] shadow-[var(--shadow)] !outline-none">
      <header className="flex items-start gap-3 border-b border-line p-4">
        {n && <Plate code={n.code} large />}
        <div className="min-w-0 flex-1">
          <h2 className="text-[1.2rem] font-bold leading-snug tracking-tight">{n?.title ?? (error ? "Topic not found" : "Loading…")}</h2>
          {n && (
            <p className="mt-1 text-[0.8667rem] text-ink-2">
              {n.level === "root" ? "Home page" : n.level === "pillar" ? "Pillar page" : `Topic in ${data.parent?.title ?? "the map"}`}, {n.section === "core" ? "core section" : "supporting section"}
            </p>
          )}
        </div>
        <button className="btn btn-quiet !w-9 !px-0" aria-label="Close topic details" onClick={onClose}>
          <X />
        </button>
      </header>
      {n && (
        <div className="border-b border-line px-4">
          <Tabs
            label="About this topic"
            value={panel}
            onChange={(k) => set({ panel: k === "page" ? null : k })}
            tabs={[
              { key: "page", label: "Page" },
              { key: "improve", label: "Improvements" },
              { key: "notes", label: "Notes", count: data.noteCount || undefined },
            ]}
          />
        </div>
      )}
      <div ref={body} className={`min-h-0 flex-1 overflow-y-auto ${panel === "page" ? "space-y-6 p-4" : ""}`}>
        {n && panel === "improve" && <Improve key={nodeId} project={project} nodeId={nodeId} />}
        {n && panel === "notes" && <TopicNotes project={project} nodeId={nodeId} />}
        {(error || message) && <Notice tone="error">{error ?? message}</Notice>}
        {n && panel === "page" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {project.mode === "existing" && <StatusChip status={n.status} />}
              <span className="chip">
                <IntentBadge intent={n.intent} full />
              </span>
              <span className="chip">{n.pageType}</span>
              <Stamp state={n.state} />
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5">
              {n.matchedUrl ? (
                <>
                  <dt className="text-ink-2">Current page</dt>
                  <dd>
                    <ExternalUrl url={n.matchedUrl} />
                  </dd>
                </>
              ) : (
                <>
                  <dt className="text-ink-2">Suggested URL</dt>
                  <dd className="url">{n.slug}</dd>
                </>
              )}
              <dt className="text-ink-2">Main keyword</dt>
              <dd className="font-semibold">{n.primaryKeyword}</dd>
              <dt className="text-ink-2">Priority</dt>
              <dd>
                <Score value={n.priority} />
              </dd>
              {n.volume !== null && (
                <>
                  <dt className="text-ink-2">Searches</dt>
                  <dd>{fmt.num(n.volume)} a month, all keywords together</dd>
                </>
              )}
              {n.kd !== null && (
                <>
                  <dt className="text-ink-2">Difficulty</dt>
                  <dd>
                    <Kd value={n.kd} />
                  </dd>
                </>
              )}
            </dl>
            {data.page && <PageFacts page={data.page} />}
            {n.status === "weak" && <p className="text-[0.9333rem] text-ink-2">The current page touches this topic but does not answer it fully. Add a section for the keywords below, or give the topic its own page.</p>}
            {n.competingUrls.length > 0 && (
              <section>
                <h3 className="font-bold">Other pages on the same topic</h3>
                <ul className="mt-1.5 space-y-1">
                  {n.competingUrls.map((u) => (
                    <li key={u}>
                      <ExternalUrl url={u} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.merges.length > 0 && (
              <section>
                <h3 className="font-bold">Overlaps with other pages</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {data.merges.map((m) => (
                    <li key={m.id}>
                      <Link href={`/project?id=${project.id}&view=merges&q=${encodeURIComponent(m.keepTitle)}`} className="font-semibold text-brand-deep hover:underline">
                        {ACTION_LABEL[m.action]} {m.count} pages
                      </Link>
                      <span className="block text-[0.8667rem] text-ink-2">{m.keep ? "Keep this page." : `Keep “${m.keepTitle}”.`}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <div className="flex items-center justify-between">
                <h3 className="font-bold">Keywords to cover ({n.keywordCount})</h3>
                <button
                  className="btn btn-sm btn-quiet"
                  onClick={async () => {
                    await navigator.clipboard.writeText(n.keywords.map((k) => k.kw).join("\n"));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  <Copy /> {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <table className="mt-1 w-full text-[0.9333rem]">
                <tbody>
                  {n.keywords.slice(0, 40).map((k) => (
                    <tr key={k.kw} className="border-b border-line last:border-0">
                      <td className="py-1.5 pr-2">
                        {k.kw}
                        {k.rankPos && <span className="chip ml-2">Ranks {k.rankPos}</span>}
                      </td>
                      {k.volume !== null && <td className="py-1.5 text-right text-ink-2">{fmt.num(k.volume)}</td>}
                      {k.kd !== null && (
                        <td className="w-14 py-1.5 text-right">
                          <Kd value={k.kd} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            {links("Link to this page from", data.linkFrom)}
            {links("Link from this page to", data.linkTo)}
          </>
        )}
      </div>
      {n && n.level !== "root" && panel !== "notes" && can(me, "editor") && (
        <footer className="flex gap-2 border-t border-line p-3">
          {n.state === "open" ? (
            <>
              <button className="btn btn-primary flex-1" onClick={() => mark("done")}>
                <Check /> Mark done
              </button>
              <button className="btn flex-1" onClick={() => mark("dismissed")}>
                <Archive /> Dismiss
              </button>
            </>
          ) : (
            <button className="btn flex-1" onClick={() => mark("open")}>
              <RotateCcw /> Put back in the queue
            </button>
          )}
        </footer>
      )}
    </aside>
  );
}

function PageFacts({ page }: { page: NonNullable<TopicDetail["page"]> }) {
  const facts: [string, string | number][] = [
    ["Words", fmt.num(page.wordCount)],
    ["Links in", fmt.num(page.inlinks)],
    ["Links out", fmt.num(page.outlinks)],
    ["Clicks from home", page.depth < 0 ? "–" : page.depth],
    ["Keywords ranking", fmt.num(page.rankedKeywords)],
    ["In Google", page.noindex ? "Hidden" : "Allowed"],
  ];
  const text: [string, string][] = [
    ["Title", page.title],
    ["Main heading", page.h1],
    ["Meta description", page.metaDescription],
  ];
  return (
    <section className="space-y-4">
      <h3 className="font-bold">The page now</h3>
      <dl className="!mt-2 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line">
        {facts.map(([k, v]) => (
          <div key={k} className="bg-surface px-3 py-2.5">
            <dt className="text-[0.8rem] text-ink-2">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <dl className="space-y-2.5">
        {text.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[0.8667rem] text-ink-2">
              {k}
              {v && `, ${v.length} characters`}
            </dt>
            <dd className={v ? "leading-snug" : "font-semibold text-danger"}>{v || "Missing"}</dd>
          </div>
        ))}
      </dl>
      {page.h2.length > 0 && (
        <details>
          <summary className="font-semibold text-brand-deep">
            {page.h2.length} {page.h2.length === 1 ? "subheading" : "subheadings"}
          </summary>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            {page.h2.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function TopicNotes({ project, nodeId }: { project: Project; nodeId: string }) {
  const edit = can(useMe(), "editor");
  const [page, setPage] = useState(1);
  const { data, error } = useApi<Paged<Note>>(`/projects/${project.id}/notes?node=${nodeId}&page=${page}`);
  return (
    <div>
      {edit && (
        <div className="border-b border-line p-4">
          <NoteForm key={nodeId} projectId={project.id} nodeId={nodeId} placeholder="Write a note about this topic" />
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {data?.total === 0 && <Empty title="No notes on this topic yet" />}
      <ul className="divide-y divide-line">
        {data?.items.map((note) => (
          <NoteItem key={note.id} projectId={project.id} note={note} />
        ))}
      </ul>
      {data && data.pages > 1 && <Pager page={data.page} pages={data.pages} total={data.total} noun="notes" onPage={setPage} />}
    </div>
  );
}
