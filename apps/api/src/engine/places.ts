import { db, tx } from '../db.ts';
import { MARKETS, type Place } from '../types.ts';
import { dfs, dfsConfigured } from './dataforseo.ts';

/**
 * Knows which words in a search are places, and where those places are.
 * With DataForSEO keys the full Google Ads list of a country is fetched once (it is free) and kept in the database.
 * Without keys the short list below still separates states, main cities and other countries.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS places (
  code INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  country TEXT NOT NULL,
  type TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS places_country ON places(country, name);
`);

// region: main cities. A code of 0 means "known by name only", so no city volumes can be bought for it.
const BUILT_IN: Record<string, string> = {
  AU: `New South Wales: Sydney, Newcastle, Wollongong, Central Coast, Albury, Wagga Wagga, Tamworth, Dubbo, Bathurst, Port Macquarie, Coffs Harbour, Lismore, Ballina, Byron Bay, Parramatta, Penrith, Blacktown, Liverpool, Campbelltown, Bankstown
Victoria: Melbourne, Geelong, Ballarat, Bendigo, Shepparton, Mildura, Warrnambool, Traralgon, Dandenong, Frankston, Wodonga
Queensland: Brisbane, Gold Coast, Sunshine Coast, Townsville, Cairns, Toowoomba, Mackay, Rockhampton, Bundaberg, Hervey Bay, Gladstone, Ipswich, Logan, Capalaba, Redcliffe, Caboolture
Western Australia: Perth, Mandurah, Bunbury, Fremantle, Rockingham, Joondalup, Geraldton, Kalgoorlie, Albany, Broome, Karratha
South Australia: Adelaide, Mount Gambier, Whyalla, Murray Bridge, Port Augusta, Port Pirie, Port Lincoln, Victor Harbor, Gawler, Mount Barker, Salisbury, Elizabeth, Noarlunga, Glenelg, Port Adelaide, Adelaide Hills, Barossa Valley
Tasmania: Hobart, Launceston, Devonport, Burnie
Northern Territory: Darwin, Alice Springs, Palmerston, Katherine, Adelaide River
Australian Capital Territory: Canberra`,
  US: `Alabama: Birmingham, Montgomery, Huntsville, Mobile
Alaska: Anchorage, Fairbanks, Juneau
Arizona: Phoenix, Tucson, Mesa, Scottsdale, Chandler
Arkansas: Little Rock, Fayetteville
California: Los Angeles, San Diego, San Jose, San Francisco, Fresno, Sacramento, Long Beach, Oakland, Bakersfield, Anaheim
Colorado: Denver, Colorado Springs, Aurora, Boulder
Connecticut: Hartford, Bridgeport, New Haven, Stamford
Delaware: Wilmington, Dover
Florida: Miami, Orlando, Tampa, Jacksonville, Tallahassee, Fort Lauderdale, St Petersburg
Georgia: Atlanta, Savannah, Augusta, Macon
Hawaii: Honolulu
Idaho: Boise
Illinois: Chicago, Aurora, Naperville, Springfield
Indiana: Indianapolis, Fort Wayne, Evansville
Iowa: Des Moines, Cedar Rapids
Kansas: Wichita, Topeka, Overland Park
Kentucky: Louisville, Lexington
Louisiana: New Orleans, Baton Rouge, Shreveport
Maine: Portland, Bangor
Maryland: Baltimore, Annapolis
Massachusetts: Boston, Worcester, Springfield, Cambridge
Michigan: Detroit, Grand Rapids, Lansing, Ann Arbor
Minnesota: Minneapolis, Saint Paul, Duluth
Mississippi: Jackson, Gulfport
Missouri: Kansas City, St Louis, Springfield
Montana: Billings, Missoula
Nebraska: Omaha, Lincoln
Nevada: Las Vegas, Reno, Henderson
New Hampshire: Manchester, Nashua
New Jersey: Newark, Jersey City, Trenton
New Mexico: Albuquerque, Santa Fe
New York: New York City, Buffalo, Rochester, Syracuse, Albany, Brooklyn, Queens, Bronx, Manhattan
North Carolina: Charlotte, Raleigh, Greensboro, Durham, Asheville
North Dakota: Fargo, Bismarck
Ohio: Columbus, Cleveland, Cincinnati, Toledo, Akron, Dayton
Oklahoma: Oklahoma City, Tulsa
Oregon: Portland, Salem, Eugene
Pennsylvania: Philadelphia, Pittsburgh, Allentown
Rhode Island: Providence
South Carolina: Charleston, Columbia, Greenville
South Dakota: Sioux Falls
Tennessee: Nashville, Memphis, Knoxville, Chattanooga
Texas: Houston, San Antonio, Dallas, Austin, Fort Worth, El Paso, Arlington, Plano
Utah: Salt Lake City, Provo
Vermont: Burlington
Virginia: Virginia Beach, Richmond, Norfolk, Arlington
Washington: Seattle, Spokane, Tacoma, Bellevue
West Virginia: Charleston
Wisconsin: Milwaukee, Madison, Green Bay
Wyoming: Cheyenne`,
  GB: `England: London, Manchester, Birmingham, Leeds, Liverpool, Bristol, Sheffield, Newcastle, Nottingham, Leicester, Coventry, Southampton, Portsmouth, Plymouth, Norwich, Oxford, Cambridge, York, Brighton, Derby, Stoke on Trent, Wolverhampton, Bradford, Hull
Scotland: Glasgow, Edinburgh, Aberdeen, Dundee, Inverness
Wales: Cardiff, Swansea, Newport, Wrexham
Northern Ireland: Belfast, Derry, Lisburn`,
  CA: `Ontario: Toronto, Ottawa, Mississauga, Hamilton, Brampton, London, Kitchener, Windsor
Quebec: Montreal, Quebec City, Laval, Gatineau
British Columbia: Vancouver, Victoria, Surrey, Burnaby, Kelowna
Alberta: Calgary, Edmonton, Red Deer
Manitoba: Winnipeg
Saskatchewan: Saskatoon, Regina
Nova Scotia: Halifax
New Brunswick: Moncton, Fredericton, Saint John`,
  IE: `Leinster: Dublin, Drogheda, Dundalk, Kilkenny
Munster: Cork, Limerick, Waterford, Tralee
Connacht: Galway, Sligo`,
  NZ: `Auckland: Auckland, Manukau
Wellington: Wellington, Lower Hutt
Canterbury: Christchurch, Timaru
Waikato: Hamilton
Bay of Plenty: Tauranga, Rotorua
Otago: Dunedin, Queenstown`,
  IN: `Maharashtra: Mumbai, Pune, Nagpur
Delhi: New Delhi, Delhi
Karnataka: Bangalore, Bengaluru, Mysore
Tamil Nadu: Chennai, Coimbatore
Telangana: Hyderabad
West Bengal: Kolkata
Gujarat: Ahmedabad, Vadodara
Rajasthan: Jaipur
Uttar Pradesh: Lucknow, Noida, Kanpur
Kerala: Kochi, Thiruvananthapuram`,
  PK: `Punjab: Lahore, Faisalabad, Rawalpindi, Multan, Sialkot
Sindh: Karachi, Hyderabad
Khyber Pakhtunkhwa: Peshawar
Balochistan: Quetta
Islamabad Capital Territory: Islamabad`,
  AE: `Dubai: Dubai
Abu Dhabi: Abu Dhabi, Al Ain
Sharjah: Sharjah
Ajman: Ajman`,
  SG: `Singapore: Singapore`,
  ZA: `Gauteng: Johannesburg, Pretoria, Soweto, Centurion
Western Cape: Cape Town, Stellenbosch
KwaZulu Natal: Durban, Pietermaritzburg
Eastern Cape: Port Elizabeth, East London
Free State: Bloemfontein`,
};
const COUNTRY_NAMES = `AU australia; US usa, united states, america; GB uk, united kingdom, england, scotland, wales, britain; CA canada; IE ireland; NZ new zealand, nz; IN india; PK pakistan; AE uae, united arab emirates; SG singapore; ZA south africa;
DE germany; FR france; ES spain; IT italy; NL netherlands, holland; BE belgium; CH switzerland; AT austria; SE sweden; NO norway; DK denmark; FI finland; PL poland; PT portugal; GR greece; TR turkey, turkiye; RU russia; UA ukraine; RO romania; HU hungary; CZ czech republic; BG bulgaria; HR croatia; RS serbia;
CN china; JP japan; KR south korea, korea; TH thailand; VN vietnam; MY malaysia; ID indonesia; PH philippines; BD bangladesh; LK sri lanka; NP nepal; HK hong kong; TW taiwan; FJ fiji; PG papua new guinea; MU mauritius; MT malta; CY cyprus; LU luxembourg; IS iceland; SI slovenia; SK slovakia; EE estonia; LV latvia; LT lithuania; KH cambodia; MM myanmar; LA laos; MN mongolia; KZ kazakhstan; UZ uzbekistan;
MX mexico; BR brazil; AR argentina; CL chile; CO colombia; PE peru; GY guyana; JM jamaica; TT trinidad; BB barbados; DO dominican republic; CR costa rica; PA panama;
NG nigeria; KE kenya; GH ghana; UG uganda; TZ tanzania; ET ethiopia; EG egypt; MA morocco; ZW zimbabwe; ZM zambia; BW botswana; NA namibia; SA saudi arabia; QA qatar; KW kuwait; BH bahrain; OM oman; IL israel; JO jordan; LB lebanon; IQ iraq; IR iran; AF afghanistan`;
/** Cities people add to searches that are not in any of the markets above. */
const WORLD_CITIES = `DE berlin, munich, hamburg, frankfurt; FR paris, lyon, marseille; ES madrid, barcelona; IT rome, milan; NL amsterdam, rotterdam; JP tokyo, osaka; CN beijing, shanghai; TH bangkok; MY kuala lumpur, penang; ID jakarta, bali; PH manila, cebu, davao; VN hanoi, ho chi minh; BD dhaka; LK colombo; NG lagos, abuja; KE nairobi, mombasa; GH accra; UG kampala; TZ dar es salaam; EG cairo; ZW harare, bulawayo; PG port moresby; FJ suva, nadi; MU port louis; RU moscow; UA kyiv, kiev; PL warsaw; SE stockholm; DK copenhagen; NO oslo; GR athens; PT lisbon; AT vienna; CH zurich; BE brussels, antwerp; ZM lusaka; SA riyadh, jeddah; QA doha; IL tel aviv; TR istanbul; GY georgetown; JM kingston; MX mexico city, tijuana`;

