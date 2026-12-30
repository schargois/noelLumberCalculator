"""Generate a dimensional-lumber purchase estimate from a Medeek report."""

import argparse
import csv
import re
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation, ROUND_CEILING
from pathlib import Path
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.utils.exceptions import InvalidFileException


STOCK = (96, 120, 144, 192)
NOMINAL = {(Decimal("1.5"), Decimal("3.5")): "2x4",
           (Decimal("1.5"), Decimal("5.5")): "2x6"}
STUD = re.compile(r"(?:REGULAR |KING |JACK )?STUDS?")
HEADER = re.compile(r"HEADERS?")
PLATE = re.compile(r"(?:TOP|BTM|BOTTOM) (?:PLTS?|PLATES?)")
CRIPPLE = re.compile(r"CRIPPLE STUDS?")
CATALOGUE_ID = re.compile(r"[0-9]+(?:\.[0-9]+)?")
REQUIRED = ("DESCRIPTION", "WIDTH (IN.)", "DEPTH (IN.)", "LENGTH (IN.)", "MATERIAL")
REPORT_TITLE = "Original Material Report"
SUMMARY_TITLE = "Purchase Summary"
CALC_HEADERS = ("Nominal Lumber", "Assigned Stock Length (ft)", "Cuts Per Board",
                "Boards Required")


def label(value):
    return " ".join(str(value).upper().split()) if value is not None else ""


def decimal_value(value, name):
    try:
        number = Decimal(str(value).strip())
    except InvalidOperation:
        raise ValueError(f"{name} must be numeric (found {value!r}).") from None
    if not number.is_finite():
        raise ValueError(f"{name} must be finite (found {value!r}).")
    return number


def positive_number(value, name):
    number = decimal_value(value, name)
    if number <= 0:
        raise ValueError(f"{name} must be greater than zero.")
    return number


def open_report(path):
    if path.suffix.lower() == ".csv":
        workbook = Workbook()
        report = workbook.active
        with path.open(encoding="utf-8-sig", newline="") as source:
            for row_number, row in enumerate(csv.reader(source, strict=True), start=1):
                report.append(row)
                for column in range(1, len(row) + 1):
                    # Keep CSV fields as text, including strings that resemble formulas.
                    report.cell(row_number, column).data_type = "s"
        return workbook, report

    if path.suffix.lower() != ".xlsx":
        raise ValueError("Use a CSV or XLSX report. Export XLS or Numbers files to either format.")

    workbook = load_workbook(path, data_only=True)
    reports = [
        sheet for sheet in workbook.worksheets
        if any(label(row[0]) == "WALL TOTALS" for row in sheet.iter_rows(
            min_col=1, max_col=1, values_only=True
        ))
    ]
    if len(reports) != 1:
        raise ValueError(f"Expected one worksheet with WALL TOTALS, found {len(reports)}.")
    return workbook, reports[0]


def header_columns(row):
    columns = {}
    for index, value in enumerate(row):
        name = label(value)
        if name in REQUIRED or name == "QUANTITY":
            if name in columns:
                raise ValueError(f"Duplicate {name} column in the CSI header.")
            columns[name] = index
    missing = [name for name in REQUIRED if name not in columns]
    if missing:
        raise ValueError(f"CSI header is missing {', '.join(missing)}.")
    return columns


def read_lumber(row_number, row, columns):
    description = label(row[columns["DESCRIPTION"]])
    material = label(row[columns["MATERIAL"]])
    if STUD.fullmatch(description):
        kind = "stud"
    elif HEADER.fullmatch(description):
        kind = "header"
    elif PLATE.fullmatch(description):
        kind = "plate"
    elif CRIPPLE.fullmatch(description):
        kind = "cripple"
    elif not material or "LUMBER" in material or material == "WOOD":
        raise ValueError(f"Unrecognized lumber entry {description!r} (material {material!r}).")
    else:
        return None

    width = positive_number(row[columns["WIDTH (IN.)"]], "Width (in.)")
    depth = positive_number(row[columns["DEPTH (IN.)"]], "Depth (in.)")
    nominal = NOMINAL.get(tuple(sorted((width, depth))))
    if nominal is None:
        raise ValueError(f"Unsupported lumber dimensions {width} x {depth} inches for {description}.")
    length = positive_number(row[columns["LENGTH (IN.)"]], "Length (in.)")

    quantity = None
    if "QUANTITY" in columns:
        quantity_value = row[columns["QUANTITY"]]
        if label(quantity_value):
            number = positive_number(quantity_value, "Quantity")
            if number != number.to_integral_value():
                raise ValueError("Quantity must be a whole number.")
            quantity = int(number)
    if quantity is None and kind in ("stud", "header"):
        raise ValueError(f"{description} requires a quantity for its individual cut length.")
    if quantity is not None and length > STOCK[-1]:
        raise ValueError(f"{description} cut of {length} inches exceeds 16-foot stock.")
    return row_number, nominal, kind, length, quantity


