"use strict";

const get = (id) => document.getElementById(id);
const reportInput = get("report");
const wasteInput = get("waste");
const download = get("download");
const resultStatus = get("status");
const errorMessage = get("error");
const lengthFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const integerFormat = new Intl.NumberFormat();
const percentFormat = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 });

let currentFile = null;
let currentLumber = null;
let currentPurchases = null;

function tableRow(heading, values, headingScope = "row") {
  const row = document.createElement("tr");
  const title = document.createElement("th");
  title.scope = headingScope;
  title.textContent = heading;
  row.append(title);
  for (const value of values) {
    const cell = document.createElement(headingScope === "col" ? "th" : "td");
    if (headingScope === "col") cell.scope = "col";
    cell.textContent = value;
    row.append(cell);
  }
  return row;
}

function showError(error) {
  errorMessage.hidden = false;
  errorMessage.textContent = error.message;
  resultStatus.textContent = currentFile ? currentFile.name : "Choose a report to see which boards to buy.";
}

function clearResults() {
  errorMessage.textContent = "";
  errorMessage.hidden = true;
  get("purchase-result").hidden = true;
  get("footage-result").hidden = true;
  download.disabled = true;
  currentPurchases = null;
}

function showResults() {
  clearResults();
  if (!currentLumber) return;
  try {
    const { purchases, footage } = calculate(currentLumber, wasteInput.value);
    currentPurchases = purchases;
    get("purchases").replaceChildren(...purchases.map(({ size, feet, base, extra, total }) =>
      tableRow(size, [feet + " ft", integerFormat.format(base), integerFormat.format(extra), integerFormat.format(total)])
    ));
    get("purchase-total").replaceChildren(tableRow("Total", ["",
      ...["base", "extra", "total"].map((key) => integerFormat.format(
        purchases.reduce((sum, row) => sum + row[key], 0)
      )),
    ]));

    get("footage-sizes").replaceChildren(tableRow("Measure", footage.map(({ size }) => size), "col"));
    const feet = (amount) => lengthFormat.format(amount) + " ft";
    const measures = [
      ["Required footage", ({ required }) => feet(required)],
      ["Base stock", ({ base }) => feet(base)],
      ["Estimated base leftover", ({ base, required }) => feet(base - required)],
      ["Base over required", ({ base, required }) => percentFormat.format((base - required) / required)],
      ["Extra stock", ({ extra }) => feet(extra)],
      ["Final stock", ({ base, extra }) => feet(base + extra)],
      ["Final over required", ({ base, extra, required }) => percentFormat.format((base + extra - required) / required)],
    ];
    get("footage").replaceChildren(...measures.map(([name, measure]) => tableRow(name, footage.map(measure))));
    resultStatus.textContent = currentFile.name;
    get("purchase-result").hidden = false;
    get("footage-result").hidden = false;
    download.disabled = false;
  } catch (error) {
    showError(error);
  }
}

reportInput.addEventListener("change", async () => {
  const file = reportInput.files[0];
  if (!file) return;
  currentFile = file;
  currentLumber = null;
  clearResults();
  resultStatus.textContent = "Reading " + file.name + "…";
  try {
    if (!/\.csv$/i.test(file.name)) throw new Error("Choose a CSV export from Medeek.");
    const data = await file.text();
    if (currentFile !== file) return;
    currentLumber = readWallTotals(data);
    showResults();
  } catch (error) {
    if (currentFile === file) showError(error);
  }
});

wasteInput.addEventListener("input", showResults);
get("setup-form").addEventListener("submit", (event) => event.preventDefault());

download.addEventListener("click", () => {
  if (!currentPurchases) return;
  const file = new Blob([purchaseCsv(currentPurchases)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = currentFile.name.replace(/\.csv$/i, "") + " Purchase List.csv";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
