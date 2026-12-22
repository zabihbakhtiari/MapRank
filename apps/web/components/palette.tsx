"use client";

import { Activity, ArrowRight, CircleUser, FolderKanban, Plus, Search, Users, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { can, topicHref, useApi, type Project, type TopicList, type User } from "@/lib/api";
import { monitorHref } from "@/lib/monitor";
import { VIEWS } from "./monitor/views";
import { sectionHref, sectionsFor } from "./sections";
import { Plate } from "./ui";

interface Item {
  id: string;
  group: string;
  label: string;
  note?: string;
  href: string;
  icon?: LucideIcon;
  code?: string;
}

/** Search everything: pages of the app, projects, and the topics of the open project. */
export function Palette({ user, projects, project, onClose }: { user: User; projects: Project[]; project: Project | undefined; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const q = useDeferredValue(text.trim().toLowerCase());
  const { data: topics } = useApi<TopicList>(project?.hasResults && q.length > 1 ? `/projects/${project.id}/topics?tab=all&q=${encodeURIComponent(q)}` : null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const hit = (s: string) => !q || q.split(/\s+/).every((w) => s.toLowerCase().includes(w));
  const pages: Item[] = [
    { id: "projects", group: "Go to", label: "All projects", href: "/", icon: FolderKanban },
    ...(can(user, "editor") ? [{ id: "new", group: "Go to", label: "New topical map", href: "/new", icon: Plus }] : []),
    ...(can(user, "admin")
      ? [
          { id: "team", group: "Go to", label: "People", href: "/team", icon: Users },
          { id: "activity", group: "Go to", label: "Activity log", href: "/activity", icon: Activity },
        ]
      : []),
    { id: "profile", group: "Go to", label: "Your profile", href: "/profile", icon: CircleUser },
  ];
  const items: Item[] = [
    ...(project ? sectionsFor(project.mode).map((s) => ({ id: `s-${s.key}`, group: project.name, label: s.long, href: sectionHref(project.id, s.key), icon: s.icon })) : []),
    ...projects.map((p) => ({ id: p.id, group: "Projects", label: p.name, note: p.mode === "existing" ? "Existing site" : "New site", href: `/project?id=${p.id}` })),
    ...VIEWS.map((v) => ({ id: `m-${v.key}`, group: "SEO Monitoring", label: v.label, note: v.note, href: monitorHref(v.key, project && v.key !== "projects" ? project.id : null), icon: v.icon })),
    ...pages,
  ].filter((i) => hit(`${i.label} ${i.group === project?.name ? "" : i.group}`));
  if (q.length > 1 && project)
    items.unshift(...(topics?.items ?? []).slice(0, 8).map((n) => ({ id: `t-${n.id}`, group: `Topics in ${project.name}`, label: n.title, note: n.primaryKeyword, code: n.code, href: topicHref(project.id, n.id) })));
  const shown = items.slice(0, 24);
  const at = Math.min(index, shown.length - 1);

  function go(i: Item | undefined) {
    if (!i) return;
    onClose();
    router.push(i.href);
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Search"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="pop mx-auto mt-[10vh] w-[min(620px,calc(100vw-2rem))] overflow-hidden rounded-2xl bg-surface p-0 text-ink shadow-[var(--shadow)]"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-[1.15rem] flex-none text-ink-3" aria-hidden />
        <input
          autoFocus
          className="h-14 min-w-0 flex-1 bg-transparent text-[1.0667rem] outline-none placeholder:text-ink-3"
          placeholder={project ? `Search projects, pages and topics in ${project.name}` : "Search projects and pages"}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[at] ? `palette-${shown[at].id}` : undefined}
          aria-label="Search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const next = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % Math.max(1, shown.length);
              setIndex(next);
              document.getElementById(`palette-${shown[next]?.id}`)?.scrollIntoView({ block: "nearest" });
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(shown[at]);
            }
          }}
        />
        <button className="btn btn-sm" onClick={onClose}>
          Esc
        </button>
      </div>
      <ul id="palette-list" role="listbox" aria-label="Results" className="max-h-[min(56vh,460px)] overflow-y-auto p-2">
        {shown.map((i, n) => (
          <li key={i.id} role="presentation">
            {i.group !== shown[n - 1]?.group && (
              <p className="px-2.5 pb-1 pt-2.5 text-[0.8133rem] font-semibold text-ink-2" role="presentation">
                {i.group}
              </p>
            )}
            <div id={`palette-${i.id}`} role="option" aria-selected={n === at} onPointerMove={() => n !== at && setIndex(n)} onClick={() => go(i)} className={`flex cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-2 ${n === at ? "bg-brand-wash" : ""}`}>
              {i.code ? <Plate code={i.code} /> : i.icon ? <i.icon className="size-[1.1rem] flex-none text-ink-2" aria-hidden /> : <ProjectTile name={i.label} size={24} />}
              <span className="min-w-0 flex-1 truncate font-medium">{i.label}</span>
              {i.note && <span className="hidden max-w-[45%] truncate text-[0.8667rem] text-ink-2 sm:block">{i.note}</span>}
              {n === at && <ArrowRight className="size-4 flex-none text-brand-deep" aria-hidden />}
            </div>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-8 text-center text-ink-2">Nothing matches “{text.trim()}”.</li>}
      </ul>
    </dialog>
  );
}

/** A project's first letter on a tile, always the same colour for the same name. */
export function ProjectTile({ name, size = 38 }: { name: string; size?: number }) {
  const hue = [150, 175, 130, 200, 110, 230][[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 6];
  return (
    <span aria-hidden className="grid flex-none place-items-center font-display font-bold uppercase" style={{ width: size, height: size, fontSize: size * 0.46, borderRadius: size * 0.27, background: `oklch(0.93 0.065 ${hue})`, color: `oklch(0.36 0.08 ${hue})` }}>
      {name.replace(/^www\./, "")[0]}
    </span>
  );
}
