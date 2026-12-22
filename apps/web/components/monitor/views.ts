import { BellRing, CalendarClock, ClipboardCheck, FileBarChart, FileText, Gauge, KeyRound, LayoutDashboard, Lightbulb, ListTodo, Radar, SlidersHorizontal, Wrench, type LucideIcon } from "lucide-react";
import type { MonitorState, ViewKey } from "@/lib/monitor";

export const MONITOR_ICON = Radar;
/** The pages of the monitoring section, in the order they appear in the menu. */
export const VIEWS: { key: ViewKey; label: string; short?: string; note: string; icon: LucideIcon; badge?: keyof MonitorState["badges"]; one?: boolean }[] = [
  { key: "projects", label: "All projects", note: "How every website is doing, worst first", icon: LayoutDashboard },
  { key: "overview", label: "Project overview", note: "Search results, problems and what to do next", icon: Gauge, one: true },
  { key: "keywords", label: "Keywords", note: "Where the site ranks and what moved", icon: KeyRound, one: true },
  { key: "pages", label: "Page performance", short: "Pages", note: "Clicks, positions and problems for each page", icon: FileText, one: true },
  { key: "technical", label: "Technical SEO", note: "Problems found on the site, new and old", icon: Wrench, one: true },
  { key: "plan", label: "Content plan", note: "The approved map against the live website", icon: ClipboardCheck, one: true },
  { key: "improvements", label: "SEO improvements", short: "Improvements", note: "What the data suggests, waiting for your decision", icon: Lightbulb, badge: "recs" },
  { key: "tasks", label: "Assigned tasks", short: "Tasks", note: "Approved work, who does it and when", icon: ListTodo, badge: "tasks" },
  { key: "timeline", label: "Activity timeline", note: "Everything that happened, newest first", icon: CalendarClock },
  { key: "alerts", label: "Alerts", note: "Your own list of things that need a look", icon: BellRing, badge: "alerts" },
  { key: "reports", label: "Reports", note: "Summaries to read, share or download", icon: FileBarChart, badge: "reports" },
  { key: "settings", label: "Monitoring settings", short: "Settings", note: "Connections, schedule and limits", icon: SlidersHorizontal },
];
