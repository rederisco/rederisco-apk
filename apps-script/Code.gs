/**
 * RedeRisco - Backend gratuito com Google Sheets + Google Drive (Google Apps Script)
 * Inclui:
 * - doGet: retorna os pontos da planilha em JSON
 * - doPost: grava ocorrência, salva foto no Drive, valida coordenadas (cerca de Nova Descoberta)
 *   e dispara alerta de alto volume de inserções por e-mail
 * - Subagente Validador de Coordenadas com Maps.newGeocoder() nativo + Bounding Box de Nova Descoberta
 */

const SHEET_NAME = "Ocorrencias";
const CONFIRMATIONS_SHEET_NAME = "Confirmacoes";
const DRIVE_FOLDER_ID = "COLE_AQUI_O_ID_DA_PASTA_DO_GOOGLE_DRIVE";
const DEFAULT_FOLDER_NAME = "RedeRisco_Fotos";
const ALERTA_EMAIL = "COLE_AQUI_SEU_EMAIL@EXEMPLO.COM";
const LIMITE_PONTOS_ALERTA = 5;
const JANELA_ALERTA_MINUTOS = 60;

// Cerca Geográfica estrita de Nova Descoberta (Recife/PE)
const NOVA_DESCOBERTA_BOUNDS = {
  minLat: -8.020,
  maxLat: -7.980,
  minLng: -34.945,
  maxLng: -34.905
};

const HEADERS = [
  "id",
  "data_hora",
  "categoria",
  "altura_agua",
  "endereco",
  "descricao",
  "latitude",
  "longitude",
  "precisao",
  "geo_status",
  "foto_url",
  "foto_id",
  "Device_ID",
  "Device_Type"
];

const CONFIRMATION_HEADERS = [
  "Timestamp",
  "Comunidade",
  "Ponto_ID",
  "Device_ID",
  "Device_Type"
];

/**
 * Retorna todos os pontos registrados na planilha e a contagem agregada
 * de confirmações comunitárias por Ponto_ID em formato JSON.
 */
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
        item[headers[col]] = row[col];
      }
      const pointId = String(item.id || "");
      item.confirmacoes = pointId && confirmCounts[pointId] ? confirmCounts[pointId] : 0;
      points.push(item);
    }

    return jsonResponse_({ status: "ok", data: points, confirmacoes: confirmCounts });
  } catch (err) {
    return jsonResponse_({ status: "error", message: String(err) });
  }
}

