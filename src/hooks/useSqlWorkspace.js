import { progress, observe } from '../utils/progress/client';
import { importWorkspace, playgroundView } from '../utils/progress/playground';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { createSqlEngineAdapter } from '../utils/sql/sqlEngineAdapter';
import { sqlDatasetClient } from '../utils/sql/sqlDatasetClient';
import { sqlWorkspaceStorage, DEFAULT_ACTIVE_DB_ID } from '../utils/sql/sqlWorkspaceDb';
import { analyzeCollationHint, formatDatabaseDisplayName } from '../utils/sql/sqlUiHelpers';
import { transpileTsql } from '../utils/sql/tsqlTranspiler';
import { resolveSqlDatabaseAlias } from '../utils/sql/sqlDatabaseAliases';

const INITIAL_SQL_BY_DB = {
  adventureworks: 'SELECT TOP 10 ProductID, Name, Color, ListPrice\nFROM SalesLT.Product\nORDER BY ProductID ASC;',
  adventureworksdw2019: 'SELECT TOP 10 ProductKey, EnglishProductName, ListPrice\nFROM dbo.DimProduct\nORDER BY ProductKey ASC;',
  adventureworksdw2020: 'SELECT TOP 10 ProductKey, ProductName, ListPrice\nFROM dbo.DimProduct\nORDER BY ProductKey ASC;',
};

function makeEmptyOwnerState(uid) {
  return {
    ownerUid: uid,
    catalog: [],
    catalogLoading: Boolean(uid),
    catalogError: '',
    activeDbId: DEFAULT_ACTIVE_DB_ID,
    loadedDbId: null,
    loadingDbId: null,
    dbError: '',
    dbSwitchMs: null,
    cacheBypassed: false,
    editorTextByDb: { ...INITIAL_SQL_BY_DB },
    queryHistory: [],
    savedQueries: [],
    runtimeObjectsByDb: {},
    columnDetailsByKey: {},
    isRunning: false,
    downloadProgress: null,
    executionResult: {
      resultSets: [],
      messages: [],
      collationHint: null,
      translatedSql: '',
      error: '',
    },
  };
}

export async function startParallelDatasetLoad({ fetchDataset, adapterInit, isCurrentSeq }) {
  const initPromise = Promise.resolve().then(() => adapterInit());
  // Prevent unhandled rejections if fetchDataset rejects while initPromise is running.
  initPromise.catch(() => {});

  const downloaded = await fetchDataset();
  if (!isCurrentSeq()) {
    return { aborted: true, downloaded: null };
  }
  await initPromise;
  if (!isCurrentSeq()) {
    return { aborted: true, downloaded: null };
  }
  return { aborted: false, downloaded };
}

