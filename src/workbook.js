// Builds the formatted Excel workbook (written to disk as it goes, so large reports use little memory)
// and the CSV copy.

import ExcelJS from 'exceljs';

import { asNumber } from './shape.js';

export const MAX_GROUP_SHEETS = 40;
export const OTHER_SHEET = 'Other groups';
const MAX_CELL_CHARS = 32_767; // Excel's limit for one cell
const MAX_LINKS = 60_000; // Excel allows about 65,000 hyperlinks per sheet

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** What goes into a cell. Strings are always stored as text, never as formulas. */
export function toCellValue(v) {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
    if (typeof v === 'boolean') return v;
    let s = typeof v === 'string' ? v : JSON.stringify(v);
    if (ISO_DATE.test(s)) {
        const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s.replace(' ', 'T'));
        // Only keep it as a date if it is a real calendar date (31 February stays text).
        if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1900 && (s.length > 10 || d.toISOString().startsWith(s))) return d;
    }
    // Control characters would corrupt the file.
    s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    return s.length > MAX_CELL_CHARS ? `${s.slice(0, MAX_CELL_CHARS - 1)}…` : s;
}

/** A legal, unique sheet name: at most 31 characters, none of []:*?/\ and not blank. */
export function sheetName(wanted, used) {
    const base = (String(wanted ?? '').replace(/[[\]:*?/\\\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').replace(/^'+|'+$/g, '').trim() || '(blank)').slice(0, 31);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()) || name.toLowerCase() === 'history'; n++) {
        const tail = ` (${n})`;
        name = `${base.slice(0, 31 - tail.length)}${tail}`;
    }
    used.add(name.toLowerCase());
    return name;
}

/** Splits rows into groups by one column: the biggest groups get their own sheet. */
export function groupRows(rows, field) {
    const groups = new Map();
    for (const r of rows) {
        const key = String(r[field] ?? '').trim() || '(blank)';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
    }
    const sorted = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    if (sorted.length <= MAX_GROUP_SHEETS) return { groups: sorted, other: null };
    const rest = sorted.slice(MAX_GROUP_SHEETS - 1);
    return { groups: sorted.slice(0, MAX_GROUP_SHEETS - 1), other: { values: rest.length, rows: rest.flatMap(([, list]) => list) } };
}

/** Columns where every filled value is a number, excluding codes such as IDs, phones and years. */
export function numericColumns(rows, columns) {
    const codeLike = /(^|[\s_/-])(id|zip|postcode|postal|phone|tel|fax|year|code|sku|ean|isbn|upc|lat|lng|lon|latitude|longitude)($|[\s_/-])|Id$/i;
    return columns.filter((c) => {
        if (codeLike.test(c.from) || codeLike.test(c.to)) return false;
        let filled = 0;
        for (const r of rows) {
            const v = r[c.from];
            if (v === undefined || v === null || v === '') continue;
            if (asNumber(v) === null || (typeof v === 'string' && /^-?0\d/.test(v.trim()))) return false;
            filled++;
        }
        return filled > 0;
    });
}

function widthFor(rows, column) {
    let longest = column.to.length;
    for (let i = 0; i < Math.min(rows.length, 300); i++) {
        const length = String(rows[i][column.from] ?? '').length;
        if (length > longest) longest = length;
    }
    return Math.max(10, Math.min(60, longest + 2));
}

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' } };

function styleHeader(row) {
    row.eachCell((cell) => {
        cell.fill = HEADER_FILL;
        cell.font = HEADER_FONT;
        cell.alignment = { vertical: 'middle' };
    });
}

function addDataSheet(book, name, rows, columns, numbers) {
    const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = columns.map((c) => ({ width: widthFor(rows, c) }));
    if (columns.length) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } };
    const header = sheet.addRow(columns.map((c) => c.to));
    styleHeader(header);
    header.commit();
    const numeric = new Set(numbers.map((c) => c.to));
    let links = 0;
    for (const r of rows) {
        const values = columns.map((c) => (numeric.has(c.to) ? asNumber(r[c.from]) : toCellValue(r[c.from])));
        const row = sheet.addRow(values);
        values.forEach((v, i) => {
            if (v instanceof Date) row.getCell(i + 1).numFmt = String(r[columns[i].from]).length === 10 ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm';
            else if (typeof v === 'string' && links < MAX_LINKS && v.length <= 2000 && /^https?:\/\/\S+$/i.test(v)) {
                const cell = row.getCell(i + 1);
                cell.value = { text: v, hyperlink: v };
                cell.font = { color: { argb: 'FF1A56DB' }, underline: true };
                links++;
            }
        });
        row.commit();
    }
    sheet.commit();
}

