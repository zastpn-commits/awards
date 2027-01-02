import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyDecree,
  isAwardCandidate,
  NO_TEXT_NPIX,
  parseDocLine,
} from './lib/rada-classifier.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const rawDir = join(rootDir, 'data', 'raw');
const textsDir = join(rawDir, 'texts');

const DOC_ZIP_URL = 'https://data.rada.gov.ua/ogd/zak/laws/data/csv/doc.zip';
const IST_ZIP_URL = 'https://data.rada.gov.ua/ogd/zak/laws/data/csv/ist.zip';
const USER_AGENT = 'OpenData';
const TARGET_YEAR = 2026;
const DEFAULT_DELAY_MS = 2200;
const CONCURRENCY = 1;
const MAX_CONSECUTIVE_ERRORS = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function downloadFile(url, destPath, { force = false } = {}) {
  if (!force && existsSync(destPath)) return false;
  mkdirSync(dirname(destPath), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(destPath, buf);
  return true;
}

function extractZip(zipPath, destDir) {
  mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('unzip', ['-o', zipPath, '-d', destDir], { stdio: 'inherit' });
  }
}

export function safeNregFilename(nreg) {
  return String(nreg).replace(/[^a-zA-Z0-9_-]/g, '_') + '.txt';
}

function buildApiTextUrl(nreg) {
  const pathPart = String(nreg)
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `https://data.rada.gov.ua/laws/show/${pathPart}.txt`;
}

async function fetchDecreeText(nreg, { retries = 3 } = {}) {
  const cachePath = join(textsDir, safeNregFilename(nreg));
  if (existsSync(cachePath)) {
    return { cached: true, text: readFileSync(cachePath, 'utf8') };
  }

  const url = buildApiTextUrl(nreg);
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      if (res.ok) {
        const text = await res.text();
        mkdirSync(textsDir, { recursive: true });
        writeFileSync(cachePath, text, 'utf8');
        return { cached: false, text };
      }
      if (res.status === 429 || res.status >= 500) {
        await sleep(3000 * attempt);
        continue;
      }
      return { cached: false, error: `HTTP ${res.status}`, text: null };
    } catch (err) {
      if (attempt < retries) {
        await sleep(3000 * attempt);
        continue;
      }
      return { cached: false, error: err?.message || String(err), text: null };
    } finally {
      clearTimeout(timer);
    }
  }
  return { cached: false, error: 'Max retries exceeded', text: null };
}

