"use client";

import { useState } from "react";
import { API, fmt, type KeywordRun, type Project } from "@/lib/api";
import { KeywordTable, RunButton, ToolPage, usePrices, useTool } from "./tool-kit";
import { Empty } from "./ui";

export function KeywordsView({ project }: { project: Project }) {
  const tool = useTool<KeywordRun>(project, "keywords");
  const { prices, ready } = usePrices();
  const [q, setQ] = useState("");
  const run = tool.run;
  return (
    <ToolPage
      tool={tool}
      form={
        <form
          className="panel p-[1.15rem]"
          onSubmit={(e) => {
            e.preventDefault();
            void tool.start({ q }, "free");
          }}
        >
          <label className="label" htmlFor="kw-q">
            Word or phrase
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="kw-q" className="field !w-auto min-w-[14rem] flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder={project.mode === "new" ? project.seed : "for example: copper pipe"} autoComplete="off" />
            <RunButton busy={tool.busy === "free"} disabled={q.trim().length < 2 || Boolean(tool.busy)} price={null} primary={false}>
              Find ideas
            </RunButton>
            <RunButton busy={tool.busy === "paid"} disabled={!ready || q.trim().length < 2 || Boolean(tool.busy)} price={prices?.keywords ?? 0} onClick={() => tool.start({ q, paid: true }, "paid")}>
              Ideas with search numbers
            </RunButton>
          </div>
          <p className="hint">Free ideas come from autocomplete. The paid search adds searches a month, difficulty and cost per click for up to 200 keywords.</p>
        </form>
      }
    >
      {run ? (
        <>
          {run.data.volume !== null && (
            <p className="text-ink-2">
              About <strong className="text-ink">{fmt.num(run.data.volume)}</strong> searches a month around “{run.query}”, counting close variants once.
            </p>
          )}
          <KeywordTable key={run.id} keywords={run.data.keywords} paid={run.data.paid} title={`Keywords for “${run.query}”`} exportHref={`${API}/projects/${project.id}/runs/${run.id}/export`} />
        </>
      ) : (
        <div className="panel">
          <Empty title="Look up what people search for">Each keyword shows whether your map already covers it.</Empty>
        </div>
      )}
    </ToolPage>
  );
}
