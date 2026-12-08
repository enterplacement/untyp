// TikTok für die Brille: ein Video nach dem anderen, wie auf dem Handy.
// Runter = nächstes, Hoch = vorheriges, Pinch = Pause/weiter (erster Pinch: Ton an),
// Rechts = Ton an/aus, Links = von vorn, Zurück = Startmenü.
// Abgespielt wird über TikToks offiziellen Einbettungs-Player; die App kennt nur Video-Nummern.
(function () {
  var CFG = window.UNTYP_CFG;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'untyp_yt_session', SEEN = 'untyp_tt_seen', ORIGIN = 'https://www.tiktok.com';
  var st = { items: [], pos: -1, cur: null, slots: [], sound: false, paused: false, fails: 0,
             lastAsk: 0, loading: false, watchdog: null, preTimer: null, dead: false };

  // Wie viele Videos im Voraus bereitstehen. Wurde die App beim letzten Mal hart beendet (z. B. zu wenig
  // Speicher auf der Brille), läuft sie dieses Mal sparsamer: nur ein Video im Voraus, kein vorheriges.
  var RUN = 'untyp_tt_run', hard = false;
  try { hard = localStorage.getItem(RUN) === '1'; localStorage.setItem(RUN, '1'); } catch (e) {}
  function cleanExit() { try { localStorage.removeItem(RUN); } catch (e) {} }
  window.addEventListener('pagehide', cleanExit);
  var AHEAD = hard ? 1 : (CFG.ahead || 2), PREV = hard ? 0 : (CFG.keepPrev ? 1 : 0);
  var TEST = (location.search.match(/[?&]ids=([\d,]+)/) || [])[1];

  function session() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function api(fn, body) {
    return fetch(CFG.base + '/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }
  function toast(t) {
    var el = $('toast'); el.textContent = t; el.style.display = 'block';
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.style.display = 'none'; }, 1500);
  }
  function msg(t) { var el = $('msg'); if (t) { el.textContent = t; el.style.display = 'grid'; } else el.style.display = 'none'; }

  // ---------- schon gesehene Videos merken (nur auf der Brille) ----------
  var seen = [];
  try { seen = JSON.parse(localStorage.getItem(SEEN) || '[]'); if (!Array.isArray(seen)) seen = []; } catch (e) { seen = []; }
  function markSeen(id) {
    if (seen.indexOf(id) >= 0) return;
    seen.push(id); if (seen.length > 800) seen = seen.slice(-800);
    try { localStorage.setItem(SEEN, JSON.stringify(seen)); } catch (e) {}
  }

  // ---------- Videoliste ----------
  // Der Mac liest die echte „Für dich“-Seite aus Chrome, sobald die Brille danach fragt.
  function askMac() {
    if (st.test) return;
    st.lastAsk = Date.now(); st.asks = (st.asks || 0) + 1;
    api('mirror-cmd', { session_key: session(), type: 'focus', payload: 'tt_refresh' }).catch(function () {});
    setTimeout(function () { loadFeed(); }, 14000);
    setTimeout(function () { loadFeed(); }, 28000);
    setTimeout(function () { loadFeed(); }, 40000);
  }
  function loadFeed(first) {
    if (st.test || st.loading || (!first && Date.now() - (st.lastFeed || 0) < 2500)) return;
    st.loading = true; st.lastFeed = Date.now();
    api('tt-feed', { session_key: session() }).then(function (d) {
      st.loading = false;
      if (d._status === 401 || d.error === 'no_session') { st.dead = true; msg('Bitte zuerst die YouTube-App öffnen und einmal anmelden – TikTok nutzt dieselbe Anmeldung.'); return; }
      if (!d.items) { if (!st.items.length) msg('TikTok-Liste gerade nicht erreichbar.'); return; }
      merge(d.items, first);
      if (st.pos < 0 && st.items.length) go(0);
      else if (!st.items.length) msg('Noch keine Videos. Läuft der Brillen-Spiegel am Mac?');
    }).catch(function () { st.loading = false; if (!st.items.length) msg('Keine Verbindung.'); });
  }
  var CACHE = 'untyp_tt_cache';
  function saveCache() {
    try { localStorage.setItem(CACHE, JSON.stringify(st.items.slice(st.pos + 1, st.pos + 41).map(function (v) { return { id: String(v.id), src: v.src, author: v.author || '' }; }))); } catch (e) {}
  }
  function startFromCache() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem(CACHE) || '[]'); } catch (e) {}
    list = (Array.isArray(list) ? list : []).filter(function (v) { return v && /^\d{15,22}$/.test(String(v.id)) && seen.indexOf(String(v.id)) < 0; });
    if (!list.length) return false;
    st.items = list.slice(0, 20); go(0); return true;
  }
  function merge(list, first) {
    var have = {}; st.items.forEach(function (v) { have[v.id] = 1; });
    var fresh = list.filter(function (v) { return v && /^\d{15,22}$/.test(String(v.id)) && !have[v.id]; });
    var unseen = fresh.filter(function (v) { return seen.indexOf(String(v.id)) < 0; });
    if (first && !unseen.length && fresh.length) { seen = []; unseen = fresh; }      // alles gesehen -> von vorn
    var real = unseen.filter(function (v) { return v.src === 'real'; });
    var rest = unseen.filter(function (v) { return v.src !== 'real'; });
    if (real.length) st.asks = 0;
    // neue „Für dich“-Videos kommen direkt hinter das laufende Video, Trends ans Ende
    var at = st.pos + 1;
    while (at < st.items.length && st.items[at].src === 'real') at++;
    Array.prototype.splice.apply(st.items, [at, 0].concat(real));
    st.items = st.items.concat(rest);
    paint(); saveCache();
    if (st.waiting && st.pos >= 0 && st.pos + 1 < st.items.length) { st.waiting = false; go(st.pos + 1); }
  }
  function realAhead() {
    var n = 0; for (var i = st.pos + 1; i < st.items.length; i++) if (st.items[i].src === 'real') n++;
    return n;
  }
  // Endlos: Solange die App offen ist, hält der Mac einen Vorrat von rund 30 „Für dich“-Videos bereit.
  var REFILL_BELOW = 30, ASK_GAP = 30000;
  function refill() {      // nach 6 Anfragen ohne neue Videos (Mac aus) erst wieder beim nächsten Wischen fragen
    if (!st.test && !st.dead && !document.hidden && (st.asks || 0) < 6 && realAhead() < REFILL_BELOW && Date.now() - st.lastAsk > ASK_GAP) askMac();
  }
  setInterval(refill, 5000);
  // Ist wirklich nichts Neues da (Mac aus), laufen schon gesehene Videos gemischt weiter – nie ein Ende.
  function recycle() {
    if (!st.waiting || !st.items.length) return;
    var old = st.items.slice(0, st.pos + 1).map(function (v) { return { id: v.id, src: v.src, author: v.author, again: true }; });
    for (var i = old.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = old[i]; old[i] = old[j]; old[j] = t; }
    st.items = st.items.concat(old); st.waiting = false; go(st.pos + 1);
  }

  // ---------- Player ----------
  // Wie bei TikTok: Die nächsten Videos werden verdeckt angespielt und sofort pausiert. Damit sind sie
  // fertig gepuffert und starten beim Wischen ohne Wartezeit. (Gemessen am echten Player: Start nach
  // wenigen Millisekunden statt 1–2 Sekunden. Ein Player mit autoplay=0 startet dagegen gar nicht.)
  function find(id) { id = String(id); for (var i = 0; i < st.slots.length; i++) if (st.slots[i].id === id) return st.slots[i]; return null; }
  function makeSlot(v) {
    var box = document.createElement('div'); box.className = 'slot';
    var f = document.createElement('iframe');
    f.setAttribute('allow', 'autoplay; encrypted-media'); f.setAttribute('tabindex', '-1'); f.setAttribute('scrolling', 'no');
    f.src = ORIGIN + '/player/v1/' + encodeURIComponent(v.id) + '?autoplay=1' +
      '&controls=0&progress_bar=1&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&loop=0' +
      '&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
    box.appendChild(f); $('slots').appendChild(box);
    var slot = { id: String(v.id), box: box, frame: f, ready: false, playing: false, primed: false, rewind: false, born: Date.now() };
    st.slots.push(slot);
    return slot;
  }
  function drop(slot) {
    if (!slot) return;
    var i = st.slots.indexOf(slot); if (i >= 0) st.slots.splice(i, 1);
    try { slot.frame.src = 'about:blank'; } catch (e) {}
    if (slot.box.parentNode) slot.box.parentNode.removeChild(slot.box);
  }
  function send(slot, type, value) {
    if (!slot || !slot.frame.contentWindow) return;
    try { slot.frame.contentWindow.postMessage({ type: type, value: value === undefined ? null : value, 'x-tiktok-player': true }, ORIGIN); } catch (e) {}
  }
  function start(slot) {
    if (slot.rewind) { send(slot, 'seekTo', 0); slot.rewind = false; }
    send(slot, 'play'); send(slot, st.sound ? 'unMute' : 'mute');
  }
  function park(slot) { send(slot, 'pause'); send(slot, 'mute'); send(slot, 'seekTo', 0); }

  // Welche Player dürfen leben: das laufende Video, die nächsten AHEAD und (wenn erlaubt) das vorherige
  function trim() {
    var keep = {};
    for (var k = -PREV; k <= AHEAD; k++) { var v = st.items[st.pos + k]; if (v) keep[String(v.id)] = 1; }
    st.slots.slice().forEach(function (s) { if (!keep[s.id] && s !== st.cur) drop(s); });
  }
  // Vorladen: immer nur eines gleichzeitig, damit das laufende Video die Leitung behält
  function preload() {
    if (st.pos < 0 || document.hidden) return;
    for (var k = 1; k <= AHEAD; k++) {
      var v = st.items[st.pos + k]; if (!v) return;
      var s = find(v.id);
      if (!s) { makeSlot(v); return; }
      if (!s.primed && Date.now() - s.born < 8000) return;
    }
  }
  function preloadSoon(ms) { clearTimeout(st.preTimer); st.preTimer = setTimeout(preload, ms); }

  function go(n) {
    if (n < 0) { toast('Das ist das erste Video'); return; }
    if (n >= st.items.length) {
      if (st.test) { toast('Ende der Testliste'); return; }
      toast('Lade neue Videos …'); st.waiting = true;
      if (Date.now() - st.lastAsk > ASK_GAP) askMac(); else loadFeed();
      clearTimeout(st.recycleT); st.recycleT = setTimeout(recycle, 30000);
      return;
    }
    if (st.cur) markSeen(st.cur.id);
    clearTimeout(st.watchdog); clearTimeout(st.msgT);
    var v = st.items[n], old = st.cur;
    st.pos = n; st.paused = false; st.waiting = false;
    if ((st.asks || 0) >= 6) st.asks = 5;
    if (old) old.watched = Date.now() - (old.t0 || Date.now());
    var existed = find(v.id);
    var s = existed || makeSlot(v);
    st.cur = s; s.playing = false; s.t0 = Date.now(); s.wasPrimed = s.primed; s.wasLoading = !!existed && !s.primed;
    s.watched = 0;
    st.slots.forEach(function (x) { x.box.className = 'slot' + (x === s ? ' cur' : ''); });
    if (old && old !== s) { park(old); old.playing = false; }
    if (old) stats.log.length && (stats.log[stats.log.length - 1].watch = stats.log[stats.log.length - 1].watch || old.watched);
    if (s.ready) start(s);
    if (s.primed) {                                   // vorbereitet: Bild steht sofort, kein „Lädt …“
      msg('');
      st.msgT = setTimeout(function () { if (st.cur === s && !s.playing) msg('Lädt …'); }, 900);
    } else msg('Lädt …');
    paint(); trim();
    st.watchdog = setTimeout(function () { if (st.cur === s && !s.playing) failed(); }, 12000);
    preloadSoon(s.primed ? 150 : 1500);
    saveCache();               // spätestens nach 1,5 s das nächste vorbereiten
    refill();
  }
  function failed() {                // Video lässt sich nicht einbetten oder lädt nicht -> überspringen
    st.fails++;
    var bad = st.cur;
    if (bad) markSeen(bad.id);
    if (st.fails >= 4) { msg('TikTok lädt gerade nicht. Runter wischen = nochmal versuchen.'); st.fails = 0; return; }
    go(st.pos + 1);
    drop(bad);
  }
  // ---------- Messung: Wie lange dauert der Wechsel wirklich? (steht im Protokoll am Mac) ----------
  var stats = window.__tt = { log: [] };
  // Je Wechsel: Wartezeit bis das Video läuft + Zustand (p = fertig vorbereitet, l = lud noch, k = kalt)
  // + wie lange vorher geschaut wurde. Dazu: wie lange das Vorbereiten auf der Brille dauert.
  function measured(slot) {
    var tag = slot.wasPrimed ? 'p' : (slot.wasLoading ? 'l' : 'k');
    stats.log.push({ ms: Date.now() - slot.t0, primed: !!slot.wasPrimed, tag: tag, watch: slot.watched || 0 });
    adapt();
    if (stats.log.length % 10 || st.test) return;
    var last = stats.log.slice(-10), ms = last.map(function (x) { return x.ms; }).sort(function (a, b) { return a - b; });
    var pr = stats.prime.slice(-10).sort(function (a, b) { return a - b; });
    api('mirror-cmd', { session_key: session(), type: 'focus',
      payload: 'drmtest tiktok wechsel median=' + ms[5] + 'ms max=' + ms[9] + 'ms vorrat=' + AHEAD +
        ' vorbereiten=' + (pr.length ? pr[pr.length >> 1] : '-') + 'ms | ' +
        last.map(function (x) { return x.ms + x.tag + '/' + Math.round(x.watch / 1000) + 's'; }).join(' ') }).catch(function () {});
  }
  stats.prime = [];
  // Wer schneller wischt, als die Brille vorbereiten kann, bekommt ein Video mehr auf Vorrat (höchstens 3)
  function adapt() {
    if (hard || st.test) return;
    var w = stats.log.slice(-6).map(function (x) { return x.watch; }).filter(Boolean).sort(function (a, b) { return a - b; });
    var pr = stats.prime.slice(-6).sort(function (a, b) { return a - b; });
    if (w.length < 4 || !pr.length) return;
    var want = w[w.length >> 1] < pr[pr.length >> 1] * 2 ? 3 : (CFG.ahead || 2);
    if (want !== AHEAD) { AHEAD = want; preloadSoon(300); }
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== ORIGIN) return;
    var m = e.data; if (typeof m === 'string') { try { m = JSON.parse(m); } catch (x) { return; } }
    if (!m || m['x-tiktok-player'] !== true) return;
    var slot = null;
    for (var i = 0; i < st.slots.length; i++) if (st.slots[i].frame.contentWindow === e.source) { slot = st.slots[i]; break; }
    if (!slot) return;
    if (m.type === 'onPlayerReady') {
      slot.ready = true;
      if (slot === st.cur && !st.paused) start(slot);
    } else if (m.type === 'onStateChange') {
      if (slot !== st.cur) {                           // verdecktes Video: anspielen lassen, dann parken
        if (m.value === 1) { park(slot); if (!slot.primed) stats.prime.push(Date.now() - slot.born); slot.primed = true; preloadSoon(100); }
        return;
      }
      if (m.value === 1) {
        if (st.paused) { send(slot, 'pause'); return; }
        if (!slot.playing) { slot.playing = true; measured(slot); }
        slot.primed = true; st.fails = 0; msg(''); clearTimeout(st.msgT);
        send(slot, st.sound ? 'unMute' : 'mute');
        preloadSoon(100);
      } else if (m.value === 0) { slot.rewind = true; go(st.pos + 1); }          // zu Ende -> nächstes Video
    } else if (m.type === 'onError') {
      if (slot === st.cur) { failed(); return; }
      // kaputtes Video schon vor dem Hinwischen aussortieren
      var at = -1; for (var j = st.pos + 1; j < st.items.length; j++) if (String(st.items[j].id) === slot.id) { at = j; break; }
      markSeen(slot.id); drop(slot);
      if (at > 0) st.items.splice(at, 1);
      preloadSoon(100);
    }
  });

  // ---------- Anzeige ----------
  function paint() {
    var v = st.items[st.pos];
    $('cnt').textContent = '';
    var tag = $('tag');
    if (v) { tag.style.display = ''; tag.textContent = v.src === 'real' ? 'Für dich' : 'Trend'; tag.className = 'tag' + (v.src === 'real' ? '' : ' trend'); }
    else tag.style.display = 'none';
    $('who').textContent = v && v.author ? '@' + v.author : '';
    $('snd').style.display = st.sound ? 'none' : '';
  }

  // ---------- Bedienung ----------
  function soundOn() { st.sound = true; send(st.cur, 'unMute'); paint(); }
  function pinch() {
    if (st.dead) return;
    if (!st.sound) { soundOn(); toast('Ton an'); return; }
    if (!st.cur) return;
    st.paused = !st.paused; send(st.cur, st.paused ? 'pause' : 'play'); toast(st.paused ? 'Pause' : 'Weiter');
  }
  $('catch').addEventListener('click', pinch);
  setInterval(function () { if (document.activeElement !== $('catch')) $('catch').focus(); }, 400);
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || k === 'Backspace') { e.preventDefault(); back(); return; }
    if (st.dead) return;
    if (k === 'ArrowDown') { e.preventDefault(); if (!e.repeat) go(st.pos + 1); }
    else if (k === 'ArrowUp') { e.preventDefault(); if (!e.repeat) go(st.pos - 1); }
    else if (k === 'ArrowRight') {
      e.preventDefault();
      if (st.sound) { st.sound = false; send(st.cur, 'mute'); toast('Ton aus'); paint(); } else { soundOn(); toast('Ton an'); }
    } else if (k === 'ArrowLeft') { e.preventDefault(); if (st.cur) st.cur.rewind = false; send(st.cur, 'seekTo', 0); send(st.cur, 'play'); st.paused = false; toast('Von vorn'); }
  }, true);
  document.addEventListener('visibilitychange', function () {
    if (!st.cur) return;
    if (document.hidden) { cleanExit(); send(st.cur, 'pause'); }
    else { try { localStorage.setItem(RUN, '1'); } catch (e) {} if (!st.paused) send(st.cur, 'play'); preloadSoon(500); }
  });

  function back() { cleanExit(); st.slots.slice().forEach(drop); st.cur = null; location.href = '../index.html?v=' + Date.now(); }
  history.pushState({ t: 1 }, '');
  window.addEventListener('popstate', function () { back(); });

  $('catch').focus();
  if (TEST) {                         // Testmodus: feste Videoliste, ohne Mac und ohne Anmeldung
    st.test = true; st.asks = 99;
    st.items = TEST.split(',').filter(Boolean).map(function (id) { return { id: id, src: 'real' }; });
    go(0);
  } else if (!session()) { st.dead = true; msg('Bitte zuerst die YouTube-App öffnen und einmal anmelden – TikTok nutzt dieselbe Anmeldung.'); }
  else { startFromCache(); loadFeed(true); askMac(); }
})();
