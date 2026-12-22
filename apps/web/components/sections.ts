import { ClipboardList, ExternalLink, FileText, Gauge, GitMerge, KeyRound, LayoutDashboard, Link2, ListChecks, ListTree, MessageSquareQuote, NotebookPen, Sparkle, SlidersHorizontal, Swords, Waypoints, type LucideIcon } from "lucide-react";

export type Group = "map" | "todo" | "research" | "end";
export const GROUPS: { key: Group; label: string | null }[] = [
  { key: "map", label: null },
  { key: "todo", label: "To do" },
  { key: "research", label: "Research" },
  { key: "end", label: null },
];

/** The parts of a project, in the order people work through them. */
export const SECTIONS: { key: string; label: string; long: string; icon: LucideIcon; existing?: boolean; group: Group }[] = [
  { key: "overview", label: "Overview", long: "Overview", icon: LayoutDashboard, group: "map" },
  { key: "map", label: "Map", long: "Topical map", icon: Waypoints, group: "map" },
  { key: "topics", label: "Topics", long: "Topics", icon: ListTree, group: "map" },
  { key: "audit", label: "Map audit", long: "Topical map audit", icon: ListChecks, group: "map" },
  { key: "notes", label: "Notes", long: "Notes", icon: NotebookPen, group: "map" },
  { key: "plan", label: "Action plan", long: "Action plan", icon: ClipboardList, group: "todo" },
  { key: "improve", label: "Improve", long: "Improvements", icon: Gauge, existing: true, group: "todo" },
  { key: "links", label: "Links", long: "Internal links", icon: Link2, existing: true, group: "todo" },
  { key: "merges", label: "Combine", long: "Combine pages", icon: GitMerge, existing: true, group: "todo" },
  { key: "pages", label: "Pages", long: "Pages", icon: FileText, existing: true, group: "todo" },
  { key: "keywords", label: "Keywords", long: "Researched keywords", icon: KeyRound, group: "research" },
  { key: "competitors", label: "Competitors", long: "Competitors", icon: Swords, group: "research" },
  { key: "ideas", label: "Keyword ideas", long: "Keyword ideas", icon: Sparkle, group: "research" },
  { key: "ai", label: "AI Overview", long: "AI Overview search", icon: MessageSquareQuote, group: "research" },
  { key: "backlinks", label: "Backlinks", long: "Backlink check", icon: ExternalLink, group: "research" },
  { key: "settings", label: "Settings", long: "Project settings", icon: SlidersHorizontal, group: "end" },
];

export const sectionsFor = (mode: "existing" | "new") => SECTIONS.filter((s) => !s.existing || mode === "existing");
export const sectionHref = (id: string, key: string) => `/project?id=${id}${key === "overview" ? "" : `&view=${key}`}`;
