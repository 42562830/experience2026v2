// js/page-series-list.js
// Lista de series por colección desde CSV.
// - Prioriza imagen local: images/series/<slug>.(webp|jpg|png)
// - Si no existe, usa fallback desde CSV: columna "Imagen_web"
// - Compatibilidad con `let/const seriesData` en HTML: actualiza también el binding global si existe.
// - Mantiene el diseño existente: rellena `seriesData` y llama a `renderGrid()`.
// - Si hay más series que `maxTiles`, pagina automáticamente (sin cambiar maquetación).

(function () {
  function pickSerieDesc(row) {
    return (
      row["Desc._Serie_promo"] ||
      row["Desc._Familia_web"] ||
      row["Desc._Familia"] ||
      row["Efecto_web"] ||
      ""
    ).trim();
  }

  function slugifySerieName(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_")
      .replace(/[^a-z0-9_]/g, "");
  }

  async function firstExisting(paths) {
    for (const p of paths) {
      try {
        const r = await fetch(p, { method: "HEAD", cache: "no-store" });
        if (r.ok) return p;
      } catch (e) {}
    }
    return "";
  }

  async function resolveSerieImage(serieName, fallbackUrl) {
    const slug = slugifySerieName(serieName);
    const candidates = [
      `images/series/${slug}.webp`,
      `images/series/${slug}.jpg`,
      `images/series/${slug}.png`,
    ];

    const local = await firstExisting(candidates);
    return local || String(fallbackUrl || "").trim();
  }

  function setEmptyState() {
    const container = document.getElementById("gridContainer");
    if (container) {
      container.innerHTML = `
        <div style="color:#fff; opacity:.75; font-size:18px; padding:30px;">
          No hay series publicadas en esta colección todavía.
        </div>
      `;
    }
  }

  function assignSeriesData(next) {
    // 1) Propiedad global (window/globalThis)
    globalThis.seriesData = next;

    // 2) Si en el HTML existe un binding global `seriesData` (por ejemplo `let seriesData = []`),
    //    intentamos actualizarlo también para que `renderGrid()` lo vea.
    //    (Si no existe, este try/catch no hace nada)
    try {
      // eslint-disable-next-line no-undef
      seriesData = next;
    } catch (_) {}
  }

  function paginateAndRender(allSeries, maxTiles, pageIntervalMs) {
    if (globalThis.__cx_seriesPager) {
      clearInterval(globalThis.__cx_seriesPager);
      globalThis.__cx_seriesPager = null;
    }

    let pageIndex = 0;
    const perPage = Math.max(1, Number(maxTiles) || 4);
    const totalPages = Math.max(1, Math.ceil(allSeries.length / perPage));

    function renderPage() {
      const start = pageIndex * perPage;
      const end = start + perPage;

      assignSeriesData(allSeries.slice(start, end));

      if (typeof globalThis.renderGrid === "function") {
        globalThis.renderGrid();
      } else {
        console.error("renderGrid() no existe todavía. Llama a initSeriesListFromCSV() después de definir renderGrid.");
      }

      pageIndex = (pageIndex + 1) % totalPages;
    }

    renderPage();

    if (totalPages > 1) {
      const ms = Number(pageIntervalMs) || 9000;
      globalThis.__cx_seriesPager = setInterval(renderPage, ms);
    }
  }

  // API pública: se llama desde cada series_<coleccion>.html
  globalThis.initSeriesListFromCSV = async function initSeriesListFromCSV({
    collectionKey,
    csvPath = "data/catalogo.csv",
    maxTiles = 4,
    pageIntervalMs = 9000,
  }) {
    if (!globalThis.CXData || typeof globalThis.CXData.loadCatalogo !== "function") {
      console.error("CXData no está disponible. Asegúrate de cargar js/data.js antes que este archivo.");
      return;
    }

    const rows = await globalThis.CXData.loadCatalogo(csvPath);
    const target = globalThis.CXData.normalizeKey(collectionKey);

    const filtered = rows.filter((r) => globalThis.CXData.normalizeKey(r["Coleccion_web"]) === target);

    const bySerie = new Map();
    for (const r of filtered) {
      const serie = String(r["Serie_web"] || "").trim();
      if (!serie) continue;
      if (!bySerie.has(serie)) bySerie.set(serie, r);
    }

    const allSeries = [];
    for (const [serie, r] of bySerie.entries()) {
      const img = await resolveSerieImage(serie, r["Imagen_web"]); // ✅ fallback CSV
      allSeries.push({
        id: serie,
        name: serie,
        desc: pickSerieDesc(r),
        img,
      });
    }

    if (!allSeries.length) {
      setEmptyState();
      return;
    }

    paginateAndRender(allSeries, maxTiles, pageIntervalMs);
  };
})();
