// The web page's window.shinazabu (the Electron preload's counterpart): the welcome tour with no backend, English only.
// Desktop only: a fine pointer and a window of at least 900×600, else a short notice with the GitHub link.
// ?desktop=1 forces the desktop path — for automated checks only (headless browsers report a coarse pointer).
(function () {
  var GITHUB = "https://github.com/SloeGin/ShinAzabu";
  var q = new URLSearchParams(location.search);
  try { localStorage.setItem("shinazabu.lang", "en"); } catch (e) { /* blocked: i18n falls back to English */ }

  var desktop = q.get("desktop") === "1" ||
    (window.matchMedia("(pointer: fine)").matches && window.innerWidth >= 900 && window.innerHeight >= 600);

  if (!desktop) {
    var css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "notice.css";
    document.head.appendChild(css);
    var box = document.createElement("main"), p = document.createElement("p"), a = document.createElement("a");
    box.className = "web-notice";
    p.textContent = "Shin Azabu's tour runs on a computer.";
    a.href = GITHUB; a.textContent = "Shin Azabu on GitHub";
    box.appendChild(p); box.appendChild(a);
    document.body.appendChild(box);
    return;
  }

  var sceneOverrides = { world: "welcome", web: "1" };
  ["time", "weather", "view"].forEach(function (k) { var v = q.get(k); if (v) sceneOverrides[k] = v; });
  window.shinazabu = {
    sceneOverrides: Object.freeze(sceneOverrides),
    getBackend: function () { return new Promise(function () {}); },   // never: the welcome world needs no backend
    onBackendRestart: function () {},
    pathForFile: function () { return ""; },
    toggleFullscreen: function () {
      if (document.fullscreenElement) return document.exitFullscreen();
      return document.documentElement.requestFullscreen();
    },
    onFullscreen: function (cb) { document.addEventListener("fullscreenchange", function () { cb(!!document.fullscreenElement); }); },
    finishWelcome: function () { location.assign(GITHUB); },
  };
  var s = document.createElement("script");
  s.type = "module"; s.src = "app.js";
  document.body.appendChild(s);
})();
