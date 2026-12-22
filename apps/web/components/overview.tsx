"use client";

import { ArrowRight, ArrowUpRight, CircleDashed, FileText, GitMerge, KeyRound, Link2, ListChecks, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ACTION_LABEL, STATUS_LABEL, fmt, useApi, zoneColor, type MapNode, type Queues, type Stats, type Status } from "@/lib/api";
import { INTENTS, Notice, Plate, Ring, StatusDot, type Part } from "./ui";
import type { ViewProps } from "./workspace";

export function Overview({ project, summary }: ViewProps) {
  const base = `/project?id=${project.id}`;
  const { data: map } = useApi<{ nodes: MapNode[] }>(`/projects/${project.id}/map`);
  const { data: q } = useApi<Queues>(`/projects/${project.id}/queues`);
  const { data: stats } = useApi<Stats>(`/projects/${project.id}/stats`);
  const { context: c, counts } = summary;
  const existing = project.mode === "existing";
  const nodes = map?.nodes ?? [];
  const pillars = nodes.filter((n) => n.level === "pillar");
  const of = (list: MapNode[], s: Status) => list.filter((n) => n.status === s).length;
  const rows = pillars.map((p) => {
    const topics = [p, ...nodes.filter((n) => n.parentId === p.id)];
    return { p, total: topics.length, covered: of(topics, "covered"), weak: of(topics, "weak"), gap: of(topics, "gap") };
  });
  const widest = Math.max(1, ...rows.map((r) => r.total));
  const intent: Part[] = INTENTS.map((i) => ({ label: i.label, value: stats?.intent[i.key] ?? 0, color: i.color }));
  const topicTotal = counts.covered + counts.weak + counts.gaps;

  const writeNext = (
    <Queue title="Write next" open={q?.write.open} href={`${base}&view=topics&status=gap`} empty="No gaps left on the map.">
      {q?.write.next.map((t, i) => (
        <Link key={t.id} href={`${base}&view=topics&status=gap&node=${t.id}`} className={`queue-row ${existing && i > 3 ? "max-wide:hidden" : ""}`}>
          <Plate code={t.code} />
          <span className="min-w-0 flex-1 font-medium leading-snug">{t.title}</span>
          {t.volume !== null && <span className="flex-none text-[0.8667rem] text-ink-2">{fmt.num(t.volume)}/mo</span>}
        </Link>
      ))}
    </Queue>
  );

  const depth = stats?.depth && (
    <Card title="Clicks from the home page" href={`${base}&view=pages&tab=deep`} link="Too deep">
      <Columns data={stats.depth} x="clicks" noun="pages" />
    </Card>
  );
  const notes = (short: boolean) => (
    <Queue title="Latest notes" open={q?.notes.total} href={`${base}&view=notes`} empty="No notes yet. Open any topic on the map to add one.">
      {q?.notes.next.slice(0, short ? 4 : 8).map((n) => (
        <Link key={n.id} href={n.nodeId ? `${base}&view=map&node=${n.nodeId}&panel=notes` : `${base}&view=notes`} className="queue-row !items-start">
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
  );

  return (
    <div className="space-y-4">
      {summary.warnings.map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}

      <section aria-label="Key figures" className={`panel grid grid-cols-2 gap-px overflow-hidden bg-line lg:grid-cols-3 ${existing ? "xl:grid-cols-6" : ""}`}>
        {existing && (
          <Metric icon={CircleDashed} label="Topic coverage" value={`${Math.round(summary.coverage * 100)}%`} note="Weak topics count as half" href={`${base}&view=topics&status=covered`} />
        )}
        <Metric icon={FileText} label="Pages to write" value={q && fmt.num(q.write.open)} note={existing ? `${q ? fmt.num(q.improve.open) : "…"} more to improve` : `${counts.pillars} pillars`} href={`${base}&view=topics&status=gap`} />
        {existing && (
          <>
            <Metric icon={ListChecks} label="On-page score" value={q && (q.fixes.score === null ? "–" : `${q.fixes.score}`)} note={`${q ? fmt.num(q.fixes.open) : "…"} things to fix`} href={`${base}&view=improve`} />
            <Metric icon={Link2} label="Links to add" value={q && fmt.num(q.links.open)} note={`${stats ? fmt.num(stats.progress.links) : "…"} already added`} href={`${base}&view=links`} />
            <Metric icon={GitMerge} label="Pages to combine" value={q && fmt.num(q.merges.open)} note={`${fmt.num(counts.pages)} pages read`} href={`${base}&view=merges`} />
          </>
        )}
        <Metric
          icon={KeyRound}
          label={stats?.volume ? "Searches a month" : "Keywords grouped"}
          value={stats && (stats.volume ? fmt.num(stats.volume) : fmt.num(counts.keywords))}
          note={stats?.volume ? `${fmt.num(counts.keywords)} keywords in the map` : `into ${counts.topics} topics`}
          href={`${base}&view=topics&sort=volume`}
        />
        {!existing && <Metric icon={CircleDashed} label="Topics planned" value={fmt.num(counts.topics)} note={`${stats?.progress.topics ?? 0} marked done`} href={`${base}&view=map`} />}
      </section>

      <div className={`grid gap-4 *:min-w-0 lg:grid-cols-2 xl:grid-cols-3 ${existing ? "wide:grid-cols-4" : ""}`}>
        {existing && (
          <Card title="Topic status" href={`${base}&view=map`} link="Open the map">
            <RingWithKey
              parts={[
                { label: "Covered", value: counts.covered, color: "var(--covered)" },
                { label: "Weak", value: counts.weak, color: "var(--weak)" },
                { label: "Gap", value: counts.gaps, color: "var(--gap)" },
              ]}
              icon={(p) => <StatusDot status={p.label.toLowerCase() as Status} />}
              href={(p) => `${base}&view=topics&status=${p.label.toLowerCase()}`}
              center={fmt.num(topicTotal)}
              under="topics"
            />
          </Card>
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
        {existing ? (
          <Card title="Links into each page" href={`${base}&view=pages&sort=inlinks`} link="All pages">
            {stats ? stats.inlinks && <Columns data={stats.inlinks} x="links from other pages" noun="pages" /> : <div className="skeleton h-[148px]" />}
          </Card>
        ) : (
          <About summary={summary} base={base} />
        )}
        {existing ? depth && <div className="hidden wide:contents">{depth}</div> : writeNext}
      </div>

      <div className={`grid gap-4 *:min-w-0 xl:grid-cols-3 ${existing ? "wide:grid-cols-4" : ""}`}>
        <section className="panel overflow-hidden xl:col-span-2">
          <div className="panel-head">
            <h2 className="panel-title">{existing ? "Coverage by pillar" : "The plan by pillar"}</h2>
            {existing && (
              <ul className="flex gap-4 text-[0.8667rem] text-ink-2">
                {(["covered", "weak", "gap"] as Status[]).map((s) => (
                  <li key={s} className="flex items-center gap-1.5">
                    <StatusDot status={s} /> {STATUS_LABEL[s]}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="py-1.5">
            {!map
              ? Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="px-4 py-2">
                    <div className="skeleton h-8" />
                  </div>
                ))
              : rows.map(({ p, total, covered, weak, gap }) => (
                  <Link key={p.id} href={`${base}&view=topics&tab=all&pillar=${p.id}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-[1.15rem] py-2 transition-colors hover:bg-sunken md:grid-cols-[auto_minmax(0,240px)_minmax(0,1fr)_70px]" title={existing ? `${covered} covered, ${weak} weak, ${gap} missing` : `${total} pages`}>
                    <Plate code={p.code} large />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold leading-tight">{p.title}</span>
                      <span className="text-[0.8rem] text-ink-2">{p.section === "core" ? "Core" : "Supporting"}</span>
                    </span>
                    <span className="col-span-3 flex h-2.5 gap-[2px] overflow-hidden rounded-[4px] md:col-span-1 md:col-start-3 md:row-start-1" style={{ width: `${Math.max(8, (total / widest) * 100)}%` }} aria-hidden>
                      {existing ? (
                        <>
                          {covered > 0 && <span className="bg-covered" style={{ flexGrow: covered }} />}
                          {weak > 0 && <span className="bg-weak" style={{ flexGrow: weak }} />}
                          {gap > 0 && <span className="bg-gap" style={{ flexGrow: gap }} />}
                        </>
                      ) : (
                        <span className="flex-1" style={{ background: zoneColor(p.zone) }} />
                      )}
                    </span>
                    <span className="col-start-3 row-start-1 text-right text-[0.8667rem] text-ink-2 md:col-start-4">
                      {existing ? (
                        <>
                          <strong className="text-ink">{covered}</strong> of {total}
                        </>
                      ) : (
                        `${total} pages`
                      )}
                      <span className="sr-only">
                        {" "}
                        covered, {weak} weak, {gap} missing
                      </span>
                    </span>
                  </Link>
                ))}
          </div>
        </section>
        {existing ? (
          <>
            <div className="stack">
              <About summary={summary} base={base} />
              {depth && <div className="wide:hidden">{depth}</div>}
              {writeNext}
            </div>
            <div className="stack max-wide:hidden">{notes(false)}</div>
          </>
        ) : (
          <div className="stack">
            {stats?.difficulty && (
              <Card title="Keyword difficulty" href={`${base}&view=topics&sort=kd`} link="Easiest first">
                <Columns data={stats.difficulty} x="difficulty" noun="topics" />
              </Card>
            )}
            {notes(true)}
          </div>
        )}
      </div>

      {existing && (
        <section aria-label="Work queues" className="grid gap-4 *:min-w-0 lg:grid-cols-2 wide:grid-cols-3">
            <Queue title="Fix next" open={q?.fixes.open} href={`${base}&view=improve`} empty="Nothing to fix on the pages we read.">
              {q?.fixes.next.map((f) => (
                <Link key={f.id} href={f.nodeId ? `${base}&view=improve&node=${f.nodeId}&panel=improve` : `${base}&view=improve`} className="queue-row">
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
            <div className="contents wide:hidden">{notes(true)}</div>
        </section>
      )}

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

function Metric({ icon: Icon, label, value, note, href }: { icon: LucideIcon; label: string; value: string | undefined; note: string; href: string }) {
  return (
    <Link href={href} className="group bg-surface p-[1.15rem] last:odd:col-span-2 lg:last:odd:col-span-1 transition-colors hover:bg-[oklch(0.985_0.006_160)]">
      <span className="flex items-center gap-2 text-[0.8667rem] font-medium text-ink-2">
        <Icon className="size-4 text-brand" aria-hidden />
        {label}
        <ArrowUpRight className="ml-auto size-4 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </span>
      <span className="mt-2 block font-display text-[1.9rem] font-bold leading-none tracking-tight">{value ?? "…"}</span>
      <span className="mt-1.5 block text-[0.8667rem] text-ink-2">{note}</span>
    </Link>
  );
}

function Card({ title, href, link, children }: { title: string; href: string; link: string; children: ReactNode }) {
  return (
    <section className="panel p-[1.15rem]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="panel-title">{title}</h2>
        <Link href={href} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
          {link}
        </Link>
      </div>
      {children}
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

/** One series of counts. The label above each bar is the value, so there is no axis to read. */
function Columns({ data, x, noun }: { data: Record<string, number>; x: string; noun: string }) {
  const items = Object.entries(data);
  const top = Math.max(1, ...items.map(([, v]) => v));
  return (
    <div>
      <ul className="flex h-[122px] items-end gap-3 border-b border-line-strong px-1">
        {items.map(([k, v]) => (
          <li key={k} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end">
            <span className="mb-1 text-[0.8267rem] font-semibold">{fmt.num(v)}</span>
            <span className="w-full max-w-9 rounded-t-[4px] bg-brand transition-colors group-hover:bg-brand-deep" style={{ height: v ? `${Math.max(2, (v / top) * 82)}%` : 0 }} title={`${v} ${noun}: ${k} ${x}`} />
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex gap-3 px-1 text-center text-[0.8rem] leading-tight text-ink-2" aria-hidden>
        {items.map(([k]) => (
          <span key={k} className="min-w-0 flex-1 first-letter:uppercase">
            {k.replace("-", "–")}
          </span>
        ))}
      </div>
      <p className="mt-1 text-center text-[0.8rem] text-ink-3">{x[0].toUpperCase() + x.slice(1)}</p>
    </div>
  );
}

function About({ summary, base }: { summary: ViewProps["summary"]; base: string }) {
  const c = summary.context;
  return (
    <section className="on-rail relative overflow-hidden rounded-[var(--card)] bg-[radial-gradient(circle_at_100%_0%,oklch(0.5_0.11_157),var(--rail)_70%)] p-[1.15rem] text-rail-ink">
      <h2 className="text-[0.9333rem] font-medium text-rail-dim">What this site is about</h2>
      <p className="mt-1 font-display text-[1.5rem] font-bold leading-tight tracking-tight first-letter:uppercase">{c.centralEntity}</p>
      <p className="mt-2 text-[0.9rem] leading-relaxed text-rail-ink/90">{c.sourceContext}</p>
      <p className="mt-3 text-[0.8667rem] text-rail-dim">
        Not right?{" "}
        <Link href={`${base}&view=settings`} className="font-semibold text-lime underline">
          Correct it in settings
        </Link>
      </p>
    </section>
  );
}

function Queue({ title, open, href, empty, children }: { title: string; open: number | undefined; href: string; empty: string; children: ReactNode }) {
  return (
    <section className="panel overflow-hidden">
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
