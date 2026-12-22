"use client";

import { Archive, Check, ChevronLeft, ChevronRight, RotateCcw, Search, Trash2, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { STATUS_LABEL, post, zoneColor, zoneOfCode, type Intent, type ItemKind, type ItemState, type Status } from "@/lib/api";

/** Reads and writes list state in the URL so views can be bookmarked and survive reloads. */
export function useUrlState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = useCallback((key: string) => params.get(key) ?? "", [params]);
  const set = useCallback(
    (updates: Record<string, string | null>, opts?: { push?: boolean }) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      const url = `${pathname}?${next.toString()}`;
      if (opts?.push) router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [params, pathname, router],
  );
  return { get, set, params };
}

/** Zone plate: the lettered, coloured code that identifies a pillar or topic everywhere in the app. */
export function Plate({ code, large, title }: { code: string | null | undefined; large?: boolean; title?: string }) {
  if (!code)
    return (
      <span className={`plate plate-none ${large ? "plate-lg" : ""}`} title="Not on the map">
        –
      </span>
    );
  return (
    <span className={`plate ${large ? "plate-lg" : ""}`} style={{ ["--zone" as string]: zoneColor(zoneOfCode(code)) }} title={title}>
      {code}
    </span>
  );
}

/** Coverage as shape plus colour: solid = covered, half = weak, ring = gap. */
export function StatusDot({ status, size = 12 }: { status: Status; size?: number }) {
  const color = status === "covered" ? "var(--covered)" : status === "weak" ? "var(--weak)" : "var(--gap)";
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden className="flex-none">
      <circle cx="6" cy="6" r="4.6" fill={status === "covered" ? color : "none"} stroke={color} strokeWidth="1.8" />
      {status === "weak" && <path d="M6 1.4 A4.6 4.6 0 0 0 6 10.6 Z" fill={color} />}
    </svg>
  );
}

