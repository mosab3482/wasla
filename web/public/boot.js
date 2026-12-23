// Runs before the first paint so the page never flashes in the wrong language direction or theme.
(function () {
  var root = document.documentElement;
  var saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("wasla.prefs") || "{}");
  } catch (error) {
    // Storage can be blocked. The defaults below still apply.
  }
  var lang = saved.lang || ((navigator.language || "").toLowerCase().indexOf("ar") === 0 ? "ar" : "en");
  root.lang = lang;
  root.dir = lang === "ar" ? "rtl" : "ltr";
  var dark = saved.theme ? saved.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "dark" : "light";
})();
