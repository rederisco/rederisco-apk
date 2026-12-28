// ============================================================================
// CONFIGURAÇÃO DO BACKEND E INTEGRAÇÕES EXTERNAS
// ============================================================================
const APPS_SCRIPT_URL = "COLE_AQUI_A_URL_DO_SEU_GOOGLE_APPS_SCRIPT";
const HEXACLIMA_URL = "https://hexacloud.com.br/dashboard/?session=GEOTEC";

const HIGH_ACTIVITY_THRESHOLD_24H = 5;
const WELCOME_SESSION_KEY = "rederisco_welcome_seen";
const DEVICE_ID_STORAGE_KEY = "rederisco_device_id";
const DEVICE_FIRST_VISIT_KEY = "rederisco_first_visit";
const DEVICE_TYPE_STORAGE_KEY = "rederisco_device_type";
const CONFIRMATIONS_STORAGE_KEY = "rederisco_confirmacoes";
const PWA_DISMISSED_SESSION_KEY = "rederisco_pwa_dismissed";

// Configuração Multi-Comunidade (3 comunidades preservadas na barra inferior)
const COMMUNITIES = {
  "jardim-uchoa": {
    id: "jardim-uchoa",
    tabIndex: 0,
    name: "Jardim Uchôa - Recife",
    shortTitle: "Jardim Uchôa",
    city: "Recife",
    regionExtra: " • Areias",
    subtitle: "Recife • Areias",
    center: [-8.0993, -34.9373],
    zoom: 15,
    datasetUrl: "data/jardim-uchoa.json",
    kmlUrl: "data/jardim-uchoa.kml",
    kmlOptional: true,
    summaryPills: ["Recife / PE", "Bairro Areias", "VGI Participativo"],
    summaryText:
      "Mapeamento participativo realizado em Jardim Uchôa (bairro de Areias, Recife/PE), integrando a percepção dos moradores sobre pontos críticos de alagamento e transbordamento de canais, demandas urgentes de drenagem, saúde e infraestrutura, além das potencialidades comunitárias que atuam como abrigos e redes de solidariedade em emergências.",
    summaryThemes: ["tipo_observacao", "grau_risco"]
  },
  "nova-descoberta": {
    id: "nova-descoberta",
    tabIndex: 1,
    name: "Nova Descoberta - Recife",
    shortTitle: "Nova Descoberta",
    city: "Recife",
    regionExtra: " • RPA 03",
    subtitle: "Recife • RPA 03",
    center: [-8.0055, -34.9285],
    zoom: 15,
    datasetUrl: "data/nova-descoberta.json",
    kmlUrl: "data/nova-descoberta.kml",
    kmlOptional: false,
    summaryPills: ["RPA 03", "~1,83 km²", "28.697 hab.", "11.904 domicílios"],
    summaryText:
      "Localizado na Região Político-Administrativa 03 (RPA 03) do Recife, o bairro de Nova Descoberta possui área oficial aproximada de 1,83 km², 28.697 habitantes e 11.904 domicílios (IBGE). Os registros participativos monitoram pontos recorrentes de inundações e enxurradas, classificando altura máxima da água, tempo de subida, impactos e frequência para subsidiar planos comunitários de prevenção.",
    summaryThemes: ["altura_agua", "frequencia"]
  },
  "dois-carneiros": {
    id: "dois-carneiros",
    tabIndex: 2,
    name: "Dois Carneiros - Jaboatão",
    shortTitle: "Dois Carneiros",
    city: "Jaboatão",
    regionExtra: "",
    subtitle: "Jaboatão",
    center: [-8.1178, -34.9675],
    zoom: 14,
    datasetUrl: "data/dois-carneiros.json",
    kmlUrl: "data/dois-carneiros.kml",
    kmlOptional: true,
    summaryPills: ["Jaboatão dos Guararapes / PE", "Encostas e Alagamentos", "Oficinas Locais"],
    summaryText:
      "Mapeamento colaborativo em Dois Carneiros (Vila Dois Carneiros, Alto Dois Carneiros e entorno em Jaboatão dos Guararapes/PE), reunindo apontamentos comunitários sobre áreas de deslizamento de barreiras, alagamentos, saneamento, iluminação pública, demandas prioritárias de contenção e forças comunitárias como escolas, cozinhas solidárias e associações de moradores.",
    summaryThemes: ["tipo_apontamento", "tema_especifico"]
  }
};

// Estado da aplicação
let activeCommunityId = "jardim-uchoa";
let activeThemeId = window.FormatRules?.getDefaultThemeId("jardim-uchoa") || "tipo_observacao";
let activeRuleFilter = "Todos";

let map = null;
let satelliteLayerGroup = null;
let osmLayer = null;
let activeBaseLayer = "satellite";
let pointsLayerGroup = null;
let boundaryLayer = null;
let userLocationMarker = null;
let allPoints = [];
let currentPhotoDataUrl = "";
let toastTimer = null;
let activityBannerDismissed = false;
let boundaryLoadToken = 0;
let hexaclimaLoaded = false;

// Cache em memória para trocas instantâneas e fluidas (60 FPS) entre comunidades
const kmlGeoJsonCache = {};
const localDatasetCache = {};
let pendingRenderAfterMove = null;

// Identificação silenciosa (Nível 1), confirmações comunitárias e PWA
let deviceIdentity = null;
let serverConfirmationCounts = {};
let deferredPwaPrompt = null;

// Estado do Modo Posicionar Pino
let isPinModeActive = false;
let draftPinMarker = null;
let selectedPinCoords = null;

// ============================================================================
// INICIALIZAÇÃO
// ============================================================================
document.addEventListener("DOMContentLoaded", () => {
  deviceIdentity = getOrCreateDeviceIdentity();
  initPwaSupport();
  initWelcomeModal();
  initNavigation();
  initHexaClimaOverlay();
  initSummaryModal();
  initMap();
  initMapControls();
  initThemeSelectorsAndLegend();
  initActivityBanner();
  initPinPlacementMode();
  initRegisterModal();
  initPopupConfirmationDelegation();

  // Ativa a comunidade inicial sem flyTo brusco na primeira carga
  activateCommunity(activeCommunityId, { silentToast: true, animateCamera: false });
});

// ============================================================================
// IDENTIFICAÇÃO SILENCIOSA POR APARELHO (NÍVEL 1 - ZERO ATRITO)
// ============================================================================
function detectDeviceType() {
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "Android";
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
    return "iOS";
  }
  return "Desktop";
}

function generateRandomDeviceId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return "USR-" + suffix;
}

function getOrCreateDeviceIdentity() {
  const deviceType = detectDeviceType();
  try {
    let deviceId = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    let firstVisit = localStorage.getItem(DEVICE_FIRST_VISIT_KEY);

    if (!deviceId || !/^USR-[A-Z0-9]{6}$/.test(deviceId)) {
      deviceId = generateRandomDeviceId();
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
    }

    if (!firstVisit) {
      firstVisit = new Date().toISOString();
      localStorage.setItem(DEVICE_FIRST_VISIT_KEY, firstVisit);
    }

    localStorage.setItem(DEVICE_TYPE_STORAGE_KEY, deviceType);

    return {
      device_id: deviceId,
      device_type: deviceType,
      first_visit: firstVisit
    };
  } catch (_) {
    return {
      device_id: generateRandomDeviceId(),
      device_type: deviceType,
      first_visit: new Date().toISOString()
    };
  }
}

// ============================================================================
// PWA ("INSTALAR APP" NO ANDROID/CHROME E IPHONE/SAFARI) + SERVICE WORKER
// ============================================================================
function isCapacitorNativeApp() {
  return Boolean(
    window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === "function" &&
      window.Capacitor.isNativePlatform()
  );
}

function isStandalonePwa() {
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator.standalone === true
  );
}

function isIosSafariBrowser() {
  const ua = navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isSafari;
}

