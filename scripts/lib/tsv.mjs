import { createReadStream } from 'node:fs';

/**
 * Streaming RFC-4180 style TSV/CSV parser that correctly handles:
 * - tab (or custom) delimiters
 * - double-quoted fields containing tabs, newlines, and escaped "" quotes
 * - UTF-8 BOM stripping
 */
export async function* parseDelimitedStream(filePath, { delimiter = '\t', encoding = 'utf8' } = {}) {
  const stream = createReadStream(filePath, { encoding, highWaterMark: 256 * 1024 });

  let row = [];
  let field = '';
  let inQuotes = false;
  let pendingQuote = false;
  let isFirstChunk = true;

  for await (let chunk of stream) {
    if (isFirstChunk) {
      isFirstChunk = false;
      if (chunk.charCodeAt(0) === 0xfeff) {
        chunk = chunk.slice(1);
      }
    }

    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];

      if (inQuotes) {
        if (pendingQuote) {
          if (ch === '"') {
            field += '"';
            pendingQuote = false;
            continue;
          } else {
            inQuotes = false;
            pendingQuote = false;
            // fall through to process ch outside quotes
          }
        } else {
          if (ch === '"') {
            pendingQuote = true;
          } else {
            field += ch;
          }
          continue;
        }
      }

      if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        // skip CR, wait for LF
      } else if (ch === '\n') {
        row.push(field);
        field = '';
        if (row.length > 1 || row[0] !== '') {
          yield row;
        }
        row = [];
      } else {
        field += ch;
      }
    }
  }

  if (inQuotes && pendingQuote) {
    inQuotes = false;
    pendingQuote = false;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') {
      yield row;
    }
  }
}

/**
 * Synchronous in-memory parser for unit tests and small strings.
 */
export function parseDelimitedString(text, { delimiter = '\t' } = {}) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let pendingQuote = false;

  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];

    if (inQuotes) {
      if (pendingQuote) {
        if (ch === '"') {
          field += '"';
          pendingQuote = false;
          continue;
        } else {
          inQuotes = false;
          pendingQuote = false;
        }
      } else {
        if (ch === '"') {
          pendingQuote = true;
        } else {
          field += ch;
        }
        continue;
      }
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      // ignore
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') {
      rows.push(row);
    }
  }

  return rows;
}
