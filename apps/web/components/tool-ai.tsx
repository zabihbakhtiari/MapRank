"use client";

import { CircleCheck, CircleX, LoaderCircle, Minus } from "lucide-react";
import { useState } from "react";
import { fmt, useApi, type MapNode, type OverviewRun, type Project } from "@/lib/api";
import { RunButton, ToolPage, TopicLink, usePoll, usePrices, useTool } from "./tool-kit";
import { Empty, useUrlState } from "./ui";

export function AiOverviewView({ project }: { project: Project }) {
  const tool = useTool<OverviewRun>(project, "overview");
  const { prices, ready } = usePrices();
  const [q, setQ] = useState("");
  const { data: map } = useApi<{ nodes: MapNode[] }>(`/projects/${project.id}/map`);
  const ideas = [...(map?.nodes ?? [])]
    .filter((n) => n.level !== "root")
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 6)
    .map((n) => n.primaryKeyword);
  const run = tool.run;
  usePoll(Boolean(run?.data.pending), tool.reload);
  return (
    <ToolPage
      tool={tool}
      form={
        <form
          className="panel p-[1.15rem]"
          onSubmit={(e) => {
            e.preventDefault();
            void tool.start({ q });
          }}
        >
          <label className="label" htmlFor="ai-q">
            Search to check in Google
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="ai-q" className="field !w-auto min-w-[14rem] flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="for example: how much is scrap copper worth" autoComplete="off" />
            <RunButton busy={Boolean(tool.busy)} disabled={!ready || q.trim().length < 2} price={prices?.overview ?? 0}>
              Check AI Overview
            </RunButton>
          </div>
          {ideas.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[0.8667rem]">
              <span className="text-ink-2">From your map:</span>
              {ideas.map((k) => (
                <button key={k} type="button" className="chip hover:border-ink-3 hover:text-ink" onClick={() => setQ(k)}>
                  {k}
                </button>
              ))}
            </div>
          )}
        </form>
      }
    >
      {run ? (
        <Result project={project} query={run.query} d={run.data} at={run.createdAt} />
      ) : (
        <div className="panel">
          <Empty title="See what Google’s AI answer says">You get the answer, the sites it uses as sources, your place in the results and what to add to your page.</Empty>
        </div>
      )}
    </ToolPage>
  );
}

function Fact({ tone, label, value }: { tone: "good" | "bad" | "wait" | "none"; label: string; value: string }) {
  const Icon = tone === "good" ? CircleCheck : tone === "bad" ? CircleX : tone === "wait" ? LoaderCircle : Minus;
  return (
    <div className="flex items-center gap-3 bg-surface p-[1.15rem]">
      <Icon className={`size-6 flex-none ${tone === "good" ? "text-covered" : tone === "bad" ? "text-gap" : tone === "wait" ? "animate-spin text-ink-3" : "text-ink-3"}`} aria-hidden />
      <div>
        <dt className="text-[0.8667rem] text-ink-2">{label}</dt>
        <dd className="font-semibold">{value}</dd>
      </div>
    </div>
  );
}

