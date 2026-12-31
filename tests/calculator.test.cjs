const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(join(__dirname, "../web/calculator.js"), "utf8");
const { readCsv, readWallTotals, calculate } = runInNewContext(
  source + "\n({ readCsv, readWallTotals, calculate })"
);

test("Medeek inch marks work in both raw and CSV-quoted fields", () => {
  const report = [
    "WALL TOTALS",
    "CSI,Description,Width (in.),Depth (in.),Length (ft-in),Length (in.),Quantity,Material",
    '1,STUDS,1.5,5.5,7\' 8 5/8",92.625,7,LUMBER',
    '1,STUDS,1.5,5.5,"7\' 8 5/8""",92.625,1,LUMBER',
  ].join("\r\n");
  const { breakdown, purchases } = calculate(readWallTotals(readCsv(report)), "0");
  assert.equal(breakdown[0].feetInches, '7\' 8 5/8"');
  assert.equal(breakdown[1].feetInches, breakdown[0].feetInches);
  assert.equal(purchases[0].size, "2x6");
  assert.equal(purchases[0].feet, 8);
  assert.equal(purchases[0].base, 8);
});

test("CSV quoting still supports commas and catches broken quoted fields", () => {
  assert.equal(readCsv('a,"b,c"')[0][1], "b,c");
  assert.throws(() => readCsv('a,"b"c'), /unexpected character/);
  assert.throws(() => readCsv('a,"b'), /unclosed quote/);
});
