export const DEFAULT_LOOKBACK_HOURS = 24;
export const DEFAULT_LOOKBACK_DAYS = 3;
export const DEFAULT_LOOKBACK_WEEKS = 1;

const SPORTS_TERMS = [
  'sport',
  'football',
  'soccer',
  'cricket',
  'tennis',
  'golf',
  'racing',
  'formula',
  'f1',
  'basketball',
  'athletics',
  'rugby',
  'mma',
  'ufc',
  'boxing',
  'padel',
  'horse',
  'league',
  'tournament',
  'match',
  'championship',
  'club'
];

const UAE_TERMS = [
  'uae',
  'united arab emirates',
  'dubai',
  'abu dhabi',
  'sharjah',
  'ajman',
  'ras al khaimah',
  'fujairah',
  'umm al quwain',
  'emirates',
  'emirati'
];

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const LOOKBACK_UNITS = new Map([
  ['h', HOUR_MS],
  ['hr', HOUR_MS],
  ['hrs', HOUR_MS],
  ['hour', HOUR_MS],
  ['hours', HOUR_MS],
  ['d', DAY_MS],
  ['day', DAY_MS],
  ['days', DAY_MS],
  ['w', WEEK_MS],
  ['week', WEEK_MS],
  ['weeks', WEEK_MS]
]);

export const DEFAULT_FEEDS = buildDefaultFeeds(DEFAULT_LOOKBACK_HOURS * HOUR_MS);

export function getFeeds(value = process.env.NEWS_FEEDS, { lookbackMs } = {}) {
  const configured = value?.split(',')
    .map((feed) => feed.trim())
    .filter(Boolean);

  return configured?.length ? configured : buildDefaultFeeds(lookbackMs);
}

export function parseLookback(value = process.env.NEWS_LOOKBACK) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return createLookback(DEFAULT_LOOKBACK_HOURS * HOUR_MS, `${DEFAULT_LOOKBACK_HOURS} hours`);
  }

  const text = String(value).trim().toLowerCase();
  const match = text.match(/^(?:(\d+(?:\.\d+)?)\s*)?([a-z]+)?$/);
  const unit = match?.[2] || 'hours';
  const amount = match?.[1] === undefined ? defaultAmountForUnit(unit) : Number(match[1]);
  const unitMs = LOOKBACK_UNITS.get(match?.[2] || 'hours');

  if (!match || !Number.isFinite(amount) || amount <= 0 || !unitMs) {
    throw new Error('Scrape time must be a positive number of hours, days, or weeks.');
  }

  return createLookback(amount * unitMs, formatLookbackLabel(amount, unit));
}

export async function scrapeNews({
  feeds,
  lookback = process.env.NEWS_LOOKBACK,
  now = new Date()
} = {}) {
  const lookbackDuration = parseLookback(lookback);
  const feedsToCheck = feeds || getFeeds(process.env.NEWS_FEEDS, { lookbackMs: lookbackDuration.ms });
  const since = new Date(now.getTime() - lookbackDuration.ms);
  const feedResults = await Promise.allSettled(feedsToCheck.map(fetchFeed));
  const failedFeeds = [];
  const items = feedResults.flatMap((result, index) => {
    if (result.status === 'fulfilled') {
      return result.value;
    }

    failedFeeds.push({ url: feedsToCheck[index], error: result.reason.message });
    return [];
  });

  const stories = uniqueByLink(items)
    .filter((item) => isRecent(item.pubDate, since))
    .filter(isUaeSportsStory)
    .sort((a, b) => b.pubDate - a.pubDate)
    .map((story) => ({
      ...story,
      pubDate: story.pubDate.toISOString()
    }));

  return {
    since: since.toISOString(),
    lookback: lookbackDuration,
    feeds: feedsToCheck,
    failedFeeds,
    stories
  };
}

