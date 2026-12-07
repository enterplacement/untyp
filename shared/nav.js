// D-Pad-Steuerung für alle untyp-Apps: Pfeiltasten bewegen den Fokus, Enter/Pinch löst aus,
// Escape/Backspace bzw. die System-Zurück-Geste gehen eine Ebene zurück.
(function () {
  function focusables() {
    var scr = document.querySelector('.screen.active') || document;
    return Array.prototype.filter.call(scr.querySelectorAll('[data-f]'), function (el) {
      return !el.disabled && el.offsetParent !== null;
    });
  }
  function move(dir) {
    var list = focusables();
    if (!list.length) return;
    var i = list.indexOf(document.activeElement);
    var n = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + dir));
    list[n].focus();
    list[n].scrollIntoView({ block: 'nearest' });
  }
  window.GlassNav = {
    focusFirst: function (preferred) {
      var list = focusables();
      var el = (preferred && list.indexOf(preferred) >= 0) ? preferred : list[0];
      if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); }
    },
    onBack: null
  };
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); move(1); }
    else if (k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); move(-1); }
    else if (k === 'Escape' || k === 'Backspace' || k === 'GoBack' || k === 'BrowserBack') {
      if (GlassNav.onBack) { e.preventDefault(); GlassNav.onBack(); }
    }
  });
})();
