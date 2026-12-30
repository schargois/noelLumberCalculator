"use strict";

const get = (id) => document.getElementById(id);
const reportInput = get("report");
const wasteInput = get("waste");
const download = get("download");
const downloadXlsx = get("download-xlsx");
const resultStatus = get("status");
const errorMessage = get("error");
const lengthFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const inchesFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 12 });
const integerFormat = new Intl.NumberFormat();
const percentFormat = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 });

let currentFile = null;
let currentLumber = null;
let currentRows = null;
let currentResult = null;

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
  get("breakdown-result").hidden = true;
  download.disabled = true;
  downloadXlsx.disabled = true;
  currentResult = null;
}

function downloadFilename(title, extension) {
  const reportName = currentFile.name.replace(/\.csv$/i, "").trim();
  return title + (reportName ? " - " + reportName : "") + "." + extension;
}

function showResults() {
  clearResults();
  if (!currentLumber) return;
  try {
    const result = calculate(currentLumber, wasteInput.value);
    const { purchases, footage, breakdown } = result;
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
    get("footage").replaceChildren(...FOOTAGE_MEASURES.map(({ name, value, percent }) =>
      tableRow(name, footage.map((row) => percent ? percentFormat.format(value(row)) : feet(value(row))))
    ));
    get("breakdown").replaceChildren(...breakdown.map((row) => tableRow(row.record, [
      row.description, row.dimensions, row.feetInches, inchesFormat.format(row.inches),
      row.quantity === null ? "" : integerFormat.format(row.quantity),
      row.size, row.feet + " ft",
      row.cutsPerBoard === null ? "" : integerFormat.format(row.cutsPerBoard),
      integerFormat.format(row.base), row.rule,
    ])));
    resultStatus.textContent = currentFile.name;
    get("purchase-result").hidden = false;
    get("footage-result").hidden = false;
    get("breakdown-result").hidden = false;
    download.disabled = false;
    downloadXlsx.disabled = false;
    currentResult = result;
  } catch (error) {
    showError(error);
  }
}

reportInput.addEventListener("change", async () => {
  const file = reportInput.files[0];
  if (!file) return;
  currentFile = file;
  currentLumber = null;
  currentRows = null;
  clearResults();
  resultStatus.textContent = "Reading " + file.name + "…";
  try {
    if (!/\.csv$/i.test(file.name)) throw new Error("Choose a CSV export from Medeek.");
    const data = await file.text();
    if (currentFile !== file) return;
    currentRows = readCsv(data);
    currentLumber = readWallTotals(currentRows);
    showResults();
  } catch (error) {
    if (currentFile === file) showError(error);
  }
});

wasteInput.addEventListener("input", showResults);
get("setup-form").addEventListener("submit", (event) => event.preventDefault());

download.addEventListener("click", () => {
  if (!currentResult) return;
  const file = new Blob([purchaseCsv(currentResult.purchases)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadFilename("Lumber Purchase List", "csv");
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

downloadXlsx.addEventListener("click", () => {
  if (!currentResult) return;
  try {
    if (typeof XLSX === "undefined") throw new Error("The XLSX exporter could not load. Check that the whole web folder is present.");
    const workbook = takeoffWorkbook(currentRows, currentResult, wasteInput.value);
    XLSX.writeFile(workbook, downloadFilename("Lumber Takeoff", "xlsx"), { compression: true });
    errorMessage.hidden = true;
  } catch (error) {
    showError(error);
  }
});
