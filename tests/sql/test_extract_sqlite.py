import importlib.util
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


if __name__ == "__main__":
    unittest.main()
