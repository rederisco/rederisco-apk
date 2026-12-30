// ============================================================================
// REDERISCO — GOOGLE APPS SCRIPT BACKEND | VERSÃO: v7.1.0 (30/12/2026)
// Novidades v7.1.0: Pop-up Inicial Configurável (boas-vindas padrão ou anúncio/evento),
// Formulário de Contato/Sugestão com filtro anti-spam (aba Contatos) e controle da aba PMRR.
// ============================================================================
const SCRIPT_VERSION = "7.1.0";

const SHEET_NAME = "Ocorrencias";
const CONFIRMATIONS_SHEET_NAME = "Confirmacoes";
const AUDIT_LOG_SHEET_NAME = "AuditLog";
const RESEARCHERS_SHEET_NAME = "Pesquisadores";
const COMMUNITIES_SHEET_NAME = "Comunidades";
const ATLAS_LAYERS_SHEET_NAME = "AtlasLayers";
const CONTACTS_SHEET_NAME = "Contatos";
const BACKUP_FOLDER_NAME = "RedeRisco_Backups";
const ATLAS_RASTER_FOLDER_NAME = "RedeRisco_Atlas_Rasters";

const CONTACTS_HEADERS = [
  "id",
  "timestamp",
  "nome",
  "telefone",
  "mensagem",
  "status",
  "device_id",
  "device_type",
  "spam_flag",
  "observacao_admin"
];

const ALLOWED_CONTACT_STATUSES = ["Novo", "Lido", "Respondido", "Arquivado"];

const ATLAS_LAYERS_HEADERS = [
  "id",
  "comunidade_id",
  "nome",
  "grupo",
  "cor",
  "opacidade",
  "kml_url",
  "geojson_inline",
  "descricao",
  "ativo",
  "criado_em",
  "layer_type",
  "raster_url",
  "bounds_json",
  "legend_json"
];

const COMMUNITIES_HEADERS = [
  "id",
  "nome",
  "nome_curto",
  "municipio",
  "rpa_bairro",
  "secao",
  "center_lat",
  "center_lng",
  "zoom",
  "min_lat",
  "max_lat",
  "min_lng",
  "max_lng",
  "kml_url",
  "metricas_pills",
  "resumo_texto",
  "ativo",
  "criado_em"
];

const RESEARCHERS_HEADERS = [
  "Login",
  "Senha_Hash",
  "Salt",
  "Nome",
  "Cargo",
  "Ativo",
  "Validade",
  "Criado_Em"
];
const MAX_BACKUPS_TO_KEEP = 30;
const DRIVE_FOLDER_ID = "COLE_AQUI_O_ID_DA_PASTA_DO_GOOGLE_DRIVE";
const DEFAULT_FOLDER_NAME = "RedeRisco_Fotos";
const ALERTA_EMAIL = "COLE_AQUI_SEU_EMAIL@EXEMPLO.COM";
const LIMITE_PONTOS_ALERTA = 5;
const JANELA_ALERTA_MINUTOS = 60;
const EMAIL_COOLDOWN_MS = 60 * 60 * 1000;
const MAX_PAYLOAD_CHARS = 8 * 1024 * 1024;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_RASTER_BYTES = 5 * 1024 * 1024;
const MAX_REQUESTS_PER_DEVICE_WINDOW = 10;
const MAX_GLOBAL_REQUESTS_WINDOW = 60;
const RATE_WINDOW_SECONDS = 600;
const MAX_ADMIN_AUTH_FAILURES = 5;
const ADMIN_LOCKOUT_SECONDS = 900;

const ALLOWED_LIFECYCLE_STATUSES = [
  "Registrado",
  "Confirmado",
  "Encaminhado",
  "Resolvido"
];

const AUDIT_LOG_HEADERS = [
  "Timestamp",
  "Acao",
  "Ponto_ID",
  "Valor_Anterior",
  "Valor_Novo",
  "Observacao"
];

