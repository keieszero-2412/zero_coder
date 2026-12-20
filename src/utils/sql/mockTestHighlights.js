// Entries refer to literal text in the original field. Occurrences are one-based.
const mark = (text, priority, occurrence = 1) => ({ text, priority, occurrence });
const desc = (n = 1) => mark('giảm dần', 'a', n);
const descEn = (n = 1) => mark('DESC', 'a', n);
const tie = (text, n) => mark(text, 'b', n);
const limit = text => mark(text, 'c');
const detail = text => mark(text, 'd');

function pair(tables, identifiers, vi, en, viOnly = [], enOnly = [], viTables = []) {
  return {
    tables, identifiers, viTables,
    extra: { promptVn: viOnly, promptEn: enOnly },
    promptVn: vi.map(m => ({ ...m, lang: 'vi' })),
    promptEn: en.map(m => ({ ...m, lang: 'en' })),
  };
}

export const mockTestHighlights = {
  'db-mock1-q01': pair([], ['Name', 'Color', 'ListPrice'],
    [desc(), limit('5')], [descEn(), limit('5')], [], ['ListPrice > 1000']),
  'db-mock1-q02': pair([], ['Name', 'Color', 'ListPrice'],
    [tie('ListPrice', 2), desc(), limit('5')], [tie('ListPrice', 3), descEn(), limit('5')],
    [], ["Color IN ('Red', 'Black')", 'ListPrice BETWEEN 500 AND 2000']),
  'db-mock1-q03': pair([], ['Name', 'Color', 'ListPrice', 'StandardCost', 'ROUND(ListPrice - StandardCost, 2)', 'Markup', 'ListPrice > 1000', 'Color IS NOT NULL'],
    [desc(), limit('5')], [descEn(), limit('5')]),
  'db-mock1-q04': pair(['Product', 'ProductCategory'], ['CategoryName'],
    [limit('5')], [limit('5')], [], ['Name']),
  'db-mock1-q05': pair(['Customer', 'CustomerAddress', 'Address'], ['FirstName', 'LastName', 'City', 'CountryRegion', "CountryRegion = 'United Kingdom'"],
    [limit('5')], [limit('5')]),
  // Only VI spells out the negation. EN has just the SQL filter, so keep parity.
  'db-mock1-q06': pair(['Customer', 'SalesOrderHeader'], ['FirstName', 'LastName', 'SalesOrderID', 'TotalDue', 'SalesOrderID IS NULL'],
    [limit('5')], [limit('5')]),
  'db-mock1-q07': pair(['Product', 'ProductCategory'], ['CategoryName', 'ProductCount', 'AvgPrice'],
    [desc(), limit('5')], [descEn(), limit('5')], ['ROUND AVG ListPrice, 2'], ['ROUND AVG, 2']),
  'db-mock1-q08': pair([], ['AvgPrice', 'AvgPrice > 500'],
    [desc(), limit('5')], [descEn(), limit('5')]),
  'db-mock1-q09': pair([], ['Color', 'ProductCount', 'TotalValue', 'AvgPrice', 'ROUND AVG, 2', 'ProductCount >= 10'],
    [detail('loại NULL'), desc(), limit('5')], [detail('exclude NULL'), descEn(), limit('5')], ['SUM ListPrice']),
  'db-mock1-q10': pair([], ['ExpensiveProducts', 'Name', 'ListPrice', 'ListPrice > 2000'],
    [limit('5'), desc()], [limit('5'), descEn()], [], [], ['Product']),
  'db-mock1-q11': pair([], ['Category', 'ListPrice', 'ListPrice > 3000', 'ListPrice < 10'],
    [tie('ListPrice', 4), desc(), limit('5')], [tie('ListPrice', 3), descEn(), limit('5')], ['Name']),
  'db-mock1-q12': pair([], ['TopProducts', 'Name', 'ListPrice', 'CategoryName', 'ListPrice > 2000', 'ProductCount', 'AvgPrice'],
    [desc()], [descEn()], ['ROUND 2'], [], ['Product', 'ProductCategory']),
  'db-mock1-q13': pair([], ['Color', 'ListPrice', 'ColorRank', "Color IN ('Red', 'Black')"],
    [mark('DESC', 'a'), tie('ColorRank', 3), limit('10')], [descEn(), tie('ColorRank', 2), limit('10')], ['Name']),
  'db-mock1-q14': pair([], ['Name', 'ListPrice', 'OverallAvg', 'DiffFromAvg'],
    [desc(), limit('5')], [descEn(), limit('5')],
    ['ROUND(AVG(ListPrice) OVER (), 2)', 'ROUND(ListPrice - AVG(ListPrice) OVER (), 2)'],
    ['ROUND(AVG OVER(), 2)', 'ROUND(ListPrice - AVG OVER(), 2)']),
  'db-mock1-q15': pair([], ['Name', 'Color', 'ListPrice', 'PriceDrop'],
    [tie('ListPrice', 5), desc(), limit('10')], [tie('ListPrice', 5), descEn(2), limit('10')],
    ["Color IN ('Red', 'Black')", '(ListPrice - LAG(ListPrice) OVER (PARTITION BY Color ORDER BY ListPrice DESC))'],
    ["Color IN ('Red','Black')", 'ListPrice - LAG(ListPrice) OVER (PARTITION BY Color ORDER BY ListPrice DESC)']),

  'db-test1-q01': pair(['DimEmployee'], ['EmployeeKey', 'FirstName'],
    [desc(), desc(2), tie('EmployeeKey', 3)], [descEn(), descEn(2), tie('EmployeeKey', 3)]),
  'db-test1-q02': pair(['DimEmployee'], ['Title', 'EmployeeKey', 'EmployeeCount'],
    [detail('khác nhau')], [detail('distinct')]),
  'db-test1-q03': pair(['SalesOrderHeader'], ['CustomerID', 'Freight', 'TotalFreight'], [], []),
  'db-test1-q04': pair(['DimEmployee'], ['EmployeeKey', 'FullName', 'FirstName', 'MiddleName', 'LastName'],
    [detail('NULL hoặc rỗng'), detail('một dấu cách')], [detail('single spaces'), detail('NULL or blank')]),
  'db-test1-q05': pair(['DimEmployee'], ['EmployeeKey', 'BirthDate', 'Age'],
    [detail('tuổi tròn'), detail('08/06/2025')], [detail('completed years'), detail('2025-06-08')]),
  'db-test1-q06': pair(['DimEmployee'], ['EmployeeKey', 'BirthDate', 'HireDate', 'AgeAtHire'],
    [detail('tuổi tròn khi tuyển dụng')], [detail('completed years of age at hire')]),
  'db-test1-q07': pair(['DimEmployee'], ['AvgAge'],
    [detail('tuổi tròn'), detail('08/06/2025'), detail('2 chữ số thập phân')],
    [detail('completed years'), detail('2025-06-08'), detail('2 decimal places')]),
  'db-test1-q08': pair(['DimEmployee'], ['EmployeeKey', 'HireDate', 'EndDate', 'YearsOfService'],
    [detail('08/06/2025'), detail('không dùng để tính')], [detail('2025-06-08'), detail('ignore it in the calculation')]),
  'db-test1-q09': pair(['DimCustomer', 'FactInternetSales'], ['CustomerKey', 'FullName', 'SalesAmount', 'TotalSales', 'SalesOrderNumber', 'OrderCount', 'AvgOrderValue'],
    [desc(), tie('CustomerKey', 3), limit('10')], [descEn(), tie('CustomerKey', 3), limit('10')]),
  'db-test1-q10': pair(['Customer', 'SalesOrderHeader'], ['CustomerID', 'CompanyName', 'FirstName', 'LastName', 'ContactName', 'SalesOrderID', 'TotalDue'],
    [desc(), tie('CustomerID', 2), detail('NULL')], [descEn(), tie('CustomerID', 2), detail('NULL')]),
};
