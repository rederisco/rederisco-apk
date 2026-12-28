/**
 * RedeRisco - Backend gratuito com Google Sheets + Google Drive (Google Apps Script)
 * Versão endurecida (v3.0.0):
 * - SEC-01: Validação de MIME, magic bytes, tamanho máximo (~2 MB) e nome UUID no Drive
 * - SEC-02: Timestamp do servidor, rate limiting via CacheService, cooldown de e-mail (60 min)
 * - SEC-03: Sanitização anti-Formula Injection em todas as células gravadas no Sheets
 * - SEC-08: LockService contra race conditions, allowlists e cercas das 3 comunidades
 * - SEC-12: Allowlist de colunas públicas no doGet (omite Device_ID, Device_Type, foto_id)
 * - SEC-14: Erros genéricos ao cliente (detalhes em Logger) e suporte a PropertiesService
 * - Ciclo de Vida: coluna status_ciclo iniciada sempre em "Registrado" (editável apenas no Sheets/Dashboard Admin)
 */

const SHEET_NAME = "Ocorrencias";
const CONFIRMATIONS_SHEET_NAME = "Confirmacoes";
const DRIVE_FOLDER_ID = "COLE_AQUI_O_ID_DA_PASTA_DO_GOOGLE_DRIVE";
const DEFAULT_FOLDER_NAME = "RedeRisco_Fotos";
const ALERTA_EMAIL = "COLE_AQUI_SEU_EMAIL@EXEMPLO.COM";
const LIMITE_PONTOS_ALERTA = 5;
const JANELA_ALERTA_MINUTOS = 60;
const EMAIL_COOLDOWN_MS = 60 * 60 * 1000;
const MAX_PAYLOAD_CHARS = 3 * 1024 * 1024;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_REQUESTS_PER_DEVICE_WINDOW = 10;
const MAX_GLOBAL_REQUESTS_WINDOW = 60;
const RATE_WINDOW_SECONDS = 600;

const ALLOWED_CATEGORIES = [
  "Deslizamento",
  "Inundação",
  "Alagamento",
  "Problema/Risco",
  "Problemas e Riscos",
  "Potencialidade",
  "Potencialidades",
  "Demanda",
  "Demandas",
  "Demanda/Necessidade",
  "Outro"
];

const ALLOWED_COMMUNITIES = [
  "jardim-uchoa",
  "nova-descoberta",
  "dois-carneiros",
  "Jardim Uchôa - Recife",
  "Nova Descoberta - Recife",
  "Dois Carneiros - Jaboatão"
];

const COMMUNITY_BOUNDS = {
  "nova-descoberta": { minLat: -8.020, maxLat: -7.980, minLng: -34.945, maxLng: -34.905 },
  "jardim-uchoa":    { minLat: -8.105, maxLat: -8.070, minLng: -34.955, maxLng: -34.920 },
  "dois-carneiros":  { minLat: -8.145, maxLat: -8.095, minLng: -35.025, maxLng: -34.960 }
};

const NOVA_DESCOBERTA_BOUNDS = COMMUNITY_BOUNDS["nova-descoberta"];

const HEADERS = [
  "id",
  "data_hora",
  "comunidade",
  "categoria",
  "altura_agua",
  "endereco",
  "descricao",
  "latitude",
  "longitude",
  "precisao",
  "geo_status",
  "status_ciclo",
  "foto_url",
  "foto_id",
  "Device_ID",
  "Device_Type"
];

const PUBLIC_GET_COLUMNS = [
  "id",
  "data_hora",
  "comunidade",
  "categoria",
  "altura_agua",
  "endereco",
  "descricao",
  "latitude",
  "longitude",
  "precisao",
  "geo_status",
  "status_ciclo",
  "foto_url"
];

const CONFIRMATION_HEADERS = [
  "Timestamp",
  "Comunidade",
  "Ponto_ID",
  "Device_ID",
  "Device_Type"
];

const ALLOWED_MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

