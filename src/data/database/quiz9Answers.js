// Dynamically imported ONLY after >= 3 failed checks and explicit user click on "Show answer".
// Source: quiz9-cte.md (matching tests/sql/fixtures/quiz-9-11-reference-sql.json).
export const QUIZ_9_ANSWERS = {
  "db-quiz9-q01": "WITH ExpProds AS (\n    SELECT ProductID, Name, ListPrice\n    FROM SalesLT.Product\n    WHERE ListPrice > 1000\n)\nSELECT Name, ListPrice\nFROM ExpProds\nORDER BY ListPrice DESC, ProductID ASC\nLIMIT 5;",
  "db-quiz9-q02": "WITH JCust AS (\n    SELECT CustomerID, FirstName, LastName\n    FROM SalesLT.Customer\n    WHERE FirstName LIKE 'J%'\n)\nSELECT FirstName, LastName\nFROM JCust\nORDER BY CustomerID\nLIMIT 5;",
  "db-quiz9-q03": "WITH UK AS (\n    SELECT AddressID\n    FROM SalesLT.Address\n    WHERE CountryRegion = 'United Kingdom'\n)\nSELECT c.FirstName\nFROM UK\nJOIN SalesLT.CustomerAddress ca ON UK.AddressID = ca.AddressID\nJOIN SalesLT.Customer c ON ca.CustomerID = c.CustomerID\nORDER BY c.CustomerID\nLIMIT 5;",
  "db-quiz9-q04": "WITH RedProds AS (\n    SELECT ProductID, Name\n    FROM SalesLT.Product\n    WHERE Color = 'Red'\n)\nSELECT r.Name, sod.OrderQty\nFROM RedProds r\nJOIN SalesLT.SalesOrderDetail sod ON r.ProductID = sod.ProductID\nORDER BY sod.OrderQty DESC, sod.SalesOrderDetailID ASC\nLIMIT 5;",
  "db-quiz9-q05": "WITH BigOrd AS (\n    SELECT SalesOrderID\n    FROM SalesLT.SalesOrderHeader\n    WHERE TotalDue > 5000\n),\nOrdLine AS (\n    SELECT SalesOrderID, LineTotal\n    FROM SalesLT.SalesOrderDetail\n)\nSELECT b.SalesOrderID, o.LineTotal\nFROM BigOrd b\nJOIN OrdLine o ON b.SalesOrderID = o.SalesOrderID\nORDER BY o.LineTotal DESC\nLIMIT 5;",
  "db-quiz9-q06": "WITH Cat AS (\n    SELECT ProductCategoryID\n    FROM SalesLT.ProductCategory\n    WHERE Name = 'Helmets'\n)\nSELECT p.Name\nFROM Cat c\nJOIN SalesLT.Product p ON c.ProductCategoryID = p.ProductCategoryID\nORDER BY p.ProductID\nLIMIT 5;",
  "db-quiz9-q07": "WITH PriceDiff AS (\n    SELECT ProductID, Name, (ListPrice - StandardCost) AS Margin\n    FROM SalesLT.Product\n)\nSELECT Name, Margin\nFROM PriceDiff\nORDER BY Margin DESC, ProductID ASC\nLIMIT 5;",
  "db-quiz9-q08": "WITH RecOrd AS (\n    SELECT SalesOrderID, CustomerID\n    FROM SalesLT.SalesOrderHeader\n    WHERE OrderDate >= '2008-01-01'\n)\nSELECT c.FirstName, r.SalesOrderID\nFROM RecOrd r\nJOIN SalesLT.Customer c ON r.CustomerID = c.CustomerID\nORDER BY r.SalesOrderID\nLIMIT 5;",
  "db-quiz9-q09": "WITH CityList AS (\n    SELECT City\n    FROM SalesLT.Address\n    WHERE City LIKE 'S%'\n)\nSELECT City\nFROM CityList\nORDER BY City ASC\nLIMIT 5;",
  "db-quiz9-q10": "WITH OrdTots AS (\n    SELECT SalesOrderID, SUM(LineTotal) AS Tot\n    FROM SalesLT.SalesOrderDetail\n    GROUP BY SalesOrderID\n)\nSELECT SalesOrderID, Tot\nFROM OrdTots\nORDER BY Tot DESC\nLIMIT 5;"
};
