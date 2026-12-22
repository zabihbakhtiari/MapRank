import { FileText, Gauge, ExternalLink, KeyRound, MessageSquareQuote, NotebookPen, Swords, GitMerge, LayoutDashboard, Link2, ListTree, SlidersHorizontal, Waypoints, type LucideIcon } from "lucide-react";

/** The parts of a project, in the order people work through them. */
export const SECTIONS: { key: string; label: string; long: string; icon: LucideIcon; existing?: boolean; group: "site" | "tools" }[] = [
  { key: "overview", label: "Overview", long: "Overview", icon: LayoutDashboard, group: "site" },
  { key: "map", label: "Map", long: "Topical map", icon: Waypoints, group: "site" },
  { key: "topics", label: "Topics", long: "Topics", icon: ListTree, group: "site" },
  { key: "improve", label: "Improve", long: "Improvements", icon: Gauge, existing: true, group: "site" },
  { key: "links", label: "Links", long: "Internal links", icon: Link2, existing: true, group: "site" },
  { key: "merges", label: "Combine", long: "Combine pages", icon: GitMerge, existing: true, group: "site" },
  { key: "pages", label: "Pages", long: "Pages", icon: FileText, existing: true, group: "site" },
  { key: "notes", label: "Notes", long: "Notes", icon: NotebookPen, group: "site" },
  { key: "keywords", label: "Keywords", long: "Keyword search", icon: KeyRound, group: "tools" },
  { key: "ai", label: "AI Overview", long: "AI Overview search", icon: MessageSquareQuote, group: "tools" },
  { key: "competitors", label: "Competitors", long: "Competitor audit", icon: Swords, group: "tools" },
  { key: "backlinks", label: "Backlinks", long: "Backlink check", icon: ExternalLink, group: "tools" },
  { key: "settings", label: "Settings", long: "Project settings", icon: SlidersHorizontal, group: "site" },
];

export const sectionsFor = (mode: "existing" | "new") => SECTIONS.filter((s) => !s.existing || mode === "existing");
export const sectionHref = (id: string, key: string) => `/project?id=${id}${key === "overview" ? "" : `&view=${key}`}`;
