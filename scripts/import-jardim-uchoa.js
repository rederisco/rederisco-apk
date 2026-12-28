/**
 * Script Node para importar a planilha de Jardim Uchôa:
 *   dados/RedeRisco Jardim Uchôa ATTL (respostas).xlsx (aba "Respostas ao formulário 1")
 * Passa os 47 registros pelo subagente validador (www/geoValidator.js) usando Nominatim
 * com bounded=1, intervalo >= 1s entre requisições HTTP e rejeição estrita fora do Bounding Box
 * de Jardim Uchôa / Areias / Caçote / Coqueiral (Recife/PE), salvando em www/data/jardim-uchoa.json.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const GeoValidator = require("../www/geoValidator.js");
const FormatRules = require("../www/formatRules.js");

const XLSX_PATH = path.resolve(
  __dirname,
  "..",
  "dados",
  "RedeRisco Jardim Uchôa ATTL (respostas).xlsx"
);
const TARGET_SHEET_NAME = "Respostas ao formulário 1";
const OUTPUT_PATH = path.resolve(__dirname, "..", "www", "data", "jardim-uchoa.json");
const REQUEST_INTERVAL_MS = 1100;

// ============================================================================
// LEITOR XLSX PURO EM NODE (ZIP + XML, SEM DEPENDÊNCIAS EXTERNAS)
// ============================================================================
function readZipEntries(fileBuffer) {
  const entries = {};
  let eocdOffset = -1;

  for (let i = fileBuffer.length - 22; i >= Math.max(0, fileBuffer.length - 65558); i--) {
    if (fileBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Arquivo XLSX inválido (EOCD não encontrado).");
  }

  const centralDirOffset = fileBuffer.readUInt32LE(eocdOffset + 16);
  const totalEntries = fileBuffer.readUInt16LE(eocdOffset + 10);

  let ptr = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (fileBuffer.readUInt32LE(ptr) !== 0x02014b50) break;

    const method = fileBuffer.readUInt16LE(ptr + 10);
    const compressedSize = fileBuffer.readUInt32LE(ptr + 20);
    const nameLen = fileBuffer.readUInt16LE(ptr + 28);
    const extraLen = fileBuffer.readUInt16LE(ptr + 30);
    const commentLen = fileBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = fileBuffer.readUInt32LE(ptr + 42);
    const name = fileBuffer.toString("utf8", ptr + 46, ptr + 46 + nameLen);

    const localNameLen = fileBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = fileBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawData = fileBuffer.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries[name] = rawData;
    } else if (method === 8) {
      entries[name] = zlib.inflateRawSync(rawData);
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function parseSharedStrings(xmlText) {
  const strings = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = siRegex.exec(xmlText)) !== null) {
    const inner = match[1];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let combined = "";
    let tMatch;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function excelSerialToIso(serial) {
  const num = Number(serial);
  if (!Number.isFinite(num)) return String(serial || "");
  const ms = Math.round((num - 25569) * 86400 * 1000);
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? String(serial) : d.toISOString();
}

function resolveSheetPath(entries, targetSheetName) {
  const wbXml = entries["xl/workbook.xml"]?.toString("utf8") || "";
  const relsXml = entries["xl/_rels/workbook.xml.rels"]?.toString("utf8") || "";

  const relMap = {};
  const relRegex = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g;
  let rMatch;
  while ((rMatch = relRegex.exec(relsXml)) !== null) {
    relMap[rMatch[1]] = rMatch[2];
  }

  const sheetRegex = /<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g;
  let sMatch;
  while ((sMatch = sheetRegex.exec(wbXml)) !== null) {
    const name = decodeXmlEntities(sMatch[1]);
    const rId = sMatch[2];
    if (name === targetSheetName && relMap[rId]) {
      const target = relMap[rId].replace(/^\/+/, "");
      return target.startsWith("xl/") ? target : "xl/" + target;
    }
  }

  return "xl/worksheets/sheet1.xml";
}

function readXlsxSheetRows(xlsxPath, sheetName) {
  const buffer = fs.readFileSync(xlsxPath);
  const entries = readZipEntries(buffer);
  const sharedStrings = entries["xl/sharedStrings.xml"]
    ? parseSharedStrings(entries["xl/sharedStrings.xml"].toString("utf8"))
    : [];

  const sheetPath = resolveSheetPath(entries, sheetName);
  const sheetXml = entries[sheetPath]?.toString("utf8");
  if (!sheetXml) {
    throw new Error("Aba não encontrada no XLSX: " + sheetName);
  }

  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowContent = rowMatch[1];
    const rowCells = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cMatch;

    while ((cMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cMatch[1];
      const inner = cMatch[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : rowCells.length;
      const cellType = typeMatch ? typeMatch[1] : "";

      let value = "";
      if (cellType === "s") {
        const vMatch = inner.match(/<v>([^<]*)<\/v>/);
        const sIdx = vMatch ? Number(vMatch[1]) : -1;
        value = sIdx >= 0 && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
      } else if (cellType === "inlineStr") {
        const tMatch = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
        value = tMatch ? decodeXmlEntities(tMatch[1]) : "";
      } else {
        const vMatch = inner.match(/<v>([^<]*)<\/v>/);
        value = vMatch ? decodeXmlEntities(vMatch[1]) : "";
      }

      rowCells[colIdx] = value;
    }

    if (rowCells.some((c) => String(c || "").trim() !== "")) {
      rows.push(rowCells);
    }
  }

  return rows;
}

/**
 * Converte links do Google Drive (open?id=ID ou /file/d/ID/) para thumbnail w600.
 */