/**
 * Grava uma nova ocorrência na planilha, valida coordenadas na cerca geográfica
 * (ou geocodifica o endereço via Maps.newGeocoder), salva a foto no Google Drive
 * e dispara alerta por e-mail em caso de alto volume de inserções.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("Corpo da requisição vazio.");
    }

    const data = JSON.parse(e.postData.contents);

    // Ação de Validação Comunitária ("Eu confirmo")
    if (data.action === "confirmar") {
      return handleCommunityConfirmation_(data);
    }

    const categoria = String(data.categoria || "Outro").trim();
    const alturaAgua = String(data.altura_agua || "").trim();
    const endereco = String(data.endereco || "").trim();
    const descricao = String(data.descricao || "").trim();
    const deviceId = String(data.device_id || "").trim();
    const deviceType = String(data.device_type || "").trim();
    const precisao =
      data.precisao !== undefined && data.precisao !== null && data.precisao !== ""
        ? Number(data.precisao)
        : "";
    const dataHora = data.data_hora || new Date().toISOString();

    let latitude =
      data.latitude !== undefined && data.latitude !== null && data.latitude !== ""
        ? Number(data.latitude)
        : null;
    let longitude =
      data.longitude !== undefined && data.longitude !== null && data.longitude !== ""
        ? Number(data.longitude)
        : null;
    let geoStatus = String(data.geo_status || "").trim();

    // Se veio endereço sem coordenada, aciona o Subagente Validador de Coordenadas
    if ((latitude === null || longitude === null || !isFinite(latitude) || !isFinite(longitude)) && endereco) {
      const geo = validateAndGeocodeAddress_(endereco);
      latitude = geo.latitude;
      longitude = geo.longitude;
      geoStatus = geo.geo_status;
    } else if (latitude !== null && longitude !== null && isFinite(latitude) && isFinite(longitude)) {
      // Validação Anti-Fora-de-Área para coordenadas enviadas diretamente
      if (isWithinNovaDescobertaBounds_(latitude, longitude)) {
        geoStatus = geoStatus || "VALIDADO_MAPA";
      } else if (endereco) {
        // Rejeita coordenada fora do polígono e tenta geocodificar pelo endereço
        const geo = validateAndGeocodeAddress_(endereco);
        latitude = geo.latitude;
        longitude = geo.longitude;
        geoStatus = geo.geo_status;
      } else {
        // Nunca salva coordenada fora do polígono de Nova Descoberta
        latitude = "";
        longitude = "";
        geoStatus = "REVISAO_MANUAL";
      }
    } else {
      throw new Error("Informe coordenadas válidas ou um endereço em Nova Descoberta.");
    }

    let fotoUrl = "";
    let fotoId = "";

    if (data.foto_base64 && String(data.foto_base64).trim() !== "") {
      const saved = savePhotoToDrive_(
        String(data.foto_base64),
        data.foto_nome || "rederisco_" + Date.now() + ".jpg"
      );
      fotoUrl = saved.url;
      fotoId = saved.id;
    }

    const sheet = getOrCreateSheet_();
    const id = Utilities.getUuid();

    sheet.appendRow([
      id,
      dataHora,
      categoria,
      alturaAgua,
      endereco,
      descricao,
      latitude === null ? "" : latitude,
      longitude === null ? "" : longitude,
      precisao,
      geoStatus,
      fotoUrl,
      fotoId,
      deviceId,
      deviceType
    ]);

    const alertaDisparado = checkAndSendVolumeAlert_(sheet);

    return jsonResponse_({
      status: "ok",
      id: id,
      latitude: latitude,
      longitude: longitude,
      geo_status: geoStatus,
      foto_url: fotoUrl,
      foto_id: fotoId,
      alerta_disparado: alertaDisparado
    });
  } catch (err) {
    return jsonResponse_({ status: "error", message: String(err) });
  }
}

// ============================================================================
// SUBAGENTE VALIDADOR DE COORDENADAS (NOVA DESCOBERTA - RECIFE/PE)
// ============================================================================

/**
 * Camada A: Normalizador de texto para endereços de Nova Descoberta.
 */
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

/**
 * Extrai o logradouro ou referência principal para a 2ª tentativa (fallback).
 */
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

  if (/c[oó]rrego\s+da\s+areia/i.test(base)) {
    return "Córrego da Areia, Nova Descoberta, Recife, PE, Brasil";
  }
  if (/c[oó]rrego\s+do\s+arcanjo/i.test(base)) {
    return "Córrego do Arcanjo, Nova Descoberta, Recife, PE, Brasil";
  }
  if (/monsenhor\s+teobaldo\s+rocha/i.test(base)) {
    return "Rua Monsenhor Teobaldo Rocha, Nova Descoberta, Recife, PE, Brasil";
  }
  if (/chagas\s+ferreira/i.test(base)) {
    return "Avenida Chagas Ferreira, Nova Descoberta, Recife, PE, Brasil";
  }
  if (/\bupa\b/i.test(base)) {
    return "UPA Nova Descoberta, Nova Descoberta, Recife, PE, Brasil";
  }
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

/**
 * Camada B: Verificação estrita do Bounding Box de Nova Descoberta.
 */
function isWithinNovaDescobertaBounds_(lat, lng) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!isFinite(latNum) || !isFinite(lngNum)) return false;

  return (
    latNum >= NOVA_DESCOBERTA_BOUNDS.minLat &&
    latNum <= NOVA_DESCOBERTA_BOUNDS.maxLat &&
    lngNum >= NOVA_DESCOBERTA_BOUNDS.minLng &&
    lngNum <= NOVA_DESCOBERTA_BOUNDS.maxLng
  );
}

/**
 * Executa geocodificação usando Maps.newGeocoder() com setBounds de Nova Descoberta.
 */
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

/**
 * Camada C: Validação Anti-Fora-de-Área (2 tentativas + REVISAO_MANUAL).
 * Nunca retorna coordenada fora do Bounding Box de Nova Descoberta.
 */
