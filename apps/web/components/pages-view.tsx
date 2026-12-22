"use client";

import Link from "next/link";
import { fmt, useApi, type PageSummary, type Paged, type Project } from "@/lib/api";
import { listQuery } from "./topics-view";
import { Empty, ExternalUrl, Notice, Pager, Plate, SearchBox, Select, TableSkeleton, Tabs, useUrlState } from "./ui";

const FLAG: Record<string, string> = { orphan: "No links in", thin: "Thin", "off-map": "Off the map", deep: "Too deep" };
const EXPLAIN: Record<string, string> = {
  orphan: "No other crawled page links to these. Add at least one link from a related page.",
  thin: "Fewer than 250 words of main content.",
  "off-map": "These do not fit any topic on the map. Improve, move or remove them if they pull the site off its subject.",
  deep: "More than three clicks from the home page.",
  utility: "Contact, legal, tag and similar pages. They are left out of the suggestions.",
};

export function PagesView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const tab = get("tab") || "all";
  const { data, error } = useApi<Paged<PageSummary>>(`/projects/${project.id}/pages?${listQuery(get, ["tab", "q", "sort", "page"])}`);
  const t = data?.tabs;
  return (
    <div className="space-y-4">
      <p className="text-ink-2">{EXPLAIN[tab] ?? (t ? `${t.all} pages crawled, ${t.utility} of them utility pages` : "Loading pages")}</p>
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Pages">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs
            label="Page issues"
            value={tab}
            onChange={(k) => set({ tab: k === "all" ? null : k, page: null })}
            tabs={[
              { key: "all", label: "All", count: t?.all },
              { key: "orphan", label: "No links in", count: t?.orphan },
              { key: "off-map", label: "Off the map", count: t?.["off-map"] },
              { key: "thin", label: "Thin", count: t?.thin },
              { key: "deep", label: "Too deep", count: t?.deep },
              { key: "utility", label: "Utility", count: t?.utility },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2 border-b border-line px-[1.15rem] py-3">
          <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search pages" />
          <Select
            label="Sort by"
            value={get("sort") || "pagerank"}
            onChange={(v) => set({ sort: v === "pagerank" ? null : v, page: null })}
            options={[
              { value: "pagerank", label: "Strongest first" },
              { value: "inlinks", label: "Fewest links in" },
              { value: "words", label: "Shortest first" },
              { value: "url", label: "By address" },
            ]}
          />
        </div>
        {!data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          <Empty title={get("q") ? `No page matches “${get("q")}”` : "No pages with this issue"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[900px]">
              <thead>
                <tr>
                  <th>Page</th>
                  <th>Topic</th>
                  <th className="num">Words</th>
                  <th className="num">Clicks from home</th>
                  <th className="num">Links in</th>
                  <th className="num">Links out</th>
                  <th>Issues</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.url}>
                    <td className="max-w-[380px]">
                      <span className="block font-semibold leading-snug">{p.title || "Untitled page"}</span>
                      <ExternalUrl url={p.url} />
                    </td>
                    <td className="max-w-[240px]">
                      {p.nodeId ? (
                        <button className="flex gap-2 text-left hover:underline" onClick={() => set({ node: p.nodeId })}>
                          <Plate code={p.nodeCode} /> {p.nodeTitle}
                        </button>
                      ) : (
                        <span className="text-ink-2">None</span>
                      )}
                    </td>
                    <td className="num">{fmt.num(p.wordCount)}</td>
                    <td className="num">{p.depth < 0 ? "–" : p.depth}</td>
                    <td className="num">
                      <Link className="hover:underline" href={`/project?id=${project.id}&view=links&page_url=${encodeURIComponent(p.url)}`} title="Suggested links for this page">
                        {fmt.num(p.inlinks)}
                      </Link>
                    </td>
                    <td className="num">{fmt.num(p.outlinks)}</td>
                    <td>
                      <span className="flex flex-wrap gap-1">
                        {p.flags.map((f) => (
                          <span key={f} className="chip chip-weak">
                            {FLAG[f] ?? f}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="pages" onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}
