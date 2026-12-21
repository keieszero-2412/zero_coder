import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { getDestinationUrl } from '../../src/utils/termRouting.js';
import { resolveLocalWranglerCli, seedLocalSqlR2 } from '../../tools/sql/upload-local-r2.mjs';

const PROJECT_ID = 'demo-zerocoder-r2';
const ISO_AUTH_PORT = 19099;
const ISO_FS_PORT = 18080;
const ISO_HUB_PORT = 14400;
const ISO_LOG_PORT = 14500;
const ISO_WORKER_PORT = 18787;
const ISO_WRANGLER_INSPECTOR_PORT = 19229;
const ISO_VITE_PORT = 4177;

const AUTH_URL = `http://127.0.0.1:${ISO_AUTH_PORT}`;
const FS_URL = `http://127.0.0.1:${ISO_FS_PORT}`;
const WORKER_URL = `http://127.0.0.1:${ISO_WORKER_PORT}`;
const BASE_URL = `http://127.0.0.1:${ISO_VITE_PORT}`;
const PASSWORD = 'CsE2eIsolatedUser123!';
const USER_GRAY = { uid: 'cs-gray-e2e-0001', email: 'gray.cs.e2e@example.com', code: 'Gray' };
const USER_NEG = { uid: 'cs-neg-e2e-0002', email: 'neg.cs.e2e@example.com', code: 'Gray' };

const CHROME_PATH = process.env.CHROME_PATH || (
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
);
const STATIC_C_HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const NOTES_STACK_RE = /src\/(?:pages\/Notes\.jsx|utils\/notesStorage\.js|utils\/migration\/(?:firestoreAdapter|legacyMigration)\.js)/;
const NOTES_MIGRATION_ALLOWED_FIELDS = new Set([
  'id', 'ownerUid', 'title', 'content', 'tags', 'source',
  'createdAt', 'updatedAt', 'revision', 'imageIds', 'migrationId',
]);
const NOTES_MIGRATION_REQUIRED_FIELDS = ['id', 'ownerUid', 'revision', 'migrationId'];

function canonicalizeJson(value) {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      out[k] = canonicalizeJson(value[k]);
    }
    return out;
  }
  return value;
}

function sha256Hex(str) {
  return createHash('sha256').update(String(str)).digest('hex');
}

export function redactDocPath(docPath) {
  if (!docPath) return '';
  const parts = String(docPath).split('/');
  const docsIdx = parts.indexOf('documents');
  if (docsIdx === -1) return docPath;
  const out = [...parts];
  for (let i = docsIdx + 1; i < out.length; i += 2) {
    const col = out[i];
    const idIdx = i + 1;
    if (idIdx >= out.length) break;
    if (col === 'users') {
      out[idIdx] = '<uid>';
    } else {
      out[idIdx] = sha256Hex(out[idIdx]).slice(0, 8);
    }
  }
  return out.join('/');
}

export function stripStackToFileLines(stackText) {
  if (!stackText) return [];
  const frames = [];
  for (const line of String(stackText).split(/\r?\n/)) {
    const m = /((?:https?:\/\/[^\s)]+|\/[^\s)]+|[A-Za-z]:\\[^\s)]+)):(\d+):\d+/.exec(line);
    if (m) {
      let cleanPath = m[1];
      try {
        if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
          cleanPath = new URL(cleanPath).pathname.replace(/^\/+/, '');
        }
      } catch {
        // keep cleanPath as-is
      }
      frames.push(`${cleanPath}:${m[2]}`);
    }
  }
  return frames;
}

function extractWriteFingerprint(write) {
  const opTypes = ['update', 'delete', 'transform', 'updateTransforms']
    .filter((k) => write && write[k] !== undefined);
  const docPath = write?.update?.name || write?.delete || write?.transform?.document || '';
  const preconditionJson = JSON.stringify(canonicalizeJson(write?.currentDocument ?? null));
  const updateMaskPaths = [...(write?.updateMask?.fieldPaths || [])].sort();
  const fieldsObj = write?.update?.fields || {};
  const fieldKeys = Object.keys(fieldsObj).sort();
  const transforms = write?.updateTransforms || write?.transform?.fieldTransforms || [];
  const transformFieldPaths = transforms.map((t) => t?.fieldPath || '').sort();
  const fieldValueHashes = {};
  for (const k of fieldKeys) {
    fieldValueHashes[k] = sha256Hex(JSON.stringify(canonicalizeJson(fieldsObj[k])));
  }
  const transformHashes = transforms.map((t) => sha256Hex(JSON.stringify(canonicalizeJson(t))));
  const migrationIdVal = fieldsObj.migrationId?.stringValue || null;
  return {
    opTypes,
    docPath,
    preconditionJson,
    updateMaskPaths,
    fieldKeys,
    transformFieldPaths,
    fieldValueHashes,
    transformHashes,
    migrationIdVal,
    currentDocument: write?.currentDocument || null,
  };
}

function compareWriteArrays(writesA, writesB, { allowNotesMigrationIdExclusion = false } = {}) {
  const arrA = Array.isArray(writesA) ? writesA : [];
  const arrB = Array.isArray(writesB) ? writesB : [];
  const writeCountMatch = arrA.length > 0 && arrA.length === arrB.length;
  if (!writeCountMatch) {
    return {
      match: false,
      writeCountMatch: false,
      opTypeMatch: false,
      docPathMatch: false,
      preconditionMatch: false,
      fieldPathsMatch: false,
      valueHashesMatch: false,
      transformHashesMatch: false,
      excludedTimestampFields: [],
    };
  }

  let opTypeMatch = true;
  let docPathMatch = true;
  let preconditionMatch = true;
  let fieldPathsMatch = true;
  let valueHashesMatch = true;
  let transformHashesMatch = true;
  const excludedTimestampFields = [];

  for (let i = 0; i < arrA.length; i += 1) {
    const fpA = extractWriteFingerprint(arrA[i]);
    const fpB = extractWriteFingerprint(arrB[i]);
    if (JSON.stringify(fpA.opTypes) !== JSON.stringify(fpB.opTypes)) opTypeMatch = false;
    if (fpA.docPath !== fpB.docPath) docPathMatch = false;
    if (fpA.preconditionJson !== fpB.preconditionJson) preconditionMatch = false;
    if (
      JSON.stringify(fpA.updateMaskPaths) !== JSON.stringify(fpB.updateMaskPaths) ||
      JSON.stringify(fpA.fieldKeys) !== JSON.stringify(fpB.fieldKeys) ||
      JSON.stringify(fpA.transformFieldPaths) !== JSON.stringify(fpB.transformFieldPaths)
    ) {
      fieldPathsMatch = false;
    }
    if (JSON.stringify(fpA.transformHashes) !== JSON.stringify(fpB.transformHashes)) {
      transformHashesMatch = false;
    }
    const keys = new Set([...fpA.fieldKeys, ...fpB.fieldKeys]);
    for (const k of keys) {
      if (
        k === 'migrationId' &&
        allowNotesMigrationIdExclusion &&
        typeof fpA.migrationIdVal === 'string' &&
        typeof fpB.migrationIdVal === 'string' &&
        /^mig-\d+$/.test(fpA.migrationIdVal) &&
        /^mig-\d+$/.test(fpB.migrationIdVal)
      ) {
        if (!excludedTimestampFields.includes('migrationId')) {
          excludedTimestampFields.push('migrationId (src/utils/migration/legacyMigration.js:19,276,409)');
        }
        continue;
      }
      if (fpA.fieldValueHashes[k] !== fpB.fieldValueHashes[k]) {
        valueHashesMatch = false;
      }
    }
  }

  const match =
    writeCountMatch &&
    opTypeMatch &&
    docPathMatch &&
    preconditionMatch &&
    fieldPathsMatch &&
    valueHashesMatch &&
    transformHashesMatch;

  return {
    match,
    writeCountMatch,
    opTypeMatch,
    docPathMatch,
    preconditionMatch,
    fieldPathsMatch,
    valueHashesMatch,
    transformHashesMatch,
    excludedTimestampFields,
  };
}

function isNotesMigrationPayloadShape(writes) {
  if (!Array.isArray(writes) || writes.length !== 1) return false;
  const fp = extractWriteFingerprint(writes[0]);
  if (JSON.stringify(fp.opTypes) !== JSON.stringify(['update'])) return false;
  if (!/\/documents\/users\/[^/]+\/notes\/[^/]+$/.test(fp.docPath)) return false;
  if (fp.currentDocument?.exists !== false) return false;
  if (fp.fieldKeys.length === 0) return false;
  if (!fp.fieldKeys.every((k) => NOTES_MIGRATION_ALLOWED_FIELDS.has(k))) return false;
  return NOTES_MIGRATION_REQUIRED_FIELDS.every((reqKey) => fp.fieldKeys.includes(reqKey));
}

