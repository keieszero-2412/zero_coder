#!/usr/bin/env python3
"""Offline SQL Server -> SQLite extraction pipeline for ZeroCoder Stage 2a.

Reads strictly from local SQL Server (Windows Auth + TrustServerCertificate=True)
and writes deterministic .sqlite files + manifest.json under .local/sql-dbs/.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

TARGET_DBS = [
    {
        "id": "adventureworks",
        "displayName": "AdventureWorks LT",
        "sqlServerDb": "adventureworks",
        "filename": "adventureworks.sqlite",
    },
    {
        "id": "adventureworksdw2019",
        "displayName": "AdventureWorks DW 2019",
        "sqlServerDb": "AdventureWorksDW2019",
        "filename": "AdventureWorksDW2019.sqlite",
    },
    {
        "id": "adventureworksdw2020",
        "displayName": "AdventureWorks DW 2020",
        "sqlServerDb": "AdventureWorksDW2020",
        "filename": "AdventureWorksDW2020.sqlite",
    },
]

SANITIZED_TSQL_TYPES = {"varbinary", "binary", "image"}
SANITIZED_COL_NAMES = {"passwordhash", "passwordsalt"}

RED_RAW_BYTES = 50 * 1024 * 1024
RED_GZIP_BYTES = 15 * 1024 * 1024
YELLOW_RAW_BYTES = 15 * 1024 * 1024
YELLOW_GZIP_BYTES = 5 * 1024 * 1024
TIER2_TARGET_RAW_BYTES = 45 * 1024 * 1024
TIER2_TARGET_GZIP_BYTES = 12 * 1024 * 1024

CONDITIONAL_FK_INDEX_PRIORITY = [
    ("FactInternetSales", "CurrencyKey"),
    ("FactInternetSales", "ProductKey"),
    ("FactInternetSales", "SalesTerritoryKey"),
    ("FactInternetSales", "CustomerKey"),
    ("FactResellerSales", "ProductKey"),
    ("FactResellerSales", "SalesTerritoryKey"),
    ("FactResellerSales", "CurrencyKey"),
]


def select_fk_index_candidates(table_models: list[dict[str, Any]]) -> list[tuple[str, str]]:
    """Return prioritized (table, fk_column) candidates that exist as FKs in table_models."""
    fk_pairs: set[tuple[str, str]] = set()
    for t in table_models:
        if t["name"] not in {"FactInternetSales", "FactResellerSales"}:
            continue
        for fk in t.get("foreignKeys", []):
            if len(fk.get("columns", [])) == 1:
                fk_pairs.add((t["name"], fk["columns"][0]))
    return [pair for pair in CONDITIONAL_FK_INDEX_PRIORITY if pair in fk_pairs]


def apply_conditional_fk_indexes(
    sqlite_path: Path,
    table_models: list[dict[str, Any]],
    ceiling_raw: int = TIER2_TARGET_RAW_BYTES,
    ceiling_gzip: int = TIER2_TARGET_GZIP_BYTES,
) -> dict[str, Any]:
    """Create prioritized FK indexes one by one, dropping any that breach the size ceiling."""
    candidates = select_fk_index_candidates(table_models)
    if not candidates:
        return {"appliedIndexes": [], "droppedIndexes": []}

    applied: list[dict[str, Any]] = []
    dropped: list[dict[str, Any]] = []

    def _measure() -> tuple[int, int]:
        raw = sqlite_path.stat().st_size
        gz = len(gzip.compress(sqlite_path.read_bytes(), compresslevel=9))
        return raw, gz

    for table_name, col_name in candidates:
        idx_name = f"idx_{table_name}_{col_name}"
        raw_before, gz_before = _measure()
        conn = sqlite3.connect(str(sqlite_path))
        try:
            conn.execute(
                f"CREATE INDEX IF NOT EXISTS {_quote_ident(idx_name)} "
                f"ON {_quote_ident(table_name)} ({_quote_ident(col_name)});"
            )
            conn.execute("VACUUM;")
            conn.commit()
        finally:
            conn.close()

        raw_after, gz_after = _measure()
        if raw_after <= ceiling_raw and gz_after <= ceiling_gzip:
            applied.append(
                {
                    "name": idx_name,
                    "table": table_name,
                    "column": col_name,
                    "rawBefore": raw_before,
                    "rawAfter": raw_after,
                    "gzipBefore": gz_before,
                    "gzipAfter": gz_after,
                    "status": "kept",
                }
            )
        else:
            conn = sqlite3.connect(str(sqlite_path))
            try:
                conn.execute(f"DROP INDEX IF EXISTS {_quote_ident(idx_name)};")
                conn.execute("VACUUM;")
                conn.commit()
            finally:
                conn.close()
            raw_reverted, gz_reverted = _measure()
            dropped.append(
                {
                    "name": idx_name,
                    "table": table_name,
                    "column": col_name,
                    "rawBefore": raw_before,
                    "rawAttempted": raw_after,
                    "gzipAttempted": gz_after,
                    "rawAfterDrop": raw_reverted,
                    "gzipAfterDrop": gz_reverted,
                    "status": "dropped_ceiling",
                }
            )

    return {"appliedIndexes": applied, "droppedIndexes": dropped}


def map_tsql_type(tsql_type: str) -> str:
    """Map a T-SQL data type name to its SQLite column affinity."""
    t = (tsql_type or "").strip().lower()
    if t in {"bit", "tinyint", "smallint", "int", "bigint"}:
        return "INTEGER"
    if t in {"decimal", "numeric", "money", "smallmoney"}:
        return "NUMERIC"
    if t in {"float", "real"}:
        return "REAL"
    if t in {"varbinary", "binary", "image"}:
        return "BLOB"
    return "TEXT"


def is_sanitized_column(col_name: str, tsql_type: str) -> bool:
    """Return True if column payload must be nulled out during extraction."""
    if (tsql_type or "").strip().lower() in SANITIZED_TSQL_TYPES:
        return True
    if (col_name or "").strip().lower() in SANITIZED_COL_NAMES:
        return True
    return False


def classify_size_tier(raw_bytes: int, gzip_bytes: int) -> str:
    """Classify DB payload against Stage 1 mobile 390x844 thresholds."""
    if raw_bytes > RED_RAW_BYTES or gzip_bytes > RED_GZIP_BYTES:
        return "Red"
    if raw_bytes > YELLOW_RAW_BYTES or gzip_bytes > YELLOW_GZIP_BYTES:
        return "Yellow"
    return "Green"


def select_trailing_datekey_window(
    datekey_counts: list[tuple[int | str, int]],
    keep_fraction: float,
) -> tuple[int | str | None, int, int]:
    """Select the trailing contiguous DateKey/Date cutoff keeping ~keep_fraction of rows.

    Args:
        datekey_counts: List of (DateKey_or_ISO_Date, row_count).
        keep_fraction: Target fraction of rows to retain (0 < keep_fraction <= 1).

    Returns:
        (cutoff_value, kept_rows, total_rows)
    """
    if not datekey_counts:
        return (None, 0, 0)
    sorted_desc = sorted(datekey_counts, key=lambda x: x[0], reverse=True)
    total_rows = sum(cnt for _, cnt in sorted_desc)
    target_rows = max(1, int(total_rows * keep_fraction))
    kept = 0
    cutoff = sorted_desc[0][0]
    for dk, cnt in sorted_desc:
        kept += cnt
        cutoff = dk
        if kept >= target_rows:
            break
    return (cutoff, kept, total_rows)


def _ps_single_quote(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def _build_ps_query_script(server: str, database: str, sql: str) -> str:
    conn_str = (
        f"Server={server};Database={database};Integrated Security=True;"
        "Encrypt=True;TrustServerCertificate=True;"
    )
    return f"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cs = @'
using System;
using System.Data.SqlClient;
using System.Globalization;
using System.IO;
using System.Text;

public static class ZcSqlBridge {{
  public static void Stream(string connStr, string sql) {{
    using (var conn = new SqlConnection(connStr)) {{
      conn.Open();
      using (var cmd = conn.CreateCommand()) {{
        cmd.CommandTimeout = 120;
        cmd.CommandText = sql;
        using (var reader = cmd.ExecuteReader()) {{
          int cols = reader.FieldCount;
          var types = new string[cols];
          for (int i = 0; i < cols; i++) types[i] = reader.GetDataTypeName(i).ToLowerInvariant();
          var sb = new StringBuilder(8192);
          var outWriter = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false), 65536);
          while (reader.Read()) {{
            sb.Clear();
            sb.Append('[');
            for (int i = 0; i < cols; i++) {{
              if (i > 0) sb.Append(',');
              if (reader.IsDBNull(i)) {{ sb.Append("null"); continue; }}
              object val = reader.GetValue(i);
              if (val is bool) {{
                sb.Append((bool)val ? '1' : '0');
              }} else if (val is DateTime) {{
                DateTime dt = (DateTime)val;
                sb.Append('"');
                if (types[i] == "date") sb.Append(dt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
                else if (dt.Millisecond != 0) sb.Append(dt.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture));
                else sb.Append(dt.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture));
                sb.Append('"');
              }} else if (val is byte || val is short || val is int || val is long || val is decimal || val is double || val is float) {{
                sb.Append(Convert.ToString(val, CultureInfo.InvariantCulture));
              }} else {{
                string s = val.ToString();
                sb.Append('"');
                for (int c = 0; c < s.Length; c++) {{
                  char ch = s[c];
                  switch (ch) {{
                    case '"': sb.Append("\\\\\\""); break;
                    case '\\\\': sb.Append("\\\\\\\\"); break;
                    case '\\b': sb.Append("\\\\b"); break;
                    case '\\f': sb.Append("\\\\f"); break;
                    case '\\n': sb.Append("\\\\n"); break;
                    case '\\r': sb.Append("\\\\r"); break;
                    case '\\t': sb.Append("\\\\t"); break;
                    default:
                      if (ch < 32) sb.AppendFormat("\\\\u{{0:x4}}", (int)ch);
                      else sb.Append(ch);
                      break;
                  }}
                }}
                sb.Append('"');
              }}
            }}
            sb.Append(']');
            outWriter.WriteLine(sb.ToString());
          }}
          outWriter.Flush();
        }}
      }}
    }}
  }}
}}
'@
Add-Type -TypeDefinition $cs -ReferencedAssemblies 'System.Data'
[ZcSqlBridge]::Stream({_ps_single_quote(conn_str)}, {_ps_single_quote(sql)})
"""


