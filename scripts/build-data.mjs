import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeNregFilename } from './fetch-rada.mjs';
import { parsePersonDecree, parsePlaceDecree, parseUnitDecree } from './lib/rada-text-parser.mjs';
import { formatDateUa } from '../src/lib/search-utils.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const rawDir = join(rootDir, 'data', 'raw');
const textsDir = join(rawDir, 'texts');
const publicDataDir = join(rootDir, 'public', 'data');
const srcDataDir = join(rootDir, 'src', 'data');

export function buildAllData({ year = 2026 } = {}) {
  const catalogPath = join(rawDir, `catalog-${year}.json`);
  if (!existsSync(catalogPath)) {
    throw new Error(`Catalog not found: ${catalogPath}. Run scripts/fetch-rada.mjs first.`);
  }

  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  const deprivationsPath = join(publicDataDir, 'deprivations.json');
  const deprivations = existsSync(deprivationsPath)
    ? JSON.parse(readFileSync(deprivationsPath, 'utf8'))
    : { count: 0, activeCount: 0, asOfDate: '2026-12-31' };

  const noTextPath = join(rawDir, 'no-text-cards.json');
  const noTextCards = existsSync(noTextPath)
    ? JSON.parse(readFileSync(noTextPath, 'utf8'))
    : { count: 0 };

  const decreesMap = {};
  const personItems = [];
  const unitItems = [];
  const placeItems = [];
  const missingTexts = [];
  const zeroExtracted = [];

  for (const doc of catalog.items) {
    if (
      doc.category !== 'award_person' &&
      doc.category !== 'award_unit' &&
      doc.category !== 'award_place'
    ) {
      continue;
    }

    const txtPath = join(textsDir, safeNregFilename(doc.nreg));
    if (!existsSync(txtPath)) {
      missingTexts.push({ nreg: doc.nreg, category: doc.category, npix: doc.npix, nazva: doc.nazva });
      continue;
    }

    const rawText = readFileSync(txtPath, 'utf8');

    if (doc.category === 'award_person') {
      const { grounds, items } = parsePersonDecree(rawText, doc);
      decreesMap[doc.nreg] = {
        dt: doc.date,
        g: grounds || undefined,
      };
      if (items.length === 0) {
        zeroExtracted.push({ nreg: doc.nreg, category: doc.category, nazva: doc.nazva });
      }
      personItems.push(...items);
    } else if (doc.category === 'award_unit') {
      const units = parseUnitDecree(rawText, doc);
      if (units.length === 0) {
        zeroExtracted.push({ nreg: doc.nreg, category: doc.category, nazva: doc.nazva });
      }
      unitItems.push(...units);
    } else if (doc.category === 'award_place') {
      const place = parsePlaceDecree(rawText, doc);
      placeItems.push(place);
    }
  }

  // Sort units and places by decreeDate desc, then decreeNumber desc
  unitItems.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));
  placeItems.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));

  const updatedAt = formatDateUa(new Date().toISOString().slice(0, 10));
  const rnboAsOfDate = formatDateUa(deprivations.asOfDate || '2026-12-31');

  mkdirSync(publicDataDir, { recursive: true });
  mkdirSync(srcDataDir, { recursive: true });

  // Compact public dataset for Tab 1 client-side search
  writeFileSync(
    join(publicDataDir, `awards-${year}.json`),
    JSON.stringify({
      year,
      updatedAt,
      decreesCount: Object.keys(decreesMap).length,
      count: personItems.length,
      decrees: decreesMap,
      items: personItems,
    }),
    'utf8'
  );

  // Build-time summary imported by Astro (includes SSR units & places lists)
  const summary = {
    year,
    updatedAt,
    rnboAsOfDate,
    counts: {
      personDecrees: Object.keys(decreesMap).length,
      personAwards: personItems.length,
      unitAwards: unitItems.length,
      placeAwards: placeItems.length,
      deprivationsTotal: deprivations.count || 0,
      deprivationsActive: deprivations.activeCount || 0,
      noTextCardsAllYears: noTextCards.count || 0,
    },
    units: unitItems,
    places: placeItems,
  };

  writeFileSync(join(srcDataDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');

  // QA coverage report (local in data/raw/)
  const qaReport = {
    generatedAt: new Date().toISOString(),
    year,
    catalogCounts: catalog.counts,
    extracted: {
      personDecrees: Object.keys(decreesMap).length,
      personAwards: personItems.length,
      unitAwards: unitItems.length,
      placeAwards: placeItems.length,
      deprivationsTotal: deprivations.count || 0,
      noTextCardsAllYears: noTextCards.count || 0,
    },
    missingTexts,
    zeroExtracted,
  };
  writeFileSync(join(rawDir, 'qa-report.json'), JSON.stringify(qaReport, null, 2), 'utf8');

  return qaReport;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = buildAllData();
  console.log('[BuildData] Extracted:', JSON.stringify(report.extracted));
  console.log(
    `[BuildData] Missing texts: ${report.missingTexts.length}, Zero-extracted decrees: ${report.zeroExtracted.length}`
  );
  if (report.zeroExtracted.length > 0) {
    console.log('[BuildData] Zero-extracted list:', report.zeroExtracted);
  }
}
