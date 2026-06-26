// Mints an admin Firebase ID token from a service account, so the reporter can
// authenticate to the scoreboard API without a human pasting/rotating a token.
//
// A service account cannot sign an ID token directly. The flow is:
//   1. sign a Firebase *custom token* (RS256, with an `admin: true` developer
//      claim) using the service-account private key, then
//   2. exchange it for an *ID token* via Identity Toolkit signInWithCustomToken.
// The ID token is what scoreboard-server's verifyToken/isAdmin expect. Tokens
// last ~1h; we cache and refresh before expiry, so callers just await a token.
//
// Uses only Node built-ins (crypto, fs) + global fetch — no extra dependencies.

import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const CUSTOM_TOKEN_AUDIENCE = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
const DEFAULT_UID = 'reporter-service';
// Refresh this many ms before the real expiry so an in-flight request never
// rides a token that lapses mid-flight.
const EXPIRY_SKEW_MS = 60_000;

let cached = null; // { token, expiresAt }
let inFlight = null;

// Returns true when service-account credentials are configured, so callers can
// decide between this and a static token without throwing.
export function hasServiceAccountConfig() {
  return Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    process.env.FIREBASE_SERVICE_ACCOUNT ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS
  );
}

export async function getAdminIdToken() {
  const now = Date.now();
  if (cached && cached.expiresAt - EXPIRY_SKEW_MS > now) {
    return cached.token;
  }
  if (inFlight) {
    return inFlight;
  }

  inFlight = (async () => {
    try {
      const config = loadFirebaseConfig();
      const customToken = createCustomToken(config.serviceAccount, config.uid, { admin: true });
      const { idToken, expiresIn } = await exchangeForIdToken(customToken, config.apiKey);
      cached = { token: idToken, expiresAt: Date.now() + expiresIn * 1000 };
      return idToken;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

function loadFirebaseConfig() {
  const serviceAccount = loadServiceAccount();
  const apiKey = String(process.env.FIREBASE_API_KEY || '').trim();

  if (!apiKey) {
    throw new Error('Set FIREBASE_API_KEY (the project Web API key) to mint a token from a service account.');
  }

  if (!serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error('Service account is missing client_email or private_key.');
  }

  return {
    serviceAccount,
    apiKey,
    uid: String(process.env.FIREBASE_REPORTER_UID || '').trim() || DEFAULT_UID
  };
}

function loadServiceAccount() {
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT;
  const filePath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;

  let raw;
  if (inline && inline.trim()) {
    raw = inline;
  } else if (filePath && filePath.trim()) {
    try {
      raw = readFileSync(filePath.trim(), 'utf8');
    } catch (err) {
      throw new Error(`Could not read service account at ${filePath}: ${err.message}`);
    }
  } else {
    throw new Error('Set FIREBASE_SERVICE_ACCOUNT_PATH (or FIREBASE_SERVICE_ACCOUNT) to use service-account auth.');
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Service account credentials must be valid JSON.');
  }
}

function createCustomToken(serviceAccount, uid, developerClaims) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: CUSTOM_TOKEN_AUDIENCE,
    iat: now,
    exp: now + 3600,
    uid,
    claims: developerClaims
  };

  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = signer.sign(serviceAccount.private_key);

  return `${signingInput}.${base64url(signature)}`;
}

async function exchangeForIdToken(customToken, apiKey) {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true })
    }
  );

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }

  if (!response.ok) {
    const detail = data?.error?.message || text || response.statusText;
    throw new Error(`Firebase token exchange failed: HTTP ${response.status} ${detail}`);
  }

  if (!data?.idToken) {
    throw new Error('Firebase token exchange did not return an idToken.');
  }

  return { idToken: data.idToken, expiresIn: Number(data.expiresIn) || 3600 };
}

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}
