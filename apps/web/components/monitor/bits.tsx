"use client";

import { ArrowDown, ArrowLeft, ArrowUp, CircleAlert, CircleCheck, CircleDashed, Eye, Info, Lightbulb, Minus, OctagonAlert, ThumbsUp, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fmt, invalidate, post, useApi } from "@/lib/api";
import { CATEGORY, COMPARE_LABEL, HEALTH, PRIORITY, TASK_STATUS, show, type Category, type CompareKey, type Figure, type HealthState, type Metric, type MonitorState, type Person, type Priority, type Severity, type TaskStatus } from "@/lib/monitor";
import { Avatar, SearchBox, Tabs, useUrlState } from "../ui";

export const useMonitor = () => useApi<MonitorState>("/monitor/state").data;
export const refresh = () => invalidate("/monitor");

/** Marks an item as opened, once, from a page that is really on screen. */
export function useOpened(path: string | null, unopened: boolean | undefined, body?: unknown) {
  const sent = useRef("");
  useEffect(() => {
    if (!path || !unopened || sent.current === path) return;
    sent.current = path;
    post(path, body).then(refresh, () => {});
  }, [path, unopened, body]);
}

// ── Change ────────────────────────────────────────────────────────────────────
/** A change with an arrow. `up` says whether more is better. */
export function Change({ figure, unit = "number", up = true, short }: { figure: Figure | undefined; unit?: Metric["unit"]; up?: boolean; short?: boolean }) {
  if (!figure || figure.change === null) return <span className="text-[0.8267rem] text-ink-3">{short ? "–" : "No comparison"}</span>;
  // positions are compared in places; a percentage of a position says nothing
  const flat = unit === "position" ? Math.abs(figure.change) < 0.1 : figure.pct !== null ? Math.abs(figure.pct) < 0.5 : figure.change === 0;
  const better = figure.change > 0 === up;
  // the arrow follows the ranking: a smaller number is a higher place
  const Icon = flat ? Minus : figure.change > 0 === (unit !== "position") ? ArrowUp : ArrowDown;
  const text = unit === "position" ? `${Math.abs(figure.change).toFixed(1)} ${figure.change > 0 ? "lower" : "higher"}` : figure.pct === null ? show.diff(figure.change, unit) : `${Math.abs(figure.pct).toFixed(Math.abs(figure.pct) < 10 ? 1 : 0)}%`;
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap text-[0.8667rem] font-semibold ${flat ? "text-ink-2" : better ? "text-brand-deep" : "text-danger"}`}>
      <Icon className="size-3.5 flex-none" strokeWidth={2.4} aria-hidden />
      {flat ? "Same" : text}
      <span className="sr-only">{flat ? "" : unit === "position" ? ", position" : figure.change > 0 ? " up" : " down"}</span>
      {!short && !flat && unit !== "position" && figure.pct !== null && <span className="ml-1 font-normal text-ink-2">({show.diff(figure.change, unit)})</span>}
    </span>
  );
}

/** Places won or lost in the results. */
export function Move({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-3">–</span>;
  const n = Math.round(value * 10) / 10;
  if (!n) return <span className="text-ink-2">0</span>;
  const Icon = n > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center gap-0.5 font-semibold ${n > 0 ? "text-brand-deep" : "text-danger"}`}>
      <Icon className="size-3.5" strokeWidth={2.4} aria-hidden />
      {Math.abs(n)}
      <span className="sr-only">{n > 0 ? " places up" : " places down"}</span>
    </span>
  );
}

// ── Chips ─────────────────────────────────────────────────────────────────────
const HEALTH_LOOK: Record<HealthState, [string, LucideIcon]> = { good: ["chip-covered", CircleCheck], look: ["chip-weak", Eye], attention: ["chip-gap", TriangleAlert], none: ["", CircleDashed] };
export function HealthChip({ state }: { state: HealthState }) {
  const [cls, Icon] = HEALTH_LOOK[state];
  return (
    <span className={`chip ${cls}`}>
      <Icon className="size-3.5" aria-hidden /> {HEALTH[state]}
    </span>
  );
}
const CATEGORY_LOOK: Record<Category, [string, LucideIcon]> = { critical: ["chip-gap", OctagonAlert], high: ["chip-gap", TriangleAlert], medium: ["chip-weak", CircleAlert], low: ["", CircleAlert], opportunity: ["chip-info", Lightbulb], positive: ["chip-covered", ThumbsUp], info: ["", Info] };
export function CategoryChip({ category }: { category: Category }) {
  const [cls, Icon] = CATEGORY_LOOK[category];
  return (
    <span className={`chip ${cls}`}>
      <Icon className="size-3.5" aria-hidden /> {CATEGORY[category]}
    </span>
  );
}
const LEVEL_LOOK: Record<Severity, [string, LucideIcon, string]> = { critical: ["chip-gap", OctagonAlert, "Critical"], high: ["chip-gap", TriangleAlert, "High"], medium: ["chip-weak", CircleAlert, "Medium"], low: ["", CircleAlert, "Low"] };
export function SeverityChip({ level }: { level: Severity }) {
  const [cls, Icon, label] = LEVEL_LOOK[level];
  return (
    <span className={`chip ${cls}`}>
      <Icon className="size-3.5" aria-hidden /> {label}
    </span>
  );
}
export const PriorityChip = ({ priority }: { priority: Priority }) => <span className={`chip ${priority === "urgent" ? "chip-gap" : priority === "high" ? "chip-weak" : ""}`}>{PRIORITY[priority]}</span>;
export const TaskChip = ({ status }: { status: TaskStatus }) => <span className={`chip ${{ new: "chip-info", approved: "", assigned: "", in_progress: "chip-info", blocked: "chip-gap", needs_review: "chip-weak", completed: "chip-covered", dismissed: "" }[status]}`}>{TASK_STATUS[status]}</span>;

