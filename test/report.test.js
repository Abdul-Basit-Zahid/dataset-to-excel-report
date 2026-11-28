import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

import { parseColumns, shapeRows } from '../src/shape.js';
import { parseDelimited, parseFile } from '../src/sources.js';
import { MAX_GROUP_SHEETS, groupRows, numericColumns, sheetName, toCellValue, toCsv, writeWorkbook } from '../src/workbook.js';

const rows = [
    { name: 'Lamp', shop: 'A', price: '18.50', added: '2026-11-02', url: 'https://example.com/1', zip: '04210' },
    { name: 'Chair', shop: 'B', price: '1,099', added: '2026-11-05T10:30:00Z', url: 'https://example.com/2', zip: '10001' },
    { name: 'Lamp', shop: 'A', price: '18.50', added: '2026-11-02', url: 'https://example.com/1', zip: '04210' },
    { name: '=HYPERLINK("http://bad")', shop: 'A', price: '', added: '2026-02-31', url: '', zip: '' },
];

async function build(options) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-'));
    const file = path.join(dir, 'r.xlsx');
    const info = await writeWorkbook(file, options);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    const buffer = fs.readFileSync(file);
    fs.rmSync(dir, { recursive: true, force: true });
    return { book, info, buffer };
}
const cols = (...names) => names.map((n) => ({ from: n, to: n }));

test('CSV with quotes, line breaks inside cells and semicolons is read correctly', async () => {
    assert.deepEqual(parseDelimited('a,b\r\n"x, y","say ""hi""\nbye"\r\n', ','), [['a', 'b'], ['x, y', 'say "hi"\nbye']]);
    assert.deepEqual(await parseFile(Buffer.from('﻿name;price\nLamp;1,5\n'), { url: 'https://x/a.csv' }), [{ name: 'Lamp', price: '1,5' }]);
    assert.deepEqual(await parseFile(Buffer.from('a,a,\n1,2,3\n'), {}), [{ a: '1', 'a (2)': '2', 'column 3': '3' }]);
});

test('JSON, JSON Lines and wrapped lists are read; web pages are refused', async () => {
    assert.deepEqual(await parseFile(Buffer.from('[{"a":1}]'), {}), [{ a: 1 }]);
    assert.deepEqual(await parseFile(Buffer.from('{"a":1}\n{"a":2}\n'), { url: 'https://x/a.jsonl' }), [{ a: 1 }, { a: 2 }]);
    assert.deepEqual(await parseFile(Buffer.from('{"data":[{"a":3}]}'), {}), [{ a: 3 }]);
    await assert.rejects(parseFile(Buffer.from('<!doctype html><p>'), {}), /web page/);
});

test('filters, duplicates, sorting and renaming', () => {
    const r = shapeRows(rows, { filters: ['shop = A'], dedupeBy: ['url'], sortBy: 'name desc', columns: ['name -> Product', 'price'] });
    assert.equal(r.filteredOut, 1);
    assert.equal(r.duplicates, 1);
    assert.deepEqual(r.columns, [{ from: 'name', to: 'Product' }, { from: 'price', to: 'price' }]);
    assert.deepEqual(r.rows.map((x) => x.name), ['Lamp', '=HYPERLINK("http://bad")']);
    assert.equal(shapeRows(rows, { removeDuplicates: true }).rows.length, 3);
    assert.deepEqual(shapeRows(rows, { sortBy: 'price' }).rows.map((x) => x.price), ['18.50', '18.50', '1,099', ''], 'numbers sort as numbers, blanks last');
});

test('a wrong column name gives a clear error', () => {
    assert.throws(() => shapeRows(rows, { sortBy: 'prise' }), /no column called "prise"/);
    assert.throws(() => shapeRows(rows, { dedupeBy: ['nope'] }), /no column called "nope"/);
    assert.throws(() => parseColumns(['a -> x', 'b -> x']), /both be called "x"/);
});

test('number columns are found, but codes with leading zeros stay text', () => {
    assert.deepEqual(numericColumns(rows, cols('name', 'price', 'zip', 'added')).map((c) => c.from), ['price']);
    assert.deepEqual(numericColumns([{ id: 1, total: 2 }], cols('id', 'total')).map((c) => c.from), ['total']);
});

