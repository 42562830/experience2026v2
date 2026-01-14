// js/page-serie.js
// Cerámica Experience 2026 — serie.html (plantilla única)
//
// Implementa:
// - Selector de modelo (Nombre)
// - Colores por modelo (Imagen_web + etiqueta Color_ok)
// - Formatos ordenados por area (cuadrados primero, luego rectangulares; ambos de mayor a menor)
// - Packing por Nombre+Medida (deduplicado)
// - Lectura opcional de:
//    * data/series_textos.csv  (Coleccion_web, Serie_web, Subtitulo, Descripcion)
//    * data/series_hero.csv    (Serie_web, Tipo, Src, Poster, Autoplay, Loop, Muted)
//    * data/ambientes.csv      (Serie_web, img, orden, [tipo], [texto])
//
// Requisitos:
// - data/catalogo.csv disponible (CSV general; separador ';')
// - serie.html debe tener los IDs: collectionLogo, serieTitle, serieDesc, metaTags, colorList,
//   formatsSummary, modalFormatsTitle, formatsWrapper, finishesBody, techSummary,
//   cinemaOverlay, cinemaStrip, cinemaViewer, backgroundContainer, modalFormats, modalTech
//
// Nota importante:
// - Si tu serie.html tenía un <script> inline anterior, comenta/elimina ese script y deja este como fuente de verdad.

