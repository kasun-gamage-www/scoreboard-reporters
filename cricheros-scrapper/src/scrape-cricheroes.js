import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { publishMatches } from './scoreboard-matches.js';

const CSV_HEADERS = [
  'homeTeamName',
  'awayTeamName',
  'sport',
  'matchType',
  'scheduledAt',
  'venue',
  'status',
  'notes',
];

const DATE_RE = /\b(\d{1,2})[-/ ]([A-Za-z]{3,9}|\d{1,2})[-/ ](\d{2,4})\b/;
const TIME_RE = /\b(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i;
const STATUS_RE = /\b(PAST|COMPLETED|UPCOMING|LIVE|SCHEDULED)\b/i;
const RESULT_RE = /\b(won by|abandoned|tie|draw|no result|cancelled|walkover)\b/i;

const MONTHS = new Map([
  ['jan', '01'],
  ['january', '01'],
  ['feb', '02'],
  ['february', '02'],
  ['mar', '03'],
  ['march', '03'],
  ['apr', '04'],
  ['april', '04'],
  ['may', '05'],
  ['jun', '06'],
  ['june', '06'],
  ['jul', '07'],
  ['july', '07'],
  ['aug', '08'],
  ['august', '08'],
  ['sep', '09'],
  ['sept', '09'],
  ['september', '09'],
  ['oct', '10'],
  ['october', '10'],
  ['nov', '11'],
  ['november', '11'],
  ['dec', '12'],
  ['december', '12'],
]);

function parseArgs(argv) {
  const defaultVerificationTimeoutMs = 180_000;
  const args = {
    url: null,
    output: 'scraped-match-schedule.csv',
    headed: false,
    profile: '.cricheroes-browser-profile',
    browser: 'chromium',
    verificationTimeoutMs: defaultVerificationTimeoutMs,
    publish: false,
    tournamentSlug: null,
  };
  let outputProvided = false;
  let profileProvided = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--output' || arg === '-o') {
      args.output = argv[++i];
      outputProvided = true;
    } else if (arg === '--headed') {
      args.headed = true;
    } else if (arg === '--profile') {
      args.profile = argv[++i];
      profileProvided = true;
    } else if (arg === '--browser') {
      args.browser = argv[++i];
    } else if (arg === '--verification-timeout-ms') {
      args.verificationTimeoutMs = Number(argv[++i]);
    } else if (arg === '--publish') {
      args.publish = true;
    } else if (arg === '--tournament' || arg === '--tournament-slug') {
      args.tournamentSlug = argv[++i];
    } else if (!args.url) {
      args.url = arg;
    } else if (['chromium', 'chrome', 'msedge'].includes(arg) && args.browser === 'chromium') {
      args.browser = arg;
    } else if (/^\d+$/.test(arg) && args.verificationTimeoutMs === defaultVerificationTimeoutMs) {
      args.verificationTimeoutMs = Number(arg);
    } else if (/\.csv$/i.test(arg) && !outputProvided) {
      args.output = arg;
      outputProvided = true;
    } else if ((arg.startsWith('.') || /[\\/]/.test(arg)) && !profileProvided) {
      args.profile = arg;
      profileProvided = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!args.url) {
    throw new Error(
      'Usage: npm run scrape -- <cricheroes-url> [--output file.csv] [--profile dir] [--browser chromium|chrome|msedge] [--publish] [--tournament <slug>]\n' +
        'For browser verification, run: npm run scrape:headed -- <cricheroes-url> [--output file.csv] [--profile dir] [--verification-timeout-ms 600000]\n' +
        '--publish posts the scraped matches to the scoreboard Matches API (set SCOREBOARD_API_BASE_URL and SCOREBOARD_API_TOKEN).',
    );
  }

  if (!['chromium', 'chrome', 'msedge'].includes(args.browser)) {
    throw new Error('--browser must be one of: chromium, chrome, msedge');
  }

  if (!Number.isFinite(args.verificationTimeoutMs) || args.verificationTimeoutMs < 30_000) {
    throw new Error('--verification-timeout-ms must be at least 30000');
  }

  return args;
}

function normalizeWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function stripScore(value) {
  return normalizeWhitespace(value).replace(/\s*\([^)]*\)\s*$/g, '').trim();
}

function normalizeDate(dateText, timeText = '') {
  const match = dateText.match(DATE_RE);
  if (!match) return '';

  let [, day, month, year] = match;
  day = day.padStart(2, '0');

  if (/^\d+$/.test(month)) {
    month = month.padStart(2, '0');
  } else {
    month = MONTHS.get(month.toLowerCase()) ?? '';
  }

  if (!month) return '';
  if (year.length === 2) year = `20${year}`;

  const time = normalizeTime(timeText);
  return `${year}-${month}-${day}${time ? ` ${time}` : ''}`;
}

