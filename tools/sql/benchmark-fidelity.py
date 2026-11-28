#!/usr/bin/env python3
"""Query fidelity benchmark comparing local SQL Server vs extracted SQLite DBs."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _load_extract_module():
    mod_path = Path(__file__).resolve().parent / "extract-sqlite.py"
    spec = importlib.util.spec_from_file_location("extract_sqlite", mod_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def normalize_row_value(val: Any) -> Any:
    """Normalize a single cell value into a canonical JSON-serializable token."""
    if val is None:
        return "__NULL__"
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, int):
        return val
    if isinstance(val, float):
        if abs(val - round(val)) < 1e-12:
            return int(round(val))
        return round(val, 6)
    if isinstance(val, str):
        return val.strip()
    return str(val)


def compute_rows_checksum(rows: list[list[Any]]) -> str:
    """Compute a deterministic SHA-256 checksum over normalized rows."""
    norm_rows = [[normalize_row_value(cell) for cell in row] for row in rows]
    payload = json.dumps(norm_rows, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest().upper()


def _max_numeric_delta(rows_a: list[list[Any]], rows_b: list[list[Any]]) -> float:
    max_delta = 0.0
    for ra, rb in zip(rows_a, rows_b):
        for ca, cb in zip(ra, rb):
            if isinstance(ca, (int, float)) and isinstance(cb, (int, float)):
                delta = abs(float(ca) - float(cb))
                if delta > max_delta:
                    max_delta = delta
    return round(max_delta, 8)


def compare_query_results(
    sqlsrv_rows: list[list[Any]],
    sqlite_rows: list[list[Any]],
    expected_divergence_reason: str | None = None,
) -> dict[str, Any]:
    """Compare SQL Server and SQLite result sets with strict checksum & delta rules."""
    cs_srv = compute_rows_checksum(sqlsrv_rows)
    cs_sq = compute_rows_checksum(sqlite_rows)
    max_delta = _max_numeric_delta(sqlsrv_rows, sqlite_rows)
    checksum_match = cs_srv == cs_sq and len(sqlsrv_rows) == len(sqlite_rows)

    if checksum_match and max_delta == 0.0:
        status = "EXACT_MATCH"
        notes = None
    elif expected_divergence_reason:
        status = "KNOWN_DIVERGENCE"
        notes = expected_divergence_reason
    else:
        status = "FAIL"
        notes = (
            f"Unexpected mismatch: rows {len(sqlsrv_rows)} vs {len(sqlite_rows)}, "
            f"maxNumericDelta={max_delta}"
        )

    return {
        "sqlServerRowCount": len(sqlsrv_rows),
        "sqliteRowCount": len(sqlite_rows),
        "sqlServerChecksum": cs_srv,
        "sqliteChecksum": cs_sq,
        "checksumMatch": checksum_match,
        "maxNumericDelta": max_delta,
        "status": status,
        "notes": notes,
    }


def run_benchmark(server: str, db_dir: Path, spec_path: Path) -> dict[str, Any]:
    extract_mod = _load_extract_module()
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    results = []

    for q in spec["queries"]:
        sqlite_path = db_dir / q["sqliteFile"]
        if not sqlite_path.exists():
            raise FileNotFoundError(f"Missing SQLite file: {sqlite_path}")

        try:
            sqlsrv_rows = extract_mod.query_sqlserver_rows(server, q["sqlServerDb"], q["tsql"])
        except Exception as exc:
            results.append(
                {
                    "id": q["id"],
                    "dbId": q["dbId"],
                    "constructs": q["constructs"],
                    "sqlServerRowCount": None,
                    "sqliteRowCount": None,
                    "checksumMatch": False,
                    "maxNumericDelta": None,
                    "sqliteElapsedMs": None,
                    "status": "FAIL",
                    "notes": f"SQL Server query error: {exc}",
                }
            )
            continue

        conn = sqlite3.connect(str(sqlite_path))
        try:
            t0 = time.perf_counter()
            cur = conn.execute(q["sqlite"])
            sqlite_rows = [list(r) for r in cur.fetchall()]
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 3)
        except sqlite3.Error as exc:
            results.append(
                {
                    "id": q["id"],
                    "dbId": q["dbId"],
                    "constructs": q["constructs"],
                    "sqlServerRowCount": len(sqlsrv_rows),
                    "sqliteRowCount": None,
                    "checksumMatch": False,
                    "maxNumericDelta": None,
                    "sqliteElapsedMs": None,
                    "status": "FAIL",
                    "notes": f"SQLite query error: {exc}",
                }
            )
            continue
        finally:
            conn.close()

        cmp_res = compare_query_results(
            sqlsrv_rows,
            sqlite_rows,
            expected_divergence_reason=q.get("expectedDivergenceReason"),
        )
        cmp_res.update(
            {
                "id": q["id"],
                "dbId": q["dbId"],
                "constructs": q["constructs"],
                "sqliteElapsedMs": elapsed_ms,
                "slowJoinFlag": elapsed_ms > 250.0,
            }
        )
        results.append(cmp_res)

    summary = {
        "total": len(results),
        "exactMatch": sum(1 for r in results if r["status"] == "EXACT_MATCH"),
        "knownDivergence": sum(1 for r in results if r["status"] == "KNOWN_DIVERGENCE"),
        "fail": sum(1 for r in results if r["status"] == "FAIL"),
        "slowQueriesOver250ms": [r["id"] for r in results if r.get("slowJoinFlag")],
    }
    report = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sourceServer": server,
        "summary": summary,
        "results": results,
    }
    out_path = db_dir / "fidelity-report.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Stage 2a SQL fidelity benchmark")
    parser.add_argument("--server", default=r".\SQLEXPRESS")
    parser.add_argument("--db-dir", default=".local/sql-dbs")
    parser.add_argument("--queries", default="tools/sql/benchmark-queries.json")
    args = parser.parse_args()

    report = run_benchmark(args.server, Path(args.db_dir), Path(args.queries))
    print(json.dumps(report["summary"], indent=2))
    return 1 if report["summary"]["fail"] > 0 else 0


if __name__ == "__main__":
    sys.exit(main())
