import type { Business, Fit, Intent, Keyword, PageRecord, ProjectSettings, SiteContext } from '../types.ts';
import type { Role } from './business.ts';
import type { Gazetteer, PlaceHit } from './places.ts';
import { GENERIC, NEAR_ME, gist, normalizeKeyword, stem, stems, tokens } from './text.ts';

/** Words that sound like a subject and are not one: "tow truck tips", "tow truck sample". */
export const VAGUE = new Set(['tip', 'idea', 'activity', 'sample', 'example', 'guideline', 'manual', 'benefit', 'problem', 'mistake', 'failure', 'alternative', 'type', 'kind', 'guide', 'checklist', 'big', 'small', 'new', 'old', 'info', 'information', 'fact', 'list', 'name', 'show', 'video', 'day', 'time', 'thing', 'other', 'without', 'with', 'title', 'call', 'calculator', 'beater', 'open', 'side', 'free', 'full', 'real', 'easy', 'description', 'requirement', 'bring', 'work', 'today', 'tomorrow', 'now', 'question', 'answer']);

/** Why a keyword was left out, in the words the lists and exports use. */
export const EXCLUDE_LABELS: Record<string, string> = {
  elsewhere: 'Another city or state',
  abroad: 'Another country',
  jobs: 'Jobs and careers',
  paperwork: 'Licences, courses and paperwork',
  equipment: 'Buying, selling or running equipment',
  entertainment: 'Games, toys, films and media',
  platform: 'Another shop or website',
  brand: 'Another company',
  'not-offered': 'Not offered by the business',
  unrelated: 'Not related to the business',
  'place-only': 'Only a place name',
  fragment: 'Half-typed search',
  'own-brand': 'Your own name',
  'excluded-word': 'On your exclude list',
  filtered: 'Outside your keyword filters',
  rejected: 'Rejected by you',
};

