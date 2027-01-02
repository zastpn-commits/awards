import {
  buildDecreeUrl,
  buildPaginationModel,
  formatDateUa,
  hasMinimumQueryLength,
  matchesQueryTokens,
  stemUkToken,
  tokenizeForSearch,
} from '../lib/search-utils.mjs';

const PAGE_SIZE = 40;
const numFmt = new Intl.NumberFormat('uk-UA');
const ukCollator = new Intl.Collator('uk', { sensitivity: 'base' });

const CATEGORY_ORDER = [
  'hero',
  'order',
  'medal',
  'title',
  'distinction',
  'prize',
  'unit_honor',
  'place_honor',
  'group_honor',
];

const CATEGORY_LABELS = {
  hero: 'Звання Герой України',
  order: 'Ордени',
  medal: 'Медалі',
  title: 'Почесні звання',
  distinction: 'Відзнаки Президента',
  prize: 'Державні премії',
  unit_honor: 'Відзнака «За мужність та відвагу»',
  place_honor: 'Почесні відзнаки міст і громад',
  group_honor: 'Непоіменні нагородження',
};

const DEGREE_ORDER = ['I', 'II', 'III', 'IV', 'V'];
const DEGREE_RE = /\s+(I{1,3}|IV|V)\s+ступеня$/i;

function splitAwardDegree(awardName) {
  if (!awardName) return { base: '', degree: '' };
  const m = DEGREE_RE.exec(awardName);
  if (!m) return { base: awardName, degree: '' };
  return {
    base: awardName.slice(0, m.index).trim(),
    degree: m[1].toUpperCase(),
  };
}

