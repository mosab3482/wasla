// Runs before the first paint so the page never flashes in the wrong language or direction.
(function () {
  var root = document.documentElement;
  var saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("wasla.prefs") || "{}");
  } catch (error) {
    // Storage can be blocked. The default below still applies.
  }
  var lang = saved.lang || ((navigator.language || "").toLowerCase().indexOf("ar") === 0 ? "ar" : "en");
  root.lang = lang;
  root.dir = lang === "ar" ? "rtl" : "ltr";
})();
