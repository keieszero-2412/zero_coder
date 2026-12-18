import { MSSQL, SQLDialect, sql } from '@codemirror/lang-sql';

// Keep mixed-case schema names bare. CodeMirror still quotes names with spaces.
const dialect = SQLDialect.define({ ...MSSQL.spec, caseInsensitiveIdentifiers: true });

export function sqlEditorLanguage(schema) {
  return sql({ dialect, schema, upperCaseKeywords: true });
}
