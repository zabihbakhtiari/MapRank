import type { Advice, Business, Confidence, Evidence, Fit, Keyword, MapNode, MergeSuggestion, PageRecord, PageSummary, Place, SiteContext, TopicKind, Worth } from '../types.ts';
import { untouched } from './audit.ts';
import { PRICE, type Role } from './business.ts';
import { embedTexts } from './embed.ts';
import { VAGUE } from './relevance.ts';
import { countBy } from './map.ts';
import { NEAR_ME, gist, splitSentences } from './text.ts';
import { slugPhrase } from './understand.ts';
import { Mat } from './vec.ts';

/**
 * Turns "this topic has no page" into advice a person can act on.
 * Improving a page that exists always comes before writing a new one, and nothing is called a gap
 * before titles, headings and the text of every page have been searched for it.
 */
export const GAP_LABELS: Record<Advice['gap'], string> = {
  gap: 'True content gap',
  improve: 'Existing content, needs improvement',
  covered: 'Existing content, covers it',
  linking: 'Internal linking opportunity',
  targeting: 'Keyword targeting opportunity',
  consolidate: 'Possible overlap to combine',
  unsure: 'Not enough evidence',
};
export const ACTION_LABELS: Record<Advice['action'], string> = {
  'new-page': 'Create a new page',
  'improve-page': 'Improve the existing page',
  'add-section': 'Add a section to an existing page',
  'add-faq': 'Add a question and answer',
  'title-meta': 'Improve the title or description',
  wording: 'Add wording to an existing page',
  links: 'Improve internal links',
  merge: 'Combine overlapping pages',
  none: 'No action needed',
};
export const CONFIDENCE_LABELS: Record<Confidence, string> = { high: 'High', medium: 'Medium', low: 'Low', none: 'Not enough evidence' };

const QUESTION = /^(how|what|why|when|where|who|which|can|does|do|is|are|should|will)\b/;

export interface DecideInput {
  nodes: MapNode[];
  context: SiteContext;
  business: Business;
  keywords: Map<string, Keyword & { fit?: Fit; note?: string; ask?: boolean }>;
  pages: PageRecord[];
  summaries: PageSummary[];
  roles: Map<string, Role>;
  titles: Map<string, string>;
  merges: MergeSuggestion[];
  nodeVecs: Mat;
  pageVecs: Mat;
  volumePlace: Place | null;
  market: string;
  rough: boolean;
  signal: AbortSignal;
}

interface Spot {
  page: number;
  text: string;
  words: Set<string>;
}

const quote = (s: string, n = 150) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s);
const path = (url: string) => new URL(url).pathname;

function outlineFor(question: string, more: string[]): string[] {
  const q = question.toLowerCase();
  const out = /how much|cost|price/.test(q) ? ['Give the usual price range in the first sentence', 'Say what makes it cost more or less', 'Say how to get an exact price']
    : /^how (?:do|can|to|does|should)/.test(q) ? ['Say the short answer in one sentence', 'List the steps in order', 'Say when to call instead of doing it yourself']
    : /^how long/.test(q) ? ['Give the usual time in the first sentence', 'Say what makes it faster or slower']
    : /^(?:can|do|does|is|are|will|should)/.test(q) ? ['Answer yes or no in the first sentence', 'Say when the answer is different', 'Say what the customer should have ready']
    : /^(?:who|which)/.test(q) ? ['Name the answer in the first sentence', 'Say how to choose or check'] : ['Answer in one or two plain sentences', 'Add the detail that matters for a customer', 'Point to the page with more on it'];
  return more.length ? [...out, `Mention: ${more.slice(0, 4).join(', ')}`] : out;
}

/** Words that only say somebody asks about the price. */
const ABOUT_PRICE = new Set(gist('price pricing cost cheap cheapest much rate fee quote go going gone fetch worth right current per kg kilo pound ton tonne'));