function normalizeTime(value) {
  const match = value.match(TIME_RE);
  if (!match) return '';

  const raw = match[1].toUpperCase().replace(/\s+/g, '');
  const timeMatch = raw.match(/^(\d{1,2}):(\d{2})(AM|PM)?$/);
  if (!timeMatch) return '';

  let [, hour, minute, suffix] = timeMatch;
  let hourNumber = Number(hour);
  if (suffix === 'PM' && hourNumber < 12) hourNumber += 12;
  if (suffix === 'AM' && hourNumber === 12) hourNumber = 0;

  return `${String(hourNumber).padStart(2, '0')}:${minute}`;
}

function normalizeStatus(text, url) {
  const statusMatch = text.match(STATUS_RE);
  if (statusMatch) {
    const status = statusMatch[1].toUpperCase();
    if (status === 'PAST' || status === 'COMPLETED') return 'COMPLETED';
    return status;
  }

  if (url.includes('/past-matches') || RESULT_RE.test(text)) return 'COMPLETED';
  if (url.includes('/upcoming-matches')) return 'SCHEDULED';
  if (url.includes('/live-matches')) return 'LIVE';
  return 'SCHEDULED';
}

function findMatchType(lines, text) {
  const knownTypes = [
    'Final',
    'Semi Final',
    'Semi-Final',
    'Quarter Final',
    'Quarter-Final',
    'League Matches',
    'League Match',
    'Knockout',
    'Super Three',
    'Group Match',
  ];

  const found = knownTypes.find((type) => new RegExp(`\\b${type}\\b`, 'i').test(text));
  if (found) return found.toUpperCase().replace(/[- ]+/g, '_').replace(/_MATCHES?$/, '');

  const detailLine = lines.find((line) => DATE_RE.test(line) && line.includes(','));
  const tail = detailLine?.split(',').at(-1);
  return tail ? normalizeWhitespace(tail).toUpperCase().replace(/[- ]+/g, '_') : 'LEAGUE';
}

function findVenue(lines, tournamentName) {
  const detailLine = lines.find((line) => DATE_RE.test(line) && line.includes(','));
  if (!detailLine) return '';

  const beforeDate = detailLine.split(DATE_RE)[0];
  return normalizeWhitespace(beforeDate.replace(tournamentName, '').replace(/,$/, ''));
}

function findTeams(lines) {
  const blocked = /^(PAST|COMPLETED|UPCOMING|LIVE|SCHEDULED)$/i;
  const candidates = lines
    .map(stripScore)
    .filter(Boolean)
    .filter((line) => !blocked.test(line))
    .filter((line) => !DATE_RE.test(line))
    .filter((line) => !RESULT_RE.test(line))
    .filter((line) => !/\b(Ov\.|Overs?|League|Final|Match)\b/i.test(line));

  if (candidates.length >= 2) {
    return candidates.slice(-2);
  }

  return ['', ''];
}

function findNotes(lines) {
  return lines.find((line) => RESULT_RE.test(line)) ?? '';
}

function parseMatchBlock(block, sourceUrl, tournamentName) {
  const lines = block
    .split('\n')
    .map(normalizeWhitespace)
    .filter(Boolean);
  const text = normalizeWhitespace(block);
  const dateLine = lines.find((line) => DATE_RE.test(line)) ?? text;
  const [homeTeamName, awayTeamName] = findTeams(lines);

  return {
    homeTeamName,
    awayTeamName,
    sport: 'CRICKET',
    matchType: findMatchType(lines, text),
    scheduledAt: normalizeDate(dateLine, text),
    venue: findVenue(lines, tournamentName),
    status: normalizeStatus(text, sourceUrl),
    notes: findNotes(lines),
  };
}

function isUsableRow(row) {
  return row.homeTeamName && row.awayTeamName && row.scheduledAt;
}

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeCsv(filePath, rows) {
  const content = [
    CSV_HEADERS.join(','),
    ...rows.map((row) => CSV_HEADERS.map((header) => csvEscape(row[header])).join(',')),
  ].join('\n');

  fs.writeFileSync(filePath, `${content}\n`, 'utf8');
}

