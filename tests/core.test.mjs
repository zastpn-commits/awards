import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseDelimitedString } from '../scripts/lib/tsv.mjs';
import {
  extractDeprivationSanctionLabel,
  hasAwardDeprivationSanction,
  mapRnboRowToRecord,
  parseAliases,
} from '../scripts/parse-rnbo.mjs';
import { classifyDecree, isAwardCandidate, parseDocLine } from '../scripts/lib/rada-classifier.mjs';
import {
  buildDecreeUrl,
  buildPaginationModel,
  formatDateUa,
  hasMinimumQueryLength,
  matchesQueryTokens,
  normalizeText,
  stemUkToken,
  tokenizeForSearch,
} from '../src/lib/search-utils.mjs';

describe('TSV parser', () => {
  it('handles tabs, quoted fields, escaped quotes, and embedded newlines', () => {
    const sample =
      '\uFEFFsid\tname\tnotes\r\n' +
      '1\tІваненко Іван\t"Рядок 1\nРядок ""2"" з\tтабом"\r\n' +
      '2\tПетренко Петро\tПростий текст';
    const rows = parseDelimitedString(sample, { delimiter: '\t' });
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], ['sid', 'name', 'notes']);
    assert.deepEqual(rows[1], ['1', 'Іваненко Іван', 'Рядок 1\nРядок "2" з\tтабом']);
    assert.deepEqual(rows[2], ['2', 'Петренко Петро', 'Простий текст']);
  });
});

describe('RNBO deprivation parser helpers', () => {
  it('detects state award deprivation sanctions', () => {
    assert.equal(
      hasAwardDeprivationSanction(
        '[1] блокування активів; [24] позбавлення державних нагород України, інших форм відзначення'
      ),
      true
    );
    assert.equal(
      hasAwardDeprivationSanction('[1] блокування активів; [21] відмова в наданні віз'),
      false
    );
  });

  it('extracts clean sanction label and deduplicates aliases', () => {
    assert.equal(
      extractDeprivationSanctionLabel(
        '[1] блокування активів; [24] позбавлення державних нагород України, інших форм відзначення'
      ),
      'позбавлення державних нагород України, інших форм відзначення'
    );
    assert.deepEqual(
      parseAliases('Іванов Іван; Ivanov Ivan; Іванов Іван Іванович', 'Іванов Іван', 'Ivanov Ivan'),
      ['Іванов Іван Іванович']
    );
  });

  it('maps RNBO row to compact record omitting default sanction text', () => {
    const rec = mapRnboRowToRecord({
      sid: '12345',
      name: 'Тестова Особа',
      translit_name: 'Testova Osoba',
      aliases: 'Тестова Особа; Test Persona',
      status: 'active',
      birthdate: '1970-01-02',
      citizenship: 'Російська Федерація',
      active_sanctions:
        '[24] позбавлення державних нагород України, інших форм відзначення',
      last_action_decree: '779/2024',
      decree_date: '2024-11-22',
      sanctions_term: 'Безстроково',
    });
    assert.equal(rec.sid, '12345');
    assert.equal(rec.sanction, undefined);
    assert.deepEqual(rec.aliases, ['Test Persona']);
    assert.equal(rec.decreeNumber, '779/2024');
  });
});