function checkConditionD(prev2xx, resp409, authSuccessTimestamp, windowMs) {
  const hasAuthTimestamp = Number.isFinite(authSuccessTimestamp);
  const deltaMs = hasAuthTimestamp ? resp409.timestamp - authSuccessTimestamp : null;
  const withinWindow = hasAuthTimestamp && deltaMs >= 0 && deltaMs <= windowMs;

  const stackPrev = Array.isArray(prev2xx.stackFrames) ? prev2xx.stackFrames : [];
  const stack409 = Array.isArray(resp409.stackFrames) ? resp409.stackFrames : [];
  const d1 = stackPrev.some((f) => NOTES_STACK_RE.test(f)) && stack409.some((f) => NOTES_STACK_RE.test(f));
  const d2 = isNotesMigrationPayloadShape(prev2xx.writes) && isNotesMigrationPayloadShape(resp409.writes);

  const evidenceType = [];
  if (d1) evidenceType.push('D.1_call_stack');
  if (d2) evidenceType.push('D.2_unique_source');

  return {
    pass: Boolean(withinWindow && (d1 || d2)),
    withinWindow: Boolean(withinWindow),
    deltaMs,
    d1,
    d2,
    evidenceType,
  };
}

function matchesConditionA(err, fsUrl) {
  if (!err?.text?.includes('status of 409 (Conflict)')) return false;
  if (!err?.locationUrl || !err.locationUrl.startsWith(fsUrl)) return false;
  try {
    return new URL(err.locationUrl).pathname.includes('/documents:commit');
  } catch {
    return false;
  }
}

export function classifyConsoleErrors({
  consoleErrors = [],
  commitRequests = [],
  fsUrl = FS_URL,
  authSuccessTimestamp = null,
  windowMs = 10000,
}) {
  const orderedErrors = [...consoleErrors].sort(
    (a, b) => a.timestamp - b.timestamp || (a.consoleId || 0) - (b.consoleId || 0)
  );
  const used409ReqIds = new Set();
  const separatedNotes409 = [];
  const countedErrors = [];

  for (const err of orderedErrors) {
    if (!matchesConditionA(err, fsUrl)) {
      countedErrors.push({ ...err, classificationReason: 'A_not_409_commit' });
      continue;
    }

    const candidatesB = commitRequests.filter(
      (r) =>
        r.status === 409 &&
        !used409ReqIds.has(r.reqId) &&
        r.url === err.locationUrl &&
        r.timestamp <= err.timestamp
    );

    if (candidatesB.length !== 1) {
      countedErrors.push({
        ...err,
        classificationReason: 'B_non_unique_or_missing_409_response',
        candidateCountB: candidatesB.length,
      });
      continue;
    }

    const resp409 = candidatesB[0];
    used409ReqIds.add(resp409.reqId);

    const prior2xx = commitRequests.filter(
      (r) => r.status >= 200 && r.status < 300 && r.timestamp <= resp409.timestamp && r.reqId < resp409.reqId
    );

    let matchedRecord = null;
    let bestFailure = prior2xx.length === 0 ? { reason: 'C_no_prior_2xx_commit' } : null;

    for (const prev2xx of prior2xx) {
      const condD = checkConditionD(prev2xx, resp409, authSuccessTimestamp, windowMs);
      const condC = compareWriteArrays(prev2xx.writes, resp409.writes, {
        allowNotesMigrationIdExclusion: condD.d1 || condD.d2,
      });

      if (condC.match && condD.pass) {
        matchedRecord = {
          consoleId: err.consoleId ?? null,
          screen: err.screen || 'unknown',
          reqId409: resp409.reqId,
          reqId2xx: prev2xx.reqId,
          status409: resp409.status,
          firestoreErrorCode: resp409.firestoreErrorCode || 'UNKNOWN',
          timestamp409: resp409.timestamp,
          authDeltaMs: condD.deltaMs,
          redactedDocPath: redactDocPath(extractWriteFingerprint(resp409.writes?.[0]).docPath),
          conditionA: true,
          conditionB: { pass: true, candidateCount: 1, matchedReqId: resp409.reqId },
          conditionC: condC,
          conditionD: condD,
          stack409: (resp409.stackFrames || []).filter((f) => NOTES_STACK_RE.test(f)).slice(0, 5),
          stack2xx: (prev2xx.stackFrames || []).filter((f) => NOTES_STACK_RE.test(f)).slice(0, 5),
        };
        break;
      }

      bestFailure = {
        reason: !condC.match
          ? 'C_fingerprint_mismatch'
          : !condD.withinWindow
            ? 'D_outside_10s_auth_window'
            : 'D_missing_notes_provenance',
        conditionC: condC,
        conditionD: condD,
      };
    }

    if (matchedRecord) {
      separatedNotes409.push(matchedRecord);
    } else {
      countedErrors.push({
        ...err,
        matchedReqId409: resp409.reqId,
        candidateCountB: 1,
        classificationReason: bestFailure?.reason || 'C_or_D_failed',
        details: bestFailure,
      });
    }
  }

  return { separatedNotes409, countedErrors };
}

function makeNotesWrite(uid, noteId, migrationId = 'mig-1700000000001') {
  return {
    update: {
      name: `projects/${PROJECT_ID}/databases/(default)/documents/users/${uid}/notes/${noteId}`,
      fields: {
        id: { stringValue: noteId },
        ownerUid: { stringValue: uid },
        title: { stringValue: 'New note' },
        content: { stringValue: '<p><br></p>' },
        tags: { arrayValue: {} },
        source: { nullValue: null },
        createdAt: { integerValue: '1700000000000' },
        updatedAt: { integerValue: '1700000000000' },
        revision: { integerValue: '1' },
        imageIds: { arrayValue: {} },
        migrationId: { stringValue: migrationId },
      },
    },
    currentDocument: { exists: false },
  };
}

