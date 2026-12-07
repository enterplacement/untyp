// untyp YouTube: fest eingeloggt per Geräte-Code, Startseite mit Abos / Shorts / Trends, Player.
(function () {
  var CFG = window.UNTYP_CFG || {};
  var KEY_STORE = 'untyp_yt_session';
  var $ = function (id) { return document.getElementById(id); };
  var screens = { login: $('s-login'), feed: $('s-feed'), player: $('s-player') };
  var playerBox = document.querySelector('.player-box');
  var state = { screen: null, tab: 'home', items: [], list: [], index: 0, lastCard: null, player: null, ready: false, playing: false, cache: {} };

  function show(name, focusEl) {
    Object.keys(screens).forEach(function (k) { screens[k].classList.toggle('active', k === name); });
    state.screen = name;
    playerBox.classList.toggle('parked', name !== 'player'); // nie im DOM verschieben (iframe würde neu laden)
    GlassNav.focusFirst(focusEl);
  }

  // ---------- Server ----------
  function api(fn, body) {
    return fetch(CFG.base + '/' + fn, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }
  function session() { try { return localStorage.getItem(KEY_STORE); } catch (e) { return null; } }
  function setSession(v) { try { v ? localStorage.setItem(KEY_STORE, v) : localStorage.removeItem(KEY_STORE); } catch (e) {} }

  // ---------- Login per Code ----------
  var pollTimer = null;
  function startLogin() {
    clearTimeout(pollTimer);
    show('login', $('l-retry'));
    $('l-code').textContent = '…'; $('l-status').textContent = 'Hole Code …';
    api('yt-auth-start').then(function (d) {
      if (!d.user_code) { $('l-status').textContent = 'Code konnte nicht geladen werden.'; return; }
      $('l-code').textContent = d.user_code;
      $('l-url').textContent = (d.verification_url || 'google.com/device').replace(/^https?:\/\/(www\.)?/, '');
      $('l-status').textContent = 'Warte auf Bestätigung am Handy …';
      var wait = (d.interval || 5) * 1000, until = Date.now() + (d.expires_in || 1800) * 1000;
      (function poll() {
        if (Date.now() > until) { $('l-status').textContent = 'Code abgelaufen – neuen Code holen.'; return; }
        pollTimer = setTimeout(function () {
          api('yt-auth-poll', { device_code: d.device_code }).then(function (p) {
            if (p.status === 'ok') { setSession(p.session_key); openFeed('home'); }
            else if (p.status === 'pending') poll();
            else if (p.status === 'slow_down') { wait += 5000; poll(); }
            else $('l-status').textContent = 'Anmeldung fehlgeschlagen – neuen Code holen.';
          }).catch(function () { poll(); });
        }, wait);
      })();
    }).catch(function () { $('l-status').textContent = 'Keine Verbindung.'; });
  }
  $('l-retry').addEventListener('click', startLogin);

  // ---------- Feed ----------
  function fmtViews(n) {
    if (!n && n !== 0) return '';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',').replace(',0', '') + ' Mio. Aufrufe';
    if (n >= 1e3) return Math.round(n / 1e3) + ' Tsd. Aufrufe';
    return n + ' Aufrufe';
  }
  function fmtAgo(iso) {
    var s = (Date.now() - new Date(iso).getTime()) / 1000;
    var u = [[31536000, 'Jahr', 'Jahren'], [2592000, 'Monat', 'Monaten'], [604800, 'Woche', 'Wochen'], [86400, 'Tag', 'Tagen'], [3600, 'Stunde', 'Stunden'], [60, 'Minute', 'Minuten']];
    for (var i = 0; i < u.length; i++) { var n = Math.floor(s / u[i][0]); if (n >= 1) return 'vor ' + n + ' ' + (n === 1 ? u[i][1] : u[i][2]); }
    return 'gerade eben';
  }
  function fmtDur(sec) {
    sec = sec || 0; var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    var ss = (s < 10 ? '0' : '') + s; return h ? h + ':' + (m < 10 ? '0' : '') + m + ':' + ss : m + ':' + ss;
  }
  function esc(t) { return String(t || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function openFeed(tab) {
    state.tab = tab;
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    show('feed', document.querySelector('[data-tab="' + tab + '"]'));
    var box = $('feed');
    // Start und Shorts kommen aus dem gemischten Start-Feed, Abos und Trends aus ihren eigenen Listen
    var src = tab === 'trends' ? 'trends' : (tab === 'abos' ? 'abos' : 'home');
    if (state.cache[src]) { render(state.cache[src]); return; }
    load(tab, src);
  }
  function load(tab, src) {
    var box = $('feed');
    box.innerHTML = '<div class="empty">Lade Videos …</div>';
    api('yt-feed', { session_key: session(), tab: src }).then(function (d) {
      if (d._status === 401 || d.error === 'no_session') { setSession(null); startLogin(); return; }
      // älterer Server kennt den Start-Feed noch nicht -> auf die Abos ausweichen
      if (src === 'home' && !d.items && d._status === 400) { return load(tab, 'abos'); }
      if (!d.items) { box.innerHTML = '<div class="empty">Videos konnten nicht geladen werden.</div>'; return; }
      state.cache[src === 'abos' && tab !== 'abos' ? 'home' : src] = d.items; if (state.tab === tab) render(d.items);
    }).catch(function () { box.innerHTML = '<div class="empty">Keine Verbindung.</div>'; });
  }
  function render(all) {
    var tab = state.tab;
    var items = all.filter(function (v) { return tab === 'shorts' ? v.isShort : (tab === 'trends' ? true : !v.isShort); });
    state.list = items;
    var box = $('feed'); box.innerHTML = '';
    if (!items.length) { box.innerHTML = '<div class="empty">Hier ist gerade nichts.</div>'; return; }
    items.forEach(function (v, i) {
      var b = document.createElement('button');
      b.className = 'card' + (tab === 'shorts' ? ' short' : ''); b.setAttribute('data-f', '');
      b.innerHTML = '<div class="th"><img alt="" loading="lazy" src="' + esc(v.thumb) + '"><span class="dur">' + fmtDur(v.duration) + '</span></div>' +
        '<div class="row"><div class="av">' + esc((v.channel || '?').charAt(0)) + '</div><div><div class="ti">' + esc(v.title) + '</div>' +
        '<div class="me">' + esc(v.channel) + ' · ' + fmtViews(v.views) + ' · ' + fmtAgo(v.publishedAt) + '</div></div></div>';
      b.addEventListener('click', function () { state.lastCard = b; play(i); });
      box.appendChild(b);
    });
    if (tab === 'home' || tab === 'shorts') {     // am Ende: neue Mischung holen
      var m = document.createElement('button');
      m.className = 'card more'; m.setAttribute('data-f', '');
      m.innerHTML = '<div class="morebox">🔀 Andere Videos zeigen</div>';
      m.addEventListener('click', function () { delete state.cache.home; openFeed(state.tab); });
      box.appendChild(m);
    }
    box.scrollTop = 0;
    if (state.screen === 'feed') focusCard(0);
  }

  // ---------- Steuerung im Feed ----------
  // Hoch/Runter: durch die Videos. Links/Rechts: direkt Start / Abos / Shorts / Trends wechseln.
  var TABS = ['home', 'abos', 'shorts', 'trends'];
  function cards() { return Array.prototype.slice.call($('feed').querySelectorAll('.card')); }
  function focusCard(n) {
    var c = cards(); if (!c.length) return;
    n = Math.max(0, Math.min(c.length - 1, n));
    c[n].focus({ preventScroll: true });
    c[n].scrollIntoView({ block: n === 0 ? 'end' : 'center' });
  }
  document.addEventListener('keydown', function (e) {
    if (state.screen !== 'feed') return;
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault(); e.stopImmediatePropagation();
      var t = TABS.indexOf(state.tab) + (k === 'ArrowRight' ? 1 : -1);
      if (t >= 0 && t < TABS.length) openFeed(TABS[t]);
    } else if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault(); e.stopImmediatePropagation();
      var i = cards().indexOf(document.activeElement);
      focusCard(i < 0 ? 0 : i + (k === 'ArrowDown' ? 1 : -1));
    }
  }, true);
  Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
    b.addEventListener('click', function () { openFeed(b.getAttribute('data-tab')); });
  });

  // ---------- Player ----------
  window.onYouTubeIframeAPIReady = function () {
    state.player = new YT.Player('yt', {
      width: 600, height: 338,
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 0, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: function () { state.ready = true; },
        onStateChange: function (e) {
          if (e.data === YT.PlayerState.PLAYING) { state.playing = true; }
          if (e.data === YT.PlayerState.PAUSED) { state.playing = false; }
          if (e.data === YT.PlayerState.ENDED) { step(1); }
        },
        onError: function () { osd('Video hier nicht abspielbar – Weiter ▸'); }
      }
    });
  };
  var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);

  function play(i) {
    if (!state.list[i]) return;
    state.index = i;
    var v = state.list[i];
    if (state.screen !== 'player') { history.pushState({ s: 'player' }, ''); show('player', $('btn-toggle')); }
    $('v-title').textContent = v.title;
    $('v-sub').textContent = v.channel + ' · ' + fmtViews(v.views) + ' · ' + fmtAgo(v.publishedAt);
    playerBox.classList.toggle('short', !!v.isShort);
    if (state.ready) { try { state.player.setSize(v.isShort ? 338 : 600, v.isShort ? 600 : 338); } catch (e) {} state.player.loadVideoById(v.id); }
    osd();
  }
  function step(d) { var n = state.index + d; if (n >= 0 && n < state.list.length) play(n); }
  var osdTimer = null;
  function osd(text) {
    if (text) $('v-hint').textContent = text;
    $('osd').classList.add('show');
    clearTimeout(osdTimer); osdTimer = setTimeout(function () { $('osd').classList.remove('show'); $('v-hint').textContent = '◂ Vorher · Pinch: Pause · Weiter ▸'; }, 3000);
  }
  $('btn-toggle').addEventListener('click', function () {
    if (!state.player) return;
    if (state.playing) { state.player.pauseVideo(); osd('Pausiert – Pinch zum Weiterspielen'); }
    else { state.player.playVideo(); osd(); }
  });
  document.addEventListener('keydown', function (e) {
    if (state.screen !== 'player') return;
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); step(k === 'ArrowRight' ? 1 : -1); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); osd(); }
  }, true);

  // ---------- Zurück ----------
  GlassNav.onBack = function () { history.back(); };
  window.addEventListener('popstate', function () {
    if (state.screen === 'player') {
      try { state.player.pauseVideo(); } catch (e) {}
      show('feed', cards()[state.index] || state.lastCard);
    } else { location.href = '../index.html'; }
  });
  history.replaceState({ s: 'feed' }, '');

  // ---------- Start ----------
  if (session()) openFeed('home'); else startLogin();
})();
