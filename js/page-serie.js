// js/page-serie.js
// Header behavior (kiosco):
// - Si hay hero video (series_hero.csv: Tipo=video y Src), se reproduce al entrar.
// - 1 segundo antes de terminar: funde a la primera textura para evitar loop raro.
// - Luego: slideshow de texturas cada 5s con crossfade suave + zoom.
// - Al completar el ciclo de texturas: vuelve a reproducirse el video hero y repite.
// - Si el usuario toca una miniatura (color): se bloquea (sin rotación) hasta recargar.
// - CSV opcionales: lectura robusta (UTF-8 / Windows-1252 / ISO-8859-1 / IBM850) para acentos.
// - Cinema Mode (VER AMBIENTES): muestra SOLO ambientes.csv (no muestra hero) + muestra tipo/texto.

(function () {
  // ---------- Utils ----------
  function $(id) { return document.getElementById(id); }

  function normalizeKey(v) {
    return String(v ?? "")
      .trim()
      .toUpperCase()
      .replace(/[\s\-_]+/g, "");
  }

  function isHttpUrl(s) {
    return /^https?:\/\//i.test(String(s || "").trim());
  }

  function normalizeAssetPath(p) {
    let s = String(p || "").trim();
    if (!s) return "";
    if (isHttpUrl(s)) return s;

    s = s.replace(/\\/g, "/");
    s = s.replace(/^\.\/+/, "");
    s = s.replace(/^\/+/, "");
    s = s.replace(/^experience2026\//i, "");

    return s;
  }

  function toNumber(v) {
    const s = String(v ?? "").trim();
    if (!s) return NaN;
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

  // ✅ Lectura robusta de CSV para acentos (incluye IBM850, típico de CSV de Excel)
  async function fetchTextWithEncodingFallback(path) {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error(`No se pudo cargar ${path} (HTTP ${res.status})`);

    const buf = await res.arrayBuffer();

    const score = (t) => {
      const s = String(t || "");
      const repl = (s.match(/�/g) || []).length * 20;
      const moj1 = (s.match(/[ÃÂ]/g) || []).length * 4;
      const pm = (s.match(/±/g) || []).length * 6;
      return repl + moj1 + pm;
    };

    const encodings = [
      "utf-8",
      "utf-8-sig",
      "windows-1252",
      "iso-8859-1",
      "ibm850",
      "macintosh",
    ];

    let bestText = "";
    let bestScore = Number.POSITIVE_INFINITY;

    for (const enc of encodings) {
      try {
        const txt = new TextDecoder(enc, { fatal: false }).decode(buf);
        const sc = score(txt);
        if (sc < bestScore) {
          bestScore = sc;
          bestText = txt;
        }
      } catch (_) {}
    }

    if (bestText.charCodeAt(0) === 0xFEFF) bestText = bestText.slice(1);
    return bestText;
  }

  async function fetchCSVOptional(path) {
    try {
      const txt = await fetchTextWithEncodingFallback(path);
      return parseCSV(txt, ";");
    } catch (_) {
      return [];
    }
  }

  function uniq(arr) {
    return Array.from(new Set(arr.filter(v => String(v || "").trim() !== "")));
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

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ---------- URL params ----------
  const params = new URLSearchParams(window.location.search);
  const serieParam = String(params.get("serie") || "").trim();
  const coleccionParam = String(params.get("coleccion") || "").trim();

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

  const cinemaOverlay = $("cinemaOverlay");
  const cinemaStrip = $("cinemaStrip");
  const cinemaViewer = $("cinemaViewer");

  // ---------- Global UI helpers (onclick en HTML) ----------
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

  // Al abrir, reconstruimos la galería de ambientes (para asegurar que salga lo correcto)
  globalThis.openCinemaMode = function openCinemaMode() {
    renderCinemaAmbientes();
    if (!cinemaOverlay) return;
    cinemaOverlay.classList.add("open");
  };

  globalThis.closeCinemaMode = function closeCinemaMode() {
    if (!cinemaOverlay) return;
    cinemaOverlay.classList.remove("open");
  };

  // ---------- HEADER CONTROLLER (video + slideshow + lock) ----------
  const SLIDESHOW_MS = 5000;
  const FADE_MS = 1200;
  const ZOOM_TARGET = 1.12;

  let heroEntry = null;
  let ambienceEntries = [];

  let heroVideoEl = null;
  let heroVideoCrossfaded = false;
  let heroVideoFinished = false;

  let slideshowTimer = null;
  let slideshowLocked = false;
  let slideshowImages = [];
  let slideshowIndex = 0;

  function stopSlideshow() {
    if (slideshowTimer) {
      clearInterval(slideshowTimer);
      slideshowTimer = null;
    }
  }

  function lockSlideshow() {
    slideshowLocked = true;
    stopSlideshow();

    if (heroVideoEl) {
      try { heroVideoEl.pause(); } catch (_) {}
      heroVideoEl.style.opacity = "0";
      heroVideoEl.style.pointerEvents = "none";
    }
  }

  function pushBackgroundSlide(url) {
    url = normalizeAssetPath(url);
    if (!bgContainer || !url) return;

    bgContainer.querySelectorAll(".slide").forEach(old => {
      old.style.transition = `opacity ${FADE_MS}ms ease`;
      old.style.opacity = "0";
    });

    const slide = document.createElement("div");
    slide.className = "slide";
    slide.style.backgroundImage = `url('${url}')`;
    slide.style.opacity = "0";
    slide.style.transform = "scale(1.02)";
    slide.style.transition = `opacity ${FADE_MS}ms ease, transform ${SLIDESHOW_MS}ms ease`;

    bgContainer.appendChild(slide);

    requestAnimationFrame(() => {
      slide.classList.add("active");
      slide.style.opacity = "1";
      slide.style.transform = `scale(${ZOOM_TARGET})`;
    });

    setTimeout(() => {
      const slides = bgContainer.querySelectorAll(".slide");
      if (slides.length > 1) {
        for (let i = 0; i < slides.length - 1; i++) slides[i].remove();
      }
    }, FADE_MS + 60);
  }

  function setSlideshowImages(newImages, { restart = true } = {}) {
    slideshowImages = (newImages || []).map(normalizeAssetPath).filter(Boolean);
    slideshowIndex = 0;

    if (slideshowLocked) return;
    if (!heroVideoFinished && heroVideoEl) return;
    if (restart) startSlideshow();
  }

  function startSlideshow() {
    stopSlideshow();
    if (slideshowLocked) return;
    if (!slideshowImages || slideshowImages.length === 0) return;

    if (slideshowImages.length === 1) {
      pushBackgroundSlide(slideshowImages[0]);
      return;
    }

    pushBackgroundSlide(slideshowImages[0]);
    slideshowIndex = 0;

    slideshowTimer = setInterval(() => {
      if (slideshowLocked) { stopSlideshow(); return; }

      const nextIndex = (slideshowIndex + 1) % slideshowImages.length;

      if (nextIndex === 0 && heroEntry && heroEntry.Tipo === "video" && heroEntry.Src) {
        stopSlideshow();
        const firstImg = slideshowImages[0];

        playHeroVideoOnce({
          src: heroEntry.Src,
          poster: heroEntry.Poster || firstImg,
          firstProductImage: firstImg
        });
        return;
      }

      slideshowIndex = nextIndex;
      pushBackgroundSlide(slideshowImages[slideshowIndex]);
    }, SLIDESHOW_MS);
  }

  function removeHeroVideo() {
    if (!heroVideoEl) return;
    try { heroVideoEl.pause(); } catch (_) {}
    heroVideoEl.remove();
    heroVideoEl = null;
  }

  function playHeroVideoOnce({ src, poster, firstProductImage }) {
    if (!bgContainer || !src) return false;
    if (slideshowLocked) return false;

    removeHeroVideo();
    heroVideoCrossfaded = false;
    heroVideoFinished = false;

    heroVideoEl = document.createElement("video");
    heroVideoEl.src = normalizeAssetPath(src);
    heroVideoEl.poster = normalizeAssetPath(poster || firstProductImage || "");
    heroVideoEl.muted = true;
    heroVideoEl.playsInline = true;
    heroVideoEl.autoplay = true;
    heroVideoEl.loop = false;
    heroVideoEl.preload = "auto";

    heroVideoEl.style.position = "absolute";
    heroVideoEl.style.inset = "0";
    heroVideoEl.style.width = "100%";
    heroVideoEl.style.height = "100%";
    heroVideoEl.style.objectFit = "cover";
    heroVideoEl.style.zIndex = "0";
    heroVideoEl.style.opacity = "1";
    heroVideoEl.style.transition = `opacity ${FADE_MS}ms ease`;
    heroVideoEl.style.pointerEvents = "none";

    bgContainer.prepend(heroVideoEl);

    heroVideoEl.play().catch(() => {});

    heroVideoEl.addEventListener("timeupdate", () => {
      if (heroVideoCrossfaded) return;
      const d = heroVideoEl.duration;
      const t = heroVideoEl.currentTime;
      if (!Number.isFinite(d) || d <= 0) return;

      if ((d - t) <= 1.0) {
        heroVideoCrossfaded = true;

        if (firstProductImage) pushBackgroundSlide(firstProductImage);
        heroVideoEl.style.opacity = "0";
      }
    });

    heroVideoEl.addEventListener("ended", () => {
      heroVideoFinished = true;
      removeHeroVideo();
      if (!slideshowLocked) startSlideshow();
    });

    return true;
  }

  function applyHeroOrFallback(firstProductImage) {
    const fallbackImage = normalizeAssetPath(firstProductImage || "");

    if (heroEntry && heroEntry.Tipo === "video" && heroEntry.Src) {
      const ok = playHeroVideoOnce({
        src: heroEntry.Src,
        poster: heroEntry.Poster || fallbackImage,
        firstProductImage: fallbackImage
      });
      if (ok) return;
    }

    const heroImg = heroEntry
      ? (heroEntry.Src || heroEntry.Poster || fallbackImage)
      : fallbackImage;

    if (heroImg) pushBackgroundSlide(heroImg);

    heroVideoFinished = true;
    if (!slideshowLocked) startSlideshow();
  }

  // ---------- Rendering: tags ----------
  function renderTags(modelRows) {
    if (!tagsEl) return;
    tagsEl.innerHTML = "";

    const cols = ["Acabado_pieza_web", "Efecto_web", "Tipo_de_uso", "Variacion_cromatica"];
    const values = [];
    cols.forEach(c => {
      const u = uniq(modelRows.map(r => String(r[c] || "").trim()));
      u.slice(0, 2).forEach(v => values.push(v));
    });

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
    modelSelectorEl.className = "meta-tags";
    modelSelectorEl.style.marginTop = "10px";
    modelSelectorEl.style.marginBottom = "10px";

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

  // ---------- Colors (miniaturas) ----------
  function renderColorsForModel(modelRows) {
    if (!colorList) return [];

    const byColor = new Map();
    for (const r of modelRows) {
      const colorName = String(r["Color_ok"] || r["Color"] || "").trim() || "—";
      const prev = byColor.get(colorName);
      if (!prev) {
        byColor.set(colorName, r);
      } else {
        const a1 = toNumber(prev["area"]);
        const a2 = toNumber(r["area"]);
        if (Number.isFinite(a2) && (!Number.isFinite(a1) || a2 > a1)) byColor.set(colorName, r);
      }
    }

    const colorsArr = Array.from(byColor.entries()).map(([name, r]) => ({
      name,
      texture: normalizeAssetPath(String(r["Imagen_web"] || "").trim()),
    })).filter(c => c.texture);

    colorList.innerHTML = "";

    colorsArr.forEach((color, index) => {
      const btn = document.createElement("div");
      btn.className = "color-btn";
      btn.dataset.index = String(index);
      btn.innerHTML = `<img src="${color.texture}" alt="${escapeHtml(color.name)}"><span>${escapeHtml(color.name)}</span>`;

      btn.addEventListener("click", () => {
        lockSlideshow();
        changeTexture(colorsArr, index);
      });

      colorList.appendChild(btn);
    });

    return colorsArr.map(c => c.texture);
  }

  function changeTexture(colorsArr, idx) {
    const chosen = colorsArr[idx];
    if (!chosen) return;

    document.querySelectorAll(".color-btn").forEach(b => b.classList.remove("active"));
    const btn = colorList?.querySelector(`.color-btn[data-index="${idx}"]`);
    if (btn) btn.classList.add("active");

    pushBackgroundSlide(chosen.texture);
  }

  // ---------- Formatos ----------
  function buildFormats(modelRows) {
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
        if (Number.isFinite(area) && (!Number.isFinite(entry.area) || area > entry.area)) entry.area = area;
      }
    }

    const formats = Array.from(map.values());
    const squares = [];
    const rects = [];

    formats.forEach(f => {
      const isSquare = Number.isFinite(f.w) && Number.isFinite(f.h) && Math.abs(f.w - f.h) < 0.001;
      (isSquare ? squares : rects).push(f);
    });

    squares.sort((a, b) => (b.area || 0) - (a.area || 0));
    rects.sort((a, b) => (b.area || 0) - (a.area || 0));

    return squares.concat(rects);
  }

  function renderFormats(modelRows) {
    const formats = buildFormats(modelRows);

    if (formatsTitle) formatsTitle.textContent = serieParam ? `FORMATOS ${serieParam}` : "FORMATOS";
    if (formatsSummary) formatsSummary.textContent = formats.map(f => f.label).slice(0, 4).join(", ") + (formats.length > 4 ? "…" : "");

    if (!formatsWrapper) return;
    formatsWrapper.innerHTML = "";

    if (!formats.length) {
      formatsWrapper.innerHTML = `<div style="opacity:.7;">No hay formatos disponibles.</div>`;
      return;
    }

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

  // ---------- Técnicos ----------
  function renderFinishes(modelRows) {
    if (!finishesBody) return;
    finishesBody.innerHTML = "";

    const finishes = uniq(modelRows.map(r => String(r["Acabado_pieza_web"] || "").trim()));
    finishes.forEach(f => {
      const r = modelRows.find(x => String(x["Acabado_pieza_web"] || "").trim() === f) || modelRows[0];

      const din = String(r?.["Deslizamiento_DIN_51130"] || "").trim() || "—";
      const cte = String(r?.["UNE_41901:2017_EX"] || "").trim()
               || String(r?.["PTV_(WET)"] || "").trim()
               || String(r?.["DIN_51097"] || "").trim()
               || "—";

      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${escapeHtml(f)}</td><td>${escapeHtml(din)}</td><td>${escapeHtml(cte)}</td>`;
      finishesBody.appendChild(tr);
    });

    if (techSummary) {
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
      row.innerHTML = `<span>${escapeHtml(medida)}</span><span>${escapeHtml(pz)}</span><span>${escapeHtml(m2)}</span>`;
      packingList.appendChild(row);
    });
  }

  // ---------- Cinema: SOLO AMBIENTES ----------
  let cinemaIndex = 0;

  // ✅ Overlay de texto para ambientes (tipo + texto)
  let cinemaCaptionEl = null;

  function ensureCinemaCaption() {
    if (cinemaCaptionEl) return cinemaCaptionEl;

    cinemaCaptionEl = document.createElement("div");
    cinemaCaptionEl.id = "cinemaCaption";

    cinemaCaptionEl.style.position = "absolute";
    cinemaCaptionEl.style.left = "22px";
    cinemaCaptionEl.style.bottom = "90px";
    cinemaCaptionEl.style.maxWidth = "60%";
    cinemaCaptionEl.style.padding = "14px 16px";
    cinemaCaptionEl.style.borderRadius = "14px";
    cinemaCaptionEl.style.background = "rgba(0,0,0,0.45)";
    cinemaCaptionEl.style.backdropFilter = "blur(6px)";
    cinemaCaptionEl.style.color = "#fff";
    cinemaCaptionEl.style.pointerEvents = "none";
    cinemaCaptionEl.style.display = "none";

    if (cinemaViewer) {
      if (!cinemaViewer.style.position) cinemaViewer.style.position = "relative";
      cinemaViewer.appendChild(cinemaCaptionEl);
    }

    return cinemaCaptionEl;
  }

  function updateCinemaCaptionByIndex(idx) {
    if (!cinemaViewer) return;
    const cap = ensureCinemaCaption();

    const imgs = cinemaViewer.querySelectorAll(".cinema-image");
    const img = imgs[idx];

    const tipo = (img?.dataset?.tipo || "").trim();
    const texto = (img?.dataset?.texto || "").trim();

    if (!tipo && !texto) {
      cap.style.display = "none";
      cap.innerHTML = "";
      return;
    }

    cap.style.display = "block";
    cap.innerHTML = `
      <div style="font-weight:800; font-size:18px; margin-bottom:6px; letter-spacing:.3px;">
        ${escapeHtml(tipo)}
      </div>
      <div style="font-size:16px; line-height:1.25; opacity:.95;">
        ${escapeHtml(texto)}
      </div>
    `;
  }

  function setActiveCinema(idx) {
    cinemaIndex = idx;

    const imgs = cinemaViewer ? cinemaViewer.querySelectorAll(".cinema-image") : [];
    const thumbs = cinemaStrip ? cinemaStrip.querySelectorAll(".strip-thumb") : [];

    imgs.forEach((el, i) => el.classList.toggle("active", i === idx));
    thumbs.forEach((el, i) => el.classList.toggle("active", i === idx));

    updateCinemaCaptionByIndex(idx);
  }

  function renderCinemaAmbientes() {
    if (!cinemaStrip || !cinemaViewer) return;

    cinemaStrip.innerHTML = "";
    cinemaViewer.innerHTML = "";

    const entries = (ambienceEntries || [])
      .map(a => ({
        src: normalizeAssetPath(a.img),
        tipo: String(a.tipo || a.Tipo || "").trim(),
        texto: String(a.texto || a.Texto || "").trim(),
      }))
      .filter(e => e.src);

    if (!entries.length) {
      cinemaViewer.innerHTML =
        `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;opacity:.7;font-size:18px;">
          No hay ambientes disponibles.
        </div>`;
      cinemaStrip.innerHTML = `<div style="opacity:.7; padding:10px;">No hay ambientes disponibles.</div>`;
      return;
    }

    entries.forEach((e, i) => {
      const img = document.createElement("div");
      img.className = "cinema-image";
      img.style.backgroundImage = `url('${e.src}')`;
      img.dataset.tipo = e.tipo || "";
      img.dataset.texto = e.texto || "";
      if (i === 0) img.classList.add("active");
      cinemaViewer.appendChild(img);
    });

    entries.forEach((e, i) => {
      const th = document.createElement("div");
      th.className = "strip-thumb";
      th.style.backgroundImage = `url('${e.src}')`;
      if (i === 0) th.classList.add("active");
      th.addEventListener("click", () => setActiveCinema(i));
      cinemaStrip.appendChild(th);
    });

    setActiveCinema(0);
  }

  // ---------- Main ----------
  async function loadCatalogRows() {
    if (globalThis.CXData && typeof globalThis.CXData.loadCatalogo === "function") {
      return await globalThis.CXData.loadCatalogo("data/catalogo.csv");
    }
    const txt = await fetchTextWithEncodingFallback("data/catalogo.csv");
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
    const textos = await fetchCSVOptional("data/series_textos.csv");
    const hero = await fetchCSVOptional("data/series_hero.csv");

    // Intenta ambos nombres (por si existe ambientes_.csv)
    let amb = await fetchCSVOptional("data/ambientes.csv");
    if (!amb.length) amb = await fetchCSVOptional("data/ambientes_.csv");

    const colKey = normalizeKey(coleccionParam);
    const serieKey = normalizeKey(serieParam);

    const t = textos.find(r => normalizeKey(r["Coleccion_web"]) === colKey && normalizeKey(r["Serie_web"]) === serieKey);
    const subtitle = t ? String(t["Subtitulo"] || "").trim() : "";
    const description = t ? String(t["Descripcion"] || "").trim() : "";

    const h = hero.find(r => normalizeKey(r["Serie_web"]) === serieKey);
    heroEntry = h ? (() => {
      let tipo = String(h["Tipo"] || "").trim().toLowerCase();
      let src = normalizeAssetPath(h["Src"]);
      let poster = normalizeAssetPath(h["Poster"]);

      if (tipo === "video") {
        if (!poster && src) poster = src;
        if (!src && poster) {
          tipo = "image";
          src = poster;
        }
      } else {
        if (!src && poster) src = poster;
        if (!poster && src) poster = src;
      }

      return {
        Tipo: tipo,
        Src: src,
        Poster: poster,
        Autoplay: String(h["Autoplay"] || "").trim(),
        Loop: String(h["Loop"] || "").trim(),
        Muted: String(h["Muted"] || "").trim(),
      };
    })() : null;

    // ✅ Lee tipo/texto con tolerancia a mayúsculas/minúsculas
    ambienceEntries = amb
      .filter(r => normalizeKey(r["Serie_web"]) === serieKey)
      .map(r => ({
        img: String(r["img"] || r["IMG"] || r["Img"] || "").trim(),
        orden: toNumber(r["orden"] || r["Orden"] || r["ORDEN"]),
        tipo: String(r["tipo"] || r["Tipo"] || r["TIPO"] || "").trim(),
        texto: String(r["texto"] || r["Texto"] || r["TEXTO"] || "").trim(),
      }))
      .filter(a => a.img);

    ambienceEntries.sort((a, b) => (a.orden || 0) - (b.orden || 0));

    return { subtitle, description };
  }

  function applyHeaderText({ subtitle, description }, mainRows) {
    const coll = coleccionParam || String(mainRows?.[0]?.["Coleccion_web"] || "").trim();
    if (logoEl) logoEl.textContent = coll ? `COLECCIÓN ${coll}` : "COLECCIÓN";

    safeText(titleEl, serieParam || String(mainRows?.[0]?.["Serie_web"] || "").trim() || "SERIE");

    const fallbackSubtitle = String(mainRows?.[0]?.["Desc._Familia_web"] || "").trim();
    const mainFallbackDesc =
      String(mainRows?.[0]?.["Desc._Serie_promo"] || "").trim()
      || String(mainRows?.[0]?.["Desc._Familia_web"] || "").trim()
      || String(mainRows?.[0]?.["Efecto_web"] || "").trim();

    const finalDesc = description || mainFallbackDesc || "";
    const st = subtitle || fallbackSubtitle;

    if (st) {
      const stHtml = `<span style="opacity:.92; font-weight:700; font-size:1.08em; letter-spacing:0.5px;">${escapeHtml(st)}</span>`;
      const descHtml = finalDesc ? `<span style="opacity:.92;">${escapeHtml(finalDesc)}</span>` : "";
      descEl.innerHTML = descHtml ? `${stHtml}<br>${descHtml}` : stHtml;
    } else {
      safeText(descEl, finalDesc);
    }
  }

  function selectModel(modelName, serieRows) {
    currentModel = modelName;
    const modelRows = serieRows.filter(r => String(r["Nombre"] || "").trim() === modelName);

    setActiveModelChip();
    renderTags(modelRows);

    const imagesForHeader = renderColorsForModel(modelRows);

    renderFormats(modelRows);
    renderFinishes(modelRows);
    renderPacking(modelRows);

    const firstImg = imagesForHeader[0] || normalizeAssetPath(String(modelRows[0]?.["Imagen_web"] || "").trim());

    if (!headerInitialized) {
      headerInitialized = true;
      setSlideshowImages(imagesForHeader.length ? imagesForHeader : (firstImg ? [firstImg] : []), { restart: false });
      applyHeroOrFallback(firstImg);
    } else {
      setSlideshowImages(imagesForHeader.length ? imagesForHeader : (firstImg ? [firstImg] : []), { restart: true });
      if (slideshowLocked && firstImg) pushBackgroundSlide(firstImg);
    }
  }

  let headerInitialized = false;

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

    const opt = await loadOptionals();
    applyHeaderText(opt, serieRows);

    const models = sortModels(uniq(serieRows.map(r => String(r["Nombre"] || "").trim()).filter(Boolean)));
    renderModelSelector(models, (m) => selectModel(m, serieRows));

    const initial = models[0] || "";
    if (initial) selectModel(initial, serieRows);

    // Prepara la galería (pero se re-renderiza al abrir)
    renderCinemaAmbientes();
  }

  init().catch(err => {
    console.error(err);
    safeText(titleEl, "ERROR");
    safeText(descEl, "Revisa consola para más detalles.");
  });
})();
