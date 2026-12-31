import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeNregFilename } from './fetch-rada.mjs';
import {
  categorizeAwardName,
  parsePersonDecree,
  parsePlaceDecree,
  parseUnitDecree,
} from './lib/rada-text-parser.mjs';
import {
  normalizeAwardName,
  normalizeTypo,
  toNominativePersonName,
  toNominativePlaceRecipient,
  toNominativePosition,
  toNominativeUnitName,
} from './lib/uk-nominative.mjs';
import { formatDateUa, normalizeText } from '../src/lib/search-utils.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const rawDir = join(rootDir, 'data', 'raw');
const textsDir = join(rawDir, 'texts');
const publicDataDir = join(rootDir, 'public', 'data');
const srcDataDir = join(rootDir, 'src', 'data');

const CYRILLIC_RE = /[А-ЯІЇЄҐа-яіїєґ]/;

const RUSSIAN_CITIZENSHIP_RE = /(російськ|росі[яїю]|russian\s+federation|\brussia\b|\bрф\b)/i;
const UKRAINIAN_CITIZENSHIP_RE = /(україн|ukraine)/i;

const MILITARY_OR_SPECIAL_RANK_RE =
  /(?:^|[\s,(«"-])(?:солдат|матрос|сержант|старшин[аиуі]|прапорщик|мічман|лейтенант|капітан|майор|підполковник|полковник|генерал|адмірал|рядов(?:ий|ого|ому|а)|капрал|курсант|комбриг|військовослужбов|поліцейськ|поліції|служби\s+цивільного\s+захисту|внутрішньої\s+служби|митної\s+служби|податкової\s+міліції|учасник[ауові]?\s+бойових\s+дій|збройних\s+сил\s+україни|національної\s+гвардії|державної\s+прикордонної\s+служби|служби\s+безпеки\s+україни|головного\s+управління\s+розвідки)/i;

/**
 * Returns true if RNBO record belongs solely to a citizen of the Russian Federation
 * (i.e. not a Ukrainian citizen) — excluded as guaranteed Russian namesake.
 */
export function isRussianCitizenRnbo(rec) {
  const cit = String(rec?.citizenship || '').trim();
  if (!cit) return false;
  return RUSSIAN_CITIZENSHIP_RE.test(cit) && !UKRAINIAN_CITIZENSHIP_RE.test(cit);
}

/**
 * Returns true if the awardee's rank/position denotes military personnel
 * or a holder of a special rank (police, SES, border guard, SSU, etc.).
 */
export function isMilitaryOrSpecialRank(position) {
  if (!position) return false;
  return MILITARY_OR_SPECIAL_RANK_RE.test(String(position));
}

function nameTokens(name) {
  const norm = normalizeText(name);
  if (!norm) return [];
  return norm.split(/\s+/).filter(Boolean);
}

function toCompactDepEntry(rec) {
  const entry = {
    n: rec.name,
    st: rec.status || 'active',
  };
  if (rec.birthdate) entry.b = rec.birthdate;
  if (rec.decreeNumber) entry.d = rec.decreeNumber;
  if (rec.decreeDate) entry.dt = rec.decreeDate;
  return entry;
}

/**
 * Indexes RNBO deprivation records by normalized full name tokens
 * and 2-token surname+given keys for strict namesake matching.
 */
export function buildRnboIndex(items = []) {
  const fullMap = new Map(); // 3+ tokens exact key -> records[]
  const exactTwoMap = new Map(); // records that ONLY have 2 tokens -> records[]
  const prefixTwoMap = new Map(); // first 2 tokens of any record -> records[]

  const addTo = (map, key, rec) => {
    if (!key) return;
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
    arr.push(rec);
  };

  for (const rec of items) {
    if (isRussianCitizenRnbo(rec)) continue;
    const candidates = [rec.name, ...(rec.aliases || []).filter((a) => CYRILLIC_RE.test(a))];
    const seenKeys = new Set();

    for (const cand of candidates) {
      const toks = nameTokens(cand);
      if (toks.length < 2) continue;

      const fullKey = toks.join(' ');
      if (!seenKeys.has(`f:${fullKey}`)) {
        seenKeys.add(`f:${fullKey}`);
        if (toks.length >= 3) {
          addTo(fullMap, fullKey, rec);
        } else {
          addTo(exactTwoMap, fullKey, rec);
        }
      }

      const twoKey = `${toks[0]} ${toks[1]}`;
      if (!seenKeys.has(`p:${twoKey}`)) {
        seenKeys.add(`p:${twoKey}`);
        addTo(prefixTwoMap, twoKey, rec);
      }
    }
  }

  return { fullMap, exactTwoMap, prefixTwoMap };
}

/**
 * Strict token match between a nominative awardee name and RNBO index:
 * - Never flags military personnel or holders of special ranks awarded from 2014 onward.
 * - RNBO records with Russian citizenship (without Ukrainian) are excluded at index time.
 * - When both have patronymics (3+ tokens): all tokens must match exactly.
 * - When one side lacks a patronymic (2 tokens): surname + given must match.
 */
export function findRnboMatches(personName, rnboIndex, { position = '', decreeYear = null } = {}) {
  if (!rnboIndex || !personName) return [];
  if (decreeYear !== null && Number(decreeYear) >= 2014 && isMilitaryOrSpecialRank(position)) {
    return [];
  }
  // Strip parenthetical ecclesiastical name before matching
  const cleanName = String(personName).replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const toks = nameTokens(cleanName);
  if (toks.length < 2) return [];

  const matches = [];
  const seenIds = new Set();
  const pushUnique = (list) => {
    if (!list) return;
    for (const rec of list) {
      const id = rec.sid || `${rec.name}|${rec.decreeNumber || ''}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        matches.push(toCompactDepEntry(rec));
      }
    }
  };

  if (toks.length >= 3) {
    pushUnique(rnboIndex.fullMap.get(toks.join(' ')));
    pushUnique(rnboIndex.exactTwoMap.get(`${toks[0]} ${toks[1]}`));
  } else {
    pushUnique(rnboIndex.prefixTwoMap.get(`${toks[0]} ${toks[1]}`));
  }

  return matches;
}

export function buildAllData({ year = 2026 } = {}) {
  const catalogPath = join(rawDir, `catalog-${year}.json`);
  if (!existsSync(catalogPath)) {
    throw new Error(`Catalog not found: ${catalogPath}. Run scripts/fetch-rada.mjs first.`);
  }

  const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  const deprivationsPath = join(rawDir, 'deprivations.json');
  const deprivations = existsSync(deprivationsPath)
    ? JSON.parse(readFileSync(deprivationsPath, 'utf8'))
    : { count: 0, activeCount: 0, asOfDate: '2026-12-31', items: [] };

  const rnboIndex = buildRnboIndex(deprivations.items || []);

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
  let rnboMatchedAwardsCount = 0;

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
        g: grounds ? normalizeTypo(grounds) : undefined,
      };
      if (items.length === 0) {
        zeroExtracted.push({ nreg: doc.nreg, category: doc.category, nazva: doc.nazva });
      }
      const decreeYear = Number.parseInt(
        (doc.date && doc.date.slice(0, 4)) || (doc.nreg.split('/')[1] || String(year)),
        10
      );
      for (const item of items) {
        const nomName = toNominativePersonName(item.n);
        const nomAward = normalizeAwardName(item.a);
        const nomPos = toNominativePosition(item.p);
        const nomGrounds = item.g ? normalizeTypo(item.g) : undefined;
        const depMatches = findRnboMatches(nomName, rnboIndex, {
          position: nomPos || item.p || '',
          decreeYear,
        });

        const normalized = {
          n: nomName,
          a: nomAward,
          c: categorizeAwardName(nomAward),
          d: item.d,
        };
        if (nomPos) normalized.p = nomPos;
        if (nomGrounds) normalized.g = nomGrounds;
        if (item.pm) normalized.pm = 1;
        if (depMatches.length > 0) {
          normalized.dep = depMatches;
          rnboMatchedAwardsCount++;
        }

        personItems.push(normalized);
      }
    } else if (doc.category === 'award_unit') {
      const units = parseUnitDecree(rawText, doc);
      if (units.length === 0) {
        zeroExtracted.push({ nreg: doc.nreg, category: doc.category, nazva: doc.nazva });
      }
      for (const u of units) {
        unitItems.push({
          ...u,
          unit: toNominativeUnitName(u.unit),
          grounds: u.grounds ? normalizeTypo(u.grounds) : '',
        });
      }
    } else if (doc.category === 'award_place') {
      const place = parsePlaceDecree(rawText, doc);
      placeItems.push({
        ...place,
        recipient: toNominativePlaceRecipient(place.recipient),
        grounds: place.grounds ? normalizeTypo(place.grounds) : '',
      });
    }
  }

  // Sort units and places by decreeDate desc
  unitItems.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));
  placeItems.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));

  // Build level-2 award catalog grouped by category, sorted by count desc
  const catAwardCounts = {};
  for (const it of personItems) {
    if (!catAwardCounts[it.c]) catAwardCounts[it.c] = new Map();
    const m = catAwardCounts[it.c];
    m.set(it.a, (m.get(it.a) || 0) + 1);
  }
  const awardCatalog = {};
  for (const [cat, map] of Object.entries(catAwardCounts)) {
    awardCatalog[cat] = [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk'))
      .map(([name, count]) => ({ name, count }));
  }

  const updatedAt = formatDateUa(new Date().toISOString().slice(0, 10));
  const rnboAsOfRaw = deprivations.asOfDate || '2026-12-31';
  const rnboAsOfDate = formatDateUa(rnboAsOfRaw);

  mkdirSync(publicDataDir, { recursive: true });
  mkdirSync(srcDataDir, { recursive: true });

  // Compact public dataset for Tab 1 client-side search (RNBO matches embedded as `dep`)
  writeFileSync(
    join(publicDataDir, `awards-${year}.json`),
    JSON.stringify({
      year,
      updatedAt,
      rnboAsOf: rnboAsOfRaw,
      decreesCount: Object.keys(decreesMap).length,
      count: personItems.length,
      decrees: decreesMap,
      items: personItems,
    }),
    'utf8'
  );

  // Build-time summary imported by Astro (includes SSR units, places, and award catalog)
  const summary = {
    year,
    updatedAt,
    rnboAsOfDate,
    counts: {
      personDecrees: Object.keys(decreesMap).length,
      personAwards: personItems.length,
      unitAwards: unitItems.length,
      placeAwards: placeItems.length,
      rnboMatchedAwards: rnboMatchedAwardsCount,
      noTextCardsAllYears: noTextCards.count || 0,
    },
    awardCatalog,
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
      rnboMatchedAwards: rnboMatchedAwardsCount,
      uniqueAwardNames: Object.values(awardCatalog).reduce((s, arr) => s + arr.length, 0),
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
