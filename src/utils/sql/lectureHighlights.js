// Exact tokens per question. Repeated identifiers (including formulas) share styling.
const highlights = {
  'db-lec10-q01': {
    identifiers: ["EmployeeKey", "FirstName", "LastName", "BaseRate", "VacationHours", "SickLeaveHours", "FullName", "VacationLeavePay", "SickLeavePay", "TotalLeavePay"],
    promptVn: ["Giữ mọi nhân viên"],
    promptEn: ["Keep all employees"],
  },
  'db-lec10-q02': {
    identifiers: ["SalesOrderNumber", "ProductKey", "OrderDate", "TotalRevenue", "OrderQuantity", "UnitPrice", "TotalCost", "ProductStandardCost", "DiscountAmount", "Profit", "ProfitMargin", "SalesOrderLineNumber"],
    promptVn: ["tháng 01/2013", "NULL nếu doanh thu bằng 0"],
    promptEn: ["January 2013", "NULL for zero revenue"],
  },
  'db-lec10-q03': {
    identifiers: ["MovementDate", "DateKey", "ProductKey", "EndOfDayQuantity", "UnitsBalance", "UnitsIn", "UnitsOut", "TotalCost", "UnitCost"],
    promptVn: ["28/01/2014"],
    promptEn: ["2014-01-28"],
  },
  'db-lec10-q04': {
    identifiers: ["EnglishCountryRegionName", "City", "StateProvinceName"],
    promptVn: ["loại dòng trùng theo cả ba cột", "giảm dần", "bang/tỉnh"],
    promptEn: ["deduplicating across all three columns", "descending", "state/province"],
  },
  'db-lec10-q05': {
    identifiers: ["ListPrice", "ProductKey", "EnglishProductName"],
    promptVn: ["10% trên số sản phẩm đủ điều kiện và làm tròn lên", "giảm dần", "ProductKey"],
    promptEn: ["10% of the eligible products and round up", "descending", "ProductKey"],
  },
  'db-lec10-q06': {
    identifiers: ["Title", "EmployeeKey", "LoginID"],
    promptVn: ["Research and Development Engineer"],
    promptEn: ["Research and Development Engineer"],
  },
  'db-lec10-q07': {
    identifiers: ["VacationHours", "DepartmentName", "Status", "StartDate", "EmployeeKey"],
    promptVn: ["toàn bộ cột", "> 10", "ít nhất một điều kiện"],
    promptEn: ["all columns", "> 10", "at least one condition"],
  },
  'db-lec10-q08': {
    identifiers: ["OrderDate", "ShipDate", "SalesOrderNumber", "SalesOrderLineNumber"],
    promptVn: ["từ 01/01/2011 trở đi", "trong năm 2011"],
    promptEn: ["on or after 2011-01-01", "within 2011"],
  },
  'db-lec10-q09': {
    identifiers: ["ProductKey", "ProductAlternateKey", "EnglishProductName"],
    promptVn: ["BK-", "khác T", "đúng hai chữ số"],
    promptEn: ["BK-", "other than T", "exactly two digits"],
  },
  'db-lec10-q10': {
    identifiers: ["ProductKey", "Color"],
    promptVn: ["Red"],
    promptEn: ["Red"],
  },
  'db-lec10-q11': {
    identifiers: ["FactInternetSales", "Color", "SalesOrderNumber", "SalesOrderLineNumber"],
    promptVn: ["mọi dòng và mọi cột theo thứ tự bảng", "Red"],
    promptEn: ["rows and columns in table order", "Red"],
  },
  'db-lec11-q01': {
    identifiers: ["SalesLT.Customer", "SalesLT.SalesOrderHeader", "CompanyName", "SalesOrderID", "TotalDue"],
    promptVn: ["mỗi đơn có khách hàng"],
    promptEn: ["each order with a customer"],
  },
  'db-lec11-q02': {
    identifiers: ["CompanyName", "SalesOrderID", "TotalDue", "AddressLine1", "AddressLine2", "City", "StateProvince", "PostalCode", "CountryRegion", "AddressID"],
    promptVn: ["Main Office", "Giữ NULL"],
    promptEn: ["Main Office", "Keep NULL"],
  },
  'db-lec11-q03': {
    identifiers: ["CompanyName", "FirstName", "LastName", "SalesOrderID", "TotalDue", "CustomerID"],
    promptVn: ["mọi khách hàng", "chưa có đơn", "ở cuối bảng"],
    promptEn: ["every customer", "without orders", "place them last"],
  },
  'db-lec11-q04': {
    identifiers: ["SalesLT.CustomerAddress", "CustomerID", "CompanyName", "FirstName", "LastName", "Phone"],
    promptVn: ["không có địa chỉ"],
    promptEn: ["no address"],
  },
  'db-lec11-q05': {
    identifiers: ["SalesOrderNumber", "SalesOrderLineNumber", "SalesReasonKey"],
    promptVn: ["2 hoặc 5", "cả số đơn và số dòng", "chỉ xuất hiện một lần"],
    promptEn: ["2 or 5", "both order number and line number", "one row per order line"],
  },
  'db-lec11-q06': {
    identifiers: ["FactInternetSales", "FactInternetSalesReason", "DimSalesReason", "DimProduct", "DimProductSubcategory", "DimProductCategory", "SalesOrderNumber", "SalesOrderLineNumber", "ProductKey", "Quantity", "OrderQuantity", "EnglishProductName", "Color", "EnglishProductCategoryName", "SalesReasonReasonType", "EnglishProductSubcategoryName"],
    promptVn: ["cả số đơn và số dòng", "Promotion", "Bikes"],
    promptEn: ["both order number and line number", "Promotion", "Bikes"],
  },
  'db-lec11-q07': {
    identifiers: ["DimDepartmentGroup", "DepartmentGroupName", "ParentDepartmentGroupName", "DepartmentGroupKey"],
    promptVn: ["Giữ cả phòng ban gốc", "NULL"],
    promptEn: ["Include top-level departments", "NULL"],
  },
  'db-lec11-q08': {
    identifiers: ["ProductKey", "EnglishProductName", "FactInternetSales"],
    promptVn: ["Bikes", "chưa xuất hiện"],
    promptEn: ["Bikes", "never appeared"],
  },
  'db-lec11-q09': {
    identifiers: ["FactFinance", "ScenarioName", "OrganizationKey", "OrganizationName", "ParentOrganizationKey", "ParentOrganizationName", "Amount", "FinanceKey"],
    promptVn: ["tháng 01/2013", "Actual", "kể cả khi tổ chức không có cha"],
    promptEn: ["January 2013", "Actual", "including organizations without a parent"],
  },
  'db-lec11-q10': {
    identifiers: ["SalesOrderNumber", "EnglishProductName", "OrderQuantity", "SalesAmount", "[Order Type]", "SalesOrderLineNumber"],
    promptVn: ["tháng 01/2013", "cận dưới bao gồm"],
    promptEn: ["January 2013", "inclusive lower bounds"],
  },
  'db-lec12-q01': {
    identifiers: ["SalesLT.Address", "City", "StateProvince"],
    promptVn: ["duy nhất"],
    promptEn: ["distinct"],
  },
  'db-lec12-q02': {
    identifiers: ["SalesLT.Product", "Weight", "ProductID", "Name"],
    promptVn: ["đúng 10% số sản phẩm đủ điều kiện, làm tròn lên", "giảm dần", "ProductID"],
    promptEn: ["exactly 10% of the eligible products, rounded up", "descending", "ProductID"],
  },
  'db-lec12-q03': {
    identifiers: ["Name", "Color", "Size", "ProductModelID", "ProductID"],
    promptVn: ["bằng 1", "Giữ cả dòng", "NULL"],
    promptEn: ["equal to 1", "Keep rows", "NULL"],
  },
  'db-lec12-q04': {
    identifiers: ["ProductNumber", "Name", "Color", "Size"],
    promptVn: ["Black, Red hoặc White", "S hoặc M"],
    promptEn: ["Black, Red or White", "S or M"],
  },
  'db-lec12-q05': {
    identifiers: ["ProductNumber", "Name", "ListPrice"],
    promptVn: ["bắt đầu bằng BK-"],
    promptEn: ["starts with BK-"],
  },
  'db-lec12-q06': {
    identifiers: ["ProductNumber", "Name", "ListPrice"],
    promptVn: ["BK-", "khác R", "đúng hai chữ số"],
    promptEn: ["BK-", "other than R", "exactly two digits"],
  },
  'db-lec12-q07': {
    identifiers: ["CustomerKey", "FullName", "FirstName", "LastName", "OrderCount", "SalesOrderNumber"],
    promptVn: ["từ 01/01/2013 đến hết 31/03/2013", "phân biệt"],
    promptEn: ["from 2013-01-01 through 2013-03-31", "distinct"],
  },
  'db-lec12-q08': {
    identifiers: ["Color_Group", "TotalSalesAmount", "SalesAmount"],
    promptVn: ["gộp thành Basic", "giữ NULL", "NULL trước"],
    promptEn: ["into Basic", "keep NULL", "NULL first"],
  },
  'db-lec12-q09': {
    identifiers: ["FactInternetSales", "FactResellerSales", "SalesOrderNumber", "ProductKey", "OrderDate", "ShipDate", "SalesType", "SalesOrderLineNumber"],
    promptVn: ["tháng 10/2011", "Giữ các dòng trùng đầu ra"],
    promptEn: ["October 2011", "Preserve duplicate projected rows"],
  },
  'db-lec12-q10': {
    identifiers: ["OrderQuantity", "ProductKey", "EnglishProductName", "SalesType", "TotalOrderQuantity"],
    promptVn: ["quý III/2013", "mỗi sản phẩm và kênh bán", "London"],
    promptEn: ["Q3 2013", "by product and channel", "London"],
  },
  'db-lec12-q11': {
    identifiers: ["OrderDate", "Month", "Year", "Internet_SalesAmount", "Reseller_SalesAmount", "SalesAmount"],
    promptVn: ["ít nhất một kênh", "điền 0"],
    promptEn: ["either channel", "using zero"],
  },
  'db-lec12-q12': {
    identifiers: ["SalesAmount", "City", "Year", "Country", "InternetSalesAmount", "SalesAmountRankCountry"],
    promptVn: ["tối đa 5 thành phố", "giảm dần", "City"],
    promptEn: ["up to five cities", "descending", "City"],
  },
};

// Prefer the longest literal at a position (ProfitMargin before Profit).
// Emphasize only the first mention, especially for tie-break keys.
export function lectureParts(id, language, text) {
  const definition = highlights[id];
  if (!definition) return [{ text }];
  const emphasis = new Set(definition[language]);
  const identifiers = new Set(definition.identifiers);
  const tokens = [...identifiers, ...emphasis].sort((a, b) => b.length - a.length);
  const parts = [];
  let start = 0;
  for (let i = 0; i < text.length;) {
    const token = tokens.find(value => text.startsWith(value, i));
    if (!token) {
      i++;
      continue;
    }
    if (i > start) parts.push({ text: text.slice(start, i) });
    parts.push({ text: token, code: identifiers.has(token), bold: emphasis.delete(token) });
    start = i += token.length;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return parts;
}
