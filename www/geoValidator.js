/**
 * RedeRisco - Subagente Validador de Coordenadas Multi-Comunidade (Recife/PE)
 *
 * Comunidades suportadas com cerca geográfica (Bounding Box) estrita:
 *   - Nova Descoberta (Recife/PE)
 *   - Jardim Uchôa / Areias / Caçote / Coqueiral (Recife/PE)
 *
 * Implementa 3 camadas obrigatórias:
 *   a) Normalizador de texto para abreviações e erros comuns de cada comunidade
 *   b) Cerca Geográfica (Bounding Box estrito + viewbox/bounded=1 no Nominatim)
 *   c) Validação Anti-Fora-de-Área com fallback pelo logradouro principal e
 *      marcação "REVISAO_MANUAL" (nunca retorna coordenadas fora do polígono)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GeoValidator = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  const NOVA_DESCOBERTA_BOUNDS = {
    minLat: -8.020,
    maxLat: -7.980,
    minLng: -34.945,
    maxLng: -34.905
  };

  const NOVA_DESCOBERTA_CENTER = {
    lat: -8.000,
    lng: -34.925,
    zoom: 15
  };

  // Bounding Box de Jardim Uchôa / Areias / Caçote / Coqueiral (Recife/PE)
  const JARDIM_UCHOA_BOUNDS = {
    minLat: -8.105,
    maxLat: -8.070,
    minLng: -34.955,
    maxLng: -34.920
  };

  const JARDIM_UCHOA_CENTER = {
    lat: -8.088,
    lng: -34.938,
    zoom: 15
  };

  // Bounding Box de Dois Carneiros / Vila Dois Carneiros / Alto Dois Carneiros / Jardim Monte Verde (Jaboatão dos Guararapes/PE)
  const DOIS_CARNEIROS_BOUNDS = {
    minLat: -8.148,
    maxLat: -8.088,
    minLng: -34.995,
    maxLng: -34.930
  };

  const DOIS_CARNEIROS_CENTER = {
    lat: -8.114,
    lng: -34.958,
    zoom: 14
  };

  const COMMUNITIES = {
    "nova-descoberta": {
      id: "nova-descoberta",
      name: "Nova Descoberta - Recife",
      bounds: NOVA_DESCOBERTA_BOUNDS,
      center: NOVA_DESCOBERTA_CENTER,
      defaultSuffix: ", Nova Descoberta, Recife, PE, Brasil"
    },
    "jardim-uchoa": {
      id: "jardim-uchoa",
      name: "Jardim Uchôa - Recife",
      bounds: JARDIM_UCHOA_BOUNDS,
      center: JARDIM_UCHOA_CENTER,
      defaultSuffix: ", Areias, Recife, PE, Brasil"
    },
    "dois-carneiros": {
      id: "dois-carneiros",
      name: "Dois Carneiros - Jaboatão",
      bounds: DOIS_CARNEIROS_BOUNDS,
      center: DOIS_CARNEIROS_CENTER,
      defaultSuffix: ", Dois Carneiros, Jaboatão dos Guararapes, PE, Brasil"
    }
  };

  const NOMINATIM_ENDPOINT = "https://nominatim.openstreetmap.org/search";

  function getCommunityMeta(communityId) {
    return COMMUNITIES[communityId] || COMMUNITIES["nova-descoberta"];
  }

  /**
   * Camada A: Normalizador de texto específico por comunidade.
   */
  function normalizeAddress(rawAddress, communityId) {
    const commId = communityId || "nova-descoberta";
    let text = String(rawAddress || "").trim();
    if (!text) return "";

    text = text.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ");

    if (commId === "jardim-uchoa") {
      return normalizeJardimUchoaAddress(text);
    }
    if (commId === "dois-carneiros") {
      return normalizeDoisCarneirosAddress(text);
    }
    return normalizeNovaDescobertaAddress(text);
  }

  function normalizeNovaDescobertaAddress(text) {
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

    text = cleanupPunctuation(text);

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

  function normalizeJardimUchoaAddress(text) {
    const replacements = [
      [/\bateiad\b/gi, "Areias"],
      [/\bareiad\b/gi, "Areias"],
      [/\bpire\b/gi, "Pires"],
      [/\brua\s+jo[aã]o\s+paulo\s+segundo\b/gi, "Rua João Paulo II"],
      [/\bjo[aã]o\s+paulo\s+segundo\b/gi, "Rua João Paulo II"],
      [/\b(?<!Rua\s)jo[aã]o\s+paulo\s+ii\b/gi, "Rua João Paulo II"],
      [/\bdoutor\b/gi, "Dr."],
      [/\bdr\s+/gi, "Dr. "],
      [/\bsebastiao\b/gi, "Sebastião"],
      [/\bteotonio\b/gi, "Teotônio"],
      [/\balcantara\b/gi, "Alcântara"],
      [/\binocencio\b/gi, "Inocêncio"],
      [/\bjose\b/gi, "José"],
      [/\buchoa\b/gi, "Uchôa"],
      [/\bcavalcante\b/gi, "Cavalcanti"],
      [/\blu[ií][sz]\s+barbalho\b/gi, "Luís Barbalho"],
      [/\bbairro\s+areias\b/gi, "Areias"],
      [/\bn[°º]\s*/gi, "n "],
      [/\bav\.?\s+/gi, "Avenida "],
      [/\br\.\s*/gi, "Rua "]
    ];

    replacements.forEach(function (pair) {
      text = text.replace(pair[0], pair[1]);
    });

    // Corrige "Rua Rua" eventual
    text = text.replace(/\bRua\s+Rua\b/gi, "Rua");

    // Prefixos de logradouros sem "Rua" no início
    if (/^Artur\s+Neves\b/i.test(text)) {
      text = "Rua Dr. " + text;
    } else if (/^Lu[ií][sz]\s+Barbalho\b/i.test(text)) {
      text = "Rua Dr. " + text;
    } else if (/^Rua\s+aurora$/i.test(text.trim())) {
      text = "Rua Dona Ana Aurora";
    }

    text = cleanupPunctuation(text);

    // Garante sufixo ", Areias, Recife, PE, Brasil" quando não houver cidade/UF
    const lower = text.toLowerCase();
    const hasRecife = lower.includes("recife");
    const hasBairro =
      lower.includes("areias") ||
      lower.includes("coqueiral") ||
      lower.includes("caçote") ||
      lower.includes("cacote");

    if (!hasRecife) {
      if (hasBairro) {
        text += ", Recife, PE, Brasil";
      } else {
        text += ", Areias, Recife, PE, Brasil";
      }
    } else if (!lower.includes("brasil")) {
      if (!/\bpe\b/i.test(text) && !lower.includes("pernambuco")) {
        text += ", PE, Brasil";
      } else {
        text += ", Brasil";
      }
    }

    return text;
  }

  function normalizeDoisCarneirosAddress(text) {
    const replacements = [
      [/\barararipe\b/gi, "Araripe"],
      [/\bchapada\s+de\s+araripe\b/gi, "Chapada do Araripe"],
      [/\bcarneirods\b/gi, "Carneiros"],
      [/\bdoa\s+guararapes\b/gi, "dos Guararapes"],
      [/\bguarapes\b/gi, "Guararapes"],
      [/\bjabot[aã]o\b/gi, "Jaboatão"],
      [/\bjaboatao\b/gi, "Jaboatão"],
      [/\bmunic[ií]pio\s+do\s+jaboat[aã]o\b/gi, "Jaboatão dos Guararapes"],
      [/\btrw\b/gi, "Travessa"],
      [/\btravessaz\b/gi, "Travessa"],
      [/\batravessar\b/gi, "Travessa"],
      [/\bsera\s+da\s+mantiqueiraa\b/gi, "Serra da Mantiqueira"],
      [/\bdecess[eé]is\b/gi, "Dezesseis"],
      [/\bv[ií]a\s+l[aá]ctea\b/gi, "Via Láctea"],
      [/\bvit[oó]ria\s+r[eé]gea\b/gi, "Vitória Régia"],
      [/\bpal\s+brasil\b/gi, "Pau-Brasil"],
      [/\bdom\s+h[eê]lder\s+c[aâ]mera\b/gi, "Dom Hélder Câmara"],
      [/\bbelem\s+de\s+juda\b/gi, "Belém de Judá"],
      [/\bbel[eé]m\s+jud[aá]\b/gi, "Belém de Judá"],
      [/\balto\s+santo\s+isabel\b/gi, "Alto Santa Isabel"],
      [/\bpica\s+pau\b/gi, "Pica-Pau"],
      [/\bmangerona\b/gi, "Manjerona"],
      [/\bgandu\b/gi, "Guandu"],
      [/\baltos\s+dois\s+carneiros\b/gi, "Alto Dois Carneiros"],
      [/\bn[°º]\s*/gi, "n "],
      [/\bs\/n\b/gi, ""],
      [/\bav\.?\s*,?\s*/gi, "Avenida "],
      [/\br\.\s*/gi, "Rua "]
    ];

    replacements.forEach(function (pair) {
      text = text.replace(pair[0], pair[1]);
    });

    text = text
      .replace(/\bRua\s+Rua\b/gi, "Rua")
      .replace(/\bAvenida\s+Avenida\b/gi, "Avenida")
      .replace(/\b(3|2|1)[ªa]?\s+travessa\b/gi, "$1ª Travessa")
      .replace(/\bPrimeira\s+Travessa\b/gi, "1ª Travessa")
      .replace(/\bSegunda\s+Travessa\b/gi, "2ª Travessa")
      .replace(/\bTerceira\s+Travessa\b/gi, "3ª Travessa")
      .replace(/\bQuinta\s+Travessa\b/gi, "5ª Travessa");

    // Se começar com "Belém de Judá" sem "Avenida", prefixa "Avenida"
    if (/^Bel[eé]m\s+de\s+Jud[aá]\b/i.test(text)) {
      text = "Avenida " + text;
    }

    text = cleanupPunctuation(text);

    const lower = text.toLowerCase();
    const hasCity = lower.includes("jaboatão") || lower.includes("jaboatao") || lower.includes("recife");
    const hasBairro =
      lower.includes("dois carneiros") ||
      lower.includes("monte verde") ||
      lower.includes("cohab") ||
      lower.includes("sucupira") ||
      lower.includes("zumbi do pacheco") ||
      lower.includes("santana");

    if (!hasCity) {
      if (hasBairro) {
        text += ", Jaboatão dos Guararapes, PE, Brasil";
      } else {
        text += ", Dois Carneiros, Jaboatão dos Guararapes, PE, Brasil";
      }
    } else if (!lower.includes("brasil")) {
      if (!/\bpe\b/i.test(text) && !lower.includes("pernambuco")) {
        text += ", PE, Brasil";
      } else {
        text += ", Brasil";
      }
    }

    return text;
  }

  function cleanupPunctuation(text) {
    return text
      .replace(/\./g, function (m, offset, str) {
        // Mantém o ponto de "Dr."
        const prev = str.slice(Math.max(0, offset - 2), offset);
        return /dr/i.test(prev) ? "." : ", ";
      })
      .replace(/\s*,\s*/g, ", ")
      .replace(/\s*-\s*/g, ", ")
      .replace(/(,\s*){2,}/g, ", ")
      .replace(/\s+/g, " ")
      .replace(/^[,\s]+|[,\s]+$/g, "")
      .trim();
  }

  /**
   * Extrai logradouro/referência principal para buscas de fallback dentro da cerca.
   */
  function extractFallbackCandidates(normalized, communityId) {
    const commId = communityId || "nova-descoberta";
    if (commId === "jardim-uchoa") {
      return extractJardimUchoaFallbacks(normalized);
    }
    if (commId === "dois-carneiros") {
      return extractDoisCarneirosFallbacks(normalized);
    }
    return extractNovaDescobertaFallbacks(normalized);
  }

  function extractNovaDescobertaFallbacks(normalized) {
    let base = String(normalized || "")
      .replace(/,?\s*brasil\b/gi, "")
      .replace(/,?\s*\bpe\b/gi, "")
      .replace(/,?\s*recife\b/gi, "")
      .replace(/\bpartes?\s+baixas?\b/gi, "")
      .replace(/\bpartes?\s+altas?\b/gi, "")
      .replace(/\b\d{5}-?\d{3}\b/g, "")
      .replace(/\s+/g, " ")
      .replace(/^,\s*|,\s*$/g, "")
      .trim();

    let primary = "";
    if (/c[oó]rrego\s+da\s+areia/i.test(base)) {
      primary = "Córrego da Areia, Nova Descoberta, Recife, PE, Brasil";
    } else if (/c[oó]rrego\s+do\s+arcanjo/i.test(base)) {
      primary = "Córrego do Arcanjo, Nova Descoberta, Recife, PE, Brasil";
    } else if (/monsenhor\s+teobaldo\s+rocha/i.test(base)) {
      primary = "Rua Monsenhor Teobaldo Rocha, Nova Descoberta, Recife, PE, Brasil";
    } else if (/chagas\s+ferreira/i.test(base)) {
      primary = "Avenida Chagas Ferreira, Nova Descoberta, Recife, PE, Brasil";
    } else if (/\bupa\b/i.test(base)) {
      primary = "UPA Nova Descoberta, Nova Descoberta, Recife, PE, Brasil";
    } else if (/feira\s+de\s+nova\s+descoberta/i.test(base) || /rua\s+nova\s+descoberta/i.test(base)) {
      primary = "Rua Nova Descoberta, Nova Descoberta, Recife, PE, Brasil";
    } else {
      let cleaned = base
        .replace(/,?\s*nova\s+descoberta\b/gi, "")
        .replace(/\bn\s*\d+\b/gi, "")
        .replace(/\b\d+\b/gi, "")
        .replace(/^[,\s-]+|[,\s-]+$/g, "")
        .trim();
      if (!cleaned) cleaned = "Rua Nova Descoberta";
      primary = cleaned + ", Nova Descoberta, Recife, PE, Brasil";
    }

    const candidates = [primary];
    const streetOnlyRecife = primary
      .replace(/,?\s*Nova Descoberta\b/gi, "")
      .replace(/,\s*,/g, ",")
      .replace(/\s+/g, " ")
      .trim();
    if (streetOnlyRecife && !/^recife\b/i.test(streetOnlyRecife)) {
      candidates.push(streetOnlyRecife);
    }

    return dedupeQueries(candidates, normalized);
  }

  function extractJardimUchoaFallbacks(normalized) {
    let base = String(normalized || "")
      .replace(/,?\s*brasil\b/gi, "")
      .replace(/,?\s*pernambuco\b/gi, "")
      .replace(/,?\s*\bpe\b/gi, "")
      .replace(/,?\s*recife\b/gi, "")
      .trim();

    const bairroMatch = base.match(/\b(Areias|Coqueiral|Caçote)\b/i);
    const bairro = bairroMatch ? bairroMatch[1] : "Areias";

    // Remove "Jardim Uchôa", números de casa, "Escola municipal..." e o bairro para isolar o logradouro
    let street = base
      .replace(/,?\s*escola\s+municipal\s+jardim\s+uch[oô]a/gi, "")
      .replace(/,?\s*jardim\s+uch[oô]a\b/gi, "")
      .replace(/,?\s*\b(Areias|Coqueiral|Caçote)\b/gi, "")
      .replace(/\bn\s*\d+[a-z]?\b/gi, "")
      .replace(/\b\d+[a-z]?\b/gi, "")
      .replace(/\s*,\s*/g, ", ")
      .replace(/(,\s*){2,}/g, ", ")
      .replace(/^[,\s-]+|[,\s-]+$/g, "")
      .trim();

    const candidates = [];

    if (!street) {
      // Registro genérico de bairro ("Jardim Uchôa, Areias")
      candidates.push("Jardim Uchôa, Areias, Recife, PE, Brasil");
      candidates.push("Jardim Uchôa, Recife, PE, Brasil");
      candidates.push("Areias, Recife, PE, Brasil");
      return dedupeQueries(candidates, normalized);
    }

    // 1. Logradouro limpo + bairro oficial + Recife
    candidates.push(street + ", " + bairro + ", Recife, PE, Brasil");

    // 2. Variações sem "Dr." / "Doutor" (o OSM às vezes usa "Rua Doutor ..." ou sem título)
    if (/\bDr\.\s*/i.test(street)) {
      const withDoutor = street.replace(/\bDr\.\s*/gi, "Doutor ");
      const withoutTitle = street.replace(/\bDr\.\s*/gi, "");
      candidates.push(withDoutor + ", " + bairro + ", Recife, PE, Brasil");
      candidates.push(withoutTitle + ", " + bairro + ", Recife, PE, Brasil");
      candidates.push(withDoutor + ", Recife, PE, Brasil");
      candidates.push(withoutTitle + ", Recife, PE, Brasil");
    }

    // 3. Logradouro limpo + Recife (estritamente dentro do Bounding Box!)
    candidates.push(street + ", Recife, PE, Brasil");

    // 4. Casos especiais de grafia no OSM em Jardim Uchôa / Areias
    if (/lu[ií][sz]\s+barbalho/i.test(street)) {
      candidates.push("Rua Doutor Luís Barbalho Uchôa Cavalcanti, Areias, Recife, PE, Brasil");
      candidates.push("Rua Doutor Luís Barbalho Uchôa Cavalcanti, Recife, PE, Brasil");
      candidates.push("Rua Luís Barbalho Uchôa Cavalcanti, Recife, PE, Brasil");
    }
    if (/inoc[eê]ncio\s+filho/i.test(street)) {
      candidates.push("Rua Doutor Inocêncio Filho, Recife, PE, Brasil");
      candidates.push("Rua Inocêncio Filho, Recife, PE, Brasil");
    }
    if (/artur\s+neves/i.test(street)) {
      candidates.push("Rua Doutor Artur Neves, Recife, PE, Brasil");
      candidates.push("Rua Doutor Arthur Neves, Recife, PE, Brasil");
      candidates.push("Rua Arthur Neves, Recife, PE, Brasil");
    }
    if (/firmino\s+pires/i.test(street)) {
      candidates.push("Rua José Firmino Pires, Recife, PE, Brasil");
      candidates.push("Rua Firmino Pires, Recife, PE, Brasil");
    }
    if (/canal\s+das\s+laranjeiras/i.test(street)) {
      candidates.push("Canal das Laranjeiras, Recife, PE, Brasil");
      candidates.push("Rua Rio Oiapoque, Areias, Recife, PE, Brasil");
    }

    return dedupeQueries(candidates, normalized);
  }

  function extractDoisCarneirosFallbacks(normalized) {
    let base = String(normalized || "")
      .replace(/,?\s*brasil\b/gi, "")
      .replace(/,?\s*pernambuco\b/gi, "")
      .replace(/,?\s*\bpe\b/gi, "")
      .replace(/,?\s*jaboat[aã]o(\s+dos\s+guararapes)?\b/gi, "")
      .replace(/,?\s*recife\b/gi, "")
      .replace(/\b\d{5}-?\d{3}\b/g, "")
      .replace(/\bfunda[cç][aã]o\s+bradesco\b/gi, "")
      .replace(/\bem\s+frente\s+ao\s+col[eé]gio\b/gi, "")
      .trim();

    let street = base
      .replace(/,?\s*(vila\s+|alto\s+)?dois\s+carneiros\b/gi, "")
      .replace(/,?\s*jardim\s+monte\s+verde\b/gi, "")
      .replace(/,?\s*cohab\b/gi, "")
      .replace(/,?\s*sucupira\b/gi, "")
      .replace(/,?\s*zumbi\s+do\s+pacheco\b/gi, "")
      .replace(/,?\s*santana\b/gi, "")
      .replace(/\bn\s*\d+[a-z]?\b/gi, "")
      .replace(/\bnumero\s*\d+\b/gi, "")
      .replace(/\b\d+\s*[a-z]?\b(?=\s*(,|$))/gi, "")
      .replace(/\s*,\s*/g, ", ")
      .replace(/(,\s*){2,}/g, ", ")
      .replace(/^[,\s-]+|[,\s-]+$/g, "")
      .trim();

    const candidates = [];

    if (street) {
      candidates.push(street + ", Jaboatão dos Guararapes, PE, Brasil");
      candidates.push(street + ", Recife, PE, Brasil");

      // Se for uma Travessa ("3ª Travessa Chapada do Araripe"), tenta a via principal
      const parentStreet = street
        .replace(/^\d+[ªa]?\s+travessa\s+(da\s+|do\s+|de\s+)?/i, "")
        .replace(/^travessa\s+(da\s+|do\s+|de\s+)?/i, "")
        .trim();
      if (parentStreet && parentStreet.toLowerCase() !== street.toLowerCase()) {
        const prefixed = /^(rua|avenida)\b/i.test(parentStreet)
          ? parentStreet
          : (/chapada|bel[eé]m|manoel\s+carneiro/i.test(parentStreet) ? "Avenida " : "Rua ") + parentStreet;
        candidates.push(prefixed + ", Jaboatão dos Guararapes, PE, Brasil");
      }

      // Alterna Rua <-> Avenida e casos conhecidos de grafia no OSM
      if (/carneiro\s+le[aã]o/i.test(street)) {
        candidates.push("Avenida Manoel Carneiro Leão, Jaboatão dos Guararapes, PE, Brasil");
      } else if (/bel[eé]m\s+de\s+jud[aá]/i.test(street)) {
        candidates.push("Avenida Belém de Judá, Jaboatão dos Guararapes, PE, Brasil");
      } else if (/pica-pau/i.test(street)) {
        candidates.push("Rua do Pica-Pau, Jaboatão dos Guararapes, PE, Brasil");
      } else if (/guandu/i.test(street)) {
        candidates.push("Rua Gandu, Jaboatão dos Guararapes, PE, Brasil");
      } else if (/escola\s+municipal\s+monte\s+verde/i.test(street)) {
        candidates.push("Rua Maria Lima da Silva, Jaboatão dos Guararapes, PE, Brasil");
      } else if (/escola\s+municipal\s+bel[eé]m/i.test(street)) {
        candidates.push("Avenida Belém de Judá, Jaboatão dos Guararapes, PE, Brasil");
      } else if (/\bquatro\b/i.test(street)) {
        candidates.push(street.replace(/\bquatro\b/i, "4") + ", Jaboatão dos Guararapes, PE, Brasil");
      } else if (/\bdezesseis\b/i.test(street)) {
        candidates.push(street.replace(/\bdezesseis\b/i, "16") + ", Jaboatão dos Guararapes, PE, Brasil");
      } else if (/\bdoze\b/i.test(street)) {
        candidates.push(street.replace(/\bdoze\b/i, "12") + ", Jaboatão dos Guararapes, PE, Brasil");
      } else if (/\bdezenove\b/i.test(street)) {
        candidates.push(street.replace(/\bdezenove\b/i, "19") + ", Jaboatão dos Guararapes, PE, Brasil");
      } else if (/\btr[eê]s\b/i.test(street)) {
        candidates.push(street.replace(/\btr[eê]s\b/i, "3") + ", Jaboatão dos Guararapes, PE, Brasil");
      } else if (/^Rua\s+/i.test(street)) {
        candidates.push(street.replace(/^Rua\s+/i, "Avenida ") + ", Jaboatão dos Guararapes, PE, Brasil");
      }
    }

    return dedupeQueries(candidates, normalized).slice(0, 3);
  }

  function dedupeQueries(list, excludeNormalized) {
    const seen = {};
    if (excludeNormalized) {
      seen[excludeNormalized.toLowerCase()] = true;
    }
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const q = String(list[i] || "").trim();
      const key = q.toLowerCase();
      if (q && !seen[key]) {
        seen[key] = true;
        out.push(q);
      }
    }
    return out;
  }

  /**
   * Camada B: Verifica estritamente se (lat, lng) está dentro do Bounding Box.
   * Aceita communityId ("jardim-uchoa" | "nova-descoberta") ou objeto bounds.
   */
  function isWithinBounds(lat, lng, communityOrBounds) {
    let b = NOVA_DESCOBERTA_BOUNDS;
    if (typeof communityOrBounds === "string") {
      b = getCommunityMeta(communityOrBounds).bounds;
    } else if (communityOrBounds && typeof communityOrBounds === "object") {
      b = communityOrBounds;
    }

    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return false;

    return (
      latNum >= b.minLat &&
      latNum <= b.maxLat &&
      lngNum >= b.minLng &&
      lngNum <= b.maxLng
    );
  }

  async function queryNominatimBounded(query, options) {
    const opts = options || {};
    const bounds = opts.bounds || NOVA_DESCOBERTA_BOUNDS;
    const fetchImpl = opts.fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!fetchImpl) {
      throw new Error("API fetch indisponível neste ambiente.");
    }

    // Cache opcional em memória para evitar requisições duplicadas no import em lote
    if (opts.queryCache && opts.queryCache.has(query)) {
      return opts.queryCache.get(query);
    }

    if (typeof opts.beforeNetworkRequest === "function") {
      await opts.beforeNetworkRequest();
    }

    const viewbox = [bounds.minLng, bounds.maxLat, bounds.maxLng, bounds.minLat].join(",");
    const params = new URLSearchParams({
      q: query,
      format: "json",
      addressdetails: "1",
      limit: "5",
      countrycodes: "br",
      viewbox: viewbox,
      bounded: "1"
    });

    const headers = {
      Accept: "application/json"
    };
    if (opts.userAgent) {
      headers["User-Agent"] = opts.userAgent;
    }

    const fetchOpts = {
      method: "GET",
      headers: headers
    };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      fetchOpts.signal = AbortSignal.timeout(10000);
    }

    const response = await fetchImpl(NOMINATIM_ENDPOINT + "?" + params.toString(), fetchOpts);

    if (!response.ok) {
      throw new Error("Nominatim HTTP " + response.status);
    }

    const results = await response.json();
    const list = Array.isArray(results) ? results : [];

    if (opts.queryCache) {
      opts.queryCache.set(query, list);
    }
    return list;
  }

  function pickValidResult(results, bounds) {
    for (let i = 0; i < results.length; i++) {
      const item = results[i];
      const lat = parseFloat(item.lat);
      const lng = parseFloat(item.lon);
      if (isWithinBounds(lat, lng, bounds)) {
        return {
          latitude: lat,
          longitude: lng,
          display_name: item.display_name || "",
          osm_type: item.osm_type || "",
          osm_id: item.osm_id || ""
        };
      }
    }
    return null;
  }

  /**
   * Camada C: Validação completa Anti-Fora-de-Área (com fallback + REVISAO_MANUAL).
   * Nunca retorna coordenada fora do Bounding Box da comunidade escolhida.
   */
  async function geocodeAddress(rawAddress, options) {
    const opts = options || {};
    const communityId = opts.community || "nova-descoberta";
    const communityMeta = getCommunityMeta(communityId);
    const bounds = opts.bounds || communityMeta.bounds;
    const queryOpts = Object.assign({}, opts, { bounds: bounds });

    const normalized = normalizeAddress(rawAddress, communityId);
    if (!normalized) {
      return {
        endereco_original: String(rawAddress || ""),
        endereco_normalizado: "",
        latitude: null,
        longitude: null,
        geo_status: "REVISAO_MANUAL",
        geo_query_usada: "",
        geo_display_name: "",
        geo_motivo: "Endereço vazio."
      };
    }

    // 1ª tentativa: endereço normalizado completo dentro da cerca
    let firstOutOfBounds = false;
    try {
      const firstResults = await queryNominatimBounded(normalized, queryOpts);
      const validFirst = pickValidResult(firstResults, bounds);

      if (validFirst) {
        return {
          endereco_original: String(rawAddress || ""),
          endereco_normalizado: normalized,
          latitude: validFirst.latitude,
          longitude: validFirst.longitude,
          geo_status: "VALIDADO_AUTO",
          geo_query_usada: normalized,
          geo_display_name: validFirst.display_name,
          geo_motivo: "Coordenada validada dentro da cerca geográfica de " + communityMeta.name + "."
        };
      }

      if (firstResults.length > 0) {
        firstOutOfBounds = true;
      }
    } catch (_) {
      // Segue para buscas de fallback
    }

    // Tentativas secundárias pelo logradouro/referência principal dentro da cerca
    const fallbackCandidates = extractFallbackCandidates(normalized, communityId);
    for (let i = 0; i < fallbackCandidates.length; i++) {
      const candidate = fallbackCandidates[i];
      try {
        const results = await queryNominatimBounded(candidate, queryOpts);
        const valid = pickValidResult(results, bounds);
        if (valid) {
          return {
            endereco_original: String(rawAddress || ""),
            endereco_normalizado: normalized,
            latitude: valid.latitude,
            longitude: valid.longitude,
            geo_status: "VALIDADO_FALLBACK",
            geo_query_usada: candidate,
            geo_display_name: valid.display_name,
            geo_motivo: firstOutOfBounds
              ? "1ª busca rejeitada (fora da cerca); validado pelo logradouro principal."
              : "Validado na busca secundária pelo logradouro/referência principal em " + communityMeta.name + "."
          };
        }
      } catch (_) {
        // Tenta próximo candidato
      }
    }

    // NUNCA salva coordenada fora do Bounding Box
    return {
      endereco_original: String(rawAddress || ""),
      endereco_normalizado: normalized,
      latitude: null,
      longitude: null,
      geo_status: "REVISAO_MANUAL",
      geo_query_usada: fallbackCandidates[0] || normalized,
      geo_display_name: "",
      geo_motivo: "Endereço não localizado dentro da cerca geográfica de " + communityMeta.name + "."
    };
  }

  function registerCommunity(meta) {
    if (!meta || !meta.id) return;
    COMMUNITIES[meta.id] = {
      id: meta.id,
      name: meta.name || meta.id,
      bounds: meta.bounds || NOVA_DESCOBERTA_BOUNDS,
      center: meta.center || NOVA_DESCOBERTA_CENTER,
      defaultSuffix: meta.defaultSuffix || ", Pernambuco, Brasil"
    };
  }

  return {
    NOVA_DESCOBERTA_BOUNDS: NOVA_DESCOBERTA_BOUNDS,
    NOVA_DESCOBERTA_CENTER: NOVA_DESCOBERTA_CENTER,
    JARDIM_UCHOA_BOUNDS: JARDIM_UCHOA_BOUNDS,
    JARDIM_UCHOA_CENTER: JARDIM_UCHOA_CENTER,
    DOIS_CARNEIROS_BOUNDS: DOIS_CARNEIROS_BOUNDS,
    DOIS_CARNEIROS_CENTER: DOIS_CARNEIROS_CENTER,
    COMMUNITIES: COMMUNITIES,
    registerCommunity: registerCommunity,
    getCommunityMeta: getCommunityMeta,
    normalizeAddress: normalizeAddress,
    extractFallbackCandidates: extractFallbackCandidates,
    isWithinBounds: isWithinBounds,
    geocodeAddress: geocodeAddress
  };
});
