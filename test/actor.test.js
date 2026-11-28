// Runs the whole Actor locally: charging, spending limit, restart, file links and the example rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

import { SAMPLE_ITEMS } from '../src/sample.js';

const MAIN = fileURLToPath(new URL('../src/main.js', import.meta.url));

function runActor(storage, input, env = {}) {
    const inputDir = path.join(storage, 'key_value_stores', 'default');
    fs.mkdirSync(inputDir, { recursive: true });
    fs.writeFileSync(path.join(inputDir, 'INPUT.json'), JSON.stringify(input));
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [MAIN], {
            env: { ...process.env, CRAWLEE_STORAGE_DIR: storage, CRAWLEE_PURGE_ON_START: '0', ACTOR_TEST_PAY_PER_EVENT: 'true', ACTOR_USE_CHARGING_LOG_DATASET: 'true', EXCEL_REPORT_TEST_ALLOW_PRIVATE: '1', ...env },
        });
        let log = '';
        child.stdout.on('data', (d) => { log += d; });
        child.stderr.on('data', (d) => { log += d; });
        child.on('error', reject);
        child.on('close', (code) => resolve({ code, log }));
    });
}
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'excel-run-'));
function readItems(storage, name) {
    const dir = path.join(storage, 'datasets', name);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}
const charged = (storage) => readItems(storage, 'charging_log').filter((e) => e.eventName === 'report-row').reduce((sum, e) => sum + e.chargedCount, 0);
const stored = (storage, name) => {
    const dir = path.join(storage, 'key_value_stores', 'default');
    const found = fs.readdirSync(dir).find((f) => f === name || f.startsWith(`${name}.`));
    return found ? fs.readFileSync(path.join(dir, found)) : null;
};

test('the pre-filled input is exactly the example rows in the code', () => {
    const schema = createRequire(import.meta.url)('../.actor/input_schema.json');
    assert.deepEqual(schema.properties.items.prefill, SAMPLE_ITEMS);
    assert.equal(Object.values(schema.properties).filter((p) => 'prefill' in p).length, 1, 'no other pre-fill that could break real data');
});

test('the example input makes a report, charges one per row, and a restart charges nothing more', async () => {
    const storage = temp();
    try {
        const first = await runActor(storage, { items: SAMPLE_ITEMS });
        assert.equal(first.code, 0, first.log);
        assert.equal(charged(storage), 4);
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(stored(storage, 'report.xlsx'));
        assert.deepEqual(book.worksheets.map((s) => s.name), ['Summary', 'Data']);
        assert.ok(stored(storage, 'report.csv').toString().includes('Desk lamp'));
        const second = await runActor(storage, { items: SAMPLE_ITEMS });
        assert.equal(second.code, 0, second.log);
        assert.match(second.log, /nothing is built or charged again/);
        assert.equal(charged(storage), 4);
        assert.equal(readItems(storage, 'default').length, 1);
    } finally {
        fs.rmSync(storage, { recursive: true, force: true });
    }
});

test('with a file link, the untouched example rows are not mixed in', async () => {
    const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/csv' }); res.end('city,total\nParis,3\nOslo,5\nParis,1\n'); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const storage = temp();
    try {
        const run = await runActor(storage, { items: SAMPLE_ITEMS, fileUrls: [`http://127.0.0.1:${server.address().port}/data.csv`], splitBy: 'city' });
        assert.equal(run.code, 0, run.log);
        const [row] = readItems(storage, 'default');
        assert.equal(row.rowsRead, 3);
        assert.equal(row.sheets, 'Summary, Paris, Oslo');
        assert.equal(charged(storage), 3);
    } finally {
        server.close();
        fs.rmSync(storage, { recursive: true, force: true });
    }
});

test('the spending limit cuts the report to what it covers', async () => {
    const storage = temp();
    try {
        // In local billing tests every event costs $1, so $2 covers two rows.
        const run = await runActor(storage, { items: SAMPLE_ITEMS }, { ACTOR_MAX_TOTAL_CHARGE_USD: '2' });
        assert.equal(run.code, 0, run.log);
        const [row] = readItems(storage, 'default');
        assert.equal(row.rowsInReport, 2);
        assert.equal(row.leftOutByCostLimit, 2);
        assert.equal(charged(storage), 2);
    } finally {
        fs.rmSync(storage, { recursive: true, force: true });
    }
});

test('a wrong column or a private-network link fails without charging', async () => {
    for (const [input, env, message] of [
        [{ items: SAMPLE_ITEMS, sortBy: 'nope' }, {}, /no column called "nope"/],
        [{ fileUrls: ['http://127.0.0.1:9/x.csv'] }, { EXCEL_REPORT_TEST_ALLOW_PRIVATE: '' }, /private network/],
    ]) {
        const storage = temp();
        try {
            const run = await runActor(storage, input, env);
            assert.notEqual(run.code, 0);
            assert.match(run.log, message);
            assert.equal(charged(storage), 0);
        } finally {
            fs.rmSync(storage, { recursive: true, force: true });
        }
    }
});
