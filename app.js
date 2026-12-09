/* Diseñado y desarrollado por Pedro Bañez Paucar (PB) - 2026
   FacturaYa: foto de la factura -> fila en la tabla (IGV 18% y total), separada por meses.
   Las fotos se leen solas en segundo plano y, si está conectado, todo se copia a Google Sheets. */
(function () {
  'use strict';
  var P = window.FacturaParser;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  // Enlace de Google Sheets de Pedro (se puede cambiar en Tipos > Google Sheets)
  var GS_DEFAULT = 'https://script.google.com/macros/s/AKfycbyOS3pz2CZcqgID3s-olEEfs2J17Dj1qGSsZpnu9MttOvDomdkqPkbJvPzDZ_oE8Q5m/exec';
  var MES3 = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];

  /* ---------- Guardado ---------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('No pude guardar. Revisa el espacio del teléfono.'); return false; } }
  };
  // Fotos guardadas en el teléfono (IndexedDB), para leerlas aunque cierres la app.
  var fotos = (function () {
    var dbp = null;
    function db() {
      if (!dbp) dbp = new Promise(function (res, rej) {
        if (!window.indexedDB) { rej(new Error('sin indexedDB')); return; }
        var r = indexedDB.open('facturaya', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('fotos'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
      return dbp;
    }
    function run(mode, fn) {
      return db().then(function (d) {
        return new Promise(function (res, rej) {
          var t = d.transaction('fotos', mode), q = fn(t.objectStore('fotos'));
          t.oncomplete = function () { res(q && q.result); };
          t.onerror = function () { rej(t.error); };
        });
      });
    }
    return {
      put: function (k, v) { return run('readwrite', function (s) { return s.put(v, k); }); },
      get: function (k) { return run('readonly', function (s) { return s.get(k); }); },
      del: function (k) { return run('readwrite', function (s) { return s.delete(k); }).catch(function () {}); }
    };
  })();

  var state = {
    rows: store.get('fy.rows', []),
    custom: store.get('fy.types', []),
    memory: store.get('fy.memory', {}),
    nombre: store.get('fy.name', 'Pedro'),
    gsUrl: store.get('fy.gs', GS_DEFAULT),
    gsSheet: store.get('fy.gsSheet', ''),
    delq: store.get('fy.delq', []),
    q: '', filtro: '', mes: '', view: 'inicio', editingId: null, tipo: '', photoURL: '', from: 'inicio'
  };
  // Filas de la versión anterior: ya estaban revisadas.
  state.rows.forEach(function (r) { if (!r.estado) r.estado = 'ok'; if (!r.creado) r.creado = Date.now(); });

  /* ---------- Utilidades ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Math.round((+n || 0) * 100 + 1e-9) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }
  function allTypes() { return P.DEFAULT_TYPES.concat(state.custom); }
  function typeColor(name) {
    var t = allTypes().filter(function (x) { return x.name === name; })[0];
    return t ? t.color : '#8F89B8';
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
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function mesHoy() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function mesDe(r) {
    if (r.fechaISO) return r.fechaISO.slice(0, 7);
    var d = new Date(r.creado || Date.now()); return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function mesLargo(k) { var p = k.split('-'); return MESES[+p[1] - 1] + ' ' + p[0]; }
  function mesCorto(k) { var p = k.split('-'); return MES3[+p[1] - 1] + ' ' + p[0]; }
  function saveRows() { return store.set('fy.rows', state.rows); }
  function totales(list) {
    var s = 0, i = 0, t = 0;
    list.forEach(function (r) { if (r.estado === 'leyendo' || r.estado === 'error') return; var c = P.calc(r.subtotal); s += +c.subtotal || 0; i += +c.igv || 0; t += +c.total || 0; });
    return { sub: s, igv: i, tot: t };
  }

  /* ---------- Saludo y nombre ---------- */
  function saludo() {
    var h = new Date().getHours();
    return h < 5 ? 'Buenas noches' : h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches');
  }
  function renderNombre() { $('#saludo').textContent = saludo(); $('#nombre').textContent = state.nombre; }
  $('#btn-name').addEventListener('click', function () {
    $('#name-show').hidden = true; $('#name-edit').hidden = false;
    var f = $('#f-name'); f.value = state.nombre; f.focus(); f.select();
  });
  $('#name-edit').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('#f-name').value.trim().replace(/\s+/g, ' ');
    if (v) { state.nombre = v; store.set('fy.name', v); }
    $('#name-edit').hidden = true; $('#name-show').hidden = false; renderNombre();
  });
  $('#f-name').addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('#name-edit').hidden = true; $('#name-show').hidden = false; } });

  /* ---------- Vistas ---------- */
  var MAIN = ['inicio', 'historial', 'tipos'];
  function show(view, push) {
    if (state.view === 'camara' && view !== 'camara') stopCamera();
    state.view = view;
    ['inicio', 'historial', 'tipos', 'revisar', 'camara'].forEach(function (v) { $('#v-' + v).hidden = v !== view; });
    $('#nav').hidden = MAIN.indexOf(view) === -1;
    $$('#nav [data-go]').forEach(function (b) { if (b.getAttribute('data-go') === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (MAIN.indexOf(view) !== -1) state.from = view;
    window.scrollTo(0, 0);
    if (push !== false) { try { history.pushState({ v: view }, ''); } catch (e) { /* nada */ } }
    render();
  }
  window.addEventListener('popstate', function (e) {
    var v = e.state && e.state.v ? e.state.v : 'inicio';
    if (v === 'revisar' && !state.editingId) v = 'inicio';
    if (v === 'camara') v = 'inicio';
    show(v, false);
  });
  function render() {
    if (state.view === 'inicio') renderInicio();
    else if (state.view === 'historial') renderHistorial();
    else if (state.view === 'tipos') renderTipos();
    renderStatus();
  }

  /* ---------- Listas ---------- */
  function itemHTML(r) {
    var c = P.calc(r.subtotal);
    if (r.estado === 'leyendo') {
      return '<button type="button" class="item glass" data-id="' + r.id + '"><span class="spin" aria-hidden="true"></span><span class="mid-col"><span class="t1 block">Leyendo la foto…</span><span class="t2 block">' + (r.pos ? 'En cola: ' + r.pos : 'Un momento') + '</span></span></button>';
    }
    var name = r.empresa || 'Sin nombre', col = typeColor(r.tipo);
    var badge = r.estado === 'revisar' ? '<span class="badge warn">Revisar</span>' : (r.estado === 'error' ? '<span class="badge bad">No se pudo leer</span>' : '');
    return '<button type="button" class="item glass" data-id="' + r.id + '">' +
      '<span class="ava" style="background:' + col + '">' + esc(name.charAt(0).toUpperCase()) + '</span>' +
      '<span class="mid-col"><span class="t1" style="display:block">' + esc(name) + '</span>' +
      '<span class="t2" style="display:block">' + esc([r.fecha ? r.fecha.slice(0, 5) : '', r.tipo || r.detalle || ''].filter(Boolean).join(' · ')) + '</span>' + badge + '</span>' +
      '<span class="amt">S/ ' + (c.total ? money(c.total) : '—') + '</span></button>';
  }
  function byNewest(a, b) { return (b.fechaISO || '9').localeCompare(a.fechaISO || '9') || (b.creado || 0) - (a.creado || 0); }

  /* ---------- Inicio ---------- */
  function renderInicio() {
    renderNombre();
    var k = mesHoy(), list = state.rows.filter(function (r) { return mesDe(r) === k; }), t = totales(list);
    $('#mes-pill').textContent = mesCorto(k);
    $('#hero-lbl').textContent = 'Gastado en ' + MESES[+k.slice(5) - 1].toLowerCase();
    var tot = money(t.tot).split('.');
    $('#h-tot').innerHTML = 'S/ ' + tot[0] + '<span>.' + tot[1] + '</span>';
    $('#h-sub').textContent = money(t.sub); $('#h-igv').textContent = money(t.igv);
    $('#h-n').textContent = list.filter(function (r) { return r.estado !== 'leyendo' && r.estado !== 'error'; }).length;
    var by = {}; list.forEach(function (r) { if (r.estado === 'leyendo') return; var c = P.calc(r.subtotal); by[r.tipo || 'Sin tipo'] = (by[r.tipo || 'Sin tipo'] || 0) + (+c.total || 0); });
    $('#mix').innerHTML = t.tot > 0 ? Object.keys(by).map(function (n) { return '<i style="width:' + (by[n] / t.tot * 100).toFixed(2) + '%;background:' + typeColor(n) + '" title="' + esc(n) + '"></i>'; }).join('') : '';
    var recent = list.slice().sort(function (a, b) { return (b.creado || 0) - (a.creado || 0); }).slice(0, 5);
    $('#recent').innerHTML = recent.map(itemHTML).join('');
    $('#empty-inicio').hidden = recent.length > 0;
  }

  /* ---------- Historial ---------- */
  function mesesDisponibles() {
    var m = {}; m[mesHoy()] = 1; state.rows.forEach(function (r) { m[mesDe(r)] = 1; });
    return Object.keys(m).sort().reverse();
  }
  function listaMes() {
    var q = P.normKey(state.q || '');
    return state.rows.filter(function (r) {
      if (mesDe(r) !== state.mes) return false;
      if (state.filtro && r.tipo !== state.filtro) return false;
      if (q && P.normKey(r.empresa || '').indexOf(q) === -1) return false;
      return true;
    }).sort(byNewest);
  }
  function renderHistorial() {
    var meses = mesesDisponibles();
    if (!state.mes || meses.indexOf(state.mes) === -1) state.mes = meses[0];
    $('#meses').innerHTML = meses.map(function (k) { return '<button type="button" class="chip" data-m="' + k + '" aria-pressed="' + (k === state.mes) + '">' + mesCorto(k) + '</button>'; }).join('');
    var delMes = state.rows.filter(function (r) { return mesDe(r) === state.mes; });
    var used = {}; delMes.forEach(function (r) { if (r.tipo) used[r.tipo] = 1; });
    if (state.filtro && !used[state.filtro]) state.filtro = '';
    $('#chips').innerHTML = ['<button type="button" class="chip" data-f="" aria-pressed="' + (!state.filtro) + '">Todos</button>'].concat(Object.keys(used).map(function (n) {
      return '<button type="button" class="chip" data-f="' + esc(n) + '" aria-pressed="' + (state.filtro === n) + '"><i style="background:' + typeColor(n) + '"></i>' + esc(n) + '</button>';
    })).join('');
    var list = listaMes(), t = totales(list), n = list.filter(function (r) { return r.estado !== 'leyendo' && r.estado !== 'error'; }).length;
    $('#m-lbl').textContent = mesLargo(state.mes) + ' · ' + n + (n === 1 ? ' factura' : ' facturas') + (state.filtro || state.q ? ' (filtradas)' : '');
    $('#m-tot').textContent = 'S/ ' + money(t.tot);
    $('#m-extra').innerHTML = 'Subtotal ' + money(t.sub) + '<br>IGV ' + money(t.igv);
    $('#hlist').innerHTML = list.map(itemHTML).join('');
    $('#empty-hist').hidden = list.length > 0;
    $('#empty-hist-text').textContent = delMes.length ? 'No hay facturas con ese nombre o tipo.' : 'No hay facturas en ' + mesLargo(state.mes).toLowerCase() + '.';
  }
  $('#meses').addEventListener('click', function (e) { var b = e.target.closest('[data-m]'); if (!b) return; state.mes = b.getAttribute('data-m'); state.filtro = ''; renderHistorial(); });
  $('#chips').addEventListener('click', function (e) { var b = e.target.closest('[data-f]'); if (!b) return; state.filtro = b.getAttribute('data-f'); renderHistorial(); });
  $('#q').addEventListener('input', function (e) { state.q = e.target.value; renderHistorial(); });

  /* ---------- Tipos ---------- */
  function renderTipos() {
    var k = mesHoy(), list = state.rows.filter(function (r) { return mesDe(r) === k; });
    var sum = {}, cnt = {};
    list.forEach(function (r) { if (r.estado === 'leyendo' || !r.tipo) return; sum[r.tipo] = (sum[r.tipo] || 0) + (+P.calc(r.subtotal).total || 0); cnt[r.tipo] = (cnt[r.tipo] || 0) + 1; });
    $('#tlist').innerHTML = allTypes().map(function (t) {
      var custom = state.custom.some(function (c) { return c.name === t.name; });
      return '<div class="item glass" style="cursor:default"><span class="ava" style="background:' + t.color + '">' + esc(t.name.charAt(0)) + '</span>' +
        '<span class="mid-col"><span class="t1" style="display:block">' + esc(t.name) + '</span><span class="t2" style="display:block">' + (cnt[t.name] || 0) + ' este mes' + (custom ? ' · creado por ti' : '') + '</span></span>' +
        '<span class="amt">S/ ' + money(sum[t.name] || 0) + '</span>' +
        (custom ? '<button type="button" class="icon-btn" data-del="' + esc(t.name) + '" aria-label="Borrar el tipo ' + esc(t.name) + '"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : '') + '</div>';
    }).join('');
    renderGs();
  }
  function addType(name) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name) return null;
    var exists = allTypes().filter(function (t) { return P.normKey(t.name) === P.normKey(name); })[0];
    if (exists) return exists.name;
    var color = P.EXTRA_COLORS[state.custom.length % P.EXTRA_COLORS.length];
    state.custom.push({ name: name, color: color, words: [] });
    store.set('fy.types', state.custom);
    return name;
  }
  $('#newtype-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('#f-tnew').value;
    if (!v.trim()) { $('#e-tnew').textContent = 'Escribe el nombre del tipo'; return; }
    $('#e-tnew').textContent = ''; addType(v); $('#f-tnew').value = ''; renderTipos(); toast('Tipo creado');
  });
  $('#tlist').addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]'); if (!b) return;
    var n = b.getAttribute('data-del');
    state.custom = state.custom.filter(function (c) { return c.name !== n; });
    store.set('fy.types', state.custom); renderTipos(); toast('Tipo borrado. Las facturas lo mantienen.');
  });

  /* ---------- Excel (copia del mes) ---------- */
  function serial(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return null;
    return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
  }
  function exportXlsx() {
    var list = state.rows.filter(function (r) { return mesDe(r) === state.mes && r.estado !== 'leyendo' && r.estado !== 'error'; })
      .sort(function (a, b) { return (a.fechaISO || '').localeCompare(b.fechaISO || '') || (a.creado || 0) - (b.creado || 0); });
    if (!list.length) { toast('No hay facturas en este mes'); return; }
    if (!window.XLSX) { toast('No cargó el módulo de Excel. Abre la app otra vez.'); return; }
    var X = window.XLSX;
    var head = ['Fecha', 'RUC', 'Empresa', 'Detalle', 'Tipo', 'Nota', 'Subtotal', 'IGV 18%', 'Total'];
    var ws = {}, put = function (c, r, cell) { ws[X.utils.encode_cell({ c: c, r: r })] = cell; };
    head.forEach(function (h, c) { put(c, 0, { t: 's', v: h }); });
    var ts = 0, ti = 0, tt = 0;
    list.forEach(function (row, idx) {
      var r = idx + 1, n = r + 1, c = P.calc(row.subtotal), sd = serial(row.fechaISO);
      ts += +c.subtotal || 0; ti += +c.igv || 0; tt += +c.total || 0;
      put(0, r, sd == null ? { t: 's', v: row.fecha || '' } : { t: 'n', v: sd, z: 'dd/mm/yyyy' });
      put(1, r, { t: 's', v: String(row.ruc || '') });
      put(2, r, { t: 's', v: row.empresa || '' });
      put(3, r, { t: 's', v: row.detalle || '' });
      put(4, r, { t: 's', v: row.tipo || '' });
      put(5, r, { t: 's', v: row.nota || '' });
      put(6, r, { t: 'n', v: +c.subtotal || 0, z: '#,##0.00' });
      put(7, r, { t: 'n', f: 'ROUND(G' + n + '*0.18,2)', v: +c.igv || 0, z: '#,##0.00' });
      put(8, r, { t: 'n', f: 'G' + n + '+H' + n, v: +c.total || 0, z: '#,##0.00' });
    });
    var last = list.length + 1, tr = list.length + 1;
    put(5, tr, { t: 's', v: 'Suma' });
    put(6, tr, { t: 'n', f: 'SUM(G2:G' + last + ')', v: P.round2(ts), z: '#,##0.00' });
    put(7, tr, { t: 'n', f: 'SUM(H2:H' + last + ')', v: P.round2(ti), z: '#,##0.00' });
    put(8, tr, { t: 'n', f: 'SUM(I2:I' + last + ')', v: P.round2(tt), z: '#,##0.00' });
    ws['!ref'] = 'A1:I' + (tr + 1);
    ws['!cols'] = [{ wch: 12 }, { wch: 13 }, { wch: 30 }, { wch: 34 }, { wch: 14 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
    var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, mesCorto(state.mes));
    try {
      X.writeFile(wb, 'FacturaYa ' + mesLargo(state.mes) + '.xlsx');
      toast('Copia en Excel: ' + mesLargo(state.mes));
    } catch (e) { toast('No pude crear el Excel. Intenta otra vez.'); }
  }
  $('#btn-xlsx').addEventListener('click', exportXlsx);

  /* ---------- Lectura de fotos (en segundo plano) ---------- */
  var workerPromise = null;
  function abs(p) { return new URL(p, document.baseURI).href; }
  var progressCb = function () {};
  function getWorker() {
    if (!workerPromise) {
      if (!window.Tesseract) return Promise.reject(new Error('sin lector'));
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
      return readWith(w, cv, modes[i]).then(function (o) { if (!best || score(o) < score(best)) best = o; return next(i + 1); });
    }
    return next(0);
  }
  // Reduce la foto para guardarla (lado mayor 2000 px) sin perder lo que el lector necesita.
  function toStored(file) {
    return loadBitmap(file).then(function (bmp) {
      var s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(function (b) { res(b || file); }, 'image/jpeg', 0.86); });
    }).catch(function () { return file; });
  }
  function addPhoto(blob) {
    var id = uid(), row = { id: id, estado: 'leyendo', creado: Date.now(), subtotal: '', foto: true };
    state.rows.push(row); saveRows();
    return fotos.put(id, blob).then(function () { pump(); render(); }, function () {
      // Sin espacio para fotos: se lee igual mientras la app esté abierta.
      memFotos[id] = blob; pump(); render();
    });
  }
  var memFotos = {};
  function addFiles(files) {
    files = Array.prototype.slice.call(files || []).filter(function (f) { return f && /^image\//.test(f.type || 'image/'); });
    if (!files.length) return;
    toast(files.length === 1 ? 'Foto agregada. Se lee sola.' : files.length + ' fotos agregadas. Se leen solas.');
    files.reduce(function (p, f) { return p.then(function () { return toStored(f).then(addPhoto); }); }, Promise.resolve());
  }
  var busy = false;
  function pending() { return state.rows.filter(function (r) { return r.estado === 'leyendo'; }).sort(function (a, b) { return a.creado - b.creado; }); }
  function pump() {
    if (busy) return;
    var q = pending(); if (!q.length) { renderStatus(); return; }
    busy = true;
    var row = q[0];
    q.forEach(function (r, i) { r.pos = i === 0 ? 0 : i; });
    renderStatus();
    var blobP = memFotos[row.id] ? Promise.resolve(memFotos[row.id]) : fotos.get(row.id);
    blobP.then(function (blob) {
      if (!blob) throw new Error('foto perdida');
      return loadBitmap(blob);
    }).then(function (bmp) {
      var cv = prepare(bmp);
      return getWorker().then(function (w) { return readBest(w, cv); });
    }).then(function (best) {
      var d = best.res, cur = state.rows.filter(function (r) { return r.id === row.id; })[0];
      if (cur && cur.estado === 'leyendo') {
        cur.fecha = d.fecha || ''; cur.fechaISO = d.fechaISO || ''; cur.ruc = d.ruc || ''; cur.empresa = d.empresa || '';
        cur.detalle = d.detalle || ''; cur.tipo = d.tipo || ''; cur.subtotal = d.subtotal || ''; cur.nota = '';
        cur.raw = best.text; cur.aviso = [];
        if (d.missing && d.missing.length) cur.aviso.push('No pude leer: ' + d.missing.join(', ') + '.');
        if (d.warning) cur.aviso.push(d.warning);
        var okData = normFecha(cur.fecha) && cur.empresa && +P.calc(cur.subtotal).subtotal > 0;
        cur.estado = (cur.aviso.length || !okData) ? 'revisar' : 'ok';
        cur.synced = false; delete cur.pos;
        saveRows();
        if (cur.estado === 'ok') syncSoon();
      }
    }).catch(function (e) {
      var cur = state.rows.filter(function (r) { return r.id === row.id; })[0];
      if (cur) { cur.estado = 'error'; cur.aviso = ['No pude leer la foto. Escribe los datos a mano.']; delete cur.pos; saveRows(); }
      if (window.console) console.warn('FacturaYa lectura:', e);
    }).then(function () {
      delete memFotos[row.id];
      busy = false; render(); pump();
    });
  }
  function renderStatus() {
    var q = pending().length, rev = state.rows.filter(function (r) { return r.estado === 'revisar' || r.estado === 'error'; }).length;
    var el = $('#q-status');
    if (q) el.innerHTML = '<span class="dot" aria-hidden="true"></span>' + (q === 1 ? '1 foto leyéndose sola' : q + ' fotos leyéndose solas');
    else if (rev) el.innerHTML = '<span class="badge warn" style="margin:0">' + rev + (rev === 1 ? ' por revisar' : ' por revisar') + '</span>';
    else el.textContent = '';
    var s = $('#sync-status');
    if (!state.gsUrl) { s.className = 'sync off'; s.textContent = ''; }
    else {
      var falta = state.rows.filter(function (r) { return r.estado === 'ok' && !r.synced; }).length + state.delq.length;
      if (syncErr) { s.className = 'sync err'; s.textContent = 'Sheets: sin enviar (' + falta + ')'; }
      else if (falta) { s.className = 'sync off'; s.textContent = 'Enviando a Sheets…'; }
      else { s.className = 'sync'; s.textContent = 'Google Sheets al día'; }
    }
  }

  /* ---------- Cámara rápida ---------- */
  var stream = null, shots = 0;
  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('#cam1').click(); return; }
    shots = 0; $('#cam-count').textContent = '0 fotos';
    show('camara');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (s) {
        stream = s; var v = $('#video'); v.srcObject = s;
        var pl = v.play(); if (pl && pl.catch) pl.catch(function () {});
      })
      .catch(function () {
        show('inicio');
        toast('No pude abrir la cámara aquí. Uso la cámara del teléfono.');
        $('#cam1').click();
      });
  }
  function stopCamera() {
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    $('#video').srcObject = null;
  }
  function takeShot() {
    var v = $('#video');
    if (!stream || !v.videoWidth) return;
    var c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    var f = $('#flash'); f.classList.add('on'); setTimeout(function () { f.classList.remove('on'); }, 60);
    if (navigator.vibrate) { try { navigator.vibrate(30); } catch (e) { /* nada */ } }
    shots++; $('#cam-count').textContent = shots + (shots === 1 ? ' foto' : ' fotos');
    c.toBlob(function (b) { if (b) addPhoto(b); }, 'image/jpeg', 0.9);
  }
  $('#btn-cam').addEventListener('click', startCamera);
  $('#shutter').addEventListener('click', takeShot);
  function closeCam() { stopCamera(); show('inicio'); if (shots) toast(shots === 1 ? '1 foto en cola' : shots + ' fotos en cola'); }
  $('#cam-close').addEventListener('click', closeCam);
  $('#cam-done').addEventListener('click', closeCam);
  $('#gal').addEventListener('change', function (e) { addFiles(e.target.files); e.target.value = ''; if (state.view === 'camara') closeCam(); });
  $('#cam1').addEventListener('change', function (e) { addFiles(e.target.files); e.target.value = ''; });

  /* ---------- Revisar / editar ---------- */
  var F = {};
  ['fecha', 'ruc', 'empresa', 'detalle', 'sub', 'nota'].forEach(function (k) { F[k] = function () { return $('#f-' + k); }; });
  function clearErrors() { $$('.err').forEach(function (e) { e.textContent = ''; }); $$('#form input').forEach(function (i) { i.classList.remove('bad'); }); }
  function openEdit(id) {
    var r = state.rows.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    if (r.estado === 'leyendo') { toast('Esta foto todavía se está leyendo'); return; }
    state.editingId = id; clearErrors();
    F.fecha().value = r.fecha || ''; F.ruc().value = r.ruc || ''; F.empresa().value = r.empresa || '';
    F.detalle().value = r.detalle || ''; F.sub().value = r.subtotal || ''; F.nota().value = r.nota || '';
    state.tipo = r.tipo || '';
    renderTiposForm(); updateTotals();
    var msgs = (r.aviso || []).slice();
    var n = $('#notice'); n.hidden = !(r.estado !== 'ok' && msgs.length); n.textContent = msgs.join(' ');
    $('#rev-state').textContent = r.estado === 'ok' ? 'Factura guardada' : 'Revisa y guarda';
    $('#t-rev').textContent = r.estado === 'ok' ? 'Editar factura' : 'Revisa los datos';
    $('#raw').hidden = !r.raw; $('#raw').open = false; $('#raw-text').textContent = r.raw || '';
    $('#btn-delete').hidden = false;
    if (state.photoURL) { URL.revokeObjectURL(state.photoURL); state.photoURL = ''; }
    $('#rev-photo').hidden = true;
    if (r.foto) fotos.get(id).then(function (b) {
      if (!b || state.editingId !== id) return;
      state.photoURL = URL.createObjectURL(b); $('#rev-photo').src = state.photoURL; $('#rev-photo').hidden = false;
    }).catch(function () {});
    show('revisar');
  }
  function openManual() {
    var id = uid();
    state.rows.push({ id: id, estado: 'revisar', creado: Date.now(), subtotal: '', aviso: [] });
    openEdit(id);
  }
  function renderTiposForm() {
    var html = allTypes().map(function (t) {
      return '<button type="button" class="chip" data-t="' + esc(t.name) + '" aria-pressed="' + (state.tipo === t.name) + '"><i style="background:' + t.color + '"></i>' + esc(t.name) + '</button>';
    }).join('');
    html += '<button type="button" class="chip" id="btn-newtype">+ Tipo nuevo</button>';
    $('#tipos').innerHTML = html;
  }
  $('#tipos').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.id === 'btn-newtype') {
      var n = window.prompt('Nombre del tipo nuevo');
      var made = addType(n); if (made) { state.tipo = made; renderTiposForm(); }
      return;
    }
    var t = b.getAttribute('data-t'); state.tipo = state.tipo === t ? '' : t; renderTiposForm();
  });
  function updateTotals() {
    var c = P.calc(F.sub().value);
    $('#r-sub').textContent = c.subtotal || '0.00'; $('#r-igv').textContent = c.igv || '0.00';
    $('#r-total').textContent = 'S/ ' + (c.total ? money(+c.total) : '0.00');
  }
  F.sub().addEventListener('input', updateTotals);
  function fail(id, msg) { $('#e-' + id).textContent = msg; var i = $('#f-' + id); if (i) i.classList.add('bad'); }
  $('#form').addEventListener('submit', function (ev) {
    ev.preventDefault(); clearErrors();
    var ok = true, f = normFecha(F.fecha().value), ruc = F.ruc().value.replace(/\s/g, ''), emp = F.empresa().value.trim(), c = P.calc(F.sub().value), first = null;
    function bad(id, msg) { fail(id, msg); ok = false; if (!first) first = id; }
    if (!f) bad('fecha', 'Escribe la fecha así: 04/12/2026');
    if (ruc && !/^\d{11}$/.test(ruc)) bad('ruc', 'El RUC tiene 11 números');
    if (!emp) bad('empresa', 'Escribe el nombre de la empresa');
    if (!c.subtotal || +c.subtotal <= 0) bad('sub', 'Escribe el subtotal, por ejemplo 100.00');
    if (!ok) { var el = $('#f-' + first); if (el) el.focus(); return; }
    var r = state.rows.filter(function (x) { return x.id === state.editingId; })[0]; if (!r) return;
    r.fecha = f.display; r.fechaISO = f.iso; r.ruc = ruc; r.empresa = emp; r.detalle = F.detalle().value.trim();
    r.tipo = state.tipo || ''; r.nota = F.nota().value.trim(); r.subtotal = c.subtotal;
    var wasOk = r.estado === 'ok'; r.estado = 'ok'; r.aviso = []; r.synced = false;
    learn(r);
    if (!saveRows()) return;
    store.set('fy.memory', state.memory); store.set('fy.types', state.custom);
    state.editingId = null; syncSoon();
    show(state.from); toast(wasOk ? 'Cambios guardados' : 'Factura guardada');
  });
  function learn(row) {
    var key = P.normKey(row.empresa);
    if (key && row.tipo) state.memory[key] = row.tipo;
    var t = state.custom.filter(function (x) { return x.name === row.tipo; })[0];
    if (t) {
      t.words = t.words || [];
      P.normKey(row.detalle).split(' ').forEach(function (w) { if (w.length >= 5 && t.words.indexOf(w) === -1 && t.words.length < 40) t.words.push(w); });
    }
  }
  $('#btn-cancel').addEventListener('click', function () {
    var r = state.rows.filter(function (x) { return x.id === state.editingId; })[0];
    // Una factura escrita a mano y sin guardar no se queda.
    if (r && r.estado === 'revisar' && !r.foto && !r.empresa && !r.subtotal) { state.rows = state.rows.filter(function (x) { return x !== r; }); saveRows(); }
    state.editingId = null; show(state.from);
  });
  $('#btn-delete').addEventListener('click', function () { $('#modal').hidden = false; $('#m-no').focus(); });
  $('#m-no').addEventListener('click', function () { $('#modal').hidden = true; });
  $('#m-yes').addEventListener('click', function () {
    var id = state.editingId, r = state.rows.filter(function (x) { return x.id === id; })[0];
    state.rows = state.rows.filter(function (x) { return x.id !== id; });
    saveRows(); fotos.del(id);
    if (r && r.synced) { state.delq.push(id); store.set('fy.delq', state.delq); syncSoon(); }
    $('#modal').hidden = true; state.editingId = null;
    show(state.from); toast('Factura borrada');
  });

  /* ---------- Google Sheets ---------- */
  var syncTimer = null, syncing = false, syncErr = false;
  function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 800); renderStatus(); }
  function payloadRow(r) {
    var c = P.calc(r.subtotal);
    return { id: r.id, fechaISO: r.fechaISO, ruc: r.ruc || '', empresa: r.empresa || '', detalle: r.detalle || '', tipo: r.tipo || '', nota: r.nota || '', subtotal: +c.subtotal || 0 };
  }
  function syncNow(manual) {
    if (!state.gsUrl || syncing) return Promise.resolve();
    if (!navigator.onLine) { if (manual) toast('Sin internet. Se enviará cuando vuelva.'); return Promise.resolve(); }
    var rows = state.rows.filter(function (r) { return r.estado === 'ok' && !r.synced; }).slice(0, 40);
    var ids = state.delq.slice(0, 100);
    if (!rows.length && !ids.length) { if (manual) toast('Todo ya está en Google Sheets'); syncErr = false; renderStatus(); return Promise.resolve(); }
    syncing = true; renderStatus();
    var sent = rows.map(function (r) { return r.id + '|' + r.fechaISO + '|' + r.subtotal + '|' + r.empresa + '|' + r.tipo + '|' + r.detalle + '|' + r.nota + '|' + r.ruc; });
    return fetch(state.gsUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ app: 'FacturaYa', rows: rows.map(payloadRow), ids: ids }), redirect: 'follow' })
      .then(function (res) { return res.json(); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || 'respuesta');
        rows.forEach(function (r, i) {
          var cur = state.rows.filter(function (x) { return x.id === r.id; })[0];
          var now = cur && (cur.id + '|' + cur.fechaISO + '|' + cur.subtotal + '|' + cur.empresa + '|' + cur.tipo + '|' + cur.detalle + '|' + cur.nota + '|' + cur.ruc);
          if (cur && now === sent[i]) cur.synced = true; // si lo cambiaste mientras se enviaba, se vuelve a enviar
        });
        state.delq = state.delq.filter(function (id) { return ids.indexOf(id) === -1; });
        if (j.url) { state.gsSheet = j.url; store.set('fy.gsSheet', j.url); }
        saveRows(); store.set('fy.delq', state.delq);
        syncErr = false; syncing = false; renderStatus(); if (state.view === 'tipos') renderGs();
        if (manual) toast('Enviado a Google Sheets');
        if (state.rows.some(function (r) { return r.estado === 'ok' && !r.synced; }) || state.delq.length) return syncNow(manual);
      })
      .catch(function (e) {
        syncing = false; syncErr = true; renderStatus(); if (state.view === 'tipos') renderGs();
        if (manual) toast('No pude enviar a Google Sheets. Revisa el enlace o el internet.');
        if (window.console) console.warn('FacturaYa Sheets:', e);
      });
  }
  function renderGs() {
    $('#f-gs').value = state.gsUrl || '';
    var falta = state.rows.filter(function (r) { return r.estado === 'ok' && !r.synced; }).length + state.delq.length;
    $('#gs-state').textContent = !state.gsUrl ? 'Sin conectar. Pega el enlace de conexión y toca Conectar.'
      : (syncErr ? 'Conectado, pero el último envío falló. ' + falta + ' por enviar.' : (falta ? 'Conectado. ' + falta + ' por enviar.' : 'Conectado. Cada factura va a la pestaña de su mes.'));
    var a = $('#gs-open'); a.hidden = !state.gsSheet; if (state.gsSheet) a.href = state.gsSheet;
  }
  $('#btn-gs-save').addEventListener('click', function () {
    var v = $('#f-gs').value.trim();
    if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(v)) { toast('Ese enlace no es de Google Apps Script (debe terminar en /exec)'); return; }
    state.gsUrl = v; store.set('fy.gs', v);
    if (!v) { state.gsSheet = ''; store.set('fy.gsSheet', ''); renderGs(); renderStatus(); toast('Google Sheets desconectado'); return; }
    // Al conectar, se envían también las facturas que ya tenías.
    state.rows.forEach(function (r) { if (r.estado === 'ok') r.synced = false; }); saveRows();
    syncErr = false; renderGs(); syncNow(true);
  });
  $('#btn-gs-sync').addEventListener('click', function () { if (!state.gsUrl) { toast('Primero conecta Google Sheets'); return; } syncNow(true); });
  window.addEventListener('online', function () { syncNow(); });

  $('#btn-manual').addEventListener('click', openManual);
  /* ---------- Navegación y eventos ---------- */
  $$('[data-go]').forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-go')); }); });
  ['#recent', '#hlist'].forEach(function (s) {
    $(s).addEventListener('click', function (e) { var b = e.target.closest('[data-id]'); if (b) openEdit(b.getAttribute('data-id')); });
  });

  /* ---------- Instalar ---------- */
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; $('#btn-install').hidden = false; });
  $('#btn-install').addEventListener('click', function () {
    if (!deferred) return; deferred.prompt();
    deferred.userChoice.then(function () { deferred = null; $('#btn-install').hidden = true; });
  });
  window.addEventListener('appinstalled', function () { $('#btn-install').hidden = true; toast('FacturaYa quedó instalada'); });
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
  if (isIOS) $('#ios-tip').hidden = false;

  /* ---------- Inicio ---------- */
  // Fotos que quedaron a medio leer cuando se cerró la app: se vuelven a leer.
  state.rows.forEach(function (r) { delete r.pos; });
  saveRows();
  // El saludo, el mes y el reinicio mensual se actualizan solos.
  var lastMes = mesHoy();
  setInterval(function () {
    renderNombre();
    if (mesHoy() !== lastMes) { lastMes = mesHoy(); if (state.view === 'inicio' || state.view === 'historial') render(); }
  }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { lastMes = mesHoy(); render(); pump(); syncNow(); } });
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(function () {}); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { /* la app sigue funcionando */ }); });
    // Cuando sale una versión nueva, se recarga sola una vez.
    var hadCtl = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (hadCtl && !reloaded) { reloaded = true; location.reload(); } });
  }
  show('inicio', false);
  try { history.replaceState({ v: 'inicio' }, ''); } catch (e) { /* nada */ }
  pump();
  // Deja el lector listo apenas abre la app, para que la primera foto no espere.
  setTimeout(function () { if (!pending().length) getWorker().catch(function () {}); }, 1500);
  syncNow();
  window.__fy = { state: state, exportXlsx: exportXlsx, addFiles: addFiles, syncNow: syncNow, openManual: openManual, render: render };
})();
