"use client";

import { Check, LoaderCircle, MapPin, Plus, Search, X } from "lucide-react";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { fmt, post, useApi, type Estimate, type GeoMode, type Health, type Intent, type Place, type Settings } from "@/lib/api";
import { PlanArt } from "./art";
import { INTENTS } from "./ui";

/** The research order as the form holds it. Numbers stay text while someone is typing. */
export interface Setup {
  market: string;
  free: boolean;
  keywords: string;
  competitors: string;
  gaps: string;
  serp: string;
  pages: string;
  geo: GeoMode;
  areas: Place[];
  countries: string[];
  localVolumes: boolean;
  autocomplete: boolean;
  industry: string;
  services: string[];
  notServices: string[];
  subtopics: string[];
  centralEntity: string;
  sourceContext: string;
  minVolume: string;
  minKd: string;
  maxKd: string;
  intents: Intent[];
  questions: boolean;
  longTail: boolean;
  branded: boolean;
  include: string[];
  exclude: string[];
}
const ALL_INTENTS = INTENTS.map((i) => i.key);
/** Projects from before the sizes keep the number of keywords they really used. */
const EARLIER: Record<string, [number, number]> = { lean: [650, 350], standard: [2000, 1200], deep: [4300, 2300] };

export function toSetup(s: Partial<Settings>, mode: "existing" | "new", fresh = false): Setup {
  const text = (n: number | undefined) => (n === undefined ? "" : String(n));
  const was = EARLIER[s.budget ?? "lean"]?.[mode === "existing" ? 0 : 1] ?? 500;
  return {
    market: s.market ?? "us",
    free: s.budget === "free",
    keywords: String(s.keywordLimit ?? (fresh || s.budget === "free" ? 500 : was)),
    competitors: String(s.competitorLimit ?? (fresh ? 10 : 0)),
    gaps: String(s.rivalGaps ?? (fresh ? 1 : 0)),
    serp: String(s.serpChecks ?? (fresh ? 2 : 0)),
    pages: String(s.maxPages ?? 1000),
    geo: s.geoMode ?? (s.areas?.length ? (s.areas.length > 1 ? "locations" : "location") : "country"),
    areas: s.areas ?? [],
    countries: s.countries ?? [],
    localVolumes: s.localVolumes ?? true,
    autocomplete: s.autocomplete ?? true,
    industry: s.industry ?? "",
    services: s.services ?? [],
    notServices: s.notServices ?? [],
    subtopics: s.subtopics ?? [],
    centralEntity: s.centralEntity ?? "",
    sourceContext: s.sourceContext ?? "",
    minVolume: text(s.minVolume),
    minKd: text(s.minKd),
    maxKd: text(s.maxKd),
    intents: s.intents?.length ? s.intents : ALL_INTENTS,
    questions: s.questions ?? true,
    longTail: s.longTail ?? true,
    branded: s.branded ?? true,
    include: s.include ?? [],
    exclude: s.exclude ?? [],
  };
}

export function toSettings(f: Setup): Record<string, unknown> {
  const local = f.geo === "location" || f.geo === "locations" || f.geo === "region";
  return {
    market: f.market,
    budget: f.free ? "free" : "lean",
    keywordLimit: f.free ? null : f.keywords,
    competitorLimit: f.competitors || 0,
    rivalGaps: f.gaps || 0,
    serpChecks: f.serp || 0,
    maxPages: Number(f.pages) || 1000,
    geoMode: f.geo,
    areas: local ? (f.geo === "locations" ? f.areas : f.areas.slice(0, 1)) : [],
    countries: f.geo === "international" ? f.countries : [],
    localVolumes: f.localVolumes,
    autocomplete: f.autocomplete,
    industry: f.industry,
    services: f.services,
    notServices: f.notServices,
    subtopics: f.subtopics,
    centralEntity: f.centralEntity,
    sourceContext: f.sourceContext,
    minVolume: f.minVolume,
    minKd: f.minKd,
    maxKd: f.maxKd,
    intents: f.intents.length === ALL_INTENTS.length ? [] : f.intents,
    questions: f.questions,
    longTail: f.longTail,
    branded: f.branded,
    include: f.include,
    exclude: f.exclude,
  };
}

