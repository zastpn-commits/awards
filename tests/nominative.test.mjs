import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAwardName,
  normalizeTypo,
  toNominativePersonName,
  toNominativePlaceRecipient,
  toNominativePosition,
  toNominativeUnitName,
} from '../scripts/lib/uk-nominative.mjs';
import { parsePersonDecree } from '../scripts/lib/rada-text-parser.mjs';
import {
  buildRnboIndex,
  findRnboMatches,
  isMilitaryOrSpecialRank,
  isRussianCitizenRnbo,
} from '../scripts/build-data.mjs';

describe('Award name nominative normalization', () => {
  it('converts instrumental, accusative, plural, ALL-CAPS, typos, and quotes to clean nominative', () => {
    const cases = [
      ['Орденом «За мужність» III ступеня', 'Орден «За мужність» III ступеня'],
      ['Орденом "За мужність" IIIступеня', 'Орден «За мужність» III ступеня'],
      ['Орденом “За мужність” III ступеня', 'Орден «За мужність» III ступеня'],
      ['Орденом Богдана Хмельницького ІІІ ступеня', 'Орден Богдана Хмельницького III ступеня'],
      ['Орденом княгині Ольги І ступеня', 'Орден княгині Ольги I ступеня'],
      ['Медаллю "За військову службу Україні"', 'Медаль «За військову службу Україні»'],
      ['Медаллю «За бездоганну службу» ІІІ ступеня', 'Медаль «За бездоганну службу» III ступеня'],
      ['Відзнакою Президента України Хрест бойових заслуг', 'Відзнака Президента України «Хрест бойових заслуг»'],
      ['Відзнакою Президента України - Хрест Івана Мазепи', 'Відзнака Президента України — Хрест Івана Мазепи'],
      ['Відзнакою Президента України «Іменна вогнепальна зброя»', 'Відзнака «Іменна вогнепальна зброя»'],
      ['Відзнакою «Іменна вогнепальна зброя»', 'Відзнака «Іменна вогнепальна зброя»'],
      ['Почесне звання "ЗАСЛУЖЕНИЙ ЛІКАР УКРАЇНИ"', 'Почесне звання «Заслужений лікар України»'],
      ['Почесні звання «ЗАСЛУЖЕНИЙ ЛІКАР УКРАЇНИ»', 'Почесне звання «Заслужений лікар України»'],
      ['Почесне звання "ЗАСЛУЖЕНИЙ ПРАЦІВНИК ОХОРОНИ ЗДОРОВ\'Я УКРАЇНИ"', 'Почесне звання «Заслужений працівник охорони здоров’я України»'],
      ['Почесне звання "Мати-героїня"', 'Почесне звання «Мати-героїня»'],
      ['Національну премію України імені Тараса Шевченка 2026 року', 'Національна премія України імені Тараса Шевченка'],
      ['Державну премію України імені Олександра Довженка 2026 року', 'Державна премія України імені Олександра Довженка'],
      ['Звання Герой України з врученням ордена “Золота Зірка”', 'Звання Герой України з врученням ордена «Золота Зірка»'],
      ['Орден «3а заслуги» Ш ступеня', 'Орден «За заслуги» III ступеня'],
      ['Орданом княгині Ольги III ступеня', 'Орден княгині Ольги III ступеня'],
      ['Почесне звання «Заслуженим працівник освіти України»', 'Почесне звання «Заслужений працівник освіти України»'],
    ];

    for (const [input, expected] of cases) {
      assert.equal(normalizeAwardName(input), expected, `Failed for: ${input}`);
    }
  });
});