/** The dot that marks an item nobody has opened. */
export const Fresh = ({ on }: { on: boolean }) =>
  on ? (
    <span className="inline-block size-2 flex-none rounded-full bg-gap" title="Not opened yet">
      <span className="sr-only">Not opened yet</span>
    </span>
  ) : null;

export function Who({ person, empty = "No one yet" }: { person: Person | null | undefined; empty?: string }) {
  if (!person) return <span className="text-ink-2">{empty}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar name={person.name} photo={person.photo} size={24} />
      <span className="truncate">{person.name}</span>
    </span>
  );
}

export function Meter({ value, label }: { value: number; label: string }) {
  return (
    <span className="block h-2 overflow-hidden rounded-full bg-line" role="img" aria-label={`${label}: ${Math.round(value * 100)}%`}>
      <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(value > 0 ? 2 : 0, value * 100)}%` }} />
    </span>
  );
}

// ── Choices ───────────────────────────────────────────────────────────────────
export function Choice({ label, value, onChange, options, id }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; id?: string }) {
  return (
    <select id={id} className="field !w-auto max-w-full pr-8" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </select>
  );
}

/** The days that are compared, kept in the address so a link shows the same numbers. */
export function CompareChoice({ value }: { value: CompareKey }) {
  const { get, set } = useUrlState();
  const now = (get("compare") || value) as CompareKey;
  const [own, setOwn] = useState(false);
  const from = get("from");
  const to = get("to");
  const custom = now === "custom" || own;
  return (
    <>
      <Choice
        label="Days to compare"
        value={custom ? "custom" : now}
        onChange={(v) => {
          setOwn(v === "custom");
          if (v !== "custom") set({ compare: v, from: null, to: null, page: null });
        }}
        options={Object.entries(COMPARE_LABEL)}
      />
      {custom && (
        <span className="flex items-center gap-1.5">
          <input type="date" className="field !w-auto" aria-label="From" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value, page: null, ...(to ? { compare: "custom" } : {}) })} />
          <span className="text-ink-2">to</span>
          <input type="date" className="field !w-auto" aria-label="To" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value, page: null, ...(from ? { compare: "custom" } : {}) })} />
        </span>
      )}
    </>
  );
}

/** Tabs on the left, search on the right, filters under them. Every list has the same head. */
export function ListHead({ tabs, tab, first, label, search, children }: { tabs: { key: string; label: string; count?: number }[]; tab: string; first: string; label: string; search?: string; children?: ReactNode }) {
  const { get, set } = useUrlState();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
        <div className="tab-strip">
          <Tabs label={label} value={tab} tabs={tabs} onChange={(k) => set({ tab: k === first ? null : k, page: null })} />
        </div>
        {search && (
          <div className="w-full py-2 sm:w-64">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder={search} />
          </div>
        )}
      </div>
      {children && <div className="tools border-b border-line px-[1.15rem] py-2.5">{children}</div>}
    </>
  );
}

// ── An opened item, shown as a page of its own ────────────────────────────────────────────────────────────────
export function Detail({ back, title, sub, label, onClose, actions, aside, children }: { back: string; title: ReactNode; sub?: ReactNode; label: string; onClose: () => void; actions?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  // read before the list is hidden, because hiding it already moves the page to the top
  const [y] = useState(() => (typeof window === "undefined" ? 0 : window.scrollY));
  useEffect(() => {
    close.current = onClose;
  });
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const list = box.current?.parentElement;
    window.scrollTo(0, 0);
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && !(e.target as HTMLElement).closest?.("input, textarea, select") && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      requestAnimationFrame(() => {
        // the list is only back when no other item was opened in its place
        if (!list?.isConnected || list.querySelector(":scope > .detail")) return;
        before?.focus?.({ preventScroll: true });
        window.scrollTo(0, y);
      });
    };
  }, [y]);
  return (
    <article ref={box} tabIndex={-1} aria-label={label} className="detail space-y-4 !outline-none">
      <button className="btn" onClick={onClose}>
        <ArrowLeft /> {back}
      </button>
      <header className="panel p-[1.15rem] sm:p-6">
        <h2 className="max-w-[60ch] text-[1.6rem] font-semibold leading-tight tracking-[-0.025em] [overflow-wrap:anywhere]">{title}</h2>
        {sub && <div className="mt-2 text-[0.9333rem] text-ink-2">{sub}</div>}
        {actions && <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className={aside ? "grid items-start gap-4 *:min-w-0 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]" : ""}>
        <div className="panel space-y-6 p-[1.15rem] sm:p-6">{children}</div>
        {aside && <div className="panel space-y-6 p-[1.15rem] sm:p-6">{aside}</div>}
      </div>
    </article>
  );
}
export function Block({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="font-bold">{title}</h3>
        {aside && <span className="text-[0.8267rem] text-ink-2">{aside}</span>}
      </div>
      {children}
    </section>
  );
}
export const Bullets = ({ items, ordered }: { items: string[]; ordered?: boolean }) => {
  const List = ordered ? "ol" : "ul";
  return (
    <List className={`space-y-1.5 pl-5 text-[0.9333rem] [overflow-wrap:anywhere] ${ordered ? "list-decimal" : "list-disc"} marker:text-ink-3`}>
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </List>
  );
};
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[0.9333rem]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Where a number comes from: source, its newest day and when it was read. */
export const Origin = ({ source, day, at }: { source: string; day: string | null; at: number | null }) => (
  <span className="text-[0.8rem] leading-snug text-ink-2">
    {source}
    {day ? `, up to ${show.day(day)}` : ""}
    {at ? `, read ${fmt.ago(at)}` : ""}
  </span>
);
