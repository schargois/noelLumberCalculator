"use strict";

const STOCK = [96, 120, 144, 192];
const DIMENSIONS = { "1.5,3.5": "2x4", "1.5,5.5": "2x6" };
const REQUIRED_COLUMNS = ["DESCRIPTION", "WIDTH (IN.)", "DEPTH (IN.)", "LENGTH (IN.)", "MATERIAL"];
const OPTIONAL_COLUMNS = ["QUANTITY", "LENGTH (FT-IN)"];
const PURCHASE_HEADERS = ["Lumber size", "Stock length (ft)", "Base boards", "Extra boards", "Total boards"];
const MATERIAL_TYPES = [
  [/^(?:REGULAR |KING |JACK )?STUDS?$/, "stud"],
  [/^HEADERS?$/, "header"],
  [/^(?:TOP|BTM|BOTTOM) (?:PLTS?|PLATES?)$/, "plate"],
  [/^CRIPPLE STUDS?$/, "cripple"],
];

function readCsv(text) {
  const source = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += character;
      }
    } else if (character === "," || character === "\r" || character === "\n") {
      row.push(field);
      field = "";
      closedQuote = false;
      if (character !== ",") {
        rows.push(row);
        row = [];
        if (character === "\r" && source[index + 1] === "\n") index += 1;
      }
    } else if (character === '"' && field === "" && !closedQuote) {
      quoted = true;
    } else if (closedQuote) {
      throw new Error("CSV record " + (rows.length + 1) + " has an unexpected character near a quote.");
    } else {
      // Medeek can leave the inch mark inside an unquoted feet-and-inches field.
      field += character;
    }
  }
  if (quoted) throw new Error("CSV record " + (rows.length + 1) + " has an unclosed quote.");
  if (row.length || field || closedQuote) rows.push([...row, field]);
  return rows;
}

function label(value = "") {
  return value.trim().replace(/\s+/g, " ").toUpperCase();
}

function numberParts(value, name) {
  const text = (value ?? "").trim();
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text);
  const numeric = Number(text);
  if (!match || !Number.isFinite(numeric)) {
    throw new Error(name + " must be a finite number.");
  }
  const [, sign, whole = "", afterPoint, onlyFraction, exponent = "0"] = match;
  const fraction = afterPoint ?? onlyFraction ?? "";
  const places = fraction.length - Number(exponent);
  if (Math.abs(places) > 350) throw new Error(name + " is outside the supported range.");
  let units = BigInt(sign + whole + fraction);
  if (places < 0) units *= 10n ** BigInt(-places);
  return { units, scale: 10n ** BigInt(Math.max(places, 0)), numeric };
}

function positiveNumber(value, name) {
  const number = numberParts(value, name);
  if (number.numeric <= 0) throw new Error(name + " must be greater than zero.");
  return number;
}

function headerColumns(row) {
  const columns = new Map();
  row.forEach((value, index) => {
    const key = label(value);
    if (!REQUIRED_COLUMNS.includes(key) && !OPTIONAL_COLUMNS.includes(key)) return;
    if (columns.has(key)) throw new Error("Duplicate " + key + " column in the CSI header.");
    columns.set(key, index);
  });
  const missing = REQUIRED_COLUMNS.filter((name) => !columns.has(name));
  if (missing.length) throw new Error("CSI header is missing " + missing.join(", ") + ".");
  return columns;
}

function formatFeetInches({ units, scale }) {
  const foot = 12n * scale;
  const inches = units % foot;
  const fraction = (inches % scale).toString().padStart(scale.toString().length - 1, "0")
    .replace(/0+$/, "");
  return units / foot + "' " + inches / scale + (fraction ? "." + fraction : "") + '"';
}