// ============================================================================
// SEGURANÇA E HIGIENIZAÇÃO DE ENTRADA
// ============================================================================
function getConfigProperty_(key, fallbackConst) {
  try {
    const prop = PropertiesService.getScriptProperties().getProperty(key);
    if (prop && String(prop).trim() !== "") return String(prop).trim();
  } catch (_) {}
  if (fallbackConst && !String(fallbackConst).includes("COLE_AQUI")) {
    return String(fallbackConst).trim();
  }
  return "";
}

/**
 * Neutraliza Spreadsheet/CSV Formula Injection (SEC-03) e limita tamanho.
 */
function sanitizeSheetCell_(value, maxLen) {
  const limit = maxLen || 1000;
  let str = String(value === undefined || value === null ? "" : value);
  str = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (str.length > limit) {
    str = str.slice(0, limit);
  }
  if (/^\s*[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return str;
}

function enforceRateLimit_(actionKey, deviceId) {
  try {
    const cache = CacheService.getScriptCache();
    const globalKey = "rl_global_" + actionKey;
    const globalCount = Number(cache.get(globalKey) || 0) + 1;
    if (globalCount > MAX_GLOBAL_REQUESTS_WINDOW) {
      throw new Error("VALIDATION: Limite temporário de envios atingido. Tente novamente em alguns minutos.");
    }
    cache.put(globalKey, String(globalCount), RATE_WINDOW_SECONDS);

    if (deviceId) {
      const devKey = "rl_dev_" + actionKey + "_" + deviceId.slice(0, 24);
      const devCount = Number(cache.get(devKey) || 0) + 1;
      if (devCount > MAX_REQUESTS_PER_DEVICE_WINDOW) {
        throw new Error("VALIDATION: Muitos envios recentes deste aparelho. Aguarde alguns minutos.");
      }
      cache.put(devKey, String(devCount), RATE_WINDOW_SECONDS);
    }
  } catch (err) {
    if (String(err && err.message).indexOf("VALIDATION:") === 0) throw err;
    Logger.log("Rate limit cache warning: " + String(err));
  }
}

function normalizeCommunityKey_(raw) {
  const s = String(raw || "").toLowerCase().trim();
  if (s.indexOf("jardim") >= 0 || s.indexOf("uchoa") >= 0 || s.indexOf("uchôa") >= 0) {
    return "jardim-uchoa";
  }
  if (s.indexOf("dois") >= 0 || s.indexOf("carneiros") >= 0 || s.indexOf("jaboatao") >= 0 || s.indexOf("jaboatão") >= 0) {
    return "dois-carneiros";
  }
  return "nova-descoberta";
}

function isWithinCommunityBounds_(lat, lng, communityKey) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!isFinite(latNum) || !isFinite(lngNum)) return false;

  if (communityKey && COMMUNITY_BOUNDS[communityKey]) {
    const b = COMMUNITY_BOUNDS[communityKey];
    return latNum >= b.minLat && latNum <= b.maxLat && lngNum >= b.minLng && lngNum <= b.maxLng;
  }

  const keys = Object.keys(COMMUNITY_BOUNDS);
  for (let i = 0; i < keys.length; i++) {
    const b = COMMUNITY_BOUNDS[keys[i]];
    if (latNum >= b.minLat && latNum <= b.maxLat && lngNum >= b.minLng && lngNum <= b.maxLng) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// doGet — RETORNA SOMENTE COLUNAS PÚBLICAS (SEM Device_ID / Device_Type / foto_id)
// ============================================================================
function doGet() {
  try {
    const sheet = getOrCreateSheet_();
    const values = sheet.getDataRange().getValues();
    const confirmCounts = getConfirmationCountsMap_();

    if (values.length <= 1) {
      return jsonResponse_({ status: "ok", data: [], confirmacoes: confirmCounts });
    }

    const headers = values[0];
    const points = [];

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.every((cell) => cell === "" || cell === null)) {
        continue;
      }

      const item = {};
      for (let col = 0; col < headers.length; col++) {
        const key = String(headers[col] || "");
        if (PUBLIC_GET_COLUMNS.indexOf(key) >= 0) {
          item[key] = row[col];
        }
      }
      if (!item.status_ciclo || String(item.status_ciclo).trim() === "") {
        item.status_ciclo = "Registrado";
      }
      const pointId = String(item.id || "");
      item.confirmacoes = pointId && confirmCounts[pointId] ? confirmCounts[pointId] : 0;
      points.push(item);
    }

    return jsonResponse_({ status: "ok", data: points, confirmacoes: confirmCounts });
  } catch (err) {
    Logger.log("Erro em doGet: " + String(err));
    return jsonResponse_({ status: "error", message: "Não foi possível carregar os registros." });
  }
}