function validateAndGeocodeAddress_(rawAddress) {
  const normalized = normalizeNovaDescobertaAddress_(rawAddress);
  if (!normalized) {
    return {
      latitude: null,
      longitude: null,
      geo_status: "REVISAO_MANUAL",
      endereco_normalizado: ""
    };
  }

  // 1ª tentativa: endereço normalizado completo
  const firstHit = geocodeWithGoogleBounded_(normalized);
  if (firstHit) {
    return {
      latitude: firstHit.latitude,
      longitude: firstHit.longitude,
      geo_status: "VALIDADO_AUTO",
      endereco_normalizado: normalized
    };
  }

  // 2ª tentativa (fallback): logradouro/referência principal + Nova Descoberta, Recife, PE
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
      return {
        latitude: secondHit.latitude,
        longitude: secondHit.longitude,
        geo_status: "VALIDADO_FALLBACK",
        endereco_normalizado: normalized
      };
    }
  }

  // Nunca salva coordenada fora do polígono
  return {
    latitude: null,
    longitude: null,
    geo_status: "REVISAO_MANUAL",
    endereco_normalizado: normalized
  };
}

// ============================================================================
// ALERTA DE ALTO VOLUME DE INSERÇÕES (A CADA 5 PONTOS / 60 MIN)
// ============================================================================
function checkAndSendVolumeAlert_(sheet) {
  if (!ALERTA_EMAIL || ALERTA_EMAIL.includes("COLE_AQUI")) {
    return false;
  }

  try {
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

    const nowMs = Date.now();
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

    const atingiuMultiplo =
      totalRegistros > 0 && totalRegistros % LIMITE_PONTOS_ALERTA === 0;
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
      const mapsLink =
        lat !== "" && lng !== "" ? "https://www.google.com/maps?q=" + lat + "," + lng : "";

      return (
        (idx + 1) +
        ". [" + cat + "] " + (end ? end + " — " : "") + desc + "\n" +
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

    const assunto =
      "[RedeRisco] Alerta de alto volume de inserções (" + totalRegistros + " registros)";
    const corpo =
      "Olá,\n\n" +
      "O sistema RedeRisco detectou alto volume de inserções de ocorrências de risco.\n\n" +
      "Motivo do alerta: " + motivos.join(" e ") + ".\n" +
      "Total de registros na planilha: " + totalRegistros + "\n" +
      "Registros nos últimos " + JANELA_ALERTA_MINUTOS + " minutos: " + registrosUltimaHora + "\n\n" +
      "Últimos locais registrados:\n" +
      linhasLocais.join("\n\n") +
      "\n\n--\nAlerta automático RedeRisco (GEOTEC / PPGEO / UFPE)";

    MailApp.sendEmail({
      to: ALERTA_EMAIL,
      subject: assunto,
      body: corpo
    });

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
  if (!ss) {
    throw new Error("Vincule este Apps Script a uma planilha do Google Sheets.");
  }

  let sheet = ss.getSheetByName(CONFIRMATIONS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIRMATIONS_SHEET_NAME);
  }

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

function handleCommunityConfirmation_(data) {
  const pontoId = String(data.ponto_id || "").trim();
  const comunidade = String(data.comunidade || "").trim();
  const deviceId = String(data.device_id || "").trim();
  const deviceType = String(data.device_type || "").trim();
  const timestamp = data.timestamp || new Date().toISOString();

  if (!pontoId || !deviceId) {
    throw new Error("ponto_id e device_id são obrigatórios para confirmar.");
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
    sheet.appendRow([timestamp, comunidade, pontoId, deviceId, deviceType]);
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
// PLANILHA, DRIVE E RESPOSTA JSON
// ============================================================================
function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error("Vincule este Apps Script a uma planilha do Google Sheets.");
  }

  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
  }

  return sheet;
}

function savePhotoToDrive_(base64Data, fileName) {
  const folder = getOrCreateDriveFolder_();

  let contentType = "image/jpeg";
  let rawBase64 = base64Data;

  const match = base64Data.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    contentType = match[1];
    rawBase64 = match[2];
  }

  const bytes = Utilities.base64Decode(rawBase64);
  const blob = Utilities.newBlob(bytes, contentType, fileName);
  const file = folder.createFile(blob);

  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fileId = file.getId();
  const imageUrl = "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w1000";

  return {
    id: fileId,
    url: imageUrl
  };
}

function getOrCreateDriveFolder_() {
  if (DRIVE_FOLDER_ID && !DRIVE_FOLDER_ID.includes("COLE_AQUI")) {
    return DriveApp.getFolderById(DRIVE_FOLDER_ID);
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
