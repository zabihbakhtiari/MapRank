"use client";

import { ArrowRight, Check, Globe, Sprout } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { fmt, invalidate, post, useApi, type Health, type Project, type Settings } from "@/lib/api";
import { PlanArt } from "./art";
import { Notice } from "./ui";

type Budget = Settings["budget"];
const PLANS: { key: Budget; name: string; best: string }[] = [
  { key: "free", name: "Free", best: "Best for a first look, or a topic you know well." },
  { key: "lean", name: "Lean", best: "Best for most sites. Real numbers for a few cents." },
  { key: "standard", name: "Standard", best: "Best for growing sites that need a fuller plan." },
  { key: "deep", name: "Deep", best: "Best for large sites and crowded markets." },
];

/** Starts over when the page is opened for another address. */
export function NewProject() {
  const domain = useSearchParams().get("domain") ?? "";
  return <Form key={domain} start={domain} />;
}

function Form({ start }: { start: string }) {
  const router = useRouter();
  const { data: health } = useApi<Health>("/health");
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [domain, setDomain] = useState(start);
  const [seed, setSeed] = useState("");
  const [description, setDescription] = useState("");
  const [subtopics, setSubtopics] = useState("");
  const [market, setMarket] = useState("us");
  const [budget, setBudget] = useState<Budget | "">("");
  const [maxPages, setMaxPages] = useState("1000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existing = mode === "existing";
  const dfs = health?.dataforseo.configured ?? true; // until the answer is in, assume the usual setup
  const chosen: Budget = budget || (dfs ? "lean" : "free");
  const markets = health?.markets ?? [{ key: "us", label: "United States" }];
  const row = (b: Budget) => health?.budgets.find((x) => x.key === b);
  const price = (b: Budget) => (existing ? row(b)?.existing : row(b)?.fresh) ?? 0;
  const priceText = (b: Budget) => (b === "free" ? "$0" : health ? `$${price(b).toFixed(2)}` : "…");
  const included = (b: Budget): string[] => {
    const l = row(b)?.limits;
    if (b === "free") return ["Google, Bing and DuckDuckGo suggestions", "The full map, without search volumes"];
    if (!l) return ["Keyword ideas", "Search volume and difficulty"];
    return [
      `${fmt.num(l.suggestions + l.related)} keyword ideas`,
      "Search volume and difficulty",
      ...(existing ? [`Up to ${l.ranked.toLocaleString("en-US")} keywords you already rank for`] : []),
      ...(l.overview ? [`Volumes for ${l.overview} free finds too`] : []),
    ];
  };
  const balance = health?.dataforseo.balance ?? null;
  const short = balance !== null && price(chosen) > balance;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (existing && !domain.trim()) return setError("Enter the website address to analyse.");
    if (!existing && seed.trim().length < 2) return setError("Enter the main topic of the new site.");
    setBusy(true);
    try {
      const p = await post<Project>("/projects", {
        mode,
        domain,
        seed,
        description,
        settings: {
          market,
          budget: chosen,
          maxPages: Number(maxPages),
          subtopics: subtopics
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean),
        },
      });
      invalidate("/projects");
      invalidate("/health");
      router.push(`/project?id=${p.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="page grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_304px]" noValidate>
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
          <div className={`grid gap-4 p-[1.15rem] ${existing ? "md:grid-cols-[minmax(0,1fr)_180px_150px]" : "md:grid-cols-[minmax(0,1fr)_180px]"}`}>
            {existing ? (
              <div>
                <label className="label" htmlFor="domain">
                  Website address
                </label>
                <input id="domain" className="field" inputMode="url" autoComplete="off" spellCheck={false} placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} autoFocus />
                <p className="hint">The home page is enough. The sitemap and links lead to the rest.</p>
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
            <div>
              <label className="label" htmlFor="market">
                Search market
              </label>
              <select id="market" className="field" value={market} onChange={(e) => setMarket(e.target.value)}>
                {markets.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            {existing && (
              <div>
                <label className="label" htmlFor="maxPages">
                  Crawl up to
                </label>
                <select id="maxPages" className="field" value={maxPages} onChange={(e) => setMaxPages(e.target.value)}>
                  {[150, 500, 1000, 2500, 5000].map((n) => (
                    <option key={n} value={n}>
                      {n.toLocaleString("en-US")} pages
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </section>

        <fieldset className="panel min-w-0">
          <legend className="sr-only">Keyword data</legend>
          <div className="panel-head">
            <h2 className="panel-title">Keyword data</h2>
            {!dfs && health && <span className="text-[0.8667rem] text-ink-2">Add DataForSEO keys to apps/api/.env to unlock the paid plans.</span>}
          </div>
          <div className="flex snap-x gap-3.5 overflow-x-auto p-[1.15rem] sm:grid sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((p) => {
              const off = p.key !== "free" && !dfs;
              const on = chosen === p.key;
              return (
                <label
                  key={p.key}
                  className={`relative flex w-[236px] flex-none snap-center flex-col overflow-hidden rounded-[14px] sm:w-auto border bg-surface transition-[border-color,box-shadow] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${on ? "border-brand shadow-[0_0_0_1px_var(--brand)]" : "border-line-strong"} ${off ? "cursor-not-allowed" : "cursor-pointer hover:border-brand"}`}
                >
                  <input type="radio" name="budget" className="sr-only" checked={on} disabled={off} onChange={() => setBudget(p.key)} />
                  <span className={`block aspect-[320/190] flex-none overflow-hidden ${off ? "opacity-60 grayscale" : ""}`}>
                    <PlanArt name={p.key} />
                  </span>
                  <span className="flex flex-1 flex-col px-4 pb-4 text-center">
                    <span className="relative mx-auto -mt-3.5 rounded-full border border-line bg-surface px-3 py-1 text-[0.8667rem] font-semibold shadow-[var(--shadow-card)]">{p.name}</span>
                    <span className="mt-2.5 font-display text-[1.9rem] font-bold leading-none tracking-tight">
                      {priceText(p.key)}
                      <span className="ml-1 align-super font-sans text-[0.8rem] font-medium tracking-normal text-ink-2">/run</span>
                    </span>
                    <span className="relative my-3 block h-5">
                      <span className="absolute inset-x-0 top-1/2 h-px bg-line" aria-hidden />
                      {p.key === "lean" && <span className="relative rounded-full bg-[oklch(0.94_0.09_130)] px-2.5 py-0.5 text-[0.7867rem] font-semibold text-[oklch(0.36_0.09_140)]">Recommended</span>}
                    </span>
                    <span className="block text-left text-[0.8667rem] leading-snug text-ink-2">{p.best}</span>
                    <span className="mb-1.5 mt-3 block text-left text-[0.8667rem] font-semibold">What’s included?</span>
                    <span className="mb-4 block space-y-1.5 text-left text-[0.8667rem] leading-snug text-ink-2">
                      {included(p.key).map((t) => (
                        <span key={t} className="flex gap-2">
                          <span className="mt-px grid size-4 flex-none place-items-center rounded-full border-[1.5px] border-brand text-brand" aria-hidden>
                            <Check className="size-2.5" strokeWidth={3.5} />
                          </span>
                          {t}
                        </span>
                      ))}
                    </span>
                    <span className={`btn mt-auto w-full ${on ? "!border-brand !bg-brand-wash !bg-none !text-brand-deep" : ""} ${off ? "opacity-50" : ""}`} aria-hidden>
                      <span className={`grid size-4 place-items-center rounded-full border ${on ? "border-brand bg-brand text-white" : "border-line-strong"}`}>{on && <Check className="!size-2.5" strokeWidth={4} />}</span>
                      {on ? "Selected" : "Select"}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Help it understand the site</h2>
            <span className="text-[0.8667rem] text-ink-2">Optional</span>
          </div>
          <div className="grid gap-4 p-[1.15rem] md:grid-cols-2">
            <div>
              <label className="label" htmlFor="description">
                How does the site make money?
              </label>
              <textarea id="description" className="field" rows={3} placeholder="for example: local plumbing company in Leeds that sells emergency call-outs and boiler installs" value={description} onChange={(e) => setDescription(e.target.value)} />
              <p className="hint">Decides which pillars are core and which are supporting.</p>
            </div>
            <div>
              <label className="label" htmlFor="subtopics">
                Subtopics you already want
              </label>
              <textarea id="subtopics" className="field" rows={3} placeholder="comma separated, up to 12" value={subtopics} onChange={(e) => setSubtopics(e.target.value)} />
              <p className="hint">Each one gets its own place on the map.</p>
            </div>
          </div>
        </section>
      </div>

      <aside className="space-y-4 xl:sticky xl:top-6" aria-label="Run summary">
        <section className="panel p-4">
          <h2 className="panel-title">Run summary</h2>
          <dl className="mt-3 space-y-2">
            <Slab title={`${PLANS.find((p) => p.key === chosen)!.name} keyword data`}>
              <strong className="text-ink">{priceText(chosen)}</strong> for each run
            </Slab>
            <Slab title={existing ? "Website" : "Main topic"}>{(existing ? domain.trim() : seed.trim()) || "Not entered yet"}</Slab>
            <Slab title="Search market">{markets.find((m) => m.key === market)?.label}</Slab>
            {existing && <Slab title="Crawl">Up to {Number(maxPages).toLocaleString("en-US")} pages</Slab>}
          </dl>
        </section>
        <section className="panel p-4">
          <dl>
            <div className="flex justify-between">
              <dt className="font-semibold">Your DataForSEO credit</dt>
              <dd>{balance === null ? "–" : `$${balance.toFixed(2)}`}</dd>
            </div>
            <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
              <dt className="font-display text-[1.0667rem] font-bold">Estimated total</dt>
              <dd className="font-display text-[1.25rem] font-bold">{priceText(chosen)}</dd>
            </div>
          </dl>
          <p className="hint border-b border-line pb-3">{chosen === "free" ? "Free sources only. Nothing is billed." : "Billed by DataForSEO from your credit, only when the run starts."}</p>
          <div className="mt-3 space-y-3">
            {short && <Notice tone="warn">Your credit is lower than this run costs. Pick a smaller plan or top up.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
            <button type="submit" className="btn btn-primary h-11 w-full text-base" disabled={busy}>
              {busy ? "Starting…" : "Build the map"}
              {!busy && <ArrowRight />}
            </button>
          </div>
        </section>
      </aside>
    </form>
  );
}

function Slab({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="slab">
      <dt className="text-[0.9rem] font-semibold">{title}</dt>
      <dd className="mt-0.5 break-words text-[0.8667rem] text-ink-2">{children}</dd>
    </div>
  );
}