function readLumber(row, columns) {
  const get = (name) => row[columns.get(name)];
  const description = label(get("DESCRIPTION"));
  const material = label(get("MATERIAL"));
  const kind = MATERIAL_TYPES.find(([pattern]) => pattern.test(description))?.[1];
  if (!kind) {
    if (!material || material.includes("LUMBER") || material === "WOOD") {
      throw new Error("Unrecognized lumber entry “" + (description || "(blank)") + "”.");
    }
    return null;
  }
  const width = positiveNumber(get("WIDTH (IN.)"), "Width (in.)").numeric;
  const depth = positiveNumber(get("DEPTH (IN.)"), "Depth (in.)").numeric;
  const size = DIMENSIONS[[width, depth].sort((left, right) => left - right).join(",")];
  if (!size) throw new Error("Unsupported lumber dimensions " + width + " × " + depth + " inches.");
  const length = positiveNumber(get("LENGTH (IN.)"), "Length (in.)");
  const quantity = label(get("QUANTITY")) ? positiveNumber(get("QUANTITY"), "Quantity") : null;
  if (quantity && (quantity.units % quantity.scale || !Number.isSafeInteger(quantity.numeric))) {
    throw new Error("Quantity must be a whole number within the supported range.");
  }
  if (!quantity && (kind === "stud" || kind === "header")) {
    throw new Error(description + " requires a quantity for its individual cut length.");
  }
  if (quantity && length.units > BigInt(STOCK.at(-1)) * length.scale) {
    throw new Error(description + " cut of " + length.numeric + " inches exceeds 16-foot stock.");
  }
  const dimensions = get("WIDTH (IN.)").trim() + " × " + get("DEPTH (IN.)").trim();
  const feetInches = get("LENGTH (FT-IN)")?.trim() || formatFeetInches(length);
  return { description, dimensions, size, kind, length, feetInches, quantity: quantity?.numeric ?? null };
}

function readWallTotals(rows) {
  const start = rows.findIndex((row) => label(row[0]) === "WALL TOTALS");
  if (start < 0) throw new Error("Could not find WALL TOTALS in the first column. Choose a Medeek material report.");
  let columns;
  const lumber = [];
  for (let index = start + 1; index < rows.length; index += 1) {
    const row = rows[index];
    const first = label(row[0]);
    if (!row.some(label)) continue;
    try {
      if (first === "CSI") {
        columns = headerColumns(row);
      } else if (first === "WALL NAME" || first.endsWith(" TOTALS")) {
        break;
      } else if (/^[0-9]+(?:\.[0-9]+)?$/.test(first)) {
        if (!columns) throw new Error("Expected a CSI header before the first material row.");
        const entry = readLumber(row, columns);
        if (entry) lumber.push({ record: index + 1, ...entry });
      } else if (!first || columns && REQUIRED_COLUMNS.slice(1).some((name) => label(row[columns.get(name)]))) {
        throw new Error("Invalid CSI catalogue ID “" + first + "”.");
      } else {
        break;
      }
    } catch (error) {
      throw new Error("CSV record " + (index + 1) + " — " + error.message);
    }
  }
  if (!columns) throw new Error("Could not find a CSI header in WALL TOTALS.");
  if (!lumber.length) throw new Error("WALL TOTALS contains no supported lumber entries.");
  return lumber;
}

function cutsOnBoard(stock, length) {
  return BigInt(stock) * length.scale / length.units;
}

function roundUp(numerator, denominator) {
  return (numerator + denominator - 1n) / denominator;
}