export function runClassifierSelfTests() {
  const baseUrl = `${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit?key=dummy`;
  const authTs = 100000;
  const notesStack = ['src/pages/Notes.jsx:500', 'src/utils/migration/legacyMigration.js:413', 'src/utils/migration/firestoreAdapter.js:80'];
  const nonNotesStack = ['src/pages/Dashboard.jsx:100'];

  // (i) Valid Notes pair satisfying A-D (different client-generated migrationId timestamp) -> separated
  const res1 = classifyConsoleErrors({
    fsUrl: FS_URL,
    authSuccessTimestamp: authTs,
    consoleErrors: [{ consoleId: 1, screen: 'auth', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 1200 }],
    commitRequests: [
      { reqId: 1, url: baseUrl, timestamp: authTs + 1050, status: 200, writes: [makeNotesWrite('u1', 'note-1', 'mig-1700000000001')], stackFrames: notesStack },
      { reqId: 2, url: baseUrl, timestamp: authTs + 1150, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [makeNotesWrite('u1', 'note-1', 'mig-1700000000002')], stackFrames: notesStack },
    ],
  });
  assert.equal(res1.separatedNotes409.length, 1, 'Case (i): valid Notes pair must be separated');
  assert.equal(res1.countedErrors.length, 0, 'Case (i): countedErrors must be 0');
  assert.equal(res1.separatedNotes409[0].conditionD.d1, true);
  assert.equal(res1.separatedNotes409[0].conditionD.d2, true);

  // (ii) Same pattern A + B + C without D -> still counted
  const genericWrite = {
    update: { name: `projects/${PROJECT_ID}/databases/(default)/documents/_test_col/doc-1`, fields: { probe: { stringValue: 'x' } } },
    currentDocument: { exists: false },
  };
  const res2 = classifyConsoleErrors({
    fsUrl: FS_URL,
    authSuccessTimestamp: authTs,
    consoleErrors: [{ consoleId: 1, screen: 'neg', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 500 }],
    commitRequests: [
      { reqId: 1, url: baseUrl, timestamp: authTs + 400, status: 200, writes: [genericWrite], stackFrames: nonNotesStack },
      { reqId: 2, url: baseUrl, timestamp: authTs + 450, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [genericWrite], stackFrames: nonNotesStack },
    ],
  });
  assert.equal(res2.separatedNotes409.length, 0, 'Case (ii): missing D must not be separated');
  assert.equal(res2.countedErrors.length, 1, 'Case (ii): missing D must still be counted');
  assert.equal(res2.countedErrors[0].classificationReason, 'D_missing_notes_provenance');

  // (iii) One 409 response + two console lines -> second line must still be counted
  const res3 = classifyConsoleErrors({
    fsUrl: FS_URL,
    authSuccessTimestamp: authTs,
    consoleErrors: [
      { consoleId: 1, screen: 'auth', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 500 },
      { consoleId: 2, screen: 'auth', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 600 },
    ],
    commitRequests: [
      { reqId: 1, url: baseUrl, timestamp: authTs + 300, status: 200, writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
      { reqId: 2, url: baseUrl, timestamp: authTs + 400, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
    ],
  });
  assert.equal(res3.separatedNotes409.length, 1, 'Case (iii): first line separated');
  assert.equal(res3.countedErrors.length, 1, 'Case (iii): second line must still be counted');
  assert.equal(res3.countedErrors[0].classificationReason, 'B_non_unique_or_missing_409_response');
  assert.equal(res3.countedErrors[0].candidateCountB, 0);

  // (iv) Two 409 responses both candidates for one console line -> still counted
  const res4 = classifyConsoleErrors({
    fsUrl: FS_URL,
    authSuccessTimestamp: authTs,
    consoleErrors: [{ consoleId: 1, screen: 'auth', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 600 }],
    commitRequests: [
      { reqId: 1, url: baseUrl, timestamp: authTs + 300, status: 200, writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
      { reqId: 2, url: baseUrl, timestamp: authTs + 400, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
      { reqId: 3, url: baseUrl, timestamp: authTs + 500, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
    ],
  });
  assert.equal(res4.separatedNotes409.length, 0, 'Case (iv): ambiguous 2 candidates must not be separated');
  assert.equal(res4.countedErrors.length, 1, 'Case (iv): ambiguous 2 candidates must be counted');
  assert.equal(res4.countedErrors[0].candidateCountB, 2);

  // (v) 409 commit has an extra write element not in 2xx commit -> still counted
  const extraWrite = { update: { name: `projects/${PROJECT_ID}/databases/(default)/documents/users/u1/notes/note-extra`, fields: { id: { stringValue: 'note-extra' } } } };
  const res5 = classifyConsoleErrors({
    fsUrl: FS_URL,
    authSuccessTimestamp: authTs,
    consoleErrors: [{ consoleId: 1, screen: 'auth', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 500 }],
    commitRequests: [
      { reqId: 1, url: baseUrl, timestamp: authTs + 300, status: 200, writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
      { reqId: 2, url: baseUrl, timestamp: authTs + 400, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [makeNotesWrite('u1', 'note-1'), extraWrite], stackFrames: notesStack },
    ],
  });
  assert.equal(res5.separatedNotes409.length, 0, 'Case (v): extra write in 409 must not be separated');
  assert.equal(res5.countedErrors.length, 1, 'Case (v): extra write in 409 must be counted');
  assert.equal(res5.countedErrors[0].classificationReason, 'C_fingerprint_mismatch');
  assert.equal(res5.countedErrors[0].details.conditionC.writeCountMatch, false);

  // (vi) 409 occurs outside 10s window -> still counted
  const res6 = classifyConsoleErrors({
    fsUrl: FS_URL,
    authSuccessTimestamp: authTs,
    consoleErrors: [{ consoleId: 1, screen: 'dashboard', text: 'Failed to load resource: the server responded with a status of 409 (Conflict)', locationUrl: baseUrl, timestamp: authTs + 10050 }],
    commitRequests: [
      { reqId: 1, url: baseUrl, timestamp: authTs + 9950, status: 200, writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
      { reqId: 2, url: baseUrl, timestamp: authTs + 10001, status: 409, firestoreErrorCode: 'ALREADY_EXISTS', writes: [makeNotesWrite('u1', 'note-1')], stackFrames: notesStack },
    ],
  });
  assert.equal(res6.separatedNotes409.length, 0, 'Case (vi): outside 10s window must not be separated');
  assert.equal(res6.countedErrors.length, 1, 'Case (vi): outside 10s window must be counted');
  assert.equal(res6.countedErrors[0].classificationReason, 'D_outside_10s_auth_window');

  console.log('SELF_TEST: PASS (6/6 cases (i)-(vi) verified)');
}

function resolveFirebaseCli() {
  const candidates = [
    process.env.FIREBASE_CLI_PATH,
    join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return { bin: process.execPath, prefixArgs: [candidate] };
  }
  const whichCmd = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(whichCmd, ['firebase'], { encoding: 'utf8' });
  if (res.status === 0 && res.stdout.trim()) {
    return { bin: res.stdout.trim().split(/\r?\n/)[0], prefixArgs: [] };
  }
  return null;
}

function checkJavaRuntime() {
  const res = spawnSync('java', ['-version'], { encoding: 'utf8' });
  return {
    ok: res.status === 0,
    output: [res.stdout, res.stderr, res.error?.message].filter(Boolean).join(' ').trim(),
  };
}

function killProc(proc) {
  if (!proc?.pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function isReachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return res.status > 0;
  } catch {
    return false;
  }
}

async function waitForCheck(label, fn, timeoutMs = 45000, getLogs = () => '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 350));
  }
  const extra = getLogs();
  throw new Error(`Timed out waiting for ${label}${extra ? `\nLogs:\n${extra}` : ''}`);
}

async function seedEmulatorData() {
  for (const u of [USER_GRAY, USER_NEG]) {
    const authRes = await fetch(`${AUTH_URL}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localId: u.uid,
        email: u.email,
        password: PASSWORD,
        emailVerified: true,
      }),
    });
    assert.equal(authRes.ok, true, `Seed Auth ${u.email} failed: ${await authRes.text()}`);
  }

  const patchDoc = async (path, fields) => {
    const res = await fetch(`${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${path}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    assert.equal(res.ok, true, `Seed FS ${path} failed: ${await res.text()}`);
  };

  await patchDoc('settings/auth', {
    schemaVersion: { integerValue: '2' },
    bypassGrayCode: { booleanValue: false },
  });
  for (const u of [USER_GRAY, USER_NEG]) {
    await patchDoc(`users/${u.uid}`, {
      uid: { stringValue: u.uid },
      email: { stringValue: u.email },
      username: { stringValue: u.email.split('@')[0] },
    });
    await patchDoc(`user_access/${u.uid}`, {
      uid: { stringValue: u.uid },
      email: { stringValue: u.email },
      code: { stringValue: u.code },
    });
    await patchDoc(`authorized_emails/${u.email}`, {
      email: { stringValue: u.email },
      code: { stringValue: u.code },
      addedBy: { stringValue: u.uid },
    });
  }
}

async function runAuthenticatedCatalogSmoke() {
  const manifestPath = join(process.cwd(), '.local', 'sql-dbs', 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const expectedIds = (manifest.databases || []).map((d) => d.id).sort();
  assert.equal(expectedIds.length, 3, `Expected 3 databases in manifest.json, got ${expectedIds.length}`);

  const authRes = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-e2e-dummy-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: USER_GRAY.email, password: PASSWORD, returnSecureToken: true }),
    }
  );
  assert.equal(authRes.ok, true, `Auth REST signInWithPassword failed with status ${authRes.status}`);
  const authJson = await authRes.json();
  const idToken = authJson.idToken;
  assert.ok(typeof idToken === 'string' && idToken.length > 0, 'Missing idToken from Auth emulator');

  const catRes = await fetch(`${WORKER_URL}/v1/sql-dbs`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Origin: BASE_URL,
    },
  });
  assert.equal(catRes.status, 200, `GET /v1/sql-dbs expected 200, got ${catRes.status}`);
  const catJson = await catRes.json();
  const actualIds = (catJson.databases || []).map((d) => d.id).sort();
  assert.deepEqual(actualIds, expectedIds, `Catalog IDs mismatch: expected ${expectedIds.join(',')}, got ${actualIds.join(',')}`);
  console.log(`Authenticated Wrangler /v1/sql-dbs smoke: PASS (status=200, databases=${actualIds.join(',')})`);
}

async function installTestCommitInstrumentation(context) {
  await context.addInitScript(() => {
    window.__zcCommitStacks = [];
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (url.includes('/documents:commit')) {
        window.__zcCommitStacks.push({ url, ts: Date.now(), stack: new Error().stack || '' });
      }
      return origFetch(input, init);
    };
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__zcUrl = String(url || '');
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (this.__zcUrl && this.__zcUrl.includes('/documents:commit')) {
        window.__zcCommitStacks.push({ url: this.__zcUrl, ts: Date.now(), stack: new Error().stack || '' });
      }
      return origSend.call(this, body);
    };
  });
}

function attachNetworkAndConsoleCollectors(context, page, getScreen) {
  const consoleErrors = [];
  const pageErrors = [];
  const commitRequests = [];
  const reqMap = new Map();
  let nextReqId = 1;
  let nextConsoleId = 1;
  let authSuccessTimestamp = null;
  let authEndpointPath = null;

  context.on('request', (req) => {
    const url = req.url();
    if (url.startsWith(FS_URL) && url.includes('/documents:commit')) {
      const reqId = nextReqId++;
      let writes = [];
      try {
        const parsed = JSON.parse(req.postData() || '{}');
        writes = Array.isArray(parsed.writes) ? parsed.writes : [];
      } catch {
        writes = [];
      }
      const rec = {
        reqId,
        url,
        timestamp: Date.now(),
        status: null,
        firestoreErrorCode: null,
        writes,
        stackFrames: [],
      };
      reqMap.set(req, rec);
      commitRequests.push(rec);
    }
  });

  context.on('response', async (res) => {
    const url = res.url();
    if (url.startsWith(AUTH_URL) && url.includes('signInWithPassword') && res.status() >= 200 && res.status() < 300) {
      authSuccessTimestamp = Date.now();
      try {
        authEndpointPath = new URL(url).pathname;
      } catch {
        authEndpointPath = url;
      }
    }
    const rec = reqMap.get(res.request());
    if (rec) {
      rec.status = res.status();
      rec.timestamp = Date.now();
      if (rec.status === 409) {
        try {
          const bodyJson = await res.json();
          rec.firestoreErrorCode = bodyJson?.error?.status || 'HTTP_409';
        } catch {
          rec.firestoreErrorCode = 'HTTP_409';
        }
      }
    }
  });

  page.on('pageerror', (e) => {
    pageErrors.push({ screen: getScreen(), message: e.message, timestamp: Date.now() });
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      const locationUrl = msg.location()?.url || '';
      if (text.includes('ERR_BLOCKED_BY_CLIENT')) return;
      consoleErrors.push({
        consoleId: nextConsoleId++,
        screen: getScreen(),
        text,
        locationUrl,
        timestamp: Date.now(),
      });
    }
  });

  return {
    getAuthInfo: () => ({ authSuccessTimestamp, authEndpointPath }),
    async finalize(p) {
      const rawStacks = await p.evaluate(() => window.__zcCommitStacks || []).catch(() => []);
      const usedStackIdx = new Set();
      for (const rec of commitRequests) {
        let bestIdx = -1;
        let bestDelta = Infinity;
        for (let i = 0; i < rawStacks.length; i += 1) {
          if (usedStackIdx.has(i)) continue;
          if (rawStacks[i].url === rec.url) {
            const delta = Math.abs(rawStacks[i].ts - rec.timestamp);
            if (delta < bestDelta) {
              bestDelta = delta;
              bestIdx = i;
            }
          }
        }
        if (bestIdx !== -1) {
          usedStackIdx.add(bestIdx);
          rec.stackFrames = stripStackToFileLines(rawStacks[bestIdx].stack);
        }
      }
      return { consoleErrors, pageErrors, commitRequests, authSuccessTimestamp, authEndpointPath };
    },
  };
}

