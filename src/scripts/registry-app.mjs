import {
  buildDecreeUrl,
  formatDateUa,
  hasMinimumQueryLength,
  matchesQueryTokens,
  stemUkToken,
  tokenizeForSearch,
} from '../lib/search-utils.mjs';

const PAGE_SIZE = 40;
const numFmt = new Intl.NumberFormat('uk-UA');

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

  // 2. Person Search & Two-Level Award Filter (Tab 1)
  const searchInput = document.getElementById('person-search-input');
  const clearBtn = document.getElementById('person-search-clear');
  const categorySelect = document.getElementById('award-category-filter');
  const awardNameSelect = document.getElementById('award-name-filter');
  const statusEl = document.getElementById('search-status');
  const resultsEl = document.getElementById('search-results');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  const loadMoreBtn = document.getElementById('load-more-btn');

  let state = {
    query: '',
    category: 'all',
    awardName: 'all',
    catalog: awardCatalog || {},
    loaded: false,
    loading: false,
    error: null,
    awards: [],
    decrees: {},
    rnboAsOf: '31.12.2026',
    matched: [],
    shownCount: 0,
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
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk'))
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

  // Restore search & two-level filter state from URL parameters on load
  const initialParams = new URLSearchParams(window.location.search);
  const paramQ = initialParams.get('q') || '';
  const paramCat = initialParams.get('cat');
  const paramAward = initialParams.get('award') || 'all';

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

  // Restore tab from URL hash on load
  const initialHash = window.location.hash.replace(/^#/, '');
  if (initialHash) {
    const hashIdx = tabs.findIndex((t) => t.dataset.hash === initialHash);
    if (hashIdx >= 0) selectTab(hashIdx, { updateUrl: false });
  }

  async function ensureDataLoaded() {
    if (state.loaded || state.loading) return;
    state.loading = true;
    statusEl.textContent = 'Завантаження індексу реєстру…';
    try {
      const awardsRes = await fetch(`${base}data/awards-2026.json`);
      if (!awardsRes.ok) throw new Error(`awards-2026.json: HTTP ${awardsRes.status}`);

      const awardsData = await awardsRes.json();

      state.decrees = awardsData.decrees || {};
      state.rnboAsOf = formatDateUa(awardsData.rnboAsOf || '2026-12-31');
      state.awards = (awardsData.items || []).map((item) => {
        const tokens = tokenizeForSearch(item.n);
        return {
          raw: item,
          tokens,
          stems: tokens.map(stemUkToken),
        };
      });

      state.loaded = true;
      state.loading = false;

      if (state.category !== 'all' && (!state.catalog || !state.catalog[state.category])) {
        populateAwardNameOptions(state.category, state.awardName);
      }

      runSearch({ updateUrl: false });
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

  function appendNextPage() {
    const frag = document.createDocumentFragment();
    const end = Math.min(state.shownCount + PAGE_SIZE, state.matched.length);
    for (let i = state.shownCount; i < end; i++) {
      frag.appendChild(renderAwardCard(state.matched[i].raw));
    }
    resultsEl.appendChild(frag);
    state.shownCount = end;

    const remaining = state.matched.length - state.shownCount;
    if (remaining > 0) {
      loadMoreWrap.hidden = false;
      loadMoreBtn.textContent = `Показати ще (залишилось ${numFmt.format(remaining)})`;
    } else {
      loadMoreWrap.hidden = true;
    }
  }

  function runSearch({ updateUrl = true } = {}) {
    const q = state.query.trim();
    const hasMinQuery = hasMinimumQueryLength(q, 2);
    const hasActiveFilter = state.category !== 'all';

    if (clearBtn) clearBtn.hidden = q.length === 0;
    if (updateUrl) syncUrl();

    if (!hasMinQuery && !hasActiveFilter) {
      resultsEl.innerHTML = '';
      loadMoreWrap.hidden = true;
      statusEl.textContent =
        'Введіть щонайменше 2 літери ПІБ або оберіть тип нагороди для перегляду списку.';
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
    state.shownCount = 0;
    resultsEl.innerHTML = '';

    if (matched.length === 0) {
      loadMoreWrap.hidden = true;
      statusEl.textContent = hasMinQuery
        ? `За запитом «${q}» збігів не знайдено. Перевірте написання або скиньте фільтр нагород.`
        : 'За обраним фільтром записів не знайдено.';
      return;
    }

    statusEl.textContent = `Знайдено записів: ${numFmt.format(matched.length)}.`;
    appendNextPage();
  }

  let debounceTimer = null;
  searchInput?.addEventListener('input', () => {
    state.query = searchInput.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch({ updateUrl: true }), 140);
  });

  searchInput?.addEventListener('focus', () => {
    ensureDataLoaded();
  });

  clearBtn?.addEventListener('click', () => {
    clearTimeout(debounceTimer);
    searchInput.value = '';
    state.query = '';
    runSearch({ updateUrl: true });
    searchInput.focus();
  });

  categorySelect?.addEventListener('change', () => {
    state.category = categorySelect.value;
    populateAwardNameOptions(state.category, 'all');
    runSearch({ updateUrl: true });
  });

  awardNameSelect?.addEventListener('change', () => {
    state.awardName = awardNameSelect.value;
    runSearch({ updateUrl: true });
  });

  loadMoreBtn?.addEventListener('click', appendNextPage);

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

  // Initial status message (or auto-run if ?q= or ?cat= was provided in URL)
  runSearch({ updateUrl: false });
}
