window.GuidePageView = (function () {
  var _activeCategory = "all";
  var _searchQuery = "";

  function init() {
    AlloApp.setSearchHandler(function (q) {
      _searchQuery = String(q || "").trim().toLowerCase();
      applyFilters();
    });

    AlloApiClient.invoke("apiGetCurrentUser", {})
      .then(function (res) {
        var d = res.data || {};
        AlloApp.hydrateTopBar(d.user, { testMode: d.testMode, timezone: d.timezone });
      })
      .catch(function () {});
  }

  function filterCategory(category, btnEl) {
    _activeCategory = category || "all";
    document.querySelectorAll("[data-guide-tab]").forEach(function (el) {
      el.classList.toggle("active", el === btnEl || el.getAttribute("data-guide-tab") === _activeCategory);
    });
    applyFilters();
  }

  function applyFilters() {
    document.querySelectorAll("[data-guide-card]").forEach(function (card) {
      var cats = String(card.getAttribute("data-guide-card") || "").split(/\s+/);
      var catMatch = _activeCategory === "all" || cats.indexOf(_activeCategory) !== -1;
      var txt = (card.innerText || "").toLowerCase();
      var searchMatch = !_searchQuery || txt.indexOf(_searchQuery) !== -1;
      card.classList.toggle("hidden", !(catMatch && searchMatch));
    });
  }

  function openZoom(imgEl, title) {
    if (!imgEl) return;
    var backdrop = document.getElementById("guideLightboxBackdrop");
    var img = document.getElementById("guideLightboxImg");
    var titleEl = document.getElementById("guideLightboxTitle");
    if (!backdrop || !img) return;
    img.src = imgEl.src;
    img.alt = imgEl.alt || title || "UI Preview";
    if (titleEl) titleEl.textContent = title || imgEl.alt || "UI Screenshot";
    backdrop.classList.remove("hidden");
  }

  function closeZoom() {
    var backdrop = document.getElementById("guideLightboxBackdrop");
    if (backdrop) backdrop.classList.add("hidden");
  }

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") closeZoom();
  });

  return {
    init: init,
    filterCategory: filterCategory,
    openZoom: openZoom,
    closeZoom: closeZoom
  };
})();
