"use client";

import { useState } from "react";
import { API, can, fmt, type AuditRun, type Project, type Ranks, type RivalsRun } from "@/lib/api";
import { useMe } from "./shell";
import { KeywordTable, RunButton, ToolPage, useRows, usePrices, useTool } from "./tool-kit";
import { Empty, Pager, Plate, SearchBox, Select, StatusChip, Tabs, useUrlState } from "./ui";

export function CompetitorsView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const tab = get("tab") === "audit" ? "audit" : "find";
  const [domain, setDomain] = useState("");
  return (
    <div className="space-y-4">
      <div className="border-b border-line-strong">
        <Tabs
          label="Competitors"
          value={tab}
          onChange={(k) => set({ tab: k === "find" ? null : k })}
          tabs={[
            { key: "find", label: "Who you compete with" },
            { key: "audit", label: "Audit one site" },
          ]}
        />
      </div>
      {tab === "find" ? (
        <Find
          project={project}
          onAudit={(d) => {
            setDomain(d);
            set({ tab: "audit" });
          }}
        />
      ) : (
        <Audit project={project} domain={domain} setDomain={setDomain} />
      )}
    </div>
  );
}

function Find({ project, onAudit }: { project: Project; onAudit: (domain: string) => void }) {
  const tool = useTool<RivalsRun>(project, "competitors");
  const edit = can(useMe(), "editor");
  const { prices, ready } = usePrices();
  const [q, setQ] = useState("");
  const run = tool.run;
  const [all, setAll] = useState("");
  const sites = run?.data.rows ?? [];
  const general = sites.filter((r) => r.general).length;
  const list = sites.filter((r) => (all || !r.general) && r.domain.includes(q.trim().toLowerCase()));
  const rows = useRows(list, `${q}|${all}|${run?.id}`);
  const top = Math.max(1, ...sites.map((r) => r.keywords));
  return (
    <ToolPage
      tool={tool}
      form={
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-[1.15rem]">
          <p className="max-w-[110ch]">Looks up the main keyword of every topic on your map and lists the sites that show up most often.</p>
          <RunButton busy={Boolean(tool.busy)} disabled={!ready} price={prices?.competitors ?? 0} onClick={() => tool.start({})}>
            {run ? "Search again" : "Find competitors"}
          </RunButton>
        </div>
      }
    >
      {run ? (
        <section className="panel overflow-hidden" aria-label="Competitors">
          <div className="panel-head">
            <h3 className="panel-title">{list.length} sites in your results</h3>
            <div className="flex flex-wrap gap-2 sm:flex-none sm:flex-nowrap">
              <SearchBox value={q} onChange={setQ} placeholder="Filter sites" />
              <Select
                label="Kind of site"
                value={all}
                onChange={setAll}
                options={[
                  { value: "", label: `Without directories and social (${sites.length - general})` },
                  { value: "all", label: `Every site (${sites.length})` },
                ]}
              />
            </div>
          </div>
          {rows.total === 0 ? (
            <Empty title="No site matches" />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl tbl-mid min-w-[720px]">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Shows up for</th>
                    <th className="num">Average position</th>
                    <th className="num">Visits from these, estimated</th>
                    <th>
                      <span className="sr-only">Audit</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.items.map((r) => (
                    <tr key={r.domain} data-selected={r.own}>
                      <td>
                        <a href={`https://${r.domain}`} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
                          {r.domain}
                        </a>
                        {r.own && <span className="chip chip-covered ml-2">Your site</span>}
                      </td>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-line wide:w-48" aria-hidden>
                            <span className="block h-full rounded-full bg-brand" style={{ width: `${(r.keywords / top) * 100}%` }} />
                          </span>
                          {r.keywords} of {run.data.asked} topics
                        </span>
                      </td>
                      <td className="num">{r.position === null ? "–" : r.position.toFixed(1)}</td>
                      <td className="num">{fmt.num(Math.round(r.traffic))}</td>
                      <td className="num">
                        {edit && !r.own && (
                          <button className="btn btn-sm" aria-label={`Audit ${r.domain}`} onClick={() => onAudit(r.domain)}>
                            Audit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.total > 0 && <Pager {...rows} noun="sites" />}
        </section>
      ) : (
        <div className="panel">
          <Empty title="Not looked up yet">Know a competitor already? Go straight to Audit one site.</Empty>
        </div>
      )}
    </ToolPage>
  );
}

function Audit({ project, domain, setDomain }: { project: Project; domain: string; setDomain: (d: string) => void }) {
  const tool = useTool<AuditRun>(project, "audit", "audit");
  const { prices, ready } = usePrices();
  const run = tool.run;
  const empty = domain.trim().length < 4;
  return (
    <ToolPage
      tool={tool}
      form={
        <form
          className="panel p-[1.15rem]"
          onSubmit={(e) => {
            e.preventDefault();
            void tool.start({ q: domain }, "free");
          }}
        >
          <label className="label" htmlFor="rival">
            Competitor’s website
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="rival" className="field !w-auto min-w-[14rem] flex-1" inputMode="url" autoComplete="off" spellCheck={false} placeholder="competitor.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
            <RunButton busy={tool.busy === "free"} disabled={empty || Boolean(tool.busy)} price={null} primary={false}>
              Compare pages
            </RunButton>
            <RunButton busy={tool.busy === "paid"} disabled={!ready || empty || Boolean(tool.busy)} price={prices ? (project.mode === "existing" ? prices.audit : prices.auditNew) : 0} onClick={() => tool.start({ q: domain, paid: true }, "paid")}>
              Full audit
            </RunButton>
          </div>
          <p className="hint">Compare pages reads their home page and sitemap. The full audit adds rankings, estimated visits and {project.mode === "existing" ? "keywords they rank for and you do not" : "the keywords they rank for"}.</p>
        </form>
      }
    >
      {run ? (
        <Result key={run.id} project={project} id={run.id} a={run.data} />
      ) : (
        <div className="panel">
          <Empty title="No audit yet">Enter a competitor to see which of your topics they already have a page for.</Empty>
        </div>
      )}
    </ToolPage>
  );
}

function Result({ project, id, a }: { project: Project; id: string; a: AuditRun }) {
  const { set } = useUrlState();
  const rows = useRows(a.topics, id);
  const gaps = a.topics.filter((t) => t.status === "gap").length;
  const ranks: [string, keyof Ranks][] = [
    ["Keywords they rank for", "keywords"],
    ["Visits a month, estimated", "traffic"],
    ["In the top 3", "top3"],
    ["In the top 10", "top10"],
    ["In the top 20", "top20"],
  ];
  return (
    <>
      <div className={`grid gap-4 *:min-w-0 ${a.ranks ? "lg:grid-cols-2" : ""}`}>
        {a.ranks && <section className="panel overflow-hidden">
          <div className="panel-head">
            <h3 className="panel-title">{a.ranks?.own ? "You and them" : a.domain}</h3>
          </div>
          <table className="tbl tbl-mid">
            <thead>
              <tr>
                <th>
                  <span className="sr-only">Measure</span>
                </th>
                {(a.ranks?.own || a.ownPages !== null) && <th className="num">Your site</th>}
                <th className="num normal-case">{a.domain}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Pages</td>
                {(a.ranks?.own || a.ownPages !== null) && <td className="num">{fmt.num(a.ownPages)}</td>}
                <td className="num">{a.urls ? fmt.num(a.urls) : "No sitemap"}</td>
              </tr>
              {a.ranks &&
                ranks.map(([label, k]) => {
                  const mine = a.ranks!.own?.[k];
                  const theirs = a.ranks!.rival[k];
                  return (
                    <tr key={k}>
                      <td>{k === "keywords" ? "Keywords in Google" : label}</td>
                      {(a.ranks!.own || a.ownPages !== null) && <td className={`num ${mine !== undefined && mine > theirs ? "font-bold" : ""}`}>{fmt.num(mine)}</td>}
                      <td className={`num ${mine === undefined || theirs > mine ? "font-bold" : ""}`}>{fmt.num(theirs)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </section>}
        <section className="panel p-[1.15rem]">
          <h3 className="panel-title">Their site</h3>
          {a.home ? (
            <dl className={`mt-2 gap-x-8 gap-y-2.5 ${a.ranks ? "grid" : "grid md:grid-cols-2 wide:grid-cols-3"}`}>
              {(
                [
                  ["Home page title", a.home.title],
                  ["Meta description", a.home.metaDescription],
                  ["Structured data", a.home.schema.join(", ")],
                  ["Home page", `${fmt.num(a.home.words)} words, answered in ${fmt.secs(a.home.ms)}`],
                  ["Pages in the sitemap", a.urls ? `${fmt.num(a.urls)}${a.ownPages === null ? "" : `, you have ${fmt.num(a.ownPages)}`}` : "No sitemap"],
                  ["Biggest sections", a.sections.map((s) => `${s.name} (${s.pages})`).join(", ")],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[0.8667rem] text-ink-2">{k}</dt>
                  <dd className="[overflow-wrap:anywhere]">{v || "None"}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 text-ink-2">Their site did not let us read it, so only the ranking data is shown.</p>
          )}
        </section>
      </div>
      <section className="panel overflow-hidden" aria-label="Shared topics">
        <div className="panel-head">
          <h3 className="panel-title">Topics from your map they have a page for</h3>
          <span className="text-[0.8667rem] text-ink-2">{gaps} {gaps === 1 ? "is a gap" : "are gaps"} on your site</span>
        </div>
        {rows.total === 0 ? (
          <p className="px-[1.15rem] py-4 text-ink-2">{a.urls ? "None of their page addresses match a topic on your map." : "Without a sitemap there are no page addresses to compare."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[640px]">
              <thead>
                <tr>
                  <th>Your topic</th>
                  <th>You</th>
                  <th className="num">Searches a month</th>
                  <th>Their page</th>
                </tr>
              </thead>
              <tbody>
                {rows.items.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <button className="flex items-center gap-2 text-left font-semibold text-brand-deep hover:underline" onClick={() => set({ node: t.id, panel: "improve" })}>
                        <Plate code={t.code} /> {t.title}
                      </button>
                    </td>
                    <td>
                      <StatusChip status={t.status} />
                    </td>
                    <td className="num">{fmt.num(t.volume)}</td>
                    <td>
                      <a href={t.theirs} target="_blank" rel="noreferrer" className="url hover:underline">
                        {fmt.path(t.theirs)}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.total > 0 && <Pager {...rows} noun="topics" />}
      </section>
      {a.keywords.length > 0 && <KeywordTable keywords={a.keywords} theirs={a.domain} title={project.mode === "existing" ? "They rank, you do not" : "Keywords they rank for"} exportHref={`${API}/projects/${project.id}/runs/${id}/export`} />}
    </>
  );
}