const ASKS = new Set(['hire', 'hir', 'book', 'call', 'order']);
const QUESTION = /^(?:how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/;

export interface Judgement {
  fit: Fit;
  why: string;
  reason: string;
  place: PlaceHit;
  /** The search without place, "near me" and filler: what it is really about. */
  about: string[];
}

const JOBS = /\b(?:jobs?|careers?|salary|salaries|wages?|vacanc(?:y|ies)|hiring|recruitment|recruiters?|apprentice(?:ship)?s?|resume|cv|seek|indeed|earn|pay ?rates?|driver (?:tips?|training|requirements?|needed|wanted)|become an?|how to (?:be|become|start)|work(?:ing)? (?:as|for)|business plan|start(?:ing)? an? [a-z ]*(?:business|company)|franchise|blue collar|first responders?)\b/;
const PAPERWORK = /\b(?:licen[cs]es?|licen[cs]ing|certificat(?:e|es|ion)|accreditation|courses?|classes|training|cdl|endorsements?|act|regulations?|regulator|legislation|laws?|legal|illegal|code of practice|standards?|logbook|templates?|forms?|invoices?|checklists?|worksheets?|pdf|ppt|exam|test questions|permits?|tafe|diploma|degree|union|association|industry act|definition|abbreviation|synonyms?|meaning)\b/;
const EQUIPMENT = /\b(?:for sale|on sale|sale|sales|used|second ?hand|dealers?|dealerships?|manufacturers?|suppliers?|wholesale|parts|spares|accessor(?:y|ies)|equipment for|tools?|toolbox|tool box|models?|specs?|specifications?|dimensions?|blueprints?|finance|lease|leasing|auctions?|buy|buying|bodies|body|builders?|conversion|dispenser|decals?|wraps?|lights?|straps?|hooks?|chains?|dolly|dollies|tarps?|signs?|uniforms?|hitch(?:es)?|tow ?bars?|latch(?:es)?|holders?|manuals?|rims?|tyres for|engines?|cranes? truck|software|apps?|simulators?|how to (?:build|make|draw|drive|operate|use))\b|\b\d+(?:\.\d+)? ?(?:m|t|tonnes?|tons?)\b.*\b(?:hire|rental)\b/;
const ENTERTAINMENT = /\b(?:toys?|lego|duplo|playmobil|tonka|hot ?wheels|matchbox|diecast|die cast|remote control(?:led)?|radio control(?:led)?|rc|colou?ring|clip ?art|cartoons?|png|svg|vector|icon|emoji|logo|wallpaper|images?|pictures?|photos?|drawings?|songs?|lyrics|movies?|films?|episodes?|season \d|netflix|imdb|cast|trailer|book|books|games?|gaming|roblox|minecraft|gta|fortnite|xbox|playstation|simulator|tattoos?|costumes?|halloween|memes?|quotes about|jokes?|funny|crossword|wrong turn|mater|bluey|paw patrol|cars movie|pete|kids|toddlers?|birthday|party|cake|3d print(?:ed|ing)?|stl|mod|mods|dream meaning|slang|urban dictionary|reddit story|documentary|tv show|show cast|sculptures?|crafts?|crafting|art|artwork|project ideas|art ideas)\b/;
const PLATFORM = /\b(?:kmart|bunnings|big w|target|supercheap|repco|autobarn|walmart|costco|aldi|ikea|officeworks|argos|screwfix|home depot|lowes|harbor freight|canadian tire|ebay|amazon|gumtree|craigslist|facebook|marketplace|alibaba|aliexpress|temu|etsy|carsales|grays|pickles|manheim|autotrader|reddit|youtube|tiktok|instagram|pinterest|wikipedia|quora|google maps|yelp|trustpilot|whirlpool|nrma|racv|racq|raa|ract|aaa|triple a|rac|allianz|budget direct)\b/;

export interface JudgeInput {
  known: { business: Business; places: Gazetteer };
  context: SiteContext;
  settings: ProjectSettings;
  pages: PageRecord[];
  roles: Map<string, Role>;
  titles: Map<string, string>;
  brandTokens: Set<string>;
  /** Names of competitors, as they stand in their addresses. */
  rivals: string[];
  kept: Set<string>;
  rejected: Set<string>;
}

export interface Judge {
  /** What the words alone say. Null means the meaning has to decide. */
  words: (k: Keyword) => Judgement;
  /** The final word, once the likeness in meaning to the business (0 to 1) is known. */
  meaning: (j: Judgement, k: Keyword, likeness: number, restLikeness: number, rough: boolean, lone: boolean) => Judgement;
  /** The part of a search that says more than the main topic does. Empty when there is none. */
  rest: (j: Judgement, kw: string) => string;
  /** Words of a search that the site never uses. */
  strange: (about: string[]) => string[];
  /** True when one page's title or headings already speak about these words. */
  covered: (about: string[]) => boolean;
}

const FIT_RANK: Record<Fit, number> = { irrelevant: 0, potential: 1, relevant: 2, high: 3 };

export function makeJudge(input: JudgeInput): Judge {
  const { known, context, settings, pages, roles, titles } = input;
  const { business, places } = known;
  const central = new Set(gist(context.centralEntity));
  const hasSite = pages.length > 0;

  /** Titles, main headings and addresses: what the pages are about. */
  const mains: Set<string>[] = [];
  const heads: Set<string>[] = [];
  const said = new Set<string>();
  const vocabulary = new Set<string>([...central, ...gist(context.sourceContext), ...business.services.flatMap((s) => gist(s.name)), ...(settings.subtopics ?? []).flatMap(gist), ...(settings.include ?? []).flatMap(gist)]);
  for (const p of pages) {
    const role = roles.get(p.url);
    if (role === 'utility' || role === 'media') continue;
    const title = `${titles.get(p.url) ?? p.title}. ${p.h1}. ${new URL(p.url).pathname.replace(/[^a-z0-9]+/gi, ' ')}`;
    const main = new Set(gist(title));
    mains.push(main);
    heads.push(main);
    for (const h of p.h2) heads.push(new Set([...gist(h), ...central]));
    for (const w of stems(`${title} ${p.h2.join(' ')} ${p.text}`)) said.add(w);
    for (const w of gist(`${title} ${p.h2.join(' ')} ${p.text}`)) vocabulary.add(w);
  }
  // the word that names the service: "tow" in "tow truck"
  const uses = (w: string) => mains.filter((m) => m.has(w)).length;
  const core = [...central].sort((a, b) => uses(b) - uses(a))[0];
  const covered = (about: string[]) => {
    const need = about.filter((w) => !central.has(w));
    // one word in a subheading proves little, so a single word has to be in a title
    return need.length > 0 && !need.every((w) => VAGUE.has(w)) && (need.length === 1 ? mains : heads).some((h) => need.every((w) => h.has(w)));
  };
  /** The site itself speaks about this kind of thing in a title or heading. */
  const siteSays = (word: string) => {
    const w = gist(word);
    return w.length > 0 && mains.some((h) => w.every((x) => h.has(x)));
  };
  const serviceWords = business.services.map((s) => gist(s.name)).filter((g) => g.length);
  const refused = business.notServices.flatMap((n) => (/\bpick(?:ed|ing)?[ -]?ups?\b|\bcollect/.test(n) ? [n, `${n.replace(/\bpick(?:ed|ing)?[ -]?ups?\b|\bcollect\w*/, 'pickup')}`, `${n.replace(/\bpick(?:ed|ing)?[ -]?ups?\b|\bcollect\w*/, 'collection')}`, `${n.replace(/\bpick(?:ed|ing)?[ -]?ups?\b|\bcollect\w*/, 'collect')}`].map((x) => ({ said: n, n: x })) : [{ said: n, n }])).map(({ said, n }) => ({ name: said, words: gist(n), glued: n.replace(/\s+/g, '') })).filter((n) => n.words.length || n.glued);
  const stop = (settings.exclude ?? []).map((x) => normalizeKeyword(x)).filter(Boolean);
  const want = (settings.include ?? []).map((x) => normalizeKeyword(x)).filter(Boolean);
  // "scrapmetaladelaide" is made of everyday words, so only names with something of their own are brands
  const everyday = [...new Set([...tokens(context.centralEntity), ...business.services.flatMap((s) => tokens(s.name)), ...[...business.areas.flatMap((a) => [a.name, a.region]), ...business.served].flatMap((x) => tokens(x)), 'service', 'services', 'local', 'best', 'cheap', 'the', 'and', 'my', 'your', 'online', 'group', 'australia', 'uk', 'usa'])].filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
  const rivalNames = input.rivals.map((d) => d.split('.')[0].replace(/[^a-z0-9]/g, '')).filter((n) => n.length >= 6 && everyday.reduce((r, w) => r.replaceAll(w, ''), n).length >= 4);
  const areaNames = business.areas.map((a) => a.name);
  const homeTown = areaNames.length ? areaNames.join(', ') : '';

  const last = context.centralEntity.split(' ').at(-1)!;
  // "tow truck drivers" is about the trade, whatever the rest of the search says
  const TRADE = new RegExp(`\\b${last.replace(/[^a-z0-9]/g, '')}s? (?:drivers?|operators?|owners?|driving|business|industry|insurance)\\b`);
  const known2 = new Set([...central, ...serviceWords.flat()]);

  const out = (why: string, reason: string, place: PlaceHit, about: string[]): Judgement => ({ fit: 'irrelevant', why, reason, place, about });

  // "Harbour Towing" is known by "harbour". Towing is what it does, and thousands of other searches say it too.
  const everydayStems = new Set([...everyday.flatMap((w) => [w, stem(w), ...gist(w)]), ...central]);
  const special = [...input.brandTokens].filter((t) => t.length > 2 && !everydayStems.has(t) && !everydayStems.has(stem(t)) && !gist(t).some((g) => everydayStems.has(g)));
  const brandName = normalizeKeyword(context.brand);
  const ownName = (kw: string) => (special.length ? tokens(kw).some((t) => special.includes(t)) : brandName.split(' ').length > 1 && ` ${kw} `.includes(` ${brandName} `));

  const strangeIn = (about: string[]) => (hasSite ? about.filter((w) => !vocabulary.has(w) && !GENERIC.has(w) && !/^\d+$/.test(w)) : []);
  const titlesText = pages.map((p) => `${titles.get(p.url) ?? p.title} ${p.h1}`).join(' | ').toLowerCase();

  return {
    covered,
    strange: strangeIn,
    words(k) {
      const kw = k.kw;
      const place = places.find(kw);
      const placeWords = new Set(place.words.flatMap((w) => [w, stem(w)]));
      const clean = kw.replace(NEAR_ME, ' ').replace(/\s+/g, ' ').trim();
      // "hire a tow truck" and "book a tow truck" ask for the tow truck, nothing more
      const about = gist(clean).filter((w) => !placeWords.has(w) && (central.has(w) || business.kind !== 'service' || !ASKS.has(w)));
      const fine: Judgement = { fit: 'relevant', why: '', reason: '', place, about };

      if (input.rejected.has(kw)) return out('rejected', 'You rejected this keyword.', place, about);
      if (input.kept.has(kw)) return { ...fine, reason: 'You put this keyword back.', why: 'kept' };
      if (ownName(kw)) return out('own-brand', 'People who type this already know you. It belongs to your home page.', place, about);
      const bad = stop.find((x) => ` ${kw} `.includes(` ${x} `));
      if (bad) return out('excluded-word', `Contains “${bad}”, which is on your exclude list.`, place, about);
      const no = refused.find((n) => (n.words.length > 0 && n.words.every((w) => about.includes(w))) || (n.glued.length > 4 && kw.replace(/\s+/g, '').includes(n.glued)));
      if (no) return out('not-offered', `The business does not offer “${no.name}”.`, place, about);

      if (place.cls === 'abroad') return out('abroad', `${place.name} is in another country${place.where ? ` (${place.where})` : ''}.`, place, about);
      if (place.cls === 'elsewhere') return out('elsewhere', `${place.name}${place.where ? ` is in ${place.where}` : ' is somewhere else'}, and the business works in ${homeTown}.`, place, about);
      // without a town of its own, a site that says nothing about a town has no reason to want its searches
      if (place.cls === 'region' && !business.areas.length && !k.rankUrl && !place.words.every((w) => said.has(stem(w)))) return out('elsewhere', `Asks for ${place.name}, and no place is set for this project. Add the places you serve in the settings to keep searches like this.`, place, about);
      const noService = place.cls !== 'none' && !about.some((w) => known2.has(w)) && !stems(kw).some((s) => central.has(s)) && !(NEAR_ME.test(kw) && !about.length);
      if (noService && !about.length) return out('place-only', 'Names a place but no service.', place, about);
      // "tow truck a", left over from autocomplete
      if (/ (?:[a-z]|an|the|of|for|to|and|or|with|in|at|is)$/.test(kw) && !/\b(?:vitamin|type|class|plan|grade|hepatitis|category|model) [a-z]$/.test(kw)) return out('fragment', 'The search stops halfway.', place, about);
      if (want.some((x) => ` ${kw} `.includes(` ${x} `))) return { ...fine, fit: 'high', reason: 'On your include list.', why: 'kept' };

      const glued = kw.replace(/[^a-z0-9]/g, '');
      const rival = rivalNames.find((n) => glued.includes(n));
      if (rival) return out('brand', 'Names one of your competitors.', place, about);
      const spot = strangeIn(about).length ? / in (?:the )?([a-z]+(?: [a-z]+)?)$/.exec(kw) : null;
      if (spot && gist(spot[1]).length && gist(spot[1]).every((w) => strangeIn([w]).length)) return out('elsewhere', `“${spot[0].trim()}” names a place the site never mentions.`, place, about);
      if (business.kind === 'service' && /\bservice trucks?\b/.test(kw) && !titlesText.includes('service truck')) return out('equipment', '“service truck” is a kind of vehicle to own, not a service to book.', place, about);

      const hit = (re: RegExp) => re.exec(kw)?.[0] ?? null;
      const rules: [string, RegExp, (w: string) => string, boolean][] = [
        ['jobs', JOBS, (w) => `“${w}” is about work or running a business, not about hiring one.`, true],
        ['entertainment', ENTERTAINMENT, (w) => `“${w}” points to toys, games or media.`, true],
        ['platform', PLATFORM, (w) => `“${w}” is another shop, club or website.`, true],
        ['paperwork', PAPERWORK, (w) => `“${w}” is about rules or paperwork, and no page on the site covers that.`, business.kind !== 'publisher' && business.kind !== 'software'],
        ['equipment', EQUIPMENT, (w) => `“${w}” is about owning or building equipment, not about using the service.`, business.kind === 'service' || business.kind === 'other'],
      ];
      for (const [why, re, say, applies] of rules) {
        if (!applies) continue;
        const w = hit(re);
        // a word the site uses in its own headings is part of the business, whatever it usually means
        if (w && !siteSays(w) && !gist(w).every((x) => central.has(x))) return out(why, say(w), place, about);
      }
      if (business.kind === 'service' && TRADE.test(kw) && !(about.filter((w) => !central.has(w)).length >= 2 && covered(about))) return out('jobs', `“${TRADE.exec(kw)![0]}” is about the trade itself, not about hiring one.`, place, about);
      // "why move to south australia" shares one word with a page and asks for nothing the business does
      if (covered(about) && !(noService && about.length < 2 && QUESTION.test(kw))) return { ...fine, why: 'covered' };
      if (hasSite) {
        const strange = strangeIn(about);
        if (k.told === 'navigational' && strange.length && !k.sources.includes('seed') && !NEAR_ME.test(kw) && !QUESTION.test(kw)) return out('brand', `Google treats this as a search for one particular company or place (“${strange.join(' ')}”), and the site never mentions it.`, place, about);
      }
      return noService ? { ...fine, why: 'place' } : fine;
    },

    rest(j, kw) {
      const own = j.about.filter((w) => !central.has(w));
      if (!own.length) return '';
      const gone = new Set([...j.place.words, ...tokens(context.centralEntity)]);
      return tokens(kw.replace(NEAR_ME, ' ')).filter((t) => !gone.has(t) && !central.has(stem(t))).join(' ');
    },

    meaning(j, k, likeness, restLikeness, rough, lone) {
      if (j.fit === 'irrelevant' || j.why === 'kept') return j;
      const strange = strangeIn(j.about);
      const own = j.about.filter((w) => !central.has(w));
      const names = serviceWords.some((g) => g.every((w) => j.about.includes(w) || central.has(w)) && g.some((w) => own.includes(w)));
      const buying = k.intent === 'transactional' || k.intent === 'commercial';
      const low = rough ? 0.05 : 0.3;
      const mid = rough ? 0.15 : 0.44;
      const result = (fit: Fit, reason: string): Judgement => ({ ...j, fit, reason });

      if (j.why === 'covered') return result(names || buying ? 'high' : 'relevant', 'A page on the site is about this.');
      if (!own.length) return !core || j.about.includes(core) || !j.about.length || !hasSite ? result('high', 'Another way of naming the main service.') : { ...result('irrelevant', `Says “${j.about.join(' ')}” but not what the business does.`), why: 'unrelated' };
      const demand = k.volume ?? Object.values(k.at ?? {})[0] ?? 0;
      if (own.every((w) => VAGUE.has(w)) && !demand) return { ...result('irrelevant', 'Too vague to be a need of its own, and nobody is known to search for it.'), why: 'unrelated' };
      if (core && central.size > 1 && !j.about.includes(core) && !names && j.about.some((w) => central.has(w))) return { ...result('irrelevant', `Shares a word with “${context.centralEntity}” but is about something else.`), why: 'unrelated' };
      if (own.includes('idea') && !demand) return { ...result('irrelevant', 'Looks for ideas, not for the business.'), why: 'unrelated' };
      if (strange.length && !demand && QUESTION.test(k.kw) && own.some((w) => !strange.includes(w) && !VAGUE.has(w))) return result('potential', `People ask this, but the site never mentions “${strange.join(' ')}”. Check that it fits.`);
      // nobody is known to search for it and the site has never heard of it: not worth a place on the map
      if (strange.length && !demand && !k.rankUrl && !k.sources.includes('seed')) return { ...result('irrelevant', `The site never mentions “${strange.join(' ')}”, and no searches are known for it.`), why: 'unrelated' };
      if (own.every((w) => VAGUE.has(w))) return result('potential', 'Too vague to say what these people want.');
      if (j.why === 'place' && restLikeness < (rough ? 0.4 : 0.58)) return { ...result('irrelevant', `Names ${j.place.name}, but it is not clear which of your services it asks for.`), why: 'place-only' };
      if (likeness < low) return { ...result('irrelevant', 'Its meaning is far from anything the business does.'), why: 'unrelated' };
      // people who want to buy the main service for something the site never mentions: maybe a service you offer and never wrote about
      if (strange.length && buying && demand >= 20 && (!core || j.about.includes(core))) {
        // "king scrap metal": a word that turns up in one search only, and that no service comes near, is more often a company name
        if (!rough && lone && restLikeness < 0.42) return result('potential', `“${strange.join(' ')}” may be the name of another company. The site never mentions it.`);
        return { ...result('relevant', `Buyers search for this, but the site never mentions “${strange.join(' ')}”. Check that you offer it.`), why: 'ask' };
      }
      // without the words of the main topic, is there anything left that the business deals with?
      if (!rough && !names && business.services.length && restLikeness < (strange.length ? 0.3 : 0.2)) return { ...result('irrelevant', `“${j.about.filter((w) => !central.has(w)).join(' ')}” has nothing to do with the services of the business.`), why: 'unrelated' };
      if (hasSite && strange.length === own.length && own.length >= 1 && likeness < mid + 0.06) return { ...result('irrelevant', `The site never mentions “${strange.join(' ')}”, and the meaning is not close to its services.`), why: 'unrelated' };
      if (names) return result(j.place.cls === 'region' ? 'potential' : 'high', `Names a service the business offers${j.place.cls === 'region' ? `, but the site does not say it covers ${j.place.name}` : ''}.`);
      if (j.place.cls === 'region') return result('potential', `${j.place.name} is in the same state, but the site does not say it is covered.`);
      if (k.told === 'navigational') return result('potential', 'Google treats this as a search for one particular company.');
      if (strange.length) return result('potential', `The site does not use the word “${strange.join(' ')}”. Check that it fits the business.`);
      if (likeness < mid) return result('potential', 'Loosely related to what the business does.');
      return result(buying ? 'high' : 'relevant', 'Close in meaning to what the business does.');
    },
  };
}

export const strongest = (fits: Fit[]): Fit => fits.reduce((a, b) => (FIT_RANK[b] > FIT_RANK[a] ? b : a), 'irrelevant');

/** Filters chosen in the research setup. A missing volume never removes a keyword on its own. */
export function filterReason(k: { kw: string; volume: number | null; kd: number | null; intent: Intent; at?: Record<number, number | null> }, s: ProjectSettings, brand: boolean): string | null {
  if (s.minVolume && k.volume !== null && k.volume < s.minVolume) return `Fewer than ${s.minVolume} searches a month.`;
  if (s.minKd !== undefined && k.kd !== null && k.kd < s.minKd) return `Difficulty ${k.kd} is below your minimum of ${s.minKd}.`;
  if (s.maxKd !== undefined && s.maxKd < 100 && k.kd !== null && k.kd > s.maxKd) return `Difficulty ${k.kd} is above your maximum of ${s.maxKd}.`;
  if (s.intents?.length && s.intents.length < 4 && !s.intents.includes(k.intent)) return `You asked for ${s.intents.join(' and ')} searches only.`;
  const words = k.kw.split(' ').length;
  if (s.questions === false && QUESTION.test(k.kw)) return 'You left out question searches.';
  if (s.longTail === false && words >= 5) return 'You left out long searches.';
  if (s.branded === false && brand) return 'You left out searches with a brand name.';
  return null;
}