async function setupContextRouting(context) {
  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    let parsed;
    try {
      parsed = new URL(reqUrl);
    } catch {
      await route.continue();
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      await route.continue();
      return;
    }
    const host = parsed.hostname.toLowerCase();
    if (LOOPBACK_HOSTS.has(host)) {
      await route.continue();
      return;
    }
    if (STATIC_C_HOSTS.has(host)) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.abort('blockedbyclient');
  });
}

async function runLiveNegativeTest(browser) {
  const negContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await installTestCommitInstrumentation(negContext);
  await setupContextRouting(negContext);
  const negPage = await negContext.newPage();
  negPage.setDefaultTimeout(20000);
  let negScreen = 'neg-auth';
  const collector = attachNetworkAndConsoleCollectors(negContext, negPage, () => negScreen);

  try {
    await negPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await negPage.fill('input[type="email"]', USER_NEG.email);
    await negPage.click('button[type="submit"]');
    await negPage.waitForSelector('input[type="password"]', { timeout: 15000 });
    await negPage.fill('input[type="password"]', PASSWORD);
    await negPage.click('button[type="submit"]');
    await negPage.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });
    await negPage.waitForTimeout(1500);

    negScreen = 'neg-probe';
    const negDocId = `neg-${Date.now()}`;
    const docPath = `projects/${PROJECT_ID}/databases/(default)/documents/_e2e_409_neg_test/${negDocId}`;
    const commitUrl = `${FS_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit?key=neg-probe`;

    const statuses = await negPage.evaluate(async ({ url, docName }) => {
      const payload = JSON.stringify({
        writes: [{
          update: { name: docName, fields: { probe: { stringValue: 'neg' } } },
          currentDocument: { exists: false },
        }],
      });
      const r1 = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: payload,
      });
      const r2 = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: payload,
      });
      return [r1.status, r2.status];
    }, { url: commitUrl, docName: docPath });

    assert.equal(statuses[0], 200, `Live negative commit 1 expected 200, got ${statuses[0]}`);
    assert.equal(statuses[1], 409, `Live negative commit 2 expected 409, got ${statuses[1]}`);
    await negPage.waitForTimeout(200);

    const data = await collector.finalize(negPage);
    const negProbeErrors = data.consoleErrors.filter((e) => e.screen === 'neg-probe');
    assert.equal(negProbeErrors.length, 1, `Expected 1 console error from negative 409 probe, got ${negProbeErrors.length}`);

    const classified = classifyConsoleErrors({
      consoleErrors: negProbeErrors,
      commitRequests: data.commitRequests,
      fsUrl: FS_URL,
      authSuccessTimestamp: data.authSuccessTimestamp,
    });
    assert.equal(classified.separatedNotes409.length, 0, 'Live negative 409 must NOT be separated');
    assert.equal(classified.countedErrors.length, 1, 'Live negative 409 must stay in countedErrors');
    assert.equal(classified.countedErrors[0].candidateCountB, 1, 'Live negative 409 must match 1-to-1 on B');
    assert.equal(classified.countedErrors[0].classificationReason, 'D_missing_notes_provenance', 'Live negative 409 must fail D');

    console.log(
      `Live negative 409 test: PASS (status1=${statuses[0]}, status2=${statuses[1]}, doc=${redactDocPath(docPath)}, B=1-to-1, C=matched, D=false -> counted as console error)`
    );
  } finally {
    await negContext.close().catch(() => {});
  }
}

// Approved content for expectation sets, parsed independently of the app code:
// the original source Markdown (5 columns) and the owner-approved examples file (Example column).
const CS_SOURCE_MD = process.env.CS_SOURCE_MD || '/Users/zero/Downloads/sql-commands-cheatsheet-by-lecture.md';
const CS_EXAMPLES_MD = new URL('../../docs/database-cheatsheet/sql-commands-examples.md', import.meta.url);
const CS_EXPECTED_JSON = new URL('../../docs/database-cheatsheet/sql-commands-examples.expected.json', import.meta.url);
const CS_EXAMPLES_SHA256 = '80868588d8e35f76f123466067fa6215df8c503b2048d8d745001a62d67fda19';
const CS_SOURCE_SHA256 = '03bd5db30a0e7a7bdad68da5de4ad47988f117ae40c8e03d2341523b3160aebc';
const CS_EXAMPLE_ONLY_QUERY = 'DemoCourse';

function splitMdRow(line) {
  const inner = line.trim().slice(1, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && inner[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (inner[i] === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += inner[i];
  }
  cells.push(cur.trim());
  return cells;
}

function loadApprovedCheatsheetRows() {
  const sourceRaw = readFileSync(CS_SOURCE_MD);
  assert.equal(createHash('sha256').update(sourceRaw).digest('hex'), CS_SOURCE_SHA256, 'Source Markdown SHA-256 differs from the approved source');
  const examplesRaw = readFileSync(CS_EXAMPLES_MD);
  assert.equal(createHash('sha256').update(examplesRaw).digest('hex'), CS_EXAMPLES_SHA256, 'Examples Markdown SHA-256 differs from the approved file');

  const rows = new Map();
  let lec = null;
  for (const line of sourceRaw.toString('utf8').split(/\r?\n/)) {
    const h = /^## Lecture (\d{2}):/.exec(line.trim());
    if (h) {
      lec = h[1];
      continue;
    }
    if (lec && /^\|\s*\d+\s*\|/.test(line)) {
      const c = splitMdRow(line);
      if (lec === '11' && c[0] === '18') c[3] = c[3].replace('1\u201312', '1-12');
      rows.set(`lec${lec}-${c[0]}`, { sourceCells: c.slice(0, 5) });
    }
  }
  for (const line of examplesRaw.toString('utf8').split(/\r?\n/)) {
    if (!/^\|\s*\d{2}\s*\|/.test(line)) continue;
    const c = splitMdRow(line);
    const row = rows.get(`lec${c[0]}-${c[1]}`);
    assert.ok(row, `Examples row lec${c[0]}-${c[1]} not in source`);
    row.example = c[3].replaceAll('<br>', '\n');
    row.verification = c[5];
  }
  assert.equal(rows.size, 101, 'Expected 101 approved rows');
  for (const [key, row] of rows) assert.ok(row.example, `Approved row ${key} has no example`);
  return rows;
}

const HIDDEN_SECTION_IDS = new Set(['lec10']);

function expectedMatchKeys(rows, query) {
  const q = query.toLowerCase();
  return [...rows]
    .filter(([key, r]) => {
      const sectionId = key.split('-')[0];
      if (HIDDEN_SECTION_IDS.has(sectionId)) return false;
      return [...r.sourceCells, r.example].some((cell) => cell.toLowerCase().includes(q));
    })
    .map(([key]) => key)
    .sort();
}

async function visibleRowKeys(scope) {
  const ids = await scope.locator('[data-testid^="db-cs-row-"]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-testid').replace('db-cs-row-', ''))
  );
  return ids.sort();
}

