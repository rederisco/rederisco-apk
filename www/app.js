// ============================================================================
// CONFIGURAÇÃO DO BACKEND E INTEGRAÇÕES EXTERNAS
// ============================================================================
const APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbycFhhdIwkApzStAD7uskt6VFSWLAG9xor95ZUufK9pnkt6HFoqhktCAPMxwwWPLcWpNw/exec";
const HEXACLIMA_URL = "https://hexacloud.com.br/dashboard/?session=GEOTEC";
const OPEN_METEO_API_URL = "https://api.open-meteo.com/v1/forecast";
const CLOUD_CACHE_TTL_MS = 2 * 60 * 1000;

// ============================================================================
// CONTROLE ADMINISTRATIVO DO STATUS DO CICLO (SOMENTE EDIÇÃO PELO ADMIN)
// Altere o status de qualquer ponto por ID aqui no código, na planilha Google Sheets
// (coluna status_ciclo) ou na futura dashboard administrativa privada.
// Valores aceitos: "Registrado" | "Confirmado" | "Encaminhado" | "Resolvido"
// ============================================================================
const ADMIN_STATUS_OVERRIDES = {
  // Exemplo: "nd-01": "Encaminhado",
};

const HIGH_ACTIVITY_THRESHOLD_24H = 5;
const WELCOME_SESSION_KEY = "rederisco_welcome_seen";
const DEVICE_ID_STORAGE_KEY = "rederisco_device_id";
const DEVICE_FIRST_VISIT_KEY = "rederisco_first_visit";
const DEVICE_TYPE_STORAGE_KEY = "rederisco_device_type";
const CONFIRMATIONS_STORAGE_KEY = "rederisco_confirmacoes";
const OFFLINE_QUEUE_STORAGE_KEY = "rederisco_offline_queue";
const PWA_DISMISSED_SESSION_KEY = "rederisco_pwa_dismissed";
const PUBLIC_APP_CONFIG_CACHE_KEY = "rederisco_remote_app_config";
const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;
const ALLOWED_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_PHOTO_HOSTS = ["drive.google.com", "lh3.googleusercontent.com"];