export function useSqlWorkspace({
  syncPlayground = false,
  datasetClient = sqlDatasetClient,
  workspaceStorage = sqlWorkspaceStorage,
  createAdapter = createSqlEngineAdapter,
} = {}) {
  const { currentUser } = useAuth();
  const currentUid = currentUser?.uid || null;

  const [rawState, setRawState] = useState(() => makeEmptyOwnerState(currentUid));
  const [catalogRefreshSeq, setCatalogRefreshSeq] = useState(0);
  const adapterRef = useRef(null);
  const sessionSeqRef = useRef(0);
  const querySeqRef = useRef(0);
  const stateRef = useRef(rawState);

  const client = useMemo(() => syncPlayground ? progress(currentUid) : null, [syncPlayground, currentUid]);
  const [overlay, setOverlay] = useState(null);
  useEffect(() => {
    if (!client) return;
    let live = true;
    let scheduled = false;
    const stop = observe(client, 'playground', key => {
      if (scheduled || !key.startsWith('p_')) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (live) setOverlay({ client, ...playgroundView(client) });
      });
    });
    Promise.all([client.ready, workspaceStorage.loadWorkspace(currentUid)]).then(([, record]) => {
      if (live) importWorkspace(client, record);
    });
    return () => { live = false; stop(); };
  }, [client, currentUid, workspaceStorage]);

  const getAdapter = useCallback(() => {
    if (!adapterRef.current) {
      adapterRef.current = createAdapter();
    }
    return adapterRef.current;
  }, [createAdapter]);

  // Dispose Web Worker cleanly on unmount
  useEffect(() => {
    return () => {
      if (adapterRef.current) {
        adapterRef.current.dispose();
        adapterRef.current = null;
      }
    };
  }, []);

  const state = useMemo(() => {
    const local = rawState.ownerUid === currentUid ? rawState : makeEmptyOwnerState(currentUid);
    if (!client || overlay?.client !== client) return local;
    return { ...local, editorTextByDb: { ...local.editorTextByDb, ...overlay.editorTextByDb }, savedQueries: overlay.savedQueries };
  }, [rawState, currentUid, overlay, client]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const loadDatabaseInternal = useCallback(
    async ({ uid, dbEntry, seq, isCancelActive = true }) => {
      if (!uid || !dbEntry) return;
      const t0 = performance.now();
      setRawState((prev) => {
        if (prev.ownerUid !== uid) return prev;
        return {
          ...prev,
          loadingDbId: dbEntry.id,
          dbError: '',
          isRunning: isCancelActive ? false : prev.isRunning,
          downloadProgress: { stage: 'downloading', loadedBytes: 0, totalBytes: dbEntry.rawBytes || null },
        };
      });

      try {
        const adapter = getAdapter();
        const { aborted, downloaded } = await startParallelDatasetLoad({
          fetchDataset: () =>
            datasetClient.fetchDataset(dbEntry.id, {
              expectedSha256: dbEntry.sha256,
              onProgress: (progress) => {
                if (sessionSeqRef.current !== seq) return;
                setRawState((prev) => (prev.ownerUid === uid ? { ...prev, downloadProgress: progress } : prev));
              },
            }),
          adapterInit: () => adapter.init(),
          isCurrentSeq: () => sessionSeqRef.current === seq,
        });
        if (aborted) return;

        const loadRes = await adapter.loadDataset(downloaded.bytes, dbEntry);
        if (sessionSeqRef.current !== seq) return;

        const objects = await adapter.listObjects();
        if (sessionSeqRef.current !== seq) return;

        const dbSwitchMs = Number((performance.now() - t0).toFixed(1));
        setRawState((prev) => {
          if (prev.ownerUid !== uid) return prev;
          return {
            ...prev,
            activeDbId: dbEntry.id,
            loadedDbId: dbEntry.id,
            loadingDbId: null,
            dbError: '',
            dbSwitchMs,
            cacheBypassed: Boolean(downloaded.cacheBypassed),
            downloadProgress: null,
            runtimeObjectsByDb: {
              ...prev.runtimeObjectsByDb,
              [dbEntry.id]: objects,
            },
            executionResult: {
              resultSets: [],
              messages: [
                {
                  type: 'info',
                  text: `Loaded ${formatDatabaseDisplayName(dbEntry)} (${downloaded.fromCache ? 'from Cache API' : 'from R2'}) in ${dbSwitchMs} ms.${loadRes?.viewOutcomes ? '' : ''}`,
                },
              ],
              collationHint: null,
              translatedSql: '',
              error: '',
            },
          };
        });
      } catch (err) {
        if (sessionSeqRef.current !== seq) return;
        setRawState((prev) => {
          if (prev.ownerUid !== uid) return prev;
          return {
            ...prev,
            loadingDbId: null,
            downloadProgress: null,
            dbError: err?.message || 'Failed to load SQL database.',
          };
        });
      }
    },
    [datasetClient, getAdapter]
  );

  // Account switch / initial bootstrap: fetch catalog & saved workspace; lazy-load ONLY adventureworks
  useEffect(() => {
    const seq = ++sessionSeqRef.current;
    querySeqRef.current += 1;

    if (adapterRef.current) {
      adapterRef.current.dispose();
      adapterRef.current = null;
    }

    if (!currentUid) {
      return undefined;
    }

    let cancelled = false;
    Promise.all([
      datasetClient.getSessionCatalog(currentUid),
      workspaceStorage.loadWorkspace(currentUid),
    ])
      .then(async ([catalogData, savedWs]) => {
        if (cancelled || sessionSeqRef.current !== seq) return;
        const dbs = Array.isArray(catalogData?.databases) ? catalogData.databases : [];
        const mergedEditor = { ...INITIAL_SQL_BY_DB, ...(savedWs?.editorTextByDb || {}) };

        setRawState({
          ...makeEmptyOwnerState(currentUid),
          catalog: dbs,
          catalogLoading: false,
          catalogError: '',
          activeDbId: DEFAULT_ACTIVE_DB_ID,
          editorTextByDb: mergedEditor,
          queryHistory: savedWs?.queryHistory || [],
          savedQueries: savedWs?.savedQueries || [],
        });

        // Lazy load policy: auto-load ONLY small adventureworks on initial open (never DW2019/DW2020)
        const defaultDb = dbs.find((d) => d.id === DEFAULT_ACTIVE_DB_ID);
        if (defaultDb) {
          await loadDatabaseInternal({ uid: currentUid, dbEntry: defaultDb, seq, isCancelActive: false });
        }
      })
      .catch((err) => {
        if (cancelled || sessionSeqRef.current !== seq) return;
        setRawState({
          ...makeEmptyOwnerState(currentUid),
          catalogLoading: false,
          catalogError: err?.message || 'Unable to load SQL database catalog.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [currentUid, catalogRefreshSeq, datasetClient, workspaceStorage, loadDatabaseInternal]);

  const retryCatalog = useCallback(() => {
    datasetClient.invalidateCatalog();
    setRawState(() => ({
      ...makeEmptyOwnerState(currentUid),
      catalogLoading: true,
      catalogError: '',
    }));
    setCatalogRefreshSeq((n) => n + 1);
  }, [currentUid, datasetClient]);

  const activeDbEntry = useMemo(
    () => state.catalog.find((d) => d.id === state.activeDbId) || null,
    [state.catalog, state.activeDbId]
  );

  const activeSql = state.editorTextByDb[state.activeDbId] ?? INITIAL_SQL_BY_DB[state.activeDbId] ?? '';

  const setEditorSql = useCallback(
    (nextSql) => {
      if (!currentUid) return;
      const dbId = stateRef.current.activeDbId || DEFAULT_ACTIVE_DB_ID;
      client?.put('p_editor-' + dbId, nextSql.slice(0, 200000), { delay: 2000 });
      setRawState((prev) => {
        if (prev.ownerUid !== currentUid) return prev;
        const nextEditorByDb = { ...prev.editorTextByDb, [dbId]: nextSql };
        workspaceStorage
          .saveWorkspace(currentUid, {
            activeDbId: prev.activeDbId,
            editorTextByDb: nextEditorByDb,
            queryHistory: prev.queryHistory,
            savedQueries: prev.savedQueries,
          })
          .catch(() => {});
        return { ...prev, editorTextByDb: nextEditorByDb };
      });
    },
    [currentUid, workspaceStorage, client]
  );

  const selectDatabase = useCallback(
    async (dbId) => {
      if (!currentUid) return;
      client?.flush();
      const target = stateRef.current.catalog.find((d) => d.id === dbId);
      if (!target) return;
      const seq = ++sessionSeqRef.current;
      querySeqRef.current += 1;
      await loadDatabaseInternal({ uid: currentUid, dbEntry: target, seq, isCancelActive: true });
    },
    [currentUid, loadDatabaseInternal, client]
  );

  const refreshSchema = useCallback(async () => {
    if (!currentUid || !stateRef.current.loadedDbId) return;
    const seq = sessionSeqRef.current;
    const targetDbId = stateRef.current.loadedDbId;
    try {
      const objects = await getAdapter().listObjects();
      if (sessionSeqRef.current !== seq) return;
      setRawState((prev) => {
        if (prev.ownerUid !== currentUid) return prev;
        return {
          ...prev,
          runtimeObjectsByDb: {
            ...prev.runtimeObjectsByDb,
            [targetDbId]: objects,
          },
        };
      });
    } catch {
      // ignore transient schema refresh failure
    }
  }, [currentUid, getAdapter]);

  const describeTableColumns = useCallback(
    async (objectName) => {
      if (!currentUid || !stateRef.current.loadedDbId || !objectName) return null;
      const dbId = stateRef.current.loadedDbId;
      const cacheKey = `${dbId}:${objectName}`;
      if (stateRef.current.columnDetailsByKey[cacheKey]) {
        return stateRef.current.columnDetailsByKey[cacheKey];
      }
      const seq = sessionSeqRef.current;
      try {
        const desc = await getAdapter().describeObject(objectName);
        if (sessionSeqRef.current !== seq) return null;
        setRawState((prev) => {
          if (prev.ownerUid !== currentUid) return prev;
          return {
            ...prev,
            columnDetailsByKey: {
              ...prev.columnDetailsByKey,
              [cacheKey]: desc,
            },
          };
        });
        return desc;
      } catch {
        return null;
      }
    },
    [currentUid, getAdapter]
  );

  const executeSql = useCallback(
    async (sqlOverride = null, { maxRows, previewRows } = {}) => {
      if (!currentUid || !stateRef.current.loadedDbId) return null;
      const dbId = stateRef.current.loadedDbId;
      const sqlToRun = typeof sqlOverride === 'string'
        ? sqlOverride
        : stateRef.current.editorTextByDb[dbId] ?? '';

      if (!sqlToRun.trim()) return null;

      const sessionSeq = sessionSeqRef.current;
      const runSeq = ++querySeqRef.current;
      setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, isRunning: true } : prev));

      try {
        let currentDbId = dbId;
        const activeManifest = stateRef.current.catalog.find((d) => d.id === currentDbId) || null;
        const parsed = transpileTsql(sqlToRun, { manifestEntry: activeManifest, strictUnsupported: true });

        let res;
        if (parsed.error) {
          res = {
            ok: false,
            resultSets: [],
            messages: [{ type: 'error', text: parsed.error, line: parsed.diagnostics?.[0]?.line || 1 }],
            translatedSql: '',
            error: parsed.error,
          };
        } else if (parsed.batches.some((b) => Boolean(b.useDatabase))) {
          const allResultSets = [];
          const allMessages = [];
          const allTranslated = [];
          let batchError = '';
          const adapter = getAdapter();

          for (const batch of parsed.batches) {
            if (batch.useDatabase) {
              const resolved = resolveSqlDatabaseAlias(batch.useDatabase, stateRef.current.catalog);
              if (!resolved.ok) {
                batchError = resolved.error;
                allMessages.push({ type: 'error', text: resolved.error });
                break;
              }
              if (resolved.dbId !== currentDbId) {
                const targetEntry = stateRef.current.catalog.find((d) => d.id === resolved.dbId);
                if (!targetEntry) {
                  batchError = `Database "${resolved.dbId}" is not available in catalog.`;
                  allMessages.push({ type: 'error', text: batchError });
                  break;
                }
                const downloaded = await datasetClient.fetchDataset(targetEntry.id, {
                  expectedSha256: targetEntry.sha256,
                });
                if (sessionSeqRef.current !== sessionSeq || querySeqRef.current !== runSeq) {
                  return null;
                }
                await adapter.loadDataset(downloaded.bytes, targetEntry);
                const objects = await adapter.listObjects();
                if (sessionSeqRef.current !== sessionSeq || querySeqRef.current !== runSeq) {
                  return null;
                }
                currentDbId = targetEntry.id;
                setRawState((prev) => {
                  if (prev.ownerUid !== currentUid) return prev;
                  return {
                    ...prev,
                    activeDbId: targetEntry.id,
                    loadedDbId: targetEntry.id,
                    dbError: '',
                    runtimeObjectsByDb: {
                      ...prev.runtimeObjectsByDb,
                      [targetEntry.id]: objects,
                    },
                  };
                });
              }
              allMessages.push({
                type: 'info',
                text: `Switched database to ${resolved.displayName} (${resolved.dbId}).`,
              });
            }

            if (batch.sqlAfterUse) {
              const repeatCount = Math.max(1, batch.repeatCount || 1);
              for (let rep = 0; rep < repeatCount; rep += 1) {
                const stepRes = await adapter.execute(batch.sqlAfterUse, { maxRows });
                if (sessionSeqRef.current !== sessionSeq || querySeqRef.current !== runSeq) {
                  return null;
                }
                if (Array.isArray(stepRes.resultSets)) allResultSets.push(...stepRes.resultSets);
                if (Array.isArray(stepRes.messages)) allMessages.push(...stepRes.messages);
                if (stepRes.translatedSql) allTranslated.push(stepRes.translatedSql);
                if (!stepRes.ok || stepRes.error) {
                  batchError = stepRes.error || 'SQL execution failed.';
                  break;
                }
              }
              if (batchError) break;
            }
          }

          res = {
            ok: !batchError,
            resultSets: allResultSets,
            messages: allMessages,
            translatedSql: allTranslated.join('\n\n'),
            error: batchError,
          };
        } else {
          res = await getAdapter().execute(sqlToRun, { maxRows });
        }

        if (sessionSeqRef.current !== sessionSeq || querySeqRef.current !== runSeq) {
          return null;
        }
        const totalRows = (res.resultSets || []).reduce((acc, rs) => acc + (rs.rowCount || 0), 0);
        const collationHint = analyzeCollationHint(sqlToRun, res.resultSets);
        const updatedWs = await workspaceStorage.appendHistory(currentUid, {
          dbId: currentDbId,
          sql: sqlToRun,
          executedAt: Date.now(),
          durationMs: res.totalElapsedMs ?? 0,
          rowCount: totalRows,
          status: res.ok ? 'ok' : 'error',
        });

        if (sessionSeqRef.current !== sessionSeq) return null;
        setRawState((prev) => {
          if (prev.ownerUid !== currentUid) return prev;
          return {
            ...prev,
            isRunning: false,
            queryHistory: updatedWs.queryHistory,
            executionResult: {
              resultSets: (res.resultSets || []).map((set) =>
                previewRows && set.rows.length > previewRows
                  ? { ...set, rows: set.rows.slice(0, previewRows), isPreview: true }
                  : set
              ),
              messages: res.messages || [],
              collationHint,
              translatedSql: res.translatedSql || '',
              error: res.error || '',
            },
          };
        });

        // Refresh Object Explorer if user executed DDL
        if (res.ok && /\b(CREATE|DROP|ALTER)\b/i.test(sqlToRun)) {
          await refreshSchema();
        }
        return res;
      } catch (err) {
        if (sessionSeqRef.current !== sessionSeq || querySeqRef.current !== runSeq) {
          return null;
        }
        const errMsg = err?.message || 'SQL execution failed.';
        setRawState((prev) => {
          if (prev.ownerUid !== currentUid) return prev;
          return {
            ...prev,
            isRunning: false,
            executionResult: {
              resultSets: [],
              messages: [{ type: 'error', text: errMsg }],
              collationHint: null,
              translatedSql: '',
              error: errMsg,
            },
          };
        });
        return null;
      }
    },
    [currentUid, datasetClient, getAdapter, refreshSchema, workspaceStorage]
  );

  const cancelQuery = useCallback(async () => {
    if (!currentUid) return;
    querySeqRef.current += 1;
    const seq = sessionSeqRef.current;
    try {
      await getAdapter().cancel();
      if (sessionSeqRef.current !== seq) return;
      setRawState((prev) => {
        if (prev.ownerUid !== currentUid) return prev;
        return {
          ...prev,
          isRunning: false,
          executionResult: {
            ...prev.executionResult,
            messages: [
              ...(prev.executionResult.messages || []),
              { type: 'info', text: 'Query cancelled; in-memory database restored to pristine state.' },
            ],
          },
        };
      });
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, isRunning: false, dbError: err?.message || '' } : prev));
    }
  }, [currentUid, getAdapter]);

  const resetDatabase = useCallback(async () => {
    if (!currentUid || !stateRef.current.loadedDbId) return;
    const seq = sessionSeqRef.current;
    querySeqRef.current += 1;
    setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, loadingDbId: prev.activeDbId, isRunning: false } : prev));
    try {
      const res = await getAdapter().reset();
      if (sessionSeqRef.current !== seq) return;
      const objects = await getAdapter().listObjects();
      if (sessionSeqRef.current !== seq) return;
      setRawState((prev) => {
        if (prev.ownerUid !== currentUid) return prev;
        return {
          ...prev,
          loadingDbId: null,
          runtimeObjectsByDb: {
            ...prev.runtimeObjectsByDb,
            [prev.activeDbId]: objects,
          },
          executionResult: {
            resultSets: [],
            messages: [
              {
                type: 'info',
                text: `Database reset from pristine in-memory bytes in ${res?.loadMs ?? 0} ms.`,
              },
            ],
            collationHint: null,
            translatedSql: '',
            error: '',
          },
        };
      });
    } catch (err) {
      if (sessionSeqRef.current !== seq) return;
      setRawState((prev) => {
        if (prev.ownerUid !== currentUid) return prev;
        return {
          ...prev,
          loadingDbId: null,
          dbError: err?.message || 'Failed to reset database.',
        };
      });
    }
  }, [currentUid, getAdapter]);

  const selectTop1000 = useCallback(
    async (qualifiedName) => {
      const sql = `SELECT TOP 1000 * FROM ${qualifiedName};`;
      setEditorSql(sql);
      return executeSql(sql);
    },
    [setEditorSql, executeSql]
  );

  const saveNamedQuery = useCallback(
    async (title) => {
      if (!currentUid || !activeSql.trim()) return;
      const id = 'saved-' + crypto.randomUUID();
      const updated = await workspaceStorage.saveNamedQuery(currentUid, {
        id,
        dbId: stateRef.current.activeDbId,
        title,
        sql: activeSql,
        savedAt: Date.now(),
      });
      const query = updated.savedQueries.find(item => item.id === id);
      if (query) client?.put('p_query-' + id, JSON.stringify(query));
      setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, savedQueries: updated.savedQueries } : prev));
    },
    [currentUid, activeSql, workspaceStorage, client]
  );

  const deleteSavedQuery = useCallback(
    async (id) => {
      if (!currentUid) return;
      client?.put('p_query-' + id, null);
      const updated = await workspaceStorage.deleteSavedQuery(currentUid, id);
      setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, savedQueries: updated.savedQueries } : prev));
    },
    [currentUid, workspaceStorage, client]
  );

  return {
    ...state,
    activeDbEntry,
    activeSql,
    retryCatalog,
    setEditorSql,
    selectDatabase,
    refreshSchema,
    describeTableColumns,
    executeSql,
    cancelQuery,
    resetDatabase,
    selectTop1000,
    saveNamedQuery,
    deleteSavedQuery,
  };
}