test('cells keep real dates and never become formulas', () => {
    assert.ok(toCellValue('2026-11-02') instanceof Date);
    assert.equal(toCellValue('2026-02-31'), '2026-02-31', 'an impossible date stays as written');
    assert.equal(toCellValue('=1+1'), '=1+1');
    assert.equal(toCellValue('a\u0000b'), 'ab');
    assert.equal(toCellValue('x'.repeat(40_000)).length, 32_767);
});

test('sheet names are always legal and unique', () => {
    const used = new Set();
    assert.equal(sheetName('Paris / [EU]: *?', used), 'Paris EU');
    assert.equal(sheetName('paris eu', used), 'paris eu (2)');
    assert.equal(sheetName('x'.repeat(50), used).length, 31);
    assert.equal(sheetName('', used), '(blank)');
    assert.notEqual(sheetName('History', used), 'History');
});

test('many groups: the biggest get sheets and the rest share one', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ g: `group ${i}` }));
    const grouped = groupRows(many, 'g');
    assert.equal(grouped.groups.length, MAX_GROUP_SHEETS - 1);
    assert.equal(grouped.other.rows.length, 60 - (MAX_GROUP_SHEETS - 1));
});

test('the workbook has a summary, one sheet per group, real numbers, dates and links', async () => {
    const shaped = shapeRows(rows, { removeDuplicates: true });
    const { book, info } = await build({ rows: shaped.rows, columns: cols('name', 'shop', 'price', 'added', 'url', 'zip'), title: 'My report', splitBy: 'shop', notes: [['Rows in this report', 3]] });
    assert.deepEqual(info.sheets, ['Summary', 'A', 'B']);
    assert.deepEqual(book.worksheets.map((s) => s.name), ['Summary', 'A', 'B']);
    const a = book.getWorksheet('A');
    assert.equal(a.getCell('A1').value, 'name');
    assert.equal(a.getCell('A1').font.bold, true);
    assert.equal(a.views[0].state, 'frozen');
    assert.ok(a.autoFilter);
    assert.equal(a.getCell('C2').value, 18.5);
    assert.ok(a.getCell('D2').value instanceof Date);
    assert.equal(a.getCell('E2').value.hyperlink, 'https://example.com/1');
    assert.equal(a.getCell('F2').value, '04210', 'a code keeps its leading zero');
    assert.equal(a.getCell('A3').value, '=HYPERLINK("http://bad")');
    assert.equal(a.getCell('A3').formula, undefined, 'stored as text, not as a formula');
    assert.equal(book.getWorksheet('B').getCell('C2').value, 1099);
    const summary = book.getWorksheet('Summary');
    const text = [];
    summary.eachRow((row) => text.push(row.values.slice(1).join(' | ')));
    assert.ok(text.some((l) => l === 'price | 2 | 1117.5 | 558.75 | 18.5 | 1099'), text.join('\n'));
    assert.ok(text.some((l) => l === 'A | 2 | A'), text.join('\n'));
});

test('without grouping or summary there is one Data sheet; an empty result still works', async () => {
    assert.deepEqual((await build({ rows, columns: cols('name'), title: 't', includeSummary: false })).info.sheets, ['Data']);
    const empty = await build({ rows: [], columns: [], title: 't', splitBy: 'shop' });
    assert.deepEqual(empty.info.sheets, ['Summary', 'Data']);
});

test('the report can be read back by the same Actor', async () => {
    const { buffer } = await build({ rows: [{ a: 'x', n: 2 }], columns: cols('a', 'n'), title: 't', includeSummary: false });
    assert.deepEqual(await parseFile(buffer, {}), [{ a: 'x', n: 2 }]);
});

test('CSV copy blocks formulas but keeps negative numbers', () => {
    const csv = toCsv(cols('a', 'b'), [{ a: '=1+1', b: -5 }, { a: '+49 30 1', b: '-12.5' }]);
    assert.equal(csv, "﻿a,b\r\n'=1+1,-5\r\n'+49 30 1,-12.5\r\n");
});
