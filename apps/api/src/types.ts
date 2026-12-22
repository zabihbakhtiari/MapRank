export type Mode = 'existing' | 'new';
export type Intent = 'informational' | 'commercial' | 'transactional' | 'navigational';
export type Status = 'covered' | 'weak' | 'gap';
export type Budget = 'free' | 'lean' | 'standard' | 'deep';
/** `starred` is only used for competitors that matter most. */
export type ItemState = 'open' | 'done' | 'dismissed' | 'deleted' | 'starred';
export type ItemKind = 'topic' | 'link' | 'merge' | 'fix' | 'keyword' | 'rival';

/** A country, state or town, as Google Ads names it. `code` is 0 when it is only known by name. */
export interface Place {
  code: number;
  name: string;
  region: string;
  country: string;
  type: 'country' | 'region' | 'city';
}

export type GeoMode = 'location' | 'locations' | 'region' | 'country' | 'international';

export interface ProjectSettings {
  maxPages: number;
  market: string; // key of MARKETS
  budget: Budget;
  autocomplete: boolean;
  centralEntity?: string;
  sourceContext?: string;
  subtopics?: string[];
  // ── What the business does ──
  industry?: string;
  services?: string[];
  /** Things people may search for that this business does not offer. */
  notServices?: string[];
  // ── Where ──
  geoMode?: GeoMode;
  areas?: Place[];
  /** Other countries to compare, keys of MARKETS. */
  countries?: string[];
  localVolumes?: boolean;
  // ── How much research ──
  keywordLimit?: number;
  competitorLimit?: number;
  /** Compare keywords with this many of the closest competitors. */
  rivalGaps?: number;
  /** Look at the live Google results for this many new-page ideas. */
  serpChecks?: number;
  // ── Which keywords to keep ──
  minVolume?: number;
  minKd?: number;
  maxKd?: number;
  intents?: Intent[];
  questions?: boolean;
  longTail?: boolean;
  branded?: boolean;
  include?: string[];
  exclude?: string[];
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
  /** What the data provider says the search is for, before our own guess. */
  told?: Intent;
  /** Searches a month in other places, by place code. */
  at?: Record<number, number | null>;
  features?: string[];
  updated?: string;
  rival?: { domain: string; position: number; url: string };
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
  /** Searches a month in the main area, when that was looked up. */
  local?: number | null;
  kd: number | null;
  intent: Intent;
  rankUrl?: string;
  rankPos?: number;
}

// ── Quality control ───────────────────────────────────────────────────────────
export type Fit = 'high' | 'relevant' | 'potential' | 'irrelevant';
export type Confidence = 'high' | 'medium' | 'low' | 'none';
export type TopicKind = 'core' | 'supporting' | 'informational' | 'commercial' | 'local';
export type GapKind = 'gap' | 'improve' | 'covered' | 'linking' | 'targeting' | 'consolidate' | 'unsure';
export type Action = 'new-page' | 'improve-page' | 'add-section' | 'add-faq' | 'title-meta' | 'wording' | 'links' | 'merge' | 'none';

/** One observed fact behind a recommendation. `seen` is what was found, `basis` is how it is known. */
export interface Evidence {
  label: string;
  seen: string;
  basis: 'crawl' | 'provider' | 'google' | 'meaning' | 'you';
  url?: string;
}

export interface Advice {
  gap: GapKind;
  action: Action;
  /** Page the work belongs on. Null when a new page is needed. */
  target: string | null;
  targetTitle: string | null;
  reason: string;
  confidence: Confidence;
  evidence: Evidence[];
  /** Wording the page misses, one line for each distinct angle. */
  missing: string[];
  /** Why a person should look before anything is done. */
  review: string | null;
  faq?: { question: string; outline: string[] };
  /** The questions every new page has to pass. */
  asked?: { q: string; ok: boolean | null; note: string }[];
}

/** 0 to 3 each. Null means it was not measured. */
export interface Worth {
  brand: number;
  business: number;
  volume: number | null;
  reach: number;
  weak: number;
}

export interface SerpCheck {
  at: number;
  place: string;
  keyword: string;
  /** How many of the ten results are the same as for the page or topic it was compared with. */
  shared: number | null;
  against: string | null;
  own: { position: number; url: string } | null;
  top: { position: number; domain: string; url: string; title: string }[];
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
  // Added by the quality checks. Maps made before them do not have these.
  local?: number | null;
  fit?: Fit;
  kind?: TopicKind;
  /** Town or area the topic is about. */
  place?: string | null;
  worth?: Worth;
  band?: number;
  advice?: Advice;
  serp?: SerpCheck;
}

export interface Excluded {
  kw: string;
  volume: number | null;
  local?: number | null;
  kd: number | null;
  intent: Intent;
  why: string; // key of EXCLUDE_LABELS
  reason: string;
}

/** Where a search volume was measured. Numbers from different places are never added up. */
export interface VolumePlace {
  code: number;
  name: string;
  type: Place['type'];
  provider: string;
  method: string;
  lang: string;
  at: number;
}

export interface Business {
  kind: 'service' | 'shop' | 'software' | 'publisher' | 'other';
  services: { name: string; url: string | null; from: 'site' | 'you' }[];
  notServices: string[];
  areas: Place[];
  areasFrom: 'you' | 'site' | null;
  served: string[];
  geoMode: GeoMode;
}

export interface Quality {
  original: number;
  validated: number;
  excluded: Record<string, number>;
  unmeasured: number;
  volumes: VolumePlace[];
  difficulty: { provider: string; scale: string; at: number } | null;
  /** Keywords bought in this run or taken from an earlier one. */
  research: { at: number; reused: boolean; asked: number; found: number };
  checks: { id: string; label: string; ok: boolean; count: number; note: string }[];
}

export interface RivalRow {
  domain: string;
  kind: 'direct' | 'search' | 'content' | 'directory' | 'info' | 'irrelevant';
  why: string;
  keywords: number;
  position: number | null;
  traffic: number;
  /** From the home page and sitemap of the site itself. */
  seen: { title: string; pages: number | null; services: string[] } | null;
  from: 'search' | 'you';
  found: number;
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
  business?: Business;
  quality?: Quality;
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
  /** How each part of the run went. */
  parts?: Record<string, 'running' | 'done' | 'failed' | 'skipped'>;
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