describe('Rada doc.txt classifier (real 2026 edge cases)', () => {
  const cases = [
    [
      '559167\t1198/2026\tПро присвоєння почесної відзнаки "Місто-герой України" місту Запоріжжя\t5\t3\t4:20261205:1198/2026\t\t1\t20261205',
      'award_place',
    ],
    [
      '554333\t382/2026\tПро відзначення почесною відзнакою "За мужність та відвагу"\t5\t3\t4:20260514:382/2026\t\t1\t20260514',
      'award_unit',
    ],
    [
      '555032\t491/2026\tПитання почесної відзнаки «Громада-рятівник»\t5\t3|11\t4:20260611:491/2026\t\t1\t20260611',
      'normative_or_other',
    ],
    [
      '557753\t1022/2026\tПро призначення стипендій імені Тараса Шевченка учням закладів загальної середньої освіти\t0\t3\t4:20261002:1022/2026\t\t1\t20261002',
      'normative_or_other',
    ],
    [
      '553278\t288/2026\tПро внесення змін до деяких указів Президента України\t0\t3\t4:20260330:288/2026\t\t1\t20260330',
      'award_amendment',
    ],
    [
      '556355\t124/2026\tПро відзначення державними нагородами України\t0\t3\t4:20260217:124/2026\t\t1\t20260217',
      'award_person',
    ],
    [
      '552672\t220/2026\tПро присудження Національної премії України імені Тараса Шевченка\t0\t3\t4:20260305:220/2026\t\t1\t20260305',
      'award_person',
    ],
    [
      '558910\t1136/2026\tПро присудження Національної премії України імені Бориса Патона 2026 року\t0\t3\t4:20261123:1136/2026\t\t1\t20261123',
      'award_person',
    ],
    [
      '555555\t552/2026\tПро присвосння Ю. Ілляшенку звання Герой України\t0\t3\t4:20260701:552/2026\t\t1\t20260701',
      'award_person',
    ],
    [
      '559200\t1266/2026\tПро присвоєння почесного найменування 122 окремій бригаді\t5\t3\t4:20261224:1266/2026\t\t2\t20261224',
      'normative_or_other',
    ],
  ];

  for (const [line, expected] of cases) {
    it(`classifies ${line.split('\t')[1]} as ${expected}`, () => {
      const doc = parseDocLine(line);
      assert.ok(doc);
      assert.equal(classifyDecree(doc), expected);
    });
  }

  it('recognizes award candidates by klasy even if title is generic', () => {
    const doc = parseDocLine(
      '1\t10/2026\tПро деякі питання\t0\t3\t4:20260110:10/2026\t530\t1\t20260110'
    );
    assert.equal(isAwardCandidate(doc), true);
  });

  it('classifies pre-2000 honorific title decrees with recipient name in title as award_person', () => {
    const doc1 = parseDocLine(
      '100\t442/98\tПро присвоєння А.Гайдамаці почесного звання "Народний художник України"\t0\t3\t4:19980501:442/98\t535\t3\t19980501'
    );
    assert.equal(classifyDecree(doc1), 'award_person');

    const doc2 = parseDocLine(
      '101\t210/98\tПро відзначення нагородами України медичних працівників\t0\t3\t4:19980301:210/98\t530\t3\t19980301'
    );
    assert.equal(classifyDecree(doc2), 'award_person');

    const doc3 = parseDocLine(
      '102\t918/2003\tПро присвоєння В. Колесникову військового звання\t0\t3\t4:20030820:918/2003\t\t3\t20030820'
    );
    assert.equal(classifyDecree(doc3), 'normative_or_other');
  });

  it('classifies non-named mass award decrees as award_group', () => {
    const g1 = parseDocLine(
      '200\t190/2009\tПро нагородження ювілейною медаллю "65 лет Победы в Великой Отечественной войне 1941-1945 гг."\t5\t3\t4:20090326:190/2009\t530\t0\t20090326'
    );
    assert.equal(classifyDecree(g1), 'award_group');

    const g2 = parseDocLine(
      '201\t249/2015\tПро встановлення відзнаки Президента України - ювілейної медалі «70 років Перемоги над нацизмом»\t5\t3|11\t4:20150429:249/2015\t530\t0\t20150429'
    );
    assert.equal(classifyDecree(g2), 'award_group');

    const g3 = parseDocLine(
      '202\t559/2022\tПро відзнаку Президента України "За оборону України"\t5\t3|11\t4:20220805:559/2022\t530\t0\t20220805'
    );
    assert.equal(classifyDecree(g3), 'award_group');

    const g4 = parseDocLine(
      '203\t323/2026\tПро відзнаку Президента України "За участь у ліквідації наслідків аварії на Чорнобильській АЕС"\t5\t3|11\t4:20260426:323/2026\t530\t0\t20260426'
    );
    assert.equal(classifyDecree(g4), 'award_group');

    // Named-decree jubilee medals & drawing/blank attachments stay normative_or_other
    const n1 = parseDocLine(
      '204\t615/2011\tПро встановлення відзнаки Президента України - ювілейної медалі "20 років незалежності України"\t5\t3|11\t4:20110530:615/2011\t530\t0\t20110530'
    );
    assert.equal(classifyDecree(n1), 'normative_or_other');
  });
});