async function runCheatsheetAssertions(page, scope, placeKey, screenshotDir, approvedRows) {
  const view = scope.locator('[data-testid="database-cheatsheet-view"]');
  await view.waitFor({ state: 'visible', timeout: 15000 });

  const visibleApprovedRows = new Map(
    [...approvedRows].filter(([key]) => !HIDDEN_SECTION_IDS.has(key.split('-')[0]))
  );
  assert.equal(visibleApprovedRows.size, 100, 'Expected 100 approved rows after hiding Lecture 10');

  // 1. Structure: always-expanded command rows (0 cards, 4 sections, 100 articles, lec10 hidden, no collapse controls)
  assert.equal(await scope.locator('[data-testid^="db-cs-card-"]').count(), 0, `${placeKey}: expected 0 cards`);
  assert.equal(await scope.locator('#db-cs-cmd-ref-heading').count(), 0, `${placeKey}: #db-cs-cmd-ref-heading must be removed`);
  assert.equal(await scope.locator('.zc-db-cs-table-caption').count(), 0, `${placeKey}: .zc-db-cs-table-caption must be removed`);
  assert.equal(await scope.locator('[data-testid^="db-cs-table-"]').count(), 0, `${placeKey}: table scroller must be removed`);
  assert.equal(await scope.locator('.zc-db-cs-row-btn').count(), 0, `${placeKey}: .zc-db-cs-row-btn must be removed`);
  assert.equal(
    await scope.locator('[data-testid="db-cs-command-reference"] [aria-expanded]').count(),
    0,
    `${placeKey}: [aria-expanded] must be removed from command reference`
  );
  assert.equal(
    await scope.locator('article[data-testid^="db-cs-row-"] [hidden]').count(),
    0,
    `${placeKey}: no [hidden] element allowed inside command articles`
  );
  assert.equal(await scope.locator('.zc-db-cs-row-explain-body').count(), 0, `${placeKey}: .zc-db-cs-row-explain-body must be removed`);

  // Lecture 10 hidden
  assert.equal(await scope.locator('[data-testid="db-cs-filter-lec10"]').count(), 0, `${placeKey}: lec10 filter pill must not render`);
  assert.equal(await scope.locator('[data-testid="db-cs-section-lec10"]').count(), 0, `${placeKey}: lec10 section must not render`);
  assert.equal(await scope.locator('[data-testid="db-cs-row-lec10-1"]').count(), 0, `${placeKey}: lec10-1 row must not render`);

  assert.equal(await scope.locator('[data-testid^="db-cs-section-"]').count(), 4, `${placeKey}: expected 4 lecture sections`);
  assert.equal(await scope.locator('article[data-testid^="db-cs-row-"]').count(), 100, `${placeKey}: expected 100 command articles`);
  assert.deepEqual(await visibleRowKeys(scope), [...visibleApprovedRows.keys()].sort(), `${placeKey}: rendered row set must match visibleApprovedRows`);

  const rowContract = await scope.locator('article[data-testid^="db-cs-row-"]').evaluateAll((articles) =>
    articles.map((art) => {
      const box = art.querySelector('[data-testid^="db-cs-example-"]');
      const code = box?.querySelector('pre.zc-db-cs-example-pre code');
      const rect = box ? box.getBoundingClientRect() : null;
      const boxVisible = Boolean(
        box &&
        (typeof box.checkVisibility === 'function' ? box.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true) &&
        rect && rect.width > 0 && rect.height > 0
      );
      return {
        id: art.getAttribute('data-testid'),
        boxVisible,
        codeText: code?.textContent ?? null,
      };
    })
  );
  assert.equal(rowContract.length, 100, `${placeKey}: expected 100 row contracts`);
  for (const r of rowContract) {
    const key = r.id.replace('db-cs-row-', '');
    assert.ok(r.boxVisible, `${placeKey}: ${r.id} example block must be visible without click`);
    assert.equal(r.codeText, visibleApprovedRows.get(key).example, `${placeKey}: ${r.id} example textContent mismatch`);
  }

  // 2. Inline formatting (Option 1: lec09-9 code, lec09-4 strong, lec09-12 code /* comment */ & 0 em) + Vietnamese badge + SQL highlighting
  const lec09Row9Text = await scope.locator('[data-testid="db-cs-row-lec09-9"]').innerText();
  assert.ok(lec09Row9Text.includes('ORDER BY <col> [ASC | DESC]'), `${placeKey}: lec09-9 missing expected ORDER BY text`);
  assert.equal(lec09Row9Text.includes('\\'), false, `${placeKey}: lec09-9 must not show backslash`);
  assert.ok((await scope.locator('[data-testid="db-cs-row-lec09-9"] code').count()) >= 1, `${placeKey}: expected <code> in lec09-9`);
  assert.ok((await scope.locator('[data-testid="db-cs-row-lec09-4"] strong').count()) >= 1, `${placeKey}: expected <strong> in lec09-4`);
  const lec09Row12CodeText = await scope.locator('[data-testid="db-cs-row-lec09-12"] .zc-db-cs-row-cmd code').innerText();
  assert.ok(lec09Row12CodeText.includes('/* comment */'), `${placeKey}: lec09-12 missing /* comment */ <code>`);
  assert.equal(await scope.locator('[data-testid="db-cs-command-reference"] em').count(), 0, `${placeKey}: expected 0 <em> across visible 100 rows`);

  // Vietnamese badge ("Không chạy trong SQL Playground") on exact 18 rows; no lec12-7; no "T-SQL only" / "Moodle"
  assert.equal(await scope.locator('[data-testid="db-cs-tsql-only-lec12-7"]').count(), 0, `${placeKey}: lec12-7 must not have badge`);
  const tsqlLabelKeys = (
    await scope
      .locator('[data-testid^="db-cs-tsql-only-"]')
      .evaluateAll((els) => els.map((el) => `${el.getAttribute('data-testid').replace('db-cs-tsql-only-', '')}|${el.textContent.trim()}`))
  ).sort();
  const expectedBadgeRows = [...visibleApprovedRows]
    .filter(([, r]) => r.verification === 'sqlserver_verified' || r.verification === 'doc_only')
    .map(([key]) => `${key}|Không chạy trong SQL Playground`)
    .sort();
  assert.equal(expectedBadgeRows.length, 18, 'Expected 18 badge rows after Dot 2 update');
  assert.deepEqual(tsqlLabelKeys, expectedBadgeRows, `${placeKey}: badge set must match approved verification`);
  const fullViewText = await view.evaluate((el) => el.textContent || '');
  assert.equal(fullViewText.includes('T-SQL only'), false, `${placeKey}: view must not contain "T-SQL only"`);
  assert.equal(fullViewText.includes('Moodle'), false, `${placeKey}: view must not mention "Moodle"`);

  // SQL Syntax highlighting on lec11-30 directly visible (keyword, fn, string, number)
  for (const tokCls of ['.zc-sql-tok-keyword', '.zc-sql-tok-fn', '.zc-sql-tok-string', '.zc-sql-tok-number']) {
    assert.ok(
      (await scope.locator(`[data-testid="db-cs-example-lec11-30"] pre code ${tokCls}`).count()) >= 1,
      `${placeKey}: lec11-30 missing syntax token span ${tokCls}`
    );
  }

  // 3. Search PATINDEX -> exact rows computed from visibleApprovedRows, including lec11-28
  const searchInput = scope.locator('[data-testid="db-cs-search-input"]');
  assert.equal(
    await searchInput.getAttribute('placeholder'),
    'Filter SQL commands (Lectures 08-12)...',
    `${placeKey}: unexpected search placeholder`
  );
  const expectedPatindex = expectedMatchKeys(approvedRows, 'PATINDEX');
  assert.ok(expectedPatindex.includes('lec11-28'), 'Approved PATINDEX match set must contain lec11-28');
  await searchInput.fill('PATINDEX');
  assert.deepEqual(await visibleRowKeys(scope), expectedPatindex, `${placeKey}: PATINDEX row set differs`);
  assert.equal(await scope.locator('.zc-empty-state').count(), 0, `${placeKey}: PATINDEX must not show empty state`);

  // 4. Search #Course (excluding lec10), search lec10-only phrase "3 bộ bài tập" -> empty state, nonsense -> Reset restores 100
  const expectedExampleOnly = expectedMatchKeys(approvedRows, CS_EXAMPLE_ONLY_QUERY);
  assert.ok(expectedExampleOnly.length >= 2, `Example-only query ${CS_EXAMPLE_ONLY_QUERY} must match >= 2 approved rows`);
  for (const key of expectedExampleOnly) {
    const r = approvedRows.get(key);
    assert.equal(
      r.sourceCells.some((cell) => cell.toLowerCase().includes(CS_EXAMPLE_ONLY_QUERY.toLowerCase())),
      false,
      `${CS_EXAMPLE_ONLY_QUERY} must occur only in Example (found in source columns of ${key})`
    );
  }
  await searchInput.fill(CS_EXAMPLE_ONLY_QUERY);
  assert.deepEqual(await visibleRowKeys(scope), expectedExampleOnly, `${placeKey}: ${CS_EXAMPLE_ONLY_QUERY} row set differs`);

  await searchInput.fill('3 bộ bài tập');
  await scope.locator('.zc-empty-state').waitFor({ state: 'visible' });
  await scope.locator('.zc-empty-state button:has-text("Reset Filters")').click();
  assert.equal(await scope.locator('[data-testid^="db-cs-row-"]').count(), 100, `${placeKey}: Reset Filters must restore 100 rows`);

  await searchInput.fill('__NO_SUCH_SQL_CMD_XYZ__');
  await scope.locator('.zc-empty-state').waitFor({ state: 'visible' });
  await scope.locator('.zc-empty-state button:has-text("Reset Filters")').click();
  assert.equal(await scope.locator('[data-testid^="db-cs-row-"]').count(), 100, `${placeKey}: Reset Filters must restore 100 rows`);

  // 5. Select Lec 12 -> 1 section with 25 rows
  await scope.locator('[data-testid="db-cs-filter-lec12"]').click();
  assert.equal(await scope.locator('[data-testid^="db-cs-section-"]').count(), 1, `${placeKey}: lec12 must show 1 section`);
  assert.equal(await scope.locator('[data-testid="db-cs-section-lec12"]').count(), 1, `${placeKey}: lec12 section missing`);
  assert.equal(await scope.locator('[data-testid^="db-cs-row-"]').count(), 25, `${placeKey}: lec12 must show 25 rows`);
  assert.equal(await scope.locator('.zc-empty-state').count(), 0, `${placeKey}: lec12 must not show empty state`);
  await scope.locator('[data-testid="db-cs-filter-all"]').click();

  // 6. No type filter; lecture pills are exactly All + Lec 08, 09, 11, 12
  for (const label of ['All Types', 'Runnable in SQL Playground', 'T-SQL only', 'Concept / Modeling']) {
    assert.equal(await scope.locator(`button.zc-cs-pill:has-text("${label}")`).count(), 0, `${placeKey}: type filter "${label}" must be gone`);
  }
  const pillIds = await scope.locator('button.zc-cs-pill').evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
  assert.deepEqual(
    pillIds,
    ['db-cs-filter-all', 'db-cs-filter-lec08', 'db-cs-filter-lec09', 'db-cs-filter-lec11', 'db-cs-filter-lec12'],
    `${placeKey}: lecture pills must be All + Lec 08, 09, 11, 12`
  );
  assert.equal((await scope.locator('[data-testid="db-cs-filter-all"]').innerText()).trim(), 'All', `${placeKey}: All button must not have count`);

  // 7. Copy buttons: click directly without opening, clipboard matches exact approved example
  const multiLineKey = [...visibleApprovedRows].find(([, r]) => r.example.includes('\n'))?.[0];
  assert.ok(multiLineKey, 'Approved content must contain a multi-line example');
  const copyKeys = [...new Set([multiLineKey, 'lec11-28', 'lec12-8'])];
  assert.ok(copyKeys.length >= 3, 'Need at least 3 copy rows');
  for (const key of copyKeys) {
    const [sectionId, no] = key.split('-');
    const lectureNo = sectionId.replace('lec', '');
    const btn = scope.locator(`[data-testid="db-cs-copy-${key}"]`);
    assert.equal(await btn.isVisible(), true, `${placeKey}: copy button for ${key} must be visible`);
    assert.equal(await btn.getAttribute('aria-label'), `Copy example Lecture ${lectureNo} No ${no}`, `${placeKey}: copy aria-label for ${key}`);
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await btn.click();
    await page.waitForFunction((want) => navigator.clipboard.readText().then((t) => t === want), visibleApprovedRows.get(key).example, { timeout: 3000 })
      .catch(() => {});
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(clip, visibleApprovedRows.get(key).example, `${placeKey}: clipboard for ${key} differs from approved example`);
  }
  console.log(`[COPY] ${placeKey}: ${copyKeys.join(', ')} (multi-line: ${multiLineKey})`);

  // 8. Keyboard navigation: Tab from search input across 5 filter pills lands directly on db-cs-copy-lec08-1 with visible focus ring
  await searchInput.focus();
  let pillTabs = 0;
  let reachedCopy = false;
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press('Tab');
    const activeInfo = await page.evaluate(() => ({
      testId: document.activeElement?.getAttribute('data-testid') || null,
      isPill: Boolean(document.activeElement?.classList?.contains('zc-cs-pill')),
      outlineStyle: document.activeElement ? getComputedStyle(document.activeElement).outlineStyle : '',
    }));
    if (activeInfo.isPill) {
      pillTabs += 1;
      continue;
    }
    if (activeInfo.testId === 'db-cs-copy-lec08-1') {
      assert.equal(pillTabs, 5, `${placeKey}: expected 5 filter pills between search input and first copy button, got ${pillTabs}`);
      assert.notEqual(activeInfo.outlineStyle, 'none', `${placeKey}: focus ring must be visible on copy button`);
      reachedCopy = true;
    }
    break;
  }
  assert.ok(reachedCopy, `${placeKey}: Tab from search across 5 pills did not land on db-cs-copy-lec08-1`);

  // 9. Responsive 1440 / 375 / 320 px: 3-layer no horizontal overflow, single .zc-db-cs-row-explain visible at all 3 viewports
  const viewports = [
    { name: '1440', width: 1440, height: 900 },
    { name: '375', width: 375, height: 812 },
    { name: '320', width: 320, height: 812 },
  ];
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(180);
    await scope.locator('[data-testid="db-cs-row-lec11-2"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);

    const layoutCheck = await page.evaluate(({ isModal, modalSel }) => {
      const pageOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      let modalOverflow = false;
      if (isModal) {
        const modalBody = document.querySelector(`${modalSel} .zc-midterm-modal-body`);
        if (!modalBody) return { error: 'Missing .zc-midterm-modal-body' };
        modalOverflow = modalBody.scrollWidth > modalBody.clientWidth + 1;
      }
      const exampleFailures = [];
      for (const k of ['lec11-2', 'lec11-6', 'lec11-28']) {
        const box = document.querySelector(`[data-testid="db-cs-example-${k}"]`);
        const pre = box?.querySelector('pre.zc-db-cs-example-pre');
        if (!box || !pre) {
          exampleFailures.push(`${k}: missing box/pre`);
          continue;
        }
        const rect = box.getBoundingClientRect();
        if (rect.left < -1 || rect.right > window.innerWidth + 1) {
          exampleFailures.push(`${k}: rect [${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] outside viewport 0..${window.innerWidth}`);
        }
      }
      for (const pre of document.querySelectorAll('pre.zc-db-cs-example-pre')) {
        if (pre.scrollWidth > pre.clientWidth + 1) {
          const id = pre.closest('[data-testid]')?.getAttribute('data-testid') || 'pre';
          exampleFailures.push(`${id}: pre scrollWidth ${pre.scrollWidth} > clientWidth ${pre.clientWidth}`);
          break;
        }
      }
      const explain = document.querySelector('[data-testid="db-cs-row-lec11-2"] .zc-db-cs-row-explain');
      const explainVisible = Boolean(
        explain &&
        explain.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        explain.getBoundingClientRect().height > 0
      );
      return {
        pageOverflow,
        modalOverflow,
        exampleFailures,
        explainVisible,
      };
    }, { isModal: placeKey !== 'dashboard', modalSel: placeKey === 'midterm-modal' ? '[data-testid="midterm-cheatsheet-modal"]' : '[data-testid="db-test-cheatsheet-modal"]' });

    assert.equal(layoutCheck.error, undefined, `${placeKey}@${vp.name}: ${layoutCheck.error}`);
    assert.equal(layoutCheck.pageOverflow, false, `${placeKey}@${vp.name}: page horizontal overflow`);
    assert.equal(layoutCheck.modalOverflow, false, `${placeKey}@${vp.name}: modal body horizontal overflow`);
    assert.deepEqual(layoutCheck.exampleFailures, [], `${placeKey}@${vp.name}: example box/pre overflow: ${layoutCheck.exampleFailures.join('; ')}`);
    assert.equal(layoutCheck.explainVisible, true, `${placeKey}@${vp.name}: .zc-db-cs-row-explain must be visible`);

    await scope.locator('[data-testid="db-cs-row-lec11-28"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    const shotPath = join(screenshotDir, `${placeKey}-${vp.name}.png`);
    await page.screenshot({ path: shotPath, fullPage: false });
    console.log(`[SCREENSHOT] ${placeKey}@${vp.name}: ${shotPath}`);
  }

  if (placeKey === 'dashboard') {
    await page.setViewportSize({ width: 1440, height: 900 });
    await scope.locator('[data-testid="db-cs-row-lec11-28"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    for (const theme of ['midnight', 'daylight', 'oceanic', 'blush', 'carbon', 'amber']) {
      await page.evaluate((t) => { document.body.className = `theme-${t}`; }, theme);
      await page.waitForTimeout(180);
      const themeShot = join(screenshotDir, `dashboard-1440-theme-${theme}.png`);
      await page.screenshot({ path: themeShot, fullPage: false });
      console.log(`[SCREENSHOT] dashboard@1440 (${theme}): ${themeShot}`);
    }
    await page.evaluate(() => { document.body.className = 'theme-midnight'; });
  }

  await page.setViewportSize({ width: 1440, height: 900 });
}

