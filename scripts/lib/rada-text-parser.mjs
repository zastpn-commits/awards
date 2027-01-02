/**
 * Parser for Verkhovna Rada Presidential award decree plain-text files (.txt).
 * Handles:
 * - Standard single-line person entries ("SURNAME Given Patronymic — position")
 * - 4-line tabular blocks ("SURNAME\nGiven Patronymic\n—\nposition", e.g. 124/2026, 373/2026, 375/2026)
 * - Single-person inline decrees (Hero of Ukraine, individual orders/distinctions)
 * - Multi-person comma-separated laureates (Shevchenko/Dovzhenko prizes, e.g. 220/2026, 935/2026)
 * - Collective works with sub-grounds (Paton prize, e.g. 1136/2026)
 * - Posthumous markers "(посмертно)"
 * - Military unit honors ("За мужність та відвагу")
 * - City/community/nation honors ("Місто-герой України", "Місто-рятівник", etc.)
 */

import { extractPlaceAwardType } from './rada-classifier.mjs';
import { isKnownGivenName } from './uk-nominative.mjs';

const DASH_ONLY_RE = /^[\u2014\u2013\-–—]+$/;
const DASH_SEP_RE = /\s+[\u2014\u2013\-]\s+/;
const POSTHUMOUS_RE = /\(\s*посмертно\s*\)?/i;
const POSTHUMOUS_REPLACE_RE = /\(\s*посмертно\s*\)?/gi;

// ALL-CAPS surname (Cyrillic, allowing hyphen, apostrophe, spaces for compound surnames like "ДЕ ЛА КРУС")
const UPPER_SURNAME_LINE_RE =
  /^[А-ЯІЇЄҐA-Z][А-ЯІЇЄҐA-Z'’ʼ\-]+(?:\s+[А-ЯІЇЄҐA-Z][А-ЯІЇЄҐA-Z'’ʼ\-]+){0,2}$/;