export function StatusChip({ status }: { status: Status }) {
  return (
    <span className={`chip chip-${status}`}>
      <StatusDot status={status} size={10} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Stamp({ state }: { state: ItemState }) {
  if (state === "open") return null;
  return (
    <span className="stamp" style={{ color: state === "done" ? "var(--brand-deep)" : "var(--ink-2)" }}>
      {state}
    </span>
  );
}

export function Tabs({ tabs, value, onChange, label }: { tabs: { key: string; label: string; count?: number }[]; value: string; onChange: (key: string) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-x-5">
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.key)}
            className={`-mb-px flex h-12 items-center gap-2 border-b-2 text-[0.9333rem] font-semibold transition-colors ${on ? "border-brand text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
          >
            {t.label}
            {t.count !== undefined && <span className={`rounded-full px-1.5 text-[0.7667rem] leading-[1.35rem] ${on ? "bg-brand-wash text-brand-deep" : "bg-sunken text-ink-2"}`}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [synced, setSynced] = useState(value);
  if (synced !== value) {
    setSynced(value);
    setText(value);
  }
  return (
    <label className="relative block w-full sm:max-w-xs">
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        className="field pl-8 pr-8"
        type="search"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            setSynced(v); // our own change coming back must not overwrite newer typing
            onChange(v);
          }, 220);
        }}
      />
      {text && (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-ink-3 hover:bg-sunken hover:text-ink"
          onClick={() => {
            setText("");
            onChange("");
          }}
        >
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select className="field w-auto pr-8" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Pager({ page, pages, total, onPage, noun }: { page: number; pages: number; total: number; onPage: (p: number) => void; noun: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line px-[1.15rem] py-3 text-[0.8667rem] text-ink-2">
      <span>
        Page {page} of {pages} · {total.toLocaleString("en-US")} {noun}
      </span>
      <div className="flex gap-2">
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft /> Previous
        </button>
        <button className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next <ChevronRight />
        </button>
      </div>
    </div>
  );
}

const NONE: ReadonlySet<string> = new Set();

/** Row selection. It belongs to the rows on screen, so it is empty as soon as they change. */
export function useSelection(ids: string[]) {
  const key = ids.join(",");
  const [state, setState] = useState<{ key: string; set: ReadonlySet<string> }>({ key, set: NONE });
  const selected = state.key === key ? state.set : NONE;
  const all = ids.length > 0 && ids.every((id) => selected.has(id));
  const some = !all && ids.some((id) => selected.has(id));
  const put = (set: ReadonlySet<string>) => setState({ key, set });
  return {
    selected,
    all,
    some,
    toggle: (id: string) => {
      const next = new Set(selected);
      if (!next.delete(id)) next.add(id);
      put(next);
    },
    toggleAll: () => put(all ? NONE : new Set(ids)),
    clear: () => put(NONE),
  };
}

export function SelectAll({ all, some, onChange, label }: { all: boolean; some: boolean; onChange: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return <input ref={ref} type="checkbox" className="check" checked={all} onChange={onChange} aria-label={label} />;
}

/** Bar above a table: N selected with Done, Dismiss, Restore and Delete. Delete asks first. */
export function BulkBar({
  projectId,
  kind,
  ids,
  noun,
  onDone,
  doneLabel = "Mark done",
}: {
  projectId: string;
  kind: ItemKind;
  ids: string[];
  noun: string;
  onDone: (message: string, ok: boolean) => void;
  doneLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  // the confirmation only counts for the number of rows it was asked about
  const [confirmFor, setConfirmFor] = useState(0);
  const confirm = confirmFor === ids.length;
  const setConfirm = (on: boolean) => setConfirmFor(on ? ids.length : 0);
  if (!ids.length) return null;
  const run = async (state: ItemState, verb: string) => {
    setBusy(true);
    try {
      await post(`/projects/${projectId}/state`, { kind, ids, state });
      onDone(`${ids.length} ${noun}${ids.length === 1 ? "" : "s"} ${verb}.`, true);
    } catch (e) {
      onDone((e as Error).message, false);
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-wash px-[1.15rem] py-2.5" role="region" aria-label="Bulk actions">
      <span className="mr-1 text-[0.9333rem] font-bold">{ids.length} selected</span>
      {confirm ? (
        <>
          <span className="text-[0.9333rem]">
            Delete {ids.length} {noun}
            {ids.length === 1 ? "" : "s"} for good? They will not come back on the next analysis.
          </span>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run("deleted", "deleted")}>
            <Trash2 /> Yes, delete
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm(false)}>
            Keep
          </button>
        </>
      ) : (
        <>
          <button className="btn btn-sm" disabled={busy} onClick={() => run("done", "marked done")}>
            <Check /> {doneLabel}
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => run("dismissed", "dismissed")}>
            <Archive /> Dismiss
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => run("open", "put back in the open queue")}>
            <RotateCcw /> Restore
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => setConfirm(true)}>
            <Trash2 /> Delete
          </button>
        </>
      )}
    </div>
  );
}

/** Archive, restore and delete for projects and people. Delete asks first. */
export function ArchiveBar({ ids, noun, plural, path, warning, onDone }: { ids: string[]; noun: string; plural: string; path: string; warning: string; onDone: (message: string, ok: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  // the confirmation only counts for the number of rows it was asked about
  const [confirmFor, setConfirmFor] = useState(0);
  const confirm = confirmFor === ids.length;
  const setConfirm = (on: boolean) => setConfirmFor(on ? ids.length : 0);
  if (!ids.length) return null;
  const what = `${ids.length} ${ids.length === 1 ? noun : plural}`;
  const run = async (action: string, verb: string) => {
    setBusy(true);
    try {
      await post(path, { ids, action });
      onDone(`${what} ${verb}.`, true);
    } catch (e) {
      onDone((e as Error).message, false);
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-wash px-[1.15rem] py-2.5" role="region" aria-label="Bulk actions">
      <span className="mr-1 text-[0.9333rem] font-bold">{ids.length} selected</span>
      {confirm ? (
        <>
          <span className="text-[0.9333rem]">
            Delete {what} for good? {warning}
          </span>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => run("delete", "deleted")}>
            <Trash2 /> Yes, delete
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm(false)}>
            Keep
          </button>
        </>
      ) : (
        <>
          <button className="btn btn-sm" disabled={busy} onClick={() => run("archive", "archived")}>
            <Archive /> Archive
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => run("restore", "restored")}>
            <RotateCcw /> Restore
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => setConfirm(true)}>
            <Trash2 /> Delete
          </button>
        </>
      )}
    </div>
  );
}

export function Avatar({ name, photo, size = 32 }: { name: string; photo: string | null; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element -- a small data URL from the database, nothing to optimise
  if (photo) return <img src={photo} alt="" width={size} height={size} className="flex-none rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span aria-hidden className="grid flex-none place-items-center rounded-full bg-rail-2 font-bold text-rail-ink" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials}
    </span>
  );
}

/** The page title itself sits in the top bar; this is the line under it, with the page's actions. */
export function PageHeader({ sub, children }: { sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-0 text-ink-2">{sub}</p>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export const INTENTS: { key: Intent; letter: string; label: string; color: string }[] = [
  { key: "informational", letter: "I", label: "Informational", color: "var(--i-info)" },
  { key: "commercial", letter: "C", label: "Commercial", color: "var(--i-comm)" },
  { key: "navigational", letter: "N", label: "Navigational", color: "var(--i-navi)" },
  { key: "transactional", letter: "T", label: "Transactional", color: "var(--i-tran)" },
];

/** Search intent as a lettered badge, the way keyword tools write it. */
export function IntentBadge({ intent, full }: { intent: Intent; full?: boolean }) {
  const i = INTENTS.find((x) => x.key === intent)!;
  return (
    <span className="inline-flex items-center gap-2" title={i.label}>
      <span className="grid size-[1.45rem] flex-none place-items-center rounded-md text-[0.7867rem] font-bold" style={{ background: `color-mix(in oklab, ${i.color} 16%, white)`, color: `color-mix(in oklab, ${i.color} 62%, black)` }} aria-hidden={full}>
        {i.letter}
      </span>
      {full ? i.label : <span className="sr-only">{i.label}</span>}
    </span>
  );
}

/** Keyword difficulty: number first, colour second. */
export function Kd({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-3">–</span>;
  const [c, word] = value < 30 ? ["var(--covered)", "Easy"] : value < 50 ? ["var(--weak)", "Medium"] : value < 70 ? ["oklch(0.63 0.17 45)", "Hard"] : ["var(--gap)", "Very hard"];
  return (
    <span className="inline-flex items-center gap-1.5" title={word}>
      {value}
      <span className="size-2.5 rounded-full" style={{ background: c }} aria-hidden />
      <span className="sr-only">{word}</span>
    </span>
  );
}

/** A 0 to 100 score with its bar. */
export function Score({ value }: { value: number }) {
  const v = Math.round(value);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-line" aria-hidden>
        <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, v)}%` }} />
      </span>
      <span className="w-6 text-right font-semibold">{v}</span>
    </span>
  );
}

