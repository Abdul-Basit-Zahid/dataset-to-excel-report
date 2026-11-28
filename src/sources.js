// Reads rows from a file link (CSV, TSV, JSON, JSON Lines or XLSX).

import ExcelJS from 'exceljs';

/** Parses CSV or TSV with quotes, doubled quotes and line breaks inside quoted cells. */
export function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch !== '"') cell += ch;
            else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
        } else if (ch === '"' && cell === '') quoted = true;
        else if (ch === delimiter) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c !== ''));
}

/** The first line decides: whichever of tab, semicolon or comma appears most outside quotes. */
export function guessDelimiter(text) {
    const first = text.slice(0, text.search(/\r|\n|$/)).replace(/"[^"]*"/g, '');
    const count = (d) => first.split(d).length - 1;
    return ['\t', ';', ','].sort((a, b) => count(b) - count(a))[0];
}

function toObjects(table) {
    if (!table.length) return [];
    const seen = new Map();
    // Blank or repeated headers still get their own column, so no data is silently lost.
    const header = table[0].map((h, i) => {
        const base = String(h).trim() || `column ${i + 1}`;
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        return n > 1 ? `${base} (${n})` : base;
    });
    return table.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

function fromJson(text) {
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        try {
            return lines.map((l) => JSON.parse(l));
        } catch {
            throw new Error('The file looks like JSON but could not be read.');
        }
    }
    if (Array.isArray(data)) return data;
    const list = Object.values(data || {}).find(Array.isArray);
    return list || [data];
}

function cellValue(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString();
    if (typeof v !== 'object') return v;
    if ('result' in v) return cellValue(v.result); // a formula: keep what it showed
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return cellValue(v.text); // a hyperlink
    return '';
}

async function fromXlsx(buffer) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    const sheet = book.worksheets[0];
    if (!sheet) return [];
    const table = [];
    sheet.eachRow((row) => {
        const values = [];
        for (let c = 1; c <= sheet.columnCount; c++) values.push(cellValue(row.getCell(c).value));
        table.push(values);
    });
    return toObjects(table);
}

/**
 * @param {Buffer} buffer The downloaded file.
 * @param {{ url?: string, contentType?: string }} hints
 */
export async function parseFile(buffer, { url = '', contentType = '' } = {}) {
    // XLSX files are zip archives and start with "PK".
    if (buffer[0] === 0x50 && buffer[1] === 0x4b) return fromXlsx(buffer);
    const text = buffer.toString('utf8').replace(/^﻿/, '');
    const start = text.trimStart();
    if (start.startsWith('<')) throw new Error('The link returned a web page, not a data file. Use a direct link to a CSV, JSON or XLSX file.');
    let path = url;
    try { path = new URL(url).pathname; } catch { /* not a URL */ }
    if (start.startsWith('[') || start.startsWith('{') || /\.(json|jsonl|ndjson)$/i.test(path) || /json/i.test(contentType)) return fromJson(text);
    return toObjects(parseDelimited(text, /\.tsv$/i.test(path) ? '\t' : guessDelimiter(text)));
}