/** Fills in `kind`, `fit`, `worth`, `band` and `advice` for every topic. */
export async function decide(input: DecideInput): Promise<void> {
  const { nodes, context, business, keywords, pages, summaries, roles, titles, merges, nodeVecs, pageVecs, rough } = input;
  const central = new Set(gist(context.centralEntity));
  const byUrl = new Map(pages.map((p, i) => [p.url, i]));
  const loose = (u: string) => u.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
  const byLoose = new Map(pages.map((p, i) => [loose(p.url), i]));
  const usable = pages.map((p) => !['utility', 'media'].includes(roles.get(p.url) ?? ''));
  const inContent = new Map(summaries.map((s) => [s.url, s.contentInlinks]));
  const counted = countBy(nodes.filter((n) => n.level !== 'root'));
  const measuredIn = counted.local ? (input.volumePlace?.name ?? null) : null;

  // Everything the site says, split into headings and sentences that can be quoted.
  const headings: Spot[] = [];
  const sentences: Spot[] = [];
  const where = new Map<string, number[]>();
  pages.forEach((p, i) => {
    // a town page repeats what other pages say, so it is no evidence for a topic of its own
    if (!usable[i] || roles.get(p.url) === 'location') return;
    for (const h of [titles.get(p.url) ?? p.title, p.h1, ...p.h2]) if (h) headings.push({ page: i, text: h, words: new Set(gist(h)) });
    for (const s of splitSentences(p.text)) {
      const words = new Set(gist(s));
      for (const w of words) {
        const list = where.get(w);
        if (list) list.push(sentences.length);
        else where.set(w, [sentences.length]);
      }
      sentences.push({ page: i, text: s, words });
    }
  });
  const headingsWith = new Map<string, number[]>();
  headings.forEach((h, i) => h.words.forEach((w) => headingsWith.set(w, [...(headingsWith.get(w) ?? []), i])));

  const own = (n: MapNode) => gist(n.primaryKeyword.replace(NEAR_ME, ' ')).filter((w) => !central.has(w) && !(n.place && gist(n.place).includes(w)));
  /** Lines that hold every word of the topic, most specific first. */
  const holding = (need: string[], index: Map<string, number[]>, spots: Spot[], limit: number): Spot[] => {
    if (!need.length) return [];
    const lists = need.map((w) => index.get(w) ?? []).sort((a, b) => a.length - b.length);
    if (!lists[0].length) return [];
    return lists[0].filter((i) => need.every((w) => spots[i].words.has(w))).slice(0, 60).map((i) => spots[i]).sort((a, b) => a.words.size - b.words.size).slice(0, limit);
  };

  interface Found { heading: Spot | null; headingSim: number; passage: Spot | null; passageSim: number }
  const look = nodes.filter((n) => n.level !== 'root' && !n.place);
  const plans = look.map((n) => {
    const need = own(n);
    // headings that share a word are compared by meaning too, so "no keys" can answer "need keys"
    const partly = [...new Set(need.flatMap((w) => (headingsWith.get(w) ?? []).slice(0, 12)))].slice(0, 14).map((i) => headings[i]);
    return { n, need, heads: [...new Set([...holding(need, headingsWith, headings, 6), ...partly])], lines: holding(need, where, sentences, 5) };
  });
  const texts = [...new Set(plans.flatMap((p) => [p.n.primaryKeyword, ...p.heads.map((h) => h.text), ...p.lines.map((l) => l.text)]))];
  const emb = texts.length && pages.length ? await embedTexts(texts, undefined, input.signal) : null;
  const at = new Map(texts.map((t, i) => [t, i]));
  const alike = (a: string, b: string) => (emb ? Mat.sim(emb.mat, at.get(a)!, emb.mat, at.get(b)!) : 0);
  const found = new Map<MapNode, Found>();
  for (const { n, need, heads, lines } of plans) {
    const f: Found = { heading: null, headingSim: 0, passage: null, passageSim: 0 };
    if (need.length && need.every((w) => VAGUE.has(w))) {
      found.set(n, f);
      continue;
    }
    for (const h of heads) {
      const all = need.length > 0 && need.every((w) => h.words.has(w));
      const sim = alike(n.primaryKeyword, h.text);
      // "Transport car batteries safely" holds the word "car" without being about cars: the topic has to be a fair part of the heading
      const share = need.length / Math.max(1, [...h.words].filter((w) => !central.has(w)).length);
      // without all its words the heading has to mean nearly the same: "blueberry muffins" is close to "english muffins" and still something else
      const s = all && (share >= 0.34 || need.length >= 3 || sim >= 0.58) ? Math.max(sim, 0.62) : sim >= (rough ? 0.6 : QUESTION.test(n.primaryKeyword) ? 0.68 : 0.78) ? sim : 0;
      if (s > f.headingSim) Object.assign(f, { heading: h, headingSim: s });
    }
    for (const l of lines) {
      const sim = alike(n.primaryKeyword, l.text);
      if (sim > f.passageSim) Object.assign(f, { passage: l, passageSim: sim });
    }
    found.set(n, f);
  }

  const indexOf = new Map(nodes.map((n, i) => [n, i]));
  const nearest = (n: MapNode): { i: number; sim: number } | null => {
    const v = indexOf.get(n)!;
    const wantsPrice = PRICE.test(n.primaryKeyword);
    let best: { i: number; sim: number } | null = null;
    pages.forEach((p, i) => {
      const role = roles.get(p.url);
      if (!usable[i] || role === 'location') return;
      const sim = Mat.sim(nodeVecs, v, pageVecs, i) + (wantsPrice ? (role === 'pricing' ? 0.2 : 0) : role === 'pricing' ? -0.05 : 0) - (role === 'index' ? 0.12 : 0) + (role === 'service' ? 0.04 : 0);
      if (!best || sim > best.sim) best = { i, sim };
    });
    return best;
  };
  /** The page where a small addition would make sense to a reader. Close in meaning is not enough: on a site about
   *  one subject every page is close. It has to name the thing, be nearly the same, or be the page of the topic above. */
  const inHeads = pages.map((p) => new Set([titles.get(p.url) ?? p.title, p.h1, ...p.h2].flatMap((t) => gist(t))));
  const homeFor = (n: MapNode, need: string[], close: { i: number; sim: number } | null): { i: number; parent: boolean } | null => {
    const v = indexOf.get(n)!;
    let best: { i: number; sim: number } | null = null;
    const says = need.filter((w) => !VAGUE.has(w));
    if (need.length)
      pages.forEach((p, i) => {
        if (!usable[i] || ['location', 'index'].includes(roles.get(p.url) ?? '')) return;
        const sim = Mat.sim(nodeVecs, v, pageVecs, i);
        const names = PRICE.test(n.primaryKeyword) ? roles.get(p.url) === 'pricing' : says.length > 0 && says.filter((w) => inHeads[i].has(w)).length > says.length / 2;
        if (sim >= (rough ? 0.2 : 0.36) && names && (!best || sim > best.sim)) best = { i, sim };
      });
    if (best) return { i: (best as { i: number }).i, parent: false };
    if (close && close.sim >= (rough ? 0.5 : 0.66)) return { i: close.i, parent: false };
    const above = nodes.find((x) => x.id === n.parentId);
    const at = above && above.level !== 'root' && above.status === 'covered' && above.matchedUrl ? byUrl.get(above.matchedUrl) : undefined;
    return at !== undefined && usable[at] && roles.get(pages[at].url) !== 'location' && Mat.sim(nodeVecs, v, pageVecs, at) >= (rough ? 0.2 : 0.4) ? { i: at, parent: true } : null;
  };
  const title = (i: number) => titles.get(pages[i].url) ?? pages[i].title;
  /** `said`: the words are in the title or main heading. `titled`: they are also what that title is mostly about. */
  const named = (n: MapNode, need: string[], m: number | undefined) => {
    const phrase = ` ${gist(n.primaryKeyword.replace(NEAR_ME, ' ')).join(' ')} `;
    const heads = m === undefined ? [] : [title(m), pages[m].h1, slugPhrase(pages[m].url)].map((t) => gist(t)).filter((words) => need.every((w) => words.includes(w)));
    const part = (words: string[]) => need.length / Math.max(1, new Set(words.filter((w) => !central.has(w))).size);
    const titled = heads.some((words) => need.length >= 3 || part(words) >= 0.3 || (need.length > 0 && phrase.trim().includes(' ') && ` ${words.join(' ')} `.includes(phrase)));
    return { heads, part, said: heads.length > 0, titled };
  };
  // one title has room for one main topic: the most searched of those it already names
  const owner = new Map<string, MapNode>();
  for (const n of look) {
    const m = n.matchedUrl ? byUrl.get(n.matchedUrl) : undefined;
    if (m === undefined || !named(n, own(n), m).titled) continue;
    const had = owner.get(n.matchedUrl!);
    if (!had || (counted.of(n) ?? 0) > (counted.of(had) ?? 0)) owner.set(n.matchedUrl!, n);
  }
  const hub = pages.findIndex((p) => roles.get(p.url) === 'index' && /areas?|locations?|suburbs/.test(p.url));

  for (const n of nodes) {
    // how well the topic fits, from the keywords it is made of
    const members = [n.primaryKeyword, ...n.keywords.map((k) => k.kw)].flatMap((k) => keywords.get(k) ?? []);
    const main = keywords.get(n.primaryKeyword) ?? members[0];
    const share = (f: Fit) => members.filter((k) => k.fit === f).length / Math.max(1, members.length);
    const fit: Fit = n.level === 'root' || (n.place && !n.keywordCount) ? 'high' : main?.fit === 'high' && share('potential') < 0.7 ? 'high' : share('potential') > 0.5 || main?.fit === 'potential' ? 'potential' : share('high') >= 0.5 ? 'high' : 'relevant';
    const kind: TopicKind = n.place ? 'local' : n.intent === 'informational' ? 'informational' : n.level === 'root' || (n.section === 'core' && n.intent === 'transactional') ? 'core' : n.intent === 'commercial' ? 'commercial' : 'supporting';
    const searches = counted.of(n);
    const wide = measuredIn && n.volume !== null ? n.volume : null;
    const distinct = new Set(n.keywords.map((k) => gist(k.kw).sort().join(' '))).size;
    const worth: Worth = {
      brand: fit === 'high' ? 3 : fit === 'relevant' ? 2 : 1,
      business: n.intent === 'transactional' ? 3 : n.intent === 'commercial' ? (fit === 'high' ? 3 : 2) : fit === 'high' ? 2 : fit === 'relevant' ? 1 : 0,
      volume: searches === null ? null : searches >= 500 ? 3 : searches >= 100 ? 2 : searches >= 20 ? 1 : 0,
      reach: distinct >= 12 ? 3 : distinct >= 5 ? 2 : distinct >= 2 ? 1 : 0,
      weak: 0,
    };
    worth.weak = [worth.brand, worth.business, worth.volume, worth.reach].filter((x) => x !== null && x <= 1).length;
    n.fit = fit;
    n.kind = kind;
    n.worth = worth;

    const evidence: Evidence[] = [];
    if (searches !== null) evidence.push({ label: 'Searches a month', seen: `${searches.toLocaleString('en-US')} in ${measuredIn ?? input.market}, for the most searched keyword`, basis: 'provider' });
    else if (wide !== null) evidence.push({ label: 'Searches a month', seen: `Volume unavailable in ${measuredIn}. ${wide.toLocaleString('en-US')} in ${input.market}, for the most searched keyword.`, basis: 'provider' });
    else if (n.keywordCount) evidence.push({ label: 'Searches a month', seen: 'Volume unavailable. The keyword is kept because it fits the business.', basis: 'provider' });
    const ranks = n.keywords.filter((k) => k.rankPos && k.rankPos <= 30 && k.rankUrl).sort((a, b) => a.rankPos! - b.rankPos!)[0];
    if (ranks) evidence.push({ label: 'Already ranking', seen: `Position ${ranks.rankPos} for “${ranks.kw}”`, basis: 'provider', url: ranks.rankUrl });

    const advise = (a: Omit<Advice, 'evidence' | 'missing' | 'review' | 'targetTitle' | 'target'> & Partial<Advice>): void => {
      const i = a.target ? byUrl.get(a.target) : undefined;
      n.advice = { missing: [], review: null, target: null, ...a, targetTitle: i !== undefined ? title(i) : null, evidence };
      n.status = a.gap === 'gap' && a.action === 'new-page' ? 'gap' : a.gap === 'covered' || a.gap === 'linking' ? 'covered' : 'weak';
    };
    const doubt = fit === 'potential' ? (main?.note || 'It is not clear that this fits the business.') : main?.ask ? main.note! : null;

    if (n.level === 'root') {
      advise({ gap: 'covered', action: 'none', target: n.matchedUrl, reason: 'Plain searches for the main service, with or without “near me”, belong to the home page.', confidence: 'high' });
      n.status = pages.length ? 'covered' : 'gap';
      if (!pages.length) n.advice = { ...n.advice!, gap: 'gap', action: 'new-page', reason: 'The home page of the new site.' };
      continue;
    }

    // ── A site that does not exist yet ──
    if (!pages.length) {
      const small = n.level === 'cluster' && distinct < 2 && (searches ?? 0) < 20;
      const parent = nodes.find((x) => x.id === n.parentId);
      evidence.push({ label: 'Searches grouped', seen: `${n.keywordCount} searches with the same purpose`, basis: 'meaning' });
      if (small && QUESTION.test(n.primaryKeyword)) advise({ gap: 'gap', action: 'add-faq', reason: `One question with little demand. Answer it on “${parent?.title ?? 'the pillar page'}” instead of giving it a page.`, confidence: 'medium', faq: { question: asQuestion(n.primaryKeyword), outline: outlineFor(n.primaryKeyword, []) }, review: doubt });
      else if (small) advise({ gap: 'gap', action: 'add-section', reason: `Too small for a page of its own. Make it a section of “${parent?.title ?? 'the pillar page'}”.`, confidence: 'medium', review: doubt });
      else advise({ gap: 'gap', action: 'new-page', reason: 'A separate purpose with its own searches.', confidence: doubt ? 'low' : searches ? 'medium' : 'low', review: doubt });
      if (small) n.status = 'gap';
      continue;
    }

    // ── A town or area ──
    if (n.place) {
      if (n.level === 'pillar' && !n.keywordCount) {
        if (n.matchedUrl) {
          evidence.push({ label: 'Page about the area', seen: title(byUrl.get(n.matchedUrl)!), basis: 'crawl', url: n.matchedUrl });
          advise({ gap: 'covered', action: 'none', target: n.matchedUrl, reason: 'The site has a page that lists where it works.', confidence: 'high' });
        } else advise({ gap: 'unsure', action: 'new-page', reason: 'The site has no single page that lists where it works.', confidence: 'low', review: 'Decide whether one page listing your areas would help customers.' });
        continue;
      }
      if (n.matchedUrl && n.status === 'covered') {
        evidence.push({ label: 'Page about the area', seen: title(byUrl.get(n.matchedUrl)!), basis: 'crawl', url: n.matchedUrl });
        advise({ gap: 'covered', action: 'none', target: n.matchedUrl, reason: `The site already has a page for ${n.place}.`, confidence: 'high' });
      } else {
        const mention = sentences.find((s) => gist(n.place!).every((w) => s.words.has(w)));
        if (mention) evidence.push({ label: 'Mentioned in the text', seen: `“${quote(mention.text)}”`, basis: 'crawl', url: pages[mention.page].url });
        advise({
          gap: 'unsure', action: 'add-section', target: hub >= 0 ? pages[hub].url : mention ? pages[mention.page].url : null,
          reason: `Name ${n.place} on the page that lists your areas. A page of its own only helps when you have real local work, photos or prices to show there.`,
          confidence: 'low', review: `Confirm that you work in ${n.place}. Thin pages that only swap the town name are treated as spam by Google.`,
        });
      }
      continue;
    }

    const f = found.get(n)!;
    let m = n.matchedUrl ? byUrl.get(n.matchedUrl) : undefined;
    const need = own(n);
    const asks = QUESTION.test(n.primaryKeyword);
    const buying = !asks && (n.intent === 'transactional' || n.intent === 'commercial');
    const { heads, part, said, titled } = named(n, need, m);
    // one word in the long title of an article, such as a travel story that also names pasta, is not the page for that word
    if (m !== undefined && said && !titled && roles.get(pages[m].url) === 'article' && Math.max(...heads.map(part)) < 0.2) {
      m = undefined;
      n.matchedUrl = null;
    }
    // matched by meaning alone, and the page is clearly about another topic: that is not its page
    const lead = m !== undefined ? owner.get(pages[m].url) : undefined;
    if (m !== undefined && !said && need.length && !ranks && !f.heading && !f.passage && lead && lead !== n) {
      m = undefined;
      n.matchedUrl = null;
    }
    if (m !== undefined) evidence.push({ label: said ? 'Page title says it' : 'Closest page', seen: title(m), basis: said ? 'crawl' : 'meaning', url: pages[m].url });
    if (f.heading && f.heading.text !== (m !== undefined ? title(m) : '')) evidence.push({ label: 'Heading about it', seen: `“${quote(f.heading.text)}”`, basis: need.every((w) => f.heading!.words.has(w)) ? 'crawl' : 'meaning', url: pages[f.heading.page].url });
    if (f.passage && f.passageSim >= 0.3) evidence.push({ label: 'Text about it', seen: `“${quote(f.passage.text)}”`, basis: 'crawl', url: pages[f.passage.page].url });

    // two pages after the same searches, confirmed by the overlap check
    const clash = m !== undefined && merges.find((g) => g.action === 'merge' && roles.get(g.keepUrl) !== 'location' && g.pages.some((p) => p.url === n.matchedUrl) && g.pages.some((p) => n.competingUrls.includes(p.url)));
    if (clash && n.status === 'covered') {
      evidence.push({ label: 'Overlapping pages', seen: clash.pages.map((p) => p.title).join(' and '), basis: 'meaning' });
      advise({ gap: 'consolidate', action: 'merge', target: clash.keepUrl, reason: `${clash.pages.length} pages answer the same searches. Choose one to keep and move the best parts of the others into it.`, confidence: 'medium', review: 'Read both pages first. Combining needs a redirect, and only you can decide that.' });
      continue;
    }

    // when it is not even clear that a topic belongs here, no work is suggested for it
    if (fit === 'potential' && !titled) {
      advise({ gap: 'unsure', action: 'none', target: m !== undefined ? pages[m].url : null, reason: 'It may fit, but nothing on the site shows that you offer it. Decide that first.', confidence: 'none', review: doubt });
      continue;
    }

    if (m !== undefined && (n.status === 'covered' || titled)) {
      const p = pages[m];
      const text = `${p.title} ${p.h1} ${p.h2.join(' ')} ${p.text}`;
      const missing = untouched(n.keywords.filter((k) => keywords.get(k.kw)?.fit !== 'potential'), text, 6).filter((k) => gist(k.kw).some((w) => !central.has(w))).map((k) => k.kw);
      const links = inContent.get(p.url) ?? 0;
      if (!said && need.length && !asks && lead && lead !== n && (counted.of(lead) ?? 0) >= (counted.of(n) ?? 0)) {
        const unused = !ranks && missing.includes(n.primaryKeyword);
        advise({ gap: unused ? 'improve' : 'covered', action: unused ? 'wording' : 'none', target: p.url, reason: `The page answers this, and its title is rightly about “${lead.primaryKeyword}”. Leave the title. ${unused ? `Use “${n.primaryKeyword}” once in the text where it reads naturally.` : ranks ? 'Google already shows the page for this wording too.' : 'Nothing else is needed.'}`, confidence: ranks ? 'high' : 'medium', missing });
      } else if (!said && need.length && !asks) {
        advise({ gap: 'targeting', action: 'title-meta', target: p.url, reason: `The page fits these searches, but its title and main heading do not say “${n.primaryKeyword}”.`, confidence: ranks ? 'high' : f.heading || f.passage ? 'medium' : 'low', missing, review: ranks || f.heading || f.passage ? doubt : (doubt ?? 'The match is by meaning only. Open the page and check that it really is about this.') });
      } else if (missing.length >= 3 && missing.length >= n.keywords.length * 0.3) {
        advise({ gap: 'improve', action: 'add-section', target: p.url, reason: `The page covers the topic but leaves out ${missing.length} things people also search for.`, confidence: 'medium', missing, review: doubt });
      } else if (links < 2 && roles.get(p.url) !== 'home') {
        advise({ gap: 'linking', action: 'links', target: p.url, reason: `The page answers this. Only ${links} ${links === 1 ? 'page links' : 'pages link'} to it from their text, so visitors and Google rarely reach it.`, confidence: 'high', missing });
      } else advise({ gap: 'covered', action: 'none', target: p.url, reason: 'The page already answers this. Leave it as it is.', confidence: titled ? 'high' : 'medium', missing });
      continue;
    }

    // ── No page of its own: is it answered somewhere? ──
    const inHeading = f.heading && f.headingSim >= 0.62;
    if (inHeading) {
      const p = pages[f.heading!.page];
      n.matchedUrl = p.url;
      advise({ gap: 'covered', action: 'none', target: p.url, reason: `Already answered under “${quote(f.heading!.text, 90)}”. No new page or question is needed.`, confidence: need.every((w) => f.heading!.words.has(w)) ? 'high' : 'medium' });
      continue;
    }
    // a passing mention can answer a question. For something people want to buy or book it is not enough.
    if (f.passage && f.passageSim >= (rough ? 0.3 : 0.45) && (need.length >= 2 || asks) && !buying) {
      const p = pages[f.passage.page];
      n.matchedUrl = p.url;
      if (asks || (searches ?? 0) < 50) advise({ gap: 'covered', action: 'none', target: p.url, reason: asks ? 'The text of an existing page already answers this.' : 'An existing page already mentions this and few people search for it, so there is nothing to add.', confidence: 'medium' });
      else advise({ gap: 'improve', action: 'wording', target: p.url, reason: 'The page mentions this in passing. Give it a short paragraph under its own heading.', confidence: 'medium', missing: [n.primaryKeyword], review: doubt });
      continue;
    }

    const close = nearest(n);
    // "what is it going for right now" names nothing but the price, and the price page answers that
    if (m === undefined && PRICE.test(n.primaryKeyword) && need.every((w) => VAGUE.has(w) || ABOUT_PRICE.has(w))) {
      const extra = (u: string) => gist(slugPhrase(u)).filter((w) => !central.has(w) && !ABOUT_PRICE.has(w)).length;
      const general = pages.map((p, i) => ({ i, extra: extra(p.url) })).filter((x) => usable[x.i] && roles.get(pages[x.i].url) === 'pricing').sort((a, b) => a.extra - b.extra || pages[a.i].url.length - pages[b.i].url.length)[0];
      if (general && general.extra <= 1) {
        const p = pages[general.i];
        n.matchedUrl = p.url;
        evidence.push({ label: 'Price page', seen: title(general.i), basis: 'crawl', url: p.url });
        advise({ gap: 'covered', action: 'none', target: p.url, reason: 'Your price page answers this. Keep the prices on it up to date.', confidence: 'medium' });
        continue;
      }
    }
    const home = m === undefined ? homeFor(n, need, close) : null;
    const nearPage = home?.i ?? null;
    if (home) evidence.push({ label: home.parent ? 'Page of the topic above it' : 'Closest page', seen: title(home.i), basis: 'meaning', url: pages[home.i].url });
    else if (close && m === undefined) evidence.push({ label: 'Closest page', seen: `${title(close.i)}. It is about something else, so this does not belong on it.`, basis: 'meaning', url: pages[close.i].url });
    if (!f.heading && !f.passage) evidence.push({ label: 'Searched the whole site', seen: `No title, heading or sentence on ${pages.length} pages is about “${n.primaryKeyword}”`, basis: 'crawl' });

    if (m !== undefined) {
      // the page Google already shows for it is the better place for a section
      const shown = ranks ? byLoose.get(loose(ranks.rankUrl!)) : undefined;
      const at = shown !== undefined && usable[shown] && roles.get(pages[shown].url) !== 'location' ? shown : m;
      n.matchedUrl = pages[at].url;
      if (at === shown && ranks!.rankPos! <= 5) {
        advise({ gap: 'covered', action: 'none', target: pages[at].url, reason: `Google already shows this page for it, at position ${ranks!.rankPos}. Leave it as it is.`, confidence: 'high' });
        continue;
      }
      advise({ gap: 'improve', action: 'add-section', target: pages[at].url, reason: at === shown ? `Google already shows this page for it, at position ${ranks!.rankPos}, but the page does not really answer it. Add a section before thinking about a new page.` : 'This page touches the topic but does not answer it. Add a section before thinking about a new page.', confidence: at === shown ? 'high' : 'medium', missing: untouched(n.keywords, pages[at].text, 6).map((k) => k.kw), review: doubt });
      continue;
    }
    // one half-heard search with no numbers is not a reason to write anything
    if (distinct < 2 && searches === null && !n.keywords.some((k) => k.rankUrl) && !asks) {
      advise({ gap: 'unsure', action: 'none', target: nearPage !== null ? pages[nearPage].url : null, reason: 'Only one search was found for this and its volume is unavailable. That is not enough to ask you for work.', confidence: 'none', review: 'Keep it only if customers ask you about this.' });
      continue;
    }

    // ── Really missing. New page, section or question? ──
    // a number for the whole country says little about one town, so it has to be a big one
    const enough = searches !== null ? searches >= (business.kind === 'service' ? 30 : 50) || distinct >= 6 : distinct >= 4 || (wide ?? 0) >= 1000;
    const tooClose = close !== null && close.sim >= (rough ? 0.5 : 0.66) && ['service', 'pricing', 'article', 'home'].includes(roles.get(pages[close.i].url) ?? '');
    const asked: NonNullable<Advice['asked']> = [
      { q: 'Does it fit what the business does?', ok: true, note: main?.note || 'Close in meaning to its services.' },
      { q: 'Is there no page about it yet?', ok: true, note: `Titles, headings and text of ${pages.length} pages were searched.` },
      { q: 'Is it a different need from the closest page?', ok: !tooClose, note: close ? `Closest is “${title(close.i)}”.` : 'No page is close.' },
      { q: 'Do enough people search for it?', ok: enough, note: searches !== null ? `${searches.toLocaleString('en-US')} searches a month in ${measuredIn ?? input.market}.` : wide !== null ? `Volume unavailable in ${measuredIn}, ${wide.toLocaleString('en-US')} a month in ${input.market}.` : `Volume unavailable. ${distinct} different searches found.` },
      { q: 'Is it more than one question?', ok: !asks || distinct >= 10 || (searches ?? 0) >= 100, note: asks ? `${distinct} different searches around it.` : 'It is a subject, not a single question.' },
      { q: 'Can it bring customers or support a page that does?', ok: worth.business >= 1, note: `Search purpose: ${n.intent}.` },
      { q: 'Is it something you can write about first-hand?', ok: null, note: 'Only you can answer this one.' },
    ];
    const pass = asked.every((a) => a.ok !== false);
    if (pass || ((!close || close.sim < (rough ? 0.2 : 0.36)) && worth.business >= 1 && enough)) {
      advise({ gap: 'gap', action: 'new-page', reason: 'A separate need that no page on the site answers.', confidence: searches !== null && fit === 'high' ? 'medium' : 'low', asked, review: doubt ?? (searches === null ? 'No search volume was found. Decide from your own experience whether customers ask for this.' : need.length === 1 && close && close.sim >= (rough ? 0.3 : 0.5) ? `Only the word “${n.primaryKeyword.split(' ').find((w) => gist(w).includes(need[0])) ?? need[0]}” sets it apart from “${title(close.i)}”. Check the live Google results first. If they are the same for both, add it to that page.` : null) });
    } else if (nearPage === null && !enough) {
      advise({ gap: 'unsure', action: 'none', reason: `Few people ${asks ? 'ask' : 'search for'} this and no page of yours is about it. There is nothing to do now.`, confidence: 'medium', asked });
    } else if (asks) {
      advise({ gap: 'gap', action: 'add-faq', target: nearPage !== null ? pages[nearPage].url : null, reason: 'One question that no page answers. Add it to the closest page instead of writing a new one.', confidence: nearPage !== null ? 'medium' : 'low', asked, faq: { question: asQuestion(n.primaryKeyword), outline: outlineFor(n.primaryKeyword, n.keywords.slice(1).map((k) => k.kw)) }, review: nearPage === null ? 'No page is close enough. Choose where the answer belongs.' : null });
    } else {
      advise({ gap: 'gap', action: 'add-section', target: nearPage !== null ? pages[nearPage].url : null, reason: tooClose ? 'Closely related to a page you already have, so a section there is enough.' : 'Too little demand for a page of its own. Make it a section.', confidence: nearPage !== null ? 'medium' : 'low', asked, missing: untouched(n.keywords, nearPage !== null ? pages[nearPage].text : '', 6).map((k) => k.kw), review: nearPage === null ? 'No page is close enough. Choose where it belongs.' : null });
    }
  }

  oneNeedOnePage(nodes, central);
  for (const n of nodes) {
    if (n.level === 'root') continue;
    // work that is not needed never outranks work that is
    const a = n.advice!;
    if (a.action === 'none') n.priority = Math.min(n.priority, 15);
    else if (a.review && (a.confidence === 'none' || a.confidence === 'low')) n.priority = Math.min(n.priority, 35);
    const w = n.worth!;
    if (w.weak >= 3) n.priority = Math.min(n.priority, 25);
    n.band = Math.max(1, Math.min(5, Math.ceil(n.priority / 16)));
  }
}

