# Lumber Takeoff Calculator

Requires Python 3.10 or later. Install the sole direct dependency with
`python -m pip install -r requirements.txt`. If your system uses `python3`,
substitute it for `python` in these commands.

```sh
python main.py "data/Howey Lower Level Material.csv"
python main.py "data/Howey Lower Level Material.csv" --waste 15
```

The program reads UTF-8 CSV (including files with a BOM) and XLSX exports.
Export legacy XLS or Apple Numbers files to CSV or XLSX first. An XLSX
input must have exactly one worksheet with a `WALL TOTALS` section.
The output preserves the report's rows and columns and uses saved cell
values for XLSX input. Save formula results in your spreadsheet app before
using an XLSX with formulas.

The program creates an XLSX in `output/` under the current directory.
Repeated runs get numbered filenames. The first sheet shows the original
report with the calculated columns. The second sheet shows base quantities,
additional waste, and the final purchase list.

## Estimating rules

- The program uses the numeric `Length (in.)` column in `WALL TOTALS`. It
  ignores blank spacer rows, remaps columns at each `CSI` header, and stops
  at the next section heading.
- For each lumber size, the common stock length is the one assigned to
  the highest number of regular, king, and jack stud cuts before packing.
  Ties go to the shorter stock length. If a size has no qualifying studs,
  its common stock defaults to 8 feet.
- Stud cuts move to longer common stock only if at least two identical
  cuts fit. Each cut row is calculated independently, with no saw-kerf
  allowance or reuse of offcuts between rows.
- Plates and cripple studs are estimated by linear footage. A blank
  quantity means the reported length is already the total. If quantity is
  supplied, the program multiplies it by the reported length.
- Waste defaults to 0%. The program rounds the additional boards up for
  each lumber-size and stock-length combination after tallying the base
  quantities. Run the program again to change the waste percentage.