// ============================================================================
// doPost — NOVA OCORRÊNCIA OU CONFIRMAÇÃO COMUNITÁRIA
// ============================================================================
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("VALIDATION: Corpo da requisição vazio.");
    }
    if (e.postData.contents.length > MAX_PAYLOAD_CHARS) {
      throw new Error("VALIDATION: Dados enviados excedem o tamanho máximo permitido.");
    }

    const data = JSON.parse(e.postData.contents);
    if (!data || typeof data !== "object") {
      throw new Error("VALIDATION: Formato JSON inválido.");
    }

    const deviceIdRaw = String(data.device_id || "").trim();
    const deviceId = /^USR-[A-Z0-9]{6,16}$/.test(deviceIdRaw) ? deviceIdRaw : "";
    const deviceTypeRaw = String(data.device_type || "").trim();
    const deviceType = ["Android", "iOS", "Desktop"].indexOf(deviceTypeRaw) >= 0 ? deviceTypeRaw : "Desconhecido";

    // Ação de Validação Comunitária ("Eu confirmo")
    if (data.action === "confirmar") {
      enforceRateLimit_("confirmar", deviceId);
      lock.waitLock(10000);
      return handleCommunityConfirmation_(data, deviceId, deviceType);
    }

    enforceRateLimit_("registrar", deviceId);
    lock.waitLock(10000);

    const rawCategoria = String(data.categoria || "Outro").trim();
    const categoria = ALLOWED_CATEGORIES.indexOf(rawCategoria) >= 0 ? rawCategoria : "Outro";
    const comunidadeRaw = String(data.comunidade || "Nova Descoberta - Recife").trim();
    const comunidade = ALLOWED_COMMUNITIES.indexOf(comunidadeRaw) >= 0 ? comunidadeRaw : "Nova Descoberta - Recife";
    const communityKey = normalizeCommunityKey_(comunidade);

    const alturaAgua = sanitizeSheetCell_(data.altura_agua || "", 120);
    const endereco = sanitizeSheetCell_(data.endereco || "", 260);
    const descricao = sanitizeSheetCell_(data.descricao || "", 1000);
    const precisaoNum =
      data.precisao !== undefined && data.precisao !== null && data.precisao !== ""
        ? Number(data.precisao)
        : NaN;
    const precisao = isFinite(precisaoNum) && precisaoNum >= 0 && precisaoNum <= 100000 ? precisaoNum : "";

    // Timestamp gerado exclusivamente pelo servidor (SEC-02)
    const dataHora = new Date().toISOString();

    let latitude =
      data.latitude !== undefined && data.latitude !== null && data.latitude !== ""
        ? Number(data.latitude)
        : null;
    let longitude =
      data.longitude !== undefined && data.longitude !== null && data.longitude !== ""
        ? Number(data.longitude)
        : null;
    let geoStatus = "REVISAO_MANUAL";

    if ((latitude === null || longitude === null || !isFinite(latitude) || !isFinite(longitude)) && endereco) {
      const geo = validateAndGeocodeAddress_(endereco);
      latitude = geo.latitude;
      longitude = geo.longitude;
      geoStatus = geo.geo_status;
    } else if (latitude !== null && longitude !== null && isFinite(latitude) && isFinite(longitude)) {
      if (isWithinCommunityBounds_(latitude, longitude, communityKey) || isWithinCommunityBounds_(latitude, longitude, null)) {
        geoStatus = "VALIDADO_MAPA";
      } else if (endereco && communityKey === "nova-descoberta") {
        const geo = validateAndGeocodeAddress_(endereco);
        latitude = geo.latitude;
        longitude = geo.longitude;
        geoStatus = geo.geo_status;
      } else {
        latitude = "";
        longitude = "";
        geoStatus = "REVISAO_MANUAL";
      }
    } else {
      throw new Error("VALIDATION: Informe coordenadas válidas ou um endereço da comunidade.");
    }

    let fotoUrl = "";
    let fotoId = "";

    if (data.foto_base64 && String(data.foto_base64).trim() !== "") {
      const saved = savePhotoToDrive_(String(data.foto_base64));
      fotoUrl = saved.url;
      fotoId = saved.id;
    }

    const sheet = getOrCreateSheet_();
    const id = Utilities.getUuid();
    // Status inicial sempre "Registrado" — alterações de ciclo são exclusivas do administrador na planilha/dashboard
    const statusCiclo = "Registrado";

    sheet.appendRow([
      id,
      dataHora,
      sanitizeSheetCell_(comunidade, 80),
      sanitizeSheetCell_(categoria, 80),
      alturaAgua,
      endereco,
      descricao,
      latitude === null || latitude === "" ? "" : Number(latitude),
      longitude === null || longitude === "" ? "" : Number(longitude),
      precisao,
      geoStatus,
      statusCiclo,
      fotoUrl,
      fotoId,
      sanitizeSheetCell_(deviceId, 32),
      sanitizeSheetCell_(deviceType, 32)
    ]);

    const alertaDisparado = checkAndSendVolumeAlert_(sheet);

    return jsonResponse_({
      status: "ok",
      id: id,
      latitude: latitude,
      longitude: longitude,
      geo_status: geoStatus,
      status_ciclo: statusCiclo,
      foto_url: fotoUrl,
      alerta_disparado: alertaDisparado
    });
  } catch (err) {
    const rawMsg = String(err && err.message ? err.message : err);
    Logger.log("Erro em doPost: " + rawMsg);
    if (rawMsg.indexOf("VALIDATION:") === 0) {
      return jsonResponse_({ status: "error", message: rawMsg.replace(/^VALIDATION:\s*/, "") });
    }
    return jsonResponse_({ status: "error", message: "Não foi possível processar a solicitação." });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

// ============================================================================
// SUBAGENTE VALIDADOR DE COORDENADAS (NOVA DESCOBERTA - RECIFE/PE)
// ============================================================================
function normalizeNovaDescobertaAddress_(rawAddress) {
  let text = String(rawAddress || "").trim();
  if (!text) return "";

  text = text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ");

  const replacements = [
    [/\bchargas\b/gi, "Chagas"],
    [/\bc[oó]rrego\s+de\s+areia\b/gi, "Córrego da Areia"],
    [/\bcorrego\s+da\s+areia\b/gi, "Córrego da Areia"],
    [/\bcorrego\s+do\s+arcanjo\b/gi, "Córrego do Arcanjo"],
    [/\bn[°º]\s*/gi, "n "],
    [/\bn\.\s*(\d)/gi, "n $1"],
    [/\bav\.?\s+/gi, "Avenida "],
    [/\br\.\s*/gi, "Rua "],
    [/\bnova\s+descoberta\b/gi, "Nova Descoberta"]
  ];

  replacements.forEach(function (pair) {
    text = text.replace(pair[0], pair[1]);
  });

  text = text.replace(/^Nova Descoberta\s+n\s+(\d+)/i, "Rua Nova Descoberta $1");
  text = text.replace(/\bRua Nova Descoberta\s+n\s+(\d+)/gi, "Rua Nova Descoberta $1");

  text = text
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s*-\s*/g, ", ")
    .replace(/(,\s*){2,}/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/,\s*$/, "")
    .trim();

  const lower = text.toLowerCase();
  if (!lower.includes("recife")) {
    if (!lower.includes("nova descoberta")) {
      text += ", Nova Descoberta, Recife, PE, Brasil";
    } else {
      text += ", Recife, PE, Brasil";
    }
  } else if (!lower.includes("brasil")) {
    if (!/\bpe\b/i.test(text)) {
      text += ", PE, Brasil";
    } else {
      text += ", Brasil";
    }
  }

  return text;
}

