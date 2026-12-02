// Query string handling: filters, sort, pagination and free-text search.
// Underscore-prefixed keys are operators; anything else is an equality filter
// on that field, which is what people expect from a mock API.

const OPERATORS = new Set(["ne", "gt", "gte", "lt", "lte", "like", "in", "exists"]);

function positiveInt(key, value, min) {
  const number = Number(value);
  if (value.trim() === "" || !Number.isInteger(number) || number < min) {
    throw new Error(`${key} must be a whole number of ${min} or more, got "${value}"`);
  }
  return number;
}

export function parseQuery(searchParams) {
  const filters = [];
  const options = { sort: "", order: "asc", page: 0, limit: 0, fields: [], q: "", embed: [] };
  for (const [rawKey, value] of searchParams.entries()) {
    const key = rawKey.trim();
    if (key === "_sort") { options.sort = value; continue; }
    if (key === "_order") { options.order = value.toLowerCase() === "desc" ? "desc" : "asc"; continue; }
    if (key === "_page") { options.page = positiveInt(key, value, 1); continue; }
    if (key === "_limit") { options.limit = positiveInt(key, value, 0); continue; }
    if (key === "_fields") { options.fields = value.split(",").map((part) => part.trim()).filter(Boolean); continue; }
    if (key === "_q") { options.q = value; continue; }
    if (key === "_embed") { options.embed = value.split(",").map((part) => part.trim()).filter(Boolean); continue; }
    if (key.startsWith("_")) continue;

    // field_gt=10 and field.gt=10 are the same filter.
    const dot = key.lastIndexOf(".");
    const underscore = key.lastIndexOf("_");
    const cut = dot > 0 ? dot : underscore;
    const suffix = cut > 0 ? key.slice(cut + 1) : "";
    if (suffix && OPERATORS.has(suffix)) filters.push({ field: key.slice(0, cut), operator: suffix, value });
    else filters.push({ field: key, operator: "eq", value });
  }
  return { filters, options };
}

function comparable(a, b) {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en", { numeric: true });
}

export function matchesFilter(row, filter) {
  const actual = readField(row, filter.field);
  const expected = filter.value;
  switch (filter.operator) {
    case "ne": return String(actual) !== expected;
    case "gt": return Number(actual) > Number(expected);
    case "gte": return Number(actual) >= Number(expected);
    case "lt": return Number(actual) < Number(expected);
    case "lte": return Number(actual) <= Number(expected);
    case "like": return String(actual ?? "").toLowerCase().includes(expected.toLowerCase());
    case "in": return expected.split(",").map((part) => part.trim()).includes(String(actual));
    case "exists": {
      const present = actual !== undefined && actual !== null && actual !== "";
      return expected === "false" ? !present : present;
    }
    default:
      if (Array.isArray(actual)) return actual.some((item) => String(item) === expected);
      return String(actual) === expected;
  }
}

function readField(row, field) {
  if (field.includes(".")) {
    return field.split(".").reduce((value, part) => (value == null ? undefined : value[part]), row);
  }
  return row[field];
}

function searchableText(row) {
  const parts = [];
  for (const value of Object.values(row)) {
    if (typeof value === "string") parts.push(value);
    else if (typeof value === "number") parts.push(String(value));
  }
  return parts.join(" ").toLowerCase();
}

export function applyQuery(rows, query) {
  let result = rows;
  if (query.filters.length) result = result.filter((row) => query.filters.every((filter) => matchesFilter(row, filter)));
  if (query.options.q) {
    const needle = query.options.q.toLowerCase();
    result = result.filter((row) => searchableText(row).includes(needle));
  }
  if (query.options.sort) {
    const direction = query.options.order === "desc" ? -1 : 1;
    const missing = (value) => value === undefined || value === null;
    result = [...result].sort((a, b) => {
      const x = readField(a, query.options.sort);
      const y = readField(b, query.options.sort);
      if (missing(x) || missing(y)) return comparable(x, y); // missing values always go last
      return direction * comparable(x, y);
    });
  }
  const total = result.length;
  if (query.options.limit) {
    const page = Math.max(1, query.options.page || 1);
    const start = (page - 1) * query.options.limit;
    result = result.slice(start, start + query.options.limit);
  }
  if (query.options.fields.length) {
    result = result.map((row) => {
      const picked = {};
      for (const field of query.options.fields) if (field in row) picked[field] = row[field];
      return picked;
    });
  }
  return { rows: result, total };
}