def wall_totals(report):
    headers = []
    lumber = []
    columns = {}
    in_totals = False
    for row_number, row in enumerate(report.values, start=1):
        first = label(row[0])
        if not in_totals:
            in_totals = first == "WALL TOTALS"
            continue
        if not any(label(value) for value in row):
            continue
        try:
            if first == "CSI":
                columns = header_columns(row)
                headers.append(row_number)
            elif first == "WALL NAME" or first.endswith(" TOTALS"):
                break
            elif CATALOGUE_ID.fullmatch(first):
                if not columns:
                    raise ValueError("Expected a CSI header before the first material row.")
                entry = read_lumber(row_number, row, columns)
                if entry is not None:
                    lumber.append(entry)
            elif not first or any(label(row[columns[name]]) for name in (
                "WIDTH (IN.)", "DEPTH (IN.)", "LENGTH (IN.)", "MATERIAL"
            ) if name in columns):
                raise ValueError(f"Invalid CSI catalogue ID {row[0]!r}.")
            else:
                break
        except ValueError as error:
            raise ValueError(f"Row {row_number}: {error}") from None
    if not in_totals:
        raise ValueError("Could not find WALL TOTALS in the first column.")
    if not headers:
        raise ValueError("Could not find a CSI header in WALL TOTALS.")
    if not lumber:
        raise ValueError("WALL TOTALS contains no supported lumber entries.")
    return headers, lumber


def smallest_stock(length):
    return next(stock for stock in STOCK if stock >= length)


def total_length_inches(length, quantity):
    return length if quantity is None else length * quantity


