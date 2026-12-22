"use client";

import { Archive, Check, ChevronLeft, ChevronRight, CircleCheck, CircleHelp, CircleX, LoaderCircle, RotateCcw, SearchCheck, TriangleAlert, Waypoints } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ACTION_LABEL, NO_VOLUME, can, fmt, invalidate, post, topicHref, useApi, type Advice, type ItemState, type MapKeyword, type MapNode, type NodeBrief, type Note, type Paged, type Places, type Project, type SerpCheck, type TopicDetail } from "@/lib/api";
import { DecisionPanel } from "./decision";
import { CopyButton, Improve } from "./improve";
import { NoteForm, NoteItem } from "./notes";
import { ACTION_ICON, EvidenceList, Sure, Volume, localHead, wideHead } from "./quality";
import { sectionHref } from "./sections";
import { useMe } from "./shell";
import { usePrices, useRows } from "./tool-kit";
import { Empty, ExternalUrl, IntentBadge, Kd, Notice, Pager, Plate, Score, Stamp, StatusChip, useUrlState } from "./ui";

const KIND: Record<string, string> = { core: "Core topic", supporting: "Supporting topic", informational: "Answers a question", commercial: "Helps people choose", local: "Local topic" };

export function TopicPage() {
  const { get } = useUrlState();
  const id = get("id");
  const nodeId = get("node");
  const { data: p, error: lost } = useApi<{ project: Project }>(id ? `/projects/${id}` : null);
  const { data, error } = useApi<TopicDetail>(id && nodeId ? `/projects/${id}/topics/${nodeId}` : null);
  const { data: map } = useApi<{ nodes: MapNode[] }>(id ? `/projects/${id}/map` : null);
  if (!id || !nodeId || error || lost)
    return (
      <Empty title={lost ?? error ?? "No topic selected"}>
        <p>It may have been removed by a later update of the map.</p>
        <Link href={id ? sectionHref(id, "topics") : "/"} className="btn mt-3">
          {id ? "See all topics" : "See all projects"}
        </Link>
      </Empty>
    );
  if (!data || !p || data.node.id !== nodeId)
    return (
      <div className="page space-y-4" aria-label="Loading topic">
        <div className="skeleton h-28 w-full !rounded-2xl" />
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="skeleton h-96 !rounded-2xl" />
          <div className="skeleton h-96 !rounded-2xl" />
        </div>
      </div>
    );
  return <Topic key={nodeId} project={p.project} data={data} nodes={map?.nodes ?? []} />;
}

