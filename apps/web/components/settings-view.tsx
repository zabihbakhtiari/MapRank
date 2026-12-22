"use client";

import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, can, invalidate, post, useApi, type Health, type Project } from "@/lib/api";
import { AmountPart, BusinessPart, Card, EstimateBox, FilterPart, PlacePart, toSettings, toSetup, useEstimate, type Setup } from "./research-form";
import { BigJob, UsageCard, type Runner } from "./run-panel";
import { useMe } from "./shell";
import type { Flash } from "./topics-view";
import { Notice } from "./ui";

export function SettingsView({ project, run, running }: { project: Project; run: Runner; running: boolean }) {
  const me = useMe();
  const edit = can(me, "editor");
  const existing = project.mode === "existing";
  const { data: health } = useApi<Health>("/health");
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [f, setF] = useState(() => toSetup(project.settings, project.mode));
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Setup>) => setF((s) => ({ ...s, ...patch }));
  const est = useEstimate({ projectId: project.id, settings: toSettings(f) });

  async function save(then?: "free" | "full") {
    setBusy(true);
    setFlash(null);
    try {
      await api(`/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ name, description, settings: toSettings(f) }) });
      if (then) await run.start(then === "free" ? { recrawl: existing && !project.hasCrawl, reuse: true } : { recrawl: true, reuse: false });
      else setFlash({ text: "Settings saved. They are used the next time the map is updated.", ok: true });
      invalidate("/projects");
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    setBusy(false);
  }
  const parts = { f, set, health, existing };
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem] *:min-w-0">
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save();
        }}
        noValidate
      >
        <fieldset disabled={!edit || running} className="min-w-0 space-y-4">
          <Card title="The project">
            <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
              <div>
                <label className="label" htmlFor="s-name">
                  Project name
                </label>
                <input id="s-name" className="field" required value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="s-central">
                  What the site is about
                </label>
                <input id="s-central" className="field" placeholder={existing ? "Leave empty to detect it from the pages" : project.seed} value={f.centralEntity} onChange={(e) => set({ centralEntity: e.target.value })} />
                <p className="hint">One thing every page relates to, in one to three words.</p>
              </div>
              <div>
                <label className="label" htmlFor="s-money">
                  How the site makes money
                </label>
                <textarea id="s-money" className="field" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="s-source">
                  Why people should choose this site
                </label>
                <textarea id="s-source" className="field" rows={2} placeholder="Leave empty to have it written for you" value={f.sourceContext} onChange={(e) => set({ sourceContext: e.target.value })} />
                <p className="hint">Decides which pillars are core and which are supporting.</p>
              </div>
            </div>
          </Card>
          <BusinessPart {...parts} />
          <PlacePart {...parts} />
          <AmountPart {...parts} estimate={est.data} />
          <FilterPart {...parts} />
        </fieldset>
      </form>
      <div className="space-y-4 xl:sticky xl:top-6">
        <section className="panel overflow-hidden" aria-label="Save">
          <div className="panel-head">
            <h2 className="panel-title">New research with these settings</h2>
          </div>
          <div className="space-y-3 p-[1.15rem]">
            <EstimateBox e={est.data} loading={est.loading} error={est.error} />
            {flash && <Notice tone={flash.ok ? "ok" : "error"}>{flash.text}</Notice>}
            {run.ask && <BigJob estimate={run.ask.estimate} busy={run.busy} onYes={run.confirm} onNo={run.cancelAsk} />}
            {running ? (
              <p className="text-ink-2">Settings are locked while the analysis runs.</p>
            ) : edit ? (
              <div className="space-y-2">
                <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={() => save()}>
                  Save
                </button>
                {project.hasResearch && (
                  <button type="button" className="btn w-full" disabled={busy} onClick={() => save("free")}>
                    Save and update the map, free
                  </button>
                )}
                <button type="button" className="btn w-full" disabled={busy || est.data?.enough === false} onClick={() => save("full")}>
                  Save and research again
                </button>
                <p className="hint">The free update uses the keywords you already have. Services, places and filters work right away. A bigger size needs new research.</p>
              </div>
            ) : (
              <p className="text-ink-2">Your role can read these settings but not change them.</p>
            )}
          </div>
        </section>
        {can(me, "admin") && <Lifecycle project={project} />}
      </div>
      <div className="xl:col-span-2">
        <UsageCard project={project} />
      </div>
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
