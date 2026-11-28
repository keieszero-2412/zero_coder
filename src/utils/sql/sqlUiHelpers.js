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

export function canSelectTop1000(viewEntry) {
  if (viewEntry?.sqliteViewStatus === 'deferred_tsql') {
    return {
      allowed: false,
      reason: 'This T-SQL view uses constructs deferred from SQLite compilation; Select Top 1000 is disabled.',
    };
  }
  return { allowed: true, reason: null };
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