function buildDefaultFeeds(lookbackMs = DEFAULT_LOOKBACK_HOURS * HOUR_MS) {
  const when = googleNewsWhen(lookbackMs);
  const searchPrefix = '(UAE OR "United Arab Emirates" OR Dubai OR "Abu Dhabi")';

  return [
    googleNewsRssUrl(`${searchPrefix} sports when:${when}`),
    googleNewsRssUrl(`${searchPrefix} football OR cricket OR racing when:${when}`)
  ];
}

function googleNewsRssUrl(query) {
  const params = new URLSearchParams({
    q: query,
    hl: 'en-AE',
    gl: 'AE',
    ceid: 'AE:en'
  });

  return `https://news.google.com/rss/search?${params}`;
}

function googleNewsWhen(lookbackMs) {
  if (lookbackMs < DAY_MS) {
    return `${Math.ceil(lookbackMs / HOUR_MS)}h`;
  }

  return `${Math.ceil(lookbackMs / DAY_MS)}d`;
}

function createLookback(ms, label = formatLookback(ms)) {
  return {
    ms,
    label
  };
}

function formatLookbackLabel(amount, unit) {
  const unitName = unit.toLowerCase();
  let normalizedUnit = unitName;

  if (['h', 'hr', 'hrs'].includes(unitName)) {
    normalizedUnit = 'hour';
  } else if (unitName === 'd') {
    normalizedUnit = 'day';
  } else if (unitName === 'w') {
    normalizedUnit = 'week';
  }

  normalizedUnit = normalizedUnit.replace(/s$/, '');
  return `${formatAmount(amount)} ${amount === 1 ? normalizedUnit : `${normalizedUnit}s`}`;
}

function defaultAmountForUnit(unit) {
  const unitName = unit.toLowerCase();

  if (['d', 'day', 'days'].includes(unitName)) {
    return DEFAULT_LOOKBACK_DAYS;
  }

  if (['w', 'week', 'weeks'].includes(unitName)) {
    return DEFAULT_LOOKBACK_WEEKS;
  }

  return DEFAULT_LOOKBACK_HOURS;
}

function formatLookback(ms) {
  if (ms % WEEK_MS === 0) {
    const weeks = ms / WEEK_MS;
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
  }

  if (ms % DAY_MS === 0) {
    const days = ms / DAY_MS;
    return `${days} ${days === 1 ? 'day' : 'days'}`;
  }

  const hours = ms / HOUR_MS;
  return `${formatAmount(hours)} ${hours === 1 ? 'hour' : 'hours'}`;
}

function formatAmount(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

async function fetchFeed(feedUrl) {
  const response = await fetch(feedUrl, {
    headers: {
      'User-Agent': 'uae-sports-news-scraper/1.0'
    }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const xml = await response.text();
  return parseRss(xml);
}

function parseRss(xml) {
  return getTagBlocks(xml, 'item').map((itemXml) => ({
    title: cleanText(readTag(itemXml, 'title')),
    link: cleanText(readTag(itemXml, 'link')),
    description: cleanDescription(readTag(itemXml, 'description')),
    pubDate: parseDate(readTag(itemXml, 'pubDate')),
    source: cleanText(readTag(itemXml, 'source'))
  }));
}

function getTagBlocks(xml, tagName) {
  const regex = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'gi');
  return [...xml.matchAll(regex)].map((match) => match[1]);
}

function readTag(xml, tagName) {
  const match = xml.match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
  return match?.[1] ?? '';
}

function parseDate(value) {
  const date = new Date(cleanText(value));
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function uniqueByLink(items) {
  const seen = new Set();

  return items.filter((item) => {
    const key = item.link || item.title;
    if (!key || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function isRecent(date, since) {
  return date instanceof Date && date >= since;
}

function isUaeSportsStory(item) {
  const haystack = `${item.title} ${item.description}`.toLowerCase();
  return includesAny(haystack, UAE_TERMS) && includesAny(haystack, SPORTS_TERMS);
}

function includesAny(value, terms) {
  return terms.some((term) => value.includes(term));
}

function cleanDescription(value) {
  return cleanText(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(value) {
  return decodeXml(value)
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeXml(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&#39;', "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}
