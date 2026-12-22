"use client";

import { Archive, Check, Copy, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { can, fmt, invalidate, post, useApi, type ItemState, type NodeBrief, type Project, type TopicDetail } from "@/lib/api";
import { useMe } from "./shell";
import { ExternalUrl, IntentBadge, Kd, Notice, Plate, Score, Stamp, StatusChip } from "./ui";

export function TopicDrawer({ project, nodeId, onClose, onOpen }: { project: Project; nodeId: string; onClose: () => void; onOpen: (id: string) => void }) {
  const me = useMe();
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
    <aside ref={box} tabIndex={-1} aria-label="Topic details" className="drawer fixed inset-y-0 right-0 z-40 flex w-full max-w-[460px] flex-col bg-surface sm:inset-y-3 sm:right-3 sm:rounded-[20px] shadow-[var(--shadow)] !outline-none">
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
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        {(error || message) && <Notice tone="error">{error ?? message}</Notice>}
        {n && (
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
      {n && n.level !== "root" && can(me, "editor") && (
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
