# Lumber Takeoff

Turn a Medeek material report into a shopping list for 2×4 and 2×6 lumber. The tool reads the report’s `WALL TOTALS` section and groups the boards to buy by lumber size and stock length.

This is a scrappy little tool, built mostly with ChatGPT.

## Use it on Mac or Windows

1. Export the material report from Medeek as a CSV.
2. Open [web/index.html](web/index.html) in Safari, Edge, or Chrome. Keep the entire `web` folder together. If someone has hosted it for you, open their link instead.
3. Choose the report. Leave **Extra board allowance** at zero for the base estimate, or enter a percentage to add spare boards.
4. Review the purchase list and click **Download CSV**. Open the download in Apple Numbers or another spreadsheet app.

The browser version needs no Python or account. It processes your report on your device.

## How the estimate works

- The tool uses 8-, 10-, 12-, and 16-foot stock. Regular, king, and jack studs start on the shortest board that fits. Short cuts can move to the most common stud length for that lumber size if two or more fit. Headers use that common length when possible. Ties favor shorter stock, and sizes without studs default to 8 feet.
- Plates always use 16-foot stock. Plate and cripple stud counts are based on total footage. The estimate packs identical cuts within a report row, with no offcut sharing between rows or allowance for saw blade width.
- **Base over required** shows the estimated leftover as a percentage of the required footage. **Final over required** also includes extra boards you choose to buy. The extra board allowance rounds up separately for each lumber size and stock length.

## Hosting and detailed reports

The `web` folder is a static site. Publish its contents on a static host, or copy them to `docs/` and select `main` and `/docs` under **Settings → Pages** on GitHub. Keep job reports out of the published folder.

For XLSX input or a detailed workbook with the original report and row-by-row calculations, use the Python command-line version with Python 3.10 or later.

```sh
python -m pip install -r requirements.txt
python main.py "path/to/material-report.csv" --waste 2
```

The workbook is saved in `output/`. Export native Numbers files to CSV for use in the browser.
