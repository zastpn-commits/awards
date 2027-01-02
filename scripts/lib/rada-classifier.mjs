/**
 * Classifier for Presidential decrees from Verkhovna Rada open data (doc.txt).
 */

export const AWARD_KLASY = new Set([
  '530', '531', '532', '533', '534', '535', '536', '537',
  '538', '539', '540', '541', '542', '543', '544',
]);

export const NO_TEXT_NPIX = new Set(['3', '7', '26']);

const CANDIDATE_TITLE_RE =
  /(нагород|звання|герой\s+україни|відзнак|премі[їюя]|почесн|орден|медал|за\s+мужність\s+та\s+відвагу|місто-герой|місто-рятівник|громада-рятівник|вдячність\s+українського\s+народу)/i;

const AMENDMENT_RE = /^Про\s+внесення\s+змін/i;

const NORMATIVE_OR_EXCLUDED_RE =
  /^(Питання\s|Про\s+встановлення\s|Про\s+заснування\s|Про\s+затвердження\s|Про\s+відомчі\s+заохочувальні\s+відзнаки|Про\s+орден\s|Про\s+відзнаку\s+Президента\s+України\s|Про\s+почесну\s+відзнаку\s|Про\s+призначення\s+стипендій|Про\s+присво[єс]ння\s+(?:.+\s+)?(військового|спеціального)\s+звання|Про\s+присво[єс]ння\s+(?:.+\s+)?дипломатичного\s+рангу|Про\s+присво[єс]ння\s+почесного\s+найменування|Про\s+комісію\s|Про\s+Комітет\s)/i;