function Topic({ project, data, nodes }: { project: Project; data: TopicDetail; nodes: MapNode[] }) {
  const edit = can(useMe(), "editor");
  const [error, setError] = useState<string | null>(null);
  const n = data.node;
  const a = n.advice;
  const existing = project.mode === "existing";

  // links such as #notes point at parts that only exist once the topic is loaded
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !window.location.hash) return;
    jumped.current = true;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);

  const pillars = nodes.filter((x) => x.level === "pillar");
  const order = [...nodes.filter((x) => x.level === "root"), ...pillars.flatMap((q) => [q, ...nodes.filter((x) => x.parentId === q.id && x.level === "cluster")])];
  const at = order.findIndex((x) => x.id === n.id);
  const near = (by: number) => (at < 0 ? undefined : order[at + by]);
  async function mark(state: ItemState) {
    try {
      await post(`/projects/${project.id}/state`, { kind: "topic", ids: [n.id], state });
      setError(null);
      invalidate(`/projects/${project.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const best = n.keywords.reduce<MapKeyword | null>((b, k) => (k.rankPos && (!b?.rankPos || k.rankPos < b.rankPos) ? k : b), null);
  const step = (to: MapNode | undefined, label: string, Icon: typeof ChevronLeft) =>
    to ? (
      <Link className="btn !w-9 !px-0" href={topicHref(project.id, to.id)} aria-label={`${label}: ${to.code} ${to.title}`} title={`${label}: ${to.title}`} scroll>
        <Icon />
      </Link>
    ) : (
      <span className="btn !w-9 !px-0 opacity-40" aria-hidden>
        <Icon />
      </span>
    );

  return (
    <article className="page space-y-4" aria-label={n.title}>
      <header className="panel overflow-hidden">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4 p-[1.15rem]">
          <div className="flex min-w-[min(100%,20rem)] flex-1 items-start gap-3.5">
            <Plate code={n.code} large />
            <div className="min-w-0">
              <h2 className="text-[1.6rem] font-semibold leading-tight tracking-[-0.025em]">{n.title}</h2>
              <p className="mt-1 text-ink-2">
                {n.level === "root" ? (
                  "Home page"
                ) : n.level === "pillar" ? (
                  `Pillar page with ${data.children.length} ${data.children.length === 1 ? "topic" : "topics"}`
                ) : (
                  <>
                    Topic in{" "}
                    {data.parent ? (
                      <Link href={topicHref(project.id, data.parent.id)} className="font-medium text-brand-deep hover:underline">
                        {data.parent.title}
                      </Link>
                    ) : (
                      "the map"
                    )}
                  </>
                )}
                , {n.section === "core" ? "core section" : "supporting section"}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {existing && <StatusChip status={n.status} />}
                <span className="chip">
                  <IntentBadge intent={n.intent} full />
                </span>
                <span className="chip">{n.pageType}</span>
                {n.kind && <span className="chip">{KIND[n.kind]}</span>}
                {n.place && <span className="chip">About {n.place}</span>}
                <Stamp state={n.state} />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {step(near(-1), "Previous topic", ChevronLeft)}
            {step(near(1), "Next topic", ChevronRight)}
            <Link className="btn" href={`${sectionHref(project.id, "map")}&node=${n.id}`}>
              <Waypoints /> Show on the map
            </Link>
            {n.level !== "root" &&
              edit &&
              (n.state === "open" ? (
                <>
                  <button className="btn" onClick={() => mark("dismissed")}>
                    <Archive /> Dismiss
                  </button>
                  <button className="btn btn-primary" onClick={() => mark("done")}>
                    <Check /> Mark done
                  </button>
                </>
              ) : (
                <button className="btn" onClick={() => mark("open")}>
                  <RotateCcw /> Put back in the queue
                </button>
              ))}
          </div>
        </div>
        <Figures n={n} places={data.places} best={best} existing={existing} />
      </header>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid items-start gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] wide:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
        <div className="space-y-4">
          {a ? <WhatToDo a={a} label={data.labels.action[a.action]} gap={data.labels.gap[a.gap]} /> : <OldMap project={project} />}
          <Keywords rows={n.keywords} count={n.keywordCount} places={data.places} />
          <section id="improvements" className="panel scroll-mt-4 overflow-hidden" aria-label="Improvements">
            <Head title={n.matchedUrl ? "Improvements on the page" : "Plan for the page"} />
            <Improve project={project} nodeId={n.id} />
          </section>
        </div>
        <div className="space-y-4 *:min-w-0 wide:contents">
          <div className="space-y-4">
          {edit && n.level !== "root" && a && (
            <section className="panel overflow-hidden" aria-label="Your decision">
              <Head title="Your decision" />
              <div className="p-[1.15rem]">
                <DecisionPanel project={project} node={n} decision={n.decision} labels={data.labels.action} hasSite={data.hasSite} />
              </div>
            </section>
          )}
          {data.page && <PageNow page={data.page} />}
          <GoogleCheck project={project} nodeId={n.id} serp={n.serp} edit={edit} />
          {!data.page && <FromAudit project={project} checks={data.checks} />}
          </div>
          <div className="space-y-4">
            <Side project={project} data={data} />
          </div>
        </div>
      </div>
    </article>
  );
}

const Head = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="panel-head">
    <h3 className="panel-title">{title}</h3>
    {children}
  </div>
);

function Figures({ n, places, best, existing }: { n: MapNode; places: Places; best: MapKeyword | null; existing: boolean }) {
  const local = localHead(places);
  const cells: [string, ReactNode, string][] = [
    ...(local ? ([[local, <Volume key="l" value={n.local ?? null} />, "a month, all wordings"]] as [string, ReactNode, string][]) : []),
    [wideHead(places), <Volume key="w" value={n.volume} />, n.volume === null ? "Not looked up yet" : "a month, all wordings"],
    ["Difficulty", n.kd === null ? <span className="text-ink-3">Unknown</span> : <Kd value={n.kd} />, "from 0 to 100"],
    ["Priority", <Score key="p" value={n.priority} />, n.band ? `Priority group ${n.band}` : "from 0 to 100"],
    ...(existing ? ([["Best position", best?.rankPos ?? <span className="text-ink-3">None</span>, best ? `for “${best.kw}”` : "No keyword in the top 100"]] as [string, ReactNode, string][]) : []),
    ...(n.advice ? ([["Confidence", <Sure key="c" value={n.advice.confidence} />, `${n.advice.evidence.length} ${n.advice.evidence.length === 1 ? "fact" : "facts"} behind it`]] as [string, ReactNode, string][]) : []),
  ];
  return (
    <dl className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-3 lg:flex">
      {cells.map(([k, v, note]) => (
        <div key={k} className="min-w-0 flex-1 bg-surface px-[1.15rem] py-3">
          <dt className="truncate text-[0.8267rem] text-ink-2" title={k}>
            {k}
          </dt>
          <dd className="mt-1 flex min-h-7 items-center text-[1.15rem] font-semibold tracking-tight">{v}</dd>
          <dd className="truncate text-[0.8rem] text-ink-2" title={note}>
            {note}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OldMap({ project }: { project: Project }) {
  return (
    <Notice tone="warn">
      This map was made before the accuracy checks, so there is no advice with proof for this topic yet.{" "}
      <Link href={sectionHref(project.id, "overview")} className="font-semibold text-brand-deep underline">
        Update the map for free
      </Link>{" "}
      to add it.
    </Notice>
  );
}

function WhatToDo({ a, label, gap }: { a: Advice; label: string; gap: string }) {
  const Icon = ACTION_ICON[a.action];
  return (
    <section className="panel overflow-hidden" aria-label="What to do">
      <Head title="What to do">
        <Sure value={a.confidence} full />
      </Head>
      <div className="space-y-5 p-[1.15rem]">
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 flex-none place-items-center rounded-xl bg-brand-wash text-brand-deep" aria-hidden>
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[1.2rem] font-semibold leading-tight tracking-tight">{label}</p>
            <p className="mt-0.5 text-[0.8667rem] text-ink-2">{gap}</p>
            <p className="mt-2 max-w-[75ch]">{a.reason}</p>
            {a.target && (
              <p className="mt-2 text-ink-2">
                Page: {a.targetTitle && <span className="font-medium text-ink">{a.targetTitle} </span>}
                <ExternalUrl url={a.target} />
              </p>
            )}
          </div>
        </div>
        {a.review && (
          <Notice tone="warn">
            <span className="font-semibold">Look at this first.</span> {a.review}
          </Notice>
        )}
        {a.missing.length > 0 && (
          <div>
            <div className="flex items-center justify-between gap-3">
              <h4 className="font-semibold">Wording the page does not use yet</h4>
              <CopyButton text={a.missing.join("\n")} label="Copy the list" />
            </div>
            <ul className="mt-1.5 flex flex-wrap gap-2">
              {a.missing.map((m) => (
                <li key={m} className="rounded-lg bg-sunken px-2.5 py-1.5">
                  {m}
                </li>
              ))}
            </ul>
          </div>
        )}
        {a.faq && (
          <div>
            <div className="flex items-center justify-between gap-3">
              <h4 className="font-semibold">Question to answer</h4>
              <CopyButton text={[a.faq.question, ...a.faq.outline.map((o) => `- ${o}`)].join("\n")} />
            </div>
            <div className="mt-1.5 rounded-xl bg-sunken px-4 py-3">
              <p className="font-medium">{a.faq.question}</p>
              {a.faq.outline.length > 0 && (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink-2">
                  {a.faq.outline.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        <div className={`grid gap-x-8 gap-y-5 ${a.asked?.length ? "lg:grid-cols-2" : ""}`}>
          {a.asked && a.asked.length > 0 && (
            <div>
              <h4 className="mb-2 font-semibold">Does it need its own page?</h4>
              <ul className="space-y-2">
                {a.asked.map((q) => {
                  const Mark = q.ok === null ? CircleHelp : q.ok ? CircleCheck : CircleX;
                  return (
                    <li key={q.q} className="flex items-start gap-2.5">
                      <Mark className={`mt-0.5 size-4 flex-none ${q.ok === null ? "text-ink-3" : q.ok ? "text-covered" : "text-gap"}`} aria-label={q.ok === null ? "Not known" : q.ok ? "Yes" : "No"} />
                      <span>
                        <span className="font-medium">{q.q}</span>
                        <span className="block text-[0.8667rem] text-ink-2">{q.note}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {a.evidence.length > 0 && (
            <div>
              <h4 className="mb-2 font-semibold">What this is based on</h4>
              <EvidenceList items={a.evidence} wide={!a.asked?.length} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Keywords({ rows, count, places }: { rows: MapKeyword[]; count: number; places: Places }) {
  const local = localHead(places);
  const list = useRows(rows, String(rows.length));
  return (
    <section className="panel overflow-hidden" aria-label="Keywords">
      <Head title={`Keywords this topic should answer (${count})`}>
        <CopyButton text={rows.map((k) => k.kw).join("\n")} label="Copy all" />
      </Head>
      {rows.length === 0 ? (
        <p className="px-[1.15rem] py-4 text-ink-2">No keyword belongs to this topic. It holds its topics together.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl tbl-mid min-w-[560px]">
            <thead>
              <tr>
                <th>Keyword</th>
                <th>Intent</th>
                {local && <th className="num !whitespace-normal">{local}</th>}
                <th className="num !whitespace-normal">{wideHead(places)}</th>
                <th className="num">Difficulty</th>
                <th className="num">Your position</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((k) => (
                <tr key={k.kw}>
                  <td className="font-medium">{k.kw}</td>
                  <td>
                    <IntentBadge intent={k.intent} />
                  </td>
                  {local && (
                    <td className="num">
                      <Volume value={k.local ?? null} short />
                    </td>
                  )}
                  <td className="num">
                    <Volume value={k.volume} short />
                  </td>
                  <td className="num">
                    <Kd value={k.kd} />
                  </td>
                  <td className="num">{k.rankPos ?? <span className="text-ink-3">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.pages > 1 && <Pager {...list} noun="keywords" />}
      {rows.some((k) => k.volume === null || k.local === null) && <p className="border-t border-line px-[1.15rem] py-2.5 text-[0.8267rem] text-ink-2">A dash means “{NO_VOLUME.toLowerCase()}”. It does not mean nobody searches for it.</p>}
    </section>
  );
}

function PageNow({ page }: { page: NonNullable<TopicDetail["page"]> }) {
  const facts: [string, string | number][] = [
    ["Words", fmt.num(page.wordCount)],
    ["Links in", fmt.num(page.inlinks)],
    ["Links out", fmt.num(page.outlinks)],
    ["Clicks from home", page.depth < 0 ? "–" : page.depth],
    ["Keywords ranking", fmt.num(page.rankedKeywords)],
    ["In Google", page.noindex ? "Hidden" : "Allowed"],
  ];
  const text: [string, string][] = [
    ["Title", page.title],
    ["Main heading", page.h1],
    ["Meta description", page.metaDescription],
  ];
  return (
    <section className="panel overflow-hidden" aria-label="The page now">
      <Head title="The page now">
        <ExternalUrl url={page.url} />
      </Head>
      <dl className="grid grid-cols-3 gap-px border-b border-line bg-line">
        {facts.map(([k, v]) => (
          <div key={k} className="bg-surface px-[1.15rem] py-2.5">
            <dt className="text-[0.8rem] text-ink-2">{k}</dt>
            <dd className="font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-3 p-[1.15rem]">
        <dl className="space-y-2.5">
          {text.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[0.8267rem] text-ink-2">
                {k}
                {v && `, ${v.length} characters`}
              </dt>
              <dd className={v ? "leading-snug" : "font-semibold text-danger"}>{v || "Missing"}</dd>
            </div>
          ))}
        </dl>
        {page.h2.length > 0 && (
          <details>
            <summary className="font-semibold text-brand-deep">
              {page.h2.length} {page.h2.length === 1 ? "subheading" : "subheadings"}
            </summary>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
              {page.h2.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

/** The first ten results for the main keyword. This is the strongest proof there is, so it can be bought for one topic at a time. */
function GoogleCheck({ project, nodeId, serp, edit }: { project: Project; nodeId: string; serp: SerpCheck | undefined; edit: boolean }) {
  const { ready } = usePrices();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function check() {
    setBusy(true);
    try {
      await post(`/projects/${project.id}/topics/${nodeId}/google`);
      setError(null);
      invalidate(`/projects/${project.id}`);
      invalidate("/health");
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <section className="panel overflow-hidden" aria-label="Google results">
      <Head title="On Google">
        {edit && (
          <button className="btn btn-sm" disabled={busy || !ready} onClick={check} title={ready ? undefined : "Needs DataForSEO keys"}>
            {busy ? <LoaderCircle className="animate-spin" /> : <SearchCheck />} {serp ? "Check again" : "Check now"} <span className="rounded bg-sunken px-1.5 py-1 text-[0.8rem]">about $0.004</span>
          </button>
        )}
      </Head>
      <div className="p-[1.15rem]">
        {error && <Notice tone="error">{error}</Notice>}
        {serp ? (
          <>
            <p className="text-ink-2">
              “{serp.keyword}” in {serp.place}, {fmt.ago(serp.at)}.{" "}
              <span className="font-medium text-ink">{serp.own ? `You are number ${serp.own.position}.` : "You are not in the first ten."}</span>
              {serp.shared !== null && serp.against && ` ${serp.shared} of the ten results are the same as for “${serp.against}”.`}
            </p>
            <ol className="mt-3 space-y-1.5">
              {serp.top.map((r) => (
                <li key={r.position} className="flex items-start gap-2.5">
                  <span className="mt-0.5 w-5 flex-none text-right text-[0.8667rem] font-semibold tabular-nums text-ink-2">{r.position}</span>
                  <a href={r.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 hover:underline">
                    <span className="block truncate font-medium leading-tight">{r.title}</span>
                    <span className="block truncate text-[0.8rem] text-ink-2">{r.domain}</span>
                  </a>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="text-ink-2">See who is in the first ten for the main keyword, and whether Google treats it as its own subject.</p>
        )}
      </div>
    </section>
  );
}

function FromAudit({ project, checks }: { project: Project; checks: TopicDetail["checks"] }) {
  if (!checks.length) return null;
  return (
    <section className="panel overflow-hidden" aria-label="Map audit">
      <Head title="From the map audit">
        <Link href={sectionHref(project.id, "audit")} className="text-[0.8667rem] font-semibold text-brand-deep hover:underline">
          Open the audit
        </Link>
      </Head>
      <ul className="space-y-3 p-[1.15rem]">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2.5">
            <TriangleAlert className={`mt-0.5 size-4 flex-none ${c.state === "fail" ? "text-gap" : "text-weak"}`} aria-label={c.state === "fail" ? "Needs work" : "Could be better"} />
            <span>
              <span className="font-medium">{c.title}</span>
              <span className="block text-[0.8667rem] text-ink-2">{c.note ?? c.fix}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Links shown before the rest folds away. A pillar can have dozens. */
const SHOWN = 8;
function Side({ project, data }: { project: Project; data: TopicDetail }) {
  const { node: n, merges, checks } = data;
  const row = (b: NodeBrief) => (
    <li key={b.id}>
      <Link href={topicHref(project.id, b.id)} className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 hover:bg-sunken">
        <Plate code={b.code} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium leading-snug">{b.title}</span>
          <span className="text-[0.8267rem] text-ink-2">Link text: {b.anchor}</span>
        </span>
      </Link>
    </li>
  );
  const links = (title: string, items: NodeBrief[]) =>
    items.length > 0 && (
      <section className="panel overflow-hidden" aria-label={title}>
        <Head title={title} />
        <ul className="p-2">{items.slice(0, SHOWN).map(row)}</ul>
        {items.length > SHOWN && (
          <details className="border-t border-line px-2 py-2">
            <summary className="px-2.5 text-[0.9rem] font-semibold text-brand-deep">{items.length - SHOWN} more</summary>
            <ul>{items.slice(SHOWN).map(row)}</ul>
          </details>
        )}
      </section>
    );
  return (
    <>
      <Notes project={project} nodeId={n.id} total={data.noteCount} />
      {data.page && <FromAudit project={project} checks={checks} />}
      {(merges.length > 0 || n.competingUrls.length > 0) && (
        <section className="panel overflow-hidden" aria-label="Overlaps">
          <Head title="Other pages on the same topic" />
          <ul className="space-y-2.5 p-[1.15rem]">
            {merges.map((m) => (
              <li key={m.id}>
                <Link href={`${sectionHref(project.id, "merges")}&q=${encodeURIComponent(m.keepTitle)}`} className="font-semibold text-brand-deep hover:underline">
                  {ACTION_LABEL[m.action]} {m.count} pages
                </Link>
                <span className="block text-[0.8667rem] text-ink-2">{m.keep ? "Keep this page." : `Keep “${m.keepTitle}”.`}</span>
              </li>
            ))}
            {n.competingUrls.map((u) => (
              <li key={u}>
                <ExternalUrl url={u} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {links("Link to this page from", data.linkFrom)}
      {links("Link from this page to", data.linkTo)}
      {n.level === "pillar" && data.children.length > 0 && links("Topics in this pillar", data.children)}
    </>
  );
}

function Notes({ project, nodeId, total }: { project: Project; nodeId: string; total: number }) {
  const edit = can(useMe(), "editor");
  const [page, setPage] = useState(1);
  const { data, error } = useApi<Paged<Note>>(`/projects/${project.id}/notes?node=${nodeId}&page=${page}`);
  return (
    <section id="notes" className="panel scroll-mt-4 overflow-hidden" aria-label="Notes">
      <Head title={total ? `Notes (${total})` : "Notes"} />
      {edit && (
        <div className="p-[1.15rem]">
          <NoteForm projectId={project.id} nodeId={nodeId} placeholder="Write a note about this topic" />
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {!edit && data?.total === 0 && <p className="px-[1.15rem] py-4 text-ink-2">No notes on this topic yet.</p>}
      {data && data.total > 0 && (
        <ul className={`divide-y divide-line ${edit ? "border-t border-line" : ""}`}>
          {data.items.map((note) => (
            <NoteItem key={note.id} projectId={project.id} note={note} />
          ))}
        </ul>
      )}
      {data && data.pages > 1 && <Pager page={data.page} pages={data.pages} total={data.total} noun="notes" onPage={setPage} />}
    </section>
  );
}
