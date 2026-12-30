"use strict";

const BREAKDOWN_HEADERS = [
  "CSV row", "Material", "Width × depth (in.)", "Length (ft-in)", "Length (in.)", "Cut quantity", "Lumber size",
  "Stock length (ft)", "Cuts per board", "Base boards", "Stock rule",
];

function takeoffWorkbook(originalRows, { purchases, footage, breakdown }, wasteSetting) {
  const workbook = XLSX.utils.book_new();
  const purchaseRows = purchases.map(({ size, feet, base, extra, total }) =>
    [size, feet, base, extra, total]
  );
  const boardTotals = purchaseRows.reduce(
    ([base, extra, total], row) => [base + row[2], extra + row[3], total + row[4]], [0, 0, 0]
  );
  const summaryRows = [
    ["Extra board allowance", Number(wasteSetting) / 100],
    [],
    PURCHASE_HEADERS,
    ...purchaseRows,
    ["Total", null, ...boardTotals],
    [],
    ["Footage estimate"],
    ["Measure", ...footage.map(({ size }) => size)],
  ];
  const firstMeasure = summaryRows.length;
  for (const { name, value, percent } of FOOTAGE_MEASURES) {
    summaryRows.push([name + (percent ? " (%)" : " (ft)"), ...footage.map(value)]);
  }
  summaryRows.push(["Estimated leftover includes offcuts."]);

  const summary = XLSX.utils.aoa_to_sheet(summaryRows);
  summary["!cols"] = [32, 20, 20, 20, 20].map((wch) => ({ wch }));
  summary.B1.z = "0.00%";
  FOOTAGE_MEASURES.forEach(({ percent }, row) => {
    footage.forEach((_, column) => {
      const address = XLSX.utils.encode_cell({ r: firstMeasure + row, c: column + 1 });
      summary[address].z = percent ? "0.00%" : "#,##0.00";
    });
  });
  XLSX.utils.book_append_sheet(workbook, summary, "Purchase Summary");

  const materialRows = breakdown.map(({ record, description, dimensions, feetInches, inches, quantity, size, feet, cutsPerBoard, base, rule }) =>
    [record, description, dimensions, feetInches, inches, quantity, size, feet, cutsPerBoard, base, rule]
  );
  const material = XLSX.utils.aoa_to_sheet([BREAKDOWN_HEADERS, ...materialRows]);
  material["!cols"] = [11, 22, 22, 17, 15, 15, 15, 19, 17, 15, 39].map((wch) => ({ wch }));
  material["!autofilter"] = { ref: material["!ref"] };
  XLSX.utils.book_append_sheet(workbook, material, "Material Breakdown");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(originalRows), "Original Material Report");
  return workbook;
}
