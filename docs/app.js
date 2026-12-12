(() => {
  'use strict';

  // ---------- State ----------
  const state = {
    all: [],
    filtered: [],
    shown: 0,
    pageSize: 60,
    view: 'grid',
    meta: null,
  };

  // ---------- Elements ----------
  const $ = (id) => document.getElementById(id);
  const el = {
    grid: $('grid'),
    empty: $('empty'),
    btnMore: $('btnMore'),
    btnReset: $('btnReset'),
    btnEmptyReset: $('btnEmptyReset'),
    loadNote: $('loadNote'),
    countShown: $('countShown'),
    countSub: $('countSub'),
    activeFilters: $('activeFilters'),
    metaDate: $('metaDate'),
    q: $('q'),
    country: $('country'),
    category: $('category'),
    genre: $('genre'),
    yearMin: $('yearMin'),
    yearMax: $('yearMax'),
    ratingMin: $('ratingMin'),
    ratingValue: $('ratingValue'),
    quality: $('quality'),
    lang: $('lang'),
    ext: $('ext'),
    addedFrom: $('addedFrom'),
    addedTo: $('addedTo'),
    sort: $('sort'),
    onlyCover: $('onlyCover'),
    onlyVost: $('onlyVost'),
    onlyYear: $('onlyYear'),
    onlyTmdb: $('onlyTmdb'),
    hideNoRating: $('hideNoRating'),
    viewGrid: $('viewGrid'),
    viewList: $('viewList'),
    btnToggleFilters: $('btnToggleFilters'),
    btnToggleFiltersLabel: $('btnToggleFiltersLabel'),
    filtersPanel: $('filtersPanel'),
    filtersCount: $('filtersCount'),
    filtersBody: $('filtersBody'),
  };

  // ---------- Utilities ----------
  const norm = (s) => (s == null ? '' : String(s)).trim();
  const lower = (s) => norm(s).toLowerCase();
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  function parseYear(v) {
    const m = norm(v).match(/(19[5-9]\d|20[0-4]\d)/);
    return m ? parseInt(m[1], 10) : 0;
  }
  function parseRating(v) {
    const n = parseFloat(norm(v).replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  function displayTitle(item) {
    // Prefer clean_name, fall back to name
    const cn = norm(item.cn);
    const n = norm(item.name);
    return cn || n || '(senza titolo)';
  }
  function cleanCategory(cat) {
    // "|FR| DOCUMENTAIRES" -> "DOCUMENTAIRES" (keep readable)
    return norm(cat).replace(/^\|[A-Z]{2}\|\s*/i, '').trim() || norm(cat);
  }
  function countryLabel(code) {
    const map = { FR: 'Francia (FR)', IT: 'Italia (IT)', EN: 'English (EN)', AR: 'Arabic (AR)' };
    return map[code] || code;
  }
  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getSelectedType() {
    const r = document.querySelector('input[name="type"]:checked');
    return r ? r.value : 'all';
  }

  function readFilters() {
    return {
      q: lower(el.q.value),
      type: getSelectedType(),
      country: norm(el.country.value),
      category: norm(el.category.value),
      genre: norm(el.genre.value),
      yearMin: parseInt(el.yearMin.value, 10) || 0,
      yearMax: parseInt(el.yearMax.value, 10) || 0,
      ratingMin: parseFloat(el.ratingMin.value) || 0,
      quality: norm(el.quality.value),
      lang: norm(el.lang.value),
      ext: norm(el.ext.value),
      addedFrom: norm(el.addedFrom.value),
      addedTo: norm(el.addedTo.value),
      sort: el.sort.value,
      onlyCover: el.onlyCover.checked,
      onlyVost: el.onlyVost.checked,
      onlyYear: el.onlyYear.checked,
      onlyTmdb: el.onlyTmdb.checked,
      hideNoRating: el.hideNoRating.checked,
    };
  }

  // ---------- Filter + sort ----------
  function applyFilters() {
    const f = readFilters();
    const q = f.q;

    let out = state.all.filter((it) => {
      if (f.type === 'movie' && it.t !== 'm') return false;
      if (f.type === 'series' && it.t !== 's') return false;
      if (f.country && it.country !== f.country) return false;
      if (f.category && it.cat !== f.category) return false;
      if (f.genre) {
        // genre field may contain comma-separated genres
        const g = lower(it.genre);
        if (!g.split(',').map(s => s.trim()).includes(lower(f.genre))) return false;
      }
      if (f.quality && it.q !== f.quality) return false;
      if (f.lang && norm(it.lang) !== f.lang) return false;
      if (f.ext && norm(it.ext) !== f.ext) return false;
      if (f.onlyCover && !norm(it.cover)) return false;
      if (f.onlyVost && !norm(it.sub)) return false;
      if (f.onlyYear && !parseYear(it.year)) return false;
      if (f.onlyTmdb && !norm(it.tmdb)) return false;

      const y = parseYear(it.year);
      if (f.yearMin && (y === 0 || y < f.yearMin)) return false;
      if (f.yearMax && (y === 0 || y > f.yearMax)) return false;

      const r = parseRating(it.r || it.tmdbRating);
      if (f.ratingMin > 0 && r < f.ratingMin) return false;
      if (f.hideNoRating && r <= 0) return false;

      if (f.addedFrom || f.addedTo) {
        const ad = norm(it.added);
        if (!ad) return false;
        if (f.addedFrom && ad < f.addedFrom) return false;
        if (f.addedTo && ad > f.addedTo) return false;
      }

      if (q) {
        const hay = (lower(it.name) + ' ' + lower(it.cn) + ' ' + lower(it.genre) + ' ' + lower(cleanCategory(it.cat))).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const needle = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

    out.sort((a, b) => cmp(a, b, f.sort));
    state.filtered = out;
    state.shown = 0;
    render();
    renderActiveFilters(f);
    syncUrl(f);
  }

  function cmp(a, b, sort) {
    const ra = parseRating(a.r), rb = parseRating(b.r);
    const ya = parseYear(a.year), yb = parseYear(b.year);
    const ta = displayTitle(a).toLowerCase();
    const tb = displayTitle(b).toLowerCase();
    switch (sort) {
      case 'year_desc': return (yb - ya) || (rb - ra) || ta.localeCompare(tb);
      case 'year_asc': return ((ya || 9999) - (yb || 9999)) || (rb - ra) || ta.localeCompare(tb);
      case 'title_asc': return ta.localeCompare(tb, 'it');
      case 'added_desc': {
        const da = norm(a.added), db = norm(b.added);
        if (db !== da) return db.localeCompare(da);
        return (rb - ra) || (yb - ya);
      }
      case 'rating_asc':
        return ((ra || 999) - (rb || 999)) || (yb - ya) || ta.localeCompare(tb);
      case 'added_asc': {
        const da = norm(a.added) || '9999-99-99', db = norm(b.added) || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return (rb - ra) || (yb - ya);
      }
      case 'rating_desc':
      default:
        return (rb - ra) || (yb - ya) || ta.localeCompare(tb);
    }
  }

  // ---------- Rendering ----------
  function render() {
    const total = state.filtered.length;
    const next = Math.min(state.shown + state.pageSize, total);
    const slice = state.filtered.slice(state.shown, next);

    if (state.shown === 0) el.grid.innerHTML = '';

    const frag = document.createDocumentFragment();
    for (const it of slice) frag.appendChild(renderCard(it));
    el.grid.appendChild(frag);
    state.shown = next;

    el.countShown.textContent = total.toLocaleString('it-IT');
    const totalAll = state.all.length.toLocaleString('it-IT');
    const type = getSelectedType();
    const typeLabel = type === 'movie' ? 'film' : type === 'series' ? 'serie TV' : 'titoli';
    el.countSub.textContent = `su ${totalAll} ${type === 'all' ? 'titoli totali' : typeLabel + ' totali'}`;

    const hasMore = state.shown < total;
    // Infinite scroll: keep button as fallback (hidden when observer active)
    el.btnMore.hidden = true;
    el.loadNote.textContent = hasMore
      ? `Mostrati ${state.shown.toLocaleString('it-IT')} di ${total.toLocaleString('it-IT')} — scorri per caricarne altri`
      : (total > 0 ? `Tutti i ${total.toLocaleString('it-IT')} risultati` : '');
    observeSentinel(hasMore);

    el.empty.hidden = total !== 0;
    el.grid.style.display = total === 0 ? 'none' : '';
    el.grid.setAttribute('aria-busy', 'false');
  }

  function renderCard(it) {
    const card = document.createElement('article');
    card.className = 'card';
    card.dataset.type = it.t;

    const title = displayTitle(it);
    const year = parseYear(it.year);
    const rating = parseRating(it.r || it.tmdbRating);
    const cat = cleanCategory(it.cat);
    const poster = norm(it.cover);
    const typeLabel = it.t === 'm' ? 'Film' : 'Serie';
    const typeClass = it.t === 'm' ? 'movie' : 'series';

    const posterInner = poster
      ? `<img src="${esc(poster)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="no-poster" style="display:none"><span class="no-poster-title">${esc(title)}</span></div>`
      : `<div class="no-poster"><span class="no-poster-title">${esc(title)}</span></div>`;

    const ratingHtml = rating > 0
      ? `<span class="card-rating" title="Voto ${esc(String(it.r))}">${esc(formatRating(rating))}</span>`
      : `<span class="card-rating muted">—</span>`;

    const metaParts = [];
    if (year) metaParts.push(`<span>${year}</span>`);
    if (cat) metaParts.push(`<span>${esc(cat)}</span>`);
    const metaHtml = metaParts.join('<span class="dot" aria-hidden="true">·</span>');

    const tags = [];
    if (norm(it.q)) tags.push(`<span class="tag accent">${esc(it.q)}</span>`);
    if (norm(it.sub)) tags.push(`<span class="tag">${esc(it.sub)}</span>`);
    if (it.t === 'm' && norm(it.ext)) tags.push(`<span class="tag">${esc(it.ext.toUpperCase())}</span>`);
    if (it.t === 's' && norm(it.genre)) {
      const g = norm(it.genre).split(',').map(s => s.trim()).filter(Boolean).slice(0, 2);
      for (const gg of g) tags.push(`<span class="tag">${esc(gg)}</span>`);
    }
    const tagsHtml = tags.slice(0, 3).join('');

    card.innerHTML = `
      <div class="card-poster">
        <span class="card-badge ${typeClass}">${typeLabel}</span>
        ${ratingHtml}
        ${posterInner}
      </div>
      <div class="card-body">
        <h3 class="card-title" title="${esc(norm(it.name))}">${esc(title)}</h3>
        <p class="card-meta">${metaHtml || '<span>&nbsp;</span>'}</p>
        <div class="card-tags">${tagsHtml}</div>
      </div>`;
    return card;
  }

  function formatRating(n) {
    // show 8 instead of 8.0, but 6.5 stays 6.5
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  // ---------- Active filter chips ----------
  function renderActiveFilters(f) {
    const chips = [];
    if (f.q) chips.push({ key: 'q', label: `Ricerca: "${f.q}"` });
    if (f.type !== 'all') chips.push({ key: 'type', label: f.type === 'movie' ? 'Solo film' : 'Solo serie TV' });
    if (f.country) chips.push({ key: 'country', label: `Paese: ${f.country}` });
    if (f.category) chips.push({ key: 'category', label: `Categoria: ${cleanCategory(f.category)}` });
    if (f.genre) chips.push({ key: 'genre', label: `Genere: ${f.genre}` });
    if (f.yearMin || f.yearMax) {
      const a = f.yearMin || '…';
      const b = f.yearMax || '…';
      chips.push({ key: 'year', label: `Anno: ${a}–${b}` });
    }
    if (f.ratingMin > 0) chips.push({ key: 'ratingMin', label: `Voto: ${f.ratingMin}+` });
    if (f.quality) chips.push({ key: 'quality', label: `Qualità: ${f.quality}` });
    if (f.lang) chips.push({ key: 'lang', label: `Lingua: ${f.lang}` });
    if (f.ext) chips.push({ key: 'ext', label: `Formato: ${f.ext}` });
    if (f.addedFrom || f.addedTo) chips.push({ key: 'added', label: `Aggiunto: ${f.addedFrom || '…'}–${f.addedTo || '…'}` });
    if (f.onlyCover) chips.push({ key: 'onlyCover', label: 'Con copertina' });
    if (f.onlyVost) chips.push({ key: 'onlyVost', label: 'VOST / sub' });
    if (f.onlyYear) chips.push({ key: 'onlyYear', label: 'Con anno' });
    if (f.onlyTmdb) chips.push({ key: 'onlyTmdb', label: 'Con TMDB' });
    if (f.hideNoRating) chips.push({ key: 'hideNoRating', label: 'Nascondi senza voto' });

    el.activeFilters.innerHTML = chips.map(c =>
      `<span class="filter-chip"><span class="filter-chip-label">${esc(c.label)}</span><button type="button" class="filter-chip-x" data-clear="${esc(c.key)}" aria-label="Rimuovi filtro ${esc(c.label)}">×</button></span>`
    ).join('');

    if (el.filtersCount) {
      el.filtersCount.textContent = chips.length ? String(chips.length) : '';
      el.filtersCount.classList.toggle('show', chips.length > 0);
    }
  }

  function clearFilter(key) {
    switch (key) {
      case 'q': el.q.value = ''; break;
      case 'type': document.querySelector('input[name="type"][value="all"]').checked = true; break;
      case 'country': el.country.value = ''; buildDependentOptions(); break;
      case 'category': el.category.value = ''; break;
      case 'genre': el.genre.value = ''; break;
      case 'year': el.yearMin.value = ''; el.yearMax.value = ''; break;
      case 'ratingMin': el.ratingMin.value = 0; syncRatingLabel(); break;
      case 'quality': el.quality.value = ''; break;
      case 'lang': el.lang.value = ''; break;
      case 'ext': el.ext.value = ''; break;
      case 'added': el.addedFrom.value = ''; el.addedTo.value = ''; break;
      case 'onlyCover': el.onlyCover.checked = false; break;
      case 'onlyVost': el.onlyVost.checked = false; break;
      case 'onlyYear': el.onlyYear.checked = false; break;
      case 'onlyTmdb': el.onlyTmdb.checked = false; break;
      case 'hideNoRating': el.hideNoRating.checked = false; break;
    }
    applyFilters();
  }

  // ---------- Build filter options ----------
  function buildOptions() {
    // Countries
    const countries = [...new Set(state.all.map(x => x.country).filter(Boolean))].sort();
    fillSelect(el.country, countries, 'Tutti', v => v, v => countryLabel(v));

    buildDependentOptions();
  }

  function buildDependentOptions() {
    const type = getSelectedType();
    const country = norm(el.country.value);

    const base = state.all.filter(it => {
      if (type === 'movie' && it.t !== 'm') return false;
      if (type === 'series' && it.t !== 's') return false;
      if (country && it.country !== country) return false;
      return true;
    });

    const categories = [...new Set(base.map(x => x.cat).filter(Boolean))]
      .sort((a,b) => cleanCategory(a).localeCompare(cleanCategory(b), 'it'));
    fillSelect(el.category, categories, 'Tutte le categorie', v => v, v => cleanCategory(v));

    // Generi presenti nel catalogo; i nuovi titoli vengono arricchiti via TMDB.
    const genreSet = new Set();
    for (const it of base) {
      for (const g of norm(it.genre).split(',')) {
        const gg = g.trim();
        if (gg) genreSet.add(gg);
      }
    }
    const genres = [...genreSet].sort((a,b) => a.localeCompare(b, 'it'));
    fillSelect(el.genre, genres, 'Tutti i generi', v => v, v => v);

    // qualities
    const qSet = new Set();
    for (const it of base) { if (norm(it.q)) qSet.add(norm(it.q)); }
    const qualities = [...qSet].sort((a,b) => a.localeCompare(b));
    fillSelect(el.quality, qualities, 'Qualsiasi', v => v, v => v);

    // languages
    const lSet = new Set();
    for (const it of base) { if (norm(it.lang)) lSet.add(norm(it.lang)); }
    const langs = [...lSet].sort((a,b) => a.localeCompare(b));
    fillSelect(el.lang, langs, 'Tutte', v => v, v => v);

    // extensions (movies)
    const eSet = new Set();
    for (const it of base) { if (norm(it.ext)) eSet.add(norm(it.ext).toLowerCase()); }
    const exts = [...eSet].sort((a,b) => a.localeCompare(b));
    fillSelect(el.ext, exts, 'Tutti', v => v, v => v.toUpperCase());
  }

  function fillSelect(select, values, allLabel, getValue, getLabel) {
    const prev = select.value;
    // keep first option
    const first = select.options[0];
    select.innerHTML = '';
    const opt0 = document.createElement('option');
    opt0.value = '';
    opt0.textContent = allLabel;
    select.appendChild(opt0);
    for (const v of values) {
      const o = document.createElement('option');
      o.value = getValue(v);
      o.textContent = getLabel(v);
      select.appendChild(o);
    }
    // restore if still present
    if (prev && values.some(v => getValue(v) === prev)) select.value = prev;
    else select.value = '';
  }

  // ---------- URL sync (shareable filters) ----------
  function syncUrl(f) {
    const p = new URLSearchParams();
    if (f.q) p.set('q', el.q.value.trim());
    if (f.type !== 'all') p.set('type', f.type);
    if (f.country) p.set('country', f.country);
    if (f.category) p.set('cat', f.category);
    if (f.genre) p.set('genre', f.genre);
    if (f.yearMin) p.set('y1', String(f.yearMin));
    if (f.yearMax) p.set('y2', String(f.yearMax));
    if (f.ratingMin > 0) p.set('r', String(f.ratingMin));
    if (f.quality) p.set('quality', f.quality);
    if (f.lang) p.set('lang', f.lang);
    if (f.ext) p.set('ext', f.ext);
    if (f.addedFrom) p.set('af', f.addedFrom);
    if (f.addedTo) p.set('at', f.addedTo);
    if (f.sort !== 'rating_desc') p.set('sort', f.sort);
    if (f.onlyCover) p.set('cover', '1');
    if (f.onlyVost) p.set('vost', '1');
    if (f.onlyYear) p.set('hasYear', '1');
    if (f.onlyTmdb) p.set('tmdb', '1');
    if (f.hideNoRating) p.set('no0', '1');
    if (state.view !== 'grid') p.set('view', state.view);
    const qs = p.toString();
    const url = location.pathname + (qs ? '?' + qs : '');
    history.replaceState(null, '', url);
  }

  function loadFromUrl() {
    const p = new URLSearchParams(location.search);
    if (p.get('q')) el.q.value = p.get('q');
    const type = p.get('type');
    if (type === 'movie' || type === 'series') {
      const r = document.querySelector(`input[name="type"][value="${type}"]`);
      if (r) r.checked = true;
    }
    if (p.get('country')) el.country.value = p.get('country');
    buildDependentOptions();
    if (p.get('cat')) el.category.value = p.get('cat');
    if (p.get('genre')) el.genre.value = p.get('genre');
    if (p.get('y1')) el.yearMin.value = p.get('y1');
    if (p.get('y2')) el.yearMax.value = p.get('y2');
    if (p.get('r')) el.ratingMin.value = p.get('r');
    if (p.get('quality')) el.quality.value = p.get('quality');
    if (p.get('lang')) el.lang.value = p.get('lang');
    if (p.get('ext')) el.ext.value = p.get('ext');
    if (p.get('af')) el.addedFrom.value = p.get('af');
    if (p.get('at')) el.addedTo.value = p.get('at');
    if (p.get('sort')) el.sort.value = p.get('sort');
    if (p.get('cover') === '1') el.onlyCover.checked = true;
    if (p.get('vost') === '1') el.onlyVost.checked = true;
    if (p.get('hasYear') === '1') el.onlyYear.checked = true;
    if (p.get('tmdb') === '1') el.onlyTmdb.checked = true;
    if (p.get('no0') === '1') el.hideNoRating.checked = true;
    if (p.get('view') === 'list') setView('list', false);
    syncRatingLabel();
  }

  // ---------- UI helpers ----------
  function syncRatingLabel() {
    const v = parseFloat(el.ratingMin.value) || 0;
    el.ratingValue.textContent = v > 0 ? `${formatRating(v)}+` : '0+';
    // update track fill
    const pct = (v / 10) * 100;
    el.ratingMin.style.setProperty('--pct', pct + '%');
  }

  function setView(view, persist) {
    state.view = view;
    const isGrid = view === 'grid';
    el.grid.classList.toggle('list-view', !isGrid);
    el.viewGrid.classList.toggle('active', isGrid);
    el.viewGrid.setAttribute('aria-pressed', String(isGrid));
    el.viewList.classList.toggle('active', !isGrid);
    el.viewList.setAttribute('aria-pressed', String(!isGrid));
    if (persist) syncUrl(readFilters());
  }

  function resetAll() {
    el.q.value = '';
    document.querySelector('input[name="type"][value="all"]').checked = true;
    el.country.value = '';
    buildDependentOptions();
    el.category.value = '';
    el.genre.value = '';
    el.yearMin.value = '';
    el.yearMax.value = '';
    el.ratingMin.value = 0;
    el.quality.value = '';
    el.lang.value = '';
    el.ext.value = '';
    el.addedFrom.value = '';
    el.addedTo.value = '';
    el.sort.value = 'rating_desc';
    el.onlyCover.checked = false;
    el.onlyVost.checked = false;
    el.onlyYear.checked = false;
    el.onlyTmdb.checked = false;
    el.hideNoRating.checked = false;
    syncRatingLabel();
    applyFilters();
  }

  // ---------- Infinite scroll ----------
  let sentinelObserver = null;
  function ensureSentinel() {
    let s = document.getElementById('scrollSentinel');
    if (!s) {
      s = document.createElement('div');
      s.id = 'scrollSentinel';
      s.style.height = '1px';
      s.style.width = '100%';
      el.grid.insertAdjacentElement('afterend', s);
    }
    return s;
  }
  function observeSentinel(hasMore) {
    const s = ensureSentinel();
    if (!('IntersectionObserver' in window)) {
      // fallback: show button
      el.btnMore.hidden = !hasMore;
      el.loadNote.textContent = hasMore
        ? `Mostrati ${state.shown.toLocaleString('it-IT')} di ${state.filtered.length.toLocaleString('it-IT')}`
        : (state.filtered.length > 0 ? `Tutti i ${state.filtered.length.toLocaleString('it-IT')} risultati` : '');
      return;
    }
    if (!sentinelObserver) {
      sentinelObserver = new IntersectionObserver((entries) => {
        if (entries.some(e => e.isIntersecting)) {
          if (state.shown < state.filtered.length) {
            render();
          }
        }
      }, { root: null, rootMargin: '600px 0px', threshold: 0 });
      sentinelObserver.observe(s);
    }
    // sentinel visibility doesn't need toggling; render() checks hasMore
  }

  // ---------- Events ----------
  function bindEvents() {
    const onFilter = () => { buildDependentOptions(); applyFilters(); };
    const onFilterNoRebuild = () => applyFilters();

    el.q.addEventListener('input', debounce(() => { el.q.parentElement.classList.toggle('has-value', !!el.q.value); applyFilters(); }, 220));
    el.q.addEventListener('search', () => { el.q.parentElement.classList.toggle('has-value', !!el.q.value); applyFilters(); }); // clear button

    document.querySelectorAll('input[name="type"]').forEach(r => r.addEventListener('change', onFilter));
    el.country.addEventListener('change', onFilter);
    el.category.addEventListener('change', onFilterNoRebuild);
    el.genre.addEventListener('change', onFilterNoRebuild);
    el.quality.addEventListener('change', onFilterNoRebuild);
    el.lang.addEventListener('change', onFilterNoRebuild);
    el.ext.addEventListener('change', onFilterNoRebuild);
    el.addedFrom.addEventListener('change', onFilterNoRebuild);
    el.addedTo.addEventListener('change', onFilterNoRebuild);
    el.sort.addEventListener('change', onFilterNoRebuild);
    el.onlyCover.addEventListener('change', onFilterNoRebuild);
    el.onlyVost.addEventListener('change', onFilterNoRebuild);
    el.onlyYear.addEventListener('change', onFilterNoRebuild);
    el.onlyTmdb.addEventListener('change', onFilterNoRebuild);
    el.hideNoRating.addEventListener('change', onFilterNoRebuild);

    el.yearMin.addEventListener('input', debounce(onFilterNoRebuild, 300));
    el.yearMax.addEventListener('input', debounce(onFilterNoRebuild, 300));
    el.ratingMin.addEventListener('input', () => { syncRatingLabel(); });
    el.ratingMin.addEventListener('change', onFilterNoRebuild);

    el.btnReset.addEventListener('click', resetAll);
    el.btnEmptyReset.addEventListener('click', resetAll);

    // Mobile filters collapse
    const setFiltersCollapsed = (collapsed) => {
      if (!el.filtersPanel) return;
      el.filtersPanel.classList.toggle('collapsed', collapsed);
      if (el.btnToggleFilters) el.btnToggleFilters.setAttribute('aria-expanded', String(!collapsed));
      if (el.btnToggleFiltersLabel) el.btnToggleFiltersLabel.textContent = collapsed ? 'Mostra filtri' : 'Nascondi';
    };
    if (el.btnToggleFilters) {
      el.btnToggleFilters.addEventListener('click', () => {
        const collapsed = el.filtersPanel.classList.contains('collapsed');
        setFiltersCollapsed(!collapsed);
      });
    }
    if (window.matchMedia('(max-width: 980px)').matches) setFiltersCollapsed(true);
    // On mobile, after changing a select/radio/checkbox, scroll to results for feedback
    const scrollToResults = () => { if (window.matchMedia('(max-width: 980px)').matches) { const r = document.querySelector('.results-bar'); if (r) r.scrollIntoView({block:'start', behavior:'smooth'}); } };
    el.category.addEventListener('change', scrollToResults);
    el.country.addEventListener('change', scrollToResults);
    el.genre.addEventListener('change', scrollToResults);
    document.querySelectorAll('input[name="type"]').forEach(r => r.addEventListener('change', scrollToResults));
    // On mobile, after changing a select/radio/checkbox, scroll to results for feedback
    const scrollToResults = () => { if (window.matchMedia('(max-width: 980px)').matches) { const r = document.querySelector('.results-bar'); if (r) r.scrollIntoView({block:'start', behavior:'smooth'}); } };
    el.category.addEventListener('change', scrollToResults);
    el.country.addEventListener('change', scrollToResults);
    el.genre.addEventListener('change', scrollToResults);
    document.querySelectorAll('input[name="type"]').forEach(r => r.addEventListener('change', scrollToResults));
    el.btnMore.addEventListener('click', () => render());

    el.viewGrid.addEventListener('click', () => setView('grid', true));
    el.viewList.addEventListener('click', () => setView('list', true));

    el.activeFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clear]');
      if (btn) clearFilter(btn.getAttribute('data-clear'));
    });

    // "/" focuses search
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (document.activeElement && document.activeElement.tagName) || '';
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
        e.preventDefault();
        el.q.focus();
      }
      if (e.key === 'Escape' && document.activeElement === el.q) {
        el.q.value = '';
        el.q.parentElement.classList.remove('has-value');
        applyFilters();
      }
    });
  }

  // ---------- Data loading ----------
  async function loadJson(name) {
    const res = await fetch(`data/${name}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Impossibile caricare ${name} (${res.status})`);
    return res.json();
  }

  async function boot() {
    bindEvents();
    syncRatingLabel();
    try {
      const [movies, series, meta] = await Promise.all([
        loadJson('movies.json'),
        loadJson('series.json'),
        loadJson('meta.json').catch(() => null),
      ]);

      // normalize / defensive
      const normItem = (it) => ({
        t: it.t === 's' ? 's' : 'm',
        id: norm(it.id),
        name: norm(it.name),
        cn: norm(it.cn),
        country: norm(it.country),
        year: norm(it.year),
        q: norm(it.q),
        lang: norm(it.lang),
        sub: norm(it.sub),
        cat: norm(it.cat),
        genre: norm(it.genre),
        r: norm(it.r),
        tmdbRating: norm(it.tmdbRating),
        runtime: norm(it.runtime),
        overview: norm(it.overview),
        cover: norm(it.cover),
        tmdb: norm(it.tmdb),
        ext: norm(it.ext),
        added: norm(it.added),
      });

      state.all = movies.map(normItem).concat(series.map(normItem));
      state.meta = meta;

      if (meta && meta.generated_at) {
        const d = new Date(meta.generated_at);
        const nice = isNaN(d.getTime()) ? meta.generated_at : d.toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
        el.metaDate.textContent = `Aggiornato: ${nice}`;
      } else {
        el.metaDate.textContent = `${state.all.length.toLocaleString('it-IT')} titoli`;
      }

      buildOptions();
      loadFromUrl();
      // ensure dependent options reflect restored values
      buildDependentOptions();
      // re-apply restored values after rebuilding options
      loadFromUrl();
      applyFilters();
    } catch (err) {
      console.error(err);
      el.grid.setAttribute('aria-busy', 'false');
      el.grid.innerHTML = `
        <div class="empty" style="grid-column:1/-1">
          <div class="empty-icon" aria-hidden="true">!</div>
          <h3>Errore nel caricamento</h3>
          <p>${esc(err.message || 'Impossibile caricare il catalogo.')}</p>
          <p style="margin-top:10px;color:#8a8d93;font-size:12px">Se hai aperto il file in locale (file://), avvia un server locale oppure pubblica su GitHub Pages.</p>
        </div>`;
      el.metaDate.textContent = 'Errore caricamento';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