def query_sqlserver_rows(server: str, database: str, sql: str) -> list[list[Any]]:
    """Run a read-only SQL Server query via .NET SqlClient stdout pipe."""
    return list(stream_sqlserver_rows(server, database, sql))


def stream_sqlserver_rows(server: str, database: str, sql: str):
    """Stream rows from SQL Server as parsed Python lists via stdout pipe."""
    import base64

    ps_script = _build_ps_query_script(server, database, sql)
    encoded = base64.b64encode(ps_script.encode("utf-16-le")).decode("ascii")
    proc = subprocess.Popen(
        ["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )
    assert proc.stdout is not None and proc.stderr is not None

    for line in proc.stdout:
        stripped = line.strip()
        if stripped:
            yield json.loads(stripped)

    stderr_text = proc.stderr.read().strip()
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"SQL Server query failed on {database} (exit {rc}): {stderr_text}")


def verify_runtime_schemas(server: str) -> dict[str, dict[str, Any]]:
    """Step 0 runtime verification of databases, tables, columns, and FKs."""
    db_rows = query_sqlserver_rows(
        server,
        "master",
        "SELECT name, state_desc FROM sys.databases WHERE name IN ('adventureworks','AdventureWorksDW2019','AdventureWorksDW2020')",
    )
    db_states = {r[0]: r[1] for r in db_rows}
    metadata: dict[str, dict[str, Any]] = {}

    for spec in TARGET_DBS:
        db_name = spec["sqlServerDb"]
        if db_states.get(db_name) != "ONLINE":
            raise RuntimeError(f"BLOCKED: Database {db_name} state={db_states.get(db_name)}")

        tables_rows = query_sqlserver_rows(
            server,
            db_name,
            """
            SELECT s.name, t.name, t.object_id
            FROM sys.tables t
            JOIN sys.schemas s ON t.schema_id = s.schema_id
            WHERE t.is_ms_shipped = 0
            ORDER BY s.name, t.name
            """,
        )
        bare_names = [r[1] for r in tables_rows]
        if len(bare_names) != len(set(bare_names)):
            raise RuntimeError(f"BLOCKED: Bare table name collision detected in {db_name}")

        cols_rows = query_sqlserver_rows(
            server,
            db_name,
            """
            SELECT s.name, t.name, c.column_id, c.name, ty.name,
                   c.max_length, c.precision, c.scale, c.is_nullable, c.is_identity
            FROM sys.columns c
            JOIN sys.tables t ON c.object_id = t.object_id
            JOIN sys.schemas s ON t.schema_id = s.schema_id
            JOIN sys.types ty ON c.user_type_id = ty.user_type_id
            WHERE t.is_ms_shipped = 0
            ORDER BY s.name, t.name, c.column_id
            """,
        )

        pk_rows = query_sqlserver_rows(
            server,
            db_name,
            """
            SELECT s.name, t.name, ic.key_ordinal, c.name
            FROM sys.indexes i
            JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
            JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
            JOIN sys.tables t ON i.object_id = t.object_id
            JOIN sys.schemas s ON t.schema_id = s.schema_id
            WHERE i.is_primary_key = 1 AND t.is_ms_shipped = 0
            ORDER BY s.name, t.name, ic.key_ordinal
            """,
        )

        fk_rows = query_sqlserver_rows(
            server,
            db_name,
            """
            SELECT fk.name,
                   ps.name, pt.name, pc.name,
                   rs.name, rt.name, rc.name,
                   fkc.constraint_column_id
            FROM sys.foreign_keys fk
            JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
            JOIN sys.tables pt ON fkc.parent_object_id = pt.object_id
            JOIN sys.schemas ps ON pt.schema_id = ps.schema_id
            JOIN sys.columns pc ON fkc.parent_object_id = pc.object_id AND fkc.parent_column_id = pc.column_id
            JOIN sys.tables rt ON fkc.referenced_object_id = rt.object_id
            JOIN sys.schemas rs ON rt.schema_id = rs.schema_id
            JOIN sys.columns rc ON fkc.referenced_object_id = rc.object_id AND fkc.referenced_column_id = rc.column_id
            WHERE pt.is_ms_shipped = 0 AND rt.is_ms_shipped = 0
            ORDER BY fk.name, fkc.constraint_column_id
            """,
        )

        view_rows = query_sqlserver_rows(
            server,
            db_name,
            """
            SELECT s.name, v.name, m.definition
            FROM sys.views v
            JOIN sys.schemas s ON v.schema_id = s.schema_id
            JOIN sys.sql_modules m ON v.object_id = m.object_id
            WHERE v.is_ms_shipped = 0
            ORDER BY s.name, v.name
            """,
        )

        uniq_rows = query_sqlserver_rows(
            server,
            db_name,
            """
            SELECT s.name, t.name, i.name, ic.key_ordinal, c.name
            FROM sys.indexes i
            JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
            JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
            JOIN sys.tables t ON i.object_id = t.object_id
            JOIN sys.schemas s ON t.schema_id = s.schema_id
            WHERE i.is_unique = 1 AND i.is_primary_key = 0 AND i.has_filter = 0 AND t.is_ms_shipped = 0
            ORDER BY s.name, t.name, i.name, ic.key_ordinal
            """,
        )

        metadata[db_name] = {
            "tables": tables_rows,
            "columns": cols_rows,
            "pks": pk_rows,
            "fks": fk_rows,
            "views": view_rows,
            "uniques": uniq_rows,
        }
    return metadata


def _quote_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _build_table_models(meta: dict[str, Any]) -> list[dict[str, Any]]:
    tables: dict[tuple[str, str], dict[str, Any]] = {}
    for schema, tname, _ in meta["tables"]:
        tables[(schema, tname)] = {
            "schema": schema,
            "name": tname,
            "qualifiedName": f"{schema}.{tname}",
            "columns": [],
            "primaryKey": [],
            "foreignKeys": [],
        }

    pk_map: dict[tuple[str, str], list[str]] = {}
    for schema, tname, _, col in meta["pks"]:
        pk_map.setdefault((schema, tname), []).append(col)

    fk_grouped: dict[tuple[str, str, str], dict[str, Any]] = {}
    for fk_name, ps, pt, pc, rs, rt, rc, _ in meta["fks"]:
        key = (ps, pt, fk_name)
        entry = fk_grouped.setdefault(
            key,
            {
                "name": fk_name,
                "columns": [],
                "refSchema": rs,
                "refTable": rt,
                "refQualifiedName": f"{rs}.{rt}",
                "refColumns": [],
            },
        )
        entry["columns"].append(pc)
        entry["refColumns"].append(rc)

    for (ps, pt, _), fk_entry in fk_grouped.items():
        if (ps, pt) in tables:
            tables[(ps, pt)]["foreignKeys"].append(fk_entry)

    for schema, tname, _, cname, tsql_type, max_len, prec, scale, nullable, is_ident in meta["columns"]:
        key = (schema, tname)
        if key not in tables:
            continue
        pks = pk_map.get(key, [])
        sanitized = is_sanitized_column(cname, tsql_type)
        tables[key]["columns"].append(
            {
                "name": cname,
                "tsqlType": tsql_type,
                "sqliteType": map_tsql_type(tsql_type),
                "maxLength": max_len,
                "precision": prec,
                "scale": scale,
                "nullable": bool(nullable),
                "isIdentity": bool(is_ident),
                "isPrimaryKey": cname in pks,
                "sanitizedNull": sanitized,
            }
        )

    for key, tmodel in tables.items():
        tmodel["primaryKey"] = pk_map.get(key, [])

    uniq_grouped: dict[tuple[str, str, str], list[str]] = {}
    for schema, tname, iname, _, cname in meta.get("uniques", []):
        uniq_grouped.setdefault((schema, tname, iname), []).append(cname)
    for (schema, tname, _), cols in uniq_grouped.items():
        if (schema, tname) in tables:
            tables[(schema, tname)].setdefault("uniqueConstraints", []).append(cols)

    return sorted(tables.values(), key=lambda t: t["name"].lower())


def _create_sqlite_db(
    server: str,
    spec: dict[str, Any],
    meta: dict[str, Any],
    sqlite_path: Path,
    fact_inventory_cutoff: int | str | None = None,
    fact_inventory_date_col: str = "DateKey",
) -> dict[str, Any]:
    if sqlite_path.exists():
        sqlite_path.unlink()

    table_models = _build_table_models(meta)
    sanitized_columns: list[str] = []
    conn = sqlite3.connect(str(sqlite_path))
    try:
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = OFF;")

        for t in table_models:
            col_defs = []
            for col in t["columns"]:
                col_defs.append(f"{_quote_ident(col['name'])} {col['sqliteType']}")
                if col["sanitizedNull"]:
                    sanitized_columns.append(f"{t['qualifiedName']}.{col['name']}")
            if t["primaryKey"]:
                pk_cols = ", ".join(_quote_ident(c) for c in t["primaryKey"])
                col_defs.append(f"PRIMARY KEY ({pk_cols})")
            for ucols in t.get("uniqueConstraints", []):
                u_str = ", ".join(_quote_ident(c) for c in ucols)
                col_defs.append(f"UNIQUE ({u_str})")
            for fk in t["foreignKeys"]:
                fk_cols = ", ".join(_quote_ident(c) for c in fk["columns"])
                ref_cols = ", ".join(_quote_ident(c) for c in fk["refColumns"])
                col_defs.append(
                    f"FOREIGN KEY ({fk_cols}) REFERENCES {_quote_ident(fk['refTable'])} ({ref_cols})"
                )
            ddl = f"CREATE TABLE {_quote_ident(t['name'])} (\n  " + ",\n  ".join(col_defs) + "\n);"
            conn.execute(ddl)

        conn.commit()

        for t in table_models:
            select_exprs = []
            for col in t["columns"]:
                if col["sanitizedNull"]:
                    select_exprs.append(f"NULL AS [{col['name']}]")
                else:
                    select_exprs.append(f"[{col['name']}]")
            where_clause = ""
            if fact_inventory_cutoff is not None and t["name"] == "FactProductInventory":
                if isinstance(fact_inventory_cutoff, int):
                    where_clause = f" WHERE [{fact_inventory_date_col}] >= {fact_inventory_cutoff}"
                else:
                    safe_val = str(fact_inventory_cutoff).replace("'", "''")
                    where_clause = f" WHERE [{fact_inventory_date_col}] >= '{safe_val}'"
            select_sql = (
                f"SELECT {', '.join(select_exprs)} FROM [{t['schema']}].[{t['name']}]{where_clause}"
            )
            placeholders = ", ".join("?" for _ in t["columns"])
            insert_sql = f"INSERT INTO {_quote_ident(t['name'])} VALUES ({placeholders})"

            batch: list[list[Any]] = []
            row_count = 0
            for row in stream_sqlserver_rows(server, spec["sqlServerDb"], select_sql):
                batch.append(row)
                row_count += 1
                if len(batch) >= 5000:
                    conn.executemany(insert_sql, batch)
                    batch.clear()
            if batch:
                conn.executemany(insert_sql, batch)
                batch.clear()
            conn.commit()
            t["rowCount"] = row_count

        views_manifest = []
        for vschema, vname, vdef in meta["views"]:
            view_status = "deferred_tsql"
            if vdef:
                cleaned = re.sub(
                    r"^\s*CREATE\s+VIEW\s+(?:\[?\w+\]?\.)?\[?(\w+)\]?",
                    lambda m: f"CREATE VIEW {_quote_ident(m.group(1))}",
                    vdef.strip(),
                    flags=re.IGNORECASE,
                )
                cleaned = re.sub(r"\[(\w+)\]\.\[(\w+)\]", r'"\2"', cleaned)
                try:
                    conn.execute(cleaned)
                    view_status = "compiled"
                except sqlite3.Error:
                    view_status = "deferred_tsql"
            views_manifest.append(
                {
                    "schema": vschema,
                    "name": vname,
                    "qualifiedName": f"{vschema}.{vname}",
                    "sqliteViewStatus": view_status,
                }
            )
        conn.commit()

        conn.execute("PRAGMA foreign_keys = ON;")
        fk_violations = conn.execute("PRAGMA foreign_key_check;").fetchall()
        if fk_violations:
            raise RuntimeError(f"Foreign key violations in {spec['id']}: {fk_violations[:5]}")

        integrity = conn.execute("PRAGMA integrity_check;").fetchone()[0]
        if integrity != "ok":
            raise RuntimeError(f"integrity_check failed in {spec['id']}: {integrity}")

        conn.execute("PRAGMA journal_mode = DELETE;")
        conn.execute("VACUUM;")
        conn.commit()
    finally:
        conn.close()

    raw_bytes = sqlite_path.stat().st_size
    file_bytes = sqlite_path.read_bytes()
    gzip_est = len(gzip.compress(file_bytes, compresslevel=9))
    sha256 = hashlib.sha256(file_bytes).hexdigest().upper()
    return {
        "rawBytes": raw_bytes,
        "gzipEstimateBytes": gzip_est,
        "sha256": sha256,
        "sizeTier": classify_size_tier(raw_bytes, gzip_est),
        "integrityCheck": integrity,
        "foreignKeyCheckViolations": 0,
        "sanitizedColumns": sorted(sanitized_columns),
        "tables": table_models,
        "views": views_manifest,
    }


def _top_sqlite_table_sizes(sqlite_path: Path) -> list[dict[str, Any]]:
    conn = sqlite3.connect(str(sqlite_path))
    try:
        rows = conn.execute(
            """
            SELECT name, SUM(pgsize) AS bytes
            FROM dbstat
            WHERE aggregate = 1
            GROUP BY name
            ORDER BY bytes DESC
            LIMIT 10
            """
        ).fetchall()
        return [{"name": r[0], "bytes": int(r[1]), "mb": round(r[1] / (1024 * 1024), 2)} for r in rows]
    except sqlite3.Error:
        return []
    finally:
        conn.close()


def run_extraction(server: str, output_dir: Path) -> dict[str, Any]:
    """Run full extraction for all 3 databases and write manifest.json."""
    output_dir.mkdir(parents=True, exist_ok=True)
    metadata = verify_runtime_schemas(server)
    manifest_dbs = []

    for spec in TARGET_DBS:
        db_name = spec["sqlServerDb"]
        sqlite_path = output_dir / spec["filename"]
        meta = metadata[db_name]

        tier1 = _create_sqlite_db(server, spec, meta, sqlite_path, fact_inventory_cutoff=None)
        tier1_raw = tier1["rawBytes"]
        tier1_gzip = tier1["gzipEstimateBytes"]

        final_stats = tier1
        is_subset = False
        subset_details = None

        if tier1["sizeTier"] == "Red":
            # Verify FactProductInventory is a leaf table (0 incoming FKs)
            incoming_fks = [
                fk[0] for fk in meta["fks"] if fk[5] == "FactProductInventory"
            ]
            if incoming_fks:
                raise RuntimeError(
                    f"BLOCKED: FactProductInventory has incoming FKs in {db_name}: {incoming_fks}"
                )
            fpi_cols = [c[3] for c in meta["columns"] if c[1] == "FactProductInventory"]
            date_col = "DateKey" if "DateKey" in fpi_cols else ("Date" if "Date" in fpi_cols else None)
            if not date_col:
                raise RuntimeError(f"BLOCKED: FactProductInventory in {db_name} lacks DateKey/Date column")

            dk_rows = query_sqlserver_rows(
                server,
                db_name,
                f"SELECT [{date_col}], COUNT(*) FROM dbo.FactProductInventory GROUP BY [{date_col}] ORDER BY [{date_col}] ASC",
            )
            datekey_counts = [(int(r[0]) if date_col == "DateKey" else str(r[0]), int(r[1])) for r in dk_rows]
            # Target <= 45 MB raw and <= 12 MB gzip estimate by scaling FactProductInventory
            fraction = 0.12 if tier1_raw > 70 * 1024 * 1024 else 0.25
            for _ in range(3):
                cutoff, kept_rows, total_rows = select_trailing_datekey_window(
                    datekey_counts, fraction
                )
                tier2 = _create_sqlite_db(
                    server,
                    spec,
                    meta,
                    sqlite_path,
                    fact_inventory_cutoff=cutoff,
                    fact_inventory_date_col=date_col,
                )
                is_subset = True
                subset_details = {
                    "table": "dbo.FactProductInventory",
                    "dateColumn": date_col,
                    "incomingForeignKeys": 0,
                    "cutoffValue": cutoff,
                    "maxValue": max(dk for dk, _ in datekey_counts),
                    "keptRows": kept_rows,
                    "originalRows": total_rows,
                    "keepFraction": round(kept_rows / total_rows, 4) if total_rows else 0,
                }
                final_stats = tier2
                if (
                    tier2["rawBytes"] <= TIER2_TARGET_RAW_BYTES
                    and tier2["gzipEstimateBytes"] <= TIER2_TARGET_GZIP_BYTES
                ):
                    break
                # Reduce fraction proportionally for next pass
                ratio_raw = TIER2_TARGET_RAW_BYTES / max(1, tier2["rawBytes"])
                ratio_gz = TIER2_TARGET_GZIP_BYTES / max(1, tier2["gzipEstimateBytes"])
                fraction = max(0.02, fraction * min(ratio_raw, ratio_gz) * 0.85)

        idx_report = apply_conditional_fk_indexes(sqlite_path, final_stats["tables"])
        if idx_report["appliedIndexes"] or idx_report["droppedIndexes"]:
            conn_chk = sqlite3.connect(str(sqlite_path))
            try:
                conn_chk.execute("PRAGMA foreign_keys = ON;")
                fk_v = conn_chk.execute("PRAGMA foreign_key_check;").fetchall()
                if fk_v:
                    raise RuntimeError(f"Post-index foreign_key_check failed in {spec['id']}: {fk_v[:5]}")
                integ = conn_chk.execute("PRAGMA integrity_check;").fetchone()[0]
                if integ != "ok":
                    raise RuntimeError(f"Post-index integrity_check failed in {spec['id']}: {integ}")
            finally:
                conn_chk.close()
            updated_bytes = sqlite_path.read_bytes()
            final_stats["rawBytes"] = len(updated_bytes)
            final_stats["gzipEstimateBytes"] = len(gzip.compress(updated_bytes, compresslevel=9))
            final_stats["sha256"] = hashlib.sha256(updated_bytes).hexdigest().upper()
            final_stats["sizeTier"] = classify_size_tier(
                final_stats["rawBytes"], final_stats["gzipEstimateBytes"]
            )

        gz_path = sqlite_path.with_name(f"{spec['filename']}.gz")
        gz_bytes = gzip.compress(sqlite_path.read_bytes(), compresslevel=9)
        gz_path.write_bytes(gz_bytes)
        gz_sha256 = hashlib.sha256(gz_bytes).hexdigest().upper()

        needs_owner_input = final_stats["sizeTier"] == "Red"
        manifest_dbs.append(
            {
                "id": spec["id"],
                "displayName": spec["displayName"],
                "sqlServerDb": db_name,
                "filename": spec["filename"],
                "sha256": final_stats["sha256"],
                "gzipFilename": gz_path.name,
                "gzipBytes": len(gz_bytes),
                "gzipSha256": gz_sha256,
                "tier1RawBytes": tier1_raw,
                "tier1GzipEstimateBytes": tier1_gzip,
                "rawBytes": final_stats["rawBytes"],
                "gzipEstimateBytes": final_stats["gzipEstimateBytes"],
                "gzipEstimateNote": "Python gzip level 9 estimate; production R2/Cloudflare delivery uses Brotli/gzip.",
                "sizeTier": final_stats["sizeTier"],
                "isSubset": is_subset,
                "subsetDetails": subset_details,
                "appliedIndexes": idx_report["appliedIndexes"],
                "droppedIndexes": idx_report["droppedIndexes"],
                "needsOwnerInput": needs_owner_input,
                "topTablesBySqliteBytes": _top_sqlite_table_sizes(sqlite_path) if needs_owner_input else [],
                "integrityCheck": final_stats["integrityCheck"],
                "foreignKeyCheckViolations": final_stats["foreignKeyCheckViolations"],
                "sanitizedColumns": final_stats["sanitizedColumns"],
                "views": final_stats["views"],
                "tables": final_stats["tables"],
            }
        )

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sourceServer": server,
        "databases": manifest_dbs,
    }
    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=False), encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract SQL Server DBs to SQLite")
    parser.add_argument("--server", default=r".\SQLEXPRESS")
    parser.add_argument("--output", default=".local/sql-dbs")
    args = parser.parse_args()

    manifest = run_extraction(args.server, Path(args.output))
    summary = [
        {
            "id": d["id"],
            "tier1MB": round(d["tier1RawBytes"] / (1024 * 1024), 2),
            "tier1GzipMB": round(d["tier1GzipEstimateBytes"] / (1024 * 1024), 2),
            "finalMB": round(d["rawBytes"] / (1024 * 1024), 2),
            "finalGzipMB": round(d["gzipEstimateBytes"] / (1024 * 1024), 2),
            "sizeTier": d["sizeTier"],
            "isSubset": d["isSubset"],
            "needsOwnerInput": d["needsOwnerInput"],
        }
        for d in manifest["databases"]
    ]
    print(json.dumps({"status": "OK", "databases": summary}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
