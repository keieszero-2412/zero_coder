const SQL_DB_PREFIX = 'sql-dbs/';
const SQL_MANIFEST_KEY = 'sql-dbs/manifest.json';
const DB_ID_RE = /^[a-z0-9_-]{1,64}$/;
const SAFE_SQLITE_FILE_RE = /^[A-Za-z0-9_-]+\.sqlite$/;
const SAFE_GZIP_FILE_RE = /^[A-Za-z0-9_-]+\.sqlite\.gz$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

const fail = (status, message) => Object.assign(new Error(message), { status });

export function normalizeEtag(hashHex) {
  const clean = String(hashHex || '').trim().toLowerCase();
  if (!clean) return '';
  return `"${clean}"`;
}

function splitCommaTags(headerValue) {
  const tags = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < headerValue.length; i++) {
    const ch = headerValue[i];
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === ',' && !inQuotes) {
      if (current.trim()) tags.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) tags.push(current.trim());
  return tags;
}

export function matchesIfNoneMatch(ifNoneMatchHeader, targetEtag) {
  if (!ifNoneMatchHeader || !targetEtag) return false;
  const raw = String(ifNoneMatchHeader).trim();
  if (!raw) return false;
  if (raw === '*') return true;
  const stripWeak = (tag) => tag.replace(/^W\//i, '').trim();
  const normalizedTarget = stripWeak(targetEtag);
  return splitCommaTags(raw).some((candidate) => candidate === '*' || stripWeak(candidate) === normalizedTarget);
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeDatabaseEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (!DB_ID_RE.test(String(entry.id || ''))) return null;
  if (!SAFE_SQLITE_FILE_RE.test(String(entry.filename || ''))) return null;
  if (!SHA256_HEX_RE.test(String(entry.sha256 || ''))) return null;
  const hasGzip =
    SAFE_GZIP_FILE_RE.test(String(entry.gzipFilename || '')) &&
    SHA256_HEX_RE.test(String(entry.gzipSha256 || '')) &&
    Number.isFinite(Number(entry.gzipBytes)) &&
    Number(entry.gzipBytes) > 0;
  return {
    id: entry.id,
    displayName: entry.displayName || entry.id,
    sqlServerDb: entry.sqlServerDb || entry.id,
    filename: entry.filename,
    sha256: String(entry.sha256).toUpperCase(),
    rawBytes: entry.rawBytes,
    gzipEstimateBytes: entry.gzipEstimateBytes,
    ...(hasGzip
      ? {
          gzipFilename: entry.gzipFilename,
          gzipBytes: Number(entry.gzipBytes),
          gzipSha256: String(entry.gzipSha256).toUpperCase(),
        }
      : {}),
    sizeTier: entry.sizeTier,
    isSubset: Boolean(entry.isSubset),
    subsetDetails: entry.subsetDetails ?? null,
    integrityCheck: entry.integrityCheck,
    foreignKeyCheckViolations: entry.foreignKeyCheckViolations ?? 0,
    sanitizedColumns: Array.isArray(entry.sanitizedColumns) ? entry.sanitizedColumns : [],
    views: Array.isArray(entry.views) ? entry.views : [],
    tables: Array.isArray(entry.tables) ? entry.tables : [],
    downloadPath: `/v1/sql-dbs/${entry.id}`,
  };
}

async function loadCatalog(env) {
  const obj = await env.PRIVATE_R2.get(SQL_MANIFEST_KEY);
  if (!obj) throw fail(503, 'SQL database catalog is unavailable.');
  let parsed;
  try {
    const rawText = typeof obj.text === 'function'
      ? await obj.text()
      : await new Response(obj.body).text();
    parsed = JSON.parse(rawText);
  } catch {
    throw fail(503, 'SQL database catalog is unreadable.');
  }
  if (!parsed || !Array.isArray(parsed.databases)) {
    throw fail(503, 'SQL database catalog is invalid.');
  }
  const databases = parsed.databases.map(sanitizeDatabaseEntry).filter(Boolean);
  const byId = new Map(databases.map((db) => [db.id, db]));
  const catalogPayload = {
    schemaVersion: parsed.schemaVersion ?? 1,
    generatedAt: parsed.generatedAt ?? null,
    databases,
  };
  const catalogJson = JSON.stringify(catalogPayload);
  const catalogEtag = normalizeEtag(await sha256Hex(catalogJson));
  return { ...catalogPayload, byId, catalogJson, catalogEtag };
}

export async function handleSqlDbRequest({ request, url, env, headers }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json(
      { error: 'Method is not supported.' },
      { status: 405, headers: { ...headers, Allow: 'GET, HEAD, OPTIONS' } }
    );
  }

  const catalog = await loadCatalog(env);
  const isRoot = url.pathname === '/v1/sql-dbs' || url.pathname === '/v1/sql-dbs/';

  if (isRoot) {
    const rootHeaders = {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-cache',
      'Vary': 'Origin, Authorization',
      'ETag': catalog.catalogEtag,
    };
    if (matchesIfNoneMatch(request.headers.get('if-none-match'), catalog.catalogEtag)) {
      return new Response(null, { status: 304, headers: rootHeaders });
    }
    const byteLength = new TextEncoder().encode(catalog.catalogJson).byteLength;
    if (request.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: { ...rootHeaders, 'Content-Length': String(byteLength) },
      });
    }
    return new Response(catalog.catalogJson, {
      status: 200,
      headers: { ...rootHeaders, 'Content-Length': String(byteLength) },
    });
  }

  const match = url.pathname.match(/^\/v1\/sql-dbs\/([^/]+)$/);
  if (!match) {
    throw fail(404, 'SQL database not found.');
  }
  const rawId = match[1];
  if (!DB_ID_RE.test(rawId)) {
    throw fail(404, 'SQL database not found.');
  }

  const entry = catalog.byId.get(rawId);
  if (!entry) {
    throw fail(404, 'SQL database not found.');
  }

  const wantsGzip = url.searchParams.get('format') === 'gzip' && Boolean(entry.gzipFilename);
  const r2Key = `${SQL_DB_PREFIX}${wantsGzip ? entry.gzipFilename : entry.filename}`;
  const targetSha = wantsGzip ? entry.gzipSha256 : entry.sha256;
  const expectedSize = wantsGzip ? entry.gzipBytes : entry.rawBytes;
  const etag = normalizeEtag(targetSha);
  const dbHeaders = {
    ...headers,
    'Content-Type': wantsGzip ? 'application/gzip' : 'application/octet-stream',
    ...(wantsGzip ? { 'X-Sql-Encoding': 'gzip' } : {}),
    'Cache-Control': 'private, no-cache',
    'Vary': 'Origin, Authorization',
    'ETag': etag,
  };

  if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    const head = await env.PRIVATE_R2.head(r2Key);
    if (!head) throw fail(404, 'SQL database file is unavailable.');
    return new Response(null, { status: 304, headers: dbHeaders });
  }

  if (request.method === 'HEAD') {
    const head = await env.PRIVATE_R2.head(r2Key);
    if (!head) throw fail(404, 'SQL database file is unavailable.');
    if (typeof expectedSize === 'number' && typeof head.size === 'number' && head.size !== expectedSize) {
      throw fail(409, 'SQL database requires integrity recovery.');
    }
    return new Response(null, {
      status: 200,
      headers: {
        ...dbHeaders,
        ...(typeof head.size === 'number' ? { 'Content-Length': String(head.size) } : {}),
      },
    });
  }

  const object = await env.PRIVATE_R2.get(r2Key);
  if (!object) throw fail(404, 'SQL database file is unavailable.');
  if (typeof expectedSize === 'number' && typeof object.size === 'number' && object.size !== expectedSize) {
    throw fail(409, 'SQL database requires integrity recovery.');
  }
  if (!object.body) throw fail(503, 'SQL database stream is unavailable.');

  const contentLength = typeof object.size === 'number' ? object.size : expectedSize;
  return new Response(object.body, {
    status: 200,
    headers: {
      ...dbHeaders,
      ...(typeof contentLength === 'number' ? { 'Content-Length': String(contentLength) } : {}),
    },
  });
}