export interface Part {
  label: string;
  value: number;
  color: string;
}

/** Ring chart. Segments have a gap between them and name themselves on hover. */
export function Ring({ parts, size = 148, width = 16, children }: { parts: Part[]; size?: number; width?: number; children?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = (size - width) / 2;
  const around = 2 * Math.PI * r;
  const shown = parts.filter((p) => p.value > 0);
  const gap = shown.length > 1 ? 3 : 0;
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((s, p) => s + p.value, 0));
  const at = hover === null ? null : shown[hover];
  return (
    <div className="relative flex-none" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(", ")}>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`} fill="none" strokeWidth={width}>
          <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--sunken)" />
          {shown.map((p, i) => (
            <circle
              key={p.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={p.color}
              strokeDasharray={`${Math.max(1, (p.value / total) * around - gap)} ${around}`}
              strokeDashoffset={-(starts[i] / total) * around}
              opacity={hover === null || hover === i ? 1 : 0.35}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          ))}
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        {at && size > 90 ? (
          <span>
            <span className="block font-display text-[1.6rem] font-bold leading-none">{at.value.toLocaleString("en-US")}</span>
            <span className="mt-1 block text-[0.8rem] text-ink-2">{at.label}</span>
          </span>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

export function Notice({ children, tone = "info", onClose }: { children: ReactNode; tone?: "info" | "warn" | "error" | "ok"; onClose?: () => void }) {
  const cls = tone === "error" ? "border-danger/40 bg-gap-wash" : tone === "warn" ? "border-weak/40 bg-weak-wash" : tone === "ok" ? "border-covered/40 bg-covered-wash" : "border-line-strong bg-surface";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-[0.9333rem] ${cls}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button aria-label="Dismiss message" className="grid size-6 flex-none place-items-center rounded hover:bg-black/5" onClick={onClose}>
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-16 text-center">
      <p className="font-display text-[1.1333rem] font-bold">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-[52ch] text-[0.9333rem] text-ink-2">{children}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-4" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-9" style={{ width: `${96 - (i % 3) * 7}%` }} />
      ))}
    </div>
  );
}

export function ExternalUrl({ url, short = true }: { url: string; short?: boolean }) {
  let label = url;
  if (short) {
    try {
      label = new URL(url).pathname;
    } catch {
      /* keep full */
    }
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="url hover:text-ink hover:underline" title={url}>
      {label}
    </a>
  );
}
