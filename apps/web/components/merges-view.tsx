"use client";

import { useState } from "react";
import { ACTION_LABEL, can, fmt, invalidate, useApi, type MergeSuggestion, type Paged } from "@/lib/api";
import { useMe } from "./shell";
import { STATE_TABS, listQuery, type Flash } from "./topics-view";
import { BulkBar, Empty, ExternalUrl, Notice, Pager, Plate, SearchBox, Select, SelectAll, Stamp, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";
import type { ViewProps } from "./workspace";

const WHAT: Record<MergeSuggestion["action"], string> = {
  merge: "Same job: keep one page and redirect the rest",
  differentiate: "Too close: give each page its own angle",
  "expand-or-fold": "Too thin to stand alone: grow it or fold it in",
};

export function MergesView({ project }: ViewProps) {
  const me = useMe();
  const edit = can(me, "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<Paged<MergeSuggestion> & { actions: Record<string, number> }>(`/projects/${project.id}/merges?${listQuery(get, ["tab", "action", "q", "page"])}`);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((m) => m.id));
  const [flash, setFlash] = useState<Flash>(null);
  const actions = Object.keys(ACTION_LABEL) as MergeSuggestion["action"][];

  return (
    <div className="space-y-4">
      <p className="text-ink-2">
        {data ? `${data.tabs.all} suggestions in total` : "Loading suggestions"}
        {data && data.tabs.all > 0 && `: ${actions.filter((a) => data.actions[a]).map((a) => `${data.actions[a]} to ${ACTION_LABEL[a].toLowerCase()}`).join(", ")}`}
      </p>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Pages to combine">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs label="Progress" value={get("tab") || "open"} onChange={(k) => set({ tab: k === "open" ? null : k, page: null })} tabs={STATE_TABS(data?.tabs)} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-3">
          {edit && items.length > 0 && (
            <label className="mr-2 flex cursor-pointer items-center gap-2 font-semibold">
              <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all suggestions on this page" /> Select all
            </label>
          )}
          <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search pages" />
          <Select label="Suggested action" value={get("action")} onChange={(action) => set({ action, page: null })} options={[{ value: "", label: "Any action" }, ...actions.map((a) => ({ value: a, label: ACTION_LABEL[a] }))]} />
        </div>
        {edit && (
          <BulkBar
            projectId={project.id}
            kind="merge"
            ids={[...sel.selected]}
            noun="suggestion"
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              invalidate(`/projects/${project.id}`);
            }}
          />
        )}
        {!data ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <Empty title={get("q") || get("action") ? "No suggestion matches these filters" : "Nothing in this tab"}>{data.tabs.all === 0 && "No two pages on this site are close enough to compete with each other."}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((m) => (
              <li key={m.id} className={`flex gap-3 p-[1.15rem] ${sel.selected.has(m.id) ? "bg-brand-wash" : ""}`}>
                {edit && <input type="checkbox" className="check mt-1 flex-none" checked={sel.selected.has(m.id)} onChange={() => sel.toggle(m.id)} aria-label={`Select ${m.keepTitle}`} />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="panel-title">{ACTION_LABEL[m.action]}</h3>
                    <span className="text-ink-2">{WHAT[m.action]}</span>
                    <Stamp state={m.state} />
                    <span className="chip ml-auto">{Math.round(m.similarity * 100)}% alike</span>
                  </div>
                  <div className="mt-2.5 overflow-x-auto">
                    <table className="w-full min-w-[620px] text-[0.9333rem]">
                      <thead className="text-left text-[0.8rem] text-ink-2">
                        <tr>
                          <th className="pb-1 font-semibold">Page</th>
                          <th className="w-20 pb-1 text-right font-semibold">Words</th>
                          <th className="w-24 pb-1 text-right font-semibold">Links in</th>
                          <th className="w-28 pb-1 text-right font-semibold">Ranks for</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.pages.map((p) => (
                          <tr key={p.url} className="border-t border-line align-top">
                            <td className="py-2 pr-4">
                              <span className="flex gap-2.5">
                                <Plate code={p.code} />
                                <span className="min-w-0">
                                  <span className="font-semibold">{p.title}</span>
                                  {m.action === "merge" && p.url === m.keepUrl && <span className="chip chip-covered ml-2">Keep this one</span>}
                                  <span className="block">
                                    <ExternalUrl url={p.url} />
                                  </span>
                                </span>
                              </span>
                            </td>
                            <td className="py-2 text-right">{fmt.num(p.wordCount)}</td>
                            <td className="py-2 text-right">{fmt.num(p.inlinks)}</td>
                            <td className="py-2 text-right">{p.rankedKeywords ? `${p.rankedKeywords} ${p.rankedKeywords === 1 ? "keyword" : "keywords"}` : "–"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 max-w-[90ch]">{m.reason}</p>
                  <ol className="mt-2 max-w-[90ch] list-decimal space-y-0.5 pl-5 text-[0.9333rem] text-ink-2">
                    {m.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>
              </li>
            ))}
          </ul>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="suggestions" onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}
