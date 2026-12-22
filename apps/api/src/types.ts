export type Mode = 'existing' | 'new';
export type Intent = 'informational' | 'commercial' | 'transactional' | 'navigational';
export type Budget = 'free' | 'lean' | 'standard' | 'deep';
export type ItemState = 'open' | 'done' | 'dismissed' | 'deleted';
export type ItemKind = 'topic' | 'link' | 'merge' | 'fix';

export interface ProjectSettings {
  maxPages: number;
  market: string; // key of MARKETS
  budget: Budget;
  autocomplete: boolean;
  centralEntity?: string;
  sourceContext?: string;
  subtopics?: string[];
}

export interface Project {
  id: string;
  name: string;
  mode: Mode;
  domain: string;
  seed: string;
  description: string;
  settings: ProjectSettings;
  status: 'idle' | 'running' | 'done' | 'error';
  error: string | null;
  cost: number;
  createdAt: number;
  updatedAt: number;
  analyzedAt: number | null;
  resultsOpenedAt: number | null;
  archivedAt: number | null;
}

export interface PageLink {
  to: string;
  anchor: string;
  area: 'content' | 'nav';
}

export interface PageRecord {
  url: string;
  title: string;
  metaDescription: string;
  h1: string;
  h2: string[];
  canonical: string | null;
  noindex: boolean;
  wordCount: number;
  text: string;
  depth: number;
  links: PageLink[];
}

export interface Keyword {
  kw: string;
  sources: string[];
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  intent: Intent;
  weight: number; // popularity proxy when there is no volume
  rankUrl?: string;
  rankPos?: number;
}

export interface SiteContext {
  centralEntity: string;
  sourceContext: string;
  siteType: string;
  centralIntent: string;
  brand: string;
  topTerms: { term: string; score: number }[];
  seeds: string[];
  notes: string[];
}

export interface MapKeyword {
  kw: string;
  volume: number | null;
  kd: number | null;
  intent: Intent;
  rankUrl?: string;
  rankPos?: number;
}

export interface MapNode {
  id: string;
  /** Wayfinding code: pillars are lettered zones (A, B, ...), topics are numbered inside their zone (B4). Root is "H". */
  code: string;
  zone: number; // index of the pillar this node belongs to, -1 for root
  parentId: string | null;
  level: 'root' | 'pillar' | 'cluster';
  section: 'core' | 'outer';
  title: string;
  primaryKeyword: string;
  slug: string;
  intent: Intent;
  pageType: string;
  keywords: MapKeyword[];
  keywordCount: number;
  volume: number | null;
  kd: number | null;
  status: 'covered' | 'weak' | 'gap';
  matchedUrl: string | null;
  matchScore: number;
  competingUrls: string[];
  priority: number;
  linkFrom: string[]; // node ids that should link to this page
  linkTo: string[]; // node ids this page should link to
}

export interface PageSummary {
  url: string;
  title: string;
  h1: string;
  wordCount: number;
  depth: number;
  inlinks: number;
  contentInlinks: number;
  outlinks: number;
  pagerank: number;
  nodeId: string | null;
  nodeCode: string | null;
  nodeTitle: string | null;
  matchScore: number;
  kind: 'content' | 'utility';
  flags: string[]; // orphan | thin | off-map | deep | noindex
  rankedKeywords: number;
}

export interface LinkSuggestion {
  id: string;
  type: 'hub-to-spoke' | 'spoke-to-hub' | 'sibling' | 'bridge' | 'related' | 'home-to-hub';
  from: string;
  fromTitle: string;
  fromCode: string | null;
  to: string;
  toTitle: string;
  toCode: string | null;
  anchor: string;
  altAnchors: string[];
  snippet: string | null;
  reason: string;
  score: number;
}

export interface MergeSuggestion {
  id: string;
  action: 'merge' | 'differentiate' | 'expand-or-fold';
  keepUrl: string;
  keepTitle: string;
  pages: { url: string; title: string; wordCount: number; inlinks: number; rankedKeywords: number; code: string | null }[];
  similarity: number;
  reason: string;
  steps: string[];
  topic: string | null;
  score: number;
}

export interface Summary {
  context: SiteContext;
  embedder: string;
  counts: {
    pages: number;
    keywords: number;
    pillars: number;
    topics: number;
    covered: number;
    weak: number;
    gaps: number;
    links: number;
    merges: number;
    orphans: number;
    thin: number;
    offMap: number;
  };
  coverage: number; // 0..1 share of topics covered
  cost: number;
  durationMs: number;
  steps: { step: string; ms: number }[];
  warnings: string[];
}

export interface ProgressEvent {
  step: string;
  label: string;
  pct: number;
  detail?: string;
  done?: boolean;
  error?: string;
}

export const MARKETS: Record<string, { label: string; locationCode: number; lang: string; gl: string }> = {
  us: { label: 'United States', locationCode: 2840, lang: 'en', gl: 'us' },
  uk: { label: 'United Kingdom', locationCode: 2826, lang: 'en', gl: 'uk' },
  ca: { label: 'Canada', locationCode: 2124, lang: 'en', gl: 'ca' },
  au: { label: 'Australia', locationCode: 2036, lang: 'en', gl: 'au' },
  ie: { label: 'Ireland', locationCode: 2372, lang: 'en', gl: 'ie' },
  nz: { label: 'New Zealand', locationCode: 2554, lang: 'en', gl: 'nz' },
  in: { label: 'India', locationCode: 2356, lang: 'en', gl: 'in' },
  pk: { label: 'Pakistan', locationCode: 2586, lang: 'en', gl: 'pk' },
  ae: { label: 'United Arab Emirates', locationCode: 2784, lang: 'en', gl: 'ae' },
  sg: { label: 'Singapore', locationCode: 2702, lang: 'en', gl: 'sg' },
  za: { label: 'South Africa', locationCode: 2710, lang: 'en', gl: 'za' },
};