describe('Person name nominative conversion', () => {
  it('converts male and female accusative/dative Ukrainian names to Title Case nominative', () => {
    const cases = [
      ['ЧУГУНОВА Сергія Анатолійовича', 'Чугунов Сергій Анатолійович'],
      ['РУДНІЦЬКОГО Миколу Романовича', 'Рудніцький Микола Романович'],
      ['ЖУРБІ Ользі Миколаївні', 'Журба Ольга Миколаївна'],
      ['ЛОПАТІНУ Дарью Михайлівну', 'Лопатіна Дар’я Михайлівна'],
      ['ТОКОВОМУ Юрію Владиславовичу', 'Токовий Юрій Владиславович'],
      ['ДУМЕНКА Сергія Петровича (ЕПІФАНІЯ)', 'Думенко Сергій Петрович (Епіфаній)'],
      ['ЗІНКЕВИЧА Тимофія Семеновича (МИХАЇЛА)', 'Зінкевич Тимофій Семенович (Михаїл)'],
      ['СТЬОПОЧКІНІЙ Ірині Валеріївні', 'Стьопочкіна Ірина Валеріївна'],
      ['СІДАК-ПЕТРЕЦЬКІЙ Оксані Степанівні', 'Сідак-Петрецька Оксана Степанівна'],
      ['ЗАБОЛОТНІЙ Діані Дмитрівні', 'Заболотня Діана Дмитрівна'],
      ['БАБЕНКО Лідії Павлівні', 'Бабенко Лідія Павлівна'],
      ['КОСТЕВИЧ Олену Дмитрівну', 'Костевич Олена Дмитрівна'],
      ['КУЛЯНИЦІ Олександру Йосиповичу', 'Куляниця Олександр Йосипович'],
      ['ЗАЙЦЯ Івана Олександровича', 'Заєць Іван Олександрович'],
      ['АНДРІЙЦЯ Кирила Романовича', 'Андрієць Кирило Романович'],
      ['БОРОДАЯ Олександра Андрійовича', 'Бородай Олександр Андрійович'],
      ['ЩЕРБІ Олесю-Юліану Івановичу', 'Щерба Олесь-Юліан Іванович'],
      ['ЛИГАЧОВУ-ЧЕРНОЛУЦЬКУ Наталію Львівну', 'Лигачова-Чернолуцька Наталія Львівна'],
      ["КІФ'ЯК-ФОН-КРАЙМЕР Ользі Петрівні", 'Кіф’як-фон-Краймер Ольга Петрівна'],
      ['АЛІЗАДЕ Гусейна Аріфа огли', 'Алізаде Гусейн Аріф огли'],
      ['МЄХДІЄВУ Аміну Алі гизи', 'Мєхдієва Аміна Алі гизи'],
      ['КОНТРЕРАС-ДІДЕНКО Амелії', 'Контрерас-Діденко Амелія'],
      ['ЖЕРЕБЕЦЬ Зульфії Абдулаєвні', 'Жеребець Зульфія Абдулаєвна'],
      ['КЛЯЙНА Матьйо', 'Кляйн Матьйо'],
      ['ФАХАРДО АСТУДІЛЬЙО Гарольда Едуардо', 'Фахардо Астудільйо Гарольд Едуардо'],
      ['РОДРІГЕЗА ФЛОРЕСА Хав’єра Джованні', 'Родрігез Флорес Хав’єр Джованні'],
      [
        'Фон ГАБСБУРГА-ЛОТРІНҐЕНА Карла Томаса Роберта Марію Франціскуса Георга Банама',
        'Фон Габсбург-Лотрінґен Карл Томас Роберт Марія Франціскус Георг Банам',
      ],
      ['НОЙБАУР Мону', 'Нойбаур Мона'],
      ['ЧХАЇДЗЕ Гіоргі', 'Чхаїдзе Гіоргі'],
    ];

    for (const [input, expected] of cases) {
      assert.equal(toNominativePersonName(input), expected, `Failed for: ${input}`);
    }
  });
});

