"use client";

import { ArrowRight, ArrowUpRight, ChevronDown, CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { topicHref, useApi, type AuditCheck, type AuditState, type MapAudit, type Project } from "@/lib/api";
import { ScoreRing } from "./improve";
import { SECTIONS, sectionHref } from "./sections";
import { Empty, ExternalUrl, Notice, Plate, TableSkeleton, Tabs, useUrlState } from "./ui";

const GUIDES = { Ahrefs: "https://ahrefs.com/blog/seo-topical-map/", SensAI: "https://sensai.io/brain/semantic-seo/topical-map/" };
const LOOK: Record<AuditState, [LucideIcon, string, string]> = {
  fail: [CircleX, "Needs work", "text-gap"],
  warn: [TriangleAlert, "Could be better", "text-weak"],
  pass: [CircleCheck, "Good", "text-covered"],
  skip: [CircleDashed, "Not checked", "text-ink-3"],
};
const ORDER: AuditState[] = ["fail", "warn", "pass", "skip"];

/** The map held against the rules of two public guides, one line for each rule. */
export function AuditView({ project }: { project: Project }) {
  const { get, set } = useUrlState();
  const { data, error } = useApi<MapAudit>(`/projects/${project.id}/audit`);
  if (!data) return error ? <Notice tone="error">{error}</Notice> : <div className="panel"><TableSkeleton /></div>;
  const tab = (["todo", ...ORDER].includes(get("tab")) ? get("tab") : get("tab") === "all" ? "all" : "todo") as AuditState | "todo" | "all";
  const group = data.groups.find((g) => g.id === get("group"));
  const inTab = (c: AuditCheck) => tab === "all" || (tab === "todo" ? c.state === "fail" || c.state === "warn" : c.state === tab);
  const checks = data.checks.filter((c) => inTab(c) && (!group || c.group === group.id)).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.weight - a.weight);
  return (
    <div className="space-y-4">
      <section className="panel grid overflow-hidden lg:grid-cols-[20rem_minmax(0,1fr)]" aria-label="Score">
        <div className="flex items-center gap-4 p-[1.15rem] max-lg:border-b lg:border-r border-line">
          {data.score !== null && <ScoreRing score={data.score} size={96} />}
          <div>
            <h3 className="panel-title">Map score</h3>
            <p className="mt-1 text-[0.9rem] text-ink-2">
              {data.counts.pass} of {data.counts.pass + data.counts.warn + data.counts.fail} rules are met. The rules come from the topical map guides of{" "}
              <a href={GUIDES.Ahrefs} target="_blank" rel="noreferrer" className="font-medium text-brand-deep underline">
                Ahrefs
              </a>{" "}
              and{" "}
              <a href={GUIDES.SensAI} target="_blank" rel="noreferrer" className="font-medium text-brand-deep underline">
                SensAI
              </a>
              .
            </p>
          </div>
        </div>
        <ul className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
          {data.groups.map((g) => {
            const on = group?.id === g.id;
            return (
              <li key={g.id} className="bg-surface">
                <button aria-pressed={on} className={`block h-full w-full px-[1.15rem] py-3 text-left ${on ? "bg-brand-wash" : "hover:bg-sunken"}`} onClick={() => set({ group: on ? null : g.id })}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold">{g.label}</span>
                    <span className="font-semibold tabular-nums">{g.score === null ? "–" : g.score}</span>
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${g.score ?? 0}%` }} />
                  </span>
                  <span className="mt-1.5 block text-[0.8267rem] leading-snug text-ink-2">{g.about}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="panel overflow-hidden" aria-label="Rules">
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
          <Tabs
            label="Result"
            value={tab}
            onChange={(k) => set({ tab: k === "todo" ? null : k })}
            tabs={[
              { key: "todo", label: "To work on", count: data.counts.fail + data.counts.warn },
              { key: "pass", label: "Good", count: data.counts.pass },
              ...(data.counts.skip ? [{ key: "skip", label: "Not checked", count: data.counts.skip }] : []),
              { key: "all", label: "All rules", count: data.checks.length },
            ]}
          />
          {group && (
            <button className="btn btn-sm" onClick={() => set({ group: null })}>
              Only {group.label.toLowerCase()}. Show all
            </button>
          )}
        </div>
        {checks.length === 0 ? <Empty title={tab === "todo" ? "Nothing to work on here" : "No rule in this tab"} /> : <ul className="divide-y divide-line">{checks.map((c) => <Check key={c.id} c={c} project={project} />)}</ul>}
      </section>
    </div>
  );
}

function Check({ c, project }: { c: AuditCheck; project: Project }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [Icon, word, color] = LOOK[c.state];
  const section = c.view ? SECTIONS.find((s) => s.key === c.view!.split("&")[0]) : null;
  const shown = all ? c.items : c.items.slice(0, 8);
  return (
    <li>
      <button className="flex w-full items-start gap-3 px-[1.15rem] py-3.5 text-left hover:bg-[oklch(0.985_0.006_160)]" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon className={`mt-0.5 size-5 flex-none ${color}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-semibold">{c.title}</span>
          <span className="mt-0.5 block max-w-[95ch] text-ink-2">{c.seen}</span>
        </span>
        <span className="mt-0.5 hidden flex-none text-[0.8667rem] text-ink-2 sm:block">{word}</span>
        <ChevronDown className={`mt-1 size-4 flex-none text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div className="grid gap-x-10 gap-y-4 px-[1.15rem] pb-5 pl-[3.15rem] lg:grid-cols-2">
          <dl className="space-y-3">
            {c.fix && (
              <div>
                <dt className="text-[0.8667rem] text-ink-2">What to do</dt>
                <dd className="max-w-[70ch] font-medium">{c.fix}</dd>
              </div>
            )}
            <div>
              <dt className="text-[0.8667rem] text-ink-2">The rule</dt>
              <dd className="max-w-[70ch]">{c.rule}</dd>
              <dd className="mt-1 flex flex-wrap gap-x-3 text-[0.8667rem]">
                {(c.source === "Both" ? (["Ahrefs", "SensAI"] as const) : [c.source]).map((s) => (
                  <a key={s} href={GUIDES[s as "Ahrefs"]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-deep hover:underline">
                    {s} guide <ArrowUpRight className="size-3.5" aria-hidden />
                  </a>
                ))}
                {c.ours && <span className="text-ink-2">The exact number is our own choice.</span>}
              </dd>
            </div>
            {section && c.view && (
              <Link href={`${sectionHref(project.id, section.key)}${c.view.includes("&") ? c.view.slice(c.view.indexOf("&")) : ""}`} className="btn btn-sm">
                Open {section.label} <ArrowRight />
              </Link>
            )}
          </dl>
          {c.items.length > 0 && (
            <div>
              <p className="mb-1.5 text-[0.8667rem] text-ink-2">{c.total > c.items.length ? `The first ${c.items.length} of ${c.total}` : c.total === 1 ? "Found here" : `${c.total} found`}</p>
              <ul className="space-y-1.5">
                {shown.map((i, n) => (
                  <li key={n} className="flex items-start gap-2.5">
                    {i.code && <Plate code={i.code} />}
                    <span className="min-w-0">
                      {i.nodeId ? (
                        <Link href={topicHref(project.id, i.nodeId)} className="font-medium text-brand-deep hover:underline">
                          {i.title}
                        </Link>
                      ) : (
                        <span className="font-medium">{i.title}</span>
                      )}{" "}
                      {i.url && <ExternalUrl url={i.url} />}
                      {i.note && <span className="block text-[0.8667rem] text-ink-2">{i.note}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {c.items.length > 8 && (
                <button className="btn btn-sm mt-2.5" onClick={() => setAll(!all)}>
                  {all ? "Show fewer" : `Show all ${c.items.length}`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
