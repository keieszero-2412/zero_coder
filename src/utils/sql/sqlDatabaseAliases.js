/**
 * Fixed Database Alias Table mapped from Learn SQL Manifest
 * (.local/sql-dbs/manifest.json).
 */

export const LEARN_SQL_DATABASES = Object.freeze([
  { id: 'adventureworks', displayName: 'AdventureWorks LT' },
  { id: 'adventureworksdw2019', displayName: 'AdventureWorks DW 2019' },
  { id: 'adventureworksdw2020', displayName: 'AdventureWorks DW 2020' },
]);

export const SQL_DATABASE_ALIASES = Object.freeze({
  adventureworks: 'adventureworks',
  adventureworkslt: 'adventureworks',
  adventureworkslt2019: 'adventureworks',
  adventureworkslt2022: 'adventureworks',
  adventureworks_lt: 'adventureworks',
  'adventureworks lt': 'adventureworks',

  adventureworksdw2019: 'adventureworksdw2019',
  adventureworksdw: 'adventureworksdw2019',
  adventureworks_dw_2019: 'adventureworksdw2019',
  'adventureworks dw 2019': 'adventureworksdw2019',

  adventureworksdw2020: 'adventureworksdw2020',
  adventureworks_dw_2020: 'adventureworksdw2020',
  'adventureworks dw 2020': 'adventureworksdw2020',
});

export function normalizeSqlDatabaseName(rawName) {
  let s = String(rawName || '').trim();
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('"') && s.endsWith('"'))) {
    s = s.slice(1, -1).trim();
  }
  return s.toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Resolves a T-SQL `USE <db>` target against the Learn SQL manifest alias table.
 * @param {string} rawName
 * @param {Array<{id: string, displayName?: string}>|null} [catalog]
 */
export function resolveSqlDatabaseAlias(rawName, catalog = null) {
  const normalized = normalizeSqlDatabaseName(rawName);
  const availableList = Array.isArray(catalog) && catalog.length > 0 ? catalog : LEARN_SQL_DATABASES;
  const availableIds = availableList.map((d) => d.id);

  const mappedId = SQL_DATABASE_ALIASES[normalized];
  if (mappedId && availableIds.includes(mappedId)) {
    const entry = availableList.find((d) => d.id === mappedId);
    return {
      ok: true,
      dbId: mappedId,
      displayName: entry?.displayName || mappedId,
    };
  }

  // Fallback: exact case-insensitive match on catalog id or displayName
  const direct = availableList.find(
    (d) =>
      normalizeSqlDatabaseName(d.id) === normalized ||
      normalizeSqlDatabaseName(d.displayName) === normalized
  );
  if (direct) {
    return {
      ok: true,
      dbId: direct.id,
      displayName: direct.displayName || direct.id,
    };
  }

  const availableLabels = availableList
    .map((d) => (d.displayName ? `${d.id} (${d.displayName})` : d.id))
    .join(', ');
  return {
    ok: false,
    requestedName: String(rawName || '').trim(),
    availableIds,
    error: `Unknown database "${String(rawName || '').trim()}". Available databases: ${availableLabels}.`,
  };
}
