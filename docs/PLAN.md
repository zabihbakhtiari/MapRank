# MapRank: product plan

MapRank builds a topical map for a website, new or existing, and turns it into three lists of work: pages to write, internal links to add, and pages to combine. This plan covers what already exists on the market, where the data comes from, how the software is built and what comes next.

Market research was done in December 2026. Prices change, so check a provider's own page before buying.

## 1. What is on the market

No one can list every SEO product. This is the working field, grouped by job, with the tools that matter for topical mapping named.

| Job | Tools | What they do well | What they leave open |
|---|---|---|---|
| All-in-one suites | Ahrefs, Semrush, SE Ranking, Moz, Serpstat, Search Atlas | Large keyword and link databases, rank tracking | Topical maps are a side feature, and the price covers everything else too |
| Topical maps | Floyi, Search Atlas, Contentmaps AI, Topical Map AI, thruuu | A map from a seed topic in minutes | Many start from a keyword and never read the existing site |
| Keyword clustering | Keyword Insights, KeyClusters, Keyword Cupid | Grouping by shared search results, which is closest to how Google sees intent | Credits per keyword; the output is a sheet, not a site plan |
| Content optimisation | Surfer, Frase, MarketMuse, Clearscope | Briefs and on-page scoring | One page at a time |
| Internal linking | Link Whisper, LinkStorm, InLinks, Linkbot, LinkBoss | Finding and placing links | Links come from text similarity, not from a map of the topic |
| Crawlers and audits | Screaming Frog, Sitebulb | Complete technical data | They report; they do not decide |
| Google's own | Search Console, Keyword Planner, Trends | Real data for sites you own | No structure and no suggestions |

**The opening.** The map, the links and the merges are sold as separate products, though each depends on the others. A link plan needs to know which page is the hub. A merge needs to know which topic both pages answer. MapRank runs one analysis and gets all three from it, on your own computer.

## 2. Data sources

### Free, built in, no key

| Source | Used for |
|---|---|
| MapRank's own crawler | Pages, headings, text and links of any public site. Obeys robots.txt |
| Google, Bing and DuckDuckGo autocomplete | Real searches around the topic. These endpoints are unofficial and can change or limit requests |
| Local language model (all-MiniLM-L6-v2) | Comparing meaning. Runs on this computer, no cost per use |

### Paid, optional

| Provider | Cost | Status |
|---|---|---|
| DataForSEO Labs | $0.012 per request plus $0.00012 per row. $1 trial credit, then a $50 minimum deposit | Supported |
| DataForSEO live search results | $0.002 per request | Next step, see roadmap |
| Serper | About 2,500 free searches to start | Possible fallback |
| Brave Search API | About $5 of free credit a month | Possible fallback; its own index, not Google's |
| Ahrefs, Semrush, SE Ranking APIs | Higher subscription plans | Not needed |

### Free with a login

**Google Search Console API.** Free, and the best source there is for a site you own: the exact queries and positions of every page. First on the roadmap.

### What a run costs

| Budget | Existing site | New site | Adds |
|---|---|---|---|
| Free | $0 | $0 | Topics, links and merges without search volume |
| Lean | about $0.11 | about $0.07 | Volume, difficulty and the keywords the site ranks for |
| Standard | about $0.29 | about $0.18 | More keywords, volume for autocomplete finds |
| Deep | about $0.56 | about $0.31 | The widest set, for large sites |

The tools are priced per search. Every result is kept, and opening it again is free.

| Tool | Free | Paid |
|---|---|---|
| Keywords | Autocomplete ideas, matched to the map | about $0.036: volume, difficulty, cost per click for 200 keywords |
| AI Overview | | about $0.007: the answer, its sources, the top 10 |
| Competitors | | about $0.017: who ranks for the main keyword of each topic |
| Competitor audit | Their home page and sitemap against the map | about $0.06: rankings, traffic, keywords you lack |
| Backlinks | Check that known links are still there | about $0.083: 100 linking sites and up to 200 links |

Google hides the source addresses of an AI Overview at first. They are looked up in the background, which takes one to two minutes.

The app shows the price before each run and the credit left at the top of every screen.

## 3. How the analysis works

1. **Read the site.** Sitemap and links, 12 pages at a time.
2. **Learn what it is about.** The central entity (the one thing every page relates to) and the source context (how the site earns). Both can be corrected in settings.
3. **Research keywords** from the sources above.
4. **Compare meaning.** Every keyword and page becomes a vector. The part they all share is subtracted, so on a sourdough site "sourdough starter" and "sourdough pizza" are not treated as the same thing.
5. **Group** keywords into topics, and topics into lettered pillars: core if close to revenue, supporting if not.
6. **Match pages to topics:** covered, weak or gap. A pillar's hub has to be a page about the whole pillar, not one that merely contains its words.
7. **Plan links** between hub and topic, between siblings and across pillars, with anchor text and, where one exists, the sentence to put it in.
8. **Find pages to combine:** merge, differentiate, or expand or fold in.

