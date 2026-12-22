"use client";

import { useRef, useState, type FormEvent } from "react";
import { ROLE_TEXT, api, fmt, invalidate, post, useApi, type User } from "@/lib/api";
import { useMe } from "./shell";
import { Avatar, Notice, PageHeader } from "./ui";

type Message = { text: string; ok: boolean };

/** Crops to a square and shrinks in the browser, so only a few KB are stored. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
  return canvas.toDataURL("image/jpeg", 0.86);
}

export function Profile() {
  const me = useMe();
  return (
    <div className="page grid items-start gap-4 xl:grid-cols-2 wide:grid-cols-3 *:min-w-0">
      <div className="xl:col-span-full">
        <PageHeader sub={<span className="first-letter:uppercase inline-block">{`${me.role}. ${ROLE_TEXT[me.role]}.`}</span>} />
      </div>
      <Details me={me} />
      <Password />
      <Sessions />
    </div>
  );
}

function Details({ me }: { me: User }) {
  const [form, setForm] = useState({ name: me.name, email: me.email, notify: me.notify, photo: me.photo, password: "" });
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const emailChanged = form.email.trim().toLowerCase() !== me.email.toLowerCase();
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/me", { method: "PATCH", body: JSON.stringify(form) });
      setForm((f) => ({ ...f, password: "" }));
      invalidate("/auth/state");
      setMessage({ text: "Profile saved.", ok: true });
    } catch (err) {
      setMessage({ text: (err as Error).message, ok: false });
    }
    setBusy(false);
  }
  return (
    <form onSubmit={save} className="panel space-y-5 p-5">
      <h2 className="panel-title">Details</h2>
      {message && <Notice tone={message.ok ? "ok" : "error"}>{message.text}</Notice>}
      <div className="flex items-center gap-4">
        <Avatar name={form.name || me.name} photo={form.photo} size={64} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" onClick={() => file.current?.click()}>
            Choose photo
          </button>
          {form.photo && (
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => setForm({ ...form, photo: null })}>
              Remove
            </button>
          )}
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            aria-label="Profile photo"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const photo = await shrink(f);
                setForm((prev) => ({ ...prev, photo }));
              } catch {
                setMessage({ text: "That file could not be read as an image. Try a PNG or JPG.", ok: false });
              }
            }}
          />
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="p-name">
            Name
          </label>
          <input id="p-name" className="field" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </div>
        <div>
          <label className="label" htmlFor="p-email">
            Email
          </label>
          <input id="p-email" type="email" className="field" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </div>
      </div>
      {emailChanged && (
        <div className="max-w-sm">
          <label className="label" htmlFor="p-confirm">
            Current password, to change your email
          </label>
          <input id="p-confirm" type="password" className="field" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        </div>
      )}
      <label className="flex cursor-pointer items-center gap-2.5">
        <input type="checkbox" className="check" checked={form.notify} onChange={(e) => setForm({ ...form, notify: e.target.checked })} />
        Email me when an analysis finishes
      </label>
      <button className="btn btn-primary" disabled={busy}>
        {busy ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

function Password() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/me/password", { current, next });
      setCurrent("");
      setNext("");
      invalidate("/me/sessions");
      setMessage({ text: "Password changed. Your other devices were signed out.", ok: true });
    } catch (err) {
      setMessage({ text: (err as Error).message, ok: false });
    }
    setBusy(false);
  }
  return (
    <form onSubmit={save} className="panel space-y-5 p-5">
      <h2 className="panel-title">Password</h2>
      {message && <Notice tone={message.ok ? "ok" : "error"}>{message.text}</Notice>}
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pw-now">
            Current password
          </label>
          <input id="pw-now" type="password" className="field" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pw-next">
            New password
          </label>
          <input id="pw-next" type="password" className="field" autoComplete="new-password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} required />
          <p className="hint">At least 10 characters.</p>
        </div>
      </div>
      <button className="btn" disabled={busy}>
        {busy ? "Changing…" : "Change password"}
      </button>
    </form>
  );
}

function Sessions() {
  const { data } = useApi<{ sessions: { id: string; createdAt: number; ip: string; location: string; device: string; current: boolean }[] }>("/me/sessions");
  const sessions = data?.sessions ?? [];
  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="panel-title">Where you are signed in</h2>
        {sessions.length > 1 && (
          <button
            className="btn btn-sm"
            onClick={async () => {
              await post("/me/sessions/clear");
              invalidate("/me/sessions");
            }}
          >
            Sign out everywhere else
          </button>
        )}
      </div>
      <ul className="mt-3 divide-y divide-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
            <span className="font-semibold">
              {s.device}
              {s.current && <span className="font-normal text-ink-2"> (this device)</span>}
            </span>
            <span className="text-[0.8667rem] text-ink-2">
              {s.location}, since {fmt.time(s.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
