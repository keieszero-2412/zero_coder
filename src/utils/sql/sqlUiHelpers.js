import { tokenizeTsql } from './tsqlTokenizer.js';

/**
 * Analyze executed T-SQL with the tokenizer (no naive regex) and return a gentle,
 * non-assertive collation hint when string literal comparisons or text sorting/grouping
 * are detected. Returns null when no hint is warranted.
 */
export function analyzeCollationHint(sql, resultSets = []) {
  const tokens = tokenizeTsql(sql).filter(
    (t) =>
      t.type !== 'whitespace' &&
      t.type !== 'newline' &&
      t.type !== 'line_comment' &&
      t.type !== 'block_comment'
  );
  if (tokens.length === 0) return null;

  let hasStringLiteral = false;
  let hasStringComparison = false;
  let hasGroupOrOrderBy = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    const upper = tok.type === 'word' ? tok.value.toUpperCase() : '';

    if (tok.type === 'string') {
      hasStringLiteral = true;
      if (prev && (prev.value === '=' || prev.value === '!=' || prev.value === '<>')) {
        hasStringComparison = true;
      }
      if (prev && prev.type === 'word' && ['LIKE', 'NOT'].includes(prev.value.toUpperCase())) {
        hasStringComparison = true;
      }
      if (next && (next.value === '=' || next.value === '!=' || next.value === '<>')) {
        hasStringComparison = true;
      }
      if (prev && prev.value === '(' && tokens[i - 2]?.type === 'word' && tokens[i - 2].value.toUpperCase() === 'IN') {
        hasStringComparison = true;
      }
      if (prev && prev.value === ',') {
        // Inside an IN ('a', 'b') or similar list
        for (let k = i - 1; k >= 0; k--) {
          if (tokens[k].value === '(' && tokens[k - 1]?.type === 'word' && tokens[k - 1].value.toUpperCase() === 'IN') {
            hasStringComparison = true;
            break;
          }
          if (tokens[k].value === ';') break;
        }
      }
    }

    if (upper === 'LIKE') {
      hasStringComparison = true;
    }

    if (
      (upper === 'GROUP' || upper === 'ORDER') &&
      next?.type === 'word' &&
      next.value.toUpperCase() === 'BY'
    ) {
      hasGroupOrOrderBy = true;
    }
  }

  if (!hasStringComparison && !(hasStringLiteral && hasGroupOrOrderBy)) {
    return null;
  }

  const totalRows = Array.isArray(resultSets)
    ? resultSets.reduce((sum, rs) => sum + (Number(rs?.rowCount) || rs?.rows?.length || 0), 0)
    : 0;

  if (hasStringComparison && totalRows === 0) {
    return 'Hint: SQLite text comparison is case-sensitive by default (unlike SQL Server CI collation). If you expected matches, try LOWER(...) = LOWER(...) or zc_vn_like().';
  }

  if (hasStringComparison) {
    return 'Hint: SQLite string comparisons (=, !=, <>, IN, LIKE) are case-sensitive by default (unlike SQL Server). Use LOWER(...) or zc_vn_like() for case-insensitive matching.';
  }

  return 'Hint: SQLite string sorting/grouping is case-sensitive by default (unlike SQL Server CI collation).';
}

export function canSelectTop1000(viewEntry, runtimeViewInfo = null) {
  const runtimeStatus = runtimeViewInfo?.viewStatus || runtimeViewInfo?.status;
  if (runtimeStatus === 'deferred_tsql') {
    return {
      allowed: false,
      reason: runtimeViewInfo?.viewError || runtimeViewInfo?.reason || 'T-SQL only — deferred from SQLite; requires SQL Server',
    };
  }
  if (viewEntry?.sqliteViewStatus === 'deferred_tsql') {
    return {
      allowed: false,
      reason: 'T-SQL only — deferred from SQLite; requires SQL Server',
    };
  }
  return { allowed: true, reason: null };
}

export function filterRunnableViews(manifestViews = [], runtimeObjects = []) {
  return (manifestViews || []).filter((view) => {
    const runtimeViewInfo = (runtimeObjects || []).find(
      (o) => o.type === 'view' && o.name === view.name
    );
    return canSelectTop1000(view, runtimeViewInfo).allowed;
  });
}

