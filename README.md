# Dataset to Excel Report

[![Apify Store](https://img.shields.io/badge/Apify%20Store-Run%20Actor-FF9800?style=for-the-badge&logo=apify&logoColor=white)](https://apify.com/abzalp/dataset-to-excel-report)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)
[![Free Tier Supported](https://img.shields.io/badge/Free%20Tier-5%20USD%20Monthly-brightgreen?style=for-the-badge)](https://apify.com/abzalp/dataset-to-excel-report)

> 🚀 **[Run this Actor on Apify Store](https://apify.com/abzalp/dataset-to-excel-report)** — Instant cloud execution with zero setup, zero proxies needed, and free monthly credits.



Turn an Apify dataset, or a CSV, JSON or Excel file, into a **tidy Excel report you can send as it is**: a summary sheet, one sheet per category, readable columns, clickable links, and real numbers and dates. A CSV copy comes with it.

**What you get**

- 📊 **A summary sheet:** row counts, totals, averages, lowest and highest for each number column, and rows per group.
- 🗂️ **One sheet per value** of any column, such as shop, city or category. The 39 biggest groups get their own sheet and the rest share one.
- ✨ **Readable by default:** dark header row, frozen at the top, filter buttons, column widths that fit, and clickable links.
- 🔢 **Real numbers and dates:** number columns can be summed and sorted. Codes with leading zeros, such as postcodes, stay as text.
- 🧹 **Clean up first:** filters such as `price < 100`, duplicate removal by `url` or any columns, sorting, and picking, ordering and renaming columns.
- 🔌 **Works after any Actor:** connect it as an integration to get a report after every scraper run.

## How much does it cost?

Pay-per-event pricing: a small start fee per run (it grows with the memory you give the run), plus a fee per **row in the report**. Rows removed by filters or as duplicates are free. The **Pricing** tab shows current prices. You can set a maximum cost per run: the report is then cut to the rows it covers, and the result says how many were left out.

## Try it first

The input is pre-filled with four example rows, so you can press **Start** and open the result. When you pick a dataset or add a file link, the example rows are skipped.

## Input example

```json
{
    "fileUrls": ["https://example.com/products.csv"],
    "filters": ["price < 100"],
    "dedupeBy": ["url"],
    "sortBy": "price desc",
    "splitBy": "shop",
    "columns": ["product -> Product", "price -> Price (EUR)", "shop -> Shop", "url -> Link"],
    "reportTitle": "Weekly price report"
}
```

Column names in **Filters**, **Remove duplicates by**, **Sort by**, **One sheet per value of** and **Columns** are the names in your data, before renaming. Nested fields use `/`, for example `address/city`.

## Use it as an integration

Open your scraper → **Integrations** → **Connect Actor or Task** → pick this Actor. Check that the integration's **JSON** tab includes `"datasetId": "{{resource.defaultDatasetId}}"`. Without that line the run isn't allowed to read the results.

## Output

The files are saved in the run's **key-value store** (`report.xlsx` and `report.csv` unless you change the name). The dataset has one row with their links and the counts:

```json
{
    "status": "created",
    "excelUrl": "https://api.apify.com/v2/key-value-stores/.../records/report.xlsx",
    "rowsInReport": 248,
    "rowsRead": 300,
    "removedByFilters": 40,
    "duplicatesRemoved": 12,
    "sheets": "Summary, Shop A, Shop B"
}
```

Anyone who has a file's link may be able to download it, so share links only with people who should see the data.

## Limits

- Up to **100,000 rows** and **500 columns** per report. Extra rows are left out and counted in the result.
- Up to 10 file links of 30 MB each. Excel files: the first sheet, with column names in the first row. Formulas are read as their last shown value.
- One cell holds up to 32,767 characters, which is Excel's limit. After 60,000 links on one sheet, further links are plain text.
- In number columns, `1,299` is read as 1299 (comma = thousands, point = decimals). Numbers written another way stay as text.
- Charts and pivot tables aren't made.
- A restarted or resurrected run that had already finished its report doesn't build or charge it again.

## Privacy

Your data is processed inside your own Apify run and isn't sent to another service. The Actor runs with **limited permissions**: it can read only the dataset you pick, and the files you link.

*This Actor is independent. It isn't affiliated with or endorsed by Microsoft. Excel is a trademark of Microsoft.*

## Support

Found a bug or need a feature? Open an issue on the **Issues** tab, and include the run link.


---

## 🔗 Related Developer Tools & Ecosystem

Extend your automation workflows with our companion tools on the Apify Store:

* 📄 **[YouTube Transcript & Subtitle Extractor](https://apify.com/abzalp/youtube-transcript-extractor)** — Extract clean video transcripts in Markdown & JSON for AI and LLMs.
* 📊 **[Google Sheets Sync & Importer](https://apify.com/abzalp/google-sheets-sync)** — Automatically export and append Apify dataset rows directly to Google Sheets.
* 📑 **[Dataset to Excel Report Generator](https://apify.com/abzalp/dataset-to-excel-report)** — Convert raw scraping datasets into styled, formatted Excel (.xlsx) reports with auto-filters.
* 📸 **[Website Screenshot & PDF Capture API](https://apify.com/abzalp/website-screenshot)** — Capture full-page screenshots and PDFs with mobile/retina presets and ad-blocking.
* 🖼️ **[AI Image Upscaler & Enhancer](https://apify.com/abzalp/ai-image-upscaler)** — Upscale low-resolution photos and images to 4K Ultra HD.
* 🎥 **[Video Compressor & Audio Extractor](https://apify.com/abzalp/video-compressor-converter)** — Fast video compression, format conversion, and clean MP3 audio extraction.
