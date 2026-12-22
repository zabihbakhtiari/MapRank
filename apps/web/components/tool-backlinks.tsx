"use client";

import { useState } from "react";
import { API, fmt, type BacklinksRun, type LinkCheckRun, type Project } from "@/lib/api";
import { RunButton, ToolPage, useRows, usePrices, useTool } from "./tool-kit";
import { Empty, Pager, SearchBox, Select, Tabs, useUrlState } from "./ui";

const hostOf = (project: Project) => (project.mode === "existing" ? new URL(project.domain).host.replace(/^www\./, "") : "");

export function BacklinksView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const tab = get("tab") === "check" ? "check" : "find";
  return (
    <div className="space-y-4">
      <div className="border-b border-line-strong">
        <Tabs
          label="Backlinks"
          value={tab}
          onChange={(k) => set({ tab: k === "find" ? null : k })}
          tabs={[
            { key: "find", label: "Who links to a site" },
            { key: "check", label: "Check links you know" },
          ]}
        />
      </div>
      {tab === "find" ? <Find project={project} /> : <Known project={project} />}
    </div>
  );
}

function Find({ project }: { project: Project }) {
  const tool = useTool<BacklinksRun>(project, "backlinks");
  const { prices, ready } = usePrices();
  const [domain, setDomain] = useState(hostOf(project));
  const run = tool.run;
  return (
    <ToolPage
      tool={tool}
      form={
        <form
          className="panel p-[1.15rem]"
          onSubmit={(e) => {
            e.preventDefault();
            void tool.start({ q: domain });
          }}
        >
          <label className="label" htmlFor="bl-domain">
            Website, yours or a competitor’s
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="bl-domain" className="field !w-auto min-w-[14rem] flex-1" inputMode="url" autoComplete="off" spellCheck={false} placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
            <RunButton busy={Boolean(tool.busy)} disabled={!ready || domain.trim().length < 4} price={prices?.backlinks ?? 0}>
              Check backlinks
            </RunButton>
          </div>
          <p className="hint">Lists the 100 strongest linking sites and the best link from each of up to 200 sites.</p>
        </form>
      }
    >
      {run ? (
        <Result key={run.id} project={project} id={run.id} d={run.data} />
      ) : (
        <div className="panel">
          <Empty title="No backlink check yet">The free check in the next tab needs no credit.</Empty>
        </div>
      )}
    </ToolPage>
  );
}

