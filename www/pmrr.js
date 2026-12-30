/**
 * RedeRisco — Módulo PMRR (Plano Municipal de Redução de Riscos) — Jaboatão e Olinda
 * Carregamento estritamente sob demanda (GeoJSON simplificados + PNGs classificados em www/data/pmrr/).
 * Inclui setores de risco oficiais (R1/R2/R3/R4), ficha técnica por setor, filtro por processo/grau
 * e seletor de mapas temáticos (Aspectos Físicos e Sociais).
 */
(function () {
  const RISK_COLORS = {
    R4: { color: "#dc2626", fill: "#ef4444", label: "R4 — Muito Alto" },
    R3: { color: "#ea580c", fill: "#f97316", label: "R3 — Alto" },
    R2: { color: "#ca8a04", fill: "#facc15", label: "R2 — Médio" },
    R1: { color: "#15803d", fill: "#22c55e", label: "R1 — Baixo" },
    OUTRO: { color: "#475569", fill: "#64748b", label: "Sem acesso / Outro" }
  };

  const IVS_BANDS = [
    { max: 0.2, color: "#16a34a", label: "0,00 – 0,20 • Muito Baixa" },
    { max: 0.3, color: "#84cc16", label: "0,21 – 0,30 • Baixa" },
    { max: 0.4, color: "#facc15", label: "0,31 – 0,40 • Média" },
    { max: 0.5, color: "#f97316", label: "0,41 – 0,50 • Alta" },
    { max: 9.9, color: "#dc2626", label: "> 0,50 • Muito Alta" }
  ];

  const CATEGORY_PALETTE = [
    "#2563eb", "#0d9488", "#d97706", "#9333ea", "#e11d48",
    "#059669", "#ea580c", "#4f46e5", "#0284c7", "#65a30d",
    "#b45309", "#7c3aed", "#be123c", "#15803d", "#0369a1"
  ];

  const catalogCache = {};
  const geoJsonCache = {};

  let isActive = false;
  let activeMunId = null;
  let activeCatalog = null;
  let activeProcessFilter = "todos"; // "todos" | "deslizamento" | "inundacao"
  let activeRiskFilter = "ALL"; // "ALL" | "R4" | "R3" | "R2"
  let activeThematicId = ""; // "" = nenhum mapa temático ativo
  let thematicOpacity = 0.72;

  let riskLayerGroup = null;
  let thematicLeafletLayer = null;
  let riskSectorsVisible = true;
  let pmrrSessionToken = 0;

  function esc(val) {
    return String(val === undefined || val === null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fixMojibake(str) {
    const s = String(str || "");
    if (!/Ã|Â|ï¿½/.test(s)) return s;
    try {
      return decodeURIComponent(escape(s));
    } catch (_) {
      return s.replace(/ï¿½/g, "ã");
    }
  }

  function getRiskKey(props) {
    const raw = String(props?.G_RISCO || props?.GRAU_RISCO || props?.RISCO || "").toUpperCase().trim();
    if (raw.includes("R4")) return "R4";
    if (raw.includes("R3")) return "R3";
    if (raw.includes("R2")) return "R2";
    if (raw.includes("R1")) return "R1";
    return "OUTRO";
  }

  function getLeafletMap() {
    return window.__rederiscoGetMap ? window.__rederiscoGetMap() : null;
  }

  function notifyToast(msg, isError = false, ms = 2400) {
    if (typeof window.__rederiscoShowToast === "function") {
      window.__rederiscoShowToast(msg, isError, ms);
    }
  }

  async function fetchCatalog(munId) {
    if (catalogCache[munId]) return catalogCache[munId];
    const res = await fetch(`data/pmrr/${munId}/catalog.json`);
    if (!res.ok) throw new Error(`Catálogo PMRR de ${munId} não encontrado.`);
    const json = await res.json();
    catalogCache[munId] = json;
    return json;
  }

  async function fetchGeoJson(url) {
    if (geoJsonCache[url]) return geoJsonCache[url];
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Erro ao carregar ${url}`);
    const json = await res.json();
    geoJsonCache[url] = json;
    return json;
  }

  function clearPmrrLayers() {
    const map = getLeafletMap();
    if (!map) return;
    if (riskLayerGroup && map.hasLayer(riskLayerGroup)) {
      map.removeLayer(riskLayerGroup);
    }
    riskLayerGroup = null;
    if (thematicLeafletLayer && map.hasLayer(thematicLeafletLayer)) {
      map.removeLayer(thematicLeafletLayer);
    }
    thematicLeafletLayer = null;
  }

  function buildSectorPopup(props, munName) {
    const riskKey = getRiskKey(props);
    const meta = RISK_COLORS[riskKey] || RISK_COLORS.OUTRO;
    const sigla = props.SIGLA_RISC || props.COD_SETOR || (props.N_SETOR ? `Setor ${props.N_SETOR}` : "Setor de Risco");
    const processo = props.PROCESSO || "Risco Geológico-Hidrológico";
    const bairro = props.BAIRRO || "";
    const favela = props.FAVELA || "";
    const endereco = props["ENDEREÇO"] || props.ENDERECO || "";
    const tip1 = props.TIPOLO_G1 || "";
    const tip2 = props.TIPOLO_G2 || "";
    const resid = props.N_RESID ?? props.N_RESIDENC ?? "";
    const pess = props.N_PESS ?? props.N_PESSOAS ?? "";
    const bacia = props.BACIA_HIDR || "";
    const geomorf = props.GEOMORF || "";
    const solo = props.SOLO || props.SOLOS || "";
    const geo = props.GEOLOGIA || "";
    const decliv = props.DECLIVIDAD || props.DECLIV || "";
    const area = props.Area_m2 ? `${Math.round(Number(props.Area_m2)).toLocaleString("pt-BR")} m²` : "";

    const row = (lbl, val) =>
      val !== "" && val !== null && val !== undefined
        ? `<p class="popup-field"><strong>${esc(lbl)}:</strong> ${esc(val)}</p>`
        : "";

    let html = `<div class="popup-card pmrr-popup-card">`;
    html += `<div class="popup-status-row">`;
    html += `<span class="popup-badge" style="background:${meta.color};margin-bottom:0">${esc(meta.label)}</span>`;
    html += `<span class="popup-lifecycle-badge" style="background:#f1f5f9;color:#0f172a"><strong>${esc(sigla)}</strong></span>`;
    html += `</div>`;
    html += `<h4 class="popup-title">${esc(bairro || munName)}${favela && favela !== bairro ? " — " + esc(favela) : ""}</h4>`;
    html += `<div class="popup-date">PMRR ${esc(munName)} &bull; ${esc(processo)}</div>`;

    if (resid !== "" || pess !== "") {
      html += `<div class="pmrr-popup-kpis">`;
      if (resid !== "") html += `<span>🏠 <strong>${esc(resid)}</strong> imóveis</span>`;
      if (pess !== "") html += `<span>👥 <strong>${esc(pess)}</strong> moradores</span>`;
      html += `</div>`;
    }

    html += row("Endereço / Ref.", endereco);
    html += row("Tipologia Principal", tip1);
    html += row("Tipologia Secundária", tip2);
    html += row("Bacia Hidrográfica", bacia);
    html += row("Declividade", decliv);
    html += row("Geomorfologia", geomorf);
    html += row("Solo", solo);
    html += row("Geologia", geo);
    html += row("Área do Setor", area);
    html += `<div class="popup-date" style="margin-top:6px;">Fonte: PMRR • UFPE / Ministério das Cidades</div>`;
    html += `</div>`;
    return html;
  }

  async function renderRiskSectors() {
    const map = getLeafletMap();
    if (!map || !activeCatalog) return;
    const reqToken = pmrrSessionToken;

    if (riskLayerGroup && map.hasLayer(riskLayerGroup)) {
      map.removeLayer(riskLayerGroup);
    }
    riskLayerGroup = null;

    if (!riskSectorsVisible) {
      updatePmrrStatsBadge(0, 0);
      return;
    }

    const layerMeta =
      activeCatalog.riskLayers[activeProcessFilter] || activeCatalog.riskLayers.todos;
    if (!layerMeta) return;

    const gj = await fetchGeoJson(layerMeta.url);
    if (!isActive || !activeCatalog || reqToken !== pmrrSessionToken) return;

    const counts = { R4: 0, R3: 0, R2: 0, R1: 0, OUTRO: 0 };
    const filteredFeatures = (gj.features || []).filter((f) => {
      const rk = getRiskKey(f.properties);
      counts[rk] = (counts[rk] || 0) + 1;
      return activeRiskFilter === "ALL" || rk === activeRiskFilter;
    });

    const isMobile = window.innerWidth <= 540;
    const popupOpts = {
      maxWidth: isMobile ? 276 : 310,
      maxHeight: isMobile ? 310 : 380,
      autoPan: true,
      autoPanPaddingTopLeft: L.point(14, isMobile ? 118 : 92),
      autoPanPaddingBottomRight: L.point(14, isMobile ? 96 : 86)
    };

    riskLayerGroup = L.geoJSON(
      { type: "FeatureCollection", features: filteredFeatures },
      {
        style: (feat) => {
          const rk = getRiskKey(feat.properties);
          const m = RISK_COLORS[rk] || RISK_COLORS.OUTRO;
          return {
            color: m.color,
            weight: 1.8,
            opacity: 0.95,
            fillColor: m.fill,
            fillOpacity: 0.44
          };
        },
        onEachFeature: (feat, lyr) => {
          lyr.bindPopup(buildSectorPopup(feat.properties || {}, activeCatalog.name), popupOpts);
          lyr.on("mouseover", () => {
            lyr.setStyle({ weight: 3, fillOpacity: 0.62 });
          });
          lyr.on("mouseout", () => {
            if (riskLayerGroup) riskLayerGroup.resetStyle(lyr);
          });
        }
      }
    ).addTo(map);

    // Garante que os setores de risco fiquem acima do mapa temático para manter o clique na ficha técnica
    if (riskLayerGroup.bringToFront) {
      riskLayerGroup.bringToFront();
    }

    updatePmrrStatsBadge(filteredFeatures.length, (gj.features || []).length, counts);
  }

  function updatePmrrStatsBadge(shown, total, counts) {
    const el = document.getElementById("pmrr-sectors-summary");
    if (!el) return;
    if (!riskSectorsVisible) {
      el.textContent = "Setores de risco ocultos (mostrando apenas mapa temático)";
      return;
    }
    if (counts) {
      el.textContent = `${shown} setor(es) • R4: ${counts.R4 || 0} | R3: ${counts.R3 || 0} | R2: ${counts.R2 || 0}`;
    } else {
      el.textContent = `${shown} de ${total} setor(es)`;
    }
  }

  function detectCategoryField(sampleProps) {
    if (!sampleProps) return null;
    const priority = ["leg_final", "UP", "NOME_UNIDA", "NOENTIDADE", "CLASSE", "dominio", "simb_leg", "ECLASSE"];
    for (const k of priority) {
      if (sampleProps[k] !== undefined && sampleProps[k] !== "") return k;
    }
    return Object.keys(sampleProps).find((k) => typeof sampleProps[k] === "string") || null;
  }

  function getIvsColor(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return "#94a3b8";
    for (const b of IVS_BANDS) {
      if (num <= b.max) return b.color;
    }
    return "#dc2626";
  }

  async function applyThematicLayer(layerId) {
    const map = getLeafletMap();
    activeThematicId = layerId || "";

    if (thematicLeafletLayer && map && map.hasLayer(thematicLeafletLayer)) {
      map.removeLayer(thematicLeafletLayer);
    }
    thematicLeafletLayer = null;

    const legBox = document.getElementById("pmrr-thematic-legend");
    if (!activeThematicId || !activeCatalog || !map) {
      if (legBox) {
        legBox.innerHTML = "";
        legBox.classList.add("hidden");
      }
      return;
    }

    const meta = (activeCatalog.thematicLayers || []).find((l) => l.id === activeThematicId);
    if (!meta) return;

    notifyToast(`Carregando ${meta.name}...`, false, 1500);

    if (meta.type === "raster") {
      thematicLeafletLayer = L.imageOverlay(meta.url, meta.bounds, {
        opacity: thematicOpacity,
        interactive: false
      }).addTo(map);
      if (thematicLeafletLayer.bringToBack) thematicLeafletLayer.bringToBack();
      if (riskLayerGroup && riskLayerGroup.bringToFront) riskLayerGroup.bringToFront();

      renderThematicLegend(meta.name, meta.description, meta.legend || []);
      return;
    }

    // Vetorial (GeoJSON: Geomorfologia, Pedologia/Solos, Geologia/Litologia, IVS 2010/2000)
    try {
      const gj = await fetchGeoJson(meta.url);
      if (!isActive || activeThematicId !== layerId) return;

      let legendItems = [];
      let styleFn;
      let popupFn;

      if (meta.styleMode === "ivs") {
        legendItems = IVS_BANDS.map((b) => ({ color: b.color, label: b.label }));
        styleFn = (feat) => {
          const v = feat?.properties?.["1ivs"];
          const col = getIvsColor(v);
          return { color: "#1e293b", weight: 0.9, opacity: 0.65, fillColor: col, fillOpacity: thematicOpacity * 0.72 };
        };
        popupFn = (feat) => {
          const p = feat.properties || {};
          const ivs = Number(p["1ivs"]);
          const infra = Number(p["1ivs_infra"]);
          const capit = Number(p["1ivs_capit"]);
          const renda = Number(p["1ivs_renda"]);
          const idhm = Number(p["1idhm"]);
          return `
            <div class="popup-card">
              <span class="popup-badge" style="background:${getIvsColor(ivs)}">${esc(meta.name)}</span>
              <h4 class="popup-title">UDH ${esc(p.UDH_ATLAS || "")} — ${esc(fixMojibake(p.Nome_Mun || activeCatalog.name))}</h4>
              <p class="popup-field"><strong>IVS Geral:</strong> ${Number.isFinite(ivs) ? ivs.toFixed(3) : "--"}</p>
              ${Number.isFinite(infra) ? `<p class="popup-field"><strong>IVS Infraestrutura Urbana:</strong> ${infra.toFixed(3)}</p>` : ""}
              ${Number.isFinite(capit) ? `<p class="popup-field"><strong>IVS Capital Humano:</strong> ${capit.toFixed(3)}</p>` : ""}
              ${Number.isFinite(renda) ? `<p class="popup-field"><strong>IVS Renda e Trabalho:</strong> ${renda.toFixed(3)}</p>` : ""}
              ${Number.isFinite(idhm) ? `<p class="popup-field"><strong>IDHM:</strong> ${idhm.toFixed(3)}</p>` : ""}
            </div>
          `;
        };
      } else {
        const catField = detectCategoryField(gj.features?.[0]?.properties);
        const colorMap = new Map();
        (gj.features || []).forEach((f) => {
          const label = fixMojibake(String(f.properties?.[catField] || "Outros").trim()) || "Outros";
          if (!colorMap.has(label)) {
            colorMap.set(label, CATEGORY_PALETTE[colorMap.size % CATEGORY_PALETTE.length]);
          }
        });
        legendItems = Array.from(colorMap.entries()).map(([label, color]) => ({ label, color }));

        styleFn = (feat) => {
          const label = fixMojibake(String(feat?.properties?.[catField] || "Outros").trim()) || "Outros";
          const col = colorMap.get(label) || "#3b82f6";
          return { color: "#1e293b", weight: 1, opacity: 0.7, fillColor: col, fillOpacity: thematicOpacity * 0.68 };
        };
        popupFn = (feat) => {
          const p = feat.properties || {};
          const mainLbl = fixMojibake(String(p[catField] || meta.name));
          const extra = Object.entries(p)
            .filter(([k]) => k !== catField && !/^(ogc_fid|OBJECTID|Shape_|ERRO_|METODO_)/i.test(k))
            .slice(0, 6)
            .map(([k, v]) => `<p class="popup-field"><strong>${esc(k)}:</strong> ${esc(fixMojibake(v))}</p>`)
            .join("");
          return `
            <div class="popup-card">
              <span class="popup-badge" style="background:${colorMap.get(mainLbl) || "#2563eb"}">${esc(meta.name)}</span>
              <h4 class="popup-title">${esc(mainLbl)}</h4>
              ${extra}
            </div>
          `;
        };
      }

      thematicLeafletLayer = L.geoJSON(gj, {
        style: styleFn,
        onEachFeature: (feat, lyr) => {
          lyr.bindPopup(popupFn(feat), { maxWidth: 280 });
        }
      }).addTo(map);

      if (thematicLeafletLayer.bringToBack) thematicLeafletLayer.bringToBack();
      if (riskLayerGroup && riskLayerGroup.bringToFront) riskLayerGroup.bringToFront();

      renderThematicLegend(meta.name, meta.description, legendItems);
    } catch (err) {
      notifyToast(`Erro ao carregar camada: ${err.message}`, true, 2800);
    }
  }

  function renderThematicLegend(title, desc, items) {
    const legBox = document.getElementById("pmrr-thematic-legend");
    if (!legBox) return;
    if (!items || !items.length) {
      legBox.classList.add("hidden");
      return;
    }
    const maxShow = 10;
    const shown = items.slice(0, maxShow);
    legBox.innerHTML = `
      <div class="pmrr-thematic-leg-title">${esc(title)}</div>
      ${desc ? `<div class="pmrr-thematic-leg-desc">${esc(desc)}</div>` : ""}
      <ul class="pmrr-leg-list">
        ${shown
          .map(
            (it) =>
              `<li><span class="pmrr-leg-swatch" style="background:${esc(it.color)}"></span><span>${esc(it.label)}</span></li>`
          )
          .join("")}
        ${items.length > maxShow ? `<li class="pmrr-leg-more">+ ${items.length - maxShow} classes no mapa (clique no polígono)</li>` : ""}
      </ul>
    `;
    legBox.classList.remove("hidden");
  }

  function populatePmrrControlsPanel(catalog) {
    const titleEl = document.getElementById("pmrr-card-title");
    const selectEl = document.getElementById("pmrr-thematic-select");
    const riskToggle = document.getElementById("pmrr-toggle-risk-sectors");
    const opRange = document.getElementById("pmrr-thematic-opacity");

    if (titleEl) titleEl.textContent = `PMRR • ${catalog.shortName}`;
    if (riskToggle) riskToggle.checked = riskSectorsVisible;
    if (opRange) opRange.value = String(Math.round(thematicOpacity * 100));

    // Agrupa opções por Aspectos Físicos e Aspectos Sociais
    if (selectEl) {
      const fisicos = (catalog.thematicLayers || []).filter((l) => l.group === "Aspectos Físicos");
      const sociais = (catalog.thematicLayers || []).filter((l) => l.group === "Aspectos Sociais");

      let html = '<option value="">Nenhum mapa temático (só Setores de Risco)</option>';
      if (fisicos.length) {
        html += '<optgroup label="Aspectos Físicos">';
        fisicos.forEach((l) => {
          html += `<option value="${esc(l.id)}">${esc(l.name)}</option>`;
        });
        html += "</optgroup>";
      }
      if (sociais.length) {
        html += '<optgroup label="Aspectos Sociais">';
        sociais.forEach((l) => {
          html += `<option value="${esc(l.id)}">${esc(l.name)}</option>`;
        });
        html += "</optgroup>";
      }
      selectEl.innerHTML = html;
      selectEl.value = activeThematicId;
    }

    // Atualiza pills de processo e grau
    document.querySelectorAll(".pmrr-proc-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.proc === activeProcessFilter);
    });
    document.querySelectorAll(".pmrr-risk-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.risk === activeRiskFilter);
    });
  }

  async function enterPmrrMunicipality(munId) {
    const map = getLeafletMap();
    if (!map) return;

    closePmrrSubmenu();
    const myToken = ++pmrrSessionToken;
    isActive = true;
    activeMunId = munId;
    activeProcessFilter = "todos";
    activeRiskFilter = "ALL";
    activeThematicId = "";
    riskSectorsVisible = true;

    // Notifica app.js para entrar no modo PMRR (oculta pinos comunitários e troca legenda para o card PMRR)
    if (typeof window.__rederiscoOnEnterPmrr === "function") {
      window.__rederiscoOnEnterPmrr(munId);
    }

    clearPmrrLayers();
    notifyToast(`Carregando PMRR — ${munId === "olinda" ? "Olinda" : "Jaboatão"}...`, false, 1800);

    try {
      const catalog = await fetchCatalog(munId);
      if (!isActive || activeMunId !== munId || myToken !== pmrrSessionToken) return;
      activeCatalog = catalog;

      // Atualiza cabeçalho translúcido com identidade PMRR
      const titleEl = document.getElementById("header-title");
      const cityEl = document.getElementById("header-city");
      const regionExtraEl = document.getElementById("header-region-extra");
      const statusEl = document.getElementById("header-status-text");
      if (titleEl) titleEl.textContent = `PMRR ${catalog.shortName}`;
      if (cityEl) cityEl.textContent = catalog.name;
      if (regionExtraEl) regionExtraEl.textContent = " • Setores de Risco";
      if (statusEl) statusEl.textContent = "PMRR";

      // Exibe painel de controle PMRR e oculta controles comunitários
      document.getElementById("pmrr-panel-card")?.classList.remove("hidden");
      document.getElementById("map-legend")?.classList.add("hidden");
      document.getElementById("atlas-layers-card")?.classList.add("hidden");
      document.getElementById("btn-open-summary")?.classList.add("hidden");
      document.getElementById("btn-start-pin-mode")?.classList.add("pmrr-mode-hidden");
      document.getElementById("pmrr-thematic-legend")?.classList.add("hidden");

      populatePmrrControlsPanel(catalog);
      await renderRiskSectors();

      // Atualiza clima para o centro do município
      if (typeof window.__rederiscoLoadWeatherForCoords === "function" && catalog.center) {
        window.__rederiscoLoadWeatherForCoords({
          id: "pmrr-" + munId,
          shortTitle: "PMRR " + catalog.shortName,
          name: catalog.name,
          center: catalog.center
        });
      }

      map.stop();
      if (catalog.bounds) {
        map.flyToBounds(catalog.bounds, { padding: [36, 36], maxZoom: 14, duration: 0.65 });
      } else if (catalog.center) {
        map.flyTo(catalog.center, catalog.zoom || 12, { duration: 0.65 });
      }

      const totalCount = catalog.riskLayers?.todos?.count || 0;
      notifyToast(`PMRR ${catalog.shortName}: ${totalCount} setores de risco carregados.`, false, 2400);
    } catch (err) {
      notifyToast("Erro ao carregar PMRR: " + (err.message || err), true, 3200);
    }
  }

  function exitPmrrMode() {
    if (!isActive) return;
    pmrrSessionToken += 1;
    isActive = false;
    activeMunId = null;
    activeCatalog = null;
    activeThematicId = "";
    clearPmrrLayers();

    document.getElementById("pmrr-panel-card")?.classList.add("hidden");
    document.getElementById("map-legend")?.classList.remove("hidden");
    document.getElementById("btn-open-summary")?.classList.remove("hidden");
    document.getElementById("btn-start-pin-mode")?.classList.remove("pmrr-mode-hidden");
  }

  function togglePmrrSubmenu(forceState) {
    const submenu = document.getElementById("pmrr-floating-submenu");
    const navBtn = document.getElementById("nav-btn-pmrr");
    if (!submenu || !navBtn) return;

    const shouldOpen =
      typeof forceState === "boolean" ? forceState : submenu.classList.contains("hidden");

    submenu.classList.toggle("hidden", !shouldOpen);
    navBtn.setAttribute("aria-expanded", String(shouldOpen));

    if (shouldOpen) {
      // Posiciona horizontalmente alinhado exatamente acima do botão PMRR
      const btnRect = navBtn.getBoundingClientRect();
      const centerX = btnRect.left + btnRect.width / 2;
      const clampedX = Math.max(115, Math.min(window.innerWidth - 115, centerX));
      submenu.style.left = `${clampedX}px`;

      submenu.querySelectorAll("[data-pmrr-mun]").forEach((el) => {
        el.classList.toggle("active", isActive && el.dataset.pmrrMun === activeMunId);
      });
    }
  }

  function closePmrrSubmenu() {
    togglePmrrSubmenu(false);
  }

  function initPmrrUI() {
    const navBtn = document.getElementById("nav-btn-pmrr");
    const submenu = document.getElementById("pmrr-floating-submenu");
    const cardChevronBtn = document.getElementById("btn-toggle-pmrr-card");
    const cardBody = document.getElementById("pmrr-card-body");
    const cardChev = document.getElementById("pmrr-card-chevron");

    navBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePmrrSubmenu();
    });

    submenu?.querySelectorAll("[data-pmrr-mun]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const mun = btn.dataset.pmrrMun;
        if (mun) enterPmrrMunicipality(mun);
      });
    });

    // Fecha submenu ao clicar fora
    document.addEventListener("click", (e) => {
      if (
        submenu &&
        !submenu.classList.contains("hidden") &&
        !submenu.contains(e.target) &&
        !navBtn?.contains(e.target)
      ) {
        closePmrrSubmenu();
      }
    });

    // Recolher/expandir card PMRR
    cardChevronBtn?.addEventListener("click", () => {
      if (!cardBody) return;
      const collapsed = cardBody.classList.toggle("hidden");
      cardChevronBtn.setAttribute("aria-expanded", String(!collapsed));
      if (cardChev) cardChev.textContent = collapsed ? "▸" : "▾";
    });

    // Filtros de Processo (Todos / Deslizamento / Inundação)
    document.querySelectorAll(".pmrr-proc-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeProcessFilter = btn.dataset.proc || "todos";
        document.querySelectorAll(".pmrr-proc-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderRiskSectors();
      });
    });

    // Filtros de Grau de Risco (Todos / R4 / R3 / R2)
    document.querySelectorAll(".pmrr-risk-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeRiskFilter = btn.dataset.risk || "ALL";
        document.querySelectorAll(".pmrr-risk-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderRiskSectors();
      });
    });

    // Toggle visibilidade dos Setores de Risco (para ver mapa temático limpo se quiser)
    document.getElementById("pmrr-toggle-risk-sectors")?.addEventListener("change", (e) => {
      riskSectorsVisible = Boolean(e.target.checked);
      renderRiskSectors();
    });

    // Seletor de Mapas Temáticos (Físicos e Sociais)
    document.getElementById("pmrr-thematic-select")?.addEventListener("change", (e) => {
      applyThematicLayer(e.target.value);
    });

    // Opacidade do mapa temático
    document.getElementById("pmrr-thematic-opacity")?.addEventListener("input", (e) => {
      thematicOpacity = Math.max(0.2, Math.min(1, Number(e.target.value) / 100));
      if (thematicLeafletLayer) {
        if (typeof thematicLeafletLayer.setOpacity === "function") {
          thematicLeafletLayer.setOpacity(thematicOpacity);
        } else if (typeof thematicLeafletLayer.setStyle === "function") {
          thematicLeafletLayer.setStyle({ fillOpacity: thematicOpacity * 0.7 });
        }
      }
    });

    // Botão Voltar (Laranja #E67E22) dentro do card PMRR para retornar às comunidades
    document.getElementById("btn-pmrr-exit")?.addEventListener("click", () => {
      if (typeof window.__rederiscoExitPmrrToCommunity === "function") {
        window.__rederiscoExitPmrrToCommunity();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", initPmrrUI);

  window.RedeRiscoPMRR = {
    enter: enterPmrrMunicipality,
    exit: exitPmrrMode,
    isActive: () => isActive,
    getActiveMunicipality: () => activeMunId,
    closeSubmenu: closePmrrSubmenu
  };
})();
