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

const AWARD_CATEGORY_LABELS = {
  hero: 'Звання Герой України',
  order: 'Орден',
  medal: 'Медаль',
  title: 'Почесне звання',
  distinction: 'Відзнака Президента України',
  prize: 'Державна премія',
  other: 'Державна нагорода',
};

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

export function initRegistryApp({ base, awardCatalog = {} }) {
  // 1. Accessible Tabs (ARIA tablist, arrow keys, URL sync)
  const tablist = document.querySelector('[role="tablist"]');
  const tabs = Array.from(tablist?.querySelectorAll('[role="tab"]') || []);
  const panels = tabs.map((t) => document.getElementById(t.dataset.panel));
  let activeTabIndex = 0;

  // 2. Person Search, Two-Level Award Filter & Numbered Pagination (Tab 1)
  const searchInput = document.getElementById('person-search-input');
  const clearBtn = document.getElementById('person-search-clear');
  const categorySelect = document.getElementById('award-category-filter');
  const awardNameSelect = document.getElementById('award-name-filter');
  const statusEl = document.getElementById('search-status');
  const resultsEl = document.getElementById('search-results');
  const paginationEl = document.getElementById('search-pagination');

  let state = {
    query: '',
    category: 'all',
    awardName: 'all',
    page: 1,
    catalog: awardCatalog || {},
    loaded: false,
    loading: false,
    error: null,
    awards: [],
    decrees: {},
    rnboAsOf: '31.12.2026',
    matched: [],
  };

  function syncUrl() {
    const url = new URL(window.location.href);
    const q = state.query.trim();
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');

    url.searchParams.delete('scope');

    if (state.category !== 'all') {
      url.searchParams.set('cat', state.category);
    } else {
      url.searchParams.delete('cat');
    }

    if (state.category !== 'all' && state.awardName !== 'all') {
      url.searchParams.set('award', state.awardName);
    } else {
      url.searchParams.delete('award');
    }

    if (state.page > 1) {
      url.searchParams.set('page', String(state.page));
    } else {
      url.searchParams.delete('page');
    }

    const activeTab = tabs[activeTabIndex];
    const hash = activeTab?.dataset.hash;
    url.hash = hash && hash !== 'search' ? `#${hash}` : '';

    const nextRelative = `${url.pathname}${url.search}${url.hash}`;
    const currRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextRelative !== currRelative) {
      history.replaceState(null, '', nextRelative);
    }
  }

  function selectTab(index, { focus = false, updateUrl = true } = {}) {
    activeTabIndex = index;
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      const panel = panels[i];
      if (panel) {
        if (active) {
          panel.removeAttribute('hidden');
        } else {
          panel.setAttribute('hidden', '');
        }
      }
    });
    const activeTab = tabs[index];
    if (activeTab) {
      if (focus) activeTab.focus();
      try {
        activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
      } catch {
        activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      if (updateUrl) syncUrl();
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(index));
    tab.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      if (next !== null) {
        e.preventDefault();
        selectTab(next, { focus: true });
      }
    });
  });

  function getAwardsListForCategory(cat) {
    if (state.catalog && Array.isArray(state.catalog[cat]) && state.catalog[cat].length > 0) {
      return state.catalog[cat];
    }
    if (!state.loaded) return [];
    const counts = new Map();
    for (const entry of state.awards) {
      if (entry.raw.c !== cat) continue;
      const name = entry.raw.a || '';
      if (!name) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || ukCollator.compare(a[0], b[0]))
      .map(([name, count]) => ({ name, count }));
  }

  function populateAwardNameOptions(cat, preferredAward = 'all') {
    if (!awardNameSelect) return;
    awardNameSelect.innerHTML = '';

    if (cat === 'all') {
      const opt = document.createElement('option');
      opt.value = 'all';
      opt.textContent = 'Оберіть тип нагороди';
      awardNameSelect.appendChild(opt);
      awardNameSelect.disabled = true;
      awardNameSelect.value = 'all';
      state.awardName = 'all';
      return;
    }

    const list = getAwardsListForCategory(cat);
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = 'Усі нагороди обраного типу';
    awardNameSelect.appendChild(allOpt);

    let foundPreferred = false;
    for (const item of list) {
      const opt = document.createElement('option');
      opt.value = item.name;
      opt.textContent = `${item.name} (${numFmt.format(item.count)})`;
      if (item.name === preferredAward) foundPreferred = true;
      awardNameSelect.appendChild(opt);
    }

    awardNameSelect.disabled = false;
    state.awardName = foundPreferred ? preferredAward : 'all';
    awardNameSelect.value = state.awardName;
  }

  // Restore search, filter, and page state from URL parameters on load
  const initialParams = new URLSearchParams(window.location.search);
  const paramQ = initialParams.get('q') || '';
  const paramCat = initialParams.get('cat');
  const paramAward = initialParams.get('award') || 'all';
  const paramPage = Number.parseInt(initialParams.get('page') || '1', 10);

  if (paramQ && searchInput) {
    state.query = paramQ;
    searchInput.value = paramQ;
  }
  if (paramCat && categorySelect) {
    const hasOpt = Array.from(categorySelect.options).some((o) => o.value === paramCat);
    if (hasOpt) {
      state.category = paramCat;
      categorySelect.value = paramCat;
      populateAwardNameOptions(paramCat, paramAward);
    }
  }
  if (Number.isFinite(paramPage) && paramPage > 1) {
    state.page = paramPage;
  }

  // Restore tab from URL hash on load
  const initialHash = window.location.hash.replace(/^#/, '');
  if (initialHash) {
    const hashIdx = tabs.findIndex((t) => t.dataset.hash === initialHash);
    if (hashIdx >= 0) selectTab(hashIdx, { updateUrl: false });
  }

  async function ensureDataLoaded() {
    if (state.loaded || state.loading) return;
    state.loading = true;
    statusEl.textContent = 'Завантаження реєстру…';
    try {
      const awardsRes = await fetch(`${base}data/awards-2026.json`);
      if (!awardsRes.ok) throw new Error(`awards-2026.json: HTTP ${awardsRes.status}`);

      const awardsData = await awardsRes.json();

      state.decrees = awardsData.decrees || {};
      state.rnboAsOf = formatDateUa(awardsData.rnboAsOf || '2026-12-31');

      const entries = (awardsData.items || []).map((item) => {
        const tokens = tokenizeForSearch(item.n);
        return {
          raw: item,
          tokens,
          stems: tokens.map(stemUkToken),
        };
      });

      // Sort alphabetically by recipient name (Ukrainian locale), then by award name
      entries.sort((a, b) => {
        const byName = ukCollator.compare(a.raw.n || '', b.raw.n || '');
        if (byName !== 0) return byName;
        return ukCollator.compare(a.raw.a || '', b.raw.a || '');
      });

      state.awards = entries;
      state.loaded = true;
      state.loading = false;

      if (state.category !== 'all' && (!state.catalog || !state.catalog[state.category])) {
        populateAwardNameOptions(state.category, state.awardName);
      }

      runSearch({ updateUrl: false, resetPage: false });
    } catch (err) {
      state.loading = false;
      state.error = err?.message || String(err);
      statusEl.textContent = `Не вдалося завантажити дані реєстру (${state.error}). Спробуйте оновити сторінку.`;
    }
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

  function renderAwardCard(item) {
    const dec = state.decrees[item.d] || {};
    const card = el('article', 'result-row');

    const head = el('div', 'result-head');
    head.appendChild(el('h3', 'result-name', item.n));

    if (item.pm) {
      const badges = el('div', 'result-badges');
      badges.appendChild(el('span', 'badge badge--posthumous', 'посмертно'));
      head.appendChild(badges);
    }
    card.appendChild(head);

    const awardLabel = item.a || AWARD_CATEGORY_LABELS[item.c] || 'Державна нагорода';
    card.appendChild(el('p', 'result-award-title', awardLabel));

    if (item.p) {
      card.appendChild(el('p', 'result-meta-line', item.p));
    }

    const grounds = item.g || dec.g;
    if (grounds) {
      card.appendChild(el('p', 'result-grounds', grounds));
    }

    if (Array.isArray(item.dep) && item.dep.length > 0) {
      card.appendChild(renderDeprivationNote(item.dep));
    }

    const foot = el('div', 'result-footer');
    const dateStr = formatDateUa(dec.dt || item.dt);
    foot.appendChild(createDecreeLink(item.d, dateStr));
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
      frag.appendChild(renderAwardCard(state.matched[i].raw));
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

    if (hasQueryText && !hasMinQuery) {
      resultsEl.innerHTML = '';
      if (paginationEl) paginationEl.hidden = true;
      statusEl.textContent = 'Введіть щонайменше 2 літери прізвища або імені для пошуку.';
      return;
    }

    if (!state.loaded) {
      ensureDataLoaded();
      return;
    }

    const qTokens = hasMinQuery ? tokenizeForSearch(q) : [];
    const matched = [];

    for (const entry of state.awards) {
      if (state.category !== 'all' && entry.raw.c !== state.category) continue;
      if (state.awardName !== 'all' && entry.raw.a !== state.awardName) continue;
      if (qTokens.length > 0 && !matchesQueryTokens(qTokens, entry.tokens, entry.stems)) {
        continue;
      }
      matched.push(entry);
    }

    state.matched = matched;

    if (matched.length === 0) {
      resultsEl.innerHTML = '';
      if (paginationEl) paginationEl.hidden = true;
      statusEl.textContent = hasMinQuery
        ? `За запитом «${q}» збігів не знайдено. Перевірте написання або скиньте фільтр нагород.`
        : 'За обраним фільтром записів не знайдено.';
      return;
    }

    renderCurrentPage({ scrollTop: false });
    if (updateUrl) syncUrl();
  }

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

  categorySelect?.addEventListener('change', () => {
    state.category = categorySelect.value;
    populateAwardNameOptions(state.category, 'all');
    runSearch({ updateUrl: true, resetPage: true });
  });

  awardNameSelect?.addEventListener('change', () => {
    state.awardName = awardNameSelect.value;
    runSearch({ updateUrl: true, resetPage: true });
  });

  // 3. Military Units filter (Tab 2)
  const unitsInput = document.getElementById('units-filter-input');
  const unitsList = document.getElementById('units-list');
  const unitsStatus = document.getElementById('units-status');
  const unitRows = Array.from(unitsList?.querySelectorAll('[data-search]') || []);

  unitsInput?.addEventListener('input', () => {
    const qTokens = tokenizeForSearch(unitsInput.value);
    let visible = 0;
    for (const row of unitRows) {
      const targetTokens = tokenizeForSearch(row.dataset.search || '');
      const show =
        qTokens.length === 0 ||
        matchesQueryTokens(qTokens, targetTokens, targetTokens.map(stemUkToken));
      row.hidden = !show;
      if (show) visible++;
    }
    if (unitsStatus) {
      unitsStatus.textContent =
        qTokens.length === 0
          ? `Усього відзначено у 2026 році: ${unitRows.length}`
          : `Показано: ${visible} із ${unitRows.length}`;
    }
  });

  // 4. Cities & Communities filter (Tab 3)
  const placeFilterBtns = Array.from(document.querySelectorAll('[data-place-type]'));
  const placeCards = Array.from(document.querySelectorAll('#places-list [data-award-type]'));
  const placesStatus = document.getElementById('places-status');

  placeFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.placeType;
      placeFilterBtns.forEach((b) =>
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false')
      );
      let visible = 0;
      for (const card of placeCards) {
        const show = type === 'all' || card.dataset.awardType === type;
        card.hidden = !show;
        if (show) visible++;
      }
      if (placesStatus) {
        placesStatus.textContent =
          type === 'all'
            ? `Усього відзнак у 2026 році: ${placeCards.length}`
            : `Показано: ${visible} із ${placeCards.length}`;
      }
    });
  });

  // Load registry immediately and show alphabetical listing with pagination
  ensureDataLoaded();
}
