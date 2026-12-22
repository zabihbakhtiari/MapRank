"use client";

import { CircleCheck, CircleHelp, FilePlus2, GitMerge, Heading, Link2, ListPlus, MessageCircleQuestion, PencilLine, Quote, SignalHigh, SignalLow, SignalMedium, TextCursorInput, type LucideIcon } from "lucide-react";
import { BASIS_LABEL, CONFIDENCE, NO_VOLUME, fmt, type Action, type Confidence, type Evidence, type Places } from "@/lib/api";

export const ACTION_ICON: Record<Action, LucideIcon> = { "new-page": FilePlus2, "improve-page": PencilLine, "add-section": ListPlus, "add-faq": MessageCircleQuestion, "title-meta": Heading, wording: TextCursorInput, links: Link2, merge: GitMerge, none: CircleCheck };

const SURE: Record<Confidence, [string, LucideIcon]> = { high: ["chip-covered", SignalHigh], medium: ["", SignalMedium], low: ["chip-weak", SignalLow], none: ["chip-weak", CircleHelp] };
/** How sure the tool is, in words. */
export function Sure({ value, full }: { value: Confidence; full?: boolean }) {
  const [cls, Icon] = SURE[value];
  return (
    <span className={`chip ${cls}`} title={`Confidence: ${CONFIDENCE[value].toLowerCase()}`}>
      <Icon className="size-3.5" aria-hidden /> {value === "none" ? "Not sure" : `${CONFIDENCE[value]}${full ? " confidence" : ""}`}
    </span>
  );
}

/** A number of searches. A missing one says so, because unknown is not the same as zero. */
export function Volume({ value, short }: { value: number | null; short?: boolean }) {
  if (value === null)
    return (
      <span className="text-ink-3" title={NO_VOLUME}>
        {short ? <span aria-hidden>–</span> : NO_VOLUME}
        {short && <span className="sr-only">{NO_VOLUME}</span>}
      </span>
    );
  return <>{fmt.num(value)}</>;
}

/** The place belongs to the number, so it stands in every heading. */
export const wideHead = (p: Places | undefined) => (p?.wide ? `Searches, ${p.wide}` : "Searches a month");
export const localHead = (p: Places | undefined) => (p?.local ? `Searches, ${p.local}` : null);

export function EvidenceList({ items, wide }: { items: Evidence[]; wide?: boolean }) {
  if (!items.length) return null;
  return (
    <ul className={wide ? "grid gap-x-8 gap-y-3.5 md:grid-cols-2" : "divide-y divide-line"}>
      {items.map((e, i) => (
        <li key={i} className={`flex items-start gap-2.5 ${wide ? "" : "py-2.5 first:pt-0 last:pb-0"}`}>
          <Quote className="mt-0.5 size-3.5 flex-none text-ink-3" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{e.label}:</span> <span className="[overflow-wrap:anywhere]">{e.seen}</span>
            {e.url && (
              <>
                {" "}
                <a href={e.url} target="_blank" rel="noreferrer" className="url hover:underline">
                  {fmt.path(e.url)}
                </a>
              </>
            )}
            <span className="block text-[0.8rem] text-ink-2">{BASIS_LABEL[e.basis]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
