"use client";

import { CircleCheck, CircleHelp, FilePlus2, FileText, Gauge, GitMerge, Link2, PencilLine, Wrench, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { NEEDS_LABEL, can, fmt, invalidate, topicHref, useApi, type Dashboard, type Needs, type Standing, type Week } from "@/lib/api";
import { ChartCard, Delta, GRID, Legend, LineChart, Rings, SERIES, Stacked, Stat, span, type Key } from "./charts";
import { ProjectTile } from "./palette";
import { sectionHref } from "./sections";
import { useMe } from "./shell";
import { Avatar, Plate } from "./ui";

/** Every kind of work keeps one colour on all charts. */
export const WORK: { key: "topic" | "link" | "fix" | "merge"; label: string; todo: string; color: string }[] = [
  { key: "topic", label: "Topics", todo: "Topics to write or improve", color: SERIES[0] },
  { key: "link", label: "Links", todo: "Links to add", color: SERIES[1] },
  { key: "fix", label: "Page fixes", todo: "Page fixes", color: SERIES[2] },
  { key: "merge", label: "Pages combined", todo: "Pages to combine", color: SERIES[3] },
];
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const STEP: Record<Needs, LucideIcon> = { write: FilePlus2, improve: PencilLine, check: CircleHelp, none: CircleCheck };
const added = (w: Week) => w.topic + w.link + w.fix + w.merge;

/** What was ticked off, week by week. Shared by the home page and the page of one project. */
export function WorkDone({ weeks, className, side }: { weeks: Week[]; className?: string; side?: ReactNode }) {
  const sum = (k: (typeof WORK)[number]["key"]) => weeks.reduce((s, w) => s + w[k], 0);
  return (
    <ChartCard
      className={className}
      title="Work finished"
      note="Marked as done in the last 12 weeks"
      side={side}
      legend={<Legend items={WORK.map((w) => ({ label: w.label, color: w.color, value: fmt.num(sum(w.key)) }))} />}
      table={{ head: ["Week from", ...WORK.map((w) => w.label)], rows: weeks.map((w) => [day(w.from), ...WORK.map((k) => w[k.key])]) }}
    >
      <Stacked parts={WORK} columns={weeks.map((w, i) => ({ key: String(w.from), short: i % 2 === (weeks.length - 1) % 2 ? day(w.from) : "", name: i === weeks.length - 1 ? "This week" : `Week from ${day(w.from)}`, values: WORK.map((k) => w[k.key]) }))} />
    </ChartCard>
  );
}

const left = (n: Standing) => [n.write + n.improve, n.links, n.fixes, n.merges];

export function Home({ start }: { start: ReactNode }) {
  const me = useMe();
  const { data } = useApi<Dashboard>(`/dashboard?tz=${new Date().getTimezoneOffset()}`);
  const { data: list } = useApi<{ projects: { status: string }[] }>("/projects");
  const running = list?.projects.some((p) => p.status === "running") ?? false;
  // the figures change when an analysis ends
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !running) invalidate("/dashboard");
    was.current = running;
  }, [running]);

  const all = data?.projects ?? [];
  const mapped = all.flatMap((p) => (p.now ? [{ ...p, now: p.now }] : []));
  const sum = (pick: (s: Standing) => number) => (data ? fmt.num(mapped.reduce((t, p) => t + pick(p.now), 0)) : undefined);
  const google = data?.google ?? [];
  // a website has the same colour on every chart of this page
  const order = [...new Set([...google.map((g) => g.id), ...mapped.filter((p) => p.mode === "existing").map((p) => p.id)])];
  const tint = (id: string) => SERIES[order.indexOf(id)];
  const rings = order.slice(0, SERIES.length).flatMap((id) => mapped.filter((p) => p.id === id && p.mode === "existing"));
  const loads = mapped.map((p) => ({ ...p, left: left(p.now), all: left(p.now).reduce((s, n) => s + n, 0) })).sort((a, b) => b.all - a.all);
  const most = Math.max(1, ...loads.map((p) => p.all));
  const worked = data?.weeks.some((w) => added(w) > 0);
  const stats: [LucideIcon, string, string | undefined, string][] = [
    [FileText, "Pages to write", sum((s) => s.write), "After checking the pages you have"],
    [Gauge, "Pages to improve", sum((s) => s.improve), "Better first than a new page"],
    [Link2, "Links to add", sum((s) => s.links), "Between pages on the same site"],
    [Wrench, "Page fixes", sum((s) => s.fixes), "Titles, headings and descriptions"],
    [GitMerge, "Pages to combine", sum((s) => s.merges), "Two pages, one subject"],
    [CircleHelp, "Needs your decision", sum((s) => s.check), "Not enough evidence yet"],
  ];
  const empty = data && mapped.length === 0;
  const team = (data?.people.length ?? 0) > 1;
  const todo = (
    <ChartCard
      className={worked ? (rings.length ? "" : span(2, 1, 1)) : span(2, rings.length ? 2 : 3, rings.length ? 2 : 3)}
      title="What is left to do"
      note="Open work on each project"
      legend={<Legend items={WORK.map((w, i): Key => ({ label: w.todo, color: w.color, value: fmt.num(loads.reduce((s, p) => s + p.left[i], 0)) }))} />}
      table={{ head: ["Project", ...WORK.map((w) => w.todo)], rows: loads.map((p) => [p.name, ...p.left]) }}
    >
      <ul className="-mx-2">
        {loads.slice(0, 6).map((p) => (
          <li key={p.id}>
            <Link href={sectionHref(p.id, "plan")} className="block rounded-lg px-2 py-2 hover:bg-sunken" title={WORK.map((w, i) => `${w.todo}: ${p.left[i]}`).join("\n")}>
              <span className="flex justify-between gap-3 text-[0.9rem]">
                <span className="truncate font-medium">{p.name}</span>
                <strong className="font-semibold tabular-nums">{fmt.num(p.all)}</strong>
              </span>
              <span className="mt-1.5 flex h-2.5 gap-[2px]" style={{ width: `${Math.max(4, (p.all / most) * 100)}%` }} aria-hidden>
                {p.left.map((n, i) => n > 0 && <span key={WORK[i].key} className="min-w-[3px] rounded-[3px]" style={{ flexGrow: n, background: WORK[i].color }} />)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </ChartCard>
  );

  return (
    <>
      <div className={start && !empty ? "grid gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1.3fr)]" : ""}>
        {start}
        {!empty && (
          <div className="grid grid-cols-2 gap-4 *:min-w-0 sm:grid-cols-3">
            {stats.map(([icon, label, value, note]) => (
              <Stat key={label} icon={icon} label={label} value={value} note={<span className="max-sm:hidden">{note}</span>} />
            ))}
          </div>
        )}
      </div>

      {data && mapped.length > 0 && (
        <div className={GRID}>
          {worked ? (
            <WorkDone
              className={span(2, rings.length ? 2 : 3, rings.length ? 2 : 3)}
              weeks={data.weeks}
              side={
                <span className="flex items-center gap-2 text-[0.8667rem] text-ink-2">
                  <span>
                    <strong className="text-[1.05rem] text-ink">{fmt.num(data.done.now)}</strong> in 30 days
                  </span>
                  <Delta now={data.done.now} before={data.done.before} what="in the 30 days before" />
                </span>
              }
            />
          ) : (
            todo
          )}
          {rings.length > 0 && (
            <ChartCard title="Topic coverage" note="Topics with a good page. Weak ones count as half." table={{ head: ["Website", "Coverage", "Covered", "Weak", "Gap"], rows: mapped.filter((p) => p.mode === "existing").map((p) => [p.name, `${Math.round(p.now.coverage * 100)}%`, p.now.covered, p.now.weak, p.now.gap]) }}>
              <Rings
                center={`${Math.round((rings.reduce((s, p) => s + p.now.coverage, 0) / rings.length) * 100)}%`}
                under={rings.length > 1 ? "on average" : "covered"}
                items={rings.map((p) => ({ label: p.name, value: p.now.coverage, color: tint(p.id), href: sectionHref(p.id, "topics"), note: `${p.now.covered} of ${p.now.covered + p.now.weak + p.now.gap} topics` }))}
              />
            </ChartCard>
          )}
          {google.length > 0 && (
            <ChartCard
              className={span(2, 2, 2)}
              title="Clicks from Google"
              note="Search Console, the last four weeks that are stored"
              legend={<Legend line items={google.map((g) => ({ label: g.name, color: tint(g.id), value: fmt.num(g.total) }))} />}
              table={{ head: ["Day", ...google.map((g) => g.name)], rows: google[0].dots.map((d, i) => [d.date, ...google.map((g) => g.dots[i]?.value ?? "No data")]) }}
            >
              <LineChart label="Clicks from Google" names={google[0].dots.map((d) => day(Date.parse(d.date)))} lines={google.map((g) => ({ label: g.name, color: tint(g.id), values: g.dots.map((d) => d.value) }))} />
            </ChartCard>
          )}
          {worked && todo}
          <section className={`panel overflow-hidden ${span(team ? 1 : 2, worked && google.length ? (team ? 2 : 3) : worked || !google.length ? (team ? 1 : 2) : 1, google.length ? (team ? 1 : 2) : team ? 2 : 4)}`} aria-label="Next step for each project">
            <div className="panel-head">
              <h2 className="panel-title">Next step for each project</h2>
            </div>
            <ul className="py-1.5">
              {all.slice(0, 6).map((p) => {
                const n = p.now?.next;
                const Icon = n && STEP[n.needs];
                return (
                  <li key={p.id}>
                    <Link href={n ? topicHref(p.id, n.id) : `/project?id=${p.id}`} className="queue-row !items-start !py-2.5">
                      <ProjectTile name={p.name} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.8533rem] text-ink-2">{p.name}</span>
                        <span className="flex items-start gap-1.5 font-medium leading-snug">
                          {Icon && <Icon className="mt-[0.15em] size-4 flex-none text-brand" aria-hidden />}
                          <span className="min-w-0">{n ? `${NEEDS_LABEL[n.needs]}: ${n.title}` : p.status === "running" ? "Research is running" : p.now ? "Nothing left on the map" : "Start the first analysis"}</span>
                        </span>
                      </span>
                      {n && <Plate code={n.code} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
          {team && (
            <section className={`panel overflow-hidden ${span(1, 1, google.length ? 1 : 2)}`} aria-label="Your team">
              <div className="panel-head">
                <h2 className="panel-title">Your team</h2>
                {can(me, "admin") && (
                  <Link href="/activity" className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
                    Activity
                  </Link>
                )}
              </div>
              <ul className="py-1.5">
                {data.people.map((u) => (
                  <li key={u.id} className="flex items-center gap-3 px-[1.15rem] py-2">
                    <Avatar name={u.name} photo={u.photo} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium leading-tight">{u.id === me.id ? `${u.name} (you)` : u.name}</span>
                      <span className="block text-[0.8267rem] text-ink-2">
                        <span className="capitalize">{u.role}</span>, {u.seen ? `here ${fmt.ago(u.seen)}` : "not signed in yet"}
                      </span>
                    </span>
                    <span className="flex-none text-right text-[0.8267rem] leading-tight text-ink-2">
                      <strong className="block text-[1rem] font-semibold text-ink">{fmt.num(u.changes)}</strong>
                      changes, 30 days
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!worked && (
            <section className={`panel flex flex-col justify-center p-[1.15rem] ${span(1, google.length ? (team ? 2 : 3) : 1, 1)}`} aria-label="Work finished">
              <CircleCheck className="size-7 text-brand" strokeWidth={1.7} aria-hidden />
              <h2 className="panel-title mt-3">Nothing ticked off yet</h2>
              <p className="mt-1 max-w-[44ch] text-ink-2">Mark a page, link or fix as done and it counts here, week by week, so everyone can see how the work moves.</p>
              {mapped[0] && (
                <Link href={sectionHref(mapped[0].id, "plan")} className="btn mt-4 max-w-full self-start">
                  <span className="truncate">Action plan of {mapped[0].name}</span>
                </Link>
              )}
            </section>
          )}
        </div>
      )}
    </>
  );
}
