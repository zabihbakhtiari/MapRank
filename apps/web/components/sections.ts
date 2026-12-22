import { FileText, GitMerge, LayoutDashboard, Link2, ListTree, SlidersHorizontal, Waypoints, type LucideIcon } from "lucide-react";

/** The parts of a project, in the order people work through them. */
export const SECTIONS: { key: string; label: string; long: string; icon: LucideIcon; existing?: boolean }[] = [
  { key: "overview", label: "Overview", long: "Overview", icon: LayoutDashboard },
  { key: "map", label: "Map", long: "Topical map", icon: Waypoints },
  { key: "topics", label: "Topics", long: "Topics", icon: ListTree },
  { key: "links", label: "Links", long: "Internal links", icon: Link2, existing: true },
  { key: "merges", label: "Combine", long: "Combine pages", icon: GitMerge, existing: true },
  { key: "pages", label: "Pages", long: "Pages", icon: FileText, existing: true },
  { key: "settings", label: "Settings", long: "Project settings", icon: SlidersHorizontal },
];

export const sectionHref = (id: string, key: string) => `/project?id=${id}${key === "overview" ? "" : `&view=${key}`}`;