const ALLOWED_CATEGORIES = [
  "Deslizamento",
  "Inundação",
  "Alagamento",
  "Problema/Risco",
  "Problemas/Riscos",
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

  const allBounds = getMergedCommunityBounds_();
  if (communityKey && allBounds[communityKey]) {
    const b = allBounds[communityKey];
    return latNum >= b.minLat && latNum <= b.maxLat && lngNum >= b.minLng && lngNum <= b.maxLng;
  }

  const keys = Object.keys(allBounds);
  for (let i = 0; i < keys.length; i++) {
    const b = allBounds[keys[i]];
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
    const comunidadesAtivas = listCommunitiesSafe_(true);
    const atlasLayersAtivas = listAtlasLayersSafe_(true);
    const appConfig = getPublicAppConfig_();

    if (values.length <= 1) {
      return jsonResponse_({
        status: "ok",
        version: SCRIPT_VERSION,
        config: appConfig,
        data: [],
        confirmacoes: confirmCounts,
        comunidades: comunidadesAtivas,
        atlas_layers: atlasLayersAtivas
      });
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

    return jsonResponse_({
      status: "ok",
      version: SCRIPT_VERSION,
      config: appConfig,
      data: points,
      confirmacoes: confirmCounts,
      comunidades: comunidadesAtivas,
      atlas_layers: atlasLayersAtivas
    });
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

    // Cadastro de novo pesquisador (EXIGE ADMIN_TOKEN para impedir cadastros não autorizados)
    if (data.action === "researcher_register") {
      verifyAdminTokenOrThrow_(data.admin_token);
      lock.waitLock(10000);
      return handleResearcherRegister_(data);
    }

    // Ações da Área do Pesquisador (aceita ADMIN_TOKEN ou login+senha da aba Pesquisadores)
    if (data.action === "researcher_auth" || data.action === "researcher_log") {
      const profile = verifyResearcherOrAdminToken_(data.token || data.admin_token, data.login || "");
      lock.waitLock(10000);
      if (data.action === "researcher_auth") {
        appendAuditLog_(
          "ACESSO_PESQUISADOR",
          profile.nome,
          profile.cargo,
          "Login na Área do Pesquisador",
          profile.login ? "Login: @" + profile.login : "Acesso via ADMIN_TOKEN"
        );
        SpreadsheetApp.flush();
        return jsonResponse_({
          status: "ok",
          authenticated: true,
          nome: profile.nome,
          cargo: profile.cargo,
          login: profile.login || "",
          is_admin: profile.is_admin
        });
      }
      if (data.action === "researcher_log") {
        appendAuditLog_(
          "PESQUISADOR_" + sanitizeSheetCell_(data.evento || "ACAO", 30).toUpperCase(),
          profile.nome,
          sanitizeSheetCell_(data.camada || "", 80),
          sanitizeSheetCell_(data.detalhe || "", 120),
          (profile.login ? "@" + profile.login + " • " : "") + profile.cargo
        );
        SpreadsheetApp.flush();
        return jsonResponse_({ status: "ok", logged: true });
      }
    }

    // Ações Administrativas Restritas (exigem ADMIN_TOKEN em Script Properties)
    if (
      data.action === "admin_auth" ||
      data.action === "admin_list" ||
      data.action === "admin_update_status" ||
      data.action === "admin_update_coords" ||
      data.action === "admin_bulk_import" ||
      data.action === "admin_run_backup" ||
      data.action === "admin_setup_backup_trigger" ||
      data.action === "admin_manage_researcher" ||
      data.action === "admin_save_community" ||
      data.action === "admin_toggle_community" ||
      data.action === "admin_create_point" ||
      data.action === "admin_save_atlas_layer" ||
      data.action === "admin_toggle_atlas_layer" ||
      data.action === "admin_delete_atlas_layer" ||
      data.action === "admin_set_config" ||
      data.action === "admin_update_contact_status"
    ) {
      verifyAdminTokenOrThrow_(data.admin_token);
      if (data.action === "admin_auth") {
        lock.waitLock(10000);
        appendAuditLog_("ACESSO_ADMIN", "Coordenação", "Dashboard Privado", "Autenticado", "Login via ADMIN_TOKEN");
        SpreadsheetApp.flush();
        return jsonResponse_({ status: "ok", authenticated: true, version: SCRIPT_VERSION });
      }
      lock.waitLock(15000);
      if (data.action === "admin_list") {
        return handleAdminList_();
      }
      if (data.action === "admin_update_status") {
        return handleAdminUpdateStatus_(data);
      }
      if (data.action === "admin_update_coords") {
        return handleAdminUpdateCoords_(data);
      }
      if (data.action === "admin_bulk_import") {
        return handleAdminBulkImport_(data);
      }
      if (data.action === "admin_run_backup") {
        return jsonResponse_(runAutomatedBackup_("MANUAL_ADMIN"));
      }
      if (data.action === "admin_setup_backup_trigger") {
        return jsonResponse_(setupDailyBackupTrigger_());
      }
      if (data.action === "admin_manage_researcher") {
        return handleAdminManageResearcher_(data);
      }
      if (data.action === "admin_save_community") {
        return handleAdminSaveCommunity_(data);
      }
      if (data.action === "admin_toggle_community") {
        return handleAdminToggleCommunity_(data);
      }
      if (data.action === "admin_create_point") {
        return handleAdminCreatePoint_(data);
      }
      if (data.action === "admin_save_atlas_layer") {
        return handleAdminSaveAtlasLayer_(data);
      }
      if (data.action === "admin_toggle_atlas_layer") {
        return handleAdminToggleAtlasLayer_(data);
      }
      if (data.action === "admin_delete_atlas_layer") {
        return handleAdminDeleteAtlasLayer_(data);
      }
      if (data.action === "admin_set_config") {
        return handleAdminSetConfig_(data);
      }
      if (data.action === "admin_update_contact_status") {
        return handleAdminUpdateContactStatus_(data);
      }
    }

    // Ação pública de Contato / Sugestão (com filtro multi-camada anti-spam)
    if (data.action === "contact_submit") {
      lock.waitLock(10000);
      return handleContactSubmit_(data, deviceId, deviceType);
    }

    // Ação de Validação Comunitária ("Eu confirmo")
    if (data.action === "confirmar") {
      enforceRateLimit_("confirmar", deviceId);
      lock.waitLock(10000);
      return handleCommunityConfirmation_(data, deviceId, deviceType);
    }

    // Bloqueio administrativo de novos envios públicos (global ou por comunidade)
    const appCfg = getPublicAppConfig_();
    if (!appCfg.public_submissions_enabled) {
      throw new Error("VALIDATION: A adição pública de pontos está temporariamente desativada pela coordenação.");
    }
    const targetCommKeyPre = normalizeCommunityKey_(data.comunidade_id || data.comunidade || "");
    if (
      appCfg.submissions_by_community &&
      targetCommKeyPre &&
      appCfg.submissions_by_community[targetCommKeyPre] === false
    ) {
      throw new Error("VALIDATION: A adição pública de pontos está desativada para esta comunidade.");
    }

    enforceRateLimit_("registrar", deviceId);
    lock.waitLock(10000);

    const rawCategoria = String(data.categoria || "").trim();
    if (!rawCategoria || ALLOWED_CATEGORIES.indexOf(rawCategoria) < 0) {
      throw new Error("VALIDATION: Selecione uma categoria válida da coleta padronizada.");
    }
    const categoria = rawCategoria;
    const comunidadeRaw = String(data.comunidade || "").trim();
    const comunidade = resolveAllowedCommunityName_(comunidadeRaw);
    const communityKey = normalizeCommunityKey_(data.comunidade_id || comunidade);

    const alturaAgua = sanitizeSheetCell_(data.altura_agua || "", 120);
    const endereco = sanitizeSheetCell_(data.endereco || "", 260);
    const descricao = sanitizeSheetCell_(data.descricao || "", 1000);
    if (descricao.length < 5) {
      throw new Error("VALIDATION: Informe uma descrição padronizada (mínimo 5 caracteres).");
    }
    if ((categoria === "Inundação" || categoria === "Alagamento") && !alturaAgua) {
      throw new Error("VALIDATION: Informe a altura máxima da água para ocorrências de Inundação/Alagamento.");
    }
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
  const comunidade = resolveAllowedCommunityName_(comunidadeRaw || "Comunidade");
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

// ============================================================================
// ENDPOINTS ADMINISTRATIVOS RESTRITOS (DASHBOARD PRIVADO)
// Configure a propriedade "ADMIN_TOKEN" em: Configurações do Projeto -> Propriedades do Script
// ============================================================================
function safeEqual_(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length === 0 || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function verifyAdminTokenOrThrow_(providedToken) {
  const expectedToken = getConfigProperty_("ADMIN_TOKEN", "");
  if (!expectedToken) {
    throw new Error("VALIDATION: ADMIN_TOKEN não configurado em Propriedades do Script no Apps Script.");
  }

  const cache = CacheService.getScriptCache();
  const failKey = "admin_auth_failures";
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_ADMIN_AUTH_FAILURES) {
    throw new Error("VALIDATION: Acesso administrativo temporariamente bloqueado por excesso de tentativas. Aguarde 15 minutos.");
  }

  if (!safeEqual_(String(providedToken || "").trim(), expectedToken)) {
    cache.put(failKey, String(fails + 1), ADMIN_LOCKOUT_SECONDS);
    throw new Error("VALIDATION: Credencial administrativa inválida.");
  }

  cache.remove(failKey);
}

function getOrCreateAuditLogSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Planilha não vinculada ao Apps Script.");

  let sheet = ss.getSheetByName(AUDIT_LOG_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(AUDIT_LOG_SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(AUDIT_LOG_HEADERS);
    sheet.getRange(1, 1, 1, AUDIT_LOG_HEADERS.length).setFontWeight("bold");
  }
  return sheet;
}

function appendAuditLog_(acao, pontoId, anterior, novo, obs) {
  try {
    const logSheet = getOrCreateAuditLogSheet_();
    logSheet.appendRow([
      new Date().toISOString(),
      sanitizeSheetCell_(acao, 60),
      sanitizeSheetCell_(pontoId, 80),
      sanitizeSheetCell_(anterior, 120),
      sanitizeSheetCell_(novo, 120),
      sanitizeSheetCell_(obs || "", 300)
    ]);
  } catch (err) {
    Logger.log("Falha ao gravar AuditLog: " + String(err));
  }
}

function handleAdminList_() {
  const sheet = getOrCreateSheet_();
  const values = sheet.getDataRange().getValues();
  const confirmCounts = getConfirmationCountsMap_();
  const points = [];

  if (values.length > 1) {
    const headers = values[0];
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.every((c) => c === "" || c === null)) continue;
      const item = {};
      for (let col = 0; col < headers.length; col++) {
        item[String(headers[col] || "")] = row[col];
      }
      if (!item.status_ciclo || String(item.status_ciclo).trim() === "") {
        item.status_ciclo = "Registrado";
      }
      const pid = String(item.id || "");
      item.confirmacoes = pid && confirmCounts[pid] ? confirmCounts[pid] : 0;
      points.push(item);
    }
  }

  const auditRows = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const auditSheet = ss && ss.getSheetByName(AUDIT_LOG_SHEET_NAME);
    if (auditSheet && auditSheet.getLastRow() > 1) {
      const aVals = auditSheet.getDataRange().getValues();
      const aHeaders = aVals[0];
      const recent = aVals.slice(Math.max(1, aVals.length - 50)).reverse();
      recent.forEach((r) => {
        const entry = {};
        for (let c = 0; c < aHeaders.length; c++) {
          entry[String(aHeaders[c] || "")] = r[c];
        }
        auditRows.push(entry);
      });
    }
  } catch (_) {}

  const lastBackupInfo = getLastBackupMetadata_();
  const researchersList = listResearchersSafe_();
  const communitiesList = listCommunitiesSafe_(false);
  const atlasLayersList = listAtlasLayersSafe_(false);
  const contactsList = listContactsSafe_();

  return jsonResponse_({
    status: "ok",
    version: SCRIPT_VERSION,
    config: getPublicAppConfig_(),
    data: points,
    confirmacoes: confirmCounts,
    audit_log: auditRows,
    backup_info: lastBackupInfo,
    pesquisadores: researchersList,
    comunidades: communitiesList,
    atlas_layers: atlasLayersList,
    contatos: contactsList
  });
}

function handleAdminUpdateStatus_(data) {
  const pontoId = String(data.ponto_id || "").trim();
  const novoStatus = String(data.status_ciclo || "").trim();
  const observacao = String(data.observacao || "").trim();

  if (!pontoId) {
    throw new Error("VALIDATION: Informe ponto_id.");
  }
  if (ALLOWED_LIFECYCLE_STATUSES.indexOf(novoStatus) < 0) {
    throw new Error("VALIDATION: Status inválido. Use: " + ALLOWED_LIFECYCLE_STATUSES.join(", "));
  }

  const sheet = getOrCreateSheet_();
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) {
    throw new Error("VALIDATION: Registro não encontrado na planilha.");
  }

  const headers = values[0];
  const idxId = headers.indexOf("id");
  let idxStatus = headers.indexOf("status_ciclo");
  if (idxStatus < 0) {
    idxStatus = headers.length;
    sheet.getRange(1, idxStatus + 1).setValue("status_ciclo").setFontWeight("bold");
  }

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === pontoId) {
      const anterior = String(values[i][idxStatus] || "Registrado").trim() || "Registrado";
      sheet.getRange(i + 1, idxStatus + 1).setValue(novoStatus);
      appendAuditLog_("STATUS_CICLO", pontoId, anterior, novoStatus, observacao);
      return jsonResponse_({
        status: "ok",
        ponto_id: pontoId,
        status_anterior: anterior,
        status_ciclo: novoStatus
      });
    }
  }

  throw new Error("VALIDATION: Ponto não encontrado na planilha.");
}

/**
 * Importação em lote (exclusiva do Admin) para popular a aba Ocorrencias
 * sem duplicar IDs já existentes.
 */