function selectPlaygroundRerunKeys(approvedRows) {
  const lec08 = [];
  const lec12 = [];
  for (const [key, r] of approvedRows) {
    if (r.verification !== 'sqlite_verified' || !r.example.includes('DROP TABLE IF EXISTS')) continue;
    const [sec, noStr] = key.split('-');
    const no = Number(noStr);
    if (sec === 'lec08') lec08.push({ key, no });
    if (sec === 'lec12') lec12.push({ key, no });
  }
  lec08.sort((a, b) => a.no - b.no);
  lec12.sort((a, b) => a.no - b.no);
  const pickFrom = (arr, preferredKey) => arr.find((x) => x.key === preferredKey)?.key || arr[0]?.key || null;
  if (lec08.length > 0 && lec12.length > 0) {
    return [pickFrom(lec08, 'lec08-2'), pickFrom(lec12, 'lec12-24')];
  }
  const combined = [...lec08, ...lec12].map((x) => x.key);
  return combined.slice(0, 2);
}

function assertUiTableMatchesExpected(actualRs, expected, label) {
  if (expected.compare === 'scalar') {
    assert.equal(actualRs.rows.length, 1, `${label}: scalar expects 1 row, got ${actualRs.rows.length}`);
    assert.equal(actualRs.rows[0].length, 1, `${label}: scalar expects 1 col, got ${actualRs.rows[0].length}`);
    assert.equal(String(actualRs.rows[0][0] ?? ''), String(expected.value ?? ''), `${label}: scalar value mismatch`);
    return;
  }
  if (expected.columns) {
    assert.deepEqual(actualRs.columns, expected.columns, `${label}: column names mismatch`);
  }
  const normRow = (row) => row.map((v) => (v === null || v === undefined ? null : String(v)));
  const actualRows = actualRs.rows.map(normRow);
  const wantRows = expected.value.map(normRow);
  if (expected.compare === 'ordered') {
    assert.deepEqual(actualRows, wantRows, `${label}: ordered rows mismatch`);
    return;
  }
  assert.equal(expected.compare, 'multiset', `${label}: unsupported compare mode ${expected.compare}`);
  const sortKey = (r) => JSON.stringify(r);
  assert.deepEqual([...actualRows].sort((a, b) => sortKey(a).localeCompare(sortKey(b))), [...wantRows].sort((a, b) => sortKey(a).localeCompare(sortKey(b))), `${label}: multiset rows mismatch`);
}