const SHORT: Record<string, Record<string, string>> = {
  AU: { nsw: 'New South Wales', vic: 'Victoria', qld: 'Queensland', wa: 'Western Australia', sa: 'South Australia', nt: 'Northern Territory', tas: 'Tasmania' },
  US: { tx: 'Texas', ca: 'California', fl: 'Florida', ny: 'New York', nyc: 'New York', ga: 'Georgia', nc: 'North Carolina', sc: 'South Carolina', nj: 'New Jersey', nv: 'Nevada', az: 'Arizona', tn: 'Tennessee', va: 'Virginia', wa: 'Washington', wi: 'Wisconsin', mi: 'Michigan', mn: 'Minnesota', mo: 'Missouri', il: 'Illinois', ky: 'Kentucky', ct: 'Connecticut', md: 'Maryland', ut: 'Utah', nm: 'New Mexico', ks: 'Kansas', ar: 'Arkansas', ia: 'Iowa', ne: 'Nebraska', nh: 'New Hampshire', ri: 'Rhode Island', wv: 'West Virginia', dc: 'District of Columbia' },
  CA: { bc: 'British Columbia', ab: 'Alberta', qc: 'Quebec', sk: 'Saskatchewan', mb: 'Manitoba', ns: 'Nova Scotia', nb: 'New Brunswick' },
  NZ: {}, GB: {}, IE: {}, IN: {}, PK: {}, AE: {}, SG: {}, ZA: {},
};

