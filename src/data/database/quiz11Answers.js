// Dynamically imported ONLY after >= 3 failed checks and explicit user click on "Show answer".
// Source: quiz 11-aggregate function.md (matching tests/sql/fixtures/quiz-9-11-reference-sql.json).
export const QUIZ_11_ANSWERS = {
  "db-quiz11-q01": "SELECT COUNT(*) AS TotalProducts\nFROM SalesLT.Product;",
  "db-quiz11-q02": "SELECT AVG(ListPrice) AS AvgPrice\nFROM SalesLT.Product;",
  "db-quiz11-q03": "SELECT MAX(StandardCost) AS MaxCost, MIN(StandardCost) AS MinCost\nFROM SalesLT.Product;",
  "db-quiz11-q04": "SELECT Color, COUNT(*) AS ProductCount\nFROM SalesLT.Product\nWHERE Color IS NOT NULL\nGROUP BY Color\nORDER BY ProductCount DESC, Color DESC\nLIMIT 5;",
  "db-quiz11-q05": "SELECT CustomerID, SUM(TotalDue) AS GrandTotal\nFROM SalesLT.SalesOrderHeader\nGROUP BY CustomerID\nORDER BY GrandTotal DESC\nLIMIT 5;",
  "db-quiz11-q06": "SELECT City, COUNT(*) AS AddressCount\nFROM SalesLT.Address\nGROUP BY City\nORDER BY AddressCount DESC, City DESC\nLIMIT 5;",
  "db-quiz11-q07": "SELECT ProductID, AVG(OrderQty) AS AvgQty\nFROM SalesLT.SalesOrderDetail\nGROUP BY ProductID\nORDER BY AvgQty DESC\nLIMIT 5;",
  "db-quiz11-q08": "SELECT CustomerID, SUM(TotalDue) AS Tot\nFROM SalesLT.SalesOrderHeader\nGROUP BY CustomerID\nHAVING SUM(TotalDue) > 10000\nORDER BY Tot DESC\nLIMIT 5;",
  "db-quiz11-q09": "SELECT ProductCategoryID, COUNT(*) AS ProdCount\nFROM SalesLT.Product\nGROUP BY ProductCategoryID\nORDER BY ProdCount DESC\nLIMIT 5;",
  "db-quiz11-q10": "SELECT SUM(TotalDue) AS Revenue\nFROM SalesLT.SalesOrderHeader;"
};
