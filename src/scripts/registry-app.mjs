import {
  buildDecreeUrl,
  formatDateUa,
  hasMinimumQueryLength,
  matchesQueryTokens,
  stemUkToken,
  tokenizeForSearch,
} from '../lib/search-utils.mjs';

const PAGE_SIZE = 40;

const AWARD_CATEGORY_LABELS = {
  hero: 'Звання Герой України',
  order: 'Орден',
  medal: 'Медаль',
  title: 'Почесне звання',
  distinction: 'Відзнака Президента України',
  prize: 'Державна премія',
  other: 'Державна нагорода',
};

const DEFAULT_DEPRIVATION_TEXT =
  'Позбавлення державних нагород України, інших форм відзначення';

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

export function initRegistryApp({ base }) {
  // 1. Accessible Tabs (ARIA tablist, arrow keys, URL sync)
  const tablist = document.querySelector('[role="tablist"]');
  const tabs = Array.from(tablist?.querySelectorAll('[role="tab"]') || []);
  const panels = tabs.map((t) => document.getElementById(t.dataset.panel));
  let activeTabIndex = 0;

  function syncUrl() {
    const url = new URL(window.location.href);
    const q = state.query.trim();
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');

    if (state.scope !== 'all') url.searchParams.set('scope', state.scope);
    else url.searchParams.delete('scope');

    if (state.category !== 'all' && state.scope !== 'deprivations') {
      url.searchParams.set('cat', state.category);
    } else {
      url.searchParams.delete('cat');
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

  // 2. Person Search (Tab 1)
  const searchInput = document.getElementById('person-search-input');
  const clearBtn = document.getElementById('person-search-clear');
  const scopeButtons = Array.from(document.querySelectorAll('[data-scope]'));
  const categorySelect = document.getElementById('award-category-filter');
  const statusEl = document.getElementById('search-status');
  const resultsEl = document.getElementById('search-results');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  const loadMoreBtn = document.getElementById('load-more-btn');

  let state = {
    query: '',
    scope: 'all', // 'all' | 'awards' | 'deprivations'
    category: 'all',
    loaded: false,
    loading: false,
    error: null,
    awards: [],
    decrees: {},
    deprivations: [],
    rnboAsOf: '31.12.2026',
    matched: [],
    shownCount: 0,
  };

  // Restore search & filter state from URL parameters on load
  const initialParams = new URLSearchParams(window.location.search);
  const paramQ = initialParams.get('q') || '';
  const paramScope = initialParams.get('scope');
  const paramCat = initialParams.get('cat');

  if (paramQ && searchInput) {
    state.query = paramQ;
    searchInput.value = paramQ;
  }
  if (paramScope && ['all', 'awards', 'deprivations'].includes(paramScope)) {
    state.scope = paramScope;
    scopeButtons.forEach((b) =>
      b.setAttribute('aria-pressed', b.dataset.scope === paramScope ? 'true' : 'false')
    );
    if (categorySelect) {
      categorySelect.disabled = state.scope === 'deprivations';
    }
  }
  if (paramCat && categorySelect) {
    const hasOpt = Array.from(categorySelect.options).some((o) => o.value === paramCat);
    if (hasOpt) {
      state.category = paramCat;
      categorySelect.value = paramCat;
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
      const [awardsRes, depRes] = await Promise.all([
        fetch(`${base}data/awards-2026.json`),
        fetch(`${base}data/deprivations.json`),
      ]);
      if (!awardsRes.ok) throw new Error(`awards-2026.json: HTTP ${awardsRes.status}`);
      if (!depRes.ok) throw new Error(`deprivations.json: HTTP ${depRes.status}`);

      const [awardsData, depData] = await Promise.all([awardsRes.json(), depRes.json()]);

      state.decrees = awardsData.decrees || {};
      state.awards = (awardsData.items || []).map((item) => {
        const tokens = tokenizeForSearch(item.n);
        return {
          kind: 'award',
          raw: item,
          tokens,
          stems: tokens.map(stemUkToken),
        };
      });

      state.rnboAsOf = formatDateUa(depData.asOfDate || '2026-12-31');
      state.deprivations = (depData.items || []).map((item) => {
        const searchStr = [item.name, item.translit, ...(item.aliases || [])]
          .filter(Boolean)
          .join(' ');
        const tokens = tokenizeForSearch(searchStr);
        return {
          kind: 'deprivation',
          raw: item,
          tokens,
          stems: tokens.map(stemUkToken),
        };
      });

      state.loaded = true;
      state.loading = false;
      runSearch({ updateUrl: false });
    } catch (err) {
      state.loading = false;
      state.error = err?.message || String(err);
      statusEl.textContent = `Не вдалося завантажити дані реєстру (${state.error}). Спробуйте оновити сторінку.`;
    }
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

    const foot = el('div', 'result-footer');
    const dateStr = formatDateUa(dec.dt || item.dt);
    foot.appendChild(createDecreeLink(item.d, dateStr));
    card.appendChild(foot);

    return card;
  }

  function renderDeprivationCard(item) {
    const card = el('article', 'result-row result-row--deprivation');

    const head = el('div', 'result-head');
    head.appendChild(el('h3', 'result-name', item.name));

    const badges = el('div', 'result-badges');
    const isActive = item.status === 'active';
    badges.appendChild(
      el(
        'span',
        isActive ? 'badge badge--deprived' : 'badge badge--deprived-expired',
        isActive ? 'Позбавлено державних нагород' : 'Позбавлення (нечинна санкція)'
      )
    );
    head.appendChild(badges);
    card.appendChild(head);

    if (item.translit || (item.aliases && item.aliases.length > 0)) {
      const alt = [item.translit, ...(item.aliases || []).slice(0, 3)].filter(Boolean).join(', ');
      card.appendChild(el('p', 'result-alt-names', `Інші написання: ${alt}`));
    }

    card.appendChild(
      el('p', 'result-award-title', item.sanction || DEFAULT_DEPRIVATION_TEXT)
    );

    const details = [];
    if (item.birthdate) details.push(`Дата народження: ${formatDateUa(item.birthdate)}`);
    if (item.citizenship) details.push(`Громадянство: ${item.citizenship}`);
    if (item.term) details.push(`Строк санкції: ${item.term}`);
    if (details.length > 0) {
      const metaList = el('div', 'result-meta-items');
      for (const d of details) {
        metaList.appendChild(el('span', null, d));
      }
      card.appendChild(metaList);
    }

    const foot = el('div', 'result-footer');
    if (item.decreeNumber) {
      const dateStr = formatDateUa(item.decreeDate);
      foot.appendChild(createDecreeLink(item.decreeNumber, dateStr));
    }
    const asOf = el('span', 'rnbo-asof');
    asOf.appendChild(document.createTextNode('Реєстр санкцій РНБО станом на '));
    asOf.appendChild(el('span', 'mono', state.rnboAsOf));
    foot.appendChild(asOf);
    card.appendChild(foot);

    return card;
  }

  function appendNextPage() {
    const frag = document.createDocumentFragment();
    const end = Math.min(state.shownCount + PAGE_SIZE, state.matched.length);
    for (let i = state.shownCount; i < end; i++) {
      const entry = state.matched[i];
      frag.appendChild(
        entry.kind === 'award' ? renderAwardCard(entry.raw) : renderDeprivationCard(entry.raw)
      );
    }
    resultsEl.appendChild(frag);
    state.shownCount = end;

    const remaining = state.matched.length - state.shownCount;
    if (remaining > 0) {
      loadMoreWrap.hidden = false;
      loadMoreBtn.textContent = `Показати ще (залишилось ${remaining})`;
    } else {
      loadMoreWrap.hidden = true;
    }
  }

  function runSearch({ updateUrl = true } = {}) {
    const q = state.query.trim();
    const hasMinQuery = hasMinimumQueryLength(q, 2);
    clearBtn.hidden = q.length === 0;
    if (updateUrl) syncUrl();

    if (!state.loaded) {
      if (hasMinQuery) {
        ensureDataLoaded();
      } else {
        resultsEl.innerHTML = '';
        loadMoreWrap.hidden = true;
        statusEl.textContent =
          'Введіть щонайменше 2 літери прізвища або імені. Пошук враховує відмінки та апостроф.';
      }
      return;
    }

    if (!hasMinQuery) {
      resultsEl.innerHTML = '';
      loadMoreWrap.hidden = true;
      statusEl.textContent =
        'Введіть щонайменше 2 літери прізвища або імені. Пошук враховує відмінки та апостроф.';
      return;
    }

    const qTokens = tokenizeForSearch(q);
    const matched = [];
    let awardsMatched = 0;
    let depMatched = 0;

    if (state.scope === 'all' || state.scope === 'awards') {
      for (const entry of state.awards) {
        if (state.category !== 'all' && entry.raw.c !== state.category) continue;
        if (matchesQueryTokens(qTokens, entry.tokens, entry.stems)) {
          matched.push(entry);
          awardsMatched++;
        }
      }
    }

    if (state.scope === 'all' || state.scope === 'deprivations') {
      for (const entry of state.deprivations) {
        if (matchesQueryTokens(qTokens, entry.tokens, entry.stems)) {
          matched.push(entry);
          depMatched++;
        }
      }
    }

    state.matched = matched;
    state.shownCount = 0;
    resultsEl.innerHTML = '';

    if (matched.length === 0) {
      loadMoreWrap.hidden = true;
      statusEl.textContent = `За запитом «${q}» збігів не знайдено. Перевірте написання або введіть лише прізвище.`;
      return;
    }

    const parts = [];
    if (awardsMatched > 0) parts.push(`нагороджень 2026: ${awardsMatched}`);
    if (depMatched > 0) parts.push(`позбавлень (РНБО): ${depMatched}`);
    statusEl.textContent = `Знайдено записів: ${matched.length} (${parts.join(', ')}).`;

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

  scopeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scope = btn.dataset.scope;
      scopeButtons.forEach((b) =>
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false')
      );
      if (categorySelect) {
        categorySelect.disabled = state.scope === 'deprivations';
      }
      syncUrl();
      if (hasMinimumQueryLength(state.query, 2)) {
        ensureDataLoaded();
        runSearch({ updateUrl: false });
      }
    });
  });

  categorySelect?.addEventListener('change', () => {
    state.category = categorySelect.value;
    syncUrl();
    if (hasMinimumQueryLength(state.query, 2)) {
      ensureDataLoaded();
      runSearch({ updateUrl: false });
    }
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

  // Initial status message (or auto-run if ?q= was provided in URL)
  runSearch({ updateUrl: false });
}