/** Towns whose name is also an everyday word. They only count as a place after "in" or "near". */
/** Towns with these names exist, but "at home" and "in public" never mean them. */
const NEVER = new Set(['home', 'house', 'public', 'person', 'general', 'progress', 'hand', 'work', 'time', 'store', 'school']);
const ORDINARY = new Set(
  `page export cache section price how over index cable between hook tool post keys don shields head white max box fields hooks send lead point worth matching plain center clear media many low gap bright research deal branch travis helper reading mobile green alpha home bold fine street trim normal story stock grey strong marks minor progress early babylon centre axis mono north south east west friendly levels wall gas van industry orange sale success circle concrete gray landing noble park star tiny transfer energy pink rowe gates welcome winner sun greenfields ten eye enterprise discovery startup shorter alloy protection assumption supply covert violet union grants spring cypress settle dollar colon drain grant agency parks commerce combine fork echo begin terrain clay western jack acme carousel globe ray par moss haven wells freedom coin forest willing heights clearing advance sway purchase triangle delta vermilion institute fleet painter council walls plenty magenta bend golden sunset wood rainbow trail toast sells springs universal landmark marine hatch gateway steep glide waterfall harden experiment cylinder equality mission narrows heritage magazine holiday miles interior sage mar pen tok julian brush beauty pace broke bay chase ada winter nice tempo stone cascade polo hurt swiss cam crane ball garden surprise bell diagonal hull reserve halfway bunch forks strand hope divide belt portal hill rush powers finger mercedes ark young wing central challenge ridge marble tea moody mascot robe seal hills hazard lake arcade nova august valley lee bush boring alice humble celebration skyline foothills flowers crest banks english burden walker flushing deposit gore spray armour blunt hunt mart tangerine dough beach mere stamps superior century harmony accord luck plum amazon pound berry sandwich sparks beacon tangent faith airport guy hay wool reform thermal hygiene pine rifle crescent orient cranks clever apex nursery reliance duck harvest strawberry plateau frontier battle bath wash ware best cross house wheeler service hood cars tower towers waste metal copper iron steel gold silver diamond media mount grove port bridge village corner junction station plaza metro capital liberty independence hammond ford buick`.split(/\s+/),
);