function Result({ project, id, d }: { project: Project; id: string; d: BacklinksRun }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const s = d.summary;
  const links = d.links.filter((l) => (!kind || (kind === "broken" ? l.broken : (kind === "follow") === l.follow)) && `${l.from} ${l.title} ${l.anchor} ${l.to}`.toLowerCase().includes(q.trim().toLowerCase()));
  const rows = useRows(links, `${q}|${kind}`);
  const sites = useRows(d.domains, id);
  const facts: [string, string, string][] = [
    ["Linking sites", fmt.num(s.domains), `${fmt.num(s.domains - s.nofollowDomains)} pass strength on`],
    ["Backlinks", fmt.num(s.backlinks), "all pages together"],
    ["Strength", `${s.rank}`, "out of 1,000"],
    ["Broken", fmt.num(s.broken), "links to pages that are gone"],
    ["Spam score", s.spam === null ? "–" : `${s.spam}`, "out of 100, lower is better"],
  ];
  return (
    <>
      <dl className="panel grid grid-cols-2 gap-px overflow-hidden bg-line lg:grid-cols-5" aria-label={`Backlinks of ${d.domain}`}>
        {facts.map(([k, v, note]) => (
          <div key={k} className="bg-surface p-[1.15rem] last:odd:col-span-2 lg:last:odd:col-span-1">
            <dt className="text-[0.8667rem] font-medium text-ink-2">{k}</dt>
            <dd className="mt-1.5 font-display text-[1.7rem] font-bold leading-none tracking-tight">{v}</dd>
            <dd className="mt-1.5 text-[0.8667rem] text-ink-2">{note}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 *:min-w-0 wide:grid-cols-[minmax(0,1fr)_30rem]">
        <section className="panel overflow-hidden" aria-label="Links">
          <div className="panel-head">
            <h3 className="panel-title">Best link from each site</h3>
            <a className="btn btn-sm" href={`${API}/projects/${project.id}/runs/${id}/export`} download>
              Export CSV
            </a>
          </div>
          <div className="flex flex-wrap gap-2 border-b border-line px-[1.15rem] py-3">
            <SearchBox value={q} onChange={setQ} placeholder="Filter by page or anchor" />
            <Select
              label="Kind of link"
              value={kind}
              onChange={setKind}
              options={[
                { value: "", label: "Every link" },
                { value: "follow", label: "Follow" },
                { value: "nofollow", label: "Nofollow" },
                { value: "broken", label: "Broken" },
              ]}
            />
          </div>
          {rows.total === 0 ? (
            <Empty title={d.links.length ? "No link matches" : "No links found"} />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl min-w-[760px]">
                <thead>
                  <tr>
                    <th className="w-[38%]">From</th>
                    <th>Anchor and target</th>
                    <th>Kind</th>
                    <th className="num">Site strength</th>
                    <th className="num">First seen</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.items.map((l) => (
                    <tr key={l.from + l.to}>
                      <td>
                        <a href={l.from} target="_blank" rel="noreferrer nofollow" className="font-semibold hover:underline">
                          {l.domain}
                        </a>
                        <span className="line-clamp-2 text-[0.8667rem] text-ink-2">{l.title || l.from}</span>
                      </td>
                      <td>
                        {l.anchor || <span className="text-ink-2">No text, probably an image</span>}
                        <span className="url block">{fmt.path(l.to)}</span>
                      </td>
                      <td>
                        <span className={`chip ${l.broken ? "chip-gap" : l.follow ? "chip-covered" : ""}`}>{l.broken ? "Broken" : l.follow ? "Follow" : "Nofollow"}</span>
                      </td>
                      <td className="num">{l.rank}</td>
                      <td className="num text-ink-2">{l.firstSeen}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.total > 0 && <Pager {...rows} noun="links" />}
        </section>
        <section className="panel overflow-hidden" aria-label="Strongest sites">
          <div className="panel-head">
            <h3 className="panel-title">Strongest linking sites</h3>
          </div>
          <table className="tbl tbl-mid">
            <thead>
              <tr>
                <th>Site</th>
                <th className="num">Links</th>
                <th className="num">Strength</th>
                <th className="num">Spam</th>
              </tr>
            </thead>
            <tbody>
              {sites.items.map((r) => (
                <tr key={r.domain}>
                  <td className="[overflow-wrap:anywhere]">{r.domain}</td>
                  <td className="num">{fmt.num(r.backlinks)}</td>
                  <td className="num">{r.rank}</td>
                  <td className="num">{r.spam ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {sites.total > 0 && <Pager {...sites} noun="sites" />}
        </section>
      </div>
    </>
  );
}

function Known({ project }: { project: Project }) {
  const tool = useTool<LinkCheckRun>(project, "linkcheck", "check");
  const own = hostOf(project);
  const [domain, setDomain] = useState(own);
  const [urls, setUrls] = useState("");
  const run = tool.run;
  const rows = useRows(run?.data.rows ?? [], run?.id ?? "");
  return (
    <ToolPage
      tool={tool}
      form={
        <form
          className="panel space-y-3 p-[1.15rem]"
          onSubmit={(e) => {
            e.preventDefault();
            void tool.start({ q: domain, urls });
          }}
        >
          <div>
            <label className="label" htmlFor="lc-urls">
              Pages that should link to {own || "the site"}
            </label>
            <textarea id="lc-urls" className="field" rows={4} spellCheck={false} placeholder={"directory.com/your-listing\nblog.com/article"} value={urls} onChange={(e) => setUrls(e.target.value)} />
            <p className="hint">One address on each line, up to 50. Each page is opened to see whether the link is still there.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {!own && (
              <div className="min-w-[14rem] flex-1">
                <label className="label" htmlFor="lc-domain">
                  Site they should link to
                </label>
                <input id="lc-domain" className="field" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" />
              </div>
            )}
            <RunButton busy={Boolean(tool.busy)} disabled={!urls.trim() || !domain.trim()} price={null}>
              Check links
            </RunButton>
          </div>
        </form>
      }
    >
      {run && (
        <section className="panel overflow-hidden" aria-label="Checked pages">
          <div className="panel-head">
            <h3 className="panel-title">{run.summary}</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[640px]">
              <thead>
                <tr>
                  <th className="w-[45%]">Page</th>
                  <th>Result</th>
                  <th>Link</th>
                </tr>
              </thead>
              <tbody>
                {rows.items.map((r) => (
                  <tr key={r.url}>
                    <td>
                      <a href={r.url} target="_blank" rel="noreferrer nofollow" className="url hover:underline">
                        {r.url}
                      </a>
                    </td>
                    <td>
                      <span className={`chip ${r.links.length ? "chip-covered" : "chip-gap"}`}>{r.links.length ? "Link found" : r.status === null ? "Did not open" : r.status >= 400 ? `Error ${r.status}` : "No link"}</span>
                    </td>
                    <td>
                      {r.links.slice(0, 3).map((l, i) => (
                        <span key={i} className="block">
                          {l.anchor} <span className="url">{fmt.path(l.to)}</span>
                          {/nofollow|ugc|sponsored/.test(l.rel) && <span className="chip ml-2">{l.rel.match(/nofollow|ugc|sponsored/)![0]}</span>}
                        </span>
                      ))}
                      {r.links.length > 3 && <span className="text-[0.8667rem] text-ink-2">and {r.links.length - 3} more</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...rows} noun="pages" />
        </section>
      )}
    </ToolPage>
  );
}