export function formatDatabaseDisplayName(dbOrId) {
  if (!dbOrId) return '';
  const id = typeof dbOrId === 'string' ? dbOrId : dbOrId.id;
  if (id === 'adventureworks') return 'adventureworks';
  if (id === 'adventureworksdw2019') return 'AdventureWorksDW2019';
  if (id === 'adventureworksdw2020') return 'AdventureWorksDW2020';
  if (typeof dbOrId === 'object') {
    return dbOrId.sqlServerDb || dbOrId.displayName || id || '';
  }
  return String(dbOrId);
}

/**
 * Builds SQL AI Helper context containing ONLY database name, capped schema summary,
 * active SQL query text, and last execution error. Never includes result row data.
 */
export function buildSqlAiContext({
  activeDbEntry = null,
  activeDbId = '',
  activeSql = '',
  lastError = '',
  maxObjects = 25,
  maxColsPerObject = 12,
} = {}) {
  const databaseName = formatDatabaseDisplayName(activeDbEntry || activeDbId);
  const tables = Array.isArray(activeDbEntry?.tables) ? activeDbEntry.tables : [];
  const views = Array.isArray(activeDbEntry?.views) ? activeDbEntry.views : [];

  const schemaLines = [];
  const allObjects = [
    ...tables.map((t) => ({ kind: 'TABLE', item: t })),
    ...views.map((v) => ({ kind: 'VIEW', item: v })),
  ].slice(0, maxObjects);

  for (const { kind, item } of allObjects) {
    const name = item?.qualifiedName || item?.name || 'unknown';
    const cols = (item?.columns || [])
      .slice(0, maxColsPerObject)
      .map((c) => `${c.name}${c.tsqlType || c.type ? ` ${c.tsqlType || c.type}` : ''}`)
      .filter(Boolean);
    const moreCols = (item?.columns || []).length > maxColsPerObject ? ', ...' : '';
    schemaLines.push(`${kind} ${name}${cols.length ? ` (${cols.join(', ')}${moreCols})` : ''}`);
  }
  if (tables.length + views.length > maxObjects) {
    schemaLines.push(`... (+${tables.length + views.length - maxObjects} more objects)`);
  }

  const sections = [
    `-- Dialect: T-SQL (SQLite WASM sandbox)`,
    `-- Database: ${databaseName || 'unknown'}`,
  ];
  if (schemaLines.length > 0) {
    sections.push(`-- Schema Summary:\n${schemaLines.map((l) => `--   ${l}`).join('\n')}`);
  }
  if (activeSql && activeSql.trim()) {
    sections.push(activeSql.trim());
  }

  return {
    databaseName,
    contextText: sections.join('\n\n'),
    errorText: typeof lastError === 'string' && lastError.trim() ? lastError.trim() : '',
  };
}

