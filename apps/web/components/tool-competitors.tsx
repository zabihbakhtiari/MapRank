"use client";

import { Archive, Check, RotateCcw, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { API, can, fmt, invalidate, post, topicHref, useApi, type AuditRun, type ItemState, type Project, type Ranks, type RivalList } from "@/lib/api";
import { useMe } from "./shell";
import { KeywordTable, RunButton, ToolPage, useRows, usePrices, useTool } from "./tool-kit";
import { listQuery, type Flash } from "./topics-view";
import { Empty, Notice, Pager, Plate, SearchBox, SelectAll, StatusChip, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";

export function CompetitorsView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const part = get("part") === "audit" ? "audit" : "list";
  return (
    <div className="space-y-4">
      <div className="border-b border-line-strong">
        <Tabs
          label="Competitors"
          value={part}
          onChange={(k) => set({ part: k === "list" ? null : k, tab: null, q: null, page: null })}
          tabs={[
            { key: "list", label: "Who you compete with" },
            { key: "audit", label: "Audit one site" },
          ]}
        />
      </div>
      {part === "list" ? <Rivals project={project} /> : <Audit key={get("site")} project={project} start={get("site")} />}
    </div>
  );
}

const KIND_CHIP: Record<string, string> = { direct: "chip-covered", search: "chip-info" };
function Rivals({ project }: { project: Project }) {
  const edit = can(useMe(), "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<RivalList>(`/projects/${project.id}/rivals?${listQuery(get, ["tab", "q", "page"])}`);
  const { ready } = usePrices();
  const [count, setCount] = useState("");
  const [domain, setDomain] = useState("");
  const [replaces, setReplaces] = useState("");
  const [busy, setBusy] = useState("");
  const [flash, setFlash] = useState<Flash>(null);
  const [sure, setSure] = useState(0);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((r) => r.id));
  const want = Number(count || data?.limit || data?.levels.standard || 10);
  const top = Math.max(1, ...items.map((r) => r.keywords));

  async function find() {
    setBusy("find");
    try {
      const r = await post<{ found: number; note: string | null }>(`/projects/${project.id}/rivals/find`, { count: want });
      setFlash({ text: r.note ?? `Found ${r.found} sites.`, ok: true });
      invalidate(`/projects/${project.id}`);
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    invalidate("/health");
    setBusy("");
  }
  async function add() {
    setBusy("add");
    try {
      const r = await post<{ domain: string; known: boolean }>(`/projects/${project.id}/rivals`, { domain, replaces: replaces || undefined });
      setFlash({ text: r.known ? `${r.domain} was already on the list. It is marked as accepted now.` : `${r.domain} added${replaces ? ` in place of ${replaces}` : ""}.`, ok: true });
      setDomain("");
      setReplaces("");
      invalidate(`/projects/${project.id}`);
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    setBusy("");
  }
  async function mark(state: ItemState, said: string) {
    const ids = [...sel.selected];
    setBusy("mark");
    try {
      await post(`/projects/${project.id}/state`, { kind: "rival", ids, state });
      setFlash({ text: `${ids.length} ${ids.length === 1 ? "site" : "sites"} ${said}.`, ok: true });
      sel.clear();
      invalidate(`/projects/${project.id}`);
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    setSure(0);
    setBusy("");
  }
  const t = data?.tabs;
  return (
    <div className="space-y-4">
      {edit && (
        <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
          <form
            className="panel p-[1.15rem]"
            onSubmit={(e) => {
              e.preventDefault();
              void find();
            }}
          >
            <label className="label" htmlFor="rv-count">
              Find competitors
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {Object.values(data?.levels ?? { a: 5, b: 10, c: 20 }).map((n) => (
                <button key={n} type="button" aria-pressed={want === n} onClick={() => setCount(String(n))} className={`h-9 rounded-lg border px-2.5 text-[0.9rem] font-semibold tabular-nums ${want === n ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong hover:border-ink-3"}`}>
                  {n}
                </button>
              ))}
              <input id="rv-count" type="number" min={5} max={data?.max ?? 400} className="field !h-9 !w-20" value={count} placeholder={String(want)} onChange={(e) => setCount(e.target.value)} />
              <RunButton busy={busy === "find"} disabled={!ready || Boolean(busy)} price={0.012 + (want + 1) * 0.00012}>
                {data?.tabs.all ? "Search again" : "Find them"}
              </RunButton>
            </div>
            <p className="hint">Looks up the main keywords on your map and lists the sites that show up most. You get the sites that really exist, even if that is fewer than you ask for.</p>
          </form>
          <form
            className="panel p-[1.15rem]"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <label className="label" htmlFor="rv-domain">
              Add one you know
            </label>
            <div className="flex flex-wrap gap-2">
              <input id="rv-domain" className="field !w-auto min-w-[11rem] flex-1" inputMode="url" autoComplete="off" spellCheck={false} placeholder="competitor.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
              <select className="field !w-auto max-w-[14rem] pr-8" aria-label="Put it in the place of another site" value={replaces} onChange={(e) => setReplaces(e.target.value)}>
                <option value="">Add to the list</option>
                {items.map((r) => (
                  <option key={r.id} value={r.domain}>
                    Instead of {r.domain}
                  </option>
                ))}
              </select>
              <RunButton busy={busy === "add"} disabled={domain.trim().length < 4 || Boolean(busy)} price={null} primary={false}>
                Add site
              </RunButton>
            </div>
            <p className="hint">Only its public home page is opened, to see what it offers.</p>
          </form>
        </div>
      )}
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Competitors">
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
          <Tabs
            label="Kind of competitor"
            value={get("tab") || "all"}
            onChange={(k) => set({ tab: k === "all" ? null : k, page: null })}
            tabs={[
              { key: "all", label: "All", count: t?.all },
              { key: "direct", label: "Same business", count: t?.direct },
              { key: "search", label: "Search only", count: t?.search },
              { key: "other", label: "Directories and others", count: t?.other },
              { key: "excluded", label: "Left out", count: t?.excluded },
            ]}
          />
          <div className="w-full py-2 sm:w-64">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search sites or services" />
          </div>
        </div>
        {edit && sel.selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-wash px-[1.15rem] py-2.5" role="region" aria-label="Bulk actions">
            <span className="mr-1 font-semibold">{sel.selected.size} selected</span>
            {sure === sel.selected.size ? (
              <>
                Delete {sure} {sure === 1 ? "site" : "sites"} from the list?
                <button className="btn btn-sm btn-danger" disabled={Boolean(busy)} onClick={() => mark("deleted", "deleted")}>
                  <Trash2 /> Yes, delete
                </button>
                <button className="btn btn-sm" onClick={() => setSure(0)}>
                  Keep
                </button>
              </>
            ) : (
              <>
                <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => mark("done", "accepted")}>
                  <Check /> Accept
                </button>
                <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => mark("starred", "put first")}>
                  <Star /> Put first
                </button>
                <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => mark("dismissed", "left out")}>
                  <Archive /> Leave out
                </button>
                <button className="btn btn-sm" disabled={Boolean(busy)} onClick={() => mark("open", "back to normal")}>
                  <RotateCcw /> Restore
                </button>
                <button className="btn btn-sm btn-danger" disabled={Boolean(busy)} onClick={() => setSure(sel.selected.size)}>
                  <Trash2 /> Delete
                </button>
              </>
            )}
          </div>
        )}
        {!data ? (
          !error && <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <Empty title={get("q") ? "No site matches" : t?.all ? "Nothing in this tab" : "No competitors yet"}>{!get("q") && !t?.all && "Find them through your keywords, or add one you know."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[980px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all sites on this page" />
                    </th>
                  )}
                  <th>Site</th>
                  <th className="w-[34%]">What it is</th>
                  <th>Shared searches</th>
                  <th className="num">Average position</th>
                  <th className="num">Visits, estimated</th>
                  <th className="num">Searches you miss</th>
                  <th>
                    <span className="sr-only">Audit</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} data-selected={sel.selected.has(r.id)}>
                    {edit && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(r.id)} onChange={() => sel.toggle(r.id)} aria-label={`Select ${r.domain}`} />
                      </td>
                    )}
                    <td>
                      <span className="flex items-center gap-1.5">
                        {r.state === "starred" && <Star className="size-4 flex-none fill-[var(--weak)] text-weak" aria-label="Put first" />}
                        <a href={`https://${r.domain}`} target="_blank" rel="noreferrer" className="font-semibold hover:underline">
                          {r.domain}
                        </a>
                      </span>
                      <span className="block text-[0.8267rem] text-ink-2">
                        {r.from === "you" ? "Added by hand" : `Found ${fmt.ago(r.found)}`}
                        {r.state === "done" && ", accepted"}
                      </span>
                    </td>
                    <td>
                      <span className={`chip ${KIND_CHIP[r.kind] ?? ""}`}>{r.label}</span>
                      <span className="mt-1 block text-[0.8933rem] text-ink-2">{r.why}</span>
                      {r.seen && r.seen.services.length > 0 && <span className="mt-0.5 block text-[0.8667rem] text-ink-2">Menu: {r.seen.services.slice(0, 5).join(", ")}</span>}
                    </td>
                    <td>
                      <span className="flex items-center gap-2.5">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-line" aria-hidden>
                          <span className="block h-full rounded-full bg-brand" style={{ width: `${(r.keywords / top) * 100}%` }} />
                        </span>
                        {r.keywords || "–"}
                      </span>
                      {r.seen?.pages ? <span className="block text-[0.8267rem] text-ink-2">{fmt.num(r.seen.pages)} pages in its sitemap</span> : null}
                    </td>
                    <td className="num">{r.position === null ? "–" : r.position.toFixed(1)}</td>
                    <td className="num">{r.keywords ? fmt.num(Math.round(r.traffic)) : "–"}</td>
                    <td className="num">
                      {r.gap ? (
                        <Link href={`/project?id=${project.id}&view=keywords&tab=all&kind=rival`} className="font-semibold text-brand-deep hover:underline">
                          {r.gap}
                        </Link>
                      ) : (
                        "–"
                      )}
                    </td>
                    <td className="num">
                      <Link className="btn btn-sm" aria-label={`Audit ${r.domain}`} href={`/project?id=${project.id}&view=competitors&part=audit&site=${r.domain}`}>
                        Audit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "site" : "sites"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      <p className="text-[0.8667rem] text-ink-2">Visits are an estimate by DataForSEO for the searches you share, not a measured number.</p>
    </div>
  );
}

function Audit({ project, start }: { project: Project; start: string }) {
  const [domain, setDomain] = useState(start);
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
                      <Link className="flex items-center gap-2 font-semibold text-brand-deep hover:underline" href={topicHref(project.id, t.id)}>
                        <Plate code={t.code} /> {t.title}
                      </Link>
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