def calculate(lumber):
    stud_counts = defaultdict(Counter)
    for _, nominal, kind, length, quantity in lumber:
        if kind == "stud":
            stud_counts[nominal][smallest_stock(length)] += quantity
    common_stock = {
        nominal: min(counts, key=lambda stock: (-counts[stock], stock))
        for nominal, counts in stud_counts.items()
    }

    results = {}
    totals = Counter()
    for row_number, nominal, kind, length, quantity in lumber:
        common = common_stock.get(nominal, STOCK[0])
        cuts_per_board = None
        if kind in ("plate", "cripple"):
            stock = STOCK[-1] if kind == "plate" else common
            total_length = total_length_inches(length, quantity)
            full_boards, remainder = divmod(total_length, stock)
            boards = int(full_boards) + bool(remainder)
        else:
            smallest = smallest_stock(length)
            stock = smallest
            if kind == "header" and length <= common:
                stock = common
            elif kind == "stud" and common > smallest and common // length >= 2:
                stock = common
            cuts_per_board = int(stock // length)
            boards = (quantity + cuts_per_board - 1) // cuts_per_board
        results[row_number] = (nominal, stock // 12, cuts_per_board, boards)
        totals[nominal, stock // 12] += boards
    return results, totals


def format_header(cells):
    for cell in cells:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="234638")
        cell.alignment = Alignment(horizontal="left")


def write_footage_summary(summary, lumber, purchases):
    required = Counter()
    base_stock = Counter()
    extra_stock = Counter()
    for _, nominal, _, length, quantity in lumber:
        required[nominal] += total_length_inches(length, quantity)
    for nominal, feet, base, extra, _ in purchases:
        base_stock[nominal] += feet * 12 * base
        extra_stock[nominal] += feet * 12 * extra

    sizes = sorted(required)
    footage = [(required[size], base_stock[size], extra_stock[size]) for size in sizes]
    footage.append((sum(required.values()), sum(base_stock.values()), sum(extra_stock.values())))
    summary.append(())
    summary.append(("Footage Estimate",))
    summary.append(("Measure", *sizes, "All Sizes"))
    format_header(summary[summary.max_row])
    measures = (
        ("Required footage (ft)", "#,##0.00"),
        ("Base stock purchased (ft)", "#,##0.00"),
        ("Estimated base leftover (ft)", "#,##0.00"),
        ("Base over required (%)", "0.00%"),
        ("Extra stock purchased (ft)", "#,##0.00"),
        ("Final stock purchased (ft)", "#,##0.00"),
        ("Final over required (ft)", "#,##0.00"),
        ("Final over required (%)", "0.00%"),
    )
    values_by_size = []
    for needed, base, extra in footage:
        base_leftover = base - needed
        final_leftover = base_leftover + extra
        values_by_size.append((
            needed / 12, Decimal(base) / 12, base_leftover / 12, base_leftover / needed,
            Decimal(extra) / 12, Decimal(base + extra) / 12, final_leftover / 12,
            final_leftover / needed,
        ))
    for (name, number_format), values in zip(measures, zip(*values_by_size)):
        summary.append((name, *values))
        for cell in summary[summary.max_row][1:len(footage) + 1]:
            cell.number_format = number_format
    summary.append(("Estimated leftover includes offcuts.",))


def write_results(workbook, report, headers, lumber, results, totals, waste_percent):
    reserved_titles = {REPORT_TITLE.casefold(), SUMMARY_TITLE.casefold()}
    if any(sheet is not report and sheet.title.casefold() in reserved_titles
           for sheet in workbook):
        raise ValueError("Another worksheet already uses a reserved output sheet name.")
    if report.title != REPORT_TITLE:
        # openpyxl treats a case-only rename as a duplicate.
        if report.title.casefold() == REPORT_TITLE.casefold():
            report.title += "_"
        report.title = REPORT_TITLE
    workbook.move_sheet(report, offset=-workbook.index(report))

    first_column = report.max_column + 1
    for row_number, values in results.items():
        for column, value in enumerate(values, start=first_column):
            if value is not None:
                report.cell(row_number, column, value)
    for row_number in headers:
        cells = [report.cell(row_number, col, value)
                 for col, value in enumerate(CALC_HEADERS, start=first_column)]
        format_header(cells)
    for column, width in enumerate((19, 30, 17, 19), start=first_column):
        report.column_dimensions[get_column_letter(column)].width = width

    summary = workbook.create_sheet(SUMMARY_TITLE, index=1)
    summary.append(("Waste allowance (%)", waste_percent))
    purchases = []
    for (nominal, feet), base in sorted(totals.items()):
        waste = int((base * waste_percent / 100).to_integral_value(rounding=ROUND_CEILING))
        purchases.append((nominal, feet, base, waste, base + waste))

    summary.append(())
    summary.append(("Base Material Quantities",))
    summary.append(("Lumber Type", "Stock Length (ft)", "Quantity Without Waste"))
    format_header(summary[summary.max_row])
    for nominal, feet, base, _, _ in purchases:
        summary.append((nominal, feet, base))

    summary.append(())
    summary.append(("Additional Waste Allowance",))
    summary.append(("Lumber Type", "Stock Length (ft)", "Additional Waste Boards"))
    format_header(summary[summary.max_row])
    for nominal, feet, _, waste, _ in purchases:
        summary.append((nominal, feet, waste))

    summary.append(())
    summary.append(("Final Purchase List",))
    summary.append(("Lumber Type", "Stock Length (ft)", "Quantity Without Waste",
                    "Additional Waste Boards", "Quantity Including Waste"))
    format_header(summary[summary.max_row])
    for purchase in purchases:
        summary.append(purchase)
    write_footage_summary(summary, lumber, purchases)
    for column, width in zip("ABCDE", (36, 20, 27, 27, 27)):
        summary.column_dimensions[column].width = width
    workbook.active = 0


def save_output(workbook, source):
    directory = Path("output")
    directory.mkdir(exist_ok=True)
    stem = f"{source.stem} Lumber Takeoff"
    destination = directory / f"{stem}.xlsx"
    version = 2
    while True:
        try:
            output = destination.open("xb")
            break
        except FileExistsError:
            destination = directory / f"{stem} ({version}).xlsx"
            version += 1
    try:
        with output:
            workbook.save(output)
    except Exception:
        destination.unlink(missing_ok=True)
        raise
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, help="Medeek material report in CSV or XLSX format")
    parser.add_argument("--waste", default="0", metavar="PERCENT",
                        help="additional waste percentage (default: 0)")
    args = parser.parse_args()
    try:
        waste = decimal_value(args.waste, "Waste percentage")
        if waste < 0:
            raise ValueError("Waste percentage must be zero or greater.")
        workbook, report = open_report(args.report)
        headers, lumber = wall_totals(report)
        results, totals = calculate(lumber)
        write_results(workbook, report, headers, lumber, results, totals, waste)
        destination = save_output(workbook, args.report)
    except (ValueError, OSError, csv.Error, BadZipFile, InvalidFileException, ParseError) as error:
        parser.exit(1, f"Error: {error}\n")
    print(f"Saved {destination}")


if __name__ == "__main__":
    main()