function initPwaSupport() {
  const banner = document.getElementById("pwa-install-banner");
  const installBtn = document.getElementById("btn-pwa-install");
  const dismissBtn = document.getElementById("btn-pwa-dismiss");
  const iosModal = document.getElementById("ios-install-modal");
  const closeIosBtn = document.getElementById("btn-close-ios-modal");
  const okIosBtn = document.getElementById("btn-ok-ios-modal");

  // Registra o Service Worker leve apenas na versão web (não no app nativo Capacitor)
  if ("serviceWorker" in navigator && !isCapacitorNativeApp()) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // Ignora silenciosamente se não suportado no contexto atual
      });
    });
  }

  if (!banner || !installBtn) return;
  if (isCapacitorNativeApp() || isStandalonePwa()) return;

  const isDismissed = () => {
    try {
      return sessionStorage.getItem(PWA_DISMISSED_SESSION_KEY) === "1";
    } catch (_) {
      return false;
    }
  };

  const showInstallBanner = () => {
    if (!isDismissed() && !isStandalonePwa() && !isCapacitorNativeApp() && !isPinModeActive) {
      banner.classList.remove("hidden");
    }
  };

  // Android / Chrome / Edge: captura o prompt nativo de instalação
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    showInstallBanner();
  });

  window.addEventListener("appinstalled", () => {
    deferredPwaPrompt = null;
    banner.classList.add("hidden");
    showToast("RedeRisco instalado na tela inicial!", false, 2600);
  });

  // iPhone / iPad no Safari: exibe o botão para abrir as instruções de 2 passos
  if (isIosSafariBrowser()) {
    showInstallBanner();
  }

  installBtn.addEventListener("click", async () => {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      try {
        const choice = await deferredPwaPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          banner.classList.add("hidden");
        }
      } catch (_) {}
      deferredPwaPrompt = null;
      return;
    }

    if (iosModal) {
      iosModal.classList.remove("hidden");
    }
  });

  dismissBtn?.addEventListener("click", () => {
    banner.classList.add("hidden");
    try {
      sessionStorage.setItem(PWA_DISMISSED_SESSION_KEY, "1");
    } catch (_) {}
  });

  const closeIosModal = () => iosModal?.classList.add("hidden");
  closeIosBtn?.addEventListener("click", closeIosModal);
  okIosBtn?.addEventListener("click", closeIosModal);
  iosModal?.addEventListener("click", (e) => {
    if (e.target === iosModal) closeIosModal();
  });
}

// ============================================================================
// VALIDAÇÃO COMUNITÁRIA ("EU CONFIRMO" / +1 POR PONTO)
// ============================================================================
function getLocalConfirmationsMap() {
  try {
    const raw = localStorage.getItem(CONFIRMATIONS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveLocalConfirmationsMap(mapObj) {
  try {
    localStorage.setItem(CONFIRMATIONS_STORAGE_KEY, JSON.stringify(mapObj));
  } catch (_) {}
}

function getPointUniqueId(point, lat, lng) {
  if (point && point.id) return String(point.id);
  return `${activeCommunityId}_${Number(lat).toFixed(5)}_${Number(lng).toFixed(5)}`;
}

function getPointConfirmationState(pointId, point) {
  const localMap = getLocalConfirmationsMap();
  const confirmedByMe = Boolean(localMap[pointId]);
  const serverBase =
    typeof serverConfirmationCounts[pointId] === "number"
      ? serverConfirmationCounts[pointId]
      : Number(point?.confirmacoes || 0);

  // Se o usuário confirmou localmente e o servidor ainda não tem (ou modo local), soma +1 otimisticamente
  const syncedToServer = Boolean(localMap[pointId]?.synced);
  const count = serverBase + (confirmedByMe && !syncedToServer ? 1 : 0);

  return { confirmedByMe, count: Math.max(confirmedByMe ? 1 : 0, count) };
}

function buildConfirmBarHtml(pointId, point) {
  const state = getPointConfirmationState(pointId, point);
  const safeId = escapeHtml(pointId);

  if (state.confirmedByMe) {
    return (
      `<div class="popup-confirm-bar">` +
      `<button type="button" class="btn-confirm-point confirmed" data-point-id="${safeId}" disabled>` +
      `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>` +
      `<span>Confirmado por você (${state.count})</span>` +
      `</button>` +
      `</div>`
    );
  }

  return (
    `<div class="popup-confirm-bar">` +
    `<button type="button" class="btn-confirm-point" data-point-id="${safeId}">` +
    `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>` +
    `<span>Eu confirmo (${state.count})</span>` +
    `</button>` +
    `</div>`
  );
}

function initPopupConfirmationDelegation() {
  document.addEventListener("click", (event) => {
    const btn = event.target.closest(".btn-confirm-point");
    if (!btn || btn.disabled) return;
    const pointId = btn.dataset.pointId;
    if (!pointId) return;
    handleConfirmPointClick(pointId, btn);
  });
}

async function handleConfirmPointClick(pointId, buttonEl) {
  const localMap = getLocalConfirmationsMap();
  if (localMap[pointId]) return;

  const point = allPoints.find((p) => String(p.id || "") === pointId) || null;
  const comm = getActiveCommunity();
  const identity = deviceIdentity || getOrCreateDeviceIdentity();
  const nowIso = new Date().toISOString();

  // Atualização otimista imediata no localStorage e na UI
  localMap[pointId] = {
    confirmed: true,
    synced: false,
    timestamp: nowIso,
    comunidade: comm.name
  };
  saveLocalConfirmationsMap(localMap);

  const newState = getPointConfirmationState(pointId, point);
  buttonEl.disabled = true;
  buttonEl.classList.add("confirmed");
  const labelSpan = buttonEl.querySelector("span");
  if (labelSpan) {
    labelSpan.textContent = `Confirmado por você (${newState.count})`;
  }

  // Atualiza também o conteúdo do popup vinculado ao marcador para preservar ao fechar/reabrir
  if (pointsLayerGroup) {
    pointsLayerGroup.eachLayer((layer) => {
      if (layer._pointId === pointId && layer._pointData && layer._pointRule) {
        layer.setPopupContent(
          buildPointPopup(layer._pointData, layer._pointRule, layer._pointLat, layer._pointLng)
        );
      }
    });
  }

  showToast("Confirmação registrada! Obrigado por validar.", false, 2000);

  // Envia para o Google Apps Script se APPS_SCRIPT_URL estiver configurada
  if (isAppsScriptConfigured()) {
    try {
      const response = await fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
          action: "confirmar",
          ponto_id: pointId,
          comunidade: comm.name,
          device_id: identity.device_id,
          device_type: identity.device_type,
          timestamp: nowIso
        })
      });

      if (response.ok) {
        const resJson = await response.json();
        if (resJson && resJson.status === "ok") {
          const updatedMap = getLocalConfirmationsMap();
          if (updatedMap[pointId]) {
            updatedMap[pointId].synced = true;
            saveLocalConfirmationsMap(updatedMap);
          }
          if (typeof resJson.total_confirmacoes === "number") {
            serverConfirmationCounts[pointId] = resJson.total_confirmacoes;
          }
        }
      }
    } catch (_) {
      // Mantém confirmação salva localmente caso falhe a rede
    }
  }
}

function isAppsScriptConfigured() {
  return (
    typeof APPS_SCRIPT_URL === "string" &&
    APPS_SCRIPT_URL.startsWith("https://") &&
    !APPS_SCRIPT_URL.includes("COLE_AQUI")
  );
}

function getActiveCommunity() {
  return COMMUNITIES[activeCommunityId] || COMMUNITIES["jardim-uchoa"];
}