function extractPrimaryReference_(rawOrNormalized) {
  let base = String(rawOrNormalized || "").trim();
  if (!base) return "";

  base = base
    .replace(/,?\s*brasil\b/gi, "")
    .replace(/,?\s*\bpe\b/gi, "")
    .replace(/,?\s*recife\b/gi, "")
    .replace(/\bpartes?\s+baixas?\b/gi, "")
    .replace(/\bpartes?\s+altas?\b/gi, "")
    .replace(/\b\d{5}-?\d{3}\b/g, "")
    .replace(/\s+/g, " ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();

  if (/c[oó]rrego\s+da\s+areia/i.test(base)) return "Córrego da Areia, Nova Descoberta, Recife, PE, Brasil";
  if (/c[oó]rrego\s+do\s+arcanjo/i.test(base)) return "Córrego do Arcanjo, Nova Descoberta, Recife, PE, Brasil";
  if (/monsenhor\s+teobaldo\s+rocha/i.test(base)) return "Rua Monsenhor Teobaldo Rocha, Nova Descoberta, Recife, PE, Brasil";
  if (/chagas\s+ferreira/i.test(base)) return "Avenida Chagas Ferreira, Nova Descoberta, Recife, PE, Brasil";
  if (/\bupa\b/i.test(base)) return "UPA Nova Descoberta, Nova Descoberta, Recife, PE, Brasil";
  if (/feira\s+de\s+nova\s+descoberta/i.test(base) || /rua\s+nova\s+descoberta/i.test(base)) {
    return "Rua Nova Descoberta, Nova Descoberta, Recife, PE, Brasil";
  }

  let cleaned = base
    .replace(/,?\s*nova\s+descoberta\b/gi, "")
    .replace(/\bn\s*\d+\b/gi, "")
    .replace(/\b\d+\b/g, "")
    .replace(/^[,\s-]+|[,\s-]+$/g, "")
    .trim();

  if (!cleaned) cleaned = "Rua Nova Descoberta";
  return cleaned + ", Nova Descoberta, Recife, PE, Brasil";
}

function isWithinNovaDescobertaBounds_(lat, lng) {
  return isWithinCommunityBounds_(lat, lng, "nova-descoberta");
}

function geocodeWithGoogleBounded_(query) {
  const geocoder = Maps.newGeocoder()
    .setRegion("br")
    .setLanguage("pt-BR")
    .setBounds(
      NOVA_DESCOBERTA_BOUNDS.minLat,
      NOVA_DESCOBERTA_BOUNDS.minLng,
      NOVA_DESCOBERTA_BOUNDS.maxLat,
      NOVA_DESCOBERTA_BOUNDS.maxLng
    );

  const response = geocoder.geocode(query);
  if (!response || response.status !== "OK" || !response.results) {
    return null;
  }

  for (let i = 0; i < response.results.length; i++) {
    const loc = response.results[i].geometry && response.results[i].geometry.location;
    if (loc && isWithinNovaDescobertaBounds_(loc.lat, loc.lng)) {
      return {
        latitude: loc.lat,
        longitude: loc.lng,
        formatted_address: response.results[i].formatted_address || ""
      };
    }
  }

  return null;
}

function validateAndGeocodeAddress_(rawAddress) {
  const normalized = normalizeNovaDescobertaAddress_(rawAddress);
  if (!normalized) {
    return { latitude: null, longitude: null, geo_status: "REVISAO_MANUAL", endereco_normalizado: "" };
  }

  const firstHit = geocodeWithGoogleBounded_(normalized);
  if (firstHit) {
    return { latitude: firstHit.latitude, longitude: firstHit.longitude, geo_status: "VALIDADO_AUTO", endereco_normalizado: normalized };
  }

  const fallbackQuery = extractPrimaryReference_(normalized);
  const candidates = [];
  if (fallbackQuery && fallbackQuery.toLowerCase() !== normalized.toLowerCase()) {
    candidates.push(fallbackQuery);
  }

  const streetOnlyRecife = fallbackQuery
    .replace(/,?\s*Nova Descoberta\b/gi, "")
    .replace(/,\s*,/g, ",")
    .replace(/\s+/g, " ")
    .trim();
  if (
    streetOnlyRecife &&
    streetOnlyRecife.toLowerCase() !== fallbackQuery.toLowerCase() &&
    streetOnlyRecife.toLowerCase() !== normalized.toLowerCase() &&
    !/^recife\b/i.test(streetOnlyRecife)
  ) {
    candidates.push(streetOnlyRecife);
  }

  for (let i = 0; i < candidates.length; i++) {
    const secondHit = geocodeWithGoogleBounded_(candidates[i]);
    if (secondHit) {
      return { latitude: secondHit.latitude, longitude: secondHit.longitude, geo_status: "VALIDADO_FALLBACK", endereco_normalizado: normalized };
    }
  }

  return { latitude: null, longitude: null, geo_status: "REVISAO_MANUAL", endereco_normalizado: normalized };
}

// ============================================================================
// ALERTA DE ALTO VOLUME DE INSERÇÕES COM COOLDOWN DE 60 MINUTOS (SEC-02)
// ============================================================================
function checkAndSendVolumeAlert_(sheet) {
  const alertEmail = getConfigProperty_("ALERTA_EMAIL", ALERTA_EMAIL);
  if (!alertEmail) {
    return false;
  }

  try {
    const props = PropertiesService.getScriptProperties();
    const lastSentTs = Number(props.getProperty("LAST_ALERT_EMAIL_TS") || 0);
    const nowMs = Date.now();
    if (lastSentTs && nowMs - lastSentTs < EMAIL_COOLDOWN_MS) {
      return false;
    }

    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) return false;

    const headers = values[0];
    const rows = values.slice(1).filter((row) => row && !row.every((c) => c === "" || c === null));
    const totalRegistros = rows.length;

    const idxData = headers.indexOf("data_hora");
    const idxCat = headers.indexOf("categoria");
    const idxEnd = headers.indexOf("endereco");
    const idxDesc = headers.indexOf("descricao");
    const idxLat = headers.indexOf("latitude");
    const idxLng = headers.indexOf("longitude");

    const windowMs = JANELA_ALERTA_MINUTOS * 60 * 1000;
    let registrosUltimaHora = 0;

    rows.forEach((row) => {
      const rawDate = idxData >= 0 ? row[idxData] : null;
      if (!rawDate) return;
      const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
      const ts = d.getTime();
      if (!isNaN(ts) && nowMs - ts <= windowMs && ts <= nowMs + 5 * 60 * 1000) {
        registrosUltimaHora += 1;
      }
    });

    const atingiuMultiplo = totalRegistros > 0 && totalRegistros % LIMITE_PONTOS_ALERTA === 0;
    const picoUltimaHora = registrosUltimaHora >= LIMITE_PONTOS_ALERTA;

    if (!atingiuMultiplo && !picoUltimaHora) {
      return false;
    }

    const ultimos = rows.slice(-LIMITE_PONTOS_ALERTA).reverse();
    const linhasLocais = ultimos.map((row, idx) => {
      const cat = idxCat >= 0 ? row[idxCat] : "Outro";
      const end = idxEnd >= 0 ? String(row[idxEnd] || "") : "";
      const desc = idxDesc >= 0 ? String(row[idxDesc] || "").slice(0, 140) : "";
      const lat = idxLat >= 0 ? row[idxLat] : "";
      const lng = idxLng >= 0 ? row[idxLng] : "";
      const rawDate = idxData >= 0 ? row[idxData] : "";
      const mapsLink = lat !== "" && lng !== "" ? "https://www.google.com/maps?q=" + lat + "," + lng : "";

      return (
        (idx + 1) + ". [" + cat + "] " + (end ? end + " — " : "") + desc + "\n" +
        "   Data/Hora: " + rawDate + "\n" +
        "   Coordenadas: " + (lat !== "" && lng !== "" ? lat + ", " + lng : "REVISAO_MANUAL") +
        (mapsLink ? " (" + mapsLink + ")" : "")
      );
    });

    const motivos = [];
    if (atingiuMultiplo) {
      motivos.push("total acumulado atingiu múltiplo de " + LIMITE_PONTOS_ALERTA + " (" + totalRegistros + " registros)");
    }
    if (picoUltimaHora) {
      motivos.push(registrosUltimaHora + " registros nos últimos " + JANELA_ALERTA_MINUTOS + " minutos");
    }

    MailApp.sendEmail({
      to: alertEmail,
      subject: "[RedeRisco] Alerta de alto volume de inserções (" + totalRegistros + " registros)",
      body:
        "Olá,\n\n" +
        "O sistema RedeRisco detectou alto volume de inserções.\n\n" +
        "Motivo: " + motivos.join(" e ") + ".\n" +
        "Total na planilha: " + totalRegistros + "\n" +
        "Últimos " + JANELA_ALERTA_MINUTOS + " minutos: " + registrosUltimaHora + "\n\n" +
        "Últimos registros:\n" + linhasLocais.join("\n\n") +
        "\n\n--\nAlerta automático RedeRisco (GEOTEC / PPGEO / UFPE)"
    });

    props.setProperty("LAST_ALERT_EMAIL_TS", String(nowMs));
    return true;
  } catch (mailErr) {
    Logger.log("Erro ao enviar alerta por e-mail: " + String(mailErr));
    return false;
  }
}

