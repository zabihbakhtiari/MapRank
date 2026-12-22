# Contributing to MapRank

Ideas, bug reports and pull requests are welcome. This page explains how to send them.

## What the license means for you

MapRank is source-available, not open source. You can fork it on GitHub to send a pull request. You cannot publish it as your own project, copy it into a new repository, or pass it on. The full text is in [LICENSE](LICENSE).

When you send a contribution, you keep the copyright in it and give the owner of MapRank the right to use, change and relicense it as part of the project. If you can't agree to that, please open an issue with your idea instead.

## Report a bug or suggest something

[Open an issue](https://github.com/zabihbakhtiari/MapRank/issues). For a bug, please include:

- what you did, step by step
- what you expected and what happened instead
- your operating system and the output of `node --version`
- the error text from the terminal, if there is one

Remove passwords, API keys and the names of client websites first.

**Security problem?** Please don't put the details in a public issue. Open one that only says you found a security problem, and you will be told where to send the rest.

## Send a pull request

1. For anything bigger than a small fix, open an issue first, so nobody does work that doesn't fit.
2. Fork the repository on GitHub and make a branch in your fork.
3. Make your change. One subject per pull request is easiest to review.
4. Run the checks:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```

5. Open the pull request, and say what changes for the person using MapRank. Add a screenshot when something looks different.

The owner decides what is merged. Only the owner can push to this repository.

## Set up the project

You need Node.js 24 or newer.

```bash
npm install
npm run dev
```

The interface runs on http://localhost:3210 and the server on port 4317. Both reload when you save a file.

- The tests need no accounts and buy nothing. They use stand-ins for Google and DataForSEO.
- Data is saved in `apps/api/data`. That folder and `.env` are ignored by git. Please keep it that way.
- [docs/PLAN.md](docs/PLAN.md) explains how the analysis works.

## Rules the code follows

- A number is only shown with its source, place and date. When it is missing, the screen says so. Nothing is estimated in silence.
- An existing page is improved before a new one is suggested.
- MapRank never changes, deletes or redirects anything on a website. A person decides.
- Anything that costs money shows its price first.