function handleAdminBulkImport_(data) {
  const incoming = Array.isArray(data.points) ? data.points : [];
  if (incoming.length === 0) {
    throw new Error("VALIDATION: Nenhum ponto enviado para importação.");
  }
  if (incoming.length > 500) {
    throw new Error("VALIDATION: Envie no máximo 500 pontos por lote.");
  }

  const sheet = getOrCreateSheet_();
  const existingValues = sheet.getDataRange().getValues();
  const existingIds = {};
  if (existingValues.length > 1) {
    const idxId = existingValues[0].indexOf("id");
    for (let i = 1; i < existingValues.length; i++) {
      const idVal = idxId >= 0 ? String(existingValues[i][idxId] || "").trim() : "";
      if (idVal) existingIds[idVal] = true;
    }
  }

  const rowsToInsert = [];
  let skipped = 0;

  for (let i = 0; i < incoming.length; i++) {
    const pt = incoming[i] || {};
    const id = sanitizeSheetCell_(pt.id || Utilities.getUuid(), 80);
    if (existingIds[id]) {
      skipped += 1;
      continue;
    }
    existingIds[id] = true;

    const lat = pt.latitude !== null && pt.latitude !== undefined && pt.latitude !== "" ? Number(pt.latitude) : "";
    const lng = pt.longitude !== null && pt.longitude !== undefined && pt.longitude !== "" ? Number(pt.longitude) : "";
    const statusRaw = String(pt.status_ciclo || "Registrado").trim();
    const statusCiclo = ALLOWED_LIFECYCLE_STATUSES.indexOf(statusRaw) >= 0 ? statusRaw : "Registrado";

    rowsToInsert.push([
      id,
      sanitizeSheetCell_(pt.data_hora || new Date().toISOString(), 60),
      sanitizeSheetCell_(pt.comunidade || "", 80),
      sanitizeSheetCell_(pt.categoria || "Outro", 100),
      sanitizeSheetCell_(pt.altura_agua || "", 120),
      sanitizeSheetCell_(pt.endereco || "", 260),
      sanitizeSheetCell_(pt.descricao || "", 1000),
      lat !== "" && isFinite(lat) ? lat : "",
      lng !== "" && isFinite(lng) ? lng : "",
      "",
      sanitizeSheetCell_(pt.geo_status || (lat !== "" && lng !== "" ? "VALIDADO_AUTO" : "REVISAO_MANUAL"), 40),
      statusCiclo,
      sanitizeSheetCell_(pt.foto_url || "", 500),
      "",
      "IMPORT_ADMIN",
      "Admin"
    ]);
  }

  if (rowsToInsert.length > 0) {
    const startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, rowsToInsert.length, HEADERS.length).setValues(rowsToInsert);
    appendAuditLog_("IMPORTACAO_LOTE", "BATCH", "0", String(rowsToInsert.length) + " pts", "Base inicial importada via Dashboard Admin");
  }

  return jsonResponse_({
    status: "ok",
    inserted: rowsToInsert.length,
    skipped: skipped,
    total_sheet: sheet.getLastRow() - 1
  });
}

// ============================================================================
// ROTINA AUTOMATIZADA DE BACKUP PRIVADO NO GOOGLE DRIVE (ROTAÇÃO DE 30 DIAS)
// ============================================================================
function getOrCreateBackupFolder_() {
  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  const created = DriveApp.createFolder(BACKUP_FOLDER_NAME);
  // Mantém a pasta estritamente privada (nunca pública)
  try {
    created.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  } catch (_) {}
  return created;
}

function getLastBackupMetadata_() {
  try {
    const props = PropertiesService.getScriptProperties();
    return {
      last_backup_at: props.getProperty("LAST_BACKUP_AT") || "",
      last_backup_file: props.getProperty("LAST_BACKUP_FILE") || "",
      daily_trigger_active: hasDailyBackupTrigger_()
    };
  } catch (_) {
    return { last_backup_at: "", last_backup_file: "", daily_trigger_active: false };
  }
}

function hasDailyBackupTrigger_() {
  try {
    const triggers = ScriptApp.getProjectTriggers();
    for (let i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === "scheduledDailyBackup") {
        return true;
      }
    }
  } catch (_) {}
  return false;
}

/**
 * Handler público para o Trigger agendado diariamente às 03h.
 */
function scheduledDailyBackup() {
  runAutomatedBackup_("AGENDADO_DIARIO");
}

function setupDailyBackupTrigger_() {
  const existing = ScriptApp.getProjectTriggers();
  for (let i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === "scheduledDailyBackup") {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger("scheduledDailyBackup")
    .timeBased()
    .everyDays(1)
    .atHour(3)
    .create();

  appendAuditLog_("BACKUP_AGENDADO", "SYSTEM", "", "Diário às 03h", "Rotação automática de " + MAX_BACKUPS_TO_KEEP + " snapshots");
  return {
    status: "ok",
    daily_trigger_active: true,
    message: "Backup automático diário ativado (03h, retenção de " + MAX_BACKUPS_TO_KEEP + " arquivos)."
  };
}

function runAutomatedBackup_(originLabel) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Planilha não vinculada ao Apps Script.");

  const dumpSheet = function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() === 0) return [];
    const vals = sh.getDataRange().getValues();
    const hdrs = vals[0];
    const out = [];
    for (let i = 1; i < vals.length; i++) {
      const obj = {};
      for (let c = 0; c < hdrs.length; c++) {
        obj[String(hdrs[c] || "col_" + c)] = vals[i][c];
      }
      out.push(obj);
    }
    return out;
  };

  const nowIso = new Date().toISOString();
  const snapshot = {
    generated_at: nowIso,
    origin: originLabel || "MANUAL",
    ocorrencias: dumpSheet(SHEET_NAME),
    confirmacoes: dumpSheet(CONFIRMATIONS_SHEET_NAME),
    audit_log: dumpSheet(AUDIT_LOG_SHEET_NAME)
  };

  const folder = getOrCreateBackupFolder_();
  const safeStamp = nowIso.replace(/[:.]/g, "-").slice(0, 19);
  const fileName = "rederisco-backup-" + safeStamp + ".json";
  const file = folder.createFile(fileName, JSON.stringify(snapshot, null, 2), MimeType.PLAIN_TEXT);

  // Rotação automática: mantém apenas os últimos MAX_BACKUPS_TO_KEEP arquivos
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getName().indexOf("rederisco-backup-") === 0) {
      files.push({ file: f, created: f.getDateCreated().getTime() });
    }
  }
  files.sort(function (a, b) { return b.created - a.created; });
  let pruned = 0;
  for (let i = MAX_BACKUPS_TO_KEEP; i < files.length; i++) {
    files[i].file.setTrashed(true);
    pruned += 1;
  }

  const props = PropertiesService.getScriptProperties();
  props.setProperty("LAST_BACKUP_AT", nowIso);
  props.setProperty("LAST_BACKUP_FILE", fileName);

  appendAuditLog_(
    "BACKUP_DRIVE",
    file.getId(),
    originLabel || "MANUAL",
    fileName,
    snapshot.ocorrencias.length + " ocorrências, " + snapshot.confirmacoes.length + " confirmações"
  );

  return {
    status: "ok",
    file_name: fileName,
    generated_at: nowIso,
    counts: {
      ocorrencias: snapshot.ocorrencias.length,
      confirmacoes: snapshot.confirmacoes.length
    },
    pruned_old_backups: pruned
  };
}

// ============================================================================
// PERFIS NOMINAIS, INSCRIÇÃO COM HASH SHA-256 E GESTÃO DE PESQUISADORES
// Aba "Pesquisadores": Login | Senha_Hash | Salt | Nome | Cargo | Ativo | Validade | Criado_Em
// ============================================================================
function sha256Hex_(input) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input || ""), Utilities.Charset.UTF_8);
  return bytes
    .map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return (v < 16 ? "0" : "") + v.toString(16);
    })
    .join("");
}

function getOrCreateResearchersSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  let sheet = ss.getSheetByName(RESEARCHERS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(RESEARCHERS_SHEET_NAME);
    sheet.appendRow(RESEARCHERS_HEADERS);
    sheet.getRange(1, 1, 1, RESEARCHERS_HEADERS.length).setFontWeight("bold");
  }
  return sheet;
}

function listResearchersSafe_() {
  const out = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss && ss.getSheetByName(RESEARCHERS_SHEET_NAME);
    if (!sheet || sheet.getLastRow() <= 1) return out;
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const idxLogin = headers.indexOf("Login");
    const idxNome = headers.indexOf("Nome");
    const idxCargo = headers.indexOf("Cargo");
    const idxAtivo = headers.indexOf("Ativo");
    const idxVal = headers.indexOf("Validade");
    const idxCriado = headers.indexOf("Criado_Em");

    for (let i = 1; i < values.length; i++) {
      const login = idxLogin >= 0 ? String(values[i][idxLogin] || "").trim() : "";
      if (!login) continue;
      out.push({
        login: login,
        nome: idxNome >= 0 ? String(values[i][idxNome] || "").trim() : "",
        cargo: idxCargo >= 0 ? String(values[i][idxCargo] || "").trim() : "",
        ativo: idxAtivo >= 0 ? String(values[i][idxAtivo] || "PENDENTE").trim() : "PENDENTE",
        validade: idxVal >= 0 && values[i][idxVal] ? String(values[i][idxVal]).slice(0, 10) : "",
        criado_em: idxCriado >= 0 ? String(values[i][idxCriado] || "") : ""
      });
    }
  } catch (err) {
    Logger.log("Erro listResearchersSafe_: " + String(err));
  }
  return out;
}