(function () {
  // ---------- Utils ----------
  function $(id) { return document.getElementById(id); }

  function normalizeKey(v) {
    return String(v ?? "")
      .trim()
      .toUpperCase()
      .replace(/[\s\-_]+/g, "");
  }

  function toNumber(v) {
    const s = String(v ?? "").trim();
    if (!s) return NaN;
    // Soporta "1,44" y "1.44"
    const n = parseFloat(s.replace(",", "."));
    return Number.isFinite(n) ? n : NaN;
  }

  function parseMedida(medida) {
    const s = String(medida || "").trim().toLowerCase();
    const m = s.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)/);
    if (!m) return { w: NaN, h: NaN };
    return { w: toNumber(m[1]), h: toNumber(m[2]) };
  }

  function parseCSV(text, delimiter = ";") {
    // Parser robusto (comillas, CRLF, BOM)
    if (!text) return [];
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);

    const rows = [];
    let i = 0, field = "", row = [];
    let inQuotes = false;

    const pushField = () => { row.push(field); field = ""; };
    const pushRow = () => { rows.push(row); row = []; };

    while (i < text.length) {
      const c = text[i];

      if (inQuotes) {
        if (c === '"') {
          const next = text[i + 1];
          if (next === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += c; i++; continue;
      }

      if (c === '"') { inQuotes = true; i++; continue; }

      if (c === delimiter) { pushField(); i++; continue; }

      if (c === "\n" || c === "\r") {
        pushField();
        pushRow();
        if (c === "\r" && text[i + 1] === "\n") i += 2; else i++;
        continue;
      }

      field += c; i++;
    }

    pushField();
    if (row.length > 1 || row[0] !== "") pushRow();

    const headersRaw = rows.shift() || [];
    const headers = [];
    const seen = new Map();

    // Desambiguar cabeceras repetidas o vacías, sin tocar el CSV
    for (const h0 of headersRaw) {
      const h = String(h0 ?? "").trim();
      const key = h || "__EMPTY__";
      const c = (seen.get(key) || 0) + 1;
      seen.set(key, c);
      headers.push(c === 1 ? key : `${key}__${c}`);
    }

    return rows.map(r => {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = r[idx] ?? ""; });
      return obj;
    });
  }

  async function fetchCSVOptional(path) {
    try {
      const res = await fetch(path, { cache: "no-store" });
      if (!res.ok) return [];
      const txt = await res.text();
      return parseCSV(txt, ";");
    } catch (e) {
      return [];
    }
  }

  function uniq(arr) {
    return Array.from(new Set(arr.filter(v => String(v || "").trim() !== "")));
  }

  function pickFirstNonEmpty(row, keys) {
    for (const k of keys) {
      const v = String(row?.[k] ?? "").trim();
      if (v) return v;
    }
    return "";
  }

  function byNumericFieldDesc(fieldName) {
    return (a, b) => {
      const av = toNumber(a[fieldName]);
      const bv = toNumber(b[fieldName]);
      if (Number.isFinite(av) && Number.isFinite(bv)) return bv - av;
      if (Number.isFinite(av)) return -1;
      if (Number.isFinite(bv)) return 1;
      return 0;
    };
  }

  function safeText(el, text) {
    if (el) el.textContent = text ?? "";
  }

  // ---------- URL params ----------
  const params = new URLSearchParams(window.location.search);
  const serieParamRaw = params.get("serie") || "";
  const coleccionParamRaw = params.get("coleccion") || "";

  const serieParam = String(serieParamRaw).trim();
  const coleccionParam = String(coleccionParamRaw).trim();

  // ---------- DOM handles ----------
  const bgContainer = $("backgroundContainer");
  const logoEl = $("collectionLogo");
  const titleEl = $("serieTitle");
  const descEl = $("serieDesc");
  const tagsEl = $("metaTags");
  const colorList = $("colorList");

  const formatsSummary = $("formatsSummary");
  const formatsWrapper = $("formatsWrapper");
  const formatsTitle = $("modalFormatsTitle");
  const finishesBody = $("finishesBody");
  const techSummary = $("techSummary");

  const modalFormats = $("modalFormats");
  const modalTech = $("modalTech");

  const cinemaOverlay = $("cinemaOverlay");
  const cinemaStrip = $("cinemaStrip");
  const cinemaViewer = $("cinemaViewer");

  // ---------- Global UI helpers (usados por onclick en HTML) ----------
  const collectionToPage = {
    TECH: "series_tech.html",
    POLISHED: "series_polished.html",
    SOLID: "series_solid.html",
    WOODS: "series_woods.html",
    WHITEBODY: "series_white_body.html",
    PORCELAINGLASS: "series_porcelainglass.html",
  };

  function getBackUrl() {
    const key = normalizeKey(coleccionParam);
    return collectionToPage[key] || "colecciones.html";
  }

  globalThis.goBack = function goBack() {
    document.body.style.transform = "scale(1.03)";
    document.body.style.opacity = "0";
    document.body.style.transition = "transform 0.6s ease, opacity 0.5s ease";
    setTimeout(() => { window.location.href = getBackUrl(); }, 450);
  };

  globalThis.toggleUI = function toggleUI() {
    document.body.classList.toggle("ui-hidden");
  };

  globalThis.toggleModal = function toggleModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.toggle("open");
  };

  globalThis.openCinemaMode = function openCinemaMode() {
    if (!cinemaOverlay) return;
    cinemaOverlay.classList.add("open");
  };

  globalThis.closeCinemaMode = function closeCinemaMode() {
    if (!cinemaOverlay) return;
    cinemaOverlay.classList.remove("open");
    if (cinemaViewer) cinemaViewer.innerHTML = "";
  };

  // ---------- Rendering: background slides ----------
  function pushBackgroundSlide(url) {
    if (!bgContainer || !url) return;
    const slide = document.createElement("div");
    slide.className = "slide";
    slide.style.backgroundImage = `url('${url}')`;
    bgContainer.appendChild(slide);

    // Trigger transition
    // eslint-disable-next-line no-unused-expressions
    slide.offsetWidth;
    slide.classList.add("active");

    // Cleanup old slides
    setTimeout(() => {
      while (bgContainer.children.length > 2) bgContainer.removeChild(bgContainer.firstChild);
      if (bgContainer.children.length > 1) bgContainer.removeChild(bgContainer.firstChild);
    }, 900);
  }

  // ---------- Rendering: tags ----------
  function renderTags(modelRows) {
    if (!tagsEl) return;
    tagsEl.innerHTML = "";

    const cols = ["Acabado_pieza_web", "Efecto_web", "Tipo_de_uso", "Variacion_cromatica"];
    const values = [];
    cols.forEach(c => {
      const u = uniq(modelRows.map(r => String(r[c] || "").trim()));
      // si hay varios, los ponemos todos (máx 2 por columna para no saturar)
      u.slice(0, 2).forEach(v => values.push(v));
    });

    if (!values.length) return;

    values.forEach(v => {
      const s = document.createElement("span");
      s.className = "tag";
      s.textContent = v;
      tagsEl.appendChild(s);
    });
  }

  // ---------- Model selector ----------
  let modelSelectorEl = null;
  let currentModel = "";

  function ensureModelSelector(containerAfterEl) {
    if (modelSelectorEl) return modelSelectorEl;

    modelSelectorEl = document.createElement("div");
    modelSelectorEl.id = "modelSelector";
    modelSelectorEl.className = "meta-tags"; // reutiliza layout de tags
    modelSelectorEl.style.marginTop = "10px";
    modelSelectorEl.style.marginBottom = "10px";

    // Inserta justo antes de metaTags, para que quede en la columna de info
    const parent = containerAfterEl?.parentElement;
    if (parent && containerAfterEl) {
      parent.insertBefore(modelSelectorEl, containerAfterEl);
    } else if (tagsEl?.parentElement) {
      tagsEl.parentElement.insertBefore(modelSelectorEl, tagsEl);
    }
    return modelSelectorEl;
  }

  function setActiveModelChip() {
    if (!modelSelectorEl) return;
    Array.from(modelSelectorEl.children).forEach(ch => {
      const active = (ch.dataset.model || "") === currentModel;
      ch.style.background = active ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.10)";
      ch.style.border = active ? "1px solid rgba(212,175,55,0.65)" : "1px solid rgba(255,255,255,0.15)";
      ch.style.cursor = "pointer";
    });
  }

  function renderModelSelector(models, onSelect) {
    const sel = ensureModelSelector(tagsEl);
    sel.innerHTML = "";

    if (models.length <= 1) {
      // Si solo hay 1 modelo, no mostramos selector
      sel.style.display = "none";
      currentModel = models[0] || "";
      return;
    }

    sel.style.display = "flex";

    models.forEach(m => {
      const chip = document.createElement("span");
      chip.className = "tag";
      chip.dataset.model = m;
      chip.textContent = m;
      chip.addEventListener("click", () => onSelect(m));
      sel.appendChild(chip);
    });

    setActiveModelChip();
  }

  // ---------- Colors ----------
  function renderColorsForModel(modelRows) {
    if (!colorList) return;

    // Agrupar por color (Color_ok) dentro del modelo
    const byColor = new Map();
    for (const r of modelRows) {
      const colorName = String(r["Color_ok"] || r["Color"] || "").trim() || "—";
      // nos quedamos con la fila "mejor" para representar ese color:
      // si hay varias, preferimos la de mayor area (suele ser mejor preview)
      const prev = byColor.get(colorName);
      if (!prev) {
        byColor.set(colorName, r);
      } else {
        const a1 = toNumber(prev["area"]);
        const a2 = toNumber(r["area"]);
        if (Number.isFinite(a2) && (!Number.isFinite(a1) || a2 > a1)) byColor.set(colorName, r);
      }
    }

    // Construir array de colores con Imagen_web
    const colorsArr = Array.from(byColor.entries()).map(([name, r]) => ({
      name,
      texture: String(r["Imagen_web"] || "").trim(),
    })).filter(c => c.texture);

    // Render
    colorList.innerHTML = "";
    colorsArr.forEach((color, index) => {
      const btn = document.createElement("div");
      btn.className = "color-btn";
      btn.dataset.index = String(index);
      btn.innerHTML = `<img src="${color.texture}" alt="${color.name}"><span>${color.name}</span>`;
      btn.addEventListener("click", () => changeTexture(colorsArr, index));
      colorList.appendChild(btn);
    });

    // Selección por defecto
    if (colorsArr.length) {
      changeTexture(colorsArr, 0);
    } else {
      // Sin texturas: no tocamos el fondo
    }

    // Drag/scroll táctil (como en tu lista de colores)
    let isDown = false;
    let startX = 0;
    let scrollLeft = 0;
    let isDragging = false;

    const onDown = (clientX) => {
      isDown = true;
      isDragging = false;
      startX = clientX - colorList.offsetLeft;
      scrollLeft = colorList.scrollLeft;
    };
    const onMove = (clientX) => {
      if (!isDown) return;
      isDragging = true;
      const x = clientX - colorList.offsetLeft;
      const walk = (x - startX) * 1.3;
      colorList.scrollLeft = scrollLeft - walk;
    };
    const onUp = () => { isDown = false; };

    colorList.onmousedown = (e) => { onDown(e.pageX); };
    colorList.onmousemove = (e) => { e.preventDefault(); onMove(e.pageX); };
    colorList.onmouseup = onUp;
    colorList.onmouseleave = onUp;

    // Touch
    colorList.ontouchstart = (e) => { onDown(e.touches[0].pageX); };
    colorList.ontouchmove = (e) => { onMove(e.touches[0].pageX); };
    colorList.ontouchend = onUp;

    // Evitar click accidental tras drag
    colorList.addEventListener("click", (e) => {
      if (!isDragging) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  function changeTexture(colorsArr, idx) {
    const chosen = colorsArr[idx];
    if (!chosen) return;

    // Active state
    document.querySelectorAll(".color-btn").forEach(b => b.classList.remove("active"));
    const btn = colorList?.querySelector(`.color-btn[data-index="${idx}"]`);
    if (btn) btn.classList.add("active");

    pushBackgroundSlide(chosen.texture);
  }

  // ---------- Formatos ----------
  function buildFormats(modelRows) {
    // Dedupe por Medida (si no existe, por Ancho+Alto)
    const map = new Map();

    for (const r of modelRows) {
      const medida = String(r["Medida"] || "").trim();
      const w = toNumber(r["Ancho"]);
      const h = toNumber(r["Alto"]);
      const parsed = (!Number.isFinite(w) || !Number.isFinite(h)) ? parseMedida(medida) : { w, h };
      const W = Number.isFinite(w) ? w : parsed.w;
      const H = Number.isFinite(h) ? h : parsed.h;

      const key = medida || (Number.isFinite(W) && Number.isFinite(H) ? `${W}x${H}` : "");
      if (!key) continue;

      const area = toNumber(r["area"]);
      const entry = map.get(key);
      if (!entry) {
        map.set(key, { label: key, w: W, h: H, area: Number.isFinite(area) ? area : (W * H) });
      } else {
        // si por algún motivo cambia el área, nos quedamos con el mayor
        if (Number.isFinite(area) && (!Number.isFinite(entry.area) || area > entry.area)) entry.area = area;
      }
    }

    let formats = Array.from(map.values());

    // Separar cuadrados / rectangulares
    const squares = [];
    const rects = [];

    formats.forEach(f => {
      const isSquare = Number.isFinite(f.w) && Number.isFinite(f.h) && Math.abs(f.w - f.h) < 0.001;
      (isSquare ? squares : rects).push(f);
    });

    // Orden: área desc
    squares.sort((a, b) => (b.area || 0) - (a.area || 0));
    rects.sort((a, b) => (b.area || 0) - (a.area || 0));

    return squares.concat(rects);
  }

  function renderFormats(modelRows) {
    const formats = buildFormats(modelRows);

    if (formatsTitle) {
      formatsTitle.textContent = serieParam ? `FORMATOS ${serieParam}` : "FORMATOS";
    }

    if (formatsSummary) {
      formatsSummary.textContent = formats.map(f => f.label).slice(0, 4).join(", ") + (formats.length > 4 ? "…" : "");
    }

    if (!formatsWrapper) return;
    formatsWrapper.innerHTML = "";

    if (!formats.length) {
      formatsWrapper.innerHTML = `<div style="opacity:.7;">No hay formatos disponibles.</div>`;
      return;
    }

    // Escala visual (como tu ejemplo)
    const maxDim = Math.max(...formats.map(f => Math.max(f.w || 0, f.h || 0, 0)), 120);
    const maxPx = 180;
    const scale = maxPx / (maxDim || 120);

    formats.forEach(f => {
      const item = document.createElement("div");
      item.className = "format-item";

      const shape = document.createElement("div");
      shape.className = "shape";
      const wPx = Number.isFinite(f.w) ? Math.max(60, Math.round(f.w * scale)) : 120;
      const hPx = Number.isFinite(f.h) ? Math.max(60, Math.round(f.h * scale)) : 120;
      shape.style.width = `${wPx}px`;
      shape.style.height = `${hPx}px`;
      shape.textContent = f.label;

      item.appendChild(shape);
      formatsWrapper.appendChild(item);
    });
  }

  // ---------- Técnicos / acabados ----------
  function renderFinishes(modelRows) {
    if (!finishesBody) return;
    finishesBody.innerHTML = "";

    const finishes = uniq(modelRows.map(r => String(r["Acabado_pieza_web"] || "").trim()));
    if (!finishes.length) return;

    finishes.forEach(f => {
      // representante: primera fila que tenga ese acabado
      const r = modelRows.find(x => String(x["Acabado_pieza_web"] || "").trim() === f) || modelRows[0];

      const din = String(r?.["Deslizamiento_DIN_51130"] || "").trim() || "—";
      const cte = String(r?.["UNE_41901:2017_EX"] || "").trim()
               || String(r?.["PTV_(WET)"] || "").trim()
               || String(r?.["DIN_51097"] || "").trim()
               || "—";

      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${f}</td><td>${din || "—"}</td><td>${cte || "—"}</td>`;
      finishesBody.appendChild(tr);
    });

    if (techSummary) {
      // Resumen corto: acabados + din/cte si hay valores
      const first = modelRows[0] || {};
      const din = String(first["Deslizamiento_DIN_51130"] || "").trim();
      const cte = String(first["UNE_41901:2017_EX"] || "").trim();
      const parts = [];
      if (finishes.length) parts.push(`${finishes.length} acabados`);
      if (din) parts.push(`DIN ${din}`);
      if (cte) parts.push(`CTE ${cte}`);
      techSummary.textContent = parts.join(" · ") || "—";
    }
  }

  // ---------- Packing ----------
  function renderPacking(modelRows) {
    const packingList = document.querySelector(".packing-list");
    if (!packingList) return;

    // Mantener el H3, reemplazar el resto
    const h3 = packingList.querySelector("h3");
    packingList.innerHTML = "";
    if (h3) packingList.appendChild(h3);

    if (h3) h3.textContent = "PACKING";

    const map = new Map();
    for (const r of modelRows) {
      const nombre = String(r["Nombre"] || "").trim();
      const medida = String(r["Medida"] || "").trim();
      const key = `${nombre}__${medida}`;
      if (!nombre || !medida) continue;
      if (!map.has(key)) map.set(key, r);
    }

    const entries = Array.from(map.values());

    // Orden por área desc
    entries.sort(byNumericFieldDesc("area"));

    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "packing-row";
      empty.innerHTML = `<span>—</span><span>—</span><span>—</span>`;
      packingList.appendChild(empty);
      return;
    }

    entries.forEach(r => {
      const medida = String(r["Medida"] || "").trim() || "—";
      const pz = String(r["Pz/Caja"] || "").trim() || "—";
      const m2 = String(r["M2/Caja"] || "").trim() || "—";

      const row = document.createElement("div");
      row.className = "packing-row";
      row.innerHTML = `<span>${medida}</span><span>${pz}</span><span>${m2}</span>`;
      packingList.appendChild(row);
    });
  }

  // ---------- Cinema / Ambientes / Hero ----------
  let heroEntry = null;
  let ambienceEntries = [];

  function renderCinemaStrip() {
    if (!cinemaStrip) return;
    cinemaStrip.innerHTML = "";

    const items = [];

    if (heroEntry) items.push({ kind: heroEntry.Tipo === "video" ? "video" : "image", src: heroEntry.Src, poster: heroEntry.Poster });
    ambienceEntries.forEach(a => items.push({ kind: "image", src: a.img, poster: a.img, texto: a.texto || "", tipo: a.tipo || "" }));

    if (!items.length) {
      cinemaStrip.innerHTML = `<div style="opacity:.7; padding:10px;">No hay ambientes disponibles.</div>`;
      return;
    }

    items.forEach((it, i) => {
      const thumb = document.createElement("div");
      thumb.className = "cinema-thumb";
      thumb.style.backgroundImage = `url('${it.poster || it.src}')`;
      thumb.title = it.kind === "video" ? "Vídeo" : "";
      thumb.addEventListener("click", () => renderCinemaViewer(it));
      cinemaStrip.appendChild(thumb);

      if (i === 0) renderCinemaViewer(it);
    });
  }

  function renderCinemaViewer(item) {
    if (!cinemaViewer) return;
    cinemaViewer.innerHTML = "";

    if (item.kind === "video") {
      const v = document.createElement("video");
      v.src = item.src;
      v.controls = true;
      v.autoplay = String(heroEntry?.Autoplay || "1") === "1";
      v.loop = String(heroEntry?.Loop || "1") === "1";
      v.muted = String(heroEntry?.Muted || "1") === "1";
      v.style.width = "100%";
      v.style.height = "100%";
      v.style.objectFit = "contain";
      cinemaViewer.appendChild(v);
    } else {
      const img = document.createElement("img");
      img.src = item.src;
      img.alt = "";
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "contain";
      cinemaViewer.appendChild(img);
    }
  }

  // ---------- Main ----------
  async function loadCatalogRows() {
    // Si existe CXData (de js/data.js), reutilizamos cache y parser
    if (globalThis.CXData && typeof globalThis.CXData.loadCatalogo === "function") {
      return await globalThis.CXData.loadCatalogo("data/catalogo.csv");
    }
    // Fallback (si no se cargó data.js)
    const res = await fetch("data/catalogo.csv", { cache: "no-store" });
    const txt = await res.text();
    return parseCSV(txt, ";");
  }

  function filterSerie(rows) {
    const serieKey = normalizeKey(serieParam);
    const colKey = normalizeKey(coleccionParam);

    return rows.filter(r => {
      const sOk = normalizeKey(r["Serie_web"]) === serieKey;
      if (!sOk) return false;
      if (!coleccionParam) return true;
      return normalizeKey(r["Coleccion_web"]) === colKey;
    });
  }

  function sortModels(models) {
    const serieKey = normalizeKey(serieParam);
    return models.slice().sort((a, b) => {
      const ak = normalizeKey(a), bk = normalizeKey(b);
      const aScore = (ak === serieKey ? 0 : 1) + (String(a).split(".").length - 1) * 0.1 + String(a).length * 0.001;
      const bScore = (bk === serieKey ? 0 : 1) + (String(b).split(".").length - 1) * 0.1 + String(b).length * 0.001;
      if (aScore !== bScore) return aScore - bScore;
      return a.localeCompare(b);
    });
  }

  async function loadOptionals() {
    // Textos
    const textos = await fetchCSVOptional("data/series_textos.csv");
    const hero = await fetchCSVOptional("data/series_hero.csv");
    const amb = await fetchCSVOptional("data/ambientes.csv");

    // Map textos: match por colección+serie
    const colKey = normalizeKey(coleccionParam);
    const serieKey = normalizeKey(serieParam);

    const t = textos.find(r => normalizeKey(r["Coleccion_web"]) === colKey && normalizeKey(r["Serie_web"]) === serieKey);
    const subtitle = t ? String(t["Subtitulo"] || "").trim() : "";
    const description = t ? String(t["Descripcion"] || "").trim() : "";

    // Hero: match por serie
    const h = hero.find(r => normalizeKey(r["Serie_web"]) === serieKey);
    heroEntry = h
      ? {
          Tipo: String(h["Tipo"] || "").trim().toLowerCase(),
          Src: String(h["Src"] || "").trim(),
          Poster: String(h["Poster"] || "").trim(),
          Autoplay: String(h["Autoplay"] || "").trim(),
          Loop: String(h["Loop"] || "").trim(),
          Muted: String(h["Muted"] || "").trim(),
        }
      : null;

    // Ambientes: match por serie
    ambienceEntries = amb
      .filter(r => normalizeKey(r["Serie_web"]) === serieKey)
      .map(r => ({
        img: String(r["img"] || "").trim(),
        orden: toNumber(r["orden"]),
        tipo: String(r["tipo"] || "").trim(),
        texto: String(r["texto"] || "").trim(),
      }))
      .filter(a => a.img);

    ambienceEntries.sort((a, b) => (a.orden || 0) - (b.orden || 0));

    return { subtitle, description };
  }

  function applyHeaderText({ subtitle, description }, mainRows) {
    // Colección en cabecera
    const coll = coleccionParam || String(mainRows?.[0]?.["Coleccion_web"] || "").trim();
    if (logoEl) logoEl.textContent = coll ? `COLECCIÓN ${coll}` : "COLECCIÓN";

    // Título serie
    safeText(titleEl, serieParam || String(mainRows?.[0]?.["Serie_web"] || "").trim() || "SERIE");

    // Subtítulo: si existe en complementario, usamos; si no, Desc._Familia_web del CSV
    const fallbackSubtitle = String(mainRows?.[0]?.["Desc._Familia_web"] || "").trim();
    // Si en tu diseño quieres subtítulo fijo, aquí se podría fijar.
    // Por ahora, lo dejamos en la descripción (línea 1) si existe.
    // (No hay ID específico de subtítulo en HTML, así que lo incorporamos a la descripción si viene.)

    const mainFallbackDesc = pickFirstNonEmpty(mainRows?.[0], ["Desc._Serie_promo", "Desc._Familia_web", "Efecto_web"]);
    const finalDesc = description || mainFallbackDesc || "";

    // Si hay subtítulo, lo anteponemos en la descripción separándolo con un salto de línea visual mínimo
    if (subtitle || fallbackSubtitle) {
      const st = subtitle || fallbackSubtitle;
      descEl.innerHTML = st ? `<span style="opacity:.85; letter-spacing:1px;">${escapeHtml(st)}</span><br>${escapeHtml(finalDesc)}` : escapeHtml(finalDesc);
    } else {
      safeText(descEl, finalDesc);
    }
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function applyHeroBackgroundFallback(mainRows) {
    // Si hay hero image, úsala de fondo inicial; si no, usa la primera Imagen_web disponible del primer modelo.
    const heroImg = heroEntry && heroEntry.Tipo !== "video" ? heroEntry.Src : (heroEntry?.Poster || "");
    if (heroImg) {
      pushBackgroundSlide(heroImg);
      return;
    }

    const firstImg = String(mainRows?.[0]?.["Imagen_web"] || "").trim();
    if (firstImg) pushBackgroundSlide(firstImg);
  }

  function selectModel(modelName, serieRows) {
    currentModel = modelName;

    // Filtra por modelo
    const modelRows = serieRows.filter(r => String(r["Nombre"] || "").trim() === modelName);

    setActiveModelChip();

    // Render por modelo
    renderTags(modelRows);
    renderColorsForModel(modelRows);
    renderFormats(modelRows);
    renderFinishes(modelRows);
    renderPacking(modelRows);
  }

  async function init() {
    if (!serieParam) {
      safeText(titleEl, "SERIE NO ESPECIFICADA");
      safeText(descEl, "Falta el parámetro ?serie= en la URL.");
      return;
    }

    const allRows = await loadCatalogRows();
    const serieRows = filterSerie(allRows);

    if (!serieRows.length) {
      safeText(titleEl, "SERIE NO ENCONTRADA");
      safeText(descEl, "No hay registros en el CSV para esta serie/colección.");
      return;
    }

    // Optionals
    const opt = await loadOptionals();
    applyHeaderText(opt, serieRows);

    // Fondo inicial
    applyHeroBackgroundFallback(serieRows);

    // Modelos únicos dentro de la serie
    const models = sortModels(uniq(serieRows.map(r => String(r["Nombre"] || "").trim()).filter(Boolean)));

    // Render selector y seleccionar primero
    renderModelSelector(models, (m) => selectModel(m, serieRows));

    const initial = models[0] || "";
    if (initial) selectModel(initial, serieRows);

    // Cinema strip (hero + ambientes)
    renderCinemaStrip();
  }

  // Limpieza UI automática: opcional (si existe el botón MOSTRAR INFORMACIÓN)
  // Mantiene experiencia: tras inactividad se oculta UI; tocar muestra.
  (function setupAutoHideUI() {
    let t = null;
    const hideAfterMs = 12000;

    function reset() {
      if (t) clearTimeout(t);
      document.body.classList.remove("ui-hidden");
      t = setTimeout(() => document.body.classList.add("ui-hidden"), hideAfterMs);
    }

    ["mousemove", "mousedown", "touchstart", "keydown"].forEach(evt =>
      document.addEventListener(evt, reset, { passive: true })
    );
    reset();
  })();

  // Arranque
  init().catch(err => {
    console.error(err);
    safeText(titleEl, "ERROR");
    safeText(descEl, "Revisa consola para más detalles.");
  });
})();
