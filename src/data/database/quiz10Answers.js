// Dynamically imported ONLY after >= 3 failed checks and explicit user click on "Show answer".
// Source: Quiz 10 - SQL II - JOIN, FILTER_ Attempt review _ CTAS LMS.html (matching tests/sql/fixtures/quiz-9-11-reference-sql.json).
export const QUIZ_10_ANSWERS = {
  "db-quiz10-q01": "SELECT soh.SalesOrderID, p.Name, sod.OrderQty\nFROM SalesLT.SalesOrderHeader soh\nJOIN SalesLT.SalesOrderDetail sod ON soh.SalesOrderID = sod.SalesOrderID\nJOIN SalesLT.Product p ON sod.ProductID = p.ProductID\nORDER BY soh.SalesOrderID, sod.OrderQty, p.Name, sod.SalesOrderDetailID\nLIMIT 5;",
  "db-quiz10-q02": "SELECT c.FirstName, c.LastName\nFROM SalesLT.Customer c\nJOIN SalesLT.CustomerAddress ca ON c.CustomerID = ca.CustomerID\nJOIN SalesLT.Address a ON ca.AddressID = a.AddressID\nWHERE a.City = 'London'\nORDER BY c.CustomerID\nLIMIT 5;",
  "db-quiz10-q03": "SELECT p.Name, sod.OrderQty\nFROM SalesLT.Product p\nJOIN SalesLT.SalesOrderDetail sod ON p.ProductID = sod.ProductID\nWHERE p.Color = 'Red'\nORDER BY sod.OrderQty DESC, sod.SalesOrderDetailID\nLIMIT 5;",
  "db-quiz10-q04": "SELECT soh.SalesOrderID, sod.ProductID, sod.LineTotal\nFROM SalesLT.SalesOrderHeader soh\nJOIN SalesLT.SalesOrderDetail sod ON soh.SalesOrderID = sod.SalesOrderID\nWHERE soh.TotalDue > 5000\nORDER BY sod.LineTotal DESC\nLIMIT 5;",
  "db-quiz10-q05": "SELECT c.FirstName, c.LastName, a.City\nFROM SalesLT.Customer c\nJOIN SalesLT.CustomerAddress ca ON c.CustomerID = ca.CustomerID\nJOIN SalesLT.Address a ON ca.AddressID = a.AddressID\nORDER BY c.CustomerID\nLIMIT 5;",
  "db-quiz10-q06": "SELECT p.Name\nFROM SalesLT.Product p\nLEFT JOIN SalesLT.SalesOrderDetail sod ON p.ProductID = sod.ProductID\nWHERE sod.SalesOrderID IS NULL\nORDER BY p.ProductID\nLIMIT 5;",
  "db-quiz10-q07": "SELECT p.Name, pc.Name\nFROM SalesLT.Product p\nJOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID\nORDER BY p.ProductID\nLIMIT 5;",
  "db-quiz10-q08": "SELECT c.FirstName, soh.TotalDue\nFROM SalesLT.Customer c\nJOIN SalesLT.SalesOrderHeader soh ON c.CustomerID = soh.CustomerID\nWHERE soh.TotalDue > 1000 AND c.FirstName LIKE 'J%'\nORDER BY soh.TotalDue DESC\nLIMIT 5;",
  "db-quiz10-q09": "SELECT c.FirstName, soh.OrderDate, soh.TotalDue\nFROM SalesLT.Customer c\nJOIN SalesLT.SalesOrderHeader soh ON c.CustomerID = soh.CustomerID\nORDER BY soh.TotalDue DESC\nLIMIT 5;",
  "db-quiz10-q10": "SELECT p.Name, p.ListPrice\nFROM SalesLT.Product p\nJOIN SalesLT.ProductCategory pc ON p.ProductCategoryID = pc.ProductCategoryID\nWHERE pc.Name LIKE '%Bikes%'\nORDER BY p.ListPrice DESC, p.Name\nLIMIT 5;"
};
