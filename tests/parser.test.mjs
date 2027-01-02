import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  categorizeAwardName,
  parsePersonDecree,
  parsePlaceDecree,
  parseUnitDecree,
} from '../scripts/lib/rada-text-parser.mjs';
import {
  toNominativePersonName,
  toNominativePosition,
} from '../scripts/lib/uk-nominative.mjs';

describe('Rada decree text parser', () => {
  it('parses 4-line tabular blocks (format of 124/2026)', () => {
    const sample = `Указ
Президента України
Про відзначення державними нагородами України
За особисту мужність постановляю:
Нагородити орденом Богдана Хмельницького III ступеня
БЕРЕЛЕТА
Романа Сергійовича
—
підполковника
ГУДЗЯ
В'ячеслава Руслановича
—
капітана (посмертно)
Президент України
В. ЗЕЛЕНСЬКИЙ`;

    const res = parsePersonDecree(sample, {
      nreg: '124/2026',
      nazva: 'Про відзначення державними нагородами України',
    });
    assert.equal(res.grounds, 'За особисту мужність');
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].n, 'БЕРЕЛЕТА Романа Сергійовича');
    assert.equal(res.items[0].p, 'підполковника');
    assert.equal(res.items[0].c, 'order');
    assert.equal(res.items[0].pm, undefined);
    assert.equal(res.items[1].n, "ГУДЗЯ В'ячеслава Руслановича");
    assert.equal(res.items[1].p, 'капітана');
    assert.equal(res.items[1].pm, 1);
  });

  it('parses multi-person comma-separated laureates (format of 220/2026)', () => {
    const sample = `Указ
Президента України
Про присудження Національної премії України імені Тараса Шевченка
На підставі подання Комітету постановляю:
1. Присудити Національну премію України імені Тараса Шевченка 2026 року:
ГАУК Тетяні Андріївні, ГРОЗОВСЬКІЙ Олені Олегівні, кураторам виставки, ПОДОЛЬЦЕВІЙ Дар'ї Олександрівні, дизайнерці виставки, - за виставковий проєкт "Алла Горська. Боривітер";
2. Установити на 2026 рік розмір премії 484 тисячі гривень.
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '220/2026',
      nazva: 'Про присудження Національної премії України імені Тараса Шевченка',
    });
    assert.equal(res.items.length, 3);
    assert.equal(res.items[0].n, 'ГАУК Тетяні Андріївні');
    assert.equal(res.items[0].p, 'кураторам виставки');
    assert.equal(res.items[1].n, 'ГРОЗОВСЬКІЙ Олені Олегівні');
    assert.equal(res.items[1].p, 'кураторам виставки');
    assert.equal(res.items[2].n, "ПОДОЛЬЦЕВІЙ Дар'ї Олександрівні");
    assert.equal(res.items[2].p, 'дизайнерці виставки');
    assert.equal(res.items[2].g, 'за виставковий проєкт "Алла Горська. Боривітер"');
  });

  it('parses prefix-role creative collective (format of 935/2026)', () => {
    const sample = `Указ
Президента України
Про присудження Державної премії України імені Олександра Довженка 2026 року
На підставі подання Комітету постановляю:
1. Присудити Державну премію України імені Олександра Довженка 2026 року творчому колективу – режисерці ЖУРБІ Ользі Миколаївні, композитору ТАТАРЧЕНКУ Ярославу Володимировичу – за створення фільму "Пісні землі".
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '935/2026',
      nazva: 'Про присудження Державної премії України імені Олександра Довженка 2026 року',
    });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].n, 'ЖУРБІ Ользі Миколаївні');
    assert.equal(res.items[0].p, 'режисерці');
    assert.equal(res.items[1].n, 'ТАТАРЧЕНКУ Ярославу Володимировичу');
    assert.equal(res.items[1].p, 'композитору');
    assert.equal(res.items[0].g, 'за створення фільму "Пісні землі"');
  });

  it('parses collective works with sub-grounds (format of 1136/2026)', () => {
    const sample = `Указ
Президента України
Про присудження Національної премії України імені Бориса Патона 2026 року
На підставі подання постановляю:
1. Присудити Національну премію України імені Бориса Патона 2026 року:
– за роботу "Кібермоніторинг об'єктів критичної інфраструктури":
СТІРЕНКУ Сергію Григоровичу – докторові технічних наук
БАБЕНКО Лідії Павлівні – кандидатові біологічних наук (посмертно);
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '1136/2026',
      nazva: 'Про присудження Національної премії України імені Бориса Патона 2026 року',
    });
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].g, 'за роботу "Кібермоніторинг об\'єктів критичної інфраструктури"');
    assert.equal(res.items[1].pm, 1);
  });

  it('parses single-line inline Hero of Ukraine decree (format of 1112/2026)', () => {
    const sample = `Указ
Президента України
Про присвоєння М. Сидорову звання Герой України
За особисту мужність постановляю:
Присвоїти звання Герой України з удостоєнням ордена "Золота Зірка" СИДОРОВУ Максиму Ігоровичу — капітану поліції (посмертно).
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '1112/2026',
      nazva: 'Про присвоєння М. Сидорову звання Герой України',
    });
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].n, 'СИДОРОВУ Максиму Ігоровичу');
    assert.equal(res.items[0].c, 'hero');
    assert.equal(res.items[0].p, 'капітану поліції');
    assert.equal(res.items[0].pm, 1);
  });

  it('parses military unit and city/place honor decrees', () => {
    const unitSample = `Указ
Президента України
Про відзначення почесною відзнакою "За мужність та відвагу"
З метою гідного вшанування мужності постановляю:
1. Відзначити почесною відзнакою "За мужність та відвагу" 42 окрему механізовану бригаду імені Героя України Валерія Гудзя Сухопутних військ Збройних Сил України.
Президент України`;

    const units = parseUnitDecree(unitSample, {
      nreg: '382/2026',
      date: '2026-05-14',
      url: 'https://zakon.rada.gov.ua/laws/show/382/2026',
    });
    assert.equal(units.length, 1);
    assert.match(units[0].unit, /^42 окрему механізовану бригаду/);

    const placeSample = `Указ
Президента України
Про присвоєння почесної відзнаки "Місто-герой України" місту Запоріжжя
З метою відзначення подвигу постановляю:
1. Присвоїти почесну відзнаку "Місто-герой України" місту Запоріжжя.
2. Цей Указ набирає чинності з дня його опублікування.
Президент України`;

    const place = parsePlaceDecree(placeSample, {
      nreg: '1198/2026',
      date: '2026-12-05',
      nazva: 'Про присвоєння почесної відзнаки "Місто-герой України" місту Запоріжжя',
      url: 'https://zakon.rada.gov.ua/laws/show/1198/2026',
    });
    assert.equal(place.awardType, 'Місто-герой України');
    assert.equal(place.recipient, 'Місту Запоріжжя');
  });

  it('parses 5-line posthumous, split-line, compound-surname, ecclesiastical, and particle tabular blocks', () => {
    const sample = `Указ
Президента України
Про відзначення державними нагородами України
За особисту мужність постановляю:
Нагородити орденом «За мужність» III ступеня
КОНЄВА
Дмитра Михайловича
(посмертно)
—
солдата
МІРЗОЄВА
Азіза Джахіда огли
(посмертно)
—
майора
ШЕПУ
Юрія Васильовича
(посмертно
—
солдата
ЖЕРЕБЕЦЬКОГО
Олега-Володимира
Андрійовича
—
солдата
ВАН ЗУЙЛЕНА
ВАН НЮВЕЛЬТА
Еврарда
-
виконавчого директора Міжнародної компанії «Sibelco», Королівство Бельгія
Фон ГАБСБУРГА-ЛОТРІНҐЕНА Карла Томаса Роберта Марію Франціскуса Георга Банама
-
почесного президента Пан'європейського руху Австрії
ДУМЕНКА
Сергія Петровича
(ЕПІФАНІЯ)
—
предстоятеля Православної церкви України
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '262/2026',
      nazva: 'Про відзначення державними нагородами України',
    });
    assert.equal(res.items.length, 7);

    assert.equal(res.items[0].n, 'КОНЄВА Дмитра Михайловича');
    assert.equal(res.items[0].pm, 1);
    assert.equal(res.items[0].p, 'солдата');

    assert.equal(res.items[1].n, 'МІРЗОЄВА Азіза Джахіда огли');
    assert.equal(res.items[1].pm, 1);
    assert.equal(res.items[1].p, 'майора');

    assert.equal(res.items[2].n, 'ШЕПУ Юрія Васильовича');
    assert.equal(res.items[2].pm, 1);
    assert.equal(res.items[2].p, 'солдата');

    assert.equal(res.items[3].n, 'ЖЕРЕБЕЦЬКОГО Олега-Володимира Андрійовича');
    assert.equal(res.items[3].pm, undefined);
    assert.equal(res.items[3].p, 'солдата');

    assert.equal(res.items[4].n, 'ВАН ЗУЙЛЕНА ВАН НЮВЕЛЬТА Еврарда');
    assert.match(res.items[4].p, /^виконавчого директора/);

    assert.equal(
      res.items[5].n,
      'Фон ГАБСБУРГА-ЛОТРІНҐЕНА Карла Томаса Роберта Марію Франціскуса Георга Банама'
    );
    assert.match(res.items[5].p, /^почесного президента/);

    assert.equal(res.items[6].n, 'ДУМЕНКА Сергія Петровича (ЕПІФАНІЯ)');
    assert.equal(res.items[6].p, 'предстоятеля Православної церкви України');
  });

  it('parses monarchs with Roman numerals and protocol-title foreign decrees', () => {
    const sample = `Указ
Президента України
Про нагородження
За визначний особистий внесок постановляю:
Нагородити орденом "За заслуги" I ступеня Його Королівську Величність АБДАЛЛУ II БІН АЛЬ-ХУСЕЙНА - Короля Йорданського Хашимітського Королівства.
Нагородити орденом Свободи Його Величність Короля Швеції КАРЛА XVI ГУСТАВА.
Нагородити орденом "За заслуги" I ступеня її Величність Королеву Швеції СІЛЬВІЮ.
Нагородити орденом князя Ярослава Мудрого I ступеня Його Високоповажність пана Лєха КАЧИНСЬКОГО - Президента Республіки Польща.
Нагородити орденом князя Ярослава Мудрого I ступеня Його Величність шейха Хамада бін Халіфу Аль Тані - Еміра Держави Катар.
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '698/2011',
      nazva: 'Про нагородження',
    });
    assert.equal(res.items.length, 5);

    assert.equal(toNominativePersonName(res.items[0].n), 'Абдалла II бін Аль-Хусейн');
    assert.equal(toNominativePosition(res.items[0].p), 'король Йорданського Хашимітського Королівства');

    assert.equal(toNominativePersonName(res.items[1].n), 'Карл XVI Густав');
    assert.equal(toNominativePosition(res.items[1].p), 'король Швеції');

    assert.equal(toNominativePersonName(res.items[2].n), 'Сільвія');
    assert.equal(toNominativePosition(res.items[2].p), 'королева Швеції');

    assert.equal(toNominativePersonName(res.items[3].n), 'Качинський Лєх');
    assert.equal(toNominativePosition(res.items[3].p), 'президент Республіки Польща');

    assert.equal(toNominativePersonName(res.items[4].n), 'Хамад бін Халіфа аль Тані');
    assert.equal(toNominativePosition(res.items[4].p), 'емір Держави Катар');
  });

  it('inherits (посмертно) from award section headers only until the next section and rejects header/agency artifacts', () => {
    const sample = `Указ
Президента України
Про відзначення державними нагородами України
За особисту мужність постановляю:
Нагородити орденом "За заслуги" ІІІ ступеня
МОТОРНОГО
Олександра Миколайовича
-
спеціального кореспондента
Нагородити орденом “За мужність” ІІІ ступеня (посмертно)
ЛЕВІНА
Максима Євгеновича
-
фотокореспондента
Нагородити медаллю "За працю і звитягу"
ІВАНЕНКА
Петра Івановича
-
інженера Спеціального загону
ДСНС України
Присвоїти звання Герой України з удостоєнням ордена “Золота Зірка” (посмертно)
ШАТОХІНУ Сергію Миколайовичу - командирові відділення Головного управління ДСНС України в Одеській області.
Нагородити орденом князя Ярослава Мудрого ІІ ступеня Валдіса ДОМБРОВСКІСА - Віце-президента Європейської Комісії.
Президент України`;

    const res = parsePersonDecree(sample, {
      nreg: '394/2022',
      nazva: 'Про відзначення державними нагородами України',
    });

    assert.equal(res.items.length, 5);
    assert.equal(res.items[0].n, 'МОТОРНОГО Олександра Миколайовича');
    assert.equal(res.items[0].pm, undefined);

    assert.equal(res.items[1].n, 'ЛЕВІНА Максима Євгеновича');
    assert.equal(res.items[1].pm, 1);

    assert.equal(res.items[2].n, 'ІВАНЕНКА Петра Івановича');
    assert.equal(res.items[2].pm, undefined);
    assert.match(res.items[2].p, /ДСНС України/);

    assert.equal(res.items[3].n, 'ШАТОХІНУ Сергію Миколайовичу');
    assert.equal(res.items[3].pm, 1);

    assert.equal(toNominativePersonName(res.items[4].n), 'Домбровскіс Валдіс');
    assert.equal(res.items[4].pm, undefined);
  });

  it('categorizes award types accurately', () => {
    assert.equal(categorizeAwardName('Звання Герой України'), 'hero');
    assert.equal(categorizeAwardName('Орденом Свободи'), 'order');
    assert.equal(categorizeAwardName('Медаллю «За військову службу Україні»'), 'medal');
    assert.equal(categorizeAwardName('Почесне звання "Мати-героїня"'), 'title');
    assert.equal(categorizeAwardName('Відзнакою Президента України «Хрест бойових заслуг»'), 'distinction');
    assert.equal(categorizeAwardName('Національну премію України імені Тараса Шевченка'), 'prize');
  });
});
