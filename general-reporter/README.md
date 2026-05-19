# UAE Sports News Scraper

Small Node.js command-line scraper that logs recent web news related to sports in the UAE.

## Requirements

- Node.js 18 or newer

## Run

```powershell
npm run scrape
```

By default, the app checks Google News RSS search feeds for UAE sports-related stories and filters results to the last 24 hours.

Customize the scraping time with hours, days, or weeks:

```powershell
npm run scrape -- "3 days"
npm run scrape -- "1 week"
```

Bare numbers are treated as hours. Unit-only values use these defaults: `hours` is 24 hours, `days` is 3 days, and `weeks` is 1 week. You can also set `NEWS_LOOKBACK`, for example `24 hours`, `days`, or `1 week`, or pass `--lookback` when running `node src/index.js` directly.

If PowerShell blocks `npm`, run the same scripts with `npm.cmd`, for example `npm.cmd run scrape`.

## Web Interface

```powershell
npm run web
```

Open the URL printed in the terminal to view the simple browser interface. The server starts at `PORT` or `3000` and automatically tries the next port if that one is already in use. The scraping time selector defaults to 24 hours.

Set `PUBLISH_URL` before starting the web server to enable the Publish button. The app sends a JSON `POST` with `fileName`, `title`, `content`, `sport`, `tags`, and `publishAt`.

```powershell
$env:PUBLISH_URL="https://example.com/api/articles"
npm run web
```

## Configure Feeds

Pass a comma-separated `NEWS_FEEDS` environment variable to use different RSS feeds:

```powershell
$env:NEWS_FEEDS="https://example.com/feed.xml,https://example.com/sports-rss.xml"
npm run scrape
```
