/**
 * RedeRisco v5.0.0 — Suite GIS Completa da Área do Pesquisador
 * - Login nominal (Login + Senha) ou ADMIN_TOKEN direto
 * - Cadastro de novos pesquisadores exigindo ADMIN_TOKEN (hash SHA-256 + salt no servidor)
 * - Auditoria nominal automática na aba AuditLog (visível no Dashboard Privado Admin)
 * - 4 Basemaps: Satélite + Ruas, Mapa de Ruas, Topográfico/Relevo, Cinza Cartográfico
 * - Sobreposição: Shapefile (.zip), KML, KMZ e GeoJSON
 * - Desenho de Polígonos (área + perímetro), Linhas/Medição (distância) e Pontos de Campo
 * - Geoprocessamento: Buffer (m), Análise Ponto-em-Polígono (densidade), Envoltória Convexa, Centróide, Mancha (Heatmap), Grade WGS84 e Cursor WGS84/GMS/UTM 25S
 * - Legenda interativa no mapa + Exportação em JPEG, PNG (HD), PDF, GeoJSON e KML
 */
(function () {
  const RESEARCHER_SESSION_KEY = "rederisco_researcher_session";
  const LAYER_PALETTE = ["#f59e0b", "#06b6d4", "#a855f7", "#10b981", "#ef4444", "#3b82f6", "#ec4899"];

  let researcherSession = null;
  let resMap = null;
  let resBasemaps = {};
  let activeResBasemapKey = "satellite";
  let resCommLayerGroup = null;
  let resHeatLayer = null;
  let resGraticuleGroup = null;
  let resShowCommPoints = true;
  let resShowHeat = false;
  let resShowGrid = false;

  // Camadas importadas, desenhadas ou geradas por geoprocessamento
  let resLayers = [];
  let resLayerSeq = 1;
  let lastAnalysisSummaryHtml = "";

  // Modo de desenho: null | "polygon" | "line" | "point"
  let drawMode = null;
  let drawVertices = [];
  let drawPreviewGroup = null;

  document.addEventListener("DOMContentLoaded", () => {
    initResearcherEntryAndAuth();
    initResearcherToolbarAndSidebar();
  });

  // ============================================================================
  // 1. AUTENTICAÇÃO E CADASTRO DE PESQUISADORES (EXIGE ADMIN_TOKEN NO CADASTRO)
  // ============================================================================
  function initResearcherEntryAndAuth() {
    const entryBtn = document.getElementById("btn-open-researcher-entry");
    const authModal = document.getElementById("researcher-auth-modal");
    const closeAuthBtn = document.getElementById("btn-close-researcher-auth");
    const cancelAuthBtn = document.getElementById("btn-cancel-researcher-auth");
    const cancelRegBtn = document.getElementById("btn-cancel-researcher-reg");
    const tabLogin = document.getElementById("tab-res-login");
    const tabReg = document.getElementById("tab-res-register");
    const loginForm = document.getElementById("researcher-auth-form");
    const regForm = document.getElementById("researcher-register-form");
    const errEl = document.getElementById("researcher-auth-error");
    const regStatusEl = document.getElementById("researcher-reg-status");

    if (!entryBtn || !authModal || !loginForm) return;

    const switchAuthTab = (tab) => {
      tabLogin?.classList.toggle("active", tab === "login");
      tabReg?.classList.toggle("active", tab === "register");
      loginForm.classList.toggle("hidden", tab !== "login");
      regForm?.classList.toggle("hidden", tab !== "register");
      errEl?.classList.add("hidden");
      regStatusEl?.classList.add("hidden");
    };

    tabLogin?.addEventListener("click", () => switchAuthTab("login"));
    tabReg?.addEventListener("click", () => switchAuthTab("register"));

    const closeAuth = () => {
      authModal.classList.add("hidden");
      errEl?.classList.add("hidden");
      regStatusEl?.classList.add("hidden");
    };

    entryBtn.addEventListener("click", () => {
      const hubOverlay = document.getElementById("hub-menu-overlay");
      if (hubOverlay) hubOverlay.classList.add("hidden");
      document.getElementById("btn-open-hub-menu")?.setAttribute("aria-expanded", "false");

      const restored = loadSavedResearcherSession();
      if (restored) {
        researcherSession = restored;
        openResearcherWorkspace();
        return;
      }

      switchAuthTab("login");
      document.getElementById("input-researcher-token").value = "";
      authModal.classList.remove("hidden");
      setTimeout(() => document.getElementById("input-researcher-login")?.focus(), 80);
    });

    closeAuthBtn?.addEventListener("click", closeAuth);
    cancelAuthBtn?.addEventListener("click", closeAuth);
    cancelRegBtn?.addEventListener("click", closeAuth);
    authModal.addEventListener("click", (e) => {
      if (e.target === authModal) closeAuth();
    });

    // Submit Login
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const login = (document.getElementById("input-researcher-login")?.value || "").trim().toLowerCase();
      const token = (document.getElementById("input-researcher-token")?.value || "").trim();
      if (!token) {
        errEl.textContent = "Informe sua senha ou ADMIN_TOKEN.";
        errEl.classList.remove("hidden");
        return;
      }

      const submitBtn = document.getElementById("btn-submit-researcher-auth");
      submitBtn.disabled = true;
      submitBtn.textContent = "Validando...";
      errEl.classList.add("hidden");

      try {
        const profile = await authenticateResearcherToken(token, login);
        researcherSession = {
          token,
          login: profile.login || login,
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
        errEl.textContent = err.message || "Credenciais inválidas.";
        errEl.classList.remove("hidden");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Entrar";
      }
    });

    // Submit Cadastro (EXIGE ADMIN_TOKEN!)
    regForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nome = (document.getElementById("reg-res-nome")?.value || "").trim();
      const cargo = (document.getElementById("reg-res-cargo")?.value || "").trim() || "Pesquisador GEOTEC";
      const login = (document.getElementById("reg-res-login")?.value || "").trim().toLowerCase();
      const senha = document.getElementById("reg-res-senha")?.value || "";
      const adminToken = (document.getElementById("reg-res-admin-token")?.value || "").trim();

      const setRegMsg = (msg, type) => {
        regStatusEl.textContent = msg;
        regStatusEl.className = "form-status " + type;
      };

      if (nome.length < 2) return setRegMsg("Informe o nome completo do pesquisador.", "error");
      if (!/^[a-z0-9._-]{3,30}$/.test(login)) {
        return setRegMsg("Login inválido (use 3 a 30 caracteres sem espaços).", "error");
      }
      if (senha.length < 6) return setRegMsg("A senha deve ter no mínimo 6 caracteres.", "error");
      if (!adminToken) return setRegMsg("Informe o ADMIN_TOKEN da coordenação para autorizar o cadastro.", "error");

      const btn = document.getElementById("btn-submit-researcher-reg");
      btn.disabled = true;
      btn.textContent = "Cadastrando...";
      setRegMsg("Validando autorização da coordenação...", "info");

      try {
        const endpoint = typeof APPS_SCRIPT_URL === "string" ? APPS_SCRIPT_URL : "";
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "researcher_register",
            admin_token: adminToken,
            nome,
            cargo,
            login,
            senha
          })
        });
        if (!res.ok) throw new Error("Erro HTTP " + res.status);
        const data = await res.json();
        if (data.status !== "ok") {
          const rawErr = String(data.message || "");
          if (rawErr.toLowerCase().includes("coordenadas") || rawErr.toLowerCase().includes("endereço")) {
            throw new Error(
              "Seu Google Apps Script ainda está na versão antiga! Cole o novo Code.gs no Apps Script e publique uma Nova versão (Implantar → Gerenciar implantações → ✏️ → Nova versão)."
            );
          }
          throw new Error(rawErr || "Falha no cadastro.");
        }

        regForm.reset();
        setRegMsg(data.message || `Pesquisador "${nome}" cadastrado! Já pode entrar na aba Entrar.`, "success");
        document.getElementById("input-researcher-login").value = login;
        setTimeout(() => switchAuthTab("login"), 1800);
      } catch (err) {
        setRegMsg(err.message || "Não foi possível cadastrar.", "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Cadastrar Pesquisador";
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

  async function authenticateResearcherToken(token, login) {
    const endpoint = typeof APPS_SCRIPT_URL === "string" ? APPS_SCRIPT_URL : "";
    if (!endpoint || endpoint.includes("COLE_AQUI")) {
      throw new Error("Apps Script não configurado.");
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "researcher_auth", login: login || "", token })
    });
    if (!res.ok) throw new Error("Erro HTTP " + res.status);
    const data = await res.json();
    if (data && data.status === "ok" && data.authenticated) {
      return data;
    }

    // Fallback compatível caso o Code.gs ainda esteja na versão anterior (valida ADMIN_TOKEN via admin_auth)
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
        return { nome: "Coordenação", cargo: "Admin RedeRisco", login: "admin", is_admin: true };
      }
      throw new Error(data2?.message || "Credenciais inválidas.");
    }

    throw new Error(msg || "Login ou senha inválidos.");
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
      while (ul.children.length > 25) ul.removeChild(ul.lastChild);
    }

    const endpoint = typeof APPS_SCRIPT_URL === "string" ? APPS_SCRIPT_URL : "";
    if (researcherSession?.token && endpoint && !endpoint.includes("COLE_AQUI")) {
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "researcher_log",
          login: researcherSession.login || "",
          token: researcherSession.token,
          evento,
          camada: camada || "",
          detalhe: detalhe || ""
        })
      }).catch(() => {});
    }
  }

  // ============================================================================
  // 2. WORKSPACE GIS + 4 BASEMAPS + GRADE WGS84 + CURSOR WGS84/GMS/UTM 25S
  // ============================================================================
  function openResearcherWorkspace() {
    const overlay = document.getElementById("researcher-overlay");
    if (!overlay) return;

    const greetEl = document.getElementById("researcher-greeting-pill");
    const roleEl = document.getElementById("researcher-role-sub");
    if (greetEl) greetEl.textContent = `Olá, ${researcherSession?.nome || "Pesquisador"}!`;
    if (roleEl) {
      roleEl.textContent = `${researcherSession?.cargo || "GEOTEC"} • Suite GIS Completa`;
    }

    overlay.classList.remove("hidden");
    initResearcherMap();
    renderCommunityOverlayInResearcher();
    renderResearcherMapLegend();
    refreshBufferTargetSelect();
    logResearcherAction("ACESSO", "Suite GIS aberta", researcherSession?.cargo || "");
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

    const esriSat = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, crossOrigin: "anonymous", attribution: "Esri" }
    );
    const esriRoads = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, opacity: 0.92, crossOrigin: "anonymous" }
    );
    const esriStreet = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, crossOrigin: "anonymous", attribution: "Esri" }
    );
    const esriTopo = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, crossOrigin: "anonymous", attribution: "Esri Topo" }
    );
    const esriGrayBase = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 16, crossOrigin: "anonymous", attribution: "Esri Gray" }
    );
    const esriGrayRef = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 16, crossOrigin: "anonymous" }
    );

    resBasemaps = {
      satellite: L.layerGroup([esriSat, esriRoads]),
      street: esriStreet,
      topo: esriTopo,
      gray: L.layerGroup([esriGrayBase, esriGrayRef])
    };
    resBasemaps.satellite.addTo(resMap);
    activeResBasemapKey = "satellite";

    resCommLayerGroup = L.layerGroup().addTo(resMap);
    resGraticuleGroup = L.layerGroup().addTo(resMap);
    drawPreviewGroup = L.layerGroup().addTo(resMap);

    resMap.on("mousemove", (e) => updateCoordStatusBar(e.latlng.lat, e.latlng.lng));
    resMap.on("moveend zoomend", () => {
      const c = resMap.getCenter();
      updateCoordStatusBar(c.lat, c.lng);
      if (resShowGrid) drawGraticuleOverlay();
    });

    resMap.on("click", (e) => {
      updateCoordStatusBar(e.latlng.lat, e.latlng.lng);
      if (!drawMode) return;
      if (drawMode === "point") {
        drawVertices = [[e.latlng.lat, e.latlng.lng]];
        updateDrawPreview();
        return;
      }
      drawVertices.push([e.latlng.lat, e.latlng.lng]);
      updateDrawPreview();
    });

    updateCoordStatusBar(initCenter[0], initCenter[1]);
    setTimeout(() => resMap.invalidateSize(), 150);
  }

  function setResearcherBasemap(key) {
    if (!resMap || !resBasemaps[key] || key === activeResBasemapKey) return;
    if (resBasemaps[activeResBasemapKey]) resMap.removeLayer(resBasemaps[activeResBasemapKey]);
    resBasemaps[key].addTo(resMap);
    activeResBasemapKey = key;
  }

  function updateCoordStatusBar(lat, lng) {
    const el = document.getElementById("res-coord-status");
    if (!el || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const utm = latLngToUtm25S(lat, lng);
    const dms = `${toDms(lat, true)} ${toDms(lng, false)}`;
    el.textContent = `WGS84: ${lat.toFixed(5)}, ${lng.toFixed(5)} • ${dms} • UTM 25S: ${utm.e}E ${utm.n}N`;
  }

  function toDms(deg, isLat) {
    const hemi = isLat ? (deg >= 0 ? "N" : "S") : deg >= 0 ? "E" : "W";
    const abs = Math.abs(deg);
    const d = Math.floor(abs);
    const mFloat = (abs - d) * 60;
    const m = Math.floor(mFloat);
    const s = Math.round((mFloat - m) * 60);
    return `${d}°${String(m).padStart(2, "0")}'${String(s).padStart(2, "0")}"${hemi}`;
  }

  /**
   * Conversão WGS84 -> UTM Zona 25S (SIRGAS 2000 / Recife e RMR — Meridiano Central -33°).
   */
  function latLngToUtm25S(latDeg, lngDeg) {
    const a = 6378137.0;
    const f = 1 / 298.257223563;
    const k0 = 0.9996;
    const e2 = 2 * f - f * f;
    const ep2 = e2 / (1 - e2);
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lngDeg * Math.PI) / 180;
    const lon0 = (-33 * Math.PI) / 180;

    const sinL = Math.sin(lat);
    const cosL = Math.cos(lat);
    const tanL = Math.tan(lat);

    const N = a / Math.sqrt(1 - e2 * sinL * sinL);
    const T = tanL * tanL;
    const C = ep2 * cosL * cosL;
    const A = cosL * (lon - lon0);

    const M =
      a *
      ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * lat -
        ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * lat) +
        ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * lat) -
        ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * lat));

    const easting =
      500000 +
      k0 * N * (A + ((1 - T + C) * Math.pow(A, 3)) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5)) / 120);
    const northing =
      (latDeg < 0 ? 10000000 : 0) +
      k0 *
        (M +
          N *
            tanL *
            ((A * A) / 2 +
              ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
              ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6)) / 720));

    return { e: Math.round(easting), n: Math.round(northing) };
  }

  function drawGraticuleOverlay() {
    if (!resMap || !resGraticuleGroup) return;
    resGraticuleGroup.clearLayers();
    if (!resShowGrid) return;

    const bounds = resMap.getBounds();
    const zoom = resMap.getZoom();
    const step = zoom >= 16 ? 0.002 : zoom >= 14 ? 0.005 : zoom >= 12 ? 0.02 : 0.05;

    const minLat = Math.floor(bounds.getSouth() / step) * step;
    const maxLat = Math.ceil(bounds.getNorth() / step) * step;
    const minLng = Math.floor(bounds.getWest() / step) * step;
    const maxLng = Math.ceil(bounds.getEast() / step) * step;

    const lineStyle = { color: "#94a3b8", weight: 1, opacity: 0.45, dashArray: "4,4", interactive: false };

    for (let lat = minLat; lat <= maxLat; lat += step) {
      L.polyline([[lat, minLng], [lat, maxLng]], lineStyle).addTo(resGraticuleGroup);
    }
    for (let lng = minLng; lng <= maxLng; lng += step) {
      L.polyline([[minLat, lng], [maxLat, lng]], lineStyle).addTo(resGraticuleGroup);
    }
  }

  function getCommunityPointsValid() {
    const pts = typeof allPoints !== "undefined" && Array.isArray(allPoints) ? allPoints : [];
    return pts.filter((p) => Number.isFinite(parseFloat(p.latitude)) && Number.isFinite(parseFloat(p.longitude)));
  }

  function renderCommunityOverlayInResearcher() {
    if (!resMap || !resCommLayerGroup) return;
    resCommLayerGroup.clearLayers();
    if (resHeatLayer && resMap.hasLayer(resHeatLayer)) {
      resMap.removeLayer(resHeatLayer);
      resHeatLayer = null;
    }

    if (resShowCommPoints) {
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

      getCommunityPointsValid().forEach((p) => {
        const lat = parseFloat(p.latitude);
        const lng = parseFloat(p.longitude);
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

    if (resShowHeat && typeof createManchaCanvasLayer === "function") {
      const coords = getCommunityPointsValid().map((p) => [parseFloat(p.latitude), parseFloat(p.longitude)]);
      if (coords.length) {
        resHeatLayer = createManchaCanvasLayer(coords).addTo(resMap);
      }
    }

    renderResearcherMapLegend();
  }

  // ============================================================================
  // 3. TOOLBAR, IMPORTAÇÃO, DESENHO (POLÍGONO / LINHA / PONTO) E LEGENDA
  // ============================================================================
  function initResearcherToolbarAndSidebar() {
    const overlay = document.getElementById("researcher-overlay");
    const sidebar = document.getElementById("researcher-sidebar");

    document.getElementById("btn-close-researcher")?.addEventListener("click", () => {
      cancelGeometryDrawing();
      overlay?.classList.add("hidden");
    });

    document.getElementById("btn-researcher-logout")?.addEventListener("click", () => {
      cancelGeometryDrawing();
      researcherSession = null;
      try { sessionStorage.removeItem(RESEARCHER_SESSION_KEY); } catch (_) {}
      overlay?.classList.add("hidden");
      if (typeof showToast === "function") showToast("Sessão de pesquisador encerrada.", false, 2200);
    });

    document.getElementById("select-res-basemap")?.addEventListener("change", (e) => {
      setResearcherBasemap(e.target.value);
    });

    document.getElementById("btn-res-toggle-points")?.addEventListener("click", (e) => {
      resShowCommPoints = !resShowCommPoints;
      e.target.classList.toggle("active", resShowCommPoints);
      renderCommunityOverlayInResearcher();
    });

    document.getElementById("btn-res-toggle-heat")?.addEventListener("click", (e) => {
      resShowHeat = !resShowHeat;
      e.target.classList.toggle("active", resShowHeat);
      renderCommunityOverlayInResearcher();
    });

    document.getElementById("btn-res-toggle-grid")?.addEventListener("click", (e) => {
      resShowGrid = !resShowGrid;
      e.target.classList.toggle("active", resShowGrid);
      drawGraticuleOverlay();
    });

    document.getElementById("btn-toggle-res-legend")?.addEventListener("click", () => {
      const leg = document.getElementById("res-map-legend");
      const chev = document.getElementById("res-legend-chev");
      const collapsed = leg?.classList.toggle("collapsed");
      if (chev) chev.textContent = collapsed ? "▸" : "▾";
    });

    document.getElementById("btn-res-toggle-drawer")?.addEventListener("click", () => {
      document.getElementById("researcher-layers-dock")?.classList.remove("open");
      sidebar?.classList.toggle("open");
    });

    document.getElementById("btn-res-toggle-layers-dock")?.addEventListener("click", () => {
      sidebar?.classList.remove("open");
      document.getElementById("researcher-layers-dock")?.classList.toggle("open");
    });

    document.getElementById("btn-close-attr")?.addEventListener("click", () => {
      document.getElementById("res-attr-panel")?.classList.add("hidden");
    });

    document.getElementById("res-focus-community")?.addEventListener("change", (e) => {
      const id = e.target.value;
      if (!id || !resMap || typeof COMMUNITIES !== "object" || !COMMUNITIES[id]) return;
      resMap.flyTo(COMMUNITIES[id].center, COMMUNITIES[id].zoom || 15, { duration: 0.55 });
      e.target.value = "";
    });

    document.getElementById("input-res-file")?.addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        await importSpatialFile(file);
      }
      e.target.value = "";
    });

    // Desenho: Polígono, Linha/Medir, Ponto
    document.getElementById("btn-res-draw-poly")?.addEventListener("click", () => toggleDrawMode("polygon"));
    document.getElementById("btn-res-draw-line")?.addEventListener("click", () => toggleDrawMode("line"));
    document.getElementById("btn-res-draw-point")?.addEventListener("click", () => toggleDrawMode("point"));

    document.getElementById("btn-res-poly-undo")?.addEventListener("click", () => {
      if (drawVertices.length > 0) {
        drawVertices.pop();
        updateDrawPreview();
      }
    });
    document.getElementById("btn-res-poly-cancel")?.addEventListener("click", cancelGeometryDrawing);
    document.getElementById("btn-res-poly-finish")?.addEventListener("click", finishGeometryDrawing);

    // Geoprocessamento: Buffer, Ponto-em-Polígono, Envoltória Convexa, Centróide, Mesclar, Bounding Box
    document.getElementById("btn-res-run-buffer")?.addEventListener("click", runSpatialBufferTool);
    document.getElementById("btn-res-point-in-poly")?.addEventListener("click", runPointInPolygonAnalysis);
    document.getElementById("btn-res-convex-hull")?.addEventListener("click", runConvexHullTool);
    document.getElementById("btn-res-centroid")?.addEventListener("click", runCentroidTool);
    document.getElementById("btn-res-merge-layers")?.addEventListener("click", runMergeVisibleLayersTool);
    document.getElementById("btn-res-bbox-layer")?.addEventListener("click", runBoundingBoxTool);
    document.getElementById("btn-res-clear-layers")?.addEventListener("click", clearAllResearcherLayers);

    // Exportações
    document.getElementById("btn-res-exp-jpg")?.addEventListener("click", () => exportMapImage("image/jpeg", "jpg"));
    document.getElementById("btn-res-exp-png")?.addEventListener("click", () => exportMapImage("image/png", "png"));
    document.getElementById("btn-res-exp-pdf")?.addEventListener("click", exportMapPdf);
    document.getElementById("btn-res-exp-geojson")?.addEventListener("click", exportCombinedGeoJSON);
    document.getElementById("btn-res-exp-kml")?.addEventListener("click", exportCombinedKML);
  }

  function toggleDrawMode(mode) {
    if (drawMode === mode) {
      cancelGeometryDrawing();
      return;
    }
    drawMode = mode;
    drawVertices = [];
    document.getElementById("res-draw-bar")?.classList.remove("hidden");
    document.getElementById("researcher-sidebar")?.classList.remove("open");

    const titleEl = document.getElementById("res-draw-mode-title");
    const nameInput = document.getElementById("input-poly-name");
    if (mode === "polygon") {
      if (titleEl) titleEl.textContent = "Desenhando Polígono:";
      if (nameInput) nameInput.value = `Polígono ${resLayerSeq}`;
    } else if (mode === "line") {
      if (titleEl) titleEl.textContent = "Medindo Linha / Transecto:";
      if (nameInput) nameInput.value = `Transecto ${resLayerSeq}`;
    } else {
      if (titleEl) titleEl.textContent = "Marcando Ponto de Campo:";
      if (nameInput) nameInput.value = `Ponto Campo ${resLayerSeq}`;
    }
    updateDrawPreview();
  }

  function cancelGeometryDrawing() {
    drawMode = null;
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

    if (drawMode === "line" && drawVertices.length >= 2) {
      L.polyline(drawVertices, { color, weight: 3, dashArray: "6,5" }).addTo(drawPreviewGroup);
    } else if (drawMode === "polygon") {
      if (drawVertices.length >= 2) L.polyline(drawVertices, { color, weight: 2.5, dashArray: "6,5" }).addTo(drawPreviewGroup);
      if (drawVertices.length >= 3) L.polygon(drawVertices, { color, weight: 2.5, fillColor: color, fillOpacity: 0.25 }).addTo(drawPreviewGroup);
    }

    const statsEl = document.getElementById("res-draw-stats");
    if (!statsEl) return;

    if (drawMode === "point") {
      if (!drawVertices.length) {
        statsEl.textContent = "Toque no mapa para marcar a coordenada do ponto de campo";
      } else {
        const [lat, lng] = drawVertices[0];
        const utm = latLngToUtm25S(lat, lng);
        statsEl.textContent = `WGS84: ${lat.toFixed(5)}, ${lng.toFixed(5)} • UTM 25S: ${utm.e}E ${utm.n}N`;
      }
    } else if (drawMode === "line") {
      if (drawVertices.length < 2) {
        statsEl.textContent = `${drawVertices.length} ponto(s) — marque ao menos 2 pontos para medir distância`;
      } else {
        const dist = computePolylineLengthM(drawVertices);
        statsEl.textContent = `${drawVertices.length} vértices • Extensão total: ${formatPerimeterText(dist)}`;
      }
    } else {
      if (drawVertices.length < 3) {
        statsEl.textContent = `${drawVertices.length} vértice(s) — marque ao menos 3 pontos para fechar o polígono`;
      } else {
        const area = computeSphericalPolygonAreaM2(drawVertices);
        const perim = computePolygonPerimeterM(drawVertices);
        statsEl.textContent = `${drawVertices.length} vértices • Área: ${formatAreaText(area)} • Perímetro: ${formatPerimeterText(perim)}`;
      }
    }
  }

  function finishGeometryDrawing() {
    const color = document.getElementById("input-poly-color")?.value || "#e67e22";
    const name = (document.getElementById("input-poly-name")?.value || "").trim() || `Geometria ${resLayerSeq}`;
    const who = researcherSession?.nome || "Pesquisador";

    if (drawMode === "point") {
      if (!drawVertices.length) return showToastSafe("Toque no mapa para marcar o ponto.", true);
      const [lat, lng] = drawVertices[0];
      const utm = latLngToUtm25S(lat, lng);
      const geojson = {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { nome: name, autor: who, lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), utm_25s: `${utm.e}E ${utm.n}N`, criado_em: new Date().toISOString() },
            geometry: { type: "Point", coordinates: [lng, lat] }
          }
        ]
      };
      cancelGeometryDrawing();
      addResearcherLayer({ name, sourceType: "Ponto Campo", geojson, color, opacity: 0.9 });
      logResearcherAction("PONTO_CAMPO", name, `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      showToastSafe(`Ponto "${name}" salvo no mapa!`, false);
      return;
    }

    if (drawMode === "line") {
      if (drawVertices.length < 2) return showToastSafe("Marque ao menos 2 pontos para a linha.", true);
      const distM = computePolylineLengthM(drawVertices);
      const geojson = {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { nome: name, autor: who, extensao_m: Math.round(distM), criado_em: new Date().toISOString() },
            geometry: { type: "LineString", coordinates: drawVertices.map(([la, ln]) => [ln, la]) }
          }
        ]
      };
      cancelGeometryDrawing();
      addResearcherLayer({ name, sourceType: "Linha / Medição", geojson, color, opacity: 0.2, perimeterM: distM });
      logResearcherAction("MEDICAO_LINHA", name, formatPerimeterText(distM));
      showToastSafe(`Linha "${name}" criada (${formatPerimeterText(distM)})!`, false);
      return;
    }

    // Polygon
    if (drawVertices.length < 3) return showToastSafe("Marque ao menos 3 pontos para fechar o polígono.", true);
    const areaM2 = computeSphericalPolygonAreaM2(drawVertices);
    const perimeterM = computePolygonPerimeterM(drawVertices);
    const ringLngLat = drawVertices.map(([lat, lng]) => [lng, lat]);
    ringLngLat.push(ringLngLat[0]);

    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { nome: name, autor: who, area_m2: Math.round(areaM2), perimetro_m: Math.round(perimeterM), criado_em: new Date().toISOString() },
          geometry: { type: "Polygon", coordinates: [ringLngLat] }
        }
      ]
    };

    cancelGeometryDrawing();
    addResearcherLayer({ name, sourceType: "Polígono", geojson, color, opacity: 0.3, areaM2, perimeterM });
    logResearcherAction("POLIGONO", name, `${formatAreaText(areaM2)} • ${formatPerimeterText(perimeterM)}`);
    showToastSafe(`Polígono "${name}" criado (${formatAreaText(areaM2)})!`, false);
  }

  // ============================================================================
  // 4. ANÁLISE ESPACIAL REAL: BUFFER, PONTO-EM-POLÍGONO, CONVEX HULL E CENTRÓIDE
  // ============================================================================
  function refreshBufferTargetSelect() {
    const sel = document.getElementById("select-buffer-target");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="__comm_points__">Pontos da Comunidade Ativa</option>';
    resLayers.forEach((l) => {
      const opt = document.createElement("option");
      opt.value = l.id;
      opt.textContent = `${l.name} (${l.sourceType})`;
      sel.appendChild(opt);
    });
    if (prev && Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
  }

  function createGeodesicCircleRing(lat, lng, radiusM, steps = 28) {
    const ring = [];
    const latRad = (lat * Math.PI) / 180;
    const dLat = radiusM / 111320;
    const dLng = radiusM / (111320 * Math.max(0.15, Math.cos(latRad)));
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * 2 * Math.PI;
      ring.push([lng + Math.cos(ang) * dLng, lat + Math.sin(ang) * dLat]);
    }
    return ring;
  }

  function runSpatialBufferTool() {
    const targetId = document.getElementById("select-buffer-target")?.value || "__comm_points__";
    const radiusM = Math.max(10, Math.min(5000, Number(document.getElementById("input-buffer-meters")?.value || 100)));
    const features = [];
    let label = "";

    if (targetId === "__comm_points__") {
      const pts = getCommunityPointsValid();
      if (!pts.length) return showToastSafe("Nenhum ponto georreferenciado disponível.", true);
      label = `Buffer ${radiusM}m (Ocorrências)`;
      pts.forEach((p, i) => {
        const lat = parseFloat(p.latitude);
        const lng = parseFloat(p.longitude);
        features.push({
          type: "Feature",
          properties: { origem: p.endereco || p.id || `Ponto ${i + 1}`, raio_m: radiusM },
          geometry: { type: "Polygon", coordinates: [createGeodesicCircleRing(lat, lng, radiusM, 24)] }
        });
      });
    } else {
      const layer = resLayers.find((l) => l.id === targetId);
      if (!layer) return showToastSafe("Selecione uma camada válida para gerar o Buffer.", true);
      label = `Buffer ${radiusM}m (${layer.name})`;
      (layer.geojson.features || []).forEach((f) => {
        const g = f.geometry;
        if (!g) return;
        const ptsToBuffer = [];
        if (g.type === "Point") ptsToBuffer.push(g.coordinates);
        else if (g.type === "LineString") g.coordinates.forEach((c) => ptsToBuffer.push(c));
        else if (g.type === "Polygon" && g.coordinates[0]) {
          // Calcula centróide + raio equivalente + buffer
          const ring = g.coordinates[0];
          let cx = 0, cy = 0;
          ring.forEach((c) => { cx += c[0]; cy += c[1]; });
          cx /= ring.length; cy /= ring.length;
          const expanded = ring.map(([lng, lat]) => {
            const dx = lng - cx, dy = lat - cy;
            const distDeg = Math.sqrt(dx * dx + dy * dy) || 0.0001;
            const dLat = radiusM / 111320;
            const dLng = radiusM / (111320 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
            return [lng + (dx / distDeg) * dLng, lat + (dy / distDeg) * dLat];
          });
          features.push({
            type: "Feature",
            properties: { origem: layer.name, raio_m: radiusM },
            geometry: { type: "Polygon", coordinates: [expanded] }
          });
        }
        ptsToBuffer.forEach(([lng, lat]) => {
          features.push({
            type: "Feature",
            properties: { origem: layer.name, raio_m: radiusM },
            geometry: { type: "Polygon", coordinates: [createGeodesicCircleRing(lat, lng, radiusM, 24)] }
          });
        });
      });
    }

    if (!features.length) return showToastSafe("Não foi possível gerar buffer para essa camada.", true);
    addResearcherLayer({
      name: label,
      sourceType: `Buffer ${radiusM}m`,
      geojson: { type: "FeatureCollection", features },
      color: "#06b6d4",
      opacity: 0.22
    });
    logResearcherAction("BUFFER", label, `${features.length} feição(ões)`);
    showToastSafe(`${label} gerado com sucesso!`, false);
  }

  function isPointInRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function runPointInPolygonAnalysis() {
    const polyLayers = resLayers.filter(
      (l) =>
        l.visible &&
        (l.geojson.features || []).some((f) => f.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"))
    );
    if (!polyLayers.length) {
      return showToastSafe("Desenhe ou importe ao menos 1 polígono visível para analisar ocorrências dentro dele.", true);
    }

    const pts = getCommunityPointsValid();
    const lines = [];

    polyLayers.forEach((l) => {
      const rings = [];
      let totalAreaM2 = l.areaM2 || 0;
      (l.geojson.features || []).forEach((f) => {
        const g = f.geometry;
        if (g?.type === "Polygon" && g.coordinates?.[0]) {
          rings.push(g.coordinates[0]);
          if (!l.areaM2) totalAreaM2 += computeSphericalPolygonAreaM2(g.coordinates[0].map(([ln, la]) => [la, ln]));
        } else if (g?.type === "MultiPolygon") {
          g.coordinates.forEach((p) => {
            if (p?.[0]) {
              rings.push(p[0]);
              if (!l.areaM2) totalAreaM2 += computeSphericalPolygonAreaM2(p[0].map(([ln, la]) => [la, ln]));
            }
          });
        }
      });

      const insidePts = pts.filter((p) => {
        const lat = parseFloat(p.latitude);
        const lng = parseFloat(p.longitude);
        return rings.some((r) => isPointInRing(lng, lat, r));
      });

      const areaKm2 = totalAreaM2 / 1000000;
      const density = areaKm2 > 0 ? (insidePts.length / areaKm2).toFixed(1) : "--";
      lines.push(
        `<strong>${escapeHtmlLocal(l.name)}</strong>: <strong>${insidePts.length}</strong> ocorrência(s) dentro ` +
          `(${formatAreaText(totalAreaM2)} • Densidade: <strong>${density} pts/km²</strong>)`
      );
    });

    const box = document.getElementById("res-analysis-output");
    lastAnalysisSummaryHtml = lines.join("<br/>");
    if (box) {
      box.innerHTML = `<strong>Análise Ponto-em-Polígono:</strong><br/>${lastAnalysisSummaryHtml}`;
      box.classList.remove("hidden");
    }
    logResearcherAction("PONTO_EM_POLIGONO", `${polyLayers.length} polígono(s)`, `${pts.length} pts avaliados`);
    showToastSafe("Análise Ponto-em-Polígono concluída!", false);
  }

  function runConvexHullTool() {
    const pts = getCommunityPointsValid().map((p) => [parseFloat(p.longitude), parseFloat(p.latitude)]);
    if (pts.length < 3) return showToastSafe("É preciso ao menos 3 pontos para calcular a Envoltória Convexa.", true);

    pts.sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    upper.pop();
    lower.pop();
    const hull = lower.concat(upper);
    if (hull.length < 3) return showToastSafe("Pontos colineares — não formam área convexa.", true);

    const closed = hull.concat([hull[0]]);
    const latLngs = hull.map(([ln, la]) => [la, ln]);
    const areaM2 = computeSphericalPolygonAreaM2(latLngs);
    const perimM = computePolygonPerimeterM(latLngs);

    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { nome: "Envoltória Convexa", pontos_base: pts.length, area_m2: Math.round(areaM2), perimetro_m: Math.round(perimM) },
          geometry: { type: "Polygon", coordinates: [closed] }
        }
      ]
    };

    addResearcherLayer({ name: "Envoltória Convexa", sourceType: "Convex Hull", geojson, color: "#a855f7", opacity: 0.2, areaM2, perimeterM: perimM });
    logResearcherAction("ENVOLTORIA_CONVEXA", "Convex Hull", formatAreaText(areaM2));
    showToastSafe(`Envoltória Convexa gerada (${formatAreaText(areaM2)})!`, false);
  }

  function runCentroidTool() {
    const pts = getCommunityPointsValid();
    if (!pts.length) return showToastSafe("Nenhum ponto disponível para calcular o centróide.", true);

    let sumLat = 0, sumLng = 0;
    pts.forEach((p) => { sumLat += parseFloat(p.latitude); sumLng += parseFloat(p.longitude); });
    const cLat = sumLat / pts.length;
    const cLng = sumLng / pts.length;
    const utm = latLngToUtm25S(cLat, cLng);

    const geojson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { nome: "Centróide Médio", pontos_base: pts.length, lat: Number(cLat.toFixed(6)), lng: Number(cLng.toFixed(6)), utm_25s: `${utm.e}E ${utm.n}N` },
          geometry: { type: "Point", coordinates: [cLng, cLat] }
        }
      ]
    };

    addResearcherLayer({ name: "Centróide das Ocorrências", sourceType: "Centróide", geojson, color: "#ec4899", opacity: 0.95 });
    const box = document.getElementById("res-analysis-output");
    if (box) {
      box.innerHTML = `<strong>Centróide Médio (${pts.length} pts):</strong><br/>WGS84: ${cLat.toFixed(5)}, ${cLng.toFixed(5)}<br/>UTM 25S: ${utm.e}E ${utm.n}N`;
      box.classList.remove("hidden");
    }
    logResearcherAction("CENTROIDE", "Centro Médio", `${cLat.toFixed(5)}, ${cLng.toFixed(5)}`);
    showToastSafe("Centróide geométrico calculado!", false);
  }

  // ============================================================================
  // 5. IMPORTAÇÃO (SHAPEFILE .ZIP / KML / KMZ / GEOJSON) E GERENCIADOR DE CAMADAS
  // ============================================================================
  async function importSpatialFile(file) {
    const lower = String(file.name || "").toLowerCase();
    try {
      let geojson = null;
      let sourceType = "GeoJSON";

      if (lower.endsWith(".zip")) {
        sourceType = "Shapefile";
        if (typeof window.shp !== "function") throw new Error("Biblioteca shpjs indisponível sem conexão.");
        const parsed = await window.shp(await file.arrayBuffer());
        geojson = normalizeToFeatureCollection(parsed);
      } else if (lower.endsWith(".kmz")) {
        sourceType = "KMZ";
        if (typeof window.JSZip === "undefined") throw new Error("Biblioteca JSZip indisponível.");
        const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
        const kmlEntry = Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith(".kml"));
        if (!kmlEntry) throw new Error("Nenhum arquivo .kml encontrado dentro do KMZ.");
        geojson = parseKmlTextToGeoJson(await kmlEntry.async("string"));
      } else if (lower.endsWith(".kml")) {
        sourceType = "KML";
        geojson = parseKmlTextToGeoJson(await file.text());
      } else if (lower.endsWith(".geojson") || lower.endsWith(".json")) {
        sourceType = "GeoJSON";
        geojson = normalizeToFeatureCollection(JSON.parse(await file.text()));
      } else {
        throw new Error("Formato não suportado. Use .zip (Shapefile), .kml, .kmz ou .geojson.");
      }

      if (!geojson || !geojson.features || geojson.features.length === 0) {
        throw new Error("Nenhuma geometria espacial encontrada no arquivo.");
      }

      const cleanName = file.name.replace(/\.[^.]+$/, "");
      addResearcherLayer({ name: cleanName, sourceType, geojson });
      logResearcherAction("IMPORTACAO", cleanName, `${sourceType} • ${geojson.features.length} feição(ões)`);
      showToastSafe(`Camada "${cleanName}" (${sourceType}) carregada!`, false);
    } catch (err) {
      showToastSafe(`Erro ao importar ${file.name}: ${err.message}`, true);
    }
  }

  function normalizeToFeatureCollection(obj) {
    if (!obj) return { type: "FeatureCollection", features: [] };
    if (Array.isArray(obj)) {
      const features = [];
      obj.forEach((item) => features.push(...normalizeToFeatureCollection(item).features));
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
        if (ring.length >= 3) features.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [ring] } });
      }
      const lines = pm.getElementsByTagName("LineString");
      for (let j = 0; j < lines.length; j++) {
        const coords = parseCoords(lines[j].getElementsByTagName("coordinates")[0]?.textContent);
        if (coords.length >= 2) features.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: coords } });
      }
      const pts = pm.getElementsByTagName("Point");
      for (let j = 0; j < pts.length; j++) {
        const coords = parseCoords(pts[j].getElementsByTagName("coordinates")[0]?.textContent);
        if (coords.length >= 1) features.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: coords[0] } });
      }
    }

    return { type: "FeatureCollection", features };
  }

  function runMergeVisibleLayersTool() {
    const active = resLayers.filter((l) => l.visible);
    if (active.length < 2) {
      return showToastSafe("Deixe pelo menos 2 camadas visíveis para mesclar.", true);
    }
    const mergedFeatures = [];
    active.forEach((l) => {
      (l.geojson.features || []).forEach((f) => {
        mergedFeatures.push({
          type: "Feature",
          properties: Object.assign({ camada_origem: l.name, tipo_origem: l.sourceType }, f.properties || {}),
          geometry: f.geometry
        });
      });
    });
    addResearcherLayer({
      name: `Mesclada (${active.length} camadas)`,
      sourceType: "Mescla GIS",
      geojson: { type: "FeatureCollection", features: mergedFeatures },
      color: "#10b981",
      opacity: 0.25
    });
    logResearcherAction("MESCLAR_CAMADAS", `${active.length} camadas`, `${mergedFeatures.length} feições`);
    showToastSafe(`Nova camada mesclada criada (${mergedFeatures.length} feições)!`, false);
  }

  function runBoundingBoxTool() {
    const active = resLayers.filter((l) => l.visible);
    let bounds = null;
    active.forEach((l) => {
      try {
        const b = l.leafletLayer.getBounds();
        if (b && b.isValid()) bounds = bounds ? bounds.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
      } catch (_) {}
    });
    if (!bounds) {
      const pts = getCommunityPointsValid();
      if (!pts.length) return showToastSafe("Nenhuma feição visível para gerar Bounding Box.", true);
      bounds = L.latLngBounds(pts.map((p) => [parseFloat(p.latitude), parseFloat(p.longitude)]));
    }
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const ring = [
      [sw.lng, sw.lat],
      [ne.lng, sw.lat],
      [ne.lng, ne.lat],
      [sw.lng, ne.lat],
      [sw.lng, sw.lat]
    ];
    const latLngs = [
      [sw.lat, sw.lng],
      [sw.lat, ne.lng],
      [ne.lat, ne.lng],
      [ne.lat, sw.lng]
    ];
    const areaM2 = computeSphericalPolygonAreaM2(latLngs);
    const perimM = computePolygonPerimeterM(latLngs);
    addResearcherLayer({
      name: "Bounding Box (Extensão)",
      sourceType: "Envelope GIS",
      geojson: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { nome: "Bounding Box", area_m2: Math.round(areaM2), perimetro_m: Math.round(perimM) },
            geometry: { type: "Polygon", coordinates: [ring] }
          }
        ]
      },
      color: "#3b82f6",
      opacity: 0.14,
      areaM2,
      perimeterM: perimM
    });
    logResearcherAction("BOUNDING_BOX", "Envelope", formatAreaText(areaM2));
    showToastSafe(`Bounding Box gerado (${formatAreaText(areaM2)})!`, false);
  }

  function clearAllResearcherLayers() {
    if (!resLayers.length) return;
    resLayers.forEach((l) => {
      if (resMap && resMap.hasLayer(l.leafletLayer)) resMap.removeLayer(l.leafletLayer);
    });
    resLayers = [];
    document.getElementById("res-attr-panel")?.classList.add("hidden");
    document.getElementById("res-analysis-output")?.classList.add("hidden");
    renderResearcherLayersList();
    renderResearcherMapLegend();
    refreshBufferTargetSelect();
    showToastSafe("Camadas do pesquisador limpas.", false);
  }

  function applyLayerStackZOrder() {
    if (!resMap) return;
    // Índice 0 na lista = TOPO no mapa (maior zIndex, igual QGIS/ArcGIS!)
    const total = resLayers.length;
    resLayers.forEach((l, idx) => {
      const z = 420 + (total - idx) * 10;
      const pane = resMap.getPane(l.paneName);
      if (pane) pane.style.zIndex = String(z);
    });
  }

  function moveResearcherLayer(layerId, delta) {
    const idx = resLayers.findIndex((x) => x.id === layerId);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= resLayers.length) return;
    const [moved] = resLayers.splice(idx, 1);
    resLayers.splice(targetIdx, 0, moved);
    applyLayerStackZOrder();
    renderResearcherLayersList();
    renderResearcherMapLegend();
  }

  function openAttributeTableForLayer(layer) {
    const panel = document.getElementById("res-attr-panel");
    const titleEl = document.getElementById("res-attr-title");
    const wrap = document.getElementById("res-attr-table-wrap");
    if (!panel || !wrap) return;

    const features = layer.geojson?.features || [];
    if (titleEl) titleEl.textContent = `Atributos: ${layer.name} (${features.length})`;

    const keysSet = new Set();
    features.slice(0, 60).forEach((f) => {
      Object.keys(f.properties || {}).forEach((k) => keysSet.add(k));
    });
    const keys = Array.from(keysSet).slice(0, 10);

    if (!keys.length) {
      wrap.innerHTML = '<div style="padding:10px;font-size:0.72rem;color:#94a3b8;">Esta camada não possui atributos tabulares.</div>';
    } else {
      const head = `<tr><th>#</th>${keys.map((k) => `<th>${escapeHtmlLocal(k)}</th>`).join("")}</tr>`;
      const rows = features
        .slice(0, 60)
        .map(
          (f, i) =>
            `<tr><td>${i + 1}</td>${keys
              .map((k) => `<td>${escapeHtmlLocal((f.properties || {})[k] ?? "")}</td>`)
              .join("")}</tr>`
        )
        .join("");
      wrap.innerHTML = `<table class="res-attr-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
    }
    panel.classList.remove("hidden");
  }

  function addResearcherLayer({ name, sourceType, geojson, color, opacity = 0.28, areaM2 = null, perimeterM = null }) {
    const id = "res-layer-" + resLayerSeq++;
    const paneName = "gis-pane-" + id;
    const chosenColor = color || LAYER_PALETTE[(resLayerSeq - 2) % LAYER_PALETTE.length];

    if (resMap && !resMap.getPane(paneName)) {
      resMap.createPane(paneName);
    }

    const leafletLayer = L.geoJSON(geojson, {
      pane: paneName,
      style: () => ({ color: chosenColor, weight: 2.6, opacity: 0.95, fillColor: chosenColor, fillOpacity: opacity }),
      pointToLayer: (feature, latlng) =>
        L.circleMarker(latlng, { pane: paneName, radius: 6.5, fillColor: chosenColor, color: "#ffffff", weight: 2, fillOpacity: 0.95 }),
      onEachFeature: (feature, layer) => {
        const lines = Object.entries(feature.properties || {})
          .slice(0, 7)
          .map(([k, v]) => `<strong>${escapeHtmlLocal(k)}:</strong> ${escapeHtmlLocal(v)}`);
        if (lines.length) layer.bindPopup(lines.join("<br/>"));
      }
    }).addTo(resMap);

    const entry = {
      id,
      paneName,
      name,
      sourceType,
      geojson,
      color: chosenColor,
      weight: 2.6,
      opacity,
      visible: true,
      areaM2,
      perimeterM,
      leafletLayer
    };
    // Insere no TOPO da pilha (igual QGIS: nova camada aparece por cima das anteriores!)
    resLayers.unshift(entry);
    applyLayerStackZOrder();

    try {
      const bounds = leafletLayer.getBounds();
      if (bounds && bounds.isValid()) resMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 17 });
    } catch (_) {}

    renderResearcherLayersList();
    renderResearcherMapLegend();
    refreshBufferTargetSelect();
    return entry;
  }

  function renderResearcherMapLegend() {
    const ul = document.getElementById("res-map-legend-items");
    if (!ul) return;
    const rows = [];
    if (resShowCommPoints) {
      rows.push('<li><span class="res-leg-swatch" style="background:#ef4444;border-radius:0;height:3px;"></span><span>Limites KML Oficiais</span></li>');
      rows.push('<li><span class="res-leg-swatch" style="background:#e67e22;border-radius:50%;"></span><span>Ocorrências RedeRisco</span></li>');
    }
    if (resShowHeat) {
      rows.push('<li><span class="res-leg-swatch" style="background:linear-gradient(90deg,#22c55e,#f59e0b,#dc2626);"></span><span>Mancha de Ocorrência</span></li>');
    }
    resLayers
      .filter((l) => l.visible)
      .forEach((l) => {
        const suffix = l.areaM2 !== null ? ` (${formatAreaText(l.areaM2)})` : l.perimeterM !== null ? ` (${formatPerimeterText(l.perimeterM)})` : "";
        rows.push(`<li><span class="res-leg-swatch" style="background:${l.color}"></span><span>${escapeHtmlLocal(l.name + suffix)}</span></li>`);
      });

    ul.innerHTML = rows.length ? rows.join("") : "<li>Nenhuma camada ativa</li>";
  }

  function renderResearcherLayersList() {
    const ul = document.getElementById("res-layers-list");
    const countEl = document.getElementById("res-layer-count");
    if (countEl) countEl.textContent = String(resLayers.length);
    if (!ul) return;

    if (!resLayers.length) {
      ul.innerHTML = '<li class="res-empty-item">Nenhuma camada ainda. Use "+ Layer", desenhe no mapa ou rode um Buffer/Hull.</li>';
      return;
    }

    ul.innerHTML = resLayers
      .map((l, idx) => {
        const extra =
          l.areaM2 !== null
            ? `${l.sourceType} • ${formatAreaText(l.areaM2)} • ${formatPerimeterText(l.perimeterM)}`
            : l.perimeterM !== null
              ? `${l.sourceType} • ${formatPerimeterText(l.perimeterM)}`
              : `${l.sourceType} • ${l.geojson.features.length} feição(ões)`;
        return `
          <li class="res-layer-item" data-layer-id="${l.id}" draggable="true">
            <div class="res-layer-top">
              <label class="res-layer-title">
                <input type="checkbox" class="res-layer-vis"${l.visible ? " checked" : ""} />
                <span class="res-z-badge" title="Ordem na pilha (1 = topo)">#${idx + 1}</span>
                <span title="${escapeHtmlLocal(l.name)}">${escapeHtmlLocal(l.name)}</span>
              </label>
              <div class="res-order-btns">
                <button type="button" class="res-order-btn res-layer-up" title="Mover para cima (sobrepor)"${idx === 0 ? " disabled" : ""}>↑</button>
                <button type="button" class="res-order-btn res-layer-down" title="Mover para baixo"${idx === resLayers.length - 1 ? " disabled" : ""}>↓</button>
                <button type="button" class="res-order-btn res-layer-attr" title="Tabela de Atributos">📋</button>
                <button type="button" class="res-order-btn res-layer-zoom" title="Centralizar">⌖</button>
                <button type="button" class="res-order-btn res-layer-del" title="Remover">×</button>
              </div>
            </div>
            <div class="res-layer-meta">${escapeHtmlLocal(extra)}</div>
            <div class="res-layer-controls">
              <input type="color" class="res-color-pick res-layer-color" value="${l.color}" title="Cor da camada" />
              <input type="range" class="res-layer-opacity" min="0" max="0.85" step="0.05" value="${l.opacity}" title="Opacidade do preenchimento" />
              <input type="range" class="res-layer-weight" min="1" max="6" step="0.5" value="${l.weight || 2.6}" style="max-width:56px;" title="Espessura da borda" />
            </div>
          </li>
        `;
      })
      .join("");

    let draggedId = null;

    ul.querySelectorAll(".res-layer-item").forEach((li) => {
      const id = li.dataset.layerId;
      const item = resLayers.find((x) => x.id === id);
      if (!item) return;

      li.addEventListener("dragstart", () => {
        draggedId = id;
        li.classList.add("dragging");
      });
      li.addEventListener("dragend", () => {
        li.classList.remove("dragging");
        ul.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
      });
      li.addEventListener("dragover", (e) => {
        e.preventDefault();
        li.classList.add("drag-over");
      });
      li.addEventListener("dragleave", () => li.classList.remove("drag-over"));
      li.addEventListener("drop", (e) => {
        e.preventDefault();
        li.classList.remove("drag-over");
        if (!draggedId || draggedId === id) return;
        const fromIdx = resLayers.findIndex((x) => x.id === draggedId);
        const toIdx = resLayers.findIndex((x) => x.id === id);
        if (fromIdx < 0 || toIdx < 0) return;
        const [moved] = resLayers.splice(fromIdx, 1);
        resLayers.splice(toIdx, 0, moved);
        applyLayerStackZOrder();
        renderResearcherLayersList();
        renderResearcherMapLegend();
      });

      li.querySelector(".res-layer-vis").addEventListener("change", (e) => {
        item.visible = e.target.checked;
        if (item.visible) item.leafletLayer.addTo(resMap);
        else resMap.removeLayer(item.leafletLayer);
        renderResearcherMapLegend();
      });

      li.querySelector(".res-layer-up").addEventListener("click", () => moveResearcherLayer(id, -1));
      li.querySelector(".res-layer-down").addEventListener("click", () => moveResearcherLayer(id, 1));
      li.querySelector(".res-layer-attr").addEventListener("click", () => openAttributeTableForLayer(item));

      li.querySelector(".res-layer-color").addEventListener("input", (e) => {
        item.color = e.target.value;
        item.leafletLayer.setStyle({ color: item.color, fillColor: item.color });
        renderResearcherMapLegend();
      });

      li.querySelector(".res-layer-opacity").addEventListener("input", (e) => {
        item.opacity = Number(e.target.value);
        item.leafletLayer.setStyle({ fillOpacity: item.opacity });
      });

      li.querySelector(".res-layer-weight").addEventListener("input", (e) => {
        item.weight = Number(e.target.value);
        item.leafletLayer.setStyle({ weight: item.weight });
      });

      li.querySelector(".res-layer-zoom").addEventListener("click", () => {
        const b = item.leafletLayer.getBounds();
        if (b && b.isValid()) resMap.fitBounds(b, { padding: [36, 36], maxZoom: 17 });
      });

      li.querySelector(".res-layer-del").addEventListener("click", () => {
        if (resMap.hasLayer(item.leafletLayer)) resMap.removeLayer(item.leafletLayer);
        resLayers = resLayers.filter((x) => x.id !== id);
        applyLayerStackZOrder();
        renderResearcherLayersList();
        renderResearcherMapLegend();
        refreshBufferTargetSelect();
      });
    });
  }

  // ============================================================================
  // 6. CÁLCULOS GEODÉSICOS & EXPORTAÇÃO (JPEG, PNG HD, PDF, GEOJSON, KML)
  // ============================================================================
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

  function computePolylineLengthM(latLngs) {
    let total = 0;
    for (let i = 0; i < latLngs.length - 1; i++) {
      total += L.latLng(latLngs[i][0], latLngs[i][1]).distanceTo(L.latLng(latLngs[i + 1][0], latLngs[i + 1][1]));
    }
    return total;
  }

  function computePolygonPerimeterM(latLngs) {
    let total = computePolylineLengthM(latLngs);
    if (latLngs.length >= 2) {
      total += L.latLng(latLngs[latLngs.length - 1][0], latLngs[latLngs.length - 1][1]).distanceTo(L.latLng(latLngs[0][0], latLngs[0][1]));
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

  async function renderCartographicCanvas() {
    if (!resMap) throw new Error("Mapa não inicializado.");
    const mapSize = resMap.getSize();
    const headerH = 74;
    const footerH = 44;
    const W = Math.max(960, Math.min(1600, mapSize.x * 2));
    const mapH = Math.round((W * mapSize.y) / Math.max(1, mapSize.x));
    const H = headerH + mapH + footerH;
    const scaleX = W / Math.max(1, mapSize.x);
    const scaleY = mapH / Math.max(1, mapSize.y);

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, H);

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
        ctx.drawImage(img, (r.left - mapRect.left) * scaleX, headerH + (r.top - mapRect.top) * scaleY, r.width * scaleX, r.height * scaleY);
      } catch (_) {}
    }

    // Pontos da comunidade
    if (resShowCommPoints) {
      getCommunityPointsValid().forEach((p) => {
        const pt = resMap.latLngToContainerPoint([parseFloat(p.latitude), parseFloat(p.longitude)]);
        ctx.beginPath();
        ctx.arc(pt.x * scaleX, headerH + pt.y * scaleY, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = "#e67e22";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      });
    }

    // Camadas vetoriais do pesquisador respeitando a ordem da pilha (da base para o topo!)
    const activeLayers = resLayers.filter((l) => l.visible);
    activeLayers
      .slice()
      .reverse()
      .forEach((l) => drawGeoJsonOnCanvas(ctx, l.geojson, l.color, l.opacity, headerH, scaleX, scaleY));

    // Seta Norte
    const nx = W - 46;
    const ny = headerH + 46;
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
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

    // Barra de Escala Gráfica aproximada (canto inferior direito do mapa)
    const centerLat = resMap.getCenter().lat;
    const metersPerPx = (156543.03392 * Math.cos((centerLat * Math.PI) / 180)) / Math.pow(2, resMap.getZoom());
    const targetM = metersPerPx * 110 >= 1000 ? 1000 : metersPerPx * 110 >= 500 ? 500 : metersPerPx * 110 >= 200 ? 200 : 100;
    const barPx = Math.round((targetM / metersPerPx) * scaleX);
    const sx = W - barPx - 24;
    const sy = headerH + mapH - 28;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillRect(sx - 8, sy - 18, barPx + 16, 30);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(sx, sy, barPx, 5);
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(targetM >= 1000 ? `${targetM / 1000} km` : `${targetM} m`, sx + barPx / 2, sy - 4);

    // Legenda
    if (activeLayers.length > 0) {
      const legW = 290;
      const legH = 28 + Math.min(7, activeLayers.length) * 22;
      const lx = 18;
      const ly = headerH + mapH - legH - 18;
      ctx.fillStyle = "rgba(255, 255, 255, 0.93)";
      ctx.fillRect(lx, ly, legW, legH);
      ctx.strokeStyle = "rgba(15, 23, 42, 0.25)";
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, ly, legW, legH);
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("LEGENDA — CAMADAS GIS", lx + 12, ly + 18);

      activeLayers.slice(0, 7).forEach((l, idx) => {
        const ry = ly + 36 + idx * 22;
        ctx.fillStyle = l.color;
        ctx.fillRect(lx + 12, ry - 10, 12, 12);
        ctx.fillStyle = "#1e293b";
        ctx.font = "12px sans-serif";
        const suffix = l.areaM2 !== null ? ` (${formatAreaText(l.areaM2)})` : l.perimeterM !== null ? ` (${formatPerimeterText(l.perimeterM)})` : "";
        ctx.fillText((l.name + suffix).slice(0, 35), lx + 30, ry);
      });
    }

    ctx.restore();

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
      `Pesquisador: ${researcherSession?.nome || "Pesquisador"} (${researcherSession?.cargo || "GEOTEC"}) • ${new Date().toLocaleString("pt-BR")}`,
      22,
      56
    );

    const center = resMap.getCenter();
    const utmC = latLngToUtm25S(center.lat, center.lng);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, H - footerH, W, footerH);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "12px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(
      `SIRGAS 2000 / WGS84 • Centro: ${center.lat.toFixed(5)}, ${center.lng.toFixed(5)} • UTM 25S: ${utmC.e}E ${utmC.n}N`,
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
      if (g.type === "Polygon") drawRing(g.coordinates[0], true);
      else if (g.type === "MultiPolygon") g.coordinates.forEach((poly) => drawRing(poly[0], true));
      else if (g.type === "LineString") drawRing(g.coordinates, false);
      else if (g.type === "MultiLineString") g.coordinates.forEach((line) => drawRing(line, false));
      else if (g.type === "Point") {
        const [x, y] = project(g.coordinates);
        ctx.beginPath();
        ctx.arc(x, y, 6.5, 0, Math.PI * 2);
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
      showToastSafe(`Gerando mapa em ${ext.toUpperCase()}...`, false);
      const canvas = await renderCartographicCanvas();
      const a = document.createElement("a");
      a.href = canvas.toDataURL(mimeType, 0.93);
      a.download = `rederisco-mapa-${new Date().toISOString().slice(0, 10)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      logResearcherAction("EXPORTACAO", ext.toUpperCase(), `${resLayers.filter((l) => l.visible).length} camada(s)`);
      showToastSafe(`Mapa ${ext.toUpperCase()} exportado!`, false);
    } catch (err) {
      showToastSafe("Falha ao exportar imagem: " + err.message, true);
    }
  }

  async function exportMapPdf() {
    try {
      const canvas = await renderCartographicCanvas();
      const imgData = canvas.toDataURL("image/png");
      const title = (document.getElementById("input-export-title")?.value || "").trim() || "Mapa Temático — RedeRisco";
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
      if (!win) return showToastSafe("Libere pop-ups no navegador para salvar em PDF.", true);
      win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"/><title>${escapeHtmlLocal(title)}</title>
        <style>body{font-family:Segoe UI,Arial,sans-serif;margin:20px;color:#0f172a}img{width:100%;border-radius:8px;border:1px solid #cbd5e1}
        table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}
        .an{margin-top:12px;padding:10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;font-size:12px}</style>
        </head><body><img src="${imgData}" alt="Mapa RedeRisco"/>${
          lastAnalysisSummaryHtml ? `<div class="an"><strong>Análise Espacial:</strong><br/>${lastAnalysisSummaryHtml}</div>` : ""
        }${
          rowsHtml
            ? `<h3>Camadas e Geometrias</h3><table><thead><tr><th>Camada</th><th>Tipo</th><th>Área / Feições</th><th>Perímetro / Extensão</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
            : ""
        }<script>window.onload=function(){window.print();};</script></body></html>`);
      win.document.close();
      logResearcherAction("EXPORTACAO", "PDF", title);
    } catch (err) {
      showToastSafe("Erro ao preparar PDF: " + err.message, true);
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

    if (!features.length) return showToastSafe("Adicione ou desenhe ao menos uma camada antes de exportar.", true);
    downloadTextFile(
      JSON.stringify({ type: "FeatureCollection", name: "rederisco_pesquisador", features }, null, 2),
      `rederisco-pesquisador-${new Date().toISOString().slice(0, 10)}.geojson`,
      "application/geo+json;charset=utf-8"
    );
    logResearcherAction("EXPORTACAO", "GeoJSON", `${features.length} feição(ões)`);
    showToastSafe(`GeoJSON exportado (${features.length} feições)!`, false);
  }

  function exportCombinedKML() {
    const active = resLayers.filter((l) => l.visible);
    if (!active.length) return showToastSafe("Adicione ou desenhe ao menos uma camada antes de exportar.", true);

    const hexToKmlColor = (hex, alphaHex = "ff") => {
      const h = String(hex || "#e67e22").replace("#", "");
      return h.length === 6 ? alphaHex + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2) : alphaHex + "227ee6";
    };

    const placemarks = [];
    active.forEach((l) => {
      const lineCol = hexToKmlColor(l.color, "ff");
      const fillCol = hexToKmlColor(l.color, "55");
      (l.geojson.features || []).forEach((f, idx) => {
        const g = f.geometry;
        if (!g) return;
        const pName = escapeHtmlLocal(f.properties?.nome || f.properties?.name || `${l.name} ${idx + 1}`);
        let geomXml = "";
        if (g.type === "Polygon" && g.coordinates?.[0]) {
          geomXml = `<Polygon><outerBoundaryIs><LinearRing><coordinates>${g.coordinates[0].map((c) => `${c[0]},${c[1]},0`).join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
        } else if (g.type === "LineString" && g.coordinates) {
          geomXml = `<LineString><coordinates>${g.coordinates.map((c) => `${c[0]},${c[1]},0`).join(" ")}</coordinates></LineString>`;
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

    downloadTextFile(
      `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>RedeRisco Pesquisador</name>\n${placemarks.join("\n")}\n</Document></kml>`,
      `rederisco-pesquisador-${new Date().toISOString().slice(0, 10)}.kml`,
      "application/vnd.google-earth.kml+xml;charset=utf-8"
    );
    logResearcherAction("EXPORTACAO", "KML", `${placemarks.length} feição(ões)`);
    showToastSafe(`KML exportado (${placemarks.length} feições)!`, false);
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

  function showToastSafe(msg, isError) {
    if (typeof showToast === "function") showToast(msg, Boolean(isError), isError ? 3600 : 2600);
  }

  function escapeHtmlLocal(str) {
    return String(str === undefined || str === null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
})();