const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const KINDS: Record<string, Place['type']> = {
  Country: 'country', State: 'region', Province: 'region', Territory: 'region', 'Union Territory': 'region', Region: 'region',
  City: 'city', 'City Region': 'city', Municipality: 'city', Neighborhood: 'city', Borough: 'city', District: 'city', County: 'city', Department: 'city', 'DMA Region': 'city',
};
export const isoOf = (market: string) => ({ uk: 'GB' })[market] ?? market.toUpperCase();
export const marketOf = (iso: string) => (iso === 'GB' ? 'uk' : iso.toLowerCase());

const q = {
  has: db.prepare('SELECT COUNT(*) AS n FROM places WHERE country = ? AND code > 0'),
  all: db.prepare('SELECT * FROM places WHERE country = ?'),
  put: db.prepare('INSERT OR REPLACE INTO places (code, name, region, country, type) VALUES (?, ?, ?, ?, ?)'),
  code: db.prepare('SELECT * FROM places WHERE code = ?'),
};

function builtIn(iso: string): Place[] {
  const m = MARKETS[marketOf(iso)];
  const out: Place[] = m ? [{ code: m.locationCode, name: m.label, region: '', country: iso, type: 'country' }] : [];
  for (const line of (BUILT_IN[iso] ?? '').split('\n')) {
    const [region, cities] = line.split(': ');
    if (!cities) continue;
    out.push({ code: 0, name: region, region, country: iso, type: 'region' });
    for (const name of cities.split(', ')) out.push({ code: 0, name, region, country: iso, type: 'city' });
  }
  return out;
}

const loaded = new Map<string, Place[]>();
/** Every place of a country. The first call for a country may fetch the full list. */
export async function placesIn(iso: string): Promise<Place[]> {
  const had = loaded.get(iso);
  if (had) return had;
  if ((q.has.get(iso) as { n: number }).n < 50 && dfsConfigured()) {
    try {
      const rows = await dfs.locations(iso);
      const regions = new Map<number, string>();
      for (const r of rows) if (KINDS[r.type] === 'region') regions.set(r.code, r.name);
      tx(() => {
        for (const r of rows) {
          const type = KINDS[r.type];
          if (!type) continue;
          // the state is the last but one part of "Gawler,South Australia,Australia"
          const parts = r.full.split(',');
          const region = type === 'region' ? r.name : type === 'country' ? '' : (regions.get(r.parent) ?? parts.at(-2) ?? '');
          q.put.run(r.code, r.name, region === r.name && type === 'city' ? '' : region, iso, type);
        }
      });
    } catch (e) {
      console.error('Place list:', (e as Error).message);
    }
  }
  const rows = q.all.all(iso) as unknown as Place[];
  // the short list fills in well-known places the long one spells differently
  const names = new Set(rows.map((r) => `${key(r.name)}|${r.region}`));
  const list = [...rows, ...builtIn(iso).filter((p) => !names.has(`${key(p.name)}|${p.region}`))];
  if (rows.length || !dfsConfigured()) loaded.set(iso, list);
  return list;
}