// ============================================================================
// POP-UP DE BOAS-VINDAS (exibido na primeira abertura da sessão)
// ============================================================================
function initWelcomeModal() {
  const modal = document.getElementById("welcome-modal");
  const closeBtn = document.getElementById("btn-welcome-close");
  const startBtn = document.getElementById("btn-welcome-start");
  if (!modal) return;

  const alreadySeen = sessionStorage.getItem(WELCOME_SESSION_KEY) === "1";
  if (!alreadySeen) {
    modal.classList.remove("hidden");
  }

  const dismissWelcome = () => {
    modal.classList.add("hidden");
    try {
      sessionStorage.setItem(WELCOME_SESSION_KEY, "1");
    } catch (_) {
      // Ignora se sessionStorage não estiver disponível
    }
  };

  closeBtn.addEventListener("click", dismissWelcome);
  startBtn.addEventListener("click", dismissWelcome);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) dismissWelcome();
  });
}

// ============================================================================
// CARD FLUTUANTE DO TOPO + NAVEGAÇÃO MULTI-COMUNIDADE
// ============================================================================
function updateHeaderForCommunity(comm, animate = true) {
  const infoGroup = document.getElementById("header-community-info");
  const titleEl = document.getElementById("header-title");
  const cityEl = document.getElementById("header-city");
  const regionExtraEl = document.getElementById("header-region-extra");
  const statusEl = document.getElementById("header-status-text");

  if (titleEl) titleEl.textContent = comm.shortTitle;
  if (cityEl) cityEl.textContent = comm.city || comm.subtitle;
  if (regionExtraEl) regionExtraEl.textContent = comm.regionExtra || "";
  if (statusEl) statusEl.textContent = "Ativo";

  if (animate && infoGroup) {
    infoGroup.classList.remove("swap-anim");
    void infoGroup.offsetWidth;
    infoGroup.classList.add("swap-anim");
  }
}

function updateNavIndicator(tabIndex, visible = true) {
  const indicator = document.getElementById("nav-active-indicator");
  if (!indicator) return;
  indicator.classList.toggle("hidden-bar", !visible);
  if (visible && Number.isFinite(tabIndex)) {
    indicator.style.transform = `translateX(${tabIndex * 100}%)`;
  }
}

function showSobreView() {
  if (isPinModeActive) {
    exitPinMode();
  }

  document.getElementById("tab-mapa")?.classList.remove("active");
  document.getElementById("tab-sobre")?.classList.add("active");

  const titleEl = document.getElementById("header-title");
  const cityEl = document.getElementById("header-city");
  const regionExtraEl = document.getElementById("header-region-extra");
  if (titleEl) titleEl.textContent = "Sobre o RedeRisco";
  if (cityEl) cityEl.textContent = "GEOTEC";
  if (regionExtraEl) regionExtraEl.textContent = " • PPGEO • UFPE";

  document.getElementById("btn-open-hexaclima")?.classList.add("hidden");
  document.getElementById("btn-refresh-points")?.classList.add("hidden");
  document.getElementById("btn-open-sobre")?.classList.add("hidden");
  document.getElementById("btn-back-to-map")?.classList.remove("hidden");

  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.remove("active");
    b.setAttribute("aria-selected", "false");
  });
  updateNavIndicator(0, false);
}

function showMapView(communityId) {
  const targetCommId = communityId || activeCommunityId;
  const targetComm = COMMUNITIES[targetCommId] || getActiveCommunity();

  document.getElementById("tab-sobre")?.classList.remove("active");
  document.getElementById("tab-mapa")?.classList.add("active");

  document.getElementById("btn-back-to-map")?.classList.add("hidden");
  document.getElementById("btn-open-hexaclima")?.classList.remove("hidden");
  document.getElementById("btn-refresh-points")?.classList.remove("hidden");
  document.getElementById("btn-open-sobre")?.classList.remove("hidden");

  document.querySelectorAll(".nav-btn").forEach((b) => {
    const isActive = b.dataset.community === targetCommId;
    b.classList.toggle("active", isActive);
    b.setAttribute("aria-selected", String(isActive));
  });
  updateNavIndicator(targetComm.tabIndex, true);

  if (targetCommId !== activeCommunityId) {
    activateCommunity(targetCommId, { silentToast: true, animateCamera: true });
  } else {
    updateHeaderForCommunity(targetComm, true);
  }

  if (map) {
    setTimeout(() => map.invalidateSize(), 100);
  }
}

function initNavigation() {
  const navButtons = document.querySelectorAll(".nav-btn");
  const openSobreBtn = document.getElementById("btn-open-sobre");
  const backHeaderBtn = document.getElementById("btn-back-to-map");
  const backCardBtn = document.getElementById("btn-sobre-back-card");

  navButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const communityId = btn.dataset.community;
      if (communityId) {
        showMapView(communityId);
      }
    });
  });

  openSobreBtn?.addEventListener("click", showSobreView);
  backHeaderBtn?.addEventListener("click", () => showMapView(activeCommunityId));
  backCardBtn?.addEventListener("click", () => showMapView(activeCommunityId));
}

async function activateCommunity(communityId, { silentToast = true, animateCamera = true } = {}) {
  const comm = COMMUNITIES[communityId] || COMMUNITIES["jardim-uchoa"];
  activeCommunityId = comm.id;
  activeThemeId = window.FormatRules.getDefaultThemeId(activeCommunityId);
  activeRuleFilter = "Todos";
  activityBannerDismissed = false;

  updateHeaderForCommunity(comm, animateCamera);
  updateNavIndicator(comm.tabIndex, true);

  if (isPinModeActive) {
    exitPinMode();
  }
  document.getElementById("layers-panel")?.classList.add("hidden");
  document.getElementById("btn-toggle-layers-panel")?.setAttribute("aria-expanded", "false");

  populateThemeSelectors();
  renderLegendAndFilterPills();
  updateFilterBadge();

  // Limpa marcadores antigos antes de mover a câmera para evitar repintura pesada durante o voo
  if (pointsLayerGroup) {
    pointsLayerGroup.clearLayers();
  }
  if (pendingRenderAfterMove) {
    clearTimeout(pendingRenderAfterMove);
    pendingRenderAfterMove = null;
  }

  // Carrega KML e pontos em paralelo (com cache em memória) e faz UMA ÚNICA transição suave de câmera
  const [boundaryBounds] = await Promise.all([
    loadCommunityBoundary(comm),
    loadRiskPoints({ silentIfUnconfigured: silentToast, deferRender: animateCamera })
  ]);

  if (comm.id !== activeCommunityId) return;

  if (map) {
    map.stop();
    if (animateCamera) {
      let rendered = false;
      const finishRender = () => {
        if (rendered || comm.id !== activeCommunityId) return;
        rendered = true;
        if (pendingRenderAfterMove) {
          clearTimeout(pendingRenderAfterMove);
          pendingRenderAfterMove = null;
        }
        requestAnimationFrame(() => renderRiskPoints());
      };

      map.once("moveend", finishRender);
      pendingRenderAfterMove = setTimeout(finishRender, 780);

      if (boundaryBounds && boundaryBounds.isValid()) {
        map.flyToBounds(boundaryBounds, {
          padding: [44, 44],
          maxZoom: 16,
          duration: 0.62,
          easeLinearity: 0.35
        });
      } else {
        map.flyTo(comm.center, comm.zoom, {
          duration: 0.62,
          easeLinearity: 0.35
        });
      }
    } else {
      if (boundaryBounds && boundaryBounds.isValid()) {
        map.fitBounds(boundaryBounds, { padding: [44, 44], maxZoom: 16 });
      } else {
        map.setView(comm.center, comm.zoom);
      }
      renderRiskPoints();
    }
  }
}