function addSummarySheet(book, name, { title, rows, columns, numbers, groupField, grouped, names, notes }) {
    const sheet = book.addWorksheet(name);
    sheet.columns = [{ width: 38 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }];
    const add = (values, style) => {
        const row = sheet.addRow(values);
        if (style === 'header') styleHeader(row);
        if (style === 'title') row.font = { bold: true, size: 16 };
        row.commit();
    };
    add([toCellValue(title) ?? 'Report'], 'title');
    for (const [label, value] of notes) add([label, value]);

    if (numbers.length) {
        add([]);
        add(['Number column', 'Filled rows', 'Total', 'Average', 'Lowest', 'Highest'], 'header');
        for (const c of numbers) {
            let n = 0; let total = 0; let low = Infinity; let high = -Infinity;
            for (const r of rows) {
                const v = asNumber(r[c.from]);
                if (v === null) continue;
                n++; total += v;
                if (v < low) low = v;
                if (v > high) high = v;
            }
            const round = (x) => Math.round(x * 1e6) / 1e6;
            add([c.to, n, round(total), round(total / n), low, high]);
        }
    }

    if (groupField) {
        const label = columns.find((c) => c.from === groupField)?.to || groupField;
        add([]);
        add([`Rows by ${label}`, 'Rows', 'Sheet'], 'header');
        grouped.groups.forEach(([value, list], i) => add([toCellValue(value), list.length, names[i]]));
        if (grouped.other) add([`${grouped.other.values} smaller groups`, grouped.other.rows.length, names[names.length - 1]]);
    }
    sheet.commit();
}

/**
 * Writes the workbook to `file`.
 * @returns {Promise<{ sheets: string[] }>}
 */
export async function writeWorkbook(file, { rows, columns, title, splitBy, includeSummary = true, notes = [] }) {
    const book = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file, useStyles: true, useSharedStrings: false });
    const used = new Set();
    const sheets = [];
    const numbers = numericColumns(rows, columns);
    const grouped = splitBy ? groupRows(rows, splitBy) : null;

    const summaryName = includeSummary ? sheetName('Summary', used) : null;
    const allName = grouped ? null : sheetName('Data', used);
    const groupNames = grouped ? grouped.groups.map(([value]) => sheetName(value, used)) : [];
    if (grouped?.other) groupNames.push(sheetName(OTHER_SHEET, used));

    if (summaryName) {
        addSummarySheet(book, summaryName, { title, rows, columns, numbers, groupField: splitBy, grouped, names: groupNames, notes });
        sheets.push(summaryName);
    }
    if (grouped) {
        const lists = grouped.groups.map(([, list]) => list);
        if (grouped.other) lists.push(grouped.other.rows);
        lists.forEach((list, i) => {
            addDataSheet(book, groupNames[i], list, columns, numbers);
            sheets.push(groupNames[i]);
        });
    }
    if (!grouped || !groupNames.length) {
        const name = allName || sheetName('Data', used);
        addDataSheet(book, name, rows, columns, numbers);
        sheets.push(name);
    }
    await book.commit();
    return { sheets };
}

export function toCsv(columns, rows) {
    const quote = (v) => {
        let s = v === undefined || v === null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
        // Stop spreadsheet apps from running text as a formula (CSV injection). Plain numbers stay as they are.
        if (/^[=+\-@\t\r]/.test(s) && asNumber(s) === null) s = `'${s}`;
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [columns.map((c) => quote(c.to)).join(',')];
    for (const r of rows) lines.push(columns.map((c) => quote(r[c.from])).join(','));
    return `﻿${lines.join('\r\n')}\r\n`;
}
