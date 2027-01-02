/**
 * Ukrainian nominative case normalizers for Presidential award decrees:
 * - normalizeAwardName: award titles in clean nominative with «» quotes and ’ apostrophes
 * - toNominativePersonName: person names (accusative/dative -> nominative Title Case)
 * - toNominativePosition: military/special ranks and common civilian roles
 * - toNominativeUnitName: military unit names (accusative/dative -> nominative)
 * - toNominativePlaceRecipient: city/community/nation recipients (dative -> nominative)
 */

const APOSTROPHE_RE = /['‘ʼʹ`]/g;

function normalizeQuotes(text) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '«') {
      depth++;
      out += depth === 1 ? '«' : '“';
      continue;
    }
    if (ch === '»') {
      if (depth > 1) {
        out += '”';
        depth--;
      } else {
        out += '»';
        depth = Math.max(0, depth - 1);
      }
      continue;
    }
    if (ch === '„' || ch === '“') {
      depth++;
      out += depth === 1 ? '«' : '“';
      continue;
    }
    if (ch === '”') {
      if (depth > 1) {
        out += '”';
        depth--;
      } else {
        out += '»';
        depth = Math.max(0, depth - 1);
      }
      continue;
    }
    if (ch === '"') {
      const prev = i > 0 ? text[i - 1] : '';
      const next = i + 1 < text.length ? text[i + 1] : '';
      const isOpening =
        depth === 0 ||
        ((!prev || /[\s(\[—–\-«„“]/.test(prev)) && Boolean(next) && !/[\s)\].,;:!?»”"]/.test(next));
      if (isOpening) {
        depth++;
        out += depth === 1 ? '«' : '“';
      } else {
        if (depth > 1) {
          out += '”';
          depth--;
        } else {
          out += '»';
          depth = Math.max(0, depth - 1);
        }
      }
      continue;
    }
    out += ch;
  }
  return out;
}

export function normalizeTypo(text) {
  if (!text) return '';
  let s = String(text)
    .replace(/\u00a0/g, ' ')
    .replace(APOSTROPHE_RE, '’')
    .replace(/\s+/g, ' ')
    .trim();
  s = normalizeQuotes(s);
  return s;
}

function capitalizeFirst(s) {
  if (!s) return '';
  return s[0].toUpperCase() + s.slice(1);
}

function isRomanNumeralToken(token) {
  if (!token) return false;
  const up = token.toUpperCase();
  if (/^(?:X{0,2}(?:IX|IV|V?I{0,3}))$/.test(up) && up.length > 0) return true;
  if (/^(?:[І]{2,3}|[І]V|V[І]{1,3}|[Х]V?[І]{0,3})$/.test(up)) return true;
  return false;
}

function normalizeRomanToken(token) {
  return token.toUpperCase().replace(/І/g, 'I').replace(/Х/g, 'X');
}

function titleCaseToken(token) {
  if (!token) return '';
  if (isRomanNumeralToken(token)) return normalizeRomanToken(token);
  // Preserve lowercase particles if explicitly handled outside, otherwise capitalize hyphenated parts
  return token
    .split('-')
    .map((part) => {
      if (!part) return part;
      const lower = part.toLowerCase();
      return lower[0].toUpperCase() + lower.slice(1);
    })
    .join('-');
}

// ============================================================================
// 1. Award Name Normalization
// ============================================================================

