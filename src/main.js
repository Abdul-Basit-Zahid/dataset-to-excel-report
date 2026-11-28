import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { Actor, log } from 'apify';

import { flattenItem } from './data.js';
import { explainAccess, withoutEmpty } from './dataset.js';
import { requestWithRetry } from './http.js';
import { SAMPLE_ITEMS } from './sample.js';
import { shapeRows } from './shape.js';
import { parseFile } from './sources.js';
import { toCsv, writeWorkbook } from './workbook.js';

const EVENT = 'report-row';
const STATE_KEY = 'REPORT_STATE';
const MAX_ROWS = 100_000;
const MAX_COLUMNS = 500;
const MAX_FILES = 10;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

await Actor.init();

try {
    // Apify can restart a run, and a user can resurrect one: a finished report is never built or charged again.
    const earlier = await Actor.getValue(STATE_KEY);
    if (earlier?.done) {
        if (!earlier.done.reported) await report(earlier.done);
        log.info('This run had already made its report before it restarted, so nothing is built or charged again.');
        await Actor.exit(earlier.done.message);
    }

    const input = (await Actor.getInput()) || {};
    const {
        datasetId: datasetIdInput,
        payload,
        fileUrls = [],
        items: inlineItems,
        columns = [],
        filters = [],
        removeDuplicates = false,
        dedupeBy = [],
        sortBy,
        splitBy,
        includeSummary = true,
        alsoCsv = true,
        reportTitle = 'Data report',
        fileName = 'report',
        maxRows = 0,
    } = input;
    const localTest = !Actor.isAtHome() && process.env.EXCEL_REPORT_TEST_ALLOW_PRIVATE === '1';
    const rowCap = maxRows > 0 ? Math.min(maxRows, MAX_ROWS) : MAX_ROWS;

    // ---- Collect rows from every source ----------------------------------------
    const raw = [];
    let leftOut = 0;
    const take = (list) => {
        for (const item of list) {
            if (raw.length < rowCap) raw.push(flattenItem(item));
            else leftOut++;
        }
    };

    const datasetId = datasetIdInput || payload?.resource?.defaultDatasetId;
    const links = fileUrls.map((u) => String(typeof u === 'string' ? u : u?.url || '').trim()).filter(Boolean);
    // The form is pre-filled with example rows; they must never end up mixed into real data.
    const untouchedExample = JSON.stringify(inlineItems) === JSON.stringify(SAMPLE_ITEMS);
    if (untouchedExample && (datasetId || links.length)) log.info('The example rows are skipped because you added your own data.');
    else if (Array.isArray(inlineItems) && inlineItems.length) take(inlineItems);

    if (datasetId) {
        const dataset = await Actor.openDataset(datasetId);
        const PAGE = 5000;
        for (let offset = 0; ; offset += PAGE) {
            const { items } = await dataset.getData({ offset, limit: PAGE, clean: false });
            take(items);
            if (items.length < PAGE || raw.length >= rowCap) break;
        }
    }

    if (links.length > MAX_FILES) throw new Error(`Add at most ${MAX_FILES} file links per run.`);
    for (const url of links) {
        const res = await requestWithRetry(url, { allowPrivate: localTest, maxBytes: MAX_FILE_BYTES, timeoutMs: 90_000 });
        if (!res.ok) throw new Error(`Couldn't download ${url} (HTTP ${res.status}).`);
        take(await parseFile(res.body, { url, contentType: res.headers['content-type'] }));
    }

    if (!raw.length) throw new Error('There is no data to put in the report. Pick a dataset, add a file link, or paste rows into "Rows".');
    if (leftOut) log.warning(`The report is limited to ${rowCap.toLocaleString('en-US')} rows; at least ${leftOut.toLocaleString('en-US')} more were left out.`);

    // ---- Clean ------------------------------------------------------------------
    const shaped = shapeRows(raw, { filters, dedupeBy, removeDuplicates, sortBy, columns });
    if (shaped.columns.length > MAX_COLUMNS) throw new Error(`The data has ${shaped.columns.length} columns. Pick up to ${MAX_COLUMNS} in "Columns".`);
    const split = String(splitBy || '').trim();
    if (split && shaped.rows.length && !shaped.rows.some((r) => split in r)) {
        throw new Error(`"One sheet per value of": there is no column called "${split}".`);
    }
    log.info(`${raw.length} row(s) read, ${shaped.filteredOut} filtered out, ${shaped.duplicates} duplicate(s) removed, ${shaped.rows.length} left.`);

    // ---- Spending limit ----------------------------------------------------------
    let rows = shaped.rows;
    let overBudget = 0;
    const charging = Actor.getChargingManager();
    if (charging.getPricingInfo().isPayPerEvent) {
        const allowed = charging.calculateMaxEventChargeCountWithinLimit(EVENT);
        if (Number.isFinite(allowed) && allowed < rows.length) {
            overBudget = rows.length - Math.max(0, allowed);
            rows = rows.slice(0, Math.max(0, allowed));
            if (!rows.length) throw new Error('Your maximum cost for this run is too low for even one row. Raise it and run again.');
            log.warning(`Your maximum cost covers ${rows.length} row(s); ${overBudget} are left out of the report.`);
        }
    }

    // ---- Build the files -----------------------------------------------------------
    const safeName = String(fileName).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'report';
    const notes = [
        ['Rows in this report', rows.length],
        ['Rows read', raw.length],
        ['Removed by filters', shaped.filteredOut],
        ['Duplicates removed', shaped.duplicates],
        ['Made on (UTC)', new Date().toISOString().slice(0, 16).replace('T', ' ')],
    ];
    if (leftOut) notes.push(['Left out: row limit', leftOut]);
    if (overBudget) notes.push(['Left out: maximum cost', overBudget]);

    const store = await Actor.openKeyValueStore();
    const dir = await mkdtemp(path.join(os.tmpdir(), 'report-'));
    let sheets;
    try {
        const file = path.join(dir, 'report.xlsx');
        ({ sheets } = await writeWorkbook(file, { rows, columns: shaped.columns, title: reportTitle, splitBy: split || null, includeSummary, notes }));
        await store.setValue(`${safeName}.xlsx`, await readFile(file), { contentType: XLSX_TYPE });
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
    if (alsoCsv) await store.setValue(`${safeName}.csv`, toCsv(shaped.columns, rows), { contentType: 'text/csv; charset=utf-8' });

    const result = {
        status: 'created',
        excelUrl: store.getPublicUrl(`${safeName}.xlsx`),
        csvUrl: alsoCsv ? store.getPublicUrl(`${safeName}.csv`) : undefined,
        rowsInReport: rows.length,
        rowsRead: raw.length,
        removedByFilters: shaped.filteredOut,
        duplicatesRemoved: shaped.duplicates,
        leftOutByRowLimit: leftOut,
        leftOutByCostLimit: overBudget,
        columns: shaped.columns.length,
        sheets: sheets.join(', '),
    };

    // ---- Charge, then remember, so a restart can't charge the same report twice --------
    if (rows.length) await Actor.charge({ eventName: EVENT, count: rows.length });
    const done = { result, message: `Done: ${rows.length} row(s) on ${sheets.length} sheet(s).`, reported: false };
    await Actor.setValue(STATE_KEY, { done });
    await report(done);
    log.info(done.message);
    await Actor.exit(done.message);
} catch (caught) {
    const err = explainAccess(caught);
    log.error(err.message);
    await Actor.fail(err.message);
}

async function report(done) {
    await Actor.pushData(withoutEmpty(done.result));
    await Actor.setValue('OUTPUT', done.result);
    await Actor.setValue(STATE_KEY, { done: { ...done, reported: true } });
}
