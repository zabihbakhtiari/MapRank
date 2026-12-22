"use client";

import { LoaderCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { can, fmt, invalidate, topicHref, useApi, type Intent, type KeywordList as List, type KeywordRow, type Project } from "@/lib/api";
import Link from "next/link";
import { Bars, ChartCard } from "./charts";
import { WordBar } from "./plan-view";
import { Volume, localHead, wideHead } from "./quality";
import type { Runner } from "./run-panel";
import { useMe } from "./shell";
import { listQuery, type Flash } from "./topics-view";
import { Empty, INTENTS, IntentBadge, Kd, Notice, Pager, Plate, SearchBox, Select, SelectAll, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";

const FIT: Record<string, string> = { high: "Fits very well", relevant: "Fits", potential: "Might fit", irrelevant: "Does not fit" };
/** What the provider calls a part of the results page, in words. */
const FEATURE: Record<string, string> = { people_also_ask: "questions", ai_overview: "an AI Overview", featured_snippet: "a quoted answer", local_pack: "the map", people_also_search: "related searches", related_searches: "related searches", knowledge_graph: "a facts panel", top_stories: "news", google_reviews: "reviews", paid: "adverts", images: "pictures", video: "videos" };
const feature = (f: string) => FEATURE[f] ?? f.replace(/_/g, " ");
const KIND: Record<string, string> = { question: "Questions", long: "Long searches", near: "Near me", ranking: "You rank for it", rival: "Competitors rank for it", measured: "With a number" };

export function KeywordList({ project, run }: { project: Project; run: Runner }) {
  const edit = can(useMe(), "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<List>(`/projects/${project.id}/keywords?${listQuery(get, ["tab", "intent", "kd", "why", "kind", "min", "q", "sort", "page"])}`);
  const [flash, setFlash] = useState<Flash>(null);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((k) => k.id));
  const tab = get("tab") || "map";
  const out = tab === "excluded";
  const wide = wideHead(data?.places);
  const local = localHead(data?.places);
  const pick = (key: string) => (v: string) => set({ [key]: v, page: null });
  const filtered = ["intent", "kd", "why", "kind", "min", "q"].some((k) => get(k));
  return (
    <div className="space-y-4">
      {data && data.waiting > 0 && (
        <Notice tone="info">
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 basis-72">
              {data.waiting} {data.waiting === 1 ? "change waits" : "changes wait"} for the next update of the map. The update is free.
            </p>
            {edit && (
              <button className="btn btn-primary btn-sm" disabled={run.busy} onClick={() => run.start({ recrawl: project.mode === "existing" && !project.hasCrawl, reuse: true })}>
                {run.busy ? <LoaderCircle className="animate-spin" /> : <RefreshCw />} Update the map
              </button>
            )}
          </div>
        </Notice>
      )}
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {data && (
        <div className="grid gap-4 *:min-w-0 lg:grid-cols-2 wide:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
          <ChartCard title="Difficulty" note="From 0 to 100, higher is harder">
            <Bars noun="keywords" items={data.bands.filter((b) => b.key !== "unknown" || b.count).map((b) => ({ label: b.key === "unknown" ? "Unknown" : b.key.replace("-", "–"), value: b.count, href: `/project?id=${project.id}&view=keywords${tab === "map" ? "" : `&tab=${tab}`}&kd=${b.key}` }))} />
          </ChartCard>
          <ChartCard title="What searchers want" note="Worked out from the words where DataForSEO does not say">
            <Bars noun="keywords" items={INTENTS.map((i) => ({ label: i.label, value: data.intents[i.key] ?? 0, href: `/project?id=${project.id}&view=keywords${tab === "map" ? "" : `&tab=${tab}`}&intent=${i.key}` }))} />
          </ChartCard>
          <section className="panel overflow-hidden flex flex-col max-wide:lg:col-span-2" aria-label="Where the numbers come from">
            <div className="panel-head">
              <h3 className="panel-title">Where the numbers come from</h3>
            </div>
            <ul className="grid gap-px bg-line *:bg-surface max-wide:sm:grid-cols-2 max-wide:xl:grid-cols-4">
              {data.volumes.map((v) => (
                <li key={v.code} className="px-[1.15rem] py-2.5">
                  <span className="font-medium">Searches a month in {v.name}</span>
                  <span className="block text-[0.8667rem] text-ink-2">
                    {v.provider}, {v.method}, read {fmt.ago(v.at)}
                  </span>
                </li>
              ))}
              {data.difficulty && (
                <li className="px-[1.15rem] py-2.5">
                  <span className="font-medium">Difficulty</span>
                  <span className="block text-[0.8667rem] text-ink-2">
                    {data.difficulty.provider}, {data.difficulty.scale}, read {fmt.ago(data.difficulty.at)}
                  </span>
                </li>
              )}
              {data.researched && (
                <li className="px-[1.15rem] py-2.5">
                  <span className="font-medium">
                    {fmt.num(data.researched.found)} found{data.researched.asked ? `, up to ${fmt.num(data.researched.asked)} asked for` : ""}
                  </span>
                  <span className="block text-[0.8667rem] text-ink-2">
                    {data.researched.reused ? "Saved keywords from" : "Looked up"} {fmt.ago(data.researched.at)}
                  </span>
                </li>
              )}
              {!data.volumes.length && !data.difficulty && <li className="px-[1.15rem] py-3 text-ink-2">{data.checked ? "This research used free suggestions, so there are no search numbers. They are shown as unavailable, never guessed." : "Update the map once to record where each number was counted."}</li>}
            </ul>
          </section>
        </div>
      )}
      <section className="panel overflow-hidden" aria-label="Keywords">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs
            label="Keywords"
            value={tab}
            onChange={(k) => set({ tab: k === "map" ? null : k, why: null, page: null })}
            tabs={[
              { key: "map", label: "On the map", count: data?.tabs.map },
              { key: "review", label: "To check", count: data?.tabs.review },
              { key: "excluded", label: "Left out", count: data?.tabs.excluded },
              { key: "all", label: "All", count: data?.tabs.all },
            ]}
          />
        </div>
        <div className="tools border-b border-line px-[1.15rem] py-3">
          <SearchBox value={get("q")} onChange={pick("q")} placeholder="Search keywords or topics" />
          <Select label="Intent" value={get("intent")} onChange={pick("intent")} options={[{ value: "", label: "Any intent" }, ...INTENTS.map((i) => ({ value: i.key as string, label: `${i.label} (${data?.intents[i.key as Intent] ?? 0})` }))]} />
          <Select label="Difficulty" value={get("kd")} onChange={pick("kd")} options={[{ value: "", label: "Any difficulty" }, ...(data?.bands ?? []).map((b) => ({ value: b.key, label: `${b.key === "unknown" ? "Unknown" : b.key} (${b.count})` }))]} />
          <Select label="Kind" value={get("kind")} onChange={pick("kind")} options={[{ value: "", label: "Any kind" }, ...Object.entries(KIND).map(([value, label]) => ({ value, label: `${label} (${data?.kinds[value] ?? 0})` }))]} />
          {(out || tab === "all") && <Select label="Reason" value={get("why")} onChange={pick("why")} options={[{ value: "", label: "Any reason" }, ...(data?.whys ?? []).map((w) => ({ value: w.key, label: `${w.label} (${w.count})` }))]} />}
          <Select
            label="Sort by"
            value={get("sort")}
            onChange={pick("sort")}
            options={[
              { value: "", label: local ? `Most searched, ${data?.places.local}` : "Most searched" },
              { value: "kd", label: "Easiest first" },
              { value: "position", label: "Best position" },
              { value: "name", label: "A to Z" },
            ]}
          />
          {filtered && (
            <button className="btn btn-quiet" onClick={() => set({ intent: null, kd: null, why: null, kind: null, min: null, q: null, page: null })}>
              Clear filters
            </button>
          )}
        </div>
        {edit && sel.selected.size > 0 && (
          <WordBar
            project={project}
            ids={[...sel.selected]}
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              invalidate(`/projects/${project.id}`);
            }}
          />
        )}
        {!data ? (
          !error && <TableSkeleton />
        ) : items.length === 0 ? (
          <Empty title={filtered ? "No keyword matches these filters" : { map: "No keywords on the map", review: "Nothing to check", excluded: "Nothing was left out", all: "No keywords yet" }[tab] ?? "No keywords yet"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[960px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all keywords on this page" />
                    </th>
                  )}
                  <th className="w-[22%]">Keyword</th>
                  <th>Intent</th>
                  {local && <th className="num !whitespace-normal">{local}</th>}
                  <th className="num !whitespace-normal">{wide}</th>
                  <th className="num">Difficulty</th>
                  {!out && (
                    <>
                      <th className="num !whitespace-normal">Click price</th>
                      <th className="num !whitespace-normal">You rank</th>
                      <th>Topic</th>
                    </>
                  )}
                  <th className={out ? "w-[36%]" : "min-w-[12rem]"}>{out ? "Why it was left out" : "Fit"}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((k) => (
                  <tr key={k.id} data-selected={sel.selected.has(k.id)}>
                    {edit && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(k.id)} onChange={() => sel.toggle(k.id)} aria-label={`Select ${k.kw}`} />
                      </td>
                    )}
                    <td className="font-semibold">
                      {k.kw}
                      {k.rival && (
                        <span className="block text-[0.8267rem] font-normal text-ink-2">
                          {k.rival.domain} ranks {k.rival.position}
                        </span>
                      )}
                      {k.features.length > 0 && !out && (
                        <span className="block max-w-[30ch] truncate text-[0.8267rem] font-normal text-ink-2" title={`On the results page: ${k.features.map(feature).join(", ")}`}>
                          Google shows {k.features.slice(0, 3).map(feature).join(", ")}
                        </span>
                      )}
                    </td>
                    <td>
                      <IntentBadge intent={k.intent} />
                    </td>
                    {local && (
                      <td className="num">
                        <Volume value={k.local} short />
                      </td>
                    )}
                    <td className="num">
                      <Volume value={k.volume} short />
                    </td>
                    <td className="num">
                      <Kd value={k.kd} />
                    </td>
                    {!out && (
                      <>
                        <td className="num">{k.cpc === null ? <span className="text-ink-3">–</span> : `$${k.cpc.toFixed(2)}`}</td>
                        <td className="num">{k.rankPos ?? <span className="text-ink-3">–</span>}</td>
                        <td>
                          <Where k={k} project={project} />
                        </td>
                      </>
                    )}
                    <td className="max-w-[34ch]">
                      {out ? <span className="font-medium">{data.whys.find((w) => w.key === k.why)?.label ?? "Left out"}</span> : k.waiting ? <span className="chip chip-info">Waits for the update</span> : k.fit ? <span className="font-medium">{FIT[k.fit]}</span> : <span className="text-ink-3">Not checked</span>}
                      {k.note && <span className="mt-0.5 block text-[0.8667rem] leading-snug text-ink-2">{k.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="keywords" onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}

const AIMED = { yes: "Page answers it", partly: "Page partly answers it", no: "No page yet" };
function Where({ k, project }: { k: KeywordRow; project: Project }) {
  if (!k.topic) return <span className="text-ink-2">Not placed</span>;
  return (
    <span className="flex items-start gap-2">
      <Plate code={k.topic.code} />
      <span className="min-w-0">
        <Link href={topicHref(project.id, k.topic.id)} className="font-medium leading-snug text-brand-deep hover:underline">
          {k.topic.title}
        </Link>
        <span className="block text-[0.8267rem] text-ink-2" title={k.topic.reason}>
          {AIMED[k.topic.targeted]}
        </span>
        {k.topic.page && (
          <span className="block max-w-[11.5rem] truncate text-[0.8267rem] text-ink-2" title={k.topic.page}>
            {fmt.path(k.topic.page)}
          </span>
        )}
      </span>
    </span>
  );
}
