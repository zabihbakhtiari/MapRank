"use client";

import { Clock3 } from "lucide-react";
import { useSyncExternalStore } from "react";

const listen = (fn: () => void) => {
  const t = setInterval(fn, 1000);
  return () => clearInterval(t);
};
/** The minute it is now where the browser is. Moves on by itself. */
const useMinute = () =>
  useSyncExternalStore(
    listen,
    () => Math.floor(Date.now() / 60_000),
    () => 0,
  ) * 60_000;

const part = (hour: number) => (hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
/** "Asia/Kuala_Lumpur" becomes "Kuala Lumpur". */
function place(zone: string | undefined): string | null {
  const city = zone?.split("/").at(-1)?.replace(/_/g, " ");
  return !city || /^(etc|utc|gmt)/i.test(zone!) ? (zone ?? null) : city;
}

export function Greeting({ name }: { name: string }) {
  const now = new Date(useMinute());
  return (
    <>
      {part(now.getHours())}, {name.trim().split(/\s+/)[0]}
    </>
  );
}

/** The day and time on the clock of the person who is signed in, taken from their browser. */
export function LocalTime({ first }: { first: boolean }) {
  const now = new Date(useMinute());
  const zone = place(Intl.DateTimeFormat().resolvedOptions().timeZone);
  return (
    <p className="mt-1 flex items-start gap-1.5 text-[0.9rem] leading-snug text-ink-2">
      <Clock3 className="mt-[0.12em] size-4 flex-none text-brand" aria-hidden />
      <span>
        {first ? "Welcome to MapRank" : "Welcome back"}. {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}, <time className="font-semibold tabular-nums text-ink">{now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
        {zone && <span className="max-sm:hidden"> in {zone}</span>}.
      </span>
    </p>
  );
}
