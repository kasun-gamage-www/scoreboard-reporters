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

## Publish to the scoreboard

Add `--publish` to push the scraped matches to the **scoreboard-server Matches
API** after writing the CSV. Each fixture is sent as JSON to
`POST {SCOREBOARD_API_BASE_URL}matches` with an `Authorization: Bearer <token>`
header — the same contract the admin app uses. Nothing is written to the
database directly and no file is uploaded.

Set the API base, then authenticate one of two ways (the API requires an admin
Firebase ID token):

| Variable | Required | Notes |
|----------|----------|-------|
| `SCOREBOARD_API_BASE_URL` | yes | API base, e.g. `http://localhost:8081/api/` (trailing slash optional). |

**Option A — service account (no manual rotation, recommended).** The scraper
mints its own admin token from a service account.

| Variable | Required | Notes |
|----------|----------|-------|
| `FIREBASE_SERVICE_ACCOUNT_PATH` | yes | Path to the Firebase service-account JSON (`FIREBASE_SERVICE_ACCOUNT` inline JSON / `GOOGLE_APPLICATION_CREDENTIALS` also work). |
| `FIREBASE_API_KEY` | yes | Project Web API key (to exchange the custom token for an ID token). |
| `FIREBASE_REPORTER_UID` | no | UID the token is minted for. Defaults to `reporter-service`. |

```powershell
$env:SCOREBOARD_API_BASE_URL="http://localhost:8081/api/"
$env:FIREBASE_SERVICE_ACCOUNT_PATH="C:\secrets\scoreboard-service-account.json"
$env:FIREBASE_API_KEY="<project-web-api-key>"
npm run scrape:publish -- "<url>" --tournament <tournament-slug>
```

**Option B — static token (override).** `SCOREBOARD_API_TOKEN` is an admin
Firebase ID token; it takes precedence when set but expires in ~1 hour.

```powershell
$env:SCOREBOARD_API_BASE_URL="http://localhost:8081/api/"
$env:SCOREBOARD_API_TOKEN="<admin-firebase-id-token>"
npm run scrape:publish -- "<url>" --tournament <tournament-slug>
```

`--tournament <slug>` is optional and sets `tournamentSlug` on every match. Each
row maps to the Match contract: `sport` (defaults to `CRICKET`), `homeTeamName`,
`awayTeamName`, `status` (`SCHEDULED | LIVE | COMPLETED | …`), `matchType`
collapsed to `LEAGUE | KNOCKOUT | FRIENDLY | INDEPENDENT` (or null), `venue`,
`scheduledAt`, and `notes`. The backend generates the `slug`. Re-running creates
new matches (the API does not de-duplicate), so publish a given page once.
