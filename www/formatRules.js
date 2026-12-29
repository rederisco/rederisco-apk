/**
 * RedeRisco - Motor de Format Rules Multi-Comunidade (estilo AppSheet)
 * Suporta múltiplas legendas temáticas por comunidade com troca dinâmica
 * de cores, ícones SVG em pinos gota e filtros.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.FormatRules = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  // Ícones SVG brancos centralizados dentro do pino gota (viewBox 0 0 24 32)
  const ICONS = {
    alert:
      '<path d="M12 7.5l4.6 7.9H7.4L12 7.5z" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<line x1="12" y1="10.6" x2="12" y2="12.9" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round"/>' +
      '<circle cx="12" cy="14.5" r="0.8" fill="#ffffff"/>',

    floodHigh:
      '<path d="M12 6.8l4.1 6.7H7.9L12 6.8z" fill="none" stroke="#ffffff" stroke-width="1.65" stroke-linejoin="round"/>' +
      '<line x1="12" y1="9.3" x2="12" y2="11.4" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>' +
      '<circle cx="12" cy="12.5" r="0.65" fill="#ffffff"/>' +
      '<path d="M6.8 16.3c1.2 1 2.4 1 3.6 0s2.4-1 3.6 0 2.4 1 3.2 0.3" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>',

    floodMedium:
      '<path d="M7.2 10.6c1.1 1 2.3 1 3.4 0s2.3-1 3.4 0 2.3 1 2.8 0.4" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path d="M7.2 14.4c1.1 1 2.3 1 3.4 0s2.3-1 3.4 0 2.3 1 2.8 0.4" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>',

    floodLow:
      '<path d="M12 7.2c0 0-3.9 4.2-3.9 6.7a3.9 3.9 0 0 0 7.8 0c0-2.5-3.9-6.7-3.9-6.7z" fill="#ffffff"/>',

    homeStar:
      '<path d="M7.2 12.2L12 8l4.8 4.2v4.6a0.8 0.8 0 0 1-0.8 0.8H8a0.8 0.8 0 0 1-0.8-0.8v-4.6z" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linejoin="round"/>' +
      '<polygon points="12,10.6 12.7,12.1 14.3,12.3 13.1,13.4 13.4,15 12,14.2 10.6,15 10.9,13.4 9.7,12.3 11.3,12.1" fill="#ffffff"/>',

    heart:
      '<path d="M12 16.6s-4.5-2.9-4.5-6a2.6 2.6 0 0 1 4.5-1.8 2.6 2.6 0 0 1 4.5 1.8c0 3.1-4.5 6-4.5 6z" fill="#ffffff"/>',

    clock:
      '<circle cx="12" cy="12.2" r="4.5" fill="none" stroke="#ffffff" stroke-width="1.7"/>' +
      '<polyline points="12 9.8 12 12.2 13.9 13.3" fill="none" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',

    neutral:
      '<circle cx="12" cy="12.2" r="3.4" fill="#ffffff"/>',

    checkCircle:
      '<circle cx="12" cy="12" r="4.6" fill="none" stroke="#ffffff" stroke-width="1.7"/>' +
      '<polyline points="9.6 12.1 11.3 13.8 14.6 10.3" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',

    forward:
      '<path d="M8.2 12h7.6M13 8.8l3.2 3.2-3.2 3.2" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
  };

  // ============================================================================
  // TEMAS COMPARTILHADOS: STATUS DO CICLO (SOMENTE LEITURA NO APP) + MANCHA DE OCORRÊNCIA
  // ============================================================================
  const LIFECYCLE_STATUS_META = {
    registrado: { id: "ciclo_registrado", key: "Registrado", label: "Registrado", color: "#64748b", bg: "#f1f5f9", text: "#334155" },
    confirmado: { id: "ciclo_confirmado", key: "Confirmado", label: "Confirmado", color: "#2563eb", bg: "#dbeafe", text: "#1e40af" },
    encaminhado: { id: "ciclo_encaminhado", key: "Encaminhado", label: "Encaminhado", color: "#d97706", bg: "#fef3c7", text: "#92400e" },
    resolvido: { id: "ciclo_resolvido", key: "Resolvido", label: "Resolvido", color: "#16a34a", bg: "#dcfce7", text: "#166534" }
  };

  function getLifecycleStatusMeta(rawStatus) {
    const t = normalizeText(rawStatus || "");
    if (t.includes("resolv")) return LIFECYCLE_STATUS_META.resolvido;
    if (t.includes("encaminh") || t.includes("andamento")) return LIFECYCLE_STATUS_META.encaminhado;
    if (t.includes("confirm") || t.includes("analis")) return LIFECYCLE_STATUS_META.confirmado;
    return LIFECYCLE_STATUS_META.registrado;
  }

  const SHARED_THEMES = {
    status_ciclo: {
      id: "status_ciclo",
      label: "Status do Ciclo",
      rules: [
        {
          id: "ciclo_resolvido",
          color: "#16a34a",
          iconPath: ICONS.checkCircle,
          label: "Resolvido",
          shortLabel: "Resolvido",
          match: function (p) {
            return getLifecycleStatusMeta(p.status_ciclo).id === "ciclo_resolvido";
          }
        },
        {
          id: "ciclo_encaminhado",
          color: "#d97706",
          iconPath: ICONS.forward,
          label: "Encaminhado",
          shortLabel: "Encaminhado",
          match: function (p) {
            return getLifecycleStatusMeta(p.status_ciclo).id === "ciclo_encaminhado";
          }
        },
        {
          id: "ciclo_confirmado",
          color: "#2563eb",
          iconPath: ICONS.checkCircle,
          label: "Confirmado",
          shortLabel: "Confirmado",
          match: function (p) {
            return getLifecycleStatusMeta(p.status_ciclo).id === "ciclo_confirmado";
          }
        },
        {
          id: "ciclo_registrado",
          color: "#64748b",
          iconPath: ICONS.neutral,
          label: "Registrado",
          shortLabel: "Registrado",
          match: function () {
            return true;
          }
        }
      ]
    },
    mancha_ocorrencia: {
      id: "mancha_ocorrencia",
      label: "Mancha de Ocorrência",
      mode: "heatmap",
      rules: [
        {
          id: "mancha_alta",
          color: "#dc2626",
          iconPath: ICONS.neutral,
          label: "Alta concentração",
          shortLabel: "Mancha de Ocorrência",
          match: function () { return false; }
        },
        {
          id: "mancha_moderada",
          color: "#f59e0b",
          iconPath: ICONS.neutral,
          label: "Concentração moderada",
          shortLabel: "Mancha de Ocorrência",
          match: function () { return false; }
        },
        {
          id: "mancha_baixa",
          color: "#22c55e",
          iconPath: ICONS.neutral,
          label: "Baixa concentração",
          shortLabel: "Mancha de Ocorrência",
          match: function () { return true; }
        }
      ]
    }
  };

  function normalizeText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  // ============================================================================
  // DEFINIÇÃO DAS LEGENDAS POR COMUNIDADE
  // ============================================================================
  const COMMUNITY_THEMES = {
    "jardim-uchoa": {
      defaultTheme: "tipo_observacao",
      themes: {
        tipo_observacao: {
          id: "tipo_observacao",
          label: "Tipo de Observação",
          rules: [
            {
              id: "ju_problemas",
              color: "#d93025",
              iconPath: ICONS.alert,
              label: "Problemas e Riscos",
              shortLabel: "Problemas e Riscos",
              match: function (p) {
                const t = normalizeText(p.tipo_observacao || p.categoria || "");
                return t.includes("problema") || t.includes("risco") || t.includes("deslizamento");
              }
            },
            {
              id: "ju_potencialidades",
              color: "#27ae60",
              iconPath: ICONS.homeStar,
              label: "Potencialidades",
              shortLabel: "Potencialidades",
              match: function (p) {
                const t = normalizeText(p.tipo_observacao || p.categoria || "");
                return t.includes("potencial");
              }
            },
            {
              id: "ju_demandas",
              color: "#e91e63",
              iconPath: ICONS.heart,
              label: "Demandas",
              shortLabel: "Demandas",
              match: function (p) {
                const t = normalizeText(p.tipo_observacao || p.categoria || "");
                return t.includes("demanda");
              }
            }
          ]
        },
        grau_risco: {
          id: "grau_risco",
          label: "Grau de Risco",
          rules: [
            {
              id: "ju_risco_muito_alto",
              color: "#8e0000",
              iconPath: ICONS.floodHigh,
              label: "Risco Muito Alto (>1m)",
              shortLabel: "Risco Muito Alto (>1m)",
              match: function (p) {
                const t = normalizeText(p.grau_risco || "");
                return t.includes("muito alto") || t.includes("ultrapassa 1 metro");
              }
            },
            {
              id: "ju_risco_alto",
              color: "#e65100",
              iconPath: ICONS.alert,
              label: "Risco Alto (30cm–1m)",
              shortLabel: "Risco Alto (30cm–1m)",
              match: function (p) {
                const t = normalizeText(p.grau_risco || "");
                return (t.includes("risco alto") || t.includes("30 cm e 1 metro")) && !t.includes("muito alto");
              }
            },
            {
              id: "ju_risco_medio",
              color: "#f9a825",
              iconPath: ICONS.floodMedium,
              label: "Risco Médio (até 30cm)",
              shortLabel: "Risco Médio (até 30cm)",
              match: function (p) {
                const t = normalizeText(p.grau_risco || "");
                return t.includes("medio") || t.includes("ate 30 cm");
              }
            },
            {
              id: "ju_risco_outros",
              color: "#7f8c8d",
              iconPath: ICONS.neutral,
              label: "Outros / Sem risco hídrico",
              shortLabel: "Outros / Sem risco hídrico",
              match: function () {
                return true;
              }
            }
          ]
        },
        tempo_retorno: {
          id: "tempo_retorno",
          label: "Tempo de Retorno ao Normal",
          rules: [
            {
              id: "ju_tempo_mais_1_dia",
              color: "#c0392b",
              iconPath: ICONS.clock,
              label: "Mais de 1 dia alagado",
              shortLabel: "Mais de 1 dia alagado",
              match: function (p) {
                const t = normalizeText(p.tempo_retorno || "");
                return t.includes("mais de um dia") || t.includes("mais de 1 dia");
              }
            },
            {
              id: "ju_tempo_2_12h",
              color: "#f39c12",
              iconPath: ICONS.clock,
              label: "Entre 2 e 12 horas",
              shortLabel: "Entre 2 e 12 horas",
              match: function (p) {
                const t = normalizeText(p.tempo_retorno || "");
                return t.includes("2 e 12") || t.includes("horas");
              }
            },
            {
              id: "ju_tempo_na",
              color: "#7f8c8d",
              iconPath: ICONS.neutral,
              label: "Não se aplica",
              shortLabel: "Não se aplica",
              match: function () {
                return true;
              }
            }
          ]
        }
      }
    },

    "nova-descoberta": {
      defaultTheme: "altura_agua",
      themes: {
        altura_agua: {
          id: "altura_agua",
          label: "Altura da Água",
          rules: [
            {
              id: "nd_altura_alta",
              color: "#c0392b",
              iconPath: ICONS.floodHigh,
              label: "Alta (>80 cm)",
              shortLabel: "Alta (>80 cm)",
              match: function (p) {
                const t = normalizeText(p.altura_agua || p.altura || "");
                return t.includes("alta") || t.includes("80 cm") || t.includes("cintura");
              }
            },
            {
              id: "nd_altura_media",
              color: "#e67e22",
              iconPath: ICONS.floodMedium,
              label: "Média (40–50 cm)",
              shortLabel: "Média (40–50 cm)",
              match: function (p) {
                const t = normalizeText(p.altura_agua || p.altura || "");
                return t.includes("media") || t.includes("40/50") || t.includes("joelho");
              }
            },
            {
              id: "nd_altura_baixa",
              color: "#2980b9",
              iconPath: ICONS.floodLow,
              label: "Baixa (<20 cm)",
              shortLabel: "Baixa (<20 cm)",
              match: function (p) {
                const t = normalizeText(p.altura_agua || p.altura || "");
                return t.includes("baixa") || t.includes("20cm") || t.includes("20 cm") || t.includes("tornozelo");
              }
            }
          ]
        },
        frequencia: {
          id: "frequencia",
          label: "Frequência",
          rules: [
            {
              id: "nd_freq_sempre",
              color: "#c0392b",
              iconPath: ICONS.alert,
              label: "Sempre que chove",
              shortLabel: "Sempre que chove",
              match: function (p) {
                const t = normalizeText(p.frequencia || "");
                return t.includes("sempre que chove");
              }
            },
            {
              id: "nd_freq_intensas",
              color: "#2980b9",
              iconPath: ICONS.floodLow,
              label: "Chuvas intensas e prolongadas",
              shortLabel: "Chuvas intensas e prolongadas",
              match: function (p) {
                const t = normalizeText(p.frequencia || "");
                return t.includes("intensas") || t.includes("prolongadas");
              }
            }
          ]
        },
        tempo_subida: {
          id: "tempo_subida",
          label: "Tempo de Subida",
          rules: [
            {
              id: "nd_subida_15min",
              color: "#d35400",
              iconPath: ICONS.clock,
              label: "Até 15 min",
              shortLabel: "Até 15 min",
              match: function (p) {
                const t = normalizeText(p.tempo_subida || "");
                return t.includes("15 min");
              }
            },
            {
              id: "nd_subida_30_1h",
              color: "#2980b9",
              iconPath: ICONS.clock,
              label: "Entre 30 min e 1h",
              shortLabel: "Entre 30 min e 1h",
              match: function (p) {
                const t = normalizeText(p.tempo_subida || "");
                return t.includes("30min") || t.includes("30 min") || t.includes("1h");
              }
            }
          ]
        }
      }
    },

    "dois-carneiros": {
      defaultTheme: "tipo_apontamento",
      themes: {
        tipo_apontamento: {
          id: "tipo_apontamento",
          label: "Tipo de Apontamento",
          rules: [
            {
              id: "dc_problema_risco",
              color: "#d93025",
              iconPath: ICONS.alert,
              label: "Problema / Risco",
              shortLabel: "Problema / Risco",
              match: function (p) {
                const t = normalizeText(p.tipo_apontamento || p.categoria || "");
                return t.includes("problema") || t.includes("risco");
              }
            },
            {
              id: "dc_potencialidade",
              color: "#27ae60",
              iconPath: ICONS.homeStar,
              label: "Potencialidade / Força",
              shortLabel: "Potencialidade / Força",
              match: function (p) {
                const t = normalizeText(p.tipo_apontamento || p.categoria || "");
                return t.includes("potencial") || t.includes("forca");
              }
            },
            {
              id: "dc_demanda",
              color: "#e91e63",
              iconPath: ICONS.heart,
              label: "Demanda / Necessidade",
              shortLabel: "Demanda / Necessidade",
              match: function (p) {
                const t = normalizeText(p.tipo_apontamento || p.categoria || "");
                return t.includes("demanda") || t.includes("necessidade");
              }
            },
            {
              id: "dc_oficina_outro",
              color: "#2980b9",
              iconPath: ICONS.neutral,
              label: "Ponto de Referência / Oficina",
              shortLabel: "Ponto de Referência",
              match: function () {
                return true;
              }
            }
          ]
        },
        tema_especifico: {
          id: "tema_especifico",
          label: "Tema Específico",
          rules: [
            {
              id: "dc_tema_deslizamento",
              color: "#c0392b",
              iconPath: ICONS.floodHigh,
              label: "Deslizamento / Barreira",
              shortLabel: "Deslizamento / Barreira",
              match: function (p) {
                const t = normalizeText((p.apontamento || "") + " " + (p.descricao || ""));
                return (
                  t.includes("desliz") ||
                  t.includes("barreira") ||
                  t.includes("encosta") ||
                  t.includes("contenc") ||
                  t.includes("contens") ||
                  t.includes("desabament") ||
                  t.includes("erosao")
                );
              }
            },
            {
              id: "dc_tema_agua",
              color: "#1e88e5",
              iconPath: ICONS.floodMedium,
              label: "Alagamento / Enchente / Drenagem",
              shortLabel: "Alagamento / Drenagem",
              match: function (p) {
                const t = normalizeText((p.apontamento || "") + " " + (p.descricao || ""));
                return (
                  t.includes("alagament") ||
                  t.includes("enchent") ||
                  t.includes("inundac") ||
                  t.includes("drenag") ||
                  t.includes("canal") ||
                  t.includes("canaleta") ||
                  t.includes("esgoto") ||
                  t.includes("olho d") ||
                  t.includes("agua")
                );
              }
            },
            {
              id: "dc_tema_lixo_saude",
              color: "#8e44ad",
              iconPath: ICONS.alert,
              label: "Lixo / Saúde / Saneamento",
              shortLabel: "Lixo / Saúde / Saneamento",
              match: function (p) {
                const t = normalizeText((p.apontamento || "") + " " + (p.descricao || ""));
                return (
                  t.includes("lixo") ||
                  t.includes("roedor") ||
                  t.includes("rato") ||
                  t.includes("escorpi") ||
                  t.includes("inseto") ||
                  t.includes("saude") ||
                  t.includes("saneament") ||
                  t.includes("capinac") ||
                  t.includes("animais") ||
                  t.includes("ecoponto") ||
                  t.includes("calor")
                );
              }
            },
            {
              id: "dc_tema_infra",
              color: "#e67e22",
              iconPath: ICONS.clock,
              label: "Iluminação / Infraestrutura / Segurança",
              shortLabel: "Infraestrutura / Segurança",
              match: function (p) {
                const t = normalizeText((p.apontamento || "") + " " + (p.descricao || ""));
                return (
                  t.includes("iluminac") ||
                  t.includes("poste") ||
                  t.includes("energia") ||
                  t.includes("calcament") ||
                  t.includes("buraco") ||
                  t.includes("escadaria") ||
                  t.includes("acessibil") ||
                  t.includes("violenc") ||
                  t.includes("insegur") ||
                  t.includes("policiament") ||
                  t.includes("transport") ||
                  t.includes("poldar") ||
                  t.includes("arboriz")
                );
              }
            },
            {
              id: "dc_tema_comunidade",
              color: "#27ae60",
              iconPath: ICONS.homeStar,
              label: "Equipamento / Força Comunitária",
              shortLabel: "Equipamento Comunitário",
              match: function () {
                return true;
              }
            }
          ]
        }
      }
    },
    "padrao": {
      defaultTheme: "categoria_padrao",
      themes: {
        categoria_padrao: {
          id: "categoria_padrao",
          label: "Categoria / Camada",
          rules: [
            {
              id: "gen_inundacao",
              color: "#1e88e5",
              iconPath: ICONS.floodMedium,
              label: "Inundação / Alagamento",
              shortLabel: "Inundação / Alagamento",
              match: function (p) {
                const t = normalizeText(p.categoria || "");
                return t.includes("inund") || t.includes("alag");
              }
            },
            {
              id: "gen_deslizamento",
              color: "#c0392b",
              iconPath: ICONS.floodHigh,
              label: "Deslizamento",
              shortLabel: "Deslizamento",
              match: function (p) {
                const t = normalizeText(p.categoria || "");
                return t.includes("desliz");
              }
            },
            {
              id: "gen_problemas",
              color: "#d93025",
              iconPath: ICONS.alert,
              label: "Problemas e Riscos",
              shortLabel: "Problemas e Riscos",
              match: function (p) {
                const t = normalizeText(p.categoria || p.tipo_observacao || "");
                return t.includes("problema") || t.includes("risco");
              }
            },
            {
              id: "gen_potencialidades",
              color: "#27ae60",
              iconPath: ICONS.homeStar,
              label: "Potencialidades",
              shortLabel: "Potencialidades",
              match: function (p) {
                const t = normalizeText(p.categoria || p.tipo_observacao || "");
                return t.includes("potencial");
              }
            },
            {
              id: "gen_demandas",
              color: "#e91e63",
              iconPath: ICONS.heart,
              label: "Demandas",
              shortLabel: "Demandas",
              match: function (p) {
                const t = normalizeText(p.categoria || p.tipo_observacao || "");
                return t.includes("demanda");
              }
            }
          ]
        }
      }
    }
  };

  const DEFAULT_FALLBACK_RULE = {
    id: "outro",
    color: "#7f8c8d",
    iconPath: ICONS.neutral,
    label: "Outro",
    shortLabel: "Outro"
  };

  function getCommunityConfig(communityId) {
    return COMMUNITY_THEMES[communityId] || COMMUNITY_THEMES["padrao"];
  }

  function getThemesForCommunity(communityId) {
    const cfg = getCommunityConfig(communityId);
    const list = Object.keys(cfg.themes).map(function (key) {
      return {
        id: cfg.themes[key].id,
        label: cfg.themes[key].label
      };
    });
    list.push({ id: SHARED_THEMES.status_ciclo.id, label: SHARED_THEMES.status_ciclo.label });
    list.push({ id: SHARED_THEMES.mancha_ocorrencia.id, label: SHARED_THEMES.mancha_ocorrencia.label });
    return list;
  }

  function getDefaultThemeId(communityId) {
    return getCommunityConfig(communityId).defaultTheme;
  }

  function getThemeDefinition(communityId, themeId) {
    if (themeId && SHARED_THEMES[themeId]) {
      return SHARED_THEMES[themeId];
    }
    const cfg = getCommunityConfig(communityId);
    return cfg.themes[themeId] || cfg.themes[cfg.defaultTheme];
  }

  function getLegendItems(communityId, themeId) {
    const theme = getThemeDefinition(communityId, themeId);
    return theme.rules.map(function (r) {
      return {
        id: r.id,
        color: r.color,
        label: r.label,
        iconPath: r.iconPath
      };
    });
  }

  /**
   * Resolve a regra visual aplicável a um registro para a comunidade e tema ativos.
   */
  function resolveRule(point, communityId, themeId) {
    const record = point || {};
    const cId = communityId || "nova-descoberta";
    const theme = getThemeDefinition(cId, themeId);

    for (let i = 0; i < theme.rules.length; i++) {
      if (theme.rules[i].match(record)) {
        return theme.rules[i];
      }
    }

    return DEFAULT_FALLBACK_RULE;
  }

  function createTeardropPinHtml(rule, isDraft, sproutDelayMs) {
    const activeRule = rule || DEFAULT_FALLBACK_RULE;
    const width = isDraft ? 42 : 34;
    const height = isDraft ? 54 : 44;
    const delayStyle =
      !isDraft && typeof sproutDelayMs === "number"
        ? ' style="animation-delay:' + sproutDelayMs + 'ms"'
        : "";
    const extraClass = isDraft ? "teardrop-pin-draft" : "teardrop-pin-sprout";

    return (
      '<div class="teardrop-pin ' +
      extraClass +
      '"' +
      delayStyle +
      ">" +
      '<svg viewBox="0 0 24 32" width="' +
      width +
      '" height="' +
      height +
      '" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12c0 7.4 9.2 17.5 10.1 18.5a0.55 0.55 0 0 0 0.8 0C13.3 29.5 22.5 19.4 22.5 12 22.5 6.2 17.8 1.5 12 1.5z" fill="' +
      activeRule.color +
      '" stroke="#ffffff" stroke-width="2" />' +
      activeRule.iconPath +
      "</svg>" +
      "</div>"
    );
  }

  return {
    ICONS: ICONS,
    COMMUNITY_THEMES: COMMUNITY_THEMES,
    SHARED_THEMES: SHARED_THEMES,
    LIFECYCLE_STATUS_META: LIFECYCLE_STATUS_META,
    getLifecycleStatusMeta: getLifecycleStatusMeta,
    getThemesForCommunity: getThemesForCommunity,
    getDefaultThemeId: getDefaultThemeId,
    getThemeDefinition: getThemeDefinition,
    getLegendItems: getLegendItems,
    resolveRule: resolveRule,
    createTeardropPinHtml: createTeardropPinHtml
  };
});
