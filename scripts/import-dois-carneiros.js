/**
 * Script Node para importar a planilha de Dois Carneiros - Jaboatão:
 *   dados/dois-carneiros.xlsx (aba "Respostas ao formulário 1")
 * Passa os registros pelo subagente validador (www/geoValidator.js) usando Nominatim
 * com bounded=1, cache em memória para consultas repetidas, intervalo >= 1s entre
 * chamadas HTTP e rejeição estrita fora do Bounding Box, salvando em
 * www/data/dois-carneiros.json.
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const GeoValidator = require("../www/geoValidator.js");
const FormatRules = require("../www/formatRules.js");

const XLSX_PATH = path.resolve(__dirname, "..", "dados", "dois-carneiros.xlsx");
const TARGET_SHEET_NAME = "Respostas ao formulário 1";
const OUTPUT_PATH = path.resolve(__dirname, "..", "www", "data", "dois-carneiros.json");
const REQUEST_INTERVAL_MS = 1080;

// ============================================================================
// LEITOR XLSX PURO EM NODE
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
  if (eocdOffset === -1) throw new Error("Arquivo XLSX inválido.");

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

    if (method === 0) entries[name] = rawData;
    else if (method === 8) entries[name] = zlib.inflateRawSync(rawData);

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
  if (!sheetXml) throw new Error("Aba não encontrada: " + sheetName);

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

function cleanTipoLabel(rawTipo) {
  const t = String(rawTipo || "").trim();
  if (/problema\/risco/i.test(t)) return "Problema/Risco";
  if (/potencialidade/i.test(t)) return "Potencialidade/Força";
  if (/demanda/i.test(t)) return "Demanda/Necessidade";
  if (t.toUpperCase() === "TP") return "Local da Oficina";
  return t || "Outro";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log("Lendo planilha:", XLSX_PATH);
  const rows = readXlsxSheetRows(XLSX_PATH, TARGET_SHEET_NAME);
  if (rows.length <= 1) throw new Error("Planilha sem registros.");

  const dataRows = rows.slice(1);
  console.log(`Total de registros encontrados na aba "${TARGET_SHEET_NAME}": ${dataRows.length}\n`);

  const queryCache = new Map();
  const addressResultCache = new Map();
  let lastRequestTs = 0;
  let httpCalls = 0;

  async function rateLimitHook() {
    const now = Date.now();
    const elapsed = now - lastRequestTs;
    if (lastRequestTs > 0 && elapsed < REQUEST_INTERVAL_MS) {
      await sleep(REQUEST_INTERVAL_MS - elapsed);
    }
    lastRequestTs = Date.now();
    httpCalls += 1;
  }

  const outputPoints = [];
  let countAuto = 0;
  let countFallback = 0;
  let countManual = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const rawDate = row[0] || "";
    let enderecoOriginal = String(row[2] || "").trim();
    const tipoRaw = String(row[3] || "").trim();
    let apontamento = String(row[4] || "").trim();
    const descricaoExtra = String(row[5] || "").trim();

    // Corrige caso em que o respondente inverteu endereço e apontamento (ex: "Iluminação publica" / "Rua da paz...")
    if (/^ilumina[cç][aã]o\s+p[uú]blica$/i.test(enderecoOriginal) && /\brua\b/i.test(apontamento)) {
      const tmp = enderecoOriginal;
      enderecoOriginal = apontamento;
      apontamento = tmp;
    }

    const normKey = GeoValidator.normalizeAddress(enderecoOriginal, "dois-carneiros").toLowerCase();
    let geo;
    if (addressResultCache.has(normKey)) {
      geo = Object.assign({}, addressResultCache.get(normKey), { endereco_original: enderecoOriginal });
    } else {
      geo = await GeoValidator.geocodeAddress(enderecoOriginal, {
        community: "dois-carneiros",
        userAgent: "RedeRisco-GEOTEC-UFPE/1.0 (https://instagram.com/enplageo)",
        queryCache: queryCache,
        beforeNetworkRequest: rateLimitHook
      });
      addressResultCache.set(normKey, geo);
      const cStr = geo.latitude !== null ? `${geo.latitude.toFixed(5)}, ${geo.longitude.toFixed(5)}` : "REVISAO_MANUAL";
      console.log(`[unique ${addressResultCache.size} | row ${i + 1}/${dataRows.length} | http ${httpCalls}] ${geo.geo_status.padEnd(17)} | ${enderecoOriginal} -> ${cStr}`);
    }

    if (geo.geo_status === "VALIDADO_AUTO") countAuto++;
    else if (geo.geo_status === "VALIDADO_FALLBACK") countFallback++;
    else countManual++;

    const tipoLimpo = cleanTipoLabel(tipoRaw);

    const record = {
      id: "dc-" + String(i + 1).padStart(3, "0"),
      data_hora: /^\d+(\.\d+)?$/.test(String(rawDate)) ? excelSerialToIso(rawDate) : String(rawDate),
      comunidade: "Dois Carneiros - Jaboatão",
      categoria: tipoLimpo,
      tipo_apontamento: tipoLimpo,
      apontamento: apontamento,
      endereco: enderecoOriginal,
      endereco_normalizado: geo.endereco_normalizado,
      descricao: descricaoExtra,
      latitude: geo.latitude,
      longitude: geo.longitude,
      geo_status: geo.geo_status,
      geo_query_usada: geo.geo_query_usada,
      geo_display_name: geo.geo_display_name,
      geo_motivo: geo.geo_motivo
    };

    const defaultRule = FormatRules.resolveRule(record, "dois-carneiros", "tipo_apontamento");
    record.format_rule_id = defaultRule.id;

    outputPoints.push(record);
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const payload = {
    meta: {
      fonte: "dois-carneiros.xlsx",
      aba: TARGET_SHEET_NAME,
      comunidade: "Dois Carneiros - Jaboatão",
      gerado_em: new Date().toISOString(),
      bounds: GeoValidator.DOIS_CARNEIROS_BOUNDS,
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

  console.log("====================================================================");
  console.log("RESUMO DA VALIDAÇÃO GEOGRÁFICA (DOIS CARNEIROS - JABOATÃO/PE)");
  console.log("====================================================================");
  console.log(`Total de registros processados : ${outputPoints.length}`);
  console.log(`Validados dentro da cerca      : ${countAuto + countFallback} (${countAuto} diretos + ${countFallback} via fallback)`);
  console.log(`Marcados como REVISAO_MANUAL   : ${countManual}`);

  const manuais = outputPoints.filter((p) => p.geo_status === "REVISAO_MANUAL");
  if (manuais.length > 0) {
    console.log("\nRegistros que ficaram como REVISAO_MANUAL:");
    manuais.forEach((p) => {
      console.log(`  - [${p.id}] "${p.endereco}"`);
    });
  }
  console.log("\nArquivo salvo em:", OUTPUT_PATH);
}

main().catch((err) => {
  console.error("Erro na importação de Dois Carneiros:", err);
  process.exit(1);
});
