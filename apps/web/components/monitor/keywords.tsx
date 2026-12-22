"use client";

import { Download, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { API, api, can, fmt, post, useApi, type Paged } from "@/lib/api";
import { EVERY, monitorHref, show, type Every, type KeywordDetail, type KeywordIdea, type KeywordRow, type KeywordRows, type Period, type QueryRow } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { ArchiveBar, Empty, ExternalUrl, IntentBadge, Notice, Pager, SelectAll, TableSkeleton, useSelection, useUrlState } from "../ui";
import { Block, Choice, CompareChoice, Detail, Facts, ListHead, Move, refresh } from "./bits";
import { SoloTrend } from "./chart";

const FLAGS: Record<string, string> = { "wrong-page": "Another page ranks", shared: "Pages compete", "no-page": "No page set", top10: "New in top 10", top20: "New in top 20" };
const place = (k: KeywordRow) => (k.position !== null ? String(k.position) : k.checked ? `Not in top ${k.depth}` : "Not checked");

export function Keywords({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const searches = get("list") === "searches";
  return (
    <div className="space-y-4">
      <div className="flex w-fit rounded-[10px] bg-[oklch(0.927_0.006_165)] p-1" role="group" aria-label="Which list">
        {(
          [
            [false, "Tracked keywords"],
            [true, "Searches from Google"],
          ] as const
        ).map(([on, label]) => (
          <button key={label} aria-pressed={searches === on} className={`h-8 rounded-[7px] px-3 text-[0.9rem] font-semibold ${searches === on ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2 hover:text-ink"}`} onClick={() => set({ list: on ? "searches" : null, tab: null, q: null, page: null, sort: null, kw: null })}>
            {label}
          </button>
        ))}
      </div>
      {searches ? <Searches id={id} /> : <Tracked id={id} />}
    </div>
  );
}

function Tracked({ id }: { id: string }) {
  const me = useMe();
  const edit = can(me, "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<KeywordRows>(`/monitor/projects/${id}/keywords?${listQuery(get, ["tab", "market", "group", "url", "pos", "q", "sort", "page"])}`);
  const [flash, setFlash] = useState<Flash>(null);
  const [adding, setAdding] = useState(false);
  const [ask, setAsk] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((k) => String(k.id)));
  const pick = (key: string) => (v: string) => set({ [key]: v || null, page: null });
  const c = data?.checks;
  const running = c?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [running]);
  const s = data?.summary;
  const t = data?.tabs;
  const first = Boolean(s && !s.tracked && !t?.archived);

  async function check() {
    setAsk(false);
    try {
      await post(`/monitor/projects/${id}/run`, { kinds: ["ranks"] });
      setFlash({ text: "Checking the positions. This takes a few minutes, and the list updates by itself.", ok: true });
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  async function group(name: string) {
    setNaming(null);
    try {
      await post(`/monitor/projects/${id}/keywords/bulk`, { ids: [...sel.selected], action: "group", group: name });
      sel.clear();
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }

  return (
    <>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <dl className="panel grid grid-cols-2 gap-px overflow-hidden bg-line sm:grid-cols-3 xl:grid-cols-6">
        {(
          [
            ["Tracked", s?.tracked],
            ["In the top 3", s?.checked ? s.inTop3 : null],
            ["In the top 10", s?.checked ? s.inTop10 : null],
            ["Went up", s?.checked ? s.up : null],
            ["Went down", s?.checked ? s.down : null],
            ["No page set", s?.noPage],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="bg-surface px-[1.15rem] py-3.5">
            <dt className="text-[0.8667rem] font-medium text-ink-2">{k}</dt>
            <dd className="mt-1 font-display text-[1.5rem] font-bold leading-none">{data ? show.num(v) : "…"}</dd>
          </div>
        ))}
      </dl>
      {c && (
        <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 px-[1.15rem] py-3 text-[0.9333rem]">
          <p className="min-w-0 flex-1 basis-72">
            {c.every === "off" ? "Position checks are off." : `Positions are checked ${EVERY[c.every as Every].toLowerCase()} with ${c.provider}, the first ${c.depth} results on a ${c.device === "mobile" ? "phone" : "computer"}.`}{" "}
            <span className="text-ink-2">
              {c.limit > 0 ? `${fmt.price(c.spent)} of ${fmt.money(c.limit)} used this month.` : "The monthly limit is $0, so nothing is bought."} {s?.last && `Last check ${show.day(s.last, true)}.`}
            </span>
          </p>
          <a className="btn" href={`${API}/monitor/export/keywords?project=${id}`} download>
            <Download /> Export
          </a>
          {edit && c.every !== "off" && c.limit > 0 && Boolean(s?.tracked) && (
            <button className="btn" disabled={running} onClick={() => setAsk(true)}>
              <Play /> {running ? "Checking" : "Check now"}
            </button>
          )}
          {edit && (
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus /> Add keywords
            </button>
          )}
          {ask && (
            <div className="flex w-full flex-wrap items-center gap-3 border-t border-line pt-3">
              <p className="flex-1">
                This buys {s?.tracked} position checks for about <strong>{fmt.price(c.price)}</strong> from your {c.provider} balance.
              </p>
              <button className="btn btn-primary btn-sm" onClick={check}>
                Buy and check
              </button>
              <button className="btn btn-sm" onClick={() => setAsk(false)}>
                Cancel
              </button>
            </div>
          )}
          {can(me, "admin") && (c.every === "off" || !c.limit) && (
            <Link className="btn" href={monitorHref("settings", id)}>
              Turn on position checks
            </Link>
          )}
        </div>
      )}
      <section className="panel overflow-hidden" aria-label="Tracked keywords">
        <ListHead
          label="Keywords"
          first="all"
          tab={get("tab") || "all"}
          search="Search keywords"
          tabs={[
            { key: "all", label: "All", count: t?.all },
            { key: "up", label: "Up", count: t?.up },
            { key: "down", label: "Down", count: t?.down },
            { key: "drops", label: "Big falls", count: t?.drops },
            { key: "top10", label: "New in top 10", count: t?.top10 },
            { key: "top20", label: "New in top 20", count: t?.top20 },
            { key: "chance", label: "Positions 8 to 20", count: t?.chance },
            { key: "shared", label: "Pages compete", count: t?.shared },
            { key: "nopage", label: "No page set", count: t?.nopage },
            { key: "archived", label: "Archived", count: t?.archived },
          ]}
        >
          <Choice label="Order" value={get("sort")} onChange={pick("sort")} options={[["", "Biggest change first"], ["position", "Best position"], ["volume", "Most searched"], ["keyword", "Name"]]} />
          <Choice label="Position" value={get("pos")} onChange={pick("pos")} options={[["", "Any position"], ["3", "Top 3"], ["10", "Top 10"], ["20", "11 to 20"], ["21", "Below 20"], ["none", "Not found"]]} />
          {(data?.groups.length ?? 0) > 0 && <Choice label="Group" value={get("group")} onChange={pick("group")} options={[["", "Every group"], ...data!.groups.map((g) => [g, g] as [string, string])]} />}
          {(data?.markets.length ?? 0) > 1 && <Choice label="Country" value={get("market")} onChange={pick("market")} options={[["", "Every country"], ...data!.markets.map((g) => [g, g.toUpperCase()] as [string, string])]} />}
          {edit &&
            sel.selected.size > 0 &&
            (naming === null ? (
              <button className="btn btn-sm" onClick={() => setNaming("")}>
                Put in a group
              </button>
            ) : (
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void group(naming);
                }}
              >
                <input autoFocus className="field !w-44" maxLength={60} placeholder="Name, or empty for none" aria-label="Name of the group" value={naming} onChange={(e) => setNaming(e.target.value)} />
                <button className="btn btn-sm">Save</button>
                <button type="button" className="btn btn-sm btn-quiet" onClick={() => setNaming(null)}>
                  Cancel
                </button>
              </form>
            ))}
        </ListHead>
        {edit && (
          <ArchiveBar
            ids={[...sel.selected]}
            noun="keyword"
            plural="keywords"
            path={`/monitor/projects/${id}/keywords/bulk`}
            warning="Their position history goes with them."
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              refresh();
            }}
          />
        )}
        {!data ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <Empty title={first ? "No keywords are tracked yet" : "No keyword matches"}>
            {first ? (
              <>
                <p>Choose the searches that matter most. MapRank suggests some from Search Console and from your topical map.</p>
                {edit && (
                  <button className="btn btn-primary mt-4" onClick={() => setAdding(true)}>
                    <Plus /> Add keywords
                  </button>
                )}
              </>
            ) : (
              "Try another tab or clear the search."
            )}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[1020px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all keywords on this page" />
                    </th>
                  )}
                  <th>Keyword</th>
                  <th className="num">Position</th>
                  <th className="num">Before</th>
                  <th className="num">Change</th>
                  <th className="num" title="Average position in Search Console, a different measure from a single check">
                    Google average
                  </th>
                  <th className="num">Searches</th>
                  <th>Ranking page</th>
                  <th>Checked</th>
                </tr>
              </thead>
              <tbody>
                {items.map((k) => (
                  <tr key={k.id} data-selected={sel.selected.has(String(k.id))}>
                    {edit && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(String(k.id))} onChange={() => sel.toggle(String(k.id))} aria-label={`Select ${k.keyword}`} />
                      </td>
                    )}
                    <td>
                      <span className="flex items-center gap-2">
                        <IntentBadge intent={k.intent} />
                        <button className="text-left font-semibold text-brand-deep hover:underline" onClick={() => set({ kw: String(k.id) }, { push: true })}>
                          {k.keyword}
                        </button>
                      </span>
                      <span className="mt-1 flex flex-wrap gap-1">
                        {k.group && <span className="chip">{k.group}</span>}
                        {k.flags
                          .filter((f) => FLAGS[f])
                          .map((f) => (
                            <span key={f} className={`chip ${f.startsWith("top") ? "chip-covered" : "chip-weak"}`}>
                              {FLAGS[f]}
                            </span>
                          ))}
                      </span>
                    </td>
                    <td className="num font-semibold">{place(k)}</td>
                    <td className="num text-ink-2">{k.previousDay ? (k.previous ?? "Not found") : "–"}</td>
                    <td className="num">
                      <Move value={k.move} />
                    </td>
                    <td className="num">{k.gsc ? k.gsc.position.toFixed(1) : <span className="text-ink-3">–</span>}</td>
                    <td className="num">{fmt.num(k.volume)}</td>
                    <td className="max-w-[260px]">{k.url ? <ExternalUrl url={k.url} /> : k.targetUrl ? <span className="text-[0.8533rem] text-ink-2">Wanted: {fmt.path(k.targetUrl)}</span> : <span className="text-ink-3">–</span>}</td>
                    <td className="whitespace-nowrap text-ink-2">{show.day(k.checked)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "keyword" : "keywords"} onPage={(p) => set({ page: String(p) })} />}
      </section>
      {data && data.rivals.domains.length > 0 && (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="panel-title">Who else ranks for these keywords</h2>
            <span className="text-[0.8267rem] text-ink-2">Counted in the first five results of the last check</span>
          </div>
          <ul className="grid gap-x-8 px-[1.15rem] py-2 sm:grid-cols-2 xl:grid-cols-3">
            {data.rivals.domains.map((r) => (
              <li key={r.domain} className="flex justify-between gap-3 border-b border-line py-2 last:border-b-0">
                <span className="truncate font-medium">{r.domain}</span>
                <span className="flex-none text-[0.8667rem] text-ink-2">
                  {r.n} of {data.rivals.words}, best place {r.best}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {adding && data && <AddKeywords id={id} market={data.market} onClose={() => setAdding(false)} onDone={(text) => (setFlash({ text, ok: true }), refresh())} />}
      {get("kw") && <KeywordPanel id={id} kid={get("kw")} onClose={() => set({ kw: null })} />}
    </>
  );
}

function AddKeywords({ id, market, onClose, onDone }: { id: string; market: string; onClose: () => void; onDone: (text: string) => void }) {
  const { data } = useApi<{ items: KeywordIdea[] }>(`/monitor/projects/${id}/keyword-ideas`);
  const { data: settings } = useApi<{ markets: { key: string; label: string }[] }>("/monitor/settings");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [text, setText] = useState("");
  const [group, setGroup] = useState("");
  const [where, setWhere] = useState(market);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const typed = text.split("\n").map((x) => x.trim()).filter(Boolean);
  const total = picked.size + typed.length;
  async function add() {
    setBusy(true);
    try {
      const ideas = (data?.items ?? []).filter((i) => picked.has(i.keyword));
      const r = await post<{ added: number; known: number }>(`/monitor/projects/${id}/keywords`, { keywords: [...ideas.map((i) => ({ keyword: i.keyword, url: i.url })), ...typed.map((keyword) => ({ keyword }))], group, market: where });
      onDone(`${r.added} ${r.added === 1 ? "keyword" : "keywords"} added${r.known ? `, ${r.known} already tracked` : ""}.`);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Detail
      back="All keywords"
      label="Add keywords"
      title="Add keywords"
      sub="Tracking a keyword costs nothing. Position checks have their own switch and monthly limit in the settings."
      onClose={onClose}
      aside={
        <Block title="Suggestions" aside={data && `${data.items.length} found`}>
          {!data ? (
            <div className="skeleton h-40" />
          ) : data.items.length === 0 ? (
            <p className="text-ink-2">No suggestions left. They come from Search Console and from the topical map.</p>
          ) : (
            <ul tabIndex={0} aria-label="Suggested keywords" className="max-h-[32rem] divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {data.items.map((i) => (
                <li key={i.keyword}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-sunken">
                    <input
                      type="checkbox"
                      className="check mt-0.5"
                      checked={picked.has(i.keyword)}
                      onChange={() => {
                        const next = new Set(picked);
                        if (!next.delete(i.keyword)) next.add(i.keyword);
                        setPicked(next);
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium leading-snug">{i.keyword}</span>
                      <span className="block truncate text-[0.8267rem] text-ink-2">{i.source === "search" ? `Shown ${show.num(i.impressions)} times, position ${show.pos(i.position)}` : `From the map${i.volume ? `, ${fmt.num(i.volume)} searches a month` : ""}`}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </Block>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <label className="label" htmlFor="kw-text">
          Type or paste keywords
        </label>
        <textarea id="kw-text" className="field" rows={4} placeholder="One on each line" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="kw-group">
            Group (optional)
          </label>
          <input id="kw-group" className="field" maxLength={60} value={group} onChange={(e) => setGroup(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="kw-market">
            Country
          </label>
          <select id="kw-market" className="field" value={where} onChange={(e) => setWhere(e.target.value)}>
            {(settings?.markets ?? [{ key: market, label: market.toUpperCase() }]).map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={!total || busy} onClick={add}>
          <Plus /> Add {total || ""} {total === 1 ? "keyword" : "keywords"}
        </button>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Detail>
  );
}

function KeywordPanel({ id, kid, onClose }: { id: string; kid: string; onClose: () => void }) {
  const me = useMe();
  const { data: k, error } = useApi<KeywordDetail>(`/monitor/projects/${id}/keywords/${kid}`);
  const side = k && (
    <>
      <Block title="Details">
        <Facts
          rows={[
            ["Position", <strong key="p">{place(k)}</strong>],
            ["Before", k.previousDay ? `${k.previous ?? "Not found"} on ${show.day(k.previousDay)}` : "No earlier check"],
            ["Checked", k.checked ? `${show.day(k.checked, true)} with ${k.provider}` : "Never"],
            ["Ranking page", k.url ? <ExternalUrl key="u" url={k.url} /> : "–"],
            ["Google average", k.gsc ? `${k.gsc.position.toFixed(1)}, ${show.num(k.gsc.clicks)} clicks and shown ${show.num(k.gsc.impressions)} times` : "Not in Search Console"],
          ]}
        />
      </Block>
      {Boolean(k.history.at(-1)?.top.length) && (
        <Block title="First results in the last check">
          <ol className="space-y-1">
            {k.history.at(-1)!.top.map((t, i) => (
              <li key={i} className="flex gap-3 text-[0.9rem]">
                <span className="w-5 flex-none text-right text-ink-2">{t.position}</span>
                <span className="truncate">{t.domain}</span>
              </li>
            ))}
          </ol>
        </Block>
      )}
      {can(me, "editor") && <Target key={`${k.id}${k.targetUrl}${k.group}`} id={id} k={k} />}
    </>
  );
  return (
    <Detail back="All keywords" label="Keyword" title={k?.keyword ?? (error ? "Keyword not found" : "Loading…")} sub={k && [k.group, k.market.toUpperCase(), k.volume ? `${fmt.num(k.volume)} searches a month` : ""].filter(Boolean).join(", ")} onClose={onClose} aside={side}>
      {error && <Notice tone="error">{error}</Notice>}
      {k && (
        <>
          <Block title="Position in each check" aside="First place on top">
            {k.history.length ? <SoloTrend dots={k.history.map((h) => ({ date: h.date, value: h.position }))} unit="position" label={`Position for ${k.keyword}`} height={160} /> : <p className="text-ink-2">No position has been checked yet.</p>}
          </Block>
          {k.search && k.search.points.some((p) => p.impressions) && (
            <Block title="Clicks for this search" aside="Google Search Console">
              <SoloTrend dots={k.search.points.map((p) => ({ date: p.date, value: p.clicks }))} unit="number" label={`Clicks for ${k.keyword}`} height={130} />
            </Block>
          )}
          {k.pages.length > 0 && (
            <Block title={k.shared.length > 1 ? "Your pages that compete for it" : "Your pages for this search"} aside="Last 28 days">
              <ul className="divide-y divide-line">
                {k.pages.map((p) => (
                  <li key={p.page} className="flex items-baseline gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <ExternalUrl url={p.page} />
                    </span>
                    <span className="flex-none text-[0.8267rem] text-ink-2">
                      {show.num(p.clicks)} clicks, position {p.position.toFixed(1)}
                    </span>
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
function Target({ id, k }: { id: string; k: KeywordDetail }) {
  const [url, setUrl] = useState(k.targetUrl ?? "");
  const [group, setGroup] = useState(k.group);
  const [flash, setFlash] = useState<Flash>(null);
  return (
    <Block title="Settings for this keyword">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(`/monitor/projects/${id}/keywords/${k.id}`, { method: "PATCH", body: JSON.stringify({ targetUrl: url, group }) });
            refresh();
          } catch (x) {
            setFlash({ text: (x as Error).message, ok: false });
          }
        }}
      >
        <div>
          <label className="label" htmlFor="kw-url">
            Page that should rank
          </label>
          <input id="kw-url" className="field" placeholder="/my-page or https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="kw-grp">
            Group
          </label>
          <input id="kw-grp" className="field" maxLength={60} value={group} onChange={(e) => setGroup(e.target.value)} />
        </div>
        {flash && <Notice tone="error">{flash.text}</Notice>}
        <button className="btn" disabled={url === (k.targetUrl ?? "") && group === k.group}>
          Save
        </button>
      </form>
    </Block>
  );
}

function Searches({ id }: { id: string }) {
  const me = useMe();
  const { get, set } = useUrlState();
  const { data, error } = useApi<Paged<QueryRow> & { period: Period | null }>(`/monitor/projects/${id}/queries?${listQuery(get, ["tab", "q", "sort", "page", "compare", "from", "to"])}`);
  const [flash, setFlash] = useState<Flash>(null);
  const t = data?.tabs;
  async function track(keyword: string) {
    try {
      await post(`/monitor/projects/${id}/keywords`, { keywords: [keyword] });
      setFlash({ text: `“${keyword}” is now tracked.`, ok: true });
      refresh();
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
  }
  return (
    <>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Searches">
        <ListHead
          label="Searches"
          first="all"
          tab={get("tab") || "all"}
          search="Search the list"
          tabs={[
            { key: "all", label: "All", count: t?.all },
            { key: "up", label: "Up", count: t?.up },
            { key: "down", label: "Down", count: t?.down },
            { key: "near", label: "Close to page one", count: t?.near },
            { key: "fresh", label: "New", count: t?.fresh },
            { key: "gone", label: "Gone", count: t?.gone },
          ]}
        >
          <CompareChoice value={data?.period?.kind ?? "28"} />
          <Choice label="Order" value={get("sort")} onChange={(v) => set({ sort: v || null, page: null })} options={[["", "Most clicks"], ["impressions", "Shown most often"], ["position", "Best position"], ["change", "Biggest change in clicks"]]} />
        </ListHead>
        {!data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          <Empty title={data.period ? "No search matches" : "Search Console has not sent any searches yet"}>{data.period ? "Try another tab or clear the search." : "Connect it in the monitoring settings. The first searches arrive within a few minutes."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-mid min-w-[900px]">
              <thead>
                <tr>
                  <th>Search</th>
                  <th className="num">Clicks</th>
                  <th className="num">Before</th>
                  <th className="num">Times shown</th>
                  <th className="num">Click rate</th>
                  <th className="num">Average position</th>
                  <th className="num">Change</th>
                  <th>
                    <span className="sr-only">Track</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.key}>
                    <td className="font-medium">{r.key}</td>
                    <td className="num font-semibold">{show.num(r.now.clicks)}</td>
                    <td className="num text-ink-2">{show.num(r.was.clicks)}</td>
                    <td className="num">{show.num(r.now.impressions)}</td>
                    <td className="num">{show.pct(r.now.ctr)}</td>
                    <td className="num">{show.pos(r.now.position)}</td>
                    <td className="num">
                      <Move value={r.move} />
                    </td>
                    <td className="num">
                      {r.tracked ? (
                        <span className="text-[0.8667rem] text-ink-2">Tracked</span>
                      ) : (
                        can(me, "editor") && (
                          <button className="btn btn-sm" onClick={() => track(r.key)} aria-label={`Track ${r.key}`}>
                            <Plus /> Track
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.period && <p className="border-t border-line px-[1.15rem] py-2 text-[0.8267rem] text-ink-2">Google Search Console, {data.period.text}. Google leaves out searches made by very few people, so these numbers add up to less than the total.</p>}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "search" : "searches"} onPage={(p) => set({ page: String(p) })} />}
      </section>
    </>
  );
}
