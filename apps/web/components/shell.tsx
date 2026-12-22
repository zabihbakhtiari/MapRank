"use client";

import { Activity, ArrowLeft, Bell, ChevronDown, ChevronsUpDown, Database, FolderKanban, LogOut, Menu, Plus, Search, Settings, TriangleAlert, Users, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { can, fmt, invalidate, post, useApi, type AuthState, type Health, type Project, type User } from "@/lib/api";
import { monitorHref, type MonitorState } from "@/lib/monitor";
import { Mark } from "./art";
import { MONITOR_ICON, VIEWS } from "./monitor/views";
import { Palette, ProjectTile } from "./palette";
import { GROUPS, sectionHref, sectionsFor } from "./sections";
import { Avatar, Notice } from "./ui";
import { Greeting, LocalTime } from "./welcome";

const MeContext = createContext<User | null>(null);
/** The signed-in person. Only used inside the shell, which never renders without one. */
export function useMe(): User {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside the shell");
  return me;
}

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { data: state, error } = useApi<AuthState>("/auth/state");
  const user = state?.user ?? null;

  useEffect(() => {
    if (!state || state.user) return;
    const here = pathname + (params.size ? `?${params}` : "");
    router.replace(state.needsSetup ? "/setup" : here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
  }, [state, pathname, params, router]);

  if (!user)
    return (
      <div className="frame flex">
        <div className="m-3 hidden w-[12.6rem] rounded-[18px] bg-rail lg:block wide:w-[14.5rem]" />
        <main className="flex-1 p-10">{error && <Notice tone="error">{error}</Notice>}</main>
      </div>
    );
  return (
    <MeContext value={user}>
      <Frame user={user}>{children}</Frame>
    </MeContext>
  );
}

const TITLES: Record<string, string> = { "/new": "New topical map", "/team": "People", "/activity": "Activity", "/profile": "Your profile", "/monitor": "SEO Monitoring" };

function Frame({ user, children }: { user: User; children: ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const topic = pathname === "/topic";
  const inside = topic || pathname === "/project";
  const activeId = inside ? params.get("id") : null;
  const view = topic ? "topics" : params.get("view") || "overview";
  const { data, reload } = useApi<{ projects: Project[] }>("/projects");
  // archived projects are not in the list, so the open one is read on its own
  const { data: opened } = useApi<{ project: Project }>(activeId ? `/projects/${activeId}` : null);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const close = () => setOpen(false);
  const projects = data?.projects ?? [];
  const project = activeId ? (opened?.project.id === activeId ? opened.project : projects.find((p) => p.id === activeId)) : undefined;
  const anyRunning = projects.some((p) => p.status === "running");
  const unopened = projects.filter((p) => p.unopened);
  const monitoring = pathname === "/monitor";
  const { data: monitor } = useApi<MonitorState>("/monitor/state");
  // the project menu needs the room, so the monitoring pages fold away there until someone asks for them
  const [unfold, setUnfold] = useState<{ on: string; open: boolean } | null>(null);
  const showMonitor = unfold?.on === pathname ? unfold.open : !inside;
  const monitorId = params.get("id");
  const waiting = monitor ? Object.values(monitor.badges).reduce((s, n) => s + n, 0) : 0;

  // keep the list fresh while something is running
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(reload, 2000);
    return () => clearInterval(t);
  }, [anyRunning, reload]);

  // new alerts and tasks show up without a reload
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && invalidate("/monitor/state"), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function signOut() {
    await post("/auth/logout").catch(() => {});
    // a full page load, so nothing the last person saw stays in memory
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  const item = (href: string, icon: LucideIcon, label: string, active: boolean, badge?: number) => <RailItem key={href} href={href} icon={icon} label={label} active={active} badge={badge} onNavigate={close} />;

  return (
    <div className="frame flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:font-bold focus:text-white">
        Skip to content
      </a>
      {open && <div className="fixed inset-0 z-30 bg-rail/60 lg:hidden" onClick={close} aria-hidden />}

      <aside
        className={`on-rail fixed inset-y-0 left-0 z-40 flex w-[248px] flex-none flex-col bg-rail text-rail-ink transition-[transform,visibility] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] lg:visible lg:sticky lg:top-6 lg:m-3 lg:mr-0 lg:h-[calc(100dvh-24px-1.5rem)] lg:w-[13.6rem] lg:translate-x-0 wide:w-[14.5rem] lg:rounded-[18px] ${open ? "visible translate-x-0" : "invisible -translate-x-full"}`}
        aria-label="Main menu"
      >
        <div className="flex h-16 flex-none items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2.5 rounded" onClick={close} aria-label="MapRank, all projects">
            <Mark />
            <span className="font-display text-[1.2rem] font-bold tracking-tight">MapRank</span>
          </Link>
          <button className="grid size-10 place-items-center rounded-md hover:bg-rail-2 lg:hidden" aria-label="Close menu" onClick={close}>
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <nav className="space-y-0.5" aria-label="Main">
            {item("/", FolderKanban, "Projects", pathname === "/", unopened.length)}
            {can(user, "editor") && item("/new", Plus, "New map", pathname === "/new")}
            {can(user, "admin") && (
              <>
                {item("/team", Users, "People", pathname === "/team")}
                {item("/activity", Activity, "Activity", pathname === "/activity")}
              </>
            )}
          </nav>
          <nav aria-label="SEO Monitoring" className="mt-2.5 border-t border-rail-line pt-2.5">
            <button className="flex h-11 w-full items-center gap-2.5 rounded-[10px] px-3 text-left font-medium text-rail-dim transition-colors hover:bg-rail-2/60 hover:text-rail-ink lg:h-[2.2rem] lg:text-[0.92rem]" aria-expanded={showMonitor} onClick={() => setUnfold({ on: pathname, open: !showMonitor })}>
              <MONITOR_ICON className="size-[1.15rem] flex-none" strokeWidth={1.9} aria-hidden />
              <span className="flex-1 whitespace-nowrap">SEO Monitoring</span>
              {!showMonitor && waiting > 0 && (
                <span className="count">
                  {waiting}
                  <span className="sr-only"> not opened yet</span>
                </span>
              )}
              {(showMonitor || waiting === 0) && <ChevronDown className={`size-4 flex-none transition-transform ${showMonitor ? "" : "-rotate-90"}`} aria-hidden />}
            </button>
            {showMonitor && (
              <div className="mt-0.5 space-y-0.5">
                {VIEWS.map((v) => item(monitorHref(v.key, v.key === "projects" ? null : monitoring || inside ? monitorId : null), v.icon, v.short ?? v.label, monitoring && (params.get("view") || "projects") === v.key, v.badge && monitor?.badges[v.badge]))}
              </div>
            )}
          </nav>
          {project && (
            <nav aria-label="This project">
              {GROUPS.map((g) => (
                <div key={g.key} className="mt-2.5 space-y-0.5 border-t border-rail-line pt-2.5">
                  {g.label && <p className="px-3 pb-1 text-[0.8rem] font-semibold text-rail-dim">{g.label}</p>}
                  {sectionsFor(project.mode)
                    .filter((s) => s.group === g.key)
                    .map((s) => item(sectionHref(project.id, s.key), s.icon, s.label, s.key === view))}
                </div>
              ))}
            </nav>
          )}
        </div>

        <div className="flex flex-none items-center gap-1 border-t border-rail-line p-2.5">
          <Link href="/profile" onClick={close} aria-current={pathname === "/profile" ? "page" : undefined} title={`${user.name}, ${user.role}`} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-full p-1 hover:bg-rail-2">
            <span className={`rounded-full ${pathname === "/profile" ? "ring-2 ring-lime" : "ring-2 ring-rail-line"}`}>
              <Avatar name={user.name} photo={user.photo} size={34} />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold leading-tight">{user.name}</span>
              <span className="block truncate text-[0.8rem] capitalize text-rail-dim">{user.role}</span>
            </span>
          </Link>
          <button className="grid size-9 flex-none place-items-center rounded-[10px] text-rail-dim hover:bg-rail-2 hover:text-rail-ink" aria-label="Sign out" title="Sign out" onClick={signOut}>
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-none items-center gap-2 px-4 pb-3 pt-3 sm:px-5 lg:gap-6 lg:px-6 lg:pt-5">
          <button className="icon-btn -ml-1.5 lg:hidden" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
            <Menu className="size-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-[1.3rem] font-bold leading-tight tracking-tight lg:text-[1.5rem]">
              {activeId ? (
                <button className="group flex max-w-full items-center gap-1.5 rounded-md text-left" title="Switch project" onClick={() => setSearching(true)}>
                  <span className="truncate">{project?.name ?? "Project"}</span>
                  <ChevronsUpDown className="size-4 flex-none text-ink-3 group-hover:text-ink" aria-hidden />
                </button>
              ) : (
                (TITLES[pathname] ?? (pathname === "/" ? <Greeting name={user.name} /> : "MapRank"))
              )}
            </h1>
            {pathname === "/" ? (
              <LocalTime first={data ? projects.length === 0 : false} />
            ) : (
              <Link href={topic && activeId ? sectionHref(activeId, "topics") : "/"} className="group mt-1 inline-flex items-center gap-2 text-[0.8667rem] text-ink-2 hover:text-ink">
                <span className="grid h-4 w-6 place-items-center rounded bg-line group-hover:bg-line-strong" aria-hidden>
                  <ArrowLeft className="size-3" />
                </span>
                {topic ? "Back to all topics" : "Back to projects"}
              </Link>
            )}
          </div>
          <button onClick={() => setSearching(true)} className="hidden h-11 w-[min(400px,32vw)] flex-none items-center gap-2.5 rounded-[11px] bg-[oklch(0.927_0.006_165)] px-3.5 text-ink-2 transition-colors hover:bg-[oklch(0.905_0.009_165)] md:flex">
            <Search className="size-4" aria-hidden />
            <span className="flex-1 text-left">Search…</span>
            <kbd className="rounded-md bg-surface px-1.5 py-0.5 font-sans text-[0.8rem] font-semibold">Ctrl K</kbd>
          </button>
          <div className="flex flex-none items-center justify-end gap-1 lg:flex-1">
            <button className="icon-btn md:hidden" aria-label="Search" onClick={() => setSearching(true)}>
              <Search className="size-5" />
            </button>
            <DataPill />
            <span className="mx-2 hidden h-6 w-px bg-line-strong lg:block" aria-hidden />
            <Notifications projects={projects} monitor={monitor} />
            <Link href={activeId ? sectionHref(activeId, "settings") : "/profile"} className="icon-btn hidden sm:grid" aria-label={activeId ? "Project settings" : "Account settings"} title={activeId ? "Project settings" : "Account settings"}>
              <Settings className="size-5" />
            </Link>
          </div>
        </header>
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          {children}
        </main>
      </div>
      {searching && <Palette user={user} projects={projects} project={project} onClose={() => setSearching(false)} />}
    </div>
  );
}

function RailItem({ href, icon: Icon, label, active, badge, onNavigate }: { href: string; icon: LucideIcon; label: string; active: boolean; badge?: number; onNavigate: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-11 items-center gap-2.5 rounded-[10px] px-3 font-medium transition-colors lg:h-[2.2rem] lg:text-[0.92rem] wide:h-[2.5rem] ${active ? "bg-rail-2 text-white" : "text-rail-dim hover:bg-rail-2/60 hover:text-rail-ink"}`}
    >
      {active && <span className="absolute inset-y-2 -left-3 w-[3px] rounded-r-full bg-lime" aria-hidden />}
      <Icon className={`size-[1.15rem] flex-none ${active ? "text-lime" : ""}`} strokeWidth={1.9} aria-hidden />
      <span className="truncate">{label}</span>
      {badge ? (
        <span className="count ml-auto">
          {badge}
          <span className="sr-only"> not opened yet</span>
        </span>
      ) : null}
    </Link>
  );
}

/** A button with a small panel under it. Closes on Escape, on a click elsewhere and when a link inside is used. */
function Popover({ label, trigger, className, children }: { label: string; trigger: ReactNode; className: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button className={className} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      {open && <div className="pop absolute right-0 top-[calc(100%+8px)] z-30 w-[min(340px,calc(100vw-2rem))] overflow-hidden rounded-2xl bg-surface shadow-[var(--shadow),0_0_0_1px_var(--line)]">{children(() => setOpen(false))}</div>}
    </div>
  );
}

/** Where the numbers come from and what is left to spend. */
function DataPill() {
  const { data: health, error } = useApi<Health>("/health");
  const dfs = health?.dataforseo;
  const left = !health ? "…" : !dfs?.configured ? "Free data" : dfs.balance === null ? "No answer" : `$${dfs.balance.toFixed(2)}`;
  const rows: [string, string, boolean][] = health
    ? [
        ["DataForSEO balance", dfs?.configured ? left : "Not set up", Boolean(dfs?.configured && dfs.balance !== null)],
        ["Autocomplete keywords", "Free", true],
        ["Meaning model", health.embedder.error ? "Word matching only" : "On this computer", !health.embedder.error],
        ["Email", health.mail.ok ? (health.mail.local ? "Local inbox" : "Sending") : "Offline", health.mail.ok],
      ]
    : [];
  return (
    <Popover
      label={`Data sources, ${left}`}
      className="btn !hidden !h-10 !rounded-[11px] sm:!inline-flex"
      trigger={
        <>
          <Database className="text-brand" aria-hidden /> Credit
          <span className="rounded-md bg-covered-wash px-1.5 py-1 text-[0.8rem] text-brand-deep">{left}</span>
        </>
      }
    >
      {() => (
        <div className="p-4">
          <h2 className="panel-title">Data sources</h2>
          {error && <p className="mt-2 text-danger">{error}</p>}
          <dl className="mt-3 space-y-2.5">
            {rows.map(([k, v, ok]) => (
              <div key={k} className="flex items-center gap-2.5">
                <span className={`size-2 flex-none rounded-full ${ok ? "bg-covered" : "border-2 border-weak"}`} aria-hidden />
                <dt className="flex-1 text-ink-2">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="hint mt-3 border-t border-line pt-3">Credit is only spent when you press a button that shows a price.</p>
        </div>
      )}
    </Popover>
  );
}

function Notifications({ projects, monitor }: { projects: Project[]; monitor: MonitorState | undefined }) {
  const alerts = monitor?.latest.filter((a) => a.unopened) ?? [];
  const count = projects.filter((p) => p.unopened).length + (monitor?.badges.alerts ?? 0);
  const fresh = projects.filter((p) => p.unopened);
  const busy = projects.filter((p) => p.status === "running");
  const failed = projects.filter((p) => p.status === "error" && !p.unopened);
  const rows = [
    ...busy.map((p) => ({ p, text: `Analysing, ${Math.round(p.progress?.pct ?? 0)}%` })),
    ...fresh.map((p) => ({ p, text: p.status === "error" ? "The analysis stopped" : p.counts ? `Map ready: ${p.counts.topics} topics, ${fmt.num(p.counts.gaps)} to write` : "Results are ready" })),
    ...failed.map((p) => ({ p, text: "The analysis stopped" })),
  ];
  return (
    <Popover
      label={count ? `Notifications, ${count} not opened yet` : "Notifications"}
      className="icon-btn relative"
      trigger={
        <>
          <Bell className="size-5" />
          {count > 0 && <span className="count absolute right-0.5 top-0.5 ring-2 ring-ground">{count}</span>}
        </>
      }
    >
      {(close) => (
        <>
          <h2 className="panel-title px-4 pb-2 pt-4">Notifications</h2>
          {alerts.length > 0 && (
            <ul className="max-h-[300px] overflow-y-auto px-2">
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link
                    href={a.link}
                    onClick={() => {
                      close();
                      post("/monitor/alerts/opened", { ids: [a.id] }).then(() => invalidate("/monitor"), () => {});
                    }}
                    className="flex items-start gap-3 rounded-[11px] p-2 hover:bg-sunken"
                  >
                    <ProjectTile name={a.projectName} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-semibold leading-tight">{a.title}</span>
                      <span className="mt-0.5 block truncate text-[0.8667rem] text-ink-2">
                        {a.projectName}, {fmt.ago(a.at)}
                      </span>
                    </span>
                    <span className="mt-1.5 size-2.5 flex-none rounded-full bg-brand" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {rows.length === 0 ? (
            alerts.length === 0 && <p className="px-4 pb-5 text-ink-2">Nothing new. Alerts and finished analyses show up here.</p>
          ) : (
            <ul className="max-h-[360px] overflow-y-auto p-2 pt-0">
              {rows.map(({ p, text }) => (
                <li key={p.id}>
                  <Link href={`/project?id=${p.id}`} onClick={close} className="flex items-center gap-3 rounded-[11px] p-2 hover:bg-sunken">
                    <ProjectTile name={p.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold leading-tight">{p.name}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[0.8667rem] text-ink-2">
                        {text.includes("stopped") && <TriangleAlert className="size-3.5 text-danger" aria-hidden />}
                        {text}
                      </span>
                    </span>
                    {p.unopened && <span className="size-2.5 flex-none rounded-full bg-brand" aria-hidden />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href={monitorHref("alerts")} onClick={close} className="block border-t border-line px-4 py-3 text-[0.9rem] font-semibold text-brand-deep hover:bg-sunken">
            See all alerts
          </Link>
        </>
      )}
    </Popover>
  );
}
