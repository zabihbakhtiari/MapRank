"use client";

import { ArrowRight, CircleDashed, CircleHelp, FileText, Gauge, GitMerge, KeyRound, Link2, ListChecks } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ACTION_LABEL, STATUS_LABEL, fmt, searches, topicHref, useApi, type Action, type MapAudit, type MapNode, type PlanList, type Queues, type QueueTopic, type Stats, type Status, type Week } from "@/lib/api";
import { Bars, ChartCard, GRID, Legend, Lollipops, Stacked, Stat, rest, span } from "./charts";
import { WorkDone } from "./home";
import { ACTION_ICON, localHead, wideHead } from "./quality";
import { INTENTS, Notice, Plate, Ring, StatusDot, type Part } from "./ui";
import type { ViewProps } from "./workspace";

const STATUS: { key: Status; label: string; color: string }[] = [
  { key: "covered", label: STATUS_LABEL.covered, color: "var(--covered)" },
  { key: "weak", label: STATUS_LABEL.weak, color: "var(--weak)" },
  { key: "gap", label: STATUS_LABEL.gap, color: "var(--gap)" },
];
const bars = (data: Record<string, number>, href: (key: string) => string | undefined = () => undefined) => Object.entries(data).map(([k, value]) => ({ label: k.replace("-", "–").replace(/^./, (c) => c.toUpperCase()), value, href: href(k) }));

