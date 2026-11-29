import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  Play,
  RefreshCw,
  RotateCcw,
  Table2,
  X,
} from 'lucide-react';
import { filterRunnableViews, formatDatabaseDisplayName, formatDatasetSize } from '../../utils/sql/sqlUiHelpers';

export function SqlObjectExplorer({
  catalog,
  activeDbId,
  loadedDbId,
  loadingDbId,
  runtimeObjects,
  columnDetailsByKey,
  mobileOpen = false,
  onCloseMobile = null,
  onSelectDatabase,
  onRefreshSchema,
  onResetDatabase,
  onExpandObject,
  onSelectTop1000,
}) {
  const [tablesOpen, setTablesOpen] = useState(true);
  const [viewsOpen, setViewsOpen] = useState(true);
  const [expandedObjects, setExpandedObjects] = useState({});

  const activeDb = catalog.find((d) => d.id === activeDbId) || null;
  const manifestTables = activeDb?.tables || [];
  const runnableViews = filterRunnableViews(activeDb?.views || [], runtimeObjects);

  // Merge user-created DDL tables from SQLite runtime with manifest metadata
  const extraRuntimeTables = (runtimeObjects || [])
    .filter((o) => o.type === 'table' && !manifestTables.some((t) => t.name === o.name))
    .map((o) => ({
      name: o.name,
      qualifiedName: o.name,
      rowCount: null,
      columns: [],
      foreignKeys: [],
      isRuntimeExtra: true,
    }));
  const allTables = [...manifestTables, ...extraRuntimeTables];

  const toggleObject = (key, bareName) => {
    setExpandedObjects((prev) => {
      const next = !prev[key];
      if (next && bareName && onExpandObject) {
        onExpandObject(bareName);
      }
      return { ...prev, [key]: next };
    });
  };

  return (
    <aside
      className={`zc-sql-sidebar ${mobileOpen ? 'is-mobile-open' : ''}`}
      aria-label="SQL Object Explorer"
      data-testid="sql-object-explorer"
    >
      <div className="zc-sql-sidebar-header">
        <span>Object Explorer</span>
        <div className="zc-sql-sidebar-actions">
          <button
            type="button"
            className="zc-sql-icon-btn"
            onClick={onRefreshSchema}
            disabled={!loadedDbId || Boolean(loadingDbId)}
            title="Refresh schema after DDL"
            data-testid="sql-refresh-schema-btn"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="zc-sql-icon-btn"
            onClick={onResetDatabase}
            disabled={!loadedDbId || Boolean(loadingDbId)}
            title="Reset in-memory database to pristine state"
            data-testid="sql-reset-db-btn"
          >
            <RotateCcw size={13} />
            <span>Reset DB</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              className="zc-sql-icon-btn zc-sql-mobile-only"
              onClick={onCloseMobile}
              aria-label="Close Object Explorer"
              title="Close Object Explorer"
              data-testid="sql-mobile-explorer-close"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="zc-sql-db-list" role="list" aria-label="Databases">
        {catalog.map((db) => {
          const isActive = db.id === activeDbId;
          const isLoaded = db.id === loadedDbId;
          const isLoading = db.id === loadingDbId;
          const dbName = formatDatabaseDisplayName(db);

          return (
            <button
              key={db.id}
              type="button"
              role="listitem"
              className={`zc-sql-db-item ${isActive ? 'is-active' : ''}`}
              onClick={() => onSelectDatabase(db.id)}
              disabled={Boolean(loadingDbId)}
              title={dbName}
              data-testid={`sql-db-btn-${db.id}`}
            >
              <span className="zc-sql-db-item-top">
                <span
                  className={`zc-sql-dot ${isLoaded ? 'is-active' : ''}`}
                  title={isLoaded ? 'Loaded in Worker memory' : 'Not loaded (click to download)'}
                />
                <Database size={14} style={{ flexShrink: 0 }} />
                <span className="zc-sql-db-name">{dbName}</span>
              </span>
              <span className="zc-sql-db-item-sub">
                <span>{isLoading ? 'Loading...' : formatDatasetSize(db.rawBytes)}</span>
                {isLoaded && <span className="zc-sql-db-ready">Ready</span>}
              </span>
            </button>
          );
        })}
      </div>

      <div className="zc-sql-tree">
        <button
          type="button"
          className="zc-sql-group-toggle"
          onClick={() => setTablesOpen((v) => !v)}
          aria-expanded={tablesOpen}
        >
          {tablesOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Table2 size={13} />
          <span>Tables ({allTables.length})</span>
        </button>

        {tablesOpen &&
          allTables.map((tbl) => {
            const objKey = `table:${activeDbId}:${tbl.qualifiedName}`;
            const isOpen = Boolean(expandedObjects[objKey]);
            const fkSet = new Set(
              (tbl.foreignKeys || [])
                .map((fk) => fk?.from || fk?.fromColumn || fk?.column || fk?.parentColumn)
                .filter(Boolean)
            );
            const runtimeDesc = columnDetailsByKey[`${activeDbId}:${tbl.name}`];
            for (const fk of runtimeDesc?.foreignKeys || []) {
              if (fk?.from) fkSet.add(fk.from);
            }
            const columnsToShow =
              (tbl.columns && tbl.columns.length > 0 ? tbl.columns : runtimeDesc?.columns) || [];
            const isSubsetTable = Boolean(
              activeDb?.isSubset &&
                (tbl.name === activeDb?.subsetDetails?.table ||
                  tbl.qualifiedName === activeDb?.subsetDetails?.table ||
                  tbl.name === 'FactProductInventory')
            );
            const subsetRange = activeDb?.subsetDetails?.dateRange
              ? `, ${activeDb.subsetDetails.dateRange}`
              : '';
            const subsetTableTip = isSubsetTable
              ? `Only ${tbl.name} is windowed (${activeDb?.subsetDetails?.keptRows?.toLocaleString?.() || ''} / ${activeDb?.subsetDetails?.originalRows?.toLocaleString?.() || ''} rows${subsetRange}) for browser memory; all other tables have 100% rows.`
              : '';

            return (
              <div key={objKey} className="zc-sql-obj-row">
                <div className="zc-sql-obj-head">
                  <button
                    type="button"
                    className="zc-sql-obj-btn"
                    onClick={() => toggleObject(objKey, tbl.name)}
                    aria-expanded={isOpen}
                    title={tbl.qualifiedName}
                  >
                    {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span className="zc-sql-obj-title">{tbl.qualifiedName}</span>
                  </button>
                  {isSubsetTable && (
                    <span
                      className="zc-sql-badge is-subset"
                      title={subsetTableTip}
                      data-testid={`sql-subset-badge-${tbl.name}`}
                    >
                      Subset
                    </span>
                  )}
                  {typeof tbl.rowCount === 'number' && (
                    <span className="zc-sql-badge">{tbl.rowCount.toLocaleString()}</span>
                  )}
                  <button
                    type="button"
                    className="zc-sql-icon-btn"
                    onClick={() => onSelectTop1000(tbl.qualifiedName)}
                    disabled={!loadedDbId || Boolean(loadingDbId)}
                    title={`Select Top 1000 rows from ${tbl.qualifiedName}`}
                    data-testid={`sql-top1000-${tbl.name}`}
                  >
                    <Play size={11} />
                  </button>
                </div>

                {isOpen && (
                  <div className="zc-sql-col-list">
                    {columnsToShow.map((col) => {
                      const isPk = Boolean(col.isPrimaryKey || col.primaryKeyOrdinal > 0);
                      const isFk = fkSet.has(col.name);
                      return (
                        <div key={col.name} className="zc-sql-col-item">
                          <span>
                            {col.name}{' '}
                            {isPk && <span className="zc-sql-badge">PK</span>}{' '}
                            {isFk && <span className="zc-sql-badge">FK</span>}{' '}
                            {col.sanitizedNull && (
                              <span className="zc-sql-badge" title="Sanitized NULL during offline extraction">
                                NULLed
                              </span>
                            )}
                          </span>
                          <span>{col.tsqlType || col.type || 'TEXT'}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

        {runnableViews.length > 0 && (
          <>
            <button
              type="button"
              className="zc-sql-group-toggle"
              onClick={() => setViewsOpen((v) => !v)}
              aria-expanded={viewsOpen}
              data-testid="sql-views-group-toggle"
            >
              {viewsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <Eye size={13} />
              <span>Views ({runnableViews.length})</span>
            </button>

            {viewsOpen &&
              runnableViews.map((view) => (
                <div key={`view:${view.qualifiedName}`} className="zc-sql-obj-row">
                  <div className="zc-sql-obj-head is-view-row">
                    <div className="zc-sql-view-main" title={view.qualifiedName}>
                      <span className="zc-sql-view-name-line">
                        <Eye size={12} style={{ flexShrink: 0 }} />
                        <span className="zc-sql-view-title">{view.qualifiedName}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      className="zc-sql-icon-btn"
                      onClick={() => onSelectTop1000(view.qualifiedName)}
                      disabled={!loadedDbId || Boolean(loadingDbId)}
                      title={`Select Top 1000 from ${view.qualifiedName}`}
                      data-testid={`sql-view-top1000-${view.name}`}
                    >
                      <Play size={11} />
                    </button>
                  </div>
                </div>
              ))}
          </>
        )}
      </div>
    </aside>
  );
}