function convertDrivePhotoLinks(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return { foto_url: "", foto_original_url: "" };

  const idMatch =
    url.match(/[?&]id=([a-zA-Z0-9_-]+)/) || url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);

  if (idMatch && idMatch[1]) {
    const fileId = idMatch[1];
    return {
      foto_url: `https://drive.google.com/thumbnail?id=${fileId}&sz=w600`,
      foto_original_url: `https://drive.google.com/file/d/${fileId}/view`
    };
  }

  return { foto_url: url, foto_original_url: url };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================================
// PIPELINE PRINCIPAL DE IMPORTAÇÃO + VALIDAÇÃO GEOGRÁFICA (JARDIM UCHÔA)
// ============================================================================
async function main() {
  console.log("Lendo planilha:", XLSX_PATH);
  const rows = readXlsxSheetRows(XLSX_PATH, TARGET_SHEET_NAME);
  if (rows.length <= 1) {
    throw new Error("Planilha sem registros.");
  }

  const dataRows = rows.slice(1);
  console.log(`Total de registros encontrados na aba "${TARGET_SHEET_NAME}": ${dataRows.length}\n`);

  const queryCache = new Map();
  let lastRequestTs = 0;

  async function rateLimitHook() {
    const now = Date.now();
    const elapsed = now - lastRequestTs;
    if (lastRequestTs > 0 && elapsed < REQUEST_INTERVAL_MS) {
      await sleep(REQUEST_INTERVAL_MS - elapsed);
    }
    lastRequestTs = Date.now();
  }

  const outputPoints = [];
  let countAuto = 0;
  let countFallback = 0;
  let countManual = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const rawDate = row[0] || "";
    const enderecoOriginal = String(row[1] || "").trim();
    const tipoObservacao = String(row[2] || "").trim();
    const problemaPrincipal = String(row[3] || "").trim();
    const grauRisco = String(row[4] || "").trim();
    const tempoRetorno = String(row[5] || "").trim();
    const espacoPositivo = String(row[6] || "").trim();
    const comoAjuda = String(row[7] || "").trim();
    const medidaProtecao = String(row[8] || "").trim();
    const demandaUrgente = String(row[9] || "").trim();
    const descricaoMemoria = String(row[10] || "").trim();
    const fotoRaw = String(row[11] || "").trim();
    const maisInformacoes = String(row[12] || "").trim();

    const geo = await GeoValidator.geocodeAddress(enderecoOriginal, {
      community: "jardim-uchoa",
      userAgent: "RedeRisco-GEOTEC-UFPE/1.0 (https://instagram.com/enplageo)",
      queryCache: queryCache,
      beforeNetworkRequest: rateLimitHook
    });

    if (geo.geo_status === "VALIDADO_AUTO") countAuto++;
    else if (geo.geo_status === "VALIDADO_FALLBACK") countFallback++;
    else countManual++;

    const fotoLinks = convertDrivePhotoLinks(fotoRaw);

    const record = {
      id: "ju-" + String(i + 1).padStart(2, "0"),
      data_hora: /^\d+(\.\d+)?$/.test(String(rawDate)) ? excelSerialToIso(rawDate) : String(rawDate),
      comunidade: "Jardim Uchôa - Recife",
      categoria: tipoObservacao || "Outro",
      tipo_observacao: tipoObservacao,
      endereco: enderecoOriginal,
      endereco_normalizado: geo.endereco_normalizado,
      problema_principal: problemaPrincipal,
      grau_risco: grauRisco,
      tempo_retorno: tempoRetorno,
      espaco_positivo: espacoPositivo,
      como_ajuda: comoAjuda,
      medida_protecao: medidaProtecao,
      demanda_urgente: demandaUrgente,
      descricao: descricaoMemoria,
      mais_informacoes: maisInformacoes,
      foto_url: fotoLinks.foto_url,
      foto_original_url: fotoLinks.foto_original_url,
      latitude: geo.latitude,
      longitude: geo.longitude,
      geo_status: geo.geo_status,
      geo_query_usada: geo.geo_query_usada,
      geo_display_name: geo.geo_display_name,
      geo_motivo: geo.geo_motivo
    };

    const defaultRule = FormatRules.resolveRule(record, "jardim-uchoa", "tipo_observacao");
    record.format_rule_id = defaultRule.id;

    outputPoints.push(record);

    const coordsStr =
      geo.latitude !== null && geo.longitude !== null
        ? `${geo.latitude.toFixed(6)}, ${geo.longitude.toFixed(6)}`
        : "SEM COORDENADA (FORA/NAO ENCONTRADO)";

    console.log(
      `[${String(i + 1).padStart(2, "0")}/${dataRows.length}] ${geo.geo_status.padEnd(17)} | ${enderecoOriginal} -> ${coordsStr}`
    );
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const payload = {
    meta: {
      fonte: "RedeRisco Jardim Uchôa ATTL (respostas).xlsx",
      aba: TARGET_SHEET_NAME,
      comunidade: "Jardim Uchôa - Recife",
      gerado_em: new Date().toISOString(),
      bounds: GeoValidator.JARDIM_UCHOA_BOUNDS,
      resumo: {
        total: outputPoints.length,
        validados_total: countAuto + countFallback,
        validado_auto: countAuto,
        validado_fallback: countFallback,
        revisao_manual: countManual
      }
    },
    data: outputPoints
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload, null, 2), "utf8");

  console.log("\n================================================================");
  console.log("RESUMO DA VALIDAÇÃO GEOGRÁFICA (JARDIM UCHÔA / AREIAS - RECIFE)");
  console.log("================================================================");
  console.log(`Total de registros processados : ${outputPoints.length}`);
  console.log(`Validados dentro da cerca      : ${countAuto + countFallback} (${countAuto} diretos + ${countFallback} via fallback)`);
  console.log(`Marcados como REVISAO_MANUAL   : ${countManual}`);

  const manuais = outputPoints.filter((p) => p.geo_status === "REVISAO_MANUAL");
  if (manuais.length > 0) {
    console.log("\nRegistros que ficaram como REVISAO_MANUAL:");
    manuais.forEach((p) => {
      console.log(`  - [${p.id}] "${p.endereco}" (normalizado: "${p.endereco_normalizado}")`);
    });
  } else {
    console.log("\nNenhum registro ficou em REVISAO_MANUAL!");
  }
  console.log("\nArquivo salvo em:", OUTPUT_PATH);
}

main().catch((err) => {
  console.error("Erro na importação de Jardim Uchôa:", err);
  process.exit(1);
});
