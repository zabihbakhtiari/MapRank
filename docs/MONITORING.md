# SEO Monitoring

Monitoring follows a website after its map is made. Every day it collects new numbers, checks what changed, and turns that into suggestions you can approve and hand out as tasks. It only reads. It never changes a page, a link or a redirect on your website.

It is off for every project until you start it.

## Set it up

### 1. Connect Google

Search Console and Analytics are free and need one connection for all projects. Open **SEO Monitoring > Settings > Connections and defaults**.

**Sign in (good for most people)**

1. In [Google Cloud](https://console.cloud.google.com/apis/credentials), make a project.
2. Turn on the Search Console API, the Analytics Data API and the Analytics Admin API.
3. Create an OAuth client for a web application. Use the redirect address that MapRank shows, normally `http://localhost:3210/api/google/callback`.
4. Paste the client ID and secret into MapRank, then choose **Sign in with Google**.

While your Google app is in "Testing", Google ends the sign-in after 7 days and MapRank asks you to sign in again. Publishing the app, or using a service account, avoids that.

**Service account (never expires)**

1. Create a service account in the same Google project and download its JSON key.
2. Add its email address as a user in Search Console and as a viewer in Analytics.
3. Paste the JSON into MapRank.

MapRank asks for read-only access. The sign-in is stored encrypted and is never sent to the browser.

### 2. Start a project

Choose the project in **Settings > This project**, pick its Search Console and Analytics properties, tick the people on the team and choose **Start monitoring**. Up to 16 months of search history arrives with the first run.

Search Console is usually two to three days behind, so the newest days are always missing. MapRank shows the date each number runs to.

### 3. Optional extras

| Extra | What it adds | What it needs |
|---|---|---|
| Position checks | The exact place of each tracked keyword | A DataForSEO login, a schedule and a monthly limit above $0. Looking at the first 30 results costs about $0.0024 per keyword |
| Speed for real visitors | Loading, reaction and layout measures from Chrome users | A free `GOOGLE_API_KEY` |
| Language model | Longer explanations of a finding | `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` |
| Alerts by email | A daily or weekly summary | The email settings from the README |

Suggestions come from fixed rules applied to the stored data. The language model only explains them. It cannot add a finding, and its text is always marked.

## What runs, and when

Each day after the hour you choose (6:00 unless you change it), one run per project:

| Run | How often |
|---|---|
| Search Console, Analytics, speed | Every day |
| Site check: errors, redirects, broken links, titles, headings, sitemap and page changes | Every week, or daily, monthly or never |
| Position checks | Off until you turn them on |
| Analysis: new suggestions, solved problems and alerts | Every day, and again when late data arrives |
| Reports | Weekly and monthly; daily is optional |

The computer has to be on. If it was off at that hour, the run starts when MapRank does. A run that fails for a passing reason is tried again after 1 minute, 10 minutes and 1 hour. After that you get an alert, and the older numbers stay visible with their date. Every run is listed in **Settings > Runs**.

## Working with it

1. **Improvements** lists what the data suggests, with the evidence, the source, the dates, how sure it is and what to do. Approve it, make a task, add it to an existing task, edit, snooze, dismiss, or mark it as not relevant so it is not suggested again.
2. **Tasks** has a person, a due date, a checklist, notes and files. The person sends finished work for review, and an administrator accepts it or sends it back.
3. After a technical task is accepted, the site is checked again to see if the problem is really gone. For other tasks, clicks before and after are compared.
4. **Content plan** compares the approved map with the live site: which planned pages exist, which are linked, and which Google shows. Approving the plan keeps a copy, so a new analysis cannot quietly change what the team agreed on.
5. **Timeline** keeps every finding and decision. **Reports** can be read in the app or downloaded as PDF.

| Role | Can |
|---|---|
| Viewer | Read everything and export |
| Editor | Also add keywords, start runs, suggest tasks and work on their own tasks |
| Admin and owner | Also decide on suggestions, hand out and accept tasks, and change the settings |

## The health number

It is MapRank's own number, not a score from Google. It starts at 100 and loses points for open technical problems, falling clicks, missing data and overdue tasks. **How health is counted** on the project list shows the exact rules.

## Limits

- Google hides rare searches, so the clicks per search add up to less than the total.
- Search Console gives average positions over many searches. A position check is one look from one place. The two are shown apart and will differ.
- Analytics numbers depend on cookie consent and never match search clicks exactly.
- Key events stay hidden until you confirm in the settings that they are measured properly.
- A cause is only ever named as possible. The data can show that clicks fell, not always why.
- The site check reads plain HTML and stops at the page limit you set (500 unless you change it).
