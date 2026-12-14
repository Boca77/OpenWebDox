// Theme and language before first paint (a classic script, not a module, so it runs before the
// page is drawn and needs no inline code under a strict CSP).
//
// Theme: ?theme=dark|light, else eFakta's own choice when on its origin (localStorage.darkMode
// '1' / '0'). Language: ?lang=mk|en, Macedonian by default.
(function () {
  var params = new URLSearchParams(location.search);
  var theme = params.get("theme");
  if (theme !== "dark" && theme !== "light") {
    try {
      theme = localStorage.getItem("darkMode") === "1" ? "dark" : "light";
    } catch (e) {
      theme = "light";
    }
  }
  var root = document.documentElement;
  if (theme === "dark") root.setAttribute("data-theme", "dark");
  root.lang = params.get("lang") === "en" ? "en" : "mk";
})();
