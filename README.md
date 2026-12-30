# Lumber Takeoff

Turn a Medeek material report into a shopping list for 2×4 and 2×6 lumber. The tool reads the report’s `WALL TOTALS` section and groups the boards to buy by lumber size and stock length.

This is a scrappy little tool, built mostly with ChatGPT.

## Use it on Mac or Windows

1. Export the material report from Medeek as a CSV.
2. Open [web/index.html](web/index.html) in Safari, Edge, or Chrome. Keep the entire `web` folder together. If someone has hosted it for you, open their link instead.
3. Choose the report. Leave **Extra board allowance** at zero for the base estimate, or enter a percentage to add spare boards.
4. Review the purchase list. The **Material breakdown** shows which report rows contributed to each board count.
5. Choose **Download XLSX** for the purchase summary, row-by-row breakdown, and original report. Choose **Download CSV** for just the shopping list. Both open in Apple Numbers.

The browser version needs no Python or account. It processes your report on your device.

## How the estimate works

- The tool uses 8-, 10-, 12-, and 16-foot stock. Regular, king, and jack studs start on the shortest board that fits. Short cuts can move to the most common stud length for that lumber size if two or more fit. Headers use that common length when possible. Ties favor shorter stock, and sizes without studs default to 8 feet.
- Plates always use 16-foot stock. Plate and cripple stud counts are based on total footage. The estimate packs identical cuts within a report row, with no offcut sharing between rows or allowance for saw blade width.
- **Base over required** shows the estimated leftover as a percentage of the required footage. **Final over required** also includes extra boards you choose to buy. The extra board allowance rounds up separately for each lumber size and stock length.

## Hosting and detailed reports

The `web` folder is a static site. To enable deployment for this repository, select **GitHub Actions** under **Settings → Pages**. The included workflow publishes only `web/`. Keep job reports out of that folder.

For XLSX input, use the Python command-line version with Python 3.10 or later.

```sh
python -m pip install -r requirements.txt
python main.py "path/to/material-report.csv" --waste 2
```

The workbook is saved in `output/`. Export native Numbers files to CSV for use in the browser.

The browser bundles [SheetJS Community Edition](https://docs.sheetjs.com/docs/getting-started/installation/standalone/) for offline XLSX export. Its license is in [web/vendor/LICENSE](web/vendor/LICENSE).