// ============================================================================
// VALIDAÇÃO COMUNITÁRIA ("EU CONFIRMO") NA ABA "Confirmacoes"
// ============================================================================
function getOrCreateConfirmationsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Planilha não vinculada ao Apps Script.");

  let sheet = ss.getSheetByName(CONFIRMATIONS_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(CONFIRMATIONS_SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(CONFIRMATION_HEADERS);
    sheet.getRange(1, 1, 1, CONFIRMATION_HEADERS.length).setFontWeight("bold");
  }

  return sheet;
}

function getConfirmationCountsMap_() {
  const counts = {};
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return counts;
    const sheet = ss.getSheetByName(CONFIRMATIONS_SHEET_NAME);
    if (!sheet || sheet.getLastRow() <= 1) return counts;

    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const idxPonto = headers.indexOf("Ponto_ID");
    const idxDevice = headers.indexOf("Device_ID");
    if (idxPonto < 0) return counts;

    const uniquePairs = {};
    for (let i = 1; i < values.length; i++) {
      const pontoId = String(values[i][idxPonto] || "").trim();
      const deviceId = idxDevice >= 0 ? String(values[i][idxDevice] || "").trim() : "row_" + i;
      if (!pontoId) continue;

      const pairKey = pontoId + "::" + deviceId;
      if (uniquePairs[pairKey]) continue;
      uniquePairs[pairKey] = true;
      counts[pontoId] = (counts[pontoId] || 0) + 1;
    }
  } catch (err) {
    Logger.log("Erro ao contar confirmações: " + String(err));
  }
  return counts;
}

