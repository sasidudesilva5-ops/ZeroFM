(function () {
  'use strict';

  const TV_API = 'https://iptv-org.github.io/api/';
  const RADIO_API = 'https://all.api.radio-browser.info/json/';
  const PAGE_SIZE = 48;

  const state = {
    mode: 'tv',
    tv: [],
    tvCountries: [],
    tvCategories: [],
    radio: [],
    radioCountries: [],
    radioTags: [],
    country: 'ALL',
    category: 'ALL',
    query: '',
    favOnly: false,
    page: 0,
    favorites: loadFavorites(),
    current: null,
    radioLoaded: false,
  };

  const els = {
    search: document.getElementById('searchInput'),
    searchClear: document.getElementById('searchClear'),
    favBtn: document.getElementById('favBtn'),
    favCount: document.getElementById('favCount'),
    randomBtn: document.getElementById('randomBtn'),
    favFilterBtn: document.getElementById('favFilterBtn'),
    countrySelect: document.getElementById('countrySelect'),
    catRow: document.getElementById('catRow'),
    grid: document.getElementById('grid'),
    skeletons: document.getElementById('skeletons'),
    empty: document.getElementById('empty'),
    emptyMsg: document.getElementById('emptyMsg'),
    resetBtn: document.getElementById('resetBtn'),
    loadWrap: document.getElementById('loadWrap'),
    loadMoreBtn: document.getElementById('loadMoreBtn'),
    resultCount: document.getElementById('resultCount'),
    statTv: document.getElementById('statTv'),
    statRadio: document.getElementById('statRadio'),
    statCountries: document.getElementById('statCountries'),
    playerModal: document.getElementById('playerModal'),
    video: document.getElementById('videoPlayer'),
    audio: document.getElementById('audioPlayer'),
    art: document.getElementById('art'),
    artImg: document.getElementById('artImg'),
    playerSpinner: document.getElementById('playerSpinner'),
    playerError: document.getElementById('playerError'),
    pLogo: document.getElementById('pLogo'),
    pName: document.getElementById('pName'),
    pMeta: document.getElementById('pMeta'),
    pFav: document.getElementById('pFav'),
    pClose: document.getElementById('pClose'),
    pRandom: document.getElementById('pRandom'),
    pNext: document.getElementById('pNext'),
    pQuality: document.getElementById('pQuality'),
    pState: document.getElementById('pStreamState'),
    nowPlaying: document.getElementById('nowPlaying'),
    npLogo: document.getElementById('npLogo'),
    npName: document.getElementById('npName'),
    npMode: document.getElementById('npMode'),
    npOpen: document.getElementById('npOpen'),
    npClose: document.getElementById('npClose'),
    toast: document.getElementById('toast'),
  };

  let hls = null;

  function loadFavorites() {
    try {
      return JSON.parse(localStorage.getItem('zerofm_favs') || '[]');
    } catch (e) {
      return [];
    }
  }

  function saveFavorites() {
    localStorage.setItem('zerofm_favs', JSON.stringify(state.favorites));
    els.favCount.textContent = state.favorites.length;
  }

  function isFav(key) {
    return state.favorites.includes(key);
  }

  function toggleFav(key) {
    const i = state.favorites.indexOf(key);
    if (i > -1) state.favorites.splice(i, 1);
    else state.favorites.push(key);
    saveFavorites();
  }

  async function fetchJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function debounce(fn, ms) {
    let t;
    return function () {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, arguments), ms);
    };
  }

  function flagEmoji(cc) {
    if (!cc || String(cc).length !== 2) return '🌍';
    return String.fromCodePoint.apply(
      null,
      [...String(cc).toUpperCase()].map((c) => 127397 + c.charCodeAt(0))
    );
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function plural(n) {
    return (n || 0).toLocaleString();
  }

  function toast(msg, isErr) {
    els.toast.textContent = msg;
    els.toast.classList.toggle('err', !!isErr);
    els.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (els.toast.hidden = true), 2800);
  }

  function showSkeletons() {
    els.grid.innerHTML = '';
    els.skeletons.innerHTML = '';
    let html = '';
    for (let i = 0; i < 24; i++) {
      html += '<div class="skel"><div class="skel-media"></div><div class="skel-line"></div><div class="skel-line short"></div></div>';
    }
    els.skeletons.insertAdjacentHTML('beforeend', html);
  }

  function hideSkeletons() {
    els.skeletons.innerHTML = '';
  }

  function showLoadError() {
    hideSkeletons();
    els.grid.innerHTML =
      '<div class="empty" style="grid-column:1/-1"><div class="empty-emoji">⚠️</div><h3>Could not load</h3><p>Check your internet connection and refresh the page.</p></div>';
  }

  /* ---------------- Data loading ---------------- */

  async function loadTV() {
    showSkeletons();
    try {
      const [channels, streams, logos, countries, categories] = await Promise.all([
        fetchJSON(TV_API + 'channels.json'),
        fetchJSON(TV_API + 'streams.json'),
        fetchJSON(TV_API + 'logos.json'),
        fetchJSON(TV_API + 'countries.json'),
        fetchJSON(TV_API + 'categories.json'),
      ]);

      const countryNames = new Map(countries.map((c) => [c.code, c.name]));
      const countryFlags = new Map(countries.map((c) => [c.code, c.flag]));
      const catNames = new Map(categories.map((c) => [c.id, c.name]));
      const logoMap = new Map();
      for (const l of logos) {
        if (!l.url || l.in_use === false) continue;
        const prev = logoMap.get(l.channel);
        if (!prev || (l.width || 0) > prev.w) logoMap.set(l.channel, { url: l.url, w: l.width || 0 });
      }
      const streamsByChannel = new Map();
      for (const s of streams) {
        if (!s.channel || !s.url || !/^https:/.test(s.url)) continue;
        if (!streamsByChannel.has(s.channel)) streamsByChannel.set(s.channel, []);
        streamsByChannel.get(s.channel).push(s);
      }
      const qualityOrder = { '2160p': 6, '4K': 6, '1080p': 5, '1440p': 4, '720p': 3, '576p': 2, '480p': 2, '360p': 1, '240p': 0 };
      const pickBest = (list) =>
        list.sort((a, b) => (qualityOrder[b.quality] || 0) - (qualityOrder[a.quality] || 0))[0];

      const result = [];
      for (const ch of channels) {
        if (ch.is_nsfw) continue;
        const list = streamsByChannel.get(ch.id);
        if (!list) continue;
        const s = pickBest(list);
        if (!s) continue;
        const catIds = (ch.categories || []).filter((c) => c !== 'xxx' && c !== 'legislative');
        result.push({
          id: ch.id,
          name: ch.name,
          country: ch.country || '',
          countryName: countryNames.get(ch.country) || '',
          flag: countryFlags.get(ch.country) || '',
          categories: catIds,
          categoryNames: catIds.map((c) => catNames.get(c) || c),
          logo: (logoMap.get(ch.id) || {}).url || '',
          url: s.url,
          quality: s.quality || '',
          website: ch.website || '',
        });
      }

      state.tv = result;
      state.tvCountries = countries
        .filter((c) => result.some((r) => r.country === c.code))
        .sort((a, b) => a.name.localeCompare(b.name));
      state.tvCategories = categories
        .filter((c) => c.id !== 'xxx' && c.id !== 'legislative' && result.some((r) => r.categories.includes(c.id)))
        .sort((a, b) => a.name.localeCompare(b.name));

      els.statTv.textContent = plural(result.length);
      els.statCountries.textContent = plural(state.tvCountries.length);
      hideSkeletons();
      if (state.mode === 'tv') {
        updateCountrySelect();
        renderChips();
        render();
      }
    } catch (err) {
      showLoadError();
      console.error(err);
    }
  }

  async function loadRadio() {
    if (state.radioLoaded) return;
    showSkeletons();
    try {
      const stations = await fetchJSON(RADIO_API + 'stations/topvote/2000');
      const result = [];
      const tagCount = new Map();
      const ccSet = new Set();
      for (const s of stations) {
        if (!s.url_resolved || !/^https?:\/\//.test(s.url_resolved)) continue;
        const tags = String(s.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 4);
        result.push({
          id: 'radio:' + s.stationuuid,
          name: s.name,
          country: s.countrycode || '',
          countryName: s.country || '',
          flag: flagEmoji(s.countrycode),
          categories: tags,
          logo: /^https?:/.test(s.favicon || '') ? s.favicon : '',
          url: s.url_resolved,
          votes: s.votes || 0,
          codec: s.codec || '',
          bitrate: s.bitrate || 0,
        });
        if (s.countrycode) ccSet.add(s.countrycode);
        tags.forEach((t) => tagCount.set(t, (tagCount.get(t) || 0) + 1));
      }
      state.radio = result;
      state.radioCountries = [...ccSet].sort();
      state.radioTags = [...tagCount.entries()]
        .filter(([, n]) => n >= 12)
        .sort((a, b) => b[1] - a[1])
        .map(([t]) => t)
        .slice(0, 18);
      state.radioLoaded = true;

      els.statRadio.textContent = plural(result.length);
      hideSkeletons();
      if (state.mode === 'radio') {
        updateCountrySelect();
        renderChips();
        render();
      }
    } catch (err) {
      showLoadError();
      console.error(err);
    }
  }

  /* ---------------- Filters ---------------- */

  function visibleList() {
    let list = state.mode === 'tv' ? state.tv : state.radio;
    if (state.country !== 'ALL') {
      list = list.filter((c) => c.country === state.country);
    }
    if (state.category !== 'ALL') {
      list = state.mode === 'tv'
        ? list.filter((c) => c.categories.includes(state.category))
        : list.filter((c) => c.categories.some((t) => t.toLowerCase() === state.category.toLowerCase()));
    }
    if (state.favOnly) {
      list = list.filter((c) => isFav(state.mode === 'tv' ? 'tv:' + c.id : c.id));
    }
    if (state.query) {
      const q = state.query.toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.countryName || '').toLowerCase().includes(q) ||
          (state.mode === 'tv' ? c.categoryNames : c.categories).some((t) => String(t).toLowerCase().includes(q))
      );
    }
    return list;
  }

  function updateCountrySelect() {
    const isTv = state.mode === 'tv';
    const countries = isTv ? state.tvCountries : state.radioCountries;
    const flag = (code) =>
      isTv
        ? (state.tvCountries.find((c) => c.code === code) || {}).flag || flagEmoji(code)
        : flagEmoji(code);
    const name = (code) =>
      isTv
        ? (state.tvCountries.find((c) => c.code === code) || {}).name || code
        : (state.radio.find((c) => c.country === code) || {}).countryName || code;
    let html = '<option value="ALL">🌍 All Countries</option>';
    for (const c of countries) {
      const code = c.code || c;
      html += '<option value="' + esc(code) + '">' + flag(code) + ' ' + esc(name(code)) + '</option>';
    }
    els.countrySelect.innerHTML = html;
    if (!countries.includes(state.country)) state.country = 'ALL';
    els.countrySelect.value = state.country;
  }

  function renderChips() {
    const isTv = state.mode === 'tv';
    const list = isTv ? state.tvCategories : state.radioTags;
    const full = isTv ? state.tv : state.radio;
    let html = '<button class="chip' + (state.category === 'ALL' ? ' active' : '') + '" data-cat="ALL">All <span class="chip-count">' + plural(full.length) + '</span></button>';
    for (const c of list) {
      const id = c.id || c;
      const label = c.name || c;
      const count = isTv
        ? full.filter((r) => r.categories.includes(id)).length
        : full.filter((r) => r.categories.some((t) => t.toLowerCase() === String(id).toLowerCase())).length;
      html += '<button class="chip' + (state.category === id ? ' active' : '') + '" data-cat="' + esc(id) + '">' + esc(label) + ' <span class="chip-count">' + plural(count) + '</span></button>';
    }
    els.catRow.innerHTML = html;
    if (!list.some((c) => (c.id || c) === state.category)) state.category = 'ALL';
  }

  /* ---------------- Rendering ---------------- */

  function cardHTML(item) {
    const isTv = state.mode === 'tv';
    const key = isTv ? 'tv:' + item.id : item.id;
    const fav = isFav(key);
    const letter = esc((item.name || '?').trim().charAt(0).toUpperCase() || '?');
    const metaCat = isTv ? item.categoryNames : item.categories;
    const cat1 = metaCat[0] ? '<span class="card-cat">' + esc(metaCat[0]) + '</span>' : '';
    const flag = item.flag || flagEmoji(item.country);
    const country = item.countryName || item.country || '';
    const quality = isTv
      ? item.quality
        ? '<span class="card-q">' + esc(item.quality) + '</span>'
        : ''
      : item.bitrate
        ? '<span class="card-q">' + item.bitrate + ' kbps</span>'
        : '';
    const media =
      '<div class="card-media">' +
      '<div class="card-letter"' + (item.logo ? ' style="display:none"' : '') + '>' + letter + '</div>' +
      (item.logo
        ? '<img class="card-logo" src="' + esc(item.logo) + '" alt="" loading="lazy" onerror="this.parentNode.querySelector(\'.card-letter\').style.display=\'grid\';this.remove()" />'
        : '') +
      '<span class="live-badge">LIVE</span>' +
      quality +
      '<button class="card-fav" data-fav="' + esc(key) + '" aria-label="Toggle favorite"><svg class="svg-fav" viewBox="0 0 24 24" width="15" height="15"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/></svg></button>' +
      '<span class="card-play"><svg viewBox="0 0 24 24" width="20" height="20" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>' +
      '</div>';
    return (
      '<article class="card' + (fav ? ' fav' : '') + '" data-key="' + esc(key) + '" tabindex="0" role="button" aria-label="Play ' + esc(item.name) + '">' +
      media +
      '<div class="card-info">' +
      '<h4>' + esc(item.name) + '</h4>' +
      '<div class="card-meta">' +
      '<span class="flag">' + flag + '</span>' +
      '<span>' + esc(country) + '</span>' +
      (cat1 ? '<span class="sep">·</span>' + cat1 : '') +
      '</div>' +
      '</div>' +
      '</article>'
    );
  }

  function render() {
    const list = visibleList();
    els.resultCount.textContent = plural(list.length) + (state.mode === 'tv' ? ' channels' : ' stations');
    els.empty.hidden = list.length > 0;
    if (!list.length) {
      els.grid.innerHTML = '';
      els.loadWrap.hidden = true;
      els.emptyMsg.textContent = state.favOnly
        ? 'You have no saved ' + (state.mode === 'tv' ? 'channels' : 'stations') + ' yet. Tap the ♥ on anything you like.'
        : 'Try a different search, country or category.';
      return;
    }
    els.grid.innerHTML = '';
    state.page = 0;
    els.grid.insertAdjacentHTML('beforeend', list.slice(0, PAGE_SIZE).map(cardHTML).join(''));
    els.loadWrap.hidden = PAGE_SIZE >= list.length;
  }

  function loadMore() {
    if (els.loadWrap.hidden) return;
    state.page++;
    const list = visibleList();
    const slice = list.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    if (!slice.length) {
      els.loadWrap.hidden = true;
      return;
    }
    els.grid.insertAdjacentHTML('beforeend', slice.map(cardHTML).join(''));
    els.loadWrap.hidden = (state.page + 1) * PAGE_SIZE >= list.length;
  }

  /* ---------------- Player ---------------- */

  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    state.country = 'ALL';
    state.category = 'ALL';
    state.query = '';
    state.favOnly = false;
    els.search.value = '';
    els.searchClear.classList.remove('show');
    els.favFilterBtn.classList.remove('active');
    els.favFilterBtn.setAttribute('aria-pressed', 'false');
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    if (mode === 'radio') {
      if (!state.radioLoaded) loadRadio();
      else {
        updateCountrySelect();
        renderChips();
        render();
      }
    } else {
      updateCountrySelect();
      renderChips();
      render();
    }
  }

  function currentItemIndex() {
    const list = visibleList();
    const key = state.current && state.current.key;
    if (!key) return -1;
    return list.findIndex((it) => (state.mode === 'tv' ? 'tv:' + it.id : it.id) === key);
  }

  function playItem(item) {
    const isTv = state.mode === 'tv';
    const key = isTv ? 'tv:' + item.id : item.id;
    stopPlayback();
    state.current = Object.assign({}, item, { key: key, isTv: isTv });

    els.pLogo.src = item.logo || '';
    els.pLogo.style.visibility = item.logo ? 'visible' : 'hidden';
    els.pName.textContent = item.name;
    els.pMeta.textContent =
      (item.flag ? item.flag + ' ' : '') + (item.countryName || item.country || '') +
      (isTv ? (item.quality ? '  ·  ' + item.quality : '') : item.bitrate ? '  ·  ' + item.bitrate + ' kbps' : '');
    els.pQuality.textContent = isTv ? item.quality || 'LIVE' : item.bitrate ? item.bitrate + ' kbps' : 'LIVE';
    els.pFav.classList.toggle('fav-on', isFav(key));
    els.playerError.hidden = true;
    els.art.hidden = isTv;
    els.video.hidden = !isTv;
    els.audio.hidden = isTv;
    const fallbackArt =
      'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"%3E%3Crect width="100" height="100" rx="24" fill="%230b1020"/%3E%3Ctext x="50" y="64" font-size="44" text-anchor="middle" fill="%236b7390" font-family="sans-serif" font-weight="bold"%3E' +
      esc((item.name || '?').charAt(0)) +
      '%3C/text%3E%3C/svg%3E';
    els.artImg.src = item.logo || fallbackArt;

    els.playerModal.hidden = false;
    document.body.classList.add('modal-open');
    els.playerSpinner.hidden = false;
    els.pState.textContent = 'Connecting…';

    if (isTv) {
      setupVideo(item.url);
    } else {
      els.audio.src = item.url;
      els.pState.textContent = 'Playing';
      els.playerSpinner.hidden = true;
      const p = els.audio.play();
      if (p) p.catch(() => showStreamError());
    }

    els.npName.textContent = item.name;
    els.npLogo.src = item.logo || '';
    els.npLogo.style.visibility = item.logo ? 'visible' : 'hidden';
    els.npMode.innerHTML = '<span class="np-dot"></span> ' + (isTv ? 'Watching TV' : 'Listening');
    els.nowPlaying.hidden = false;
  }

  function setupVideo(url) {
    const video = els.video;
    video.removeEventListener('error', onVideoError);
    video.addEventListener('error', onVideoError);
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
      const p = video.play();
      if (p) p.catch(() => showStreamError());
    } else if (window.Hls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, maxBufferLength: 30 });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const p = video.play();
        if (p) p.catch(() => showStreamError());
      });
      hls.on(Hls.Events.ERROR, (evt, data) => {
        if (!data.fatal) return;
        const net =
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
          data.details === Hls.ErrorDetails.NETWORK_ERROR;
        if (net) showStreamError();
        else {
          try { hls.recoverMediaError(); } catch (e) { showStreamError(); }
        }
      });
    } else if (video.canPlayType('video/mp4')) {
      video.src = url;
      const p = video.play();
      if (p) p.catch(() => showStreamError());
    } else {
      showStreamError();
    }
  }

  function onVideoError() {
    showStreamError();
  }

  function showStreamError() {
    els.playerSpinner.hidden = true;
    els.playerError.hidden = false;
    els.pState.textContent = 'Unavailable';
    els.npMode.innerHTML = '<span class="np-dot" style="background:var(--red)"></span> Unavailable';
    if (state.current) toast('“' + state.current.name + '” could not be played', true);
  }

  function stopPlayback() {
    if (hls) {
      try { hls.destroy(); } catch (e) {}
      hls = null;
    }
    els.video.pause();
    els.video.removeAttribute('src');
    els.video.load();
    els.audio.pause();
    els.audio.removeAttribute('src');
    els.audio.load();
  }

  function hidePlayer() {
    els.playerModal.hidden = true;
    document.body.classList.remove('modal-open');
  }

  function stopAll() {
    hidePlayer();
    stopPlayback();
    state.current = null;
    els.nowPlaying.hidden = true;
  }

  function playNext() {
    const list = visibleList();
    const idx = currentItemIndex();
    if (idx === -1) return;
    const next = list[(idx + 1) % list.length];
    if (next) playItem(next);
  }

  function playRandom() {
    const list = visibleList();
    if (!list.length) return;
    playItem(list[Math.floor(Math.random() * list.length)]);
  }

  function openNowPlaying() {
    if (state.current) {
      els.playerModal.hidden = false;
      document.body.classList.add('modal-open');
    }
  }

  /* ---------------- Events ---------------- */

  els.search.addEventListener(
    'input',
    debounce(function () {
      state.query = els.search.value.trim();
      els.searchClear.classList.toggle('show', !!els.search.value);
      render();
    }, 220)
  );

  els.searchClear.addEventListener('click', () => {
    els.search.value = '';
    state.query = '';
    els.searchClear.classList.remove('show');
    render();
    els.search.focus();
  });

  document.querySelectorAll('.mode-btn').forEach((b) =>
    b.addEventListener('click', () => setMode(b.dataset.mode))
  );

  els.countrySelect.addEventListener('change', () => {
    state.country = els.countrySelect.value;
    render();
  });

  els.catRow.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.category = chip.dataset.cat;
    renderChips();
    render();
  });

  els.favFilterBtn.addEventListener('click', () => {
    state.favOnly = !state.favOnly;
    els.favFilterBtn.classList.toggle('active', state.favOnly);
    els.favFilterBtn.setAttribute('aria-pressed', String(state.favOnly));
    render();
  });

  els.favBtn.addEventListener('click', () => {
    state.favOnly = true;
    els.favFilterBtn.classList.add('active');
    els.favFilterBtn.setAttribute('aria-pressed', 'true');
    render();
    els.empty.hidden = visibleList().length > 0;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  els.randomBtn.addEventListener('click', playRandom);

  els.loadMoreBtn.addEventListener('click', loadMore);

  els.grid.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) {
      e.stopPropagation();
      toggleFav(fav.dataset.fav);
      const card = fav.closest('.card');
      if (card) card.classList.toggle('fav', isFav(fav.dataset.fav));
      if (state.current && state.current.key === fav.dataset.fav) {
        els.pFav.classList.toggle('fav-on', isFav(fav.dataset.fav));
      }
      if (state.favOnly) render();
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    const list = visibleList();
    const item = list.find((it) => (state.mode === 'tv' ? 'tv:' + it.id : it.id) === card.dataset.key);
    if (item) playItem(item);
  });

  els.grid.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const card = e.target.closest('.card');
      if (card && card.getAttribute('tabindex') === '0') {
        e.preventDefault();
        card.click();
      }
    }
  });

  els.pClose.addEventListener('click', hidePlayer);
  els.npClose.addEventListener('click', stopAll);
  els.npOpen.addEventListener('click', (e) => {
    e.stopPropagation();
    openNowPlaying();
  });
  els.nowPlaying.addEventListener('click', openNowPlaying);
  els.playerModal.addEventListener('click', (e) => {
    if (e.target === els.playerModal) hidePlayer();
  });
  els.pRandom.addEventListener('click', playRandom);
  els.pNext.addEventListener('click', playNext);

  els.pFav.addEventListener('click', () => {
    if (!state.current) return;
    toggleFav(state.current.key);
    els.pFav.classList.toggle('fav-on', isFav(state.current.key));
    if (state.favOnly) render();
  });

  els.video.addEventListener('playing', () => {
    els.playerSpinner.hidden = true;
    els.pState.textContent = 'Playing';
  });
  els.video.addEventListener('waiting', () => {
    els.playerSpinner.hidden = false;
    els.pState.textContent = 'Buffering…';
  });
  els.audio.addEventListener('playing', () => {
    els.playerSpinner.hidden = true;
    els.pState.textContent = 'Playing';
  });
  els.audio.addEventListener('waiting', () => {
    els.playerSpinner.hidden = false;
    els.pState.textContent = 'Buffering…';
  });

  els.resetBtn.addEventListener('click', () => {
    state.country = 'ALL';
    state.category = 'ALL';
    state.query = '';
    state.favOnly = false;
    els.search.value = '';
    els.searchClear.classList.remove('show');
    els.favFilterBtn.classList.remove('active');
    els.favFilterBtn.setAttribute('aria-pressed', 'false');
    els.countrySelect.value = 'ALL';
    renderChips();
    render();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hidePlayer();
    if (e.key === '/' && document.activeElement !== els.search) {
      e.preventDefault();
      els.search.focus();
    }
    if (e.key === ' ' && !els.playerModal.hidden) {
      const t = e.target;
      const interactive = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'BUTTON' || t.isContentEditable);
      if (!interactive) {
        e.preventDefault();
        if (state.current && state.current.isTv) {
          if (els.video.paused) els.video.play();
          else els.video.pause();
        }
      }
    }
  });

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 400) loadMore();
      ticking = false;
    });
  }, { passive: true });

  /* ---------------- Init ---------------- */

  saveFavorites();
  loadTV();
})();
