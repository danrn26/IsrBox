/* IsrPhoto Studio — Complete Multi-Layer Photo Editor for IsrBox (FR / EN / ES) */
(function () {
  function psT(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    if (l === 'fr') return fr;
    if (l === 'es') return es || en;
    return en;
  }

  const BLEND_MODES = [
    ['source-over', 'Normal'],
    ['multiply', 'Multiply'],
    ['screen', 'Screen'],
    ['overlay', 'Overlay'],
    ['darken', 'Darken'],
    ['lighten', 'Lighten'],
    ['color-dodge', 'Color Dodge'],
    ['color-burn', 'Color Burn'],
    ['hard-light', 'Hard Light'],
    ['soft-light', 'Soft Light'],
    ['difference', 'Difference'],
    ['luminosity', 'Luminosity'],
  ];

  const PRESET_FILTERS = [
    { id: 'none', en: 'Original', fr: 'Original', es: 'Original', adj: {} },
    { id: 'vivid', en: 'Vivid', fr: 'Vif', es: 'Intenso', adj: { contrast: 18, saturation: 36, brightness: 4 } },
    { id: 'cinema', en: 'Cinema', fr: 'Cinéma', es: 'Cine', adj: { contrast: 22, saturation: -14, warmth: -12, vignette: 35 } },
    { id: 'vintage', en: 'Vintage', fr: 'Vintage', es: 'Vintage', adj: { sepia: 45, contrast: -8, brightness: 6, warmth: 18, vignette: 30, grain: 16 } },
    { id: 'bw', en: 'B & W', fr: 'Noir & Blanc', es: 'Blanco y Negro', adj: { grayscale: 100, contrast: 12 } },
    { id: 'bw_noir', en: 'Noir High', fr: 'N&B Contraste', es: 'Noir Alto', adj: { grayscale: 100, contrast: 45, brightness: -6, vignette: 42 } },
    { id: 'sepia', en: 'Sepia', fr: 'Sépia', es: 'Sepia', adj: { sepia: 85, warmth: 14, contrast: 6 } },
    { id: 'warm', en: 'Golden Warm', fr: 'Chaud Doré', es: 'Cálido Dorado', adj: { warmth: 32, saturation: 14, brightness: 6 } },
    { id: 'cold', en: 'Arctic Cold', fr: 'Froid Polaire', es: 'Frío Polar', adj: { warmth: -34, contrast: 10, saturation: -8 } },
    { id: 'cyber', en: 'Cyberpunk', fr: 'Cyberpunk', es: 'Cyberpunk', adj: { contrast: 30, saturation: 48, hue: -25, tint: 28 } },
    { id: 'dramatic', en: 'Dramatic', fr: 'Dramatique', es: 'Dramático', adj: { contrast: 38, saturation: -22, brightness: -8, sharpen: 35, vignette: 38 } },
    { id: 'pastel', en: 'Soft Pastel', fr: 'Pastel Doux', es: 'Pastel Suave', adj: { brightness: 12, contrast: -14, saturation: -18, tint: 10 } },
    { id: 'retro70', en: 'Retro 70s', fr: 'Rétro 70s', es: 'Retro 70s', adj: { warmth: 26, sepia: 25, contrast: 12, hue: 12, grain: 22 } },
    { id: 'invert', en: 'Negative', fr: 'Négatif', es: 'Negativo', adj: { invert: 100 } },
    { id: 'poster', en: 'Posterize', fr: 'Postérisé', es: 'Posterizar', adj: { posterize: 5, contrast: 16, saturation: 20 } },
    { id: 'pixel', en: 'Pixel Art', fr: 'Pixel Art', es: 'Pixel Art', adj: { pixelate: 8 } },
  ];

  function defaultAdj() {
    return {
      brightness: 0,
      contrast: 0,
      exposure: 0,
      saturation: 0,
      hue: 0,
      warmth: 0,
      tint: 0,
      blur: 0,
      sharpen: 0,
      vignette: 0,
      grain: 0,
      sepia: 0,
      grayscale: 0,
      invert: 0,
      posterize: 0,
      pixelate: 0,
    };
  }

  function hexToRgb(hex) {
    const h = String(hex || '#000000').replace('#', '');
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.padEnd(6, '0');
    const n = parseInt(full, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('');
  }

  function clamp255(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : v);
  }

  function applySharpenImageData(imgData, amount) {
    const w = imgData.width, h = imgData.height;
    const src = new Uint8ClampedArray(imgData.data);
    const dst = imgData.data;
    const k = amount * 0.025; // 0..2.5
    if (k <= 0.01) return;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const center = src[i + c];
          const avg = (
            src[i - 4 + c] + src[i + 4 + c] +
            src[i - w * 4 + c] + src[i + w * 4 + c]
          ) * 0.25;
          dst[i + c] = clamp255(center + (center - avg) * k);
        }
      }
    }
  }

  function applyConvolutionKernel(ctx, w, h, kernel, divisor = 1, bias = 0) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const src = new Uint8ClampedArray(imgData.data);
    const dst = imgData.data;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let r = 0, g = 0, b = 0;
        let ki = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const p = ((y + ky) * w + (x + kx)) * 4;
            const kv = kernel[ki++];
            r += src[p] * kv;
            g += src[p + 1] * kv;
            b += src[p + 2] * kv;
          }
        }
        const idx = (y * w + x) * 4;
        dst[idx] = clamp255(r / divisor + bias);
        dst[idx + 1] = clamp255(g / divisor + bias);
        dst[idx + 2] = clamp255(b / divisor + bias);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function applyPixelAdjustmentsToCanvas(targetCtx, w, h, adj) {
    const needsPixel = adj.exposure !== 0 || adj.warmth !== 0 || adj.tint !== 0 ||
      adj.sharpen > 0 || adj.grain > 0 || adj.posterize > 1;
    if (adj.pixelate >= 2) {
      const block = Math.max(2, Math.min(48, Math.round(adj.pixelate)));
      const tw = Math.max(1, Math.round(w / block));
      const th = Math.max(1, Math.round(h / block));
      const tmp = document.createElement('canvas');
      tmp.width = tw;
      tmp.height = th;
      const tctx = tmp.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(targetCtx.canvas, 0, 0, tw, th);
      targetCtx.save();
      targetCtx.clearRect(0, 0, w, h);
      targetCtx.imageSmoothingEnabled = false;
      targetCtx.drawImage(tmp, 0, 0, tw, th, 0, 0, w, h);
      targetCtx.restore();
    }
    if (needsPixel) {
      const imgData = targetCtx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const expMult = Math.pow(2, (adj.exposure || 0) / 50);
      const warm = (adj.warmth || 0) * 1.1;
      const tint = (adj.tint || 0) * 0.9;
      const grainAmp = (adj.grain || 0) * 1.4;
      const levels = adj.posterize > 1 ? Math.max(2, Math.min(16, Math.round(adj.posterize))) : 0;
      const step = levels ? (255 / (levels - 1)) : 0;

      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        let r = d[i] * expMult + warm + tint * 0.45;
        let g = d[i + 1] * expMult - tint * 0.65;
        let b = d[i + 2] * expMult - warm + tint * 0.45;
        if (grainAmp > 0) {
          const n = (Math.random() - 0.5) * grainAmp;
          r += n; g += n; b += n;
        }
        if (levels) {
          r = Math.round(clamp255(r) / step) * step;
          g = Math.round(clamp255(g) / step) * step;
          b = Math.round(clamp255(b) / step) * step;
        }
        d[i] = clamp255(r);
        d[i + 1] = clamp255(g);
        d[i + 2] = clamp255(b);
      }
      if (adj.sharpen > 0) applySharpenImageData(imgData, adj.sharpen);
      targetCtx.putImageData(imgData, 0, 0);
    }
    if (adj.vignette > 0) {
      const strength = Math.min(0.92, (adj.vignette / 100) * 0.85);
      const cx = w / 2, cy = h / 2;
      const rad = Math.hypot(cx, cy);
      const grad = targetCtx.createRadialGradient(cx, cy, rad * 0.32, cx, cy, rad);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
      targetCtx.save();
      targetCtx.fillStyle = grad;
      targetCtx.fillRect(0, 0, w, h);
      targetCtx.restore();
    }
  }

  function buildCssFilterString(adj) {
    const parts = [];
    if (adj.brightness) parts.push(`brightness(${(100 + adj.brightness).toFixed(0)}%)`);
    if (adj.contrast) parts.push(`contrast(${(100 + adj.contrast).toFixed(0)}%)`);
    if (adj.saturation) parts.push(`saturate(${Math.max(0, 100 + adj.saturation).toFixed(0)}%)`);
    if (adj.hue) parts.push(`hue-rotate(${adj.hue}deg)`);
    if (adj.blur > 0) parts.push(`blur(${(adj.blur * 0.25).toFixed(2)}px)`);
    if (adj.sepia > 0) parts.push(`sepia(${adj.sepia}%)`);
    if (adj.grayscale > 0) parts.push(`grayscale(${adj.grayscale}%)`);
    if (adj.invert > 0) parts.push(`invert(${adj.invert}%)`);
    return parts.length ? parts.join(' ') : 'none';
  }

  function floodFillLayer(ctx, startX, startY, fillHex, tolerance, eraseMode = false) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sx = Math.floor(startX), sy = Math.floor(startY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const idx0 = (sy * w + sx) * 4;
    const sr = d[idx0], sg = d[idx0 + 1], sb = d[idx0 + 2], sa = d[idx0 + 3];
    const [fr, fg, fb] = hexToRgb(fillHex);
    const fa = eraseMode ? 0 : 255;
    if (!eraseMode && sr === fr && sg === fg && sb === fb && sa === fa) return;
    if (eraseMode && sa === 0) return;

    const tol = Math.round((tolerance / 100) * 255);
    const visited = new Uint8Array(w * h);
    const stack = [sx, sy];
    visited[sy * w + sx] = 1;

    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      const i = (y * w + x) * 4;
      d[i] = eraseMode ? 0 : fr;
      d[i + 1] = eraseMode ? 0 : fg;
      d[i + 2] = eraseMode ? 0 : fb;
      d[i + 3] = fa;

      const neighbors = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
      for (let k = 0; k < 4; k++) {
        const nx = neighbors[k][0], ny = neighbors[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const pos = ny * w + nx;
        if (visited[pos]) continue;
        const ni = pos * 4;
        if (
          Math.abs(d[ni] - sr) <= tol &&
          Math.abs(d[ni + 1] - sg) <= tol &&
          Math.abs(d[ni + 2] - sb) <= tol &&
          Math.abs(d[ni + 3] - sa) <= tol
        ) {
          visited[pos] = 1;
          stack.push(nx, ny);
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  let _avifSupportedCache = null;
  function supportsAvif() {
    if (_avifSupportedCache !== null) return _avifSupportedCache;
    try {
      const c = document.createElement('canvas');
      c.width = 2; c.height = 2;
      _avifSupportedCache = c.toDataURL('image/avif').startsWith('data:image/avif');
    } catch (_) {
      _avifSupportedCache = false;
    }
    return _avifSupportedCache;
  }

  function formatByteSize(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function encodeImageDataToBmpBytes(width, height, rgba) {
    const rowStride = Math.ceil((width * 3) / 4) * 4;
    const pixelBytes = rowStride * height;
    const fileSize = 54 + pixelBytes;
    const buf = new ArrayBuffer(fileSize);
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    // BITMAPFILEHEADER
    dv.setUint8(0, 0x42); dv.setUint8(1, 0x4D); // 'BM'
    dv.setUint32(2, fileSize, true);
    dv.setUint32(6, 0, true);
    dv.setUint32(10, 54, true);
    // BITMAPINFOHEADER
    dv.setUint32(14, 40, true);
    dv.setInt32(18, width, true);
    dv.setInt32(22, height, true); // positive = bottom-up
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 24, true); // 24-bit BGR
    dv.setUint32(30, 0, true);
    dv.setUint32(34, pixelBytes, true);
    dv.setInt32(38, 2835, true);
    dv.setInt32(42, 2835, true);
    dv.setUint32(46, 0, true);
    dv.setUint32(50, 0, true);
    for (let y = 0; y < height; y++) {
      const srcY = height - 1 - y;
      const dstRow = 54 + y * rowStride;
      for (let x = 0; x < width; x++) {
        const si = (srcY * width + x) * 4;
        const a = rgba[si + 3] / 255;
        const inv = 1 - a;
        const r = Math.round(rgba[si] * a + 255 * inv);
        const g = Math.round(rgba[si + 1] * a + 255 * inv);
        const b = Math.round(rgba[si + 2] * a + 255 * inv);
        const di = dstRow + x * 3;
        u8[di] = b;
        u8[di + 1] = g;
        u8[di + 2] = r;
      }
    }
    return u8;
  }

  function encodeCanvasToBmpBlob(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = encodeImageDataToBmpBytes(canvas.width, canvas.height, imgData.data);
    return new Blob([bytes], { type: 'image/bmp' });
  }

  function wrapPngBytesInIco(pngBytes, size) {
    const dim = size >= 256 ? 0 : Math.max(1, Math.min(255, size));
    const header = new Uint8Array(22);
    const dv = new DataView(header.buffer);
    // ICONDIR
    dv.setUint16(0, 0, true);
    dv.setUint16(2, 1, true); // 1 = ICO
    dv.setUint16(4, 1, true); // 1 image
    // ICONDIRENTRY
    dv.setUint8(6, dim);
    dv.setUint8(7, dim);
    dv.setUint8(8, 0);
    dv.setUint8(9, 0);
    dv.setUint16(10, 1, true);
    dv.setUint16(12, 32, true);
    dv.setUint32(14, pngBytes.byteLength, true);
    dv.setUint32(18, 22, true);
    const out = new Uint8Array(22 + pngBytes.byteLength);
    out.set(header, 0);
    out.set(pngBytes, 22);
    return out;
  }

  async function encodeCanvasToIcoBlob(canvas, size = 64) {
    const s = [16, 32, 48, 64, 128, 256].includes(Number(size)) ? Number(size) : 64;
    const sq = document.createElement('canvas');
    sq.width = s; sq.height = s;
    const sctx = sq.getContext('2d');
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    const scale = Math.min(s / canvas.width, s / canvas.height);
    const dw = Math.max(1, Math.round(canvas.width * scale));
    const dh = Math.max(1, Math.round(canvas.height * scale));
    sctx.drawImage(canvas, Math.round((s - dw) / 2), Math.round((s - dh) / 2), dw, dh);
    const pngBlob = await new Promise((resolve, reject) =>
      sq.toBlob(b => (b ? resolve(b) : reject(new Error('ICO PNG encode failed'))), 'image/png')
    );
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    return new Blob([wrapPngBytesInIco(pngBytes, s)], { type: 'image/x-icon' });
  }

  function wrapJpegBytesInPdf(jpegBytes, widthPx, heightPx) {
    const ptW = Math.max(36, Math.round((widthPx * 72 / 96) * 100) / 100);
    const ptH = Math.max(36, Math.round((heightPx * 72 / 96) * 100) / 100);
    const enc = (str) => {
      const a = new Uint8Array(str.length);
      for (let i = 0; i < str.length; i++) a[i] = str.charCodeAt(i) & 0xff;
      return a;
    };
    const chunks = [];
    let offset = 0;
    const offsets = [0];
    const pushBytes = (u8) => { chunks.push(u8); offset += u8.length; };
    const pushStr = (s) => pushBytes(enc(s));

    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    offsets.push(offset);
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets.push(offset);
    pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    offsets.push(offset);
    pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
    offsets.push(offset);
    pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');
    const contentStream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n`;
    offsets.push(offset);
    pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);
    const xrefOffset = offset;
    let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    xref += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    pushStr(xref);
    const total = chunks.reduce((acc, c) => acc + c.length, 0);
    const pdf = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) { pdf.set(c, pos); pos += c.length; }
    return pdf;
  }

  async function encodeCanvasToPdfBlob(canvas, quality = 0.88) {
    const flat = document.createElement('canvas');
    flat.width = canvas.width; flat.height = canvas.height;
    const fctx = flat.getContext('2d');
    fctx.fillStyle = '#ffffff';
    fctx.fillRect(0, 0, flat.width, flat.height);
    fctx.drawImage(canvas, 0, 0);
    const jpgBlob = await new Promise((resolve, reject) =>
      flat.toBlob(b => (b ? resolve(b) : reject(new Error('PDF JPEG encode failed'))), 'image/jpeg', quality)
    );
    const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
    return new Blob([wrapJpegBytesInPdf(jpgBytes, flat.width, flat.height)], { type: 'application/pdf' });
  }

  window._psEncoders = {
    encodeImageDataToBmpBytes,
    wrapPngBytesInIco,
    wrapJpegBytesInPdf,
    formatByteSize,
  };

  function openPhotoEditorWindow(initialShare = '', initialRel = '', initialName = '') {
    const meta = createOSWindow({
      title: psT('Photo Studio', 'Éditeur Photo', 'Editor de Fotos'),
      icon: '🎨',
      width: 1180,
      height: 740,
      type: 'photo',
      singletonKey: 'app_photo_studio'
    });
    if (initialShare && initialRel) {
      meta.sessionFile = { share: initialShare, rel: initialRel, name: initialName || '' };
      if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();
    }

    if (meta.photoApi && meta.bodyEl.hasChildNodes()) {
      if (initialShare && initialRel) {
        meta.photoApi.loadFromServer(initialShare, initialRel, initialName);
      }
      return meta;
    }

    const b = meta.bodyEl;
    b.innerHTML = `
      <div class="ps-app">
        <div class="ps-topbar">
          <div class="ps-topgroup">
            <button type="button" class="cmd-btn ps-act-new" title="${escHtml(psT('New canvas', 'Nouveau document', 'Nuevo lienzo'))}">📄 ${escHtml(psT('New', 'Nouveau', 'Nuevo'))}</button>
            <button type="button" class="cmd-btn ps-act-open-srv" title="${escHtml(psT('Open from IsrBox', 'Ouvrir depuis IsrBox', 'Abrir desde IsrBox'))}">📁 ${escHtml(psT('Open', 'Ouvrir', 'Abrir'))}</button>
            <button type="button" class="cmd-btn ps-act-photos" title="${escHtml(psT('Open Photos Gallery', 'Ouvrir la galerie Photos', 'Abrir galería Fotos'))}">🖼️ ${escHtml(psT('Photos', 'Photos', 'Fotos'))}</button>
            <button type="button" class="cmd-btn ps-act-import-pc" title="${escHtml(psT('Import image from PC', 'Importer du PC', 'Importar del PC'))}">💻 ${escHtml(psT('Import', 'Importer', 'Importar'))}</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn primary ps-act-save" title="${escHtml(psT('Save (Ctrl+S)', 'Enregistrer (Ctrl+S)', 'Guardar (Ctrl+S)'))}">💾 ${escHtml(psT('Save', 'Enregistrer', 'Guardar'))}</button>
            <button type="button" class="cmd-btn ps-act-saveas" title="${escHtml(psT('Save As / Export to IsrBox', 'Enregistrer sous...', 'Guardar como...'))}">💾+ ${escHtml(psT('Save As', 'Sous...', 'Como...'))}</button>
            <button type="button" class="cmd-btn ps-act-dl" title="${escHtml(psT('Download to PC', 'Télécharger sur PC', 'Descargar al PC'))}">⬇️</button>
            <button type="button" class="cmd-btn ps-act-conv" title="${escHtml(psT('Convert format & compress image', 'Convertir le format et compresser', 'Convertir formato y comprimir'))}">🔄 ${escHtml(psT('Convert / Compress', 'Convertir / Compresser', 'Convertir / Comprimir'))}</button>
            <button type="button" class="cmd-btn ps-act-wp" title="${escHtml(psT('Set as Desktop Wallpaper', 'Définir comme fond d\'écran', 'Usar como fondo de pantalla'))}">🖼️</button>
          </div>
          <div class="ps-topgroup">
            <button type="button" class="cmd-btn ps-act-undo" disabled title="${escHtml(psT('Undo (Ctrl+Z)', 'Annuler (Ctrl+Z)', 'Deshacer (Ctrl+Z)'))}">↩️</button>
            <button type="button" class="cmd-btn ps-act-redo" disabled title="${escHtml(psT('Redo (Ctrl+Y)', 'Rétablir (Ctrl+Y)', 'Rehacer (Ctrl+Y)'))}">↪️</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn ps-act-compare" title="${escHtml(psT('Hold/Toggle Before/After', 'Comparer Avant / Après', 'Comparar Antes / Después'))}">👁️ ${escHtml(psT('Before/After', 'Avant/Après', 'Antes/Después'))}</button>
            <button type="button" class="cmd-btn ps-act-auto" title="${escHtml(psT('Auto-enhance levels & contrast', 'Amélioration automatique', 'Mejora automática'))}">✨ ${escHtml(psT('Auto', 'Auto', 'Auto'))}</button>
          </div>
        </div>

        <div class="ps-optbar"></div>

        <div class="ps-workspace">
          <div class="ps-tools">
            <button type="button" class="ps-tool-btn active" data-tool="move" title="${escHtml(psT('Move Layer (V)', 'Déplacer le calque (V)', 'Mover capa (V)'))}">✋</button>
            <button type="button" class="ps-tool-btn" data-tool="crop" title="${escHtml(psT('Crop (C)', 'Recadrer (C)', 'Recortar (C)'))}">✂️</button>
            <div class="ps-tool-sep"></div>
            <button type="button" class="ps-tool-btn" data-tool="brush" title="${escHtml(psT('Brush (B)', 'Pinceau (B)', 'Pincel (B)'))}">🖌️</button>
            <button type="button" class="ps-tool-btn" data-tool="eraser" title="${escHtml(psT('Eraser (E)', 'Gomme (E)', 'Borrador (E)'))}">🧽</button>
            <button type="button" class="ps-tool-btn" data-tool="clone" title="${escHtml(psT('Clone Stamp (H) — Alt+Click source', 'Tampon de duplication (H) — Alt+Clic source', 'Tampón clonar (H) — Alt+Clic origen'))}">🩹</button>
            <button type="button" class="ps-tool-btn" data-tool="retouch" title="${escHtml(psT('Blur / Pixelate Brush (K)', 'Pinceau Flou / Mosaïque (K)', 'Pincel Desenfoque / Mosaico (K)'))}">💧</button>
            <div class="ps-tool-sep"></div>
            <button type="button" class="ps-tool-btn" data-tool="fill" title="${escHtml(psT('Paint Bucket (G)', 'Pot de peinture (G)', 'Bote de pintura (G)'))}">🪣</button>
            <button type="button" class="ps-tool-btn" data-tool="gradient" title="${escHtml(psT('Gradient (D)', 'Dégradé (D)', 'Degradado (D)'))}">🌈</button>
            <button type="button" class="ps-tool-btn" data-tool="wand" title="${escHtml(psT('Magic Eraser / Remove Color (W)', 'Gomme magique / Supprimer couleur (W)', 'Borrador mágico / Quitar color (W)'))}">🪄</button>
            <button type="button" class="ps-tool-btn" data-tool="eyedropper" title="${escHtml(psT('Eyedropper (I)', 'Pipette (I)', 'Cuentagotas (I)'))}">💉</button>
            <div class="ps-tool-sep"></div>
            <button type="button" class="ps-tool-btn" data-tool="line" title="${escHtml(psT('Line / Arrow (L)', 'Ligne / Flèche (L)', 'Línea / Flecha (L)'))}">📏</button>
            <button type="button" class="ps-tool-btn" data-tool="rect" title="${escHtml(psT('Rectangle (R)', 'Rectangle (R)', 'Rectángulo (R)'))}">▭</button>
            <button type="button" class="ps-tool-btn" data-tool="ellipse" title="${escHtml(psT('Ellipse / Circle (O)', 'Ellipse / Cercle (O)', 'Elipse / Círculo (O)'))}">◯</button>
            <button type="button" class="ps-tool-btn" data-tool="text" title="${escHtml(psT('Text (T)', 'Texte (T)', 'Texto (T)'))}">🔤</button>
            <div class="ps-tool-sep"></div>
            <div class="ps-swatches" title="${escHtml(psT('Primary / Secondary Colors (X to swap)', 'Couleurs Principale / Secondaire (X inverser)', 'Colores Primario / Secundario (X invertir)'))}">
              <input type="color" class="ps-sw-fg" value="#ff3b30">
              <input type="color" class="ps-sw-bg" value="#ffffff">
              <button type="button" class="ps-sw-swap">⇄</button>
            </div>
          </div>

          <div class="ps-viewport">
            <div class="ps-stage-wrap">
              <canvas class="ps-canvas-main"></canvas>
              <canvas class="ps-canvas-overlay"></canvas>
            </div>
          </div>

          <aside class="ps-inspector">
            <div class="ps-insp-tabs">
              <button type="button" class="ps-insp-tab active" data-pane="adjust">🎚️ ${escHtml(psT('Adjust', 'Réglages', 'Ajustes'))}</button>
              <button type="button" class="ps-insp-tab" data-pane="filters">✨ ${escHtml(psT('Filters', 'Filtres', 'Filtros'))}</button>
              <button type="button" class="ps-insp-tab" data-pane="layers">🗂️ ${escHtml(psT('Layers', 'Calques', 'Capas'))}</button>
              <button type="button" class="ps-insp-tab" data-pane="transform">📐 ${escHtml(psT('Image', 'Image', 'Imagen'))}</button>
            </div>
            <div class="ps-insp-body">
              <div class="ps-pane active" data-pane="adjust">
                <div class="ps-hist-box">
                  <canvas class="ps-hist-canvas" width="240" height="64"></canvas>
                </div>
                <div class="ps-sliders-list"></div>
                <div class="ps-btn-grid">
                  <button type="button" class="cmd-btn primary ps-adj-commit">✅ ${escHtml(psT('Apply to Layer', 'Appliquer', 'Aplicar'))}</button>
                  <button type="button" class="cmd-btn ps-adj-reset">🔄 ${escHtml(psT('Reset', 'Réinitialiser', 'Restablecer'))}</button>
                </div>
              </div>

              <div class="ps-pane" data-pane="filters">
                <div class="ps-section-title">${escHtml(psT('Preset Styles', 'Filtres rapides', 'Filtros rápidos'))}</div>
                <div class="ps-filter-grid"></div>
                <div class="ps-section-card" style="margin-top:4px">
                  <div class="ps-section-title">${escHtml(psT('Special Effects (Direct)', 'Effets spéciaux (Direct)', 'Efectos especiales (Directo)'))}</div>
                  <div class="ps-btn-grid">
                    <button type="button" class="cmd-btn ps-fx-emboss">🗿 ${escHtml(psT('Emboss', 'Relief', 'Relieve'))}</button>
                    <button type="button" class="cmd-btn ps-fx-edge">✏️ ${escHtml(psT('Edge Sketch', 'Contours', 'Contornos'))}</button>
                    <button type="button" class="cmd-btn ps-fx-sharpen-hard">🔪 ${escHtml(psT('Crisp +', 'Netteté +', 'Nitidez +'))}</button>
                    <button type="button" class="cmd-btn ps-fx-denoise">🫧 ${escHtml(psT('Soften', 'Adoucir', 'Suavizar'))}</button>
                  </div>
                </div>
              </div>

              <div class="ps-pane" data-pane="layers">
                <div class="ps-layer-controls">
                  <button type="button" class="cmd-btn ps-lay-add" title="${escHtml(psT('New transparent layer', 'Nouveau calque', 'Nueva capa'))}">➕</button>
                  <button type="button" class="cmd-btn ps-lay-img" title="${escHtml(psT('Import image as layer', 'Importer image en calque', 'Importar imagen como capa'))}">🖼️</button>
                  <button type="button" class="cmd-btn ps-lay-dup" title="${escHtml(psT('Duplicate layer', 'Dupliquer', 'Duplicar'))}">📋</button>
                  <button type="button" class="cmd-btn ps-lay-up" title="${escHtml(psT('Move up', 'Monter', 'Subir'))}">⬆️</button>
                  <button type="button" class="cmd-btn ps-lay-down" title="${escHtml(psT('Move down', 'Descendre', 'Bajar'))}">⬇️</button>
                  <button type="button" class="cmd-btn ps-lay-merge" title="${escHtml(psT('Merge down', 'Fusionner', 'Combinar'))}">🔗</button>
                  <button type="button" class="cmd-btn danger-txt ps-lay-del" title="${escHtml(psT('Delete layer', 'Supprimer calque', 'Eliminar capa'))}">🗑️</button>
                </div>
                <div class="ps-section-card">
                  <div class="ps-slider-row">
                    <div class="ps-slider-head"><span>${escHtml(psT('Layer Opacity', 'Opacité du calque', 'Opacidad de capa'))}</span><span class="ps-lay-op-val">100%</span></div>
                    <input type="range" class="ps-lay-op" min="0" max="100" value="100">
                  </div>
                  <label style="font-size:.75rem;color:var(--win-muted);display:flex;flex-direction:column;gap:4px">
                    ${escHtml(psT('Blend Mode', 'Mode de fusion', 'Modo de fusión'))}
                    <select class="ps-lay-blend">${BLEND_MODES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
                  </label>
                </div>
                <div class="ps-layer-list"></div>
                <button type="button" class="cmd-btn ps-lay-flatten" style="width:100%;justify-content:center">🥞 ${escHtml(psT('Flatten All Layers', 'Aplatir tous les calques', 'Acoplar todas las capas'))}</button>
              </div>

              <div class="ps-pane" data-pane="transform">
                <div class="ps-section-card">
                  <div class="ps-section-title">${escHtml(psT('Rotate & Flip', 'Rotation & Miroir', 'Rotar y Voltear'))}</div>
                  <div class="ps-btn-grid">
                    <button type="button" class="cmd-btn ps-tr-rotl">↺ -90°</button>
                    <button type="button" class="cmd-btn ps-tr-rotr">↻ +90°</button>
                    <button type="button" class="cmd-btn ps-tr-fliph">⇄ ${escHtml(psT('Flip H', 'Miroir H', 'Voltear H'))}</button>
                    <button type="button" class="cmd-btn ps-tr-flipv">⇅ ${escHtml(psT('Flip V', 'Miroir V', 'Voltear V'))}</button>
                  </div>
                  <div class="ps-slider-row">
                    <div class="ps-slider-head"><span>${escHtml(psT('Straighten Angle', 'Redresser (angle)', 'Enderezar ángulo'))}</span><span class="ps-tr-ang-val">0°</span></div>
                    <input type="range" class="ps-tr-ang" min="-45" max="45" value="0">
                  </div>
                  <button type="button" class="cmd-btn ps-tr-apply-ang">✅ ${escHtml(psT('Apply Angle', 'Appliquer l\'angle', 'Aplicar ángulo'))}</button>
                </div>

                <div class="ps-section-card">
                  <div class="ps-section-title">${escHtml(psT('Resize Image', 'Redimensionner l\'image', 'Redimensionar imagen'))}</div>
                  <div class="ps-inline-pair">
                    <label>${escHtml(psT('Width (px)', 'Largeur (px)', 'Ancho (px)'))}<input type="number" class="ps-rs-w" min="16" max="8192" value="1280"></label>
                    <label>${escHtml(psT('Height (px)', 'Hauteur (px)', 'Alto (px)'))}<input type="number" class="ps-rs-h" min="16" max="8192" value="800"></label>
                  </div>
                  <label style="display:flex;align-items:center;gap:6px;font-size:.76rem;cursor:pointer">
                    <input type="checkbox" class="ps-rs-lock" checked> ${escHtml(psT('Keep aspect ratio', 'Conserver les proportions', 'Mantener proporción'))}
                  </label>
                  <div class="ps-btn-grid">
                    <button type="button" class="cmd-btn primary ps-rs-apply">📐 ${escHtml(psT('Resize', 'Redimensionner', 'Redimensionar'))}</button>
                    <button type="button" class="cmd-btn ps-tr-trim">✂️ ${escHtml(psT('Trim Alpha', 'Rogner vide', 'Recortar vacío'))}</button>
                  </div>
                </div>

                <div class="ps-section-card">
                  <div class="ps-section-title">${escHtml(psT('Export Format & Quality', 'Format & Qualité d\'export', 'Formato y Calidad'))}</div>
                  <div class="ps-inline-pair">
                    <label>${escHtml(psT('Format', 'Format', 'Formato'))}
                      <select class="ps-exp-fmt">
                        <option value="image/png">PNG (Lossless)</option>
                        <option value="image/jpeg">JPEG (Photo)</option>
                        <option value="image/webp">WebP (Modern)</option>
                      </select>
                    </label>
                    <label>${escHtml(psT('Quality', 'Qualité', 'Calidad'))} (<span class="ps-exp-qval">92%</span>)
                      <input type="range" class="ps-exp-q" min="10" max="100" value="92">
                    </label>
                  </div>
                  <button type="button" class="cmd-btn primary ps-open-conv-side" style="width:100%;justify-content:center">🔄 ${escHtml(psT('Convert Format & Compress…', 'Convertir & Compresser…', 'Convertir y Comprimir…'))}</button>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <div class="ps-statusbar">
          <div class="ps-status-group">
            <span class="ps-st-file">${escHtml(psT('Untitled', 'Sans titre', 'Sin título'))}</span>
            <span class="ps-st-dims">1280 × 800 px</span>
            <span class="ps-st-xy">X: — Y: —</span>
            <span class="ps-st-layer"></span>
          </div>
          <div class="ps-zoom-btns">
            <button type="button" class="ps-z-out">−</button>
            <span class="ps-z-lbl" style="min-width:44px;text-align:center">100%</span>
            <button type="button" class="ps-z-in">+</button>
            <button type="button" class="ps-z-fit">${escHtml(psT('Fit', 'Ajuster', 'Ajustar'))}</button>
            <button type="button" class="ps-z-100">100%</button>
          </div>
        </div>

        <input type="file" class="ps-file-input" accept="image/*" style="display:none">
        <input type="file" class="ps-layer-file-input" accept="image/*" style="display:none">

        <div class="ps-modal-backdrop ps-new-modal">
          <div class="ps-modal-card">
            <h4>📄 ${escHtml(psT('New Blank Image', 'Nouvelle image vierge', 'Nueva imagen en blanco'))}</h4>
            <div class="ps-preset-chips">
              <button type="button" class="ps-chip" data-pw="1920" data-ph="1080">1920×1080 HD</button>
              <button type="button" class="ps-chip" data-pw="1280" data-ph="720">1280×720</button>
              <button type="button" class="ps-chip" data-pw="1080" data-ph="1080">1080×1080 1:1</button>
              <button type="button" class="ps-chip" data-pw="1080" data-ph="1920">1080×1920 Story</button>
              <button type="button" class="ps-chip" data-pw="800" data-ph="600">800×600</button>
            </div>
            <div class="ps-inline-pair">
              <label>${escHtml(psT('Width (px)', 'Largeur (px)', 'Ancho (px)'))}<input type="number" class="ps-new-w" min="16" max="8192" value="1280"></label>
              <label>${escHtml(psT('Height (px)', 'Hauteur (px)', 'Alto (px)'))}<input type="number" class="ps-new-h" min="16" max="8192" value="800"></label>
            </div>
            <label style="font-size:.78rem;color:var(--win-muted);display:flex;flex-direction:column;gap:4px">
              ${escHtml(psT('Background', 'Arrière-plan', 'Fondo'))}
              <select class="ps-new-bg">
                <option value="transparent">${escHtml(psT('Transparent', 'Transparent', 'Transparente'))}</option>
                <option value="#ffffff" selected>${escHtml(psT('White', 'Blanc', 'Blanco'))}</option>
                <option value="#111827">${escHtml(psT('Dark', 'Noir', 'Oscuro'))}</option>
              </select>
            </label>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">
              <button type="button" class="btn-win sec ps-new-cancel">${escHtml(psT('Cancel', 'Annuler', 'Cancelar'))}</button>
              <button type="button" class="btn-win ps-new-ok">${escHtml(psT('Create', 'Créer', 'Crear'))}</button>
            </div>
          </div>
        </div>

        <div class="ps-modal-backdrop ps-conv-modal">
          <div class="ps-modal-card ps-conv-card">
            <h4>🔄 ${escHtml(psT('Convert Format & Compress Image', 'Convertir & Compresser l\'image', 'Convertir y Comprimir imagen'))}</h4>
            <div class="ps-section-title">${escHtml(psT('Output Format', 'Format de sortie', 'Formato de salida'))}</div>
            <div class="ps-conv-fmt-grid">
              <button type="button" class="ps-conv-fmt-btn active" data-fmt="image/webp">WebP<small>${escHtml(psT('Modern', 'Moderne', 'Moderno'))}</small></button>
              <button type="button" class="ps-conv-fmt-btn" data-fmt="image/jpeg">JPEG<small>${escHtml(psT('Photo', 'Photo', 'Foto'))}</small></button>
              <button type="button" class="ps-conv-fmt-btn" data-fmt="image/png">PNG<small>${escHtml(psT('Lossless', 'Sans perte', 'Sin pérdida'))}</small></button>
              <button type="button" class="ps-conv-fmt-btn ps-conv-avif-btn" data-fmt="image/avif">AVIF<small>${escHtml(psT('Ultra-light', 'Ultra-léger', 'Ultraligero'))}</small></button>
              <button type="button" class="ps-conv-fmt-btn" data-fmt="image/bmp">BMP<small>Bitmap 24b</small></button>
              <button type="button" class="ps-conv-fmt-btn" data-fmt="image/x-icon">ICO<small>Favicon</small></button>
              <button type="button" class="ps-conv-fmt-btn" data-fmt="application/pdf">PDF<small>1 page</small></button>
            </div>

            <div class="ps-section-card ps-conv-q-box">
              <div class="ps-slider-row">
                <div class="ps-slider-head">
                  <span>${escHtml(psT('Compression Quality', 'Qualité de compression', 'Calidad de compresión'))}</span>
                  <span class="ps-conv-qval">80%</span>
                </div>
                <input type="range" class="ps-conv-q" min="10" max="100" value="80">
              </div>
              <div class="ps-preset-chips">
                <button type="button" class="ps-chip ps-conv-qpreset" data-q="95">${escHtml(psT('Max 95%', 'Max 95%', 'Máx 95%'))}</button>
                <button type="button" class="ps-chip ps-conv-qpreset active" data-q="80">${escHtml(psT('Web 80%', 'Web 80%', 'Web 80%'))}</button>
                <button type="button" class="ps-chip ps-conv-qpreset" data-q="60">${escHtml(psT('Compact 60%', 'Compact 60%', 'Compacto 60%'))}</button>
                <button type="button" class="ps-chip ps-conv-qpreset" data-q="35">${escHtml(psT('Light 35%', 'Léger 35%', 'Ligero 35%'))}</button>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px">
                <label style="display:inline-flex;align-items:center;gap:6px;font-size:.76rem;cursor:pointer">
                  <input type="checkbox" class="ps-conv-target-en"> 🎯 ${escHtml(psT('Auto-compress under max size (KB):', 'Auto-compresser sous une taille max (Ko) :', 'Autocomprimir bajo tamaño máx (KB):'))}
                </label>
                <input type="number" class="ps-conv-target-kb" min="10" max="50000" value="250" style="width:92px" disabled>
              </div>
            </div>

            <div class="ps-section-card ps-conv-ico-box" style="display:none">
              <div class="ps-section-title">${escHtml(psT('Icon Size (ICO)', 'Taille d\'icône (ICO)', 'Tamaño de icono (ICO)'))}</div>
              <div class="ps-preset-chips">
                <button type="button" class="ps-chip ps-conv-icosz" data-sz="16">16×16</button>
                <button type="button" class="ps-chip ps-conv-icosz" data-sz="32">32×32</button>
                <button type="button" class="ps-chip ps-conv-icosz" data-sz="48">48×48</button>
                <button type="button" class="ps-chip ps-conv-icosz active" data-sz="64">64×64</button>
                <button type="button" class="ps-chip ps-conv-icosz" data-sz="128">128×128</button>
                <button type="button" class="ps-chip ps-conv-icosz" data-sz="256">256×256</button>
              </div>
            </div>

            <div class="ps-section-card ps-conv-scale-box">
              <div class="ps-inline-pair">
                <label>${escHtml(psT('Resize / Downscale', 'Redimensionner (compression)', 'Redimensionar'))}
                  <select class="ps-conv-scale">
                    <option value="0">${escHtml(psT('Keep original size', 'Conserver la taille originale', 'Mantener tamaño original'))}</option>
                    <option value="1920">Max 1920 px (Full HD)</option>
                    <option value="1280">Max 1280 px (HD / Web)</option>
                    <option value="800">Max 800 px (Email / Blog)</option>
                    <option value="640">Max 640 px (Miniature)</option>
                    <option value="custom">${escHtml(psT('Custom max width…', 'Largeur max personnalisée…', 'Ancho máx personalizado…'))}</option>
                  </select>
                </label>
                <label class="ps-conv-custom-w-wrap" style="opacity:.45">${escHtml(psT('Custom Max Width (px)', 'Largeur max (px)', 'Ancho máx (px)'))}
                  <input type="number" class="ps-conv-custom-w" min="32" max="8192" value="1024" disabled>
                </label>
              </div>
            </div>

            <div class="ps-conv-stats">
              <img class="ps-conv-thumb" alt="">
              <div style="display:flex;flex-direction:column;gap:2px;font-size:.77rem">
                <div><strong class="ps-conv-out-fmt">WEBP</strong> • <span class="ps-conv-out-dims">—</span></div>
                <div style="color:var(--win-muted)">${escHtml(psT('Reference PNG:', 'PNG réf. :', 'PNG ref.:'))} <strong class="ps-conv-orig-sz">—</strong> → <strong class="ps-conv-new-sz" style="color:var(--win-text)">—</strong></div>
                <div class="ps-conv-note" style="font-size:.71rem;color:var(--win-muted)"></div>
              </div>
              <span class="ps-conv-badge ps-conv-pct">—</span>
            </div>

            <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:2px">
              <button type="button" class="btn-win sec ps-conv-close">${escHtml(psT('Close', 'Fermer', 'Cerrar'))}</button>
              <button type="button" class="btn-win sec ps-conv-dl">⬇️ ${escHtml(psT('Download', 'Télécharger', 'Descargar'))}</button>
              <button type="button" class="btn-win ps-conv-save">💾 ${escHtml(psT('Save to IsrBox', 'Enregistrer sur IsrBox', 'Guardar en IsrBox'))}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    // DOM references
    const mainCanvas = b.querySelector('.ps-canvas-main');
    const mainCtx = mainCanvas.getContext('2d', { willReadFrequently: true });
    const overlayCanvas = b.querySelector('.ps-canvas-overlay');
    const overlayCtx = overlayCanvas.getContext('2d');
    const stageWrap = b.querySelector('.ps-stage-wrap');
    const viewport = b.querySelector('.ps-viewport');
    const optBar = b.querySelector('.ps-optbar');
    const histCanvas = b.querySelector('.ps-hist-canvas');
    const histCtx = histCanvas.getContext('2d');
    const slidersBox = b.querySelector('.ps-sliders-list');
    const filterGrid = b.querySelector('.ps-filter-grid');
    const layerListEl = b.querySelector('.ps-layer-list');
    const fgInput = b.querySelector('.ps-sw-fg');
    const bgInput = b.querySelector('.ps-sw-bg');
    const fileInput = b.querySelector('.ps-file-input');
    const layerFileInput = b.querySelector('.ps-layer-file-input');

    // Document & editor state
    const doc = {
      width: 1280,
      height: 800,
      layers: [],
      activeLayerIdx: 0,
      adj: defaultAdj(),
      activeFilter: 'none',
      fileShare: '',
      fileRel: '',
      fileName: '',
      dirty: false,
      zoom: 1,
      compareBefore: false,
      originalSnapshot: null, // dataURL or canvas of first loaded image for Before/After
      history: [],
      historyIdx: -1,
      layerSeq: 1,
    };

    const toolState = {
      tool: 'move',
      brushSize: 18,
      brushOpacity: 100,
      brushSoftness: 0,
      retouchMode: 'blur', // 'blur' | 'pixelate'
      tolerance: 32,
      gradientType: 'linear',
      shapeFill: false,
      shapeStroke: true,
      lineArrow: false,
      textContent: psT('Your text', 'Votre texte', 'Tu texto'),
      textFont: 'Segoe UI, sans-serif',
      textSize: 48,
      textBold: true,
      textItalic: false,
      textOutline: true,
      cropRatio: 'free',
      cropRect: null,
      cloneSrc: null,
      cloneOffset: null,
    };

    function createLayerCanvas(w, h) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }

    function makeLayer(name, w, h, fillBg = 'transparent') {
      const canvas = createLayerCanvas(w, h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (fillBg && fillBg !== 'transparent') {
        ctx.fillStyle = fillBg;
        ctx.fillRect(0, 0, w, h);
      }
      return {
        id: 'lay_' + (doc.layerSeq++),
        name,
        canvas,
        ctx,
        visible: true,
        opacity: 1,
        blend: 'source-over',
        x: 0,
        y: 0,
      };
    }

    function getActiveLayer() {
      if (!doc.layers.length) return null;
      doc.activeLayerIdx = Math.max(0, Math.min(doc.layers.length - 1, doc.activeLayerIdx));
      return doc.layers[doc.activeLayerIdx];
    }

    function freeLayerCanvases(layers) {
      if (!Array.isArray(layers)) return;
      for (const l of layers) {
        if (l && l.canvas) { l.canvas.width = 0; l.canvas.height = 0; }
      }
    }

    function snapshotPixelBytes(snap) {
      if (!snap || !Array.isArray(snap.layers)) return 0;
      let bytes = 0;
      for (const l of snap.layers) {
        if (l && l.canvas) bytes += (l.canvas.width || 0) * (l.canvas.height || 0) * 4;
      }
      return bytes;
    }

    function cloneDocSnapshot() {
      return {
        width: doc.width,
        height: doc.height,
        activeLayerIdx: doc.activeLayerIdx,
        adj: { ...doc.adj },
        activeFilter: doc.activeFilter,
        layers: doc.layers.map(l => {
          const c = createLayerCanvas(l.canvas.width, l.canvas.height);
          c.getContext('2d').drawImage(l.canvas, 0, 0);
          return {
            id: l.id, name: l.name, canvas: c, ctx: c.getContext('2d', { willReadFrequently: true }),
            visible: l.visible, opacity: l.opacity, blend: l.blend, x: l.x, y: l.y
          };
        })
      };
    }

    const MAX_HISTORY_BYTES = 240 * 1024 * 1024; // 240 MB RGBA pixel budget
    function pushHistory() {
      const discarded = doc.history.slice(doc.historyIdx + 1);
      discarded.forEach(s => freeLayerCanvases(s.layers));
      doc.history = doc.history.slice(0, doc.historyIdx + 1);
      doc.history.push(cloneDocSnapshot());
      let totalBytes = doc.history.reduce((acc, s) => acc + snapshotPixelBytes(s), 0);
      while (doc.history.length > 28 || (doc.history.length > 3 && totalBytes > MAX_HISTORY_BYTES)) {
        const old = doc.history.shift();
        totalBytes -= snapshotPixelBytes(old);
        freeLayerCanvases(old.layers);
      }
      doc.historyIdx = doc.history.length - 1;
      doc.dirty = true;
      updateHistoryButtons();
    }

    function restoreHistory(idx) {
      if (idx < 0 || idx >= doc.history.length) return;
      const snap = doc.history[idx];
      doc.historyIdx = idx;
      doc.width = snap.width;
      doc.height = snap.height;
      doc.activeLayerIdx = snap.activeLayerIdx;
      doc.adj = { ...snap.adj };
      doc.activeFilter = snap.activeFilter;
      freeLayerCanvases(doc.layers);
      doc.layers = snap.layers.map(l => {
        const c = createLayerCanvas(l.canvas.width, l.canvas.height);
        c.getContext('2d').drawImage(l.canvas, 0, 0);
        return {
          id: l.id, name: l.name, canvas: c, ctx: c.getContext('2d', { willReadFrequently: true }),
          visible: l.visible, opacity: l.opacity, blend: l.blend, x: l.x, y: l.y
        };
      });
      syncSlidersUI();
      syncFilterButtonsUI();
      syncDimsInputs();
      renderLayerList();
      renderComposite(true);
      updateHistoryButtons();
    }

    function updateHistoryButtons() {
      b.querySelector('.ps-act-undo').disabled = doc.historyIdx <= 0;
      b.querySelector('.ps-act-redo').disabled = doc.historyIdx >= doc.history.length - 1;
    }

    function updateStatusBar() {
      const fname = doc.fileName || psT('Untitled', 'Sans titre', 'Sin título');
      const fullTitle = `${psT('Photo Studio', 'Éditeur Photo', 'Editor de Fotos')} — ${fname}${doc.dirty ? ' *' : ''}`;
      meta.titleEl.textContent = fullTitle;
      meta.taskLabelEl.textContent = fullTitle;
      b.querySelector('.ps-st-file').textContent = doc.fileRel ? `${doc.fileShare}/${doc.fileRel}` : fname;
      b.querySelector('.ps-st-dims').textContent = `${doc.width} × ${doc.height} px`;
      const lay = getActiveLayer();
      b.querySelector('.ps-st-layer').textContent = lay ? `🗂️ ${lay.name}` : '';
      b.querySelector('.ps-z-lbl').textContent = Math.round(doc.zoom * 100) + '%';
    }

    function syncDimsInputs() {
      b.querySelector('.ps-rs-w').value = doc.width;
      b.querySelector('.ps-rs-h').value = doc.height;
      mainCanvas.width = doc.width;
      mainCanvas.height = doc.height;
      overlayCanvas.width = doc.width;
      overlayCanvas.height = doc.height;
      applyZoomCSS();
      updateStatusBar();
    }

    function applyZoomCSS() {
      const dispW = Math.max(1, Math.round(doc.width * doc.zoom));
      const dispH = Math.max(1, Math.round(doc.height * doc.zoom));
      mainCanvas.style.width = dispW + 'px';
      mainCanvas.style.height = dispH + 'px';
      overlayCanvas.style.width = dispW + 'px';
      overlayCanvas.style.height = dispH + 'px';
      stageWrap.style.width = dispW + 'px';
      stageWrap.style.height = dispH + 'px';
      b.querySelector('.ps-z-lbl').textContent = Math.round(doc.zoom * 100) + '%';
    }

    function fitZoom() {
      const rect = viewport.getBoundingClientRect();
      const availW = Math.max(120, (rect.width || 720) - 48);
      const availH = Math.max(120, (rect.height || 520) - 48);
      doc.zoom = Math.max(0.1, Math.min(2, Math.min(availW / doc.width, availH / doc.height)));
      applyZoomCSS();
    }

    function renderCompositeTo(targetCtx, w, h, includeAdj = true) {
      targetCtx.save();
      targetCtx.clearRect(0, 0, w, h);
      if (includeAdj) {
        targetCtx.filter = buildCssFilterString(doc.adj);
      } else {
        targetCtx.filter = 'none';
      }
      for (const l of doc.layers) {
        if (!l.visible) continue;
        targetCtx.save();
        targetCtx.globalAlpha = l.opacity;
        targetCtx.globalCompositeOperation = l.blend || 'source-over';
        targetCtx.drawImage(l.canvas, l.x, l.y);
        targetCtx.restore();
      }
      targetCtx.restore();
      if (includeAdj) {
        applyPixelAdjustmentsToCanvas(targetCtx, w, h, doc.adj);
      }
    }

    let histTimer = null;
    function scheduleHistogram() {
      clearTimeout(histTimer);
      histTimer = setTimeout(drawHistogram, 90);
    }

    function drawHistogram() {
      try {
        const hw = histCanvas.width, hh = histCanvas.height;
        histCtx.clearRect(0, 0, hw, hh);
        // Downsample to max 200px wide for instant histogram calculation
        const sw = Math.min(200, doc.width);
        const sh = Math.max(1, Math.round((doc.height / doc.width) * sw));
        const tmp = document.createElement('canvas');
        tmp.width = sw; tmp.height = sh;
        const tctx = tmp.getContext('2d', { willReadFrequently: true });
        tctx.drawImage(mainCanvas, 0, 0, sw, sh);
        const data = tctx.getImageData(0, 0, sw, sh).data;
        const rB = new Uint32Array(64), gB = new Uint32Array(64), bB = new Uint32Array(64);
        let maxV = 1;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 10) continue;
          const rb = data[i] >> 2, gb = data[i + 1] >> 2, bb = data[i + 2] >> 2;
          if (++rB[rb] > maxV) maxV = rB[rb];
          if (++gB[gb] > maxV) maxV = gB[gb];
          if (++bB[bb] > maxV) maxV = bB[bb];
        }
        const drawChannel = (bins, color) => {
          histCtx.fillStyle = color;
          histCtx.beginPath();
          histCtx.moveTo(0, hh);
          for (let i = 0; i < 64; i++) {
            const x = (i / 63) * hw;
            const y = hh - (bins[i] / maxV) * (hh - 4);
            histCtx.lineTo(x, y);
          }
          histCtx.lineTo(hw, hh);
          histCtx.closePath();
          histCtx.fill();
        };
        histCtx.globalCompositeOperation = 'lighter';
        drawChannel(rB, 'rgba(239,68,68,0.55)');
        drawChannel(gB, 'rgba(34,197,94,0.55)');
        drawChannel(bB, 'rgba(59,130,246,0.55)');
        histCtx.globalCompositeOperation = 'source-over';
      } catch (e) {}
    }

    function renderComposite(withHist = false) {
      if (doc.compareBefore && doc.originalSnapshot) {
        mainCtx.clearRect(0, 0, doc.width, doc.height);
        mainCtx.drawImage(doc.originalSnapshot, 0, 0, doc.width, doc.height);
      } else {
        renderCompositeTo(mainCtx, doc.width, doc.height, true);
      }
      renderOverlay();
      updateStatusBar();
      if (withHist) scheduleHistogram();
    }

    function renderOverlay() {
      overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
      if (toolState.tool === 'crop' && toolState.cropRect) {
        const { x, y, w, h } = toolState.cropRect;
        overlayCtx.save();
        overlayCtx.fillStyle = 'rgba(0,0,0,0.52)';
        overlayCtx.fillRect(0, 0, doc.width, doc.height);
        overlayCtx.clearRect(x, y, w, h);
        overlayCtx.strokeStyle = '#60cdff';
        overlayCtx.lineWidth = Math.max(1.5, 2 / doc.zoom);
        overlayCtx.strokeRect(x, y, w, h);
        // Rule of thirds guides
        overlayCtx.strokeStyle = 'rgba(255,255,255,0.45)';
        overlayCtx.lineWidth = Math.max(0.8, 1 / doc.zoom);
        for (let i = 1; i <= 2; i++) {
          overlayCtx.beginPath();
          overlayCtx.moveTo(x + (w * i) / 3, y);
          overlayCtx.lineTo(x + (w * i) / 3, y + h);
          overlayCtx.moveTo(x, y + (h * i) / 3);
          overlayCtx.lineTo(x + w, y + (h * i) / 3);
          overlayCtx.stroke();
        }
        overlayCtx.restore();
      }
      if (toolState.tool === 'clone' && toolState.cloneSrc) {
        const { x, y } = toolState.cloneSrc;
        const r = Math.max(5, toolState.brushSize / 2);
        overlayCtx.save();
        overlayCtx.strokeStyle = '#60cdff';
        overlayCtx.lineWidth = Math.max(1.5, 1.5 / doc.zoom);
        overlayCtx.beginPath();
        overlayCtx.arc(x, y, r, 0, Math.PI * 2);
        overlayCtx.moveTo(x - r - 4, y); overlayCtx.lineTo(x + r + 4, y);
        overlayCtx.moveTo(x, y - r - 4); overlayCtx.lineTo(x, y + r + 4);
        overlayCtx.stroke();
        overlayCtx.restore();
      }
    }

    // Build adjustment sliders
    const SLIDER_DEFS = [
      { key: 'brightness', en: 'Brightness', fr: 'Luminosité', es: 'Brillo', min: -100, max: 100 },
      { key: 'contrast', en: 'Contrast', fr: 'Contraste', es: 'Contraste', min: -100, max: 100 },
      { key: 'exposure', en: 'Exposure', fr: 'Exposition', es: 'Exposición', min: -100, max: 100 },
      { key: 'saturation', en: 'Saturation', fr: 'Saturation', es: 'Saturación', min: -100, max: 100 },
      { key: 'warmth', en: 'Temperature', fr: 'Température', es: 'Temperatura', min: -100, max: 100 },
      { key: 'tint', en: 'Tint', fr: 'Teinte M/V', es: 'Matiz M/V', min: -100, max: 100 },
      { key: 'hue', en: 'Hue Rotate', fr: 'Rotation teinte', es: 'Tono', min: -180, max: 180, unit: '°' },
      { key: 'sharpen', en: 'Sharpen', fr: 'Netteté', es: 'Nitidez', min: 0, max: 100 },
      { key: 'blur', en: 'Blur', fr: 'Flou', es: 'Desenfoque', min: 0, max: 100 },
      { key: 'vignette', en: 'Vignette', fr: 'Vignette', es: 'Viñeta', min: 0, max: 100 },
      { key: 'grain', en: 'Film Grain', fr: 'Grain', es: 'Grano', min: 0, max: 100 },
      { key: 'sepia', en: 'Sepia', fr: 'Sépia', es: 'Sepia', min: 0, max: 100 },
      { key: 'grayscale', en: 'Grayscale', fr: 'Niveaux de gris', es: 'Escala grises', min: 0, max: 100 },
      { key: 'invert', en: 'Invert', fr: 'Inverser', es: 'Invertir', min: 0, max: 100 },
      { key: 'posterize', en: 'Posterize', fr: 'Postériser', es: 'Posterizar', min: 0, max: 16 },
      { key: 'pixelate', en: 'Pixelate', fr: 'Pixelliser', es: 'Pixelar', min: 0, max: 40 },
    ];

    let compositeRafId = 0;
    function scheduleCompositeRender() {
      if (compositeRafId) return;
      compositeRafId = requestAnimationFrame(() => {
        compositeRafId = 0;
        renderComposite(true);
      });
    }

    const sliderEls = {};
    SLIDER_DEFS.forEach(def => {
      const row = document.createElement('div');
      row.className = 'ps-slider-row';
      row.innerHTML = `
        <div class="ps-slider-head">
          <span>${escHtml(psT(def.en, def.fr, def.es))}</span>
          <span class="ps-sv">0${def.unit || ''}</span>
        </div>
        <input type="range" min="${def.min}" max="${def.max}" value="0">
      `;
      const inp = row.querySelector('input');
      const valEl = row.querySelector('.ps-sv');
      inp.oninput = () => {
        doc.adj[def.key] = Number(inp.value);
        valEl.textContent = inp.value + (def.unit || '');
        doc.activeFilter = 'custom';
        syncFilterButtonsUI();
        scheduleCompositeRender();
      };
      inp.ondblclick = () => {
        inp.value = 0;
        doc.adj[def.key] = 0;
        valEl.textContent = '0' + (def.unit || '');
        renderComposite(true);
      };
      sliderEls[def.key] = { inp, valEl, unit: def.unit || '' };
      slidersBox.appendChild(row);
    });

    function syncSlidersUI() {
      for (const def of SLIDER_DEFS) {
        const v = doc.adj[def.key] || 0;
        sliderEls[def.key].inp.value = v;
        sliderEls[def.key].valEl.textContent = v + sliderEls[def.key].unit;
      }
    }

    // Build preset filter buttons
    PRESET_FILTERS.forEach(pf => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ps-filter-btn' + (pf.id === 'none' ? ' active' : '');
      btn.dataset.fid = pf.id;
      btn.textContent = psT(pf.en, pf.fr, pf.es);
      btn.onclick = () => {
        doc.adj = { ...defaultAdj(), ...pf.adj };
        doc.activeFilter = pf.id;
        syncSlidersUI();
        syncFilterButtonsUI();
        renderComposite(true);
      };
      filterGrid.appendChild(btn);
    });

    function syncFilterButtonsUI() {
      filterGrid.querySelectorAll('.ps-filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.fid === doc.activeFilter);
      });
    }

    // Bake current adjustments permanently into active layer (or flattened composite)
    function commitAdjustmentsToLayer() {
      const lay = getActiveLayer();
      if (!lay) return;
      const tmp = createLayerCanvas(lay.canvas.width, lay.canvas.height);
      const tctx = tmp.getContext('2d', { willReadFrequently: true });
      tctx.filter = buildCssFilterString(doc.adj);
      tctx.drawImage(lay.canvas, 0, 0);
      tctx.filter = 'none';
      applyPixelAdjustmentsToCanvas(tctx, tmp.width, tmp.height, doc.adj);
      lay.ctx.clearRect(0, 0, lay.canvas.width, lay.canvas.height);
      lay.ctx.drawImage(tmp, 0, 0);
      doc.adj = defaultAdj();
      doc.activeFilter = 'none';
      syncSlidersUI();
      syncFilterButtonsUI();
      pushHistory();
      renderLayerList();
      renderComposite(true);
    }

    b.querySelector('.ps-adj-commit').onclick = commitAdjustmentsToLayer;
    b.querySelector('.ps-adj-reset').onclick = () => {
      doc.adj = defaultAdj();
      doc.activeFilter = 'none';
      syncSlidersUI();
      syncFilterButtonsUI();
      renderComposite(true);
    };

    // Direct convolution effects
    b.querySelector('.ps-fx-emboss').onclick = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      applyConvolutionKernel(lay.ctx, lay.canvas.width, lay.canvas.height, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 1, 128);
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-fx-edge').onclick = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      applyConvolutionKernel(lay.ctx, lay.canvas.width, lay.canvas.height, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 1, 0);
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-fx-sharpen-hard').onclick = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      applyConvolutionKernel(lay.ctx, lay.canvas.width, lay.canvas.height, [0, -1, 0, -1, 5, -1, 0, -1, 0], 1, 0);
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-fx-denoise').onclick = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      applyConvolutionKernel(lay.ctx, lay.canvas.width, lay.canvas.height, [1, 2, 1, 2, 4, 2, 1, 2, 1], 16, 0);
      pushHistory(); renderLayerList(); renderComposite(true);
    };

    // Auto-Enhance (Auto-Levels percentile stretch on active layer)
    b.querySelector('.ps-act-auto').onclick = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      const w = lay.canvas.width, h = lay.canvas.height;
      const imgData = lay.ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
      let total = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 16) continue;
        hist[0][d[i]]++; hist[1][d[i + 1]]++; hist[2][d[i + 2]]++;
        total++;
      }
      if (!total) return;
      const lo = [], hi = [];
      const cut = Math.max(1, Math.floor(total * 0.01));
      for (let c = 0; c < 3; c++) {
        let acc = 0, lv = 0, hv = 255;
        for (let v = 0; v < 256; v++) { acc += hist[c][v]; if (acc >= cut) { lv = v; break; } }
        acc = 0;
        for (let v = 255; v >= 0; v--) { acc += hist[c][v]; if (acc >= cut) { hv = v; break; } }
        lo.push(lv);
        hi.push(Math.max(lv + 1, hv));
      }
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 16) continue;
        for (let c = 0; c < 3; c++) {
          d[i + c] = clamp255(((d[i + c] - lo[c]) * 255) / (hi[c] - lo[c]));
        }
      }
      lay.ctx.putImageData(imgData, 0, 0);
      pushHistory();
      renderLayerList();
      renderComposite(true);
      showToast(psT('Auto-enhanced!', 'Amélioration auto appliquée !', '¡Mejora automática aplicada!'), 'ok');
    };

    // Layer panel rendering & actions
    const layOpInp = b.querySelector('.ps-lay-op');
    const layOpVal = b.querySelector('.ps-lay-op-val');
    const layBlendSel = b.querySelector('.ps-lay-blend');

    function syncActiveLayerControls() {
      const lay = getActiveLayer();
      if (!lay) return;
      const pct = Math.round((lay.opacity ?? 1) * 100);
      layOpInp.value = pct;
      layOpVal.textContent = pct + '%';
      layBlendSel.value = lay.blend || 'source-over';
    }

    layOpInp.oninput = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      lay.opacity = Number(layOpInp.value) / 100;
      layOpVal.textContent = layOpInp.value + '%';
      scheduleCompositeRender();
    };
    layOpInp.onchange = () => { pushHistory(); renderLayerList(); };
    layBlendSel.onchange = () => {
      const lay = getActiveLayer();
      if (!lay) return;
      lay.blend = layBlendSel.value;
      pushHistory();
      renderLayerList();
      renderComposite(true);
    };

    const layerThumbCanvas = document.createElement('canvas');
    layerThumbCanvas.width = 68;
    layerThumbCanvas.height = 52;
    const layerThumbCtx = layerThumbCanvas.getContext('2d');

    function makeLayerThumbUrl(srcCanvas) {
      layerThumbCtx.clearRect(0, 0, 68, 52);
      const sw = srcCanvas.width || 1, sh = srcCanvas.height || 1;
      const scale = Math.min(68 / sw, 52 / sh);
      const dw = Math.max(1, Math.round(sw * scale));
      const dh = Math.max(1, Math.round(sh * scale));
      layerThumbCtx.drawImage(srcCanvas, Math.floor((68 - dw) / 2), Math.floor((52 - dh) / 2), dw, dh);
      return layerThumbCanvas.toDataURL('image/png');
    }

    function renderLayerList() {
      layerListEl.innerHTML = '';
      // Display top layer first (Photoshop convention)
      for (let i = doc.layers.length - 1; i >= 0; i--) {
        const lay = doc.layers[i];
        const idx = i;
        const item = document.createElement('div');
        item.className = 'ps-layer-item' + (idx === doc.activeLayerIdx ? ' active' : '');
        const thumbUrl = makeLayerThumbUrl(lay.canvas);
        item.innerHTML = `
          <button type="button" class="ps-layer-eye ${lay.visible ? '' : 'off'}" title="${escHtml(psT('Toggle visibility', 'Afficher/Masquer', 'Mostrar/Ocultar'))}">${lay.visible ? '👁️' : '🚫'}</button>
          <img class="ps-layer-thumb" src="${thumbUrl}" alt="">
          <div class="ps-layer-meta">
            <div class="ps-layer-name">${escHtml(lay.name)}</div>
            <div class="ps-layer-sub">${Math.round(lay.opacity * 100)}% • ${escHtml(lay.blend === 'source-over' ? 'Normal' : lay.blend)}</div>
          </div>
        `;
        item.onclick = () => {
          doc.activeLayerIdx = idx;
          syncActiveLayerControls();
          renderLayerList();
          updateStatusBar();
        };
        item.ondblclick = () => {
          const nextName = prompt(psT('Layer name:', 'Nom du calque :', 'Nombre de capa:'), lay.name);
          if (nextName && nextName.trim()) {
            lay.name = nextName.trim();
            pushHistory();
            renderLayerList();
          }
        };
        item.querySelector('.ps-layer-eye').onclick = (e) => {
          e.stopPropagation();
          lay.visible = !lay.visible;
          pushHistory();
          renderLayerList();
          renderComposite(true);
        };
        layerListEl.appendChild(item);
      }
      syncActiveLayerControls();
    }

    b.querySelector('.ps-lay-add').onclick = () => {
      const lay = makeLayer(`${psT('Layer', 'Calque', 'Capa')} ${doc.layerSeq}`, doc.width, doc.height, 'transparent');
      doc.layers.splice(doc.activeLayerIdx + 1, 0, lay);
      doc.activeLayerIdx = doc.activeLayerIdx + 1;
      pushHistory(); renderLayerList(); renderComposite(false);
    };
    b.querySelector('.ps-lay-img').onclick = () => { layerFileInput.value = ''; layerFileInput.click(); };
    layerFileInput.onchange = () => {
      const f = layerFileInput.files && layerFileInput.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const lay = makeLayer(f.name.replace(/\.[^.]+$/, ''), doc.width, doc.height, 'transparent');
          const scale = Math.min(1, doc.width / img.naturalWidth, doc.height / img.naturalHeight);
          const dw = Math.round(img.naturalWidth * scale);
          const dh = Math.round(img.naturalHeight * scale);
          lay.ctx.drawImage(img, Math.round((doc.width - dw) / 2), Math.round((doc.height - dh) / 2), dw, dh);
          doc.layers.splice(doc.activeLayerIdx + 1, 0, lay);
          doc.activeLayerIdx = doc.activeLayerIdx + 1;
          pushHistory(); renderLayerList(); renderComposite(true);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(f);
    };
    b.querySelector('.ps-lay-dup').onclick = () => {
      const src = getActiveLayer();
      if (!src) return;
      const copy = makeLayer(src.name + ' (copy)', src.canvas.width, src.canvas.height, 'transparent');
      copy.ctx.drawImage(src.canvas, 0, 0);
      copy.opacity = src.opacity; copy.blend = src.blend; copy.x = src.x; copy.y = src.y;
      doc.layers.splice(doc.activeLayerIdx + 1, 0, copy);
      doc.activeLayerIdx = doc.activeLayerIdx + 1;
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-lay-up').onclick = () => {
      if (doc.activeLayerIdx >= doc.layers.length - 1) return;
      const t = doc.layers[doc.activeLayerIdx];
      doc.layers[doc.activeLayerIdx] = doc.layers[doc.activeLayerIdx + 1];
      doc.layers[doc.activeLayerIdx + 1] = t;
      doc.activeLayerIdx++;
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-lay-down').onclick = () => {
      if (doc.activeLayerIdx <= 0) return;
      const t = doc.layers[doc.activeLayerIdx];
      doc.layers[doc.activeLayerIdx] = doc.layers[doc.activeLayerIdx - 1];
      doc.layers[doc.activeLayerIdx - 1] = t;
      doc.activeLayerIdx--;
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-lay-merge').onclick = () => {
      if (doc.activeLayerIdx <= 0) return;
      const top = doc.layers[doc.activeLayerIdx];
      const bot = doc.layers[doc.activeLayerIdx - 1];
      bot.ctx.save();
      bot.ctx.globalAlpha = top.opacity;
      bot.ctx.globalCompositeOperation = top.blend || 'source-over';
      bot.ctx.drawImage(top.canvas, top.x - bot.x, top.y - bot.y);
      bot.ctx.restore();
      doc.layers.splice(doc.activeLayerIdx, 1);
      doc.activeLayerIdx--;
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-lay-del').onclick = () => {
      if (doc.layers.length <= 1) {
        const lay = getActiveLayer();
        lay.ctx.clearRect(0, 0, lay.canvas.width, lay.canvas.height);
        pushHistory(); renderLayerList(); renderComposite(true);
        return;
      }
      doc.layers.splice(doc.activeLayerIdx, 1);
      doc.activeLayerIdx = Math.max(0, doc.activeLayerIdx - 1);
      pushHistory(); renderLayerList(); renderComposite(true);
    };
    b.querySelector('.ps-lay-flatten').onclick = () => {
      const flat = makeLayer(psT('Background', 'Arrière-plan', 'Fondo'), doc.width, doc.height, 'transparent');
      renderCompositeTo(flat.ctx, doc.width, doc.height, true);
      doc.layers = [flat];
      doc.activeLayerIdx = 0;
      doc.adj = defaultAdj();
      doc.activeFilter = 'none';
      syncSlidersUI(); syncFilterButtonsUI();
      pushHistory(); renderLayerList(); renderComposite(true);
    };

    // Transform operations
    function transformAllLayers(newW, newH, drawFn) {
      doc.layers.forEach(l => {
        const nextC = createLayerCanvas(newW, newH);
        const nctx = nextC.getContext('2d', { willReadFrequently: true });
        nctx.imageSmoothingEnabled = true;
        nctx.imageSmoothingQuality = 'high';
        drawFn(nctx, l, newW, newH);
        l.canvas = nextC;
        l.ctx = nctx;
        l.x = 0;
        l.y = 0;
      });
      doc.width = newW;
      doc.height = newH;
      toolState.cropRect = null;
      syncDimsInputs();
      pushHistory();
      renderLayerList();
      renderComposite(true);
    }

    b.querySelector('.ps-tr-rotr').onclick = () => {
      const nw = doc.height, nh = doc.width;
      transformAllLayers(nw, nh, (nctx, l) => {
        nctx.translate(nw / 2, nh / 2);
        nctx.rotate(Math.PI / 2);
        nctx.drawImage(l.canvas, -doc.width / 2 + l.x, -doc.height / 2 + l.y);
      });
      fitZoom();
    };
    b.querySelector('.ps-tr-rotl').onclick = () => {
      const nw = doc.height, nh = doc.width;
      transformAllLayers(nw, nh, (nctx, l) => {
        nctx.translate(nw / 2, nh / 2);
        nctx.rotate(-Math.PI / 2);
        nctx.drawImage(l.canvas, -doc.width / 2 + l.x, -doc.height / 2 + l.y);
      });
      fitZoom();
    };
    b.querySelector('.ps-tr-fliph').onclick = () => {
      transformAllLayers(doc.width, doc.height, (nctx, l) => {
        nctx.translate(doc.width, 0);
        nctx.scale(-1, 1);
        nctx.drawImage(l.canvas, l.x, l.y);
      });
    };
    b.querySelector('.ps-tr-flipv').onclick = () => {
      transformAllLayers(doc.width, doc.height, (nctx, l) => {
        nctx.translate(0, doc.height);
        nctx.scale(1, -1);
        nctx.drawImage(l.canvas, l.x, l.y);
      });
    };

    const angInp = b.querySelector('.ps-tr-ang');
    const angVal = b.querySelector('.ps-tr-ang-val');
    angInp.oninput = () => { angVal.textContent = angInp.value + '°'; };
    b.querySelector('.ps-tr-apply-ang').onclick = () => {
      const deg = Number(angInp.value) || 0;
      if (!deg) return;
      const rad = (deg * Math.PI) / 180;
      transformAllLayers(doc.width, doc.height, (nctx, l) => {
        nctx.translate(doc.width / 2, doc.height / 2);
        nctx.rotate(rad);
        nctx.drawImage(l.canvas, -doc.width / 2 + l.x, -doc.height / 2 + l.y);
      });
      angInp.value = 0; angVal.textContent = '0°';
    };

    // Resize image
    const rsW = b.querySelector('.ps-rs-w');
    const rsH = b.querySelector('.ps-rs-h');
    const rsLock = b.querySelector('.ps-rs-lock');
    rsW.oninput = () => {
      if (rsLock.checked && doc.width > 0) {
        rsH.value = Math.max(16, Math.round((Number(rsW.value) || doc.width) * (doc.height / doc.width)));
      }
    };
    rsH.oninput = () => {
      if (rsLock.checked && doc.height > 0) {
        rsW.value = Math.max(16, Math.round((Number(rsH.value) || doc.height) * (doc.width / doc.height)));
      }
    };
    b.querySelector('.ps-rs-apply').onclick = () => {
      const nw = Math.max(16, Math.min(8192, parseInt(rsW.value, 10) || doc.width));
      const nh = Math.max(16, Math.min(8192, parseInt(rsH.value, 10) || doc.height));
      if (nw === doc.width && nh === doc.height) return;
      const sx = nw / doc.width, sy = nh / doc.height;
      transformAllLayers(nw, nh, (nctx, l) => {
        nctx.drawImage(l.canvas, l.x * sx, l.y * sy, l.canvas.width * sx, l.canvas.height * sy);
      });
      fitZoom();
    };

    // Trim transparent border
    b.querySelector('.ps-tr-trim').onclick = () => {
      const data = mainCtx.getImageData(0, 0, doc.width, doc.height).data;
      let minX = doc.width, minY = doc.height, maxX = -1, maxY = -1;
      for (let y = 0; y < doc.height; y++) {
        for (let x = 0; x < doc.width; x++) {
          if (data[(y * doc.width + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX || maxY < minY) return;
      const nw = maxX - minX + 1, nh = maxY - minY + 1;
      transformAllLayers(nw, nh, (nctx, l) => {
        nctx.drawImage(l.canvas, l.x - minX, l.y - minY);
      });
      fitZoom();
    };

    // Export quality UI
    const expFmt = b.querySelector('.ps-exp-fmt');
    const expQ = b.querySelector('.ps-exp-q');
    const expQVal = b.querySelector('.ps-exp-qval');
    expQ.oninput = () => { expQVal.textContent = expQ.value + '%'; };

    // Tool options bar builder
    function renderToolOptions() {
      const t = toolState.tool;
      if (t === 'move') {
        optBar.innerHTML = `<span style="color:var(--win-muted)">✋ ${escHtml(psT('Drag to reposition active layer • Use Layers panel to manage opacity & blend modes', 'Glissez pour déplacer le calque actif • Gérez opacité et fusion dans Calques', 'Arrastra para mover la capa activa • Gestiona opacidad y fusión en Capas'))}</span>`;
      } else if (t === 'crop') {
        optBar.innerHTML = `
          <label>${escHtml(psT('Ratio:', 'Ratio :', 'Proporción:'))}
            <select class="ps-opt-ratio">
              <option value="free">${escHtml(psT('Free', 'Libre', 'Libre'))}</option>
              <option value="1">1:1</option>
              <option value="1.3333">4:3</option>
              <option value="1.5">3:2</option>
              <option value="1.7778">16:9</option>
              <option value="0.5625">9:16</option>
            </select>
          </label>
          <button type="button" class="cmd-btn primary ps-crop-apply">✅ ${escHtml(psT('Apply Crop', 'Recadrer', 'Aplicar recorte'))}</button>
          <button type="button" class="cmd-btn ps-crop-cancel">✖️ ${escHtml(psT('Cancel', 'Annuler', 'Cancelar'))}</button>
        `;
        const rSel = optBar.querySelector('.ps-opt-ratio');
        rSel.value = toolState.cropRatio;
        rSel.onchange = () => { toolState.cropRatio = rSel.value; };
        optBar.querySelector('.ps-crop-apply').onclick = () => {
          if (!toolState.cropRect || toolState.cropRect.w < 4 || toolState.cropRect.h < 4) return;
          const { x, y, w, h } = toolState.cropRect;
          const cw = Math.round(w), ch = Math.round(h), cx = Math.round(x), cy = Math.round(y);
          transformAllLayers(cw, ch, (nctx, l) => {
            nctx.drawImage(l.canvas, l.x - cx, l.y - cy);
          });
          fitZoom();
        };
        optBar.querySelector('.ps-crop-cancel').onclick = () => {
          toolState.cropRect = null;
          renderOverlay();
        };
      } else if (t === 'brush' || t === 'eraser' || t === 'clone' || t === 'retouch') {
        optBar.innerHTML = `
          <label>${escHtml(psT('Size:', 'Taille :', 'Tamaño:'))} <input type="range" class="ps-opt-sz" min="1" max="200" value="${toolState.brushSize}"> <span class="ps-opt-szv">${toolState.brushSize}px</span></label>
          <label>${escHtml(psT('Opacity:', 'Opacité :', 'Opacidad:'))} <input type="range" class="ps-opt-op" min="5" max="100" value="${toolState.brushOpacity}"> <span class="ps-opt-opv">${toolState.brushOpacity}%</span></label>
          ${t === 'brush' ? `<label>${escHtml(psT('Softness:', 'Douceur :', 'Suavidad:'))} <input type="range" class="ps-opt-soft" min="0" max="40" value="${toolState.brushSoftness}"></label>` : ''}
          ${t === 'retouch' ? `<label>${escHtml(psT('Mode:', 'Mode :', 'Modo:'))} <select class="ps-opt-rmode"><option value="blur">${escHtml(psT('Blur', 'Flou', 'Desenfoque'))}</option><option value="pixelate">${escHtml(psT('Mosaic / Censor', 'Mosaïque / Flouter', 'Mosaico / Censurar'))}</option></select></label>` : ''}
          ${t === 'clone' ? `<span style="color:var(--win-accent)">${escHtml(psT('Alt+Click to pick clone source', 'Alt+Clic pour définir la source', 'Alt+Clic para definir el origen'))}</span>` : ''}
        `;
        const sz = optBar.querySelector('.ps-opt-sz');
        const szv = optBar.querySelector('.ps-opt-szv');
        sz.oninput = () => { toolState.brushSize = Number(sz.value); szv.textContent = sz.value + 'px'; renderOverlay(); };
        const op = optBar.querySelector('.ps-opt-op');
        const opv = optBar.querySelector('.ps-opt-opv');
        op.oninput = () => { toolState.brushOpacity = Number(op.value); opv.textContent = op.value + '%'; };
        const sf = optBar.querySelector('.ps-opt-soft');
        if (sf) sf.oninput = () => { toolState.brushSoftness = Number(sf.value); };
        const rm = optBar.querySelector('.ps-opt-rmode');
        if (rm) { rm.value = toolState.retouchMode; rm.onchange = () => { toolState.retouchMode = rm.value; }; }
      } else if (t === 'fill' || t === 'wand') {
        optBar.innerHTML = `
          <label>${escHtml(psT('Tolerance:', 'Tolérance :', 'Tolerancia:'))} <input type="range" class="ps-opt-tol" min="0" max="100" value="${toolState.tolerance}"> <span class="ps-opt-tolv">${toolState.tolerance}%</span></label>
          <span style="color:var(--win-muted)">${t === 'wand' ? escHtml(psT('Click a color area to make it transparent', 'Cliquez sur une couleur pour la rendre transparente', 'Haz clic en un color para hacerlo transparente')) : escHtml(psT('Click an area to fill with primary color', 'Cliquez sur une zone pour remplir', 'Haz clic en un área para rellenar'))}</span>
        `;
        const tol = optBar.querySelector('.ps-opt-tol');
        const tolv = optBar.querySelector('.ps-opt-tolv');
        tol.oninput = () => { toolState.tolerance = Number(tol.value); tolv.textContent = tol.value + '%'; };
      } else if (t === 'gradient') {
        optBar.innerHTML = `
          <label>${escHtml(psT('Type:', 'Type :', 'Tipo:'))}
            <select class="ps-opt-gtype">
              <option value="linear">${escHtml(psT('Linear', 'Linéaire', 'Lineal'))}</option>
              <option value="radial">${escHtml(psT('Radial', 'Radial', 'Radial'))}</option>
            </select>
          </label>
          <span style="color:var(--win-muted)">${escHtml(psT('Drag from primary to secondary color', 'Glissez pour tracer un dégradé (Principale → Secondaire)', 'Arrastra para crear degradado (Primario → Secundario)'))}</span>
        `;
        const gt = optBar.querySelector('.ps-opt-gtype');
        gt.value = toolState.gradientType;
        gt.onchange = () => { toolState.gradientType = gt.value; };
      } else if (t === 'line' || t === 'rect' || t === 'ellipse') {
        optBar.innerHTML = `
          <label>${escHtml(psT('Stroke:', 'Épaisseur :', 'Grosor:'))} <input type="range" class="ps-opt-sz" min="1" max="80" value="${toolState.brushSize}"> <span class="ps-opt-szv">${toolState.brushSize}px</span></label>
          ${t === 'line'
            ? `<label><input type="checkbox" class="ps-opt-arrow" ${toolState.lineArrow ? 'checked' : ''}> ${escHtml(psT('Arrowhead', 'Flèche', 'Flecha'))}</label>`
            : `<label><input type="checkbox" class="ps-opt-fill" ${toolState.shapeFill ? 'checked' : ''}> ${escHtml(psT('Fill (Secondary)', 'Remplir (Secondaire)', 'Rellenar (Secundario)'))}</label>
               <label><input type="checkbox" class="ps-opt-stroke" ${toolState.shapeStroke ? 'checked' : ''}> ${escHtml(psT('Outline', 'Contour', 'Contorno'))}</label>`
          }
        `;
        const sz = optBar.querySelector('.ps-opt-sz');
        const szv = optBar.querySelector('.ps-opt-szv');
        sz.oninput = () => { toolState.brushSize = Number(sz.value); szv.textContent = sz.value + 'px'; };
        const arr = optBar.querySelector('.ps-opt-arrow');
        if (arr) arr.onchange = () => { toolState.lineArrow = arr.checked; };
        const fl = optBar.querySelector('.ps-opt-fill');
        if (fl) fl.onchange = () => { toolState.shapeFill = fl.checked; };
        const st = optBar.querySelector('.ps-opt-stroke');
        if (st) st.onchange = () => { toolState.shapeStroke = st.checked; };
      } else if (t === 'text') {
        optBar.innerHTML = `
          <label>${escHtml(psT('Text:', 'Texte :', 'Texto:'))} <input type="text" class="ps-opt-txt" value="${escHtml(toolState.textContent)}" style="width:150px !important"></label>
          <label>${escHtml(psT('Size:', 'Taille :', 'Tamaño:'))} <input type="number" class="ps-opt-tsz" min="8" max="300" value="${toolState.textSize}" style="width:62px !important"></label>
          <select class="ps-opt-font">
            <option value="Segoe UI, sans-serif">Sans-Serif</option>
            <option value="Georgia, serif">Serif</option>
            <option value="'Courier New', monospace">Monospace</option>
            <option value="Impact, sans-serif">Impact</option>
          </select>
          <label><input type="checkbox" class="ps-opt-bold" ${toolState.textBold ? 'checked' : ''}> B</label>
          <label><input type="checkbox" class="ps-opt-ital" ${toolState.textItalic ? 'checked' : ''}> I</label>
          <label><input type="checkbox" class="ps-opt-tout" ${toolState.textOutline ? 'checked' : ''}> ${escHtml(psT('Outline', 'Contour', 'Borde'))}</label>
        `;
        optBar.querySelector('.ps-opt-txt').oninput = (e) => { toolState.textContent = e.target.value; };
        optBar.querySelector('.ps-opt-tsz').oninput = (e) => { toolState.textSize = Math.max(8, Number(e.target.value) || 32); };
        const fs = optBar.querySelector('.ps-opt-font');
        fs.value = toolState.textFont;
        fs.onchange = () => { toolState.textFont = fs.value; };
        optBar.querySelector('.ps-opt-bold').onchange = (e) => { toolState.textBold = e.target.checked; };
        optBar.querySelector('.ps-opt-ital').onchange = (e) => { toolState.textItalic = e.target.checked; };
        optBar.querySelector('.ps-opt-tout').onchange = (e) => { toolState.textOutline = e.target.checked; };
      } else if (t === 'eyedropper') {
        optBar.innerHTML = `<span style="color:var(--win-muted)">💉 ${escHtml(psT('Click anywhere on the image to pick color into Primary swatch', 'Cliquez sur l\'image pour prélever la couleur exacte', 'Haz clic en la imagen para tomar el color exacto'))}</span>`;
      }
    }

    function selectTool(tool) {
      toolState.tool = tool;
      if (tool !== 'crop') toolState.cropRect = null;
      b.querySelectorAll('.ps-tool-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tool === tool));
      mainCanvas.style.cursor = tool === 'move' ? 'grab' : (tool === 'eyedropper' ? 'copy' : (tool === 'text' ? 'text' : 'crosshair'));
      renderToolOptions();
      renderOverlay();
    }

    b.querySelectorAll('.ps-tool-btn').forEach(btn => {
      btn.onclick = () => selectTool(btn.dataset.tool);
    });
    b.querySelector('.ps-sw-swap').onclick = () => {
      const tmp = fgInput.value; fgInput.value = bgInput.value; bgInput.value = tmp;
    };

    // Inspector tab switching
    b.querySelectorAll('.ps-insp-tab').forEach(tab => {
      tab.onclick = () => {
        const target = tab.dataset.pane;
        b.querySelectorAll('.ps-insp-tab').forEach(t => t.classList.toggle('active', t.dataset.pane === target));
        b.querySelectorAll('.ps-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === target));
      };
    });

    // Pointer interaction on canvas
    function getCanvasPoint(e) {
      const rect = mainCanvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (doc.width / rect.width),
        y: (e.clientY - rect.top) * (doc.height / rect.height),
      };
    }

    let drawing = false;
    let startPt = null;
    let lastPt = null;
    let moveOrig = null;
    let preStrokeSnap = null;

    function drawRetouchSpot(lay, cx, cy) {
      const r = Math.max(4, Math.round(toolState.brushSize / 2));
      const lx = Math.round(cx - lay.x), ly = Math.round(cy - lay.y);
      const sx = Math.max(0, lx - r), sy = Math.max(0, ly - r);
      const sw = Math.min(lay.canvas.width - sx, r * 2);
      const sh = Math.min(lay.canvas.height - sy, r * 2);
      if (sw < 2 || sh < 2) return;
      const tmp = createLayerCanvas(sw, sh);
      const tctx = tmp.getContext('2d');
      if (toolState.retouchMode === 'pixelate') {
        const blk = Math.max(4, Math.round(r / 2.2));
        const pw = Math.max(1, Math.round(sw / blk));
        const ph = Math.max(1, Math.round(sh / blk));
        const mini = createLayerCanvas(pw, ph);
        mini.getContext('2d').drawImage(lay.canvas, sx, sy, sw, sh, 0, 0, pw, ph);
        tctx.imageSmoothingEnabled = false;
        tctx.drawImage(mini, 0, 0, pw, ph, 0, 0, sw, sh);
      } else {
        tctx.filter = `blur(${Math.max(2, Math.round(r / 4))}px)`;
        tctx.drawImage(lay.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      }
      lay.ctx.save();
      lay.ctx.beginPath();
      lay.ctx.arc(lx, ly, r, 0, Math.PI * 2);
      lay.ctx.clip();
      lay.ctx.drawImage(tmp, sx, sy);
      lay.ctx.restore();
    }

    function drawArrowhead(ctx, x1, y1, x2, y2, size) {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(12, size * 3.2);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }

    mainCanvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const pt = getCanvasPoint(e);
      const lay = getActiveLayer();
      if (!lay) return;
      const t = toolState.tool;

      if (t === 'eyedropper') {
        const px = mainCtx.getImageData(Math.floor(pt.x), Math.floor(pt.y), 1, 1).data;
        fgInput.value = rgbToHex(px[0], px[1], px[2]);
        showToast(`💉 ${fgInput.value.toUpperCase()}`, 'ok');
        return;
      }
      if (t === 'fill' || t === 'wand') {
        floodFillLayer(lay.ctx, pt.x - lay.x, pt.y - lay.y, fgInput.value, toolState.tolerance, t === 'wand');
        pushHistory(); renderLayerList(); renderComposite(true);
        return;
      }
      if (t === 'text') {
        const txt = toolState.textContent;
        if (!txt) return;
        lay.ctx.save();
        lay.ctx.font = `${toolState.textItalic ? 'italic ' : ''}${toolState.textBold ? 'bold ' : ''}${toolState.textSize}px ${toolState.textFont}`;
        lay.ctx.textBaseline = 'middle';
        if (toolState.textOutline) {
          lay.ctx.strokeStyle = bgInput.value;
          lay.ctx.lineWidth = Math.max(2, Math.round(toolState.textSize / 12));
          lay.ctx.lineJoin = 'round';
          lay.ctx.strokeText(txt, pt.x - lay.x, pt.y - lay.y);
        }
        lay.ctx.fillStyle = fgInput.value;
        lay.ctx.fillText(txt, pt.x - lay.x, pt.y - lay.y);
        lay.ctx.restore();
        pushHistory(); renderLayerList(); renderComposite(true);
        return;
      }
      if (t === 'clone' && e.altKey) {
        toolState.cloneSrc = { x: pt.x, y: pt.y };
        toolState.cloneOffset = null;
        renderOverlay();
        return;
      }

      drawing = true;
      startPt = pt;
      lastPt = pt;

      if (t === 'move') {
        moveOrig = { x: lay.x, y: lay.y };
        mainCanvas.style.cursor = 'grabbing';
      } else if (t === 'crop') {
        toolState.cropRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
      } else if (t === 'brush' || t === 'eraser') {
        lay.ctx.save();
        lay.ctx.lineCap = 'round';
        lay.ctx.lineJoin = 'round';
        lay.ctx.lineWidth = toolState.brushSize;
        lay.ctx.globalAlpha = toolState.brushOpacity / 100;
        if (t === 'eraser') {
          lay.ctx.globalCompositeOperation = 'destination-out';
          lay.ctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          lay.ctx.strokeStyle = fgInput.value;
          if (toolState.brushSoftness > 0) {
            lay.ctx.shadowColor = fgInput.value;
            lay.ctx.shadowBlur = toolState.brushSoftness;
          }
        }
        lay.ctx.beginPath();
        lay.ctx.moveTo(pt.x - lay.x, pt.y - lay.y);
        lay.ctx.lineTo(pt.x - lay.x + 0.01, pt.y - lay.y + 0.01);
        lay.ctx.stroke();
        lay.ctx.restore();
        renderComposite(false);
      } else if (t === 'clone') {
        if (!toolState.cloneSrc) {
          showToast(psT('Alt+Click first to set clone source', 'Alt+Clic d\'abord pour choisir la source', 'Alt+Clic primero para elegir origen'), 'err');
          drawing = false;
          return;
        }
        toolState.cloneOffset = { x: toolState.cloneSrc.x - pt.x, y: toolState.cloneSrc.y - pt.y };
        preStrokeSnap = createLayerCanvas(doc.width, doc.height);
        preStrokeSnap.getContext('2d').drawImage(mainCanvas, 0, 0);
      } else if (t === 'retouch') {
        drawRetouchSpot(lay, pt.x, pt.y);
        renderComposite(false);
      }
    });

    const onDocMove = (e) => {
      const pt = getCanvasPoint(e);
      if (pt.x >= 0 && pt.y >= 0 && pt.x <= doc.width && pt.y <= doc.height) {
        b.querySelector('.ps-st-xy').textContent = `X: ${Math.round(pt.x)} Y: ${Math.round(pt.y)}`;
      }
      if (!drawing) return;
      const lay = getActiveLayer();
      if (!lay) return;
      const t = toolState.tool;

      if (t === 'move' && moveOrig) {
        lay.x = Math.round(moveOrig.x + (pt.x - startPt.x));
        lay.y = Math.round(moveOrig.y + (pt.y - startPt.y));
        renderComposite(false);
      } else if (t === 'crop') {
        let w = pt.x - startPt.x;
        let h = pt.y - startPt.y;
        const ratio = parseFloat(toolState.cropRatio);
        if (!isNaN(ratio) && ratio > 0) {
          h = (Math.abs(w) / ratio) * (h < 0 ? -1 : 1);
        }
        const rx = Math.max(0, Math.min(doc.width, w < 0 ? startPt.x + w : startPt.x));
        const ry = Math.max(0, Math.min(doc.height, h < 0 ? startPt.y + h : startPt.y));
        const rw = Math.min(doc.width - rx, Math.abs(w));
        const rh = Math.min(doc.height - ry, Math.abs(h));
        toolState.cropRect = { x: rx, y: ry, w: rw, h: rh };
        renderOverlay();
      } else if (t === 'brush' || t === 'eraser') {
        lay.ctx.save();
        lay.ctx.lineCap = 'round';
        lay.ctx.lineJoin = 'round';
        lay.ctx.lineWidth = toolState.brushSize;
        lay.ctx.globalAlpha = toolState.brushOpacity / 100;
        if (t === 'eraser') {
          lay.ctx.globalCompositeOperation = 'destination-out';
          lay.ctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          lay.ctx.strokeStyle = fgInput.value;
          if (toolState.brushSoftness > 0) {
            lay.ctx.shadowColor = fgInput.value;
            lay.ctx.shadowBlur = toolState.brushSoftness;
          }
        }
        lay.ctx.beginPath();
        lay.ctx.moveTo(lastPt.x - lay.x, lastPt.y - lay.y);
        lay.ctx.lineTo(pt.x - lay.x, pt.y - lay.y);
        lay.ctx.stroke();
        lay.ctx.restore();
        lastPt = pt;
        renderComposite(false);
      } else if (t === 'clone' && toolState.cloneOffset && preStrokeSnap) {
        const r = Math.max(2, toolState.brushSize / 2);
        const sx = pt.x + toolState.cloneOffset.x;
        const sy = pt.y + toolState.cloneOffset.y;
        lay.ctx.save();
        lay.ctx.globalAlpha = toolState.brushOpacity / 100;
        lay.ctx.beginPath();
        lay.ctx.arc(pt.x - lay.x, pt.y - lay.y, r, 0, Math.PI * 2);
        lay.ctx.clip();
        lay.ctx.drawImage(preStrokeSnap, sx - r, sy - r, r * 2, r * 2, pt.x - lay.x - r, pt.y - lay.y - r, r * 2, r * 2);
        lay.ctx.restore();
        lastPt = pt;
        renderComposite(false);
      } else if (t === 'retouch') {
        drawRetouchSpot(lay, pt.x, pt.y);
        lastPt = pt;
        renderComposite(false);
      } else if (t === 'line' || t === 'rect' || t === 'ellipse' || t === 'gradient') {
        overlayCtx.clearRect(0, 0, doc.width, doc.height);
        overlayCtx.save();
        overlayCtx.strokeStyle = fgInput.value;
        overlayCtx.fillStyle = bgInput.value;
        overlayCtx.lineWidth = toolState.brushSize;
        if (t === 'gradient') {
          overlayCtx.setLineDash([6, 4]);
          overlayCtx.lineWidth = Math.max(1.5, 2 / doc.zoom);
          overlayCtx.beginPath();
          overlayCtx.moveTo(startPt.x, startPt.y);
          overlayCtx.lineTo(pt.x, pt.y);
          overlayCtx.stroke();
        } else if (t === 'line') {
          overlayCtx.lineCap = 'round';
          overlayCtx.beginPath();
          overlayCtx.moveTo(startPt.x, startPt.y);
          overlayCtx.lineTo(pt.x, pt.y);
          overlayCtx.stroke();
          if (toolState.lineArrow) {
            overlayCtx.fillStyle = fgInput.value;
            drawArrowhead(overlayCtx, startPt.x, startPt.y, pt.x, pt.y, toolState.brushSize);
          }
        } else if (t === 'rect') {
          const rx = Math.min(startPt.x, pt.x), ry = Math.min(startPt.y, pt.y);
          const rw = Math.abs(pt.x - startPt.x), rh = Math.abs(pt.y - startPt.y);
          if (toolState.shapeFill) overlayCtx.fillRect(rx, ry, rw, rh);
          if (toolState.shapeStroke) overlayCtx.strokeRect(rx, ry, rw, rh);
        } else if (t === 'ellipse') {
          const cx = (startPt.x + pt.x) / 2, cy = (startPt.y + pt.y) / 2;
          const rx = Math.abs(pt.x - startPt.x) / 2, ry = Math.abs(pt.y - startPt.y) / 2;
          overlayCtx.beginPath();
          overlayCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          if (toolState.shapeFill) overlayCtx.fill();
          if (toolState.shapeStroke) overlayCtx.stroke();
        }
        overlayCtx.restore();
        lastPt = pt;
      }
    };

    const onDocUp = (e) => {
      if (!drawing) return;
      drawing = false;
      const lay = getActiveLayer();
      const t = toolState.tool;
      const pt = getCanvasPoint(e);

      if (t === 'move') {
        mainCanvas.style.cursor = 'grab';
        if (moveOrig && (lay.x !== moveOrig.x || lay.y !== moveOrig.y)) {
          pushHistory(); renderLayerList();
        }
        moveOrig = null;
      } else if (t === 'brush' || t === 'eraser' || t === 'clone' || t === 'retouch') {
        preStrokeSnap = null;
        pushHistory(); renderLayerList(); renderComposite(true);
      } else if (t === 'gradient' && lay) {
        const g = toolState.gradientType === 'radial'
          ? lay.ctx.createRadialGradient(startPt.x - lay.x, startPt.y - lay.y, 0, startPt.x - lay.x, startPt.y - lay.y, Math.max(10, Math.hypot(pt.x - startPt.x, pt.y - startPt.y)))
          : lay.ctx.createLinearGradient(startPt.x - lay.x, startPt.y - lay.y, pt.x - lay.x, pt.y - lay.y);
        g.addColorStop(0, fgInput.value);
        g.addColorStop(1, bgInput.value);
        lay.ctx.save();
        lay.ctx.fillStyle = g;
        lay.ctx.fillRect(0, 0, lay.canvas.width, lay.canvas.height);
        lay.ctx.restore();
        overlayCtx.clearRect(0, 0, doc.width, doc.height);
        pushHistory(); renderLayerList(); renderComposite(true);
      } else if ((t === 'line' || t === 'rect' || t === 'ellipse') && lay) {
        lay.ctx.save();
        lay.ctx.strokeStyle = fgInput.value;
        lay.ctx.fillStyle = bgInput.value;
        lay.ctx.lineWidth = toolState.brushSize;
        lay.ctx.lineCap = 'round';
        if (t === 'line') {
          lay.ctx.beginPath();
          lay.ctx.moveTo(startPt.x - lay.x, startPt.y - lay.y);
          lay.ctx.lineTo(pt.x - lay.x, pt.y - lay.y);
          lay.ctx.stroke();
          if (toolState.lineArrow) {
            lay.ctx.fillStyle = fgInput.value;
            drawArrowhead(lay.ctx, startPt.x - lay.x, startPt.y - lay.y, pt.x - lay.x, pt.y - lay.y, toolState.brushSize);
          }
        } else if (t === 'rect') {
          const rx = Math.min(startPt.x, pt.x) - lay.x, ry = Math.min(startPt.y, pt.y) - lay.y;
          const rw = Math.abs(pt.x - startPt.x), rh = Math.abs(pt.y - startPt.y);
          if (toolState.shapeFill) lay.ctx.fillRect(rx, ry, rw, rh);
          if (toolState.shapeStroke) lay.ctx.strokeRect(rx, ry, rw, rh);
        } else if (t === 'ellipse') {
          const cx = (startPt.x + pt.x) / 2 - lay.x, cy = (startPt.y + pt.y) / 2 - lay.y;
          const rx = Math.abs(pt.x - startPt.x) / 2, ry = Math.abs(pt.y - startPt.y) / 2;
          lay.ctx.beginPath();
          lay.ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          if (toolState.shapeFill) lay.ctx.fill();
          if (toolState.shapeStroke) lay.ctx.stroke();
        }
        lay.ctx.restore();
        overlayCtx.clearRect(0, 0, doc.width, doc.height);
        pushHistory(); renderLayerList(); renderComposite(true);
      }
    };

    window.addEventListener('mousemove', onDocMove);
    window.addEventListener('mouseup', onDocUp);

    // Mouse wheel zoom with Ctrl or direct wheel on viewport
    viewport.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      doc.zoom = Math.max(0.1, Math.min(8, doc.zoom * factor));
      applyZoomCSS();
    }, { passive: false });

    // Drag & drop image file onto viewport
    viewport.addEventListener('dragover', (e) => { e.preventDefault(); viewport.classList.add('drag-over'); });
    viewport.addEventListener('dragleave', () => viewport.classList.remove('drag-over'));
    viewport.addEventListener('drop', (e) => {
      e.preventDefault();
      viewport.classList.remove('drag-over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && f.type && f.type.startsWith('image/')) loadLocalImageFile(f);
    });

    // Zoom controls
    b.querySelector('.ps-z-in').onclick = () => { doc.zoom = Math.min(8, doc.zoom * 1.25); applyZoomCSS(); };
    b.querySelector('.ps-z-out').onclick = () => { doc.zoom = Math.max(0.1, doc.zoom * 0.8); applyZoomCSS(); };
    b.querySelector('.ps-z-fit').onclick = fitZoom;
    b.querySelector('.ps-z-100').onclick = () => { doc.zoom = 1; applyZoomCSS(); };

    // Before / After toggle
    const cmpBtn = b.querySelector('.ps-act-compare');
    cmpBtn.onclick = () => {
      if (!doc.originalSnapshot) return;
      doc.compareBefore = !doc.compareBefore;
      cmpBtn.classList.toggle('primary', doc.compareBefore);
      renderComposite(false);
    };

    // Undo / Redo buttons
    b.querySelector('.ps-act-undo').onclick = () => restoreHistory(doc.historyIdx - 1);
    b.querySelector('.ps-act-redo').onclick = () => restoreHistory(doc.historyIdx + 1);

    // Document loading & creation
    function initDocumentFromImage(img, share, rel, name) {
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      doc.width = w;
      doc.height = h;
      doc.layerSeq = 1;
      const bg = makeLayer(psT('Background', 'Arrière-plan', 'Fondo'), w, h, 'transparent');
      bg.ctx.drawImage(img, 0, 0, w, h);
      doc.layers = [bg];
      doc.activeLayerIdx = 0;
      doc.adj = defaultAdj();
      doc.activeFilter = 'none';
      doc.fileShare = share || '';
      doc.fileRel = rel || '';
      doc.fileName = name || 'photo.png';
      doc.dirty = false;
      doc.compareBefore = false;
      cmpBtn.classList.remove('primary');
      const snap = createLayerCanvas(w, h);
      snap.getContext('2d').drawImage(img, 0, 0, w, h);
      doc.originalSnapshot = snap;
      doc.history = [];
      doc.historyIdx = -1;

      const ext = (doc.fileName.split('.').pop() || '').toLowerCase();
      if (ext === 'jpg' || ext === 'jpeg') expFmt.value = 'image/jpeg';
      else if (ext === 'webp') expFmt.value = 'image/webp';
      else expFmt.value = 'image/png';

      syncSlidersUI();
      syncFilterButtonsUI();
      syncDimsInputs();
      pushHistory();
      doc.dirty = false;
      renderLayerList();
      renderComposite(true);
      requestAnimationFrame(fitZoom);
    }

    function initBlankDocument(w, h, bg) {
      doc.width = w;
      doc.height = h;
      doc.layerSeq = 1;
      const lay = makeLayer(psT('Background', 'Arrière-plan', 'Fondo'), w, h, bg);
      doc.layers = [lay];
      doc.activeLayerIdx = 0;
      doc.adj = defaultAdj();
      doc.activeFilter = 'none';
      doc.fileShare = '';
      doc.fileRel = '';
      doc.fileName = 'untitled.png';
      doc.dirty = false;
      doc.compareBefore = false;
      cmpBtn.classList.remove('primary');
      const snap = createLayerCanvas(w, h);
      snap.getContext('2d').drawImage(lay.canvas, 0, 0);
      doc.originalSnapshot = snap;
      doc.history = [];
      doc.historyIdx = -1;
      syncSlidersUI();
      syncFilterButtonsUI();
      syncDimsInputs();
      pushHistory();
      doc.dirty = false;
      renderLayerList();
      renderComposite(true);
      requestAnimationFrame(fitZoom);
    }

    function loadLocalImageFile(file) {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => initDocumentFromImage(img, '', '', file.name);
        img.onerror = () => showAjaxError(psT('Failed to load image.', 'Impossible de charger l\'image.', 'No se pudo cargar la imagen.'));
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }

    function loadFromServer(share, rel, name) {
      const url = `/?share=${encodeURIComponent(share)}&download_file=${encodeURIComponent(rel)}&inline=1&_t=${Date.now()}`;
      const img = new Image();
      img.onload = () => initDocumentFromImage(img, share, rel, name || rel.split('/').pop());
      img.onerror = () => showAjaxError(psT('Cannot open image from IsrBox.', 'Impossible d\'ouvrir cette image.', 'No se pudo abrir la imagen.'));
      img.src = url;
    }

    function exportCompositeBlob(mime, quality) {
      return new Promise((resolve, reject) => {
        const out = createLayerCanvas(doc.width, doc.height);
        const octx = out.getContext('2d', { willReadFrequently: true });
        if (mime === 'image/jpeg') {
          octx.fillStyle = '#ffffff';
          octx.fillRect(0, 0, doc.width, doc.height);
        }
        renderCompositeTo(octx, doc.width, doc.height, true);
        out.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Canvas export failed'));
        }, mime, quality);
      });
    }

    async function saveToServer(share, fullRel) {
      try {
        const ext = (fullRel.split('.').pop() || '').toLowerCase();
        const mime = (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : (ext === 'webp' ? 'image/webp' : expFmt.value);
        const q = Math.max(0.1, Math.min(1, Number(expQ.value) / 100));
        const blob = await exportCompositeBlob(mime, q);
        const cleanRel = fullRel.replace(/^\/+/, '');
        const slash = cleanRel.lastIndexOf('/');
        const dirPath = slash >= 0 ? cleanRel.slice(0, slash) : '';
        const fname = slash >= 0 ? cleanRel.slice(slash + 1) : cleanRel;

        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', 'ajax_upload');
        fd.append('share', share);
        fd.append('path', dirPath);
        fd.append('rel_file_path', fname);
        fd.append('file', blob, fname);

        const resp = await fetch('/api/desktop.php', { method: 'POST', body: fd });
        const res = await resp.json();
        if (!res.ok) {
          showAjaxError(res.error || 'Save error');
          return;
        }
        doc.fileShare = share;
        doc.fileRel = cleanRel;
        doc.fileName = fname;
        doc.dirty = false;
        updateStatusBar();
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        window.dispatchEvent(new CustomEvent('isrbox:photo-saved', { detail: { share, rel: cleanRel, name: fname } }));
        showToast(`💾 ${fname} — ${psT('Saved!', 'Enregistré !', '¡Guardado!')}`, 'ok');
      } catch (err) {
        showAjaxError(String(err && err.message ? err.message : err));
      }
    }

    function triggerSaveAs() {
      const extMap = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
      const defExt = extMap[expFmt.value] || '.png';
      const base = (doc.fileName || 'photo').replace(/\.[^.]+$/, '');
      const initRel = doc.fileRel || `Pictures/${base}${defExt}`;
      if (window.EditorUtils && typeof window.EditorUtils.openServerFileModal === 'function') {
        window.EditorUtils.openServerFileModal({
          mode: 'save',
          title: '💾 ' + psT('Save Image to IsrBox', 'Enregistrer l\'image sur IsrBox', 'Guardar imagen en IsrBox'),
          initialShare: doc.fileShare || 'home',
          initialRel: initRel,
          defaultExt: defExt,
          onConfirm: (sh, rel) => saveToServer(sh, rel)
        });
      } else {
        b.querySelector('.ps-act-dl').click();
      }
    }

    // Topbar file actions
    const newModal = b.querySelector('.ps-new-modal');
    b.querySelector('.ps-act-new').onclick = () => newModal.classList.add('open');
    b.querySelector('.ps-new-cancel').onclick = () => newModal.classList.remove('open');
    newModal.querySelectorAll('.ps-chip').forEach(ch => {
      ch.onclick = () => {
        b.querySelector('.ps-new-w').value = ch.dataset.pw;
        b.querySelector('.ps-new-h').value = ch.dataset.ph;
      };
    });
    b.querySelector('.ps-new-ok').onclick = () => {
      const w = Math.max(16, Math.min(8192, parseInt(b.querySelector('.ps-new-w').value, 10) || 1280));
      const h = Math.max(16, Math.min(8192, parseInt(b.querySelector('.ps-new-h').value, 10) || 800));
      const bg = b.querySelector('.ps-new-bg').value;
      newModal.classList.remove('open');
      initBlankDocument(w, h, bg);
    };

    b.querySelector('.ps-act-open-srv').onclick = () => {
      if (window.EditorUtils && typeof window.EditorUtils.openServerFileModal === 'function') {
        window.EditorUtils.openServerFileModal({
          mode: 'open',
          title: '📁 ' + psT('Open Image from IsrBox', 'Ouvrir une image depuis IsrBox', 'Abrir imagen desde IsrBox'),
          initialShare: doc.fileShare || 'home',
          initialRel: 'Pictures/',
          filterFn: (name) => typeof isImageFile === 'function' ? isImageFile(name) : /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(name),
          onConfirm: (sh, rel, name) => loadFromServer(sh, rel, name)
        });
      }
    };
    const photosBtn = b.querySelector('.ps-act-photos');
    if (photosBtn) {
      photosBtn.onclick = () => {
        if (typeof openPhotosWindow === 'function') openPhotosWindow();
      };
    }
    b.querySelector('.ps-act-import-pc').onclick = () => { fileInput.value = ''; fileInput.click(); };
    fileInput.onchange = () => {
      const f = fileInput.files && fileInput.files[0];
      if (f) loadLocalImageFile(f);
    };

    b.querySelector('.ps-act-save').onclick = () => {
      if (doc.fileShare && doc.fileRel) saveToServer(doc.fileShare, doc.fileRel);
      else triggerSaveAs();
    };
    b.querySelector('.ps-act-saveas').onclick = triggerSaveAs;

    b.querySelector('.ps-act-dl').onclick = async () => {
      try {
        const mime = expFmt.value;
        const ext = mime === 'image/jpeg' ? '.jpg' : (mime === 'image/webp' ? '.webp' : '.png');
        const q = Math.max(0.1, Math.min(1, Number(expQ.value) / 100));
        const blob = await exportCompositeBlob(mime, q);
        const fname = (doc.fileName || 'photo').replace(/\.[^.]+$/, '') + ext;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = fname;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      } catch (e) {
        showAjaxError('Export error');
      }
    };

    // Multi-format Converter & Compressor modal
    const convModal = b.querySelector('.ps-conv-modal');
    const convFmtBtns = Array.from(convModal.querySelectorAll('.ps-conv-fmt-btn'));
    const convAvifBtn = convModal.querySelector('.ps-conv-avif-btn');
    const convQBox = convModal.querySelector('.ps-conv-q-box');
    const convQInp = convModal.querySelector('.ps-conv-q');
    const convQVal = convModal.querySelector('.ps-conv-qval');
    const convQPresets = Array.from(convModal.querySelectorAll('.ps-conv-qpreset'));
    const convTargetEn = convModal.querySelector('.ps-conv-target-en');
    const convTargetKb = convModal.querySelector('.ps-conv-target-kb');
    const convIcoBox = convModal.querySelector('.ps-conv-ico-box');
    const convIcoBtns = Array.from(convModal.querySelectorAll('.ps-conv-icosz'));
    const convScaleBox = convModal.querySelector('.ps-conv-scale-box');
    const convScaleSel = convModal.querySelector('.ps-conv-scale');
    const convCustomW = convModal.querySelector('.ps-conv-custom-w');
    const convCustomWWrap = convModal.querySelector('.ps-conv-custom-w-wrap');
    const convThumb = convModal.querySelector('.ps-conv-thumb');
    const convOutFmt = convModal.querySelector('.ps-conv-out-fmt');
    const convOutDims = convModal.querySelector('.ps-conv-out-dims');
    const convOrigSz = convModal.querySelector('.ps-conv-orig-sz');
    const convNewSz = convModal.querySelector('.ps-conv-new-sz');
    const convNote = convModal.querySelector('.ps-conv-note');
    const convPct = convModal.querySelector('.ps-conv-pct');

    if (!supportsAvif() && convAvifBtn) {
      convAvifBtn.disabled = true;
      convAvifBtn.title = psT('AVIF encoding is not supported by this browser', 'Encodage AVIF non supporté par ce navigateur', 'Codificación AVIF no soportada por este navegador');
    }

    const CONV_FMT_META = {
      'image/webp': { ext: '.webp', label: 'WEBP', lossy: true },
      'image/jpeg': { ext: '.jpg', label: 'JPEG', lossy: true },
      'image/png': { ext: '.png', label: 'PNG', lossy: false },
      'image/avif': { ext: '.avif', label: 'AVIF', lossy: true },
      'image/bmp': { ext: '.bmp', label: 'BMP', lossy: false },
      'image/x-icon': { ext: '.ico', label: 'ICO', lossy: false },
      'application/pdf': { ext: '.pdf', label: 'PDF', lossy: true },
    };

    const convState = {
      fmt: 'image/webp',
      quality: 80,
      icoSize: 64,
      lastBlob: null,
      lastExt: '.webp',
      origRefBytes: 0,
      thumbUrl: '',
      seq: 0,
      debounceTimer: null,
    };

    function buildCompositeCanvasForConvert(maxDimOverride = 0) {
      const full = createLayerCanvas(doc.width, doc.height);
      renderCompositeTo(full.getContext('2d', { willReadFrequently: true }), doc.width, doc.height, true);
      let tw = doc.width, th = doc.height;
      let maxD = maxDimOverride;
      if (!maxD) {
        const sv = convScaleSel.value;
        if (sv === 'custom') {
          const cw = Math.max(32, Math.min(8192, parseInt(convCustomW.value, 10) || doc.width));
          if (doc.width > cw) {
            const r = cw / doc.width;
            tw = cw;
            th = Math.max(1, Math.round(doc.height * r));
          }
        } else {
          maxD = parseInt(sv, 10) || 0;
        }
      }
      if (maxD > 0 && Math.max(tw, th) > maxD) {
        const r = maxD / Math.max(tw, th);
        tw = Math.max(1, Math.round(tw * r));
        th = Math.max(1, Math.round(th * r));
      }
      if (tw === doc.width && th === doc.height) return full;
      const scaled = createLayerCanvas(tw, th);
      const sctx = scaled.getContext('2d', { willReadFrequently: true });
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(full, 0, 0, tw, th);
      return scaled;
    }

    async function encodeCanvasByFormat(canvas, fmt, quality01, icoSize) {
      if (fmt === 'image/bmp') return encodeCanvasToBmpBlob(canvas);
      if (fmt === 'image/x-icon') return encodeCanvasToIcoBlob(canvas, icoSize);
      if (fmt === 'application/pdf') return encodeCanvasToPdfBlob(canvas, quality01);
      const out = createLayerCanvas(canvas.width, canvas.height);
      const octx = out.getContext('2d');
      if (fmt === 'image/jpeg') {
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, out.width, out.height);
      }
      octx.drawImage(canvas, 0, 0);
      return new Promise((resolve, reject) => {
        out.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Format export failed: ' + fmt));
        }, fmt, quality01);
      });
    }

    async function computeConvertedResult() {
      const mySeq = ++convState.seq;
      const metaFmt = CONV_FMT_META[convState.fmt] || CONV_FMT_META['image/webp'];
      convNewSz.textContent = '…';
      convNote.textContent = '';

      try {
        let canvas = buildCompositeCanvasForConvert(0);
        let usedQ = Math.max(0.1, Math.min(1, convState.quality / 100));
        let blob = null;
        let autoNote = '';

        if (metaFmt.lossy && convTargetEn.checked) {
          const targetBytes = Math.max(10, parseInt(convTargetKb.value, 10) || 250) * 1024;
          let lo = 0.08, hi = 0.96, bestBlob = null, bestQ = lo;
          // First check if high quality already fits
          const hiBlob = await encodeCanvasByFormat(canvas, convState.fmt, hi, convState.icoSize);
          if (mySeq !== convState.seq) return;
          if (hiBlob.size <= targetBytes) {
            bestBlob = hiBlob; bestQ = hi;
          } else {
            for (let step = 0; step < 7; step++) {
              const mid = (lo + hi) / 2;
              const bTest = await encodeCanvasByFormat(canvas, convState.fmt, mid, convState.icoSize);
              if (mySeq !== convState.seq) return;
              if (bTest.size <= targetBytes) {
                bestBlob = bTest; bestQ = mid; lo = mid;
              } else {
                hi = mid;
              }
            }
            if (!bestBlob) {
              // Still above target even at minimum quality: gently downscale up to 3 steps
              let cur = canvas;
              for (let s = 0; s < 3; s++) {
                const nw = Math.max(64, Math.round(cur.width * 0.78));
                const nh = Math.max(64, Math.round(cur.height * 0.78));
                const nextC = createLayerCanvas(nw, nh);
                const nctx = nextC.getContext('2d');
                nctx.imageSmoothingEnabled = true;
                nctx.imageSmoothingQuality = 'high';
                nctx.drawImage(cur, 0, 0, nw, nh);
                cur = nextC;
                const bTest = await encodeCanvasByFormat(cur, convState.fmt, 0.35, convState.icoSize);
                if (mySeq !== convState.seq) return;
                bestBlob = bTest; bestQ = 0.35; canvas = cur;
                if (bTest.size <= targetBytes) break;
              }
            }
          }
          blob = bestBlob;
          usedQ = bestQ;
          autoNote = `${psT('Auto quality:', 'Qualité auto :', 'Calidad auto:')} ${Math.round(usedQ * 100)}%`;
        } else {
          blob = await encodeCanvasByFormat(canvas, convState.fmt, usedQ, convState.icoSize);
          if (mySeq !== convState.seq) return;
        }

        convState.lastBlob = blob;
        convState.lastExt = metaFmt.ext;
        const outW = convState.fmt === 'image/x-icon' ? convState.icoSize : canvas.width;
        const outH = convState.fmt === 'image/x-icon' ? convState.icoSize : canvas.height;
        convOutFmt.textContent = metaFmt.label;
        convOutDims.textContent = `${outW} × ${outH} px`;
        convOrigSz.textContent = formatByteSize(convState.origRefBytes);
        convNewSz.textContent = formatByteSize(blob.size);
        convNote.textContent = autoNote;

        if (convState.origRefBytes > 0) {
          const diffPct = Math.round((1 - blob.size / convState.origRefBytes) * 100);
          if (diffPct > 0) {
            convPct.textContent = `−${diffPct}%`;
            convPct.classList.remove('neutral');
          } else if (diffPct < 0) {
            convPct.textContent = `+${Math.abs(diffPct)}%`;
            convPct.classList.add('neutral');
          } else {
            convPct.textContent = '0%';
            convPct.classList.add('neutral');
          }
        } else {
          convPct.textContent = '—';
          convPct.classList.add('neutral');
        }

        if (convState.thumbUrl) { URL.revokeObjectURL(convState.thumbUrl); convState.thumbUrl = ''; }
        if (convState.fmt === 'application/pdf') {
          convThumb.src = canvas.toDataURL('image/jpeg', 0.65);
        } else {
          convState.thumbUrl = URL.createObjectURL(blob);
          convThumb.src = convState.thumbUrl;
        }
      } catch (err) {
        if (mySeq !== convState.seq) return;
        convNewSz.textContent = 'Erreur';
        convNote.textContent = String(err && err.message ? err.message : err);
      }
    }

    function scheduleConvertPreview() {
      clearTimeout(convState.debounceTimer);
      convState.debounceTimer = setTimeout(computeConvertedResult, 90);
    }

    function syncConvControlsUI() {
      const metaFmt = CONV_FMT_META[convState.fmt] || CONV_FMT_META['image/webp'];
      convFmtBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.fmt === convState.fmt));
      convQBox.style.display = metaFmt.lossy ? '' : 'none';
      convIcoBox.style.display = convState.fmt === 'image/x-icon' ? '' : 'none';
      convScaleBox.style.display = convState.fmt === 'image/x-icon' ? 'none' : '';
      const isCustom = convScaleSel.value === 'custom';
      convCustomW.disabled = !isCustom;
      convCustomWWrap.style.opacity = isCustom ? '1' : '.45';
      convTargetKb.disabled = !convTargetEn.checked;
      convQInp.disabled = convTargetEn.checked;
    }

    async function openConvertModal() {
      convModal.classList.add('open');
      syncConvControlsUI();
      convOrigSz.textContent = '…';
      try {
        const refPng = await exportCompositeBlob('image/png', 1);
        convState.origRefBytes = refPng.size;
      } catch (_) {
        convState.origRefBytes = 0;
      }
      computeConvertedResult();
    }

    b.querySelector('.ps-act-conv').onclick = openConvertModal;
    b.querySelector('.ps-open-conv-side').onclick = openConvertModal;
    convModal.querySelector('.ps-conv-close').onclick = () => convModal.classList.remove('open');

    convFmtBtns.forEach(btn => {
      btn.onclick = () => {
        if (btn.disabled) return;
        convState.fmt = btn.dataset.fmt;
        syncConvControlsUI();
        scheduleConvertPreview();
      };
    });
    convQInp.oninput = () => {
      convState.quality = Number(convQInp.value);
      convQVal.textContent = convState.quality + '%';
      convQPresets.forEach(p => p.classList.toggle('active', Number(p.dataset.q) === convState.quality));
      scheduleConvertPreview();
    };
    convQPresets.forEach(p => {
      p.onclick = () => {
        convTargetEn.checked = false;
        convState.quality = Number(p.dataset.q);
        convQInp.value = convState.quality;
        convQVal.textContent = convState.quality + '%';
        convQPresets.forEach(x => x.classList.toggle('active', x === p));
        syncConvControlsUI();
        scheduleConvertPreview();
      };
    });
    convTargetEn.onchange = () => { syncConvControlsUI(); scheduleConvertPreview(); };
    convTargetKb.oninput = () => scheduleConvertPreview();
    convIcoBtns.forEach(btn => {
      btn.onclick = () => {
        convState.icoSize = Number(btn.dataset.sz) || 64;
        convIcoBtns.forEach(x => x.classList.toggle('active', x === btn));
        scheduleConvertPreview();
      };
    });
    convScaleSel.onchange = () => { syncConvControlsUI(); scheduleConvertPreview(); };
    convCustomW.oninput = () => scheduleConvertPreview();

    convModal.querySelector('.ps-conv-dl').onclick = async () => {
      if (!convState.lastBlob) await computeConvertedResult();
      if (!convState.lastBlob) return;
      const base = (doc.fileName || 'photo').replace(/\.[^.]+$/, '');
      const fname = base + convState.lastExt;
      const url = URL.createObjectURL(convState.lastBlob);
      const a = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`⬇️ ${fname} (${formatByteSize(convState.lastBlob.size)})`, 'ok');
    };

    convModal.querySelector('.ps-conv-save').onclick = async () => {
      if (!convState.lastBlob) await computeConvertedResult();
      if (!convState.lastBlob) return;
      const blobToSave = convState.lastBlob;
      const ext = convState.lastExt;
      const base = (doc.fileName || 'photo').replace(/\.[^.]+$/, '');
      const defaultDir = ext === '.pdf' ? 'Documents' : 'Pictures';
      const initRel = `${defaultDir}/${base}${ext}`;
      if (window.EditorUtils && typeof window.EditorUtils.openServerFileModal === 'function') {
        window.EditorUtils.openServerFileModal({
          mode: 'save',
          title: '💾 ' + psT('Save Converted File to IsrBox', 'Enregistrer le fichier converti sur IsrBox', 'Guardar archivo convertido en IsrBox'),
          initialShare: doc.fileShare || 'home',
          initialRel: initRel,
          defaultExt: ext,
          onConfirm: async (share, fullRel) => {
            try {
              const cleanRel = fullRel.replace(/^\/+/, '');
              const slash = cleanRel.lastIndexOf('/');
              const dirPath = slash >= 0 ? cleanRel.slice(0, slash) : '';
              const fname = slash >= 0 ? cleanRel.slice(slash + 1) : cleanRel;
              const fd = new FormData();
              fd.append('csrf', CSRF_TOKEN);
              fd.append('action', 'ajax_upload');
              fd.append('share', share);
              fd.append('path', dirPath);
              fd.append('rel_file_path', fname);
              fd.append('file', blobToSave, fname);
              const resp = await fetch('/api/desktop.php', { method: 'POST', body: fd });
              const res = await resp.json();
              if (!res.ok) { showAjaxError(res.error || 'Save error'); return; }
              if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
              window.dispatchEvent(new CustomEvent('isrbox:photo-saved', { detail: { share, rel: cleanRel, name: fname } }));
              showToast(`💾 ${fname} (${formatByteSize(blobToSave.size)}) — ${psT('Saved!', 'Enregistré !', '¡Guardado!')}`, 'ok');
              convModal.classList.remove('open');
            } catch (err) {
              showAjaxError(String(err && err.message ? err.message : err));
            }
          }
        });
      }
    };

    b.querySelector('.ps-act-wp').onclick = () => {
      if (typeof setDesktopWallpaper !== 'function') return;
      const scale = Math.min(1, 1920 / Math.max(1, doc.width), 1080 / Math.max(1, doc.height));
      const out = createLayerCanvas(Math.max(1, Math.round(doc.width * scale)), Math.max(1, Math.round(doc.height * scale)));
      const octx = out.getContext('2d');
      const full = createLayerCanvas(doc.width, doc.height);
      renderCompositeTo(full.getContext('2d', { willReadFrequently: true }), doc.width, doc.height, true);
      octx.drawImage(full, 0, 0, out.width, out.height);
      let dataUrl = out.toDataURL('image/webp', 0.86);
      if (!dataUrl || !dataUrl.startsWith('data:image/webp')) dataUrl = out.toDataURL('image/jpeg', 0.85);
      full.width = full.height = 0;
      out.width = out.height = 0;
      setDesktopWallpaper('custom', dataUrl, doc.fileName || 'photo.webp');
    };

    // Keyboard shortcuts when Photo Studio window is focused
    const onKeyDown = (e) => {
      if (typeof focusedWindowId !== 'undefined' && focusedWindowId !== meta.id) return;
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) restoreHistory(doc.historyIdx + 1);
        else restoreHistory(doc.historyIdx - 1);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault(); restoreHistory(doc.historyIdx + 1); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault(); b.querySelector('.ps-act-save').click(); return;
      }
      const k = e.key.toLowerCase();
      const map = { v: 'move', c: 'crop', b: 'brush', e: 'eraser', h: 'clone', k: 'retouch', g: 'fill', d: 'gradient', w: 'wand', i: 'eyedropper', l: 'line', r: 'rect', o: 'ellipse', t: 'text' };
      if (map[k]) { e.preventDefault(); selectTool(map[k]); }
      else if (k === 'x') { e.preventDefault(); b.querySelector('.ps-sw-swap').click(); }
      else if (k === '[') { toolState.brushSize = Math.max(1, toolState.brushSize - 4); renderToolOptions(); }
      else if (k === ']') { toolState.brushSize = Math.min(200, toolState.brushSize + 4); renderToolOptions(); }
    };
    window.addEventListener('keydown', onKeyDown);

    meta.cleanups.push(() => {
      if (compositeRafId) { cancelAnimationFrame(compositeRafId); compositeRafId = 0; }
      clearTimeout(histTimer);
      clearTimeout(convState.debounceTimer);
      if (convState.thumbUrl) { URL.revokeObjectURL(convState.thumbUrl); convState.thumbUrl = ''; }
      freeLayerCanvases(doc.layers);
      doc.history.forEach(s => freeLayerCanvases(s.layers));
      doc.history = [];
      doc.layers = [];
      layerThumbCanvas.width = layerThumbCanvas.height = 0;
      window.removeEventListener('mousemove', onDocMove);
      window.removeEventListener('mouseup', onDocUp);
      window.removeEventListener('keydown', onKeyDown);
    });

    meta.photoApi = { loadFromServer };
    renderToolOptions();

    if (initialShare && initialRel) {
      loadFromServer(initialShare, initialRel, initialName);
    } else {
      initBlankDocument(1280, 800, '#ffffff');
    }
    return meta;
  }

  window.openPhotoEditorWindow = openPhotoEditorWindow;
})();
