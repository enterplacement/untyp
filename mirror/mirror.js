// Claude-Spiegel: zeigt das Claude-Fenster des Macs und schickt Befehle zurück.
// Steuerkreuz: Hoch/Runter = am Mac scrollen (2x gleiche Richtung = läuft von selbst), Links/Rechts = Knopf wählen, Pinch = auslösen, Zurück = Startmenü.
(function () {
  var CFG = window.UNTYP_CFG;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'untyp_yt_session';
  var ZOOMS = [{ name: 'Chat', crop: 0.62, cx: 0.58 }, { name: 'Groß', crop: 0.46, cx: 0.58 }, { name: 'Sehr groß', crop: 0.32, cx: 0.58 }, { name: 'Ganz', crop: 1, cx: 0.5 }];
  var DRAG = !!window.MIRROR_DRAG, STAGE_H = 504;
  var st = { screen: 'pair', since: null, zoom: 0, w: 0, h: 0, timer: null, busy: false, px: 0, py: 0, scale: 1, move: false, active: Date.now(), narrow: false };

  function session() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function api(fn, body) {
    return fetch(CFG.base + '/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }
  function show(name) {
    st.screen = name;
    $('s-pair').classList.toggle('active', name === 'pair');
    $('s-view').classList.toggle('active', name === 'view');
    $('root').classList.toggle('full', name === 'view');
  }
  function toast(t) {
    var el = $('toast'); el.textContent = t; el.style.display = 'block';
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.style.display = 'none'; }, 1500);
  }
  function cmd(type, payload) {
    st.active = Date.now();
    return api('mirror-cmd', { session_key: session(), type: type, payload: payload || null })
      .then(function (d) { if (!d.ok) toast('Nicht gesendet'); }).catch(function () { toast('Keine Verbindung'); });
  }

  // ---------- Kopplung ----------
  function loadPair() {
    if (!session()) {
      $('pair-list').innerHTML = '<div class="empty">Bitte zuerst die YouTube-App öffnen und einmal anmelden – der Spiegel nutzt dieselbe Anmeldung.</div>';
      return;
    }
    api('mirror-pair-list', { session_key: session() }).then(function (d) {
      if (d._status === 401) { $('pair-list').innerHTML = '<div class="empty">Anmeldung abgelaufen – YouTube-App öffnen und neu anmelden.</div>'; return; }
      var box = $('pair-list'), prev = document.activeElement && document.activeElement.dataset.k;
      box.innerHTML = '';
      (d.devices || []).forEach(function (g) { add(box, 'dev', g, '▶', '#3ddc84', g.name, 'Bild ansehen'); });
      (d.pending || []).forEach(function (g) { add(box, 'pen', g, g.pair_code, '#d97757', g.name + ' verbinden', 'Code ' + g.pair_code + ' – Pinch zum Bestätigen'); });
      if (!box.children.length) box.innerHTML = '<div class="empty">Noch kein Mac gefunden.<br><br>Am Mac „Brillen-Spiegel starten“ doppelklicken – dann erscheint er hier.</div>';
      var again = prev && box.querySelector('[data-k="' + prev + '"]');
      (again || box.querySelector('[data-f]') || document.body).focus();
    }).catch(function () { $('pair-list').innerHTML = '<div class="empty">Keine Verbindung.</div>'; });
  }
  function add(box, kind, g, icon, color, title, sub) {
    var b = document.createElement('button');
    b.className = 'item'; b.setAttribute('data-f', ''); b.dataset.k = kind + g.device_id;
    b.innerHTML = '<span class="icon" style="background:' + color + ';font-size:' + (icon.length > 2 ? 15 : 22) + 'px">' + icon + '</span>' +
      '<span class="txt"><span class="t" style="display:block">' + esc(title) + '</span><span class="s" style="display:block">' + esc(sub) + '</span></span>';
    b.addEventListener('click', function () {
      if (kind === 'dev') return openView();
      api('mirror-pair-approve', { session_key: session(), device_id: g.device_id }).then(function () { openView(); });
    });
    box.appendChild(b);
  }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- Bild ----------
  function openView() {
    show('view'); st.since = null;
    $('b-say').focus();
    tick();
  }
  function layout() {
    var img = $('frame'); if (!st.w) return;
    var z = ZOOMS[st.zoom], crop = z.crop;
    var scale = st.scale = 600 / (st.w * crop);
    img.style.width = st.w + 'px'; img.style.height = st.h + 'px';
    // px/py = Verschiebung in Bild-Pixeln (per Pinch-und-Ziehen), auf den Bildrand begrenzt
    var maxX = st.w * (1 - crop), base = st.w * (z.cx - crop / 2);
    var x0 = Math.max(0, Math.min(maxX, base + st.px));
    st.px = x0 - base;
    var maxY = Math.max(0, st.h - STAGE_H / scale);
    st.py = Math.max(0, Math.min(maxY, st.py));
    img.style.transform = 'translate(' + (-x0 * scale) + 'px,' + (st.py * scale) + 'px) scale(' + scale + ')';
  }
  function tick() {
    clearTimeout(st.timer);
    if (st.screen !== 'view') return;
    api('mirror-view', { session_key: session(), since: st.since }).then(function (d) {
      $('dot').classList.toggle('on', !!d.online);
      if (d.none) { $('v-msg').textContent = 'Kein Mac verbunden.'; $('v-msg').style.display = 'grid'; }
      else if (d.jpeg_b64) {
        st.since = d.updated_at; st.w = d.w; st.h = d.h; st.active = Date.now(); run.frame = Date.now();
        // schmales Fenster (Brillen-Modus) -> ganze Breite zeigen; breites Fenster -> Chat-Ausschnitt
        var narrow = d.w < d.h * 0.9;
        if (narrow !== st.narrow) {
          st.narrow = narrow; st.zoom = narrow ? ZOOMS.length - 1 : 0; st.px = 0; st.py = 0;
          $('b-glass').innerHTML = narrow ? 'Mac<br>normal' : 'Brillen-<br>Modus';
        }
        $('frame').src = 'data:image/jpeg;base64,' + d.jpeg_b64;
        $('v-msg').style.display = 'none'; layout();
      } else if (!d.online && !st.w) { $('v-msg').textContent = 'Mac ist offline – Programm am Mac starten.'; }
    }).catch(function () {}).then(function () {
      // schnell nachfragen, solange sich etwas tut; sonst gemächlich
      st.timer = setTimeout(tick, run.dir ? 150 : (Date.now() - st.active < 15000 ? 300 : 900));
    });
  }

  // kurze Rückmeldung für jeden Wischer (damit man sieht, dass er angekommen ist)
  var nudgeN = 0, nudgeT = null, nudgeDir = '';
  function nudge(sym) {
    nudgeN = (sym === nudgeDir && nudgeT) ? nudgeN + 1 : 1; nudgeDir = sym;
    var el = $('nudge'); el.textContent = sym + (nudgeN > 1 ? ' ' + nudgeN : ''); el.style.display = 'block';
    clearTimeout(nudgeT); nudgeT = setTimeout(function () { el.style.display = 'none'; nudgeT = null; }, 1200);
  }
  // ---------- Scrollen ----------
  // 1x wischen = ein Stück (weich). Gleich noch einmal in dieselbe Richtung = Dauer-Scrollen:
  // der Chat läuft von selbst weiter. Nochmal dieselbe Richtung = schneller (3 Stufen).
  // Gegenrichtung (oder links/rechts) = Stopp. Am Mac hört es nach 30 Sekunden von selbst auf.
  var run = { dir: 0, level: 0, t: 0, frame: 0, hold: false, timer: null };
  var lastSw = { dir: 0, t: 0 };
  var RUN_MAX = 30000, DOUBLE = 1500;
  function runShow() {
    var up = run.dir > 0, a = up ? '▲' : '▼', b = up ? '▼' : '▲';
    $('runhint').firstChild.textContent = new Array(run.level + 1).join(a) + ' läuft · ' + b + ' wischen = Stopp';
    $('runhint').style.display = 'block';
  }
  function runStart(dir, hold) {
    run.dir = dir; run.level = 1; run.t = Date.now(); run.frame = 0; run.hold = !!hold;
    cmd('focus', dir > 0 ? 'auto_up' : 'auto_down'); runShow();
    clearTimeout(run.timer); run.timer = setTimeout(function () { runEnd(); }, RUN_MAX);
  }
  function runEnd() {          // nur die Anzeige zurücksetzen (der Mac hat schon angehalten)
    run.dir = 0; run.level = 0; run.hold = false; clearTimeout(run.timer);
    $('runhint').style.display = 'none'; lastSw.t = 0;
  }
  function runStop() { if (!run.dir) return; cmd('focus', 'auto_stop'); runEnd(); nudge('■'); }
  function swipe(dir, repeat) {
    var now = Date.now();
    if (run.dir) {
      if (repeat) return;                                   // Taste wird gehalten: läuft schon
      if (dir !== run.dir) { runStop(); return; }
      if (run.level < 3) { run.level++; run.t = now; cmd('focus', dir > 0 ? 'auto_up' : 'auto_down'); }
      runShow(); return;
    }
    if (repeat) { runStart(dir, true); return; }            // Taste halten = läuft, loslassen = Stopp
    if (lastSw.dir === dir && now - lastSw.t < DOUBLE) { runStart(dir, false); return; }
    lastSw = { dir: dir, t: now };
    cmd(dir > 0 ? 'scroll_up' : 'scroll_down'); nudge(dir > 0 ? '▲' : '▼');
  }
  document.addEventListener('keyup', function (e) {
    if (run.dir && run.hold && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) runStop();
  }, true);
  // steht das Bild 4 Sekunden still, ist der Anfang oder das Ende des Chats erreicht
  setInterval(function () {
    if (run.dir && Date.now() - Math.max(run.t, run.frame) > 4000) { cmd('focus', 'auto_stop'); runEnd(); }
  }, 500);

  // Fokus darf nie verloren gehen – sonst kommen die Wisch-Gesten nicht mehr an
  var lastFocus = 'b-say';
  document.addEventListener('focusin', function (e) { if (e.target && e.target.id && bar.indexOf(e.target.id) >= 0) lastFocus = e.target.id; });
  setInterval(function () {
    if (st.screen !== 'view') return;
    var a = document.activeElement;
    if (!a || bar.indexOf(a.id) < 0) $(bar.indexOf(lastFocus) >= 0 ? lastFocus : bar[0]).focus();
  }, 400);

  // ---------- Bedienung ----------
  var PAGES = [['b-say', 'b-send', 'b-zoom', 'b-move', 'b-more'], ['b-fup', 'b-fdn', 'b-glass', 'b-new', 'b-less']];
  var bar = PAGES[0];
  function setPage(n, focusId) {
    bar = PAGES[n];
    PAGES.forEach(function (p, i) { p.forEach(function (id) { $(id).hidden = i !== n; }); });
    $(focusId || bar[0]).focus();
  }
  $('b-more').addEventListener('click', function () { setPage(1); });
  $('b-less').addEventListener('click', function () { setPage(0, 'b-more'); });
  // Schriftgröße: vergrößert die Darstellung in der Claude-App am Mac (wie Cmd und +)
  // Brillen-Modus: macht das Claude-Fenster am Mac schmal wie ein Handy (und wieder zurück)
  $('b-glass').addEventListener('click', function () {
    if (st.narrow) { cmd('focus', 'glass_off'); toast('Mac-Fenster wieder normal'); }
    else { cmd('focus', 'glass_on'); toast('Brillen-Modus: Fenster wird schmal'); }
    setPage(0);
  });
  $('b-fup').addEventListener('click', function () { cmd('focus', 'font_up'); toast('Schrift größer'); });
  $('b-fdn').addEventListener('click', function () { cmd('focus', 'font_down'); toast('Schrift kleiner'); });
  function setMove(on) {
    st.move = on; $('b-move').classList.toggle('on', on);
    $('b-move').textContent = on ? 'Fertig' : 'Bewegen';
    $('movehint').style.display = on ? 'block' : 'none';
  }
  $('b-move').addEventListener('click', function () { setMove(!st.move); if (st.move) moveIdle(); });
  // Bewegen-Modus schaltet sich nach 8 Sekunden ohne Wischen von selbst aus
  var moveT = null;
  function moveIdle() { clearTimeout(moveT); moveT = setTimeout(function () { if (st.move) setMove(false); }, 8000); }
  $('b-say').addEventListener('change', function () {
    var t = this.value.trim(); this.value = '';
    if (t) { cmd('type_text', t); toast('Eingefügt – „Senden“ zum Abschicken'); $('b-send').focus(); }
  });
  $('b-say').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && this.value.trim()) { e.preventDefault(); this.dispatchEvent(new Event('change')); }
  });
  $('b-send').addEventListener('click', function () { cmd('send'); toast('Gesendet'); });
  $('b-new').addEventListener('click', function () { cmd('new_chat'); toast('Neuer Chat'); setPage(0); });
  $('b-zoom').addEventListener('click', function () { st.zoom = (st.zoom + 1) % ZOOMS.length; st.px = 0; st.py = 0; layout(); toast('Ansicht: ' + ZOOMS[st.zoom].name); });

  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack' || (k === 'Backspace' && document.activeElement.tagName !== 'INPUT')) {
      e.preventDefault(); back(); return;
    }
    if (st.screen === 'view' && st.move && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      // Bewegen-Modus: Wischen links/rechts verschiebt das Bild seitlich.
      // Hoch/Runter scrollt IMMER den Chat am Mac – auch im Bewegen-Modus.
      e.preventDefault();
      var step = 150 / st.scale;
      st.px += (k === 'ArrowLeft' ? -step : step);
      layout(); moveIdle(); return;
    }
    if (st.screen === 'view') {
      var i = bar.indexOf(document.activeElement && document.activeElement.id);
      if (k === 'ArrowUp') { e.preventDefault(); swipe(1, e.repeat); }
      else if (k === 'ArrowDown') { e.preventDefault(); swipe(-1, e.repeat); }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault();
        if (run.dir) { runStop(); return; }
        var n = i < 0 ? 0 : Math.max(0, Math.min(bar.length - 1, i + (k === 'ArrowRight' ? 1 : -1)));
        $(bar[n]).focus();
      }
    } else {
      var list = Array.prototype.slice.call(document.querySelectorAll('#pair-list [data-f]'));
      if (!list.length) return;
      var j = list.indexOf(document.activeElement);
      if (k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); list[Math.min(list.length - 1, j + 1)].focus(); }
      else if (k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); list[Math.max(0, j - 1)].focus(); }
    }
  }, true);

  // ---------- Pinch halten + Hand bewegen = Bild verschieben (nur in der Zoom-Variante) ----------
  if (DRAG) {
    var drag = null;
    document.addEventListener('dragstart', function (e) { e.preventDefault(); }, true);
    document.addEventListener('pointerdown', function (e) {
      if (st.screen !== 'view') return;
      drag = { x: e.clientX, y: e.clientY, px: st.px, py: st.py, moved: false };
    }, true);
    document.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 12) return;
      drag.moved = true;
      st.px = drag.px - dx / st.scale; st.py = drag.py + dy / st.scale;
      layout();
    }, true);
    var end = function (e) {
      if (drag && drag.moved) {  // nach dem Ziehen keinen Klick auf einen Knopf auslösen
        var stop = function (ev) { ev.stopPropagation(); ev.preventDefault(); document.removeEventListener('click', stop, true); };
        document.addEventListener('click', stop, true);
        setTimeout(function () { document.removeEventListener('click', stop, true); }, 300);
      }
      drag = null;
    };
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
  }

  function back() {
    if (run.dir) { runStop(); return; }
    if (st.screen === 'view' && st.move) { setMove(false); return; }
    if (st.screen === 'view' && bar === PAGES[1]) { setPage(0, 'b-more'); return; }
    if (st.screen === 'view') { show('pair'); loadPair(); }
    else location.href = '../index.html?v=' + Date.now();
  }
  history.pushState({ m: 1 }, '');
  window.addEventListener('popstate', function () { history.pushState({ m: 1 }, ''); back(); });

  show('pair'); loadPair();
  setInterval(function () { if (st.screen === 'pair') loadPair(); }, 4000);
})();