function calculate(lumber, wasteSetting) {
  const waste = numberParts(wasteSetting, "Extra board allowance");
  if (waste.units < 0n) throw new Error("Extra board allowance must be zero or greater.");

  const studCounts = {};
  for (const { size, kind, length, quantity } of lumber) {
    if (kind !== "stud") continue;
    const counts = studCounts[size] ??= [0, 0, 0, 0];
    counts[STOCK.findIndex((stock) => cutsOnBoard(stock, length) > 0n)] += quantity;
  }
  const commonStock = {};
  for (const [size, counts] of Object.entries(studCounts)) {
    commonStock[size] = STOCK[counts.indexOf(Math.max(...counts))];
  }

  const totals = new Map();
  const required = {};
  const breakdown = [];
  for (const { record, description, dimensions, size, kind, length, feetInches, quantity } of lumber) {
    const common = commonStock[size] ?? STOCK[0];
    required[size] = (required[size] ?? 0) + length.numeric * (quantity ?? 1) / 12;
    let stock;
    let boards;
    let rule;
    let cutsPerBoard = null;
    if (kind === "plate" || kind === "cripple") {
      stock = kind === "plate" ? STOCK.at(-1) : common;
      boards = roundUp(length.units * BigInt(quantity ?? 1), length.scale * BigInt(stock));
      rule = kind === "plate" ? "16 ft plate stock, by footage" : "Common stock, by footage";
    } else {
      stock = STOCK.find((candidate) => cutsOnBoard(candidate, length) > 0n);
      const commonCapacity = cutsOnBoard(common, length);
      rule = "Shortest stock that fits";
      if (kind === "header" && commonCapacity > 0n) {
        stock = common;
        rule = "Common stock for headers";
      } else if (kind === "stud" && common > stock && commonCapacity >= 2n) {
        stock = common;
        rule = "Multiple cuts fit on common stock";
      }
      const capacity = cutsOnBoard(stock, length);
      cutsPerBoard = Number(capacity);
      if (!Number.isSafeInteger(cutsPerBoard)) {
        throw new Error("CSV record " + record + " has a cut length outside the supported range.");
      }
      boards = roundUp(BigInt(quantity), capacity);
    }
    const key = size + "-" + stock;
    const total = totals.get(key) ?? { size, feet: stock / 12, boards: 0n };
    total.boards += boards;
    totals.set(key, total);
    breakdown.push({
      record, description, dimensions, size, inches: length.numeric, feetInches, quantity,
      feet: stock / 12, cutsPerBoard, base: Number(boards), rule,
    });
  }

  const purchases = [...totals.values()]
    .sort((left, right) => left.size.localeCompare(right.size) || left.feet - right.feet)
    .map(({ size, feet, boards }) => {
      const extra = roundUp(boards * waste.units, 100n * waste.scale);
      if (boards + extra > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error("The purchase quantity is outside the supported range.");
      }
      return { size, feet, base: Number(boards), extra: Number(extra), total: Number(boards + extra) };
    });

  const footage = Object.keys(required).sort().map((size) => {
    const rows = purchases.filter((row) => row.size === size);
    const base = rows.reduce((sum, row) => sum + row.feet * row.base, 0);
    const extra = rows.reduce((sum, row) => sum + row.feet * row.extra, 0);
    return { size, required: required[size], base, extra };
  });
  footage.push({
    size: "All sizes",
    required: footage.reduce((sum, row) => sum + row.required, 0),
    base: footage.reduce((sum, row) => sum + row.base, 0),
    extra: footage.reduce((sum, row) => sum + row.extra, 0),
  });
  return { purchases, footage, breakdown };
}

const FOOTAGE_MEASURES = [
  { name: "Required footage", value: ({ required }) => required },
  { name: "Base stock", value: ({ base }) => base },
  { name: "Estimated base leftover", value: ({ base, required }) => base - required },
  { name: "Base over required", value: ({ base, required }) => (base - required) / required, percent: true },
  { name: "Extra stock", value: ({ extra }) => extra },
  { name: "Final stock", value: ({ base, extra }) => base + extra },
  { name: "Final over required", value: ({ base, extra, required }) => (base + extra - required) / required, percent: true },
];

function purchaseCsv(purchases) {
  const rows = purchases.map(({ size, feet, base, extra, total }) => [size, feet, base, extra, total].join(","));
  return [PURCHASE_HEADERS.join(","), ...rows, ""].join("\r\n");
}