// Configuração Multi-Comunidade (Rede de Comunidades + Atlas Interativo Dois Carneiros + futuras adições da nuvem)
const COMMUNITIES = {
  "jardim-uchoa": {
    id: "jardim-uchoa",
    section: "rede",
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
    section: "rede",
    tabIndex: 0,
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
    section: "atlas",
    tabIndex: 1,
    name: "Atlas Interativo Dois Carneiros",
    shortTitle: "Atlas Dois Carneiros",
    city: "Jaboatão",
    regionExtra: " • Atlas Interativo",
    subtitle: "Jaboatão • Atlas Interativo",
    center: [-8.1178, -34.9675],
    zoom: 14,
    datasetUrl: "data/dois-carneiros.json",
    kmlUrl: "data/dois-carneiros.kml",
    kmlOptional: true,
    summaryPills: ["Atlas Interativo", "Jaboatão dos Guararapes / PE", "Encostas e Alagamentos"],
    summaryText:
      "Atlas Interativo de Dois Carneiros (Vila Dois Carneiros, Alto Dois Carneiros e entorno em Jaboatão dos Guararapes/PE), reunindo apontamentos comunitários sobre áreas de deslizamento de barreiras, alagamentos, saneamento, iluminação pública, demandas prioritárias e forças comunitárias — estrutura preparada para receber os próximos mapas temáticos do território.",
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
let manchaLayer = null;
let boundaryLayer = null;
let atlasOverlayLayers = {};
let cloudAtlasLayers = [];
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
const weatherCache = {};
let cloudSheetCache = { fetchedAt: 0, points: null };
let pendingRenderAfterMove = null;
let isSyncingOfflineQueue = false;

// Identificação silenciosa (Nível 1), confirmações comunitárias e PWA
let deviceIdentity = null;
let serverConfirmationCounts = {};
let deferredPwaPrompt = null;

// Estado do Modo Posicionar Pino
let isPinModeActive = false;
let remoteAppConfig = {
  public_submissions_enabled: true,
  submissions_by_community: {},
  tabs_enabled: { rede: true, atlas: true, pmrr: true, planos: true, hexaclima: true, confirmacoes: true },
  welcome_popup: {
    mode: "default",
    badge: "",
    title: "Bem-vindo ao RedeRisco!",
    body: "Conectar para Prevenir. Ajude a mapear áreas de risco e fortalecer nossas comunidades.",
    image_url: "",
    cta_text: "Mapear!",
    cta_url: "",
    updated_at: ""
  }
};
let draftPinMarker = null;
let selectedPinCoords = null;
let contactModalOpenedAt = 0;
let summaryAudioRate = 0.88;
let summaryAudioSpeaking = false;

// ============================================================================
// INICIALIZAÇÃO
// ============================================================================
document.addEventListener("DOMContentLoaded", () => {
  deviceIdentity = getOrCreateDeviceIdentity();
  try {
    const cachedCfg = localStorage.getItem(PUBLIC_APP_CONFIG_CACHE_KEY);
    if (cachedCfg) {
      const parsed = JSON.parse(cachedCfg);
      if (parsed && typeof parsed === "object") {
        remoteAppConfig = {
          public_submissions_enabled: parsed.public_submissions_enabled !== false,
          submissions_by_community: Object.assign({}, parsed.submissions_by_community || {}),
          tabs_enabled: Object.assign(
            { rede: true, atlas: true, pmrr: true, planos: true, hexaclima: true, confirmacoes: true },
            parsed.tabs_enabled || {}
          ),
          welcome_popup: Object.assign({}, remoteAppConfig.welcome_popup, parsed.welcome_popup || {})
        };
      }
    }
  } catch (_) {}
  initPwaSupport();
  initWelcomeModal();
  initHubMenuOverlay();
  initNavigation();
  initHexaClimaOverlay();
  initWeatherModal();
  initSummaryModal();
  initContactModal();
  initMap();
  initMapControls();
  initThemeSelectorsAndLegend();
  initActivityBanner();
  initPinPlacementMode();
  initRegisterModal();
  initPopupConfirmationDelegation();
  initOfflineQueueSync();
  applyRemoteAppConfig(remoteAppConfig);

  // Hooks públicos para o módulo PMRR (www/pmrr.js)
  window.__rederiscoGetMap = () => map;
  window.__rederiscoShowToast = showToast;
  window.__rederiscoLoadWeatherForCoords = (pseudoComm) => loadCommunityWeather(pseudoComm);
  window.__rederiscoOnEnterPmrr = () => {
    if (isPinModeActive) exitPinMode();
    setBottomNavMorphed(false);
    boundaryLoadToken += 1;
    if (pendingRenderAfterMove) {
      clearTimeout(pendingRenderAfterMove);
      pendingRenderAfterMove = null;
    }
    document.getElementById("tab-sobre")?.classList.remove("active");
    document.getElementById("tab-planos")?.classList.remove("active");
    document.getElementById("tab-mapa")?.classList.add("active");
    document.getElementById("btn-back-to-map")?.classList.add("hidden");
    document.getElementById("btn-open-hexaclima")?.classList.remove("hidden");
    document.getElementById("btn-refresh-points")?.classList.remove("hidden");
    document.getElementById("btn-open-sobre")?.classList.remove("hidden");
    if (pointsLayerGroup) pointsLayerGroup.clearLayers();
    clearManchaOcorrenciaLayer();
    clearPublicAtlasOverlayLayers();
    if (boundaryLayer && map && map.hasLayer(boundaryLayer)) {
      map.removeLayer(boundaryLayer);
      boundaryLayer = null;
    }
    document.querySelectorAll(".nav-main-view .nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.navMode === "pmrr");
    });
    updateNavIndicator(2, true);
    if (map) setTimeout(() => map.invalidateSize(), 80);
  };
  window.__rederiscoExitPmrrToCommunity = () => {
    window.RedeRiscoPMRR?.exit();
    showMapView(activeCommunityId);
    activateCommunity(activeCommunityId, { silentToast: true, animateCamera: true });
  };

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
  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    window.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      suffix += chars.charAt(bytes[i] % chars.length);
    }
  } else {
    for (let i = 0; i < 6; i++) {
      suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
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
    const waBtn = event.target.closest(".btn-wa-card-point");
    if (waBtn) {
      const pid = waBtn.dataset.pointId;
      if (pid && window.RedeRiscoWhatsAppCard) {
        let targetLayer = null;
        pointsLayerGroup?.eachLayer((lyr) => {
          if (lyr._pointId === pid) targetLayer = lyr;
        });
        if (targetLayer && targetLayer._pointData) {
          const pt = targetLayer._pointData;
          const rule = targetLayer._pointRule || { shortLabel: pt.categoria || "Ocorrência", color: "#e67e22" };
          const lat = targetLayer._pointLat;
          const lng = targetLayer._pointLng;
          const comm = getActiveCommunity();
          const statusStr = getPointLifecycleStatus(pt, pid);
          const statusMeta = window.FormatRules?.getLifecycleStatusMeta
            ? window.FormatRules.getLifecycleStatusMeta(statusStr)
            : { label: statusStr, color: "#64748b", bg: "#f1f5f9" };
          const confirmState = getPointConfirmationState(pid, pt);
          const photo = normalizeDrivePhotoLinks(pt.foto_url, pt.foto_original_url);
          const descSummary =
            pt.descricao ||
            pt.problema_principal ||
            pt.apontamento ||
            pt.altura_agua ||
            pt.demanda_urgente ||
            pt.espaco_positivo ||
            "";
          window.RedeRiscoWhatsAppCard.open({
            communityName: comm.shortTitle,
            categoryLabel: rule.shortLabel || pt.categoria || "Registro",
            categoryColor: rule.color || "#e67e22",
            statusLabel: statusMeta.label,
            statusColor: statusMeta.color,
            statusBg: statusMeta.bg,
            address: pt.endereco || comm.name,
            description: descSummary,
            dateText: pt.data_hora ? formatDateTime(pt.data_hora) : new Date().toLocaleDateString("pt-BR"),
            lat,
            lng,
            photoUrl: photo ? photo.thumbUrl : "",
            confirmationsCount: confirmState.count
          });
        }
      }
      return;
    }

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
// POP-UP DE BOAS-VINDAS / ANÚNCIO CONFIGURÁVEL PELO DASHBOARD PRIVADO (v7.1.0)
// ============================================================================
function applyWelcomePopupConfig(popupCfg) {
  const modal = document.getElementById("welcome-modal");
  const logoWrap = document.getElementById("welcome-logo-wrapper");
  const bannerWrap = document.getElementById("welcome-custom-banner-wrap");
  const bannerImg = document.getElementById("welcome-custom-banner");
  const badgeEl = document.getElementById("welcome-custom-badge");
  const titleEl = document.getElementById("welcome-title");
  const textEl = document.getElementById("welcome-text");
  const startBtn = document.getElementById("btn-welcome-start");
  const ctaLink = document.getElementById("btn-welcome-cta-link");
  if (!modal) return;

  const cfg = popupCfg || remoteAppConfig.welcome_popup || { mode: "default" };
  const mode = String(cfg.mode || "default").toLowerCase();

  if (mode === "off") {
    modal.classList.add("hidden");
    return;
  }

  const seenKey =
    mode === "custom" && cfg.updated_at
      ? `${WELCOME_SESSION_KEY}_custom_${cfg.updated_at}`
      : WELCOME_SESSION_KEY;

  if (mode === "custom") {
    const hasBanner = Boolean(cfg.image_url && /^https?:\/\//i.test(cfg.image_url));
    if (bannerWrap && bannerImg) {
      bannerWrap.classList.toggle("hidden", !hasBanner);
      if (hasBanner) bannerImg.src = cfg.image_url;
    }
    logoWrap?.classList.toggle("hidden", hasBanner);
    if (badgeEl) {
      const badgeTxt = String(cfg.badge || "").trim();
      badgeEl.textContent = badgeTxt;
      badgeEl.classList.toggle("hidden", !badgeTxt);
    }
    if (titleEl) titleEl.textContent = cfg.title || "Aviso RedeRisco";
    if (textEl) textEl.textContent = cfg.body || "";
    if (startBtn) startBtn.textContent = cfg.cta_text || "Entendi";
    if (ctaLink) {
      const hasLink = Boolean(cfg.cta_url && /^https:\/\//i.test(cfg.cta_url));
      ctaLink.classList.toggle("hidden", !hasLink);
      if (hasLink) ctaLink.href = cfg.cta_url;
    }
  } else {
    // Modo padrão: Tela de boas-vindas original do RedeRisco
    bannerWrap?.classList.add("hidden");
    logoWrap?.classList.remove("hidden");
    badgeEl?.classList.add("hidden");
    ctaLink?.classList.add("hidden");
    if (titleEl) titleEl.textContent = "Bem-vindo ao RedeRisco!";
    if (textEl) {
      textEl.textContent =
        "Conectar para Prevenir. Ajude a mapear áreas de risco e fortalecer nossas comunidades.";
    }
    if (startBtn) startBtn.textContent = "Mapear!";
  }

  modal.dataset.seenKey = seenKey;
  try {
    if (sessionStorage.getItem(seenKey) !== "1") {
      modal.classList.remove("hidden");
    }
  } catch (_) {}
}

function initWelcomeModal() {
  const modal = document.getElementById("welcome-modal");
  const closeBtn = document.getElementById("btn-welcome-close");
  const startBtn = document.getElementById("btn-welcome-start");
  if (!modal) return;

  applyWelcomePopupConfig(remoteAppConfig.welcome_popup);

  const dismissWelcome = () => {
    modal.classList.add("hidden");
    try {
      sessionStorage.setItem(modal.dataset.seenKey || WELCOME_SESSION_KEY, "1");
    } catch (_) {}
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

function setBottomNavMorphed(morphed) {
  const nav = document.getElementById("bottom-nav");
  const redeBtn = document.getElementById("nav-btn-rede");
  const redeView = document.getElementById("nav-rede-view");
  if (!nav) return;
  nav.classList.toggle("morphed", Boolean(morphed));
  redeBtn?.setAttribute("aria-expanded", String(Boolean(morphed)));
  redeView?.setAttribute("aria-hidden", String(!morphed));
}

function getRedeCommunitiesList() {
  return Object.values(COMMUNITIES).filter((c) => c.section !== "atlas");
}

function renderRedeMorphCommunities() {
  const listEl = document.getElementById("nav-rede-communities-list");
  if (listEl) {
    const redeList = getRedeCommunitiesList();
    listEl.innerHTML = redeList
      .map(
        (c) =>
          `<button type="button" class="nav-rede-pill${c.id === activeCommunityId ? " active" : ""}" data-rede-comm="${escapeHtml(c.id)}">` +
          `<span class="nav-rede-pill-dot" aria-hidden="true"></span>` +
          `<span>${escapeHtml(c.shortTitle)}</span>` +
          `</button>`
      )
      .join("");

    listEl.querySelectorAll("[data-rede-comm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const commId = btn.dataset.redeComm;
        if (commId) {
          showMapView(commId, { keepMorphed: true });
        }
      });
    });
  }

  // Atualiza também o grid do Menu Completo (Hub) com eventuais comunidades dinâmicas da nuvem
  const hubGrid = document.getElementById("hub-comm-grid");
  if (hubGrid) {
    const iconPalette = ["hub-icon-orange", "hub-icon-blue", "hub-icon-purple", "hub-icon-green"];
    const redeList = getRedeCommunitiesList();
    hubGrid.innerHTML = redeList
      .map((c, idx) => {
        const iconClass = iconPalette[idx % iconPalette.length];
        return `
          <button type="button" class="hub-comm-card${c.id === activeCommunityId ? " is-active" : ""}" data-hub-community="${escapeHtml(c.id)}">
            <span class="hub-tile-icon ${iconClass}" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 21s-6.5-5.8-6.5-11.2a6.5 6.5 0 1 1 13 0C18.5 15.2 12 21 12 21z"></path>
                <circle cx="12" cy="9.8" r="2.2"></circle>
              </svg>
            </span>
            <span class="hub-comm-info">
              <strong>${escapeHtml(c.shortTitle)}</strong>
              <small>${escapeHtml(c.subtitle || c.city || "")}</small>
            </span>
            <span class="hub-comm-active-tag">Ativa</span>
          </button>
        `;
      })
      .join("");

    hubGrid.querySelectorAll("[data-hub-community]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.hubCommunity;
        document.getElementById("btn-close-hub-menu")?.click();
        setTimeout(() => showMapView(targetId), 260);
      });
    });
  }
}

function registerDynamicCommunitiesFromCloud(list) {
  if (!Array.isArray(list) || !list.length) return;
  let added = false;
  list.forEach((raw) => {
    if (!raw || !raw.id || !raw.nome_curto) return;
    const id = String(raw.id).trim();
    if (COMMUNITIES[id]) return;
    const lat = Number(raw.center_lat);
    const lng = Number(raw.center_lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const secao = String(raw.secao || "rede").toLowerCase() === "atlas" ? "atlas" : "rede";
    const rpa = String(raw.rpa_bairro || "").trim();
    const pills = String(raw.metricas_pills || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    COMMUNITIES[id] = {
      id,
      section: secao,
      tabIndex: secao === "atlas" ? 1 : 0,
      name: String(raw.nome || `${raw.nome_curto} - ${raw.municipio || "PE"}`),
      shortTitle: String(raw.nome_curto),
      city: String(raw.municipio || "Recife"),
      regionExtra: rpa ? ` • ${rpa}` : "",
      subtitle: `${raw.municipio || "Recife"}${rpa ? ` • ${rpa}` : ""}`,
      center: [lat, lng],
      zoom: Number(raw.zoom) || 15,
      datasetUrl: "",
      kmlUrl: String(raw.kml_url || "").trim(),
      kmlOptional: true,
      summaryPills: pills.length ? pills : [String(raw.municipio || "PE"), "VGI Participativo"],
      summaryText: String(raw.resumo_texto || "Comunidade integrada ao RedeRisco via gestão participativa."),
      summaryThemes: ["categoria_padrao"]
    };

    if (window.GeoValidator?.registerCommunity) {
      window.GeoValidator.registerCommunity({
        id,
        name: COMMUNITIES[id].name,
        bounds: {
          minLat: Number.isFinite(Number(raw.min_lat)) ? Number(raw.min_lat) : lat - 0.025,
          maxLat: Number.isFinite(Number(raw.max_lat)) ? Number(raw.max_lat) : lat + 0.025,
          minLng: Number.isFinite(Number(raw.min_lng)) ? Number(raw.min_lng) : lng - 0.025,
          maxLng: Number.isFinite(Number(raw.max_lng)) ? Number(raw.max_lng) : lng + 0.025
        },
        center: { lat, lng, zoom: Number(raw.zoom) || 15 },
        defaultSuffix: `, ${raw.municipio || "Recife"}, PE, Brasil`
      });
    }
    added = true;
  });

  if (added) {
    renderRedeMorphCommunities();
  }
}

function showPlanosView() {
  if (isPinModeActive) exitPinMode();
  window.RedeRiscoPMRR?.closeSubmenu();
  window.RedeRiscoPMRR?.exit();
  setBottomNavMorphed(false);

  document.getElementById("tab-mapa")?.classList.remove("active");
  document.getElementById("tab-sobre")?.classList.remove("active");
  document.getElementById("tab-planos")?.classList.add("active");

  const titleEl = document.getElementById("header-title");
  const cityEl = document.getElementById("header-city");
  const regionExtraEl = document.getElementById("header-region-extra");
  if (titleEl) titleEl.textContent = "Planos de Ação";
  if (cityEl) cityEl.textContent = "Em desenvolvimento";
  if (regionExtraEl) regionExtraEl.textContent = " • Comunidades";

  document.getElementById("btn-open-hexaclima")?.classList.add("hidden");
  document.getElementById("btn-refresh-points")?.classList.add("hidden");
  document.getElementById("btn-open-sobre")?.classList.add("hidden");
  document.getElementById("btn-back-to-map")?.classList.remove("hidden");

  document.querySelectorAll(".nav-main-view .nav-btn").forEach((b) => {
    const isPlanos = b.dataset.navMode === "planos";
    b.classList.toggle("active", isPlanos);
  });
  updateNavIndicator(3, true);
}

function showSobreView() {
  if (isPinModeActive) {
    exitPinMode();
  }
  window.RedeRiscoPMRR?.closeSubmenu();
  window.RedeRiscoPMRR?.exit();
  setBottomNavMorphed(false);

  document.getElementById("tab-mapa")?.classList.remove("active");
  document.getElementById("tab-planos")?.classList.remove("active");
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

  document.querySelectorAll(".nav-main-view .nav-btn").forEach((b) => {
    b.classList.remove("active");
  });
  updateNavIndicator(0, false);
}

function showMapView(communityId, { keepMorphed = false } = {}) {
  const wasPmrr = Boolean(window.RedeRiscoPMRR?.isActive());
  window.RedeRiscoPMRR?.closeSubmenu();
  if (wasPmrr) {
    window.RedeRiscoPMRR.exit();
  }

  const targetCommId = communityId || activeCommunityId;
  const targetComm = COMMUNITIES[targetCommId] || getActiveCommunity();

  document.getElementById("tab-sobre")?.classList.remove("active");
  document.getElementById("tab-planos")?.classList.remove("active");
  document.getElementById("tab-mapa")?.classList.add("active");

  document.getElementById("btn-back-to-map")?.classList.add("hidden");
  document.getElementById("btn-open-hexaclima")?.classList.remove("hidden");
  document.getElementById("btn-refresh-points")?.classList.remove("hidden");
  document.getElementById("btn-open-sobre")?.classList.remove("hidden");

  const isAtlas = targetComm.section === "atlas";
  document.querySelectorAll(".nav-main-view .nav-btn").forEach((b) => {
    const mode = b.dataset.navMode;
    b.classList.toggle("active", isAtlas ? mode === "atlas" : mode === "rede");
  });
  updateNavIndicator(isAtlas ? 1 : 0, true);
  if (!keepMorphed || isAtlas) {
    setBottomNavMorphed(false);
  }

  if (targetCommId !== activeCommunityId || wasPmrr) {
    activateCommunity(targetCommId, { silentToast: true, animateCamera: true });
  } else {
    updateHeaderForCommunity(targetComm, true);
    renderRedeMorphCommunities();
  }

  if (map) {
    setTimeout(() => map.invalidateSize(), 100);
  }
}

function initNavigation() {
  const redeBtn = document.getElementById("nav-btn-rede");
  const atlasBtn = document.getElementById("nav-btn-atlas");
  const planosBtn = document.getElementById("nav-btn-planos");
  const morphBackBtn = document.getElementById("btn-nav-morph-back");
  const openSobreBtn = document.getElementById("btn-open-sobre");
  const backHeaderBtn = document.getElementById("btn-back-to-map");
  const backCardBtn = document.getElementById("btn-sobre-back-card");
  const backPlanosBtn = document.getElementById("btn-planos-back-card");

  renderRedeMorphCommunities();

  // Botão "Rede de Comunidades" -> faz o morfing da barra inteira mantendo o mapa intacto
  redeBtn?.addEventListener("click", () => {
    const current = getActiveCommunity();
    if (document.getElementById("tab-planos")?.classList.contains("active") || document.getElementById("tab-sobre")?.classList.contains("active")) {
      showMapView(current.section === "atlas" ? "jardim-uchoa" : current.id, { keepMorphed: true });
    }
    renderRedeMorphCommunities();
    setBottomNavMorphed(true);
  });

  // Botão Voltar laranja (#E67E22) no canto esquerdo da barra -> retorna ao menu principal com 1 toque
  morphBackBtn?.addEventListener("click", () => {
    setBottomNavMorphed(false);
  });

  // Botão "Atlas Interativo Dois Carneiros" -> abre já Dois Carneiros
  atlasBtn?.addEventListener("click", () => {
    showMapView("dois-carneiros");
  });

  // Botão "Planos de Ação" -> abre o aviso de desenvolvimento junto às comunidades
  planosBtn?.addEventListener("click", showPlanosView);

  openSobreBtn?.addEventListener("click", showSobreView);
  backHeaderBtn?.addEventListener("click", () => showMapView(activeCommunityId));
  backCardBtn?.addEventListener("click", () => showMapView(activeCommunityId));
  backPlanosBtn?.addEventListener("click", () => showMapView(activeCommunityId));
}

async function activateCommunity(communityId, { silentToast = true, animateCamera = true } = {}) {
  const comm = COMMUNITIES[communityId] || COMMUNITIES["jardim-uchoa"];
  activeCommunityId = comm.id;
  activeThemeId = window.FormatRules.getDefaultThemeId(activeCommunityId);
  activeRuleFilter = "Todos";
  activityBannerDismissed = false;

  updateHeaderForCommunity(comm, animateCamera);
  updateNavIndicator(comm.section === "atlas" ? 1 : 0, true);
  renderRedeMorphCommunities();

  if (isPinModeActive) {
    exitPinMode();
  }
  document.getElementById("layers-panel")?.classList.add("hidden");
  document.getElementById("btn-toggle-layers-panel")?.setAttribute("aria-expanded", "false");

  populateThemeSelectors();
  renderLegendAndFilterPills();
  updateFilterBadge();
  renderPublicAtlasLayersCard();
  applySubmissionVisibilityForActiveCommunity();

  // Limpa marcadores antigos e camada de mancha antes de mover a câmera
  if (pointsLayerGroup) {
    pointsLayerGroup.clearLayers();
  }
  clearManchaOcorrenciaLayer();
  if (pendingRenderAfterMove) {
    clearTimeout(pendingRenderAfterMove);
    pendingRenderAfterMove = null;
  }

  // Atualiza temperatura e previsão de chuva (3 dias) em segundo plano sem travar a câmera
  loadCommunityWeather(comm);

  // Carrega KML e pontos em paralelo (com cache em memória) e faz UMA ÚNICA transição suave de câmera
  const [boundaryBounds] = await Promise.all([
    loadCommunityBoundary(comm),
    loadRiskPoints({ silentIfUnconfigured: silentToast, deferRender: animateCamera })
  ]);

  if (comm.id !== activeCommunityId || window.RedeRiscoPMRR?.isActive()) return;

  if (map) {
    map.stop();
    if (animateCamera) {
      let rendered = false;
      const finishRender = () => {
        if (rendered || comm.id !== activeCommunityId || window.RedeRiscoPMRR?.isActive()) return;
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
// MODAL DE RESUMO DA COMUNIDADE + NARRAÇÃO EM ÁUDIO PARA IDOSOS (WEB SPEECH API)
// ============================================================================
function buildCommunitySpokenScript() {
  const comm = getActiveCommunity();
  const total = allPoints.length;
  const valid = allPoints.filter(
    (p) => Number.isFinite(parseFloat(p.latitude)) && Number.isFinite(parseFloat(p.longitude))
  ).length;

  const counts = {};
  allPoints.forEach((p) => {
    const label = String(p.tipo_observacao || p.tipo_apontamento || p.categoria || p.altura_agua || "Registro").trim();
    if (label) counts[label] = (counts[label] || 0) + 1;
  });
  const topCats = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => `${v} registros de ${k}`)
    .join(", ");

  const parts = [
    `Resumo da comunidade ${comm.shortTitle}, em ${comm.city || "Pernambuco"}.`,
    comm.summaryText || "",
    `Atualmente, esta comunidade possui ${total} registros mapeados pelos moradores, sendo ${valid} já localizados no mapa.`
  ];
  if (topCats) {
    parts.push(`Os principais apontamentos são: ${topCats}.`);
  }
  parts.push("Você pode tocar em qualquer ponto colorido no mapa para ver detalhes ou confirmar uma situação.");
  return parts.filter(Boolean).join(" ");
}

function stopSummaryAudio() {
  summaryAudioSpeaking = false;
  try {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch (_) {}
  const playBtn = document.getElementById("btn-summary-audio-play");
  const stopBtn = document.getElementById("btn-summary-audio-stop");
  const statusEl = document.getElementById("summary-audio-status");
  if (playBtn) {
    playBtn.textContent = "▶ Ouvir";
    playBtn.classList.remove("speaking");
  }
  stopBtn?.classList.add("hidden");
  if (statusEl) {
    statusEl.textContent = "Narração acessível em português para facilitar a escuta";
  }
}

function toggleSummaryAudioPlay() {
  const playBtn = document.getElementById("btn-summary-audio-play");
  const stopBtn = document.getElementById("btn-summary-audio-stop");
  const statusEl = document.getElementById("summary-audio-status");

  if (!("speechSynthesis" in window)) {
    if (statusEl) statusEl.textContent = "Seu navegador não suporta leitura de áudio em voz alta.";
    showToast("Leitura em áudio não suportada neste navegador.", true, 2600);
    return;
  }

  const synth = window.speechSynthesis;
  if (summaryAudioSpeaking && synth.speaking && !synth.paused) {
    synth.pause();
    if (playBtn) playBtn.textContent = "▶ Continuar";
    if (statusEl) statusEl.textContent = "Leitura pausada. Toque em Continuar para retomar.";
    return;
  }
  if (summaryAudioSpeaking && synth.paused) {
    synth.resume();
    if (playBtn) playBtn.textContent = "⏸ Pausar";
    if (statusEl) statusEl.textContent = "Lendo resumo da comunidade em voz alta...";
    return;
  }

  synth.cancel();
  const scriptText = buildCommunitySpokenScript();
  const utter = new SpeechSynthesisUtterance(scriptText);
  utter.lang = "pt-BR";
  utter.rate = summaryAudioRate;
  utter.pitch = 1.0;

  const voices = synth.getVoices ? synth.getVoices() : [];
  const ptVoice =
    voices.find((v) => /pt[-_]BR/i.test(v.lang) && /google|luciana|maria|fernanda|natural/i.test(v.name)) ||
    voices.find((v) => /pt[-_]BR/i.test(v.lang)) ||
    voices.find((v) => /^pt/i.test(v.lang));
  if (ptVoice) utter.voice = ptVoice;

  utter.onstart = () => {
    summaryAudioSpeaking = true;
    if (playBtn) {
      playBtn.textContent = "⏸ Pausar";
      playBtn.classList.add("speaking");
    }
    stopBtn?.classList.remove("hidden");
    if (statusEl) statusEl.textContent = "Lendo resumo da comunidade em voz alta...";
  };
  utter.onend = () => stopSummaryAudio();
  utter.onerror = () => stopSummaryAudio();

  synth.speak(utter);
}

function initSummaryModal() {
  const openBtn = document.getElementById("btn-open-summary");
  const closeBtn = document.getElementById("btn-close-summary");
  const modal = document.getElementById("summary-modal");
  const playBtn = document.getElementById("btn-summary-audio-play");
  const stopBtn = document.getElementById("btn-summary-audio-stop");
  const rateBtn = document.getElementById("btn-summary-audio-rate");
  if (!openBtn || !modal) return;

  openBtn.addEventListener("click", () => {
    stopSummaryAudio();
    renderCommunitySummary();
    modal.classList.remove("hidden");
  });

  const closeModal = () => {
    stopSummaryAudio();
    modal.classList.add("hidden");
  };
  closeBtn?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  playBtn?.addEventListener("click", toggleSummaryAudioPlay);
  stopBtn?.addEventListener("click", stopSummaryAudio);
  rateBtn?.addEventListener("click", () => {
    summaryAudioRate = summaryAudioRate < 0.95 ? 1.0 : 0.85;
    rateBtn.textContent = summaryAudioRate < 0.95 ? "Lento" : "Normal";
    if (summaryAudioSpeaking) {
      stopSummaryAudio();
      toggleSummaryAudioPlay();
    }
  });
}

// ============================================================================
// CONTATO & SUGESTÕES NA ABA SOBRE (COM FILTRO MULTI-CAMADA ANTI-SPAM)
// ============================================================================
function formatBrazilianPhoneInput(val) {
  const digits = String(val || "").replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits ? `(${digits}` : "";
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function initContactModal() {
  const openBtn = document.getElementById("btn-open-contact-modal");
  const modal = document.getElementById("contact-modal");
  const closeBtn = document.getElementById("btn-close-contact-modal");
  const cancelBtn = document.getElementById("btn-cancel-contact");
  const form = document.getElementById("contact-form");
  const phoneInput = document.getElementById("contact-telefone");
  const statusEl = document.getElementById("contact-form-status");
  if (!openBtn || !modal || !form) return;

  const setStatus = (msg, type) => {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = "form-status " + type;
  };

  const openModal = () => {
    contactModalOpenedAt = Date.now();
    if (statusEl) statusEl.className = "form-status hidden";
    modal.classList.remove("hidden");
  };
  const closeModal = () => modal.classList.add("hidden");

  openBtn.addEventListener("click", openModal);
  closeBtn?.addEventListener("click", closeModal);
  cancelBtn?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  phoneInput?.addEventListener("input", (e) => {
    e.target.value = formatBrazilianPhoneInput(e.target.value);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = (document.getElementById("contact-nome")?.value || "").trim();
    const telefone = (document.getElementById("contact-telefone")?.value || "").trim();
    const mensagem = (document.getElementById("contact-mensagem")?.value || "").trim();
    const website = (document.getElementById("contact-website")?.value || "").trim();
    const elapsedMs = Date.now() - (contactModalOpenedAt || 0);

    // Filtro Anti-Spam Client-Side (espelha o backend Code.gs)
    if (website !== "") {
      setStatus("Envio bloqueado pelo filtro anti-spam.", "error");
      return;
    }
    if (elapsedMs < 2500) {
      setStatus("Aguarde alguns segundos antes de enviar sua mensagem.", "error");
      return;
    }
    const words = nome.split(/\s+/).filter((w) => w.length >= 2);
    if (nome.length < 5 || words.length < 2) {
      setStatus("Informe seu nome completo (nome e sobrenome).", "error");
      return;
    }
    const digits = telefone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 11 || /^(\d)\1{7,}$/.test(digits)) {
      setStatus("Informe um número de telefone/WhatsApp válido com DDD (10 ou 11 dígitos).", "error");
      return;
    }
    if (mensagem.length < 10) {
      setStatus("Escreva sua pergunta ou sugestão com pelo menos 10 caracteres.", "error");
      return;
    }
    const urlCount = (mensagem.match(/(https?:\/\/|www\.)/gi) || []).length;
    if (urlCount >= 2 || /(.)\1{7,}/i.test(mensagem)) {
      setStatus("Mensagem retida pelo filtro anti-spam (evite links excessivos ou repetições).", "error");
      return;
    }

    // Rate limit local (máx. 3 por hora)
    try {
      const rlKey = "rederisco_contact_sent_ts";
      const recent = JSON.parse(localStorage.getItem(rlKey) || "[]").filter((t) => Date.now() - t < 3600000);
      if (recent.length >= 3) {
        setStatus("Você já enviou 3 mensagens nesta hora. Aguarde um pouco para enviar outra.", "error");
        return;
      }
    } catch (_) {}

    const submitBtn = document.getElementById("btn-submit-contact");
    submitBtn.disabled = true;
    submitBtn.textContent = "Enviando...";
    setStatus("Enviando sua mensagem para a equipe RedeRisco...", "info");

    const identity = deviceIdentity || getOrCreateDeviceIdentity();
    const payload = {
      action: "contact_submit",
      nome,
      telefone,
      mensagem,
      website,
      elapsed_ms: elapsedMs,
      device_id: identity.device_id,
      device_type: identity.device_type
    };

    const saveLocalContactRecord = () => {
      try {
        const list = JSON.parse(localStorage.getItem("rederisco_local_contacts") || "[]");
        list.unshift({
          id: "cnt-local-" + Date.now().toString(36),
          timestamp: new Date().toISOString(),
          nome,
          telefone,
          mensagem,
          status: "Novo",
          spam_flag: "LIMPO"
        });
        localStorage.setItem("rederisco_local_contacts", JSON.stringify(list.slice(0, 60)));
        const rl = JSON.parse(localStorage.getItem("rederisco_contact_sent_ts") || "[]").filter((t) => Date.now() - t < 3600000);
        rl.push(Date.now());
        localStorage.setItem("rederisco_contact_sent_ts", JSON.stringify(rl));
      } catch (_) {}
    };

    try {
      if (isAppsScriptConfigured() && navigator.onLine) {
        const res = await fetch(APPS_SCRIPT_URL, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.status === "error") {
          throw new Error(data.message || "Erro ao enviar contato.");
        }
      }
      saveLocalContactRecord();
      form.reset();
      setStatus("Mensagem enviada com sucesso! Obrigado pelo contato.", "success");
      showToast("Contato enviado para a equipe RedeRisco!", false, 2800);
      setTimeout(() => closeModal(), 1400);
    } catch (err) {
      // Se o backend ainda não tiver a v7.1.0 publicada, avisa mas guarda localmente no modo localhost
      if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
        saveLocalContactRecord();
        form.reset();
        setStatus("Salvo localmente para testes (atualize o Code.gs para v7.1.0 na nuvem).", "success");
        setTimeout(() => closeModal(), 1500);
      } else {
        setStatus(err.message || "Não foi possível enviar no momento. Tente novamente ou use rederisco@gmail.com.", "error");
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Enviar Mensagem";
    }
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
    const baseThemes = comm.summaryThemes || [window.FormatRules.getDefaultThemeId(comm.id)];
    const themesToDisplay = baseThemes.includes("status_ciclo") ? baseThemes : baseThemes.concat(["status_ciclo"]);

    themesToDisplay.forEach((themeId) => {
      const themeDef = window.FormatRules.getThemeDefinition(comm.id, themeId);
      const legendItems = window.FormatRules.getLegendItems(comm.id, themeId);
      const counts = {};
      legendItems.forEach((item) => {
        counts[item.id] = 0;
      });

      allPoints.forEach((pt) => {
        const lat = parseFloat(pt.latitude);
        const lng = parseFloat(pt.longitude);
        const pid = getPointUniqueId(pt, Number.isFinite(lat) ? lat : 0, Number.isFinite(lng) ? lng : 0);
        const enriched = Object.assign({}, pt, { status_ciclo: getPointLifecycleStatus(pt, pid) });
        const rule = window.FormatRules.resolveRule(enriched, comm.id, themeId);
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

  const atlasCard = document.getElementById("atlas-layers-card");
  const atlasToggleBtn = document.getElementById("btn-toggle-atlas-card");
  if (atlasToggleBtn && atlasCard) {
    atlasToggleBtn.addEventListener("click", () => {
      const isCollapsed = atlasCard.classList.toggle("collapsed");
      atlasToggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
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
    allBtn.textContent = themeDef.mode === "heatmap" ? "Todas as ocorrências" : "Todos";
    filtersContainer.appendChild(allBtn);

    if (themeDef.mode !== "heatmap") {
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

function isSubmissionsAllowedForCommunity(commId) {
  if (remoteAppConfig.public_submissions_enabled === false) return false;
  if (commId && remoteAppConfig.submissions_by_community && remoteAppConfig.submissions_by_community[commId] === false) {
    return false;
  }
  return true;
}

function applySubmissionVisibilityForActiveCommunity() {
  const allowed = isSubmissionsAllowedForCommunity(activeCommunityId);
  const fabBtn = document.getElementById("btn-start-pin-mode");
  const hubRegBtn = document.querySelector('[data-hub-action="new-point"]');

  if (!allowed) {
    if (isPinModeActive) exitPinMode();
    closeRegisterModal();
    fabBtn?.classList.add("admin-disabled-hidden");
    hubRegBtn?.classList.add("admin-disabled-hidden");
  } else {
    fabBtn?.classList.remove("admin-disabled-hidden");
    hubRegBtn?.classList.remove("admin-disabled-hidden");
  }
}

function applyRemoteAppConfig(cfg) {
  if (cfg && typeof cfg === "object") {
    remoteAppConfig = {
      public_submissions_enabled: cfg.public_submissions_enabled !== false,
      submissions_by_community: Object.assign({}, cfg.submissions_by_community || {}),
      tabs_enabled: Object.assign(
        { rede: true, atlas: true, pmrr: true, planos: true, hexaclima: true, confirmacoes: true },
        cfg.tabs_enabled || {}
      ),
      welcome_popup: Object.assign({}, remoteAppConfig.welcome_popup || { mode: "default" }, cfg.welcome_popup || {})
    };
    try {
      localStorage.setItem(PUBLIC_APP_CONFIG_CACHE_KEY, JSON.stringify(remoteAppConfig));
    } catch (_) {}
  }

  applySubmissionVisibilityForActiveCommunity();
  applyWelcomePopupConfig(remoteAppConfig.welcome_popup);

  const tabs = remoteAppConfig.tabs_enabled || {};
  const navRede = document.getElementById("nav-btn-rede");
  const navAtlas = document.getElementById("nav-btn-atlas");
  const navPmrr = document.getElementById("nav-btn-pmrr");
  const navPlanos = document.getElementById("nav-btn-planos");
  const btnHexa = document.getElementById("btn-open-hexaclima");
  const hubHexa = document.querySelector('[data-hub-action="hexaclima"]');

  navRede?.classList.toggle("admin-disabled-hidden", tabs.rede === false);
  navAtlas?.classList.toggle("admin-disabled-hidden", tabs.atlas === false);
  navPmrr?.classList.toggle("admin-disabled-hidden", tabs.pmrr === false);
  navPlanos?.classList.toggle("admin-disabled-hidden", tabs.planos === false);
  btnHexa?.classList.toggle("admin-disabled-hidden", tabs.hexaclima === false);
  hubHexa?.classList.toggle("admin-disabled-hidden", tabs.hexaclima === false);
  document.body.classList.toggle("hide-confirm-bar", tabs.confirmacoes === false);

  const visibleNavCount = [navRede, navAtlas, navPmrr, navPlanos].filter(
    (el) => el && !el.classList.contains("admin-disabled-hidden")
  ).length;
  const mainNav = document.getElementById("nav-main-view");
  if (mainNav && visibleNavCount > 0) {
    mainNav.style.gridTemplateColumns = `repeat(${visibleNavCount}, 1fr)`;
  }
  const indicator = document.getElementById("nav-active-indicator");
  if (indicator) {
    indicator.style.width = visibleNavCount > 0 ? `calc((100% - 8px) / ${visibleNavCount})` : "0px";
    indicator.classList.toggle("hidden-bar", visibleNavCount < 4);
  }
}

function enterPinMode() {
  if (!map) return;
  if (!isSubmissionsAllowedForCommunity(activeCommunityId)) {
    showToast("A adição pública de pontos está desativada para esta comunidade.", true, 3000);
    return;
  }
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
function inferCommunityIdFromLabel(rawName) {
  const s = String(rawName || "").toLowerCase().trim();
  if (s.includes("jardim") || s.includes("uchoa") || s.includes("uchôa")) return "jardim-uchoa";
  if (s.includes("dois") || s.includes("carneiros") || s.includes("jaboatao") || s.includes("jaboatão")) {
    return "dois-carneiros";
  }
  if (s.includes("nova") && s.includes("descoberta")) return "nova-descoberta";
  const all = Object.values(COMMUNITIES);
  for (let i = 0; i < all.length; i++) {
    const c = all[i];
    if (
      c.id.toLowerCase() === s ||
      c.name.toLowerCase() === s ||
      c.shortTitle.toLowerCase() === s ||
      (c.shortTitle && s.includes(c.shortTitle.toLowerCase()))
    ) {
      return c.id;
    }
  }
  return "";
}

/**
 * Mescla a base rica local da comunidade com atualizações ao vivo do Google Sheets
 * (Status do Ciclo, curadoria de GPS, confirmações comunitárias e novos relatos).
 */
function mergeLocalAndCloudPoints(localList, cloudAll, comm) {
  const mergedById = new Map();
  const baseList = Array.isArray(localList) ? localList : [];

  baseList.forEach((pt, idx) => {
    const id = String(pt.id || `${comm.id}-${idx + 1}`);
    mergedById.set(id, Object.assign({}, pt, { id }));
  });

  if (Array.isArray(cloudAll)) {
    cloudAll.forEach((cPt) => {
      if (!cPt) return;
      const inferred = inferCommunityIdFromLabel(cPt.comunidade);
      const id = String(cPt.id || "").trim();
      const belongsHere = inferred ? inferred === comm.id : id && mergedById.has(id);
      if (!belongsHere) return;

      const existing = id ? mergedById.get(id) : null;
      if (existing) {
        const cLat = parseFloat(cPt.latitude);
        const cLng = parseFloat(cPt.longitude);
        mergedById.set(
          id,
          Object.assign({}, existing, {
            status_ciclo: cPt.status_ciclo || existing.status_ciclo || "Registrado",
            geo_status: cPt.geo_status || existing.geo_status,
            latitude: Number.isFinite(cLat) ? cLat : existing.latitude,
            longitude: Number.isFinite(cLng) ? cLng : existing.longitude,
            confirmacoes:
              cPt.confirmacoes !== undefined && cPt.confirmacoes !== null
                ? Number(cPt.confirmacoes)
                : existing.confirmacoes,
            foto_url: cPt.foto_url || existing.foto_url
          })
        );
      } else {
        mergedById.set(id || `cloud-${mergedById.size + 1}`, Object.assign({}, cPt));
      }
    });
  }

  return Array.from(mergedById.values());
}

async function fetchLocalCommunityDataset(comm, forceRefresh = false) {
  if (!comm || !comm.datasetUrl) return [];
  if (!forceRefresh && localDatasetCache[comm.id]) {
    return localDatasetCache[comm.id];
  }
  try {
    const res = await fetch(comm.datasetUrl, {
      method: "GET",
      cache: forceRefresh ? "no-store" : "default"
    });
    if (!res.ok) return [];
    const payload = await res.json();
    const list = Array.isArray(payload) ? payload : payload.data || payload.points || [];
    localDatasetCache[comm.id] = list;
    return list;
  } catch (_) {
    return localDatasetCache[comm.id] || [];
  }
}

async function fetchCloudSheetData(forceRefresh = false) {
  if (!isAppsScriptConfigured()) return null;
  if (
    !forceRefresh &&
    cloudSheetCache.points &&
    Date.now() - cloudSheetCache.fetchedAt < CLOUD_CACHE_TTL_MS
  ) {
    return cloudSheetCache.points;
  }
  try {
    const res = await fetch(APPS_SCRIPT_URL, { method: "GET", cache: "no-store" });
    if (!res.ok) return cloudSheetCache.points;
    const payload = await res.json();
    const list = Array.isArray(payload) ? payload : payload.data || payload.points || [];
    if (payload && payload.confirmacoes && typeof payload.confirmacoes === "object") {
      serverConfirmationCounts = Object.assign({}, serverConfirmationCounts, payload.confirmacoes);
    }
    if (payload && payload.config && typeof payload.config === "object") {
      applyRemoteAppConfig(payload.config);
    }
    if (payload && Array.isArray(payload.comunidades)) {
      registerDynamicCommunitiesFromCloud(payload.comunidades);
    }
    if (payload && Array.isArray(payload.atlas_layers)) {
      cloudAtlasLayers = payload.atlas_layers;
      renderPublicAtlasLayersCard();
    }
    cloudSheetCache = { fetchedAt: Date.now(), points: list };
    return list;
  } catch (_) {
    return cloudSheetCache.points;
  }
}

async function loadRiskPoints({ silentIfUnconfigured = false, deferRender = false, forceRefresh = false } = {}) {
  if (window.RedeRiscoPMRR?.isActive()) return;
  const refreshBtn = document.getElementById("btn-refresh-points");
  const comm = getActiveCommunity();

  // Troca instantânea em cache quando ambos já estão carregados
  if (
    !forceRefresh &&
    localDatasetCache[comm.id] &&
    (!isAppsScriptConfigured() || (cloudSheetCache.points && Date.now() - cloudSheetCache.fetchedAt < CLOUD_CACHE_TTL_MS))
  ) {
    const merged = mergeLocalAndCloudPoints(localDatasetCache[comm.id], cloudSheetCache.points, comm);
    allPoints = mergeOfflinePointsForCommunity(merged, comm);
    if (!deferRender) renderRiskPoints();
    checkHighActivityAlert(allPoints);
    return;
  }

  refreshBtn.classList.add("spinning");

  try {
    const [localList, cloudAll] = await Promise.all([
      fetchLocalCommunityDataset(comm, forceRefresh),
      fetchCloudSheetData(forceRefresh)
    ]);

    if (comm.id !== activeCommunityId || window.RedeRiscoPMRR?.isActive()) return;

    const merged = mergeLocalAndCloudPoints(localList, cloudAll, comm);
    allPoints = mergeOfflinePointsForCommunity(merged, comm);
    if (!deferRender) renderRiskPoints();
    checkHighActivityAlert(allPoints);

    if (!silentIfUnconfigured) {
      const validCount = allPoints.filter(
        (p) => Number.isFinite(parseFloat(p.latitude)) && Number.isFinite(parseFloat(p.longitude))
      ).length;
      showToast(`${comm.shortTitle}: ${validCount} ponto(s) sincronizado(s).`, false, 2000);
    }
  } catch (err) {
    showToast("Falha ao carregar pontos: " + err.message, true, 3200);
  } finally {
    refreshBtn.classList.remove("spinning");
  }
}

function getPointLifecycleStatus(point, pointId) {
  if (pointId && ADMIN_STATUS_OVERRIDES[pointId]) {
    return ADMIN_STATUS_OVERRIDES[pointId];
  }
  if (point && point.id && ADMIN_STATUS_OVERRIDES[String(point.id)]) {
    return ADMIN_STATUS_OVERRIDES[String(point.id)];
  }
  return (point && point.status_ciclo) || "Registrado";
}

function clearManchaOcorrenciaLayer() {
  if (manchaLayer && map && map.hasLayer(manchaLayer)) {
    map.removeLayer(manchaLayer);
  }
  manchaLayer = null;
}

/**
 * Camada Canvas leve para a legenda "Mancha de Ocorrência" (sem dependências externas).
 * Ativada apenas quando o usuário escolhe "Mancha de Ocorrência" no seletor da legenda.
 */
function createManchaCanvasLayer(latLngs) {
  const ManchaLayer = L.Layer.extend({
    initialize: function (points) {
      this._points = points || [];
    },
    onAdd: function (leafletMap) {
      this._map = leafletMap;
      const canvas = L.DomUtil.create("canvas", "leaflet-layer mancha-canvas-layer");
      canvas.style.position = "absolute";
      canvas.style.top = "0";
      canvas.style.left = "0";
      this._canvas = canvas;
      leafletMap.getPanes().overlayPane.appendChild(canvas);
      leafletMap.on("moveend zoomend resize", this._redraw, this);
      this._redraw();
    },
    onRemove: function (leafletMap) {
      leafletMap.off("moveend zoomend resize", this._redraw, this);
      if (this._canvas && this._canvas.parentNode) {
        this._canvas.parentNode.removeChild(this._canvas);
      }
      this._canvas = null;
      this._map = null;
    },
    _redraw: function () {
      if (!this._map || !this._canvas) return;
      const size = this._map.getSize();
      const topLeft = this._map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(this._canvas, topLeft);
      this._canvas.width = size.x;
      this._canvas.height = size.y;

      const ctx = this._canvas.getContext("2d");
      ctx.clearRect(0, 0, size.x, size.y);
      if (!this._points.length) return;

      // 1. Acumula intensidade em canal alpha para calcular densidade espacial real
      const zoom = this._map.getZoom();
      const radius = Math.max(24, Math.min(54, 18 + (zoom - 12) * 7));
      const shadowCanvas = document.createElement("canvas");
      shadowCanvas.width = size.x;
      shadowCanvas.height = size.y;
      const sctx = shadowCanvas.getContext("2d");

      for (let i = 0; i < this._points.length; i++) {
        const pt = this._map.latLngToContainerPoint(this._points[i]);
        if (pt.x < -radius || pt.y < -radius || pt.x > size.x + radius || pt.y > size.y + radius) {
          continue;
        }
        const grad = sctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, radius);
        grad.addColorStop(0, "rgba(0, 0, 0, 0.38)");
        grad.addColorStop(0.55, "rgba(0, 0, 0, 0.16)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        sctx.fillStyle = grad;
        sctx.beginPath();
        sctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        sctx.fill();
      }

      // 2. Coloriza gradiente: verde suave -> amarelo/âmbar -> vermelho nas manchas densas
      const imgData = sctx.getImageData(0, 0, size.x, size.y);
      const data = imgData.data;
      for (let p = 0; p < data.length; p += 4) {
        const alpha = data[p + 3];
        if (alpha < 10) {
          data[p + 3] = 0;
          continue;
        }
        const t = Math.min(1, alpha / 195);
        let r, g, b;
        if (t < 0.42) {
          const k = t / 0.42;
          r = Math.round(34 + (245 - 34) * k);
          g = Math.round(197 + (195 - 197) * k);
          b = Math.round(94 + (38 - 94) * k);
        } else if (t < 0.75) {
          const k = (t - 0.42) / 0.33;
          r = Math.round(245 + (234 - 245) * k);
          g = Math.round(195 + (88 - 195) * k);
          b = Math.round(38 + (12 - 38) * k);
        } else {
          const k = (t - 0.75) / 0.25;
          r = Math.round(234 + (220 - 234) * k);
          g = Math.round(88 + (38 - 88) * k);
          b = Math.round(12 + (38 - 12) * k);
        }
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = Math.min(205, Math.round(45 + t * 160));
      }
      ctx.putImageData(imgData, 0, 0);
    }
  });
  return new ManchaLayer(latLngs);
}

function renderRiskPoints() {
  if (!pointsLayerGroup || !window.FormatRules) return;
  if (window.RedeRiscoPMRR?.isActive()) {
    pointsLayerGroup.clearLayers();
    clearManchaOcorrenciaLayer();
    return;
  }
  pointsLayerGroup.clearLayers();
  clearManchaOcorrenciaLayer();

  const themeDef = window.FormatRules.getThemeDefinition(activeCommunityId, activeThemeId);
  const isManchaMode = themeDef && themeDef.mode === "heatmap";
  const isMobileViewport = window.innerWidth <= 540;
  const popupOpts = {
    maxWidth: isMobileViewport ? 272 : 300,
    maxHeight: isMobileViewport ? 300 : 380,
    autoPan: true,
    autoPanPaddingTopLeft: L.point(14, isMobileViewport ? 118 : 92),
    autoPanPaddingBottomRight: L.point(14, isMobileViewport ? 96 : 86)
  };

  // Modo "Mancha de Ocorrência" (somente quando selecionado explicitamente na legenda)
  if (isManchaMode && map) {
    const heatCoords = [];
    const defaultThemeId = window.FormatRules.getDefaultThemeId(activeCommunityId);

    allPoints.forEach((point) => {
      const lat = parseFloat(point.latitude);
      const lng = parseFloat(point.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      heatCoords.push([lat, lng]);
      const pointId = getPointUniqueId(point, lat, lng);
      const enriched = Object.assign({}, point, { status_ciclo: getPointLifecycleStatus(point, pointId) });
      const fallbackRule = window.FormatRules.resolveRule(enriched, activeCommunityId, defaultThemeId);

      // Pontos sutis clicáveis sobre a mancha para não perder acesso individual aos relatos
      const dot = L.circleMarker([lat, lng], {
        radius: 4.5,
        fillColor: "#ffffff",
        color: "#0f172a",
        weight: 1.5,
        fillOpacity: 0.85,
        opacity: 0.65
      });
      dot._pointId = pointId;
      dot._pointData = enriched;
      dot._pointRule = fallbackRule;
      dot._pointLat = lat;
      dot._pointLng = lng;
      dot.bindPopup(buildPointPopup(enriched, fallbackRule, lat, lng), popupOpts);
      dot.addTo(pointsLayerGroup);
    });

    manchaLayer = createManchaCanvasLayer(heatCoords);
    manchaLayer.addTo(map);
    return;
  }

  // Modo padrão: pinos individuais sem agrupamento
  const coordBuckets = {};
  let renderedIndex = 0;

  allPoints.forEach((point) => {
    const lat = parseFloat(point.latitude);
    const lng = parseFloat(point.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const pointId = getPointUniqueId(point, lat, lng);
    const enriched = Object.assign({}, point, { status_ciclo: getPointLifecycleStatus(point, pointId) });
    const rule = window.FormatRules.resolveRule(enriched, activeCommunityId, activeThemeId);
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

    const marker = L.marker([displayLat, displayLng], {
      icon: getPinIconForRule(rule, false, delayMs)
    });

    marker._pointId = pointId;
    marker._pointData = enriched;
    marker._pointRule = rule;
    marker._pointLat = lat;
    marker._pointLng = lng;

    marker.bindPopup(buildPointPopup(enriched, rule, lat, lng), popupOpts);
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

function isSafeAllowedPhotoUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_PHOTO_HOSTS.includes(parsed.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

function normalizeDrivePhotoLinks(rawUrl, rawOriginalUrl) {
  const url = String(rawUrl || "").trim();
  const orig = String(rawOriginalUrl || "").trim();
  if (!url) return null;

  const idMatch =
    url.match(/[?&]id=([a-zA-Z0-9_-]{10,})/) || url.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);

  if (idMatch && idMatch[1]) {
    const fileId = idMatch[1];
    const safeFull =
      orig && isSafeAllowedPhotoUrl(orig)
        ? orig
        : `https://drive.google.com/file/d/${fileId}/view`;
    return {
      thumbUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w600`,
      fullUrl: safeFull
    };
  }

  if (isSafeAllowedPhotoUrl(url)) {
    const safeFull = orig && isSafeAllowedPhotoUrl(orig) ? orig : url;
    return { thumbUrl: url, fullUrl: safeFull };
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
  const pointId = getPointUniqueId(point, lat, lng);
  const statusStr = getPointLifecycleStatus(point, pointId);
  const statusMeta = window.FormatRules?.getLifecycleStatusMeta
    ? window.FormatRules.getLifecycleStatusMeta(statusStr)
    : { label: statusStr, color: "#64748b", bg: "#f1f5f9", text: "#334155" };

  let html = '<div class="popup-card">';
  html += '<div class="popup-status-row">';
  html += `<span class="popup-badge" style="background:${rule.color};margin-bottom:0">${escapeHtml(rule.shortLabel || point.categoria || "Registro")}</span>`;
  html += `<span class="popup-lifecycle-badge" style="background:${statusMeta.bg};color:${statusMeta.text}" title="Status do ciclo gerenciado pela coordenação">`;
  html += `<span class="popup-lifecycle-dot" style="background:${statusMeta.color}"></span>`;
  html += `<span>${escapeHtml(statusMeta.label)}</span>`;
  html += "</span>";
  if (point._pendingOffline) {
    html += '<span class="popup-offline-badge">Pendente offline</span>';
  }
  html += "</div>";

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

  html += buildConfirmBarHtml(pointId, point);
  html += `<div class="popup-wa-bar"><button type="button" class="btn-wa-card-point" data-point-id="${escapeHtml(pointId)}">📲 Gerar Card p/ WhatsApp</button></div>`;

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

      if (kmlText.trim().startsWith("{")) {
        geojson = JSON.parse(kmlText);
      } else {
        const xml = new DOMParser().parseFromString(kmlText, "text/xml");
        if (xml.querySelector("parsererror")) return null;
        geojson = kmlToGeoJSON(xml);
      }
      if (!geojson || !geojson.features || geojson.features.length === 0) return null;
      kmlGeoJsonCache[comm.id] = geojson;
    }

    if (token !== boundaryLoadToken || window.RedeRiscoPMRR?.isActive()) return null;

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

  if (!ALLOWED_PHOTO_MIMES.includes(String(file.type || "").toLowerCase())) {
    showFormStatus("Formato não suportado. Envie uma imagem JPEG, PNG ou WebP.", "error");
    event.target.value = "";
    return;
  }

  if (file.size > 12 * 1024 * 1024) {
    showFormStatus("A imagem selecionada é muito grande (máximo 12 MB).", "error");
    event.target.value = "";
    return;
  }

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const compressed = await compressDataUrl(e.target.result, 1280, 0.75);
      setPhotoPreview(compressed);
    } catch (_) {
      clearPhotoPreview();
      showFormStatus("Não foi possível processar a imagem. Tente outra foto JPEG ou PNG.", "error");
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
    const altInput = document.getElementById("input-altura-agua");
    if (altInput) altInput.required = isFlood;
    if (!isFlood && altInput) {
      altInput.value = "";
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
    const endereco = (document.getElementById("input-endereco")?.value || "").trim();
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
      showFormStatus("Campo obrigatório: selecione uma categoria da coleta padronizada.", "error");
      return;
    }

    if ((categoria === "Inundação" || categoria === "Alagamento") && !alturaAgua) {
      showFormStatus("Campo obrigatório: selecione a altura máxima da água.", "error");
      return;
    }

    if (endereco.length < 3) {
      showFormStatus("Campo obrigatório: informe o endereço ou ponto de referência (mín. 3 caracteres).", "error");
      return;
    }

    if (descricao.length < 5) {
      showFormStatus("Campo obrigatório: informe uma descrição padronizada (mín. 5 caracteres).", "error");
      return;
    }

    if (descricao.length > 1000) {
      showFormStatus("A descrição deve ter no máximo 1000 caracteres.", "error");
      return;
    }

    const identity = deviceIdentity || getOrCreateDeviceIdentity();
    const payload = {
      id: "offline-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      data_hora: new Date().toISOString(),
      comunidade: comm.name,
      comunidade_id: comm.id,
      categoria,
      altura_agua: alturaAgua,
      endereco,
      descricao,
      latitude,
      longitude,
      precisao: null,
      geo_status: "VALIDADO_MAPA",
      status_ciclo: "Registrado",
      device_id: identity.device_id,
      device_type: identity.device_type,
      foto_base64: currentPhotoDataUrl || "",
      foto_nome: currentPhotoDataUrl ? `rederisco_${Date.now()}.jpg` : ""
    };

    // Se estiver offline (ou sem Apps Script configurado ainda), salva na fila offline local
    if (!navigator.onLine || !isAppsScriptConfigured()) {
      enqueueOfflineOccurrence(payload);
      allPoints = mergeOfflinePointsForCommunity(allPoints, comm);
      renderRiskPoints();
      form.reset();
      alturaGroup.classList.add("hidden");
      clearPhotoPreview();
      closeRegisterModal();
      showToast(
        !navigator.onLine
          ? "Sem internet: registro salvo no aparelho e será enviado ao reconectar."
          : "Registro salvo localmente no aparelho.",
        false,
        3600
      );
      return;
    }

    const submitBtn = document.getElementById("btn-submit");
    submitBtn.disabled = true;
    submitBtn.textContent = "Enviando...";
    showFormStatus("Enviando registro para a nuvem...", "info");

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
      // Queda de conexão durante envio -> salva automaticamente na fila offline
      enqueueOfflineOccurrence(payload);
      allPoints = mergeOfflinePointsForCommunity(allPoints, comm);
      renderRiskPoints();
      form.reset();
      alturaGroup.classList.add("hidden");
      clearPhotoPreview();
      closeRegisterModal();
      showToast("Conexão instável: registro salvo offline para envio automático.", false, 3600);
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

// ============================================================================
// CLIMA E PREVISÃO PLUVIOMÉTRICA (3 DIAS — OPEN-METEO, TOM CALMO E INFORMATIVO)
// ============================================================================
function initWeatherModal() {
  const openBtn = document.getElementById("btn-open-weather");
  const closeBtn = document.getElementById("btn-close-weather");
  const modal = document.getElementById("weather-modal");
  if (!openBtn || !modal) return;

  openBtn.addEventListener("click", () => {
    const comm = getActiveCommunity();
    modal.classList.remove("hidden");
    const cached = weatherCache[comm.id];
    if (cached && cached.data) {
      renderWeatherModal(comm, cached.data);
    } else {
      loadCommunityWeather(comm, true);
    }
  });

  const closeModal = () => modal.classList.add("hidden");
  closeBtn?.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
}

function describeWmoCode(code) {
  const c = Number(code);
  if (c === 0) return { emoji: "☀️", label: "Céu limpo" };
  if (c === 1 || c === 2) return { emoji: "⛅", label: "Parcialmente nublado" };
  if (c === 3) return { emoji: "☁️", label: "Nublado" };
  if (c === 45 || c === 48) return { emoji: "🌫️", label: "Neblina" };
  if (c >= 51 && c <= 57) return { emoji: "🌦️", label: "Garoa leve" };
  if (c >= 61 && c <= 65) return { emoji: "🌧️", label: "Chuva" };
  if (c >= 80 && c <= 82) return { emoji: "🌦️", label: "Pancadas de chuva" };
  if (c >= 95) return { emoji: "⛈️", label: "Chuva com trovoadas" };
  return { emoji: "⛅", label: "Tempo variável" };
}

/**
 * Classificação serena e informativa da situação pluviométrica (sem alarmismo).
 */
function classifyCalmWeatherSituation(weatherData) {
  const dailyRain = Array.isArray(weatherData?.daily?.precipitation_sum)
    ? weatherData.daily.precipitation_sum
    : [];
  const todayRain = Number(dailyRain[0] || 0);
  const nextDaysPeak = Math.max(todayRain, Number(dailyRain[1] || 0), Number(dailyRain[2] || 0));
  const currentRain = Number(weatherData?.current?.precipitation || 0);

  if (todayRain >= 50 || currentRain >= 15) {
    return {
      levelClass: "weather-level-heavy",
      dotClass: "weather-dot-heavy",
      icon: "🌧️",
      label: "Chuva volumosa prevista",
      desc: "Previsão de acumulado mais alto de chuva no período. Acompanhe a rotina da comunidade e planeje deslocamentos com tranquilidade."
    };
  }
  if (todayRain >= 25 || nextDaysPeak >= 30 || currentRain >= 5) {
    return {
      levelClass: "weather-level-moderate",
      dotClass: "weather-dot-moderate",
      icon: "🌦️",
      label: "Atenção pluviométrica",
      desc: "Há previsão de chuva mais constante nos próximos dias. Vale acompanhar pontos com histórico de acúmulo de água na comunidade."
    };
  }
  if (todayRain >= 5 || nextDaysPeak >= 8 || currentRain >= 0.5) {
    return {
      levelClass: "weather-level-light",
      dotClass: "weather-dot-light",
      icon: "🌦️",
      label: "Chuva leve a moderada",
      desc: "Possibilidade de pancadas passageiras ao longo dos próximos dias. Condições típicas e acompanháveis normalmente."
    };
  }
  return {
    levelClass: "weather-level-stable",
    dotClass: "weather-dot-stable",
    icon: "⛅",
    label: "Tempo estável",
    desc: "Sem previsão de acumulados relevantes de chuva nos próximos dias. Condições tranquilas para a comunidade."
  };
}

function formatForecastDayLabel(isoDate, index) {
  if (index === 0) return "Hoje";
  if (index === 1) return "Amanhã";
  try {
    const parts = String(isoDate).split("-");
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    const weekday = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(/\.$/, "");
    const dayMonth = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    return weekday.charAt(0).toUpperCase() + weekday.slice(1) + " (" + dayMonth + ")";
  } catch (_) {
    return String(isoDate);
  }
}

function renderWeatherTrigger(weatherData) {
  const tempEl = document.getElementById("weather-btn-temp");
  const iconEl = document.getElementById("weather-btn-icon");
  const dotEl = document.getElementById("weather-status-dot");
  if (!tempEl || !iconEl || !dotEl) return;

  if (!weatherData || !weatherData.current) {
    tempEl.textContent = "--°";
    iconEl.textContent = "⛅";
    dotEl.className = "weather-status-dot weather-dot-stable";
    return;
  }

  const tempVal = Math.round(Number(weatherData.current.temperature_2m));
  const wmo = describeWmoCode(weatherData.current.weather_code);
  const sit = classifyCalmWeatherSituation(weatherData);

  tempEl.textContent = Number.isFinite(tempVal) ? `${tempVal}°` : "--°";
  iconEl.textContent = wmo.emoji;
  dotEl.className = `weather-status-dot ${sit.dotClass}`;
}

function renderWeatherModal(comm, weatherData) {
  const titleEl = document.getElementById("weather-modal-title");
  const subtitleEl = document.getElementById("weather-modal-subtitle");
  const sitCard = document.getElementById("weather-situation-card");
  const sitIcon = document.getElementById("weather-situation-icon");
  const sitLabel = document.getElementById("weather-situation-label");
  const sitDesc = document.getElementById("weather-situation-desc");
  const kpiEl = document.getElementById("weather-current-kpis");
  const listEl = document.getElementById("weather-forecast-list");

  if (titleEl) titleEl.textContent = `Clima — ${comm.shortTitle}`;
  if (subtitleEl) subtitleEl.textContent = `${comm.name} • Previsão de 3 dias`;

  if (!weatherData || !weatherData.current || !weatherData.daily) {
    if (sitCard) sitCard.className = "weather-situation-card weather-level-stable";
    if (sitIcon) sitIcon.textContent = "☁️";
    if (sitLabel) sitLabel.textContent = "Dados indisponíveis no momento";
    if (sitDesc) {
      sitDesc.textContent =
        "Não foi possível consultar a previsão agora (verifique sua conexão). Os dados do mapa continuam acessíveis.";
    }
    if (listEl) listEl.innerHTML = "";
    return;
  }

  const sit = classifyCalmWeatherSituation(weatherData);
  if (sitCard) sitCard.className = `weather-situation-card ${sit.levelClass}`;
  if (sitIcon) sitIcon.textContent = sit.icon;
  if (sitLabel) sitLabel.textContent = sit.label;
  if (sitDesc) sitDesc.textContent = sit.desc;

  const tempNow = Number(weatherData.current.temperature_2m);
  const humidityNow = Number(weatherData.current.relative_humidity_2m);
  const rainNow = Number(weatherData.current.precipitation || 0);

  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="summary-kpi-card">
        <span class="summary-kpi-value">${Number.isFinite(tempNow) ? tempNow.toFixed(1) + "°C" : "--"}</span>
        <span class="summary-kpi-label">Temperatura</span>
      </div>
      <div class="summary-kpi-card">
        <span class="summary-kpi-value" style="color:#0369a1">${Number.isFinite(humidityNow) ? Math.round(humidityNow) + "%" : "--"}</span>
        <span class="summary-kpi-label">Umidade</span>
      </div>
      <div class="summary-kpi-card">
        <span class="summary-kpi-value" style="color:#1d4ed8">${rainNow.toFixed(1)} mm</span>
        <span class="summary-kpi-label">Chuva agora</span>
      </div>
    `;
  }

  if (listEl) {
    const times = weatherData.daily.time || [];
    const codes = weatherData.daily.weather_code || [];
    const maxTemps = weatherData.daily.temperature_2m_max || [];
    const minTemps = weatherData.daily.temperature_2m_min || [];
    const rainSums = weatherData.daily.precipitation_sum || [];
    const rainProbs = weatherData.daily.precipitation_probability_max || [];

    const count = Math.min(3, times.length);
    let html = "";
    for (let i = 0; i < count; i++) {
      const wmo = describeWmoCode(codes[i]);
      const mm = Number(rainSums[i] || 0);
      const prob = Number(rainProbs[i] || 0);
      const tMax = Math.round(Number(maxTemps[i]));
      const tMin = Math.round(Number(minTemps[i]));
      const barPct = Math.min(100, Math.max(mm > 0 ? 8 : 0, Math.round((mm / 50) * 100)));

      html += `
        <div class="weather-day-row">
          <div class="weather-day-top">
            <div class="weather-day-left">
              <span class="weather-day-emoji" aria-hidden="true">${wmo.emoji}</span>
              <div>
                <div class="weather-day-name">${escapeHtml(formatForecastDayLabel(times[i], i))}</div>
                <div class="weather-day-cond">${escapeHtml(wmo.label)}</div>
              </div>
            </div>
            <div class="weather-day-metrics">
              <div class="weather-day-rain">${mm.toFixed(1)} mm &bull; ${Math.round(prob)}%</div>
              <div class="weather-day-temps">${Number.isFinite(tMin) ? tMin : "--"}° / ${Number.isFinite(tMax) ? tMax : "--"}°</div>
            </div>
          </div>
          <div class="weather-rain-bar-track">
            <div class="weather-rain-bar-fill" style="width:${barPct}%"></div>
          </div>
        </div>
      `;
    }
    listEl.innerHTML = html;
  }
}

async function loadCommunityWeather(comm, updateModalIfOpen = false) {
  if (!comm || !Array.isArray(comm.center)) return;

  const cached = weatherCache[comm.id];
  if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL_MS) {
    if (comm.id === activeCommunityId) {
      renderWeatherTrigger(cached.data);
      if (updateModalIfOpen) renderWeatherModal(comm, cached.data);
    }
    return;
  }

  const [lat, lng] = comm.center;
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: "temperature_2m,relative_humidity_2m,precipitation,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max",
    forecast_days: "3",
    timezone: "America/Recife"
  });

  try {
    const res = await fetch(`${OPEN_METEO_API_URL}?${params.toString()}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    weatherCache[comm.id] = { fetchedAt: Date.now(), data };

    if (comm.id === activeCommunityId) {
      renderWeatherTrigger(data);
      const modal = document.getElementById("weather-modal");
      if (updateModalIfOpen || (modal && !modal.classList.contains("hidden"))) {
        renderWeatherModal(comm, data);
      }
    }
  } catch (_) {
    if (comm.id === activeCommunityId) {
      renderWeatherTrigger(null);
      if (updateModalIfOpen) renderWeatherModal(comm, null);
    }
  }
}

// ============================================================================
// FILA OFFLINE DE OCORRÊNCIAS (SALVA NO APARELHO E ENVIA AO RECONECTAR)
// ============================================================================
function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveOfflineQueue(list) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(list.slice(-30)));
  } catch (_) {
    // Se exceder cota com foto grande, tenta salvar sem a foto para não perder o relato
    try {
      const compact = list.slice(-20).map((item) => Object.assign({}, item, { foto_base64: "" }));
      localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(compact));
    } catch (_) {}
  }
}

function enqueueOfflineOccurrence(payload) {
  const queue = getOfflineQueue();
  queue.push(Object.assign({}, payload, { _pendingOffline: true }));
  saveOfflineQueue(queue);
}

function mergeOfflinePointsForCommunity(baseList, comm) {
  const list = Array.isArray(baseList) ? baseList.slice() : [];
  const queue = getOfflineQueue().filter(
    (item) => item && (item.comunidade_id === comm.id || item.comunidade === comm.name)
  );
  const existingIds = new Set(list.map((p) => String(p.id || "")));
  queue.forEach((q) => {
    if (!existingIds.has(String(q.id || ""))) {
      list.push(Object.assign({}, q, { _pendingOffline: true }));
    }
  });
  return list;
}

function initOfflineQueueSync() {
  window.addEventListener("online", () => {
    syncOfflineQueue();
  });
  if (navigator.onLine) {
    setTimeout(() => syncOfflineQueue(), 1800);
  }
}

async function syncOfflineQueue() {
  if (isSyncingOfflineQueue || !navigator.onLine || !isAppsScriptConfigured()) return;
  const queue = getOfflineQueue();
  if (!queue.length) return;

  isSyncingOfflineQueue = true;
  const remaining = [];
  let sentCount = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      const res = await fetch(APPS_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(item)
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (data.status === "error") throw new Error(data.message || "Erro");
      sentCount += 1;
    } catch (_) {
      remaining.push(item);
    }
  }

  saveOfflineQueue(remaining);
  isSyncingOfflineQueue = false;

  if (sentCount > 0) {
    showToast(`${sentCount} registro(s) offline sincronizado(s) com sucesso!`, false, 3000);
    loadRiskPoints({ silentIfUnconfigured: true, forceRefresh: true });
  }
}

// ============================================================================
// MENU PRINCIPAL EM TELA CHEIA (SAI DO ÍCONE GRÁFICO + CLIMA DAS 3 COMUNIDADES)
// ============================================================================
function initHubMenuOverlay() {
  const openBtn = document.getElementById("btn-open-hub-menu");
  const closeBtn = document.getElementById("btn-close-hub-menu");
  const overlay = document.getElementById("hub-menu-overlay");
  if (!openBtn || !overlay) return;

  const closeHub = (afterClose) => {
    if (overlay.classList.contains("hidden")) {
      if (typeof afterClose === "function") afterClose();
      return;
    }
    overlay.classList.add("closing");
    openBtn.setAttribute("aria-expanded", "false");
    setTimeout(() => {
      overlay.classList.add("hidden");
      overlay.classList.remove("closing");
      if (typeof afterClose === "function") afterClose();
    }, 240);
  };

  openBtn.addEventListener("click", () => {
    overlay.classList.remove("hidden", "closing");
    openBtn.setAttribute("aria-expanded", "true");
    syncHubActiveCommunityCards();
    loadAllThreeCommunitiesWeatherInHub();
  });

  closeBtn?.addEventListener("click", () => closeHub());

  // Trocar comunidade direto pelo Menu Hub
  overlay.querySelectorAll("[data-hub-community]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.hubCommunity;
      closeHub(() => showMapView(targetId));
    });
  });

  // Abrir PMRR direto pelo Menu Hub
  overlay.querySelectorAll("[data-hub-pmrr]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mun = btn.dataset.hubPmrr;
      closeHub(() => window.RedeRiscoPMRR?.enter(mun));
    });
  });

  // Atalhos dos recursos (HexaClima, Resumo, Registrar, Sobre)
  overlay.querySelectorAll("[data-hub-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.hubAction;
      closeHub(() => {
        if (action === "hexaclima") {
          document.getElementById("btn-open-hexaclima")?.click();
        } else if (action === "summary") {
          showMapView(activeCommunityId);
          setTimeout(() => document.getElementById("btn-open-summary")?.click(), 80);
        } else if (action === "new-point") {
          showMapView(activeCommunityId);
          setTimeout(() => enterPinMode(), 120);
        } else if (action === "sobre") {
          showSobreView();
        }
      });
    });
  });
}

function syncHubActiveCommunityCards() {
  const overlay = document.getElementById("hub-menu-overlay");
  if (!overlay) return;
  overlay.querySelectorAll("[data-hub-community]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.hubCommunity === activeCommunityId);
  });
}

async function fetchWeatherForCommunityObj(comm) {
  const cached = weatherCache[comm.id];
  if (cached && Date.now() - cached.fetchedAt < WEATHER_CACHE_TTL_MS) {
    return cached.data;
  }
  const [lat, lng] = comm.center;
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: "temperature_2m,relative_humidity_2m,precipitation,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max",
    forecast_days: "3",
    timezone: "America/Recife"
  });
  try {
    const res = await fetch(`${OPEN_METEO_API_URL}?${params.toString()}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    weatherCache[comm.id] = { fetchedAt: Date.now(), data };
    if (comm.id === activeCommunityId) renderWeatherTrigger(data);
    return data;
  } catch (_) {
    return null;
  }
}

async function loadAllThreeCommunitiesWeatherInHub() {
  const grid = document.getElementById("hub-weather-grid");
  if (!grid) return;

  const commList = Object.values(COMMUNITIES);
  const results = await Promise.all(
    commList.map(async (comm) => ({ comm, data: await fetchWeatherForCommunityObj(comm) }))
  );

  grid.innerHTML = results
    .map(({ comm, data }) => {
      if (!data || !data.current || !data.daily) {
        return `
          <article class="hub-weather-card">
            <div class="hub-weather-card-top">
              <div>
                <h4 class="hub-weather-comm-name">${escapeHtml(comm.shortTitle)}</h4>
                <span class="hub-weather-comm-sub">${escapeHtml(comm.subtitle)}</span>
              </div>
              <div class="hub-weather-temp-big">☁️ --°</div>
            </div>
            <p class="weather-situation-desc">Previsão indisponível sem conexão.</p>
          </article>
        `;
      }

      const temp = Math.round(Number(data.current.temperature_2m));
      const hum = Math.round(Number(data.current.relative_humidity_2m));
      const rainNow = Number(data.current.precipitation || 0);
      const curWmo = describeWmoCode(data.current.weather_code);
      const sit = classifyCalmWeatherSituation(data);

      const times = data.daily.time || [];
      const codes = data.daily.weather_code || [];
      const mins = data.daily.temperature_2m_min || [];
      const maxs = data.daily.temperature_2m_max || [];
      const sums = data.daily.precipitation_sum || [];
      const probs = data.daily.precipitation_probability_max || [];

      let daysHtml = "";
      for (let i = 0; i < Math.min(3, times.length); i++) {
        const dWmo = describeWmoCode(codes[i]);
        const dLabel = i === 0 ? "Hoje" : i === 1 ? "Amanhã" : formatForecastDayLabel(times[i], i).split(" ")[0];
        daysHtml += `
          <div class="hub-weather-day-chip">
            <strong>${escapeHtml(dLabel)}</strong>
            <span aria-hidden="true">${dWmo.emoji}</span>
            <span class="day-mm">${Number(sums[i] || 0).toFixed(1)} mm</span>
            <span class="day-temp">${Math.round(Number(probs[i] || 0))}% &bull; ${Math.round(Number(mins[i]))}°/${Math.round(Number(maxs[i]))}°</span>
          </div>
        `;
      }

      return `
        <article class="hub-weather-card">
          <div class="hub-weather-card-top">
            <div>
              <h4 class="hub-weather-comm-name">${escapeHtml(comm.shortTitle)}</h4>
              <span class="hub-weather-comm-sub">${escapeHtml(comm.subtitle)}</span>
            </div>
            <div class="hub-weather-temp-big">
              <span aria-hidden="true">${curWmo.emoji}</span>
              <span>${Number.isFinite(temp) ? temp + "°C" : "--"}</span>
            </div>
          </div>
          <div class="hub-weather-status-pill ${sit.levelClass}">
            <span class="weather-status-dot ${sit.dotClass}" aria-hidden="true"></span>
            <span>${escapeHtml(sit.label)}</span>
          </div>
          <div class="hub-weather-metrics">
            <span>💧 Umidade: ${Number.isFinite(hum) ? hum + "%" : "--"}</span>
            <span>🌧️ Agora: ${rainNow.toFixed(1)} mm</span>
          </div>
          <div class="hub-weather-days">${daysHtml}</div>
        </article>
      `;
    })
    .join("");
}


// ============================================================================
// CAMADAS TEMÁTICAS DO ATLAS INTERATIVO (PUBLICADAS PELO DASHBOARD ADMIN)
// ============================================================================
function clearPublicAtlasOverlayLayers() {
  if (!map) return;
  Object.keys(atlasOverlayLayers).forEach((id) => {
    const lyr = atlasOverlayLayers[id];
    if (lyr && map.hasLayer(lyr)) map.removeLayer(lyr);
  });
  atlasOverlayLayers = {};
}

function renderPublicAtlasLayersCard() {
  const card = document.getElementById("atlas-layers-card");
  const listEl = document.getElementById("atlas-layers-public-list");
  if (!card || !listEl) return;

  clearPublicAtlasOverlayLayers();
  if (window.RedeRiscoPMRR?.isActive()) {
    card.classList.add("hidden");
    return;
  }

  const comm = getActiveCommunity();
  const matching = (cloudAtlasLayers || []).filter((l) => l && l.comunidade_id === comm.id);
  const isAtlasSection = comm.section === "atlas";

  if (!isAtlasSection && matching.length === 0) {
    card.classList.add("hidden");
    return;
  }

  card.classList.remove("hidden");

  if (!matching.length) {
    listEl.innerHTML =
      '<li class="atlas-empty-hint">Atlas pronto para receber mapas temáticos pelo Dashboard Privado.</li>';
    return;
  }

  listEl.innerHTML = matching
    .map((layer) => {
      const isRaster = String(layer.layer_type || "vector").toLowerCase() === "raster";
      let rasterLegendHtml = "";
      if (isRaster && layer.legend_json) {
        try {
          const leg = JSON.parse(layer.legend_json);
          if (Array.isArray(leg.classes) && leg.classes.length) {
            rasterLegendHtml =
              `<ul class="atlas-raster-sublegend hidden" data-raster-leg="${escapeHtml(layer.id)}">` +
              leg.classes
                .map(
                  (c) =>
                    `<li><span class="atlas-public-swatch" style="background:${escapeHtml(c.color || "#e67e22")}"></span><span>${escapeHtml(c.label || "")}</span></li>`
                )
                .join("") +
              `</ul>`;
          }
        } catch (_) {}
      }

      return `
        <li>
          <label class="atlas-public-item" title="${escapeHtml(layer.descricao || layer.grupo || layer.nome)}">
            <input type="checkbox" class="atlas-layer-chk" data-atlas-id="${escapeHtml(layer.id)}" />
            <span class="atlas-public-swatch" style="background:${isRaster ? "linear-gradient(135deg,#16a34a,#facc15,#dc2626)" : escapeHtml(layer.cor || "#e67e22")}"></span>
            <span>${escapeHtml(layer.nome)}</span>
          </label>
          ${rasterLegendHtml}
        </li>
      `;
    })
    .join("");

  listEl.querySelectorAll(".atlas-layer-chk").forEach((chk) => {
    chk.addEventListener("change", () => {
      const layerObj = matching.find((x) => x.id === chk.dataset.atlasId);
      const subLeg = listEl.querySelector(`[data-raster-leg="${chk.dataset.atlasId}"]`);
      if (subLeg) subLeg.classList.toggle("hidden", !chk.checked);
      if (layerObj) togglePublicAtlasLayer(layerObj, chk.checked);
    });
  });
}

async function togglePublicAtlasLayer(layerObj, visible) {
  if (!map || !layerObj) return;
  const existing = atlasOverlayLayers[layerObj.id];

  if (!visible) {
    if (existing && map.hasLayer(existing)) map.removeLayer(existing);
    return;
  }

  if (existing) {
    existing.addTo(map);
    return;
  }

  try {
    const isRaster = String(layerObj.layer_type || "vector").toLowerCase() === "raster";
    if (isRaster) {
      const imgUrl = layerObj.raster_url || "";
      const bounds = layerObj.bounds_json ? JSON.parse(layerObj.bounds_json) : null;
      if (!imgUrl || !Array.isArray(bounds) || bounds.length !== 2) {
        throw new Error("Metadados de raster incompletos");
      }
      const opacity = Math.min(1, Math.max(0.15, Number(layerObj.opacidade) || 0.75));
      const overlay = L.imageOverlay(imgUrl, bounds, { opacity, interactive: false }).addTo(map);
      atlasOverlayLayers[layerObj.id] = overlay;
      return;
    }

    let gj = null;
    if (layerObj.geojson_inline) {
      gj = JSON.parse(layerObj.geojson_inline);
    } else if (layerObj.kml_url) {
      const res = await fetch(layerObj.kml_url);
      if (!res.ok) throw new Error("Falha ao carregar camada");
      const txt = await res.text();
      if (txt.trim().startsWith("{")) {
        gj = JSON.parse(txt);
      } else {
        const xml = new DOMParser().parseFromString(txt, "text/xml");
        gj = kmlToGeoJSON(xml);
      }
    }
    if (!gj) return;

    const color = layerObj.cor || "#e67e22";
    const fillOpacity = Math.min(0.85, Math.max(0.1, Number(layerObj.opacidade) || 0.35));
    const leafletLayer = L.geoJSON(gj, {
      style: { color, weight: 2.5, fillColor: color, fillOpacity },
      pointToLayer: (_, latlng) =>
        L.circleMarker(latlng, { radius: 6, fillColor: color, color: "#ffffff", weight: 1.5, fillOpacity: 0.92 }),
      onEachFeature: (feat, lyr) => {
        const title = feat?.properties?.name || layerObj.nome;
        const extra = layerObj.descricao ? `<br/><small>${escapeHtml(layerObj.descricao)}</small>` : "";
        lyr.bindPopup(`<strong>${escapeHtml(title)}</strong><br/><em>${escapeHtml(layerObj.grupo || "Atlas Interativo")}</em>${extra}`);
      }
    }).addTo(map);

    atlasOverlayLayers[layerObj.id] = leafletLayer;
  } catch (_) {
    showToast(`Não foi possível carregar a camada "${layerObj.nome}".`, true, 2600);
  }
}
