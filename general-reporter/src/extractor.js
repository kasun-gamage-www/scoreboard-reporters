import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ARTICLE_DIR = path.resolve('extracted-articles');
const EDITED_DIR = path.resolve('edited');
const MAX_FILENAME_LENGTH = 90;
const WINDOWS_1252_EXTRA_BYTES = new Map([
  [0x20ac, 0x80],
  [0x201a, 0x82],
  [0x0192, 0x83],
  [0x201e, 0x84],
  [0x2026, 0x85],
  [0x2020, 0x86],
  [0x2021, 0x87],
  [0x02c6, 0x88],
  [0x2030, 0x89],
  [0x0160, 0x8a],
  [0x2039, 0x8b],
  [0x0152, 0x8c],
  [0x017d, 0x8e],
  [0x2018, 0x91],
  [0x2019, 0x92],
  [0x201c, 0x93],
  [0x201d, 0x94],
  [0x2022, 0x95],
  [0x2013, 0x96],
  [0x2014, 0x97],
  [0x02dc, 0x98],
  [0x2122, 0x99],
  [0x0161, 0x9a],
  [0x203a, 0x9b],
  [0x0153, 0x9c],
  [0x017e, 0x9e],
  [0x0178, 0x9f]
]);

export async function extractArticle({ url, title }) {
  const submittedUrl = validateUrl(url);
  const articleUrl = await resolveArticleUrl(submittedUrl);
  const response = await fetch(articleUrl, {
    headers: {
      'User-Agent': browserUserAgent()
    }
  });

  if (!response.ok) {
    throw new Error(`Article request failed: HTTP ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const pageTitle = title || extractTitle(html) || articleUrl;
  const content = extractReadableText(html);

  if (!content) {
    throw new Error('No readable article text was found on the page.');
  }

  await mkdir(ARTICLE_DIR, { recursive: true });

  const fileName = `${timestamp()}-${slugify(pageTitle)}.txt`;
  const filePath = path.join(ARTICLE_DIR, fileName);
  const body = [
    pageTitle,
    '',
    `Source: ${response.url || articleUrl}`,
    submittedUrl === articleUrl ? '' : `Submitted: ${submittedUrl}`,
    `Extracted: ${new Date().toISOString()}`,
    '',
    content,
    ''
  ].filter((line, index, lines) => line || lines[index - 1] !== '').join('\n');

  await writeFile(filePath, body, 'utf8');

  return {
    fileName,
    filePath,
    title: pageTitle,
    submittedUrl,
    url: response.url || articleUrl
  };
}

export async function listExtractedArticles() {
  await mkdir(ARTICLE_DIR, { recursive: true });

  const entries = await readdir(ARTICLE_DIR, { withFileTypes: true });
  const articles = await Promise.all(entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.txt'))
    .map(async (entry) => {
      const filePath = articlePath(entry.name);
      const [body, fileStat] = await Promise.all([
        readFile(filePath, 'utf8'),
        stat(filePath)
      ]);

      return {
        fileName: entry.name,
        filePath,
        modifiedAt: fileStat.mtime.toISOString(),
        ...parseExtractedArticle(body)
      };
    }));

  return articles.sort((a, b) => new Date(b.modifiedAt) - new Date(a.modifiedAt));
}

export async function mergeExtractedArticles({ fileNames, title }) {
  const uniqueFileNames = [...new Set(Array.isArray(fileNames) ? fileNames : [])];

  if (uniqueFileNames.length < 2) {
    throw new Error('Choose at least two extracted articles to merge.');
  }

  const articles = await Promise.all(uniqueFileNames.map(readExtractedArticle));
  const mergedTitle = String(title || '').trim() || `Merged article - ${new Date().toLocaleString('en-US')}`;
  const body = [
    mergedTitle,
    '',
    `Source: Merged from ${articles.length} extracted articles`,
    `Extracted: ${new Date().toISOString()}`,
    '',
    ...articles.flatMap((article, index) => [
      `${index + 1}. ${article.title}`,
      article.source ? `Source: ${article.source}` : '',
      '',
      article.content,
      ''
    ])
  ].filter((line, index, lines) => line || lines[index - 1] !== '').join('\n');

  await mkdir(ARTICLE_DIR, { recursive: true });

  const fileName = `${timestamp()}-${slugify(mergedTitle)}.txt`;
  const filePath = path.join(ARTICLE_DIR, fileName);
  await writeFile(filePath, `${body.trim()}\n`, 'utf8');
  await Promise.all(articles.map((article) => unlink(article.filePath)));

  return {
    fileName,
    filePath,
    title: mergedTitle,
    mergedCount: articles.length
  };
}

export async function updateExtractedArticle({ fileName, title, content }) {
  const current = await readExtractedArticle(fileName);
  const nextTitle = String(title || '').trim() || current.title;
  const nextContent = String(content || '').trim();

  if (!nextContent) {
    throw new Error('Article text cannot be empty.');
  }

  const body = [
    nextTitle,
    '',
    current.source ? `Source: ${current.source}` : '',
    `Extracted: ${current.extracted || new Date().toISOString()}`,
    '',
    nextContent,
    ''
  ].filter((line, index, lines) => line || lines[index - 1] !== '').join('\n');

  await writeFile(current.filePath, body, 'utf8');

  return {
    fileName: current.fileName,
    filePath: current.filePath,
    ...parseExtractedArticle(body)
  };
}

export async function saveEditedDraft({ sourceFileName, title, content }) {
  const safeSourceFileName = sourceFileName ? path.basename(String(sourceFileName)) : '';
  const nextTitle = String(title || '').trim() || 'Untitled draft';
  const nextContent = String(content || '').trim();

  if (safeSourceFileName && safeSourceFileName !== sourceFileName) {
    throw new Error('A valid source article file is required.');
  }

  if (!nextContent) {
    throw new Error('Draft text cannot be empty.');
  }

  await mkdir(EDITED_DIR, { recursive: true });

  const fileName = `${timestamp()}-${slugify(nextTitle)}.md`;
  const filePath = path.join(EDITED_DIR, fileName);
  const body = [
    `# ${nextTitle}`,
    '',
    safeSourceFileName ? `Source file: ${safeSourceFileName}` : '',
    `Draft saved: ${new Date().toISOString()}`,
    '',
    nextContent,
    ''
  ].filter((line, index, lines) => line || lines[index - 1] !== '').join('\n');

  await writeFile(filePath, body, 'utf8');

  return {
    fileName,
    filePath,
    title: nextTitle
  };
}

async function readExtractedArticle(fileName) {
  const filePath = articlePath(fileName);
  const body = await readFile(filePath, 'utf8');

  return {
    fileName,
    filePath,
    ...parseExtractedArticle(body)
  };
}

function articlePath(fileName) {
  const safeFileName = path.basename(String(fileName || ''));

  if (!safeFileName || safeFileName !== fileName || !safeFileName.endsWith('.txt')) {
    throw new Error('A valid extracted article file is required.');
  }

  return path.join(ARTICLE_DIR, safeFileName);
}

function parseExtractedArticle(body) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const title = lines[0]?.trim() || 'Untitled article';
  const source = readMetadata(lines, 'Source');
  const extracted = readMetadata(lines, 'Extracted');
  const contentStart = findContentStart(lines);
  const content = lines.slice(contentStart).join('\n').trim();

  return {
    title,
    source,
    extracted,
    content,
    wordCount: content ? content.split(/\s+/).length : 0
  };
}

