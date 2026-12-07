// Fragt still, ob dieser Browser kopiergeschützte Videos (Netflix, Prime Video, Paramount+) abspielen kann,
// und meldet das Ergebnis einmal je 10 Minuten an den Mac (steht dort im Protokoll). Umgeht nichts.
(function () {
  try {
    var key = localStorage.getItem('untyp_yt_session'); if (!key) return;
    var last = +localStorage.getItem('untyp_drm_at') || 0; if (Date.now() - last < 600000) return;
    localStorage.setItem('untyp_drm_at', String(Date.now()));
    var C = [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] },
             { initDataTypes: ['webm'], videoCapabilities: [{ contentType: 'video/webm; codecs="vp9"' }] }];
    var ask = function (k) { return navigator.requestMediaKeySystemAccess ? navigator.requestMediaKeySystemAccess(k, C).then(function () { return 1; }, function () { return 0; }) : Promise.resolve(0); };
    Promise.all(['com.widevine.alpha', 'com.microsoft.playready', 'com.apple.fps'].map(ask)).then(function (r) {
      var say = function (t) { return fetch('https://untyp.com/api/public/mirror-cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_key: key, type: 'focus', payload: t }) }).catch(function () {}); };
      say('drmtest widevine=' + r[0] + ' playready=' + r[1] + ' fairplay=' + r[2] + ' eme=' + (navigator.requestMediaKeySystemAccess ? 1 : 0) + ' seite=' + location.pathname.split('/').slice(-2).join('/'));
      say('drmtest ua ' + String(navigator.userAgent).replace(/[^A-Za-z0-9 ./_;()-]/g, '').slice(0, 150));
    });
  } catch (e) {}
})();