function Result({ project, query, d, at }: { project: Project; query: string; d: OverviewRun; at: number }) {
  const { set } = useUrlState();
  const own = (domain: string) => d.own !== null && (domain === d.own || domain.endsWith(`.${d.own}`));
  const waiting = d.pending && d.citedAt === null;
  return (
    <>
      <section className="panel overflow-hidden" aria-label="Result">
        <div className="panel-head">
          <h3 className="panel-title">“{query}”</h3>
          <span className="text-[0.8667rem] text-ink-2">Checked {fmt.ago(at)}</span>
        </div>
        <dl className={`grid gap-px bg-line ${d.own ? "sm:grid-cols-2 wide:grid-cols-4" : "sm:grid-cols-2"}`}>
          <Fact tone={d.overview ? "good" : "none"} label="AI Overview" value={d.overview ? "Shown" : "Not shown"} />
          {d.own && d.overview && <Fact tone={d.citedAt ? "good" : waiting ? "wait" : d.hidden ? "none" : "bad"} label="Your site as a source" value={d.citedAt ? `Yes, number ${d.citedAt}` : waiting ? "Checking, up to 2 minutes" : d.hidden ? `Unsure, ${d.hidden} hidden` : "No"} />}
          {d.own && <Fact tone={d.mine ? "good" : "bad"} label="Your normal position" value={d.mine ? `Number ${d.mine.position}` : "Not in the top 10"} />}
          <div className="bg-surface p-[1.15rem]">
            <dt className="text-[0.8667rem] text-ink-2">Topic on your map</dt>
            <dd className="mt-0.5">
              <TopicLink topic={d.topic} onOpen={(node) => set({ node, panel: "improve" })} />
            </dd>
          </div>
        </dl>
      </section>
      <div className={`grid gap-4 *:min-w-0 lg:grid-cols-2 ${d.overview ? "wide:grid-cols-[1fr_1.35fr_1fr_1fr]" : ""}`}>
        <section className="panel p-[1.15rem]">
          <h3 className="panel-title">What to do</h3>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">
            {d.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {(
            [
              [d.hasPage ? "In the answer, not on your page" : "Points in the answer", d.points],
              [d.hasPage ? "Questions your page does not answer" : "Questions people also ask", d.questionsToAnswer],
            ] as const
          ).map(
            ([title, list]) =>
              list.length > 0 && (
                <div key={title} className="mt-4 border-t border-line pt-3">
                  <h4 className="font-bold">{title}</h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5">
                    {list.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              ),
          )}
        </section>
        {d.overview && (
          <section className="panel p-[1.15rem]">
            <h3 className="panel-title">Google’s answer</h3>
            <div className="mt-2 max-h-[40rem] space-y-1.5 overflow-y-auto">
              {d.overview.lines.map((l, i) => (l.heading ? <h4 key={i} className="pt-2 font-bold">{l.text}</h4> : <p key={i} className="leading-relaxed">{l.text}</p>))}
            </div>
          </section>
        )}
        {d.overview && (
          <section className="panel overflow-hidden">
            <div className="panel-head">
              <h3 className="panel-title">Sources of the answer</h3>
              <span className="text-[0.8667rem] text-ink-2">{d.overview.sources.length}</span>
            </div>
            <Sites rows={d.overview.sources.map((s, i) => ({ ...s, position: i + 1 }))} own={own} pending={d.pending} />
          </section>
        )}
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h3 className="panel-title">Normal results</h3>
            <span className="text-[0.8667rem] text-ink-2">Top {d.organic.length}</span>
          </div>
          <Sites rows={d.organic} own={own} pending={false} />
        </section>
      </div>
      <p className="text-[0.8667rem] text-ink-2">Results change by place and by day. This one is for {project.settings.market.toUpperCase()}, on a computer.</p>
    </>
  );
}

function Sites({ rows, own, pending }: { rows: { position: number; domain: string; url: string; title: string }[]; own: (domain: string) => boolean; pending: boolean }) {
  return (
    <ol className="py-1.5">
      {rows.map((r) => (
        <li key={`${r.position}${r.url}`} className={`flex gap-3 px-[1.15rem] py-2 ${own(r.domain) ? "bg-covered-wash" : ""}`}>
          <span className="w-5 flex-none text-right font-semibold text-ink-2">{r.position}</span>
          <span className="min-w-0">
            <a href={r.url} target="_blank" rel="noreferrer" className="block font-medium leading-snug hover:underline">
              {r.title}
            </a>
            <span className="text-[0.8667rem] text-ink-2">
              {r.domain || (pending ? "Finding the site…" : "Google hides this address")}
              {own(r.domain) && <strong className="text-brand-deep">, your site</strong>}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