async function collectMatchBlocks(page) {
  return page.evaluate(() => {
    const visible = (element) => {
      const style = window.getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    };

    const interesting = /\b(PAST|COMPLETED|UPCOMING|LIVE|SCHEDULED|won by|abandoned|League Matches|Final|Super Three)\b/i;
    const nodes = [...document.querySelectorAll('a, article, li, section, div')]
      .filter(visible)
      .map((element) => ({
        text: element.innerText?.trim() ?? '',
        link: element.href ?? '',
      }))
      .filter((item) => item.text.length >= 35 && item.text.length <= 1200)
      .filter((item) => interesting.test(item.text))
      .sort((a, b) => a.text.length - b.text.length);

    const unique = [];
    for (const item of nodes) {
      const compact = item.text.replace(/\s+/g, ' ').trim();
      if (unique.some((existing) => existing.compact === compact)) continue;
      if (unique.some((existing) => existing.compact.includes(compact))) continue;
      unique.push({ ...item, compact });
    }

    return unique.map((item) => item.text);
  });
}

async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;
      const distance = 600;
      const timer = setInterval(() => {
        window.scrollBy(0, distance);
        totalHeight += distance;
        if (totalHeight >= document.body.scrollHeight) {
          clearInterval(timer);
          resolve();
        }
      }, 200);
    });
  });
}

async function pageNeedsVerification(page) {
  const title = await page.title();
  const bodyText = await page.locator('body').innerText({ timeout: 10_000 }).catch(() => '');
  return /just a moment|enable javascript and cookies|verify you are human|checking if the site connection is secure|cloudflare|cf-browser-verification/i.test(`${title}\n${bodyText}`);
}

async function assertPageIsScrapable(page) {
  if (await pageNeedsVerification(page)) {
    throw new Error(
      'CricHeroes is still showing Cloudflare browser verification. Cloudflare is rejecting this automated browser session; keep the scrape headed, try a fresh --profile directory, or use an official/exported CricHeroes source if available.',
    );
  }
}

async function waitForVerificationIfNeeded(page, headed, verificationTimeoutMs) {
  if (!(await pageNeedsVerification(page))) return;

  if (!headed) {
    throw new Error(
      'CricHeroes showed a browser verification page. Run npm run scrape:headed -- <cricheroes-url> --browser chrome, complete the check, then run the scrape command again. If headless is still blocked, keep using the headed command.',
    );
  }

  console.log(`CricHeroes verification is open in the browser. Complete it there; this script will wait up to ${Math.round(verificationTimeoutMs / 1000)} seconds.`);
  const deadline = Date.now() + verificationTimeoutMs;

  while (Date.now() < deadline) {
    if (page.isClosed()) {
      throw new Error('The browser was closed before CricHeroes verification finished. Re-run npm run scrape:headed -- <cricheroes-url> --browser chrome and keep the browser open until the match page loads.');
    }
    await page.waitForTimeout(3_000).catch(() => {
      throw new Error('The browser was closed before CricHeroes verification finished. Re-run npm run scrape:headed -- <cricheroes-url> --browser chrome and keep the browser open until the match page loads.');
    });
    if (!(await pageNeedsVerification(page))) return;
  }

  throw new Error('CricHeroes verification did not finish before the timeout. Run the same --headed command again after completing it, or increase --verification-timeout-ms.');
}

async function scrape({ url, output, headed, profile, browser, verificationTimeoutMs, publish, tournamentSlug }) {
  const launchOptions = {
    headless: !headed,
    viewport: { width: 1366, height: 900 },
    locale: 'en-US',
    timezoneId: 'America/New_York',
  };

  if (browser !== 'chromium') {
    launchOptions.channel = browser;
  }

  const context = await chromium.launchPersistentContext(path.resolve(process.cwd(), profile), launchOptions);
  const page = context.pages()[0] ?? (await context.newPage());

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(3_000);
    await waitForVerificationIfNeeded(page, headed, verificationTimeoutMs);
    await assertPageIsScrapable(page);

    await autoScroll(page);
    await page.waitForTimeout(1_000);
    await assertPageIsScrapable(page);

    const tournamentName = normalizeWhitespace(
      (await page.locator('h1').first().innerText({ timeout: 2_000 }).catch(() => '')) ||
        (await page.title()).split('|')[0],
    );
    const blocks = await collectMatchBlocks(page);
    const rows = blocks
      .map((block) => parseMatchBlock(block, url, tournamentName))
      .filter(isUsableRow);

    if (!rows.length) {
      throw new Error('No match rows were found. The page layout may have changed, or the match list may not be visible.');
    }

    const outputPath = path.resolve(process.cwd(), output);
    writeCsv(outputPath, rows);
    console.log(`Wrote ${rows.length} matches to ${outputPath}`);

    if (publish) {
      const result = await publishMatches(rows, { tournamentSlug });
      console.log(`Published ${result.imported}/${rows.length} matches to the scoreboard API (${result.skipped} skipped).`);
      for (const error of result.errors) {
        console.warn(`  - ${error.match}: ${error.reason}`);
      }
    }
  } finally {
    await context.close();
  }
}

scrape(parseArgs(process.argv.slice(2))).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