// ============================================================================
// INTEGRAÇÃO HEXACLIMA DENTRO DO APP (TELA CHEIA COM IFRAME)
// ============================================================================
function initHexaClimaOverlay() {
  const openBtn = document.getElementById("btn-open-hexaclima");
  const closeBtn = document.getElementById("btn-close-hexaclima");
  const overlay = document.getElementById("hexaclima-overlay");
  const iframe = document.getElementById("hexaclima-iframe");
  const loader = document.getElementById("hexaclima-loader");
  const extLink = document.getElementById("btn-hexaclima-external");

  if (!openBtn || !overlay || !iframe) return;

  if (extLink) {
    extLink.href = HEXACLIMA_URL;
  }

  iframe.addEventListener("load", () => {
    if (loader) loader.classList.add("hidden");
  });

  openBtn.addEventListener("click", () => {
    document.body.classList.add("hexaclima-open");
    overlay.classList.remove("closing", "hidden");
    if (!hexaclimaLoaded) {
      if (loader) loader.classList.remove("hidden");
      iframe.src = HEXACLIMA_URL;
      hexaclimaLoaded = true;
      setTimeout(() => {
        if (loader) loader.classList.add("hidden");
      }, 6500);
    }
  });

  closeBtn?.addEventListener("click", () => {
    overlay.classList.add("closing");
    setTimeout(() => {
      overlay.classList.add("hidden");
      overlay.classList.remove("closing");
      document.body.classList.remove("hexaclima-open");
    }, 260);
  });
}

// ============================================================================
// MODAL DE RESUMO DA COMUNIDADE (TEXTUAL + DADOS DINÂMICOS COM FORMAT RULES)
// ============================================================================
function initSummaryModal() {
  const openBtn = document.getElementById("btn-open-summary");
  const closeBtn = document.getElementById("btn-close-summary");
  const modal = document.getElementById("summary-modal");
  if (!openBtn || !modal) return;

  openBtn.addEventListener("click", () => {
    renderCommunitySummary();
    modal.classList.remove("hidden");
  });

  const closeModal = () => modal.classList.add("hidden");
  closeBtn?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
}