async function runPlaygroundCopyRerunCheck(page, screenshotDir, approvedRows) {
  const expectedDoc = JSON.parse(readFileSync(CS_EXPECTED_JSON, 'utf8'));
  const expMap = new Map(expectedDoc.rows.map((r) => [`lec${String(r.lecture).padStart(2, '0')}-${r.no}`, r]));
  const rerunKeys = selectPlaygroundRerunKeys(approvedRows);
  assert.equal(rerunKeys.length, 2, `Expected 2 converted rows for Playground re-run check, got ${JSON.stringify(rerunKeys)}`);
  const selectAllKey = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';

  for (const key of rerunKeys) {
    const row = approvedRows.get(key);
    const exp = expMap.get(key);
    assert.ok(row && exp, `Missing row/expected for ${key}`);
    const dbId = exp.db === 'none' ? 'adventureworks' : exp.db;

    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(`[data-testid="db-cs-copy-${key}"]`, { timeout: 15000 });
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.click(`[data-testid="db-cs-copy-${key}"]`);
    await page.waitForFunction((want) => navigator.clipboard.readText().then((t) => t === want), row.example, { timeout: 3000 })
      .catch(() => {});
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied, row.example, `Copy->Playground(${key}): clipboard mismatch`);

    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'final', 'learn')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="sql-playground-view"]', { timeout: 20000 });
    await page.click(`[data-testid="sql-db-btn-${dbId}"]`);
    await page.waitForSelector(`[data-testid="sql-db-btn-${dbId}"] .zc-sql-dot.is-active`, { timeout: 45000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="sql-run-btn"]')?.disabled, null, { timeout: 30000 });

    await page.locator('[data-testid="sql-playground-view"] .cm-content').click();
    await page.keyboard.press(selectAllKey);
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(copied);

    for (const runNo of [1, 2]) {
      const prevMeta = await page.evaluate(() => document.querySelector('.zc-sql-resultset-meta')?.textContent || '');
      await page.click('[data-testid="sql-run-btn"]');
      await page.waitForFunction(
        ({ runIndex, oldMeta }) => {
          const btn = document.querySelector('[data-testid="sql-run-btn"]');
          if (!btn || btn.disabled) return false;
          if (document.body.innerText.includes('Executing query...')) return false;
          const hasErr = document.querySelectorAll('.zc-sql-msg.is-error').length > 0;
          const hasTbl = document.querySelectorAll('.zc-sql-table').length > 0;
          if (!hasErr && !hasTbl) return false;
          if (runIndex === 2) {
            const curMeta = document.querySelector('.zc-sql-resultset-meta')?.textContent || '';
            // Ensure React re-rendered the 2nd run or elapsed time/DOM is settled
            return Boolean(curMeta) && (curMeta !== oldMeta || !btn.disabled);
          }
          return true;
        },
        { runIndex: runNo, oldMeta: prevMeta },
        { timeout: 20000 }
      );
      await page.waitForTimeout(200);
      assert.equal(
        await page.locator('.zc-sql-msg.is-error').count(),
        0,
        `Copy->Playground(${key}) run ${runNo}: unexpected SQL error: ${await page.locator('.zc-sql-msg.is-error').allInnerTexts()}`
      );
      const actualRs = await page.evaluate(() => {
        const tables = document.querySelectorAll('.zc-sql-table');
        const tbl = tables[tables.length - 1];
        if (!tbl) return null;
        const columns = Array.from(tbl.querySelectorAll('thead th')).map((th) => th.textContent.trim());
        const rows = Array.from(tbl.querySelectorAll('tbody tr')).map((tr) =>
          Array.from(tr.querySelectorAll('td')).map((td) =>
            td.querySelector('.zc-sql-null-badge') ? null : td.textContent
          )
        );
        return { columns, rows };
      });
      assert.ok(actualRs, `Copy->Playground(${key}) run ${runNo}: missing result table`);
      assertUiTableMatchesExpected(actualRs, exp, `Copy->Playground(${key}) run ${runNo}`);
      const shotPath = join(screenshotDir, `playground-rerun-${key}-run${runNo}.png`);
      await page.screenshot({ path: shotPath, fullPage: false });
      console.log(`[SCREENSHOT] playground-rerun(${key})@run${runNo}: ${shotPath}`);
    }
  }
  console.log(`Copy -> Playground 2x rerun: PASS (${rerunKeys.join(', ')})`);
}

