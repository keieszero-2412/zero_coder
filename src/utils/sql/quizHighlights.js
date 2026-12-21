// Exact prompt text only. No answer modules are loaded by the renderer.
export const quizHighlights = {
  'db-quiz5-q01': {
    tables: [], identifiers: [],
    promptVn: ["giảm dần", "5 dòng"], promptEn: ["descending", "Limit 5"],
  },
  'db-quiz5-q02': {
    tables: [], identifiers: ["ProductID"],
    promptVn: ["bắt đầu bằng từ 'Bike'"], promptEn: ["starts with the word 'Bike'"],
  },
  'db-quiz5-q03': {
    tables: [], identifiers: ["ListPrice"],
    promptVn: ["lớn hơn 1000", "giảm dần"], promptEn: ["greater than 1000", "descending"],
  },
  'db-quiz5-q04': {
    tables: [], identifiers: ["AddressID"],
    promptVn: ["'London'"], promptEn: ["'London'"],
  },
  'db-quiz5-q05': {
    tables: [], identifiers: ["LastName"],
    promptVn: ["thứ tự bảng chữ cái"], promptEn: ["alphabetically"],
  },
  'db-quiz5-q06': {
    tables: [], identifiers: [],
    extra: { promptVn: ["StandardCost"] },
    promptVn: ["từ 50 đến 100"], promptEn: ["between 50 and 100"],
  },
  'db-quiz5-q07': {
    tables: [], identifiers: [],
    promptVn: ["khác nhau", "loại bỏ giá trị NULL"], promptEn: ["unique", "exclude NULLs"],
  },
  'db-quiz5-q08': {
    tables: [], identifiers: [],
    extra: { promptEn: ["ProductID"] },
    promptVn: ["'Black'"], promptEn: ["'Black'"],
  },
  'db-quiz5-q09': {
    tables: [], identifiers: ["ProductID"],
    promptVn: ["tất cả các cột", "5 dòng đầu tiên"], promptEn: ["all columns", "limit to 5 rows"],
  },
  'db-quiz5-q10': {
    tables: [], identifiers: ["Suffix", "CustomerID"],
    promptVn: ["không có hậu tố"], promptEn: ["is NULL"],
  },
  'db-quiz9-q01': {
    tables: [], identifiers: ["ListPrice > 1000", "ExpProds", "ProductID"],
    extra: { promptEn: ["Name", "ListPrice"] },
    promptVn: ["ListPrice > 1000", "giảm dần", "ProductID"], promptEn: ["ListPrice > 1000", "descending", "ProductID"],
  },
  'db-quiz9-q02': {
    tables: [], identifiers: ["JCust", "'J'", "CustomerID"],
    extra: { promptEn: ["FirstName", "LastName"] },
    promptVn: ["bắt đầu bằng", "'J'"], promptEn: ["starts with", "'J'"],
  },
  'db-quiz9-q03': {
    tables: ["Customer", "CustomerAddress"], identifiers: ["UK", "AddressID", "'United Kingdom'", "CustomerID"],
    extra: { promptEn: ["FirstName"] },
    promptVn: ["'United Kingdom'"], promptEn: ["'United Kingdom'"],
  },
  'db-quiz9-q04': {
    tables: ["SalesOrderDetail"], identifiers: ["RedProds", "SalesOrderDetailID"],
    extra: { promptEn: ["'Red'", "Name", "OrderQty"] },
    promptVn: ["màu đỏ", "giảm dần", "SalesOrderDetailID"], promptEn: ["'Red'", "descending", "SalesOrderDetailID"],
  },
  'db-quiz9-q05': {
    tables: [], enTables: ["SalesOrderDetail"], identifiers: ["TotalDue > 5000", "BigOrd", "SalesOrderID", "OrdLine"],
    extra: { promptEn: ["LineTotal"] },
    promptVn: ["2 CTEs", "TotalDue > 5000", "giảm dần"], promptEn: ["two CTEs", "TotalDue > 5000", "descending"],
  },
  'db-quiz9-q06': {
    tables: ["Product"], identifiers: ["Cat", "ProductCategoryID", "'Helmets'", "ProductID"],
    extra: { promptEn: ["Name"] },
    promptVn: ["'Helmets'"], promptEn: ["'Helmets'"],
  },
  'db-quiz9-q07': {
    tables: [], identifiers: ["PriceDiff", "Margin", "Name", "ProductID"],
    extra: { promptVn: ["(ListPrice - StandardCost)"], promptEn: ["(ListPrice - StandardCost) AS Margin"] },
    promptVn: ["(ListPrice - StandardCost)", "giảm dần", "ProductID"], promptEn: ["(ListPrice - StandardCost) AS Margin", "descending", "ProductID"],
  },
  'db-quiz9-q08': {
    tables: ["Customer"], enTables: ["SalesOrderHeader"], identifiers: ["OrderDate >= '2008-01-01'", "RecOrd"],
    extra: { promptEn: ["FirstName", "SalesOrderID"] },
    promptVn: ["OrderDate >= '2008-01-01'"], promptEn: ["OrderDate >= '2008-01-01'"],
  },
  'db-quiz9-q09': {
    tables: [], identifiers: ["CityList", "'S'", "City"],
    promptVn: ["bắt đầu bằng", "'S'"], promptEn: ["starts with", "'S'"],
  },
  'db-quiz9-q10': {
    tables: [], enTables: ["SalesOrderDetail"], identifiers: ["OrdTots", "SalesOrderID", "SUM(LineTotal) AS Tot", "Tot"],
    promptVn: ["SUM(LineTotal) AS Tot", "giảm dần"], promptEn: ["SUM(LineTotal) AS Tot", "descending"],
  },
  'db-quiz10-q01': {
    tables: ["SalesOrderHeader", "SalesOrderDetail", "Product"], identifiers: ["OrderQty", "SalesOrderID", "SalesOrderDetailID"],
    extra: { promptEn: ["Name"] },
    promptVn: ["SalesOrderDetailID", "5 dòng"], promptEn: ["SalesOrderDetailID", "limit 5"],
  },
  'db-quiz10-q02': {
    tables: [], enTables: ["Customer", "CustomerAddress", "Address"], identifiers: ["CustomerID"],
    extra: { promptEn: ["FirstName", "LastName"] },
    promptVn: ["'London'"], promptEn: ["'London'"],
  },
  'db-quiz10-q03': {
    tables: ["Product", "SalesOrderDetail"], identifiers: ["SalesOrderDetailID"],
    extra: { promptEn: ["Name", "OrderQty", "Color"] },
    promptVn: ["'Red'", "giảm dần", "SalesOrderDetailID"], promptEn: ["'Red'", "descending", "SalesOrderDetailID"],
  },
  'db-quiz10-q04': {
    tables: ["SalesOrderHeader", "SalesOrderDetail"], identifiers: ["TotalDue > 5000", "LineTotal"],
    extra: { promptEn: ["SalesOrderID", "ProductID"] },
    promptVn: ["TotalDue > 5000", "giảm dần"], promptEn: ["TotalDue > 5000", "descending"],
  },
  'db-quiz10-q05': {
    tables: ["Customer", "CustomerAddress", "Address"], identifiers: ["CustomerID"],
    extra: { promptEn: ["FirstName", "LastName", "City"] },
    promptVn: ["3 bảng", "thành phố họ sống"], promptEn: ["City", "limit 5"],
  },
  'db-quiz10-q06': {
    tables: [], enTables: ["Product", "SalesOrderDetail"], identifiers: ["ProductID"],
    extra: { promptVn: ["SalesOrderID"], promptEn: ["Name"] },
    promptVn: ["LEFT JOIN", "chưa từng được đặt hàng"], promptEn: ["LEFT JOIN", "never ordered"],
  },
  'db-quiz10-q07': {
    tables: [], enTables: ["Product", "ProductCategory"], identifiers: ["ProductID"],
    extra: { promptEn: ["Name"] },
    promptVn: ["tên sản phẩm", "tên danh mục"], promptEn: ["Name", {text: "Name", occurrence: 2, lang: "en"}],
  },
  'db-quiz10-q08': {
    tables: ["Customer", "SalesOrderHeader"], identifiers: [],
    extra: { promptEn: ["TotalDue > 1000", "FirstName", "TotalDue"] },
    promptVn: ["lớn hơn 1000", "bắt đầu bằng 'J'", "giảm dần"], promptEn: ["TotalDue > 1000", "starts with 'J'", "descending"],
  },
  'db-quiz10-q09': {
    tables: ["Customer", "SalesOrderHeader"], identifiers: ["OrderDate", "TotalDue"],
    extra: { promptEn: ["FirstName"] },
    promptVn: ["tổng tiền", "giảm dần"], promptEn: ["TotalDue", "descending"],
  },
  'db-quiz10-q10': {
    tables: ["Product", "ProductCategory"], identifiers: [],
    extra: { promptEn: ["Name", "ListPrice"] },
    promptVn: ["chứa từ 'Bikes'", "giảm dần", {text: "tên", occurrence: 2, lang: "vi"}], promptEn: ["contains 'Bikes'", "desc", {text: "Name", occurrence: 3, lang: "en"}],
  },
  'db-quiz11-q01': {
    tables: ["Product"], identifiers: ["TotalProducts"],
    promptVn: ["tổng số dòng", "Không cần LIMIT"], promptEn: ["total count", "No limit needed"],
  },
  'db-quiz11-q02': {
    tables: [], identifiers: ["AvgPrice"],
    extra: { promptEn: ["ListPrice"] },
    promptVn: ["trung bình", "tất cả sản phẩm"], promptEn: ["average", "all products"],
  },
  'db-quiz11-q03': {
    tables: [], enTables: ["Product"], identifiers: ["MaxCost", "MinCost"],
    extra: { promptEn: ["StandardCost"] },
    promptVn: ["cao nhất", "thấp nhất"], promptEn: ["maximum", "minimum"],
  },
  'db-quiz11-q04': {
    tables: [], identifiers: ["ProductCount", "Color"],
    promptVn: ["Bỏ qua màu NULL", "giảm dần", "Color"], promptEn: ["exclude NULL colors", "descending", "Color"],
  },
  'db-quiz11-q05': {
    tables: [], enTables: ["SalesOrderHeader"], identifiers: ["GrandTotal", "TotalDue"],
    extra: { promptEn: ["CustomerID"] },
    promptVn: ["mã khách hàng", "tổng tiền", "giảm dần"], promptEn: ["CustomerID", "sum", "descending"],
  },
  'db-quiz11-q06': {
    tables: [], enTables: ["Address"], identifiers: ["AddressCount", "City"],
    promptVn: ["thành phố", "giảm dần", "City"], promptEn: ["City", "descending", {text: "City", occurrence: 2, lang: "en"}],
  },
  'db-quiz11-q07': {
    tables: [], enTables: ["SalesOrderDetail"], identifiers: ["AvgQty", "ProductID", "OrderQty"],
    promptVn: ["ProductID", "trung bình", "giảm dần"], promptEn: ["ProductID", "average", "descending"],
  },
  'db-quiz11-q08': {
    tables: [], enTables: ["SalesOrderHeader"], identifiers: ["Tot", "CustomerID"],
    extra: { promptVn: ["TotalDue"], promptEn: ["SUM(TotalDue)"] },
    promptVn: ["HAVING", "> 10000", "giảm dần"], promptEn: ["HAVING", "> 10000", "descending"],
  },
  'db-quiz11-q09': {
    tables: [], enTables: ["Product"], identifiers: ["ProdCount", "ProductCategoryID"],
    promptVn: ["ProductCategoryID", "đếm số lượng", "giảm dần"], promptEn: ["ProductCategoryID", "counting rows", "descending"],
  },
  'db-quiz11-q10': {
    tables: [], enTables: ["SalesOrderHeader"], identifiers: ["Revenue", "TotalDue"],
    promptVn: ["tổng tiền", "toàn bộ"], promptEn: ["sum", "entire"],
  },
  'db-quiz12-q01': {
    tables: [], enTables: ["Product"], identifiers: ["ROW_NUMBER()", "ProductID", "RowNum"],
    extra: { promptEn: ["Name", "ListPrice"] },
    promptVn: ["ROW_NUMBER()", "giảm dần", "ProductID"], promptEn: ["ROW_NUMBER()", "descending", "ProductID"],
  },
  'db-quiz12-q02-r2': {
    tables: ["SalesOrderHeader"], identifiers: ["RANK()", "SalesOrderID", "Freight", "FreightRank"],
    promptVn: ["RANK()", "DESC", {text: "SalesOrderID", occurrence: 2, lang: "vi"}], promptEn: ["RANK()", "DESC", {text: "SalesOrderID", occurrence: 2, lang: "en"}],
  },
  'db-quiz12-q03-r2': {
    tables: ["Product"], identifiers: ["DENSE_RANK()", "ProductID", "Weight", "WeightRank"],
    promptVn: ["DENSE_RANK()", "DESC", {text: "ProductID", occurrence: 2, lang: "vi"}], promptEn: ["DENSE_RANK()", "DESC", {text: "ProductID", occurrence: 2, lang: "en"}],
  },
  'db-quiz12-q04-r2': {
    tables: ["Address"], identifiers: ["ROW_NUMBER()", "AddressID", "City", "CountryRegion", "CityRow"],
    promptVn: ["PARTITION BY", {text: "AddressID", occurrence: 2, lang: "vi"}], promptEn: ["PARTITION BY", {text: "AddressID", occurrence: 2, lang: "en"}],
  },
  'db-quiz12-q05-r2': {
    tables: ["Product"], identifiers: ["COUNT(*)", "ProductID", "Size", "SizeCount"],
    promptVn: ["COUNT(*)", "PARTITION BY", "giảm dần"], promptEn: ["COUNT(*)", "PARTITION BY", "DESC"],
  },
  'db-quiz12-q06-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["SUM(OrderQty)", "SalesOrderID", "SalesOrderDetailID", "OrderQty", "OrderUnits"],
    promptVn: ["SUM(OrderQty)", "PARTITION BY"], promptEn: ["SUM(OrderQty)", "PARTITION BY"],
  },
  'db-quiz12-q07-r2': {
    tables: ["Product"], identifiers: ["AVG(StandardCost)", "ProductID", "Color", "StandardCost", "ROUND", "MeanCost"],
    promptVn: ["AVG(StandardCost)", "PARTITION BY", "2"], promptEn: ["AVG(StandardCost)", "PARTITION BY", "2"],
  },
  'db-quiz12-q08-r2': {
    tables: ["Product"], identifiers: ["MIN(Weight)", "ProductID", "ProductCategoryID", "Weight", "Lightest"],
    promptVn: ["MIN(Weight)", "PARTITION BY", {text: "ProductID", occurrence: 2, lang: "vi"}], promptEn: ["MIN(Weight)", "PARTITION BY", {text: "ProductID", occurrence: 2, lang: "en"}],
  },
  'db-quiz12-q09-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["MAX(OrderQty)", "SalesOrderDetailID", "ProductID", "OrderQty", "LargestQty"],
    promptVn: ["MAX(OrderQty)", "PARTITION BY"], promptEn: ["MAX(OrderQty)", "PARTITION BY"],
  },
  'db-quiz12-q10-r2': {
    tables: ["Product"], identifiers: ["LAG(ListPrice)", "ProductID", "ProductModelID", "ListPrice", "PrevPrice"],
    promptVn: ["LAG(ListPrice)", "PARTITION BY", {text: "ProductID", occurrence: 2, lang: "vi"}], promptEn: ["LAG(ListPrice)", "PARTITION BY", {text: "ProductID", occurrence: 2, lang: "en"}],
  },
  'db-quiz12-q11-r2': {
    tables: ["Product", "ProductModel"], identifiers: ["Name", "ModelName", "ProductID", "StandardCost", "NextCost", "LEAD", "ProductModelID"],
    promptVn: ["LEAD", "mặc định 0"], promptEn: ["LEAD", "default 0"],
  },
  'db-quiz12-q12-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["ProductID", "Units", "RANK", "UnitRank"],
    extra: { promptVn: ["OrderQty"], promptEn: ["SUM(OrderQty)"] },
    promptVn: ["tổng", "RANK", "giảm dần"], promptEn: ["SUM(OrderQty)", "RANK", "descending"],
  },
  'db-quiz12-q13-r2': {
    tables: ["SalesOrderHeader", "Address"], identifiers: ["ROW_NUMBER", "Freight", "StateProvince", "SalesOrderID"],
    extra: { promptVn: ["ShipToAddressID"] },
    promptVn: ["ROW_NUMBER", "thấp nhất", "nhỏ nhất"], promptEn: ["ROW_NUMBER", "lowest", {text: "lowest", occurrence: 2, lang: "en"}],
  },
  'db-quiz12-q14-r2': {
    tables: ["Product", "ProductCategory"], identifiers: ["Name", "CategoryName", "MaxWeight", "DENSE_RANK", "WeightRank"],
    extra: { promptVn: ["Weight"], promptEn: ["MAX(Weight)"] },
    promptVn: ["lớn nhất", "DENSE_RANK", "giảm dần"], promptEn: ["MAX(Weight)", "DENSE_RANK", "descending"],
  },
  'db-quiz12-q15-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["OrderQty", "Units", "SalesOrderID", "UnitChange", "LAG"],
    promptVn: ["trước đó", "LAG", "mặc định 0"], promptEn: ["previous", "LAG", "default 0"],
  },
  'db-gen912-q01-r2': {
    tables: ["Product"], identifiers: ["Color = 'Red'", "ProductNumber", "Size", "ListPrice", "ProductID"],
    promptVn: ["Color = 'Red'", "giảm dần", "ProductID"], promptEn: ["Color = 'Red'", "DESC", "ProductID"],
  },
  'db-gen912-q02-r2': {
    tables: ["Product", "ProductModel"], identifiers: ["Weight > 1000", "ProductNumber", "Name", "ModelName", "Weight", "ProductID"],
    promptVn: ["Weight > 1000", "giảm dần", "ProductID"], promptEn: ["Weight > 1000", "DESC", "ProductID"],
  },
  'db-gen912-q03-r2': {
    tables: ["ProductModel", "Product"], identifiers: ["ProductID IS NULL", "ProductModelID", "Name"],
    promptVn: ["LEFT JOIN", "ProductID IS NULL"], promptEn: ["LEFT JOIN", "ProductID IS NULL"],
  },
  'db-gen912-q04-r2': {
    tables: ["Product", "ProductCategory"], identifiers: ["MIN(StandardCost)", "MAX(StandardCost)", "Name", "CategoryName", "MinCost", "MaxCost"],
    promptVn: ["ít nhất 5 sản phẩm", "giảm dần", {text: "CategoryName", occurrence: 2, lang: "vi"}], promptEn: ["at least 5 products", "DESC", {text: "CategoryName", occurrence: 2, lang: "en"}],
  },
  'db-gen912-q05-r2': {
    tables: ["SalesOrderDetail", "Product"], identifiers: ["SUM(OrderQty) >= 5", "SUM(OrderQty)", "Color", "SalesOrderID", "Units"],
    promptVn: ["SUM(OrderQty) >= 5", "giảm dần", {text: "Color", occurrence: 4, lang: "vi"}], promptEn: ["SUM(OrderQty) >= 5", "DESC", {text: "Color", occurrence: 4, lang: "en"}],
  },
  'db-gen912-q06-r2': {
    tables: ["Product"], identifiers: ["LightProducts", "Weight", "ProductNumber", "ProductID"],
    promptVn: ["dưới 500"], promptEn: ["below 500"],
  },
  'db-gen912-q07-r2': {
    tables: ["Product"], identifiers: ["Items > 3", "Sizes", "Items", "Size"],
    promptVn: ["Items > 3", "giảm dần", {text: "Size", occurrence: 3, lang: "vi"}], promptEn: ["Items > 3", "DESC", {text: "Size", occurrence: 3, lang: "en"}],
  },
  'db-gen912-q08-r2': {
    tables: ["Product"], identifiers: ["RANK()", "ProductID", "Size", "Weight", "LightRank"],
    promptVn: ["RANK()", "PARTITION BY"], promptEn: ["RANK()", "PARTITION BY"],
  },
  'db-gen912-q09-r2': {
    tables: ["Product", "ProductModel"], identifiers: ["COUNT(*)", "ProductID", "Name", "ModelName", "ProductModelID", "Variants"],
    promptVn: ["COUNT(*)", "PARTITION BY", "giảm dần"], promptEn: ["COUNT(*)", "PARTITION BY", "DESC"],
  },
  'db-gen912-q10-r2': {
    tables: ["Product"], identifiers: ["MIN(StandardCost)", "Costs", "LowCost", "ProductCategoryID", "RANK", "CostRank"],
    promptVn: ["MIN(StandardCost)", "RANK"], promptEn: ["MIN(StandardCost)", "RANK"],
  },
  'db-gen912-2-q01-r2': {
    tables: ["SalesOrderHeader"], identifiers: ["TaxAmt > 100", "Freight < 1000", "SalesOrderNumber", "TaxAmt", "Freight", "SalesOrderID"],
    promptVn: ["TaxAmt > 100", "Freight < 1000", "giảm dần"], promptEn: ["TaxAmt > 100", "Freight < 1000", "DESC"],
  },
  'db-gen912-2-q02-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["OrderQty BETWEEN 3 AND 6", "SalesOrderDetailID", "UnitPrice", "OrderQty"],
    promptVn: ["OrderQty BETWEEN 3 AND 6"], promptEn: ["OrderQty BETWEEN 3 AND 6"],
  },
  'db-gen912-2-q03-r2': {
    tables: ["SalesOrderHeader", "Customer"], identifiers: ["Freight > 100", "SalesOrderNumber", "CompanyName", "Freight", "SalesOrderID"],
    promptVn: ["Freight > 100", "giảm dần", "SalesOrderID"], promptEn: ["Freight > 100", "DESC", "SalesOrderID"],
  },
  'db-gen912-2-q04-r2': {
    tables: ["SalesOrderHeader", "SalesOrderDetail"], identifiers: ["OrderQty >= 5", "SalesOrderNumber", "SalesOrderDetailID", "UnitPrice"],
    promptVn: ["OrderQty >= 5", "giảm dần", {text: "SalesOrderDetailID", occurrence: 2, lang: "vi"}], promptEn: ["OrderQty >= 5", "DESC", {text: "SalesOrderDetailID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-2-q05-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["COUNT(*)", "MAX(UnitPrice)", "SalesOrderID", "LineCount", "PeakPrice"],
    promptVn: ["COUNT(*)", "MAX(UnitPrice)", "giảm dần"], promptEn: ["COUNT(*)", "MAX(UnitPrice)", "DESC"],
  },
  'db-gen912-2-q06-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["MIN(UnitPrice) < 50", "MIN(UnitPrice)", "MAX(UnitPrice)", "SalesOrderID", "LowPrice", "HighPrice"],
    promptVn: ["MIN(UnitPrice) < 50", "giảm dần", {text: "SalesOrderID", occurrence: 3, lang: "vi"}], promptEn: ["MIN(UnitPrice) < 50", "DESC", {text: "SalesOrderID", occurrence: 3, lang: "en"}],
  },
  'db-gen912-2-q07-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["UnitPriceDiscount > 0", "Discounts", "UnitPriceDiscount", "SalesOrderID", "SalesOrderDetailID"],
    promptVn: ["UnitPriceDiscount > 0", "giảm dần", {text: "SalesOrderDetailID", occurrence: 2, lang: "vi"}], promptEn: ["UnitPriceDiscount > 0", "DESC", {text: "SalesOrderDetailID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-2-q08-r2': {
    tables: ["SalesOrderDetail", "SalesOrderHeader"], identifiers: ["PeakQty >= 5", "MAX(OrderQty)", "LargeLines", "PeakQty", "SalesOrderID", "SalesOrderNumber"],
    promptVn: ["PeakQty >= 5", "giảm dần", {text: "SalesOrderID", occurrence: 2, lang: "vi"}], promptEn: ["PeakQty >= 5", "DESC", {text: "SalesOrderID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-2-q09-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["DENSE_RANK()", "SalesOrderID", "SalesOrderDetailID", "UnitPrice", "PriceRank"],
    promptVn: ["DENSE_RANK()", "PARTITION BY", "DESC"], promptEn: ["DENSE_RANK()", "PARTITION BY", "DESC"],
  },
  'db-gen912-2-q10-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["MAX(UnitPrice)", "OrderPrices", "PeakPrice", "SalesOrderID", "NextPeak", "LEAD"],
    promptVn: ["MAX(UnitPrice)", "LEAD", "mặc định 0"], promptEn: ["MAX(UnitPrice)", "LEAD", "default 0"],
  },
  'db-gen912-3-q01-r2': {
    tables: ["Address"], identifiers: ["CountryRegion = 'Canada'", "City LIKE 'B%'", "AddressID", "City", "PostalCode"],
    promptVn: ["CountryRegion = 'Canada'", "City LIKE 'B%'"], promptEn: ["CountryRegion = 'Canada'", "City LIKE 'B%'"],
  },
  'db-gen912-3-q02-r2': {
    tables: ["Customer"], identifiers: ["LastName LIKE 'S%'", "CustomerID", "CompanyName", "LastName", "MiddleName"],
    promptVn: ["LastName LIKE 'S%'"], promptEn: ["LastName LIKE 'S%'"],
  },
  'db-gen912-3-q03-r2': {
    tables: ["CustomerAddress", "Address"], identifiers: ["CountryRegion = 'United Kingdom'", "CustomerID", "StateProvince", "AddressType", "AddressID"],
    promptVn: ["CountryRegion = 'United Kingdom'"], promptEn: ["CountryRegion = 'United Kingdom'"],
  },
  'db-gen912-3-q04-r2': {
    tables: ["Customer", "CustomerAddress"], identifiers: ["AddressID IS NULL", "CustomerID", "CompanyName"],
    promptVn: ["LEFT JOIN", "AddressID IS NULL"], promptEn: ["LEFT JOIN", "AddressID IS NULL"],
  },
  'db-gen912-3-q05-r2': {
    tables: ["Address"], identifiers: ["COUNT(*)", "CountryRegion", "StateProvince", "AddressCount"],
    promptVn: ["CountryRegion", "StateProvince", "COUNT(*)"], promptEn: ["CountryRegion", "StateProvince", "COUNT(*)"],
  },
  'db-gen912-3-q06-r2': {
    tables: ["Customer"], identifiers: ["COUNT(*) >= 3", "COUNT(*)", "LastName", "People"],
    promptVn: ["COUNT(*) >= 3", "giảm dần", {text: "LastName", occurrence: 3, lang: "vi"}], promptEn: ["COUNT(*) >= 3", "DESC", {text: "LastName", occurrence: 3, lang: "en"}],
  },
  'db-gen912-3-q07-r2': {
    tables: ["CustomerAddress", "Address"], identifiers: ["Offices", "CustomerID", "City", "AddressLine1", "AddressID"],
    extra: { promptVn: ["AddressType = 'Main Office'"] },
    promptVn: ["AddressType = 'Main Office'"], promptEn: ["Main Office"],
  },
  'db-gen912-3-q08-r2': {
    tables: ["Customer"], identifiers: ["Names", "People", "FirstName"],
    promptVn: ["ít nhất 4 khách hàng", "giảm dần", {text: "FirstName", occurrence: 3, lang: "vi"}], promptEn: ["at least 4 customers", "DESC", {text: "FirstName", occurrence: 3, lang: "en"}],
  },
  'db-gen912-3-q09-r2': {
    tables: ["Customer"], identifiers: ["ROW_NUMBER()", "CustomerID", "SalesPerson", "CompanyName", "CompanyRow"],
    promptVn: ["ROW_NUMBER()", "PARTITION BY", {text: "CustomerID", occurrence: 2, lang: "vi"}], promptEn: ["ROW_NUMBER()", "PARTITION BY", {text: "CustomerID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-3-q10-r2': {
    tables: ["Address"], identifiers: ["Cities", "Addresses", "StateProvince", "City", "RANK", "CityRank"],
    promptVn: ["RANK", "giảm dần", "trong từng bang hoặc tỉnh"], promptEn: ["RANK", "descending", "within each state or province"],
  },
  'db-gen912-4-q01-r2': {
    tables: ["Product"], identifiers: ["StandardCost BETWEEN 100 AND 300", "ProductID", "ProductNumber", "StandardCost"],
    promptVn: ["StandardCost BETWEEN 100 AND 300", "giảm dần", {text: "ProductID", occurrence: 2, lang: "vi"}], promptEn: ["StandardCost BETWEEN 100 AND 300", "DESC", {text: "ProductID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-4-q02-r2': {
    tables: ["ProductCategory"], identifiers: ["ProductCategoryID", "Name", "ParentProductCategoryID"],
    promptVn: ["ParentProductCategoryID"], promptEn: ["ParentProductCategoryID"],
  },
  'db-gen912-4-q03-r2': {
    tables: ["Product", "ProductCategory"], identifiers: ["ListPrice < 100", "Name", "CategoryName", "ProductNumber", "Size", "ProductID"],
    promptVn: ["ListPrice < 100"], promptEn: ["ListPrice < 100"],
  },
  'db-gen912-4-q04-r2': {
    tables: ["ProductModel", "ProductModelProductDescription"], identifiers: ["Culture LIKE 'fr%'", "Name", "ModelName", "ProductDescriptionID", "ProductModelID"],
    promptVn: ["Culture LIKE 'fr%'"], promptEn: ["Culture LIKE 'fr%'"],
  },
  'db-gen912-4-q05-r2': {
    tables: ["Product"], identifiers: ["MIN(ListPrice)", "MAX(ListPrice)", "Size", "LowPrice", "HighPrice"],
    promptVn: ["MIN(ListPrice)", "MAX(ListPrice)", "giảm dần"], promptEn: ["MIN(ListPrice)", "MAX(ListPrice)", "DESC"],
  },
  'db-gen912-4-q06-r2': {
    tables: ["Product"], identifiers: ["COUNT(*) >= 3", "COUNT(*)", "AVG(StandardCost)", "ProductModelID", "Items", "ROUND", "MeanCost"],
    promptVn: ["COUNT(*) >= 3", "2", "giảm dần"], promptEn: ["COUNT(*) >= 3", "2", "DESC"],
  },
  'db-gen912-4-q07-r2': {
    tables: ["Product"], identifiers: ["BlueSizes", "Size", "ProductNumber", "ProductID"],
    extra: { promptVn: ["Color = 'Blue'"] },
    promptVn: ["Color = 'Blue'", "khác NULL"], promptEn: ["blue products", "non-NULL"],
  },
  'db-gen912-4-q08-r2': {
    tables: ["Product", "ProductModel"], identifiers: ["SizesByModel", "ProductModelID", "Size", "SizedItems", "Name", "ModelName"],
    promptVn: ["khác NULL", "ít nhất 2 sản phẩm", "giảm dần"], promptEn: ["non-NULL", "at least 2 such products", "DESC"],
  },
  'db-gen912-4-q09-r2': {
    tables: ["Product"], identifiers: ["MAX(Weight)", "ProductID", "ProductModelID", "Weight", "MaxWeight"],
    promptVn: ["MAX(Weight)", "PARTITION BY", "giảm dần"], promptEn: ["MAX(Weight)", "PARTITION BY", "DESC"],
  },
  'db-gen912-4-q10-r2': {
    tables: ["Product"], identifiers: ["MAX(Weight)", "BySize", "Weight", "PeakWeight", "Size", "DENSE_RANK", "SizeRank"],
    promptVn: ["Bỏ dòng", "DENSE_RANK", "giảm dần"], promptEn: ["Exclude NULL", "DENSE_RANK", "descending"],
  },
  'db-gen912-5-q01-r2': {
    tables: ["SalesOrderHeader"], identifiers: ["SubTotal > 10000", "SalesOrderID", "SubTotal", "Freight"],
    promptVn: ["SubTotal > 10000"], promptEn: ["SubTotal > 10000"],
  },
  'db-gen912-5-q02-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["UnitPrice > 500", "OrderQty > 1", "SalesOrderDetailID", "ProductID", "OrderQty"],
    promptVn: ["UnitPrice > 500", "OrderQty > 1", "giảm dần"], promptEn: ["UnitPrice > 500", "OrderQty > 1", "DESC"],
  },
  'db-gen912-5-q03-r2': {
    tables: ["SalesOrderHeader", "Address"], identifiers: ["TaxAmt > 100", "ShipToAddressID", "SalesOrderNumber", "StateProvince", "PostalCode", "SalesOrderID"],
    promptVn: ["ShipToAddressID", "TaxAmt > 100"], promptEn: ["ShipToAddressID", "TaxAmt > 100"],
  },
  'db-gen912-5-q04-r2': {
    tables: ["SalesOrderDetail", "Product"], identifiers: ["UnitPrice < ListPrice", "SalesOrderDetailID", "ProductNumber", "UnitPrice", "ListPrice"],
    promptVn: ["UnitPrice < ListPrice", "giảm dần", {text: "SalesOrderDetailID", occurrence: 2, lang: "vi"}], promptEn: ["UnitPrice < ListPrice", "DESC", {text: "SalesOrderDetailID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-5-q05-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["MIN(UnitPrice)", "SUM(OrderQty)", "ProductID", "MinPrice", "Units"],
    promptVn: ["MIN(UnitPrice)", "SUM(OrderQty)", "giảm dần"], promptEn: ["MIN(UnitPrice)", "SUM(OrderQty)", "DESC"],
  },
  'db-gen912-5-q06-r2': {
    tables: ["SalesOrderHeader", "Address"], identifiers: ["ShipToAddressID = AddressID", "MAX(Freight) > 50", "COUNT(*)", "MAX(Freight)", "StateProvince", "Orders", "MaxFreight"],
    promptVn: ["ShipToAddressID = AddressID", "MAX(Freight) > 50", "giảm dần"], promptEn: ["ShipToAddressID = AddressID", "MAX(Freight) > 50", "DESC"],
  },
  'db-gen912-5-q07-r2': {
    tables: ["Product", "SalesOrderDetail"], identifiers: ["Weight > 1000", "Heavy", "SalesOrderDetailID", "ProductNumber", "OrderQty"],
    promptVn: ["Weight > 1000", "giảm dần", {text: "SalesOrderDetailID", occurrence: 2, lang: "vi"}], promptEn: ["Weight > 1000", "DESC", {text: "SalesOrderDetailID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-5-q08-r2': {
    tables: ["SalesOrderDetail", "Product"], identifiers: ["Popular", "ProductID", "LineCount", "Name"],
    promptVn: ["ít nhất 3 dòng", "giảm dần", {text: "ProductID", occurrence: 3, lang: "vi"}], promptEn: ["at least 3 lines", "DESC", {text: "ProductID", occurrence: 2, lang: "en"}],
  },
  'db-gen912-5-q09-r2': {
    tables: ["SalesOrderDetail"], identifiers: ["LEAD(UnitPrice)", "SalesOrderDetailID", "ProductID", "UnitPrice", "NextPrice"],
    promptVn: ["LEAD(UnitPrice)", "PARTITION BY"], promptEn: ["LEAD(UnitPrice)", "PARTITION BY"],
  },
  'db-gen912-5-q10-r2': {
    tables: ["SalesOrderHeader", "Address"], identifiers: ["ByRegion", "ShipToAddressID", "Freight", "StateProvince", "TotalFreight", "RANK", "FreightRank"],
    promptVn: ["ShipToAddressID", "RANK", "giảm dần"], promptEn: ["ShipToAddressID", "RANK", "descending"],
  },
};
