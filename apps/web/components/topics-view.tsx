"use client";

import Link from "next/link";
import { useState } from "react";
import { NEEDS_LABEL, STATUS_LABEL, can, invalidate, topicHref, useApi, type Needs, type Status, type TopicList } from "@/lib/api";
import { Sure, Volume, localHead, wideHead } from "./quality";
import { useMe } from "./shell";
import { BulkBar, Empty, ExternalUrl, IntentBadge, Kd, Notice, Pager, Plate, SearchBox, Score, Select, SelectAll, Stamp, StatusChip, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";
import type { ViewProps } from "./workspace";

const FILTERS = ["tab", "needs", "action", "status", "section", "intent", "level", "pillar", "q", "sort", "page"];
export const STATE_TABS = (t?: Record<string, number>) => [
  { key: "open", label: "Open", count: t?.open },
  { key: "done", label: "Done", count: t?.done },
  { key: "dismissed", label: "Dismissed", count: t?.dismissed },
  { key: "all", label: "All", count: t?.all },
];
export const listQuery = (get: (k: string) => string, keys: string[]) => new URLSearchParams(keys.filter((k) => get(k)).map((k) => [k, get(k)])).toString();
export type Flash = { text: string; ok: boolean } | null;

export function TopicsView({ project, summary }: ViewProps) {
  const me = useMe();
  const edit = can(me, "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<TopicList>(`/projects/${project.id}/topics?${listQuery(get, FILTERS)}`);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((n) => n.id));
  const [flash, setFlash] = useState<Flash>(null);
  const existing = project.mode === "existing";
  const filter = (key: string) => (v: string) => set({ [key]: v, page: null });
  const local = localHead(data?.places);
  const hasVolume = items.some((n) => n.volume !== null || n.local != null);
  const checked = items.some((n) => n.advice);
  const filtered = FILTERS.slice(1, 9).some((k) => get(k));

  return (
    <div className="space-y-3">
      <p className="text-ink-2">
        {data ? (
          <>
            {data.tabs.all} topics in total
            {existing && `: ${data.totals.gap} missing, ${data.totals.weak} weak, ${data.totals.covered} covered`}
          </>
        ) : (
          `${summary.counts.topics} topics`
        )}
      </p>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Topics">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs label="Topic progress" value={get("tab") || "open"} onChange={(k) => set({ tab: k === "open" ? null : k, page: null })} tabs={STATE_TABS(data?.tabs)} />
        </div>
        <div className="flex flex-wrap gap-2 border-b border-line px-[1.15rem] py-3">
          <SearchBox value={get("q")} onChange={filter("q")} placeholder="Search topics or keywords" />
          {existing && <Select label="Coverage" value={get("status")} onChange={filter("status")} options={[{ value: "", label: "Any coverage" }, ...(["gap", "weak", "covered"] as Status[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]} />}
          {data && (checked || get("needs")) && <Select label="What it needs" value={get("needs")} onChange={filter("needs")} options={[{ value: "", label: "Any next step" }, ...(["write", "improve", "check", "none"] as Needs[]).map((k) => ({ value: k, label: `${NEEDS_LABEL[k]} (${data.needs[k]})` }))]} />}
          <Select label="Pillar" value={get("pillar")} onChange={filter("pillar")} options={[{ value: "", label: "All pillars" }, ...(data?.pillars ?? []).map((p) => ({ value: p.id, label: `${p.code}  ${p.title}` }))]} />
          <Select label="Intent" value={get("intent")} onChange={filter("intent")} options={[{ value: "", label: "Any intent" }, ...["informational", "commercial", "transactional", "navigational"].map((i) => ({ value: i, label: i[0].toUpperCase() + i.slice(1) }))]} />
          <Select
            label="Sort by"
            value={get("sort") || "priority"}
            onChange={(v) => set({ sort: v === "priority" ? null : v, page: null })}
            options={[
              { value: "priority", label: "Priority first" },
              { value: "volume", label: "Most searched" },
              { value: "kd", label: "Easiest first" },
              { value: "title", label: "A to Z" },
            ]}
          />
          {filtered && (
            <button className="btn btn-quiet" onClick={() => set({ needs: null, action: null, status: null, section: null, intent: null, level: null, pillar: null, q: null, page: null })}>
              Clear filters
            </button>
          )}
        </div>
        {edit && (
          <BulkBar
            projectId={project.id}
            kind="topic"
            ids={[...sel.selected]}
            noun="topic"
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              invalidate(`/projects/${project.id}`);
            }}
          />
        )}
        {!data ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <Empty title={filtered ? "No topic matches these filters" : "Nothing in this tab"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[860px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all topics on this page" />
                    </th>
                  )}
                  <th className="w-14">Code</th>
                  <th className="min-w-[13rem]">Topic</th>
                  {existing && <th>Coverage</th>}
                  <th>Intent</th>
                  <th>{existing ? "Page" : "Suggested URL"}</th>
                  {hasVolume && (
                    <>
                      <th className="num">{local ?? wideHead(data.places)}</th>
                      <th className="num">Difficulty</th>
                    </>
                  )}
                  {checked && <th>Confidence</th>}
                  <th className="num">Priority</th>
                </tr>
              </thead>
              <tbody>
                {items.map((n) => (
                  <tr key={n.id} data-selected={sel.selected.has(n.id)}>
                    {edit && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(n.id)} onChange={() => sel.toggle(n.id)} aria-label={`Select ${n.title}`} />
                      </td>
                    )}
                    <td>
                      <Plate code={n.code} title={n.pillarTitle} />
                    </td>
                    <td className="max-w-[360px]">
                      <Link className="font-semibold leading-snug text-brand-deep hover:underline" href={topicHref(project.id, n.id)}>
                        {n.title}
                      </Link>{" "}
                      <Stamp state={n.state} />
                      <span className="block text-[0.8667rem] text-ink-2">
                        {n.advice ? `${NEEDS_LABEL[n.needs]}, ` : ""}
                        {n.level === "pillar" ? "pillar page" : n.pillarTitle}, {n.keywordCount} {n.keywordCount === 1 ? "keyword" : "keywords"}
                      </span>
                    </td>
                    {existing && (
                      <td>
                        <StatusChip status={n.status} />
                      </td>
                    )}
                    <td>
                      <IntentBadge intent={n.intent} />
                    </td>
                    <td className="max-w-[260px]">
                      {n.matchedUrl ? (
                        <ExternalUrl url={n.matchedUrl} />
                      ) : n.advice?.target ? (
                        <>
                          <span className="block text-[0.8267rem] text-ink-2">Belongs on</span>
                          <ExternalUrl url={n.advice.target} />
                        </>
                      ) : !n.advice || n.advice.action === "new-page" ? (
                        <>
                          <span className="block text-[0.8267rem] text-ink-2">New address</span>
                          <span className="url">{n.slug}</span>
                        </>
                      ) : (
                        <span className="text-ink-2">No page yet</span>
                      )}
                    </td>
                    {hasVolume && (
                      <>
                        <td className="num">
                          <Volume value={local ? (n.local ?? null) : n.volume} short />
                        </td>
                        <td className="num">
                          <Kd value={n.kd} />
                        </td>
                      </>
                    )}
                    {checked && <td>{n.advice ? <Sure value={n.advice.confidence} /> : "–"}</td>}
                    <td className="num">
                      <Score value={n.priority} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="topics" onPage={(p) => set({ page: String(p) })} />}
      </section>
      {data && !hasVolume && items.length > 0 && <p className="text-[0.8667rem] text-ink-2">This run used free sources, so search volume and difficulty are unknown. Choose any size but Free in Settings to include them.</p>}
    </div>
  );
}