describe('Position, military unit, and place nominative conversion', () => {
  it('converts military/special ranks and civilian roles without corrupting trailing text', () => {
    assert.equal(toNominativePosition('солдата'), 'солдат');
    assert.equal(toNominativePosition('старшому солдату'), 'старший солдат');
    assert.equal(toNominativePosition('молодшого сержанта'), 'молодший сержант');
    assert.equal(toNominativePosition('старшого сержанта поліції'), 'старший сержант поліції');
    assert.equal(toNominativePosition('головного майстер-сержанта служби цивільного захисту'), 'головний майстер-сержант служби цивільного захисту');
    assert.equal(toNominativePosition("матері п'яти дітей, м. Харків"), 'мати п’яти дітей, м. Харків');
    assert.equal(toNominativePosition('донорові, Дніпропетровська область'), 'донор, Дніпропетровська область');
    assert.equal(toNominativePosition('кураторам виставки'), 'куратор виставки');
    assert.equal(toNominativePosition('учасника бойових дій'), 'учасник бойових дій');
    assert.equal(toNominativePosition('срібного призера з бігу'), 'срібний призер з бігу');
    assert.equal(toNominativePosition('першому заступникові голови'), 'перший заступник голови');
    assert.equal(
      toNominativePosition('Надзвичайного і Повноважного Посла України'),
      'Надзвичайний і Повноважний Посол України'
    );
    assert.equal(
      normalizeTypo('Товариства з обмеженою відповідальністю "Видавництво "Ранок"", м. Харків'),
      'Товариства з обмеженою відповідальністю «Видавництво “Ранок”», м. Харків'
    );
  });

  it('handles wrapped positions, dashless ranks, typo Нагородитимедаллю, and Title-Case surnames in parser', () => {
    const raw = [
      'УКАЗ ПРЕЗИДЕНТА УКРАЇНИ',
      'Про відзначення державними нагородами України',
      'постановляю:',
      'Нагородити орденом «За мужність» III ступеня',
      'ПЕТРЕНКА',
      'Івана Івановича',
      '—',
      'завідувача кафедри екології та збалансованого',
      'природокористування',
      'ФЕДАСЮКА',
      'Дмитра Васильовича',
      '—',
      'завідувача кафедри',
      'ТАРАПАЦЬКОГО',
      'Петра Йосифовича',
      '(посмертно)',
      'сержанта',
      'ТАРАСЮКА',
      'Миколу Володимировича',
      '-',
      'матроса',
      'Нагородитимедаллю “За військову службу Україні”',
      'БАКУЛІНА',
      'Олександра Сергійовича',
      '-',
      'матроса',
      'Андрєєва',
      'Сергія Ігоровича',
      '—',
      'старшого лейтенанта',
      'Президент України',
    ].join('\n');

    const { items } = parsePersonDecree(raw, { nreg: '999/2026', nazva: 'Про відзначення' });
    assert.equal(items.length, 6);
    assert.equal(items[0].p, 'завідувача кафедри екології та збалансованого природокористування');
    assert.equal(items[1].n, 'ФЕДАСЮКА Дмитра Васильовича');
    assert.equal(items[2].n, 'ТАРАПАЦЬКОГО Петра Йосифовича');
    assert.equal(items[2].p, 'сержанта');
    assert.equal(items[2].pm, 1);
    assert.equal(items[3].n, 'ТАРАСЮКА Миколу Володимировича');
    assert.equal(items[4].n, 'БАКУЛІНА Олександра Сергійовича');
    assert.match(items[4].a, /Медаллю/i);
    assert.equal(items[5].n, 'Андрєєва Сергія Ігоровича');
    assert.equal(items[5].p, 'старшого лейтенанта');
  });

  it('converts military unit names and place recipients to nominative', () => {
    assert.equal(
      toNominativeUnitName('429 окрему бригаду безпілотних систем Сил безпілотних систем Збройних Сил України'),
      '429 окрема бригада безпілотних систем Сил безпілотних систем Збройних Сил України'
    );
    assert.equal(
      toNominativeUnitName('23 окрему бригаду охорони громадського порядку "Хортиця" Національної гвардії України'),
      '23 окрема бригада охорони громадського порядку «Хортиця» Національної гвардії України'
    );
    assert.equal(
      toNominativeUnitName('24 окрему авіаційну ескадрилью Державної прикордонної служби України'),
      '24 окрема авіаційна ескадрилья Державної прикордонної служби України'
    );
    assert.equal(toNominativePlaceRecipient('Місту Запоріжжя'), 'Місто Запоріжжя');
    assert.equal(
      toNominativePlaceRecipient('Народу Сполученого Королівства Великої Британії і Північної Ірландії'),
      'Народ Сполученого Королівства Великої Британії і Північної Ірландії'
    );
  });
});