export function normalizeAwardName(rawAward) {
  if (!rawAward) return '';
  let s = normalizeTypo(rawAward)
    .replace(/[:;.–—\-]+$/, '')
    .replace(/\(\s*посмертно\s*\)?/gi, '')
    .replace(/’’/g, '«')
    .replace(/«\s*3а\s+/gi, '«За ')
    .replace(/\b3а\s+/gi, 'За ')
    .replace(/Хмельни-цького/gi, 'Хмельницького')
    .replace(/Украіні/gi, 'Україні')
    .replace(/\s+/g, ' ')
    .trim();

  // Fix Cyrillic/OCR Roman numerals before "ступеня" and missing space before "ступеня"
  s = s.replace(/(?:^|\s)([ІI]{1,3}|Ш|[ІI]V|IV|V)\s*ступеня/gi, (_, num) => {
    const up = num.toUpperCase();
    const latin = up === 'Ш' ? 'III' : up.replace(/І/g, 'I');
    return ` ${latin} ступеня`;
  });

  // Normalize instrumental / accusative / plural / typo prefixes to singular nominative
  s = s
    .replace(/^Про\s+присвоєння\s+(?:[А-ЯІЇЄҐ]\.\s*[А-ЯІЇЄҐа-яіїєґ'’ʼ\-]+\s+)?почесного\s+звання/iu, 'Почесне звання')
    .replace(/^Орден\s+орденом(?=\s|$)/iu, 'Орден')
    .replace(/^Орденом(?=\s|«|$)/iu, 'Орден ')
    .replace(/^Орданом(?=\s|«|$)/iu, 'Орден ')
    .replace(/^Медаллю(?=\s|«|$)/iu, 'Медаль ')
    .replace(/^Відзнакою\s+Президента\s+України(?=\s|$)/iu, 'Відзнака Президента України')
    .replace(/^Відзнакою(?=\s|$)/iu, 'Відзнака')
    .replace(/^Почесні\s+зван[ни]я(?=\s|$)/iu, 'Почесне звання')
    .replace(/^Почесним\s+званням(?=\s|$)/iu, 'Почесне звання')
    .replace(/^Національну\s+премію(?=\s|$)/iu, 'Національна премія')
    .replace(/^Державну\s+премію(?=\s|$)/iu, 'Державна премія')
    .replace(/^Премію(?=\s|$)/iu, 'Премія')
    .replace(/^«За\s+мужність»/iu, 'Орден «За мужність»')
    .replace(/^«За\s+заслуги»/iu, 'Орден «За заслуги»')
    .replace(/^Данила\s+Галицького$/iu, 'Орден Данила Галицького')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract degree if present anywhere (avoid \b after Cyrillic "ступеня")
  const degMatch = /(?:^|\s)(I{1,3}|IV|V)\s+ступеня(?=$|[\s,.;:–—\-])/i.exec(s);
  const degSuffix = degMatch ? ` ${degMatch[1].toUpperCase()} ступеня` : '';

  // 1. Canonical Hero of Ukraine
  if (/звання\s+геро[йя]\s+україни/i.test(s)) {
    if (/ордена\s+держави/i.test(s)) {
      return 'Звання Герой України з врученням ордена Держави';
    }
    return 'Звання Герой України з врученням ордена «Золота Зірка»';
  }

  // 2. Canonical Orders of Ukraine (strip accidental person/title tails)
  if (/орден/i.test(s)) {
    if (/свободи/i.test(s)) return 'Орден Свободи';
    if (/ярослава\s+мудрого/i.test(s)) return `Орден князя Ярослава Мудрого${degSuffix}`;
    if (/за\s+заслуги/i.test(s)) return `Орден «За заслуги»${degSuffix}`;
    if (/богдана\s+хмельницького/i.test(s)) return `Орден Богдана Хмельницького${degSuffix}`;
    if (/героїв\s+небесної\s+сотні/i.test(s)) return 'Орден Героїв Небесної Сотні';
    if (/за\s+мужність/i.test(s)) return `Орден «За мужність»${degSuffix}`;
    if (/княгині\s+ольги/i.test(s)) return `Орден княгині Ольги${degSuffix}`;
    if (/данила\s+галицького/i.test(s)) return 'Орден Данила Галицького';
    if (/доблесну\s+шахтарську\s+працю/i.test(s)) {
      return `Орден «За доблесну шахтарську працю»${degSuffix}`;
    }
  }

  // 3. Canonical Medals of Ukraine
  if (/медал/i.test(s) && !/ювілейн/i.test(s)) {
    if (/військову\s+службу/i.test(s)) return 'Медаль «За військову службу Україні»';
    if (/захиснику\s+вітчизни/i.test(s)) return 'Медаль «Захиснику Вітчизни»';
    if (/бездоганну\s+службу/i.test(s)) return `Медаль «За бездоганну службу»${degSuffix}`;
    if (/працю\s+[іта]+\s+звитягу/i.test(s)) return 'Медаль «За працю і звитягу»';
    if (/врятоване\s+життя/i.test(s)) return 'Медаль «За врятоване життя»';
  }

  // 4. Canonical Presidential Distinctions
  if (/відзнак/i.test(s) || /хрест\s+(?:бойових\s+заслуг|івана\s+мазепи)/i.test(s)) {
    if (/хрест\s+бойових\s+заслуг/i.test(s)) {
      return 'Відзнака Президента України «Хрест бойових заслуг»';
    }
    if (/хрест(?:ом)?\s+івана\s+мазепи/i.test(s)) {
      return 'Відзнака Президента України — Хрест Івана Мазепи';
    }
    if (/золоте\s+серце/i.test(s)) {
      return 'Відзнака Президента України «Золоте серце»';
    }
    if (/національна\s+легенда/i.test(s)) {
      return 'Відзнака Президента України «Національна легенда України»';
    }
    if (/майбутнє\s+україни/i.test(s)) {
      return 'Відзнака Президента України «Майбутнє України»';
    }
    if (/іменна\s+вогнепальна\s+зброя/i.test(s)) {
      return 'Відзнака «Іменна вогнепальна зброя»';
    }
    if (/20\s+років\s+незалежності/i.test(s)) {
      return 'Відзнака Президента України — ювілейна медаль «20 років незалежності України»';
    }
    if (/25\s+років\s+незалежності/i.test(s)) {
      return 'Відзнака Президента України — ювілейна медаль «25 років незалежності України»';
    }
  }

  // 5. Canonical State & National Prizes (strip year and accidental laureate tails)
  if (/премі/i.test(s)) {
    if (/тараса\s+шевченка/i.test(s)) return 'Національна премія України імені Тараса Шевченка';
    if (/бориса\s+патона/i.test(s)) return 'Національна премія України імені Бориса Патона';
    if (/олександра\s+довженка/i.test(s)) return 'Державна премія України імені Олександра Довженка';
    if (/галузі\s+науки\s+і\s+техніки/i.test(s)) {
      return 'Державна премія України в галузі науки і техніки';
    }
    if (/галузі\s+архітектури/i.test(s)) return 'Державна премія України в галузі архітектури';
    if (/галузі\s+освіти/i.test(s)) return 'Державна премія України в галузі освіти';
    s = s.replace(/\s+\d{4}\s+року.*$/i, '').trim();
  }

  // 6. Canonical Honorific Titles (fix VRU OCR typos & stray suffixes)
  if (/почесне\s+звання/i.test(s)) {
    if (/мати-героїня/i.test(s)) return 'Почесне звання «Мати-героїня»';
    const quotedM = /«([^»]+)»/.exec(s);
    if (quotedM) {
      let inner = quotedM[1].trim();
      // Merge accidental split quotes like «Заслужений працівник сільського» ГОСПОДАРСТВА УКРАЇНИ«
      if (/сільського$/i.test(inner) && /господарства/i.test(s)) {
        inner = 'Заслужений працівник сільського господарства України';
      }
      const lettersOnly = inner.replace(/[^А-ЯІЇЄҐа-яіїєґ]/g, '');
      if (lettersOnly.length >= 4 && lettersOnly === lettersOnly.toUpperCase()) {
        inner = inner.toLowerCase();
      }
      inner = inner
        .replace(/^заслуженим(?=\s|$)/i, 'Заслужений')
        .replace(/^залужений(?=\s|$)/i, 'Заслужений')
        .replace(/^заслуженний(?=\s|$)/i, 'Заслужений')
        .replace(/прашвник/gi, 'працівник')
        .replace(/працвник/gi, 'працівник')
        .replace(/мистетв/gi, 'мистецтв')
        .replace(/куль\s+тури/gi, 'культури')
        .replace(/фарма[цщ][їі]/gi, 'фармації')
        .replace(/сільськогогосподарства/gi, 'сільського господарства')
        .replace(/фізичної\s+культури\s+та\s+спорту/gi, 'фізичної культури і спорту')
        .replace(/україн[иі](?=$|\s)/gi, 'України')
        .trim();
      if (!/України$/i.test(inner) && /^(?:Заслужений|Народний)(?=\s|$)/i.test(inner)) {
        inner = `${inner} України`;
      }
      inner = capitalizeFirst(inner);
      return `Почесне звання «${inner}»`;
    }
  }

  return capitalizeFirst(s);
}

// ============================================================================
// 2. Person Name Nominative Converter
// ============================================================================

const FOREIGN_PARTICLES = new Set([
  'ван',
  'фон',
  'де',
  'да',
  'ді',
  'дос',
  'дела',
  'ла',
  'ле',
  'аль',
  'ель',
  'абу',
  'ібн',
  'бен',
  'бін',
  'бінт',
  'огли',
  'кизи',
  'гизи',
]);

const INDECLINABLE_MALE_GIVEN = new Set([
  'алі',
  'гіоргі',
  'маріо',
  'джованні',
  'матьйо',
  'феліпе',
  'едуардо',
  'закаріа',
  'родріґо',
  'родріго',
  'серхіо',
  'хосе',
  'рене',
  'пере',
  'онно',
  'гуто',
  'массімо',
  'філіппо',
  'роберто',
  'ріккардо',
  'гульєльмо',
  'леонардо',
  'феліче',
  'такеші',
  'петтері',
  'тімотті',
  'амангелді',
  'гаррі',
  'джеффрі',
  'ільмі',
  'нурі',
  'вєлі',
]);

// Given-name dictionary: keys are `m:form` or `f:form` (lowercase with ’ apostrophe)
const MALE_GIVEN_MAP = {
  // Core Ukrainian male names (acc + dat forms)
  олександра: 'Олександр', олександру: 'Олександр', олександрові: 'Олександр',
  сергія: 'Сергій', сергію: 'Сергій', сергієві: 'Сергій',
  андрія: 'Андрій', андрію: 'Андрій', андрієві: 'Андрій',
  володимира: 'Володимир', володимиру: 'Володимир', володимирові: 'Володимир',
  дмитра: 'Дмитро', дмитру: 'Дмитро', дмитрові: 'Дмитро', дмитрія: 'Дмитрій', дмитрію: 'Дмитрій',
  віталія: 'Віталій', віталію: 'Віталій',
  юрія: 'Юрій', юрію: 'Юрій', юрієві: 'Юрій',
  миколу: 'Микола', миколі: 'Микола',
  олега: 'Олег', олегу: 'Олег', олегові: 'Олег',
  ігоря: 'Ігор', ігорю: 'Ігор', ігореві: 'Ігор', ігора: 'Ігор', ігору: 'Ігор',
  івана: 'Іван', івану: 'Іван', іванові: 'Іван',
  олексія: 'Олексій', олексію: 'Олексій',
  романа: 'Роман', роману: 'Роман', романові: 'Роман',
  максима: 'Максим', максиму: 'Максим', максимові: 'Максим',
  василя: 'Василь', василю: 'Василь', василеві: 'Василь',
  михайла: 'Михайло', михайлу: 'Михайло', михайлові: 'Михайло',
  віктора: 'Віктор', віктору: 'Віктор', вікторові: 'Віктор',
  владислава: 'Владислав', владиславу: 'Владислав',
  руслана: 'Руслан', руслану: 'Руслан',
  євгенія: 'Євгеній', євгенію: 'Євгеній',
  євгена: 'Євген', євгену: 'Євген',
  павла: 'Павло', павлу: 'Павло', павлові: 'Павло',
  дениса: 'Денис', денису: 'Денис',
  анатолія: 'Анатолій', анатолію: 'Анатолій',
  вадима: 'Вадим', вадиму: 'Вадим',
  богдана: 'Богдан', богдану: 'Богдан',
  артема: 'Артем', артему: 'Артем', артемія: 'Артемій', артемію: 'Артемій',
  валерія: 'Валерій', валерію: 'Валерій',
  ярослава: 'Ярослав', ярославу: 'Ярослав',
  антона: 'Антон', антону: 'Антон',
  костянтина: 'Костянтин', костянтину: 'Костянтин',
  станіслава: 'Станіслав', станіславу: 'Станіслав',
  петра: 'Петро', петру: 'Петро', петрові: 'Петро',
  тараса: 'Тарас', тарасу: 'Тарас',
  вячеслава: 'Вячеслав', вячеславу: 'Вячеслав',
  'в’ячеслава': 'В’ячеслав', 'в’ячеславу': 'В’ячеслав',
  валентина: 'Валентин', валентину: 'Валентин',
  іллю: 'Ілля', іллі: 'Ілля',
  артура: 'Артур', артуру: 'Артур',
  леоніда: 'Леонід', леоніду: 'Леонід',
  геннадія: 'Геннадій', геннадію: 'Геннадій',
  едуарда: 'Едуард', едуарду: 'Едуард',
  кирила: 'Кирило', кирилу: 'Кирило', кирилові: 'Кирило',
  степана: 'Степан', степану: 'Степан',
  данила: 'Данило', данилу: 'Данило', даниїла: 'Даниїл', даниїлу: 'Даниїл', даніїла: 'Даніїл', даніїлу: 'Даніїл',
  назара: 'Назар', назару: 'Назар', назарія: 'Назарій', назарію: 'Назарій',
  ростислава: 'Ростислав', ростиславу: 'Ростислав',
  микиту: 'Микита', микиті: 'Микита', нікіту: 'Нікіта', нікіті: 'Нікіта',
  григорія: 'Григорій', григорію: 'Григорій',
  єгора: 'Єгор', єгору: 'Єгор',
  бориса: 'Борис', борису: 'Борис',
  святослава: 'Святослав', святославу: 'Святослав',
  федора: 'Федір', федору: 'Федір', федорові: 'Федір',
  мирослава: 'Мирослав', мирославу: 'Мирослав',
  марка: 'Марко', марку: 'Марко',
  тимофія: 'Тимофій', тимофію: 'Тимофій',
  георгія: 'Георгій', георгію: 'Георгій',
  семена: 'Семен', семену: 'Семен',
  'мар’яна': 'Мар’ян', 'мар’яну': 'Мар’ян', маряна: 'Марян',
  гліба: 'Гліб', глібу: 'Гліб',
  остапа: 'Остап', остапу: 'Остап',
  любомира: 'Любомир', любомиру: 'Любомир',
  олеся: 'Олесь', олесю: 'Олесь',
  леся: 'Лесь', лесю: 'Лесь',
  якова: 'Яків', якову: 'Яків', якові: 'Яків',
  аркадія: 'Аркадій', аркадію: 'Аркадій',
  арсенія: 'Арсеній', арсенію: 'Арсеній', арсена: 'Арсен', арсену: 'Арсен',
  матвія: 'Матвій', матвію: 'Матвій',
  захара: 'Захар', захару: 'Захар', захарія: 'Захарій',
  ігната: 'Ігнат', ігнатія: 'Ігнатій',
  саву: 'Сава', саві: 'Сава',
  кузьму: 'Кузьма', кузьмі: 'Кузьма',
  луку: 'Лука', луці: 'Лука',
  хому: 'Хома', хомі: 'Хома',
  лева: 'Лев', леву: 'Лев', левка: 'Левко', левку: 'Левко',
  всеволода: 'Всеволод', всеволоду: 'Всеволод',
  мстислава: 'Мстислав',
  броніслава: 'Броніслав',
  болеслава: 'Болеслав',
  зіновія: 'Зіновій', зіновію: 'Зіновій',
  зеновія: 'Зеновій', зеновію: 'Зеновій',
  йосипа: 'Йосип', йосипу: 'Йосип', йосифа: 'Йосиф', йосифу: 'Йосиф',
  адама: 'Адам', адаму: 'Адам',
  альберта: 'Альберт', альберту: 'Альберт',
  роберта: 'Роберт', роберту: 'Роберт',
  давида: 'Давид', давиду: 'Давид', давіда: 'Давід',
  тимура: 'Тимур', тимуру: 'Тимур', тімура: 'Тімур',
  рустама: 'Рустам', рустаму: 'Рустам',
  еміля: 'Еміль', емілю: 'Еміль',
  равіля: 'Равіль', равілю: 'Равіль',
  каміля: 'Каміль', камілю: 'Каміль',
  шаміля: 'Шаміль', шамілю: 'Шаміль',
  наїля: 'Наїль', наїлю: 'Наїль',
  віля: 'Віль', вілю: 'Віль',
  габріеля: 'Габріель', габріелю: 'Габріель',
  міхаеля: 'Міхаель', даніеля: 'Даніель', рафаеля: 'Рафаель',
  ісмаїла: 'Ісмаїл', ісмаїля: 'Ісмаїль',
  ібрагіма: 'Ібрагім', ібрагіму: 'Ібрагім',
  мустафу: 'Мустафа', мустафі: 'Мустафа',
  алі: 'Алі', гіоргі: 'Гіоргі', маріо: 'Маріо', джованні: 'Джованні',
  матьйо: 'Матьйо', феліпе: 'Феліпе', едуардо: 'Едуардо', закаріа: 'Закаріа',
  епіфанія: 'Епіфаній', михаїла: 'Михаїл',
  'дем’яна': 'Дем’ян', 'дем’яну': 'Дем’ян',
  'лук’яна': 'Лук’ян', 'лук’яну': 'Лук’ян',
  макара: 'Макар', макару: 'Макар',
  наума: 'Наум', платона: 'Платон', трохима: 'Трохим', юхима: 'Юхим',
  гаврила: 'Гаврило', панаса: 'Панас', омеляна: 'Омелян', єремія: 'Єремій',
  корнія: 'Корній', прокопа: 'Прокіп', савелія: 'Савелій', самуїла: 'Самуїл',
  сидора: 'Сидір', харитона: 'Харитон', ярему: 'Ярема', яремі: 'Ярема',
  радислава: 'Радислав', виталія: 'Виталій', дарія: 'Дарій', дарію: 'Дарій',
  іларіона: 'Іларіон', кліма: 'Клім', клима: 'Клим', лаврентія: 'Лаврентій',
  лазаря: 'Лазар', лазарю: 'Лазар', милона: 'Милон', нестора: 'Нестор',
  ореста: 'Орест', оресту: 'Орест', порфирія: 'Порфирій', радіона: 'Радіон',
  родіона: 'Родіон', родіону: 'Родіон', спартака: 'Спартак', тихона: 'Тихон',
  філіпа: 'Філіп', пилипа: 'Пилип', пилипу: 'Пилип', фелікса: 'Фелікс',
  януша: 'Януш', яна: 'Ян', яну: 'Ян',
  юліана: 'Юліан', юліану: 'Юліан',
};

const FEMALE_GIVEN_MAP = {
  наталії: 'Наталія', наталію: 'Наталія', наталі: 'Наталя', наталю: 'Наталя', наталці: 'Наталка', наталку: 'Наталка',
  тетяні: 'Тетяна', тетяну: 'Тетяна',
  ользі: 'Ольга', ольгу: 'Ольга',
  оксані: 'Оксана', оксану: 'Оксана',
  людмилі: 'Людмила', людмилу: 'Людмила',
  світлані: 'Світлана', світлану: 'Світлана',
  марії: 'Марія', марію: 'Марія',
  ірині: 'Ірина', ірину: 'Ірина',
  олені: 'Олена', олену: 'Олена',
  валентині: 'Валентина', валентину: 'Валентина',
  галині: 'Галина', галину: 'Галина',
  любові: 'Любов', любов: 'Любов',
  надії: 'Надія', надію: 'Надія',
  юлії: 'Юлія', юлію: 'Юлія',
  ганні: 'Ганна', ганну: 'Ганна', анні: 'Анна', анну: 'Анна',
  катерині: 'Катерина', катерину: 'Катерина',
  інні: 'Інна', інну: 'Інна',
  ларисі: 'Лариса', ларису: 'Лариса',
  анастасії: 'Анастасія', анастасію: 'Анастасія',
  вікторії: 'Вікторія', вікторію: 'Вікторія',
  марині: 'Марина', марину: 'Марина',
  вірі: 'Віра', віру: 'Віра',
  ніні: 'Ніна', ніну: 'Ніна',
  олесі: 'Олеся', олесю: 'Олеся',
  лесі: 'Леся', лесю: 'Леся',
  олександрі: 'Олександра', олександру: 'Олександра',
  аллі: 'Алла', аллу: 'Алла',
  лідії: 'Лідія', лідію: 'Лідія',
  'дар’ї': 'Дар’я', 'дар’ю': 'Дар’я', дарьї: 'Дар’я', дарью: 'Дар’я', дарії: 'Дарія', дарію: 'Дарія', дарині: 'Дарина', дарину: 'Дарина',
  тамарі: 'Тамара', тамару: 'Тамара',
  зої: 'Зоя', зою: 'Зоя',
  раїсі: 'Раїса', раїсу: 'Раїса',
  лілії: 'Лілія', лілію: 'Лілія',
  євгенії: 'Євгенія', євгенію: 'Євгенія',
  валерії: 'Валерія', валерію: 'Валерія',
  віталії: 'Віталія', віталію: 'Віталія',
  ярославі: 'Ярослава', ярославу: 'Ярослава',
  мирославі: 'Мирослава', мирославу: 'Мирослава',
  богдані: 'Богдана', богдану: 'Богдана',
  владиславі: 'Владислава', владиславу: 'Владислава',
  станіславі: 'Станіслава', станіславу: 'Станіслава',
  руслані: 'Руслана', руслану: 'Руслана',
  іванні: 'Іванна', іванну: 'Іванна',
  діані: 'Діана', діану: 'Діана',
  аліні: 'Аліна', аліну: 'Аліна',
  поліні: 'Поліна', поліну: 'Поліна',
  кристині: 'Кристина', кристину: 'Кристина',
  христині: 'Христина', христину: 'Христина',
  софії: 'Софія', софію: 'Софія',
  соломії: 'Соломія', соломію: 'Соломія',
  уляні: 'Уляна', уляну: 'Уляна',
  яні: 'Яна', яну: 'Яна',
  яніні: 'Яніна', яніну: 'Яніна',
  жанні: 'Жанна', жанну: 'Жанна',
  зінаїді: 'Зінаїда', зінаїду: 'Зінаїда',
  клавдії: 'Клавдія', клавдію: 'Клавдія',
  антоніні: 'Антоніна', антоніну: 'Антоніна',
  людмилі: 'Людмила',
  'мар’яні': 'Мар’яна', 'мар’яну': 'Мар’яна', маряні: 'Маряна', маряну: 'Маряна',
  'лук’яні': 'Лук’яна',
  анжелі: 'Анжела', анжелу: 'Анжела', анжеліці: 'Анжеліка', анжеліку: 'Анжеліка',
  вероніці: 'Вероніка', вероніку: 'Вероніка',
  моніці: 'Моніка', моніку: 'Моніка',
  кароліні: 'Кароліна', кароліну: 'Кароліна',
  каріні: 'Каріна', каріну: 'Каріна',
  регіні: 'Регіна', регіну: 'Регіна',
  інесі: 'Інеса', інесу: 'Інеса', інессі: 'Інесса', інессу: 'Інесса',
  алісі: 'Аліса', алісу: 'Аліса',
  таїсі: 'Таїса', таїсу: 'Таїса', таїсії: 'Таїсія', таїсію: 'Таїсія',
  василисі: 'Василиса', василису: 'Василиса', василині: 'Василина', василину: 'Василина',
  снежані: 'Снежана', сніжані: 'Сніжана', сніжану: 'Сніжана',
  мілані: 'Мілана', мілану: 'Мілана',
  кірі: 'Кіра', кіру: 'Кіра',
  єлизаветі: 'Єлизавета', єлизавету: 'Єлизавета',
  ельвірі: 'Ельвіра', ельвіру: 'Ельвіра',
  еллі: 'Елла', еллу: 'Елла',
  еммі: 'Емма', емму: 'Емма',
  майї: 'Майя', майю: 'Майя',
  маргариті: 'Маргарита', маргариту: 'Маргарита',
  нелі: 'Неля', нелю: 'Неля', неллі: 'Неллі', нінель: 'Нінель',
  ксениї: 'Ксенія', ксенії: 'Ксенія', ксенію: 'Ксенія',
  златі: 'Злата', злату: 'Злата',
  розалії: 'Розалія', розалію: 'Розалія',
  стефанії: 'Стефанія', стефанію: 'Стефанія',
  павліні: 'Павліна', павліну: 'Павліна',
  оксані: 'Оксана',
  мону: 'Мона', моні: 'Мона',
  заріну: 'Заріна', заріні: 'Заріна',
  єві: 'Єва', єву: 'Єва',
  любі: 'Люба', любу: 'Люба',
  ліні: 'Ліна', ліну: 'Ліна',
  діні: 'Діна', діну: 'Діна',
  зіні: 'Зіна', зіну: 'Зіна',
  ріті: 'Ріта', ріту: 'Ріта',
  мілі: 'Міла', мілу: 'Міла',
  ілоні: 'Ілона', ілону: 'Ілона',
  віолетті: 'Віолетта', віолетту: 'Віолетта', віолеті: 'Віолета', віолету: 'Віолета',
  маріанні: 'Маріанна', маріанну: 'Маріанна', маріані: 'Маріана', маріану: 'Маріана',
  сусанні: 'Сусанна', сусанну: 'Сусанна',
  роксолані: 'Роксолана', роксолану: 'Роксолана',
  зірці: 'Зірка',
  інзі: 'Інга', інгу: 'Інга',
  хельзі: 'Хельга', хельгу: 'Хельга',
};

// Known irregular male surnames (acc/dat lowercase -> nominative)
const MALE_SURNAME_EXCEPTIONS = {
  вовка: 'Вовк', вовку: 'Вовк', вовкові: 'Вовк',
  шевця: 'Швець', шевцю: 'Швець', шевцеві: 'Швець',
  кравця: 'Кравець', кравцю: 'Кравець', кравцеві: 'Кравець',
  зайця: 'Заєць', зайцю: 'Заєць', зайцеві: 'Заєць',
  бойця: 'Боєць', бойцю: 'Боєць',
  орла: 'Орел', орлу: 'Орел', орлові: 'Орел',
  сокола: 'Сокіл', соколу: 'Сокіл', соколові: 'Сокіл',
  козла: 'Козел', козлу: 'Козел',
  кота: 'Кіт', коту: 'Кіт', котові: 'Кіт',
  коня: 'Кінь', коню: 'Кінь',
  лева: 'Лев', леву: 'Лев',
  горобця: 'Горобець', горобцю: 'Горобець',
  журавля: 'Журавель', журавлю: 'Журавель',
  лебедя: 'Лебідь', лебедю: 'Лебідь',
  ведмедя: 'Ведмідь', ведмедю: 'Ведмідь',
  медведя: 'Медвідь', медведю: 'Медвідь',
  каменя: 'Камінь', каменю: 'Камінь',
  кореня: 'Корінь', кореню: 'Корінь', корня: 'Корінь',
  голубя: 'Голуб', голубю: 'Голуб', голуба: 'Голуб', голубу: 'Голуб',
  'солов’я': 'Соловей', 'солов’ю': 'Соловей',
  'вороб’я': 'Воробей', 'вороб’ю': 'Воробей',
  хмеля: 'Хміль', хмелю: 'Хміль',
  киселя: 'Кисіль', киселю: 'Кисіль',
  швеця: 'Швець',
  стрільця: 'Стрілець', стрільцю: 'Стрілець',
  донець: 'Донець', донця: 'Донець', донцю: 'Донець',
  купця: 'Купець', купцю: 'Купець',
  чернеця: 'Чернець', чернецю: 'Чернець', чернця: 'Чернець',
  молодця: 'Молодець', молодцю: 'Молодець',
  мальця: 'Малець', мальцю: 'Малець',
  бійця: 'Боєць',
  коломийця: 'Коломиєць', коломийцю: 'Коломиєць',
  подольця: 'Подолець',
  мороза: 'Мороз', морозу: 'Мороз',
  бондаря: 'Бондар', бондарю: 'Бондар',
  токаря: 'Токар', токарю: 'Токар',
  писаря: 'Писар', писарю: 'Писар',
  кушніря: 'Кушнір', кушнірю: 'Кушнір',
  слюсаря: 'Слюсар', слюсарю: 'Слюсар',
  кобзаря: 'Кобзар', кобзарю: 'Кобзар',
  гончаря: 'Гончар', гончарю: 'Гончар',
  пушкаря: 'Пушкар', пушкарю: 'Пушкар',
  шинкаря: 'Шинкар', шинкарю: 'Шинкар',
  звонаря: 'Звонар', звонарю: 'Звонар',
  лікаря: 'Лікар', лікарю: 'Лікар',
  богатиря: 'Богатир', богатирю: 'Богатир',
  царя: 'Цар', царю: 'Цар',
  князя: 'Князь', князю: 'Князь',
  гудзя: 'Гудзь', гудзю: 'Гудзь',
  коваля: 'Коваль', ковалю: 'Коваль',
  короля: 'Король', королю: 'Король',
  москаля: 'Москаль', москалю: 'Москаль',
  гоголя: 'Гоголь', гоголю: 'Гоголь',
  соболя: 'Соболь', соболю: 'Соболь',
  карася: 'Карась', карасю: 'Карась',
  лося: 'Лось', лосю: 'Лось',
  гуся: 'Гусь', гусю: 'Гусь',
  рися: 'Рись', рисю: 'Рись',
  зятя: 'Зять', зятю: 'Зять',
  гостя: 'Гість', гостю: 'Гість',
  костя: 'Кость', костю: 'Кость',
  думенка: 'Думенко', думенку: 'Думенко',
  шепу: 'Шепа', шепі: 'Шепа',
  щербі: 'Щерба', щербу: 'Щерба',
  журбі: 'Журба', журбу: 'Журба',
  мусі: 'Муха', муху: 'Муха',
  гайдамаці: 'Гайдамака', гайдамаку: 'Гайдамака',
  шульзі: 'Шульга', шульгу: 'Шульга',
  чайці: 'Чайка', чайку: 'Чайка',
  сороці: 'Сорока', сороку: 'Сорока',
  кочерзі: 'Кочерга', кочергу: 'Кочерга',
  берегу: 'Берег', берега: 'Берег',
  круга: 'Круг', кругу: 'Круг',
  луга: 'Луг', лугу: 'Луг',
};

function detectPatronymicInfo(token) {
  const l = token.toLowerCase();
  if (/(?:овича|евича|євича|йовича|іча|ича)$/.test(l)) {
    return { isPatronymic: true, gender: 'm', gramCase: 'acc' };
  }
  if (/(?:овичу|евичу|євичу|йовичу|овичеві|євичеві|евичеві|овичові|ічу|ичу|ічеві)$/.test(l)) {
    return { isPatronymic: true, gender: 'm', gramCase: 'dat' };
  }
  if (/(?:ович|евич|євич|йович|іч|ич)$/.test(l)) {
    return { isPatronymic: true, gender: 'm', gramCase: 'nom' };
  }
  if (/(?:івну|ївну|овну|євну|евну|ічну)$/.test(l)) {
    return { isPatronymic: true, gender: 'f', gramCase: 'acc' };
  }
  if (/(?:івні|ївні|овні|євні|евні|ічні)$/.test(l)) {
    return { isPatronymic: true, gender: 'f', gramCase: 'dat' };
  }
  if (/(?:івна|ївна|овна|євна|евна|ічна)$/.test(l)) {
    return { isPatronymic: true, gender: 'f', gramCase: 'nom' };
  }
  return { isPatronymic: false, gender: null, gramCase: null };
}

function convertPatronymic(token) {
  const l = token.toLowerCase();
  let res = l;
  if (/(?:овичеві|овичові)$/.test(l)) res = l.slice(0, -3);
  else if (/(?:євичеві|евичеві|ічеві)$/.test(l)) res = l.slice(0, -3);
  else if (/(?:овича|овичу|евича|евичу|євича|євичу|йовича|йовичу|іча|ічу|ича|ичу)$/.test(l)) {
    res = l.slice(0, -1);
  } else if (/(?:івну|івні|ївну|ївні|овну|овні|євну|євні|евну|евні|ічну|ічні)$/.test(l)) {
    res = l.slice(0, -1) + 'а';
  }
  return titleCaseToken(res);
}

function convertSingleGivenName(token, gender, gramCase) {
  const l = token.toLowerCase();
  if (gender === 'm' && MALE_GIVEN_MAP[l]) return MALE_GIVEN_MAP[l];
  if (gender === 'f' && FEMALE_GIVEN_MAP[l]) return FEMALE_GIVEN_MAP[l];
  if (!gender) {
    if (FEMALE_GIVEN_MAP[l] && !MALE_GIVEN_MAP[l]) return FEMALE_GIVEN_MAP[l];
    if (MALE_GIVEN_MAP[l] && !FEMALE_GIVEN_MAP[l]) return MALE_GIVEN_MAP[l];
  }
  if (gramCase === 'nom') return titleCaseToken(l);

  // Indeclinable foreign given names
  if (/(?:о|е|є|і|ї)$/.test(l) && gender === 'm') {
    if (gramCase === 'dat' && l.endsWith('і')) {
      // e.g. Миколі, Микиті already in map; fallback rare -і -> -а
      return titleCaseToken(l.slice(0, -1) + 'а');
    }
    return titleCaseToken(l);
  }

  if (gender === 'f') {
    if (gramCase === 'acc') {
      if (l.endsWith('ію')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('ью')) return titleCaseToken(l.slice(0, -2) + '’я');
      if (l.endsWith('ю')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('у')) return titleCaseToken(l.slice(0, -1) + 'а');
    } else if (gramCase === 'dat') {
      if (l.endsWith('ії')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('’ї')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('ї')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('ці') && l.length >= 5) return titleCaseToken(l.slice(0, -2) + 'ка');
      if (l.endsWith('зі') && l.length >= 5) return titleCaseToken(l.slice(0, -2) + 'га');
      if (l.endsWith('і')) return titleCaseToken(l.slice(0, -1) + 'а');
    }
    return titleCaseToken(l);
  }

  // Male fallback (acc / dat)
  if (gramCase === 'acc') {
    if (l.endsWith('ія')) return titleCaseToken(l.slice(0, -1) + 'й');
    if (l.endsWith('я') && /[лнстзд]$/.test(l.slice(0, -1))) {
      return titleCaseToken(l.slice(0, -1) + 'ь');
    }
    if (l.endsWith('ря')) return titleCaseToken(l.slice(0, -1));
    if (l.endsWith('а') && l.length >= 4 && !/(?:іа|уа|оа)$/.test(l)) {
      return titleCaseToken(l.slice(0, -1));
    }
    if (l.endsWith('у') && l.length >= 4) {
      return titleCaseToken(l.slice(0, -1) + 'а');
    }
    if (l.endsWith('ю') && l.length >= 4) {
      return titleCaseToken(l.slice(0, -1) + 'я');
    }
  } else if (gramCase === 'dat') {
    if (l.endsWith('ію')) return titleCaseToken(l.slice(0, -1) + 'й');
    if (/(?:ові|еві|єві)$/.test(l) && l.length >= 6) return titleCaseToken(l.slice(0, -3));
    if (l.endsWith('ю') && /[лнстзд]$/.test(l.slice(0, -1))) {
      return titleCaseToken(l.slice(0, -1) + 'ь');
    }
    if (l.endsWith('рю')) return titleCaseToken(l.slice(0, -1));
    if (l.endsWith('у') && l.length >= 4) return titleCaseToken(l.slice(0, -1));
    if (l.endsWith('і') && l.length >= 4) return titleCaseToken(l.slice(0, -1) + 'а');
  }

  return titleCaseToken(l);
}

function convertGivenName(token, gender, gramCase) {
  if (token.includes('-')) {
    return token
      .split('-')
      .map((part) => convertSingleGivenName(part, gender, gramCase))
      .join('-');
  }
  return convertSingleGivenName(token, gender, gramCase);
}

function convertSingleSurname(token, gender, gramCase) {
  const l = token.toLowerCase();
  if (!l || l.length < 2) return titleCaseToken(l);
  if (FOREIGN_PARTICLES.has(l)) return l;
  if (gramCase === 'nom') return titleCaseToken(l);

  // Indeclinable foreign endings (Georgian -дзе/-швілі, Azerbaijani -заде, Italian/Spanish -о/-е/-і)
  if (/(?:дзе|швілі|заде|іні|ані|оні|ені|етті|отті|еллі|олі|улі|ері|орі|арі|скі|цькі|зькі|уа|іа|ьйо|льо|едо|рто|рро|ано|его|іго|аго|яго)$/.test(l)) {
    return titleCaseToken(l);
  }

  // FEMALE SURNAME
  if (gender === 'f') {
    if (gramCase === 'dat') {
      // Adjectival / possessive -овій, -евій, -євій, -іній, -иній, -ській, -цькій, -зькій, -ній, -ій
      if (/(?:ській|цькій|зькій)$/.test(l)) return titleCaseToken(l.slice(0, -2) + 'а');
      if (/(?:овій|евій|євій|іній|иній)$/.test(l)) {
        return titleCaseToken(l.slice(0, -2) + 'а');
      }
      if (/(?:городній|болотній|синій|домашній|крайній|середній|задній|передній|останній|вечірній|ранній|ближній|дальній|верхній|нижній)$/.test(l)) {
        return titleCaseToken(l.slice(0, -2) + 'я');
      }
      if (l.endsWith('ій') && l.length >= 4) {
        return titleCaseToken(l.slice(0, -2) + 'а');
      }
      // 1st declension noun dative with palatalization: -зі -> -га, -ці -> -ка (except -иці -> -иця), -сі -> -ха/-са
      if (l.endsWith('ії')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('ї')) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('иці') && l.length >= 6 && !/(?:владиці|музиці)$/.test(l)) {
        return titleCaseToken(l.slice(0, -1) + 'я');
      }
      if (l.endsWith('ці') && l.length >= 5) return titleCaseToken(l.slice(0, -2) + 'ка');
      if (l.endsWith('зі') && l.length >= 5) return titleCaseToken(l.slice(0, -2) + 'га');
      if (l.endsWith('сі') && /(?:мусі|блосі|сосі|тисі|сусі|глусі|кожусі|пазусі|мачусі|стряпусі|свасі)$/.test(l)) {
        return titleCaseToken(l.slice(0, -2) + 'ха');
      }
      if (l.endsWith('і') && l.length >= 4) {
        return titleCaseToken(l.slice(0, -1) + 'а');
      }
    } else if (gramCase === 'acc') {
      if (l.endsWith('ю') && l.length >= 4) return titleCaseToken(l.slice(0, -1) + 'я');
      if (l.endsWith('у') && l.length >= 4) return titleCaseToken(l.slice(0, -1) + 'а');
    }
    // Indeclinable female surnames: ending in consonant or -о (e.g. Гаук, Коваль, Бабенко, Грузевич, Нойбаур)
    return titleCaseToken(l);
  }

  // MALE SURNAME
  if (MALE_SURNAME_EXCEPTIONS[l]) return MALE_SURNAME_EXCEPTIONS[l];

  // Adjectival male surnames: -ського/-ському, -цького/-цькому, -зького/-зькому, -ього/-ьому, -ого/-ому
  if (/(?:ського|ському|цького|цькому|зького|зькому)$/.test(l)) {
    return titleCaseToken(l.slice(0, -3) + 'ий');
  }
  if (/(?:ього|ьому)$/.test(l) && l.length >= 6) {
    return titleCaseToken(l.slice(0, -4) + 'ій');
  }
  if (/(?:ого|ому)$/.test(l) && l.length >= 5) {
    return titleCaseToken(l.slice(0, -3) + 'ий');
  }

  // -енка / -енку / -енкові -> -енко
  if (/(?:енка|енку)$/.test(l) && l.length >= 6) {
    return titleCaseToken(l.slice(0, -1) + 'о');
  }
  if (/енкові$/.test(l) && l.length >= 8) {
    return titleCaseToken(l.slice(0, -3) + 'о');
  }

  if (gramCase === 'acc') {
    // 1st declension male surnames ending in -а/-я take -у/-ю in accusative (Шепу -> Шепа, Чайку -> Чайка, Зорю -> Зоря)
    if (l.endsWith('ю') && l.length >= 4) {
      return titleCaseToken(l.slice(0, -1) + 'я');
    }
    if (l.endsWith('у') && l.length >= 4) {
      return titleCaseToken(l.slice(0, -1) + 'а');
    }

    // 2nd declension -я -> -ій / -ай / -ей / -ой / -уй / -ець / -ь / -р / hard consonant
    if (/[аеєиіїоуюя]я$/.test(l) && l.length >= 3) {
      return titleCaseToken(l.slice(0, -1) + 'й');
    }
    if (l.endsWith('ця') && l.length >= 5) {
      const stem = l.slice(0, -2);
      // -йця -> -єць (Зайця -> Заєць, Коломийця -> Коломиєць)
      if (stem.endsWith('й')) return titleCaseToken(stem.slice(0, -1) + 'єць');
      // -льця -> -лець (Стрільця -> Стрілець, Мальця -> Малець)
      if (stem.endsWith('ль')) return titleCaseToken(stem.slice(0, -1) + 'ець');
      // Short stems like Гриця -> Гриць, Стеця -> Стець, Куця -> Куць, Луця -> Луць
      if (stem.length <= 3 && !/[впбмнр]/.test(stem.slice(-1))) {
        return titleCaseToken(stem + 'ць');
      }
      // Vowel before ц (e.g. Чернеця, Молодця, Купця, Кравця)
      if (/[аеєиіїоуюя]$/.test(stem)) {
        return titleCaseToken(stem + 'ць');
      }
      return titleCaseToken(stem + 'ець');
    }
    if (l.endsWith('ря') && l.length >= 5) {
      // -аря/-иря/-іря/-оря -> -ар/-ир/-ір/-ор (Бондар, Токар, Кушнір, Ігор)
      return titleCaseToken(l.slice(0, -1));
    }
    if (l.endsWith('я') && l.length >= 4) {
      const prev = l[l.length - 2];
      if (/[лнстздц]/.test(prev)) {
        return titleCaseToken(l.slice(0, -1) + 'ь');
      }
      if (prev === '’') {
        return titleCaseToken(l.slice(0, -2));
      }
      return titleCaseToken(l.slice(0, -1));
    }

    // 2nd declension -а -> -о vs consonant
    if (l.endsWith('а') && l.length >= 4) {
      const stem = l.slice(0, -1);
      // -ко surnames: consonant + к (except -вк -> Вовк handled in exceptions, and -ак/-як/-ик/-ік/-ук/-юк/-ек/-ок -> consonant!)
      if (stem.endsWith('к') && stem.length >= 3) {
        const beforeK = stem[stem.length - 2];
        if (/[бвгґджзйлмнпрстфхцчшщь]/.test(beforeK)) {
          return titleCaseToken(stem + 'о');
        }
        return titleCaseToken(stem);
      }
      // -айла/-ійла/-ейла/-ийла/-уйла/-ила -> -о (Данило, Михайло, Гаврило, Нечитайло, Покотило)
      if (/(?:айл|ійл|ейл|ийл|уйл|ирил|анил|аврил|отило|отил|ило)$/.test(stem)) {
        return titleCaseToken(stem + 'о');
      }
      // Standard consonant-ending surname: Чугунова -> Чугунов, Берелета -> Берелет, Мельника -> Мельник
      return titleCaseToken(stem);
    }
  } else if (gramCase === 'dat') {
    // 1st declension male surnames in dative: -і / -ї with palatalization
    if (l.endsWith('ії')) return titleCaseToken(l.slice(0, -1) + 'я');
    if (l.endsWith('ї')) return titleCaseToken(l.slice(0, -1) + 'я');
    if (l.endsWith('иці') && l.length >= 6 && !/(?:владиці|музиці)$/.test(l)) {
      return titleCaseToken(l.slice(0, -1) + 'я');
    }
    if (l.endsWith('ці') && l.length >= 5) return titleCaseToken(l.slice(0, -2) + 'ка');
    if (l.endsWith('зі') && l.length >= 5) return titleCaseToken(l.slice(0, -2) + 'га');
    if (l.endsWith('і') && l.length >= 4) return titleCaseToken(l.slice(0, -1) + 'а');

    // 2nd declension dative: -ові/-еві/-єві
    if (/(?:ові|еві|єві)$/.test(l) && l.length >= 6) {
      const stem = l.slice(0, -3);
      if (stem.endsWith('к') && /[бвгґджзйлмнпрстфхцчшщь]/.test(stem[stem.length - 2] || '')) {
        return titleCaseToken(stem + 'о');
      }
      return titleCaseToken(stem);
    }

    // vowel + ю -> vowel + й (Палію -> Палій, Бородаю -> Бородай, Кочубею -> Кочубей)
    if (/[аеєиіїоуюя]ю$/.test(l) && l.length >= 3) return titleCaseToken(l.slice(0, -1) + 'й');
    // -цю -> -ець / -ць
    if (l.endsWith('цю') && l.length >= 5) {
      const stem = l.slice(0, -2);
      if (stem.endsWith('й')) return titleCaseToken(stem.slice(0, -1) + 'єць');
      if (stem.endsWith('ль')) return titleCaseToken(stem.slice(0, -1) + 'ець');
      if (/[аеєиіїоуюя]$/.test(stem)) return titleCaseToken(stem + 'ць');
      return titleCaseToken(stem + 'ець');
    }
    if (l.endsWith('рю') && l.length >= 5) return titleCaseToken(l.slice(0, -1));
    if (l.endsWith('ю') && l.length >= 4) {
      const prev = l[l.length - 2];
      if (/[лнстздц]/.test(prev)) return titleCaseToken(l.slice(0, -1) + 'ь');
      return titleCaseToken(l.slice(0, -1));
    }
    if (l.endsWith('у') && l.length >= 4) {
      const stem = l.slice(0, -1);
      if (stem.endsWith('к') && stem.length >= 3 && /[бвгґджзйлмнпрстфхцчшщь]/.test(stem[stem.length - 2])) {
        return titleCaseToken(stem + 'о');
      }
      return titleCaseToken(stem);
    }
  }

  return titleCaseToken(l);
}

function convertSurnameToken(token, gender, gramCase) {
  if (token.includes('-')) {
    return token
      .split('-')
      .map((part) => convertSingleSurname(part, gender, gramCase))
      .join('-');
  }
  return convertSingleSurname(token, gender, gramCase);
}

function isAllCapsWord(token) {
  const letters = token.replace(/[^А-ЯІЇЄҐа-яіїєґ]/g, '');
  return letters.length >= 2 && letters === letters.toUpperCase();
}

function inferGenderAndCaseFromTokens(tokens) {
  // Check last token for patronymic
  const last = tokens[tokens.length - 1];
  const patInfo = detectPatronymicInfo(last);
  if (patInfo.isPatronymic) {
    return { gender: patInfo.gender, gramCase: patInfo.gramCase, hasPatronymic: true };
  }

  // Check Azerbaijani огли / кизи / гизи
  const lastLower = last.toLowerCase();
  if (lastLower === 'огли') return { gender: 'm', gramCase: 'acc', hasPatronymic: false, patronymicSuffix: 'огли' };
  if (lastLower === 'кизи' || lastLower === 'гизи') {
    return { gender: 'f', gramCase: 'acc', hasPatronymic: false, patronymicSuffix: lastLower };
  }

  // Infer from non-ALL-CAPS given name tokens (vote across all given tokens so a single Catholic male middle name like "Марію" doesn't override)
  let maleVotes = 0;
  let femaleVotes = 0;
  let detectedCase = null;

  for (let i = 1; i < tokens.length; i++) {
    if (isAllCapsWord(tokens[i])) continue;
    const l = tokens[i].toLowerCase();
    if (INDECLINABLE_MALE_GIVEN.has(l)) {
      maleVotes += 2;
      continue;
    }
    if (FEMALE_GIVEN_MAP[l] && !MALE_GIVEN_MAP[l]) {
      femaleVotes += 2;
      if (!detectedCase) {
        detectedCase = /(?:і|ї)$/.test(l) ? 'dat' : /(?:у|ю)$/.test(l) ? 'acc' : 'nom';
      }
      continue;
    }
    if (MALE_GIVEN_MAP[l] && !FEMALE_GIVEN_MAP[l]) {
      maleVotes += 2;
      if (!detectedCase) {
        detectedCase = /(?:у|ю|ові|еві|єві)$/.test(l)
          ? /^(?:миколу|микиту|іллю|кузьму|саву|луку|хому|мустафу)$/.test(l)
            ? 'acc'
            : 'dat'
          : /(?:а|я)$/.test(l)
          ? 'acc'
          : 'nom';
      }
      continue;
    }
    // Unlisted female dative ending in -ії (e.g. Амелії, Зульфії)
    if (l.endsWith('ії') && l.length >= 4) {
      femaleVotes += 2;
      if (!detectedCase) detectedCase = 'dat';
      continue;
    }
    // Strong male accusative signal on unlisted foreign given names (e.g. Карла, Томаса, Луіса, Гарольда, Хав’єра, Карлуша)
    if (/(?:а|я)$/.test(l) && l.length >= 4 && !/(?:іа|уа|оа|на|ла|ра|та|да|са|ка|га|ма|ва|ша|жа|ча|ща|ця|ся|ня|ля)$/.test(l)) {
      maleVotes += 1;
      if (!detectedCase) detectedCase = 'acc';
    }
  }

  if (maleVotes > 0 || femaleVotes > 0) {
    const gender = femaleVotes > maleVotes ? 'f' : 'm';
    return { gender, gramCase: detectedCase || 'acc', hasPatronymic: false };
  }

  // Fallback heuristics from first surname token & last given token
  const firstLower = tokens[0].toLowerCase();
  if (/(?:ській|цькій|зькій|овій|евій|євій|іній|иній)$/.test(firstLower)) {
    return { gender: 'f', gramCase: 'dat', hasPatronymic: false };
  }
  if (/(?:ському|цькому|зькому|ову|еву|єву|енку)$/.test(firstLower)) {
    return { gender: 'm', gramCase: 'dat', hasPatronymic: false };
  }
  if (/(?:у|ю)$/.test(lastLower) && !/(?:о|е|і)$/.test(lastLower)) {
    // e.g. "ЗАБРІСКІ Заріну", "НОЙБАУР Мону"
    if (/[бвгґджзйклмнпрстфхцчшщьі]$/.test(firstLower)) {
      return { gender: 'f', gramCase: 'acc', hasPatronymic: false };
    }
  }

  // Default: male accusative (most common in decrees)
  return { gender: 'm', gramCase: 'acc', hasPatronymic: false };
}

export function toNominativePersonName(rawName) {
  if (!rawName) return '';
  let s = normalizeTypo(rawName);

  // Strip stray prefix like "по місту Києву " if leaked from subheader
  s = s.replace(/^по\s+місту\s+Києву\s+/i, '');

  // Strip stray trailing dashes/punctuation
  s = s.replace(/[\s—–\-,.;:]+$/, '').trim();

  // Extract trailing parenthetical ecclesiastical name e.g. "(ЕПІФАНІЯ)" or "(МИХАЇЛА)"
  let parenSuffix = '';
  const parenMatch = /\s*\(([^)]+)\)\s*$/.exec(s);
  if (parenMatch) {
    const inner = parenMatch[1].trim();
    const nomInner = convertSingleGivenName(inner, 'm', 'acc');
    parenSuffix = ` (${nomInner})`;
    s = s.slice(0, parenMatch.index).trim();
  }

  const tokens = s.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '';
  if (tokens.length === 1) {
    const l = tokens[0].toLowerCase();
    if (FEMALE_GIVEN_MAP[l]) return FEMALE_GIVEN_MAP[l] + parenSuffix;
    if (MALE_GIVEN_MAP[l]) return MALE_GIVEN_MAP[l] + parenSuffix;
    if (l.endsWith('ію') && l.length >= 5) return titleCaseToken(l.slice(0, -1) + 'я') + parenSuffix;
    return titleCaseToken(tokens[0]) + parenSuffix;
  }

  const info = inferGenderAndCaseFromTokens(tokens);

  // Handle Azerbaijani "SURNAME Given Father огли/кизи"
  if (info.patronymicSuffix) {
    const surname = convertSurnameToken(tokens[0], info.gender, info.gramCase);
    const given = tokens.length >= 2 ? convertGivenName(tokens[1], info.gender, info.gramCase) : '';
    const father =
      tokens.length >= 4 ? convertGivenName(tokens[2], 'm', 'acc') : '';
    return [surname, given, father, info.patronymicSuffix].filter(Boolean).join(' ') + parenSuffix;
  }

  // Standard 3-word Ukrainian name: SURNAME Given Patronymic
  if (tokens.length === 3 && info.hasPatronymic) {
    const surname = convertSurnameToken(tokens[0], info.gender, info.gramCase);
    const given = convertGivenName(tokens[1], info.gender, info.gramCase);
    const patronymic = convertPatronymic(tokens[2]);
    return `${surname} ${given} ${patronymic}${parenSuffix}`;
  }

  // Multi-word names (foreign, compound surnames, or 2-word names)
  // Identify surname tokens (leading ALL-CAPS words + particles like "Фон", "Ван", "Де")
  let surnameEnd = 1;
  while (surnameEnd < tokens.length - 1) {
    const tok = tokens[surnameEnd];
    const prev = tokens[surnameEnd - 1];
    if (isAllCapsWord(tok) || FOREIGN_PARTICLES.has(tok.toLowerCase()) || FOREIGN_PARTICLES.has(prev.toLowerCase())) {
      surnameEnd++;
    } else {
      break;
    }
  }
  // If first token is particle like "Фон" and second is ALL-CAPS surname
  if (FOREIGN_PARTICLES.has(tokens[0].toLowerCase()) && surnameEnd < 2 && tokens.length >= 3) {
    surnameEnd = 2;
  }

  const patIdx = info.hasPatronymic ? tokens.length - 1 : -1;
  const out = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const lower = tok.toLowerCase();
    if (isRomanNumeralToken(tok)) {
      out.push(normalizeRomanToken(tok));
    } else if (i > 0 && (lower === 'бін' || lower === 'бінт')) {
      out.push(lower);
    } else if (i === patIdx) {
      out.push(convertPatronymic(tok));
    } else if (i < surnameEnd) {
      const converted = convertSurnameToken(tok, info.gender, info.gramCase);
      // Capitalize leading particle (e.g. "Фон Габсбург-Лотрінґен", "Ван Зуйлен")
      out.push(i === 0 ? capitalizeFirst(converted) : converted);
    } else {
      out.push(convertGivenName(tok, info.gender, info.gramCase));
    }
  }

  return out.join(' ') + parenSuffix;
}