function handleResearcherRegister_(data) {
  const login = String(data.login || "").trim().toLowerCase();
  const senha = String(data.senha || "");
  const nome = sanitizeSheetCell_(data.nome || "", 80);
  const cargo = sanitizeSheetCell_(data.cargo || "Pesquisador GEOTEC", 80);
  const validade = sanitizeSheetCell_(data.validade || "", 20);

  if (!/^[a-z0-9._-]{3,30}$/.test(login)) {
    throw new Error("VALIDATION: O login deve ter de 3 a 30 caracteres (letras, números, ponto, traço ou _).");
  }
  if (senha.length < 6 || senha.length > 100) {
    throw new Error("VALIDATION: A senha deve ter pelo menos 6 caracteres.");
  }
  if (nome.length < 2) {
    throw new Error("VALIDATION: Informe o nome completo do pesquisador.");
  }

  const sheet = getOrCreateResearchersSheet_();
  const values = sheet.getDataRange().getValues();
  const idxLogin = values[0].indexOf("Login");
  for (let i = 1; i < values.length; i++) {
    const existing = idxLogin >= 0 ? String(values[i][idxLogin] || "").trim().toLowerCase() : "";
    if (existing === login) {
      throw new Error("VALIDATION: Este login já está cadastrado. Escolha outro login.");
    }
  }

  const salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
  const hash = sha256Hex_(salt + ":" + senha);
  const nowIso = new Date().toISOString();

  // Como foi validado com ADMIN_TOKEN, o cadastro já entra ATIVO ("SIM") com validade permanente
  sheet.appendRow([
    sanitizeSheetCell_(login, 30),
    hash,
    salt,
    nome,
    cargo,
    "SIM",
    "PERMANENTE",
    nowIso
  ]);

  appendAuditLog_("PESQUISADOR_CADASTRADO", nome, login, "SIM", cargo + " • Acesso permanente");

  return jsonResponse_({
    status: "ok",
    registered: true,
    login: login,
    nome: nome,
    cargo: cargo,
    message: "Pesquisador cadastrado e ativado com sucesso! Já pode entrar com login e senha."
  });
}

function handleAdminManageResearcher_(data) {
  const sub = String(data.subaction || "").trim();
  const login = String(data.login || "").trim().toLowerCase();
  const sheet = getOrCreateResearchersSheet_();

  if (sub === "create") {
    const senha = String(data.senha || "");
    const nome = sanitizeSheetCell_(data.nome || "", 80);
    const cargo = sanitizeSheetCell_(data.cargo || "Pesquisador GEOTEC", 80);
    const validade = sanitizeSheetCell_(data.validade || "", 20);
    if (!/^[a-z0-9._-]{3,30}$/.test(login) || senha.length < 6 || nome.length < 2) {
      throw new Error("VALIDATION: Preencha login (3+ chars), nome e senha (6+ chars).");
    }
    const vals = sheet.getDataRange().getValues();
    const idxLogin = vals[0].indexOf("Login");
    for (let i = 1; i < vals.length; i++) {
      if (String(vals[i][idxLogin] || "").trim().toLowerCase() === login) {
        throw new Error("VALIDATION: Login já existe.");
      }
    }
    const salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
    const hash = sha256Hex_(salt + ":" + senha);
    sheet.appendRow([login, hash, salt, nome, cargo, "SIM", validade, new Date().toISOString()]);
    appendAuditLog_("PESQUISADOR_CRIADO", nome, login, "SIM", validade || "Sem validade");
    return jsonResponse_({ status: "ok", pesquisadores: listResearchersSafe_() });
  }

  if (!login) throw new Error("VALIDATION: Informe o login do pesquisador.");

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idxLogin = headers.indexOf("Login");
  const idxAtivo = headers.indexOf("Ativo");
  const idxVal = headers.indexOf("Validade");
  const idxNome = headers.indexOf("Nome");

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxLogin] || "").trim().toLowerCase() === login) {
      const nome = idxNome >= 0 ? String(values[i][idxNome] || login) : login;
      const prev = idxAtivo >= 0 ? String(values[i][idxAtivo] || "") : "";

      if (sub === "approve") {
        sheet.getRange(i + 1, idxAtivo + 1).setValue("SIM");
        appendAuditLog_("PESQUISADOR_APROVADO", nome, prev, "SIM", "Login: " + login);
      } else if (sub === "disable") {
        sheet.getRange(i + 1, idxAtivo + 1).setValue("NAO");
        appendAuditLog_("PESQUISADOR_DESATIVADO", nome, prev, "NAO", "Login: " + login);
      } else if (sub === "validity") {
        const novaVal = sanitizeSheetCell_(data.validade || "", 20);
        sheet.getRange(i + 1, idxVal + 1).setValue(novaVal);
        appendAuditLog_("PESQUISADOR_VALIDADE", nome, String(values[i][idxVal] || ""), novaVal || "Sem limite", "Login: " + login);
      } else {
        throw new Error("VALIDATION: Subação inválida.");
      }
      return jsonResponse_({ status: "ok", pesquisadores: listResearchersSafe_() });
    }
  }

  throw new Error("VALIDATION: Pesquisador não encontrado.");
}

function verifyResearcherOrAdminToken_(rawSecret, rawLogin) {
  const provided = String(rawSecret || "").trim();
  const providedLogin = String(rawLogin || "").trim().toLowerCase();
  if (!provided) {
    throw new Error("VALIDATION: Informe sua senha ou ADMIN_TOKEN.");
  }

  const cache = CacheService.getScriptCache();
  const failKey = "researcher_auth_failures";
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_ADMIN_AUTH_FAILURES) {
    throw new Error("VALIDATION: Acesso temporariamente bloqueado por excesso de tentativas. Aguarde 15 minutos.");
  }

  // 1. Aceita o ADMIN_TOKEN configurado nas Propriedades do Script
  const adminToken = getConfigProperty_("ADMIN_TOKEN", "");
  if (adminToken && safeEqual_(provided, adminToken)) {
    cache.remove(failKey);
    const adminName = getConfigProperty_("ADMIN_NAME", "Coordenação");
    return { nome: adminName, cargo: "Coordenação GEOTEC", login: "admin", is_admin: true };
  }

  // 2. Valida na aba Pesquisadores (Login + Senha SHA-256 com Salt, Ativo = SIM e Validade)
  const sheet = getOrCreateResearchersSheet_();
  if (sheet && sheet.getLastRow() > 1) {
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    const idxLogin = headers.indexOf("Login");
    const idxHash = headers.indexOf("Senha_Hash");
    const idxSalt = headers.indexOf("Salt");
    const idxNome = headers.indexOf("Nome");
    const idxCargo = headers.indexOf("Cargo");
    const idxAtivo = headers.indexOf("Ativo");
    const idxValidade = headers.indexOf("Validade");

    const nowMs = Date.now();
    for (let i = 1; i < values.length; i++) {
      const rowLogin = idxLogin >= 0 ? String(values[i][idxLogin] || "").trim().toLowerCase() : "";
      if (!rowLogin) continue;
      if (providedLogin && rowLogin !== providedLogin) continue;

      const rowHash = idxHash >= 0 ? String(values[i][idxHash] || "").trim() : "";
      const rowSalt = idxSalt >= 0 ? String(values[i][idxSalt] || "").trim() : "";
      const computed = sha256Hex_(rowSalt + ":" + provided);

      if (!rowHash || !safeEqual_(computed, rowHash)) {
        if (providedLogin) break;
        continue;
      }

      const ativoStr = idxAtivo >= 0 ? String(values[i][idxAtivo] || "PENDENTE").trim().toUpperCase() : "PENDENTE";
      if (ativoStr === "PENDENTE") {
        throw new Error("VALIDATION: Sua inscrição ainda aguarda aprovação da coordenação no Dashboard Privado.");
      }
      if (ativoStr !== "SIM" && ativoStr !== "TRUE" && ativoStr !== "1") {
        throw new Error("VALIDATION: Este acesso de pesquisador está desativado.");
      }

      cache.remove(failKey);
      return {
        nome: idxNome >= 0 && values[i][idxNome] ? String(values[i][idxNome]).trim() : rowLogin,
        cargo: idxCargo >= 0 && values[i][idxCargo] ? String(values[i][idxCargo]).trim() : "Pesquisador GEOTEC",
        login: rowLogin,
        is_admin: false
      };
    }
  }

  cache.put(failKey, String(fails + 1), ADMIN_LOCKOUT_SECONDS);
  throw new Error("VALIDATION: Login ou senha inválidos.");
}

