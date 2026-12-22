"use client";

import { ArrowRight, Globe, LoaderCircle, Sprout, WandSparkles } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { ApiError, invalidate, post, useApi, type Detected, type Estimate, type Health, type Project } from "@/lib/api";
import { AmountPart, BusinessPart, EstimateBox, FilterPart, PlacePart, toSettings, toSetup, useEstimate, type Setup } from "./research-form";
import { BigJob } from "./run-panel";
import { Notice } from "./ui";

/** Starts over when the page is opened for another address. */
export function NewProject() {
  const domain = useSearchParams().get("domain") ?? "";
  return <Form key={domain} start={domain} />;
}

const GEO_TEXT: Record<Setup["geo"], string> = { location: "One place", locations: "Several places", region: "A state or region", country: "The whole country", international: "More countries" };

function Form({ start }: { start: string }) {
  const router = useRouter();
  const { data: health } = useApi<Health>("/health");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [domain, setDomain] = useState(start);
  const [seed, setSeed] = useState("");
  const [description, setDescription] = useState("");
  const [setup, setSetup] = useState(() => toSetup({}, "existing", true));
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<{ text: string; ok: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Estimate | null>(null);

  const existing = mode === "existing";
  const ready = health?.dataforseo.configured ?? true; // until the answer is in, assume the usual setup
  const f: Setup = ready ? setup : { ...setup, free: true };
  const set = (patch: Partial<Setup>) => {
    setAsk(null);
    setSetup((s) => ({ ...s, ...patch }));
  };
  const est = useEstimate({ mode, settings: toSettings(f) });
  const market = health?.markets.find((m) => m.key === f.market)?.label;
  const area = f.areas.map((a) => a.name).join(", ");
  const local = ["location", "locations", "region"].includes(f.geo);

  async function detect() {
    setReading(true);
    setFound(null);
    try {
      const d = await post<Detected>("/detect", { domain, market: f.market });
      const join = (a: string[], b: string[]) => [...new Set([...a, ...b])];
      set({
        ...(d.sure || !f.areas.length ? { market: d.market } : {}),
        services: join(f.services, d.services),
        centralEntity: f.centralEntity || d.centralEntity,
        ...(d.areas.length && !f.areas.length ? { areas: d.areas, geo: d.areas.length > 1 ? "locations" : d.areas[0].type === "region" ? "region" : "location" } : {}),
      });
      setFound({ text: `Read ${d.pages} pages. The site looks like it is about ${d.centralEntity}. Found ${d.services.length} ${d.services.length === 1 ? "service" : "services"}${d.areas.length ? ` and ${d.areas.map((a) => a.name).join(", ")}` : ""}. Check the answers below and change what is wrong.`, ok: true });
    } catch (e) {
      setFound({ text: (e as Error).message, ok: false });
    }
    setReading(false);
  }

  async function create(confirm: boolean) {
    setError(null);
    if (existing && !domain.trim()) return setError("Enter the website address to analyse.");
    if (!existing && seed.trim().length < 2) return setError("Enter the main topic of the new site.");
    if (local && !f.areas.length) return setError("Choose a place, or research the whole country.");
    setBusy(true);
    try {
      const p = await post<Project>("/projects", { mode, domain, seed, description, settings: toSettings(f), confirm });
      invalidate("/projects");
      invalidate("/dashboard");
      invalidate("/health");
      router.push(`/project?id=${p.id}`);
    } catch (e) {
      const body = e instanceof ApiError ? e.body : {};
      if (body.confirm) setAsk(body.estimate as Estimate);
      else setError((e as Error).message);
      setBusy(false);
    }
  }

  const parts = { f, set, health, existing };
  const plan: [string, ReactNode][] = [
    [existing ? "Website" : "Main topic", (existing ? domain.trim() : seed.trim()) || "Not entered yet"],
    ["Where", `${GEO_TEXT[f.geo]}${local ? (area ? `: ${area}` : ", not chosen yet") : ""}${market ? `, ${market}` : ""}`],
    ["Services", f.services.length ? f.services.slice(0, 5).join(", ") + (f.services.length > 5 ? ` and ${f.services.length - 5} more` : "") : existing ? "Worked out from the site" : "Worked out from the topic"],
    ["Keywords", f.free ? "Free suggestions, without numbers" : `Up to ${Number(f.keywords || 0).toLocaleString("en-US")}`],
    ["Difficulty", f.minKd || f.maxKd ? `${f.minKd || 0} to ${f.maxKd || 100}` : "Any"],
    ...(f.free ? [] : ([["Competitors", Number(f.competitors) ? `Up to ${Number(f.competitors).toLocaleString("en-US")}` : "None"]] as [string, ReactNode][])),
    ...(existing ? ([["Pages to read", `Up to ${Number(f.pages || 0).toLocaleString("en-US")}`]] as [string, ReactNode][]) : []),
  ];

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void create(false);
      }}
      className="page grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]"
      noValidate
    >
      <div className="min-w-0 space-y-4">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Your site</h2>
            <div className="flex rounded-[10px] bg-sunken p-1" role="radiogroup" aria-label="What are you mapping?">
              {(
                [
                  { key: "existing", icon: Globe, title: "Existing website" },
                  { key: "new", icon: Sprout, title: "New website" },
                ] as const
              ).map((o) => (
                <label key={o.key} className={`flex h-8 cursor-pointer items-center gap-2 rounded-[7px] px-3 text-[0.9rem] font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-brand ${mode === o.key ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2 hover:text-ink"}`}>
                  <input type="radio" name="mode" className="sr-only" checked={mode === o.key} onChange={() => setMode(o.key)} />
                  <o.icon className={`size-4 ${mode === o.key ? "text-brand" : ""}`} aria-hidden />
                  {o.title}
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-4 p-[1.15rem]">
            {existing ? (
              <div>
                <label className="label" htmlFor="domain">
                  Website address
                </label>
                <div className="flex flex-wrap gap-2">
                  <input id="domain" className="field !w-auto min-w-[14rem] flex-1" inputMode="url" autoComplete="off" spellCheck={false} placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} autoFocus />
                  <button type="button" className="btn" disabled={reading || domain.trim().length < 4} onClick={detect}>
                    {reading ? <LoaderCircle className="animate-spin" /> : <WandSparkles />} {reading ? "Reading the site…" : "Read my site and fill this in"}
                  </button>
                </div>
                <p className="hint">The home page is enough. Filling in the form this way is free and optional.</p>
              </div>
            ) : (
              <div>
                <label className="label" htmlFor="seed">
                  Main topic of the site
                </label>
                <input id="seed" className="field" autoComplete="off" placeholder="for example: puppy training" value={seed} onChange={(e) => setSeed(e.target.value)} autoFocus />
                <p className="hint">The one thing every page on the site will relate to.</p>
              </div>
            )}
            {found && <Notice tone={found.ok ? "ok" : "warn"}>{found.text}</Notice>}
          </div>
        </section>
        <BusinessPart {...parts}>
          <div className="md:col-span-2">
            <label className="label" htmlFor="description">
              How does the site make money?
            </label>
            <textarea id="description" className="field" rows={2} placeholder="for example: local plumbing company that sells emergency call-outs and boiler installs" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </BusinessPart>
        <PlacePart {...parts} />
        <AmountPart {...parts} estimate={est.data} />
        <FilterPart {...parts} />
      </div>

      <aside className="panel overflow-hidden xl:sticky xl:top-6" aria-label="What will be researched">
        <div className="panel-head">
          <h2 className="panel-title">What will be researched</h2>
        </div>
        <dl className="space-y-2.5 p-[1.15rem]">
          {plan.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[0.8267rem] text-ink-2">{k}</dt>
              <dd className="font-medium leading-snug [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-3 border-t border-line p-[1.15rem]">
          <EstimateBox e={est.data} loading={est.loading} error={est.error} />
          {est.data && !est.data.enough && <Notice tone="warn">Your balance is too low for this. {est.data.fits ? `It can pay for ${est.data.fits.keywords.toLocaleString("en-US")} keywords.` : "Choose Free or top up first."}</Notice>}
          {ask && <BigJob estimate={ask} busy={busy} onYes={() => create(true)} onNo={() => setAsk(null)} />}
          {error && <Notice tone="error">{error}</Notice>}
          {!ask && (
            <button type="submit" className="btn btn-primary h-11 w-full text-base" disabled={busy || est.data?.enough === false}>
              {busy ? "Starting…" : "Build the map"}
              {!busy && <ArrowRight />}
            </button>
          )}
          <p className="text-[0.8267rem] text-ink-2">Billed by DataForSEO, only when the run starts. Prices are estimates.</p>
        </div>
      </aside>
    </form>
  );
}
