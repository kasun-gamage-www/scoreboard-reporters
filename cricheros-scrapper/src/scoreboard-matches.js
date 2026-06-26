// Client for the scoreboard-server Matches API. Scraped fixtures are pushed
// through the same REST endpoint the admin app uses (POST {API_BASE}matches,
// JSON), authenticated with an admin Firebase ID token. No file upload, no
// direct database write — every match goes through the API.

import { getAdminIdToken, hasServiceAccountConfig } from './firebase-token.js';

// Match enums — see scoreboard-server api-resource.models.js / the
// /matches/upload-schedule validation in api-resource.routes.js.
const SPORT_ENUM = [
  'CRICKET', 'RUGBY', 'SOCCER', 'BADMINTON', 'BOWLING',
  'MOTOR_SPORTS', 'BASKETBALL', 'NETBALL', 'VOLLEYBALL', 'CYCLING'
];
const STATUS_ENUM = ['SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED', 'POSTPONED'];
const MATCH_TYPE_ENUM = ['LEAGUE', 'KNOCKOUT', 'FRIENDLY', 'INDEPENDENT'];

export function getApiBaseUrl() {
  const baseUrl = normalizeBaseUrl(process.env.SCOREBOARD_API_BASE_URL);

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

// Posts each scraped row to POST {API_BASE}matches. A row that fails to build or
// fails the request is recorded in `errors` and the rest still publish — mirrors
// the server's own /matches/upload-schedule per-row behaviour.
export async function publishMatches(rows, { tournamentSlug = null } = {}) {
  const baseUrl = getApiBaseUrl();
  const token = await resolveAuthToken();
  const endpoint = `${baseUrl}matches`;
  const errors = [];
  let imported = 0;

  for (const row of rows) {
    const label = `${row.homeTeamName || '?'} vs ${row.awayTeamName || '?'}`;

    let payload;
    try {
      payload = buildMatchPayload(row, tournamentSlug);
    } catch (err) {
      errors.push({ match: label, reason: err.message });
      continue;
    }

    try {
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
        throw new Error(`HTTP ${response.status} ${detail}`);
      }

      imported++;
    } catch (err) {
      errors.push({ match: label, reason: err.message });
    }
  }

  return { imported, skipped: errors.length, errors };
}

// Maps a scraped CSV-style row onto the Match create contract. Only homeTeamName
// and awayTeamName are hard requirements; sport/status get safe defaults and
// matchType is collapsed onto the API's coarse enum.
export function buildMatchPayload(row, tournamentSlug = null) {
  const homeTeamName = String(row.homeTeamName || '').trim();
  const awayTeamName = String(row.awayTeamName || '').trim();

  if (!homeTeamName) throw new Error('Missing homeTeamName');
  if (!awayTeamName) throw new Error('Missing awayTeamName');

  const payload = {
    sport: normalizeSport(row.sport),
    homeTeamName,
    awayTeamName,
    status: normalizeStatus(row.status),
    matchType: mapMatchType(row.matchType)
  };

  const slug = String(tournamentSlug || '').trim();
  if (slug) payload.tournamentSlug = slug;

  const venue = String(row.venue || '').trim();
  if (venue) payload.venue = venue;

  const notes = String(row.notes || '').trim();
  if (notes) payload.notes = notes;

  const scheduledAt = normalizeScheduledAt(row.scheduledAt);
  if (scheduledAt) payload.scheduledAt = scheduledAt;

  return payload;
}

function normalizeSport(value) {
  const raw = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!raw) return 'CRICKET';
  if (raw === 'FOOTBALL') return 'SOCCER';
  return SPORT_ENUM.includes(raw) ? raw : 'CRICKET';
}

function normalizeStatus(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (raw === 'PAST') return 'COMPLETED';
  return STATUS_ENUM.includes(raw) ? raw : 'SCHEDULED';
}

// The scraper emits granular stages (FINAL, SEMI_FINAL, GROUP, SUPER_THREE, …).
// The Match model only knows LEAGUE | KNOCKOUT | FRIENDLY | INDEPENDENT (or
// null), so collapse the stage onto that. Unknown stages become null, which the
// API accepts.
function mapMatchType(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return null;
  if (MATCH_TYPE_ENUM.includes(raw)) return raw;
  if (/FINAL|SEMI|QUARTER|KNOCK|SUPER|PLAYOFF|ELIMINAT/.test(raw)) return 'KNOCKOUT';
  if (/LEAGUE|GROUP|ROUND|POOL/.test(raw)) return 'LEAGUE';
  if (/FRIENDLY/.test(raw)) return 'FRIENDLY';
  return null;
}

// Scraped value looks like `2026-05-10 17:15` or `2026-05-10`. Return an ISO
// string the API can cast to a Date; omit (null) when it can't be parsed rather
// than dropping the whole match.
function normalizeScheduledAt(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const date = new Date(raw.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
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

function parseJson(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
