# Changelog

## 1 Dec 2026

- Added a description of the files a run saves, so they are labelled on Apify. The way the tool works is unchanged.

## Listing correction (30 November 2026)

- Listing text corrected: removed claims about custom styles and date formatting. The tool itself is unchanged.

## Security fix (28 November 2026)

- Links that point to private or local network addresses are now refused however the address is written, on the first link and after redirects. The address is checked again at the moment of connecting.

## 0.1 (first version)

- Formatted Excel report with a summary sheet, optional sheet per group, real numbers and dates, and clickable links, plus a CSV copy.
- Reads Apify datasets, CSV, TSV, JSON, JSON Lines and XLSX links, or pasted rows.
- Filters, duplicate removal, sorting, and picking and renaming columns.
- Charges per row in the report, respecting the run's maximum cost. A restarted finished run isn't charged again.
- Cell text is never written as a formula.