export const placeByCode = (code: number): Place | null => (q.code.get(code) as unknown as Place | undefined) ?? null;

/** Places whose name starts with, or contains, what was typed. States and exact matches first. */
export async function searchPlaces(iso: string, text: string, limit = 12): Promise<Place[]> {
  const t = key(text);
  if (t.length < 2) return [];
  const rank = (p: Place) => {
    const k = key(p.name);
    return (k === t ? 0 : k.startsWith(t) ? 1 : 2) + (p.type === 'region' ? 0 : 0.5);
  };
  const seen = new Set<string>();
  return (await placesIn(iso))
    .filter((p) => p.type !== 'country' && key(p.name).includes(t))
    .sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .filter((p) => !seen.has(`${p.name}|${p.region}|${p.type}`) && seen.add(`${p.name}|${p.region}|${p.type}`))
    .slice(0, limit);
}

export type PlaceClass = 'none' | 'target' | 'served' | 'region' | 'country' | 'elsewhere' | 'abroad';
export interface PlaceHit {
  cls: PlaceClass;
  name: string;
  where: string;
  /** Words of the search that make up the place. */
  words: string[];
}

export interface Gazetteer {
  /** Finds the place in a search and says how it relates to the area the business works in. */
  find: (kw: string) => PlaceHit;
  /** All places named in a text, for learning where a site works. */
  spot: (text: string) => Place[];
}

/**
 * `areas`: the towns, cities or states the business works in. `served`: names the site itself has pages about.
 * `wide`: the whole country is the target, so no town in it is "somewhere else".
 */