function renderCommunitySummary() {
  const comm = getActiveCommunity();
  const titleEl = document.getElementById("summary-modal-title");
  const subtitleEl = document.getElementById("summary-modal-subtitle");
  const pillsEl = document.getElementById("summary-territory-pills");
  const textEl = document.getElementById("summary-textual-content");
  const kpiEl = document.getElementById("summary-kpi-grid");
  const chartsEl = document.getElementById("summary-charts-container");

  if (titleEl) titleEl.textContent = `Resumo — ${comm.shortTitle}`;
  if (subtitleEl) subtitleEl.textContent = `${comm.name} (${comm.subtitle})`;

  // Metadados territoriais
  if (pillsEl) {
    pillsEl.innerHTML = "";
    (comm.summaryPills || []).forEach((label) => {
      const span = document.createElement("span");
      span.className = "territory-pill";
      span.textContent = label;
      pillsEl.appendChild(span);
    });
  }

  if (textEl) {
    textEl.textContent = comm.summaryText || "";
  }

  // Cálculos dinâmicos dos registros carregados
  const total = allPoints.length;
  const validPoints = allPoints.filter(
    (p) => Number.isFinite(parseFloat(p.latitude)) && Number.isFinite(parseFloat(p.longitude))
  );
  const validCount = validPoints.length;
  const manualCount = Math.max(0, total - validCount);

  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="summary-kpi-card">
        <span class="summary-kpi-value">${total}</span>
        <span class="summary-kpi-label">Total de registros</span>
      </div>
      <div class="summary-kpi-card">
        <span class="summary-kpi-value" style="color:#15803d">${validCount}</span>
        <span class="summary-kpi-label">No mapa (validados)</span>
      </div>
      <div class="summary-kpi-card">
        <span class="summary-kpi-value" style="color:${manualCount > 0 ? "#c2410c" : "#64748b"}">${manualCount}</span>
        <span class="summary-kpi-label">Revisão manual</span>
      </div>
    `;
  }

  // Barras horizontais coloridas usando as regras oficiais de www/formatRules.js
  if (chartsEl && window.FormatRules) {
    chartsEl.innerHTML = "";
    const themesToDisplay = comm.summaryThemes || [window.FormatRules.getDefaultThemeId(comm.id)];

    themesToDisplay.forEach((themeId) => {
      const themeDef = window.FormatRules.getThemeDefinition(comm.id, themeId);
      const legendItems = window.FormatRules.getLegendItems(comm.id, themeId);
      const counts = {};
      legendItems.forEach((item) => {
        counts[item.id] = 0;
      });

      allPoints.forEach((pt) => {
        const rule = window.FormatRules.resolveRule(pt, comm.id, themeId);
        if (counts[rule.id] !== undefined) {
          counts[rule.id] += 1;
        }
      });

      const groupDiv = document.createElement("div");
      groupDiv.className = "summary-chart-group";

      let groupHtml = `<h4 class="summary-chart-title">${escapeHtml(themeDef.label)}</h4>`;
      legendItems.forEach((item) => {
        const count = counts[item.id] || 0;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        const barWidth = total > 0 ? Math.max(count > 0 ? 4 : 0, (count / total) * 100) : 0;

        groupHtml += `
          <div class="summary-bar-row">
            <div class="summary-bar-header">
              <span class="summary-bar-label">
                <span class="summary-bar-dot" style="background:${item.color}"></span>
                <span>${escapeHtml(item.label)}</span>
              </span>
              <span>${count} (${pct}%)</span>
            </div>
            <div class="summary-bar-track">
              <div class="summary-bar-fill" style="width:${barWidth.toFixed(1)}%; background:${item.color}"></div>
            </div>
          </div>
        `;
      });

      groupDiv.innerHTML = groupHtml;
      chartsEl.appendChild(groupDiv);
    });
  }
}

// ============================================================================
// SELETOR DE LEGENDA TEMÁTICA, LEGENDA COMPACTA E CHIPS DE FILTRO
// ============================================================================
function initThemeSelectorsAndLegend() {
  const legendEl = document.getElementById("map-legend");
  const toggleBtn = document.getElementById("btn-toggle-legend");
  const menuSelect = document.getElementById("theme-select-menu");
  const legendSelect = document.getElementById("theme-select-legend");

  if (toggleBtn && legendEl) {
    toggleBtn.addEventListener("click", () => {
      const isCollapsed = legendEl.classList.toggle("collapsed");
      toggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
    });
  }

  const onThemeChange = (newThemeId) => {
    if (!newThemeId || newThemeId === activeThemeId) return;
    activeThemeId = newThemeId;
    activeRuleFilter = "Todos";

    if (menuSelect) menuSelect.value = activeThemeId;
    if (legendSelect) legendSelect.value = activeThemeId;

    renderLegendAndFilterPills();
    updateFilterBadge();
    renderRiskPoints();
  };

  menuSelect?.addEventListener("change", () => onThemeChange(menuSelect.value));
  legendSelect?.addEventListener("change", () => onThemeChange(legendSelect.value));
}

function populateThemeSelectors() {
  if (!window.FormatRules) return;
  const themes = window.FormatRules.getThemesForCommunity(activeCommunityId);
  const selects = [
    document.getElementById("theme-select-menu"),
    document.getElementById("theme-select-legend")
  ];

  selects.forEach((sel) => {
    if (!sel) return;
    sel.innerHTML = "";
    themes.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t.id;
      opt.textContent = t.label;
      sel.appendChild(opt);
    });
    sel.value = activeThemeId;
  });
}

function renderLegendAndFilterPills() {
  if (!window.FormatRules) return;

  const themeDef = window.FormatRules.getThemeDefinition(activeCommunityId, activeThemeId);
  const items = window.FormatRules.getLegendItems(activeCommunityId, activeThemeId);

  const titleEl = document.getElementById("legend-title");
  if (titleEl) titleEl.textContent = themeDef.label;

  const legendList = document.getElementById("legend-items");
  if (legendList) {
    legendList.innerHTML = "";
    items.forEach((item) => {
      const li = document.createElement("li");
      li.className = "legend-item";
      li.innerHTML =
        `<span class="legend-swatch" style="background:${item.color}"></span>` +
        `<span>${escapeHtml(item.label)}</span>`;
      legendList.appendChild(li);
    });
  }

  const filtersContainer = document.getElementById("category-filters");
  if (filtersContainer) {
    filtersContainer.innerHTML = "";

    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "filter-pill" + (activeRuleFilter === "Todos" ? " active" : "");
    allBtn.dataset.ruleId = "Todos";
    allBtn.textContent = "Todos";
    filtersContainer.appendChild(allBtn);

    items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-pill" + (activeRuleFilter === item.id ? " active" : "");
      btn.dataset.ruleId = item.id;
      btn.innerHTML =
        `<span class="pill-dot" style="background:${item.color}"></span>` +
        escapeHtml(item.label);
      filtersContainer.appendChild(btn);
    });
  }
}

// ============================================================================
// ALERTA DE ALTA ATIVIDADE NAS ÚLTIMAS 24 HORAS (>= 5 REGISTROS)
// ============================================================================
function initActivityBanner() {
  const closeBtn = document.getElementById("btn-close-activity-banner");
  const banner = document.getElementById("high-activity-banner");
  if (!closeBtn || !banner) return;

  closeBtn.addEventListener("click", () => {
    activityBannerDismissed = true;
    banner.classList.add("hidden");
  });
}

function checkHighActivityAlert(points) {
  const banner = document.getElementById("high-activity-banner");
  const textEl = document.getElementById("high-activity-text");
  if (!banner || !textEl) return;

  const now = Date.now();
  const window24hMs = 24 * 60 * 60 * 1000;

  let countLast24h = 0;
  (points || []).forEach((point) => {
    if (!point || !point.data_hora) return;
    const parsed = new Date(point.data_hora);
    const ts = parsed.getTime();
    if (!Number.isNaN(ts) && now - ts <= window24hMs && ts <= now + 5 * 60 * 1000) {
      countLast24h += 1;
    }
  });

  if (countLast24h >= HIGH_ACTIVITY_THRESHOLD_24H && !activityBannerDismissed) {
    textEl.textContent = `Alta atividade: ${countLast24h} novos registros nas últimas 24h`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

// ============================================================================
// MAPA LEAFLET (SATÉLITE ESRI POR PADRÃO + OPENSTREETMAP)
// ============================================================================
function initMap() {
  const initial = getActiveCommunity();
  map = L.map("map", {
    zoomControl: false,
    attributionControl: true
  }).setView(initial.center, initial.zoom);

  const esriImagery = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 19,
      updateWhenZooming: false,
      updateWhenIdle: true,
      keepBuffer: 4,
      attribution: "Tiles &copy; Esri"
    }
  );

  const esriTransportation = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 19,
      opacity: 0.85,
      updateWhenZooming: false,
      updateWhenIdle: true,
      keepBuffer: 4
    }
  );

  const esriLabels = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 19,
      updateWhenZooming: false,
      updateWhenIdle: true,
      keepBuffer: 4
    }
  );

  satelliteLayerGroup = L.layerGroup([esriImagery, esriTransportation, esriLabels]);

  osmLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    updateWhenZooming: false,
    updateWhenIdle: true,
    keepBuffer: 4,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  });

  satelliteLayerGroup.addTo(map);
  activeBaseLayer = "satellite";

  pointsLayerGroup = L.layerGroup().addTo(map);

  map.on("click", (e) => {
    if (!isPinModeActive) return;
    placeOrMoveDraftPin(e.latlng);
  });
}

function setBaseLayer(type) {
  if (!map || type === activeBaseLayer) return;

  const btnMap = document.getElementById("btn-layer-map");
  const btnSat = document.getElementById("btn-layer-satellite");

  if (type === "satellite") {
    if (map.hasLayer(osmLayer)) map.removeLayer(osmLayer);
    satelliteLayerGroup.addTo(map);
    btnSat.classList.add("active");
    btnMap.classList.remove("active");
  } else {
    if (map.hasLayer(satelliteLayerGroup)) map.removeLayer(satelliteLayerGroup);
    osmLayer.addTo(map);
    btnMap.classList.add("active");
    btnSat.classList.remove("active");
  }

  activeBaseLayer = type;
}

function initMapControls() {
  document.getElementById("btn-layer-map").addEventListener("click", () => setBaseLayer("map"));
  document
    .getElementById("btn-layer-satellite")
    .addEventListener("click", () => setBaseLayer("satellite"));

  // Botão atualizar com rotação suave 360° ao clicar
  const refreshBtn = document.getElementById("btn-refresh-points");
  refreshBtn.addEventListener("click", () => {
    refreshBtn.classList.remove("spin-once");
    void refreshBtn.offsetWidth;
    refreshBtn.classList.add("spin-once");
    loadRiskPoints({ silentIfUnconfigured: false, forceRefresh: true });
  });

  const layersBtn = document.getElementById("btn-toggle-layers-panel");
  const layersPanel = document.getElementById("layers-panel");

  layersBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = layersPanel.classList.toggle("hidden");
    layersBtn.setAttribute("aria-expanded", String(!isHidden));
  });

  document.getElementById("btn-close-layers-panel").addEventListener("click", () => {
    layersPanel.classList.add("hidden");
    layersBtn.setAttribute("aria-expanded", "false");
  });

  document.addEventListener("click", (e) => {
    if (
      !layersPanel.classList.contains("hidden") &&
      !layersPanel.contains(e.target) &&
      !layersBtn.contains(e.target)
    ) {
      layersPanel.classList.add("hidden");
      layersBtn.setAttribute("aria-expanded", "false");
    }
  });

  document.getElementById("category-filters").addEventListener("click", (event) => {
    const pill = event.target.closest(".filter-pill");
    if (!pill) return;

    activeRuleFilter = pill.dataset.ruleId || "Todos";
    document.querySelectorAll("#category-filters .filter-pill").forEach((el) => {
      el.classList.toggle("active", el === pill);
    });
    updateFilterBadge();
    renderRiskPoints();
  });

  document.getElementById("btn-locate-me").addEventListener("click", async () => {
    showToast("Localizando seu GPS...");
    try {
      const coords = await getCurrentPosition();
      const latLng = [coords.latitude, coords.longitude];

      if (userLocationMarker) {
        userLocationMarker.setLatLng(latLng);
      } else {
        userLocationMarker = L.circleMarker(latLng, {
          radius: 8,
          fillColor: "#1a73e8",
          color: "#ffffff",
          weight: 3,
          fillOpacity: 1
        })
          .bindPopup("Sua localização atual")
          .addTo(map);
      }

      map.flyTo(latLng, 16, { duration: 0.8 });

      if (isPinModeActive) {
        placeOrMoveDraftPin(L.latLng(coords.latitude, coords.longitude));
      }

      showToast("GPS atualizado!", false, 1800);
    } catch (err) {
      showToast("Não foi possível obter o GPS: " + err.message, true, 3200);
    }
  });
}

function updateFilterBadge() {
  const badge = document.getElementById("filter-active-badge");
  if (!badge) return;
  const hasActive = activeRuleFilter !== "Todos";
  badge.classList.toggle("hidden", !hasActive);
}

function showToast(message, isError = false, durationMs = 2600) {
  const el = document.getElementById("map-toast");
  if (!el) return;

  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  el.textContent = message;
  el.classList.remove("hidden", "error");
  if (isError) el.classList.add("error");

  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      el.classList.add("hidden");
    }, durationMs);
  }
}

// ============================================================================
// PINOS ESTILO GOTA CONECTADOS AO MOTOR DE FORMAT RULES
// ============================================================================
function getPinIconForRule(rule, isDraft = false, sproutDelayMs = 0) {
  const width = isDraft ? 42 : 34;
  const height = isDraft ? 54 : 44;
  const html = window.FormatRules.createTeardropPinHtml(rule, isDraft, sproutDelayMs);

  return L.divIcon({
    className: "teardrop-pin-wrapper",
    html: html,
    iconSize: [width, height],
    iconAnchor: [width / 2, height - 2],
    popupAnchor: [0, -(height - 6)]
  });
}

function getDraftPinIcon() {
  const plusPath =
    '<line x1="12" y1="8.2" x2="12" y2="15.8" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/><line x1="8.2" y1="12" x2="15.8" y2="12" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/>';
  return getPinIconForRule({ color: "#e67e22", iconPath: plusPath }, true);
}

// ============================================================================
// FERRAMENTA DE MARCAR PONTO COM PINO DIRETO NO MAPA
// ============================================================================
function initPinPlacementMode() {
  const fabBtn = document.getElementById("btn-start-pin-mode");
  const cancelBtn = document.getElementById("btn-pin-cancel");
  const confirmBtn = document.getElementById("btn-pin-confirm");

  fabBtn.addEventListener("click", enterPinMode);
  cancelBtn.addEventListener("click", exitPinMode);

  confirmBtn.addEventListener("click", () => {
    if (!draftPinMarker) return;
    const pos = draftPinMarker.getLatLng();
    selectedPinCoords = { lat: pos.lat, lng: pos.lng };
    exitPinMode();
    openRegisterModal(selectedPinCoords);
  });
}

function enterPinMode() {
  if (!map) return;
  isPinModeActive = true;

  document.getElementById("layers-panel")?.classList.add("hidden");
  document.getElementById("btn-toggle-layers-panel")?.setAttribute("aria-expanded", "false");

  document.getElementById("btn-start-pin-mode")?.classList.add("hidden");
  document.getElementById("bottomleft-stack")?.classList.add("hidden");
  document.getElementById("pwa-install-banner")?.classList.add("hidden");
  document.getElementById("btn-locate-me").style.bottom = "calc(184px + env(safe-area-inset-bottom, 0px))";
  document.getElementById("pin-mode-bar")?.classList.remove("hidden");

  placeOrMoveDraftPin(map.getCenter());
}

function placeOrMoveDraftPin(latlng) {
  if (draftPinMarker) {
    draftPinMarker.setLatLng(latlng);
  } else {
    draftPinMarker = L.marker(latlng, {
      icon: getDraftPinIcon(),
      draggable: true,
      zIndexOffset: 1000
    }).addTo(map);
  }
}

function exitPinMode() {
  isPinModeActive = false;

  if (draftPinMarker && map) {
    map.removeLayer(draftPinMarker);
    draftPinMarker = null;
  }

  document.getElementById("pin-mode-bar")?.classList.add("hidden");
  document.getElementById("btn-start-pin-mode")?.classList.remove("hidden");
  document.getElementById("bottomleft-stack")?.classList.remove("hidden");
  document.getElementById("btn-locate-me").style.bottom = "";
}

// ============================================================================
// CARREGAMENTO DOS PONTOS POR COMUNIDADE
// ============================================================================
async function loadRiskPoints({ silentIfUnconfigured = false, deferRender = false, forceRefresh = false } = {}) {
  const refreshBtn = document.getElementById("btn-refresh-points");
  const comm = getActiveCommunity();
  const isLocalMode = !isAppsScriptConfigured();

  // Usa cache em memória para trocas instantâneas entre comunidades
  if (isLocalMode && !forceRefresh && localDatasetCache[comm.id]) {
    allPoints = localDatasetCache[comm.id];
    if (!deferRender) renderRiskPoints();
    checkHighActivityAlert(allPoints);
    return;
  }

  refreshBtn.classList.add("spinning");

  try {
    const url = isLocalMode ? comm.datasetUrl : APPS_SCRIPT_URL;
    const response = await fetch(url, {
      method: "GET",
      cache: forceRefresh ? "no-store" : "default"
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    const payload = await response.json();
    const list = Array.isArray(payload) ? payload : payload.data || payload.points || [];

    if (payload && payload.confirmacoes && typeof payload.confirmacoes === "object") {
      serverConfirmationCounts = Object.assign({}, serverConfirmationCounts, payload.confirmacoes);
    }

    if (isLocalMode) {
      localDatasetCache[comm.id] = list;
    }

    if (comm.id !== activeCommunityId) return;

    allPoints = list;
    if (!deferRender) renderRiskPoints();
    checkHighActivityAlert(allPoints);

    if (isLocalMode) {
      const validCount = allPoints.filter(
        (p) => Number.isFinite(parseFloat(p.latitude)) && Number.isFinite(parseFloat(p.longitude))
      ).length;
      if (!silentIfUnconfigured) {
        showToast(`${comm.shortTitle}: ${validCount} de ${allPoints.length} pontos no mapa.`, false, 2200);
      }
    } else {
      showToast(`${allPoints.length} ocorrência(s) carregada(s).`, false, 1800);
    }
  } catch (err) {
    showToast("Falha ao carregar pontos: " + err.message, true, 3200);
  } finally {
    refreshBtn.classList.remove("spinning");
  }
}

function renderRiskPoints() {
  if (!pointsLayerGroup || !window.FormatRules) return;
  pointsLayerGroup.clearLayers();

  const coordBuckets = {};
  let renderedIndex = 0;

  allPoints.forEach((point) => {
    const lat = parseFloat(point.latitude);
    const lng = parseFloat(point.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const rule = window.FormatRules.resolveRule(point, activeCommunityId, activeThemeId);
    if (activeRuleFilter !== "Todos" && rule.id !== activeRuleFilter) {
      return;
    }

    const bucketKey = lat.toFixed(5) + "," + lng.toFixed(5);
    const indexInBucket = coordBuckets[bucketKey] || 0;
    coordBuckets[bucketKey] = indexInBucket + 1;

    let displayLat = lat;
    let displayLng = lng;
    if (indexInBucket > 0) {
      const ring = Math.floor((indexInBucket - 1) / 8) + 1;
      const angle = ((indexInBucket - 1) * 2 * Math.PI) / 8;
      const radiusDeg = 0.00013 * ring;
      displayLat = lat + Math.sin(angle) * radiusDeg;
      displayLng = lng + Math.cos(angle) * radiusDeg;
    }

    // Atraso suave escalonado (efeito onda rápida ~0.32s) para os pinos brotarem no mapa
    const delayMs = (renderedIndex % 16) * 20;
    renderedIndex += 1;

    const pointId = getPointUniqueId(point, lat, lng);
    const marker = L.marker([displayLat, displayLng], {
      icon: getPinIconForRule(rule, false, delayMs)
    });

    marker._pointId = pointId;
    marker._pointData = point;
    marker._pointRule = rule;
    marker._pointLat = lat;
    marker._pointLng = lng;

    const isMobileViewport = window.innerWidth <= 540;
    marker.bindPopup(buildPointPopup(point, rule, lat, lng), {
      maxWidth: isMobileViewport ? 272 : 300,
      maxHeight: isMobileViewport ? 300 : 380,
      autoPan: true,
      autoPanPaddingTopLeft: L.point(14, isMobileViewport ? 118 : 92),
      autoPanPaddingBottomRight: L.point(14, isMobileViewport ? 96 : 86)
    });
    marker.addTo(pointsLayerGroup);
  });
}

function formatGeoStatusBadge(status) {
  const s = String(status || "").toUpperCase();
  if (s === "VALIDADO_AUTO") {
    return '<span class="popup-geo-badge popup-geo-valid">Validação Geo: Validado na Cerca</span>';
  }
  if (s === "VALIDADO_FALLBACK") {
    return '<span class="popup-geo-badge popup-geo-fallback">Validação Geo: Validado por Logradouro</span>';
  }
  if (s === "VALIDADO_MAPA") {
    return '<span class="popup-geo-badge popup-geo-valid">Validação Geo: Marcado no Mapa</span>';
  }
  if (s === "REVISAO_MANUAL") {
    return '<span class="popup-geo-badge popup-geo-manual">Validação Geo: Revisão Manual</span>';
  }
  return "";
}

function normalizeDrivePhotoLinks(rawUrl, rawOriginalUrl) {
  const url = String(rawUrl || "").trim();
  const orig = String(rawOriginalUrl || url).trim();
  if (!url) return null;

  const idMatch =
    url.match(/[?&]id=([a-zA-Z0-9_-]+)/) || url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);

  if (idMatch && idMatch[1]) {
    const fileId = idMatch[1];
    return {
      thumbUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w600`,
      fullUrl:
        orig && orig.startsWith("http") ? orig : `https://drive.google.com/file/d/${fileId}/view`
    };
  }

  if (url.startsWith("http")) {
    return { thumbUrl: url, fullUrl: orig || url };
  }

  return null;
}