// Inline person start: SURNAME Given [Patronymic]
const PERSON_LINE_RE =
  /^(?:[\u2014\u2013\-•]\s*)?([А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,}(?:\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,})?)\s+([А-ЯІЇЄҐ][а-яіїєґ'’ʼ]+(?:-[А-ЯІЇЄҐа-яіїєґ][а-яіїєґ'’ʼ]+)*(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ]+(?:-[А-ЯІЇЄҐа-яіїєґ][а-яіїєґ'’ʼ]+)*){0,3})(.*)$/;

// Non-person ALL-CAPS tokens (acronyms, agencies, award keywords, Roman numerals)
const NON_PERSON_UPPER_RE =
  /^(?:УКРАЇНИ|ПРЕЗИДЕНТА|ЗБРОЙНИХ|НАЦІОНАЛЬНОЇ|ДЕРЖАВНОЇ|КАБІНЕТУ|МІНІСТЕРСТВУ|ВЕРХОВНОЇ|КОМІТЕТУ|ГЕРОЙ|ОРДЕН|МЕДАЛ|ХРЕСТ|ЗАСЛУЖЕНИЙ|НАРОДНИЙ|МАТИ|США|НАН|НАНУ|АМН|МНС|ДСНС|ЗСУ|МВС|СБУ|НГУ|ДПСУ|НАБУ|САП|ДБР|БЕБ|ЦВК|КСУ|НБУ|МОЗ|МОН|МЗС|ВРП|КПІ|ТОВ|АТ|ДУ|КЗ|НТУУ|УЄФА|ФІФА|НАТО|ООН|ЄС|І|ІІ|ІІІ|I|II|III|IV|V|VI|VII|VIII|IX|X)$/i;

// Non-award trailing administrative clauses
const ADMIN_CLAUSE_RE =
  /^(?:\d+\.\s*)?(?:Установити\s+розмір|Цей\s+Указ\s+набирає\s+чинності|Кабінету\s+Міністрів|Міністерству\s+)/i;

// Regional or branch subheaders inside award decrees (not person names)
const SUBHEADER_RE =
  /^(?:по\s+.+області|по\s+(?:м\.|місту)\s*Києву|у\s+(?:Збройних\s+Силах|Національній\s+гвардії|Державній\s+прикордонній|Службі\s+безпеки|Національній\s+поліції|Державній\s+службі|Державній\s+спеціальній|Управлінні\s+державної|Головному\s+управлінні))/i;

function cleanText(s) {
  return String(s || '')
    .replace(/\u00a0/g, ' ')
    .replace(/([А-ЯІЇЄҐа-яіїєґ])`([А-ЯІЇЄҐа-яіїєґ])/g, '$1’$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTrailingPunct(s) {
  return cleanText(s).replace(/[.;,:\s]+$/, '').trim();
}

export function categorizeAwardName(awardName) {
  const a = (awardName || '').toLowerCase();
  if (a.includes('герой україни') || a.includes('золота зірка') || a.includes('орден держави')) {
    return 'hero';
  }
  if (a.includes('премі')) return 'prize';
  if (a.includes('почесне звання') || a.includes('мати-героїня') || a.includes('заслужен') || a.includes('народн')) {
    return 'title';
  }
  if (a.includes('відзнак') || a.includes('хрест бойових заслуг') || a.includes('майбутнє україни') || a.includes('золоте серце') || a.includes('національна легенда')) {
    return 'distinction';
  }
  if (a.includes('орден')) return 'order';
  if (a.includes('медал')) return 'medal';
  return 'other';
}

function normalizeAwardLabel(raw) {
  let s = cleanText(raw)
    .replace(/^\d+\.\s*/, '')
    .replace(/^(?:Нагородити(?:\s+|(?=орденом|медаллю|відзнакою))|Присвоїти\s+|Присудити\s+|Відзначити\s+)/i, '')
    .replace(/[:;.]+$/, '')
    .trim();
  // Capitalize first letter nicely
  if (s.length > 0) {
    s = s[0].toUpperCase() + s.slice(1);
  }
  return s;
}

function extractBodyLines(rawText) {
  const lines = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => cleanText(l))
    .filter(Boolean);

  // Trim footer starting at "Президент України" (alone or followed by signature like "Президент України В.ЯНУКОВИЧ")
  const footerIdx = lines.findIndex((l) =>
    /^Президент\s+України(?:\s+[А-ЯІЇЄҐ]\.\s*[А-ЯІЇЄҐ'’ʼ\-]+)?$/i.test(l)
  );
  const content = footerIdx >= 0 ? lines.slice(0, footerIdx) : lines;

  // Find "постановляю:"
  const postIdx = content.findIndex((l) => /постановляю\s*:?$/i.test(l));
  let grounds = '';
  let body = content;

  if (postIdx >= 0) {
    // Grounds is usually line(s) right before/at postIdx, after the decree title (index 2)
    const preambleLines = content.slice(Math.min(3, postIdx), postIdx + 1);
    grounds = cleanText(preambleLines.join(' '))
      .replace(/,?\s*постановляю\s*:?$/i, '')
      .trim();
    body = content.slice(postIdx + 1);
  }

  return { grounds, body };
}

/**
 * Parses a military unit honor decree ("За мужність та відвагу").
 */
export function parseUnitDecree(rawText, meta) {
  const { grounds, body } = extractBodyLines(rawText);
  const units = [];

  for (const line of body) {
    if (ADMIN_CLAUSE_RE.test(line)) continue;
    const m =
      /Відзначити\s+почесною\s+відзнакою\s+[«"„“']?\s*За\s+мужність\s+та\s+відвагу\s*[»"”']?\s+(.+)/i.exec(
        line
      );
    if (m) {
      const rest = stripTrailingPunct(m[1]);
      // Skip list-intro lines like "такі військові частини Повітряних Сил Збройних Сил України:"
      if (rest && rest !== ':' && !/^такі\s+військові\s+частини/i.test(rest)) {
        units.push(rest);
      }
      continue;
    }
    if (/^такі\s+військові\s+частини/i.test(line)) continue;
    // Bullet or continuation unit line when header ended with ":"
    if (
      units.length === 0 &&
      !/^Відзначити/i.test(line) &&
      /(бригад|полк|батальйон|загін|центр|дивізіон|командування|корпус|управління|крило|частин|військов|флот|ескадриль)/i.test(
        line
      )
    ) {
      units.push(stripTrailingPunct(line.replace(/^[\u2014\u2013\-•]\s*/, '')));
    } else if (
      /^(?:\d+\.\s*|[\u2014\u2013\-•]\s*)?(?:\d+\s+|окрем|національн|прикордон|військов)/i.test(
        line
      ) &&
      !line.startsWith('Цей Указ')
    ) {
      // Multi-unit decree where lines list units after "Відзначити почесною відзнакою ...:"
      const cleaned = stripTrailingPunct(line.replace(/^(?:\d+\.\s*|[\u2014\u2013\-•]\s*)/, ''));
      if (cleaned && !units.includes(cleaned)) {
        units.push(cleaned);
      }
    }
  }

  return units.map((unit) => ({
    unit,
    decreeNumber: meta.nreg,
    decreeDate: meta.date,
    decreeUrl: meta.url,
    grounds,
  }));
}

/**
 * Parses a city / community / nation honor decree.
 */
export function parsePlaceDecree(rawText, meta) {
  const { grounds, body } = extractBodyLines(rawText);
  const awardType = extractPlaceAwardType(meta.nazva) || 'Почесна відзнака Президента України';
  let recipient = '';

  for (const line of body) {
    if (ADMIN_CLAUSE_RE.test(line)) continue;
    const m =
      /(?:Присвоїти|Відзначити)\s+почесн(?:у|ою)\s+відзнак(?:у|ою)\s+[«"„“']?(?:Місто-герой\s+України|Місто-рятівник|Громада-рятівник|Вдячність\s+Українського\s+народу)[»"”']?\s+(.+)/i.exec(
        line
      );
    if (m) {
      recipient = stripTrailingPunct(m[1]);
      break;
    }
  }

  if (!recipient) {
    // Fallback to title
    const tm =
      /[«"„“']?(?:Місто-герой\s+України|Місто-рятівник|Громада-рятівник|Вдячність\s+Українського\s+народу)[»"”']?\s+(.+)/i.exec(
        meta.nazva || ''
      );
    if (tm) recipient = stripTrailingPunct(tm[1]);
  }

  // Capitalize first letter of recipient ("місту Запоріжжя" -> "Місту Запоріжжя")
  if (recipient) {
    recipient = recipient[0].toUpperCase() + recipient.slice(1);
  }

  return {
    awardType,
    recipient: recipient || meta.nazva,
    decreeNumber: meta.nreg,
    decreeDate: meta.date,
    decreeUrl: meta.url,
    grounds,
  };
}

const PROTOCOL_PREFIX_RE =
  /^(?:Його|Її)\s+(?:Королівськ(?:у|ої)\s+)?(?:Величність|Високоповажність|Високість|Святість|Блаженство)\s+/i;

const HONORIFIC_TITLE_RE =
  /^(?:пана|пані|принца|принцесу|султана|шейха|еміра)\s+/i;

const ROYAL_ROLE_PREFIX_RE =
  /^([Кк]ороля|[Кк]оролеву)\s+([А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+)?)\s+/;

const AWARD_INLINE_SUFFIX_RE =
  /^(.*?(?:(?:I{1,3}|IV|V|[І]{1,3}|[І]V)\s+ступеня|Свободи|Галицького|Україні|Вітчизни|життя|звитягу|\d{4}\s+року|(?:заслуги|Ольги|Мудрого|Хмельницького|«[^»]+»|"[^"]+")(?:\s+(?:I{1,3}|IV|V|[І]{1,3}|[І]V)\s+ступеня)?))\s+(.+)$/i;

function isAllCapsOrRomanToken(tok) {
  if (!tok) return false;
  if (/^(?:X{0,2}(?:IX|IV|V?I{0,3})|[ІХ]{1,4})$/.test(tok)) return true;
  const letters = tok.replace(/[^А-ЯІЇЄҐа-яіїєґ]/g, '');
  return letters.length >= 1 && letters === letters.toUpperCase();
}

function normalizeForeignNameOrder(rawName) {
  const cleaned = stripTrailingPunct(rawName);
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return cleaned;

  // Keep original order if ALL tokens are ALL-CAPS/Roman (monarchs & Eastern names:
  // "КАРЛА XVI ГУСТАВА", "АБДАЛЛУ II БІН АЛЬ-ХУСЕЙНА", "ХУ ЦЗІНЬТАО", "ДІМІТРІСА ХРІСТОФІАСА")
  if (tokens.every(isAllCapsOrRomanToken)) {
    return cleaned;
  }

  // If ends with 1–2 ALL-CAPS surname tokens preceded by Title-Case given names
  // (e.g. "Лєха КАЧИНСЬКОГО", "Едварда ФЕНЕХА АДАМІ", "Луіса Інасіо Лулу да СІЛВУ"),
  // move [particle] + SURNAME to front for consistent alphabetical sorting.
  const m =
    /^(.+?)\s+((?:(?:да|де|ді|ван|фон|дос|дела|ла|ле)\s+)?[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{2,}(?:\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{2,})?)$/.exec(
      cleaned
    );
  if (m && !isAllCapsOrRomanToken(m[1].split(/\s+/)[0])) {
    return `${m[2]} ${m[1]}`.trim();
  }

  return cleaned;
}

function isAwardHeaderLine(line) {
  return /^(?:\d+\.\s*)?(?:Нагородити(?:\s+|(?=орденом|медаллю|відзнакою))|Присвоїти\s+|Присудити\s+)/i.test(line);
}

function isLikelyPersonStartLine(line, nextLine = '') {
  if (!line) return false;
  const firstToken = line.replace(/^[\u2014\u2013\-•]\s*/, '').split(/\s+/)[0] || '';
  if (NON_PERSON_UPPER_RE.test(firstToken)) return false;
  if (UPPER_SURNAME_LINE_RE.test(line)) return true;
  if (PERSON_LINE_RE.test(line)) return true;
  if (/^(?:Фон|Ван|Де|Да|Ді|Дос|Ла|Ле|Аль|Ель|Абу)\s+[А-ЯІЇЄҐA-Z]{2,}/u.test(line)) return true;
  // Foreign "Given SURNAME" on one line (e.g. "Матеуша МОРАВЕЦЬКОГО\n-\nГолову..." in 380/2022)
  if (/^[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+)?\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{2,}$/.test(line)) {
    return true;
  }
  // Rare Title-Case surname on its own line (e.g. "Андрєєва\nСергія Ігоровича\n—\n..." in 262/2026)
  if (
    /^[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]{1,}$/.test(line) &&
    nextLine &&
    /^[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+){0,2}$/.test(nextLine)
  ) {
    return true;
  }
  return false;
}

function isQuotedAllCapsTitle(line) {
  return /^[«"„“][А-ЯІЇЄҐ\s’'«»"\-–—,()]+[»"”][.,;:]?$/.test(line) && line.length >= 6;
}

function isQuotedAwardSubtitle(line) {
  return (
    /^[«"„“][^»"”]{4,85}[»"”][.,;:]?$/.test(line) &&
    !DASH_SEP_RE.test(line)
  );
}

function parsePositionAndPosthumous(rawPos) {
  let pos = cleanText(rawPos);
  const posthumous = POSTHUMOUS_RE.test(pos);
  pos = pos.replace(POSTHUMOUS_REPLACE_RE, '').trim();
  pos = stripTrailingPunct(pos).replace(/^[\u2014\u2013\-]\s*/, '').trim();
  return { position: pos || undefined, posthumous };
}

/**
 * Extracts multiple laureates from a single paragraph like Shevchenko (220/2026) or Dovzhenko (935/2026) prizes.
 */
function extractInlinePeopleFromClause(text, currentAward, subGrounds, meta, sectionPosthumous = false) {
  const results = [];
  // Split off trailing ", – за ..." or "– за ..." work description if present
  let workGrounds = subGrounds;
  let peoplePart = text;
  const workMatch = /(?:,\s*|\s+)[\u2014\u2013\-]\s+(за\s+.+)$/i.exec(text);
  if (workMatch) {
    workGrounds = stripTrailingPunct(workMatch[1]);
    peoplePart = text.slice(0, workMatch.index).trim();
  }

  // Match all occurrences of ALL-CAPS SURNAME + Given [+ Patronymic]
  const re =
    /([А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,}(?:\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,})?)\s+([А-ЯІЇЄҐ][а-яіїєґ'’ʼ]+(?:-[А-ЯІЇЄҐа-яіїєґ][а-яіїєґ'’ʼ]+)*(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ]+(?:-[А-ЯІЇЄҐа-яіїєґ][а-яіїєґ'’ʼ]+)*){0,2})/g;

  const matches = [];
  let m;
  while ((m = re.exec(peoplePart)) !== null) {
    const surname = m[1];
    if (NON_PERSON_UPPER_RE.test(surname)) {
      continue;
    }
    matches.push({
      index: m.index,
      end: m.index + m[0].length,
      name: `${surname} ${m[2]}`.trim(),
    });
  }

  if (matches.length === 0) return results;

  // Detect prefix-role format ("режисерці ЖУРБІ ..., оператору ЛЮБАРСЬКОМУ ...")
  // vs postfix-role format ("ГАУК ..., ЛІСОВІЙ ..., кураторам виставки")
  const textBeforeFirst = peoplePart.slice(0, matches[0].index).trim();
  const textAfterLast = peoplePart.slice(matches[matches.length - 1].end).replace(/^[,;.\s]+/, '').trim();
  const isPrefixRoleList =
    matches.length > 1 && textBeforeFirst.length > 0 && textAfterLast.length === 0;

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const prevEnd = i === 0 ? 0 : matches[i - 1].end;
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : peoplePart.length;

    const before = peoplePart.slice(prevEnd, cur.index);
    const after = peoplePart.slice(cur.end, nextStart);

    let rawPos = '';
    if (isPrefixRoleList) {
      if (i === 0) {
        const roleM = /(?:[\u2014\u2013\-:]\s*)([^,:;\u2014\u2013]+)$/.exec(before);
        rawPos = roleM ? roleM[1] : before;
      } else {
        const roleM = /(?:[,;]\s*|\s+та\s+|\s+і\s+)([^,;]+)$/.exec(before);
        rawPos = roleM ? roleM[1] : before;
      }
    } else if (DASH_SEP_RE.test(after)) {
      rawPos = after.replace(/^\s*[\u2014\u2013\-]\s*/, '').replace(/[,;.]\s*$/, '');
    } else if (/^\s*,\s*[^,]+/.test(after)) {
      rawPos = after.replace(/^\s*,\s*/, '').replace(/[,;.]\s*$/, '');
    } else if (matches.length === 1) {
      rawPos = after;
    }

    const { position, posthumous } = parsePositionAndPosthumous(
      (rawPos || '') + (POSTHUMOUS_RE.test(after) ? ' (посмертно)' : '')
    );

    results.push({
      n: cur.name,
      a: currentAward,
      c: categorizeAwardName(currentAward),
      p: position,
      g: workGrounds || undefined,
      d: meta.nreg,
      pm: posthumous || sectionPosthumous ? 1 : undefined,
    });
  }

  // In postfix-role group lists ("ГАУК ..., ГРОЗОВСЬКІЙ ..., ЛІСОВІЙ ..., кураторам виставки"),
  // propagate shared group role backward to preceding members without an individual role.
  if (!isPrefixRoleList && results.length > 1) {
    let sharedRole = undefined;
    for (let i = results.length - 1; i >= 0; i--) {
      if (results[i].p) {
        sharedRole = results[i].p;
      } else if (sharedRole) {
        results[i].p = sharedRole;
      }
    }
  }

  return results;
}

/**
 * Parses a person-award Presidential decree into structured recipient entries.
 */
export function parsePersonDecree(rawText, meta) {
  const { grounds, body } = extractBodyLines(rawText);
  const items = [];

  let currentAward = normalizeAwardLabel(meta.nazva);
  let subGrounds = '';
  let sectionPosthumous = false;
  let i = 0;

  while (i < body.length) {
    const line = body[i];

    if (ADMIN_CLAUSE_RE.test(line)) {
      i++;
      continue;
    }

    if (SUBHEADER_RE.test(line)) {
      i++;
      continue;
    }

    // Collective work sub-header (e.g. Paton Prize 1136/2026: "– за роботу ...")
    if (/^(?:[\u2014\u2013\-]\s*)?за\s+роботу\s+/i.test(line)) {
      subGrounds = stripTrailingPunct(line.replace(/^[\u2014\u2013\-]\s*/, ''));
      i++;
      continue;
    }

    // Check if this is an award header line
    if (isAwardHeaderLine(line)) {
      subGrounds = '';
      sectionPosthumous = false;

      // Protocol / royal / diplomatic inline decree:
      // e.g. "Нагородити орденом ... Його Королівську Величність АБДАЛЛУ II БІН АЛЬ-ХУСЕЙНА - Короля ..."
      // or "Нагородити орденом Свободи Його Величність Короля Швеції КАРЛА XVI ГУСТАВА."
      // or "Нагородити орденом ... пана АВАНА ХАДЖІ МОХД ЮСОФА - Міністра ..."
      const protoLineMatch = AWARD_INLINE_SUFFIX_RE.exec(line);
      if (
        protoLineMatch &&
        (PROTOCOL_PREFIX_RE.test(protoLineMatch[2]) || HONORIFIC_TITLE_RE.test(protoLineMatch[2]))
      ) {
        currentAward = normalizeAwardLabel(protoLineMatch[1]);
        let rest = protoLineMatch[2].trim();
        let prefixRole = '';

        // Strip protocol address ("Його Королівську Величність", "Її Високоповажність", etc.)
        rest = rest.replace(PROTOCOL_PREFIX_RE, '').trim();
        // Capture royal role before name if present ("Короля Швеції", "Королеву Швеції")
        const royalRoleM = ROYAL_ROLE_PREFIX_RE.exec(rest);
        if (royalRoleM) {
          prefixRole = `${royalRoleM[1]} ${royalRoleM[2]}`.trim();
          rest = rest.slice(royalRoleM[0].length).trim();
        }
        // Strip honorific title ("пана", "Принца", "Султана", "шейха", etc.)
        rest = rest.replace(HONORIFIC_TITLE_RE, '').trim();

        const dashIdx = rest.search(/\s+[\u2014\u2013\-]\s+/);
        let namePart = rest;
        let posPart = prefixRole;
        if (dashIdx > 0) {
          namePart = rest.slice(0, dashIdx).trim();
          posPart = rest.slice(dashIdx).replace(/^\s*[\u2014\u2013\-]\s+/, '').trim();
        }

        const normalizedName = normalizeForeignNameOrder(namePart);
        const { position, posthumous } = parsePositionAndPosthumous(posPart || '');
        if (normalizedName) {
          items.push({
            n: normalizedName,
            a: currentAward,
            c: categorizeAwardName(currentAward),
            p: position,
            g: subGrounds || undefined,
            d: meta.nreg,
            pm: posthumous ? 1 : undefined,
          });
          i++;
          continue;
        }
      }

      // Does this line ALSO contain an inline recipient?
      // e.g. "Присвоїти звання Герой України з удостоєнням ордена \"Золота Зірка\" СИДОРОВУ Максиму Ігоровичу — капітану поліції (посмертно)."
      // or "1. Присудити Державну премію ... творчому колективу – режисерці ЖУРБІ Ользі ..."
      const inlineMatch =
        /([А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,})\s+([А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+){0,2})/.exec(
          line
        );

      // Avoid matching "УКРАЇНИ ..." or Roman numerals "III ступеня" as a person!
      const isRealInlinePerson =
        inlineMatch && !NON_PERSON_UPPER_RE.test(inlineMatch[1]);

      if (isRealInlinePerson) {
        // Award name is everything before the person (or before "творчому колективу")
        const cutIdx = line.search(/творчому\s+колективу/i);
        const awardPart = line.slice(0, cutIdx > 0 ? cutIdx : inlineMatch.index);
        currentAward = normalizeAwardLabel(awardPart);

        const peopleSlice = line.slice(cutIdx > 0 ? cutIdx : inlineMatch.index);
        const extracted = extractInlinePeopleFromClause(
          peopleSlice,
          currentAward,
          subGrounds,
          meta,
          POSTHUMOUS_RE.test(awardPart)
        );
        items.push(...extracted);
        i++;
        continue;
      }

      // Foreign leader inline decree: "Нагородити орденом Свободи Бориса ДЖОНСОНА - Прем'єр-міністра..."
      // Split award prefix first (supporting both Latin and Cyrillic I/І), then match name case-sensitively
      // so lowercase "ступеня" or "(посмертно)" can never be captured as a surname.
      const awardSplitMatch = AWARD_INLINE_SUFFIX_RE.exec(line);
      const foreignNameMatch = awardSplitMatch
        ? /^([А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+)?)\s+([А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{2,}(?:\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{2,})?)(.*)$/.exec(
            awardSplitMatch[2].trim()
          )
        : null;
      if (foreignNameMatch && !NON_PERSON_UPPER_RE.test(foreignNameMatch[2])) {
        currentAward = normalizeAwardLabel(awardSplitMatch[1]);
        const { position, posthumous } = parsePositionAndPosthumous(foreignNameMatch[3] || '');
        items.push({
          n: `${foreignNameMatch[2]} ${foreignNameMatch[1]}`.trim(),
          a: currentAward,
          c: categorizeAwardName(currentAward),
          p: position,
          g: subGrounds || undefined,
          d: meta.nreg,
          pm: posthumous || POSTHUMOUS_RE.test(awardSplitMatch[1]) ? 1 : undefined,
        });
        i++;
        continue;
      }

      // Single-person inline decree with Title-Case name (e.g. 388/2018, 407/2017, 463/2021)
      // or single ALL-CAPS ecclesiastical name with parenthetical surname (e.g. 1/2019 "ВАРФОЛОМІЯ (АРХОНДОНІСА)")
      const titleCaseInlineMatch =
        /^(.*?(?:(?:[IІ]{1,3}|[IІ]V|V)\s+ступеня|Свободи|Галицького|Україні|Вітчизни|життя|звитягу|\d{4}\s+року|(?:заслуги|Ольги|Мудрого|Хмельницького|«[^»]+»|"[^"]+")(?:\s+(?:[IІ]{1,3}|[IІ]V|V)\s+ступеня)?))\s+(.+?)\s+[\u2014\u2013\-]\s+(.+)$/i.exec(
          line
        );
      if (titleCaseInlineMatch) {
        const awardPart = titleCaseInlineMatch[1];
        const rawPersonSegment = cleanText(titleCaseInlineMatch[2]);
        const afterDash = titleCaseInlineMatch[3];

        // Extract trailing 2-3 capitalized words (with optional parenthetical alias), ALL-CAPS Eastern name (e.g. "ЧЕ ЙОНГ ГЮ"),
        // "NAME (SURNAME)", or single ALL-CAPS ecclesiastical/monarch name (e.g. "ФЕОДОРА II", "КАРЛА XVI ГУСТАВА")
        const ecclM =
          /^([А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,}(?:\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,}){1,3})$/.exec(rawPersonSegment) ||
          /([А-ЯІЇЄҐ]{3,}(?:\s+(?:X{0,2}(?:IX|IV|V?I{0,3})|[ІХ]{1,4}))?\s*\([А-ЯІЇЄҐ'’ʼ\-]{2,}\))$/.exec(rawPersonSegment) ||
          /([А-ЯІЇЄҐ]{3,}(?:\s+(?:X{0,2}(?:IX|IV|V?I{0,3})|[ІХ]{1,4}))(?:\s+[А-ЯІЇЄҐ'’ʼ\-]{2,})*)$/.exec(rawPersonSegment) ||
          /([А-ЯІЇЄҐ]{3,})$/.exec(rawPersonSegment);
        const nameTailM =
          ecclM ||
          /([А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+){1,2}(?:\s*\([^)]+\))?)$/.exec(rawPersonSegment);
        if (nameTailM) {
          currentAward = normalizeAwardLabel(awardPart);
          const prefixRole = rawPersonSegment
            .slice(0, nameTailM.index)
            .replace(/[,;:\s]+$/, '')
            .trim();
          const isGroundsAfterDash = /^за\s+/i.test(afterDash);
          const { position, posthumous } = parsePositionAndPosthumous(
            isGroundsAfterDash ? prefixRole : afterDash
          );
          const workGrounds = isGroundsAfterDash ? stripTrailingPunct(afterDash) : subGrounds;
          items.push({
            n: nameTailM[1].trim(),
            a: currentAward,
            c: categorizeAwardName(currentAward),
            p: position || undefined,
            g: workGrounds || undefined,
            d: meta.nreg,
            pm: posthumous ? 1 : undefined,
          });
          i++;
          continue;
        }
      }

      // Pure award header line
      sectionPosthumous = POSTHUMOUS_RE.test(line);
      currentAward = normalizeAwardLabel(line);
      // If next line is a quoted title/distinction subtitle (ALL-CAPS like «ЗАСЛУЖЕНИЙ ...» or Title-Case like "Національна легенда України"), merge it!
      if (i + 1 < body.length && (isQuotedAllCapsTitle(body[i + 1]) || isQuotedAwardSubtitle(body[i + 1]))) {
        const titlePart = cleanText(body[i + 1]);
        if (POSTHUMOUS_RE.test(titlePart)) sectionPosthumous = true;
        currentAward = `${currentAward} ${titlePart}`.trim();
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    // Standalone quoted ALL-CAPS honorific title (e.g. multiple titles in one decree:
    // «ЗАСЛУЖЕНИЙ АРТИСТ УКРАЇНИ», «НАРОДНИЙ АРТИСТ УКРАЇНИ»)
    if (isQuotedAllCapsTitle(line)) {
      currentAward = `Почесне звання ${cleanText(line)}`;
      subGrounds = '';
      sectionPosthumous = POSTHUMOUS_RE.test(line);
      i++;
      continue;
    }

    // Check Pattern D: Tabular block (1 to 4 name/marker lines followed by standalone dash "—" and position line)
    // Handles standard 4-line blocks (124/2026), 5-line posthumous blocks ("SURNAME\nGiven\n(посмертно)\n—\nrank"),
    // split 3-line names ("ЖЕРЕБЕЦЬКОГО\nОлега-Володимира\nАндрійовича\n—\nсолдата"),
    // multi-line compound surnames ("ВАН ЗУЙЛЕНА\nВАН НЮВЕЛЬТА\nЕврарда\n-\n..."),
    // ecclesiastical names ("ДУМЕНКА\nСергія Петровича\n(ЕПІФАНІЯ)\n—\n..."),
    // and 1-line names before dash ("Фон ГАБСБУРГА-ЛОТРІНҐЕНА ...\n-\n...").
    let tabularDashIdx = -1;
    if (isLikelyPersonStartLine(line, body[i + 1] || '')) {
      for (let k = i + 1; k <= Math.min(i + 4, body.length - 1); k++) {
        const candidate = body[k];
        if (DASH_ONLY_RE.test(candidate)) {
          tabularDashIdx = k;
          break;
        }
        if (
          isAwardHeaderLine(candidate) ||
          ADMIN_CLAUSE_RE.test(candidate) ||
          SUBHEADER_RE.test(candidate) ||
          isQuotedAllCapsTitle(candidate) ||
          /^(?:[\u2014\u2013\-]\s*)?за\s+роботу\s+/i.test(candidate)
        ) {
          break;
        }
      }
    }

    if (tabularDashIdx > i) {
      const nameLines = body.slice(i, tabularDashIdx);
      const nameJoined = cleanText(nameLines.join(' '));
      let nextIdx = tabularDashIdx + 1;
      const posLines = [];
      while (nextIdx < body.length) {
        const cand = body[nextIdx];
        if (
          !cand ||
          DASH_ONLY_RE.test(cand) ||
          isAwardHeaderLine(cand) ||
          ADMIN_CLAUSE_RE.test(cand) ||
          SUBHEADER_RE.test(cand) ||
          isQuotedAllCapsTitle(cand) ||
          /^(?:[\u2014\u2013\-]\s*)?за\s+роботу\s+/i.test(cand) ||
          isLikelyPersonStartLine(cand, body[nextIdx + 1] || '')
        ) {
          break;
        }
        posLines.push(cand);
        nextIdx++;
      }
      const rawPos = posLines.join(' ');
      const hasPm = POSTHUMOUS_RE.test(nameJoined) || POSTHUMOUS_RE.test(rawPos) || sectionPosthumous;
      const fullName = stripTrailingPunct(nameJoined.replace(POSTHUMOUS_REPLACE_RE, ''));
      const { position } = parsePositionAndPosthumous(rawPos);

      items.push({
        n: fullName,
        a: currentAward,
        c: categorizeAwardName(currentAward),
        p: position,
        g: subGrounds || undefined,
        d: meta.nreg,
        pm: hasPm ? 1 : undefined,
      });
      i = nextIdx;
      continue;
    }

    // Pattern E: Legacy 1991-2011 VRU 2-column ASCII table format:
    // "БОГДАНОВА - головного тренера хокейного\nАнатолія Васильовича клубу ..."
    // or merged on 1 line: "БУБКУ - президента Національного олімпійського Сергія Назаровича комітету України"
    const legacyTwoColMatch =
      /^([А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,}(?:\s+[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{1,})?)\s+[\u2014\u2013\-]\s+(.+)$/.exec(
        line
      );
    if (
      legacyTwoColMatch &&
      !/^(?:УКРАЇНИ|ПРЕЗИДЕНТА|ЗБРОЙНИХ|НАЦІОНАЛЬНОЇ|ДЕРЖАВНОЇ|США|НАН|ЗСУ|І|ІІ|ІІІ|IV|V)$/i.test(
        legacyTwoColMatch[1]
      )
    ) {
      const surname = legacyTwoColMatch[1].trim();
      let posPart = legacyTwoColMatch[2].trim();
      let givenPart = '';
      let nextIdx = i + 1;

      // Case 1: Next line starts with Given + Patronymic (and optional position continuation starting with uppercase or lowercase)
      const PAT_SUFFIX_RE =
        /(?:ович[ауі]?|евич[ауі]?|євич[ауі]?|йович[ауі]?|іч[ауі]?|ич[ауі]?|івн[аиуі]|ївн[аиуі]|овн[аиуі]|євн[аиуі]|евн[аиуі]|ічн[аиуі]|огли|кизи|гизи)$/i;

      if (nextIdx < body.length) {
        const nextLine = body[nextIdx];
        if (
          !isAwardHeaderLine(nextLine) &&
          !ADMIN_CLAUSE_RE.test(nextLine) &&
          !SUBHEADER_RE.test(nextLine) &&
          !isQuotedAllCapsTitle(nextLine) &&
          !/^[А-ЯІЇЄҐ]{2,}\s+[\u2014\u2013\-]\s+/.test(nextLine)
        ) {
          // Match strictly 2 words first (Given + Patronymic) so trailing capitalized org names stay in position!
          // Allow uppercase after hyphen for compound given names like "Петра-Іосифа Петровича".
          const twoWordM =
            /^([А-ЯІЇЄҐ][А-ЯІЇЄҐа-яіїєґ'’ʼ\-]+)\s+([А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+)(?:[.,;]?)(?:\s+(.*))?$/.exec(
              nextLine
            );
          const particleGivenM =
            /^((?:да|де|ді|ван|фон)\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+)?)(?:[.,;]?)(?:\s+(.*))?$/i.exec(
              nextLine
            );
          const singleGivenM =
            /^([А-ЯІЇЄҐ][А-ЯІЇЄҐа-яіїєґ'’ʼ\-]+)(?:[.,;]?)(?:\s+(.*))?$/.exec(nextLine);
          const oneWordOnlyM =
            /^([А-ЯІЇЄҐ][А-ЯІЇЄҐа-яіїєґ'’ʼ\-]+(?:\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+)?)[.,;]?$/.exec(nextLine);

          if (twoWordM && (PAT_SUFFIX_RE.test(twoWordM[2]) || !twoWordM[3])) {
            givenPart = `${twoWordM[1]} ${twoWordM[2]}`.trim();
            if (twoWordM[3]) {
              posPart = `${posPart} ${twoWordM[3].trim()}`.trim();
            }
            nextIdx++;
          } else if (particleGivenM) {
            givenPart = particleGivenM[1].trim();
            if (particleGivenM[2]) {
              posPart = `${posPart} ${particleGivenM[2].trim()}`.trim();
            }
            nextIdx++;
          } else if (singleGivenM && isKnownGivenName(singleGivenM[1])) {
            givenPart = singleGivenM[1].trim();
            if (singleGivenM[2]) {
              posPart = `${posPart} ${singleGivenM[2].trim()}`.trim();
            }
            nextIdx++;
          } else if (oneWordOnlyM) {
            givenPart = oneWordOnlyM[1].trim();
            nextIdx++;
          }
        }
      }

      // Consume any trailing wrapped continuation lines of position
      while (nextIdx < body.length) {
        const cand = body[nextIdx];
        if (
          !cand ||
          DASH_ONLY_RE.test(cand) ||
          isAwardHeaderLine(cand) ||
          ADMIN_CLAUSE_RE.test(cand) ||
          SUBHEADER_RE.test(cand) ||
          isQuotedAllCapsTitle(cand) ||
          /^[А-ЯІЇЄҐ]{2,}(?:\s+[А-ЯІЇЄҐ]{2,})?\s+[\u2014\u2013\-]\s+/.test(cand) ||
          isLikelyPersonStartLine(cand, body[nextIdx + 1] || '')
        ) {
          break;
        }
        posPart = `${posPart} ${cand}`.trim();
        nextIdx++;
      }

      // Case 2: Given + Patronymic (including hyphenated like "Петра-Іосифа Петровича") got merged inside posPart
      if (!givenPart) {
        const embeddedM =
          /(?:^|[\s,])([А-ЯІЇЄҐ][А-ЯІЇЄҐа-яіїєґ'’ʼ\-]+\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+(?:ович[ауі]?|евич[ауі]?|євич[ауі]?|йович[ауі]?|іч[ауі]?|ич[ауі]?|івн[аиуі]|ївн[аиуі]|овн[аиуі]|євн[аиуі]|евн[аиуі]|ічн[аиуі]))(?=\s|[.,;]|$)/.exec(
            posPart
          );
        if (embeddedM) {
          givenPart = embeddedM[1].trim();
          const cutStart = embeddedM.index + (embeddedM[0].startsWith(',') ? 1 : 0);
          posPart = (
            posPart.slice(0, cutStart) +
            ' ' +
            posPart.slice(embeddedM.index + embeddedM[0].length)
          )
            .replace(/\s+/g, ' ')
            .trim();
        }
      }

      // Case 3: Single known given name merged inside posPart (e.g. "мати п'яти дітей, с. Тереблече Марії Глибоцького району")
      if (!givenPart) {
        const capRe = /(?:^|[\s,])([А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]{2,})(?=\s|[.,;]|$)/g;
        let cm;
        while ((cm = capRe.exec(posPart)) !== null) {
          const word = cm[1];
          const beforeSlice = posPart.slice(Math.max(0, cm.index - 18), cm.index);
          if (/(?:імені|ім\.|м\.|с\.|смт\.?|«|"|„|“)\s*$/i.test(beforeSlice)) continue;
          if (isKnownGivenName(word)) {
            givenPart = word;
            const cutStart = cm.index + (cm[0].startsWith(',') ? 1 : 0);
            posPart = (posPart.slice(0, cutStart) + ' ' + posPart.slice(cm.index + cm[0].length))
              .replace(/\s+/g, ' ')
              .trim();
            break;
          }
        }
      }

      const fullName = givenPart ? `${surname} ${givenPart}` : surname;
      const { position, posthumous } = parsePositionAndPosthumous(posPart);
      items.push({
        n: stripTrailingPunct(fullName.replace(POSTHUMOUS_REPLACE_RE, '')),
        a: currentAward,
        c: categorizeAwardName(currentAward),
        p: position,
        g: subGrounds || undefined,
        d: meta.nreg,
        pm: posthumous || POSTHUMOUS_RE.test(fullName) || sectionPosthumous ? 1 : undefined,
      });
      i = nextIdx;
      continue;
    }

    // Also handle 2-line block without dash: [i] SURNAME, [i+1] Given Patronymic
    // (with optional trailing "(посмертно)" and/or lowercase rank/position line when decree omitted "—")
    if (
      UPPER_SURNAME_LINE_RE.test(line) &&
      i + 1 < body.length &&
      /^[А-ЯІЇЄҐA-Z][а-яіїєґa-z'’ʼ\-]+(?:\s+[А-ЯІЇЄҐA-Z][а-яіїєґa-z'’ʼ\-]+){0,2}(?:\s*\(посмертно\))?[.,;]?$/.test(
        body[i + 1]
      )
    ) {
      const givenLine = body[i + 1];
      let hasPm = POSTHUMOUS_RE.test(givenLine);
      let nextIdx = i + 2;
      const extraPos = [];
      while (nextIdx < body.length) {
        const cand = body[nextIdx];
        if (/^\(\s*посмертно\s*\)[.,;]?$/i.test(cand)) {
          hasPm = true;
          nextIdx++;
          continue;
        }
        if (
          /^[а-яіїєґ]/.test(cand) &&
          !isAwardHeaderLine(cand) &&
          !ADMIN_CLAUSE_RE.test(cand) &&
          !SUBHEADER_RE.test(cand) &&
          !/^(?:[\u2014\u2013\-]\s*)?за\s+роботу\s+/i.test(cand)
        ) {
          extraPos.push(cand);
          nextIdx++;
          continue;
        }
        break;
      }
      const fullName = stripTrailingPunct(
        `${line} ${givenLine.replace(POSTHUMOUS_RE, '')}`
      );
      const { position, posthumous } = parsePositionAndPosthumous(extraPos.join(' '));
      items.push({
        n: fullName,
        a: currentAward,
        c: categorizeAwardName(currentAward),
        p: position,
        g: subGrounds || undefined,
        d: meta.nreg,
        pm: hasPm || posthumous || sectionPosthumous ? 1 : undefined,
      });
      i = nextIdx;
      continue;
    }

    // Check Pattern C: Multi-person line OR prize laureate line with "– за ..." work grounds
    const upperMatches = (
      line.match(/[А-ЯІЇЄҐ][А-ЯІЇЄҐ'’ʼ\-]{2,}\s+[А-ЯІЇЄҐ][а-яіїєґ'’ʼ\-]+/g) || []
    ).filter((m) => !NON_PERSON_UPPER_RE.test(m.split(/\s+/)[0]));
    const hasWorkGrounds = /(?:,\s*|\s+)[\u2014\u2013\-]\s+за\s+/i.test(line);
    if (upperMatches.length >= 2 || (upperMatches.length >= 1 && hasWorkGrounds)) {
      const extracted = extractInlinePeopleFromClause(
        line,
        currentAward,
        subGrounds,
        meta,
        sectionPosthumous
      );
      if (extracted.length > 0) {
        items.push(...extracted);
        i++;
        continue;
      }
    }

    // Check Pattern E: Single-line entry ("SURNAME Given Patronymic — position")
    const pm = PERSON_LINE_RE.exec(line);
    if (pm) {
      const surname = pm[1];
      const given = pm[2];
      const rest = pm[3] || '';
      const fullName = cleanText(`${surname} ${given}`).replace(POSTHUMOUS_RE, '').trim();
      const { position, posthumous } = parsePositionAndPosthumous(rest);

      // Guard against false positives like "І. ..." or "УКРАЇНИ ..." or "ДСНС України"
      if (!NON_PERSON_UPPER_RE.test(surname)) {
        items.push({
          n: fullName,
          a: currentAward,
          c: categorizeAwardName(currentAward),
          p: position,
          g: subGrounds || undefined,
          d: meta.nreg,
          pm: posthumous || POSTHUMOUS_RE.test(given) || sectionPosthumous ? 1 : undefined,
        });
        i++;
        continue;
      }
    }

    // Unrecognized line — skip (e.g., introductory note or category label)
    i++;
  }

  return { grounds, items };
}
