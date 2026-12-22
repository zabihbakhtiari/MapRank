"use client";

import { ExternalLink, KeyRound, Play, Power, Unplug } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { API, api, can, fmt, post, useApi, type Paged } from "@/lib/api";
import { COMPARE_LABEL, EVERY, show, type Config, type Every, type GoogleProperties, type JobRow, type ProjectSettings, type SharedSettings } from "@/lib/monitor";
import { useMe } from "../shell";
import { listQuery, type Flash } from "../topics-view";
import { Empty, Notice, Pager, TableSkeleton, Tabs, useUrlState } from "../ui";
import { Choice, refresh, useMonitor } from "./bits";
import { SourceLine } from "./overview";

export function MonitorSettings({ id }: { id: string }) {
  const { get, set } = useUrlState();
  const back = get("google");
  const tab = get("part") || (back ? "shared" : "project");
  const { data: shared, error } = useApi<SharedSettings>("/monitor/settings");
  const [said, setSaid] = useState<Flash>(null);
  return (
    <div className="space-y-4">
      {back && (
        <Notice tone={back === "ok" ? "ok" : "error"} onClose={() => set({ google: null, part: "shared" })}>
          {back === "ok" ? "Google is connected. Now choose the properties for each project." : back}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="panel px-[1.15rem]">
        <Tabs
          label="Settings"
          value={tab}
          onChange={(k) => set({ part: k === "project" ? null : k, tab: null, kind: null, page: null, google: null })}
          tabs={[
            { key: "project", label: "This project" },
            { key: "shared", label: "Connections and defaults" },
            { key: "runs", label: "Runs" },
          ]}
        />
      </div>
      {tab === "runs" ? <Runs id={id} /> : !shared ? <div className="skeleton h-96 !rounded-2xl" /> : tab === "shared" ? <Shared key={JSON.stringify(shared.defaults) + shared.hour} s={shared} flash={said} setFlash={setSaid} /> : <ProjectPart id={id} shared={shared} />}
    </div>
  );
}

const Row = ({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) => (
  <div>
    <label className="label" htmlFor={htmlFor}>
      {label}
    </label>
    {children}
    {hint && <p className="hint">{hint}</p>}
  </div>
);
const Card = ({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) => (
  <section className="panel p-5">
    <h2 className="panel-title">{title}</h2>
    {sub && <p className="mt-1 max-w-[70ch] text-[0.9333rem] text-ink-2">{sub}</p>}
    <div className="mt-4 space-y-5">{children}</div>
  </section>
);
const Toggle = ({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) => (
  <label className="flex cursor-pointer items-start gap-3">
    <input type="checkbox" className="check mt-0.5 flex-none" checked={on} onChange={(e) => onChange(e.target.checked)} />
    <span>
      <span className="block font-medium leading-snug">{label}</span>
      {hint && <span className="block text-[0.8667rem] text-ink-2">{hint}</span>}
    </span>
  </label>
);
const every = (keys: Every[]) => keys.map((k) => [k, EVERY[k]] as [string, string]);

// ── One project ───────────────────────────────────────────────────────────────
function ProjectPart({ id, shared }: { id: string; shared: SharedSettings }) {
  const { data, error } = useApi<ProjectSettings>(id ? `/monitor/projects/${id}/settings` : null);
  // kept here because the form starts again from the saved settings
  const [said, setSaid] = useState<{ id: string; flash: Flash }>({ id, flash: null });
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!id)
    return (
      <section className="panel">
        <Empty title="No projects yet">Add a website first.</Empty>
      </section>
    );
  if (!data || data.id !== id) return <div className="skeleton h-96 !rounded-2xl" />;
  return <ProjectForm key={id + JSON.stringify(data.config) + data.enabled} d={data} shared={shared} flash={said.id === id ? said.flash : null} setFlash={(flash) => setSaid({ id, flash })} />;
}

function ProjectForm({ d, shared, flash, setFlash }: { d: ProjectSettings; shared: SharedSettings; flash: Flash; setFlash: (f: Flash) => void }) {
  const me = useMe();
  const admin = can(me, "admin");
  const state = useMonitor();
  const [c, setC] = useState<Config>(d.config);
  const [busy, setBusy] = useState(false);
  const connected = shared.google.state === "connected" || shared.google.state === "broken";
  const { data: props } = useApi<GoogleProperties>(connected && admin ? "/google/properties" : null);
  const put = <K extends keyof Config>(k: K, v: Config[K]) => setC({ ...c, [k]: v });
  const dirty = JSON.stringify(c) !== JSON.stringify(d.config);

  async function save(enabled?: boolean) {
    setBusy(true);
    try {
      await api(`/monitor/projects/${d.id}/settings`, { method: "PUT", body: JSON.stringify({ config: c, ...(enabled === undefined ? {} : { enabled }) }) });
      setFlash({ text: enabled === true ? "Monitoring started. The first numbers arrive in a few minutes." : enabled === false ? "Monitoring stopped. Everything collected so far stays." : "Settings saved.", ok: true });
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    setBusy(false);
    refresh();
  }
  const property = (key: "gscProperty" | "ga4Property", list: { id: string; label: string }[] | undefined) => {
    const now = c[key];
    const options = list ?? [];
    return (
      <select id={key} className="field" value={now ?? ""} onChange={(e) => put(key, e.target.value || null)}>
        <option value="">{props || !connected ? "Not chosen" : "Loading…"}</option>
        {now && !options.some((o) => o.id === now) && <option value={now}>{now}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  };
  const checks = c.rank === "daily" ? 30 : c.rank === "weekly" ? 4.3 : c.rank === "monthly" ? 1 : 0;
  const cost = checks * d.keywords * (d.prices[c.rankDepth] ?? 0);
  return (
    <div className="space-y-4">
      {!admin && <Notice>Only an administrator can change these settings.</Notice>}
      <section className="panel flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
        <div className="min-w-0 flex-1 basis-80">
          <h2 className="panel-title">
            Monitoring is {d.enabled ? "on" : "off"} for {d.name}
          </h2>
          <p className="mt-1 text-[0.9333rem] text-ink-2">{d.enabled ? `Since ${d.startedAt ? show.date(d.startedAt) : "today"}. New data is collected every day after ${String(shared.hour).padStart(2, "0")}:00.` : "Nothing is collected until you start it. MapRank only reads. It never changes your website."}</p>
        </div>
        {admin && (
          <button className={`btn ${d.enabled ? "" : "btn-primary"}`} disabled={busy} onClick={() => save(!d.enabled)}>
            <Power /> {d.enabled ? "Stop monitoring" : "Start monitoring"}
          </button>
        )}
      </section>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={!admin || busy} className="gap-4 space-y-4 *:break-inside-avoid xl:columns-2 wide:columns-3">
          <Card title="Google data">
            {!connected && (
              <Notice tone="warn">
                Google is not connected yet.{" "}
                <Link href={`/monitor?view=settings&id=${d.id}&part=shared`} className="font-semibold text-brand-deep hover:underline">
                  Connect it
                </Link>
              </Notice>
            )}
            {props?.problems.map((p) => (
              <Notice key={p} tone="error">
                {p}
              </Notice>
            ))}
            <Row label="Search Console property" htmlFor="gscProperty" hint="Clicks, positions and searches come from here.">
              {property("gscProperty", props?.search.filter((p) => p.ok))}
            </Row>
            <Row label="Analytics property" htmlFor="ga4Property" hint="Visits from organic search come from here.">
              {property("ga4Property", props?.analytics)}
            </Row>
            <Toggle on={c.conversions} onChange={(v) => put("conversions", v)} label="Key events are measured properly" hint="Tick this only after checking them in Analytics. Until then they are not shown." />
          </Card>
          <Card title="Website">
            {!d.ownSite && (
              <Row label="Address of the live site" htmlFor="m-domain" hint="This project was planned before the site existed.">
                <input id="m-domain" className="field" placeholder="example.com" value={c.domain} onChange={(e) => put("domain", e.target.value)} />
              </Row>
            )}
            <Row label="Industry" htmlFor="m-industry" hint="Only used to filter the project list.">
              <input id="m-industry" className="field" maxLength={60} value={c.industry} onChange={(e) => put("industry", e.target.value)} />
            </Row>
            <div>
              <p className="label">Team</p>
              <div className="space-y-2">
                {state?.people.map((p) => (
                  <label key={p.id} className="flex items-center gap-2.5">
                    <input type="checkbox" className="check" checked={c.team.includes(p.id)} onChange={() => put("team", c.team.includes(p.id) ? c.team.filter((x) => x !== p.id) : [...c.team, p.id])} />
                    {p.name} <span className="text-[0.8667rem] capitalize text-ink-2">{p.role}</span>
                  </label>
                ))}
              </div>
              <p className="hint">These people get the alerts of this project. With nobody ticked, administrators get them.</p>
            </div>
          </Card>
          <Card title="Position checks" sub="Google Search Console is free and shows average positions. These checks look up the exact place of each tracked keyword, and cost money.">
            <Row label="How often" htmlFor="m-rank">
              <Choice id="m-rank" label="How often" value={c.rank} onChange={(v) => put("rank", v as Every)} options={every(["off", "daily", "weekly", "monthly"])} />
            </Row>
            <Row label="Most to spend each month, in dollars" htmlFor="m-limit" hint={`Checks stop before this is passed. ${fmt.price(d.spent)} used this month.`}>
              <input id="m-limit" type="number" min={0} max={1000} step="0.5" className="field !w-32" value={c.rankLimit} onChange={(e) => put("rankLimit", Number(e.target.value))} />
            </Row>
            <Row label="How deep to look" htmlFor="m-depth">
              <Choice id="m-depth" label="How deep" value={String(c.rankDepth)} onChange={(v) => put("rankDepth", Number(v))} options={Object.keys(d.prices).map((n) => [n, `First ${n} results, ${fmt.price(d.prices[n])} each`])} />
            </Row>
            <Row label="Device" htmlFor="m-device">
              <Choice id="m-device" label="Device" value={c.rankDevice} onChange={(v) => put("rankDevice", v as Config["rankDevice"])} options={[["desktop", "Computer"], ["mobile", "Phone"]]} />
            </Row>
            <Row label="Country for new keywords" htmlFor="m-market">
              <Choice id="m-market" label="Country" value={c.market} onChange={(v) => put("market", v)} options={shared.markets.map((m) => [m.key, m.label])} />
            </Row>
            {c.rank !== "off" && (
              <p className="text-[0.9333rem]">
                {d.keywords} {d.keywords === 1 ? "keyword costs" : "keywords cost"} about <strong>{fmt.money(cost)}</strong> a month like this.
                {cost > c.rankLimit && <span className="font-semibold text-danger"> That is more than the limit, so some checks will be skipped.</span>}
              </p>
            )}
          </Card>
          <Common c={c} put={put} part="site" />
          <Common c={c} put={put} part="alerts" labels={shared.alerts} />
          <Card title="Where the data stands">
            <ul className="divide-y divide-line">
              {d.sources.map((s) => (
                <SourceLine key={s.key} s={s} />
              ))}
            </ul>
          </Card>
        </fieldset>
        {admin && (dirty || flash) && (
          <div className="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center justify-end gap-3">
            {flash && (
              <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
                {flash.text}
              </Notice>
            )}
            {dirty && (
              <button className="btn btn-primary shadow-[var(--shadow)]" disabled={busy}>
                Save the settings
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}

/** The settings that exist for one project and as a default for all of them. */
function Common({ c, put, part, labels }: { c: Config; put: <K extends keyof Config>(k: K, v: Config[K]) => void; part: "site" | "alerts"; labels?: Record<string, string> }) {
  if (part === "site")
    return (
      <Card title="Site check">
        <Row label="How often" htmlFor="m-crawl">
          <Choice id="m-crawl" label="How often" value={c.crawl} onChange={(v) => put("crawl", v as Every)} options={every(["off", "daily", "weekly", "monthly"])} />
        </Row>
        <Row label="Most pages to read" htmlFor="m-pages">
          <input id="m-pages" type="number" min={10} max={5000} className="field !w-32" value={c.maxPages} onChange={(e) => put("maxPages", Number(e.target.value))} />
        </Row>
        <Toggle on={c.external} onChange={(v) => put("external", v)} label="Test links to other websites" />
        <Row label="Days to compare" htmlFor="m-compare">
          <Choice id="m-compare" label="Days to compare" value={c.compare} onChange={(v) => put("compare", v as Config["compare"])} options={Object.entries(COMPARE_LABEL).filter(([k]) => k !== "custom")} />
        </Row>
      </Card>
    );
  return (
    <Card title="Alerts and reports">
      <div className="space-y-4">
        <Row label="Warn when clicks fall by this many percent" htmlFor="m-drop">
          <input id="m-drop" type="number" min={5} max={90} className="field !w-32" value={c.dropPct} onChange={(e) => put("dropPct", Number(e.target.value))} />
        </Row>
        <Row label="Ignore pages and keywords below this many clicks" htmlFor="m-min" hint="Small numbers jump around without meaning anything.">
          <input id="m-min" type="number" min={1} className="field !w-32" value={c.minClicks} onChange={(e) => put("minClicks", Number(e.target.value))} />
        </Row>
        <Row label="Warn when a keyword falls this many places" htmlFor="m-fall">
          <input id="m-fall" type="number" min={1} max={50} className="field !w-32" value={c.positionDrop} onChange={(e) => put("positionDrop", Number(e.target.value))} />
        </Row>
      </div>
      <div>
        <p className="label">Tell me about</p>
        <div className="space-y-2">
          {Object.entries(labels ?? {}).map(([k, v]) => (
            <Toggle key={k} on={c.alerts[k]} onChange={(on) => put("alerts", { ...c.alerts, [k]: on })} label={v} />
          ))}
        </div>
      </div>
      <Row label="Also by email" htmlFor="m-email">
        <Choice id="m-email" label="Email" value={c.email} onChange={(v) => put("email", v as Config["email"])} options={[["off", "No email"], ["daily", "One summary a day"], ["weekly", "One summary a week"]]} />
      </Row>
      <div>
        <p className="label">Make these reports automatically</p>
        <div className="space-y-2">
          <Toggle on={c.reports.daily} onChange={(v) => put("reports", { ...c.reports, daily: v })} label="Daily summary" />
          <Toggle on={c.reports.weekly} onChange={(v) => put("reports", { ...c.reports, weekly: v })} label="Weekly performance report" />
          <Toggle on={c.reports.monthly} onChange={(v) => put("reports", { ...c.reports, monthly: v })} label="Monthly report" />
        </div>
      </div>
    </Card>
  );
}

// ── Everything ────────────────────────────────────────────────────────────────
function Shared({ s, flash, setFlash }: { s: SharedSettings; flash: Flash; setFlash: (f: Flash) => void }) {
  const me = useMe();
  const admin = can(me, "admin");
  const [c, setC] = useState<Config>(s.defaults);
  const [hour, setHour] = useState(s.hour);
  const put = <K extends keyof Config>(k: K, v: Config[K]) => setC({ ...c, [k]: v });
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 *:min-w-0 xl:grid-cols-2">
        <GoogleCard g={s.google} admin={admin} />
        <Card title="Other sources">
          <ul className="space-y-3 text-[0.9333rem]">
            <li>
              <strong className="font-semibold">Speed for real visitors</strong>
              <span className="block text-ink-2">{s.vitals ? "Ready. The Google API key is set." : "Off. Add GOOGLE_API_KEY to apps/api/.env. The key is free."}</span>
            </li>
            <li>
              <strong className="font-semibold">Position checks</strong>
              <span className="block text-ink-2">{s.providers.map((p) => (p.ready ? `${p.label} is ready. It costs money, so each project has its own limit.` : `${p.label} has no login. Add it to apps/api/.env.`)).join(" ")}</span>
            </li>
            <li>
              <strong className="font-semibold">Language model</strong>
              <span className="block text-ink-2">{s.writer ? `Ready: ${s.writer}. It explains findings in plain words. It never makes up findings of its own.` : "Off. MapRank finds problems with fixed rules and does not need one. To get longer explanations, set AI_BASE_URL, AI_API_KEY and AI_MODEL in apps/api/.env."}</span>
            </li>
          </ul>
        </Card>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/monitor/settings", { method: "PUT", body: JSON.stringify({ hour, defaults: c }) });
            setFlash({ text: "Saved. Projects with their own settings keep them.", ok: true });
          } catch (x) {
            setFlash({ text: (x as Error).message, ok: false });
          }
          refresh();
        }}
      >
        <fieldset disabled={!admin} className="grid items-start gap-4 *:min-w-0 xl:grid-cols-2">
          <div className="space-y-4">
            <Card title="Schedule" sub="Defaults for projects that have no settings of their own yet.">
              <Row label="Collect data every day after" htmlFor="m-hour" hint="In the time zone of the server. If the computer is off at that time, it runs when MapRank starts again.">
                <Choice id="m-hour" label="Hour" value={String(hour)} onChange={(v) => setHour(Number(v))} options={Array.from({ length: 24 }, (_, i) => [String(i), `${String(i).padStart(2, "0")}:00`])} />
              </Row>
            </Card>
            <Common c={c} put={put} part="site" />
          </div>
          <div className="space-y-4">
            <Common c={c} put={put} part="alerts" labels={s.alerts} />
            {flash && <Notice tone={flash.ok ? "ok" : "error"}>{flash.text}</Notice>}
            {admin && <button className="btn btn-primary">Save the defaults</button>}
          </div>
        </fieldset>
      </form>
    </div>
  );
}

function GoogleCard({ g, admin }: { g: SharedSettings["google"]; admin: boolean }) {
  const [way, setWay] = useState<"oauth" | "service">(g.kind ?? "oauth");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [json, setJson] = useState("");
  const [flash, setFlash] = useState<Flash>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const on = g.state === "connected" || g.state === "broken";
  async function send(path: string, body: object, said: (r: { found?: number; problems?: string[] }) => Flash) {
    setBusy(true);
    try {
      const r = await post<{ found?: number; problems?: string[] }>(path, body);
      setFlash(said(r));
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    setBusy(false);
    refresh();
  }
  const signIn = (
    // a full page load, because Google answers with its own page
    <a className="btn btn-primary" href={`${API}/google/start`}>
      <ExternalLink /> {on ? "Sign in again" : "Sign in with Google"}
    </a>
  );
  return (
    <Card title="Google" sub="For Search Console and Analytics. MapRank asks for permission to read only.">
      {flash && <Notice tone={flash.ok ? "ok" : "error"}>{flash.text}</Notice>}
      {g.problem && <Notice tone="error">{g.problem}</Notice>}
      {on && (
        <div className="slab flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-60">
            <strong className="font-semibold">{g.state === "broken" ? "The connection needs attention" : "Connected"}</strong>
            <span className="block text-[0.8667rem] text-ink-2 [overflow-wrap:anywhere]">{g.kind === "service" ? `Service account ${g.account}` : "Signed in with a Google account"}</span>
          </p>
          {admin && g.kind === "oauth" && signIn}
          {admin &&
            (sure ? (
              <>
                <button className="btn btn-danger" disabled={busy} onClick={() => (setSure(false), send("/google/disconnect", {}, () => ({ text: "Disconnected. The data collected so far stays.", ok: true })))}>
                  Yes, disconnect
                </button>
                <button className="btn" onClick={() => setSure(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button className="btn" onClick={() => setSure(true)}>
                <Unplug /> Disconnect
              </button>
            ))}
        </div>
      )}
      {!on && !admin && <p className="text-ink-2">Not connected. An administrator can connect it.</p>}
      {!on && admin && (
        <>
          <div className="flex w-fit rounded-[10px] bg-[oklch(0.927_0.006_165)] p-1" role="group" aria-label="How to connect">
            {(
              [
                ["oauth", "Sign in"],
                ["service", "Service account"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={way === k} className={`h-8 rounded-[7px] px-3 text-[0.9rem] font-semibold ${way === k ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2 hover:text-ink"}`} onClick={() => setWay(k)}>
                {label}
              </button>
            ))}
          </div>
          {way === "oauth" ? (
            <>
              <ol className="list-decimal space-y-1.5 pl-5 text-[0.9333rem]">
                <li>
                  In{" "}
                  <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="font-semibold text-brand-deep hover:underline">
                    Google Cloud
                  </a>
                  , make a project and turn on the Search Console API, the Analytics Data API and the Analytics Admin API.
                </li>
                <li>Create an OAuth client for a web application, with this redirect address:</li>
              </ol>
              <code className="block rounded-lg bg-sunken px-3 py-2 font-mono text-[0.85rem] [overflow-wrap:anywhere]">{g.redirect}</code>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send("/google/client", { clientId, clientSecret: secret }, () => ({ text: "Saved. Now sign in with Google.", ok: true }));
                }}
              >
                <Row label="Client ID" htmlFor="g-id">
                  <input id="g-id" className="field" autoComplete="off" required value={clientId} onChange={(e) => setClientId(e.target.value)} />
                </Row>
                <Row label="Client secret" htmlFor="g-secret" hint="Stored encrypted on this computer, and never shown again.">
                  <input id="g-secret" type="password" className="field" autoComplete="off" required value={secret} onChange={(e) => setSecret(e.target.value)} />
                </Row>
                <div className="flex flex-wrap gap-2">
                  <button className="btn" disabled={busy || !clientId || !secret}>
                    <KeyRound /> Save the client
                  </button>
                  {g.state === "client" && signIn}
                </div>
              </form>
              <p className="hint">While the Google app is in “Testing”, Google ends the sign-in after 7 days. Publish the app in Google Cloud to keep it, or use a service account.</p>
            </>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void send("/google/service", { json }, (r) => (r.problems?.length ? { text: `Saved, but Google answered: ${r.problems.join(" ")}`, ok: false } : { text: r.found ? `Connected. ${r.found} properties found.` : "Connected, but it cannot see any property yet. Add its email address as a user in Search Console and Analytics.", ok: Boolean(r.found) })).then(() => setJson(""));
              }}
            >
              <ol className="list-decimal space-y-1.5 pl-5 text-[0.9333rem]">
                <li>Make a service account in Google Cloud and download its JSON key.</li>
                <li>Add its email address as a user in Search Console and as a viewer in Analytics.</li>
                <li>Paste the whole file here.</li>
              </ol>
              <Row label="JSON key" htmlFor="g-json" hint="Stored encrypted on this computer, and never shown again.">
                <textarea id="g-json" className="field font-mono !text-[0.8rem]" rows={5} spellCheck={false} required value={json} onChange={(e) => setJson(e.target.value)} />
              </Row>
              <button className="btn btn-primary" disabled={busy || !json.trim()}>
                <KeyRound /> Connect
              </button>
            </form>
          )}
        </>
      )}
    </Card>
  );
}

// ── Runs ──────────────────────────────────────────────────────────────────────
const JOB: Record<JobRow["status"], [string, string]> = { queued: ["Queued", ""], running: ["Running", "chip-info"], waiting: ["Waiting to try again", "chip-weak"], done: ["Done", "chip-covered"], skipped: ["Skipped", ""], failed: ["Failed", "chip-gap"] };
function Runs({ id }: { id: string }) {
  const me = useMe();
  const { get, set } = useUrlState();
  const every = get("scope") === "all";
  const { data, error, reload } = useApi<Paged<JobRow> & { kinds: Record<string, string> }>(`/monitor/jobs?${listQuery(get, ["tab", "kind", "page"])}${id && !every ? `&project=${id}` : ""}`);
  const [flash, setFlash] = useState<Flash>(null);
  const t = data?.tabs;
  async function again(j: JobRow) {
    try {
      await post(`/monitor/projects/${j.projectId}/run`, { kinds: [j.kind] });
      setFlash({ text: `${j.label} started again.`, ok: true });
    } catch (e) {
      setFlash({ text: (e as Error).message, ok: false });
    }
    refresh();
  }
  return (
    <>
      {flash && (
        <Notice tone={flash.ok ? "ok" : "error"} onClose={() => setFlash(null)}>
          {flash.text}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <section className="panel overflow-hidden" aria-label="Runs">
        <div className="border-b border-line px-[1.15rem]">
          <Tabs
            label="Runs"
            value={get("tab") || "all"}
            onChange={(k) => set({ tab: k === "all" ? null : k, page: null })}
            tabs={[
              { key: "all", label: "All", count: t?.all },
              { key: "running", label: "Running", count: t?.running },
              { key: "done", label: "Done", count: t?.done },
              { key: "skipped", label: "Skipped", count: t?.skipped },
              { key: "failed", label: "Failed", count: t?.failed },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-[1.15rem] py-2.5">
          <Choice label="Kind" value={get("kind")} onChange={(v) => set({ kind: v || null, page: null })} options={[["", "Every kind"], ...Object.entries(data?.kinds ?? {})]} />
          <Choice label="Projects" value={every ? "all" : ""} onChange={(v) => set({ scope: v || null, page: null })} options={[["", "This project"], ["all", "All projects"]]} />
          <button className="btn btn-sm ml-auto" onClick={reload}>
            Refresh
          </button>
        </div>
        {!data && !error ? (
          <TableSkeleton />
        ) : data?.items.length === 0 ? (
          <Empty title="No runs here">Every time data is collected or analysed, it is written down in this list.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[820px]">
              <thead>
                <tr>
                  <th>When</th>
                  <th>What</th>
                  <th>Result</th>
                  <th className="w-[46%]">Details</th>
                  <th className="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((j) => (
                  <tr key={j.id}>
                    <td className="whitespace-nowrap text-ink-2">{fmt.time(j.at)}</td>
                    <td>
                      <span className="font-semibold">{j.label}</span>
                      {every && <span className="block text-[0.8267rem] text-ink-2">{j.projectName}</span>}
                    </td>
                    <td>
                      <span className={`chip ${JOB[j.status][1]}`}>{JOB[j.status][0]}</span>
                    </td>
                    <td className="text-[0.9rem] [overflow-wrap:anywhere]">
                      {j.error ? <span className="text-danger">{j.error}</span> : j.detail || <span className="text-ink-2">–</span>}
                      {j.attempts > 1 && <span className="block text-[0.8267rem] text-ink-2">Tried {j.attempts} times</span>}
                      {j.status === "failed" && j.kind !== "report" && j.kind !== "ranks" && can(me, "editor") && (
                        <button className="btn btn-sm mt-1.5" onClick={() => again(j)}>
                          <Play /> Try again
                        </button>
                      )}
                    </td>
                    <td className="num text-ink-2">{j.cost ? fmt.price(j.cost) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "run" : "runs"} onPage={(p) => set({ page: String(p) })} />}
      </section>
    </>
  );
}