function readMetadata(lines, name) {
  const prefix = `${name}:`;
  const line = lines.find((item) => item.startsWith(prefix));

  return line ? line.slice(prefix.length).trim() : '';
}

function findContentStart(lines) {
  const extractedIndex = lines.findIndex((line) => line.startsWith('Extracted:'));

  if (extractedIndex === -1) {
    return Math.min(2, lines.length);
  }

  const blankIndex = lines.findIndex((line, index) => index > extractedIndex && !line.trim());

  return blankIndex === -1 ? extractedIndex + 1 : blankIndex + 1;
}

async function resolveArticleUrl(url) {
  if (!isGoogleNewsArticleUrl(url)) {
    return url;
  }

  return resolveGoogleNewsUrl(url);
}

function isGoogleNewsArticleUrl(value) {
  const url = new URL(value);
  return url.hostname === 'news.google.com' && /\/(?:rss\/)?articles\//.test(url.pathname);
}

async function resolveGoogleNewsUrl(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': browserUserAgent()
    }
  });

  if (!response.ok) {
    throw new Error(`Google News resolver failed: HTTP ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const articleId = extractGoogleNewsArticleId(url);
  const timestamp = readAttribute(html, 'data-n-a-ts');
  const signature = readAttribute(html, 'data-n-a-sg');

  if (!articleId || !timestamp || !signature) {
    throw new Error('Could not resolve the Google News link to the publisher article.');
  }

  const payload = [[[
    'Fbv4je',
    JSON.stringify([
      'garturlreq',
      [
        [
          'en-US',
          'US',
          ['FINANCE_TOP_INDICES', 'GENESIS_PUBLISHER_SECTION', 'WEB_TEST_1_0_0'],
          null,
          null,
          1,
          1,
          'US:en',
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          false,
          5
        ],
        'en-US',
        'US',
        true,
        [3, 5, 9, 19],
        1,
        true,
        '911069138',
        null,
        null,
        null,
        false
      ],
      articleId,
      Number(timestamp),
      signature
    ]),
    null,
    'generic'
  ]]];

  const body = new URLSearchParams({ 'f.req': JSON.stringify(payload) });
  const apiResponse = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'Referer': 'https://news.google.com/',
      'User-Agent': browserUserAgent()
    },
    body
  });

  if (!apiResponse.ok) {
    throw new Error(`Google News resolver failed: HTTP ${apiResponse.status} ${apiResponse.statusText}`);
  }

  const responseText = await apiResponse.text();
  const publisherUrl = parseGoogleNewsResolvedUrl(responseText);

  if (!publisherUrl) {
    throw new Error('Google News did not return a publisher article URL.');
  }

  return validateUrl(publisherUrl);
}

function extractGoogleNewsArticleId(value) {
  const url = new URL(value);
  const match = url.pathname.match(/\/(?:rss\/)?articles\/([^/?#]+)/);
  return match?.[1] || '';
}

function readAttribute(html, name) {
  const match = html.match(new RegExp(`\\b${name}=["']([^"']+)["']`, 'i'));
  return match?.[1] || '';
}

function parseGoogleNewsResolvedUrl(value) {
  const match = value.match(/\[\\"garturlres\\",\\"([^"\\]+)\\"/);
  return match?.[1].replace(/\\u003d/g, '=').replace(/\\u0026/g, '&') || '';
}

function browserUserAgent() {
  return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
}

function validateUrl(value) {
  let parsed;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error('A valid article URL is required.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http and https article URLs are supported.');
  }

  return parsed.toString();
}

function extractReadableText(html) {
  const candidate = firstMatchedBlock(html, 'article')
    || firstMatchedBlock(html, 'main')
    || firstMatchedBlockByRole(html, 'main')
    || readBody(html);

  return htmlToText(candidate);
}

function firstMatchedBlock(html, tagName) {
  const match = html.match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
  return match?.[1] || '';
}

function firstMatchedBlockByRole(html, role) {
  const match = html.match(new RegExp(`<([a-z0-9-]+)\\b[^>]*\\brole=["']${role}["'][^>]*>([\\s\\S]*?)<\\/\\1>`, 'i'));
  return match?.[2] || '';
}

function readBody(html) {
  return firstMatchedBlock(html, 'body') || html;
}

function htmlToText(html) {
  const text = decodeHtml(html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header\b[\s\S]*?<\/header>/gi, ' ')
    .replace(/<(br|p|div|section|h[1-6]|li|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return fixMojibake(text);
}

function extractTitle(html) {
  const ogTitle = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["'][^>]*>/i);
  const title = ogTitle?.[1] || firstMatchedBlock(html, 'title');
  return htmlToText(title);
}

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function fixMojibake(value) {
  if (!/[ÃÂâ][\u0080-\uffff]/.test(value)) {
    return value;
  }

  const bytes = [...value].flatMap((char) => windows1252Bytes(char));
  return Buffer.from(bytes).toString('utf8');
}

function windows1252Bytes(char) {
  const code = char.charCodeAt(0);
  const extraByte = WINDOWS_1252_EXTRA_BYTES.get(code);

  if (extraByte) {
    return [extraByte];
  }

  if (code <= 0xff) {
    return [code];
  }

  return [...Buffer.from(char, 'utf8')];
}

function slugify(value) {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FILENAME_LENGTH)
    .replace(/-+$/g, '');

  return slug || 'article';
}

function timestamp() {
  return new Date()
    .toISOString()
    .replace(/[:.]/g, '-');
}