const UNIT_AWARD_RE =
  /^Про\s+(відзначення|присво[єс]ння)\s+почесно[юї]\s+відзнак(?:ою|и)\s+[«"„“']?За\s+мужність\s+та\s+відвагу[»"”']?/i;

const PLACE_AWARD_RE =
  /^Про\s+(присво[єс]ння|відзначення)\s+почесно[їю]\s+відзнак(?:и|ою)\s+[«"„“']?(Місто-герой\s+України|Місто-рятівник|Громада-рятівник|Вдячність\s+Українського\s+народу)[»"”']?/i;

const GROUP_AWARD_RE =
  /^(?:Про\s+нагородження\s+(?:ювілейною\s+медаллю|пам['’]ятним\s+знаком)|Про\s+встановлення\s+відзнаки\s+Президента\s+України\s*[-–—]\s*(?:ювілейної\s+медалі|пам['’]ятної\s+медалі|медалі)\s+[«"„“']?(?:70\s+років|60\s+років|25\s+років\s+виведення|Захиснику\s+Вітчизни)|Про\s+відзнаку\s+Президента\s+України\s+[«"„“']?(?:За\s+оборону\s+України|За\s+участь\s+в\s+антитерористичній\s+операції|За\s+гуманітарну\s+участь\s+в\s+антитерористичній\s+операції|За\s+участь\s+у\s+ліквідації\s+наслідків\s+аварії\s+на\s+Чорнобильській\s+АЕС))/i;

const GROUP_EXCLUDED_SUFFIX_RE = /\((?:Малюнок|Бланк)/i;

const PERSON_AWARD_RE =
  /^(Про\s+відзначення\s+(?:державними\s+)?нагородами\s+України|Про\s+нагородження\s|Про\s+присво[єс]ння\s+(?:.+\s+)?звання\s+Герой\s+України|Про\s+присво[єс]ння\s+(?:.+\s+)?почесн(?:ого|их)\s+зван(?:ня|ь)|Про\s+присудження\s+(Національної|Державної)\s+премії\s+України|Про\s+відзначення\s+відзнакою\s+Президента\s+України)/i;

/**
 * Parses a single tab-separated line from doc.txt (no header row).
 */
export function parseDocLine(line) {
  if (!line) return null;
  const cols = line.split('\t');
  if (cols.length < 9) return null;
  const [dokid, nreg, nazva, status, typesRaw, organsRaw, klasyRaw, npix, datred] = cols;
  const types = typesRaw ? typesRaw.split('|').filter(Boolean) : [];
  const organs = organsRaw ? organsRaw.split('|').filter(Boolean) : [];
  const klasy = klasyRaw ? klasyRaw.split('|').filter(Boolean) : [];

  const presEntry = organs.find((e) => e.startsWith('4:'));
  let date = null;
  let number = null;
  if (presEntry) {
    const parts = presEntry.split(':');
    if (parts[1] && /^\d{8}$/.test(parts[1])) {
      date = `${parts[1].slice(0, 4)}-${parts[1].slice(4, 6)}-${parts[1].slice(6, 8)}`;
    }
    number = parts[2] || nreg;
  }

  return {
    dokid,
    nreg,
    nazva: (nazva || '').trim(),
    status,
    types,
    isPresidentialDecree: types.includes('3') && Boolean(presEntry),
    date,
    year: date ? Number(date.slice(0, 4)) : null,
    number,
    klasy,
    npix,
    datred,
  };
}

export function isAwardCandidate(doc) {
  if (!doc || !doc.isPresidentialDecree) return false;
  if (doc.klasy.some((k) => AWARD_KLASY.has(k))) return true;
  return CANDIDATE_TITLE_RE.test(doc.nazva);
}

/**
 * Classifies a Presidential decree into:
 * - 'award_person'
 * - 'award_unit'
 * - 'award_place'
 * - 'award_group'
 * - 'award_amendment'
 * - 'normative_or_other'
 */
export function classifyDecree(doc) {
  const title = (doc.nazva || '').trim();
  const types = doc.types || [];

  if (AMENDMENT_RE.test(title)) {
    return 'award_amendment';
  }

  if (GROUP_AWARD_RE.test(title) && !GROUP_EXCLUDED_SUFFIX_RE.test(title)) {
    return 'award_group';
  }

  // Secondary normative doc types (11=Положення, 14=Статут, 168=Склад) indicate normative acts
  if (types.some((t) => t === '11' || t === '14' || t === '168')) {
    return 'normative_or_other';
  }

  if (NORMATIVE_OR_EXCLUDED_RE.test(title)) {
    return 'normative_or_other';
  }

  if (PLACE_AWARD_RE.test(title)) {
    return 'award_place';
  }

  if (UNIT_AWARD_RE.test(title)) {
    return 'award_unit';
  }

  if (PERSON_AWARD_RE.test(title)) {
    return 'award_person';
  }

  return 'normative_or_other';
}

export function extractPlaceAwardType(title) {
  const m =
    /[«"„“']?(Місто-герой\s+України|Місто-рятівник|Громада-рятівник|Вдячність\s+Українського\s+народу)[»"”']?/i.exec(
      title || ''
    );
  return m ? m[1] : null;
}

export function extractGroupAwardName(title) {
  const t = (title || '').trim();
  const cleaned = t
    .replace(/^Про\s+нагородження\s+ювілейною\s+медаллю\s+/i, 'Ювілейна медаль ')
    .replace(/^Про\s+нагородження\s+пам['’]ятним\s+знаком\s+/i, 'Пам’ятний знак ')
    .replace(/^Про\s+встановлення\s+відзнаки\s+Президента\s+України\s*[-–—]\s*ювілейної\s+медалі\s+/i, 'Відзнака Президента України — ювілейна медаль ')
    .replace(/^Про\s+встановлення\s+відзнаки\s+Президента\s+України\s*[-–—]\s*пам['’]ятної\s+медалі\s+/i, 'Відзнака Президента України — пам’ятна медаль ')
    .replace(/^Про\s+встановлення\s+відзнаки\s+Президента\s+України\s*[-–—]\s*медалі\s+/i, 'Відзнака Президента України — медаль ')
    .replace(/^Про\s+відзнаку\s+Президента\s+України\s+/i, 'Відзнака Президента України ');
  return cleaned || t;
}