async function main() {
  if (process.argv.includes('--self-test')) {
    runClassifierSelfTests();
    return;
  }

  const firebaseCli = resolveFirebaseCli();
  const javaCheck = checkJavaRuntime();
  const chromeExists = existsSync(CHROME_PATH);
  const hasSqlDbs = existsSync(join(process.cwd(), '.local', 'sql-dbs', 'manifest.json'));
  let wranglerCli = null;
  let wranglerErr = null;
  try {
    wranglerCli = resolveLocalWranglerCli(process.cwd());
  } catch (err) {
    wranglerErr = err?.message || String(err);
  }

  const missingPrereqs = [];
  if (!firebaseCli) missingPrereqs.push('firebase CLI not found (PATH / FIREBASE_CLI_PATH)');
  if (!javaCheck.ok) missingPrereqs.push(`Java runtime unavailable: ${javaCheck.output || 'java -version failed'}`);
  if (!chromeExists) missingPrereqs.push(`Chrome binary not found at ${CHROME_PATH}`);
  if (!hasSqlDbs) missingPrereqs.push('Missing SQLite manifest: .local/sql-dbs/manifest.json');
  if (!wranglerCli) missingPrereqs.push(wranglerErr || 'wrangler CLI not found');

  if (!firebaseCli || !javaCheck.ok || !chromeExists) {
    console.error('[E2E] Environment prerequisites missing:');
    for (const msg of missingPrereqs) console.error(`  - ${msg}`);
    console.error('Dashboard Cheatsheet: NOT VERIFIED');
    console.error('Midterm Quiz Cheatsheet Modal: NOT VERIFIED');
    console.error('SQL Mock Test Cheatsheet Modal: NOT VERIFIED');
    console.error('Programming Cheatsheet Smoke: NOT VERIFIED');
    process.exit(1);
  }

  for (const port of [ISO_AUTH_PORT, ISO_FS_PORT, ISO_HUB_PORT, ISO_LOG_PORT, ISO_WORKER_PORT, ISO_VITE_PORT]) {
    if (await isReachable(`http://127.0.0.1:${port}/`)) {
      throw new Error(`Isolated port ${port} is busy; aborting.`);
    }
  }

  const tmpDir = join(os.tmpdir(), `zc-cs-e2e-${process.pid}-${Date.now()}`);
  const screenshotDir = process.env.CS_E2E_SCREENSHOT_DIR || join(os.tmpdir(), `zc-cs-e2e-screens-${process.pid}`);
  mkdirSync(tmpDir, { recursive: true });
  mkdirSync(screenshotDir, { recursive: true });

  const emuConfigPath = join(tmpDir, 'emulators.json');
  writeFileSync(emuConfigPath, JSON.stringify({
    firestore: { rules: join(process.cwd(), 'firestore.rules') },
    emulators: {
      auth: { host: '127.0.0.1', port: ISO_AUTH_PORT },
      firestore: { host: '127.0.0.1', port: ISO_FS_PORT },
      hub: { host: '127.0.0.1', port: ISO_HUB_PORT },
      logging: { host: '127.0.0.1', port: ISO_LOG_PORT },
      ui: { enabled: false },
      singleProjectMode: true,
    },
  }));

  let emuProc = null;
  let wranglerProc = null;
  let viteProc = null;
  let browser = null;
  let catalogSmokePassed = false;
  let mockTestStatus = 'NOT VERIFIED';

  try {
    let emuLogs = '';
    emuProc = spawn(
      firebaseCli.bin,
      [...firebaseCli.prefixArgs, 'emulators:start', '--config', emuConfigPath, '--project', PROJECT_ID, '--only', 'auth,firestore'],
      { cwd: tmpDir, stdio: 'pipe', env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true' } }
    );
    emuProc.stdout.on('data', (d) => { emuLogs += d.toString(); });
    emuProc.stderr.on('data', (d) => { emuLogs += d.toString(); });

    await waitForCheck(
      'Isolated Auth & Firestore Emulators',
      async () => (await isReachable(`${AUTH_URL}/`)) && (await isReachable(`${FS_URL}/`)),
      120000,
      () => emuLogs
    );
    await seedEmulatorData();

    if (hasSqlDbs && wranglerCli) {
      const r2PersistDir = join(tmpDir, 'wrangler-r2-persist');
      mkdirSync(r2PersistDir, { recursive: true });
      const seedInfo = seedLocalSqlR2({ rootDir: process.cwd(), sourceDir: '.local/sql-dbs', persistTo: r2PersistDir });
      console.log(`Local R2 seeded: ${seedInfo.uploaded.length} objects`);
      let wranglerLogs = '';
      wranglerProc = spawn(
        process.execPath,
        [
          wranglerCli, 'dev', '-c', 'workers/images/wrangler.local.jsonc',
          '--local', '--persist-to', r2PersistDir,
          '--ip', '127.0.0.1', '--port', String(ISO_WORKER_PORT),
          '--inspector-port', String(ISO_WRANGLER_INSPECTOR_PORT),
          '--var', `FIREBASE_AUTH_EMULATOR_HOST:127.0.0.1:${ISO_AUTH_PORT}`,
          '--var', `FIRESTORE_EMULATOR_HOST:127.0.0.1:${ISO_FS_PORT}`,
          '--var', `ALLOWED_ORIGINS:${BASE_URL}`,
        ],
        {
          cwd: process.cwd(),
          stdio: 'pipe',
          env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
        }
      );
      wranglerProc.stdout.on('data', (d) => { wranglerLogs += d.toString(); });
      wranglerProc.stderr.on('data', (d) => { wranglerLogs += d.toString(); });
      await waitForCheck(`Wrangler (${WORKER_URL})`, () => isReachable(`${WORKER_URL}/v1/sql-dbs`), 45000, () => wranglerLogs);
      await runAuthenticatedCatalogSmoke();
      catalogSmokePassed = true;
    }

    let viteLogs = '';
    viteProc = spawn(
      'npx',
      ['vite', '--host', '127.0.0.1', '--port', String(ISO_VITE_PORT), '--strictPort', '--mode', 'local-emulator'],
      {
        shell: true,
        stdio: 'pipe',
        env: {
          ...process.env,
          VITE_APP_ENV: 'local-emulator',
          VITE_USE_FIREBASE_EMULATOR: 'true',
          VITE_AUTH_EMULATOR_URL: AUTH_URL,
          VITE_FIRESTORE_EMULATOR_HOST: '127.0.0.1',
          VITE_FIRESTORE_EMULATOR_PORT: String(ISO_FS_PORT),
          FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${ISO_AUTH_PORT}`,
          FIRESTORE_EMULATOR_HOST: `127.0.0.1:${ISO_FS_PORT}`,
          VITE_IMAGES_ENABLED: wranglerProc ? 'true' : 'false',
          VITE_IMAGES_WORKER_URL: wranglerProc ? WORKER_URL : '',
          VITE_LOCAL_PREAUTH_URL: '',
        },
      }
    );
    viteProc.stdout.on('data', (d) => { viteLogs += d.toString(); });
    viteProc.stderr.on('data', (d) => { viteLogs += d.toString(); });
    await waitForCheck(`Vite (${BASE_URL})`, () => isReachable(`${BASE_URL}/auth`), 45000, () => viteLogs);

    browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

    // Live negative test (separate context + separate user, before acceptance session)
    await runLiveNegativeTest(browser);

    // Main acceptance session (fresh context + USER_GRAY)
    const approvedRows = loadApprovedCheatsheetRows();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE_URL });
    await installTestCommitInstrumentation(context);
    await setupContextRouting(context);

    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    let currentScreen = 'auth';
    const collector = attachNetworkAndConsoleCollectors(context, page, () => currentScreen);

    await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', USER_GRAY.email);
    await page.click('button[type="submit"]');
    await page.waitForSelector('input[type="password"]', { timeout: 15000 });
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForSelector('[data-testid="home-course-card-database"]', { timeout: 15000 });
    await page.waitForTimeout(1500);

    // 1. Dashboard Cheatsheet tab
    currentScreen = 'dashboard';
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await runCheatsheetAssertions(page, page.locator('[data-testid="database-cheatsheet-view"]').locator('..'), 'dashboard', screenshotDir, approvedRows);
    console.log('Dashboard Cheatsheet: PASS');

    // 1b. Copy -> paste into SQL Playground -> run twice consecutively
    if (wranglerProc && catalogSmokePassed) {
      currentScreen = 'playground-rerun';
      await runPlaygroundCopyRerunCheck(page, screenshotDir, approvedRows);
    } else {
      throw new Error('Copy -> Playground rerun blocked: Wrangler or catalog smoke unavailable');
    }

    // 2. Midterm Quiz modal
    currentScreen = 'midterm-modal';
    await page.goto(`${BASE_URL}${getDestinationUrl('database', 'mid', 'tests')}`, { waitUntil: 'domcontentloaded' });
    await page.click('[data-testid="db-quiz-card-database-quiz-1"]');
    await page.click('[data-testid="midterm-cheatsheet-btn"]');
    await runCheatsheetAssertions(page, page.locator('[data-testid="midterm-cheatsheet-modal"]'), 'midterm-modal', screenshotDir, approvedRows);
    await page.click('[data-testid="midterm-cheatsheet-modal"] button[aria-label="Close Cheatsheet"]');
    console.log('Midterm Quiz Cheatsheet Modal: PASS');

    // 3. SQL Mock Test modal
    if (wranglerProc && catalogSmokePassed) {
      currentScreen = 'mock-test-modal';
      await page.goto(`${BASE_URL}${getDestinationUrl('database', 'final', 'tests')}`, { waitUntil: 'domcontentloaded' });
      await page.click('[data-testid="db-test-item-db-mock1-q01"]');
      await page.waitForSelector('[data-testid="db-mock-test-workspace"]', { timeout: 15000 });
      await page.waitForFunction(() => !document.querySelector('[data-testid="db-test-run-btn"]')?.disabled, null, { timeout: 45000 });
      await page.click('[data-testid="db-test-cheatsheet-btn"]');
      await runCheatsheetAssertions(page, page.locator('[data-testid="db-test-cheatsheet-modal"]'), 'mock-test-modal', screenshotDir, approvedRows);
      await page.click('[data-testid="db-test-cheatsheet-modal"] button[aria-label="Close Cheatsheet"]');
      mockTestStatus = 'PASS';
      console.log('SQL Mock Test Cheatsheet Modal: PASS');
    } else {
      console.error('SQL Mock Test Cheatsheet Modal: BLOCKED (Wrangler or catalog smoke unavailable)');
    }

    // 11. Programming Cheatsheet smoke
    currentScreen = 'programming-smoke';
    await page.goto(`${BASE_URL}${getDestinationUrl('programming', 'mid', 'cheatsheet')}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.zc-cs-toolbar', { timeout: 15000 });
    assert.ok((await page.locator('.zc-cs-item-card').count()) > 0, 'Programming Cheatsheet must render cards');
    console.log('Programming Cheatsheet Smoke: PASS');

    const collected = await collector.finalize(page);
    const { separatedNotes409, countedErrors } = classifyConsoleErrors({
      consoleErrors: collected.consoleErrors,
      commitRequests: collected.commitRequests,
      fsUrl: FS_URL,
      authSuccessTimestamp: collected.authSuccessTimestamp,
    });

    const screens = ['auth', 'dashboard', 'playground-rerun', 'midterm-modal', 'mock-test-modal', 'programming-smoke'];
    const screenSummary = {};
    for (const s of screens) {
      screenSummary[s] = {
        nonExemptConsoleErrors: countedErrors.filter((e) => e.screen === s).length,
        pageErrors: collected.pageErrors.filter((e) => e.screen === s).length,
        separatedNotes409: separatedNotes409.filter((e) => e.screen === s).length,
      };
    }

    console.log('Auth success endpoint:', collected.authEndpointPath || 'NONE');
    console.log('Per-screen error summary:', JSON.stringify(screenSummary));
    if (separatedNotes409.length > 0) {
      console.log('Separated Notes 409 trace (A-D verified, redacted):', JSON.stringify(separatedNotes409));
    }

    assert.equal(
      countedErrors.length,
      0,
      `Non-exempt console errors (${countedErrors.length}): ${JSON.stringify(countedErrors)}`
    );
    assert.equal(
      collected.pageErrors.length,
      0,
      `Page errors (${collected.pageErrors.length}): ${JSON.stringify(collected.pageErrors)}`
    );
    assert.equal(mockTestStatus, 'PASS', 'SQL Mock Test modal did not pass');
    await context.close().catch(() => {});
  } finally {
    if (browser) await browser.close().catch(() => {});
    killProc(viteProc);
    killProc(wranglerProc);
    killProc(emuProc);
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});
