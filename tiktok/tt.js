// TikTok für die Brille: ein Video nach dem anderen, wie auf dem Handy.
// Runter = nächstes, Hoch = vorheriges, Pinch = Pause/weiter (erster Pinch: Ton an),
// Rechts = Ton an/aus, Links = von vorn, Zurück = Startmenü.
// Abgespielt wird über TikToks offiziellen Einbettungs-Player; die App kennt nur Video-Nummern.
(function () {
  var CFG = window.UNTYP_CFG;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'untyp_yt_session', SEEN = 'untyp_tt_seen', ORIGIN = 'https://www.tiktok.com';
  var st = { items: [], pos: -1, cur: null, pre: null, sound: false, paused: false, fails: 0,
             lastAsk: 0, loading: false, watchdog: null, preTimer: null, dead: false };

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
    st.lastAsk = Date.now();
    api('mirror-cmd', { session_key: session(), type: 'focus', payload: 'tt_refresh' }).catch(function () {});
    setTimeout(function () { loadFeed(); }, 16000);
    setTimeout(function () { loadFeed(); }, 32000);
  }
  function loadFeed(first) {
    if (st.loading) return; st.loading = true;
    api('tt-feed', { session_key: session() }).then(function (d) {
      st.loading = false;
      if (d._status === 401 || d.error === 'no_session') { st.dead = true; msg('Bitte zuerst die YouTube-App öffnen und einmal anmelden – TikTok nutzt dieselbe Anmeldung.'); return; }
      if (!d.items) { if (!st.items.length) msg('TikTok-Liste gerade nicht erreichbar.'); return; }
      merge(d.items, first);
      if (st.pos < 0 && st.items.length) go(0);
      else if (!st.items.length) msg('Noch keine Videos. Läuft der Brillen-Spiegel am Mac?');
    }).catch(function () { st.loading = false; if (!st.items.length) msg('Keine Verbindung.'); });
  }
  function merge(list, first) {
    var have = {}; st.items.forEach(function (v) { have[v.id] = 1; });
    var fresh = list.filter(function (v) { return v && /^\d{15,22}$/.test(String(v.id)) && !have[v.id]; });
    var unseen = fresh.filter(function (v) { return seen.indexOf(String(v.id)) < 0; });
    if (first && !unseen.length && fresh.length) { seen = []; unseen = fresh; }      // alles gesehen -> von vorn
    var real = unseen.filter(function (v) { return v.src === 'real'; });
    var rest = unseen.filter(function (v) { return v.src !== 'real'; });
    // neue „Für dich“-Videos kommen direkt hinter das laufende Video, Trends ans Ende
    var at = st.pos + 1;
    while (at < st.items.length && st.items[at].src === 'real') at++;
    Array.prototype.splice.apply(st.items, [at, 0].concat(real));
    st.items = st.items.concat(rest);
    paint();
    if (st.waiting && st.pos >= 0 && st.pos + 1 < st.items.length) { st.waiting = false; go(st.pos + 1); }
  }
  function realAhead() {
    var n = 0; for (var i = st.pos + 1; i < st.items.length; i++) if (st.items[i].src === 'real') n++;
    return n;
  }

  // ---------- Player ----------
  function makeSlot(v, autoplay) {
    var box = document.createElement('div'); box.className = 'slot' + (autoplay ? '' : ' pre');
    var f = document.createElement('iframe');
    f.setAttribute('allow', 'autoplay; encrypted-media'); f.setAttribute('tabindex', '-1'); f.setAttribute('scrolling', 'no');
    f.src = ORIGIN + '/player/v1/' + encodeURIComponent(v.id) + '?autoplay=' + (autoplay ? 1 : 0) +
      '&controls=0&progress_bar=1&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&loop=0' +
      '&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
    box.appendChild(f); $('slots').appendChild(box);
    return { id: String(v.id), box: box, frame: f, ready: false, playing: false };
  }
  function drop(slot) { if (!slot) return; try { slot.frame.src = 'about:blank'; } catch (e) {} if (slot.box.parentNode) slot.box.parentNode.removeChild(slot.box); }
  function send(slot, type, value) {
    if (!slot || !slot.frame.contentWindow) return;
    try { slot.frame.contentWindow.postMessage({ type: type, value: value === undefined ? null : value, 'x-tiktok-player': true }, ORIGIN); } catch (e) {}
  }
  function start(slot) { send(slot, 'play'); send(slot, st.sound ? 'unMute' : 'mute'); }

  function go(n) {
    if (n < 0) { toast('Das ist das erste Video'); return; }
    if (n >= st.items.length) {
      toast('Lade neue Videos …'); st.waiting = true;
      if (Date.now() - st.lastAsk > 30000) askMac(); else loadFeed();
      return;
    }
    if (st.cur) markSeen(st.cur.id);
    clearTimeout(st.watchdog); clearTimeout(st.preTimer);
    var v = st.items[n], old = st.cur;
    st.pos = n; st.paused = false; st.waiting = false;
    if (st.pre && st.pre.id === String(v.id)) {           // vorbereiteter Player: sofort zeigen
      st.cur = st.pre; st.pre = null; st.cur.box.classList.remove('pre');
      if (st.cur.ready) start(st.cur);
    } else {
      drop(st.pre); st.pre = null;
      st.cur = makeSlot(v, true);
    }
    drop(old);
    msg(st.cur.playing ? '' : 'Lädt …'); paint();
    var mine = st.cur;
    st.watchdog = setTimeout(function () { if (st.cur === mine && !mine.playing) failed(); }, 12000);
    if (realAhead() < 6 && Date.now() - st.lastAsk > 90000) askMac();
  }
  function failed() {                // Video lässt sich nicht einbetten oder lädt nicht -> überspringen
    st.fails++;
    if (st.cur) markSeen(st.cur.id);
    if (st.fails >= 4) { msg('TikTok lädt gerade nicht. Runter wischen = nochmal versuchen.'); st.fails = 0; return; }
    go(st.pos + 1);
  }
  function prepareNext() {           // nächstes Video unsichtbar vorladen, damit der Wechsel schnell geht
    var v = st.items[st.pos + 1];
    if (!v || (st.pre && st.pre.id === String(v.id))) return;
    drop(st.pre); st.pre = makeSlot(v, false);
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== ORIGIN) return;
    var m = e.data; if (typeof m === 'string') { try { m = JSON.parse(m); } catch (x) { return; } }
    if (!m || m['x-tiktok-player'] !== true) return;
    var slot = st.cur && e.source === st.cur.frame.contentWindow ? st.cur : (st.pre && e.source === st.pre.frame.contentWindow ? st.pre : null);
    if (!slot) return;
    if (m.type === 'onPlayerReady') {
      slot.ready = true;
      if (slot === st.cur && !st.paused) start(slot);
    } else if (m.type === 'onStateChange') {
      if (slot !== st.cur) { if (m.value === 1) send(slot, 'pause'); return; }
      if (m.value === 1) {
        slot.playing = true; st.fails = 0; msg('');
        send(slot, st.sound ? 'unMute' : 'mute');
        clearTimeout(st.preTimer); st.preTimer = setTimeout(prepareNext, 2500);
      } else if (m.value === 0) { go(st.pos + 1); }          // zu Ende -> nächstes Video
    } else if (m.type === 'onError') {
      if (slot === st.cur) failed(); else { drop(st.pre); st.pre = null; }
    }
  });

  // ---------- Anzeige ----------
  function paint() {
    var v = st.items[st.pos];
    $('cnt').textContent = v ? (st.pos + 1) + ' / ' + st.items.length : '';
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
    } else if (k === 'ArrowLeft') { e.preventDefault(); send(st.cur, 'seekTo', 0); send(st.cur, 'play'); st.paused = false; toast('Von vorn'); }
  }, true);
  document.addEventListener('visibilitychange', function () {
    if (!st.cur) return;
    if (document.hidden) send(st.cur, 'pause'); else if (!st.paused) send(st.cur, 'play');
  });

  function back() { drop(st.cur); drop(st.pre); st.cur = st.pre = null; location.href = '../index.html?v=' + Date.now(); }
  history.pushState({ t: 1 }, '');
  window.addEventListener('popstate', function () { back(); });

  $('catch').focus();
  if (!session()) { st.dead = true; msg('Bitte zuerst die YouTube-App öffnen und einmal anmelden – TikTok nutzt dieselbe Anmeldung.'); }
  else { loadFeed(true); askMac(); }
})();
