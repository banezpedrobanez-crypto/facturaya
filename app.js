/* Diseñado y desarrollado por Pedro Bañez Paucar (PB) - 2026
   FacturaYa: foto de la factura -> fila en la tabla (con IGV 18% y total). Todo se queda en tu teléfono. */
(function () {
  'use strict';
  var P = window.FacturaParser;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  /* ---------- Guardado ---------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('No pude guardar. Revisa el espacio del teléfono.'); return false; } }
  };
  var state = {
    rows: store.get('fy.rows', []),
    custom: store.get('fy.types', []),
    memory: store.get('fy.memory', {}),
    q: '', filtro: '', view: 'tabla', draft: null, editingId: null, photoURL: '', rawText: ''
  };

  /* ---------- Utilidades ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Math.round(n * 100 + 1e-9) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }
  function allTypes() { return P.DEFAULT_TYPES.concat(state.custom); }
  function typeColor(name) {
    var t = allTypes().filter(function (x) { return x.name === name; })[0];
    return t ? t.color : '#7C8C83';
  }
  function normFecha(s) {
    var m = String(s).trim().match(/^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2}|\d{4})$/);
    if (!m) return null;
    var d = +m[1], mo = +m[2], y = +m[3]; if (y < 100) y += 2000;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (y < 2000 || y > 2100 || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return { display: p(d) + '/' + p(mo) + '/' + y, iso: y + '-' + p(mo) + '-' + p(d) };
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- Vistas ---------- */
  function show(view, push) {
    state.view = view;
    ['tabla', 'escanear', 'revisar'].forEach(function (v) { $('#v-' + v).hidden = v !== view; });
    window.scrollTo(0, 0);
    if (push !== false) { try { history.pushState({ v: view }, ''); } catch (e) { /* nada */ } }
    if (view === 'tabla') renderTabla();
    var h = $('#v-' + view + ' h1, #v-' + view + ' h2'); if (h) { h.setAttribute('tabindex', '-1'); }
  }
  window.addEventListener('popstate', function (e) {
    var v = e.state && e.state.v ? e.state.v : 'tabla';
    if (v === 'revisar' && !state.draft) v = 'tabla';
    show(v, false);
  });

  /* ---------- Tabla ---------- */
  function rowCalc(r) { return P.calc(r.subtotal); }
  function filtered() {
    var q = P.normKey(state.q);
    return state.rows.filter(function (r) {
      var hit = !q || P.normKey(r.empresa).indexOf(q) !== -1 || P.normKey(r.detalle).indexOf(q) !== -1 || String(r.ruc).indexOf(q.replace(/\s/g, '')) !== -1;
      return hit && (!state.filtro || r.tipo === state.filtro);
    }).sort(function (a, b) { return (b.fechaISO || '').localeCompare(a.fechaISO || '') || b.id.localeCompare(a.id); });
  }
  function renderChips() {
    var used = {}; state.rows.forEach(function (r) { if (r.tipo) used[r.tipo] = 1; });
    var names = Object.keys(used);
    var html = '<button type="button" class="chip" data-f="" aria-pressed="' + (state.filtro === '') + '">Todos</button>';
    names.forEach(function (n) {
      html += '<button type="button" class="chip" data-f="' + esc(n) + '" aria-pressed="' + (state.filtro === n) + '"><i style="background:' + typeColor(n) + '"></i>' + esc(n) + '</button>';
    });
    $('#chips').innerHTML = html;
    $('#chips').hidden = names.length === 0;
  }
  function renderTabla() {
    if (state.filtro && !state.rows.some(function (r) { return r.tipo === state.filtro; })) state.filtro = '';
    var list = filtered();
    var s = 0, i = 0, t = 0;
    list.forEach(function (r) { var c = rowCalc(r); s += +c.subtotal || 0; i += +c.igv || 0; t += +c.total || 0; });
    $('#s-sub').textContent = 'S/ ' + money(s); $('#s-igv').textContent = 'S/ ' + money(i); $('#s-tot').textContent = 'S/ ' + money(t);
    renderChips();
    var empty = state.rows.length === 0, none = !empty && list.length === 0;
    $('#empty').hidden = !(empty || none);
    $('#empty-text').innerHTML = empty ? 'Aún no tienes facturas. Toca <b>Escanear</b> y toma la primera foto.' : 'No hay facturas con esa búsqueda.';
    $('#tablewrap').hidden = list.length === 0;
    $('#btn-xlsx').disabled = list.length === 0;
    $('#btn-xlsx').style.opacity = list.length === 0 ? '.45' : '1';
    $('#count').textContent = empty ? '' : (list.length === state.rows.length ? list.length + ' facturas' : 'Mostrando ' + list.length + ' de ' + state.rows.length);
    $('#tbody').innerHTML = list.map(function (r) {
      var c = rowCalc(r);
      return '<tr data-id="' + esc(r.id) + '" tabindex="0"><td>' + esc(r.fecha) + '</td><td>' + esc(r.ruc) + '</td><td class="emp" title="' + esc(r.empresa) + '">' + esc(r.empresa) + '</td><td class="det" title="' + esc(r.detalle) + '">' + esc(r.detalle) + '</td><td>' +
        (r.tipo ? '<span class="tp"><i style="background:' + typeColor(r.tipo) + '"></i>' + esc(r.tipo) + '</span>' : '') +
        '</td><td class="libre">' + esc(r.nota || '') + '</td><td class="n">' + c.subtotal + '</td><td class="n">' + c.igv + '</td><td class="n">' + c.total + '</td></tr>';
    }).join('');
  }

  /* ---------- Excel ---------- */
  function serial(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return null;
    return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
  }
  function exportXlsx() {
    var list = filtered().slice().sort(function (a, b) { return (a.fechaISO || '').localeCompare(b.fechaISO || '') || a.id.localeCompare(b.id); });
    if (!list.length) return;
    if (!window.XLSX) { toast('No cargó el módulo de Excel. Abre la app otra vez.'); return; }
    var X = window.XLSX;
    var head = ['Fecha', 'RUC', 'Empresa', 'Detalle', 'Tipo', 'Nota', 'Subtotal', 'IGV 18%', 'Total'];
    var ws = {}, put = function (c, r, cell) { ws[X.utils.encode_cell({ c: c, r: r })] = cell; };
    head.forEach(function (h, c) { put(c, 0, { t: 's', v: h }); });
    list.forEach(function (row, idx) {
      var r = idx + 1, n = r + 1, c = P.calc(row.subtotal), sd = serial(row.fechaISO);
      put(0, r, sd == null ? { t: 's', v: row.fecha } : { t: 'n', v: sd, z: 'dd/mm/yyyy' });
      put(1, r, { t: 's', v: String(row.ruc || '') });
      put(2, r, { t: 's', v: row.empresa || '' });
      put(3, r, { t: 's', v: row.detalle || '' });
      put(4, r, { t: 's', v: row.tipo || '' });
      put(5, r, { t: 's', v: row.nota || '' });
      put(6, r, { t: 'n', v: +c.subtotal, z: '#,##0.00' });
      put(7, r, { t: 'n', f: 'ROUND(G' + n + '*0.18,2)', v: +c.igv, z: '#,##0.00' });
      put(8, r, { t: 'n', f: 'G' + n + '+H' + n, v: +c.total, z: '#,##0.00' });
    });
    var last = list.length + 1, tr = list.length + 1, ts = 0, ti = 0, tt = 0;
    list.forEach(function (row) { var c = P.calc(row.subtotal); ts += +c.subtotal; ti += +c.igv; tt += +c.total; });
    put(5, tr, { t: 's', v: 'Suma' });
    put(6, tr, { t: 'n', f: 'SUM(G2:G' + last + ')', v: P.round2(ts), z: '#,##0.00' });
    put(7, tr, { t: 'n', f: 'SUM(H2:H' + last + ')', v: P.round2(ti), z: '#,##0.00' });
    put(8, tr, { t: 'n', f: 'SUM(I2:I' + last + ')', v: P.round2(tt), z: '#,##0.00' });
    ws['!ref'] = 'A1:I' + (tr + 1);
    ws['!cols'] = [{ wch: 12 }, { wch: 13 }, { wch: 30 }, { wch: 34 }, { wch: 14 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
    var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Facturas');
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    try {
      X.writeFile(wb, 'FacturaYa-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '.xlsx');
      toast('Excel listo: ' + list.length + (list.length === 1 ? ' fila' : ' filas'));
    } catch (e) { toast('No pude crear el Excel. Intenta otra vez.'); }
  }

  /* ---------- Lectura de la foto ---------- */
  var workerPromise = null;
  function abs(p) { return new URL(p, document.baseURI).href; }
  var progressCb = function () {};
  function getWorker() {
    if (!workerPromise) {
      workerPromise = window.Tesseract.createWorker('spa', 1, {
        workerPath: abs('vendor/worker.min.js'),
        corePath: abs('vendor'),
        langPath: abs('vendor'),
        gzip: true, workerBlobURL: false, cacheMethod: 'none',
        logger: function (m) { progressCb(m); }
      }).catch(function (e) { workerPromise = null; throw e; });
    }
    return workerPromise;
  }
  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return loadViaImg(file); });
    }
    return loadViaImg(file);
  }
  function loadViaImg(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); res(im); };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('imagen')); };
      im.src = u;
    });
  }
  function prepare(bmp) {
    var w = bmp.width, h = bmp.height, long = Math.max(w, h);
    var scale = long > 2000 ? 2000 / long : (long < 1400 ? 1400 / long : 1);
    var cv = document.createElement('canvas'); cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    var W = cv.width, H = cv.height, img = ctx.getImageData(0, 0, W, H), d = img.data, i, x, y, g;
    var gray = new Uint8ClampedArray(W * H);
    for (i = 0; i < gray.length; i++) { gray[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0; }
    // Quita sombras y luz despareja: divide cada punto entre el brillo promedio de su alrededor.
    var S = W + 1, integ = new Uint32Array(S * (H + 1)), row;
    for (y = 0; y < H; y++) { row = 0; for (x = 0; x < W; x++) { row += gray[y * W + x]; integ[(y + 1) * S + x + 1] = integ[y * S + x + 1] + row; } }
    var r = Math.max(15, Math.round(Math.min(W, H) / 25)), out = new Uint8ClampedArray(W * H), hist = new Uint32Array(256);
    for (y = 0; y < H; y++) {
      var y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
      for (x = 0; x < W; x++) {
        var x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
        var mean = (integ[y1 * S + x1] - integ[y0 * S + x1] - integ[y1 * S + x0] + integ[y0 * S + x0]) / ((x1 - x0) * (y1 - y0));
        g = Math.min(255, (gray[y * W + x] * 205) / Math.max(40, mean));
        out[y * W + x] = g; hist[g | 0]++;
      }
    }
    var total = W * H, acc = 0, lo = 0, hi = 255;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > total * 0.02) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > total * 0.35) { hi = i; break; } }
    var span = Math.max(40, hi - lo);
    for (i = 0; i < out.length; i++) { g = Math.max(0, Math.min(255, ((out[i] - lo) * 255 / span) | 0)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g; d[i * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return cv;
  }
  // Junta las palabras por fila usando su posición en la foto (corrige la inclinación de la foto).
  function rebuildText(data) {
    var words = ((data && data.words) || []).filter(function (w) { return w && w.text && w.text.trim() && w.bbox && w.confidence > 10; });
    if (words.length < 3) return (data && data.text) || '';
    var items = words.map(function (w) {
      return { t: w.text.trim(), x0: w.bbox.x0, x1: w.bbox.x1, xc: (w.bbox.x0 + w.bbox.x1) / 2, yc: (w.bbox.y0 + w.bbox.y1) / 2, h: Math.max(4, w.bbox.y1 - w.bbox.y0) };
    });
    var slopes = [];
    ((data && data.lines) || []).forEach(function (ln) {
      var ws = (ln.words || []).filter(function (w) { return w.text && w.text.trim() && w.bbox; });
      if (ws.length < 3) return;
      var a = ws[0].bbox, b = ws[ws.length - 1].bbox, dx = (b.x0 + b.x1) / 2 - (a.x0 + a.x1) / 2;
      if (dx > 150) slopes.push(((b.y0 + b.y1) / 2 - (a.y0 + a.y1) / 2) / dx);
    });
    slopes.sort(function (p, q) { return p - q; });
    var slope = slopes.length ? slopes[Math.floor(slopes.length / 2)] : 0;
    slope = Math.max(-0.2, Math.min(0.2, slope));
    items.forEach(function (it) { it.y = it.yc - slope * it.xc; });
    var hs = items.map(function (i) { return i.h; }).sort(function (p, q) { return p - q; });
    var mh = hs[Math.floor(hs.length / 2)];
    items.sort(function (p, q) { return p.y - q.y; });
    var rows = [], cur = null;
    items.forEach(function (it) {
      if (cur && Math.abs(it.y - cur.mean) < mh * 0.6) { cur.list.push(it); cur.mean = (cur.mean * (cur.list.length - 1) + it.y) / cur.list.length; }
      else { cur = { list: [it], mean: it.y }; rows.push(cur); }
    });
    return rows.map(function (r) {
      r.list.sort(function (p, q) { return p.x0 - q.x0; });
      var s = '', prev = null;
      r.list.forEach(function (w) { s += (prev ? (w.x0 - prev.x1 > mh * 2.5 ? '   ' : ' ') : '') + w.t; prev = w; });
      return s;
    }).join('\n');
  }
  // Lee la foto con varios modos y se queda con el que encuentre más datos.
  function readWith(w, cv, psm) {
    return w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: String(psm) })
      .then(function () { return w.recognize(cv); })
      .then(function (r) {
        var text = rebuildText(r && r.data) || (r && r.data && r.data.text) || '';
        return { text: text, res: P.parseInvoice(text, { types: allTypes(), memory: state.memory }) };
      });
  }
  function score(o) { return o.res.missing.length * 2 + (o.res.warning ? 1 : 0); }
  function readBest(w, cv) {
    var modes = [6, 4, 11], best = null;
    function next(i) {
      if (i >= modes.length || (best && score(best) === 0)) return Promise.resolve(best);
      if (i > 0) { setStatus('Leyendo otra vez para estar seguro…'); setBar(0.2); }
      return readWith(w, cv, modes[i]).then(function (o) { if (!best || score(o) < score(best)) best = o; return next(i + 1); });
    }
    return next(0);
  }
  function setStatus(msg, bad) { var s = $('#scan-status'); s.textContent = msg; s.classList.toggle('bad', !!bad); }
  function setBar(p) { $('#bar-fill').style.width = Math.max(6, Math.min(100, Math.round(p * 100))) + '%'; }
  var scanning = false;
  function handleFile(file) {
    if (!file || scanning) return;
    scanning = true;
    $('#busy').hidden = false; setBar(0.06); setStatus('Preparando la foto…');
    var canvasRef;
    loadBitmap(file).then(function (bmp) {
      canvasRef = prepare(bmp);
      var s = Math.min(1, 900 / Math.max(bmp.width, bmp.height)), pc = document.createElement('canvas');
      pc.width = Math.max(1, Math.round(bmp.width * s)); pc.height = Math.max(1, Math.round(bmp.height * s));
      pc.getContext('2d').drawImage(bmp, 0, 0, pc.width, pc.height);
      if (state.photoURL) URL.revokeObjectURL(state.photoURL);
      return new Promise(function (res) { pc.toBlob(function (b) { res(b); }, 'image/jpeg', 0.75); });
    }).then(function (blob) {
      state.photoURL = URL.createObjectURL(blob);
      $('#preview').src = state.photoURL; $('#preview').hidden = false; $('#finder-empty').hidden = true;
      setStatus('Cargando el lector (la primera vez demora un poco)…');
      progressCb = function (m) {
        if (m.status === 'recognizing text') { setStatus('Leyendo la factura… ' + Math.round(m.progress * 100) + '%'); setBar(0.15 + m.progress * 0.85); }
        else if (m.status && /loading|initializ/.test(m.status)) { setBar(0.1 + (m.progress || 0) * 0.05); }
      };
      return getWorker();
    }).then(function (w) { return readBest(w, canvasRef); })
      .then(function (best) {
        state.rawText = best.text;
        state.draft = best.res; state.editingId = null;
        scanning = false; $('#busy').hidden = true;
        openRevisar();
      }).catch(function (e) {
        scanning = false; $('#busy').hidden = true;
        setStatus('No pude leer la foto. Intenta con más luz o escribe los datos a mano.', true);
        if (window.console) console.warn('FacturaYa OCR:', e);
      });
  }

  /* ---------- Revisar ---------- */
  var F = {};
  ['fecha', 'ruc', 'empresa', 'detalle', 'sub', 'nota', 'newtype'].forEach(function (k) { F[k] = function () { return $('#f-' + k); }; });
  function clearErrors() { $$('.err').forEach(function (e) { e.textContent = ''; }); $$('#form input').forEach(function (i) { i.classList.remove('bad'); }); }
  function openRevisar() {
    var d = state.draft; clearErrors();
    F.fecha().value = d.fecha || ''; F.ruc().value = d.ruc || ''; F.empresa().value = d.empresa || '';
    F.detalle().value = d.detalle || ''; F.sub().value = d.subtotal || ''; F.nota().value = d.nota || '';
    state.tipo = d.tipo || '';
    $('#newtype').hidden = true;
    renderTipos(); updateTotals();
    var msgs = [];
    if (d.missing && d.missing.length) msgs.push('No pude leer: ' + d.missing.join(', ') + '. Escríbelo tú.');
    if (d.warning) msgs.push(d.warning);
    var n = $('#notice'); n.hidden = msgs.length === 0; n.textContent = msgs.join(' ');
    $('#raw').hidden = !state.rawText; $('#raw').open = false; $('#raw-text').textContent = state.rawText || '';
    $('#btn-delete').hidden = !state.editingId;
    $('#btn-save').textContent = state.editingId ? 'Guardar cambios' : 'Guardar en la tabla';
    show('revisar');
  }
  function renderTipos() {
    var html = allTypes().map(function (t) {
      return '<button type="button" class="chip" data-t="' + esc(t.name) + '" aria-pressed="' + (state.tipo === t.name) + '"><i style="background:' + t.color + '"></i>' + esc(t.name) + '</button>';
    }).join('');
    html += '<button type="button" class="chip add" id="btn-newtype">+ Crear tipo nuevo</button>';
    $('#tipos').innerHTML = html;
  }
  function updateTotals() {
    var c = P.calc(F.sub().value);
    $('#h-sub').textContent = c.subtotal || '0.00'; $('#h-igv').textContent = c.igv || '0.00';
    $('#h-total').textContent = 'S/ ' + (c.total ? money(+c.total) : '0.00');
  }
  function fail(id, msg) { $('#e-' + id).textContent = msg; var i = $('#f-' + id); if (i) i.classList.add('bad'); }
  function save(ev) {
    ev.preventDefault(); clearErrors();
    var ok = true, f = normFecha(F.fecha().value), ruc = F.ruc().value.replace(/\s/g, ''), emp = F.empresa().value.trim(), c = P.calc(F.sub().value), first = null;
    function bad(id, msg) { fail(id, msg); ok = false; if (!first) first = id; }
    if (!f) bad('fecha', 'Escribe la fecha así: 04/12/2026');
    if (ruc && !/^\d{11}$/.test(ruc)) bad('ruc', 'El RUC tiene 11 números');
    if (!emp) bad('empresa', 'Escribe el nombre de la empresa');
    if (!c.subtotal || +c.subtotal <= 0) bad('sub', 'Escribe el subtotal, por ejemplo 100.00');
    if (!ok) { var el = $('#f-' + first); if (el) el.focus(); return; }
    var row = { id: state.editingId || uid(), fecha: f.display, fechaISO: f.iso, ruc: ruc, empresa: emp, detalle: F.detalle().value.trim(), tipo: state.tipo || '', nota: F.nota().value.trim(), subtotal: c.subtotal };
    if (state.editingId) state.rows = state.rows.map(function (r) { return r.id === row.id ? row : r; });
    else state.rows.push(row);
    learn(row);
    if (!store.set('fy.rows', state.rows)) return;
    store.set('fy.memory', state.memory); store.set('fy.types', state.custom);
    var edit = !!state.editingId; resetScan();
    state.draft = null; state.editingId = null; state.rawText = '';
    show('tabla'); toast(edit ? 'Cambios guardados' : 'Factura guardada');
  }
  function learn(row) {
    var key = P.normKey(row.empresa);
    if (key && row.tipo) state.memory[key] = row.tipo;
    var t = state.custom.filter(function (x) { return x.name === row.tipo; })[0];
    if (t) {
      t.words = t.words || [];
      P.normKey(row.detalle).split(' ').forEach(function (w) { if (w.length >= 5 && t.words.indexOf(w) === -1 && t.words.length < 40) t.words.push(w); });
    }
  }
  function resetScan() {
    if (state.photoURL) { URL.revokeObjectURL(state.photoURL); state.photoURL = ''; }
    $('#preview').hidden = true; $('#preview').removeAttribute('src'); $('#finder-empty').hidden = false; $('#busy').hidden = true;
    setStatus('Toca el botón verde para tomar la foto.');
    $('#cam').value = ''; $('#gal').value = '';
  }
  function addType() {
    var name = F.newtype().value.trim().replace(/\s+/g, ' ');
    if (!name) { $('#e-tipo').textContent = 'Escribe el nombre del tipo'; return; }
    var exists = allTypes().filter(function (t) { return P.normKey(t.name) === P.normKey(name); })[0];
    if (exists) { state.tipo = exists.name; }
    else {
      var color = P.EXTRA_COLORS[state.custom.length % P.EXTRA_COLORS.length];
      state.custom.push({ name: name, color: color, words: [] }); state.tipo = name;
      store.set('fy.types', state.custom);
    }
    $('#e-tipo').textContent = ''; F.newtype().value = ''; $('#newtype').hidden = true; renderTipos();
  }

  /* ---------- Borrar ---------- */
  function askDelete() { $('#modal').hidden = false; $('#m-no').focus(); }
  function doDelete() {
    state.rows = state.rows.filter(function (r) { return r.id !== state.editingId; });
    store.set('fy.rows', state.rows);
    $('#modal').hidden = true; state.draft = null; state.editingId = null; resetScan(); show('tabla'); toast('Factura borrada');
  }

  /* ---------- Eventos ---------- */
  function openEdit(id) {
    var r = state.rows.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    state.draft = { fecha: r.fecha, ruc: r.ruc, empresa: r.empresa, detalle: r.detalle, tipo: r.tipo, subtotal: r.subtotal, nota: r.nota, missing: [], warning: '' };
    state.editingId = id; state.rawText = ''; openRevisar();
  }
  $('#q').addEventListener('input', function (e) { state.q = e.target.value; renderTabla(); });
  $('#chips').addEventListener('click', function (e) { var b = e.target.closest('[data-f]'); if (!b) return; state.filtro = b.getAttribute('data-f'); renderTabla(); });
  $('#tbody').addEventListener('click', function (e) { var tr = e.target.closest('tr'); if (tr) openEdit(tr.getAttribute('data-id')); });
  $('#tbody').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { var tr = e.target.closest('tr'); if (tr) { e.preventDefault(); openEdit(tr.getAttribute('data-id')); } } });
  $('#btn-xlsx').addEventListener('click', exportXlsx);
  $('#btn-scan').addEventListener('click', function () { resetScan(); show('escanear'); });
  $$('[data-go]').forEach(function (b) { b.addEventListener('click', function () { if (!scanning) resetScan(); show(b.getAttribute('data-go')); }); });
  $('#cam').addEventListener('change', function (e) { handleFile(e.target.files && e.target.files[0]); });
  $('#gal').addEventListener('change', function (e) { handleFile(e.target.files && e.target.files[0]); });
  $('#btn-manual').addEventListener('click', function () {
    state.draft = { fecha: '', ruc: '', empresa: '', detalle: '', tipo: '', subtotal: '', nota: '', missing: [], warning: '' };
    state.editingId = null; state.rawText = ''; openRevisar();
  });
  $('#btn-cancel').addEventListener('click', function () { var wasEdit = !!state.editingId; state.draft = null; state.editingId = null; resetScan(); show(wasEdit ? 'tabla' : 'escanear'); });
  $('#form').addEventListener('submit', save);
  $('#f-sub').addEventListener('input', updateTotals);
  $('#tipos').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'btn-newtype') { $('#newtype').hidden = false; F.newtype().focus(); return; }
    state.tipo = b.getAttribute('data-t'); $('#e-tipo').textContent = ''; renderTipos();
  });
  $('#btn-addtype').addEventListener('click', addType);
  F.newtype().addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addType(); } });
  $('#btn-delete').addEventListener('click', askDelete);
  $('#m-no').addEventListener('click', function () { $('#modal').hidden = true; });
  $('#m-yes').addEventListener('click', doDelete);

  /* ---------- Instalar ---------- */
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; $('#btn-install').hidden = false; });
  $('#btn-install').addEventListener('click', function () {
    if (!deferred) return; deferred.prompt();
    deferred.userChoice.then(function () { deferred = null; $('#btn-install').hidden = true; });
  });
  window.addEventListener('appinstalled', function () { $('#btn-install').hidden = true; toast('FacturaYa quedó instalada'); });
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (ios && !standalone) $('#ios-tip').hidden = false;

  /* ---------- Fondos ---------- */
  var FONDOS = [['luz', 'Luz verde'], ['grid', 'Cuadrícula'], ['facturas', 'Facturas'], ['liso', 'Liso']];
  function setFondo(id, say) {
    var f = FONDOS.filter(function (x) { return x[0] === id; })[0] || FONDOS[0];
    document.body.setAttribute('data-bg', f[0]); store.set('fy.bg', f[0]);
    if (say) toast('Fondo: ' + f[1]);
  }
  $('#btn-bg').addEventListener('click', function () {
    var cur = document.body.getAttribute('data-bg'), i = 0;
    FONDOS.forEach(function (x, k) { if (x[0] === cur) i = k; });
    setFondo(FONDOS[(i + 1) % FONDOS.length][0], true);
  });
  setFondo(store.get('fy.bg', 'luz'), false);

  /* ---------- Inicio ---------- */
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* sin internet o sin permiso: la app sigue funcionando */ }); });
  }
  try { history.replaceState({ v: 'tabla' }, ''); } catch (e) { /* nada */ }
  show('tabla', false);
  window.__fy = { state: state, exportXlsx: exportXlsx };
})();