function appendFieldHtml(label, value) {
  const v = String(value || "").trim();
  if (!v) return "";
  return `<p class="popup-field"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(v)}</p>`;
}

function buildPointPopup(point, rule, lat, lng) {
  const dateStr = point.data_hora ? formatDateTime(point.data_hora) : "";

  let html = '<div class="popup-card">';
  html += `<span class="popup-badge" style="background:${rule.color}">${escapeHtml(rule.shortLabel || point.categoria || "Registro")}</span>`;

  if (point.endereco) {
    html += `<h4 class="popup-title">${escapeHtml(point.endereco)}</h4>`;
  }
  if (dateStr) {
    html += `<div class="popup-date">${escapeHtml(dateStr)}</div>`;
  }

  if (activeCommunityId === "jardim-uchoa") {
    html += appendFieldHtml("Tipo", point.tipo_observacao);
    html += appendFieldHtml("Problema principal", point.problema_principal);
    html += appendFieldHtml("Grau de risco", point.grau_risco);
    html += appendFieldHtml("Tempo para voltar ao normal", point.tempo_retorno);
    html += appendFieldHtml("Espaço positivo / recurso", point.espaco_positivo);
    html += appendFieldHtml("Como ajuda a comunidade", point.como_ajuda);
    html += appendFieldHtml("Medida de proteção", point.medida_protecao);
    html += appendFieldHtml("Demanda urgente", point.demanda_urgente);
    html += appendFieldHtml("Descrição / Memória", point.descricao);
    html += appendFieldHtml("Mais informações", point.mais_informacoes);
  } else if (activeCommunityId === "dois-carneiros") {
    html += appendFieldHtml("Tipo de apontamento", point.tipo_apontamento);
    html += appendFieldHtml("Apontamento específico", point.apontamento);
    html += appendFieldHtml("Detalhes adicionais", point.descricao);
  } else {
    html += appendFieldHtml("Altura da água", point.altura_agua);
    html += appendFieldHtml("Tempo de subida", point.tempo_subida);
    html += appendFieldHtml("Impacto", point.impacto);
    html += appendFieldHtml("Frequência", point.frequencia);
    if (!point.altura_agua && !point.tempo_subida && !point.impacto && !point.frequencia && point.descricao) {
      html += `<p class="popup-desc">${escapeHtml(point.descricao)}</p>`;
    }
  }

  if (point.geo_status) {
    html += `<div>${formatGeoStatusBadge(point.geo_status)}</div>`;
  }

  html += `<div class="popup-date" style="margin-top:6px;">GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}</div>`;

  const photo = normalizeDrivePhotoLinks(point.foto_url, point.foto_original_url);
  if (photo) {
    html += `<a href="${escapeHtml(photo.fullUrl)}" target="_blank" rel="noopener noreferrer" title="Abrir foto em tamanho real">`;
    html += `<img class="popup-photo" src="${escapeHtml(photo.thumbUrl)}" alt="Foto do local" loading="lazy" />`;
    html += "</a>";
  }

  const pointId = getPointUniqueId(point, lat, lng);
  html += buildConfirmBarHtml(pointId, point);

  html += "</div>";
  return html;
}