The vocabulary follows Koray Tuğberk GÜBÜR's topical authority framework.

## 4. Stack

| Part | Choice | Why |
|---|---|---|
| Interface | Next.js 16, React 19, Tailwind 4 | Pages are prebuilt and data loads in the browser |
| Server | Node.js, Fastify, TypeScript run directly | No build step |
| Storage | SQLite, built into Node | One file, nothing to run or back up separately |
| Meaning | transformers.js on the CPU | No GPU, no API |
| Email | SMTP. Mailpit in Docker locally, any provider in production | Same code for both |

The browser talks only to the web app, which passes `/api` to the server. Both listen on this computer only.

**Measured on this computer:** a new-site map takes 2 to 4 seconds, re-analysing 150 saved pages about 6 seconds, and crawling 150 pages between 5 and 54 seconds depending on the site. A 5,000-page site has not been tested yet.

## 5. Interface

- **Projects:** every site, with unopened results marked.
- **Overview:** what the site is about, the three work lists, coverage per pillar.
- **Map:** a mind map with the main topic in the middle, pillars beside it, then topics, then their keywords. Branches open and close, and as many are open at first as stay easy to read on the screen. A 3D view is one click away: each pillar is an island, with a ball for every topic that has a page, half a ball for a weak one and an empty hollow for a gap. Pillar names are always there and topic names appear when you open an island. Solid, half and ring mean covered, weak and gap everywhere else too. Choosing a topic opens its page details, its improvements and its notes. Arrow keys go to the next topic.
- **Improve:** on-page problems found in the crawl, with a score. Opening a topic checks its live page. A gap gets a writing plan instead.
- **Notes:** on a topic or on the whole map.
- **Topics, Internal links, Combine pages:** working lists with search, filters, bulk actions and CSV export. Finished items keep their status when you re-analyse, as long as the topic, link or page group comes out the same.
- **Pages:** the crawled inventory with its problems.
- **Keywords, AI Overview, Competitors, Backlinks:** single searches with saved results, joined to the map as it is today.
- **People, Activity, Profile:** accounts, roles, change log and sign-in log.

Each topic has a short code such as B4 that means the same thing on the map, in lists and in link suggestions.

| Role | Can |
|---|---|
| Viewer | Open maps and export |
| Editor | Also create projects, run analyses and work the lists |
| Admin | Also archive and delete projects, manage people, read the logs |
| Owner | Also manage other owners |

## 6. Roadmap

1. **Search Console import.** Real queries per page, free.
2. **Grouping by shared search results** for the closest calls. Settles whether two topics need one page or two. "Sourdough Benefits" and "Sourdough Bread Benefits" currently appear as separate topics; this is what would join them.
3. **Test on a 5,000-page site** and tune it.
4. **JavaScript sites.** The crawler reads HTML only today and warns when a page looks empty.
5. **Fuller content briefs.** Gaps have an outline today; a written brief needs a paid language-model key.
6. **Hosting**, if people outside this computer need access: HTTPS, a real email provider, backups.

## Sources

- Topical maps: [thruuu](https://thruuu.com/topic-cluster-content-strategy/seo-topical-map-tools/), [SEO.ai](https://seo.ai/blog/best-seo-topical-map-tools), [AI Flow Review](https://aiflowreview.com/ai-topical-map-tools/), [Search Atlas](https://searchatlas.com/topical-map-generator/)
- Clustering: [Keyword Insights](https://www.keywordinsights.ai/blog/keyword-clustering-tools/), [Frase](https://www.frase.io/blog/keyword-clustering-tools)
- Internal linking: [HubSpot](https://blog.hubspot.com/marketing/internal-linking-tools), [LinkStorm](https://linkstorm.io/resources/best-internal-linking-tools-for-seo), [SEOTesting](https://seotesting.com/blog/best-internal-linking-tools)
- Data and prices: [DataForSEO Labs pricing](https://dataforseo.com/pricing/dataforseo-labs/dataforseo-google-api), [DataForSEO search results pricing](https://dataforseo.com/apis/serp-api/pricing), [Brave Search API pricing](https://api-dashboard.search.brave.com/documentation/pricing), [free tiers compared](https://www.octoparse.com/blog/free-serp-api), [SE Ranking API](https://seranking.com/api-pricing.html)
- Autocomplete as a keyword source: [DEV Community](https://dev.to/scrapemint/google-autocomplete-is-a-free-keyword-research-api-5f7j)
- Overlapping pages: [Search Engine Journal](https://www.searchenginejournal.com/find-keyword-cannibalization-using-openai-text-embeddings-examples/520274/), [Ahrefs](https://ahrefs.com/seo/glossary/keyword-cannibalization)
- Local model: [all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2)
