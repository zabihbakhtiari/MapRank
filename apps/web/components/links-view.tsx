"use client";

import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { LINK_TYPE_LABEL, can, invalidate, useApi, type LinkSuggestion, type Paged } from "@/lib/api";
import { useMe } from "./shell";
import { STATE_TABS, listQuery, type Flash } from "./topics-view";
import { BulkBar, Empty, ExternalUrl, Notice, Pager, Plate, SearchBox, Score, Select, SelectAll, Stamp, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";
import type { ViewProps } from "./workspace";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function Highlight({ text, find }: { text: string; find: string }): ReactNode {
  const at = text.toLowerCase().indexOf(find.toLowerCase());
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded bg-[oklch(0.93_0.12_130)] px-0.5 font-semibold text-ink">{text.slice(at, at + find.length)}</mark>
      {text.slice(at + find.length)}
    </>
  );
}

export function LinksView({ project }: ViewProps) {
  const me = useMe();
  const edit = can(me, "editor");
  const { get, set } = useUrlState();
  const { data, error } = useApi<Paged<LinkSuggestion> & { types: Record<string, number> }>(`/projects/${project.id}/links?${listQuery(get, ["tab", "type", "page_url", "q", "page"])}`);
  const items = data?.items ?? [];
  const sel = useSelection(items.map((l) => l.id));
  const [flash, setFlash] = useState<Flash>(null);
  const [copied, setCopied] = useState("");
  const types = Object.keys(LINK_TYPE_LABEL) as LinkSuggestion["type"][];

  return (
    <div className="space-y-4">
      <p className="text-ink-2">
        {data ? `${data.tabs.all} links in total` : "Loading links"}
        {data && types.some((t) => data.types[t]) && `: ${types.filter((t) => data.types[t]).map((t) => `${data.types[t]} ${LINK_TYPE_LABEL[t].toLowerCase()}`).join(", ")}`}
      </p>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Internal links">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs label="Link progress" value={get("tab") || "open"} onChange={(k) => set({ tab: k === "open" ? null : k, page: null })} tabs={STATE_TABS(data?.tabs)} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-3">
          <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search page or anchor" />
          <Select label="Link type" value={get("type")} onChange={(type) => set({ type, page: null })} options={[{ value: "", label: "Any type" }, ...types.map((t) => ({ value: t, label: LINK_TYPE_LABEL[t] }))]} />
          {get("page_url") && (
            <button className="btn btn-sm" onClick={() => set({ page_url: null, page: null })}>
              Only links for {new URL(get("page_url")).pathname}: show all
            </button>
          )}
        </div>
        {edit && (
          <BulkBar
            projectId={project.id}
            kind="link"
            ids={[...sel.selected]}
            noun="link"
            doneLabel="Mark added"
            onDone={(text, ok) => {
              setFlash({ text, ok });
              if (ok) sel.clear();
              invalidate(`/projects/${project.id}`);
            }}
          />
        )}
        {!data ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <Empty title={get("q") || get("type") ? "No link matches these filters" : "Nothing in this tab"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[980px]">
              <thead>
                <tr>
                  {edit && (
                    <th className="w-9">
                      <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select all links on this page" />
                    </th>
                  )}
                  <th className="w-[24%]">On this page</th>
                  <th className="w-[24%]">Link to</th>
                  <th>Anchor text and place</th>
                  <th className="num">Score</th>
                </tr>
              </thead>
              <tbody>
                {items.map((l) => (
                  <tr key={l.id} data-selected={sel.selected.has(l.id)}>
                    {edit && (
                      <td>
                        <input type="checkbox" className="check" checked={sel.selected.has(l.id)} onChange={() => sel.toggle(l.id)} aria-label={`Select link from ${l.fromTitle} to ${l.toTitle}`} />
                      </td>
                    )}
                    <PageCell code={l.fromCode} title={l.fromTitle} url={l.from} />
                    <PageCell code={l.toCode} title={l.toTitle} url={l.to} />
                    <td>
                      <span className="flex flex-wrap items-center gap-2">
                        <strong>{l.anchor}</strong>
                        <button
                          className="btn btn-quiet !h-7 !px-1.5"
                          aria-label={`Copy link HTML for ${l.anchor}`}
                          title="Copy as HTML link"
                          onClick={async () => {
                            await navigator.clipboard.writeText(`<a href="${esc(l.to)}">${esc(l.anchor)}</a>`);
                            setCopied(l.id);
                            setTimeout(() => setCopied(""), 1500);
                          }}
                        >
                          {copied === l.id ? <Check /> : <Copy />}
                        </button>
                        <span className="chip">{LINK_TYPE_LABEL[l.type]}</span>
                        <Stamp state={l.state} />
                      </span>
                      {l.snippet && (
                        <span className="mt-1 block text-[0.9333rem]">
                          <Highlight text={l.snippet} find={l.anchor} />
                        </span>
                      )}
                      {l.altAnchors.length > 0 && <span className="mt-1 block text-[0.8667rem] text-ink-2">Or: {l.altAnchors.join(", ")}</span>}
                      <span className="mt-1 block text-[0.8667rem] text-ink-2">{l.reason}</span>
                    </td>
                    <td className="num">
                      <Score value={l.score} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun="links" onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}

function PageCell({ code, title, url }: { code: string | null; title: string; url: string }) {
  return (
    <td>
      <span className="flex gap-2.5">
        <Plate code={code} />
        <span className="min-w-0">
          <span className="block font-semibold leading-snug">{title}</span>
          <ExternalUrl url={url} />
        </span>
      </span>
    </td>
  );
}
