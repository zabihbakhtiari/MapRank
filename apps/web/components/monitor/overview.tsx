"use client";

import { ArrowRight, CircleCheck, CircleDashed, CircleX, Clock, Play, Table2, ChartLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { can, fmt, post, useApi } from "@/lib/api";
import { monitorHref, show, type ChartData, type Metric, type OverviewData, type Point, type SourceState } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { Notice, useUrlState } from "../ui";
import { CategoryChip, Change, Choice, HealthChip, Meter, refresh } from "./bits";
import { Trend } from "./chart";
import { EventLine } from "./timeline";

export function ProjectOverview({ id }: { id: string }) {
  const me = useMe();
  const { get } = useUrlState();
  const { data: d, error } = useApi<OverviewData>(`/monitor/projects/${id}/overview?${listQuery(get, ["compare", "from", "to"])}`);
  const [flash, setFlash] = useState<Flash>(null);
  const [why, setWhy] = useState(false);
  const running = Boolean(d?.running.length);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [running]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!d || d.project.id !== id) return <OverviewSkeleton />;
  const go = (view: Parameters<typeof monitorHref>[0], extra = "") => monitorHref(view, id, extra);

  async function run() {
    try {
      await post(`/monitor/projects/${id}/run`);
      setFlash({ text: "Started. New numbers appear here as they arrive.", ok: true });
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  const nothing = d.metrics.every((m) => m.now === null) && d.health.state === "none";
  if (nothing && !d.project.enabled)
    return (
      <section className="panel p-6 sm:p-10">
        <h2 className="text-[1.4rem] font-bold tracking-tight">Monitoring is off for {d.project.name}</h2>
        <p className="mt-2 max-w-[60ch] text-ink-2">When it is on, MapRank reads Search Console and Analytics every day, checks the site for problems every week, and turns what it finds into a list of things to do. Nothing on your website is ever changed.</p>
        <ol className="mt-5 grid gap-3 md:grid-cols-3">
          {[
            ["Connect Google", "One sign-in covers Search Console and Analytics."],
            ["Choose the properties", "Pick which ones belong to this website."],
            ["Start monitoring", "The first numbers arrive within a few minutes."],
          ].map(([t, x], i) => (
            <li key={t} className="slab">
              <p className="font-semibold">
                {i + 1}. {t}
              </p>
              <p className="mt-0.5 text-[0.9rem] text-ink-2">{x}</p>
            </li>
          ))}
        </ol>
        {can(me, "admin") ? (
          <Link href={go("settings")} className="btn btn-primary mt-6">
            Set it up <ArrowRight />
          </Link>
        ) : (
          <p className="mt-6 text-ink-2">Ask an administrator to turn it on.</p>
        )}
      </section>
    );

  return (
    <div className="space-y-4">
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      <div className="grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] wide:grid-cols-2">
        <section className="panel p-[1.15rem]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="panel-title">Where the site stands</h2>
            <HealthChip state={d.health.state} />
            {d.health.score !== null && (
              <button className="text-[0.8667rem] font-semibold text-brand-deep hover:underline" aria-expanded={why} onClick={() => setWhy(!why)}>
                {d.health.score} of 100, {why ? "hide" : "see"} why
              </button>
            )}
            {can(me, "editor") && d.project.enabled && (
              <button className="btn btn-sm ml-auto" disabled={running} onClick={run}>
                <Play /> {running ? "Running" : "Update now"}
              </button>
            )}
          </div>
          {why && (
            <div className="slab mt-3 bg-sunken text-[0.9rem]">
              {d.health.lost.length ? (
                <ul className="space-y-1">
                  {d.health.lost.map((l) => (
                    <li key={l.label} className="flex justify-between gap-4">
                      {l.label} <strong>−{l.points}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nothing takes points off.</p>
              )}
              {d.health.missing.map((m) => (
                <p key={m} className="mt-1 text-ink-2">
                  Not counted: {m}
                </p>
              ))}
              <details className="mt-2">
                <summary className="font-semibold">The rules</summary>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-ink-2">
                  {d.rules.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </details>
            </div>
          )}
          <ul className="mt-3.5 max-w-[78ch] space-y-1.5 text-[1rem]">
            {d.headline.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          {d.analysis?.summary && (
            <p className="mt-3 max-w-[78ch] border-t border-line pt-3 text-[0.9333rem]">
              {d.analysis.summary} <span className="text-ink-2">Written by the language model from the stored findings, {fmt.ago(d.analysis.at)}.</span>
            </p>
          )}
          {running && (
            <p role="status" className="mt-3 text-[0.9rem] text-ink-2">
              Working on: {d.running.map((j) => j.label).join(", ")}
            </p>
          )}
        </section>
        <section className="panel p-[1.15rem]">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <h2 className="panel-title">Data sources</h2>
            <Link href={go("settings")} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
              Settings
            </Link>
          </div>
          <ul className="divide-y divide-line">
            {d.sources.map((s) => (
              <SourceLine key={s.key} s={s} />
            ))}
          </ul>
        </section>
      </div>

      <Figures metrics={d.metrics} />
      <Charts id={id} />

      <div className="grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Do next" href={go("improvements")} link={`All ${d.recs.fresh} suggestions`}>
          {d.next.length === 0 && <p className="px-[1.15rem] py-6 text-ink-2">No open suggestions.</p>}
          <div className="wide:grid wide:grid-cols-2">
            {d.next.map((r) => (
              <Link key={r.id} href={go("improvements", `&rec=${r.id}${r.status === "approved" ? "&tab=approved" : ""}`)} className="queue-row flex-wrap sm:flex-nowrap">
                <span className="w-full sm:w-36 sm:flex-none">
                  <CategoryChip category={r.category} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug [overflow-wrap:anywhere]">{r.title}</span>
                  <span className="block truncate text-[0.8267rem] text-ink-2">{r.description}</span>
                </span>
              </Link>
            ))}
          </div>
        </Panel>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 wide:grid-cols-2">
          <Mini
            title="Keywords"
            href={go("keywords")}
            rows={
              d.keywords.tracked
                ? [
                    ["Tracked", d.keywords.tracked],
                    ["In the top 3", d.keywords.inTop3],
                    ["In the top 10", d.keywords.inTop10],
                    ["Went up", d.keywords.up],
                    ["Went down", d.keywords.down],
                  ]
                : []
            }
            empty="No keywords are tracked yet."
          />
          <Mini
            title="Technical and work"
            href={go("technical")}
            rows={[
              ["Open problems", d.issues.open],
              ["Critical", d.issues.critical],
              ["Open tasks", d.tasks.pending],
              ["Waiting for review", d.tasks.review],
              ["Overdue", d.tasks.overdue],
            ]}
            empty=""
          />
        </div>
      </div>

      <div className="grid gap-4 *:min-w-0 lg:grid-cols-2 wide:grid-cols-4">
        <Movers title="Pages that won clicks" rows={d.winners} good id={id} />
        <Movers title="Pages that lost clicks" rows={d.losers} id={id} />
        <Panel title="Content plan" href={go("plan")} link="Open the plan">
          {d.project.hasMap ? (
            <ul className="space-y-3 p-[1.15rem]">
              {d.plan.parts
                .filter((p) => p.total)
                .map((p) => (
                  <li key={p.key}>
                    <p className="mb-1 flex justify-between text-[0.9rem]">
                      <span>{p.label}</span>
                      <span className="text-ink-2">
                        <strong className="text-ink">{p.done}</strong> of {p.total}
                      </span>
                    </p>
                    <Meter value={p.done / p.total} label={p.label} />
                  </li>
                ))}
            </ul>
          ) : (
            <p className="px-[1.15rem] py-6 text-ink-2">This project has no topical map yet.</p>
          )}
        </Panel>
        <Splits d={d} />
      </div>

      <Panel title="Latest activity" href={go("timeline")} link="Whole timeline">
        {d.events.length === 0 && <p className="px-[1.15rem] py-6 text-ink-2">Nothing has happened yet.</p>}
        <ul className="py-1.5">
          {d.events.map((e) => (
            <EventLine key={e.id} e={e} />
          ))}
        </ul>
      </Panel>
    </div>
  );
}

const STATE = { ok: [CircleCheck, "text-covered", "Working"], waiting: [Clock, "text-ink-3", "Waiting"], off: [CircleDashed, "text-ink-3", "Off"], failed: [CircleX, "text-danger", "Failed"] } as const;
export function SourceLine({ s }: { s: SourceState }) {
  const [Icon, color, word] = STATE[s.state];
  return (
    <li className="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
      <Icon className={`mt-0.5 size-4 flex-none ${color}`} aria-label={word} />
      <span className="min-w-0 flex-1 leading-snug">
        <span className="font-medium">{s.label}</span>
        {s.text && <span className={`block text-[0.8267rem] ${s.state === "failed" ? "text-danger" : "text-ink-2"}`}>{s.text}</span>}
      </span>
      {s.state !== "off" && s.at && (
        <span className="flex-none text-right text-[0.8267rem] leading-snug text-ink-2">
          {s.day && <span className="block">up to {show.day(s.day)}</span>}
          read {fmt.ago(s.at)}
        </span>
      )}
    </li>
  );
}

function Figures({ metrics }: { metrics: Metric[] }) {
  // one row for each source, so the tiles always fill the width
  const sources = [...new Set(metrics.map((m) => m.source))];
  return (
    <section aria-label="Key figures" className="panel overflow-hidden">
      <div className="space-y-px bg-line wide:flex wide:gap-px wide:space-y-0">
        {sources.map((from) => {
          const own = metrics.filter((m) => m.source === from);
          return (
            <dl key={from} className="flex flex-wrap gap-px bg-line" style={{ flex: own.length }}>
              {own.map((m) => (
                <div key={m.key} className="flex-1 basis-[calc(50%-1px)] bg-surface p-[1.15rem] lg:basis-0">
                  <dt className="text-[0.8667rem] font-medium text-ink-2">{m.label}</dt>
                  <dd className="mt-2 font-display text-[1.8rem] font-bold leading-none tracking-tight">{m.now === null ? <span className="text-[1.1rem] font-semibold text-ink-2">Not known</span> : show.value(m.now, m.unit)}</dd>
                  <dd className="mt-2 min-h-[1.3rem]">
                    <Change figure={m} unit={m.unit} up={m.up} />
                  </dd>
                  <dd className="text-[0.8267rem] text-ink-2">{m.was !== null ? `${show.value(m.was, m.unit)} before` : m.why}</dd>
                  <dd className="mt-2 text-[0.7867rem] leading-snug text-ink-2">
                    {m.source}
                    {m.day && `, up to ${show.day(m.day)}`}
                    {m.at && `, read ${fmt.ago(m.at)}`}
                  </dd>
                </div>
              ))}
            </dl>
          );
        })}
      </div>
      {metrics[0]?.period && (
        <p className="border-t border-line px-[1.15rem] py-2 text-[0.8267rem] text-ink-2">
          {metrics[0].period.text}. {metrics[0].period.note}
        </p>
      )}
    </section>
  );
}

const SERIES: { key: "clicks" | "impressions" | "position" | "sessions"; label: string; unit: Metric["unit"]; from: string }[] = [
  { key: "clicks", label: "Clicks from Google", unit: "number", from: "Google Search Console" },
  { key: "impressions", label: "Times shown", unit: "number", from: "Google Search Console" },
  { key: "position", label: "Average position", unit: "position", from: "Google Search Console, first place on top" },
  { key: "sessions", label: "Visits from organic search", unit: "number", from: "Google Analytics 4" },
];
function Charts({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const days = get("days") || "90";
  const by = (get("by") || (days === "28" || days === "90" ? "day" : "week")) as "day" | "week" | "month";
  const { data, error } = useApi<{ chart: ChartData | null; traffic: unknown }>(`/monitor/projects/${id}/chart?days=${days}&by=${by}`);
  const [at, setAt] = useState<number | null>(null);
  const table = get("as") === "table";
  const c = data?.chart;
  const name = (p: { date: string }) => (by === "month" ? new Date(`${p.date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }) : by === "week" ? `Week of ${show.day(p.date)}` : show.day(p.date));
  const shown = SERIES.filter((s) => s.key !== "sessions" || data?.traffic);
  return (
    <section className="panel overflow-hidden" aria-label="Over time">
      <div className="panel-head">
        <h2 className="panel-title">Over time</h2>
        <div className="flex flex-wrap gap-2">
          <Choice label="How far back" value={days} onChange={(v) => set({ days: v === "90" ? null : v, by: null })} options={[["28", "4 weeks"], ["90", "3 months"], ["180", "6 months"], ["480", "16 months"]]} />
          <Choice label="Grouped by" value={by} onChange={(v) => set({ by: v })} options={[["day", "By day"], ["week", "By week"], ["month", "By month"]]} />
          <button className="btn !h-[2.4rem]" aria-pressed={table} onClick={() => set({ as: table ? null : "table" })}>
            {table ? <ChartLine /> : <Table2 />} {table ? "Charts" : "Table"}
          </button>
        </div>
      </div>
      {error && (
        <div className="p-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {!data && !error && <div className="skeleton m-4 h-[300px]" />}
      {data && !c && <p className="px-[1.15rem] py-10 text-center text-ink-2">Search Console has not sent any days yet, so there is nothing to draw.</p>}
      {c && !table && (
        <div className={`grid gap-x-8 gap-y-6 p-[1.15rem] *:min-w-0 md:grid-cols-2 ${shown.length === 4 ? "wide:grid-cols-4" : "wide:grid-cols-3"}`} onPointerLeave={() => setAt(null)}>
          {shown.map((s) => (
            <figure key={s.key}>
              <figcaption className="mb-1.5">
                <span className="font-semibold">{s.label}</span> <span className="text-[0.8rem] text-ink-2">{s.from}</span>
              </figcaption>
              <Trend dots={c.points.map((p) => ({ date: p.date, value: p[s.key], partial: p.partial }))} unit={s.unit} label={s.label} at={at} onAt={setAt} name={name} />
            </figure>
          ))}
        </div>
      )}
      {c && table && <Numbers points={c.points} name={name} />}
      {c && (
        <p className="border-t border-line px-[1.15rem] py-2 text-[0.8267rem] text-ink-2">
          {show.day(c.from, true)} to {show.day(c.to, true)}. {by !== "day" && "A ring marks a week or month that is not complete."}
        </p>
      )}
    </section>
  );
}
function Numbers({ points, name }: { points: Point[]; name: (p: Point) => string }) {
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="tbl min-w-[560px]">
        <thead className="sticky top-0 z-10">
          <tr>
            <th>Date</th>
            <th className="num">Clicks</th>
            <th className="num">Times shown</th>
            <th className="num">Click rate</th>
            <th className="num">Position</th>
            <th className="num">Visits</th>
          </tr>
        </thead>
        <tbody>
          {[...points].reverse().map((p) => (
            <tr key={p.date}>
              <td>
                {name(p)} {p.partial && <span className="text-ink-2">({p.days} days so far)</span>}
              </td>
              <td className="num">{show.num(p.clicks)}</td>
              <td className="num">{show.num(p.impressions)}</td>
              <td className="num">{show.pct(p.ctr)}</td>
              <td className="num">{show.pos(p.position)}</td>
              <td className="num">{show.num(p.sessions)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Panel({ title, href, link, children }: { title: string; href?: string; link?: string; children: ReactNode }) {
  return (
    <section className="panel overflow-hidden">
      <div className="panel-head">
        <h2 className="panel-title">{title}</h2>
        {href && (
          <Link href={href} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
            {link}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}
function Mini({ title, href, rows, empty }: { title: string; href: string; rows: [string, number][]; empty: string }) {
  return (
    <Panel title={title} href={href} link="Open">
      {rows.length ? (
        <dl className="divide-y divide-line px-[1.15rem] py-1">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between py-1.5 text-[0.9333rem]">
              <dt className="text-ink-2">{k}</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="px-[1.15rem] py-6 text-ink-2">{empty}</p>
      )}
    </Panel>
  );
}
function Movers({ title, rows, good, id }: { title: string; rows: OverviewData["winners"]; good?: boolean; id: string }) {
  return (
    <Panel title={title} href={monitorHref("pages", id, `&tab=${good ? "gaining" : "losing"}`)} link="All pages">
      {rows.length ? (
        <ul className="divide-y divide-line px-[1.15rem] py-1">
          {rows.map((r) => (
            <li key={r.url} className="flex items-baseline gap-3 py-2">
              <Link href={monitorHref("pages", id, `&page_url=${encodeURIComponent(r.url)}`)} className="url min-w-0 flex-1 truncate hover:underline" title={r.url}>
                {fmt.path(r.url)}
              </Link>
              <span className="flex-none text-[0.8267rem] text-ink-2">
                {show.num(r.was)} to {show.num(r.now)}
              </span>
              <strong className={`w-12 flex-none text-right text-[0.9333rem] ${good ? "text-brand-deep" : "text-danger"}`}>{show.diff(r.diff)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-[1.15rem] py-6 text-ink-2">{good ? "No page got more clicks" : "No page lost clicks"}, or there is nothing to compare with yet.</p>
      )}
    </Panel>
  );
}
const DEVICE: Record<string, string> = { MOBILE: "Phone", DESKTOP: "Computer", TABLET: "Tablet" };
const countryName = (code: string) => COUNTRY[code] ?? code.toUpperCase();
/** Search Console writes countries with three letters. */
const COUNTRY: Record<string, string> = { usa: "United States", gbr: "United Kingdom", can: "Canada", aus: "Australia", nzl: "New Zealand", ind: "India", irl: "Ireland", deu: "Germany", fra: "France", esp: "Spain", ita: "Italy", nld: "Netherlands", bra: "Brazil", mex: "Mexico", zaf: "South Africa", pak: "Pakistan", phl: "Philippines", sgp: "Singapore", are: "United Arab Emirates", pol: "Poland", swe: "Sweden", idn: "Indonesia", mys: "Malaysia", jpn: "Japan", zzz: "Unknown" };
function Splits({ d }: { d: OverviewData }) {
  const list = (rows: OverviewData["countries"], name: (k: string) => string) => {
    const all = rows.reduce((s, r) => s + r.clicks, 0) || 1;
    return (
      <ul className="space-y-2">
        {rows.slice(0, 5).map((r) => (
          <li key={r.key}>
            <p className="mb-1 flex justify-between text-[0.9rem]">
              <span>{name(r.key)}</span>
              <span className="text-ink-2">
                <strong className="text-ink">{show.num(r.clicks)}</strong> clicks
              </span>
            </p>
            <Meter value={r.clicks / all} label={name(r.key)} />
          </li>
        ))}
      </ul>
    );
  };
  return (
    <Panel title="Who clicks">
      {d.countries.length || d.devices.length ? (
        <div className="space-y-5 p-[1.15rem]">
          {list(d.devices, (k) => DEVICE[k] ?? k)}
          <div className="border-t border-line pt-4">{list(d.countries, countryName)}</div>
        </div>
      ) : (
        <p className="px-[1.15rem] py-6 text-ink-2">Search Console has not sent countries and devices yet.</p>
      )}
    </Panel>
  );
}
function OverviewSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading">
      <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <div className="skeleton h-52 !rounded-2xl" />
        <div className="skeleton h-52 !rounded-2xl" />
      </div>
      <div className="skeleton h-36 !rounded-2xl" />
      <div className="skeleton h-80 !rounded-2xl" />
    </div>
  );
}
