# MapRank

[![Node.js 24 or newer](https://img.shields.io/badge/Node.js-24%2B-047a4b)](https://nodejs.org)
[![Runs on your computer](https://img.shields.io/badge/runs-on%20your%20computer-047a4b)](#your-data)
[![License: source-available](https://img.shields.io/badge/license-source--available-b45309)](#license)
[![Pull requests welcome](https://img.shields.io/badge/pull%20requests-welcome-047a4b)](CONTRIBUTING.md)

MapRank is a free SEO tool that draws a topical map of any website. It tells you which pages to improve, which pages are really missing, which internal links to add and which pages to combine. It runs on your own computer, and you don't need an API key to start.

![The mind map: the main topic in the middle, colour-coded pillars around it, and the topics under each pillar](docs/images/mind-map.webp)

[What it does](#what-it-does) · [Screenshots](#screenshots) · [Get started](#get-started) · [Advice you can check](#advice-you-can-check) · [Free and paid data](#free-and-paid-data) · [Your data](#your-data) · [Contributing](#contributing) · [License](#license)

## What it does

**Map**

- **Topical map.** Give it a website, or just a topic for a site you haven't built yet. It groups what people search for into pillars and topics, and marks each one as covered, weak or a gap.
- **Map audit.** Checks your map against 33 rules from the topical map guides of [Ahrefs](https://ahrefs.com/blog/seo-topical-map/) and [SensAI](https://sensai.io/brain/semantic-seo/topical-map/), and shows what to work on.
- **A page for every topic.** What to do and why, the facts behind it, the keywords, the page as it is now, live Google results and your notes.

**Work**

- **Action plan.** New pages, improvements, questions, links and overlaps in one list. Approve, edit, move or reject each item.
- **Internal links.** The page, the target, the link text and, where one exists, the sentence to put it in.
- **Pages to combine.** Finds pages that compete for the same search, says which one to keep and lists the steps.
- **On-page improvements.** What to fix on each page, checked against the live version.

**Research**

- **Keywords and competitors.** Choose the place, the number of keywords, the difficulty and the competitors before a run. The price is shown first.
- **Keyword, AI Overview and backlink tools.** Results are matched to your map, so you can see what you already cover.

**Follow-up**

- **SEO monitoring.** Follows a live site with Search Console, Analytics and a regular site check, shows what changed, and turns it into tasks for your team. It includes alerts and PDF reports.
- **Team accounts.** Owner, admin, editor and viewer roles, with an activity log. The lists can be exported to CSV.

## Screenshots

| | |
|---|---|
| ![Home page with a greeting, the local time, open work and charts](docs/images/home.webp) **Home:** what is open on every project, and what was finished | ![Overview of one project with coverage, topics by pillar and the map audit](docs/images/overview.webp) **Overview:** how well the site covers its subject |
| ![A topic page with the advice, seven questions and the facts behind it](docs/images/topic.webp) **Topic:** what to do, and what that is based on | ![Researched keywords with search volumes for a city and a country side by side](docs/images/keywords.webp) **Keywords:** a city and a country are never added together |
| ![Map audit with a score, six areas and a list of rules](docs/images/audit.webp) **Map audit:** 33 rules in six areas | ![Table of internal links to add with link text](docs/images/links.webp) **Internal links:** where to add them and what to write |
| ![Two similar pages with steps to combine them](docs/images/combine.webp) **Combine:** pages chasing the same search | ![Monitoring overview with clicks, positions and the most important suggestions](docs/images/monitoring.webp) **SEO monitoring:** what changed and what to do next |
| ![The same map in 3D](docs/images/3d-map.webp) **3D view:** each pillar is an island. A ball is a topic with a page, an empty hollow is a gap | |

The screenshots use demo data. The website, its search volumes and its competitors are made up.

## Get started

You need [Node.js](https://nodejs.org) 24 or newer.

```bash
git clone https://github.com/zabihbakhtiari/MapRank.git
cd MapRank
npm install
npm run build
npm start
```

Open http://localhost:3210 and create your account. It is stored on your computer only. Then choose **New map** and enter a website or a topic. MapRank reads the site first and fills in the form for you; change what is wrong and start.

The first map takes a little longer, because MapRank downloads a small language model once. It then runs on your processor, with no graphics card needed.

### Update to a newer version

Stop the app, then:

```bash
git pull
npm install
npm run build
npm start
```

Your projects stay where they are. Copy the `apps/api/data` folder first if you want a backup.

### Email (optional)

Invites and password resets are sent by email. With [Docker](https://www.docker.com) installed, this starts a private inbox on your computer:

```bash
docker compose up -d
```

Messages then appear at http://localhost:4326. To send real email instead, fill in the `SMTP_*` values and `MAIL_FROM` in the settings below.

## Advice you can check

Many tools answer every keyword with "write a new page". MapRank looks at your own site first.

- **An existing page comes first.** A new page is only suggested after seven questions, such as "Is there no page about it yet?" and "Do enough people search for it?". If nothing is missing, it says so.
- **Every suggestion shows its facts** and how sure MapRank is: high, medium, low or not enough evidence. Something worked out by comparing meaning is marked as an estimate.
- **Numbers name their source, place and date.** A missing volume is shown as unavailable, never as a guess.
- **Keywords that don't fit are left out with a reason,** and you can put them back.
- **You decide.** MapRank never publishes, deletes or redirects anything on your website.

[docs/RESEARCH.md](docs/RESEARCH.md) explains the research options, how decisions are made and where the limits are.

## SEO monitoring

Open **SEO Monitoring** in the menu, connect Google in its settings, and choose **Start monitoring** for a project. MapRank then collects new numbers every day while your computer is on. It only reads, and nothing on your website is changed.

[docs/MONITORING.md](docs/MONITORING.md) explains the Google connection step by step, what runs when, and what the numbers mean.

## Free and paid data

MapRank is free, and so is everything in the first column. For search volumes and rankings, you can connect your own [DataForSEO](https://dataforseo.com) account. You pay them directly, and MapRank shows an estimated price before each paid run.

| | Free | With DataForSEO |
|---|---|---|
| Topical map, internal links, pages to combine | Yes | Adds search volume, difficulty and current rankings. About $0.09 for 100 keywords, $0.17 for 500 and $0.25 for 1,000 |
| Search volume for one town or city | | About $0.09 for each place |
| Map audit and on-page improvements | Yes | |
| Keyword search | Ideas from autocomplete | Volume, difficulty and cost per click (about $0.04) |
| Competitors | Add the ones you know | Finds who ranks for your keywords (about $0.02) |
| Compare one competitor | Their site against your map | Rankings, traffic and keywords you are missing (about $0.06) |
| Check a topic on Google | | Who ranks now, and whether it needs its own page (about $0.004) |
| SEO monitoring | Search Console, Analytics, site checks, tasks and reports | Exact position of each tracked keyword (about $0.0024 per check, off until you set a limit) |
| Backlinks | Checks that known links are still there | Finds who links to you (about $0.08) |
| AI Overview search | | The answer, its sources and the top 10 (about $0.01) |

Prices are from December 2026 and may change.

## Settings

Copy `apps/api/.env.example` to `apps/api/.env`, fill in what you need and restart.

| Setting | What it is for |
|---|---|
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Paid search data. Leave empty to use free sources only |
| `SMTP_*`, `MAIL_FROM` | Sending real email. Leave empty to use the local inbox |
| `GOOGLE_API_KEY` | Speed for real visitors, in monitoring. The key is free |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Longer explanations of monitoring results from a language model of your choice |
| `APP_SECRET` | Locks the saved Google sign-in. MapRank makes its own key when this is empty |

## Your data

Your projects, accounts and notes are saved in `apps/api/data`. To back them up, stop the app and copy that folder. MapRank itself collects nothing about you. Next.js, which it is built with, sends anonymous usage statistics from its build tools; `npx next telemetry disable` turns that off.

MapRank does go online to do its work: it reads the websites you enter and the home pages of competitors, sends search phrases to Google, Bing and DuckDuckGo autocomplete, and contacts DataForSEO, Google or a language model only if you connect them. With a language model, the monitoring results it should explain are sent to that service.

## Good to know

- It is made to run on your own computer. Before putting it on a public server, add HTTPS and a real email provider.
- The crawler follows robots.txt and reads plain HTML. Sites that build their pages with JavaScript may look empty, and MapRank warns you when that happens.
- Crawls can be set to 5,000 pages, but the largest site tested so far has about 150.
- You can ask for up to 20,000 keywords and 400 competitors. You get what really exists, which is often less, and MapRank says so.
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
- `apps/api`: the server and crawler (Node.js, Fastify, SQLite), with the analysis in `src/engine` and the monitoring in `src/monitor`
- [docs/PLAN.md](docs/PLAN.md): how the analysis works, and the roadmap

## Contributing

Bug reports, ideas and pull requests are welcome. Fork the repository on GitHub, make your change and open a pull request; the owner decides what is merged. [CONTRIBUTING.md](CONTRIBUTING.md) has the steps and the checks to run.

## License

Copyright © 2026 Zabih Bakhtiari. MapRank is free to use, and its code is open to read, but it is **not open source**. The [MapRank License](LICENSE) applies. In short:

| You may | You may not, without written permission |
|---|---|
| Download it and run it for free, also for paid client work | Upload or publish it anywhere else, such as in your own GitHub repository |
| Change your own copy for your own use | Present it as your own work, or offer it under another name |
| Fork it on GitHub to send a pull request | Sell it, pass it on, or offer it as a hosted service |
| Keep and sell the maps and reports you make with it | Remove the license or the copyright notice |

The table is a summary, and the license text is what counts. Some earlier versions were published under the MIT License, and copies of those stay under it. To ask for permission, [open an issue](https://github.com/zabihbakhtiari/MapRank/issues).

Libraries and fonts used by MapRank have their own licenses. Typeface: [Libre Franklin](https://github.com/impallari/Libre-Franklin) (SIL Open Font License). Icons: [Lucide](https://lucide.dev) (ISC). Language model: [all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) (Apache 2.0). Data: DataForSEO, Google.

MapRank is an independent project and is not connected with Google, DataForSEO, Ahrefs or SensAI.
