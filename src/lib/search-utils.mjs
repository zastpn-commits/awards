/**
 * Shared Ukrainian name normalization & case-insensitive / declension-tolerant search helpers.
 * Used both in build-time indexing and in client-side search.
 */

const APOSTROPHE_RE = /['’‘ʼʹ`´]/g;
const PUNCT_RE = /[^\p{L}\p{N}\s-]+/gu;
const MULTI_SPACE_RE = /\s+/g;

export function normalizeText(value) {
  if (!value) return '';
  return String(value)
    .toLowerCase()
    .replace(APOSTROPHE_RE, '')
    .replace(PUNCT_RE, ' ')
    .replace(MULTI_SPACE_RE, ' ')
    .trim();
}

/**
 * Light Ukrainian stemmer for person names (surnames, given names, patronymics)
 * so nominative queries ("Петренко Олександр Іванович") match accusative
 * ("ПЕТРЕНКА Олександра Івановича") and dative ("ПЕТРЕНКУ Олександру Івановичу")
 * forms from Presidential decrees.
 */
const UK_ENDINGS = [
  // Patronymics
  'овичеві', 'євичеві', 'йовичеві',
  'овичові', 'євичові',
  'овича', 'овичу', 'ович',
  'євича', 'євичу', 'євич',
  'йовича', 'йовичу', 'йович',
  'івною', 'ївною', 'овною',
  'івну', 'івні', 'івна', 'івни',
  'ївну', 'ївні', 'ївна', 'ївни',
  'овну', 'овні', 'овна', 'овни',
  // Adjectival & long surname endings
  'ському', 'цькому', 'зькому',
  'ського', 'цького', 'зького',
  'ською', 'цькою', 'зькою',
  'ській', 'цькій', 'зькій',
  'ський', 'цький', 'зький',
  'ська', 'цька', 'зька',
  'ську', 'цьку', 'зьку',
  'ому', 'ого', 'ові', 'еві', 'єві',
  'ою', 'ею', 'єю', 'ієві', 'ієм', 'ія', 'ію', 'ій', 'ий', 'ої', 'їй',
  // Common noun endings (1-2 chars)
  'ам', 'ям', 'ом', 'ем', 'єм',
  'а', 'я', 'у', 'ю', 'о', 'е', 'є', 'и', 'і', 'ї', 'ь', 'й',
];

const PALATAL_PAIRS = new Set(['г:з', 'з:г', 'к:ц', 'ц:к', 'х:с', 'с:х']);

function stemsCompatible(qStem, tStem) {
  if (tStem === qStem || tStem.startsWith(qStem)) return true;
  if (
    qStem.length >= 3 &&
    qStem.length === tStem.length &&
    qStem.slice(0, -1) === tStem.slice(0, -1) &&
    PALATAL_PAIRS.has(`${qStem.slice(-1)}:${tStem.slice(-1)}`)
  ) {
    return true;
  }
  return false;
}

export function stemUkToken(token) {
  if (!token || token.length < 4) return token;
  for (const ending of UK_ENDINGS) {
    if (token.endsWith(ending) && token.length - ending.length >= 3) {
      return token.slice(0, token.length - ending.length);
    }
  }
  return token;
}

export function tokenizeForSearch(text) {
  const norm = normalizeText(text);
  if (!norm) return [];
  return norm.split(/[\s-]+/).filter(Boolean);
}

/**
 * Returns true when the normalized query contains at least `minChars`
 * alphanumeric characters (ignoring punctuation, spaces, and hyphens).
 */
export function hasMinimumQueryLength(query, minChars = 2) {
  const tokens = tokenizeForSearch(query);
  let total = 0;
  for (const t of tokens) total += t.length;
  return total >= minChars;
}

/**
 * Checks whether all query tokens match the target tokens
 * (exact prefix match on raw token OR stem prefix match for tokens >= 3 chars).
 */
export function matchesQueryTokens(queryTokens, targetTokens, targetStems) {
  if (queryTokens.length === 0) return true;
  for (const qt of queryTokens) {
    const qStem = stemUkToken(qt);
    let found = false;
    for (let i = 0; i < targetTokens.length; i++) {
      const tt = targetTokens[i];
      if (tt.startsWith(qt) || (qt.length >= 3 && tt.includes(qt))) {
        found = true;
        break;
      }
      if (qStem.length >= 3) {
        const ts = targetStems[i];
        if (stemsCompatible(qStem, ts)) {
          found = true;
          break;
        }
      }
    }
    if (!found) return false;
  }
  return true;
}

/**
 * Formats YYYY-MM-DD into DD.MM.YYYY for display.
 */
export function formatDateUa(isoDate) {
  if (!isoDate) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate));
  if (!m) return String(isoDate);
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/**
 * Builds canonical zakon.rada.gov.ua URL for a Presidential decree number like "124/2026".
 */
export function buildDecreeUrl(decreeNumber) {
  if (!decreeNumber) return null;
  const clean = String(decreeNumber).trim();
  const m = /^(\d+)\/(\d{4})$/.exec(clean);
  if (!m) return null;
  return `https://zakon.rada.gov.ua/laws/show/${m[1]}/${m[2]}`;
}

/**
 * Builds a compact numbered pagination sequence with 'ellipsis' markers.
 * Example for (5, 424): [1, 'ellipsis', 4, 5, 6, 'ellipsis', 424].
 */
export function buildPaginationModel(currentPage, totalPages) {
  if (!totalPages || totalPages <= 1) return [];
  const curr = Math.max(1, Math.min(currentPage, totalPages));
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const left = Math.max(2, curr - 1);
  const right = Math.min(totalPages - 1, curr + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}