function handleCommunityConfirmation_(data, deviceId, deviceType) {
  const pontoId = sanitizeSheetCell_(data.ponto_id || "", 80);
  const comunidadeRaw = String(data.comunidade || "").trim();
  const comunidade = ALLOWED_COMMUNITIES.indexOf(comunidadeRaw) >= 0 ? comunidadeRaw : "Comunidade";
  const timestamp = new Date().toISOString();

  if (!pontoId || !deviceId) {
    throw new Error("VALIDATION: ponto_id e device_id válidos são obrigatórios para confirmar.");
  }

  const sheet = getOrCreateConfirmationsSheet_();
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idxPonto = headers.indexOf("Ponto_ID");
  const idxDevice = headers.indexOf("Device_ID");

  let alreadyConfirmed = false;
  let currentCount = 0;
  const seenDevices = {};

  for (let i = 1; i < values.length; i++) {
    const rowPonto = idxPonto >= 0 ? String(values[i][idxPonto] || "").trim() : "";
    const rowDevice = idxDevice >= 0 ? String(values[i][idxDevice] || "").trim() : "";
    if (rowPonto === pontoId) {
      if (rowDevice && !seenDevices[rowDevice]) {
        seenDevices[rowDevice] = true;
        currentCount += 1;
      }
      if (rowDevice === deviceId) {
        alreadyConfirmed = true;
      }
    }
  }

  if (!alreadyConfirmed) {
    sheet.appendRow([
      timestamp,
      sanitizeSheetCell_(comunidade, 80),
      pontoId,
      sanitizeSheetCell_(deviceId, 32),
      sanitizeSheetCell_(deviceType, 32)
    ]);
    currentCount += 1;
  }

  return jsonResponse_({
    status: "ok",
    ponto_id: pontoId,
    duplicated: alreadyConfirmed,
    total_confirmacoes: currentCount
  });
}

