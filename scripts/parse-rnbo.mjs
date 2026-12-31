import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDelimitedStream } from './lib/tsv.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const DEFAULT_INPUT = resolve(rootDir, '31.12.2026 individual subjects.csv');
const DEFAULT_OUTPUT = resolve(rootDir, 'public/data/deprivations.json');
export const RNBO_AS_OF_DATE = '2026-12-31';

const DEPRIVATION_RE = /позбавлення\s+державних\s+нагород/i;

export function hasAwardDeprivationSanction(sanctionsText) {
  return DEPRIVATION_RE.test(sanctionsText || '');
}

export function extractDeprivationSanctionLabel(sanctionsText) {
  if (!sanctionsText) return 'Позбавлення державних нагород України, інших форм відзначення';
  const parts = String(sanctionsText)
    .split(';')
    .map((p) => p.trim())
    .filter((p) => DEPRIVATION_RE.test(p));
  if (parts.length === 0) {
    return 'Позбавлення державних нагород України, інших форм відзначення';
  }
  return parts[0].replace(/^\[\d+\]\s*/, '').trim();
}

export function parseAliases(aliasesRaw, name, translit) {
  if (!aliasesRaw) return [];
  const seen = new Set(
    [name, translit]
      .filter(Boolean)
      .map((v) => v.trim().toLowerCase())
  );
  const result = [];
  for (const part of String(aliasesRaw).split(';')) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result.slice(0, 8);
}

const DEFAULT_SANCTION_LABEL = 'позбавлення державних нагород України, інших форм відзначення';

export function mapRnboRowToRecord(rowObj) {
  const name = (rowObj.name || '').trim();
  const translit = (rowObj.translit_name || '').trim();
  const decreeNumber = (rowObj.last_action_decree || '').trim();
  const decreeDate = (rowObj.decree_date || '').trim();
  const status = (rowObj.status || '').trim();
  const sanctionLabel = extractDeprivationSanctionLabel(rowObj.active_sanctions);
  const aliases = parseAliases(rowObj.aliases, name, translit);

  const rec = {
    sid: (rowObj.sid || '').trim(),
    name,
    status,
  };
  if (translit) rec.translit = translit;
  if (aliases.length > 0) rec.aliases = aliases;
  if ((rowObj.birthdate || '').trim()) rec.birthdate = rowObj.birthdate.trim();
  if ((rowObj.citizenship || '').trim()) rec.citizenship = rowObj.citizenship.trim();
  if (sanctionLabel.toLowerCase() !== DEFAULT_SANCTION_LABEL.toLowerCase()) {
    rec.sanction = sanctionLabel;
  }
  if (decreeNumber) rec.decreeNumber = decreeNumber;
  if (decreeDate) rec.decreeDate = decreeDate;
  if ((rowObj.sanctions_term || '').trim()) rec.term = rowObj.sanctions_term.trim();
  return rec;
}

export async function parseRnboFile(inputPath = DEFAULT_INPUT, outputPath = DEFAULT_OUTPUT) {
  if (!existsSync(inputPath)) {
    throw new Error(`RNBO CSV file not found: ${inputPath}`);
  }

  let headers = null;
  let totalRows = 0;
  let activeCount = 0;
  let expiredCount = 0;
  const records = [];

  for await (const row of parseDelimitedStream(inputPath, { delimiter: '\t' })) {
    if (!headers) {
      headers = row.map((h) => h.trim());
      continue;
    }
    totalRows++;
    const obj = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = row[i] ?? '';
    }

    if (!hasAwardDeprivationSanction(obj.active_sanctions)) {
      continue;
    }

    const rec = mapRnboRowToRecord(obj);
    if (!rec.name) continue;
    if (rec.status === 'active') activeCount++;
    else expiredCount++;
    records.push(rec);
  }

  // Sort: active first, then by decreeDate desc, then name asc
  records.sort((a, b) => {
    const aActive = a.status === 'active' ? 0 : 1;
    const bActive = b.status === 'active' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    const dateCmp = (b.decreeDate || '').localeCompare(a.decreeDate || '');
    if (dateCmp !== 0) return dateCmp;
    return a.name.localeCompare(b.name, 'uk');
  });

  const payload = {
    source: 'Державний реєстр санкцій РНБО України',
    sourceUrl: 'https://drs.nsdc.gov.ua/',
    asOfDate: RNBO_AS_OF_DATE,
    totalScanned: totalRows,
    count: records.length,
    activeCount,
    otherStatusCount: expiredCount,
    items: records,
  };

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(payload), 'utf8');

  return payload;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await parseRnboFile();
  console.log(
    `[RNBO] Scanned ${result.totalScanned} subjects -> found ${result.count} with award deprivation (active: ${result.activeCount}, other: ${result.otherStatusCount}). Saved to public/data/deprivations.json`
  );
}
