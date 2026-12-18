// Dynamically imported ONLY after >= 3 failed checks and explicit user click on "Show answer".
// Source: reconstructed-lecture-12 (matching tests/sql/fixtures/quiz-12-reference-sql.json).
export const QUIZ_12_ANSWERS = {
  "db-quiz12-q01": "SELECT Name, ListPrice, ROW_NUMBER() OVER (ORDER BY ListPrice DESC, ProductID ASC) AS RowNum\nFROM SalesLT.Product ORDER BY RowNum LIMIT 5;",
  "db-quiz12-q02-r2": "SELECT SalesOrderID, Freight, RANK() OVER (ORDER BY Freight DESC) AS FreightRank\nFROM SalesOrderHeader\nORDER BY FreightRank, SalesOrderID\nLIMIT 5;",
  "db-quiz12-q03-r2": "SELECT ProductID, Weight, DENSE_RANK() OVER (ORDER BY Weight DESC) AS WeightRank\nFROM Product\nWHERE Weight IS NOT NULL\nORDER BY WeightRank, ProductID\nLIMIT 10;",
  "db-quiz12-q04-r2": "SELECT AddressID, City, CountryRegion, ROW_NUMBER() OVER (PARTITION BY CountryRegion ORDER BY City, AddressID) AS CityRow\nFROM Address\nORDER BY CountryRegion, CityRow\nLIMIT 5;",
  "db-quiz12-q05-r2": "SELECT ProductID, Size, COUNT(*) OVER (PARTITION BY Size) AS SizeCount\nFROM Product\nWHERE Size IS NOT NULL\nORDER BY ProductID DESC\nLIMIT 5;",
  "db-quiz12-q06-r2": "SELECT SalesOrderID, SalesOrderDetailID, OrderQty, SUM(OrderQty) OVER (PARTITION BY SalesOrderID) AS OrderUnits\nFROM SalesOrderDetail\nORDER BY SalesOrderID, SalesOrderDetailID\nLIMIT 5;",
  "db-quiz12-q07-r2": "SELECT ProductID, Color, StandardCost, ROUND(AVG(StandardCost) OVER (PARTITION BY Color), 2) AS MeanCost\nFROM Product\nWHERE Color IS NOT NULL\nORDER BY StandardCost, ProductID\nLIMIT 5;",
  "db-quiz12-q08-r2": "SELECT ProductID, ProductCategoryID, Weight, MIN(Weight) OVER (PARTITION BY ProductCategoryID) AS Lightest\nFROM Product\nWHERE Weight IS NOT NULL\nORDER BY Weight, ProductID\nLIMIT 5;",
  "db-quiz12-q09-r2": "SELECT SalesOrderDetailID, ProductID, OrderQty, MAX(OrderQty) OVER (PARTITION BY ProductID) AS LargestQty\nFROM SalesOrderDetail\nORDER BY SalesOrderDetailID\nLIMIT 5;",
  "db-quiz12-q10-r2": "SELECT ProductID, ProductModelID, ListPrice, LAG(ListPrice) OVER (PARTITION BY ProductModelID ORDER BY ProductID) AS PrevPrice\nFROM Product\nWHERE ProductModelID IS NOT NULL\nORDER BY ProductModelID, ProductID\nLIMIT 10;",
  "db-quiz12-q11-r2": "SELECT m.Name AS ModelName, p.ProductID, p.StandardCost,\n       LEAD(p.StandardCost, 1, 0) OVER (PARTITION BY m.ProductModelID ORDER BY p.ProductID) AS NextCost\nFROM Product p JOIN ProductModel m ON m.ProductModelID = p.ProductModelID\nORDER BY m.ProductModelID, p.ProductID\nLIMIT 10;",
  "db-quiz12-q12-r2": "SELECT ProductID, SUM(OrderQty) AS Units,\n       RANK() OVER (ORDER BY SUM(OrderQty) DESC) AS UnitRank\nFROM SalesOrderDetail GROUP BY ProductID\nORDER BY UnitRank, ProductID\nLIMIT 5;",
  "db-quiz12-q13-r2": "WITH Ranked AS (\n SELECT a.StateProvince, h.SalesOrderID, h.Freight,\n        ROW_NUMBER() OVER (PARTITION BY a.StateProvince ORDER BY h.Freight, h.SalesOrderID) AS rn\n FROM SalesOrderHeader h JOIN Address a ON a.AddressID = h.ShipToAddressID\n)\nSELECT StateProvince, SalesOrderID, Freight FROM Ranked WHERE rn = 1\nORDER BY StateProvince\nLIMIT 5;",
  "db-quiz12-q14-r2": "SELECT c.Name AS CategoryName, MAX(p.Weight) AS MaxWeight,\n       DENSE_RANK() OVER (ORDER BY MAX(p.Weight) DESC) AS WeightRank\nFROM Product p JOIN ProductCategory c ON c.ProductCategoryID = p.ProductCategoryID\nWHERE p.Weight IS NOT NULL GROUP BY c.Name\nORDER BY WeightRank, CategoryName\nLIMIT 5;",
  "db-quiz12-q15-r2": "WITH Totals AS (\n SELECT SalesOrderID, SUM(OrderQty) AS Units FROM SalesOrderDetail GROUP BY SalesOrderID\n)\nSELECT SalesOrderID, Units, Units - LAG(Units, 1, 0) OVER (ORDER BY SalesOrderID) AS UnitChange\nFROM Totals\nORDER BY SalesOrderID\nLIMIT 5;"
};
