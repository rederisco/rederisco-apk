/**
 * RedeRisco — Gerador de Card para WhatsApp (v7.1.0)
 * Monta em <canvas> (1080x1350) uma imagem pronta para compartilhamento:
 *   Foto do local (com fallback elegante) + Miniatura do mapa + Data + Status do Ciclo + Comunidade.
 * Permite compartilhar direto via Web Share API (WhatsApp/grupos/prefeitura) ou baixar PNG + abrir WhatsApp.
 */
(function () {
  const CARD_W = 1080;
  const CARD_H = 1350;

  let currentCardBlob = null;
  let currentCardFilename = "rederisco-card.png";
  let currentShareText = "";

  function roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = current + " " + words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length >= maxLines - 1) break;
      }
    }
    if (lines.length < maxLines) lines.push(current);
    if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length + 4) {
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + "...";
    }
    return lines;
  }

  function loadImageSafe(url, timeoutMs = 4500) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      const timer = setTimeout(() => resolve(null), timeoutMs);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  }

  function latLngToTileCoords(lat, lng, zoom) {
    const n = Math.pow(2, zoom);
    const xFloat = ((lng + 180) / 360) * n;
    const latRad = (lat * Math.PI) / 180;
    const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return {
      x: Math.floor(xFloat),
      y: Math.floor(yFloat),
      offsetX: (xFloat - Math.floor(xFloat)) * 256,
      offsetY: (yFloat - Math.floor(yFloat)) * 256
    };
  }

  async function drawMiniMap(ctx, x, y, w, h, lat, lng, accentColor) {
    ctx.save();
    roundRect(ctx, x, y, w, h, 24);
    ctx.clip();

    // Fundo cartográfico base
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, "#1e293b");
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);

    // Tenta carregar grade 3x3 de tiles Esri World Street Map (suporta CORS) para miniatura real do mapa
    const zoom = 16;
    const centerTile = latLngToTileCoords(lat, lng, zoom);
    const tileLoads = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = centerTile.x + dx;
        const ty = centerTile.y + dy;
        const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${tx}`;
        tileLoads.push(
          loadImageSafe(url, 3200).then((img) => ({ img, dx, dy }))
        );
      }
    }
    const tiles = await Promise.all(tileLoads);
    let anyTileDrawn = false;
    const cx = x + w / 2;
    const cy = y + h / 2;
    tiles.forEach(({ img, dx, dy }) => {
      if (!img) return;
      const drawX = cx - centerTile.offsetX + dx * 256;
      const drawY = cy - centerTile.offsetY + dy * 256;
      try {
        ctx.drawImage(img, drawX, drawY, 256, 256);
        anyTileDrawn = true;
      } catch (_) {}
    });

    if (!anyTileDrawn) {
      // Fallback cartográfico estiloso (grade + linhas) se estiver offline
      ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
      ctx.lineWidth = 1.5;
      for (let gx = x; gx < x + w; gx += 38) {
        ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke();
      }
      for (let gy = y; gy < y + h; gy += 38) {
        ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
      }
      ctx.strokeStyle = "rgba(230, 126, 34, 0.35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 72, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Pulso e pino no centro da miniatura
    ctx.fillStyle = "rgba(230, 126, 34, 0.26)";
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = accentColor || "#e67e22";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Etiqueta de coordenadas no rodapé da miniatura
    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    roundRect(ctx, x + 14, y + h - 46, w - 28, 34, 10);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 18px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`, x + w / 2, y + h - 23);

    ctx.restore();
    // Borda da miniatura
    ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 24);
    ctx.stroke();
  }

  async function renderWhatsAppCard(canvas, opts) {
    const {
      communityName,
      categoryLabel,
      categoryColor,
      statusLabel,
      statusColor,
      statusBg,
      address,
      description,
      dateText,
      lat,
      lng,
      photoUrl,
      confirmationsCount
    } = opts;

    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext("2d");

    // 1. Fundo claro editorial
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // 2. Cabeçalho laranja RedeRisco
    const headerGrad = ctx.createLinearGradient(0, 0, CARD_W, 185);
    headerGrad.addColorStop(0, "#0f172a");
    headerGrad.addColorStop(1, "#1e293b");
    ctx.fillStyle = headerGrad;
    ctx.fillRect(0, 0, CARD_W, 190);

    // Faixa laranja fina no topo
    ctx.fillStyle = "#e67e22";
    ctx.fillRect(0, 0, CARD_W, 12);

    // Logo RedeRisco
    const logoImg = await loadImageSafe("logo-rederisco.png", 2000);
    if (logoImg) {
      ctx.drawImage(logoImg, 48, 46, 102, 102);
    }

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.font = "800 44px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText("RedeRisco", 172, 96);

    ctx.fillStyle = "#fdba74";
    ctx.font = "600 24px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText("Conectar para Prevenir • Registro Comunitário", 172, 134);

    // Selo da comunidade à direita
    const commBadgeText = String(communityName || "Comunidade").slice(0, 28);
    ctx.font = "700 22px system-ui, -apple-system, Segoe UI, sans-serif";
    const commW = Math.min(360, ctx.measureText(commBadgeText).width + 40);
    ctx.fillStyle = "rgba(230, 126, 34, 0.22)";
    roundRect(ctx, CARD_W - 48 - commW, 66, commW, 54, 27);
    ctx.fill();
    ctx.strokeStyle = "#e67e22";
    ctx.lineWidth = 2;
    roundRect(ctx, CARD_W - 48 - commW, 66, commW, 54, 27);
    ctx.stroke();
    ctx.fillStyle = "#ffedd5";
    ctx.textAlign = "center";
    ctx.fillText(commBadgeText, CARD_W - 48 - commW / 2, 101);

    // 3. Bloco visual superior: Foto do Local (esquerda) + Miniatura do Mapa (direita)
    const mediaY = 224;
    const mediaH = 420;
    const leftW = 540;
    const rightW = 420;
    const leftX = 48;
    const rightX = leftX + leftW + 24;

    // Foto do local (tenta carregar; se não tiver ou CORS bloquear, desenha card ilustrativo elegante)
    ctx.save();
    roundRect(ctx, leftX, mediaY, leftW, mediaH, 24);
    ctx.clip();
    const photoImg = photoUrl ? await loadImageSafe(photoUrl, 3800) : null;
    if (photoImg) {
      const imgRatio = photoImg.width / photoImg.height;
      const boxRatio = leftW / mediaH;
      let dw = leftW, dh = mediaH, dx = leftX, dy = mediaY;
      if (imgRatio > boxRatio) {
        dw = mediaH * imgRatio;
        dx = leftX - (dw - leftW) / 2;
      } else {
        dh = leftW / imgRatio;
        dy = mediaY - (dh - mediaH) / 2;
      }
      ctx.drawImage(photoImg, dx, dy, dw, dh);
    } else {
      const phGrad = ctx.createLinearGradient(leftX, mediaY, leftX + leftW, mediaY + mediaH);
      phGrad.addColorStop(0, "#fff7ed");
      phGrad.addColorStop(1, "#ffedd5");
      ctx.fillStyle = phGrad;
      ctx.fillRect(leftX, mediaY, leftW, mediaH);

      // Ícone de pino / câmera estilizado
      ctx.fillStyle = categoryColor || "#e67e22";
      ctx.beginPath();
      ctx.arc(leftX + leftW / 2, mediaY + 175, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 50px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("📍", leftX + leftW / 2, mediaY + 194);

      ctx.fillStyle = "#9a3412";
      ctx.font = "700 24px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText(photoUrl ? "Foto disponível no aplicativo" : "Registro georreferenciado", leftX + leftW / 2, mediaY + 286);
      ctx.fillStyle = "#c2410c";
      ctx.font = "500 20px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText("Mapeamento Participativo VGI", leftX + leftW / 2, mediaY + 322);
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
    ctx.lineWidth = 2;
    roundRect(ctx, leftX, mediaY, leftW, mediaH, 24);
    ctx.stroke();

    // Miniatura do mapa
    await drawMiniMap(ctx, rightX, mediaY, rightW, mediaH, lat, lng, categoryColor);

    // 4. Card Branco com Detalhes, Status do Ciclo, Data e Relato
    const cardY = mediaY + mediaH + 28;
    const cardH = 540;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, 48, cardY, CARD_W - 96, cardH, 28);
    ctx.fill();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    roundRect(ctx, 48, cardY, CARD_W - 96, cardH, 28);
    ctx.stroke();

    // Badges de Categoria e Status do Ciclo
    const padX = 84;
    let curY = cardY + 52;
    ctx.textAlign = "left";

    // Pill Categoria
    const catTxt = String(categoryLabel || "Ocorrência").toUpperCase();
    ctx.font = "800 22px system-ui, -apple-system, Segoe UI, sans-serif";
    const catW = Math.min(460, ctx.measureText(catTxt).width + 46);
    ctx.fillStyle = categoryColor || "#e67e22";
    roundRect(ctx, padX, curY, catW, 48, 24);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(catTxt, padX + 23, curY + 32);

    // Pill Status do Ciclo
    const stTxt = `STATUS: ${String(statusLabel || "Registrado").toUpperCase()}`;
    const stW = Math.min(420, ctx.measureText(stTxt).width + 58);
    const stX = padX + catW + 16;
    ctx.fillStyle = statusBg || "#f1f5f9";
    roundRect(ctx, stX, curY, stW, 48, 24);
    ctx.fill();
    ctx.fillStyle = statusColor || "#64748b";
    ctx.beginPath();
    ctx.arc(stX + 24, curY + 24, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.fillText(stTxt, stX + 42, curY + 32);

    // Endereço / Local
    curY += 98;
    ctx.fillStyle = "#0f172a";
    ctx.font = "800 36px system-ui, -apple-system, Segoe UI, sans-serif";
    const addrLines = wrapLines(ctx, address || communityName || "Local mapeado", CARD_W - 168, 2);
    addrLines.forEach((line) => {
      ctx.fillText(line, padX, curY);
      curY += 44;
    });

    // Data e Confirmações
    curY += 8;
    ctx.fillStyle = "#64748b";
    ctx.font = "600 23px system-ui, -apple-system, Segoe UI, sans-serif";
    const metaLine = `📅 ${dateText || new Date().toLocaleDateString("pt-BR")}   •   ✓ ${confirmationsCount || 0} confirmação(ões) comunitária(s)`;
    ctx.fillText(metaLine, padX, curY);

    // Linha divisória
    curY += 28;
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX, curY);
    ctx.lineTo(CARD_W - padX, curY);
    ctx.stroke();

    // Descrição do relato
    curY += 42;
    ctx.fillStyle = "#334155";
    ctx.font = "500 26px system-ui, -apple-system, Segoe UI, sans-serif";
    const descLines = wrapLines(
      ctx,
      description || "Registro colaborativo de risco/demanda na comunidade.",
      CARD_W - 168,
      5
    );
    descLines.forEach((line) => {
      ctx.fillText(line, padX, curY);
      curY += 38;
    });

    // 5. Rodapé Institucional + Chamada para cobrança/compartilhamento
    const footY = CARD_H - 116;
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, footY, CARD_W, 116);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 24px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Compartilhe no grupo da comunidade ou envie aos órgãos públicos", 48, footY + 50);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 20px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText("GEOTEC / PPGEO / UFPE  •  rederisco.github.io/rederisco-apk  •  rederisco@gmail.com", 48, footY + 86);
  }

  async function openWhatsAppCardModal(opts) {
    const modal = document.getElementById("whatsapp-card-modal");
    const canvas = document.getElementById("wa-card-canvas");
    const statusEl = document.getElementById("wa-card-status");
    if (!modal || !canvas) return;

    modal.classList.remove("hidden");
    if (statusEl) statusEl.textContent = "Montando card com foto, mapa e status...";
    currentCardBlob = null;

    const mapsLink = `https://www.google.com/maps?q=${Number(opts.lat).toFixed(5)},${Number(opts.lng).toFixed(5)}`;
    currentShareText =
      `📍 *Registro RedeRisco — ${opts.communityName}*\n` +
      `• *Tipo:* ${opts.categoryLabel}\n` +
      `• *Local:* ${opts.address || "Ponto mapeado"}\n` +
      `• *Status do Ciclo:* ${opts.statusLabel}\n` +
      `• *Data:* ${opts.dateText || new Date().toLocaleDateString("pt-BR")}\n` +
      (opts.description ? `• *Relato:* ${String(opts.description).slice(0, 220)}\n` : "") +
      `🗺️ Localização: ${mapsLink}\n` +
      `📲 App RedeRisco: https://rederisco.github.io/rederisco-apk/`;

    const safeSlug = String(opts.communityName || "rederisco")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 24);
    currentCardFilename = `card-rederisco-${safeSlug}.png`;

    await renderWhatsAppCard(canvas, opts);

    canvas.toBlob((blob) => {
      currentCardBlob = blob;
      if (statusEl) {
        statusEl.textContent = "Card pronto! Compartilhe direto no WhatsApp ou baixe a imagem.";
      }
    }, "image/png");
  }

  function initWhatsAppCardModal() {
    const modal = document.getElementById("whatsapp-card-modal");
    const closeBtn = document.getElementById("btn-close-wa-card");
    const shareBtn = document.getElementById("btn-wa-card-share");
    const downloadBtn = document.getElementById("btn-wa-card-download");
    const waTextBtn = document.getElementById("btn-wa-card-open-wa");
    if (!modal) return;

    const closeModal = () => modal.classList.add("hidden");
    closeBtn?.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });

    downloadBtn?.addEventListener("click", () => {
      const canvas = document.getElementById("wa-card-canvas");
      if (!canvas) return;
      const a = document.createElement("a");
      a.download = currentCardFilename;
      a.href = canvas.toDataURL("image/png");
      a.click();
    });

    waTextBtn?.addEventListener("click", () => {
      const url = `https://wa.me/?text=${encodeURIComponent(currentShareText)}`;
      window.open(url, "_blank", "noopener,noreferrer");
    });

    shareBtn?.addEventListener("click", async () => {
      try {
        if (currentCardBlob && navigator.share && navigator.canShare) {
          const file = new File([currentCardBlob], currentCardFilename, { type: "image/png" });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: "Registro RedeRisco",
              text: currentShareText,
              files: [file]
            });
            return;
          }
        }
        if (navigator.share) {
          await navigator.share({ title: "Registro RedeRisco", text: currentShareText });
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
      // Fallback desktop/sem Web Share de arquivos: baixa a imagem e abre WhatsApp com o texto
      downloadBtn?.click();
      window.open(`https://wa.me/?text=${encodeURIComponent(currentShareText)}`, "_blank", "noopener,noreferrer");
    });
  }

  document.addEventListener("DOMContentLoaded", initWhatsAppCardModal);

  window.RedeRiscoWhatsAppCard = {
    open: openWhatsAppCardModal
  };
})();
