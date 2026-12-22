"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { API, fmt, useApi } from "@/lib/api";
import { monitorHref, show, type PageDetail, type PageRow, type PageRows } from "@/lib/monitor";
import { listQuery } from "../topics-view";
import { Empty, ExternalUrl, Notice, Pager, TableSkeleton, useUrlState } from "../ui";
import { Block, CategoryChip, Change, Choice, CompareChoice, Detail, Facts, ListHead, SeverityChip, TaskChip } from "./bits";
import { SoloTrend } from "./chart";
import { FIELD } from "./technical";

const figure = (now: number | null, was: number | null) => ({ now, was, change: now !== null && was !== null ? now - was : null, pct: now !== null && was ? ((now - was) / was) * 100 : null, why: null });

export function PagePerformance({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const tab = get("tab") || "all";
  const sort = get("sort") || (tab === "losing" || tab === "shown" ? "loss" : tab === "issues" ? "issues" : "clicks");
  const { data, error } = useApi<PageRows>(`/monitor/projects/${id}/pages?${listQuery(get, ["tab", "q", "page", "compare", "from", "to"])}&sort=${sort}`);
  const t = data?.tabs;
  const off = data?.sources.filter((s) => s.state !== "ok") ?? [];
  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {off.length > 0 && (
        <Notice tone="warn">
          Some columns are empty: {off.map((s) => `${s.label} (${s.text.toLowerCase().replace(/\.$/, "")})`).join(", ")}.{" "}
          <Link href={monitorHref("settings", id)} className="font-semibold text-brand-deep hover:underline">
            Open the settings
          </Link>
        </Notice>
      )}
      <section className="panel overflow-hidden" aria-label="Pages">
        <ListHead
          label="Pages"
          first="all"
          tab={tab}
          search="Search pages"
          tabs={[
            { key: "all", label: "All", count: t?.all },
            { key: "losing", label: "Losing clicks", count: t?.losing },
            { key: "gaining", label: "Gaining clicks", count: t?.gaining },
            { key: "shown", label: "Shown less", count: t?.shown },
            { key: "ctr", label: "Few clicks for their position", count: t?.ctr },
            { key: "chance", label: "Opportunities", count: t?.chance },
            { key: "links", label: "Few links to them", count: t?.links },
            { key: "issues", label: "With problems", count: t?.issues },
          ]}
        >
          <CompareChoice value={data?.period?.kind ?? "28"} />
          <Choice label="Order" value={sort} onChange={(v) => set({ sort: v, page: null })} options={[["clicks", "Most clicks"], ["loss", "Biggest loss first"], ["impressions", "Shown most often"], ["position", "Best position"], ["issues", "Most problems"]]} />
          <a className="btn ml-auto" href={`${API}/monitor/export/pages?project=${id}`} download>
            <Download /> Export
          </a>
        </ListHead>
        {!data && !error ? (
          <TableSkeleton />
        ) : data?.items.length === 0 ? (
          <Empty title={t?.all ? "No page in this group" : "No pages yet"}>{t?.all ? "That is good news, or the filters are too narrow." : "They appear after the first site check or the first Search Console data."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[1020px]">
              <thead>
                <tr>
                  <th>Page</th>
                  <th className="num">Clicks</th>
                  <th className="num">Change</th>
                  <th className="num">Times shown</th>
                  <th className="num">Click rate</th>
                  <th className="num">Position</th>
                  <th className="num">Visits</th>
                  <th className="num">Problems</th>
                  <th className="w-[24%]">Why it needs a look</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((p) => (
                  <Row key={p.url} p={p} onOpen={() => set({ page_url: p.url }, { push: true })} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.period && <p className="border-t border-line px-[1.15rem] py-2 text-[0.8267rem] text-ink-2">{data.period.text}. Clicks, times shown and position come from Search Console, visits from Analytics, problems and links from the site check.</p>}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "page" : "pages"} onPage={(n) => set({ page: String(n) })} />}
      </section>
      {get("page_url") && <PagePanel id={id} url={get("page_url")} onClose={() => set({ page_url: null })} />}
    </div>
  );
}

function Row({ p, onOpen }: { p: PageRow; onOpen: () => void }) {
  return (
    <tr>
      <td className="max-w-[340px]">
        <button className="block text-left font-semibold leading-snug text-brand-deep hover:underline" onClick={onOpen}>
          {p.title || fmt.path(p.url)}
        </button>
        <span className="block truncate text-[0.8267rem] text-ink-2" title={p.url}>
          {fmt.path(p.url)}
        </span>
      </td>
      <td className="num font-semibold">{show.num(p.clicks)}</td>
      <td className="num">
        <Change figure={figure(p.clicks, p.clicksWas)} short />
      </td>
      <td className="num">{show.num(p.impressions)}</td>
      <td className="num">{show.pct(p.ctr)}</td>
      <td className="num">{show.pos(p.position)}</td>
      <td className="num">{show.num(p.sessions)}</td>
      <td className="num">{p.issues || <span className="text-ink-3">0</span>}</td>
      <td className="text-[0.8667rem] text-ink-2">
        {p.why.length ? (
          <ul className="space-y-0.5">
            {p.why.slice(0, 2).map((w) => (
              <li key={w} className="line-clamp-2">
                {w}
              </li>
            ))}
          </ul>
        ) : (
          "–"
        )}
      </td>
    </tr>
  );
}

function PagePanel({ id, url, onClose }: { id: string; url: string; onClose: () => void }) {
  const { data: d, error } = useApi<PageDetail>(`/monitor/projects/${id}/page?url=${encodeURIComponent(url)}`);
  const p = d?.page;
  const side = d && (
    <>
      {p ? (
        <Block title="On the page" aside={`Site check of ${show.date(p.lastSeen)}`}>
          <Facts
            rows={[
              ["Answer", p.status === 200 ? "Works (200)" : `Error (${p.status})`],
              ["Main heading", p.h1 || <span className="text-danger">Missing</span>],
              ["Description", p.meta || <span className="text-danger">Missing</span>],
              ["Words", show.num(p.words)],
              ["Links to it", `${p.contentInlinks} from page text, ${p.inlinks} in all`],
              ["Google may list it", p.noindex ? <span className="text-danger">No, it is set to noindex</span> : "Yes"],
              ["In the sitemap", p.inSitemap ? "Yes" : "No"],
              ["Main address", p.canonical ? fmt.path(p.canonical) : "Not stated"],
            ]}
          />
        </Block>
      ) : (
        <p className="text-ink-2">The last site check did not read this page.</p>
      )}
      {d.changes.length > 0 && (
        <Block title="What changed on it">
          <ul className="space-y-2 text-[0.9rem]">
            {d.changes.map((c, i) => (
              <li key={i}>
                <strong className="font-semibold">{FIELD[c.field] ?? c.field}</strong> <span className="text-ink-2">{show.date(c.at)}</span>
                <span className="block text-ink-2 [overflow-wrap:anywhere]">
                  {c.before || "Empty"} became <span className="text-ink">{c.after || "Empty"}</span>
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </>
  );
  return (
    <Detail back="All pages" label="Page" title={d ? d.title || fmt.path(url) : error ? "Page not found" : "Loading…"} sub={<ExternalUrl url={url} />} onClose={onClose} aside={side}>
      {error && <Notice tone="error">{error}</Notice>}
      {d && (
        <>
          {d.recs.length > 0 && (
            <Block title="What to do">
              <ul className="space-y-1">
                {d.recs.map((r) => (
                  <li key={r.id}>
                    <Link href={monitorHref("improvements", id, `&rec=${r.id}`)} className="flex flex-wrap items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-sunken">
                      <CategoryChip category={r.category} />
                      <span className="min-w-0 flex-1 basis-60 font-medium leading-snug [overflow-wrap:anywhere]">{r.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {d.tasks.length > 0 && (
            <Block title="Tasks">
              <ul className="space-y-1">
                {d.tasks.map((t) => (
                  <li key={t.id}>
                    <Link href={monitorHref("tasks", id, `&task=${t.id}`)} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-sunken">
                      <TaskChip status={t.status} />
                      <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Block>
          )}
          <Block title="Clicks" aside="Google Search Console, 90 days">
            {d.chart ? <SoloTrend dots={d.chart.points.map((x) => ({ date: x.date, value: x.clicks }))} unit="number" label="Clicks" /> : <p className="text-ink-2">Search Console has no days for this page.</p>}
          </Block>
          <Block title="Searches that show this page" aside="Last 28 days">
            {d.queries.length ? (
              <table className="w-full text-[0.9rem]">
                <thead>
                  <tr className="text-left text-[0.8rem] text-ink-2">
                    <th className="py-1 font-semibold">Search</th>
                    <th className="py-1 text-right font-semibold">Clicks</th>
                    <th className="py-1 text-right font-semibold">Shown</th>
                    <th className="py-1 text-right font-semibold">Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.queries.map((q) => (
                    <tr key={q.query}>
                      <td className="py-1.5 pr-3">{q.query}</td>
                      <td className="py-1.5 text-right tabular-nums">{show.num(q.clicks)}</td>
                      <td className="py-1.5 text-right tabular-nums">{show.num(q.impressions)}</td>
                      <td className="py-1.5 text-right tabular-nums">{q.position.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-ink-2">Google named no searches for this page.</p>
            )}
          </Block>
          {d.issues.length > 0 && (
            <Block title="Open problems">
              <ul className="space-y-2">
                {d.issues.map((i) => (
                  <li key={i.id} className="slab">
                    <span className="flex flex-wrap items-center gap-2">
                      <SeverityChip level={i.severity} /> <span className="font-semibold">{i.label}</span>
                    </span>
                    <span className="mt-1 block text-[0.9rem] text-ink-2">{i.fix}</span>
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </>
      )}
    </Detail>
  );
}