// ============================================================================
// CONTORNO KML POR COMUNIDADE (CARREGADO AUTOMATICAMENTE NO MAPA)
// ============================================================================
async function loadCommunityBoundary(comm) {
  if (!map) return null;
  const token = ++boundaryLoadToken;

  if (boundaryLayer && map.hasLayer(boundaryLayer)) {
    map.removeLayer(boundaryLayer);
    boundaryLayer = null;
  }

  if (!comm || !comm.kmlUrl) return null;

  try {
    let geojson = kmlGeoJsonCache[comm.id];

    if (!geojson) {
      const response = await fetch(comm.kmlUrl);
      if (!response.ok) return null;

      const kmlText = await response.text();
      if (token !== boundaryLoadToken) return null;

      const xml = new DOMParser().parseFromString(kmlText, "text/xml");
      if (xml.querySelector("parsererror")) return null;

      geojson = kmlToGeoJSON(xml);
      if (!geojson || !geojson.features || geojson.features.length === 0) return null;
      kmlGeoJsonCache[comm.id] = geojson;
    }

    if (token !== boundaryLoadToken) return null;

    boundaryLayer = L.geoJSON(geojson, {
      interactive: false,
      style: () => ({
        color: "#ff0000",
        weight: 3,
        opacity: 0.95,
        fill: false
      })
    }).addTo(map);

    const bounds = boundaryLayer.getBounds();
    return bounds && bounds.isValid() ? bounds : null;
  } catch (_) {
    return null;
  }
}

function kmlToGeoJSON(xmlDoc) {
  const features = [];
  const placemarks = xmlDoc.getElementsByTagName("Placemark");

  for (let i = 0; i < placemarks.length; i++) {
    const pm = placemarks[i];
    const props = {};

    const nameEl = pm.getElementsByTagName("name")[0];
    if (nameEl && nameEl.textContent) props.name = nameEl.textContent.trim();

    const descEl = pm.getElementsByTagName("description")[0];
    if (descEl && descEl.textContent) props.description = descEl.textContent.trim();

    const simpleDatas = pm.getElementsByTagName("SimpleData");
    for (let j = 0; j < simpleDatas.length; j++) {
      const sd = simpleDatas[j];
      const key = sd.getAttribute("name");
      if (key) props[key] = sd.textContent.trim();
    }

    const geometries = extractKmlGeometries(pm);
    geometries.forEach((geometry) => {
      features.push({
        type: "Feature",
        properties: props,
        geometry
      });
    });
  }

  return {
    type: "FeatureCollection",
    features
  };
}

function extractKmlGeometries(node) {
  const results = [];

  const points = node.getElementsByTagName("Point");
  for (let i = 0; i < points.length; i++) {
    const coords = parseKmlCoordinates(points[i]);
    if (coords.length > 0) {
      results.push({ type: "Point", coordinates: coords[0] });
    }
  }

  const lines = node.getElementsByTagName("LineString");
  for (let i = 0; i < lines.length; i++) {
    const coords = parseKmlCoordinates(lines[i]);
    if (coords.length > 1) {
      results.push({ type: "LineString", coordinates: coords });
    }
  }

  const polygons = node.getElementsByTagName("Polygon");
  for (let i = 0; i < polygons.length; i++) {
    const rings = [];
    const outer = polygons[i].getElementsByTagName("outerBoundaryIs")[0];
    if (outer) {
      const outerCoords = parseKmlCoordinates(outer);
      if (outerCoords.length >= 3) rings.push(outerCoords);
    }
    const inners = polygons[i].getElementsByTagName("innerBoundaryIs");
    for (let j = 0; j < inners.length; j++) {
      const innerCoords = parseKmlCoordinates(inners[j]);
      if (innerCoords.length >= 3) rings.push(innerCoords);
    }
    if (rings.length > 0) {
      results.push({ type: "Polygon", coordinates: rings });
    }
  }

  return results;
}

