// Cleaning steps on flattened rows: filter, remove duplicates, sort, choose and rename columns.

import { itemKey, matches, parseFilter } from './data.js';

/** "price -> Price (USD)" becomes { from: 'price', to: 'Price (USD)' }. */
export function parseColumns(list) {
    const out = [];
    const used = new Set();
    for (const entry of list || []) {
        const text = String(entry).trim();
        if (!text) continue;
        const [from, to] = text.split('->').map((s) => s.trim());
        const name = to || from;
        if (used.has(name)) throw new Error(`Two columns would both be called "${name}". Give one of them another name.`);
        used.add(name);
        out.push({ from, to: name });
    }
    return out;
}

/** "price desc" or "title" becomes { field, direction }. */
export function parseSort(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    const m = s.match(/^(.*?)\s+(asc|desc)$/i);
    return m ? { field: m[1], direction: m[2].toLowerCase() } : { field: s, direction: 'asc' };
}

const isBlank = (v) => v === undefined || v === null || v === '';

/** A number, or null. Accepts numbers and strings that are only a number (with optional thousands commas). */
export function asNumber(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string' || !/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(v.trim())) return null;
    return Number(v.trim().replace(/,/g, ''));
}

/** Empty values always sort last, in either direction. */
export function compareValues(a, b, direction) {
    if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b) ? 0 : (isBlank(a) ? 1 : -1);
    const [x, y] = [asNumber(a), asNumber(b)];
    const order = x !== null && y !== null ? x - y : String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
    return direction === 'desc' ? -order : order;
}

/**
 * @param {object[]} rows Flattened rows.
 * @returns {{ rows: object[], columns: {from:string,to:string}[], filteredOut: number, duplicates: number }}
 */
export function shapeRows(rows, { filters = [], dedupeBy = [], removeDuplicates = false, sortBy, columns = [] } = {}) {
    const known = new Set();
    for (const r of rows) for (const k of Object.keys(r)) known.add(k);
    const need = (field, where) => {
        if (rows.length && !known.has(field)) {
            throw new Error(`${where}: there is no column called "${field}". Columns found: ${[...known].slice(0, 30).join(', ')}${known.size > 30 ? ', ...' : ''}.`);
        }
    };

    const parsedFilters = filters.filter((f) => String(f).trim()).map(parseFilter);
    for (const f of parsedFilters) need(f.field, 'Filters');
    let out = rows.filter((r) => parsedFilters.every((f) => matches(r, f)));
    const filteredOut = rows.length - out.length;

    let duplicates = 0;
    const keys = dedupeBy.map((k) => String(k).trim()).filter(Boolean);
    if (keys.length || removeDuplicates) {
        for (const k of keys) need(k, 'Remove duplicates by');
        const seen = new Set();
        out = out.filter((r) => {
            // A row with none of the key values can't be compared, so it is kept.
            if (keys.length && keys.every((k) => isBlank(r[k]))) return true;
            const id = itemKey(r, keys);
            if (seen.has(id)) { duplicates++; return false; }
            seen.add(id);
            return true;
        });
    }

    const sort = parseSort(sortBy);
    if (sort) {
        need(sort.field, 'Sort by');
        out = [...out].sort((a, b) => compareValues(a[sort.field], b[sort.field], sort.direction));
    }

    let chosen = parseColumns(columns);
    for (const c of chosen) need(c.from, 'Columns');
    if (!chosen.length) {
        const present = new Set();
        for (const r of out) for (const k of Object.keys(r)) present.add(k);
        chosen = [...present].map((k) => ({ from: k, to: k }));
    }
    return { rows: out, columns: chosen, filteredOut, duplicates };
}
