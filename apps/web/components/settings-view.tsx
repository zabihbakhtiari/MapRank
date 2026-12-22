"use client";

import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, can, fmt, invalidate, post, useApi, type Health, type Project, type Settings } from "@/lib/api";
import { useMe } from "./shell";
import type { Flash } from "./topics-view";
import { Notice } from "./ui";

export function SettingsView({ project, onAnalyse, running }: { project: Project; onAnalyse: (recrawl: boolean) => Promise<void>; running: boolean }) {
  const me = useMe();
  const edit = can(me, "editor");
  const { data: health } = useApi<Health>("/health");
  const s = project.settings;
  const [form, setForm] = useState({
    name: project.name,
    description: project.description,
    centralEntity: s.centralEntity ?? "",
    sourceContext: s.sourceContext ?? "",
    subtopics: (s.subtopics ?? []).join(", "),
    market: s.market,
    budget: s.budget,
    maxPages: s.maxPages,
    autocomplete: s.autocomplete,
  });
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const existing = project.mode === "existing";
  const field = <K extends keyof typeof form>(key: K) => ({ id: `s-${key}`, value: form[key] as string | number, onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) });
  const price = (b: Settings["budget"]) => {
    const row = health?.budgets.find((x) => x.key === b);
    return b === "free" ? "$0" : row ? `about ${fmt.money(existing ? row.existing : row.fresh)}` : "";
  };

  async function save(run: boolean) {
    setBusy(true);
    try {
      const { name, description, subtopics, maxPages, ...rest } = form;
      await api(`/projects/${project.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name, description, settings: { ...rest, maxPages: Number(maxPages), subtopics: subtopics.split(/[\n,]/).map((x) => x.trim()).filter(Boolean) } }),
      });
      setFlash({ text: "Settings saved. They apply from the next analysis.", ok: true });
      if (run) await onAnalyse(Number(maxPages) > s.maxPages || !project.hasCrawl);
      invalidate("/projects");
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    setBusy(false);
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem] *:min-w-0">
      {flash && (
        <div className="xl:col-span-2">
          <Notice tone={flash.ok ? "ok" : "error"}>{flash.text}</Notice>
        </div>
      )}
      <form
        className="panel p-5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <fieldset disabled={!edit || running} className="grid gap-5 lg:grid-cols-2 *:min-w-0">
          <div>
            <label className="label" htmlFor="s-name">
              Project name
            </label>
            <input className="field" required {...field("name")} />
          </div>
          <div>
            <label className="label" htmlFor="s-centralEntity">
              What the site is about
            </label>
            <input className="field" placeholder={existing ? "Leave empty to detect it from the pages" : project.seed} {...field("centralEntity")} />
            <p className="hint">The central entity. One thing every page relates to, in one to three words.</p>
          </div>
          <div>
            <label className="label" htmlFor="s-description">
              How the site makes money
            </label>
            <textarea className="field" rows={2} {...field("description")} />
          </div>
          <div>
            <label className="label" htmlFor="s-sourceContext">
              Source context
            </label>
            <textarea className="field" rows={2} placeholder="Leave empty to have it written for you" {...field("sourceContext")} />
            <p className="hint">Why this site, and not another, should be the one answering. Decides which pillars are core.</p>
          </div>
          <div className="lg:col-span-2">
            <label className="label" htmlFor="s-subtopics">
              Subtopics to include
            </label>
            <input className="field" placeholder="comma separated, up to 12" {...field("subtopics")} />
          </div>
          <div className="grid gap-5 sm:grid-cols-3 lg:col-span-2">
            <div>
              <label className="label" htmlFor="s-market">
                Search market
              </label>
              <select className="field" {...field("market")}>
                {(health?.markets ?? [{ key: s.market, label: s.market }]).map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="s-budget">
                Keyword data
              </label>
              <select className="field" {...field("budget")}>
                {(["free", "lean", "standard", "deep"] as const).map((b) => (
                  <option key={b} value={b} disabled={b !== "free" && health !== undefined && !health.dataforseo.configured}>
                    {b[0].toUpperCase() + b.slice(1)}, {price(b)}
                  </option>
                ))}
              </select>
            </div>
            {existing && (
              <div>
                <label className="label" htmlFor="s-maxPages">
                  Crawl up to
                </label>
                <input type="number" min={10} max={5000} className="field" {...field("maxPages")} />
              </div>
            )}
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 lg:col-span-2">
            <input type="checkbox" className="check" checked={form.autocomplete} onChange={(e) => setForm({ ...form, autocomplete: e.target.checked })} />
            Use free autocomplete suggestions
          </label>
          {edit ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(true)}>
                Save and re-analyse
              </button>
              <button className="btn" disabled={busy}>
                Save only
              </button>
            </div>
          ) : (
            <p className="text-ink-2">Your role can read these settings but not change them.</p>
          )}
          {running && <p className="text-ink-2">Settings are locked while the analysis runs.</p>}
        </fieldset>
      </form>
      {can(me, "admin") && <Lifecycle project={project} />}
    </div>
  );
}

function Lifecycle({ project }: { project: Project }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: "archive" | "restore" | "delete") {
    try {
      await post("/projects/bulk", { ids: [project.id], action });
      if (action === "delete") router.replace("/");
      invalidate("/projects");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="panel p-5">
      <h2 className="panel-title">Archive or delete</h2>
      <p className="mt-1 text-ink-2">Archiving hides the project from the menu and keeps everything. Deleting removes the map, the link plan and the crawl.</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {confirm ? (
          <>
            <span className="font-semibold">Delete {project.name} for good?</span>
            <button className="btn btn-danger" onClick={() => run("delete")}>
              <Trash2 /> Yes, delete
            </button>
            <button className="btn" onClick={() => setConfirm(false)}>
              Keep
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => run(project.archivedAt ? "restore" : "archive")}>
              {project.archivedAt ? <RotateCcw /> : <Archive />} {project.archivedAt ? "Restore" : "Archive"}
            </button>
            <button className="btn btn-danger" onClick={() => setConfirm(true)}>
              <Trash2 /> Delete
            </button>
          </>
        )}
      </div>
    </section>
  );
}
