import importlib.util
import sqlite3
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_mod(rel_path: str, name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


extract_mod = _load_mod("tools/sql/extract-sqlite.py", "extract_sqlite")
bench_mod = _load_mod("tools/sql/benchmark-fidelity.py", "benchmark_fidelity")


class TestExtractSqliteHelpers(unittest.TestCase):
    def test_map_tsql_type(self):
        self.assertEqual(extract_mod.map_tsql_type("int"), "INTEGER")
        self.assertEqual(extract_mod.map_tsql_type("BIT"), "INTEGER")
        self.assertEqual(extract_mod.map_tsql_type("money"), "NUMERIC")
        self.assertEqual(extract_mod.map_tsql_type("DECIMAL"), "NUMERIC")
        self.assertEqual(extract_mod.map_tsql_type("float"), "REAL")
        self.assertEqual(extract_mod.map_tsql_type("varbinary"), "BLOB")
        self.assertEqual(extract_mod.map_tsql_type("nvarchar"), "TEXT")
        self.assertEqual(extract_mod.map_tsql_type("datetime"), "TEXT")

    def test_is_sanitized_column(self):
        self.assertTrue(extract_mod.is_sanitized_column("ThumbNailPhoto", "varbinary"))
        self.assertTrue(extract_mod.is_sanitized_column("PasswordHash", "varchar"))
        self.assertTrue(extract_mod.is_sanitized_column("PasswordSalt", "varchar"))
        self.assertFalse(extract_mod.is_sanitized_column("Name", "nvarchar"))
        self.assertFalse(extract_mod.is_sanitized_column("ListPrice", "money"))

    def test_classify_size_tier(self):
        self.assertEqual(extract_mod.classify_size_tier(2 * 1024 * 1024, 1 * 1024 * 1024), "Green")
        self.assertEqual(extract_mod.classify_size_tier(20 * 1024 * 1024, 6 * 1024 * 1024), "Yellow")
        self.assertEqual(extract_mod.classify_size_tier(51 * 1024 * 1024, 10 * 1024 * 1024), "Red")
        self.assertEqual(extract_mod.classify_size_tier(40 * 1024 * 1024, 16 * 1024 * 1024), "Red")

    def test_select_trailing_datekey_window(self):
        counts = [(20200101, 100), (20200201, 200), (20200301, 300), (20200401, 400)]
        cutoff, kept, total = extract_mod.select_trailing_datekey_window(counts, 0.5)
        self.assertEqual(total, 1000)
        self.assertEqual(cutoff, 20200301)
        self.assertEqual(kept, 700)

    def test_row_checksum_and_comparator(self):
        rows_a = [[1, "Road-150", None, 3578.27]]
        rows_b = [[1, "Road-150 ", None, 3578.27]]
        res_ok = bench_mod.compare_query_results(rows_a, rows_b)
        self.assertEqual(res_ok["status"], "EXACT_MATCH")
        self.assertTrue(res_ok["checksumMatch"])

        rows_drift = [[1, "Road-150", None, 3578.28]]
        res_div = bench_mod.compare_query_results(rows_a, rows_drift, "float64 drift")
        self.assertEqual(res_div["status"], "KNOWN_DIVERGENCE")
        self.assertGreater(res_div["maxNumericDelta"], 0.0)

        res_fail = bench_mod.compare_query_results(rows_a, rows_drift, None)
        self.assertEqual(res_fail["status"], "FAIL")

    def test_select_and_apply_conditional_fk_indexes_with_ceiling(self):
        models = [
            {
                "name": "FactInternetSales",
                "foreignKeys": [{"columns": ["ProductKey"]}, {"columns": ["CurrencyKey"]}],
            },
            {
                "name": "DimProduct",
                "foreignKeys": [{"columns": ["ProductSubcategoryKey"]}],
            },
        ]
        self.assertEqual(
            extract_mod.select_fk_index_candidates(models),
            [("FactInternetSales", "CurrencyKey"), ("FactInternetSales", "ProductKey")],
        )

        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "test.sqlite"
            conn = sqlite3.connect(str(db_path))
            conn.execute("CREATE TABLE FactInternetSales (id INTEGER PRIMARY KEY, ProductKey INTEGER, CurrencyKey INTEGER);")
            conn.executemany(
                "INSERT INTO FactInternetSales VALUES (?, ?, ?);",
                [(i, i % 50, i % 10) for i in range(1, 1500)],
            )
            conn.commit()
            conn.close()

            base_size = db_path.stat().st_size
            res_kept = extract_mod.apply_conditional_fk_indexes(
                db_path, models, ceiling_raw=base_size + 200_000, ceiling_gzip=200_000
            )
            self.assertEqual(len(res_kept["appliedIndexes"]), 2)
            self.assertEqual(len(res_kept["droppedIndexes"]), 0)

            res_non_fact = extract_mod.apply_conditional_fk_indexes(
                db_path,
                [{"name": "DimProduct", "foreignKeys": [{"columns": ["ProductSubcategoryKey"]}]}],
                ceiling_raw=100,
                ceiling_gzip=100,
            )
            self.assertEqual(len(res_non_fact["appliedIndexes"]), 0)
            self.assertEqual(len(res_non_fact["droppedIndexes"]), 0)

            # Force drop when ceiling is strictly smaller than post-index size
            conn = sqlite3.connect(str(db_path))
            conn.execute("DROP INDEX idx_FactInternetSales_CurrencyKey;")
            conn.execute("DROP INDEX idx_FactInternetSales_ProductKey;")
            conn.execute("VACUUM;")
            conn.close()
            strict_raw = db_path.stat().st_size + 512
            res_ceiling = extract_mod.apply_conditional_fk_indexes(
                db_path, models, ceiling_raw=strict_raw, ceiling_gzip=500_000
            )
            self.assertEqual(len(res_ceiling["droppedIndexes"]), 2)
            self.assertEqual(res_ceiling["droppedIndexes"][0]["status"], "dropped_ceiling")


if __name__ == "__main__":
    unittest.main()
