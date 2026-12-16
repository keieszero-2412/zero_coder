// Dynamically imported ONLY after >= 3 failed checks and explicit user click on "Hiện đáp án".
// Verbatim reference SQL from quiz5.md (matching tests/sql/fixtures/quiz-5-reference-sql.json).
export const QUIZ_5_ANSWERS = {
  "db-quiz5-q01": "SELECT Name, Color, ListPrice\nFROM SalesLT.Product\nORDER BY Color ASC, ListPrice DESC\nLIMIT 5;",
  "db-quiz5-q02": "SELECT Name\nFROM SalesLT.Product\nWHERE Name LIKE 'Bike%'\nORDER BY ProductID ASC\nLIMIT 5;",
  "db-quiz5-q03": "SELECT Name, ListPrice\nFROM SalesLT.Product\nWHERE ListPrice > 1000\nORDER BY ListPrice DESC\nLIMIT 5;",
  "db-quiz5-q04": "SELECT AddressLine1, City\nFROM SalesLT.Address\nWHERE City = 'London'\nORDER BY AddressID ASC\nLIMIT 5;",
  "db-quiz5-q05": "SELECT FirstName, LastName\nFROM SalesLT.Customer\nORDER BY LastName ASC\nLIMIT 5;",
  "db-quiz5-q06": "SELECT Name, StandardCost\nFROM SalesLT.Product\nWHERE StandardCost BETWEEN 50 AND 100\nORDER BY StandardCost ASC\nLIMIT 5;",
  "db-quiz5-q07": "SELECT DISTINCT Color\nFROM SalesLT.Product\nWHERE Color IS NOT NULL\nORDER BY Color ASC\nLIMIT 5;",
  "db-quiz5-q08": "SELECT Name, Color\nFROM SalesLT.Product\nWHERE Color = 'Black'\nORDER BY ProductID ASC\nLIMIT 5;",
  "db-quiz5-q09": "SELECT *\nFROM SalesLT.Product\nORDER BY ProductID ASC\nLIMIT 5;",
  "db-quiz5-q10": "SELECT FirstName, LastName\nFROM SalesLT.Customer\nWHERE Suffix IS NULL\nORDER BY CustomerID ASC\nLIMIT 5;",
};
