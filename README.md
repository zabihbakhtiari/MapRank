# MapRank

Topical maps, internal links and pages to combine, for any website. Runs on your own computer.

- **Mind map** of every topic: open and close each branch, click a topic to see its page, what to improve and your notes. The same map is there in **3D** too.
- **Improve:** on-page fixes with ready text to copy, checked against the live page.
- **Tools:** keyword search, AI Overview search, competitor audit and backlink check.

## Start

You need Node 24 or newer, and Docker Desktop for the local email inbox.

```bash
npm install
docker compose up -d     # local email inbox
npm run build
npm start
```

| | |
|---|---|
| App | http://localhost:3210 |
| Email inbox | http://localhost:4326 |

The first visit asks you to create the owner account. After that, invite people from the People page.

`npm run dev` starts both servers with live reload, for working on the code. Ctrl+C stops both.

## Settings

Copy `apps/api/.env.example` to `apps/api/.env`.

- **DataForSEO** adds search volume, difficulty and current rankings. Leave it empty to use free sources only: the map, improvements, keyword ideas, page comparison and link checks still work. Paid searches show their price on the button.
- **SMTP_\*** and **MAIL_FROM** send real email. Left empty, all email goes to the local inbox and nobody outside receives it.

Restart after changing them.

## Data

Everything is in `apps/api/data/maprank.db`. To back it up, stop the app and copy the `apps/api/data` folder.

Forgot the owner password? Use "Forgot password?" on the sign-in page and open the email in the local inbox.

## Checks

```bash
npm test             # sign-in, roles, email and logs, on a throwaway database
npm run typecheck
npm run lint
```

## Layout

- `apps/web`: the interface (Next.js)
- `apps/api`: the server, crawler and analysis (Node.js); the analysis is in `src/engine`
- `docs/PLAN.md`: market research, data sources, method and roadmap