export async function syncRada({
  forceZip = false,
  targetYear = TARGET_YEAR,
  delayMs = DEFAULT_DELAY_MS,
} = {}) {
  mkdirSync(rawDir, { recursive: true });
  mkdirSync(textsDir, { recursive: true });

  const docZip = join(rawDir, 'doc.zip');
  const istZip = join(rawDir, 'ist.zip');
  const docTxt = join(rawDir, 'doc', 'doc.txt');
  const istTxt = join(rawDir, 'ist', 'ist.txt');

  const dlDoc = await downloadFile(DOC_ZIP_URL, docZip, { force: forceZip });
  const dlIst = await downloadFile(IST_ZIP_URL, istZip, { force: forceZip });

  if (dlDoc || !existsSync(docTxt)) extractZip(docZip, join(rawDir, 'doc'));
  if (dlIst || !existsSync(istTxt)) extractZip(istZip, join(rawDir, 'ist'));

  const dec = new TextDecoder('windows-1251');
  const lines = dec.decode(readFileSync(docTxt)).split(/\r?\n/);

  const noTextCards = [];
  const yearCatalog = [];
  const counts = {
    award_person: 0,
    award_unit: 0,
    award_place: 0,
    award_amendment: 0,
    normative_or_other: 0,
  };

  for (const line of lines) {
    const doc = parseDocLine(line);
    if (!doc || !isAwardCandidate(doc)) continue;

    const category = classifyDecree(doc);

    // Collect local no-text award decree cards across all years (npix in {3, 7, 26})
    if (
      NO_TEXT_NPIX.has(doc.npix) &&
      (category === 'award_person' || category === 'award_unit' || category === 'award_place')
    ) {
      noTextCards.push({
        dokid: doc.dokid,
        nreg: doc.nreg,
        number: doc.number,
        date: doc.date,
        year: doc.year,
        npix: doc.npix,
        status: doc.status,
        category,
        klasy: doc.klasy,
        nazva: doc.nazva,
        url: `https://zakon.rada.gov.ua/laws/show/${doc.nreg}`,
      });
    }

    if (doc.year === targetYear) {
      counts[category]++;
      yearCatalog.push({
        ...doc,
        category,
        url: `https://zakon.rada.gov.ua/laws/show/${doc.nreg}`,
      });
    }
  }

  noTextCards.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  writeFileSync(
    join(rawDir, 'no-text-cards.json'),
    JSON.stringify(
      {
        description:
          'Локальний експорт карток нагородних указів Президента України без текстів у базі ВР (npix ∈ {3, 7, 26})',
        generatedAt: new Date().toISOString(),
        count: noTextCards.length,
        items: noTextCards,
      },
      null,
      2
    ),
    'utf8'
  );

  yearCatalog.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  writeFileSync(
    join(rawDir, `catalog-${targetYear}.json`),
    JSON.stringify(
      {
        year: targetYear,
        generatedAt: new Date().toISOString(),
        counts,
        items: yearCatalog,
      },
      null,
      2
    ),
    'utf8'
  );

  const toFetch = yearCatalog.filter(
    (d) =>
      !NO_TEXT_NPIX.has(d.npix) &&
      (d.category === 'award_person' ||
        d.category === 'award_unit' ||
        d.category === 'award_place')
  );

  console.log(
    `[Rada] Catalog ${targetYear}: person=${counts.award_person}, unit=${counts.award_unit}, place=${counts.award_place}, amendment=${counts.award_amendment}, excluded=${counts.normative_or_other}`
  );
  console.log(`[Rada] No-text award cards (all years): ${noTextCards.length}`);
  console.log(`[Rada] Fetching texts for ${toFetch.length} decrees...`);

  let fetched = 0;
  let cached = 0;
  let consecutiveErrors = 0;
  let abortedDueToLimit = false;
  const errors = [];
  let cursor = 0;

  async function worker() {
    while (cursor < toFetch.length && !abortedDueToLimit) {
      const idx = cursor++;
      const d = toFetch[idx];
      const res = await fetchDecreeText(d.nreg);
      if (res.cached) {
        cached++;
      } else if (res.error) {
        errors.push({ nreg: d.nreg, error: res.error, npix: d.npix });
        consecutiveErrors++;
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          abortedDueToLimit = true;
          console.error(
            `[Rada] Stopping early after ${consecutiveErrors} consecutive errors (likely rate-limit).`
          );
          break;
        }
        await sleep(delayMs);
      } else {
        consecutiveErrors = 0;
        fetched++;
        if (fetched % 20 === 0) {
          console.log(`[Rada] Downloaded ${fetched} (cached ${cached}) / ${toFetch.length}...`);
        }
        await sleep(delayMs);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  console.log(
    `[Rada] Texts ready: fetched=${fetched}, cached=${cached}, errors=${errors.length}, aborted=${abortedDueToLimit}`
  );
  if (errors.length > 0) {
    console.log('[Rada] Fetch errors:', errors);
  }

  return { counts, noTextCardsCount: noTextCards.length, fetched, cached, errors, abortedDueToLimit };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const forceZip = process.argv.includes('--force-zip');
  const delayArg = process.argv.find((a) => a.startsWith('--delay='));
  const delayMs = delayArg ? Number.parseInt(delayArg.slice('--delay='.length), 10) : DEFAULT_DELAY_MS;
  const yearsArg = process.argv.find((a) => a.startsWith('--years='));
  const yearArg = process.argv.find((a) => a.startsWith('--year='));
  let years = [TARGET_YEAR];
  if (yearsArg) {
    years = yearsArg
      .slice('--years='.length)
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n));
  } else if (yearArg) {
    const y = Number.parseInt(yearArg.slice('--year='.length).trim(), 10);
    if (Number.isFinite(y)) years = [y];
  }
  for (let i = 0; i < years.length; i++) {
    const r = await syncRada({ forceZip: forceZip && i === 0, targetYear: years[i], delayMs });
    if (r.abortedDueToLimit) process.exit(2);
  }
}