function formatAwardFilterLabel(awardBase) {
  const m = /^Почесне\s+звання\s+«([^»]+)»$/i.exec(awardBase || '');
  return m ? m[1] : awardBase;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function appendDecreeText(parent, decreeNumber, dateStr) {
  parent.appendChild(document.createTextNode('Указ Президента України № '));
  parent.appendChild(el('span', 'mono', decreeNumber));
  if (dateStr) {
    parent.appendChild(document.createTextNode(' від '));
    parent.appendChild(el('span', 'mono', dateStr));
  }
}

function createDecreeLink(decreeNumber, dateStr) {
  const url = buildDecreeUrl(decreeNumber);
  if (url) {
    const a = el('a', 'decree-link');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    appendDecreeText(a, decreeNumber, dateStr);
    return a;
  }
  const span = el('span');
  appendDecreeText(span, decreeNumber, dateStr);
  return span;
}

function extractYear(isoDate, decreeNumber) {
  if (isoDate && /^\d{4}/.test(isoDate)) return isoDate.slice(0, 4);
  const m = /\/(\d{4})$/.exec(decreeNumber || '');
  return m ? m[1] : '2026';
}

function parseListParam(params, key) {
  const val = params.get(key);
  if (!val) return new Set();
  return new Set(
    val
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function initRegistryApp({ base, units = [], places = [], groups = [], years = [2026] }) {
  // Collapse sidebar drawer by default on narrow screens
  const filtersDrawer = document.getElementById('filters-drawer');
  if (filtersDrawer && window.matchMedia('(max-width: 900px)').matches) {
    filtersDrawer.removeAttribute('open');
  }

  const resetBtn = document.getElementById('filters-reset');
  const activeCountEl = document.getElementById('active-filters-count');
  const entityButtons = Array.from(document.querySelectorAll('[data-entity]'));
  const categoriesEl = document.getElementById('filter-categories');
  const awardsListEl = document.getElementById('filter-awards-list');
  const awardSearchInput = document.getElementById('filter-award-search');
  const badgeAwardsEl = document.getElementById('badge-awards-selected');
  const degreeSelect = document.getElementById('filter-degree-select');
  const decreesListEl = document.getElementById('filter-decrees-list');
  const decreeSearchInput = document.getElementById('filter-decree-search');
  const badgeDecreesEl = document.getElementById('badge-decrees-selected');
  const yearsListEl = document.getElementById('filter-years-list');
  const badgeYearsEl = document.getElementById('badge-years-selected');
  const rnboGroupEl = document.getElementById('filter-group-rnbo');
  const rnboOnlyCheckbox = document.getElementById('filter-rnbo-only');
  const rnboOnlyCountEl = document.getElementById('count-rnbo-only');

  const searchInput = document.getElementById('person-search-input');
  const clearBtn = document.getElementById('person-search-clear');
  const statusEl = document.getElementById('search-status');
  const resultsEl = document.getElementById('search-results');
  const paginationEl = document.getElementById('search-pagination');

  const initialParams = new URLSearchParams(window.location.search);
  const paramEntity = initialParams.get('entity');
  const paramDeg = initialParams.get('deg');
  const paramPage = Number.parseInt(initialParams.get('page') || '1', 10);

  const state = {
    query: initialParams.get('q') || '',
    entity: ['all', 'person', 'unit', 'place', 'group'].includes(paramEntity) ? paramEntity : 'all',
    categories: parseListParam(initialParams, 'cat'),
    awards: parseListParam(initialParams, 'award'),
    degree: DEGREE_ORDER.includes(paramDeg) ? paramDeg : 'all',
    decrees: parseListParam(initialParams, 'decree'),
    years: parseListParam(initialParams, 'year'),
    rnboOnly: initialParams.get('rnbo') === '1',
    page: Number.isFinite(paramPage) && paramPage > 1 ? paramPage : 1,
    awardFilterQuery: '',
    decreeFilterQuery: '',
    loaded: false,
    loading: false,
    error: null,
    records: [],
    decreeMeta: new Map(),
    rnboAsOf: '31.12.2026',
    matched: [],
  };

  if (state.query && searchInput) searchInput.value = state.query;
  if (rnboOnlyCheckbox) rnboOnlyCheckbox.checked = state.rnboOnly;

  function syncEntityButtons() {
    entityButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.entity === state.entity ? 'true' : 'false');
    });
  }
  syncEntityButtons();

  function countActiveFilters() {
    let n = 0;
    if (state.entity !== 'all') n++;
    n += state.categories.size;
    n += state.awards.size;
    if (state.degree !== 'all') n++;
    n += state.decrees.size;
    n += state.years.size;
    if (state.rnboOnly) n++;
    return n;
  }

  function syncUrl() {
    const url = new URL(window.location.href);
    const q = state.query.trim();

    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');

    if (state.entity !== 'all') url.searchParams.set('entity', state.entity);
    else url.searchParams.delete('entity');

    if (state.categories.size > 0) url.searchParams.set('cat', [...state.categories].join('|'));
    else url.searchParams.delete('cat');

    if (state.awards.size > 0) url.searchParams.set('award', [...state.awards].join('|'));
    else url.searchParams.delete('award');

    if (state.degree !== 'all') url.searchParams.set('deg', state.degree);
    else url.searchParams.delete('deg');

    if (state.decrees.size > 0) url.searchParams.set('decree', [...state.decrees].join('|'));
    else url.searchParams.delete('decree');

    if (state.years.size > 0) url.searchParams.set('year', [...state.years].join('|'));
    else url.searchParams.delete('year');

    if (state.rnboOnly) url.searchParams.set('rnbo', '1');
    else url.searchParams.delete('rnbo');

    if (state.page > 1) url.searchParams.set('page', String(state.page));
    else url.searchParams.delete('page');

    url.hash = '';

    const nextRelative = `${url.pathname}${url.search}`;
    const currRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextRelative !== currRelative) {
      history.replaceState(null, '', nextRelative);
    }
  }

  function matchesBaseFilters(rec, { ignore = null } = {}) {
    if (ignore !== 'entity' && state.entity !== 'all' && rec.entity !== state.entity) {
      return false;
    }
    if (ignore !== 'category' && state.categories.size > 0 && !state.categories.has(rec.category)) {
      return false;
    }
    if (ignore !== 'award' && state.awards.size > 0 && !state.awards.has(rec.awardBase)) {
      return false;
    }
    if (ignore !== 'degree' && state.degree !== 'all' && rec.degree !== state.degree) {
      return false;
    }
    if (ignore !== 'decree' && state.decrees.size > 0 && !state.decrees.has(rec.decree)) {
      return false;
    }
    if (ignore !== 'year' && state.years.size > 0 && !state.years.has(rec.year)) {
      return false;
    }
    if (ignore !== 'rnbo' && state.rnboOnly && (!rec.dep || rec.dep.length === 0)) {
      return false;
    }
    return true;
  }

  function renderCheckList(container, items, selectedSet, onToggle, emptyMessage) {
    if (!container) return;
    container.innerHTML = '';

    if (items.length === 0) {
      container.appendChild(el('p', 'check-empty', emptyMessage));
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of items) {
      const label = el('label', 'check-row');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = item.value;
      cb.checked = selectedSet.has(item.value);
      cb.addEventListener('change', () => onToggle(item.value, cb.checked));

      label.appendChild(cb);
      label.appendChild(el('span', 'check-label', item.label));
      label.appendChild(el('span', 'check-count mono', numFmt.format(item.count)));
      frag.appendChild(label);
    }
    container.appendChild(frag);
  }

  function updateSidebarFacets(qTokens) {
    const queryFiltered =
      qTokens.length > 0
        ? state.records.filter((r) => matchesQueryTokens(qTokens, r.tokens, r.stems))
        : state.records;

    // Update reset & active badge
    const activeFilters = countActiveFilters();
    if (resetBtn) resetBtn.hidden = activeFilters === 0 && state.query.trim().length === 0;
    if (activeCountEl) {
      activeCountEl.hidden = activeFilters === 0;
      activeCountEl.textContent = String(activeFilters);
    }

    // 1. Category counts (respect entity, year, rnbo, query)
    const catCounts = new Map();
    for (const rec of queryFiltered) {
      if (!matchesBaseFilters(rec, { ignore: 'category' })) continue;
      catCounts.set(rec.category, (catCounts.get(rec.category) || 0) + 1);
    }
    const catItems = CATEGORY_ORDER.filter(
      (c) => catCounts.has(c) || state.categories.has(c)
    ).map((c) => ({
      value: c,
      label: CATEGORY_LABELS[c] || c,
      count: catCounts.get(c) || 0,
    }));

    renderCheckList(
      categoriesEl,
      catItems,
      state.categories,
      (val, checked) => {
        if (checked) state.categories.add(val);
        else state.categories.delete(val);
        runSearch({ updateUrl: true, resetPage: true });
      },
      'Немає доступних типів'
    );

    // 2. Specific award counts (degrees merged into awardBase)
    const awardCounts = new Map();
    for (const rec of queryFiltered) {
      if (!matchesBaseFilters(rec, { ignore: 'award' })) continue;
      if (!rec.awardBase) continue;
      awardCounts.set(rec.awardBase, (awardCounts.get(rec.awardBase) || 0) + 1);
    }
    for (const sel of state.awards) {
      if (!awardCounts.has(sel)) awardCounts.set(sel, 0);
    }

    const awardFilterTokens = tokenizeForSearch(state.awardFilterQuery);
    const awardItems = [...awardCounts.entries()]
      .filter(([name]) => {
        if (awardFilterTokens.length === 0) return true;
        const t = tokenizeForSearch(name);
        return matchesQueryTokens(awardFilterTokens, t, t.map(stemUkToken));
      })
      .sort((a, b) => {
        const aSel = state.awards.has(a[0]) ? 1 : 0;
        const bSel = state.awards.has(b[0]) ? 1 : 0;
        if (aSel !== bSel) return bSel - aSel;
        return b[1] - a[1] || ukCollator.compare(a[0], b[0]);
      })
      .map(([name, count]) => ({ value: name, label: formatAwardFilterLabel(name), count }));

    if (badgeAwardsEl) {
      badgeAwardsEl.hidden = state.awards.size === 0;
      badgeAwardsEl.textContent = String(state.awards.size);
    }

    renderCheckList(
      awardsListEl,
      awardItems,
      state.awards,
      (val, checked) => {
        if (checked) state.awards.add(val);
        else state.awards.delete(val);
        runSearch({ updateUrl: true, resetPage: true });
      },
      'Нагород не знайдено'
    );

    // 2b. Degree select options (for awards without degrees, stays at "Усі")
    if (degreeSelect) {
      const degCounts = new Map();
      for (const rec of queryFiltered) {
        if (!matchesBaseFilters(rec, { ignore: 'degree' })) continue;
        if (!rec.degree) continue;
        degCounts.set(rec.degree, (degCounts.get(rec.degree) || 0) + 1);
      }
      const availableDegrees = DEGREE_ORDER.filter((d) => (degCounts.get(d) || 0) > 0);
      degreeSelect.innerHTML = '';

      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = 'Усі';
      degreeSelect.appendChild(allOpt);

      for (const d of availableDegrees) {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = `${d} ступінь (${numFmt.format(degCounts.get(d))})`;
        degreeSelect.appendChild(opt);
      }

      if (availableDegrees.length === 0) {
        state.degree = 'all';
        degreeSelect.value = 'all';
        degreeSelect.disabled = true;
      } else {
        degreeSelect.disabled = false;
        if (state.degree !== 'all' && !availableDegrees.includes(state.degree)) {
          state.degree = 'all';
        }
        degreeSelect.value = state.degree;
      }
    }

    // 3. Presidential decree counts
    const decreeCounts = new Map();
    for (const rec of queryFiltered) {
      if (!matchesBaseFilters(rec, { ignore: 'decree' })) continue;
      if (!rec.decree) continue;
      decreeCounts.set(rec.decree, (decreeCounts.get(rec.decree) || 0) + 1);
    }
    for (const sel of state.decrees) {
      if (!decreeCounts.has(sel)) decreeCounts.set(sel, 0);
    }

    const decFilterQ = state.decreeFilterQuery.trim().toLowerCase();
    const decreeItems = [...decreeCounts.entries()]
      .map(([num, count]) => {
        const dt = state.decreeMeta.get(num) || '';
        const dateUa = formatDateUa(dt);
        const label = dateUa ? `№ ${num} від ${dateUa}` : `№ ${num}`;
        return { value: num, label, count, dt };
      })
      .filter((item) => !decFilterQ || item.label.toLowerCase().includes(decFilterQ))
      .sort((a, b) => {
        const aSel = state.decrees.has(a.value) ? 1 : 0;
        const bSel = state.decrees.has(b.value) ? 1 : 0;
        if (aSel !== bSel) return bSel - aSel;
        return (b.dt || '').localeCompare(a.dt || '') || b.value.localeCompare(a.value);
      });

    if (badgeDecreesEl) {
      badgeDecreesEl.hidden = state.decrees.size === 0;
      badgeDecreesEl.textContent = String(state.decrees.size);
    }

    renderCheckList(
      decreesListEl,
      decreeItems,
      state.decrees,
      (val, checked) => {
        if (checked) state.decrees.add(val);
        else state.decrees.delete(val);
        runSearch({ updateUrl: true, resetPage: true });
      },
      'Указів не знайдено'
    );

    // 4. Years
    const yearCounts = new Map();
    for (const rec of queryFiltered) {
      if (!matchesBaseFilters(rec, { ignore: 'year' })) continue;
      yearCounts.set(rec.year, (yearCounts.get(rec.year) || 0) + 1);
    }
    for (const sel of state.years) {
      if (!yearCounts.has(sel)) yearCounts.set(sel, 0);
    }
    const yearItems = [...yearCounts.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([yr, count]) => ({ value: yr, label: yr, count }));

    if (badgeYearsEl) {
      badgeYearsEl.hidden = state.years.size === 0;
      badgeYearsEl.textContent = String(state.years.size);
    }

    renderCheckList(
      yearsListEl,
      yearItems,
      state.years,
      (val, checked) => {
        if (checked) state.years.add(val);
        else state.years.delete(val);
        runSearch({ updateUrl: true, resetPage: true });
      },
      'Немає даних'
    );

    // 5. RNBO namesake count (hide group entirely when dataset has 0 total RNBO matches)
    const totalRnboInDataset = state.records.some((r) => r.dep && r.dep.length > 0);
    if (rnboGroupEl) {
      rnboGroupEl.hidden = !totalRnboInDataset && !state.rnboOnly;
    }
    let rnboCount = 0;
    for (const rec of queryFiltered) {
      if (!matchesBaseFilters(rec, { ignore: 'rnbo' })) continue;
      if (rec.dep && rec.dep.length > 0) rnboCount++;
    }
    if (rnboOnlyCountEl) rnboOnlyCountEl.textContent = numFmt.format(rnboCount);
  }

  function renderDeprivationNote(depMatches) {
    const box = el('aside', 'dep-note');
    box.appendChild(
      el(
        'p',
        'dep-note-title',
        'Примітка: збіг за ПІБ у реєстрі санкцій РНБО (може бути тезка)'
      )
    );

    for (const dep of depMatches) {
      const entry = el('p', 'dep-note-entry');
      const statusText =
        dep.st === 'active'
          ? 'Чинна санкція про позбавлення державних нагород'
          : 'Нечинна санкція про позбавлення державних нагород';
      entry.appendChild(document.createTextNode(`${statusText}. `));

      if (dep.n) {
        entry.appendChild(document.createTextNode(`Запис у реєстрі РНБО: ${dep.n}. `));
      }

      if (dep.b) {
        entry.appendChild(document.createTextNode('Дата народження в реєстрі РНБО (для звірки): '));
        entry.appendChild(el('span', 'mono', formatDateUa(dep.b)));
        entry.appendChild(document.createTextNode('. '));
      }

      if (dep.d) {
        entry.appendChild(createDecreeLink(dep.d, formatDateUa(dep.dt)));
        entry.appendChild(document.createTextNode(' '));
      }

      const meta = el('span', 'dep-note-meta');
      meta.appendChild(document.createTextNode('(дані РНБО станом на '));
      meta.appendChild(el('span', 'mono', state.rnboAsOf));
      meta.appendChild(document.createTextNode(')'));
      entry.appendChild(meta);

      box.appendChild(entry);
    }

    return box;
  }

  function renderRecordCard(rec) {
    const card = el('article', 'result-row');

    const head = el('div', 'result-head');
    head.appendChild(el('h3', 'result-name', rec.name));

    if (rec.posthumous) {
      head.appendChild(el('span', 'badge badge--posthumous', 'посмертно'));
    }
    card.appendChild(head);

    if (rec.award) {
      card.appendChild(el('p', 'result-award-title', rec.award));
    }

    if (rec.position) {
      card.appendChild(el('p', 'result-meta-line', rec.position));
    }

    if (rec.grounds) {
      card.appendChild(el('p', 'result-grounds', rec.grounds));
    }

    if (Array.isArray(rec.dep) && rec.dep.length > 0) {
      card.appendChild(renderDeprivationNote(rec.dep));
    }

    const foot = el('div', 'result-footer');
    foot.appendChild(createDecreeLink(rec.decree, formatDateUa(rec.decreeDate)));
    card.appendChild(foot);

    return card;
  }

  function renderPagination(totalPages) {
    if (!paginationEl) return;
    paginationEl.innerHTML = '';

    if (totalPages <= 1) {
      paginationEl.hidden = true;
      return;
    }

    const frag = document.createDocumentFragment();

    const prevBtn = el('button', 'page-btn', 'Попередня');
    prevBtn.type = 'button';
    prevBtn.disabled = state.page <= 1;
    prevBtn.addEventListener('click', () => goToPage(state.page - 1));
    frag.appendChild(prevBtn);

    const sequence = buildPaginationModel(state.page, totalPages);
    for (const token of sequence) {
      if (token === 'ellipsis') {
        const dots = el('span', 'page-ellipsis', '…');
        dots.setAttribute('aria-hidden', 'true');
        frag.appendChild(dots);
      } else {
        const btn = el('button', 'page-btn page-btn--num', String(token));
        btn.type = 'button';
        if (token === state.page) {
          btn.setAttribute('aria-current', 'page');
        } else {
          btn.addEventListener('click', () => goToPage(token));
        }
        frag.appendChild(btn);
      }
    }

    const nextBtn = el('button', 'page-btn', 'Наступна');
    nextBtn.type = 'button';
    nextBtn.disabled = state.page >= totalPages;
    nextBtn.addEventListener('click', () => goToPage(state.page + 1));
    frag.appendChild(nextBtn);

    paginationEl.appendChild(frag);
    paginationEl.hidden = false;
  }

  function renderCurrentPage({ scrollTop = false } = {}) {
    const total = state.matched.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    state.page = Math.max(1, Math.min(state.page, totalPages));

    const startIdx = (state.page - 1) * PAGE_SIZE;
    const endIdx = Math.min(startIdx + PAGE_SIZE, total);

    const frag = document.createDocumentFragment();
    for (let i = startIdx; i < endIdx; i++) {
      frag.appendChild(renderRecordCard(state.matched[i]));
    }
    resultsEl.innerHTML = '';
    resultsEl.appendChild(frag);

    const fromNum = numFmt.format(startIdx + 1);
    const toNum = numFmt.format(endIdx);
    const totalNum = numFmt.format(total);
    if (totalPages > 1) {
      statusEl.textContent = `Показано ${fromNum}–${toNum} із ${totalNum} за алфавітом (сторінка ${state.page} із ${numFmt.format(totalPages)})`;
    } else {
      statusEl.textContent = `Знайдено записів: ${totalNum} (за алфавітом)`;
    }

    renderPagination(totalPages);

    if (scrollTop && statusEl) {
      statusEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function goToPage(pageNum) {
    state.page = pageNum;
    syncUrl();
    renderCurrentPage({ scrollTop: true });
  }

  function runSearch({ updateUrl = true, resetPage = true } = {}) {
    const q = state.query.trim();
    const hasQueryText = q.length > 0;
    const hasMinQuery = hasMinimumQueryLength(q, 2);

    if (clearBtn) clearBtn.hidden = !hasQueryText;
    if (resetPage) state.page = 1;
    if (updateUrl) syncUrl();

    if (!state.loaded) {
      ensureDataLoaded();
      return;
    }

    if (hasQueryText && !hasMinQuery) {
      updateSidebarFacets([]);
      resultsEl.innerHTML = '';
      if (paginationEl) paginationEl.hidden = true;
      statusEl.textContent = 'Введіть щонайменше 2 літери для пошуку.';
      return;
    }

    const qTokens = hasMinQuery ? tokenizeForSearch(q) : [];
    updateSidebarFacets(qTokens);

    const matched = [];
    for (const rec of state.records) {
      if (!matchesBaseFilters(rec)) continue;
      if (qTokens.length > 0 && !matchesQueryTokens(qTokens, rec.tokens, rec.stems)) {
        continue;
      }
      matched.push(rec);
    }

    state.matched = matched;

    if (matched.length === 0) {
      resultsEl.innerHTML = '';
      if (paginationEl) paginationEl.hidden = true;
      statusEl.textContent = hasMinQuery
        ? `За запитом «${q}» збігів не знайдено. Перевірте написання або скиньте фільтри.`
        : 'За обраними фільтрами записів не знайдено.';
      return;
    }

    renderCurrentPage({ scrollTop: false });
    if (updateUrl) syncUrl();
  }

  async function ensureDataLoaded() {
    if (state.loaded || state.loading) return;
    state.loading = true;
    statusEl.textContent = 'Завантаження реєстру…';

    try {
      const targetYears = Array.isArray(years) && years.length > 0 ? years : [2026];
      const responses = await Promise.all(
        targetYears.map(async (yr) => {
          const res = await fetch(`${base}data/awards-${yr}.json`);
          if (!res.ok) throw new Error(`awards-${yr}.json: HTTP ${res.status}`);
          return res.json();
        })
      );

      const records = [];
      const decreeMeta = new Map();

      // 1. People (merged from all loaded year chunks)
      for (const awardsData of responses) {
        if (awardsData.rnboAsOf) {
          state.rnboAsOf = formatDateUa(awardsData.rnboAsOf);
        }
        const decrees = awardsData.decrees || {};
        for (const item of awardsData.items || []) {
          const dec = decrees[item.d] || {};
          const decDate = dec.dt || item.dt || '';
          if (item.d && !decreeMeta.has(item.d)) decreeMeta.set(item.d, decDate);
          const searchStr = `${item.n || ''} ${item.d || ''}`;
          const tokens = tokenizeForSearch(searchStr);
          const fullAward = item.a || CATEGORY_LABELS[item.c] || 'Державна нагорода';
          const { base: awardBase, degree } = splitAwardDegree(fullAward);
          records.push({
            entity: 'person',
            name: item.n || '',
            category: item.c || 'other',
            award: fullAward,
            awardBase,
            degree,
            decree: item.d || '',
            decreeDate: decDate,
            year: extractYear(decDate, item.d),
            position: item.p || '',
            grounds: item.g || dec.g || '',
            posthumous: Boolean(item.pm),
            dep: item.dep || null,
            tokens,
            stems: tokens.map(stemUkToken),
          });
        }
      }

      // 2. Military units (from summary.json)
      for (const u of units || []) {
        if (u.decreeNumber && !decreeMeta.has(u.decreeNumber)) {
          decreeMeta.set(u.decreeNumber, u.decreeDate || '');
        }
        const searchStr = `${u.unit || ''} ${u.decreeNumber || ''}`;
        const tokens = tokenizeForSearch(searchStr);
        records.push({
          entity: 'unit',
          name: u.unit || '',
          category: 'unit_honor',
          award: 'Почесна відзнака Президента України «За мужність та відвагу»',
          awardBase: 'Почесна відзнака Президента України «За мужність та відвагу»',
          degree: '',
          decree: u.decreeNumber || '',
          decreeDate: u.decreeDate || '',
          year: extractYear(u.decreeDate, u.decreeNumber),
          position: '',
          grounds: '',
          posthumous: false,
          dep: null,
          tokens,
          stems: tokens.map(stemUkToken),
        });
      }

      // 3. Cities & communities (from summary.json)
      for (const p of places || []) {
        if (p.decreeNumber && !decreeMeta.has(p.decreeNumber)) {
          decreeMeta.set(p.decreeNumber, p.decreeDate || '');
        }
        const searchStr = `${p.recipient || ''} ${p.awardType || ''} ${p.decreeNumber || ''}`;
        const tokens = tokenizeForSearch(searchStr);
        records.push({
          entity: 'place',
          name: p.recipient || '',
          category: 'place_honor',
          award: p.awardType || 'Почесна відзнака',
          awardBase: p.awardType || 'Почесна відзнака',
          degree: '',
          decree: p.decreeNumber || '',
          decreeDate: p.decreeDate || '',
          year: extractYear(p.decreeDate, p.decreeNumber),
          position: '',
          grounds: p.grounds || '',
          posthumous: false,
          dep: null,
          tokens,
          stems: tokens.map(stemUkToken),
        });
      }

      // 4. Groups of people (non-named mass award decrees from summary.json)
      for (const g of groups || []) {
        if (g.decreeNumber && !decreeMeta.has(g.decreeNumber)) {
          decreeMeta.set(g.decreeNumber, g.decreeDate || '');
        }
        const searchStr = `${g.title || ''} ${g.awardName || ''} ${g.decreeNumber || ''}`;
        const tokens = tokenizeForSearch(searchStr);
        records.push({
          entity: 'group',
          name: g.title || g.awardName || '',
          category: 'group_honor',
          award: g.awardName || 'Непоіменне нагородження',
          awardBase: g.awardName || 'Непоіменне нагородження',
          degree: '',
          decree: g.decreeNumber || '',
          decreeDate: g.decreeDate || '',
          year: extractYear(g.decreeDate, g.decreeNumber),
          position: 'Непоіменне нагородження визначених указом категорій громадян',
          grounds: '',
          posthumous: false,
          dep: null,
          tokens,
          stems: tokens.map(stemUkToken),
        });
      }

      // Sort all records alphabetically (Ukrainian locale)
      records.sort((a, b) => {
        const byName = ukCollator.compare(a.name, b.name);
        if (byName !== 0) return byName;
        return ukCollator.compare(a.award, b.award);
      });

      state.records = records;
      state.decreeMeta = decreeMeta;
      state.loaded = true;
      state.loading = false;

      // Open accordions automatically if URL pre-selected items inside them
      if (state.awards.size > 0) document.getElementById('accordion-awards')?.setAttribute('open', '');
      if (state.decrees.size > 0) document.getElementById('accordion-decrees')?.setAttribute('open', '');
      if (state.years.size > 0) document.getElementById('accordion-years')?.setAttribute('open', '');

      runSearch({ updateUrl: false, resetPage: false });
    } catch (err) {
      state.loading = false;
      state.error = err?.message || String(err);
      statusEl.textContent = `Не вдалося завантажити дані реєстру (${state.error}). Спробуйте оновити сторінку.`;
    }
  }

  // Event listeners
  entityButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.entity = btn.dataset.entity;
      syncEntityButtons();
      runSearch({ updateUrl: true, resetPage: true });
    });
  });

  rnboOnlyCheckbox?.addEventListener('change', () => {
    state.rnboOnly = rnboOnlyCheckbox.checked;
    runSearch({ updateUrl: true, resetPage: true });
  });

  degreeSelect?.addEventListener('change', () => {
    state.degree = degreeSelect.value;
    runSearch({ updateUrl: true, resetPage: true });
  });

  awardSearchInput?.addEventListener('input', () => {
    state.awardFilterQuery = awardSearchInput.value;
    const q = state.query.trim();
    const qTokens = hasMinimumQueryLength(q, 2) ? tokenizeForSearch(q) : [];
    updateSidebarFacets(qTokens);
  });

  decreeSearchInput?.addEventListener('input', () => {
    state.decreeFilterQuery = decreeSearchInput.value;
    const q = state.query.trim();
    const qTokens = hasMinimumQueryLength(q, 2) ? tokenizeForSearch(q) : [];
    updateSidebarFacets(qTokens);
  });

  resetBtn?.addEventListener('click', () => {
    state.query = '';
    state.entity = 'all';
    state.categories.clear();
    state.awards.clear();
    state.degree = 'all';
    state.decrees.clear();
    state.years.clear();
    state.rnboOnly = false;
    state.awardFilterQuery = '';
    state.decreeFilterQuery = '';
    if (searchInput) searchInput.value = '';
    if (awardSearchInput) awardSearchInput.value = '';
    if (decreeSearchInput) decreeSearchInput.value = '';
    if (degreeSelect) degreeSelect.value = 'all';
    if (rnboOnlyCheckbox) rnboOnlyCheckbox.checked = false;
    syncEntityButtons();
    runSearch({ updateUrl: true, resetPage: true });
  });

  let debounceTimer = null;
  searchInput?.addEventListener('input', () => {
    state.query = searchInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch({ updateUrl: true, resetPage: true }), 140);
  });

  clearBtn?.addEventListener('click', () => {
    clearTimeout(debounceTimer);
    searchInput.value = '';
    state.query = '';
    runSearch({ updateUrl: true, resetPage: true });
    searchInput.focus();
  });

  // Load registry immediately
  ensureDataLoaded();
}