function handleAdminUpdateCoords_(data) {
  const pontoId = String(data.ponto_id || "").trim();
  const lat = Number(data.latitude);
  const lng = Number(data.longitude);
  const observacao = String(data.observacao || "").trim();

  if (!pontoId || !isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error("VALIDATION: Informe ponto_id, latitude e longitude válidos.");
  }

  const sheet = getOrCreateSheet_();
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) {
    throw new Error("VALIDATION: Registro não encontrado.");
  }

  const headers = values[0];
  const idxId = headers.indexOf("id");
  const idxLat = headers.indexOf("latitude");
  const idxLng = headers.indexOf("longitude");
  const idxGeo = headers.indexOf("geo_status");

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === pontoId) {
      const prevCoord = values[i][idxLat] + "," + values[i][idxLng];
      if (idxLat >= 0) sheet.getRange(i + 1, idxLat + 1).setValue(lat);
      if (idxLng >= 0) sheet.getRange(i + 1, idxLng + 1).setValue(lng);
      if (idxGeo >= 0) sheet.getRange(i + 1, idxGeo + 1).setValue("VALIDADO_ADMIN");
      appendAuditLog_("CURADORIA_GPS", pontoId, prevCoord, lat.toFixed(6) + "," + lng.toFixed(6), observacao);
      return jsonResponse_({
        status: "ok",
        ponto_id: pontoId,
        latitude: lat,
        longitude: lng,
        geo_status: "VALIDADO_ADMIN"
      });
    }
  }

  throw new Error("VALIDATION: Ponto não encontrado na planilha.");
}

// ============================================================================
// GESTÃO AUTOMATIZADA DE COMUNIDADES (ABA "Comunidades") + NOVO PONTO ADMIN
// ============================================================================
function getOrCreateCommunitiesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  let sheet = ss.getSheetByName(COMMUNITIES_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(COMMUNITIES_SHEET_NAME);
    sheet.appendRow(COMMUNITIES_HEADERS);
    sheet.getRange(1, 1, 1, COMMUNITIES_HEADERS.length).setFontWeight("bold");
  }
  return sheet;
}

function listCommunitiesSafe_(onlyActive) {
  const out = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss && ss.getSheetByName(COMMUNITIES_SHEET_NAME);
    if (!sheet || sheet.getLastRow() <= 1) return out;
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.every((c) => c === "" || c === null)) continue;
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        obj[String(headers[c] || "")] = row[c];
      }
      const ativo = String(obj.ativo || "SIM").trim().toUpperCase();
      if (onlyActive && ativo !== "SIM" && ativo !== "TRUE" && ativo !== "1") continue;
      if (!obj.id || !obj.nome) continue;
      out.push({
        id: String(obj.id).trim(),
        nome: String(obj.nome).trim(),
        nome_curto: String(obj.nome_curto || obj.nome).trim(),
        municipio: String(obj.municipio || "Recife").trim(),
        rpa_bairro: String(obj.rpa_bairro || "").trim(),
        secao: String(obj.secao || "rede").trim().toLowerCase(),
        center_lat: Number(obj.center_lat),
        center_lng: Number(obj.center_lng),
        zoom: Number(obj.zoom) || 15,
        min_lat: obj.min_lat !== "" ? Number(obj.min_lat) : null,
        max_lat: obj.max_lat !== "" ? Number(obj.max_lat) : null,
        min_lng: obj.min_lng !== "" ? Number(obj.min_lng) : null,
        max_lng: obj.max_lng !== "" ? Number(obj.max_lng) : null,
        kml_url: String(obj.kml_url || "").trim(),
        metricas_pills: String(obj.metricas_pills || "").trim(),
        resumo_texto: String(obj.resumo_texto || "").trim(),
        ativo: ativo,
        criado_em: String(obj.criado_em || "")
      });
    }
  } catch (err) {
    Logger.log("Erro listCommunitiesSafe_: " + String(err));
  }
  return out;
}

function getMergedCommunityBounds_() {
  const merged = {};
  Object.keys(COMMUNITY_BOUNDS).forEach(function (k) {
    merged[k] = COMMUNITY_BOUNDS[k];
  });
  const dyn = listCommunitiesSafe_(true);
  for (let i = 0; i < dyn.length; i++) {
    const c = dyn[i];
    if (isFinite(c.min_lat) && isFinite(c.max_lat) && isFinite(c.min_lng) && isFinite(c.max_lng)) {
      merged[c.id] = { minLat: c.min_lat, maxLat: c.max_lat, minLng: c.min_lng, maxLng: c.max_lng };
    } else if (isFinite(c.center_lat) && isFinite(c.center_lng)) {
      merged[c.id] = {
        minLat: c.center_lat - 0.025,
        maxLat: c.center_lat + 0.025,
        minLng: c.center_lng - 0.025,
        maxLng: c.center_lng + 0.025
      };
    }
  }
  return merged;
}

function resolveAllowedCommunityName_(rawName) {
  const s = String(rawName || "").trim();
  if (ALLOWED_COMMUNITIES.indexOf(s) >= 0) return s;
  const dyn = listCommunitiesSafe_(true);
  for (let i = 0; i < dyn.length; i++) {
    if (dyn[i].nome === s || dyn[i].id === s || dyn[i].nome_curto === s) {
      return dyn[i].nome;
    }
  }
  return s || "Nova Descoberta - Recife";
}

function slugifyCommunityId_(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function handleAdminSaveCommunity_(data) {
  const nomeCurto = sanitizeSheetCell_(data.nome_curto || data.nome || "", 80);
  const municipio = sanitizeSheetCell_(data.municipio || "", 60);
  const rpaBairro = sanitizeSheetCell_(data.rpa_bairro || "", 80);
  const secao = String(data.secao || "rede").trim().toLowerCase() === "atlas" ? "atlas" : "rede";
  const kmlUrl = sanitizeSheetCell_(data.kml_url || "", 500);
  const metricasPills = sanitizeSheetCell_(data.metricas_pills || "", 300);
  const resumoTexto = sanitizeSheetCell_(data.resumo_texto || "", 1200);

  if (nomeCurto.length < 2) {
    throw new Error("VALIDATION: Informe o nome da comunidade.");
  }
  if (municipio.length < 2) {
    throw new Error("VALIDATION: Informe o município (ex.: Recife, Jaboatão).");
  }
  if (kmlUrl && !/^https?:\/\//i.test(kmlUrl) && !/^data\//i.test(kmlUrl)) {
    throw new Error("VALIDATION: O link do KML/GeoJSON deve começar com https:// ou data/.");
  }

  const centerLat = Number(data.center_lat);
  const centerLng = Number(data.center_lng);
  if (!isFinite(centerLat) || !isFinite(centerLng) || centerLat < -90 || centerLat > 90 || centerLng < -180 || centerLng > 180) {
    throw new Error("VALIDATION: Informe coordenadas centrais (latitude e longitude) válidas.");
  }

  const zoom = Number(data.zoom) || 15;
  const minLat = data.min_lat !== "" && data.min_lat !== undefined && isFinite(Number(data.min_lat)) ? Number(data.min_lat) : Number((centerLat - 0.022).toFixed(5));
  const maxLat = data.max_lat !== "" && data.max_lat !== undefined && isFinite(Number(data.max_lat)) ? Number(data.max_lat) : Number((centerLat + 0.022).toFixed(5));
  const minLng = data.min_lng !== "" && data.min_lng !== undefined && isFinite(Number(data.min_lng)) ? Number(data.min_lng) : Number((centerLng - 0.022).toFixed(5));
  const maxLng = data.max_lng !== "" && data.max_lng !== undefined && isFinite(Number(data.max_lng)) ? Number(data.max_lng) : Number((centerLng + 0.022).toFixed(5));

  const id = sanitizeSheetCell_(data.id || slugifyCommunityId_(nomeCurto), 48);
  const nomeCompleto = sanitizeSheetCell_(data.nome || (nomeCurto + " - " + municipio), 120);

  const sheet = getOrCreateCommunitiesSheet_();
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idxId = headers.indexOf("id");
  const nowIso = new Date().toISOString();

  const rowValues = [
    id, nomeCompleto, nomeCurto, municipio, rpaBairro, secao,
    centerLat, centerLng, zoom, minLat, maxLat, minLng, maxLng,
    kmlUrl, metricasPills, resumoTexto, "SIM", nowIso
  ];

  let updated = false;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === id) {
      sheet.getRange(i + 1, 1, 1, COMMUNITIES_HEADERS.length).setValues([rowValues]);
      updated = true;
      break;
    }
  }
  if (!updated) {
    sheet.appendRow(rowValues);
  }

  appendAuditLog_(
    updated ? "COMUNIDADE_ATUALIZADA" : "COMUNIDADE_CADASTRADA",
    id,
    secao,
    nomeCompleto,
    (rpaBairro ? rpaBairro + " • " : "") + (kmlUrl || "Sem KML")
  );

  return jsonResponse_({
    status: "ok",
    id: id,
    updated: updated,
    comunidades: listCommunitiesSafe_(false)
  });
}

