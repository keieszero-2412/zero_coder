export const GEN_QUIZ_9_12_3_ANSWERS = {
  "db-gen912-3-q01-r2": "SELECT AddressID, City, PostalCode FROM Address\nWHERE CountryRegion = 'Canada' AND City LIKE 'B%'\nORDER BY City, AddressID\nLIMIT 5;",
  "db-gen912-3-q02-r2": "SELECT CustomerID, CompanyName, LastName FROM Customer\nWHERE LastName LIKE 'S%' AND MiddleName IS NULL\nORDER BY LastName, CustomerID\nLIMIT 5;",
  "db-gen912-3-q03-r2": "SELECT ca.CustomerID, a.StateProvince, ca.AddressType\nFROM CustomerAddress ca JOIN Address a ON a.AddressID = ca.AddressID\nWHERE a.CountryRegion = 'United Kingdom'\nORDER BY CustomerID, a.AddressID\nLIMIT 5;",
  "db-gen912-3-q04-r2": "SELECT c.CustomerID, c.CompanyName\nFROM Customer c LEFT JOIN CustomerAddress ca ON ca.CustomerID = c.CustomerID\nWHERE ca.AddressID IS NULL\nORDER BY c.CustomerID\nLIMIT 5;",
  "db-gen912-3-q05-r2": "SELECT CountryRegion, StateProvince, COUNT(*) AS AddressCount\nFROM Address\nGROUP BY CountryRegion, StateProvince\nORDER BY AddressCount DESC, CountryRegion, StateProvince\nLIMIT 5;",
  "db-gen912-3-q06-r2": "SELECT LastName, COUNT(*) AS People\nFROM Customer\nGROUP BY LastName\nHAVING COUNT(*) >= 3\nORDER BY People DESC, LastName\nLIMIT 5;",
  "db-gen912-3-q07-r2": "WITH Offices AS (\n SELECT CustomerID, AddressID FROM CustomerAddress WHERE AddressType = 'Main Office'\n)\nSELECT o.CustomerID, a.City, a.AddressLine1 FROM Offices o JOIN Address a ON a.AddressID = o.AddressID\nORDER BY o.CustomerID, a.AddressID\nLIMIT 5;",
  "db-gen912-3-q08-r2": "WITH Names AS (\n SELECT FirstName, COUNT(*) AS People FROM Customer GROUP BY FirstName\n)\nSELECT FirstName, People FROM Names WHERE People >= 4\nORDER BY People DESC, FirstName\nLIMIT 5;",
  "db-gen912-3-q09-r2": "SELECT CustomerID, SalesPerson, CompanyName, ROW_NUMBER() OVER (PARTITION BY SalesPerson ORDER BY CompanyName, CustomerID) AS CompanyRow\nFROM Customer\nORDER BY SalesPerson, CompanyRow\nLIMIT 5;",
  "db-gen912-3-q10-r2": "WITH Cities AS (\n SELECT StateProvince, City, COUNT(*) AS Addresses FROM Address GROUP BY StateProvince, City\n)\nSELECT StateProvince, City, Addresses, RANK() OVER (PARTITION BY StateProvince ORDER BY Addresses DESC) AS CityRank FROM Cities\nORDER BY StateProvince, CityRank, City\nLIMIT 5;"
};