describe('Ukrainian name search & normalization', () => {
  it('matches nominative queries against accusative and dative decree forms', () => {
    const targets = [
      'СИДОРОВУ Максиму Ігоровичу',
      'ПЕТРЕНКА Олександра Івановича',
      "ЛУК'ЯНЕНКУ Сергію Дем’яновичу",
      'СІДАК-ПЕТРЕЦЬКІЙ Оксані Степанівні',
    ];
    const queries = [
      ['Сидоров Максим Ігорович', targets[0]],
      ['Петренко Олександр Іванович', targets[1]],
      ['Лук’яненко Сергій Демянович', targets[2]],
      ['Сідак-Петрецька Оксана Степанівна', targets[3]],
    ];
    for (const [q, t] of queries) {
      const qTokens = tokenizeForSearch(q);
      const tTokens = tokenizeForSearch(t);
      const tStems = tTokens.map(stemUkToken);
      assert.equal(
        matchesQueryTokens(qTokens, tTokens, tStems),
        true,
        `Expected "${q}" to match "${t}"`
      );
    }
  });

  it('does not falsely match unrelated names or shorter prefix-collision surnames', () => {
    const cases = [
      ['Коваленко Іван', 'СИДОРОВУ Максиму Ігоровичу'],
      ['Коваленко', 'КОВАЛЯ Віталія Степановича'],
      ['Шевченко', 'ШЕВЧУКА Олександра Івановича'],
    ];
    for (const [q, t] of cases) {
      const qTokens = tokenizeForSearch(q);
      const tTokens = tokenizeForSearch(t);
      const tStems = tTokens.map(stemUkToken);
      assert.equal(
        matchesQueryTokens(qTokens, tTokens, tStems),
        false,
        `Did not expect "${q}" to match "${t}"`
      );
    }
  });

  it('handles Ukrainian dative consonant alternations (г/з, к/ц, х/с) and -ій/-ія/-ію stems', () => {
    const cases = [
      ['Ольга Журба', 'ЖУРБІ Ользі Миколаївні'],
      ['Наталка Муха', 'МУСІ Наталці Іванівні'],
      ['Сергія Петренка', 'Петренко Сергій Іванович'],
      ['Юрій Коваленко', 'КОВАЛЕНКУ Юрію Олександровичу'],
    ];
    for (const [q, t] of cases) {
      const qTokens = tokenizeForSearch(q);
      const tTokens = tokenizeForSearch(t);
      const tStems = tTokens.map(stemUkToken);
      assert.equal(
        matchesQueryTokens(qTokens, tTokens, tStems),
        true,
        `Expected "${q}" to match "${t}"`
      );
    }
  });

  it('enforces minimum alphanumeric query length ignoring punctuation and hyphens', () => {
    assert.equal(hasMinimumQueryLength(''), false);
    assert.equal(hasMinimumQueryLength('--'), false);
    assert.equal(hasMinimumQueryLength('...'), false);
    assert.equal(hasMinimumQueryLength('а.'), false);
    assert.equal(hasMinimumQueryLength(' а '), false);
    assert.equal(hasMinimumQueryLength('Ян'), true);
    assert.equal(hasMinimumQueryLength('О. Ж.'), true);
    assert.equal(hasMinimumQueryLength('Коваленко'), true);
  });

  it('formats dates and builds canonical decree URLs', () => {
    assert.equal(normalizeText("Дем'яненко"), normalizeText('Дем’яненко'));
    assert.equal(formatDateUa('2026-12-05'), '05.12.2026');
    assert.equal(buildDecreeUrl('1198/2026'), 'https://zakon.rada.gov.ua/laws/show/1198/2026');
    assert.equal(buildDecreeUrl('invalid'), null);
  });

  it('builds compact numbered pagination sequences', () => {
    assert.deepEqual(buildPaginationModel(1, 1), []);
    assert.deepEqual(buildPaginationModel(2, 5), [1, 2, 3, 4, 5]);
    assert.deepEqual(buildPaginationModel(1, 424), [1, 2, 'ellipsis', 424]);
    assert.deepEqual(buildPaginationModel(5, 424), [1, 'ellipsis', 4, 5, 6, 'ellipsis', 424]);
    assert.deepEqual(buildPaginationModel(424, 424), [1, 'ellipsis', 423, 424]);
  });
});