// ============================================================================
// 3. Position / Rank Nominative Converter
// ============================================================================

const POSITION_PREFIX_RULES = [
  // Multi-word military & special ranks (longest first)
  [/^головн(?:ого|ому)\s+майстер-сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний майстер-сержант'],
  [/^старш(?:ого|ому)\s+майстер-сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший майстер-сержант'],
  [/^головн(?:ого|ому)\s+корабельн(?:ого|ому)\s+старшин(?:у|і)(?=[\s,.;:]|$)/iu, 'головний корабельний старшина'],
  [/^головн(?:ого|ому)\s+старшин(?:у|і)(?=[\s,.;:]|$)/iu, 'головний старшина'],
  [/^головн(?:ого|ому)\s+сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний сержант'],
  [/^майстер-сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'майстер-сержант'],
  [/^штаб-сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'штаб-сержант'],
  [/^старш(?:ого|ому)\s+сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший сержант'],
  [/^молодш(?:ого|ому)\s+сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'молодший сержант'],
  [/^старш(?:ого|ому)\s+солдат(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший солдат'],
  [/^старш(?:ого|ому)\s+матрос(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший матрос'],
  [/^старш(?:ого|ому)\s+лейтенант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший лейтенант'],
  [/^молодш(?:ого|ому)\s+лейтенант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'молодший лейтенант'],
  [/^старш(?:ого|ому)\s+прапорщик(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший прапорщик'],
  [/^старш(?:ого|ому)\s+мічман(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший мічман'],
  [/^капітан-лейтенант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'капітан-лейтенант'],
  [/^генерал-полковник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'генерал-полковник'],
  [/^генерал-лейтенант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'генерал-лейтенант'],
  [/^генерал-майор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'генерал-майор'],
  [/^бригадн(?:ого|ому)\s+генерал(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'бригадний генерал'],
  [/^контр-адмірал(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'контр-адмірал'],
  [/^віце-адмірал(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'віце-адмірал'],
  [/^адмірал(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'адмірал'],
  [/^генерал(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'генерал'],
  [/^підполковник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'підполковник'],
  [/^полковник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'полковник'],
  [/^майор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'майор'],
  [/^капітан(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'капітан'],
  [/^лейтенант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'лейтенант'],
  [/^сержант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'сержант'],
  [/^солдат(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'солдат'],
  [/^матрос(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'матрос'],
  [/^старшин(?:у|і)(?=[\s,.;:]|$)/iu, 'старшина'],
  [/^капрал(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'капрал'],
  [/^рядов(?:ого|ому)(?=[\s,.;:]|$)/iu, 'рядовий'],
  [/^курсант(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'курсант'],
  [/^прапорщик(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'прапорщик'],
  [/^мічман(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'мічман'],
  [/^рекрут(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'рекрут'],

  // Mother-heroine & donor & common civilian/academic/cultural roles
  [/^матері(?=[\s,.;:]|$)/iu, 'мати'],
  [/^донор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'донор'],
  [/^член(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'член'],
  [/^членкин(?:ю|і)(?=[\s,.;:]|$)/iu, 'членкиня'],
  [/^доктор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'доктор'],
  [/^кандидат(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'кандидат'],
  [/^професор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'професор'],
  [/^академік(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'академік'],
  [/^генеральн(?:ого|ому)\s+директор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'генеральний директор'],
  [/^виконавч(?:ого|ому)\s+директор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'виконавчий директор'],
  [/^художн(?:ього|ьому)\s+керівник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'художній керівник'],
  [/^почесн(?:ого|ому)\s+президент(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'почесний президент'],
  [/^головн(?:ого|ому)\s+лікар(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'головний лікар'],
  [/^головн(?:ого|ому)\s+тренер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний тренер'],
  [/^старш(?:ого|ому)\s+тренер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший тренер'],
  [/^головн(?:ого|ому)\s+спеціаліст(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний спеціаліст'],
  [/^головн(?:ого|ому)\s+науков(?:ого|ому)\s+співробітник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний науковий співробітник'],
  [/^провідн(?:ого|ому)\s+науков(?:ого|ому)\s+співробітник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'провідний науковий співробітник'],
  [/^старш(?:ого|ому)\s+науков(?:ого|ому)\s+співробітник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший науковий співробітник'],
  [/^молодш(?:ого|ому)\s+науков(?:ого|ому)\s+співробітник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'молодший науковий співробітник'],
  [/^науков(?:ого|ому)\s+співробітник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'науковий співробітник'],
  [/^інженер(?:а|у|ові)-конструктор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'інженер-конструктор'],
  [/^тренер(?:а|у|ові)-викладач(?:а|у|еві)(?=[\s,.;:]|$)/iu, 'тренер-викладач'],
  [/^директор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'директор'],
  [/^директор(?:ку|ці)(?=[\s,.;:]|$)/iu, 'директорка'],
  [/^керівник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'керівник'],
  [/^керівниц(?:ю|і)(?=[\s,.;:]|$)/iu, 'керівниця'],
  [/^завідувач(?:а|у|еві)(?=[\s,.;:]|$)/iu, 'завідувач'],
  [/^завідувач(?:ку|ці)(?=[\s,.;:]|$)/iu, 'завідувачка'],
  [/^начальник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'начальник'],
  [/^заступник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'заступник'],
  [/^голов(?:у|і)(?=[\s,.;:]|$)/iu, 'голова'],
  [/^ректор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'ректор'],
  [/^декан(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'декан'],
  [/^вчител(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'вчитель'],
  [/^учител(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'учитель'],
  [/^вчитель(?:ку|ці)(?=[\s,.;:]|$)/iu, 'вчителька'],
  [/^учитель(?:ку|ці)(?=[\s,.;:]|$)/iu, 'учителька'],
  [/^викладач(?:а|у|еві)(?=[\s,.;:]|$)/iu, 'викладач'],
  [/^викладач(?:ку|ці)(?=[\s,.;:]|$)/iu, 'викладачка'],
  [/^лікар(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'лікар'],
  [/^артист(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'артист'],
  [/^артист(?:ку|ці)(?=[\s,.;:]|$)/iu, 'артистка'],
  [/^соліст(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'соліст'],
  [/^соліст(?:ку|ці)(?=[\s,.;:]|$)/iu, 'солістка'],
  [/^режисер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'режисер'],
  [/^режисер(?:ку|ці)(?=[\s,.;:]|$)/iu, 'режисерка'],
  [/^композитор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'композитор'],
  [/^дизайнер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'дизайнер'],
  [/^дизайнер(?:ку|ці)(?=[\s,.;:]|$)/iu, 'дизайнерка'],
  [/^куратор(?:а|у|ові|ам)(?=[\s,.;:]|$)/iu, 'куратор'],
  [/^інженер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'інженер'],
  [/^тренер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'тренер'],
  [/^спортсмен(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'спортсмен'],
  [/^спортсмен(?:ку|ці)(?=[\s,.;:]|$)/iu, 'спортсменка'],
  [/^предстоятел(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'предстоятель'],
  [/^вселенськ(?:ого|ому)\s+патріарх(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'Вселенський Патріарх'],
  [/^католикос(?:а|у)-патріарх(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'Католикос-Патріарх'],
  [/^патріарх(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'Патріарх'],
  [/^архієпископ(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'архієпископ'],
  [/^корол(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'король'],
  [/^королев(?:у|і)(?=[\s,.;:]|$)/iu, 'королева'],
  [/^кронпринц(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'кронпринц'],
  [/^спадкоємн(?:ого|ому)\s+принц(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'спадкоємний принц'],
  [/^султан(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'султан'],
  [/^емір(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'емір'],
  [/^президент(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'президент'],
  [/^волонтер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'волонтер'],
  [/^волонтер(?:ку|ці)(?=[\s,.;:]|$)/iu, 'волонтерка'],
  [/^працівник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'працівник'],
  [/^працівниц(?:ю|і)(?=[\s,.;:]|$)/iu, 'працівниця'],
  [/^журналіст(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'журналіст'],
  [/^журналіст(?:ку|ці)(?=[\s,.;:]|$)/iu, 'журналістка'],
  [/^художник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'художник'],
  [/^художниц(?:ю|і)(?=[\s,.;:]|$)/iu, 'художниця'],
  [/^письменник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'письменник'],
  [/^письменниц(?:ю|і)(?=[\s,.;:]|$)/iu, 'письменниця'],
  [/^актор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'актор'],
  [/^актор(?:ку|ці)(?=[\s,.;:]|$)/iu, 'акторка'],
  [/^актрис(?:у|і)(?=[\s,.;:]|$)/iu, 'актриса'],
  [/^майстр(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'майстер'],
  [/^оператор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'оператор'],
  [/^учн(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'учень'],
  [/^учениц(?:ю|і)(?=[\s,.;:]|$)/iu, 'учениця'],
  [/^студент(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'студент'],
  [/^студент(?:ку|ці)(?=[\s,.;:]|$)/iu, 'студентка'],
  [/^судд(?:ю|і)(?=[\s,.;:]|$)/iu, 'суддя'],
  [/^адвокат(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'адвокат'],
  [/^прокурор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'прокурор'],
  [/^медичн(?:у|ій)\s+сестр(?:у|і)(?=[\s,.;:]|$)/iu, 'медична сестра'],
  [/^сестр(?:у|і)\s+медичн(?:у|ій)(?=[\s,.;:]|$)/iu, 'сестра медична'],
  [/^фельдшер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'фельдшер'],
  [/^воді(?:я|ю|єві)(?=[\s,.;:]|$)/iu, 'водій'],
  [/^електромонтер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'електромонтер'],
  [/^слюсар(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'слюсар'],
  [/^машиніст(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'машиніст'],
  [/^Надзвичайн(?:ого|ому)\s+і\s+Повноважн(?:ого|ому)\s+Посл(?:а|у|ові)(?=[\s,.;:]|$)/u, 'Надзвичайний і Повноважний Посол'],
  [/^надзвичайн(?:ого|ому)\s+і\s+повноважн(?:ого|ому)\s+посл(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'надзвичайний і повноважний посол'],
  [/^перш(?:ого|ому)\s+заступник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'перший заступник'],
  [/^народн(?:ого|ому)\s+депутат(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'народний депутат'],
  [/^депутат(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'депутат'],
  [/^Міністр(?:а|у|ові)(?=[\s,.;:]|$)/u, 'Міністр'],
  [/^міністр(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'міністр'],
  [/^учасник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'учасник'],
  [/^дворазов(?:ого|ому)\s+бронзов(?:ого|ому)\s+призер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'дворазовий бронзовий призер'],
  [/^дворазов(?:ого|ому)\s+срібн(?:ого|ому)\s+призер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'дворазовий срібний призер'],
  [/^дворазов(?:ого|ому)\s+чемпіон(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'дворазовий чемпіон'],
  [/^срібн(?:ого|ому)\s+призер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'срібний призер'],
  [/^бронзов(?:ого|ому)\s+призер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'бронзовий призер'],
  [/^чемпіон(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'чемпіон'],
  [/^доцент(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'доцент'],
  [/^проректор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'проректор'],
  [/^виконувач(?:а|у|еві)(?=[\s,.;:]|$)/iu, 'виконувач'],
  [/^медичн(?:ого|ому)\s+директор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'медичний директор'],
  [/^державн(?:ого|ому)\s+тренер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'державний тренер'],
  [/^громадськ(?:ого|ому)\s+діяч(?:а|у|еві)(?=[\s,.;:]|$)/iu, 'громадський діяч'],
  [/^екстреного\s+медичного\s+техніка(?=[\s,.;:]|$)/iu, 'екстрений медичний технік'],
  [/^головн(?:ого|ому)\s+режисер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний режисер'],
  [/^головн(?:ого|ому)\s+художник(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний художник'],
  [/^головн(?:ого|ому)\s+бухгалтер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний бухгалтер'],
  [/^головн(?:ого|ому)\s+інженер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'головний інженер'],
  [/^провідн(?:ого|ому)\s+інженер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'провідний інженер'],
  [/^провідн(?:ого|ому)\s+тренер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'провідний тренер'],
  [/^провідн(?:ого|ому)\s+аналітик(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'провідний аналітик'],
  [/^провідн(?:ого|ому)\s+кореспондент(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'провідний кореспондент'],
  [/^провідн(?:ого|ому)\s+майстр(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'провідний майстер'],
  [/^старш(?:ого|ому)\s+викладач(?:а|у|еві)(?=[\s,.;:]|$)/iu, 'старший викладач'],
  [/^старш(?:ого|ому)\s+майстр(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший майстер'],
  [/^старш(?:ого|ому)\s+механік(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший механік'],
  [/^старш(?:ого|ому)\s+ординатор(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший ординатор'],
  [/^старш(?:ого|ому)\s+єпископ(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'старший єпископ'],
  [/^кореспондент(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'кореспондент'],
  [/^кореспондент(?:ку|ці)(?=[\s,.;:]|$)/iu, 'кореспондентка'],
  [/^продюсер(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'продюсер'],
  [/^ветеран(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'ветеран'],
  [/^добровольц(?:я|ю|еві)(?=[\s,.;:]|$)/iu, 'доброволець'],
  [/^водолаз(?:а|у|ові)(?=[\s,.;:]|$)/iu, 'водолаз'],
];

export function toNominativePosition(rawPos) {
  if (!rawPos) return undefined;
  let s = normalizeTypo(rawPos);
  if (!s) return undefined;

  for (const [re, replacement] of POSITION_PREFIX_RULES) {
    if (re.test(s)) {
      s = s.replace(re, replacement);
      break;
    }
  }
  return s;
}

// ============================================================================
// 4. Military Units & Cities/Places Nominative Converters
// ============================================================================

const FEM_UNIT_ADJ_REPLACEMENTS = [
  [/(^|\s)окрему(?=\s|$)/giu, '$1окрема'],
  [/(^|\s)важку(?=\s|$)/giu, '$1важка'],
  [/(^|\s)механізовану(?=\s|$)/giu, '$1механізована'],
  [/(^|\s)авіаційну(?=\s|$)/giu, '$1авіаційна'],
  [/(^|\s)єгерську(?=\s|$)/giu, '$1єгерська'],
  [/(^|\s)десантно-штурмову(?=\s|$)/giu, '$1десантно-штурмова'],
  [/(^|\s)гірсько-штурмову(?=\s|$)/giu, '$1гірсько-штурмова'],
  [/(^|\s)штурмову(?=\s|$)/giu, '$1штурмова'],
  [/(^|\s)артилерійську(?=\s|$)/giu, '$1артилерійська'],
  [/(^|\s)танкову(?=\s|$)/giu, '$1танкова'],
  [/(^|\s)повітрянодесантну(?=\s|$)/giu, '$1повітрянодесантна'],
  [/(^|\s)зенітну(?=\s|$)/giu, '$1зенітна'],
  [/(^|\s)ракетну(?=\s|$)/giu, '$1ракетна'],
  [/(^|\s)інженерну(?=\s|$)/giu, '$1інженерна'],
  [/(^|\s)радіотехнічну(?=\s|$)/giu, '$1радіотехнічна'],
  [/(^|\s)оперативну(?=\s|$)/giu, '$1оперативна'],
  [/(^|\s)мотопіхотну(?=\s|$)/giu, '$1мотопіхотна'],
  [/(^|\s)піхотну(?=\s|$)/giu, '$1піхотна'],
  [/(^|\s)військову(?=\s|$)/giu, '$1військова'],
  [/(^|\s)Миколаївську(?=\s|$)/gu, '$1Миколаївська'],
  [/(^|\s)Сталеву(?=\s|$)/gu, '$1Сталева'],
  [/(^|\s)Буковинську(?=\s|$)/gu, '$1Буковинська'],
  [/(^|\s)Київську(?=\s|$)/gu, '$1Київська'],
];

export function toNominativeUnitName(rawUnit) {
  if (!rawUnit) return '';
  let s = normalizeTypo(rawUnit).replace(/^[«»"„“”'’\-–—\s]+/, '').trim();

  // Feminine accusative unit head ("... бригаду ...", "... ескадрилью ...", "... частину ...", "... комендатуру ...")
  const femHeadMatch = /(^|\s)(бригаду|ескадрилью|частину|комендатуру|групу|роту|дивізію)(?=\s|$)/iu.exec(s);
  if (femHeadMatch) {
    let headPart = s.slice(0, femHeadMatch.index + femHeadMatch[0].length);
    const tailPart = s.slice(femHeadMatch.index + femHeadMatch[0].length);
    for (const [re, rep] of FEM_UNIT_ADJ_REPLACEMENTS) {
      headPart = headPart.replace(re, rep);
    }
    // Generic feminine accusative adjective converter before the unit head (e.g. президентську -> президентська, прикордонну -> прикордонна)
    headPart = headPart
      .split(/\s+/)
      .map((tok) => {
        if (/^(?:бригаду|ескадрилью|частину|комендатуру|групу|роту|дивізію)$/i.test(tok)) {
          return tok.replace(/ю$/i, 'я').replace(/у$/i, 'а');
        }
        if (/(?:ську|цьку|зьку|ну|ву|ту|ду|лу|ру|чу|жу|шу|щу|ку|гу|ху|му|бу|пу|фу)$/i.test(tok) && tok.length >= 5) {
          return tok.slice(0, -1) + 'а';
        }
        if (/(?:ню|ю)$/i.test(tok) && !/[аеєиіїоуюя]ю$/i.test(tok) && tok.length >= 5) {
          return tok.slice(0, -1) + 'я';
        }
        return tok;
      })
      .join(' ');
    s = headPart + tailPart;
  }

  // Masculine/neuter dative fallback (if future decrees use dative)
  s = s
    .replace(/(^|\s)окремому\s+полку(?=\s|$)/iu, '$1окремий полк')
    .replace(/(^|\s)окремому\s+батальйону(?=\s|$)/iu, '$1окремий батальйон')
    .replace(/(^|\s)окремому\s+центру(?=\s|$)/iu, '$1окремий центр')
    .replace(/(^|\s)окремому\s+дивізіону(?=\s|$)/iu, '$1окремий дивізіон')
    .replace(/(^|\s)прикордонному\s+загону(?=\s|$)/iu, '$1прикордонний загін')
    .replace(/(^|\s)окремому\s+авіаційному\s+крилу(?=\s|$)/iu, '$1окреме авіаційне крило');

  return capitalizeFirst(s);
}

export function toNominativePlaceRecipient(rawRecipient) {
  if (!rawRecipient) return '';
  let s = normalizeTypo(rawRecipient);
  s = s
    .replace(/^Місту(?=\s|$)/iu, 'Місто')
    .replace(/^Селищу(?=\s|$)/iu, 'Селище')
    .replace(/^Селу(?=\s|$)/iu, 'Село')
    .replace(/^Територіальній\s+громаді(?=\s|$)/iu, 'Територіальна громада')
    .replace(/^Громаді(?=\s|$)/iu, 'Громада')
    .replace(/^Народ(?:у|ові)(?=\s|$)/iu, 'Народ');
  return capitalizeFirst(s);
}

/**
 * Checks whether a token (or any hyphenated component like "Петра-Іосифа")
 * is a known Ukrainian or foreign given name (in any case).
 */
export function isKnownGivenName(token) {
  if (!token) return false;
  const parts = String(token)
    .toLowerCase()
    .replace(APOSTROPHE_RE, '’')
    .replace(/[.,;:!?]+$/g, '')
    .split('-')
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.some(
    (p) => Boolean(MALE_GIVEN_MAP[p]) || Boolean(FEMALE_GIVEN_MAP[p]) || INDECLINABLE_MALE_GIVEN.has(p)
  );
}
