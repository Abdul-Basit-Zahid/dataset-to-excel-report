# Publishing notes: Dataset to Excel Report

Status: **PUBLISHED 28 Nov 2026** (build 0.1.2). https://apify.com/abzalp/dataset-to-excel-report . Checked through the API and the public page: $0.50 per 1,000 report rows, start $0.00005, minimum run limit $0.01. It's public now, so follow the apify-maintain skill before any change.

## Tests
- 17 local tests. A 100,000-row report (41 sheets) took 7.6 s and 330 MB on this PC and opened in Microsoft Excel.
- Apify, 1 GB: example input 3 s ($0.0005); reads another run's dataset under limited permissions; 20,000 rows on 13 sheets 3 s, peak 95 MB ($0.0006). No dataset schema problems. Billing and restart were tested locally only (no price yet).
- Default memory saved as 1 GB; API example input replaced.

## Saved price (28 Nov, pay per event, platform usage included)
| Event | Title | Price |
|---|---|---|
| `report-row` (primary) | Report row | $0.0005 per row |
| `apify-actor-start` | Actor Start | $0.00005 |

Minimum run limit $0.01. The automatic Result charge is removed. Rivals seen 28 Nov: saliga/dataset-merge-dedupe $0.0005, humble-echidna/dataset-transform $0.001, nerolabs $0.002 per row. A run with only a row or two loses a little.

## Priced tests on Apify (28 Nov, build 0.1.1)
- 30 rows: charged 30 rows. Resurrecting the finished run built nothing again: still 30 rows and 1 result (Apify added a second start fee).
- 50 rows with a $0.01 limit: 19 rows charged and written, 31 left out.
- An attempt to stop a run before it finished didn't take effect (it ends in about 3 s), so stopping mid-run wasn't tested on Apify.

## Security fix, build 0.1.2 (28 Nov)
Disguised private addresses (`http://[::ffff:127.0.0.1]/`) got through the old check. Now uses the Upscaler's check. 22 local tests pass. On Apify: example 3 s, a disguised link refused with no rows charged. Redirects and changing names were tested locally only.

## Honest note
The leading rivals already filter, dedupe, merge and save Excel files. This one's difference is the formatted, multi-sheet report. Demand for that is untested.

## After publishing
Check Issues, runs and the daily test (apify-maintain skill). Categories are assigned by Apify.


## 30 November 2026: listing text correction

- Listing text corrected: removed claims about custom styles and date formatting. The tool itself is unchanged. Removed the badge header and the link to the switched-off YouTube Transcript tool.