const asQuestion = (kw: string) => kw[0].toUpperCase() + kw.slice(1) + '?';

/** Two new pages that would answer the same thing become one, and the smaller topic points to the bigger. */
function oneNeedOnePage(nodes: MapNode[], central: Set<string>): void {
  const seen = new Map<string, MapNode>();
  for (const n of [...nodes].sort((a, b) => b.priority - a.priority)) {
    if (n.level === 'root' || n.place || !n.advice || !['new-page', 'add-section', 'add-faq'].includes(n.advice.action)) continue;
    const key = gist(n.primaryKeyword.replace(NEAR_ME, ' ')).filter((w) => !central.has(w)).sort().join(' ');
    if (!key) continue;
    const first = seen.get(key);
    if (!first) {
      seen.set(key, n);
      continue;
    }
    n.advice = { ...n.advice, gap: 'covered', action: 'none', target: first.advice!.target, targetTitle: first.advice!.targetTitle, reason: `Same need as “${first.title}”. Handle both together there.`, confidence: 'high', review: null, faq: undefined, asked: undefined };
    n.status = first.status === 'gap' ? 'weak' : first.status;
  }
}

/** The checks every recommendation has to pass before it can leave the program. */
export function validate(nodes: MapNode[], opts: { original: number; excluded: number; market: string; main: string | null; hasSite: boolean; badPlace: (kw: string) => boolean; roleOf: (url: string) => Role | undefined; hasPricing: boolean }) {
  const topics = nodes.filter((n) => n.level !== 'root');
  const flag = (n: MapNode, why: string) => {
    if (n.advice && !n.advice.review) n.advice.review = why;
  };
  const checks: { id: string; label: string; ok: boolean; count: number; note: string }[] = [];
  const check = (id: string, label: string, bad: MapNode[], good: string, wrong: string, why?: string) => {
    if (why) for (const n of bad) flag(n, why);
    checks.push({ id, label, ok: bad.length === 0, count: bad.length, note: bad.length ? wrong.replace('#', String(bad.length)) : good });
  };
  check('fit', 'Every topic fits the business', topics.filter((n) => n.fit === 'irrelevant'), `${opts.excluded.toLocaleString('en-US')} unrelated keywords were left out first.`, '# topics do not fit.', 'It does not fit the business.');
  check('place', 'No other cities or countries', topics.filter((n) => opts.badPlace(n.primaryKeyword)), opts.main ? `Only searches that fit ${opts.main} are on the map.` : `Only searches that fit ${opts.market} are on the map.`, '# topics name a place the business does not serve.', 'Names a place outside your area.');
  check('volume', 'Search volumes name their place', topics.filter((n) => n.volume === undefined), 'Every number says where it was measured. Missing numbers say “Volume unavailable”.', '# topics have no volume label.');
  const keys = new Map<string, MapNode[]>();
  for (const n of topics) if (n.advice?.action === 'new-page') keys.set(gist(n.primaryKeyword).sort().join(' '), [...(keys.get(gist(n.primaryKeyword).sort().join(' ')) ?? []), n]);
  check('twice', 'No two new pages for the same need', [...keys.values()].filter((l) => l.length > 1).flatMap((l) => l.slice(1)), 'Each need has one page.', '# new pages repeat another one.', 'Another new page answers the same need.');
  const pricing = opts.hasPricing ? topics.filter((n) => PRICE.test(n.primaryKeyword) && !n.place && n.advice?.target && opts.roleOf(n.advice.target) !== 'pricing' && n.advice.action !== 'none' && !QUESTION.test(n.primaryKeyword)) : [];
  check('assigned', 'Price searches go to the price page', pricing, opts.hasPricing ? 'Price searches point at the page about prices.' : 'The site has no price page, so there is nothing to check.', '# price topics point at another page.', 'A price search is assigned to a page that is not about prices.');
  const local = topics.filter((n) => NEAR_ME.test(n.primaryKeyword) && n.advice?.action === 'new-page');
  check('near-me', '“Near me” searches do not get their own pages', local, '“Near me” is treated as one local need, answered by your main pages.', '# topics suggest a “near me” page.', '“Near me” does not need a page of its own.');
  const towns = topics.filter((n) => n.place && n.keywordCount > 0 && n.advice?.action === 'new-page' && opts.hasSite);
  check('doorway', 'No thin town pages', towns, 'Towns without a page are suggested as a line on your areas page, not as new pages.', '# town pages need a closer look.', 'A page for a town needs real local content.');
  check('faq', 'Questions are not already answered', topics.filter((n) => n.advice?.action === 'add-faq' && n.advice.evidence.some((e) => e.label === 'Heading about it' && e.basis === 'crawl')), 'Every suggested question was searched for on the site first.', '# questions may already be answered.', 'A heading on the site may already answer this.');
  check('evidence', 'Every recommendation has evidence', topics.filter((n) => !n.advice?.evidence.length && n.keywordCount > 0), 'Each one lists what was found and how.', '# topics have no evidence.', 'There is no evidence behind this yet.');
  return checks;
}
