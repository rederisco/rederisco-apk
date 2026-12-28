/**
 * RedeRisco v5.0.0 — Área do Pesquisador (Geoprocessamento Leve + Exportação Cartográfica)
 * - Autenticação restrita via ADMIN_TOKEN ou tokens nominais da aba "Pesquisadores" no Apps Script
 * - Auditoria nominal automática na aba AuditLog (visível no Dashboard Privado Admin)
 * - Sobreposição de Shapefile (.zip), KML, KMZ e GeoJSON
 * - Criação interativa de Polígonos com cálculo geodésico de área e perímetro
 * - Exportação de mapas em JPEG, PNG (HD), PDF, GeoJSON e KML
 */
(function () {
  const RESEARCHER_SESSION_KEY = "rederisco_researcher_session";
  const LAYER_PALETTE = [
    "#f59e0b",
    "#06b6d4",
    "#a855f7",
    "#10b981",
    "#ef4444",
    "#3b82f6",
    "#ec4899"
  ];

  let researcherSession = null; // { token, nome, cargo, is_admin }
  let resMap = null;
  let resSatGroup = null;
  let resStreetLayer = null;
  let resUsingSat = true;
  let resCommLayerGroup = null;
  let resShowCommPoints = true;

  // Camadas importadas ou polígonos desenhados
  // Item: { id, name, sourceType, geojson, color, opacity, visible, areaM2, perimeterM, leafletLayer }
  let resLayers = [];
  let resLayerSeq = 1;

  // Estado de desenho de polígono
  let isDrawingPoly = false;
  let drawVertices = []; // Array<[lat, lng]>
  let drawPreviewGroup = null;

  document.addEventListener("DOMContentLoaded", () => {
    initResearcherEntryAndAuth();
    initResearcherToolbarAndSidebar();
  });

  // ============================================================================
  // 1. ENTRADA PELO MENU HUB E AUTENTICAÇÃO (ADMIN_TOKEN OU TOKEN NOMINAL)
  // ============================================================================
  function initResearcherEntryAndAuth() {
    const entryBtn = document.getElementById("btn-open-researcher-entry");
    const authModal = document.getElementById("researcher-auth-modal");
    const closeAuthBtn = document.getElementById("btn-close-researcher-auth");
    const cancelAuthBtn = document.getElementById("btn-cancel-researcher-auth");
    const authForm = document.getElementById("researcher-auth-form");
    const tokenInput = document.getElementById("input-researcher-token");
    const errEl = document.getElementById("researcher-auth-error");

    if (!entryBtn || !authModal || !authForm) return;

    const closeAuth = () => {
      authModal.classList.add("hidden");
      errEl.classList.add("hidden");
      errEl.textContent = "";
    };

    entryBtn.addEventListener("click", () => {
      // Fecha o Menu Hub primeiro
      const hubOverlay = document.getElementById("hub-menu-overlay");
      if (hubOverlay) hubOverlay.classList.add("hidden");
      document.getElementById("btn-open-hub-menu")?.setAttribute("aria-expanded", "false");

      const restored = loadSavedResearcherSession();
      if (restored) {
        researcherSession = restored;
        openResearcherWorkspace();
        return;
      }

      tokenInput.value = "";
      errEl.classList.add("hidden");
      authModal.classList.remove("hidden");
      setTimeout(() => tokenInput.focus(), 100);
    });

    closeAuthBtn?.addEventListener("click", closeAuth);
    cancelAuthBtn?.addEventListener("click", closeAuth);
    authModal.addEventListener("click", (e) => {
      if (e.target === authModal) closeAuth();
    });

    authForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = tokenInput.value.trim();
      if (!token) {
        errEl.textContent = "Informe seu código de pesquisador ou ADMIN_TOKEN.";
        errEl.classList.remove("hidden");
        return;
      }

      const submitBtn = document.getElementById("btn-submit-researcher-auth");
      submitBtn.disabled = true;
      submitBtn.textContent = "Validando...";
      errEl.classList.add("hidden");

      try {
        const profile = await authenticateResearcherToken(token);
        researcherSession = {
          token,
          nome: profile.nome || "Pesquisador",
          cargo: profile.cargo || "Equipe GEOTEC",
          is_admin: Boolean(profile.is_admin)
        };
        try {
          sessionStorage.setItem(RESEARCHER_SESSION_KEY, JSON.stringify(researcherSession));
        } catch (_) {}
        closeAuth();
        openResearcherWorkspace();
      } catch (err) {
        errEl.textContent = err.message || "Código de acesso inválido.";
        errEl.classList.remove("hidden");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Entrar";
      }
    });
  }

  function loadSavedResearcherSession() {
    try {
      const raw = sessionStorage.getItem(RESEARCHER_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.token && parsed.nome ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  async function authenticateResearcherToken(token) {
    const endpoint = typeof APPS_SCRIPT_URL === "string" ? APPS_SCRIPT_URL : "";
    if (!endpoint || endpoint.includes("COLE_AQUI")) {
      throw new Error("Apps Script não configurado.");
    }

    // 1. Tenta o endpoint nominal novo (researcher_auth)
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "researcher_auth", token })
    });
    if (!res.ok) throw new Error("Erro HTTP " + res.status);
    const data = await res.json();
    if (data && data.status === "ok" && data.authenticated) {
      return data;
    }

    // 2. Fallback compatível caso o Code.gs publicado ainda esteja na versão anterior (valida ADMIN_TOKEN via admin_auth)
    const msg = String(data?.message || "");
    if (msg.toLowerCase().includes("coordenadas") || msg.toLowerCase().includes("endereço")) {
      const res2 = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "admin_auth", admin_token: token })
      });
      if (!res2.ok) throw new Error("Erro HTTP " + res2.status);
      const data2 = await res2.json();
      if (data2 && data2.status === "ok" && data2.authenticated) {
        return { nome: "Coordenação", cargo: "Admin RedeRisco", is_admin: true };
      }
      throw new Error(data2?.message || "Código de acesso inválido.");
    }

    throw new Error(msg || "Código de acesso inválido.");
  }

  function logResearcherAction(evento, camada, detalhe) {
    const who = researcherSession?.nome || "Pesquisador";
    const timeStr = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const ul = document.getElementById("res-activity-log");
    if (ul) {
      const li = document.createElement("li");
      li.innerHTML =
        `<strong>${escapeHtmlLocal(who)}</strong> (${timeStr}) — ` +
        `${escapeHtmlLocal(evento)}${camada ? `: <em>${escapeHtmlLocal(camada)}</em>` : ""}` +
        `${detalhe ? ` (${escapeHtmlLocal(detalhe)})` : ""}`;
      ul.insertBefore(li, ul.firstChild);
      while (ul.children.length > 20) ul.removeChild(ul.lastChild);
    }

    // Grava também no AuditLog do Google Sheets (visível no Dashboard Privado Admin)
    const endpoint = typeof APPS_SCRIPT_URL === "string" ? APPS_SCRIPT_URL : "";
    if (researcherSession?.token && endpoint && !endpoint.includes("COLE_AQUI")) {
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "researcher_log",
          token: researcherSession.token,
          evento,
          camada: camada || "",
          detalhe: detalhe || ""
        })
      }).catch(() => {});
    }
  }

  // ============================================================================
  // 2. WORKSPACE GIS + MAPA LEAFLET DEDICADO
  // ============================================================================
  function openResearcherWorkspace() {
    const overlay = document.getElementById("researcher-overlay");
    if (!overlay) return;

    const greetEl = document.getElementById("researcher-greeting-pill");
    const roleEl = document.getElementById("researcher-role-sub");
    if (greetEl) greetEl.textContent = `Olá, ${researcherSession?.nome || "Pesquisador"}!`;
    if (roleEl) {
      roleEl.textContent = `${researcherSession?.cargo || "GEOTEC"} • Shapefile, KML, GeoJSON e Polígonos`;
    }

    overlay.classList.remove("hidden");
    initResearcherMap();
    renderCommunityOverlayInResearcher();
    logResearcherAction("ACESSO", "Sessão iniciada", researcherSession?.cargo || "");
  }

  function initResearcherMap() {
    if (resMap) {
      setTimeout(() => resMap.invalidateSize(), 120);
      return;
    }

    const activeComm = typeof getActiveCommunity === "function" ? getActiveCommunity() : null;
    const initCenter = activeComm?.center || [-8.085, -34.945];
    const initZoom = activeComm?.zoom || 14;

    resMap = L.map("researcher-map", {
      center: initCenter,
      zoom: initZoom,
      zoomControl: true,
      preferCanvas: true
    });

    const sat = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, crossOrigin: "anonymous", attribution: "Esri" }
    );
    const roads = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, opacity: 0.92, crossOrigin: "anonymous" }
    );
    resSatGroup = L.layerGroup([sat, roads]).addTo(resMap);

    resStreetLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, crossOrigin: "anonymous", attribution: "Esri" }
    );

    resCommLayerGroup = L.layerGroup().addTo(resMap);
    drawPreviewGroup = L.layerGroup().addTo(resMap);

    resMap.on("click", (e) => {
      if (!isDrawingPoly) return;
      drawVertices.push([e.latlng.lat, e.latlng.lng]);
      updateDrawPreview();
    });

    setTimeout(() => resMap.invalidateSize(), 150);
  }

  function renderCommunityOverlayInResearcher() {
    if (!resMap || !resCommLayerGroup) return;
    resCommLayerGroup.clearLayers();
    if (!resShowCommPoints) return;

    // Contornos KML das 3 comunidades
    const commObj = typeof COMMUNITIES === "object" ? COMMUNITIES : {};
    Object.values(commObj).forEach(async (comm) => {
      if (!comm.kmlUrl) return;
      try {
        const res = await fetch(comm.kmlUrl);
        if (!res.ok) return;
        const text = await res.text();
        const gj = parseKmlTextToGeoJson(text);
        if (gj && gj.features.length && resShowCommPoints) {
          L.geoJSON(gj, {
            interactive: false,
            style: () => ({ color: "#ef4444", weight: 2.2, fill: false, opacity: 0.85 })
          }).addTo(resCommLayerGroup);
        }
      } catch (_) {}
    });

    // Pontos carregados da comunidade ativa
    const pts = typeof allPoints !== "undefined" && Array.isArray(allPoints) ? allPoints : [];
    pts.forEach((p) => {
      const lat = parseFloat(p.latitude);
      const lng = parseFloat(p.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      L.circleMarker([lat, lng], {
        radius: 5,
        fillColor: "#e67e22",
        color: "#ffffff",
        weight: 1.5,
        fillOpacity: 0.9
      })
        .bindPopup(`<strong>${escapeHtmlLocal(p.endereco || p.id || "Registro")}</strong><br/>${escapeHtmlLocal(p.descricao || "")}`)
        .addTo(resCommLayerGroup);
    });
  }

  // ============================================================================
  // 3. CONTROLES, IMPORTAÇÃO (SHAPEFILE .ZIP / KML / KMZ / GEOJSON) E POLÍGONOS
  // ============================================================================
  function initResearcherToolbarAndSidebar() {
    const overlay = document.getElementById("researcher-overlay");
    const sidebar = document.getElementById("researcher-sidebar");

    document.getElementById("btn-close-researcher")?.addEventListener("click", () => {
      cancelPolygonDrawing();
      overlay?.classList.add("hidden");
    });

    document.getElementById("btn-researcher-logout")?.addEventListener("click", () => {
      cancelPolygonDrawing();
      researcherSession = null;
      try { sessionStorage.removeItem(RESEARCHER_SESSION_KEY); } catch (_) {}
      overlay?.classList.add("hidden");
      if (typeof showToast === "function") showToast("Sessão de pesquisador encerrada.", false, 2200);
    });

    document.getElementById("btn-res-basemap")?.addEventListener("click", (e) => {
      if (!resMap) return;
      resUsingSat = !resUsingSat;
      if (resUsingSat) {
        resMap.removeLayer(resStreetLayer);
        resSatGroup.addTo(resMap);
        e.target.textContent = "Satélite";
      } else {
        resMap.removeLayer(resSatGroup);
        resStreetLayer.addTo(resMap);
        e.target.textContent = "Mapa";
      }
    });

    document.getElementById("btn-res-toggle-points")?.addEventListener("click", (e) => {
      resShowCommPoints = !resShowCommPoints;
      e.target.classList.toggle("active", resShowCommPoints);
      renderCommunityOverlayInResearcher();
    });

    document.getElementById("btn-res-toggle-drawer")?.addEventListener("click", () => {
      sidebar?.classList.toggle("open");
    });

    document.getElementById("res-focus-community")?.addEventListener("change", (e) => {
      const id = e.target.value;
      if (!id || !resMap || typeof COMMUNITIES !== "object" || !COMMUNITIES[id]) return;
      resMap.flyTo(COMMUNITIES[id].center, COMMUNITIES[id].zoom || 15, { duration: 0.55 });
      e.target.value = "";
    });

    // Importar Shapefile (.zip), KML, KMZ ou GeoJSON
    document.getElementById("input-res-file")?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        await importSpatialFile(file);
      }
      e.target.value = "";
    });

    // Desenho de Polígonos
    document.getElementById("btn-res-draw-poly")?.addEventListener("click", () => {
      if (isDrawingPoly) {
        cancelPolygonDrawing();
      } else {
        startPolygonDrawing();
      }
    });
    document.getElementById("btn-res-poly-undo")?.addEventListener("click", () => {
      if (drawVertices.length > 0) {
        drawVertices.pop();
        updateDrawPreview();
      }
    });
    document.getElementById("btn-res-poly-cancel")?.addEventListener("click", cancelPolygonDrawing);
    document.getElementById("btn-res-poly-finish")?.addEventListener("click", finishPolygonDrawing);

    // Exportações
    document.getElementById("btn-res-exp-jpg")?.addEventListener("click", () => exportMapImage("image/jpeg", "jpg"));
    document.getElementById("btn-res-exp-png")?.addEventListener("click", () => exportMapImage("image/png", "png"));
    document.getElementById("btn-res-exp-pdf")?.addEventListener("click", exportMapPdf);
    document.getElementById("btn-res-exp-geojson")?.addEventListener("click", exportCombinedGeoJSON);
    document.getElementById("btn-res-exp-kml")?.addEventListener("click", exportCombinedKML);
  }

  async function importSpatialFile(file) {
    const lower = String(file.name || "").toLowerCase();
    try {
      let geojson = null;
      let sourceType = "GeoJSON";

      if (lower.endsWith(".zip")) {
        sourceType = "Shapefile";
        if (typeof window.shp !== "function") {
          throw new Error("Biblioteca shpjs não carregada (verifique conexão).");
        }
        const buf = await file.arrayBuffer();
        const parsed = await window.shp(buf);
        geojson = normalizeToFeatureCollection(parsed);
      } else if (lower.endsWith(".kmz")) {
        sourceType = "KMZ";
        if (typeof window.JSZip === "undefined") {
          throw new Error("Biblioteca JSZip não carregada.");
        }
        const buf = await file.arrayBuffer();
        const zip = await window.JSZip.loadAsync(buf);
        const kmlEntry = Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith(".kml"));
        if (!kmlEntry) throw new Error("Nenhum arquivo .kml encontrado dentro do KMZ.");
        const kmlText = await kmlEntry.async("string");
        geojson = parseKmlTextToGeoJson(kmlText);
      } else if (lower.endsWith(".kml")) {
        sourceType = "KML";
        const text = await file.text();
        geojson = parseKmlTextToGeoJson(text);
      } else if (lower.endsWith(".geojson") || lower.endsWith(".json")) {
        sourceType = "GeoJSON";
        const text = await file.text();
        geojson = normalizeToFeatureCollection(JSON.parse(text));
      } else {
        throw new Error("Formato não suportado. Use .zip (Shapefile), .kml, .kmz ou .geojson.");
      }

      if (!geojson || !geojson.features || geojson.features.length === 0) {
        throw new Error("Nenhuma geometria espacial encontrada no arquivo.");
      }

      const cleanName = file.name.replace(/\.[^.]+$/, "");
      addResearcherLayer({ name: cleanName, sourceType, geojson });
      logResearcherAction("IMPORTACAO", cleanName, `${sourceType} • ${geojson.features.length} feição(ões)`);
      if (typeof showToast === "function") {
        showToast(`Camada "${cleanName}" (${sourceType}) carregada no mapa!`, false, 2800);
      }
    } catch (err) {
      if (typeof showToast === "function") {
        showToast(`Erro ao importar ${file.name}: ${err.message}`, true, 4000);
      }
    }
  }

  function normalizeToFeatureCollection(obj) {
    if (!obj) return { type: "FeatureCollection", features: [] };
    if (Array.isArray(obj)) {
      const features = [];
      obj.forEach((item) => {
        const fc = normalizeToFeatureCollection(item);
        features.push(...fc.features);
      });
      return { type: "FeatureCollection", features };
    }
    if (obj.type === "FeatureCollection" && Array.isArray(obj.features)) return obj;
    if (obj.type === "Feature") return { type: "FeatureCollection", features: [obj] };
    if (obj.type && obj.coordinates) {
      return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: obj }] };
    }
    return { type: "FeatureCollection", features: [] };
  }

  function parseKmlTextToGeoJson(kmlText) {
    const xml = new DOMParser().parseFromString(kmlText, "text/xml");
    if (xml.querySelector("parsererror")) throw new Error("KML inválido.");
    const features = [];
    const placemarks = xml.getElementsByTagName("Placemark");

    const parseCoords = (str) =>
      String(str || "")
        .trim()
        .split(/\s+/)
        .map((pair) => {
          const p = pair.split(",").map(Number);
          return p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null;
        })
        .filter(Boolean);

    for (let i = 0; i < placemarks.length; i++) {
      const pm = placemarks[i];
      const name = pm.getElementsByTagName("name")[0]?.textContent?.trim() || `Feição ${i + 1}`;
      const props = { name };

      const polys = pm.getElementsByTagName("Polygon");
      for (let j = 0; j < polys.length; j++) {
        const outer = polys[j].getElementsByTagName("outerBoundaryIs")[0];
        const coordsEl = outer ? outer.getElementsByTagName("coordinates")[0] : polys[j].getElementsByTagName("coordinates")[0];
        const ring = parseCoords(coordsEl?.textContent);
        if (ring.length >= 3) {
          features.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [ring] } });
        }
      }

      const lines = pm.getElementsByTagName("LineString");
      for (let j = 0; j < lines.length; j++) {
        const coords = parseCoords(lines[j].getElementsByTagName("coordinates")[0]?.textContent);
        if (coords.length >= 2) {
          features.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: coords } });
        }
      }

      const pts = pm.getElementsByTagName("Point");
      for (let j = 0; j < pts.length; j++) {
        const coords = parseCoords(pts[j].getElementsByTagName("coordinates")[0]?.textContent);
        if (coords.length >= 1) {
          features.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: coords[0] } });
        }
      }
    }

    return { type: "FeatureCollection", features };
  }

  function addResearcherLayer({ name, sourceType, geojson, color, opacity = 0.28, areaM2 = null, perimeterM = null }) {
    const id = "res-layer-" + resLayerSeq++;
    const chosenColor = color || LAYER_PALETTE[(resLayerSeq - 2) % LAYER_PALETTE.length];

    const leafletLayer = L.geoJSON(geojson, {
      style: () => ({
        color: chosenColor,
        weight: 2.6,
        opacity: 0.95,
        fillColor: chosenColor,
        fillOpacity: opacity
      }),
      pointToLayer: (feature, latlng) =>
        L.circleMarker(latlng, {
          radius: 6,
          fillColor: chosenColor,
          color: "#ffffff",
          weight: 2,
          fillOpacity: 0.92
        }),
      onEachFeature: (feature, layer) => {
        const props = feature.properties || {};
        const lines = Object.entries(props)
          .slice(0, 6)
          .map(([k, v]) => `<strong>${escapeHtmlLocal(k)}:</strong> ${escapeHtmlLocal(v)}`);
        if (lines.length) layer.bindPopup(lines.join("<br/>"));
      }
    }).addTo(resMap);

    const entry = {
      id,
      name,
      sourceType,
      geojson,
      color: chosenColor,
      opacity,
      visible: true,
      areaM2,
      perimeterM,
      leafletLayer
    };
    resLayers.push(entry);

    try {
      const bounds = leafletLayer.getBounds();
      if (bounds && bounds.isValid()) {
        resMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 17 });
      }
    } catch (_) {}

    renderResearcherLayersList();
    return entry;
  }

  function renderResearcherLayersList() {
    const ul = document.getElementById("res-layers-list");
    const countEl = document.getElementById("res-layer-count");
    if (countEl) countEl.textContent = String(resLayers.length);
    if (!ul) return;

    if (resLayers.length === 0) {
      ul.innerHTML = '<li class="res-empty-item">Nenhuma camada sobreposta ou polígono criado ainda.</li>';
      return;
    }

    ul.innerHTML = resLayers
      .map((l) => {
        const extra =
          l.areaM2 !== null
            ? `${l.sourceType} • ${formatAreaText(l.areaM2)} • ${formatPerimeterText(l.perimeterM)}`
            : `${l.sourceType} • ${l.geojson.features.length} feição(ões)`;
        return `
          <li class="res-layer-item" data-layer-id="${l.id}">
            <div class="res-layer-top">
              <label class="res-layer-title">
                <input type="checkbox" class="res-layer-vis"${l.visible ? " checked" : ""} />
                <span title="${escapeHtmlLocal(l.name)}">${escapeHtmlLocal(l.name)}</span>
              </label>
              <div style="display:flex;gap:4px;">
                <button type="button" class="res-mini-btn res-layer-zoom" title="Centralizar">Zoom</button>
                <button type="button" class="res-mini-btn res-layer-del" title="Remover">×</button>
              </div>
            </div>
            <div class="res-layer-meta">${escapeHtmlLocal(extra)}</div>
            <div class="res-layer-controls">
              <input type="color" class="res-color-pick res-layer-color" value="${l.color}" title="Cor da camada" />
              <input type="range" class="res-layer-opacity" min="0" max="0.85" step="0.05" value="${l.opacity}" title="Opacidade do preenchimento" />
            </div>
          </li>
        `;
      })
      .join("");

    ul.querySelectorAll(".res-layer-item").forEach((li) => {
      const id = li.dataset.layerId;
      const item = resLayers.find((x) => x.id === id);
      if (!item) return;

      li.querySelector(".res-layer-vis").addEventListener("change", (e) => {
        item.visible = e.target.checked;
        if (item.visible) item.leafletLayer.addTo(resMap);
        else resMap.removeLayer(item.leafletLayer);
      });

      li.querySelector(".res-layer-color").addEventListener("input", (e) => {
        item.color = e.target.value;
        item.leafletLayer.setStyle({ color: item.color, fillColor: item.color });
      });

      li.querySelector(".res-layer-opacity").addEventListener("input", (e) => {
        item.opacity = Number(e.target.value);
        item.leafletLayer.setStyle({ fillOpacity: item.opacity });
      });

      li.querySelector(".res-layer-zoom").addEventListener("click", () => {
        const b = item.leafletLayer.getBounds();
        if (b && b.isValid()) resMap.fitBounds(b, { padding: [36, 36], maxZoom: 17 });
      });

      li.querySelector(".res-layer-del").addEventListener("click", () => {
        if (resMap.hasLayer(item.leafletLayer)) resMap.removeLayer(item.leafletLayer);
        resLayers = resLayers.filter((x) => x.id !== id);
        renderResearcherLayersList();
      });
    });
  }

  // ============================================================================
  // 4. FERRAMENTA DE CRIAÇÃO DE POLÍGONOS + CÁLCULO GEODÉSICO DE ÁREA/PERÍMETRO
  // ============================================================================
  function startPolygonDrawing() {
    isDrawingPoly = true;
    drawVertices = [];
    document.getElementById("res-draw-bar")?.classList.remove("hidden");
    document.getElementById("researcher-sidebar")?.classList.remove("open");
    const nameInput = document.getElementById("input-poly-name");
    if (nameInput) nameInput.value = `Polígono ${resLayerSeq}`;
    updateDrawPreview();
  }

  function cancelPolygonDrawing() {
    isDrawingPoly = false;
    drawVertices = [];
    drawPreviewGroup?.clearLayers();
    document.getElementById("res-draw-bar")?.classList.add("hidden");
  }

  function updateDrawPreview() {
    if (!drawPreviewGroup) return;
    drawPreviewGroup.clearLayers();
    const color = document.getElementById("input-poly-color")?.value || "#e67e22";

    drawVertices.forEach(([lat, lng]) => {
      L.circleMarker([lat, lng], {
        radius: 5.5,
        fillColor: "#ffffff",
        color,
        weight: 2.5,
        fillOpacity: 1
      }).addTo(drawPreviewGroup);
    });

    if (drawVertices.length >= 2) {
      L.polyline(drawVertices, { color, weight: 2.5, dashArray: "6,5" }).addTo(drawPreviewGroup);
    }
    if (drawVertices.length >= 3) {
      L.polygon(drawVertices, { color, weight: 2.5, fillColor: color, fillOpacity: 0.25 }).addTo(drawPreviewGroup);
    }

    const statsEl = document.getElementById("res-draw-stats");
    if (statsEl) {
      if (drawVertices.length < 3) {
        statsEl.textContent = `${drawVertices.length} vértice(s) — toque no mapa para marcar ao menos 3 pontos`;
      } else {
        const area = computeSphericalPolygonAreaM2(drawVertices);
        const perim = computePolygonPerimeterM(drawVertices);
        statsEl.textContent = `${drawVertices.length} vértices • Área: ${formatAreaText(area)} • Perímetro: ${formatPerimeterText(perim)}`;
      }
    }
  }

  function finishPolygonDrawing() {
    if (drawVertices.length < 3) {
      if (typeof showToast === "function") showToast("Marque pelo menos 3 pontos no mapa para fechar o polígono.", true, 2600);
      return;
    }

    const name = (document.getElementById("input-poly-name")?.value || "").trim() || `Polígono ${resLayerSeq}`;
    const color = document.getElementById("input-poly-color")?.value || "#e67e22";
    const areaM2 = computeSphericalPolygonAreaM2(drawVertices);
    const perimeterM = computePolygonPerimeterM(drawVertices);

    const ringLngLat = drawVertices.map(([lat, lng]) => [lng, lat]);
    ringLngLat.push(ringLngLat[0]);

    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            nome: name,
            autor: researcherSession?.nome || "Pesquisador",
            area_m2: Math.round(areaM2),
            perimetro_m: Math.round(perimeterM),
            criado_em: new Date().toISOString()
          },
          geometry: {
            type: "Polygon",
            coordinates: [ringLngLat]
          }
        }
      ]
    };

    cancelPolygonDrawing();
    addResearcherLayer({ name, sourceType: "Polígono", geojson, color, opacity: 0.3, areaM2, perimeterM });
    logResearcherAction("POLIGONO", name, `${formatAreaText(areaM2)} • ${formatPerimeterText(perimeterM)}`);
    if (typeof showToast === "function") showToast(`Polígono "${name}" criado (${formatAreaText(areaM2)})!`, false, 2800);
  }

  function computeSphericalPolygonAreaM2(latLngs) {
    const R = 6378137;
    const rad = Math.PI / 180;
    let total = 0;
    for (let i = 0; i < latLngs.length; i++) {
      const [lat1, lng1] = latLngs[i];
      const [lat2, lng2] = latLngs[(i + 1) % latLngs.length];
      total += (lng2 - lng1) * rad * (2 + Math.sin(lat1 * rad) + Math.sin(lat2 * rad));
    }
    return Math.abs((total * R * R) / 2);
  }

  function computePolygonPerimeterM(latLngs) {
    let total = 0;
    for (let i = 0; i < latLngs.length; i++) {
      const a = L.latLng(latLngs[i][0], latLngs[i][1]);
      const b = L.latLng(latLngs[(i + 1) % latLngs.length][0], latLngs[(i + 1) % latLngs.length][1]);
      total += a.distanceTo(b);
    }
    return total;
  }

  function formatAreaText(m2) {
    if (!Number.isFinite(m2)) return "--";
    if (m2 >= 1000000) return (m2 / 1000000).toFixed(2) + " km²";
    if (m2 >= 10000) return (m2 / 10000).toFixed(2) + " ha";
    return Math.round(m2).toLocaleString("pt-BR") + " m²";
  }

  function formatPerimeterText(m) {
    if (!Number.isFinite(m)) return "--";
    if (m >= 1000) return (m / 1000).toFixed(2) + " km";
    return Math.round(m).toLocaleString("pt-BR") + " m";
  }

  // ============================================================================
  // 5. EXPORTAÇÃO DE MAPAS (JPEG, PNG HD, PDF, GEOJSON E KML)
  // ============================================================================
  async function renderCartographicCanvas() {
    if (!resMap) throw new Error("Mapa não inicializado.");
    const mapSize = resMap.getSize();
    const headerH = 74;
    const footerH = 44;
    const W = Math.max(900, Math.min(1600, mapSize.x * 2));
    const mapH = Math.round((W * mapSize.y) / Math.max(1, mapSize.x));
    const H = headerH + mapH + footerH;
    const scaleX = W / Math.max(1, mapSize.x);
    const scaleY = mapH / Math.max(1, mapSize.y);

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Fundo
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, H);

    // 1. Desenha tiles visíveis do mapa (recorte na área do mapa)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, headerH, W, mapH);
    ctx.clip();
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, headerH, W, mapH);

    const tileImgs = Array.from(document.querySelectorAll("#researcher-map .leaflet-tile-loaded"));
    const mapRect = document.getElementById("researcher-map").getBoundingClientRect();

    for (const img of tileImgs) {
      try {
        const r = img.getBoundingClientRect();
        const dx = (r.left - mapRect.left) * scaleX;
        const dy = headerH + (r.top - mapRect.top) * scaleY;
        const dw = r.width * scaleX;
        const dh = r.height * scaleY;
        ctx.drawImage(img, dx, dy, dw, dh);
      } catch (_) {}
    }

    // 2. Desenha pontos da comunidade ativa (se ativado)
    if (resShowCommPoints && typeof allPoints !== "undefined" && Array.isArray(allPoints)) {
      allPoints.forEach((p) => {
        const lat = parseFloat(p.latitude);
        const lng = parseFloat(p.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const pt = resMap.latLngToContainerPoint([lat, lng]);
        const cx = pt.x * scaleX;
        const cy = headerH + pt.y * scaleY;
        ctx.beginPath();
        ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = "#e67e22";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      });
    }

    // 3. Desenha todas as camadas visíveis do pesquisador (Shapefile, KML, GeoJSON, Polígonos)
    const activeLayers = resLayers.filter((l) => l.visible);
    activeLayers.forEach((l) => {
      drawGeoJsonOnCanvas(ctx, l.geojson, l.color, l.opacity, headerH, scaleX, scaleY);
    });

    // 4. Seta Norte (canto superior direito do mapa)
    const nx = W - 46;
    const ny = headerH + 46;
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.beginPath();
    ctx.arc(nx, ny, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(nx, ny - 15);
    ctx.lineTo(nx + 7, ny + 4);
    ctx.lineTo(nx, ny - 1);
    ctx.lineTo(nx - 7, ny + 4);
    ctx.closePath();
    ctx.fill();
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("N", nx, ny + 17);

    // 5. Legenda compacta no canto inferior esquerdo do mapa
    if (activeLayers.length > 0) {
      const legW = 280;
      const legH = 28 + Math.min(6, activeLayers.length) * 22;
      const lx = 18;
      const ly = headerH + mapH - legH - 18;
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.fillRect(lx, ly, legW, legH);
      ctx.strokeStyle = "rgba(15, 23, 42, 0.2)";
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, ly, legW, legH);
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("CAMADAS SOBREPOSTAS", lx + 12, ly + 18);

      activeLayers.slice(0, 6).forEach((l, idx) => {
        const ry = ly + 36 + idx * 22;
        ctx.fillStyle = l.color;
        ctx.fillRect(lx + 12, ry - 10, 12, 12);
        ctx.fillStyle = "#1e293b";
        ctx.font = "12px sans-serif";
        const suffix = l.areaM2 !== null ? ` (${formatAreaText(l.areaM2)})` : "";
        ctx.fillText((l.name + suffix).slice(0, 34), lx + 30, ry);
      });
    }

    ctx.restore();

    // 6. Cabeçalho cartográfico
    const mapTitle =
      (document.getElementById("input-export-title")?.value || "").trim() ||
      "Mapa Temático — RedeRisco (GEOTEC / UFPE)";
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = "#e67e22";
    ctx.fillRect(0, headerH - 3, W, 3);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(mapTitle, 22, 34);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "13px sans-serif";
    ctx.fillText(
      `Elaboração: ${researcherSession?.nome || "Pesquisador"} (${researcherSession?.cargo || "GEOTEC"}) • ${new Date().toLocaleString("pt-BR")}`,
      22,
      56
    );

    // 7. Rodapé cartográfico
    const center = resMap.getCenter();
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, H - footerH, W, footerH);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "12px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(
      `SRC: WGS 84 (EPSG:4326) • Centro: ${center.lat.toFixed(5)}, ${center.lng.toFixed(5)} • Zoom ${resMap.getZoom()}`,
      22,
      H - 17
    );
    ctx.textAlign = "right";
    ctx.fillStyle = "#fb923c";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText("RedeRisco • GEOTEC / PPGEO / UFPE", W - 22, H - 17);

    return canvas;
  }

  function drawGeoJsonOnCanvas(ctx, fc, color, fillOpacity, offsetY, scaleX, scaleY) {
    const project = ([lng, lat]) => {
      const p = resMap.latLngToContainerPoint([lat, lng]);
      return [p.x * scaleX, offsetY + p.y * scaleY];
    };

    const drawRing = (ring, closeAndFill) => {
      if (!ring || ring.length < 2) return;
      ctx.beginPath();
      ring.forEach((coord, idx) => {
        const [x, y] = project(coord);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (closeAndFill) {
        ctx.closePath();
        ctx.save();
        ctx.globalAlpha = fillOpacity;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.restore();
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = color;
      ctx.stroke();
    };

    (fc.features || []).forEach((f) => {
      const g = f.geometry;
      if (!g) return;
      if (g.type === "Polygon") {
        drawRing(g.coordinates[0], true);
      } else if (g.type === "MultiPolygon") {
        g.coordinates.forEach((poly) => drawRing(poly[0], true));
      } else if (g.type === "LineString") {
        drawRing(g.coordinates, false);
      } else if (g.type === "MultiLineString") {
        g.coordinates.forEach((line) => drawRing(line, false));
      } else if (g.type === "Point") {
        const [x, y] = project(g.coordinates);
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
    });
  }

  async function exportMapImage(mimeType, ext) {
    try {
      if (typeof showToast === "function") showToast(`Gerando mapa em ${ext.toUpperCase()}...`, false, 2000);
      const canvas = await renderCartographicCanvas();
      const dataUrl = canvas.toDataURL(mimeType, 0.93);
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `rederisco-mapa-${new Date().toISOString().slice(0, 10)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      logResearcherAction("EXPORTACAO", ext.toUpperCase(), `${resLayers.filter((l) => l.visible).length} camada(s)`);
      if (typeof showToast === "function") showToast(`Mapa ${ext.toUpperCase()} exportado com sucesso!`, false, 2800);
    } catch (err) {
      if (typeof showToast === "function") showToast("Falha ao exportar imagem: " + err.message, true, 3600);
    }
  }

  async function exportMapPdf() {
    try {
      const canvas = await renderCartographicCanvas();
      const imgData = canvas.toDataURL("image/png");
      const title =
        (document.getElementById("input-export-title")?.value || "").trim() ||
        "Mapa Temático — RedeRisco";

      const rowsHtml = resLayers
        .filter((l) => l.visible)
        .map(
          (l) =>
            `<tr><td>${escapeHtmlLocal(l.name)}</td><td>${escapeHtmlLocal(l.sourceType)}</td><td>${
              l.areaM2 !== null ? escapeHtmlLocal(formatAreaText(l.areaM2)) : `${l.geojson.features.length} feição(ões)`
            }</td><td>${l.perimeterM !== null ? escapeHtmlLocal(formatPerimeterText(l.perimeterM)) : "-"}</td></tr>`
        )
        .join("");

      const win = window.open("", "_blank");
      if (!win) {
        if (typeof showToast === "function") showToast("Libere pop-ups no navegador para salvar em PDF.", true, 3600);
        return;
      }
      win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/><title>${escapeHtmlLocal(title)}</title>
        <style>body{font-family:Segoe UI,Arial,sans-serif;margin:20px;color:#0f172a}img{width:100%;border-radius:8px;border:1px solid #cbd5e1}
        table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style>
        </head><body><img src="${imgData}" alt="Mapa RedeRisco"/>${
          rowsHtml
            ? `<h3>Camadas e Polígonos</h3><table><thead><tr><th>Camada</th><th>Tipo</th><th>Área / Feições</th><th>Perímetro</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
            : ""
        }<script>window.onload=function(){window.print();};</script></body></html>`);
      win.document.close();
      logResearcherAction("EXPORTACAO", "PDF", title);
    } catch (err) {
      if (typeof showToast === "function") showToast("Erro ao preparar PDF: " + err.message, true, 3600);
    }
  }

  function exportCombinedGeoJSON() {
    const features = [];
    resLayers
      .filter((l) => l.visible)
      .forEach((l) => {
        (l.geojson.features || []).forEach((f) => {
          features.push({
            type: "Feature",
            properties: Object.assign({ camada: l.name, origem: l.sourceType, cor: l.color }, f.properties || {}),
            geometry: f.geometry
          });
        });
      });

    if (!features.length) {
      if (typeof showToast === "function") showToast("Adicione ou desenhe ao menos uma camada antes de exportar.", true, 2800);
      return;
    }

    const fc = { type: "FeatureCollection", name: "rederisco_pesquisador", features };
    downloadTextFile(
      JSON.stringify(fc, null, 2),
      `rederisco-pesquisador-${new Date().toISOString().slice(0, 10)}.geojson`,
      "application/geo+json;charset=utf-8"
    );
    logResearcherAction("EXPORTACAO", "GeoJSON", `${features.length} feição(ões)`);
    if (typeof showToast === "function") showToast(`GeoJSON exportado (${features.length} feições)!`, false, 2600);
  }

  function exportCombinedKML() {
    const active = resLayers.filter((l) => l.visible);
    if (!active.length) {
      if (typeof showToast === "function") showToast("Adicione ou desenhe ao menos uma camada antes de exportar.", true, 2800);
      return;
    }

    const hexToKmlColor = (hex, alphaHex = "ff") => {
      const h = String(hex || "#e67e22").replace("#", "");
      if (h.length !== 6) return alphaHex + "227ee6";
      return alphaHex + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2);
    };

    const placemarks = [];
    active.forEach((l) => {
      const lineCol = hexToKmlColor(l.color, "ff");
      const fillCol = hexToKmlColor(l.color, "55");
      (l.geojson.features || []).forEach((f, idx) => {
        const g = f.geometry;
        if (!g) return;
        const pName = escapeXml(f.properties?.nome || f.properties?.name || `${l.name} ${idx + 1}`);
        let geomXml = "";
        if (g.type === "Polygon" && g.coordinates?.[0]) {
          const coords = g.coordinates[0].map((c) => `${c[0]},${c[1]},0`).join(" ");
          geomXml = `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
        } else if (g.type === "LineString" && g.coordinates) {
          const coords = g.coordinates.map((c) => `${c[0]},${c[1]},0`).join(" ");
          geomXml = `<LineString><coordinates>${coords}</coordinates></LineString>`;
        } else if (g.type === "Point" && g.coordinates) {
          geomXml = `<Point><coordinates>${g.coordinates[0]},${g.coordinates[1]},0</coordinates></Point>`;
        }
        if (geomXml) {
          placemarks.push(
            `<Placemark><name>${pName}</name><Style><LineStyle><color>${lineCol}</color><width>2.5</width></LineStyle><PolyStyle><color>${fillCol}</color></PolyStyle></Style>${geomXml}</Placemark>`
          );
        }
      });
    });

    const kml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>RedeRisco Pesquisador</name>\n` +
      placemarks.join("\n") +
      `\n</Document></kml>`;

    downloadTextFile(
      kml,
      `rederisco-pesquisador-${new Date().toISOString().slice(0, 10)}.kml`,
      "application/vnd.google-earth.kml+xml;charset=utf-8"
    );
    logResearcherAction("EXPORTACAO", "KML", `${placemarks.length} feição(ões)`);
    if (typeof showToast === "function") showToast(`KML exportado (${placemarks.length} feições)!`, false, 2600);
  }

  function downloadTextFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function escapeHtmlLocal(str) {
    return String(str === undefined || str === null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeXml(str) {
    return escapeHtmlLocal(str);
  }
})();