// ============================================================================
// PLANILHA, UPLOAD SEGURO NO DRIVE (SEC-01) E RESPOSTA JSON
// ============================================================================
function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Planilha não vinculada ao Apps Script.");

  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
  }

  return sheet;
}

function verifyImageMagicBytes_(bytes, contentType) {
  if (!bytes || bytes.length < 12) return false;
  const b = function (i) { return bytes[i] & 0xFF; };

  if (contentType === "image/jpeg") {
    return b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF;
  }
  if (contentType === "image/png") {
    return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47;
  }
  if (contentType === "image/webp") {
    return (
      b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 &&
      b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50
    );
  }
  return false;
}

function savePhotoToDrive_(base64Data) {
  const match = String(base64Data || "").match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) {
    throw new Error("VALIDATION: Formato de imagem inválido. Envie JPEG, PNG ou WebP.");
  }

  const contentType = match[1].toLowerCase();
  const ext = ALLOWED_MIME_EXT[contentType];
  const rawBase64 = match[2].replace(/\s+/g, "");

  // Limite pré-decodificação (~2 MB em bytes = ~2.75 MB em Base64)
  if (rawBase64.length > Math.ceil(MAX_PHOTO_BYTES * 1.38)) {
    throw new Error("VALIDATION: Foto muito grande. O tamanho máximo permitido é 2 MB.");
  }

  const bytes = Utilities.base64Decode(rawBase64);
  if (bytes.length > MAX_PHOTO_BYTES) {
    throw new Error("VALIDATION: Foto excede o limite máximo de 2 MB.");
  }
  if (!verifyImageMagicBytes_(bytes, contentType)) {
    throw new Error("VALIDATION: Arquivo de imagem corrompido ou incompatível com o tipo declarado.");
  }

  const folder = getOrCreateDriveFolder_();
  const safeName = "rederisco_" + Utilities.getUuid() + "." + ext;
  const blob = Utilities.newBlob(bytes, contentType, safeName);
  const file = folder.createFile(blob);

  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fileId = file.getId();
  const imageUrl = "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w1000";

  return { id: fileId, url: imageUrl };
}

function getOrCreateDriveFolder_() {
  const folderId = getConfigProperty_("DRIVE_FOLDER_ID", DRIVE_FOLDER_ID);
  if (folderId) {
    return DriveApp.getFolderById(folderId);
  }

  const folders = DriveApp.getFoldersByName(DEFAULT_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }

  return DriveApp.createFolder(DEFAULT_FOLDER_NAME);
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}
