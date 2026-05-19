import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractArticle, listExtractedArticles, mergeExtractedArticles, saveEditedDraft, updateExtractedArticle } from './extractor.js';
import { getFeeds, parseLookback, scrapeNews } from './scraper.js';

const PORT = Number(process.env.PORT) || 3000;
const MAX_PORT_ATTEMPTS = 100;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (request.method === 'GET' && url.pathname === '/api/news') {
    await handleNewsApi(response, url);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/articles') {
    await handleArticlesApi(response);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/extract') {
    await handleExtractApi(request, response);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/articles/merge') {
    await handleArticleMergeApi(request, response);
    return;
  }

  if (request.method === 'PUT' && url.pathname === '/api/articles') {
    await handleArticleUpdateApi(request, response);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/articles/draft') {
    await handleArticleDraftApi(request, response);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/articles/publish') {
    await handleArticlePublishApi(request, response);
    return;
  }

  if (request.method === 'GET') {
    await serveStatic(response, url.pathname);
    return;
  }

  sendJson(response, { error: 'Not found' }, 404);
});

listenOnAvailablePort(PORT);

function listenOnAvailablePort(port, attempts = 0) {
  const handleListening = () => {
    server.off('error', handleError);
    console.log(`Web interface running at http://localhost:${port}`);
  };

  const handleError = (error) => {
    server.off('listening', handleListening);

    if (error.code === 'EADDRINUSE' && attempts < MAX_PORT_ATTEMPTS) {
      const nextPort = port + 1;
      console.warn(`Port ${port} is in use. Trying ${nextPort}...`);
      listenOnAvailablePort(nextPort, attempts + 1);
      return;
    }

    throw error;
  };

  server.once('error', handleError);
  server.once('listening', handleListening);
  server.listen(port);
}

async function handleNewsApi(response, url) {
  try {
    const customFeeds = url.searchParams.get('feeds');
    const lookback = parseLookback(url.searchParams.get('lookback') || process.env.NEWS_LOOKBACK);
    const feeds = getFeeds(customFeeds || process.env.NEWS_FEEDS, { lookbackMs: lookback.ms });
    const result = await scrapeNews({ feeds, lookback: lookback.label });
    const status = result.failedFeeds.length === feeds.length ? 502 : 200;
    sendJson(response, result, status);
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function handleExtractApi(request, response) {
  try {
    const payload = await readJson(request);
    const result = await extractArticle(payload);
    sendJson(response, result);
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function handleArticlesApi(response) {
  try {
    const articles = await listExtractedArticles();
    sendJson(response, { articles });
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function handleArticleMergeApi(request, response) {
  try {
    const payload = await readJson(request);
    const result = await mergeExtractedArticles(payload);
    sendJson(response, result);
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function handleArticleUpdateApi(request, response) {
  try {
    const payload = await readJson(request);
    const article = await updateExtractedArticle(payload);
    sendJson(response, { article });
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function handleArticleDraftApi(request, response) {
  try {
    const payload = await readJson(request);
    const draft = await saveEditedDraft(payload);
    sendJson(response, { draft });
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function handleArticlePublishApi(request, response) {
  try {
    const publishUrl = validatePublishUrl(process.env.PUBLISH_URL);
    const payload = normalizePublishPayload(await readJson(request));
    const publishResponse = await fetch(publishUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const responseText = await publishResponse.text();
    const responsePayload = parseJsonResponse(responseText);

    if (!publishResponse.ok) {
      const detail = responsePayload?.error || responsePayload?.message || responseText || publishResponse.statusText;
      throw new Error(`Publish request failed: HTTP ${publishResponse.status} ${detail}`);
    }

    sendJson(response, {
      ok: true,
      status: publishResponse.status,
      response: responsePayload ?? responseText
    });
  } catch (error) {
    sendJson(response, { error: error.message }, 400);
  }
}

async function readJson(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;

    if (size > 10 * 1024 * 1024) {
      throw new Error('Request body is too large.');
    }

    chunks.push(chunk);
  }

  if (!chunks.length) {
    return {};
  }

  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(response, payload, status = 200) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  response.end(JSON.stringify(payload));
}

function normalizePublishPayload(payload) {
  const title = String(payload.title || '').trim();
  const content = String(payload.content || '').trim();
  const tags = Array.isArray(payload.tags)
    ? payload.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : String(payload.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean);

  if (!title) {
    throw new Error('Publish title is required.');
  }

  if (!content) {
    throw new Error('Article text is required before publishing.');
  }

  const publishAt = payload.publishAt ? new Date(payload.publishAt) : null;

  if (publishAt && Number.isNaN(publishAt.getTime())) {
    throw new Error('Publish date must be valid.');
  }

  return {
    fileName: String(payload.fileName || '').trim(),
    title,
    content,
    sport: String(payload.sport || '').trim(),
    tags,
    publishAt: publishAt ? publishAt.toISOString() : ''
  };
}

function validatePublishUrl(value) {
  if (!value) {
    throw new Error('Set PUBLISH_URL before publishing.');
  }

  let parsed;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error('PUBLISH_URL must be a valid URL.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('PUBLISH_URL must use http or https.');
  }

  return parsed.toString();
}

function parseJsonResponse(value) {
  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function serveStatic(response, requestPath) {
  const pathname = requestPath === '/' ? '/index.html' : requestPath;
  const safePath = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(response, { error: 'Not found' }, 404);
    return;
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    response.end(body);
  } catch (error) {
    if (error.code === 'ENOENT') {
      sendJson(response, { error: 'Not found' }, 404);
      return;
    }

    sendJson(response, { error: error.message }, 500);
  }
}
