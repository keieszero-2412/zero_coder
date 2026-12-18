// Dynamically imported ONLY after >= 3 failed checks and explicit user click on "Show answer".
// Source: generated-quiz-9-12 (matching tests/sql/fixtures/gen-quiz-9-12-reference-sql.json).
export const GEN_QUIZ_9_12_ANSWERS = {
  "db-gen912-q01-r2": "SELECT ProductNumber, Size, ListPrice FROM Product\nWHERE Color = 'Red' AND Size IS NOT NULL\nORDER BY ListPrice DESC, ProductID\nLIMIT 5;",
  "db-gen912-q02-r2": "SELECT p.ProductNumber, m.Name AS ModelName, p.Weight\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nWHERE p.Weight > 1000\nORDER BY Weight DESC, ProductID\nLIMIT 5;",
  "db-gen912-q03-r2": "SELECT m.ProductModelID, m.Name\nFROM ProductModel m LEFT JOIN Product p ON p.ProductModelID = m.ProductModelID\nWHERE p.ProductID IS NULL\nORDER BY m.ProductModelID\nLIMIT 5;",
  "db-gen912-q04-r2": "SELECT c.Name AS CategoryName, MIN(p.StandardCost) AS MinCost, MAX(p.StandardCost) AS MaxCost\nFROM Product p JOIN ProductCategory c ON c.ProductCategoryID = p.ProductCategoryID\nGROUP BY c.Name\nHAVING COUNT(*) >= 5\nORDER BY MaxCost DESC, CategoryName\nLIMIT 5;",
  "db-gen912-q05-r2": "SELECT p.Color, d.SalesOrderID, SUM(d.OrderQty) AS Units\nFROM SalesOrderDetail d JOIN Product p ON p.ProductID = d.ProductID\nWHERE p.Color IS NOT NULL\nGROUP BY p.Color, d.SalesOrderID\nHAVING SUM(d.OrderQty) >= 5\nORDER BY Units DESC, Color, SalesOrderID\nLIMIT 5;",
  "db-gen912-q06-r2": "WITH LightProducts AS (\n SELECT ProductNumber, Weight, ProductID FROM Product WHERE Weight < 500\n)\nSELECT ProductNumber, Weight FROM LightProducts\nORDER BY Weight, ProductID\nLIMIT 5;",
  "db-gen912-q07-r2": "WITH Sizes AS (\n SELECT Size, COUNT(*) AS Items FROM Product WHERE Size IS NOT NULL GROUP BY Size\n)\nSELECT Size, Items FROM Sizes WHERE Items > 3\nORDER BY Items DESC, Size\nLIMIT 5;",
  "db-gen912-q08-r2": "SELECT ProductID, Size, Weight, RANK() OVER (PARTITION BY Size ORDER BY Weight) AS LightRank\nFROM Product\nWHERE Size IS NOT NULL AND Weight IS NOT NULL\nORDER BY Size, LightRank, ProductID\nLIMIT 10;",
  "db-gen912-q09-r2": "SELECT p.ProductID, m.Name AS ModelName, COUNT(*) OVER (PARTITION BY m.ProductModelID) AS Variants\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nORDER BY ProductID DESC\nLIMIT 5;",
  "db-gen912-q10-r2": "WITH Costs AS (\n SELECT ProductCategoryID, MIN(StandardCost) AS LowCost FROM Product GROUP BY ProductCategoryID\n)\nSELECT ProductCategoryID, LowCost, RANK() OVER (ORDER BY LowCost) AS CostRank FROM Costs\nORDER BY CostRank, ProductCategoryID\nLIMIT 5;"
};