export async function gazetteer(iso: string, areas: Place[], served: Set<string>, wide: boolean, alsoCountries: string[] = []): Promise<Gazetteer> {
  const byName = new Map<string, Place[]>();
  const add = (name: string, p: Place) => {
    const k = key(name);
    if (k.length < 2) return;
    const list = byName.get(k);
    if (list) list.push(p);
    else byName.set(k, [p]);
  };
  const home = new Set([iso, ...alsoCountries]);
  for (const c of home) for (const p of await placesIn(c)) add(p.name, p);
  for (const c of home) for (const [s, region] of Object.entries(SHORT[c] ?? {})) add(s, { code: 0, name: region, region, country: c, type: 'region' });
  for (const part of COUNTRY_NAMES.split(/;\s*/)) {
    const [, code, names] = /^(\w\w) (.+)$/.exec(part.trim()) ?? [];
    for (const n of names?.split(', ') ?? []) add(n, { code: 0, name: n.replace(/\b\w/g, (x) => x.toUpperCase()), region: '', country: code, type: 'country' });
  }
  const farCities = new Map<string, Place>();
  for (const [c, text] of Object.entries(BUILT_IN)) if (!home.has(c)) for (const line of text.split('\n')) {
    const [state, cities] = line.split(': ');
    if (state && !ORDINARY.has(key(state)) && !farCities.has(key(state))) farCities.set(key(state), { code: 0, name: state, region: '', country: c, type: 'region' });
    for (const n of cities?.split(', ') ?? []) if (!farCities.has(key(n))) farCities.set(key(n), { code: 0, name: n, region: '', country: c, type: 'city' });
  }
  for (const part of WORLD_CITIES.split(/;\s*/)) for (const n of part.slice(3).split(', ')) farCities.set(key(n), { code: 0, name: n.replace(/\b\w/g, (x) => x.toUpperCase()), region: '', country: part.slice(0, 2), type: 'city' });
  // a name that also exists at home is read as the one at home
  for (const [k, p] of farCities) if (!byName.has(k)) byName.set(k, [p]);

  // well-known places are recognised anywhere in a search, small towns only at its edges
  const major = new Set([...farCities.keys(), ...COUNTRY_NAMES.split(/;\s*/).flatMap((x) => x.trim().slice(3).split(', ')), ...[...home].flatMap((c) => builtIn(c).map((p) => key(p.name)))]);
  const areaRegions = new Set(areas.filter((a) => a.region).map((a) => a.region));
  const areaNames = new Set(areas.map((a) => key(a.name)));
  const wholeRegions = new Set(areas.filter((a) => a.type === 'region').map((a) => a.name));

  /** Words around a place name that say nothing about where it is: "melton price list" still ends with Melton. */
  const AROUND = new Set('price prices pricing cost costs rates list today tomorrow now open near me best cheap cheapest free top 24 7 hour hours hr service services company companies phone number map reviews review contact details and in for the cbd'.split(' '));

  /** Longest names first, so "Adelaide River" is not read as "Adelaide". */
  const matches = (text: string): { places: Place[]; k: string; at: number; n: number }[] => {
    const words = key(text).split(' ');
    const out: { places: Place[]; k: string; at: number; n: number }[] = [];
    const taken = new Set<number>();
    let first = 0;
    let last = words.length;
    while (last > 1 && AROUND.has(words[last - 1])) last--;
    while (first < last - 1 && AROUND.has(words[first])) first++;
    for (let n = Math.min(4, words.length); n >= 1; n--)
      for (let i = 0; i + n <= words.length; i++) {
        if (Array.from({ length: n }, (_, x) => taken.has(i + x)).some(Boolean)) continue;
        const k = words.slice(i, i + n).join(' ');
        const places = byName.get(k);
        if (!places) continue;
        const after = i > 0 && /^(in|near|around|to|from|at)$/.test(words[i - 1]);
        const edge = i === 0 || i + n === words.length || i === first || i + n === last;
        if (n === 1 && !areaNames.has(k) && NEVER.has(k)) continue;
        if (n === 1 && !areaNames.has(k) && !(major.has(k) && !ORDINARY.has(k))) {
          if (ORDINARY.has(k) ? !after || i + n !== words.length : !(edge || after)) continue;
          // two-letter codes only count at the end, "towing sa", never "sa towing rates"
          if (k.length <= 3 && i + n !== words.length) continue;
        }
        out.push({ places, k, at: i, n });
        for (let x = 0; x < n; x++) taken.add(i + x);
      }
    return out;
  };

  const classOf = (places: Place[], k: string): { cls: PlaceClass; p: Place } => {
    const near = places.find((p) => home.has(p.country) && (areaRegions.has(p.region) || wholeRegions.has(p.name)));
    // the state around the town is home ground as well, not a town of its own
    if (areaNames.has(k) || places.some((p) => p.type === 'region' && home.has(p.country) && areaRegions.has(p.name))) return { cls: 'target', p: near ?? places[0] };
    const country = places.find((p) => p.type === 'country');
    if (country) return { cls: home.has(country.country) ? 'country' : 'abroad', p: country };
    if (served.has(k)) return { cls: 'served', p: near ?? places[0] };
    const inside = places.find((p) => home.has(p.country));
    if (!inside) return { cls: 'abroad', p: places[0] };
    if (wide || !areas.length) return { cls: 'region', p: inside };
    // a whole state as the target makes every town in it part of the target
    if (near) return { cls: near.type === 'city' && wholeRegions.has(near.region) ? 'served' : 'region', p: near };
    return { cls: 'elsewhere', p: inside };
  };
  const ORDER: PlaceClass[] = ['none', 'country', 'target', 'served', 'region', 'elsewhere', 'abroad'];

  return {
    find(kw) {
      let best: PlaceHit = { cls: 'none', name: '', where: '', words: [] };
      const words: string[] = [];
      for (const m of matches(kw)) {
        const { cls, p } = classOf(m.places, m.k);
        words.push(...m.k.split(' '));
        // "salisbury adelaide" is about Salisbury: the narrower or stranger place wins
        if (ORDER.indexOf(cls) > ORDER.indexOf(best.cls)) best = { cls, name: p.type === 'region' && m.k.length <= 3 ? p.name : m.k.replace(/\b\w/g, (x) => x.toUpperCase()), where: p.type === 'city' ? p.region || (MARKETS[marketOf(p.country)]?.label ?? '') : '', words: [] };
      }
      return { ...best, words };
    },
    spot: (text) => matches(text).flatMap((m) => m.places.filter((p) => home.has(p.country) && p.type !== 'country').slice(0, 1).map((p) => ({ ...p, name: m.places.find((x) => areaRegions.has(x.region))?.name ?? p.name }))),
  };
}

export const placeKey = key;
export const ordinaryWord = (w: string) => ORDINARY.has(w);
