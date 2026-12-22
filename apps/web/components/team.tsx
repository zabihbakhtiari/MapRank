"use client";

import { Send, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ROLE_TEXT, api, fmt, invalidate, post, useApi, type Paged, type Role, type User } from "@/lib/api";
import { useMe } from "./shell";
import { ArchiveBar, Avatar, Empty, Notice, PageHeader, Pager, SearchBox, SelectAll, TableSkeleton, Tabs, useSelection, useUrlState } from "./ui";

type InviteResult = { user: User; mailed: boolean; link: string | null };
type Message = { text: string; ok: boolean; link?: string | null };

const inviteMessage = (r: InviteResult): Message =>
  r.mailed ? { text: `Invitation sent to ${r.user.email}.`, ok: true } : { text: `The email to ${r.user.email} could not be sent. Pass this link on yourself; it works once and expires in seven days.`, ok: false, link: r.link };

export function Team() {
  const me = useMe();
  const { get, set } = useUrlState();
  const tab = get("tab") || "all";
  const { data, error } = useApi<Paged<User>>(`/users?${new URLSearchParams({ tab, q: get("q"), page: get("page") })}`);
  const items = data?.items ?? [];
  const roles = (["viewer", "editor", "admin", "owner"] as Role[]).filter((r) => r !== "owner" || me.role === "owner");
  const editable = (u: User) => u.id !== me.id && (u.role !== "owner" || me.role === "owner");
  const sel = useSelection(items.filter(editable).map((u) => u.id));
  const [message, setMessage] = useState<Message | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "editor" as Role });
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<Message>) {
    setBusy(true);
    try {
      setMessage(await fn());
      invalidate("/users");
      return true;
    } catch (e) {
      setMessage({ text: (e as Error).message, ok: false });
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function invite(e: FormEvent) {
    e.preventDefault();
    if (await run(async () => inviteMessage(await post<InviteResult>("/users", form)))) {
      setForm({ name: "", email: "", role: "editor" });
      setAdding(false);
    }
  }

  const t = data?.tabs;
  return (
    <div className="page space-y-4">
      <PageHeader sub={t ? `${t.all} in total: ${t.active} active, ${t.invited} invited, ${t.archived} archived` : " "}>
        <button className={`btn ${adding ? "" : "btn-primary"}`} aria-expanded={adding} onClick={() => setAdding(!adding)}>
          <UserPlus /> {adding ? "Close" : "Invite someone"}
        </button>
      </PageHeader>
      {message && (
        <Notice tone={message.ok ? "ok" : "error"} onClose={() => setMessage(null)}>
          {message.text}
          {message.link && <input className="field mt-2 font-mono text-[0.8rem]" readOnly value={message.link} aria-label="Invitation link" onFocus={(e) => e.target.select()} />}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {adding && (
        <form onSubmit={invite} className="panel grid gap-4 p-4 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-start">
          <div>
            <label className="label" htmlFor="inv-name">
              Name
            </label>
            <input id="inv-name" className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus required />
          </div>
          <div>
            <label className="label" htmlFor="inv-email">
              Email
            </label>
            <input id="inv-email" type="email" className="field" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div>
            <label className="label" htmlFor="inv-role">
              Role
            </label>
            <select id="inv-role" className="field capitalize" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {roles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary sm:mt-[1.55rem]" disabled={busy}>
            <Send /> Send invitation
          </button>
          <p className="hint mt-0 sm:col-span-4">{ROLE_TEXT[form.role]}.</p>
        </form>
      )}
      <section className="panel overflow-hidden" aria-label="People">
        <div className="flex flex-wrap items-center justify-between gap-x-6 border-b border-line px-[1.15rem]">
          <Tabs
            label="Account status"
            value={tab}
            onChange={(k) => set({ tab: k === "all" ? null : k, page: null })}
            tabs={[
              { key: "all", label: "All", count: t?.all },
              { key: "active", label: "Active", count: t?.active },
              { key: "invited", label: "Invited", count: t?.invited },
              { key: "archived", label: "Archived", count: t?.archived },
            ]}
          />
          <div className="w-full pb-2.5 sm:w-64 sm:pb-0">
            <SearchBox value={get("q")} onChange={(q) => set({ q, page: null })} placeholder="Search people" />
          </div>
        </div>
        <ArchiveBar
          ids={[...sel.selected]}
          noun="person"
          plural="people"
          path="/users/bulk"
          warning="They lose access at once. Their activity stays in the log."
          onDone={(text, ok) => {
            setMessage({ text, ok });
            if (ok) sel.clear();
            invalidate("/users");
          }}
        />
        {!data ? (
          <TableSkeleton rows={3} />
        ) : items.length === 0 ? (
          <Empty title={get("q") ? `Nobody matches “${get("q")}”` : "Nobody here"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[680px]">
              <thead>
                <tr>
                  <th className="w-9">
                    <SelectAll all={sel.all} some={sel.some} onChange={sel.toggleAll} label="Select everyone on this page" />
                  </th>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => (
                  <tr key={u.id} data-selected={sel.selected.has(u.id)}>
                    <td>
                      <input type="checkbox" className="check disabled:opacity-40" disabled={!editable(u)} checked={sel.selected.has(u.id)} onChange={() => sel.toggle(u.id)} aria-label={`Select ${u.name}`} />
                    </td>
                    <td>
                      <span className="flex items-center gap-3">
                        <Avatar name={u.name} photo={u.photo} />
                        <span className="min-w-0">
                          <span className="block font-bold">
                            {u.name}
                            {u.id === me.id && <span className="font-normal text-ink-2"> (you)</span>}
                          </span>
                          <span className="block text-[0.8667rem] text-ink-2">{u.email}</span>
                        </span>
                      </span>
                    </td>
                    <td>
                      {editable(u) ? (
                        <select
                          className="field w-auto capitalize"
                          aria-label={`Role for ${u.name}`}
                          value={u.role}
                          disabled={busy}
                          onChange={(e) =>
                            run(async () => {
                              const r = await api<{ user: User }>(`/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ role: e.target.value }) });
                              return { text: `${r.user.name} now has the ${r.user.role} role.`, ok: true };
                            })
                          }
                        >
                          {roles.map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="capitalize">{u.role}</span>
                      )}
                    </td>
                    <td>
                      {!u.active ? (
                        <span className="chip">Archived</span>
                      ) : u.pending ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="chip chip-weak">Invited</span>
                          <button className="btn btn-sm" disabled={busy} onClick={() => run(async () => inviteMessage(await post<InviteResult>(`/users/${u.id}/invite`)))}>
                            Send again
                          </button>
                        </span>
                      ) : (
                        <span className="chip chip-covered">Active</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-ink-2">{fmt.ago(u.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} noun={data.total === 1 ? "person" : "people"} onPage={(p) => set({ page: String(p) })} />}
      </section>
    </div>
  );
}
