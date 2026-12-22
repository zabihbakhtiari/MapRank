# MapRank

MapRank is a free SEO tool that draws a topical map of any website and tells you which pages to write, which internal links to add and which pages to combine. It runs on your own computer, and you don't need an API key to start.

![The mind map: the main topic in the middle, colour-coded pillars around it, and the topics under each pillar](docs/images/mind-map.webp)

## What it does

- **Topical map.** Give it a website, or just a topic for a site you haven't built yet. It groups what people search for into pillars and topics, and marks each one as covered, weak or a gap.
- **Internal links.** A list of links to add, with the page, the target and the anchor text.
- **Pages to combine.** Finds pages that compete for the same search, says which one to keep and lists the steps.
- **On-page improvements.** What to fix on each page, checked against the live version.
- **Keyword, AI Overview, competitor and backlink tools.** Results are matched to your map, so you can see what you already cover.
- **Working lists.** Notes on any topic, done and dismissed items, bulk actions and CSV export.
- **Team accounts.** Owner, admin, editor and viewer roles, with an activity log.

## Screenshots

| | |
|---|---|
| ![Overview page with coverage, counts and charts](docs/images/overview.webp) **Overview:** coverage and the work left to do | ![A topic open beside the map with its page details](docs/images/topic.webp) **Topic details:** click any card on the map |
| ![Table of internal links to add with anchor text](docs/images/links.webp) **Internal links:** where to add them and what to write | ![Two similar pages with steps to merge them](docs/images/combine.webp) **Combine:** pages chasing the same search |
| ![The same map in 3D](docs/images/3d-map.webp) **3D view:** each pillar is an island. A ball is a topic with a page, an empty hollow is a gap | |

The screenshots use demo data.

## Get started

You need [Node.js](https://nodejs.org) 24 or newer.

```bash
git clone https://github.com/zabihbakhtiari/MapRank.git
cd MapRank
npm install
npm run build
npm start
```

Open http://localhost:3210 and create your account. It is stored on your computer only. Then choose **New map** and enter a website or a topic.

The first map takes a little longer, because MapRank downloads a small language model once. It then runs on your processor, with no graphics card needed.

### Email (optional)

Invites and password resets are sent by email. With [Docker](https://www.docker.com) installed, this starts a private inbox on your computer:

```bash
docker compose up -d
```

Messages then appear at http://localhost:4326. To send real email instead, fill in the `SMTP_*` values and `MAIL_FROM` in the settings below.

## Free and paid data

MapRank is free, and so is everything in the first column. For search volumes and rankings, you can connect your own [DataForSEO](https://dataforseo.com) account. You pay them directly, and MapRank shows an estimated price before each paid run.

| | Free | With DataForSEO |
|---|---|---|
| Topical map, internal links, pages to combine | Yes | Adds search volume, difficulty and current rankings (about $0.07 to $0.56 per map) |
| On-page improvements | Yes | |
| Keyword search | Ideas from autocomplete | Volume, difficulty and cost per click (about $0.04) |
| Competitors | Compares their site with your map | Rankings, traffic and keywords you are missing (about $0.06) |
| Backlinks | Checks that known links are still there | Finds who links to you (about $0.08) |
| AI Overview search | | The answer, its sources and the top 10 (about $0.01) |

Prices are from December 2026 and may change.

## Settings

Copy `apps/api/.env.example` to `apps/api/.env`, fill in what you need and restart.

| Setting | What it is for |
|---|---|
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Paid search data. Leave empty to use free sources only |
| `SMTP_*`, `MAIL_FROM` | Sending real email. Leave empty to use the local inbox |

## Your data

Your projects, accounts and notes are saved in `apps/api/data`. To back them up, stop the app and copy that folder. MapRank itself collects nothing about you. Next.js, which it is built with, sends anonymous usage statistics from its build tools; `npx next telemetry disable` turns that off.

MapRank does go online to do its work: it reads the websites you enter, sends search phrases to Google, Bing and DuckDuckGo autocomplete, and contacts DataForSEO if you connect it.

## Good to know

- It is made to run on your own computer. Before putting it on a public server, add HTTPS and a real email provider.
- The crawler reads plain HTML. Sites that build their pages with JavaScript may look empty, and MapRank warns you when that happens.
- Crawls can be set to 5,000 pages, but the largest site tested so far has about 150.
- Autocomplete sources are unofficial and may sometimes limit requests.
- It has been tested on Windows. macOS and Linux should work but have not been tried yet.
- Suggestions are a starting point. Check them before you redirect or merge pages.

## For developers

```bash
npm run dev          # both servers, with live reload
npm test
npm run typecheck
npm run lint
```

- `apps/web`: the interface (Next.js, React, Tailwind, three.js)
- `apps/api`: the server and crawler (Node.js, Fastify, SQLite), with the analysis in `src/engine`
- [docs/PLAN.md](docs/PLAN.md): how the analysis works, and the roadmap

Bug reports, ideas and pull requests are welcome. For a bug, please include the steps and what you expected to happen.

## License

[MIT](LICENSE). Free to use, change and share, including for commercial work.
