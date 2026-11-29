import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { createSqlEngineAdapter } from '../utils/sql/sqlEngineAdapter';
import { sqlDatasetClient } from '../utils/sql/sqlDatasetClient';
import { sqlWorkspaceStorage, DEFAULT_ACTIVE_DB_ID } from '../utils/sql/sqlWorkspaceDb';
import { analyzeCollationHint, formatDatabaseDisplayName } from '../utils/sql/sqlUiHelpers';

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

export function useSqlWorkspace({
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

  useEffect(() => {
    stateRef.current = rawState;
  }, [rawState]);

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
    if (rawState.ownerUid === currentUid) return rawState;
    return makeEmptyOwnerState(currentUid);
  }, [rawState, currentUid]);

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
        const downloaded = await datasetClient.fetchDataset(dbEntry.id, {
          expectedSha256: dbEntry.sha256,
          onProgress: (progress) => {
            if (sessionSeqRef.current !== seq) return;
            setRawState((prev) => (prev.ownerUid === uid ? { ...prev, downloadProgress: progress } : prev));
          },
        });
        if (sessionSeqRef.current !== seq) return;

        const adapter = getAdapter();
        await adapter.init();
        if (sessionSeqRef.current !== seq) return;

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
      datasetClient.fetchCatalog(),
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
    setRawState(() => ({
      ...makeEmptyOwnerState(currentUid),
      catalogLoading: true,
      catalogError: '',
    }));
    setCatalogRefreshSeq((n) => n + 1);
  }, [currentUid]);

  const activeDbEntry = useMemo(
    () => state.catalog.find((d) => d.id === state.activeDbId) || null,
    [state.catalog, state.activeDbId]
  );

  const activeSql = state.editorTextByDb[state.activeDbId] ?? INITIAL_SQL_BY_DB[state.activeDbId] ?? '';

  const setEditorSql = useCallback(
    (nextSql) => {
      if (!currentUid) return;
      const dbId = stateRef.current.activeDbId || DEFAULT_ACTIVE_DB_ID;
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
    [currentUid, workspaceStorage]
  );

  const selectDatabase = useCallback(
    async (dbId) => {
      if (!currentUid) return;
      const target = stateRef.current.catalog.find((d) => d.id === dbId);
      if (!target) return;
      const seq = ++sessionSeqRef.current;
      querySeqRef.current += 1;
      await loadDatabaseInternal({ uid: currentUid, dbEntry: target, seq, isCancelActive: true });
    },
    [currentUid, loadDatabaseInternal]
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
    async (sqlOverride = null) => {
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
        const res = await getAdapter().execute(sqlToRun);
        if (sessionSeqRef.current !== sessionSeq || querySeqRef.current !== runSeq) {
          return null;
        }
        const totalRows = (res.resultSets || []).reduce((acc, rs) => acc + (rs.rowCount || 0), 0);
        const collationHint = analyzeCollationHint(sqlToRun, res.resultSets);
        const updatedWs = await workspaceStorage.appendHistory(currentUid, {
          dbId,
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
              resultSets: res.resultSets || [],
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
    [currentUid, getAdapter, refreshSchema, workspaceStorage]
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
      const updated = await workspaceStorage.saveNamedQuery(currentUid, {
        dbId: stateRef.current.activeDbId,
        title,
        sql: activeSql,
        savedAt: Date.now(),
      });
      setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, savedQueries: updated.savedQueries } : prev));
    },
    [currentUid, activeSql, workspaceStorage]
  );

  const deleteSavedQuery = useCallback(
    async (id) => {
      if (!currentUid) return;
      const updated = await workspaceStorage.deleteSavedQuery(currentUid, id);
      setRawState((prev) => (prev.ownerUid === currentUid ? { ...prev, savedQueries: updated.savedQueries } : prev));
    },
    [currentUid, workspaceStorage]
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