export function buildCodeMirrorSchema(dbEntry) {
  const schema = {};
  if (!dbEntry) return schema;
  for (const tbl of dbEntry.tables || []) {
    const colNames = (tbl.columns || []).map((c) => c.name).filter(Boolean);
    if (tbl.name) schema[tbl.name] = colNames;
    if (tbl.qualifiedName && tbl.qualifiedName !== tbl.name) {
      schema[tbl.qualifiedName] = colNames;
    }
  }
  for (const v of dbEntry.views || []) {
    if (v?.sqliteViewStatus === 'compiled') {
      if (v.name && !schema[v.name]) schema[v.name] = [];
      if (v.qualifiedName && !schema[v.qualifiedName]) schema[v.qualifiedName] = [];
    }
  }
  return schema;
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeResultSetToCsv(resultSet) {
  if (!resultSet || !Array.isArray(resultSet.columns)) return '';
  const header = resultSet.columns.map(escapeCsvCell).join(',');
  const rows = (resultSet.rows || []).map((row) =>
    (Array.isArray(row) ? row : []).map(escapeCsvCell).join(',')
  );
  return [header, ...rows].join('\r\n');
}

export function formatDatasetSize(rawBytes) {
  if (!Number.isFinite(rawBytes) || rawBytes <= 0) return '0 MB';
  return `${(rawBytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SQL_CURATED_EXAMPLES = {
  adventureworks: [
    {
      id: 'aw-top-products',
      title: 'Top 10 Highest-Priced Products',
      sql: 'SELECT TOP 10 ProductID, Name, Color, ListPrice\nFROM SalesLT.Product\nWHERE ListPrice > 500\nORDER BY ListPrice DESC, ProductID ASC;',
    },
    {
      id: 'aw-category-agg',
      title: 'Product Count & Avg Price by Category',
      sql: 'SELECT pc.Name AS CategoryName,\n       COUNT(p.ProductID) AS ProductCount,\n       ROUND(AVG(p.ListPrice), 2) AS AvgPrice\nFROM SalesLT.Product p\nINNER JOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID\nGROUP BY pc.Name\nHAVING COUNT(p.ProductID) >= 5\nORDER BY ProductCount DESC, CategoryName ASC;',
    },
    {
      id: 'aw-date-funcs',
      title: 'Order Dates with DATEPART & DATEDIFF',
      sql: 'SELECT TOP 10 SalesOrderID,\n       DATEPART(year, OrderDate) AS OrderYear,\n       DATEDIFF(day, OrderDate, ShipDate) AS ShipDays\nFROM SalesLT.SalesOrderHeader\nORDER BY SalesOrderID ASC;',
    },
  ],
  adventureworksdw2019: [
    {
      id: 'dw19-cte-territory',
      title: 'Internet Sales CTE by Territory',
      sql: 'WITH SalesCTE AS (\n  SELECT SalesTerritoryKey, SalesAmount\n  FROM dbo.FactInternetSales\n)\nSELECT t.SalesTerritoryRegion,\n       COUNT(*) AS OrderLines,\n       ROUND(SUM(s.SalesAmount), 2) AS TotalSales\nFROM SalesCTE s\nINNER JOIN dbo.DimSalesTerritory t ON s.SalesTerritoryKey = t.SalesTerritoryKey\nGROUP BY t.SalesTerritoryRegion\nORDER BY TotalSales DESC, t.SalesTerritoryRegion ASC;',
    },
    {
      id: 'dw19-view-timeseries',
      title: 'Query Compiled View vTimeSeries',
      sql: 'SELECT TOP 15 ModelRegion, CalendarYear, Month, Quantity, Amount\nFROM dbo.vTimeSeries\nORDER BY CalendarYear DESC, Month DESC;',
    },
  ],
  adventureworksdw2020: [
    {
      id: 'dw20-exists-currency',
      title: 'Active Currencies (EXISTS Subquery)',
      sql: 'SELECT COUNT(*) AS ActiveCurrencies\nFROM dbo.DimCurrency c\nWHERE EXISTS (\n  SELECT 1 FROM dbo.FactInternetSales f WHERE f.CurrencyKey = c.CurrencyKey\n);',
    },
    {
      id: 'dw20-product-revenue',
      title: 'Top Product Lines by Revenue',
      sql: 'SELECT TOP 10 p.ProductLine,\n       COUNT(*) AS OrderLines,\n       ROUND(SUM(f.SalesAmount), 2) AS Revenue\nFROM dbo.FactInternetSales f\nINNER JOIN dbo.DimProduct p ON f.ProductKey = p.ProductKey\nGROUP BY p.ProductLine\nORDER BY Revenue DESC;',
    },
  ],
};


// A non-null status is both the disabled reason and the visible feedback for Run/Check.
export function sqlQuestionStatus(ws, targetDbId, prepared) {
  if (ws.catalogLoading) return { message: 'Loading SQL dataset catalog...' };
  if (ws.catalogError) return { message: 'Unable to load SQL datasets: ' + ws.catalogError, retry: true };
  if (!ws.catalog.some(db => db.id === targetDbId)) {
    return { message: 'Database unavailable: ' + targetDbId, retry: true };
  }
  if (ws.loadingDbId) return { message: 'Loading ' + ws.loadingDbId + '...' };
  if (ws.dbError) return { message: ws.dbError, retry: true };
  if (ws.isRunning) return { message: 'Running SQL...' };
  if (!prepared) return { message: 'Preparing database...' };
  if (ws.loadedDbId !== targetDbId) return { message: 'Database not ready: ' + targetDbId, retry: true };
  return null;
}

// Display values must match exactly, even when the grading tolerance would accept both.
export function sameSqlRows(previous, next) {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  for (let i = 0; i < previous.length; i++) {
    const a = previous[i], b = next[i];
    if (a.length !== b.length) return false;
    for (let j = 0; j < a.length; j++) {
      if (!Object.is(a[j], b[j])) return false;
    }
  }
  return true;
}