function handleAdminToggleCommunity_(data) {
  const id = String(data.id || "").trim();
  const ativo = String(data.ativo || "SIM").trim().toUpperCase() === "NAO" ? "NAO" : "SIM";
  if (!id) throw new Error("VALIDATION: Informe o ID da comunidade.");

  const sheet = getOrCreateCommunitiesSheet_();
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idxId = headers.indexOf("id");
  const idxAtivo = headers.indexOf("ativo");

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === id) {
      sheet.getRange(i + 1, idxAtivo + 1).setValue(ativo);
      appendAuditLog_("COMUNIDADE_STATUS", id, "", ativo, "Alterado via Dashboard Admin");
      return jsonResponse_({ status: "ok", comunidades: listCommunitiesSafe_(false) });
    }
  }
  throw new Error("VALIDATION: Comunidade não encontrada.");
}

function handleAdminCreatePoint_(data) {
  const comunidade = resolveAllowedCommunityName_(data.comunidade || "");
  const rawCategoria = String(data.categoria || "").trim();
  if (!rawCategoria || ALLOWED_CATEGORIES.indexOf(rawCategoria) < 0) {
    throw new Error("VALIDATION: Selecione uma categoria válida.");
  }
  const endereco = sanitizeSheetCell_(data.endereco || "", 260);
  const descricao = sanitizeSheetCell_(data.descricao || "", 1000);
  const alturaAgua = sanitizeSheetCell_(data.altura_agua || "", 120);
  const statusRaw = String(data.status_ciclo || "Registrado").trim();
  const statusCiclo = ALLOWED_LIFECYCLE_STATUSES.indexOf(statusRaw) >= 0 ? statusRaw : "Registrado";

  if (endereco.length < 3) {
    throw new Error("VALIDATION: Informe o endereço ou ponto de referência (obrigatório).");
  }
  if (descricao.length < 5) {
    throw new Error("VALIDATION: Informe a descrição padronizada da ocorrência (obrigatório).");
  }
  if ((rawCategoria === "Inundação" || rawCategoria === "Alagamento") && !alturaAgua) {
    throw new Error("VALIDATION: Informe a altura máxima da água para Inundação/Alagamento.");
  }

  const lat = Number(data.latitude);
  const lng = Number(data.longitude);
  const hasCoords = isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  const geoStatus = hasCoords ? "VALIDADO_ADMIN" : "REVISAO_MANUAL";

  const sheet = getOrCreateSheet_();
  const id = "adm-" + Utilities.getUuid().slice(0, 8);
  const nowIso = new Date().toISOString();

  sheet.appendRow([
    id,
    nowIso,
    sanitizeSheetCell_(comunidade, 80),
    sanitizeSheetCell_(rawCategoria, 80),
    alturaAgua,
    endereco,
    descricao,
    hasCoords ? lat : "",
    hasCoords ? lng : "",
    "",
    geoStatus,
    statusCiclo,
    "",
    "",
    "ADMIN_FORM",
    "Admin"
  ]);

  appendAuditLog_("PONTO_CRIADO_ADMIN", id, comunidade, rawCategoria, endereco);

  return jsonResponse_({
    status: "ok",
    id: id,
    geo_status: geoStatus,
    status_ciclo: statusCiclo
  });
}


// ============================================================================
// CAMADAS TEMÁTICAS DO ATLAS INTERATIVO (VETORIAL + RASTER CLASSIFICADO) — v6.2.0
// ============================================================================
function getOrCreateAtlasLayersSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  let sheet = ss.getSheetByName(ATLAS_LAYERS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ATLAS_LAYERS_SHEET_NAME);
    sheet.appendRow(ATLAS_LAYERS_HEADERS);
    sheet.getRange(1, 1, 1, ATLAS_LAYERS_HEADERS.length).setFontWeight("bold");
    return sheet;
  }
  // Garante compatibilidade retroativa caso a aba tenha sido criada na v6.1.0
  const lastCol = Math.max(1, sheet.getLastColumn());
  const existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || "").trim(); });
  for (let i = 0; i < ATLAS_LAYERS_HEADERS.length; i++) {
    if (existingHeaders.indexOf(ATLAS_LAYERS_HEADERS[i]) < 0) {
      const nextCol = sheet.getLastColumn() + 1;
      sheet.getRange(1, nextCol).setValue(ATLAS_LAYERS_HEADERS[i]).setFontWeight("bold");
      existingHeaders.push(ATLAS_LAYERS_HEADERS[i]);
    }
  }
  return sheet;
}

function getOrCreateAtlasRasterFolder_() {
  const folders = DriveApp.getFoldersByName(ATLAS_RASTER_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(ATLAS_RASTER_FOLDER_NAME);
}

function saveRasterOverlayToDrive_(base64Data) {
  const match = String(base64Data || "").match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) {
    throw new Error("VALIDATION: Imagem raster inválida. Use PNG, JPEG ou WebP.");
  }
  const contentType = match[1].toLowerCase();
  const ext = ALLOWED_MIME_EXT[contentType] || "png";
  const rawBase64 = match[2].replace(/\s+/g, "");
  if (rawBase64.length > Math.ceil(MAX_RASTER_BYTES * 1.38)) {
    throw new Error("VALIDATION: Raster classificado excede o limite de 5 MB.");
  }
  const bytes = Utilities.base64Decode(rawBase64);
  if (bytes.length > MAX_RASTER_BYTES) {
    throw new Error("VALIDATION: Raster classificado excede o limite de 5 MB.");
  }
  if (!verifyImageMagicBytes_(bytes, contentType)) {
    throw new Error("VALIDATION: Conteúdo binário da imagem raster incompatível.");
  }
  const folder = getOrCreateAtlasRasterFolder_();
  const safeName = "atlas_raster_" + Utilities.getUuid() + "." + ext;
  const blob = Utilities.newBlob(bytes, contentType, safeName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  return {
    id: fileId,
    url: "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w1600"
  };
}

function listAtlasLayersSafe_(onlyActive) {
  const out = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss && ss.getSheetByName(ATLAS_LAYERS_SHEET_NAME);
    if (!sheet || sheet.getLastRow() <= 1) return out;
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.every((c) => c === "" || c === null)) continue;
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        obj[String(headers[c] || "")] = row[c];
      }
      const ativo = String(obj.ativo || "SIM").trim().toUpperCase();
      if (onlyActive && ativo !== "SIM" && ativo !== "TRUE" && ativo !== "1") continue;
      if (!obj.id || !obj.nome) continue;
      out.push({
        id: String(obj.id).trim(),
        comunidade_id: String(obj.comunidade_id || "dois-carneiros").trim(),
        nome: String(obj.nome).trim(),
        grupo: String(obj.grupo || "Mapas Temáticos").trim(),
        cor: String(obj.cor || "#e67e22").trim(),
        opacidade: Number(obj.opacidade) || 0.75,
        kml_url: String(obj.kml_url || "").trim(),
        geojson_inline: String(obj.geojson_inline || ""),
        descricao: String(obj.descricao || "").trim(),
        ativo: ativo,
        criado_em: String(obj.criado_em || ""),
        layer_type: String(obj.layer_type || "vector").trim().toLowerCase(),
        raster_url: String(obj.raster_url || "").trim(),
        bounds_json: String(obj.bounds_json || ""),
        legend_json: String(obj.legend_json || "")
      });
    }
  } catch (err) {
    Logger.log("Erro listAtlasLayersSafe_: " + String(err));
  }
  return out;
}