describe('RNBO strict namesake matching', () => {
  const index = buildRnboIndex([
    {
      sid: '1',
      name: 'Бойко Олена Григорівна',
      status: 'active',
      citizenship: 'Україна',
      birthdate: '1969-11-22',
      decreeNumber: '401/2022',
      decreeDate: '2022-06-09',
    },
    {
      sid: '2',
      name: 'Іванов Петро',
      status: 'expired',
      citizenship: 'Україна',
      decreeNumber: '100/2021',
      decreeDate: '2021-03-01',
    },
    {
      sid: '3',
      name: 'Зайцев Олександр Володимирович',
      status: 'active',
      citizenship: 'Російська Федерація',
      decreeNumber: '1145/2026',
      decreeDate: '2026-11-28',
    },
  ]);

  it('matches exact 3-token names and rejects different patronymics', () => {
    const ok = findRnboMatches('Бойко Олена Григорівна', index, {
      position: 'народна артистка України',
      decreeYear: 2010,
    });
    assert.equal(ok.length, 1);
    assert.equal(ok[0].d, '401/2022');
    assert.equal(ok[0].b, '1969-11-22');
    assert.equal(ok[0].st, 'active');

    const diffPatronymic = findRnboMatches('Бойко Олена Іванівна', index);
    assert.equal(diffPatronymic.length, 0);
  });

  it('matches 2-token names when patronymic is absent on either side', () => {
    const rnboNoPat = findRnboMatches('Іванов Петро Сергійович', index);
    assert.equal(rnboNoPat.length, 1);
    assert.equal(rnboNoPat[0].st, 'expired');

    const awardNoPat = findRnboMatches('Бойко Олена', index);
    assert.equal(awardNoPat.length, 1);
    assert.equal(awardNoPat[0].d, '401/2022');
  });

  it('excludes Russian citizens in RNBO and military/special ranks awarded from 2014 onward', () => {
    assert.equal(isRussianCitizenRnbo({ citizenship: 'Російська Федерація' }), true);
    assert.equal(isRussianCitizenRnbo({ citizenship: 'Україна, Російська Федерація' }), false);
    assert.equal(isRussianCitizenRnbo({ citizenship: 'Україна' }), false);

    // Russian citizen excluded at index time
    assert.equal(findRnboMatches('Зайцев Олександр Володимирович', index).length, 0);

    // Military / special ranks excluded from 2014 onward, but allowed before 2014
    assert.equal(isMilitaryOrSpecialRank('солдат'), true);
    assert.equal(isMilitaryOrSpecialRank('штаб-сержант'), true);
    assert.equal(isMilitaryOrSpecialRank('майор поліції'), true);
    assert.equal(isMilitaryOrSpecialRank('підполковник служби цивільного захисту'), true);
    assert.equal(isMilitaryOrSpecialRank('директор театру'), false);

    assert.equal(
      findRnboMatches('Іванов Петро Сергійович', index, {
        position: 'молодший сержант',
        decreeYear: 2026,
      }).length,
      0
    );
    assert.equal(
      findRnboMatches('Іванов Петро Сергійович', index, {
        position: 'майор поліції',
        decreeYear: 2014,
      }).length,
      0
    );
    assert.equal(
      findRnboMatches('Іванов Петро Сергійович', index, {
        position: 'полковник',
        decreeYear: 2012,
      }).length,
      1
    );
  });
});
