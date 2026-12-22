"use client";

import { CheckCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { fmt, post, useApi, type Paged } from "@/lib/api";
import type { AlertRow } from "@/lib/monitor";
import { listQuery, type Flash } from "../topics-view";
import { ArchiveBar, Empty, Notice, Pager, SelectAll, TableSkeleton, useSelection, useUrlState } from "../ui";
import { Choice, Fresh, ListHead, refresh } from "./bits";

export const ALERT_TONE: Record<string, string> = { critical: "chip-gap", high: "chip-gap", warning: "chip-weak", medium: "chip-weak", good: "chip-covered", info: "" };
export const markOpened = (a: { id: number; unopened: boolean }) => a.unopened && post("/monitor/alerts/opened", { ids: [a.id] }).then(refresh, () => {});

export function Alerts({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const { data, error } = useApi<Paged<AlertRow> & { types: Record<string, string> }>(`/monitor/alerts?${listQuery(get, ["tab", "type", "q", "page"])}${id ? `&project=${id}` : ""}`);
  const [flash, setFlash] = useState<Flash>(null);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((a) => String(a.id)));
  const t = data?.tabs;
  return (
    <div className="space-y-4">
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Alerts">
        <ListHead
          label="Alerts"
          first="all"
          tab={get("tab") || "all"}
          search="Search alerts"
          tabs={[
            { key: "all", label: "All", count: t?.all },
            { key: "unopened", label: "Not opened", count: t?.unopened },
            { key: "archived", label: "Archived", count: t?.archived },
          ]}
        >
          <Choice label="Kind" value={get("type")} onChange={(v) => set({ type: v || null, page: null })} options={[["", "Every kind"], ...Object.entries(data?.types ?? {})]} />
          <label className="flex items-center gap-2.5 pl-1 text-[0.9rem] text-ink-2">
            <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all alerts on this page" /> Select all on this page
          </label>
          {Boolean(t?.unopened) && (
            <button className="btn btn-sm ml-auto" onClick={() => post("/monitor/alerts/opened", { all: true }).then(refresh, (e: Error) => setFlash({ text: e.message, ok: false }))}>
              <CheckCheck /> Mark all as opened
            </button>
          )}
        </ListHead>
        <ArchiveBar
          ids={[...sel.selected]}
          noun="alert"
          plural="alerts"
          path="/monitor/alerts/bulk"
          warning="Only from your own list. Other people keep theirs."
          onDone={(text, ok) => {
            setFlash({ text, ok });
            if (ok) sel.clear();
            refresh();
          }}
        />
        {!data && !error ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <Empty title={get("q") || get("type") ? "No alert matches" : get("tab") === "unopened" ? "You have opened every alert" : "No alerts"}>You get one when clicks fall, a keyword drops, the site has a critical problem or a task needs you. Which ones is up to you, in the settings.</Empty>
        ) : (
          <ul>
            {items.map((a) => (
              <li key={a.id} className={`flex items-start gap-3.5 border-b border-line px-[1.15rem] py-3.5 last:border-b-0 ${a.unopened ? "bg-gap-wash/45" : ""}`}>
                <input type="checkbox" className="check mt-1 flex-none" checked={sel.selected.has(String(a.id))} onChange={() => sel.toggle(String(a.id))} aria-label={`Select ${a.title}`} />
                <div className="min-w-0 flex-1">
                  <p>
                    <Fresh on={a.unopened} />{" "}
                    <Link href={a.link} onClick={() => void markOpened(a)} className="font-semibold leading-snug hover:underline [overflow-wrap:anywhere]">
                      {a.title}
                    </Link>
                  </p>
                  {a.body && <p className="mt-0.5 max-w-[90ch] text-[0.9333rem] text-ink-2 [overflow-wrap:anywhere]">{a.body}</p>}
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8267rem] text-ink-2">
                    <span className={`chip ${ALERT_TONE[a.severity] ?? ""}`}>{data?.types[a.type] ?? a.type}</span>
                    {!id && <span>{a.projectName}</span>}
                    <span>{fmt.time(a.at)}</span>
                  </p>
                </div>
                <Link href={a.link} onClick={() => void markOpened(a)} className="btn btn-sm flex-none" aria-label={`Open: ${a.title}`}>
                  Open
                </Link>
              </li>
            ))}
          </ul>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "alert" : "alerts"} onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}
