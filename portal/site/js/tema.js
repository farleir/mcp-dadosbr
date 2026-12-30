// Mesmo comportamento de tema do farleir.com: escuro por padrão, claro se o sistema pedir.
(function () {
  var salvo = null;
  try { salvo = localStorage.getItem("user-theme"); } catch (e) {}
  var tema = salvo === "light" || salvo === "dark" ? salvo
    : (window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.documentElement.dataset.theme = tema;
})();