function handleAdminSaveAtlasLayer_(data) {
  const comunidadeId = sanitizeSheetCell_(data.comunidade_id || "dois-carneiros", 60);
  const nome = sanitizeSheetCell_(data.nome || "", 100);
  const grupo = sanitizeSheetCell_(data.grupo || "Mapas Temáticos", 80);
  const corRaw = String(data.cor || "#e67e22").trim();
  const cor = /^#[0-9a-fA-F]{6}$/.test(corRaw) ? corRaw : "#e67e22";
  const opacidadeNum = Number(data.opacidade);
  const opacidade = isFinite(opacidadeNum) ? Math.min(1, Math.max(0.1, opacidadeNum)) : 0.75;
  const kmlUrl = sanitizeSheetCell_(data.kml_url || "", 500);
  const descricao = sanitizeSheetCell_(data.descricao || "", 500);
  const layerType = String(data.layer_type || "vector").trim().toLowerCase() === "raster" ? "raster" : "vector";
  let geojsonInline = String(data.geojson_inline || "").trim();
  let rasterUrl = sanitizeSheetCell_(data.raster_url || "", 500);
  const boundsJson = String(data.bounds_json || "").trim();
  const legendJson = String(data.legend_json || "").trim();

  if (nome.length < 2) {
    throw new Error("VALIDATION: Informe o nome da camada temática do Atlas.");
  }

  if (layerType === "raster") {
    if (!boundsJson) {
      throw new Error("VALIDATION: Informe a extensão geográfica (Bounding Box) do raster.");
    }
    try {
      const b = JSON.parse(boundsJson);
      if (!Array.isArray(b) || b.length !== 2) throw new Error("invalid");
    } catch (_) {
      throw new Error("VALIDATION: Bounding Box do raster inválido.");
    }
    if (data.raster_base64 && String(data.raster_base64).trim() !== "") {
      const saved = saveRasterOverlayToDrive_(String(data.raster_base64));
      rasterUrl = saved.url;
    }
    if (!rasterUrl) {
      throw new Error("VALIDATION: Envie um arquivo raster (.tif/.png/.jpg) ou informe um link HTTPS de imagem.");
    }
    if (!/^https?:\/\//i.test(rasterUrl) && !/^data\//i.test(rasterUrl)) {
      throw new Error("VALIDATION: A URL do raster deve começar com https:// ou data/.");
    }
    geojsonInline = "";
  } else {
    if (!kmlUrl && !geojsonInline) {
      throw new Error("VALIDATION: Informe um link KML/GeoJSON ou envie um arquivo (.kml / .geojson).");
    }
    if (kmlUrl && !/^https?:\/\//i.test(kmlUrl) && !/^data\//i.test(kmlUrl)) {
      throw new Error("VALIDATION: O link da camada deve começar com https:// ou data/.");
    }
    if (geojsonInline) {
      if (geojsonInline.length > 46000) {
        throw new Error("VALIDATION: Arquivo muito grande para armazenamento direto na célula (máx. ~45 KB). Hospede o arquivo e cole o link HTTPS.");
      }
      try {
        JSON.parse(geojsonInline);
      } catch (_) {
        throw new Error("VALIDATION: Conteúdo GeoJSON inválido.");
      }
    }
  }

  const sheet = getOrCreateAtlasLayersSheet_();
  const id = sanitizeSheetCell_(data.id || ("atlas-" + Utilities.getUuid().slice(0, 8)), 60);
  const nowIso = new Date().toISOString();

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) { return String(h || "").trim(); });
  const recordObj = {
    id: id,
    comunidade_id: comunidadeId,
    nome: nome,
    grupo: grupo,
    cor: cor,
    opacidade: opacidade,
    kml_url: kmlUrl,
    geojson_inline: geojsonInline,
    descricao: descricao,
    ativo: "SIM",
    criado_em: nowIso,
    layer_type: layerType,
    raster_url: rasterUrl,
    bounds_json: boundsJson,
    legend_json: legendJson.slice(0, 45000)
  };
  const rowValues = headers.map(function (h) {
    return recordObj[h] !== undefined ? recordObj[h] : "";
  });

  const idxId = headers.indexOf("id");
  let updated = false;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === id) {
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([rowValues]);
      updated = true;
      break;
    }
  }
  if (!updated) {
    sheet.appendRow(rowValues);
  }

  appendAuditLog_(
    updated ? "ATLAS_LAYER_ATUALIZADO" : "ATLAS_LAYER_CRIADO",
    id,
    comunidadeId,
    nome,
    (layerType === "raster" ? "RASTER • " : "VETOR • ") + grupo
  );

  return jsonResponse_({
    status: "ok",
    id: id,
    layer_type: layerType,
    raster_url: rasterUrl,
    atlas_layers: listAtlasLayersSafe_(false)
  });
}

function handleAdminToggleAtlasLayer_(data) {
  const id = String(data.id || "").trim();
  const ativo = String(data.ativo || "SIM").trim().toUpperCase() === "NAO" ? "NAO" : "SIM";
  if (!id) throw new Error("VALIDATION: Informe o ID da camada.");

  const sheet = getOrCreateAtlasLayersSheet_();
  const values = sheet.getDataRange().getValues();
  const idxId = values[0].indexOf("id");
  const idxAtivo = values[0].indexOf("ativo");

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === id) {
      sheet.getRange(i + 1, idxAtivo + 1).setValue(ativo);
      appendAuditLog_("ATLAS_LAYER_STATUS", id, "", ativo, "Alterado no Dashboard Admin");
      return jsonResponse_({ status: "ok", atlas_layers: listAtlasLayersSafe_(false) });
    }
  }
  throw new Error("VALIDATION: Camada do Atlas não encontrada.");
}

function handleAdminDeleteAtlasLayer_(data) {
  const id = String(data.id || "").trim();
  if (!id) throw new Error("VALIDATION: Informe o ID da camada.");

  const sheet = getOrCreateAtlasLayersSheet_();
  const values = sheet.getDataRange().getValues();
  const idxId = values[0].indexOf("id");

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === id) {
      sheet.deleteRow(i + 1);
      appendAuditLog_("ATLAS_LAYER_REMOVIDO", id, "", "REMOVIDO", "Excluído no Dashboard Admin");
      return jsonResponse_({ status: "ok", atlas_layers: listAtlasLayersSafe_(false) });
    }
  }
  throw new Error("VALIDATION: Camada do Atlas não encontrada.");
}


// ============================================================================
// CONFIGURAÇÕES GLOBAIS DO APP PÚBLICO (CONTROLES + POP-UP INICIAL) — v7.1.0
// ============================================================================
function getDefaultWelcomePopup_() {
  return {
    mode: "default", // "default" | "custom" | "off"
    badge: "",
    title: "Bem-vindo ao RedeRisco!",
    body: "Conectar para Prevenir. Ajude a mapear áreas de risco e fortalecer nossas comunidades.",
    image_url: "",
    cta_text: "Mapear!",
    cta_url: "",
    updated_at: ""
  };
}

function sanitizeSafeHttpsUrl_(rawUrl, maxLen) {
  const s = String(rawUrl || "").trim().slice(0, maxLen || 600);
  if (!s) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return "";
}

function normalizeWelcomePopupConfig_(raw) {
  const def = getDefaultWelcomePopup_();
  if (!raw || typeof raw !== "object") return def;
  const modeRaw = String(raw.mode || "default").trim().toLowerCase();
  const mode = ["default", "custom", "off"].indexOf(modeRaw) >= 0 ? modeRaw : "default";
  return {
    mode: mode,
    badge: sanitizeSheetCell_(raw.badge || "", 60),
    title: sanitizeSheetCell_(raw.title || def.title, 120),
    body: sanitizeSheetCell_(raw.body || def.body, 900),
    image_url: sanitizeSafeHttpsUrl_(raw.image_url || "", 600),
    cta_text: sanitizeSheetCell_(raw.cta_text || "Entendi", 40) || "Entendi",
    cta_url: sanitizeSafeHttpsUrl_(raw.cta_url || "", 600),
    updated_at: String(raw.updated_at || "")
  };
}

function getPublicAppConfig_() {
  const defaults = {
    public_submissions_enabled: true,
    submissions_by_community: {},
    tabs_enabled: {
      rede: true,
      atlas: true,
      pmrr: true,
      planos: true,
      hexaclima: true,
      confirmacoes: true
    },
    welcome_popup: getDefaultWelcomePopup_()
  };
  try {
    const props = PropertiesService.getScriptProperties();
    const rawJson = props.getProperty("APP_CONFIG_JSON");
    if (rawJson) {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === "object") {
        return {
          public_submissions_enabled: parsed.public_submissions_enabled !== false,
          submissions_by_community:
            parsed.submissions_by_community && typeof parsed.submissions_by_community === "object"
              ? parsed.submissions_by_community
              : {},
          tabs_enabled: Object.assign({}, defaults.tabs_enabled, parsed.tabs_enabled || {}),
          welcome_popup: normalizeWelcomePopupConfig_(parsed.welcome_popup)
        };
      }
    }
    const legacy = props.getProperty("PUBLIC_SUBMISSIONS_ENABLED");
    if (legacy !== null && legacy !== undefined) {
      defaults.public_submissions_enabled = String(legacy).trim().toLowerCase() !== "false";
    }
  } catch (_) {}
  return defaults;
}

