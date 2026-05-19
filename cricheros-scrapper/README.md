# CricHeroes scraper

Scrapes a CricHeroes tournament matches page and writes a CSV using the same columns as `match-schedule.csv`.

## Install

```powershell
npm install
npx playwright install chromium
```

## Run

```powershell
npm run scrape -- "https://cricheroes.com/tournament/1361670/slcl-ramadan-league-season-v/matches/past-matches"
```

By default this writes `scraped-match-schedule.csv`.

Optional flags:

```powershell
npm run scrape -- "<url>" --output slcl-past-matches.csv
npm run scrape -- "<url>" --profile .cricheroes-browser-profile
npm run scrape -- "<url>" --browser chrome
```

If CricHeroes shows a browser verification page, run the headed script:

```powershell
npm run scrape:headed -- "<url>"
```

Complete the check in the browser and keep the window open until the match page loads. The scraper uses `.cricheroes-browser-profile` by default, so a completed verification can be reused by later runs.

If CricHeroes keeps rejecting the check, keep the scrape headed:

```powershell
npm run scrape:headed -- "<url>" --verification-timeout-ms 600000
```

If the verification still fails repeatedly, Cloudflare is rejecting the automated browser session. The scraper cannot force that check to pass. Try a fresh browser profile and stay headed:

```powershell
npm run scrape:headed -- "<url>" --profile .cricheroes-browser-profile-fresh --verification-timeout-ms 600000
```

The headed script uses your installed Google Chrome instead of Playwright's bundled Chromium. That usually gives browser verification pages the same cookie and browser behavior they expect. You can also use `--browser chrome` or `--browser msedge` with `npm run scrape`.
