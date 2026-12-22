"use client";

import { Check, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, clearCache, post, setCached, useApi, type AuthState, type User } from "@/lib/api";
import { BigArt, Mark } from "./art";
import { Notice } from "./ui";

/** Only paths inside the app, so a crafted link cannot send someone elsewhere after signing in. */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  return raw;
}

function Frame({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="frame grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <main className="flex flex-col px-6 py-7 sm:px-12">
        <div className="flex items-center gap-2 font-display text-[1.25rem] font-bold tracking-tight">
          <Mark onLight size={30} /> MapRank
        </div>
        <div className="m-auto w-full max-w-[390px] py-10">
          <h1 className="text-[1.9rem] font-bold leading-tight tracking-tight">{title}</h1>
          <div className="mt-2 text-ink-2">{intro}</div>
          <div className="mt-7">{children}</div>
        </div>
      </main>
      <aside aria-hidden className="relative m-3 hidden overflow-hidden rounded-[18px] bg-rail text-rail-ink lg:block">
        <BigArt className="absolute inset-x-0 top-0 h-[82%] w-full [mask-image:linear-gradient(#000_70%,transparent)]" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-rail via-rail/80 to-transparent p-10 pt-28">
          <p className="max-w-[20ch] font-display text-[2rem] font-bold leading-[1.12] tracking-tight">Every topic your site should own, on one map.</p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {["Pages to write", "Links to add", "Pages to combine"].map((t) => (
              <li key={t} className="flex items-center gap-2 rounded-full bg-rail-2/80 py-1.5 pl-2 pr-3.5 text-[0.9rem] font-medium">
                <span className="grid size-5 place-items-center rounded-full bg-lime text-rail">
                  <Check className="size-3" strokeWidth={3.5} />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

function PasswordField({ id, label, value, onChange, autoComplete, hint, autoFocus }: { id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input id={id} className="field pr-10" type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} aria-describedby={hint ? `${id}-hint` : undefined} required />
        <button type="button" className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded text-ink-3 hover:text-ink" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** Shared submit handling: one request at a time, server message on failure. */
function useSubmit(fn: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

function useEnter() {
  const router = useRouter();
  return (user: User, to: string) => {
    clearCache();
    setCached("/auth/state", { needsSetup: false, user } satisfies AuthState);
    router.replace(to);
  };
}

export function Login() {
  const params = useSearchParams();
  const router = useRouter();
  const enter = useEnter();
  const next = safeNext(params.get("next"));
  const { data: state } = useApi<AuthState>("/auth/state");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  useEffect(() => {
    if (state?.needsSetup) router.replace("/setup");
    else if (state?.user) router.replace(next);
  }, [state, next, router]);
  const { busy, error, submit } = useSubmit(async () => {
    const { user } = await post<{ user: User }>("/auth/login", { email, password, remember });
    enter(user, next);
  });
  return (
    <Frame title="Sign in" intro="Use the email and password for your MapRank account.">
      <form onSubmit={submit} className="space-y-5">
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input id="email" className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
        </div>
        <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        <div className="flex items-center justify-between gap-4 text-[0.9333rem]">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="check" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed in
          </label>
          <Link href="/forgot" className="font-semibold underline">
            Forgot password?
          </Link>
        </div>
        <button className="btn btn-primary h-11 w-full text-base" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </Frame>
  );
}

export function Setup() {
  const router = useRouter();
  const enter = useEnter();
  const { data: state } = useApi<AuthState>("/auth/state");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  useEffect(() => {
    if (state && !state.needsSetup) router.replace(state.user ? "/" : "/login");
  }, [state, router]);
  const { busy, error, submit } = useSubmit(async () => {
    const { user } = await post<{ user: User }>("/auth/setup", { name, email, password });
    enter(user, "/");
  });
  return (
    <Frame title="Create the owner account" intro="This is the first account on this computer. You can invite other people once you are in.">
      <form onSubmit={submit} className="space-y-5">
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <label className="label" htmlFor="name">
            Your name
          </label>
          <input id="name" className="field" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </div>
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input id="email" className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 10 characters. A few unrelated words work well." />
        <button className="btn btn-primary h-11 w-full text-base" disabled={busy}>
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>
    </Frame>
  );
}

export function Forgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit(async () => {
    await post("/auth/forgot", { email });
    setSent(true);
  });
  if (sent)
    return (
      <Frame title="Check your email" intro={`If ${email} has an account, a reset link is on its way. It works once and expires in one hour.`}>
        <div className="space-y-4">
          {process.env.NODE_ENV === "development" && (
            <Notice>
              Running locally? Email goes to the test inbox at{" "}
              <a className="font-semibold underline" href="http://localhost:4326" target="_blank" rel="noreferrer">
                localhost:4326
              </a>
              .
            </Notice>
          )}
          <Link href="/login" className="btn w-full">
            Back to sign in
          </Link>
        </div>
      </Frame>
    );
  return (
    <Frame title="Reset your password" intro="Enter your account email and we will send you a link to choose a new password.">
      <form onSubmit={submit} className="space-y-5">
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input id="email" className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
        </div>
        <button className="btn btn-primary h-11 w-full text-base" disabled={busy}>
          {busy ? "Sending…" : "Send reset link"}
        </button>
        <p className="text-center text-[0.9333rem]">
          <Link href="/login" className="font-semibold underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </Frame>
  );
}

export function Reset() {
  const params = useSearchParams();
  const enter = useEnter();
  const token = params.get("token") ?? "";
  const [info, setInfo] = useState<{ kind: string; email: string; name: string } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  useEffect(() => {
    api<{ kind: string; email: string; name: string }>(`/auth/token?token=${encodeURIComponent(token)}`).then(setInfo, (e: Error) => setBad(e.message));
  }, [token]);
  const { busy, error, submit } = useSubmit(async () => {
    const { user } = await post<{ user: User }>("/auth/reset", { token, password });
    enter(user, "/");
  });
  const invite = params.get("invite") === "1";
  if (bad)
    return (
      <Frame title="This link no longer works" intro={bad}>
        {invite ? (
          <p>Ask the person who invited you to send the invitation again.</p>
        ) : (
          <Link href="/forgot" className="btn btn-primary w-full">
            Send a new link
          </Link>
        )}
      </Frame>
    );
  return (
    <Frame title={invite ? `Welcome${info ? `, ${info.name.split(" ")[0]}` : ""}` : "Choose a new password"} intro={info ? `For ${info.email}.` : "Checking your link…"}>
      <form onSubmit={submit} className="space-y-5">
        {error && <Notice tone="error">{error}</Notice>}
        <input type="hidden" autoComplete="username" value={info?.email ?? ""} readOnly />
        <PasswordField id="password" label="New password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 10 characters. A few unrelated words work well." autoFocus />
        <button className="btn btn-primary h-11 w-full text-base" disabled={busy || !info}>
          {busy ? "Saving…" : invite ? "Open MapRank" : "Save and sign in"}
        </button>
      </form>
    </Frame>
  );
}