function handleAdminSetConfig_(data) {
  const current = getPublicAppConfig_();
  const incoming = data.config && typeof data.config === "object" ? data.config : data;

  let nextPopup = current.welcome_popup || getDefaultWelcomePopup_();
  if (incoming.welcome_popup && typeof incoming.welcome_popup === "object") {
    const rawPop = Object.assign({}, nextPopup, incoming.welcome_popup);
    if (rawPop.image_base64 && String(rawPop.image_base64).trim() !== "") {
      const savedBanner = savePhotoToDrive_(String(rawPop.image_base64));
      rawPop.image_url = savedBanner.url;
    }
    rawPop.updated_at = new Date().toISOString();
    nextPopup = normalizeWelcomePopupConfig_(rawPop);
  }

  const next = {
    public_submissions_enabled:
      incoming.public_submissions_enabled !== undefined
        ? Boolean(incoming.public_submissions_enabled)
        : current.public_submissions_enabled,
    submissions_by_community: Object.assign(
      {},
      current.submissions_by_community || {},
      incoming.submissions_by_community && typeof incoming.submissions_by_community === "object"
        ? incoming.submissions_by_community
        : {}
    ),
    tabs_enabled: Object.assign(
      {},
      current.tabs_enabled || {},
      incoming.tabs_enabled && typeof incoming.tabs_enabled === "object" ? incoming.tabs_enabled : {}
    ),
    welcome_popup: nextPopup
  };

  const props = PropertiesService.getScriptProperties();
  props.setProperty("APP_CONFIG_JSON", JSON.stringify(next));
  props.setProperty("PUBLIC_SUBMISSIONS_ENABLED", next.public_submissions_enabled ? "true" : "false");

  const summary =
    "Geral=" +
    (next.public_submissions_enabled ? "ON" : "OFF") +
    " | Popup=" +
    nextPopup.mode +
    " | AbasOff=" +
    Object.keys(next.tabs_enabled)
      .filter(function (k) { return next.tabs_enabled[k] === false; })
      .join(",");

  appendAuditLog_("CONFIG_APP", "CONTROLES", "", next.public_submissions_enabled ? "ATIVADO" : "DESATIVADO", summary);
  SpreadsheetApp.flush();
  return jsonResponse_({
    status: "ok",
    config: next
  });
}

// ============================================================================
// CONTATO / SUGESTÕES COM FILTRO ANTI-SPAM (ABA "Contatos") — v7.1.0
// ============================================================================
function getOrCreateContactsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  let sheet = ss.getSheetByName(CONTACTS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONTACTS_SHEET_NAME);
    sheet.appendRow(CONTACTS_HEADERS);
    sheet.getRange(1, 1, 1, CONTACTS_HEADERS.length).setFontWeight("bold");
  }
  return sheet;
}

function listContactsSafe_() {
  const out = [];
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss && ss.getSheetByName(CONTACTS_SHEET_NAME);
    if (!sheet || sheet.getLastRow() <= 1) return out;
    const values = sheet.getDataRange().getValues();
    const headers = values[0];
    for (let i = values.length - 1; i >= 1; i--) {
      const row = values[i];
      if (!row || row.every(function (c) { return c === "" || c === null; })) continue;
      const item = {};
      for (let c = 0; c < headers.length; c++) {
        item[String(headers[c] || "")] = row[c];
      }
      if (!item.status) item.status = "Novo";
      out.push(item);
      if (out.length >= 200) break;
    }
  } catch (err) {
    Logger.log("Erro listContactsSafe_: " + String(err));
  }
  return out;
}

function evaluateContactAntiSpam_(data, cleanNome, phoneDigits, cleanMsg, deviceId) {
  // 1. Honeypot invisível (robôs preenchem automaticamente)
  if (String(data.website || data.hp_field || "").trim() !== "") {
    throw new Error("VALIDATION: Envio bloqueado pelo filtro anti-spam.");
  }

  // 2. Tempo mínimo de preenchimento humano (>= 2.5 segundos)
  const elapsedMs = Number(data.elapsed_ms);
  if (isFinite(elapsedMs) && elapsedMs > 0 && elapsedMs < 2500) {
    throw new Error("VALIDATION: Preenchimento rápido demais. Aguarde alguns segundos e tente novamente.");
  }

  // 3. Campos obrigatórios e formato válido
  const nameWords = cleanNome.split(/\s+/).filter(function (w) { return w.length >= 2; });
  if (cleanNome.length < 5 || nameWords.length < 2) {
    throw new Error("VALIDATION: Informe seu nome completo (nome e sobrenome).");
  }
  if (phoneDigits.length < 10 || phoneDigits.length > 13) {
    throw new Error("VALIDATION: Informe um número de telefone/WhatsApp válido com DDD (10 ou 11 dígitos).");
  }
  if (/^(\d)\1{7,}$/.test(phoneDigits)) {
    throw new Error("VALIDATION: Número de telefone inválido.");
  }
  if (cleanMsg.length < 10 || cleanMsg.length > 1500) {
    throw new Error("VALIDATION: Escreva sua dúvida ou sugestão com pelo menos 10 caracteres.");
  }

  // 4. Heurística de conteúdo (excesso de links, palavras de spam, caracteres repetidos)
  const urlMatches = cleanMsg.match(/(https?:\/\/|www\.|\.[a-z]{2,4}\/)/gi) || [];
  if (urlMatches.length >= 2) {
    throw new Error("VALIDATION: Por segurança anti-spam, não envie múltiplos links na mensagem.");
  }
  if (/(.)\1{7,}/i.test(cleanMsg)) {
    throw new Error("VALIDATION: Mensagem bloqueada por caracteres repetitivos.");
  }
  const spamRegex = /\b(casino|cassino|tigrinho|bet365|aposta[s]?\s+esportiva|viagra|cialis|bitcoin\s+gr[aá]tis|pix\s+premiado|ganhe\s+dinheiro\s+f[aá]cil|compre\s+seguidores|seo\s+service|forex\s+profit|cripto\s+dobrada)\b/i;
  if (spamRegex.test(cleanMsg) || spamRegex.test(cleanNome)) {
    throw new Error("VALIDATION: Mensagem retida pelo filtro anti-spam.");
  }

  // 5. Rate limit (máx. 3 envios por hora por aparelho ou telefone) + deduplicação
  const cache = CacheService.getScriptCache();
  const phoneKey = "cnt_rl_ph_" + phoneDigits.slice(-11);
  const phoneCount = Number(cache.get(phoneKey) || 0) + 1;
  if (phoneCount > 3) {
    throw new Error("VALIDATION: Limite de 3 mensagens por hora atingido. Aguarde antes de enviar outra.");
  }
  if (deviceId) {
    const devKey = "cnt_rl_dv_" + deviceId.slice(0, 20);
    const devCount = Number(cache.get(devKey) || 0) + 1;
    if (devCount > 3) {
      throw new Error("VALIDATION: Muitas mensagens enviadas recentemente deste aparelho. Aguarde 1 hora.");
    }
    cache.put(devKey, String(devCount), 3600);
  }

  const dedupKey = "cnt_dup_" + sha256Hex_(phoneDigits + "|" + cleanMsg.toLowerCase()).slice(0, 24);
  if (cache.get(dedupKey)) {
    throw new Error("VALIDATION: Esta mensagem já foi enviada há pouco. Nossa equipe já recebeu.");
  }
  cache.put(phoneKey, String(phoneCount), 3600);
  cache.put(dedupKey, "1", 3600);

  return urlMatches.length === 1 ? "REVISAR_LINK" : "LIMPO";
}

function handleContactSubmit_(data, deviceId, deviceType) {
  const cleanNome = sanitizeSheetCell_(data.nome || "", 100);
  const rawPhone = sanitizeSheetCell_(data.telefone || "", 32);
  const phoneDigits = rawPhone.replace(/\D/g, "");
  const cleanMsg = sanitizeSheetCell_(data.mensagem || "", 1500);

  const spamFlag = evaluateContactAntiSpam_(data, cleanNome, phoneDigits, cleanMsg, deviceId);

  const sheet = getOrCreateContactsSheet_();
  const id = "cnt-" + Utilities.getUuid().slice(0, 8);
  const nowIso = new Date().toISOString();

  sheet.appendRow([
    id,
    nowIso,
    cleanNome,
    rawPhone,
    cleanMsg,
    "Novo",
    sanitizeSheetCell_(deviceId, 32),
    sanitizeSheetCell_(deviceType, 32),
    spamFlag,
    ""
  ]);
  SpreadsheetApp.flush();

  return jsonResponse_({
    status: "ok",
    id: id,
    message: "Mensagem enviada com sucesso! A equipe RedeRisco retornará em breve."
  });
}

function handleAdminUpdateContactStatus_(data) {
  const id = String(data.id || "").trim();
  const novoStatus = String(data.status || "").trim();
  const obs = sanitizeSheetCell_(data.observacao_admin || "", 300);

  if (!id) throw new Error("VALIDATION: Informe o ID da mensagem.");
  if (ALLOWED_CONTACT_STATUSES.indexOf(novoStatus) < 0) {
    throw new Error("VALIDATION: Status inválido. Use: " + ALLOWED_CONTACT_STATUSES.join(", "));
  }

  const sheet = getOrCreateContactsSheet_();
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idxId = headers.indexOf("id");
  const idxStatus = headers.indexOf("status");
  const idxObs = headers.indexOf("observacao_admin");

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idxId] || "").trim() === id) {
      const prev = String(values[i][idxStatus] || "Novo");
      if (idxStatus >= 0) sheet.getRange(i + 1, idxStatus + 1).setValue(novoStatus);
      if (idxObs >= 0 && obs) sheet.getRange(i + 1, idxObs + 1).setValue(obs);
      appendAuditLog_("CONTATO_STATUS", id, prev, novoStatus, obs || "Atualizado via Dashboard");
      SpreadsheetApp.flush();
      return jsonResponse_({ status: "ok", id: id, novo_status: novoStatus, contatos: listContactsSafe_() });
    }
  }
  throw new Error("VALIDATION: Mensagem de contato não encontrada.");
}