export function Overview({ project, summary }: ViewProps) {
  const base = `/project?id=${project.id}`;
  const path = `/projects/${project.id}`;
  const { data: map } = useApi<{ nodes: MapNode[] }>(`${path}/map`);
  const { data: q } = useApi<Queues>(`${path}/queues`);
  const { data: stats } = useApi<Stats>(`${path}/stats`);
  const { data: plan } = useApi<PlanList>(`${path}/plan`);
  const { data: audit } = useApi<MapAudit>(`${path}/audit`);
  const { data: done } = useApi<{ weeks: Week[] }>(`${path}/progress?tz=${new Date().getTimezoneOffset()}`);
  const { context: c, counts } = summary;
  const existing = project.mode === "existing";
  const nodes = map?.nodes ?? [];
  const rows = nodes
    .filter((n) => n.level === "pillar")
    .map((p) => {
      const topics = [p, ...nodes.filter((n) => n.parentId === p.id)];
      return { p, total: topics.length, by: STATUS.map((s) => topics.filter((n) => n.status === s.key).length) };
    });
  const intent: Part[] = INTENTS.map((i) => ({ label: i.label, value: stats?.intent[i.key] ?? 0, color: i.color }));
  const topicTotal = counts.covered + counts.weak + counts.gaps;
  const worked = done?.weeks.some((w) => w.topic + w.link + w.fix + w.merge > 0);
  // only what is still open, like the cards above it
  const left = nodes.filter((n) => n.level !== "root" && n.state === "open");
  const actions = (Object.entries(plan?.labels.action ?? {}) as [Action, string][])
    .map(([key, label]) => ({ key, label, value: left.filter((n) => n.needs !== "check" && n.advice?.action === key).length }))
    .filter((a) => a.value > 0)
    .sort((a, b) => b.value - a.value);
  const undecided = left.filter((n) => n.needs === "check").length;
  const old = Boolean(map) && !nodes.some((n) => n.advice);

  // the last card of each group takes what is left of its row
  const cards = 5 + (worked ? 2 : existing ? 1 : 0) + [stats?.positions, stats?.difficulty, stats?.inlinks, stats?.depth].filter(Boolean).length;
  const queues = existing ? 5 + Number(Boolean(q?.check.open)) : 1 + Number(Boolean(q?.check.open));

  const topics = (title: string, part: Queues["write"] | undefined, href: string, empty: string) => (
    <Queue title={title} open={part?.open} href={href} empty={empty}>
      {part?.next.map((t: QueueTopic) => (
        <Link key={t.id} href={topicHref(project.id, t.id)} className="queue-row">
          <Plate code={t.code} />
          <span className="min-w-0 flex-1 font-medium leading-snug">{t.title}</span>
          {searches(t) !== null && (
            <span className="flex-none text-[0.8667rem] text-ink-2" title={t.local === undefined ? wideHead(q?.places) : (localHead(q?.places) ?? undefined)}>
              {fmt.num(searches(t))} a month
            </span>
          )}
        </Link>
      ))}
    </Queue>
  );

  return (
    <div className="space-y-4">
      {summary.warnings.map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}

      <section aria-label="Key figures" className={`grid grid-cols-2 gap-4 *:min-w-0 lg:grid-cols-3 ${existing ? "xl:grid-cols-6" : ""}`}>
        {existing && <Stat icon={CircleDashed} label="Topic coverage" value={`${Math.round(summary.coverage * 100)}%`} note="Weak topics count as half" href={`${base}&view=topics&status=covered`} />}
        <Stat icon={FileText} label="Pages to write" value={q && fmt.num(q.write.open)} note={q ? (q.write.open === 0 && !old ? "No new page is needed" : `${counts.pillars} pillars checked`) : ""} href={`${base}&view=topics${old ? "&status=gap" : "&needs=write"}`} />
        {existing && (
          <>
            <Stat icon={Gauge} label="Pages to improve" value={q && fmt.num(q.improve.open)} note={q?.check.open ? `${fmt.num(q.check.open)} more need your decision` : "Better first than a new page"} href={`${base}&view=topics${old ? "&status=weak" : "&needs=improve"}`} />
            <Stat icon={ListChecks} label="On-page score" value={q && (q.fixes.score === null ? "–" : `${q.fixes.score}`)} note={`${q ? fmt.num(q.fixes.open) : "…"} things to fix`} href={`${base}&view=improve`} />
            <Stat icon={Link2} label="Links to add" value={q && fmt.num(q.links.open)} note={`${stats ? fmt.num(stats.progress.links) : "…"} already added`} href={`${base}&view=links`} />
            <Stat icon={GitMerge} label="Pages to combine" value={q && fmt.num(q.merges.open)} note={`${fmt.num(counts.pages)} pages read`} href={`${base}&view=merges`} />
          </>
        )}
        {!existing && (
          <>
            <Stat icon={CircleDashed} label="Topics planned" value={fmt.num(counts.topics)} note={`${stats?.progress.topics ?? 0} marked done`} href={`${base}&view=map`} />
            <Stat icon={KeyRound} label={stats?.volume ? "Searches a month" : "Keywords grouped"} value={stats && fmt.num(stats.volume || counts.keywords)} note={stats?.volume ? `${fmt.num(counts.keywords)} keywords in the map` : `into ${counts.topics} topics`} href={`${base}&view=keywords`} />
          </>
        )}
      </section>

      <div className={GRID}>
        <ChartCard
          className={span(2, 2, 2)}
          title={existing ? "Topics by pillar" : "The plan by pillar"}
          note={existing ? "How well each part of the map is covered" : "Pages in each part of the map"}
          legend={existing ? <Legend items={STATUS.map((s, i) => ({ label: s.label, color: s.color, icon: <StatusDot status={s.key} />, value: fmt.num([counts.covered, counts.weak, counts.gaps][i]) }))} /> : undefined}
          table={{ head: existing ? ["Pillar", ...STATUS.map((s) => s.label), "Topics"] : ["Pillar", "Pages"], rows: rows.map((r) => [`${r.p.code} ${r.p.title}`, ...(existing ? r.by : []), r.total]) }}
        >
          {map ? (
            <Stacked
              total={existing}
              parts={existing ? STATUS : [{ label: "Pages", color: "var(--s1)" }]}
              columns={rows.map((r) => ({ key: r.p.id, short: <span className="font-semibold">{r.p.code}</span>, name: r.p.title, values: existing ? r.by : [r.total], href: `${base}&view=topics&tab=all&pillar=${r.p.id}` }))}
            />
          ) : (
            <div className="skeleton h-[256px]" />
          )}
        </ChartCard>
        <ChartCard title="What each topic needs" note={old ? undefined : "Open topics, after checking your own pages"}>
          {plan && map ? <Lollipops items={actions.map((a) => ({ label: a.label, value: a.value, href: `${base}&view=topics&action=${a.key}`, icon: <ActionIcon of={a.key} /> })).concat(undecided ? [{ label: "Needs your decision", value: undecided, href: `${base}&view=topics&needs=check`, icon: <CircleHelp className="size-4 flex-none text-brand" aria-hidden /> }] : [])} empty="Update the map to get an action for every topic." /> : <div className="skeleton h-[220px]" />}
        </ChartCard>
        <ChartCard
          title="Map audit"
          note="By the rules of Ahrefs and SensAI"
          side={
            <Link href={`${base}&view=audit`} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
              All rules
            </Link>
          }
        >
          {audit ? (
            <>
              <p className="mb-3 flex items-baseline gap-2">
                <strong className="font-display text-[2rem] font-semibold leading-none tracking-[-0.03em]">{audit.score ?? "–"}</strong>
                <span className="text-ink-2">
                  out of 100, {audit.counts.fail + audit.counts.warn} {audit.counts.fail + audit.counts.warn === 1 ? "rule" : "rules"} to work on
                </span>
              </p>
              <Lollipops color="var(--s2)" full={100} items={audit.groups.filter((g) => g.score !== null).map((g) => ({ label: g.label, value: g.score!, tip: g.about, href: `${base}&view=audit&tab=all&group=${g.id}` }))} />
            </>
          ) : (
            <div className="skeleton h-[220px]" />
          )}
        </ChartCard>
        {worked && <WorkDone className={span(2, 2, 2)} weeks={done!.weeks} />}
        {existing && !worked && (
          <Card title="Topic status" href={`${base}&view=map`} link="Open the map">
            <RingWithKey
              parts={STATUS.map((s, i) => ({ label: s.label, color: s.color, value: [counts.covered, counts.weak, counts.gaps][i] }))}
              icon={(p) => <StatusDot status={p.label.toLowerCase() as Status} />}
              href={(p) => `${base}&view=topics&status=${p.label.toLowerCase()}`}
              center={fmt.num(topicTotal)}
              under="topics"
            />
          </Card>
        )}
        {stats?.positions && (
          <ChartCard title="Where you rank" note="Keywords on the map, by place in Google">
            <Bars noun="keywords" items={bars(stats.positions, () => `${base}&view=keywords&kind=ranking&sort=position`)} />
          </ChartCard>
        )}
        <Card title="Search intent" href={`${base}&view=topics`} link="All topics">
          {stats ? (
            <RingWithKey
              parts={intent}
              icon={(p) => <span className="size-2.5 flex-none rounded-[3px]" style={{ background: p.color }} />}
              href={(p) => `${base}&view=topics&tab=all&intent=${p.label.toLowerCase()}`}
              center={fmt.num(intent.reduce((s, p) => s + p.value, 0))}
              under="topics"
            />
          ) : (
            <div className="skeleton h-[148px]" />
          )}
        </Card>
        {stats?.difficulty && (
          <ChartCard title="Keyword difficulty" note="Topics, from 0 to 100, higher is harder">
            <Bars noun="topics" items={bars(stats.difficulty, () => `${base}&view=topics&sort=kd`)} />
          </ChartCard>
        )}
        {stats?.inlinks && (
          <ChartCard title="Links into each page" note="Pages, by links from other pages">
            <Bars noun="pages" items={bars(stats.inlinks, () => `${base}&view=pages&sort=inlinks`)} />
          </ChartCard>
        )}
        {stats?.depth && (
          <ChartCard title="Clicks from the home page" note="Pages, by clicks needed to reach them">
            <Bars noun="pages" items={bars(stats.depth, (k) => (Number.parseInt(k) > 3 ? `${base}&view=pages&tab=deep` : `${base}&view=pages`))} />
          </ChartCard>
        )}
        <About summary={summary} base={base} className={rest(cards)} />
      </div>

      <section aria-label="Work queues" className={GRID}>
        {topics("Write next", q?.write, `${base}&view=topics${old ? "&status=gap" : "&needs=write"}`, "No new page is needed. Work on the pages you have.")}
        {existing && topics("Improve next", q?.improve, `${base}&view=topics${old ? "&status=weak" : "&needs=improve"}`, "No topic page needs more work.")}
        {q && q.check.open > 0 && topics("Needs your decision", q.check, `${base}&view=topics&needs=check`, "")}
        {existing && (
          <>
            <Queue title="Fix next" open={q?.fixes.open} href={`${base}&view=improve`} empty="Nothing to fix on the pages we read.">
              {q?.fixes.next.map((f) => (
                <Link key={f.id} href={f.nodeId ? `${topicHref(project.id, f.nodeId)}#improvements` : `${base}&view=improve`} className="queue-row">
                  <Plate code={f.nodeCode} />
                  <span className="min-w-0 flex-1 truncate font-medium">{f.title}</span>
                  <span className="max-w-[45%] truncate text-[0.8667rem] text-ink-2">{f.pageTitle}</span>
                </Link>
              ))}
            </Queue>
            <Queue title="Link next" open={q?.links.open} href={`${base}&view=links`} empty="Every suggested link is dealt with.">
              {q?.links.next.map((l) => (
                <Link key={l.id} href={`${base}&view=links`} className="queue-row" title={`${l.fromTitle} to ${l.toTitle}`}>
                  <Plate code={l.fromCode} />
                  <ArrowRight className="size-3.5 flex-none text-ink-3" aria-label="to" />
                  <Plate code={l.toCode} />
                  <span className="min-w-0 truncate font-medium">{l.anchor}</span>
                </Link>
              ))}
            </Queue>
            <Queue title="Combine next" open={q?.merges.open} href={`${base}&view=merges`} empty="No overlapping pages found.">
              {q?.merges.next.map((m) => (
                <Link key={m.id} href={`${base}&view=merges`} className="queue-row">
                  <span className="min-w-0 flex-1 truncate font-medium">{m.keepTitle}</span>
                  <span className="chip">
                    {ACTION_LABEL[m.action]}, {m.count}
                  </span>
                </Link>
              ))}
            </Queue>
          </>
        )}
        <Queue className={rest(queues)} title="Latest notes" open={q?.notes.total} href={`${base}&view=notes`} empty="No notes yet. Open any topic to add one.">
          {q?.notes.next.slice(0, 5).map((n) => (
            <Link key={n.id} href={n.nodeId ? `${topicHref(project.id, n.nodeId)}#notes` : `${base}&view=notes`} className="queue-row !items-start">
              {n.nodeId ? <Plate code={nodes.find((t) => t.id === n.nodeId)?.code ?? null} /> : <span className="tag tag-note mt-0.5">Map</span>}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-medium leading-snug">{n.body}</span>
                <span className="text-[0.8rem] text-ink-2">
                  {n.user}, {fmt.ago(n.createdAt)}
                </span>
              </span>
            </Link>
          ))}
        </Queue>
      </section>

      {c.notes.length > 0 && (
        <details className="panel px-[1.15rem] py-3.5">
          <summary className="font-semibold">How this map was made</summary>
          <ul className="mt-2 max-w-[85ch] list-disc space-y-1 pl-5 text-[0.9333rem] text-ink-2">
            {c.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
            <li>
              The last run took {fmt.secs(summary.durationMs)} and {summary.cost > 0 ? `used ${fmt.money(summary.cost)} of keyword data` : "used free sources only"}.
            </li>
          </ul>
        </details>
      )}
    </div>
  );
}

function ActionIcon({ of }: { of: Action }) {
  const Icon = ACTION_ICON[of];
  return <Icon className="size-4 flex-none text-brand" aria-hidden />;
}

function Card({ title, href, link, children }: { title: string; href: string; link: string; children: ReactNode }) {
  return (
    <section className="panel flex flex-col p-[1.15rem]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="panel-title">{title}</h2>
        <Link href={href} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
          {link}
        </Link>
      </div>
      <div className="flex flex-1 flex-col justify-center">{children}</div>
    </section>
  );
}

function RingWithKey({ parts, icon, href, center, under }: { parts: Part[]; icon: (p: Part) => ReactNode; href: (p: Part) => string; center: string; under: string }) {
  const total = Math.max(1, parts.reduce((s, p) => s + p.value, 0));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-4 sm:gap-x-6">
      <Ring parts={parts}>
        <span>
          <span className="block font-display text-[1.75rem] font-bold leading-none tracking-tight">{center}</span>
          <span className="mt-1 block text-[0.8rem] text-ink-2">{under}</span>
        </span>
      </Ring>
      <ul className="min-w-[150px] flex-1">
        {parts.map((p) => (
          <li key={p.label}>
            <Link href={href(p)} className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[0.9rem] hover:bg-sunken">
              {icon(p)}
              <span className="flex-1 text-ink-2">{p.label}</span>
              <strong className="font-semibold">{p.value}</strong>
              <span className="w-9 text-right text-[0.8267rem] text-ink-3">{Math.round((p.value / total) * 100)}%</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function About({ summary, base, className }: { summary: ViewProps["summary"]; base: string; className: string }) {
  const c = summary.context;
  return (
    <section className={`on-rail relative overflow-hidden rounded-[var(--card)] bg-[radial-gradient(circle_at_100%_0%,oklch(0.5_0.11_157),var(--rail)_70%)] p-[1.15rem] text-rail-ink ${className}`}>
      <h2 className="text-[0.9333rem] font-medium text-rail-dim">What this site is about</h2>
      <p className="mt-1 font-display text-[1.5rem] font-bold leading-tight tracking-tight first-letter:uppercase">{c.centralEntity}</p>
      <p className="mt-2 max-w-[70ch] text-[0.9rem] leading-relaxed text-rail-ink/90">{c.sourceContext}</p>
      <p className="mt-3 text-[0.8667rem] text-rail-dim">
        Not right?{" "}
        <Link href={`${base}&view=settings`} className="font-semibold text-lime underline">
          Correct it in settings
        </Link>
      </p>
    </section>
  );
}

function Queue({ title, open, href, empty, className = "", children }: { className?: string; title: string; open: number | undefined; href: string; empty: string; children: ReactNode }) {
  return (
    <section className={`panel overflow-hidden ${className}`}>
      <div className="panel-head">
        <h2 className="panel-title">{title}</h2>
        <Link href={href} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
          {open === undefined ? "…" : `See all ${fmt.num(open)}`}
        </Link>
      </div>
      <div className="py-1.5">{open === 0 ? <p className="px-[1.15rem] py-2 text-ink-2">{empty}</p> : children}</div>
    </section>
  );
}
