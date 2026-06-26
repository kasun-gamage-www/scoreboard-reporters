// Server-side client for the scoreboard-server Articles API. The reporter never
// writes to the database or to S3 directly — it publishes through the same REST
// endpoint the admin app uses (POST {API_BASE}articles), authenticated with an
// admin Firebase ID token. The token lives in this Node process, so it is never
// exposed to the browser. Mirrors the admin's ArticleService + auth interceptor
// (Authorization: Bearer <token>).

import { getAdminIdToken, hasServiceAccountConfig } from './firebase-token.js';

// Article `sport` enum — see scoreboard-server article.model.js / ARTICLES_API.md.
const SPORT_ENUM = [
  'CRICKET', 'RUGBY', 'SOCCER', 'BADMINTON', 'BOWLING',
  'MOTOR_SPORTS', 'BASKETBALL', 'NETBALL', 'VOLLEYBALL', 'CYCLING', 'GOLF'
];
const CATEGORY_ENUM = ['NEWS', 'MATCH_REPORT', 'FEATURE', 'INTERVIEW', 'OPINION'];
const STATUS_ENUM = ['PUBLISHED', 'DRAFT', 'ARCHIVED'];

// Tolerant aliases so common publish-form labels still resolve to a valid enum
// value (the form already sends canonical values; this is a safety net).
const SPORT_ALIASES = new Map([
  ['FOOTBALL', 'SOCCER'],
  ['MOTORSPORT', 'MOTOR_SPORTS'],
  ['MOTORSPORTS', 'MOTOR_SPORTS']
]);

export function getApiBaseUrl() {
  const baseUrl = normalizeBaseUrl(process.env.SCOREBOARD_API_BASE_URL || deriveBaseFromPublishUrl(process.env.PUBLISH_URL));

  if (!baseUrl) {
    throw new Error('Set SCOREBOARD_API_BASE_URL (e.g. http://localhost:8081/api/) before publishing.');
  }

  return baseUrl;
}

// Resolves the Bearer token. A static SCOREBOARD_API_TOKEN wins when set
// (explicit override); otherwise a service account mints/refreshes one
// automatically. Errors clearly when neither is configured.
export async function resolveAuthToken() {
  const staticToken = String(process.env.SCOREBOARD_API_TOKEN || '').trim();
  if (staticToken) {
    return staticToken;
  }

  if (hasServiceAccountConfig()) {
    return getAdminIdToken();
  }

  throw new Error('Set SCOREBOARD_API_TOKEN (an admin Firebase ID token) or configure a service account (FIREBASE_SERVICE_ACCOUNT_PATH + FIREBASE_API_KEY) before publishing.');
}

export async function publishArticle(input) {
  const baseUrl = getApiBaseUrl();
  const payload = buildArticlePayload(input);
  const token = await resolveAuthToken();
  const endpoint = `${baseUrl}articles`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });

  const text = await response.text();
  const body = parseJson(text);

  if (!response.ok) {
    const detail = body?.error || body?.message || text || response.statusText;
    throw new Error(`Publish request failed: HTTP ${response.status} ${detail}`);
  }

  return body ?? text;
}

// Shapes the publish form input into the exact `POST /articles` request body.
// Required fields (title, author, content, category, sport, status) are enforced
// here so a bad request never reaches the API; optional fields are omitted when
// empty rather than sent as empty strings.
export function buildArticlePayload(input = {}) {
  const title = String(input.title || '').trim();
  const content = String(input.content || '').trim();
  const author = String(input.author || process.env.SCOREBOARD_ARTICLE_AUTHOR || '').trim();
  const summary = String(input.summary || '').trim();

  if (!title) throw new Error('Publish title is required.');
  if (!content) throw new Error('Article text is required before publishing.');
  if (!author) {
    throw new Error('Author is required. Provide it on the form or set SCOREBOARD_ARTICLE_AUTHOR.');
  }

  const payload = {
    title,
    author,
    content,
    category: normalizeEnum(input.category, CATEGORY_ENUM, 'NEWS', 'category'),
    sport: normalizeSport(input.sport),
    status: normalizeEnum(input.status, STATUS_ENUM, 'PUBLISHED', 'status')
  };

  if (summary) payload.summary = summary;
  // imageUrl is forwarded as-is when present so a future image flow (presign +
  // PUT to S3, then store the returned URL) can attach a hero image.
  const imageUrl = String(input.imageUrl || '').trim();
  if (imageUrl) payload.imageUrl = imageUrl;

  return payload;
}

function normalizeSport(value) {
  const raw = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_');

  if (!raw) {
    throw new Error(`Sport is required and must be one of: ${SPORT_ENUM.join(', ')}`);
  }

  const resolved = SPORT_ALIASES.get(raw) || raw;

  if (!SPORT_ENUM.includes(resolved)) {
    throw new Error(`Invalid sport "${value}". Must be one of: ${SPORT_ENUM.join(', ')}`);
  }

  return resolved;
}

function normalizeEnum(value, allowed, fallback, label) {
  const raw = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_');

  if (!raw) return fallback;

  if (!allowed.includes(raw)) {
    throw new Error(`Invalid ${label} "${value}". Must be one of: ${allowed.join(', ')}`);
  }

  return raw;
}

function normalizeBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('SCOREBOARD_API_BASE_URL must be a valid URL.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('SCOREBOARD_API_BASE_URL must use http or https.');
  }

  const href = parsed.toString();
  return href.endsWith('/') ? href : `${href}/`;
}

// Back-compat: an older PUBLISH_URL pointed straight at the articles endpoint
// (e.g. http://host/api/articles). Derive the API base from it so existing
// configs keep working after the switch to SCOREBOARD_API_BASE_URL.
function deriveBaseFromPublishUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.replace(/\/?articles\/?$/i, '/');
}

function parseJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
