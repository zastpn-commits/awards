import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeNregFilename } from './fetch-rada.mjs';
import { classifyDecree, extractGroupAwardName } from './lib/rada-classifier.mjs';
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
    const primaryToks = nameTokens(rec.name);
    const primaryHasPatronymic = primaryToks.length >= 3;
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
        } else if (!primaryHasPatronymic) {
          // Only match 2-token RNBO records against 3-token awardees when the RNBO person truly lacks a patronymic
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

function discoverCatalogYears() {
  if (!existsSync(rawDir)) return [];
  return readdirSync(rawDir)
    .map((f) => /^catalog-(\d{4})\.json$/.exec(f))
    .filter(Boolean)
    .map((m) => Number.parseInt(m[1], 10))
    .sort((a, b) => b - a);
}

export function buildAllData({ years = null } = {}) {
  const targetYears =
    Array.isArray(years) && years.length > 0 ? [...years].sort((a, b) => b - a) : discoverCatalogYears();
  if (targetYears.length === 0) {
    throw new Error(`No catalog-YYYY.json files found in ${rawDir}. Run scripts/fetch-rada.mjs first.`);
  }

  const deprivationsPath = join(rawDir, 'deprivations.json');
  const deprivations = existsSync(deprivationsPath)
    ? JSON.parse(readFileSync(deprivationsPath, 'utf8'))
    : { count: 0, activeCount: 0, asOfDate: '2026-12-31', items: [] };

  const rnboIndex = buildRnboIndex(deprivations.items || []);

  const noTextPath = join(rawDir, 'no-text-cards.json');
  const noTextCards = existsSync(noTextPath)
    ? JSON.parse(readFileSync(noTextPath, 'utf8'))
    : { count: 0 };

  const updatedAt = formatDateUa(new Date().toISOString().slice(0, 10));
  const rnboAsOfRaw = deprivations.asOfDate || '2026-12-31';
  const rnboAsOfDate = formatDateUa(rnboAsOfRaw);

  mkdirSync(publicDataDir, { recursive: true });
  mkdirSync(srcDataDir, { recursive: true });

  const allUnits = [];
  const allPlaces = [];
  const allGroups = [];
  const missingTexts = [];
  const zeroExtracted = [];
  const catAwardCounts = {};
  const yearStats = {};
  let totalPersonDecrees = 0;
  let totalPersonAwards = 0;
  let rnboMatchedAwardsCount = 0;

  for (const yr of targetYears) {
    const catalogPath = join(rawDir, `catalog-${yr}.json`);
    if (!existsSync(catalogPath)) {
      throw new Error(`Catalog not found: ${catalogPath}.`);
    }
    const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
    const decreesMap = {};
    const personItems = [];
    let yrUnits = 0;
    let yrPlaces = 0;
    let yrGroups = 0;
    let yrRnbo = 0;

    for (const doc of catalog.items) {
      const effectiveCategory = classifyDecree(doc);

      if (effectiveCategory === 'award_group') {
        const awardName = normalizeTypo(extractGroupAwardName(doc.nazva));
        const titleNorm = normalizeTypo(doc.nazva);
        allGroups.push({
          title: titleNorm,
          awardName,
          decreeNumber: doc.nreg,
          decreeDate: doc.date || '',
          decreeUrl: doc.url || `https://zakon.rada.gov.ua/laws/show/${doc.nreg}`,
        });
        yrGroups++;
        continue;
      }

      if (
        effectiveCategory !== 'award_person' &&
        effectiveCategory !== 'award_unit' &&
        effectiveCategory !== 'award_place'
      ) {
        continue;
      }

      const txtPath = join(textsDir, safeNregFilename(doc.nreg));
      if (!existsSync(txtPath)) {
        missingTexts.push({
          year: yr,
          nreg: doc.nreg,
          category: effectiveCategory,
          npix: doc.npix,
          nazva: doc.nazva,
        });
        continue;
      }

      const rawText = readFileSync(txtPath, 'utf8');

      if (effectiveCategory === 'award_person') {
        const { grounds, items } = parsePersonDecree(rawText, doc);
        decreesMap[doc.nreg] = {
          dt: doc.date,
          g: grounds ? normalizeTypo(grounds) : undefined,
        };
        if (items.length === 0) {
          zeroExtracted.push({ year: yr, nreg: doc.nreg, category: doc.category, nazva: doc.nazva });
        }
        const decreeYear = Number.parseInt(
          (doc.date && doc.date.slice(0, 4)) || doc.nreg.split('/')[1] || String(yr),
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

          const category = categorizeAwardName(nomAward);
          const normalized = {
            n: nomName,
            a: nomAward,
            c: category,
            d: item.d,
          };
          if (nomPos) normalized.p = nomPos;
          if (nomGrounds) normalized.g = nomGrounds;
          if (item.pm) normalized.pm = 1;
          if (depMatches.length > 0) {
            normalized.dep = depMatches;
            rnboMatchedAwardsCount++;
            yrRnbo++;
          }

          if (!catAwardCounts[category]) catAwardCounts[category] = new Map();
          catAwardCounts[category].set(nomAward, (catAwardCounts[category].get(nomAward) || 0) + 1);

          personItems.push(normalized);
        }
      } else if (effectiveCategory === 'award_unit') {
        const units = parseUnitDecree(rawText, doc);
        if (units.length === 0) {
          zeroExtracted.push({ year: yr, nreg: doc.nreg, category: effectiveCategory, nazva: doc.nazva });
        }
        for (const u of units) {
          allUnits.push({
            ...u,
            unit: toNominativeUnitName(u.unit),
            grounds: u.grounds ? normalizeTypo(u.grounds) : '',
          });
          yrUnits++;
        }
      } else if (effectiveCategory === 'award_place') {
        const place = parsePlaceDecree(rawText, doc);
        allPlaces.push({
          ...place,
          recipient: toNominativePlaceRecipient(place.recipient),
          grounds: place.grounds ? normalizeTypo(place.grounds) : '',
        });
        yrPlaces++;
      }
    }

    const yrDecreesCount = Object.keys(decreesMap).length;
    totalPersonDecrees += yrDecreesCount;
    totalPersonAwards += personItems.length;
    yearStats[yr] = {
      personDecrees: yrDecreesCount,
      personAwards: personItems.length,
      unitAwards: yrUnits,
      placeAwards: yrPlaces,
      groupAwards: yrGroups,
      rnboMatchedAwards: yrRnbo,
    };

    // Per-year public chunk
    writeFileSync(
      join(publicDataDir, `awards-${yr}.json`),
      JSON.stringify({
        year: yr,
        updatedAt,
        rnboAsOf: rnboAsOfRaw,
        decreesCount: yrDecreesCount,
        count: personItems.length,
        decrees: decreesMap,
        items: personItems,
      }),
      'utf8'
    );
  }

  allUnits.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));
  allPlaces.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));
  allGroups.sort((a, b) => (b.decreeDate || '').localeCompare(a.decreeDate || ''));

  const awardCatalog = {};
  for (const [cat, map] of Object.entries(catAwardCounts)) {
    awardCatalog[cat] = [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk'))
      .map(([name, count]) => ({ name, count }));
  }

  const summary = {
    years: targetYears,
    year: targetYears[0],
    updatedAt,
    rnboAsOfDate,
    counts: {
      personDecrees: totalPersonDecrees,
      personAwards: totalPersonAwards,
      unitAwards: allUnits.length,
      placeAwards: allPlaces.length,
      groupAwards: allGroups.length,
      rnboMatchedAwards: rnboMatchedAwardsCount,
      noTextCardsAllYears: noTextCards.count || 0,
    },
    yearStats,
    awardCatalog,
    units: allUnits,
    places: allPlaces,
    groups: allGroups,
  };

  writeFileSync(join(srcDataDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');

  const qaReport = {
    generatedAt: new Date().toISOString(),
    years: targetYears,
    yearStats,
    extracted: {
      personDecrees: totalPersonDecrees,
      personAwards: totalPersonAwards,
      unitAwards: allUnits.length,
      placeAwards: allPlaces.length,
      groupAwards: allGroups.length,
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