function parseKmlCoordinates(parentNode) {
  const coordNode = parentNode.getElementsByTagName("coordinates")[0];
  if (!coordNode || !coordNode.textContent) return [];

  return coordNode.textContent
    .trim()
    .split(/\s+/)
    .map((tuple) => {
      const parts = tuple.split(",").map(Number);
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        return [parts[0], parts[1]];
      }
      return null;
    })
    .filter(Boolean);
}

// ============================================================================
// CAPTURA DE GPS (Capacitor Geolocation com fallback para navegador)
// ============================================================================
async function getCurrentPosition() {
  const capGeo = window.Capacitor?.Plugins?.Geolocation;

  if (capGeo) {
    try {
      const perms = await capGeo.checkPermissions();
      if (perms.location !== "granted" && perms.coarseLocation !== "granted") {
        await capGeo.requestPermissions();
      }
    } catch (_) {}

    const pos = await capGeo.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    });

    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy
    };
  }

  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocalização não suportada neste dispositivo."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy
        }),
      (err) => reject(new Error(err.message || "Permissão de GPS negada.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

// ============================================================================
// CÂMERA E GALERIA (Capacitor Camera com fallback para input file)
// ============================================================================
async function capturePhoto(source) {
  const capCamera = window.Capacitor?.Plugins?.Camera;

  if (capCamera) {
    try {
      const photo = await capCamera.getPhoto({
        quality: 75,
        allowEditing: false,
        resultType: "dataUrl",
        source: source === "CAMERA" ? "CAMERA" : "PHOTOS",
        width: 1280
      });

      if (photo && photo.dataUrl) {
        const compressed = await compressDataUrl(photo.dataUrl, 1280, 0.75);
        setPhotoPreview(compressed);
      }
      return;
    } catch (err) {
      const msg = String(err?.message || err || "");
      if (msg.toLowerCase().includes("cancel")) return;
    }
  }

  const inputId = source === "CAMERA" ? "input-photo-camera" : "input-photo-gallery";
  document.getElementById(inputId).click();
}

function handleFileInputPhoto(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const compressed = await compressDataUrl(e.target.result, 1280, 0.75);
      setPhotoPreview(compressed);
    } catch (_) {
      setPhotoPreview(e.target.result);
    }
  };
  reader.readAsDataURL(file);
  event.target.value = "";
}

function compressDataUrl(dataUrl, maxDimension, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;

      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function setPhotoPreview(dataUrl) {
  currentPhotoDataUrl = dataUrl;
  const wrapper = document.getElementById("photo-preview-wrapper");
  const img = document.getElementById("photo-preview-img");
  img.src = dataUrl;
  wrapper.classList.remove("hidden");
}

function clearPhotoPreview() {
  currentPhotoDataUrl = "";
  const wrapper = document.getElementById("photo-preview-wrapper");
  const img = document.getElementById("photo-preview-img");
  img.src = "";
  wrapper.classList.add("hidden");
}

// ============================================================================
// MODAL DE REGISTRO E ENVIO VIA FETCH
// ============================================================================
function openRegisterModal(coords) {
  const modal = document.getElementById("register-modal");
  const inputLat = document.getElementById("input-lat");
  const inputLng = document.getElementById("input-lng");
  const badge = document.getElementById("selected-location-badge");
  const statusEl = document.getElementById("form-status");
  const comm = getActiveCommunity();

  inputLat.value = coords.lat.toFixed(6);
  inputLng.value = coords.lng.toFixed(6);

  const insideArea = window.GeoValidator?.isWithinBounds(coords.lat, coords.lng, activeCommunityId);
  badge.textContent = insideArea
    ? `${comm.name} (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`
    : `Fora da cerca de ${comm.name} (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`;

  statusEl.className = "form-status hidden";
  statusEl.textContent = "";

  modal.classList.remove("hidden");
}

function closeRegisterModal() {
  document.getElementById("register-modal").classList.add("hidden");
}

function initRegisterModal() {
  const modal = document.getElementById("register-modal");
  const catSelect = document.getElementById("input-categoria");
  const alturaGroup = document.getElementById("group-altura-agua");

  document.getElementById("btn-close-modal").addEventListener("click", closeRegisterModal);
  document.getElementById("btn-cancel-modal").addEventListener("click", closeRegisterModal);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeRegisterModal();
  });

  catSelect.addEventListener("change", () => {
    const v = catSelect.value;
    const isFlood = v === "Inundação" || v === "Alagamento";
    alturaGroup.classList.toggle("hidden", !isFlood);
    if (!isFlood) {
      document.getElementById("input-altura-agua").value = "";
    }
  });

  document.getElementById("btn-camera").addEventListener("click", () => capturePhoto("CAMERA"));
  document.getElementById("btn-gallery").addEventListener("click", () => capturePhoto("PHOTOS"));
  document.getElementById("input-photo-camera").addEventListener("change", handleFileInputPhoto);
  document.getElementById("input-photo-gallery").addEventListener("change", handleFileInputPhoto);
  document.getElementById("btn-remove-photo").addEventListener("click", clearPhotoPreview);

  const form = document.getElementById("risk-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const latitude = parseFloat(document.getElementById("input-lat").value);
    const longitude = parseFloat(document.getElementById("input-lng").value);
    const categoria = catSelect.value.trim();
    const alturaAgua = document.getElementById("input-altura-agua").value.trim();
    const descricao = document.getElementById("input-descricao").value.trim();
    const comm = getActiveCommunity();

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      showFormStatus("Posicione o pino no mapa antes de registrar.", "error");
      return;
    }

    if (window.GeoValidator && !window.GeoValidator.isWithinBounds(latitude, longitude, activeCommunityId)) {
      showFormStatus(
        `Ponto fora da cerca geográfica de ${comm.name}. Reposicione o pino dentro da comunidade.`,
        "error"
      );
      return;
    }

    if (!categoria) {
      showFormStatus("Selecione uma categoria.", "error");
      return;
    }

    if (!descricao) {
      showFormStatus("Informe uma descrição da ocorrência.", "error");
      return;
    }

    if (!isAppsScriptConfigured()) {
      showFormStatus(
        "Configure a constante APPS_SCRIPT_URL no topo de www/app.js para enviar novos registros à planilha.",
        "error"
      );
      return;
    }

    const submitBtn = document.getElementById("btn-submit");
    submitBtn.disabled = true;
    submitBtn.textContent = "Enviando...";
    showFormStatus("Enviando registro para a nuvem...", "info");

    const identity = deviceIdentity || getOrCreateDeviceIdentity();
    const payload = {
      data_hora: new Date().toISOString(),
      comunidade: comm.name,
      categoria,
      altura_agua: alturaAgua,
      descricao,
      latitude,
      longitude,
      precisao: null,
      geo_status: "VALIDADO_MAPA",
      device_id: identity.device_id,
      device_type: identity.device_type,
      foto_base64: currentPhotoDataUrl || "",
      foto_nome: currentPhotoDataUrl ? `rederisco_${Date.now()}.jpg` : ""
    };

    try {
      const response = await fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error("Erro HTTP " + response.status);
      }

      const result = await response.json();
      if (result.status === "error") {
        throw new Error(result.message || "Erro no servidor.");
      }

      form.reset();
      alturaGroup.classList.add("hidden");
      clearPhotoPreview();
      closeRegisterModal();
      showToast("Ocorrência registrada com sucesso!", false, 2800);
      loadRiskPoints({ silentIfUnconfigured: true });
    } catch (err) {
      showFormStatus("Falha ao enviar registro: " + err.message, "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Enviar Registro";
    }
  });
}

function showFormStatus(message, type) {
  const el = document.getElementById("form-status");
  if (!el) return;
  el.textContent = message;
  el.className = "form-status " + type;
}

// ============================================================================
// UTILITÁRIOS
// ============================================================================
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateTime(isoString) {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleString("pt-BR");
  } catch (_) {
    return isoString;
  }
}