/** Asks the server for the price a moment after the last change. Asking is free. */
export function useEstimate(body: Record<string, unknown> | null) {
  const key = body ? JSON.stringify(body) : "";
  const [state, setState] = useState<{ key: string; data?: Estimate; error?: string }>({ key: "" });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const t = setTimeout(() => {
      post<Estimate>("/estimate", JSON.parse(key)).then(
        (data) => alive && setState({ key, data }),
        (e: Error) => alive && setState((was) => ({ key, data: was.data, error: e.message })),
      );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key]);
  return { data: state.data, error: state.key === key ? state.error : undefined, loading: Boolean(key) && state.key !== key };
}

// ── Small inputs ──────────────────────────────────────────────────────────────
const Field = ({ id, label, hint, children }: { id?: string; label: string; hint?: ReactNode; children: ReactNode }) => (
  <div>
    {id ? (
      <label className="label" htmlFor={id}>
        {label}
      </label>
    ) : (
      <p className="label">{label}</p>
    )}
    {children}
    {hint && <p className="hint">{hint}</p>}
  </div>
);

/** A list of words as chips. Enter or a comma adds one, and a pasted list is split. */
export function Tags({ id, value, onChange, placeholder, label }: { id: string; value: string[]; onChange: (v: string[]) => void; placeholder: string; label: string }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const next = raw.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
    if (next.length) onChange([...new Set([...value, ...next])]);
    setText("");
  };
  return (
    <div className="flex min-h-[2.4rem] flex-wrap items-center gap-1.5 rounded-[var(--radius)] border border-line-strong bg-surface p-1.5 focus-within:border-brand focus-within:shadow-[0_0_0_3px_oklch(0.85_0.1_157/0.55)] hover:border-ink-3">
      {value.map((v) => (
        <span key={v} className="inline-flex max-w-full items-center gap-1 rounded-md bg-brand-wash py-0.5 pl-2 pr-1 text-[0.9rem] font-medium text-brand-deep">
          <span className="truncate">{v}</span>
          <button type="button" className="grid size-5 flex-none place-items-center rounded hover:bg-brand-line" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        aria-label={label}
        className="h-7 min-w-[9rem] flex-1 bg-transparent px-1.5 outline-none placeholder:text-ink-3"
        placeholder={value.length ? "Add another" : placeholder}
        value={text}
        onChange={(e) => (/[,\n;]/.test(e.target.value) ? add(e.target.value) : setText(e.target.value))}
        onBlur={() => add(text)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
      />
    </div>
  );
}

/** Finds towns and states. A place that is not in the list can still be used by name. */
export function PlacePicker({ market, value, max, onChange }: { market: string; value: Place[]; max: number; onChange: (v: Place[]) => void }) {
  const [q, setQ] = useState("");
  const term = q.trim();
  const { data, loading } = useApi<{ places: Place[] }>(term.length > 1 ? `/places?market=${market}&q=${encodeURIComponent(term)}` : null);
  const add = (p: Place) => {
    onChange(max === 1 ? [p] : [...value.filter((x) => x.name !== p.name || x.region !== p.region), p]);
    setQ("");
  };
  const found = term.length > 1 ? (data?.places ?? []) : [];
  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {value.map((p, i) => (
            <li key={`${p.name}${p.region}`} className="inline-flex items-center gap-2 rounded-[10px] border border-brand-line bg-brand-wash py-1 pl-2.5 pr-1">
              <MapPin className="size-3.5 flex-none text-brand-deep" aria-hidden />
              <span>
                <span className="font-semibold">{p.name}</span>
                {p.region && <span className="text-ink-2">, {p.region}</span>}
                {i === 0 && value.length > 1 && <span className="ml-1.5 text-[0.8rem] text-brand-deep">main</span>}
                {!p.code && <span className="ml-1.5 text-[0.8rem] text-ink-2">by name only</span>}
              </span>
              {i > 0 && (
                <button type="button" className="rounded px-1.5 py-0.5 text-[0.8rem] font-semibold text-brand-deep hover:bg-brand-line" onClick={() => onChange([p, ...value.filter((x) => x !== p)])}>
                  Make main
                </button>
              )}
              <button type="button" className="grid size-6 place-items-center rounded hover:bg-brand-line" aria-label={`Remove ${p.name}`} onClick={() => onChange(value.filter((x) => x !== p))}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(value.length < max || max === 1) && (
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-[1.2rem] size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input className="field pl-8" aria-label="Town, city or state" placeholder={value.length ? (max === 1 ? "Change the place" : "Add another place") : "Type a town, city or state"} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (found[0]) add(found[0]);
          }} />
          {term.length > 1 && (
            <ul className="pop absolute inset-x-0 top-[calc(100%+4px)] z-20 max-h-64 overflow-y-auto rounded-xl bg-surface p-1 shadow-[var(--shadow),0_0_0_1px_var(--line)]">
              {found.map((p) => (
                <li key={p.code}>
                  <button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-sunken" onClick={() => add(p)}>
                    <MapPin className="size-3.5 flex-none text-ink-3" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{p.name}</span>
                      {p.region && <span className="text-ink-2">, {p.region}</span>}
                    </span>
                    <span className="text-[0.8rem] text-ink-2">{p.type === "region" ? "State or region" : "City or town"}</span>
                  </button>
                </li>
              ))}
              {loading && !found.length && <li className="px-2.5 py-2 text-ink-2">Searching…</li>}
              {!loading && !found.some((p) => p.name.toLowerCase() === term.toLowerCase()) && (
                <li>
                  <button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-sunken" onClick={() => add({ code: 0, name: term, region: "", country: "", type: "city" })}>
                    <Plus className="size-3.5 flex-none text-ink-3" aria-hidden />
                    <span>
                      Use “{term}” by name <span className="block text-[0.8rem] text-ink-2">Google has no search numbers for places that are not in its list</span>
                    </span>
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const Toggle = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <label className="flex cursor-pointer items-start gap-2.5">
    <input type="checkbox" className="check mt-0.5 flex-none" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>
);

export function Card({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel min-w-0">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">{title}</h2>
          {note && <p className="mt-0.5 text-[0.8667rem] text-ink-2">{note}</p>}
        </div>
      </div>
      <div className="p-[1.15rem]">{children}</div>
    </section>
  );
}

/** Preset sizes next to a box for any other number. */
function Amount({ id, label, value, onChange, presets, max, zero, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; presets: number[]; max: number; zero?: string; hint?: ReactNode }) {
  return (
    <Field id={id} label={label} hint={hint}>
      <div className="flex flex-wrap items-center gap-1.5">
        {[...(zero ? [0] : []), ...presets].map((n) => {
          const on = Number(value || 0) === n;
          return (
            <button key={n} type="button" aria-pressed={on} onClick={() => onChange(String(n))} className={`h-9 rounded-lg border px-2.5 text-[0.9rem] font-semibold tabular-nums ${on ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong hover:border-ink-3"}`}>
              {n ? n.toLocaleString("en-US") : zero}
            </button>
          );
        })}
        <input id={id} type="number" min={0} max={max} className="field !h-9 !w-24" value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
    </Field>
  );
}

// ── The form ──────────────────────────────────────────────────────────────────
type Set = (patch: Partial<Setup>) => void;
export interface PartProps {
  f: Setup;
  set: Set;
  health: Health | undefined;
  existing: boolean;
}

export function BusinessPart({ f, set, children }: PartProps & { children?: ReactNode }) {
  return (
    <Card title="What the business does" note="This decides which searches belong on the map and which are left out. Leave a field empty to let MapRank work it out.">
      <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
        <Field id="r-services" label="Services or products" hint="What customers can really buy from you.">
          <Tags id="r-services" label="Services or products" value={f.services} onChange={(services) => set({ services })} placeholder="for example: emergency towing" />
        </Field>
        <Field id="r-not" label="Not offered" hint="Searches about these are always left out.">
          <Tags id="r-not" label="Not offered" value={f.notServices} onChange={(notServices) => set({ notServices })} placeholder="for example: tow truck sales, tyre repair" />
        </Field>
        <Field id="r-industry" label="Industry">
          <input id="r-industry" className="field" value={f.industry} onChange={(e) => set({ industry: e.target.value })} placeholder="for example: roadside assistance" />
        </Field>
        <Field id="r-sub" label="Topics you already want" hint="Up to 12. Each one gets its own place on the map.">
          <Tags id="r-sub" label="Topics you already want" value={f.subtopics} onChange={(subtopics) => set({ subtopics: subtopics.slice(0, 12) })} placeholder="for example: accident towing" />
        </Field>
        {children}
      </div>
    </Card>
  );
}

const GEO: { key: GeoMode; label: string; about: string }[] = [
  { key: "location", label: "One place", about: "A town or city" },
  { key: "locations", label: "Several places", about: "Compared, never added up" },
  { key: "region", label: "A state or region", about: "All of it" },
  { key: "country", label: "The whole country", about: "National searches" },
  { key: "international", label: "More countries", about: "Each one on its own" },
];
export function PlacePart({ f, set, health }: PartProps) {
  const local = f.geo === "location" || f.geo === "locations" || f.geo === "region";
  const markets = health?.markets ?? [{ key: f.market, label: "…" }];
  const max = health?.max.countries ?? 5;
  return (
    <Card title="Where your customers are" note="Search numbers are always shown with the place they were counted in.">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="radiogroup" aria-label="Area to research">
          {GEO.map((g) => (
            <label key={g.key} className={`cursor-pointer rounded-xl border px-3 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-brand ${f.geo === g.key ? "border-brand bg-brand-wash" : "border-line-strong hover:border-ink-3"}`}>
              <input type="radio" name="geo" className="sr-only" checked={f.geo === g.key} onChange={() => set({ geo: g.key })} />
              <span className="block font-semibold leading-tight">{g.label}</span>
              <span className="text-[0.8267rem] text-ink-2">{g.about}</span>
            </label>
          ))}
        </div>
        <div className="grid gap-x-5 gap-y-4 md:grid-cols-[14rem_minmax(0,1fr)]">
          <Field id="r-market" label="Country and language" hint="All of these use English.">
            <select id="r-market" className="field" value={f.market} onChange={(e) => set({ market: e.target.value, areas: [], countries: f.countries.filter((c) => c !== e.target.value) })}>
              {markets.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          {local && (
            <div>
              <Field label={f.geo === "locations" ? `Places, up to ${health?.max.areas ?? 12}` : f.geo === "region" ? "State or region" : "Town or city"}>
                <PlacePicker market={f.market} value={f.geo === "locations" ? f.areas : f.areas.slice(0, 1)} max={f.geo === "locations" ? (health?.max.areas ?? 12) : 1} onChange={(areas) => set({ areas })} />
              </Field>
              {!f.free && (
                <div className="mt-3">
                  <Toggle checked={f.localVolumes} onChange={(localVolumes) => set({ localVolumes })}>
                    Look up how often people search in {f.geo === "locations" ? "each place" : "that place"}
                    <span className="block text-[0.8267rem] text-ink-2">About $0.09 for each place and every 1,000 keywords. Without it you only see numbers for the whole country.</span>
                  </Toggle>
                </div>
              )}
            </div>
          )}
          {f.geo === "international" && (
            <Field label={`Other countries, up to ${max}`} hint="The map is made for the main country. The others get their own search numbers.">
              <div className="flex flex-wrap gap-1.5">
                {markets
                  .filter((m) => m.key !== f.market)
                  .map((m) => {
                    const on = f.countries.includes(m.key);
                    return (
                      <button key={m.key} type="button" aria-pressed={on} disabled={!on && f.countries.length >= max} onClick={() => set({ countries: on ? f.countries.filter((c) => c !== m.key) : [...f.countries, m.key] })} className={`h-9 rounded-lg border px-3 text-[0.9rem] font-semibold disabled:opacity-45 ${on ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong hover:border-ink-3"}`}>
                        {m.label}
                      </button>
                    );
                  })}
              </div>
            </Field>
          )}
        </div>
      </div>
    </Card>
  );
}

const CARDS: { key: string; name: string; art: "free" | "lean" | "standard" | "deep"; best: string }[] = [
  { key: "free", name: "Free", art: "free", best: "Suggestions only. No search numbers or difficulty." },
  { key: "quick", name: "Quick", art: "lean", best: "A first look with real numbers." },
  { key: "standard", name: "Standard", art: "standard", best: "Enough for most local businesses." },
  { key: "advanced", name: "Advanced", art: "deep", best: "For busy markets and bigger sites." },
];
const MORE = ["extensive", "large", "enterprise"];

export function AmountPart({ f, set, health, existing, estimate }: PartProps & { estimate: Estimate | undefined }) {
  const ready = health?.dataforseo.configured ?? true;
  const sizes = health?.levels.keywords ?? { quick: 100, standard: 500, advanced: 1000, extensive: 2500, large: 5000, enterprise: 10000 };
  const at = f.free ? "free" : (Object.keys(sizes).find((k) => sizes[k] === Number(f.keywords)) ?? "custom");
  const price = (k: string) => (k === "free" ? "$0" : estimate?.levels[k] !== undefined ? fmt.price(estimate.levels[k]) : "…");
  const choose = (k: string) => set(k === "free" ? { free: true } : { free: false, keywords: String(sizes[k]) });
  return (
    <Card title="How much research" note={ready ? "Prices are for the whole run with the choices on this page, paid from your DataForSEO balance." : "Add DataForSEO keys to apps/api/.env to use anything but Free."}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="radiogroup" aria-label="Number of keywords">
        {CARDS.map((c) => {
          const on = at === c.key;
          const off = c.key !== "free" && !ready;
          return (
            <label key={c.key} className={`relative flex flex-col overflow-hidden rounded-[13px] border bg-surface transition-[border-color,box-shadow] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${on ? "border-brand shadow-[0_0_0_1px_var(--brand)]" : "border-line-strong"} ${off ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-brand"}`}>
              <input type="radio" name="size" className="sr-only" checked={on} disabled={off} onChange={() => choose(c.key)} />
              <span className="block aspect-[320/120] flex-none overflow-hidden">
                <PlanArt name={c.art} />
              </span>
              <span className="flex flex-1 flex-col p-3.5">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{c.name}</span>
                  <span className={`grid size-[1.15rem] flex-none place-items-center rounded-full border ${on ? "border-brand bg-brand text-white" : "border-line-strong"}`} aria-hidden>
                    {on && <Check className="size-3" strokeWidth={3.5} />}
                  </span>
                </span>
                <span className="mt-1.5 font-display text-[1.5rem] font-semibold leading-none tracking-tight">{price(c.key)}</span>
                <span className="mt-1.5 text-[0.8667rem] font-medium">{c.key === "free" ? "Free suggestions" : `${sizes[c.key].toLocaleString("en-US")} keywords`}</span>
                <span className="mt-1 text-[0.8267rem] leading-snug text-ink-2">{c.best}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {MORE.map((k) => (
          <button key={k} type="button" disabled={!ready} aria-pressed={at === k} onClick={() => choose(k)} className={`flex h-10 items-center gap-2 rounded-lg border px-3 text-[0.9rem] disabled:opacity-50 ${at === k ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong hover:border-ink-3"}`}>
            <span className="font-semibold capitalize">{k}</span> {sizes[k].toLocaleString("en-US")} <span className="text-ink-2">{price(k)}</span>
          </button>
        ))}
        <label className="flex items-center gap-2 text-[0.9rem]">
          <span className="font-semibold">Own number</span>
          <input type="number" min={50} max={health?.max.keywords ?? 20000} disabled={!ready} className="field !h-10 !w-28" value={f.free ? "" : f.keywords} onChange={(e) => set({ free: false, keywords: e.target.value })} aria-label="Number of keywords" />
        </label>
      </div>
      <p className="hint">Sizes are starting points. If a market has fewer good searches than you ask for, you get the real number, not filler.</p>
      <div className="mt-5 grid gap-x-6 gap-y-5 border-t border-line pt-5 lg:grid-cols-2">
        {!f.free && (
          <Amount id="r-rivals" label="Competitors to find" value={f.competitors} onChange={(competitors) => set({ competitors, ...(Number(competitors) ? {} : { gaps: "0" }) })} presets={Object.values(health?.levels.competitors ?? { a: 5, b: 10, c: 20 })} max={health?.max.competitors ?? 400} zero="None" hint="Each home page is read once to tell real rivals from directories and shops." />
        )}
        {existing && <Amount id="r-pages" label="Pages of your site to read" value={f.pages} onChange={(pages) => set({ pages })} presets={health?.levels.pages ?? [50, 100, 300, 500, 1000, 5000]} max={health?.max.pages ?? 5000} hint="Reading is free. It follows robots.txt and takes its time." />}
        {!f.free && Number(f.competitors) > 0 && <Amount id="r-gaps" label="Compare keywords with the closest" value={f.gaps} onChange={(gaps) => set({ gaps })} presets={[1, 3, 5, 10]} max={health?.max.gaps ?? 10} zero="None" hint="Finds searches they rank for and you do not. About $0.02 for each site." />}
        {!f.free && <Amount id="r-serp" label="New page ideas to check on Google" value={f.serp} onChange={(serp) => set({ serp })} presets={[2, 5, 10, 25]} max={health?.max.serp ?? 50} zero="None" hint="Looks at the real results to see if a topic needs its own page. About $0.004 each." />}
      </div>
    </Card>
  );
}

const BANDS: [string, string][] = [["0", "10"], ["11", "20"], ["21", "40"], ["41", "60"], ["61", "80"], ["81", "100"]];
export function FilterPart({ f, set }: PartProps) {
  const flip = (i: Intent) => set({ intents: f.intents.includes(i) ? (f.intents.length > 1 ? f.intents.filter((x) => x !== i) : f.intents) : ALL_INTENTS.filter((x) => x === i || f.intents.includes(x)) });
  return (
    <Card title="Which keywords to keep" note="Filtered keywords are not lost. They are listed under Left out, with the reason.">
      <div className="grid gap-x-6 gap-y-5 lg:grid-cols-2">
        <Field label="Difficulty" hint="DataForSEO score from 0 to 100. A new site usually starts under 30.">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" aria-pressed={!f.minKd && !f.maxKd} onClick={() => set({ minKd: "", maxKd: "" })} className={`h-9 rounded-lg border px-2.5 text-[0.9rem] font-semibold ${!f.minKd && !f.maxKd ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong hover:border-ink-3"}`}>
              All
            </button>
            {BANDS.map(([lo, hi]) => {
              const on = f.minKd === lo && f.maxKd === hi;
              return (
                <button key={lo} type="button" aria-pressed={on} onClick={() => set({ minKd: lo, maxKd: hi })} className={`h-9 rounded-lg border px-2 text-[0.8667rem] font-semibold tabular-nums ${on ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong hover:border-ink-3"}`}>
                  {lo}–{hi}
                </button>
              );
            })}
            <span className="flex items-center gap-1.5">
              <input type="number" min={0} max={100} className="field !h-9 !w-[4.4rem]" aria-label="Lowest difficulty" placeholder="0" value={f.minKd} onChange={(e) => set({ minKd: e.target.value })} />
              <span className="text-ink-2">to</span>
              <input type="number" min={0} max={100} className="field !h-9 !w-[4.4rem]" aria-label="Highest difficulty" placeholder="100" value={f.maxKd} onChange={(e) => set({ maxKd: e.target.value })} />
            </span>
          </div>
        </Field>
        <Field id="r-min" label="Fewest searches a month" hint="Leave empty to keep good keywords whose number is unknown.">
          <input id="r-min" type="number" min={0} className="field !w-32" placeholder="Any" value={f.minVolume} onChange={(e) => set({ minVolume: e.target.value })} />
        </Field>
        <Field label="What the searcher wants">
          <div className="flex flex-wrap gap-1.5">
            {INTENTS.map((i) => {
              const on = f.intents.includes(i.key);
              return (
                <button key={i.key} type="button" aria-pressed={on} onClick={() => flip(i.key)} className={`flex h-9 items-center gap-2 rounded-lg border px-2.5 text-[0.9rem] font-semibold ${on ? "border-brand bg-brand-wash text-brand-deep" : "border-line-strong text-ink-2 hover:border-ink-3"}`}>
                  <span className="size-2.5 rounded-[3px]" style={{ background: i.color }} aria-hidden /> {i.label}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Kinds of searches">
          <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
            <Toggle checked={f.questions} onChange={(questions) => set({ questions })}>Questions</Toggle>
            <Toggle checked={f.longTail} onChange={(longTail) => set({ longTail })}>Long searches</Toggle>
            <Toggle checked={f.branded} onChange={(branded) => set({ branded })}>With your name</Toggle>
            <Toggle checked={f.autocomplete} onChange={(autocomplete) => set({ autocomplete })}>Free suggestions from search engines</Toggle>
          </div>
        </Field>
        <Field id="r-in" label="Always keep searches with" hint="A keyword with one of these is never left out.">
          <Tags id="r-in" label="Always keep searches with" value={f.include} onChange={(include) => set({ include })} placeholder="a word or phrase" />
        </Field>
        <Field id="r-out" label="Always leave out searches with">
          <Tags id="r-out" label="Always leave out searches with" value={f.exclude} onChange={(exclude) => set({ exclude })} placeholder="for example: free, second hand" />
        </Field>
      </div>
    </Card>
  );
}

// ── What it will do and cost ──────────────────────────────────────────────────
export function EstimateLines({ e }: { e: Estimate }) {
  if (!e.lines.length) return <p className="text-ink-2">Nothing is bought. The run uses free sources and what is already saved.</p>;
  return (
    <ul className="space-y-1.5 text-[0.8933rem]">
      {e.lines.map((l) => (
        <li key={l.key} className="flex items-baseline justify-between gap-3">
          <span className="text-ink-2">{l.label}</span>
          <span className="flex-none tabular-nums">{fmt.price(l.cost)}</span>
        </li>
      ))}
    </ul>
  );
}

export function EstimateBox({ e, loading, error }: { e: Estimate | undefined; loading: boolean; error: string | undefined }) {
  if (!e) return error ? <p className="text-danger">{error}</p> : <div className="skeleton h-28" />;
  return (
    <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
      <EstimateLines e={e} />
      <dl className="mt-3 space-y-1.5 border-t border-line pt-3">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="font-semibold">About</dt>
          <dd className="flex items-center gap-2 font-display text-[1.35rem] font-semibold tracking-tight">
            {loading && <LoaderCircle className="size-4 animate-spin text-ink-3" aria-label="Working out the price" />}
            {e.total ? fmt.price(e.total) : "$0"}
          </dd>
        </div>
        <div className="flex justify-between gap-3 text-[0.8933rem] text-ink-2">
          <dt>Requests to DataForSEO</dt>
          <dd>{e.requests}</dd>
        </div>
        <div className="flex justify-between gap-3 text-[0.8933rem] text-ink-2">
          <dt>Your balance</dt>
          <dd>{e.balance === null ? "Unknown" : `$${e.balance.toFixed(2)}`}</dd>
        </div>
        <div className="flex justify-between gap-3 text-[0.8933rem] text-ink-2">
          <dt>Spent this month</dt>
          <dd>{e.month ? fmt.price(e.month) : "$0"}</dd>
        </div>
      </dl>
      {error && <p className="mt-2 text-danger">{error}</p>}
    </div>
  );
}
